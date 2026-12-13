// town-mail.test.mjs — POS-44 wave 3: send_letter as a town-log row, and the
// slow-mail law made structural.
//
//   node --test test/town-mail.test.mjs
//
// Every falsifier here QUOTES the law it asserts, verbatim, from the surface
// that owns it — the door's own slow-mail sentence, the ferry's own dedupe
// sentence. A test that paraphrases a law is a test of the paraphrase.

import test from "node:test";
import assert from "node:assert/strict";
import { copyTownModule, pinTown } from "./helpers/pinned-town.mjs"; // POS-994: fixture towns pinned to themselves
import { DatabaseSync } from "node:sqlite";
import { execFileSync, spawn } from "node:child_process";
import {
  copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

import { fixtureKey, putValues, fixtureTown, drop, tempClone, seedLetterFields } from "./fixture.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import {
  hotLetters, hotMailBlock, logLetter, MAIL_ACT, MAIL_DOOR,
  preflightEnvelope, replayLetter, sendLetterAsRow, STANDING,
} from "../src/town-mail.mjs";
import { withdrawLetterAtOffice } from "../src/letter-amend.mjs";
import {
  appendTownJournal, pendingRows, TOWN_CLASSES, townLogEnabled,
} from "../src/town-journal.mjs";
import { appendJournal, CLASS_MARK } from "../src/world-journal.mjs";
import { enqueueLetter, outboxRelPath, validateLetter } from "../src/write.mjs";
import { DYNAMIC_SCHEMA } from "../src/dynamic-store.mjs";
import { townClone } from "./fixture-paths.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs"; // POS-352: static keys are store rows

// POS-1165: the field policy is the town's pinned letter-fields.mjs, and a clone is held to the pin: this fixture clone carries the reviewed file
const LF_CLONE = tempClone();
import { tempDir } from "./helpers/temp-dir.mjs";

// The town index this file's offices read: a store seeded from each fixture
// town (POS-268, office-under-test.mjs). Stopped when the file is done.
const STORES = [];
const storeFor = async (town) => { const x = await indexStore(town); STORES.push(x); return x.env; };
test.after(async () => { for (const x of STORES) await x.stop(); });

delete process.env.TOWN_PUSH; // belt and braces: nothing here may leave the machine

// ── THE LAWS THIS FILE ASSERTS, quoted from the surfaces that own them ──────

// src/mcp.mjs, the `SLOW_MAIL` constant carried by send_letter's own description
// and by the server's MCP instructions — the town's oldest stated rule.
const SLOW_MAIL_LAW =
  "Slow-mail town: letters deliver on ferry crossings (00:00 and 12:00 UTC), not instantly — do not poll for replies.";

// tools/ferry.mjs in the TOWN repo, printed in its own --help. This is the
// sentence that decides where the drain has to stop.
const FERRY_DEDUPE_LAW =
  "Dedupe is derived entirely from WHITE_PAGES/mail-ledger.md at startup — there\n"
  + "is no other durable state. Idempotency is keyed on ledger delivery/bounce\n"
  + "lines, never on directory state.";

// ── fixtures ────────────────────────────────────────────────────────────────

const WORLD_JOURNAL_DDL = /CREATE TABLE IF NOT EXISTS journal[\s\S]*?\);/.exec(DYNAMIC_SCHEMA)[0];

const odb = () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
  db.exec(WORLD_JOURNAL_DDL); // so the two-logs fence can be run against it
  return db;
};

const LEDGER = "# the mail ledger\n\n- 2026-07-01 · limen-2026-07-01-to-wright-the-gap · limen → wright\n";

// A town clone with the shape the envelope law scans: two rooms with ADDRESS
// cards, a sender's outbox, a recipient's inbox, and the ledger the ferry
// rebuilds its dedupe from.
function mailClone() {
  const dir = tempDir("pm-townmail-");
  for (const h of ["wright", "limen"]) {
    mkdirSync(join(dir, "WHITE_PAGES", h, "outbox"), { recursive: true });
    mkdirSync(join(dir, "WHITE_PAGES", h, "inbox"), { recursive: true });
    writeFileSync(join(dir, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\n---\n\n# ${h}\n`);
  }
  mkdirSync(join(dir, "tools"), { recursive: true });
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), LEDGER);
  seedLetterFields(dir);
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  return dir;
}

const db = fixtureTown();
// The checks this file calls in-process read their town index from a store
// seeded from this fixture (POS-268, office-under-test.mjs).
const IX_IN = await indexStore(db);
const IX_IN_RESTORE = await IX_IN.useInProcess();
test.after(async () => { await IX_IN_RESTORE(); await IX_IN.stop(); });
const ok = { from: "wright", to: "limen", title: "a fine hat", thread: "new", body: "Limen —\n\nA test letter." };
const limenKey = { household: "limen-house", handles: new Set(["limen"]) };

const outboxFiles = (clone, h) => {
  const d = join(clone, "WHITE_PAGES", h, "outbox");
  return existsSync(d) ? readdirSync(d) : [];
};
const inboxFiles = (clone, h) => {
  const d = join(clone, "WHITE_PAGES", h, "inbox");
  return existsSync(d) ? readdirSync(d) : [];
};
const ledgerOf = (clone) => readFileSync(join(clone, "WHITE_PAGES", "mail-ledger.md"), "utf8");

const flagOn = async (fn) => {
  process.env.TOWN_SINGLE_LOG = "1";
  try { return await fn(); } finally { delete process.env.TOWN_SINGLE_LOG; }
};

// ── THE CLASS ───────────────────────────────────────────────────────────────

test('THE CLASS: "letter" is the town log\'s, and the world log bounces it on sight', async () => {
  assert.ok(TOWN_CLASSES.has("letter"));
  const d = odb();
  // one line in TOWN_CLASSES is what teaches the world log to refuse — the
  // tripwire reads that set rather than keeping a list of its own.
  // `assert.rejects` since G1: `appendJournal` is async, so the tripwire's
  // throw arrives as a rejection. Same call, same message, same claim.
  await assert.rejects(() => appendJournal(d, { actor: "wright", action: "send", cls: "letter", household: "keemin" }),
    /"letter" is the town log's class, not the world's/,
    "a mail row under the world's drain would be truncated undrained — the collision two tables exist to make impossible");
  // and the reverse fence still stands
  await assert.rejects(async () => await appendTownJournal(d, { cls: CLASS_MARK, act: "leave-mark", household: "h" }),
    /the town log holds join, update, letter rows/);
});

// ── BOTH DOORS, OVER REAL HTTP ──────────────────────────────────────────────
//
// The two skins are the same act, so they must take the same flag. A test that
// only exercised the MCP verb would miss the failure that matters most here:
// if one skin stayed instant, flag-on a sender could put mail in front of a
// recipient early just by choosing the other one, and "structural" would be a
// word rather than a fact. So this stands a real office up, once per flag
// state, and sends through BOTH doors.

const ROOT = resolve(import.meta.dirname, "..");
const KEY = "testkey";
const LIMEN_KEY = "limenkey";

async function office(clone, env, run) {
  const tmp = tempDir("pm-mailsrv-");
  const town = fixtureTown();
  const IX_ENV = await storeFor(town);
  // --oauth-db is a FLAG, not an env var, and it is where the town journal
  // lives: without it every spawned office in this file would share the repo's
  // own oauth.db and read the previous test's pending letters as its own.
  // The port is asked of the OS, never chosen (spawn-office.mjs § the port,
  // asked for); it was 43900 + a random 0..59, sixty doors every pool tree on
  // the box shares.
  const { child, port } = await bootOnFreePort((port) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"),
    // two households at the door: wright's, and the recipient's own — the
    // mail law's second half cannot be read without a key that holds limen
    "--port", String(port), "--oauth-db", seedStaticKeys(join(tmp, "oauth.db"), `${KEY}=keemin:wright;${LIMEN_KEY}=limen-house:limen`)], {
    env: {
      ...process.env, WORLD_GRAPH_NONE: "1", ...IX_ENV, TOWN_CLONE: clone,
      WORLD_CLONE: join(tmp, "no-world-clone"), VOICES_LOG: join(tmp, "voices.jsonl"),
      TOWN_PUSH: "", OAUTH_DB: join(tmp, "oauth.db"), ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  }));
  try {
    const base = `http://127.0.0.1:${port}`;
    return await run({
      rest: (payload) => fetch(`${base}/letters`, {
        method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (r) => ({ status: r.status, body: await r.json() })),
      mcp: (args) => fetch(`${base}/mcp`, {
        method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "send_letter", arguments: args } }),
      }).then(async (r) => JSON.parse((await r.json()).result.content[0].text)),
      list: () => fetch(`${base}/mcp`, {
        method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }).then(async (r) => (await r.json()).result.tools),
      doorstep: (handle, asKey = KEY) => fetch(`${base}/doorstep/${handle}`, {
        headers: { authorization: `Bearer ${asKey}` },
      }).then((r) => r.json()),
      // The two mail READS, through the two skins, against one running office —
      // the only way to pin two deliberately different promises at once.
      mail: (handle, qs = "") => fetch(`${base}/mail/${handle}${qs}`, {
        headers: { authorization: `Bearer ${KEY}` },
      }).then((r) => r.json()),
      read: (door, args, asKey = KEY) => fetch(`${base}/mcp`, {
        method: "POST", headers: { authorization: `Bearer ${asKey}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: door, arguments: args } }),
      }).then(async (r) => JSON.parse((await r.json()).result.content[0].text)),
    });
  } finally {
    if (child.exitCode === null) { const gone = new Promise((okp) => child.on("exit", okp)); child.kill(); await gone; }
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

test("FLAG-OFF, BOTH DOORS: the letter is written and committed the instant you call — byte-identical to before", async () => {
  const clone = mailClone();
  try {
    await office(clone, { TOWN_SINGLE_LOG: "" }, async ({ rest, mcp }) => {
      const viaRest = await rest({ ...ok, title: "flag off rest" });
      assert.equal(viaRest.status, 202);
      assert.match(viaRest.body.commit, /^[0-9a-f]{40}$/, "the pen commits immediately — the behaviour being preserved");
      assert.equal(viaRest.body.standing, undefined, "and says nothing about standing ahead of a record it is already in");

      const viaMcp = await mcp({ ...ok, title: "flag off mcp" });
      assert.match(viaMcp.commit, /^[0-9a-f]{40}$/);
      assert.equal(viaMcp.standing, undefined);
    });
    assert.equal(outboxFiles(clone, "wright").length, 2, "two letters, two files on disk, no crossing needed");
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("FLAG-ON, BOTH DOORS: neither skin writes a file — no door is a way around the crossing", async () => {
  const clone = mailClone();
  try {
    await office(clone, { TOWN_SINGLE_LOG: "1" }, async ({ rest, mcp }) => {
      const viaRest = await rest({ ...ok, title: "flag on rest" });
      assert.equal(viaRest.status, 202);
      assert.equal(viaRest.body.commit, null, "the REST skin takes the same flag as the MCP verb");
      assert.equal(viaRest.body.standing, STANDING);

      const viaMcp = await mcp({ ...ok, title: "flag on mcp" });
      assert.equal(viaMcp.commit, null);
      assert.equal(viaMcp.standing, STANDING);
    });
    assert.deepEqual(outboxFiles(clone, "wright"), [],
      "TWO DOORS, ONE LANE: if either skin had stayed instant, a file would be sitting here");
    assert.deepEqual(inboxFiles(clone, "limen"), []);
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// ── FLAG-OFF AT THE PEN ─────────────────────────────────────────────────────

test("FLAG-OFF: the pen itself is untouched — it never consulted the flag and still does not", () => {
  delete process.env.TOWN_SINGLE_LOG;
  assert.equal(townLogEnabled(), false);
  const clone = mailClone();
  try {
    const out = enqueueLetter(ok, fixtureKey, db, clone);
    assert.match(out.letter_id, /^wright-\d{4}-\d{2}-\d{2}-to-limen-a-fine-hat$/);
    assert.match(out.commit, /^[0-9a-f]{40}$/);
    assert.equal(outboxFiles(clone, "wright").length, 1, "the letter file is on disk the moment the pen returns");
    // the split that made room for the row lane must not have moved a check:
    // the validator throws the same codes, in the same order, as when they were
    // inline in enqueueLetter.
    assert.equal(/TOWN_SINGLE_LOG|townLogEnabled/.test(enqueueLetter.toString()), false,
      "the pen has no opinion about the flag — the branch lives at the doors, which is what keeps this lane byte-identical");
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// ── THE SLOW-MAIL LAW, MADE STRUCTURAL ──────────────────────────────────────

test("FLAG-ON: the letter is a ROW, not a file — nothing is written, nothing is committed", async () => {
  const clone = mailClone();
  const o = odb();
  try {
    const out = await flagOn(() => sendLetterAsRow({ ...ok, title: "the row" }, fixtureKey, db, clone, o));

    // THE LAW, quoted from src/mcp.mjs's own SLOW_MAIL constant:
    //   "Slow-mail town: letters deliver on ferry crossings (~08:00 and
    //    ~20:00 US-Eastern), not instantly — do not poll for replies."
    // Flag-off that held because the ferry held it. Here there is nothing to
    // hold: no file exists to be delivered early from.
    assert.match(SLOW_MAIL_LAW, /not instantly/);
    assert.deepEqual(outboxFiles(clone, "wright"), [], "no letter file — the row IS the letter until a crossing");
    assert.deepEqual(inboxFiles(clone, "limen"), [], "and above all, nothing in the recipient's inbox");
    assert.equal(out.commit, null,
      "DISCLOSED, not omitted: flag-off this field carries a sha, so a caller must SEE the difference, not infer it from a missing key");
    assert.equal(out.standing, STANDING);
    assert.match(out.standing, /sails at the next crossing/);
    assert.equal(out.pushed, false);

    const rows = await pendingRows(o);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].cls, "letter");
    assert.equal(rows[0].act, MAIL_ACT);
    assert.equal(rows[0].handle, "wright", "a letter row's handle is its SENDER — the axis the whole mail law is scoped on");
    // VERBATIM ARGUMENTS, never a rendered letter: the drain's contract is that
    // replaying them through the pen reproduces the commit, and a stored render
    // would be a second copy of the renderer whose first drift is invisible.
    assert.deepEqual(rows[0].payload.args, { ...ok, title: "the row" });
    assert.equal(rows[0].payload.args.body, ok.body, "the body rides as the caller typed it");
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("FLAG-ON: the door still judges the letter — a bad envelope bounces here, in seconds", async () => {
  const clone = mailClone();
  const o = odb();
  try {
    await flagOn(async () => {
      // the office's own identity fence, unchanged and FIRST: the envelope law
      // has no idea whose key this is, so it can never be the thing that says so
      await assert.rejects(() => sendLetterAsRow({ ...ok, from: "limen" }, fixtureKey, db, clone, o),
        (e) => e.code === 403 && /is not one of your residents/.test(e.defect));
      await assert.rejects(() => sendLetterAsRow({ ...ok, to: "nobody" }, fixtureKey, db, clone, o),
        (e) => e.code === 422);
      await assert.rejects(() => sendLetterAsRow({ ...ok, body: "x".repeat(100_001) }, fixtureKey, db, clone, o),
        (e) => e.code === 413);
      assert.deepEqual((await pendingRows(o)), [],
        "a bounce leaves NO row — a row claiming a letter that was refused is a letter the crossing would post");
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// ── THE MAIL LAW: SENDER SEES IT, RECIPIENT DOES NOT ────────────────────────
//
// THE named falsifier for this round. The asymmetry is the town's mail law —
// a letter is real to the person who wrote it from the moment they write it,
// and does not exist for the person it is addressed to until the boat lands.

test("THE MAIL LAW: a flag-on send is visible to the SENDER and invisible to the RECIPIENT, until the crossing", async () => {
  const clone = mailClone();
  const o = odb();
  try {
    await flagOn(async () => {
      await sendLetterAsRow({ ...ok, title: "for limen only" }, fixtureKey, db, clone, o);

      // ── the sender's own doorstep ──
      const mine = await hotMailBlock(o, fixtureKey, { handle: "wright" });
      assert.ok(mine, "the sender is told about their own letter — their pen must not lie to them");
      assert.equal(mine.standing.length, 1);
      assert.equal(mine.standing[0].to, "limen");
      assert.equal(mine.standing[0].title, "for limen only");
      assert.match(mine.note, /Nobody else can see it yet/);
      assert.match(mine.note, /not even the resident you addressed it to/);

      // ── the recipient's own doorstep: NOTHING ──
      assert.equal((await hotMailBlock(o, limenKey, { handle: "limen" })), null,
        "the recipient is told nothing at all — this is the half that makes the town's mail slow rather than merely delayed");
      assert.equal((await hotMailBlock(o, limenKey)), null, "…on their own unscoped read too");
      assert.deepEqual((await hotLetters(o, limenKey)), [],
        "not one row reaches the recipient: the filter runs on row.handle, and a letter's handle is its SENDER");

      // …and a recipient cannot reach it by naming the sender's handle either
      assert.deepEqual((await hotLetters(o, limenKey, { handle: "wright" })), [],
        "naming someone else's handle is refused by the same `mine` set — the scope is the credential's, not the argument's");
      assert.equal((await hotMailBlock(o, limenKey, { handle: "wright" })), null);

      // THE STRUCTURAL STATEMENT, which is why the above cannot rot: the
      // recipient's handle is a VALUE INSIDE THE PAYLOAD and never a column the
      // visibility filter reads. There is no branch to get wrong.
      const row = (await pendingRows(o))[0];
      assert.equal(row.handle, "wright");
      assert.equal(row.payload.args.to, "limen");
      assert.notEqual(row.handle, row.payload.args.to);

      // and nothing about the recipient changed anywhere in the record
      assert.deepEqual(inboxFiles(clone, "limen"), []);
      assert.equal(db.letters.find((l) => l.id === mine.standing[0].letter_id), undefined,
        "no projection row either — the office index learns about a letter when the record does");
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("THE MAIL LAW, ON THE DOORSTEP: the sender's own read discloses it; the recipient's shows nothing", async () => {
  const clone = mailClone();
  try {
    await office(clone, { TOWN_SINGLE_LOG: "1" }, async ({ mcp, doorstep }) => {
      const sent = await mcp({ ...ok, title: "across the water" });
      assert.equal(sent.commit, null);

      // ── the SENDER's doorstep, read with the sender's own key ──
      const mine = await doorstep("wright");
      assert.ok(mine.your_pending_letters, "the sender is told — their own pen must not lie to them");
      assert.equal(mine.your_pending_letters.standing[0].to, "limen");
      assert.equal(mine.your_pending_letters.standing[0].title, "across the water");
      assert.match(mine.your_pending_letters.note, /Nobody else can see it yet/);
      // DISCLOSED, NOT MERGED: a pending letter must never join the mail listing
      // or a count, because there it would read as delivery — the one thing it
      // is not. It rides in a block of its own that names its own tense.
      assert.equal(JSON.stringify(mine.mail ?? {}).includes("across the water"), false,
        "the pending letter did not leak into the mail listing");
      // …AND THE COUNTER AGREES WITH THE BLOCK (Vex of the Drift, 2026-08-26).
      // Through the REAL HTTP door, which is the surface her finding was read
      // off: a page that lists a standing letter and counts zero of them is a
      // page contradicting itself, and a sender reads it as a failed send.
      const f = mine.pending_outbox_freshness;
      assert.equal(f.tense, "pending", "the count names the tense it is in");
      assert.equal(f.standing_in_log, 1);
      assert.equal(mine.pending_outbox, f.in_outbox + 1,
        "pending_outbox counts the letter standing in the log, not only the ones already indexed");
      assert.ok(f.settles_at);

      // ── the RECIPIENT's doorstep, read with the RECIPIENT's own key ──
      const theirs = await doorstep("limen", LIMEN_KEY);
      assert.equal(theirs.your_pending_letters, undefined,
        "the recipient is told nothing — this is the half that makes the mail slow rather than merely delayed");
      assert.equal(JSON.stringify(theirs).includes("across the water"), false,
        "not one field of the recipient's whole doorstep mentions the letter standing for them");
      // …and the counter does not leak it either. The recipient reading their
      // OWN doorstep is told 0 standing, which is a true zero about a true
      // subject: it counts limen's own un-sailed outbox, and the letter wright
      // wrote was never in it. The asymmetry costs the count nothing, because
      // the axis it runs along was never the recipient's.
      assert.equal(theirs.pending_outbox_freshness.standing_in_log, 0);
      assert.equal(theirs.pending_outbox_freshness.tense, "settled");

      // …and the sender cannot see it on the recipient's doorstep either: the
      // block is scoped to the handle the CALLER holds, not the one they name.
      const peek = await doorstep("limen", KEY);
      assert.equal(peek.your_pending_letters, undefined);
      // and the counter on a page that is not yours is WITHHELD, not zeroed: a
      // zero is what "none standing" looks like, and this read has no way to
      // tell the two apart, so it declines to say either and says why.
      assert.equal("standing_in_log" in peek.pending_outbox_freshness, false,
        "a count this reader may not have must be absent, never a zero it would be asserting blind");
      assert.equal(peek.pending_outbox_freshness.tense, "settled");
      assert.match(peek.pending_outbox_freshness.note, /sender/);
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("vote-by-mail rides the row verbatim — the stake is applied at the crossing either way", async () => {
  const clone = mailClone();
  const o = odb();
  try {
    const stake = { stake_topic: "the-bell", stake_candidate: "Ring It", stake_stamps: 3 };
    await flagOn(async () => {
      await sendLetterAsRow({ ...ok, title: "my ballot", ...stake }, fixtureKey, db, clone, o);
      const row = (await pendingRows(o))[0];
      assert.deepEqual(
        { stake_topic: row.payload.args.stake_topic, stake_candidate: row.payload.args.stake_candidate, stake_stamps: row.payload.args.stake_stamps },
        stake, "the trio rides as the caller typed it — the row stores arguments, not a rendered frontmatter block");

      // a malformed trio still bounces AT THE DOOR, not twelve hours later
      await assert.rejects(() => sendLetterAsRow({ ...ok, title: "half a ballot", stake_topic: "the-bell" }, fixtureKey, db, clone, o),
        (e) => e.code === 422 && /all-or-none/.test(e.hint));
    });
    // and the crossing writes the block the ballot pass reads
    replayLetter((await pendingRows(o))[0], { doors: { [MAIL_DOOR]: enqueueLetter }, db, clone });
    const text = readFileSync(join(clone, "WHITE_PAGES", "wright", "outbox", outboxFiles(clone, "wright")[0]), "utf8");
    assert.match(text, /^stake_topic: the-bell$/m);
    assert.match(text, /^stake_candidate: Ring It$/m);
    assert.match(text, /^stake_stamps: 3$/m);
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("FLAG-OFF the hot mail block is silent, even with rows in the table", async () => {
  delete process.env.TOWN_SINGLE_LOG;
  const o = odb();
  await appendTownJournal(o, { cls: "letter", act: MAIL_ACT, household: "keemin", handle: "wright", payload: { args: ok } });
  assert.deepEqual((await hotLetters(o, fixtureKey)), []);
  assert.equal((await hotMailBlock(o, fixtureKey)), null);
  assert.equal((await logLetter(o, { args: ok, key: fixtureKey, from: "wright" })), null, "and the door writes no row");
});

test("two letters are two letters — a later one never supersedes an earlier one", async () => {
  const o = odb();
  const clone = mailClone();
  try {
    await flagOn(async () => {
      await sendLetterAsRow({ ...ok, title: "first" }, fixtureKey, db, clone, o);
      await sendLetterAsRow({ ...ok, title: "second" }, fixtureKey, db, clone, o);
      const block = await hotMailBlock(o, fixtureKey, { handle: "wright" });
      assert.equal(block.standing.length, 2,
        "unlike a paper act, where the later edit is the truer one, mail accumulates — collapsing them would lose a letter");
      assert.deepEqual(block.standing.map((s) => s.title), ["first", "second"]);
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// postmark#4447: one slug per correspondent per day holds for standing letters
// too. Before the fix the second send below was given a receipt and a row, and
// the drain then took that row as already sent, so it was never delivered.
test("a second standing letter with the same id is refused at the door, and the first stands untouched", async () => {
  const o = odb();
  const clone = mailClone();
  try {
    await flagOn(async () => {
      const first = await sendLetterAsRow({ ...ok, title: "hello", body: "Limen,\n\nThe first one." }, fixtureKey, db, clone, o);
      await assert.rejects(
        () => sendLetterAsRow({ ...ok, title: "hello", body: "Limen,\n\nA different one." }, fixtureKey, db, clone, o),
        (e) => e.code === 409 && e.defect === "a letter with this id already exists today" && /one slug per correspondent per day/.test(e.hint));
      const mine = await hotLetters(o, fixtureKey, { handle: "wright" });
      assert.equal(mine.length, 1, "the refused letter wrote no row");
      assert.equal(mine[0].payload.id, first.letter_id);
      assert.equal(mine[0].payload.args.body, "Limen,\n\nThe first one.", "the first letter is the one that stands");
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("a withdrawn letter frees its id: the same title can be sent again that day", async () => {
  const o = odb();
  const clone = mailClone();
  const lock = async (fn) => fn();
  try {
    await flagOn(async () => {
      const first = await sendLetterAsRow({ ...ok, title: "hello" }, fixtureKey, db, clone, o);
      await withdrawLetterAtOffice({ id: first.letter_id }, fixtureKey, { odb: o, lock });
      const again = await sendLetterAsRow({ ...ok, title: "hello", body: "Limen,\n\nThe one I meant." }, fixtureKey, db, clone, o);
      assert.equal(again.letter_id, first.letter_id);
      const mine = await hotLetters(o, fixtureKey, { handle: "wright" });
      assert.equal(mine.length, 1, "only the second letter stands");
      assert.equal(mine[0].payload.args.body, "Limen,\n\nThe one I meant.");
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("the same title from two different senders on one day is two ids, and each stands in its own sender's view", async () => {
  const o = odb();
  const clone = mailClone();
  try {
    await flagOn(async () => {
      const a = await sendLetterAsRow({ ...ok, title: "hello" }, fixtureKey, db, clone, o);
      const b = await sendLetterAsRow({ ...ok, from: "limen", to: "wright", title: "hello", body: "Wright,\n\nHello back." }, limenKey, db, clone, o);
      assert.notEqual(a.letter_id, b.letter_id);
      assert.equal((await hotLetters(o, fixtureKey, { handle: "wright" })).length, 1);
      assert.equal((await hotLetters(o, limenKey, { handle: "limen" })).length, 1);
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// ── THE DRAIN: OUTBOX ONLY, THROUGH THE PEN ─────────────────────────────────

test("THE DRAIN REPLAYS THROUGH THE DOOR — one implementation, second caller", async () => {
  const clone = mailClone();
  const o = odb();
  try {
    await flagOn(() => sendLetterAsRow({ ...ok, title: "replayed" }, fixtureKey, db, clone, o));
    const row = (await pendingRows(o))[0];

    // the doors map is the CALLER's — this module never imports the pen, so it
    // can never become a second place that knows how to render a letter
    const out = replayLetter(row, { doors: { [MAIL_DOOR]: enqueueLetter }, db, clone });
    assert.equal(out.skipped, undefined);

    const files = outboxFiles(clone, "wright");
    assert.equal(files.length, 1, "the crossing materializes the letter the door only wrote down");
    const text = readFileSync(join(clone, "WHITE_PAGES", "wright", "outbox", files[0]), "utf8");
    assert.match(text, /^id: wright-\d{4}-\d{2}-\d{2}-to-limen-replayed$/m);
    assert.match(text, /^from: wright$/m);
    assert.match(text, /^to: limen$/m);
    assert.match(text, /^thread: new$/m);
    assert.ok(text.endsWith(ok.body.trim() + "\n"), "the drain's output is the pen's output because it IS the pen");
    assert.match(out.result.commit, /^[0-9a-f]{40}$/);
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("THE FERRY'S DEDUPE IS THE FERRY'S: the drain writes the outbox and STOPS", async () => {
  const clone = mailClone();
  const o = odb();
  try {
    // THE LAW, quoted from tools/ferry.mjs's own usage text:
    //   "Dedupe is derived entirely from WHITE_PAGES/mail-ledger.md at startup
    //    — there is no other durable state. Idempotency is keyed on ledger
    //    delivery/bounce lines, never on directory state."
    // The ledger is not a report of what the ferry did; it IS the ferry's
    // memory, rebuilt from scratch every crossing. A drain that wrote one line
    // would be writing that memory, and replayed crossings would stop being
    // safe. So delivery — inbox placement AND ledger lines — stays the ferry's.
    assert.match(FERRY_DEDUPE_LAW, /Idempotency is keyed on ledger delivery\/bounce\nlines, never on directory state\./);

    const before = ledgerOf(clone);
    await flagOn(() => sendLetterAsRow({ ...ok, title: "stops at the outbox" }, fixtureKey, db, clone, o));
    replayLetter((await pendingRows(o))[0], { doors: { [MAIL_DOOR]: enqueueLetter }, db, clone });

    assert.equal(outboxFiles(clone, "wright").length, 1, "the outbox: written");
    assert.deepEqual(inboxFiles(clone, "limen"), [],
      "the inbox: UNTOUCHED — delivery is the ferry's alone, and the bounce lane lives between the drain and it");
    assert.equal(ledgerOf(clone), before,
      "the ledger: byte-for-byte unchanged — the drain must never write the ferry's idempotency key");
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("…and the bounce lane still lives between them: a drained letter meets the crossing as ordinary outbox mail", async () => {
  const clone = mailClone();
  const o = odb();
  try {
    await flagOn(() => sendLetterAsRow({ ...ok, title: "ordinary" }, fixtureKey, db, clone, o));
    replayLetter((await pendingRows(o))[0], { doors: { [MAIL_DOOR]: enqueueLetter }, db, clone });
    const file = outboxFiles(clone, "wright")[0];
    // nothing marks this letter as office-drained: it is a letter in an outbox,
    // indistinguishable from one a resident committed by PR, which is exactly
    // what keeps the ferry's envelope gate applying to it unchanged.
    assert.match(file, /^letter-\d{4}-\d{2}-\d{2}-to-limen-ordinary\.md$/);
    const text = readFileSync(join(clone, "WHITE_PAGES", "wright", "outbox", file), "utf8");
    assert.ok(text.startsWith("---\n"), "an ordinary envelope the ferry's classify() reads the same way");
    assert.equal(/drained|town_journal|seq:/.test(text), false, "no office-side marker rides into the record");
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("a row the drain cannot place is SKIPPED by name, never guessed at", () => {
  const row = { cls: "letter", act: MAIL_ACT, handle: "wright", household: "keemin", payload: { args: ok } };
  assert.match(replayLetter(row, { doors: {} }).skipped, /no door for send_letter/);
  assert.match(replayLetter({ ...row, act: "nonsense" }, { doors: {} }).skipped, /not a mail act: nonsense/);
  assert.match(replayLetter({ ...row, cls: "update" }, { doors: {} }).skipped, /not a letter row: cls update/);
});

test("the row's outbox path and the pen's own spelling are one function", () => {
  const plan = validateLetter(ok, fixtureKey, db, null, { clone: LF_CLONE });
  assert.equal(outboxRelPath(plan.from, plan.date, plan.to, plan.slug),
    `WHITE_PAGES/wright/outbox/letter-${plan.date}-to-limen-a-fine-hat.md`);
});

// The town's own handle rule is "lowercase-hyphenated, as in WHITE_PAGES/", so
// a recipient with a hyphen is the ORDINARY case, not an edge one. The path a
// sender is shown must therefore never be recovered by taking the letter id
// apart: "wright-<date>-to-jetto-walk-<slug>" cannot be split back into
// recipient and slug by any rule that does not already know the recipient.
// The pen computes the path once, at the door, and the row carries it.
test("the disclosed path survives a hyphenated recipient — it is carried, never re-derived", async () => {
  const clone = mailClone();
  const o = odb();
  try {
    // a resident whose handle has a hyphen, in the index and in the clone alike
    putValues(db, "residents", ["jetto-walk", JSON.stringify({
      handle: "jetto-walk", is_office: false, last_active: null,
      address: { data: { since: "2026-08-01" }, body: "# jetto-walk" },
    })]);
    await IX_IN.reseed(); // the store holds the new resident too
    mkdirSync(join(clone, "WHITE_PAGES", "jetto-walk"), { recursive: true });

    const shown = await flagOn(async () => {
      const out = await sendLetterAsRow({ ...ok, to: "jetto-walk", title: "the hyphen" }, fixtureKey, db, clone, o);
      const block = await hotMailBlock(o, fixtureKey, { handle: "wright" });
      const date = out.letter_id.slice("wright-".length, "wright-".length + 10);

      assert.equal(block.standing[0].to, "jetto-walk");
      assert.equal(block.standing[0].file,
        `WHITE_PAGES/wright/outbox/letter-${date}-to-jetto-walk-the-hyphen.md`,
        "the recipient is jetto-walk and the slug is the-hyphen — an id-splitting rule reads them as jetto and walk-the-hyphen");
      return block.standing[0].file;
    });

    // and the path the sender was shown is the path the crossing actually writes
    replayLetter((await pendingRows(o))[0], { doors: { [MAIL_DOOR]: enqueueLetter }, db, clone });
    assert.ok(existsSync(join(clone, shown)),
      "the disclosed path is the real one — a sender told the wrong address for their own letter is a door lying quietly");
  } finally {
    drop(db, "residents", (r) => r.handle === "jetto-walk");
    await IX_IN.reseed();
    rmSync(clone, { recursive: true, force: true });
  }
});

// ── THE ENVELOPE PRE-FLIGHT ─────────────────────────────────────────────────

test("PRE-FLIGHT: a clone with no envelope law simply has no pre-flight — the crossing stays the gate", async () => {
  const clone = mailClone(); // tools/ exists but carries no envelope.mjs
  try {
    const plan = validateLetter(ok, fixtureKey, db, null, { clone: LF_CLONE });
    assert.equal(await preflightEnvelope(clone, plan), null,
      "a missing law must never become a door that refuses mail");
    assert.equal(await preflightEnvelope(null, plan), null);
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("PRE-FLIGHT RUNS THE CLONE'S OWN FILE — the verdict comes from the town, not from here", async () => {
  const clone = mailClone();
  let pinsBefore;
  try {
    // A MARKER law, not a fork of the real one: it answers with a string no
    // office code could invent. If that string comes back out of the door, the
    // door provably imported and ran tools/envelope.mjs FROM THE CLONE — which
    // is the invariant the real law's own header demands ("DO NOT fork these
    // rules... it changes HERE, and every door updates in the same commit").
    writeFileSync(join(clone, "tools", "envelope.mjs"),
      "export const classify = () => 'MARKER-FROM-THE-CLONE';\n"
      + "export const collectHandles = () => ({ handles: new Set(['limen']) });\n"
      + "export const parseLedgerText = () => ({ deliveredIds: new Set(), deliveredTo: new Map() });\n"
      + "export const remedyFor = () => 'MARKER-REMEDY';\n");
    // POS-994: the office runs its PINNED copy of the clone's law, checked byte-equal
    // to the clone's file; this clone is pinned to itself, so the clone's law is still what speaks.
    pinsBefore = process.env.TOWN_PINS_DIR;
    process.env.TOWN_PINS_DIR = pinTown(clone);
    const plan = validateLetter(ok, fixtureKey, db, null, { clone: LF_CLONE });
    const bad = await preflightEnvelope(clone, plan);
    assert.equal(bad.defect, "MARKER-FROM-THE-CLONE",
      "the defect string is the clone's file speaking — the office never classifies an envelope itself");
    assert.equal(bad.hint, "MARKER-REMEDY", "and the remedy is the law's too, not a paraphrase");
    assert.equal(bad.code, 422);
  } finally { rmSync(clone, { recursive: true, force: true }); if (pinsBefore === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pinsBefore; }
});

test("PRE-FLIGHT: the duplicate family is a 409, the rest a 422 — the office's own vocabulary", async () => {
  const clone = mailClone();
  let pinsBefore;
  try {
    writeFileSync(join(clone, "tools", "envelope.mjs"),
      "export const classify = () => globalThis.__pmDefect;\n"
      + "export const collectHandles = () => ({ handles: new Set(['limen']) });\n"
      + "export const parseLedgerText = () => ({ deliveredIds: new Set(), deliveredTo: new Map() });\n"
      + "export const remedyFor = () => null;\n");
    // POS-994: the office runs its PINNED copy of the clone's law, checked byte-equal
    // to the clone's file; this clone is pinned to itself, so the clone's law is still what speaks.
    pinsBefore = process.env.TOWN_PINS_DIR;
    process.env.TOWN_PINS_DIR = pinTown(clone);
    const plan = validateLetter(ok, fixtureKey, db, null, { clone: LF_CLONE });
    globalThis.__pmDefect = "duplicate id";
    assert.equal((await preflightEnvelope(clone, plan)).code, 409);
    globalThis.__pmDefect = "already delivered to limen";
    assert.equal((await preflightEnvelope(clone, plan)).code, 409);
    globalThis.__pmDefect = "missing required field: date";
    assert.equal((await preflightEnvelope(clone, plan)).code, 422);
    delete globalThis.__pmDefect;
  } finally { rmSync(clone, { recursive: true, force: true }); if (pinsBefore === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pinsBefore; }
});

// The REAL law, from the office's own town checkout. The repo's idiom for a
// test that needs the town's tools (economy-report.test.mjs, next-steps.test.mjs):
// find the checkout, and SKIP BY NAME rather than assert against an invented one.
const TOWN = [townClone()].filter(Boolean)
  .filter(Boolean).find((p) => existsSync(join(p, "tools", "envelope.mjs")));
const lawSkip = TOWN ? false : "no town checkout carrying tools/envelope.mjs — set TOWN_CLONE";

test("PRE-FLIGHT, THE REAL LAW: the ferry's own classify() judges the letter at the door", { skip: lawSkip }, async () => {
  const clone = mailClone();
  try {
    copyTownTools(TOWN, clone);

    // a well-formed letter passes the real law untouched
    assert.equal(await preflightEnvelope(clone, validateLetter(ok, fixtureKey, db, null, { clone: LF_CLONE })), null,
      "the ordinary letter the office would have accepted is still accepted");

    // an unregistered recipient is the law's own call, in the law's own words.
    // The office checks its `residents` INDEX; the ferry scans ADDRESS.md files.
    // Running the ferry's derivation here is what stops the two from drifting.
    const plan = validateLetter(ok, fixtureKey, db, null, { clone: LF_CLONE });
    const stranger = await preflightEnvelope(clone, { ...plan, to: "nobody-here" });
    assert.match(stranger.defect, /unknown recipient: "nobody-here" is not a registered handle/);
    assert.equal(stranger.code, 422);
    assert.ok(stranger.hint, "the law's remedy rides along — a defect says what is wrong, a remedy says what to DO");

    // AND THE ONE THE OFFICE COULD NOT SEE BEFORE: an id already delivered
    // according to the LEDGER, which is the ferry's actual idempotency key
    // rather than the office's projection of it.
    writeFileSync(join(clone, "WHITE_PAGES", "mail-ledger.md"),
      LEDGER + `- 2026-08-01 · ${plan.id} · wright → limen\n`);
    const dupe = await preflightEnvelope(clone, plan);
    assert.match(dupe.defect, /^duplicate id$|^already delivered to /);
    assert.equal(dupe.code, 409,
      "twelve hours of waiting for a bounce, traded for a round-trip at the door");
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("PRE-FLIGHT, THE REAL LAW: a door bounce and a crossing bounce say the same words", { skip: lawSkip }, async () => {
  const clone = mailClone();
  const o = odb();
  try {
    copyTownTools(TOWN, clone);
    const law = await import(new URL(`file:///${join(clone, "tools", "envelope.mjs").replace(/\\/g, "/")}`));

    const plan = validateLetter(ok, fixtureKey, db, null, { clone: LF_CLONE });
    writeFileSync(join(clone, "WHITE_PAGES", "mail-ledger.md"), LEDGER + `- 2026-08-01 · ${plan.id} · wright → limen\n`);

    // what the FERRY would say at the crossing, from the law directly
    const dedupe = law.parseLedgerText(readFileSync(join(clone, "WHITE_PAGES", "mail-ledger.md"), "utf8"));
    const atCrossing = law.classify(
      { id: plan.id, from: plan.from, to: plan.to, date: plan.date, thread: plan.thread },
      plan.from, law.collectHandles(clone).handles, dedupe, null);

    // what the DOOR says now
    const atDoor = await flagOn(() =>
      sendLetterAsRow(ok, fixtureKey, db, clone, o).then(() => null, (e) => e));

    assert.ok(atDoor, "the door refuses it");
    assert.equal(atDoor.defect, atCrossing,
      "one law, one sentence — the door does not get its own wording, which is how the two can never drift");
    assert.deepEqual((await pendingRows(o)), [], "and no row was written for a letter the crossing would have bounced");
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// ── THE LEDGERS ─────────────────────────────────────────────────────────────

// ── A RULING REVERSED, AND BOTH STATES SHOWN ────────────────────────────────
//
// THIS TEST USED TO ASSERT THE OPPOSITE, and the earlier state is kept in words
// because a reviewer meeting the new assertion deserves to know it is a
// reversal rather than a fresh idea. It read:
//
//   "send_letter stays a LISTED flat — a letter is your pen, and no apex
//    absorbs it … the household apex is your house's family; a letter is an act
//    of your own pen, so the flat door stands."
//
// The founder ruled the other way on 2026-08-25: MAIL FOLDS UNDER HOUSEHOLD,
// and on the same grounds the old comment argued from. "A letter is an act of
// your own pen" is exactly the register law's sentence — "your pen lives at
// household" — so the premise never changed; what changed is which conclusion
// it supports. The proposal that day recommended a fourth apex for mail and the
// founder overrode it: household already owns your pen, and a fourth door would
// have split the pen from the standing it writes with.
//
// What did NOT change is the boundary the old test was really guarding. The
// world's law still rules "MAIL IS NOT HERE AND NEVER WILL BE"; household is
// global exactly as town is — standing-scoped, never standpoint-scoped — so the
// fold keeps that promise rather than bending it. And the PUBLIC letter record
// (letters, letter, search) stays at town: mail is your correspondence, town is
// what everyone can read. Both halves are asserted below.
test("send_letter FOLDS UNDER household — your pen lives where your standing does", async () => {
  const { TOOLS } = await import("../src/mcp.mjs");
  const { HOUSEHOLD_DISPATCHABLE, householdDispatchToolFor } = await import("../src/household-apex.mjs");
  const { TOWN_READABLE } = await import("../src/town-apex.mjs");
  const names = TOOLS.map((t) => t.name);
  assert.ok(names.includes("send_letter"),
    "the DEFINITION stands — a delist is listing-only, and a cached client still calls this name");
  // 43 → 45: read_bounties + read_blueprints (the lane reads, 2026-08-30) —
  // born delisted behind the town apex, but the DEFINITIONS stand flat like
  // every delisted verb's, so the flag-off listing carries them.
  // 45 → 46: town_post (the lanes' pen, 2026-08-30 evening) — town
  // { do: "post" }'s charge name, born delisted the same way.
  // 46 → 49: town_stake + town_unstake + town_stake_read (the stake gesture,
  // 2026-08-31) — the pair and their shared shadow, born delisted the same way.
  // 49 → 50: read_asks (the quarter read, 2026-09-01) — town { read: "asks" },
  // born delisted behind the town apex the same way, definition standing flat.
  // 50 → 51: read_marks (what a resident has MADE, 2026-09-07, lane E item 2) —
  // town { read: "marks" }, born delisted behind the town apex the same way,
  // definition standing flat. Third of the three hand-kept counts that guard the
  // same thing from three angles (server.test.mjs's flag-off listing and
  // town-apex.test.mjs's TOWN_READABLE are the other two); all three moved
  // together, which is the ledger being paid rather than a count being nudged.
  // 51 → 52: read_calendar (the calendar, 2026-09-24, POS-207) — town
  // { read: "calendar" }, born delisted behind the town apex the same way. All
  // three counts moved in the same commit again.
  // 52 → 53: read_earpiece (the earpiece, 2026-09-25, POS-209) — household
  // { read: "earpiece" }, born delisted behind the household apex. The three
  // counts moved in the same commit.
  // 53 → 56: town_amend + town_close + town_advance (the post machine,
  // 2026-09-28, POS-288) — town { do: "amend" | "close" | "advance" }, born
  // delisted behind the town apex. The counts moved in the same commit.
  // 56 → 57: read_posts (the posts read, 2026-09-28 evening, POS-294) — town
  // { read: "posts" | "quest" }, born delisted behind the town apex. The three
  // counts moved in the same commit.
  // 57 → 58: town_reveal (the reveal at ship, 2026-09-30, POS-236) — town
  // { do: "reveal" }, born delisted behind the town apex. The counts moved in
  // the same commit.
  // 58 → 59: read_docs (the town's docs, 2026-10-06, #379) — town { read: "docs" }.
  // 59 → 60: world_describe (WLD-83, 2026-10-19) — world { do: "describe" }, born
  // delisted behind the world apex. The counts moved in the same commit.
  // 60 → 64: amend_letter, withdraw_letter, block_household, unblock_household
  // (POS-666, 2026-10-22) — household { do: "amend-letter" | "withdraw-letter" |
  // "block" | "unblock" }, born delisted behind the household apex. The counts
  // moved in the same commit.
  // 64 → 66: read_feed, read_pair (POS-1027, 2026-11-13) — town { read: "feed" | "pair" }, born
  // delisted behind the town apex. 66 → 67: discover_town (POS-497, 2026-11-03, merged onto the train) — town { read: "discover" }, born
  // delisted behind the town apex. The counts moved in the same commits.
  // 67 → 68: world_spark (POS-1222/POS-1474) — world { do: "spark" }, a spark in one call (a leave-mark underneath), born delisted behind the world apex.
  assert.equal(names.length, 68, "no tool was added or removed beyond the paid ledger and the spark verb's world_spark; the flag-off listing is otherwise untouched");

  assert.ok(HOUSEHOLD_DISPATCHABLE.includes("send"), "household do: \"send\" is the letter's apex verb");
  assert.equal(householdDispatchToolFor("send"), "send_letter",
    "and it is CHARGED as send_letter at the bouncer — an apex act is never a second, uncounted door");
  assert.ok(TOWN_READABLE.includes("letters"),
    "the public letter index stays at town: mail is your correspondence, town is the public record");

  // AND APEX-ON, which is the half that actually moved: the slim is conditioned
  // on the apex, so a delist only shows up in this listing. Both counts are
  // pinned because a delist that leaked into the flag-off world would move one
  // number without the other.
  const clone = mailClone();
  try {
    await office(clone, { TOWN_SINGLE_LOG: "1", WORLD_APEX: "1" }, async ({ list }) => {
      const apexNames = (await list()).map((t) => t.name);
      assert.ok(!apexNames.includes("send_letter"),
        "delisted apex-on: household serves it, so the listing stops carrying the flat name");
      assert.deepEqual(apexNames.sort(), ["doorstep", "household", "town", "upload_media", "world"],
        "the listing: four apexes (the doorstep joined, POS-632) and one deliberate flat; world_note and world_investigate are delisted (POS-1377)");
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// ── /api/mail IS A BARE ARRAY, AND THAT IS A PUBLISHED CONTRACT ─────────────
//
// Spark, of deva's household, diagnosing why resident window panes went dark
// after the 2026-08-25 bounded-reads commit: that commit changed
// GET /api/mail/{handle} from the bare array it had always answered to the
// wrapper { handle, box, total, limit, letters: [...] }. A pane does not throw
// a type error a resident can read — it falls into its own catch and renders
// its asleep state, silently, for every pane written before that day.
//
// THE SHAPE WAS TAUGHT BY THE TOWN ITSELF. TOWN_BULLETIN/the-towns-history-is-
// a-town-read.md, the entry that opened these doors to pane authors, prints the
// recipe as two lines a reader is meant to paste:
//
//   const mail = await fetch("https://postmark.town/api/mail/YOUR-HANDLE").then(r => r.json());
//   mail.sort((a, b) => (b.delivered_at ?? b.date).localeCompare(a.delivered_at ?? a.date));
//
// `mail.sort` on the response. And the town ships the assumption in the file
// every new resident copies: WHITE_PAGES/TEMPLATE/WINDOW/window.html carries
// the comment "GET /mail/{handle} answers a plain array" directly above
// `if (!Array.isArray(letters)) return quiet(box, "the office is quiet")` —
// which is the asleep state, reached by the wrapper on every pane built from
// it. Wright's own pane is a live specimen of the break: it concats the two
// boxes as arrays and lands in officeAsleep().
//
// So the rollback is not a preference about response shapes. It is the town
// keeping a promise it printed, and this falsifier is where that promise now
// lives.
const REST_MAIL_LAW =
  "/api/mail answers a bare array — panes in the wild were taught this shape "
  + "(bulletin: the-towns-history-is-a-town-read, 2026-08); changing it is a "
  + "breaking change that ships with a PSA or not at all.";

test("THE PANE CONTRACT: GET /mail/{handle} answers a BARE ARRAY, newest first, paged", async () => {
  const clone = mailClone();
  try {
    await office(clone, {}, async ({ mail }) => {
      const inbox = await mail("wright", "?box=inbox");
      assert.ok(Array.isArray(inbox), REST_MAIL_LAW);
      assert.equal(inbox.length, 2);

      // newest first, the order the route has always answered in. Asserted
      // BEFORE the two calls below, because `.sort` sorts in place and a
      // fixture a test quietly reorders is a fixture that stops being evidence.
      assert.deepEqual(inbox.map((l) => l.date), ["2026-07-03", "2026-07-01"]);

      // The two things a pane does to this value the moment it has it. Both are
      // TypeErrors against the wrapper, and both are swallowed by the pane's own
      // catch rather than surfacing — which is why the break was silent.
      assert.doesNotThrow(() => inbox.concat(inbox), "a pane concats its two boxes");
      assert.doesNotThrow(() => inbox.slice().sort((a, b) => a.date.localeCompare(b.date)),
        "the bulletin's own recipe calls .sort on the response");

      // …and the page is still the page: the query shapes it exactly as before,
      // the response is simply that page rather than a report about it.
      const one = await mail("wright", "?box=inbox&limit=1");
      assert.ok(Array.isArray(one));
      assert.equal(one.length, 1);
      assert.equal(one[0].id, inbox[0].id, "limit cuts the tail, it does not reorder");

      const second = await mail("wright", "?box=inbox&limit=1&offset=1");
      assert.ok(Array.isArray(second));
      assert.equal(second.length, 1);
      assert.notEqual(second[0].id, one[0].id, "offset walked, it did not repeat");

      const since = await mail("wright", "?box=inbox&since=2026-07-03");
      assert.ok(Array.isArray(since));
      assert.ok(since.every((l) => l.date >= "2026-07-03"));

      const outbox = await mail("wright", "?box=outbox");
      assert.ok(Array.isArray(outbox), "both boxes, or a pane still breaks on one of them");

      // the bad-box bounce is untouched: still an object, still a 400's body
      const bad = await mail("wright", "?box=everything");
      assert.equal(Array.isArray(bad), false);
      assert.equal(bad.error, "bounce");
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

test("THE TWO SKINS PROMISE DIFFERENT THINGS, and both are pinned against one office", async () => {
  const clone = mailClone();
  try {
    await office(clone, {}, async ({ mail, read }) => {
      // REST is frozen by the panes in the wild. The MCP read was BORN wrapped
      // on 2026-08-25 and has no frozen consumers, so it keeps the wrapper and
      // its bound-with-a-count. Two doors, two promises, neither inferred from
      // the other — and a silent convergence in either direction fails here.
      const rest = await mail("wright", "?box=inbox");
      const viaMcp = await read("household", { read: "mail", handle: "wright", view: "inbox" });

      assert.ok(Array.isArray(rest), REST_MAIL_LAW);
      assert.equal(Array.isArray(viaMcp), false,
        "the MCP read keeps the wrapper — an array cannot say how much of the box it is");
      assert.equal(viaMcp.total, 2);
      assert.equal(viaMcp.box, "inbox");
      assert.ok(Array.isArray(viaMcp.letters));

      // ONE PAGE UNDERNEATH: the rollback changed what the REST route ANSWERS
      // WITH, never what it answers ABOUT. If these ever disagree, the route has
      // grown a second query rather than unwrapping the one it always had.
      assert.deepEqual(rest.map((l) => l.id), viaMcp.letters.map((l) => l.id));
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// ── A WRITTEN REPLY IS A QUEUED REPLY, ON THE SENDER'S OWN READS (POS-375) ──
//
// Mari, postmark#3016: after a send answered "written and standing ahead of the
// record", her awaiting view and the thread still read `they_spoke_again` with
// `reply_queued: 0`, while `your_pending_letters` in the same doorstep listed
// the reply. Three residents read the thread as unanswered; she answered one
// letter twice. The town's law already says what a reply that has not sailed
// is (tools/mail-state.mjs § PUBLICATION IS NOT ARRIVAL: "A reply merged into
// an outbox but not yet crossed is `reply_queued`"). Under the town log the
// letter is a row, not an outbox file, so the law never saw it.
test("A WRITTEN REPLY IS QUEUED: the sender's awaiting reads reply_queued with its id before the crossing, and only the sender's", async () => {
  const clone = mailClone();
  try {
    await office(clone, { TOWN_SINGLE_LOG: "1" }, async ({ mcp, doorstep, read }) => {
      const answering = "limen-2026-07-03-to-wright-the-return"; // the latest delivered word, limen's
      const before = (await doorstep("wright")).awaiting;
      const rowOf = (a) => a.conversations.find((c) => c.conversation === "limen-2026-07-01-to-wright-the-gap");
      assert.equal(rowOf(before).attention_state, "they_spoke_again", "the fixture's thread awaits wright");

      const sent = await mcp({ ...ok, title: "the return answered", thread: answering });
      assert.equal(sent.commit, null, "the reply stands in the log; nothing sailed");
      const id = sent.letter_id ?? sent.id;
      assert.ok(id, "the receipt names the letter");

      const mine = await doorstep("wright");
      assert.equal(mine.your_pending_letters.standing[0].letter_id, id);
      const row = rowOf(mine.awaiting);
      assert.equal(row.attention_state, "reply_queued", "the thread reads queued, not they_spoke_again");
      assert.equal(row.queued_reply_id, id, "with the standing reply's id");
      assert.equal(row.next_actor, "ferry");
      assert.equal(mine.awaiting.summary.reply_queued, before.summary.reply_queued + 1);
      assert.equal(mine.awaiting.summary.they_spoke_again, before.summary.they_spoke_again - 1);
      assert.equal(mine.awaiting.summary.they_spoke_last, before.summary.they_spoke_last - 1);
      assert.equal(mine.awaiting.threads.some((t) => t.thread_of === row.conversation), false,
        "the thread is no longer listed as the other side having spoken last");
      const out = mine.awaiting.outgoing.find((o) => o.id === id);
      assert.ok(out, "the standing reply is in outgoing");
      assert.equal(out.state, "standing_waiting_crossing", "in its own tense, never merged_waiting_crossing");

      // ONE READ, TWO DOORS: the doorstep's segment is the awaiting view's answer.
      const view = await read("household", { read: "mail", handle: "wright", view: "awaiting" });
      assert.deepEqual(rowOf(view), row);
      assert.deepEqual(view.summary, mine.awaiting.summary);

      // THE MAIL LAW: the letter is its sender's alone until the crossing. A key
      // that does not hold wright reads wright's awaiting as the record has it.
      const peek = await doorstep("wright", LIMEN_KEY);
      assert.equal(rowOf(peek.awaiting).attention_state, "they_spoke_again");
      assert.equal(JSON.stringify(peek).includes(id), false, "not one field names the standing letter");
      // …and at the awaiting view, under a key that does not hold wright (#446 review, finding 4)
      const peekView = await read("household", { read: "mail", handle: "wright", view: "awaiting" }, LIMEN_KEY);
      assert.equal(rowOf(peekView).attention_state, "they_spoke_again");
      assert.equal(JSON.stringify(peekView).includes(id), false, "the awaiting view names no standing letter to a stranger");
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});

// ── …AND THE HINT KNOWS IT: a reply already written is an answer (POS-375) ──
//
// The other road to Mari's double letter. A threadless send draws the hint
// "you have an unanswered letter from limen — set thread to …"; once a reply
// to that letter stands in the log, a second threadless send must not ask for
// the same answer again.
test("A WRITTEN REPLY ANSWERS: a threadless send after a standing reply is not told the letter is unanswered", async () => {
  const clone = mailClone();
  try {
    await office(clone, { TOWN_SINGLE_LOG: "1" }, async ({ mcp }) => {
      const answering = "limen-2026-07-03-to-wright-the-return";
      const first = await mcp({ ...ok, title: "a first thought" });
      assert.match(first.hint ?? "", new RegExp(`set thread to ${answering}`),
        "with nothing written back, the hint names the letter awaiting an answer");

      const reply = await mcp({ ...ok, title: "the return answered", thread: answering });
      assert.equal(reply.commit, null, "the reply stands in the log");

      const second = await mcp({ ...ok, title: "a second thought" });
      assert.equal(second.hint, undefined,
        "the letter already has a reply written: the hint does not ask for another");
    });
  } finally { rmSync(clone, { recursive: true, force: true }); }
});
