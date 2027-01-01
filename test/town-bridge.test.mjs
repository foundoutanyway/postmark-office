// town-bridge.test.mjs — POS-44 wave 4: the ferry bridge, the parity of the
// two skins' hot tense, and the consent door's freeze gate.
//
//   node --test test/town-bridge.test.mjs
//
// Every falsifier here QUOTES the law it asserts, verbatim, from the surface
// that owns it. A test that paraphrases a law is a test of the paraphrase.
//
// The one thing this file exists to prove is that the town log now has a LIVE
// CONSUMER. Waves 1-3 each built a drain half and left it uncalled outside a
// test; a suite that only kept testing those halves would go on being green
// while the record never moved.

import { stageEngine } from "./helpers/drain-pen.mjs"; // #2040: fixtures get a real ledger pen; POS-994: and the pinned stand-in engine
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";

import { fixtureTown, seedLetterFields } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { runTownDrain, townLockHeld, TOWN_DOORS, drainLine } from "../src/town-bridge.mjs";
import {
  appendTownJournal, ensureTownJournal, pendingRows, townDrainCursor,
  TOWN_CLASSES, TOWN_DRAIN_CURSOR,
} from "../src/town-journal.mjs";
import { openOauthDb, householdFor } from "../src/oauth.mjs";
import { harborGated } from "../src/harbor-gate.mjs";
import { __setPoolForTest } from "../src/world2-acts.mjs";
import { PAPER_ACTS } from "../src/town-updates.mjs";
import { MAIL_ACT, MAIL_DOOR } from "../src/town-mail.mjs";
import { letterDate, outboxRelPath, penCommit, penTransaction, NOT_LANDED } from "../src/write.mjs";
import { declareStanceViaOffice } from "../src/world-stance.mjs";
import { worldFreezeBounce } from "../src/freeze.mjs";
import { TOOLS } from "../src/mcp.mjs";
import { withRecordFrom, poolFromClone, RECORD_ON } from "./registry-pool-stub.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs"; // POS-352: static keys are store rows

// The town index this file's offices read: a store seeded from each fixture
// office.db (POS-268, office-under-test.mjs). Stopped when the file is done.
const STORES = [];
const storeFor = async (town) => { const x = await indexStore(town); STORES.push(x); return x.env; };
test.after(async () => { for (const x of STORES) await x.stop(); });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

delete process.env.TOWN_PUSH; // belt and braces: nothing here may leave the machine

/**
 * A source file as flowing prose, so a quoted law can be matched against the
 * comment that states it.
 *
 * The laws below are quoted VERBATIM from the modules that own them, and those
 * modules wrap their comments at 78 columns behind `//` and ` * ` markers — so
 * a raw substring search would fail on the line break rather than on the law
 * having changed, which is the worst kind of red. Strip the markers, collapse
 * the whitespace, and the sentence is either still there or it is not.
 */
const prose = (rel) => readFileSync(join(ROOT, rel), "utf8")
  .replace(/^\s*(\/\/|\*)/gm, " ")
  .replace(/\s+/g, " ");

/** …and the law itself, collapsed the same way, so the two are comparable. */
const says = (rel, law, why) => assert.ok(prose(rel).includes(law.replace(/\s+/g, " ")), why);

// ── THE LAWS THIS FILE ASSERTS, quoted from the surfaces that own them ──────

// src/town-drain.mjs § writeTownDrain, on why the cursor moves last. This is
// the ordering the bridge is built around and the one it could most easily get
// wrong, because getting it wrong is invisible until a crash.
const CURSOR_LAST_LAW =
  "The ferry commits and pushes first; a cursor moved before the record is durable is the one ordering that can lose a household";

// src/town-journal.mjs § why it is its own table — the founder's ruling the
// two-log split was made on, and the reason the invoker refuses a class it has
// no replay for instead of skipping past it.
const ONE_LOG_ONE_CONSUMER_LAW = "the-atomic-drain's law is one log, one consumer";

// src/doorstep-bundle.mjs § the doorstep's mail block — the sentence that makes
// the hot tense a property of the town rather than of your client. It was
// written for `your_pending_letters` and it is exactly as true of
// `your_pending_edits`, which is what made the missing half a defect rather
// than a gap.
//
// THE LAW MOVED WITH ITS BLOCK, 2026-08-25. It lived in src/server.mjs while
// that file carried its own copy of the garnish sequence; the bundle refactor
// gave the three doorstep doors ONE implementation, so the block — and its law
// — now live in doorstep-bundle.mjs. The assertion follows the block rather
// than the filename, which is the whole point of quoting a law at the surface
// that owns it: if this ever fails, either the law was deleted or the block
// moved again, and both are things a reviewer must be told about.
const BOTH_SKINS_LAW =
  "a disclosure that depended on which skin you read from would make the tense a property of your client rather than of the town";

// ── fixtures ────────────────────────────────────────────────────────────────

const db = fixtureTown();
// The checks this file calls in-process read their town index from a store
// seeded from this fixture (POS-268, office-under-test.mjs).
const IX_IN = await indexStore(db);
const IX_IN_RESTORE = await IX_IN.useInProcess();
test.after(async () => { await IX_IN_RESTORE(); await IX_IN.stop(); });

/**
 * A log in the shape the LIVE office actually has it: openOauthDb's own five
 * tables and nothing else.
 *
 * This is deliberately NOT the hand-built `:memory:` db the wave 1-3 fixtures
 * use, which create `meta` themselves. That convenience is what hid the wave-4
 * bug — see F6.
 *
 * IT LIVES OUTSIDE THE CLONE, in its own directory, and that is load-bearing
 * for F3 rather than tidiness: a db file inside the town clone is picked up by
 * `git add -A`, and its bytes change every time the cursor moves — so the
 * byte-identical assertion would fail on the LOG rather than on the record, and
 * fail every time, for a reason that has nothing to do with the drain. On the
 * box these are two different trees anyway (/srv/postmark-office vs the clone).
 */
const odbHomes = [];
function liveShapeOdb() {
  const dir = tempDir("pm-odb-home-");
  odbHomes.push(dir);
  return openOauthDb(join(dir, "oauth.db"));
}
const dropOdbHomes = () => { for (const d of odbHomes.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); };

/** A town clone with the rooms the doors write into, under git so the pen can commit. */
function townClone({ handles = ["wright", "limen"] } = {}) {
  const dir = tempDir("pm-bridge-");
  for (const h of handles) {
    mkdirSync(join(dir, "WHITE_PAGES", h, "outbox"), { recursive: true });
    mkdirSync(join(dir, "WHITE_PAGES", h, "inbox"), { recursive: true });
    mkdirSync(join(dir, "WHITE_PAGES", h, "HOME"), { recursive: true });
    writeFileSync(join(dir, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\ngithub: gh-${h}\nsince: 2026-01-01\n---\n\n# ${h}\n`);
  }
  mkdirSync(join(dir, "tools"), { recursive: true });
  writeFileSync(join(dir, "tools", "households.json"), JSON.stringify({ schema_version: 1, households: {} }, null, 2) + "\n");
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), "# the mail ledger\n\n- 2026-07-01 · a-line · someone → someone\n");
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "# the stamp ledger\n\n- 2026-08-01 · registry: someone = hh:elsewhere\n");
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  stageEngine(dir); // POS-994: the clone carries the stand-in engine the pins vouch for
  seedLetterFields(dir); // POS-1165: and the reviewed shared field policy
  git("init", "-q");
  // the bytes a door writes are the bytes the clone holds: a Windows checkout
  // must not turn the batch's fast-forward into a CRLF rewrite (the box never does)
  git("config", "core.autocrlf", "false");
  git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  return dir;
}

const key = { household: "keemin", handles: new Set(["wright"]), ghId: "42", ghLogin: "keeminlee" };

/** The three classes, one row each, in the order a crossing would find them. */
async function seedThreeClasses(o) {
  const join_ = await appendTownJournal(o, {
    cls: "join", act: "declare-household", household: "newcomers", handle: "newcomer",
    ghId: "777", ghLogin: "newcomer-gh",
    payload: { household: "Newcomers", card: "A newcomer's card." },
  });
  const update = await appendTownJournal(o, {
    cls: "update", act: "home", household: "keemin", handle: "wright",
    ghId: "42", ghLogin: "keeminlee",
    payload: { args: { handle: "wright", body: "A home written by the drain, not the door." } },
  });
  return { join_, update };
}

/** A letter row carrying the pen's own computed identity, exactly as logLetter writes it. */
// `date` DEFAULTS TO THE DOOR'S OWN ANSWER, not to a literal. It used to be
// pinned at "2026-08-24" and that pin decayed the moment the calendar moved:
// `validateLetter` dates a letter from the live clock in the town's timezone, so
// the row this seeded disclosed an AUGUST path while the door wrote today's
// file. Every test here survived that except the one that exercises the drain's
// resume check, which looked for the August path, missed, replayed the letter
// and got a 409 back instead of `already: true`. Green on 2026-08-24, red every
// day since. `letterDate()` is the door's own derivation, exported so this
// fixture can ASK rather than re-spell — the same rule `enqueueLetter` already
// states about the path ("two spellings of it would be two things that can
// drift"). Pass an explicit date only to test a date, never to name today.
async function seedLetter(o, { from = "wright", to = "limen", title = "a fine hat", date = letterDate(), slug = "a-fine-hat" } = {}) {
  const id = `${from}-${date}-to-${to}-${slug}`;
  return await appendTownJournal(o, {
    cls: "letter", act: MAIL_ACT, household: "keemin", handle: from,
    ghId: "42", ghLogin: "keeminlee",
    payload: {
      args: { from, to, title, thread: "new", body: `${to} —\n\nA letter the drain will materialize.` },
      id, file: outboxRelPath(from, date, to, slug),
    },
  });
}

const outboxFiles = (clone, h) => {
  const d = join(clone, "WHITE_PAGES", h, "outbox");
  return existsSync(d) ? readdirSync(d).sort() : [];
};
const inboxFiles = (clone, h) => {
  const d = join(clone, "WHITE_PAGES", h, "inbox");
  return existsSync(d) ? readdirSync(d).sort() : [];
};
const ledgerOf = (clone) => readFileSync(join(clone, "WHITE_PAGES", "mail-ledger.md"), "utf8");
/** The whole working tree as one hash — the only honest way to say "byte-identical". */
const treeHash = (clone) => {
  execFileSync("git", ["-C", clone, "add", "-A"], { encoding: "utf8" });
  return execFileSync("git", ["-C", clone, "write-tree"], { encoding: "utf8" }).trim();
};

// ASYNC-AWARE SINCE POS-158. `return fn()` handed back a promise and the
// `finally` then cleared the flag while the work was still running — a teardown
// racing the thing it tears down, which fails somewhere else entirely.
const flagOn = async (fn) => {
  process.env.TOWN_SINGLE_LOG = "1";
  try { return await fn(); } finally { delete process.env.TOWN_SINGLE_LOG; }
};

// Every run in this file is "under the lock" unless a falsifier says otherwise:
// the guard is proven on its own below, and threading a real flock through
// every other test would be asserting the platform in twelve places.
const HELD = () => true;
const silent = () => {};
// POINTED AT THE RECORD, AND AWAITED (POS-158). A crossing reads the town's
// registry from the store and writes its membership rows there, so the helper
// seeds the store from whatever registry the clone already holds — the same
// fixture these tests were already writing — and awaits the drain. Without it
// every crossing here would answer "the record is unreachable" and defer every
// row, which is correct behaviour answering the wrong question.
// THE BLOCKS ARE ASKED OF THE STORE (POS-666), and the registry stub models
// the registry, not 083's table: its pen pool dials a host that is not there,
// which the drain rightly reads as "cannot say" and holds every letter. So the
// crossings here stand no block unless a falsifier says otherwise (§ POS-666 below).
const NO_BLOCKS = async () => new Set();
const run = (o, over = {}) => withRecordFrom(over.clone, () => runTownDrain(o, { db, doors: TOWN_DOORS, lockHeld: HELD, log: silent, stopsFor: NO_BLOCKS, ...over }));

// ═══════════════════════════════════════════════════════════════════════════
// F0 · THE DRAIN SPEAKS THE TOWN'S CLOCK — found live 2026-08-30 (the gift
// blackout): the 00:00Z crossing stamped registry lines with the UTC day
// (tomorrow, in town time) while the same crossing's mints carried the town
// day, and the forward-dated gate then refused every town-dated writer until
// midnight ET. The drain's default date must be TOWN_TZ's day, like every
// other dated writer in this repo.
// ═══════════════════════════════════════════════════════════════════════════

test("F0 · AT THE BOUNDARY INSTANT the drain stamps the TOWN day, never the wire's", async () => {
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      // 2026-08-31T00:22Z is 8:22 PM EDT on 08-30 — the exact instant the live
      // bug fired. The UTC derivation this falsifier retired said 2026-08-31.
      const r = await run(o, { clone: "unused-no-rows", now: Date.UTC(2026, 7, 31, 0, 22) });
      assert.equal(r.ran, true);
      assert.equal(r.drained, 0, "an empty log drains nothing — the date is the whole assertion");
      assert.equal(r.date, "2026-08-30", "the town day, from TOWN_TZ");
      assert.notEqual(r.date, "2026-08-31", "…never the UTC day that armed the gift blackout");
    });
  } finally { o.close?.(); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F1 · THE BRIDGE DRAINS ALL THREE CLASSES — the town log gets a live consumer
// ═══════════════════════════════════════════════════════════════════════════

test("F1 · THE LIVE CONSUMER: one call settles a join, a paper act and a letter", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await seedThreeClasses(o);
      await seedLetter(o);
      const head = (await pendingRows(o)).at(-1).seq;

      const r = await run(o, { clone, date: "2026-08-24" });

      assert.equal(r.ran, true);
      assert.equal(r.refused, undefined);
      assert.deepEqual(r.counts, { join: 1, update: 1, letter: 1 },
        "all three classes wave 1-3 built are drained by one caller — that is what wave 4 IS");

      // the JOIN reached the record: the pen lane's own three files
      assert.ok(existsSync(join(clone, "WHITE_PAGES", "newcomer", "ADDRESS.md")),
        "a join row becomes a white-pages address");
      assert.deepEqual(r.settled, ["newcomer"]);
      assert.match(r.commit, /^[0-9a-f]{40}$/, "the join files are the bridge's own bytes, so the bridge commits them");

      // the PAPER ACT reached the record, through the door itself
      const home = readFileSync(join(clone, "WHITE_PAGES", "wright", "HOME", "HOME.md"), "utf8");
      assert.match(home, /A home written by the drain, not the door\./,
        "the drain's output is the door's output because it IS the door");
      assert.equal(r.updates.length, 1);
      assert.equal(r.updates[0].skipped, undefined);

      // the LETTER reached its OUTBOX — and stopped there
      assert.equal(outboxFiles(clone, "wright").length, 1, "a letter row becomes an outbox file");
      assert.equal(r.letters[0].skipped, undefined);

      // and the cursor moved to the head of what was drained
      assert.equal(r.head, head);
      assert.equal((await townDrainCursor(o)), head);
      assert.deepEqual((await pendingRows(o)), [], "nothing is left pending");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// POS-224: the door now requires a title on a founding. A founding the door
// accepted BEFORE that rule carries none, and it sits in the journal until the
// next crossing. It settles as it was accepted — the rule is the door's, at the
// moment of the act, never the drain's afterwards. (Before the fix this row
// BOUNCED at the drain, the cursor moved past it, and the home never reached
// the record.)
test("F1c · POS-224 a title-less founding the door accepted before the rule DRAINS CLEAN, and the cursor advances", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await appendTownJournal(o, {
        cls: "update", act: "home", household: "keemin", handle: "wright",
        ghId: "42", ghLogin: "keeminlee",
        payload: { args: { handle: "wright", body: "Founded before the door asked for a name." } },
      });
      const head = (await pendingRows(o)).at(-1).seq;
      const r = await run(o, { clone, date: "2026-08-24" });
      assert.equal(r.bounced, 0, "the drain does not re-judge an act the door accepted");
      assert.equal(r.updates[0].bounced, undefined);
      assert.match(r.updates[0].commit, /^[0-9a-f]{40}$/, "the founding reached the record");
      const home = readFileSync(join(clone, "WHITE_PAGES", "wright", "HOME", "HOME.md"), "utf8");
      assert.equal(home, "---\nresident: wright\n---\n\nFounded before the door asked for a name.\n",
        "exactly as the door founded it then: the identity tie, no invented title");
      assert.equal((await townDrainCursor(o)), head, "and the cursor advanced past it");
      assert.deepEqual((await pendingRows(o)), []);
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("F1b · THE DRAIN DOES NOT DELIVER — the invoker stops exactly where replayLetter does", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      const before = ledgerOf(clone);
      await seedLetter(o);
      await run(o, { clone, date: "2026-08-24" });

      assert.equal(outboxFiles(clone, "wright").length, 1, "the outbox: written");
      assert.deepEqual(inboxFiles(clone, "limen"), [],
        "the inbox: UNTOUCHED — delivery is the ferry's alone, and the ferry runs after this in the same chain");
      assert.equal(ledgerOf(clone), before,
        "the ledger: byte-for-byte unchanged — it IS the ferry's idempotency key, and a drain that wrote one line would be writing the ferry's memory");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F2 · FLAG-OFF IS A NO-OP THAT SAYS SO
// ═══════════════════════════════════════════════════════════════════════════

test("F2 · FLAG-OFF: rows in the table, and the bridge writes nothing and names the flag", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    delete process.env.TOWN_SINGLE_LOG;
    await seedThreeClasses(o);
    await seedLetter(o);
    const before = treeHash(clone);

    const lines = [];
    const r = await run(o, { clone, log: (l) => lines.push(l) });

    assert.equal(r.ran, false);
    assert.equal(r.drained, 0);
    assert.match(r.skipped, /TOWN_SINGLE_LOG is off/,
      "a step that printed nothing would be indistinguishable from a step that silently failed to run");
    assert.equal(treeHash(clone), before, "not one byte of the record moved");
    assert.equal((await townDrainCursor(o)), 0, "and the cursor did not move either — the rows are still there for the day the flag flips");
    assert.equal(lines.length, 1, "one honest line, whatever happened");
    assert.match(lines[0], /^\[town-drain\] skipped — TOWN_SINGLE_LOG is off/);
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F3 · IDEMPOTENCE — the crash-resume case, which is the one that will happen
// ═══════════════════════════════════════════════════════════════════════════

test("F3 · RE-RUN SAFE: a crash between the commit and the cursor costs nothing", async () => {
  // THE LAW, quoted from src/town-drain.mjs § writeTownDrain:
  says("src/town-drain.mjs", CURSOR_LAST_LAW,
    "the ordering this falsifier exists to price is stated in the module it governs");

  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await seedThreeClasses(o);
      await seedLetter(o);
      const head = (await pendingRows(o)).at(-1).seq;

      const first = await run(o, { clone, date: "2026-08-24" });
      assert.equal(first.drained, 3);
      const after = treeHash(clone);

      // THE CRASH: the record is written and pushed, and the process dies before
      // the cursor advance. Every row is pending again — which is exactly the
      // price the cursor-last ordering pays to never lose a household.
      o.prepare("INSERT OR REPLACE INTO meta VALUES (?, ?)").run(TOWN_DRAIN_CURSOR, "0");
      assert.equal((await pendingRows(o)).length, 3, "the resume state: all three rows pending again");

      const second = await run(o, { clone, date: "2026-08-24" });

      assert.equal(treeHash(clone), after,
        "THE RECORD IS BYTE-IDENTICAL: replaying a drained row must produce the tree it already produced");
      assert.equal(outboxFiles(clone, "wright").length, 1,
        "and the letter is not duplicated — the pen lane throws 409 on a second write, so the bridge checks the row's own recorded path first");
      assert.equal(second.letters[0].already, true,
        "…and SAYS it skipped rather than reporting a drain that did not happen");
      assert.equal(second.commit, null, "the join wrote the same bytes, so penCommit had an empty diff and made no commit");
      assert.equal((await townDrainCursor(o)), head, "and the cursor catches up");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("F3b · …and a third run over a drained log is simply nothing to do", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await seedThreeClasses(o);
      await seedLetter(o);
      await run(o, { clone, date: "2026-08-24" });
      const after = treeHash(clone);
      const again = await run(o, { clone, date: "2026-08-24" });
      assert.equal(again.drained, 0);
      assert.equal(again.note, "nothing pending");
      assert.equal(treeHash(clone), after);
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F4 · THE TRIPWIRE, EXTENDED TO THE INVOKER
// ═══════════════════════════════════════════════════════════════════════════

test("F4 · A CLASS THIS DRAIN CANNOT SETTLE STOPS THE WHOLE RUN", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await seedThreeClasses(o);
      ensureTownJournal(o);
      // Raw SQL ON PURPOSE: appendTownJournal already refuses a foreign class,
      // so a row can only reach this table past that guard — a hand-run
      // migration, a restored backup, a future class whose drain half does not
      // exist yet. The invoker is the LAST reader before a cursor moves past a
      // row forever, which is why the guard has to exist a second time here.
      o.prepare(`INSERT INTO town_journal (class, act, household, handle, payload, written_at)
                 VALUES ('mark', 'leave-mark', 'keemin', 'wright', '{}', '2026-08-24T00:00:00.000Z')`).run();
      assert.equal(TOWN_CLASSES.has("mark"), false, "the premise: 'mark' is the world log's class, not this one");

      const before = treeHash(clone);
      const pendingBefore = (await pendingRows(o)).length;
      const r = await run(o, { clone, date: "2026-08-24" });

      assert.equal(r.refused, "foreign-class");
      assert.equal(r.drained, 0);
      assert.equal(treeHash(clone), before, "NOTHING was written — not even the two rows it did understand");
      assert.equal((await townDrainCursor(o)), 0, "and above all the cursor did not move");
      assert.equal((await pendingRows(o)).length, pendingBefore, "every row is still here");
      assert.match(r.skipped, /rows \d+:mark/, "the refusal names the row and the class, so an operator can go look");

      // Skipping the row instead would advance the cursor past something nothing
      // drained — which is the exact outcome the two-tables ruling was made to
      // prevent, in the founder's own words:
      says("src/town-journal.mjs", ONE_LOG_ONE_CONSUMER_LAW,
        "the founder's ruling the two-log split was made on");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F4b · A ROW THAT WILL NOT REPLAY DOES NOT BECOME A POISON ROW
// ═══════════════════════════════════════════════════════════════════════════

test("F4b · ONE BAD LETTER DOES NOT STOP THE BOAT — recorded, passed over, still in the log", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      // A letter to somebody the office has never heard of. The door judged this
      // letter when it wrote the row; between then and the boat the recipient
      // stopped being a resident, and enqueueLetter now throws 422 on replay.
      await seedLetter(o, { to: "nobody-here", slug: "into-the-void" });
      await seedLetter(o, { to: "limen", title: "a good letter", slug: "a-good-letter" });
      const head = (await pendingRows(o)).at(-1).seq;

      const lines = [];
      const r = await run(o, { clone, date: "2026-08-24", log: (l) => lines.push(l) });

      // THE CHAIN IS `&&`-JOINED: letting the throw out would leave the cursor
      // unmoved and hold EVERY crossing after this one, forever. The mail would
      // stop over one row.
      assert.equal(r.ran, true, "the crossing completed");
      assert.equal(r.bounced, 1);
      assert.equal(r.letters[0].code, 422);
      assert.match(r.letters[0].bounced, /nobody-here/, "the defect is recorded verbatim, not summarised away");

      // …and the good letter still sailed
      assert.equal(r.letters[1].skipped, undefined);
      assert.equal(outboxFiles(clone, "wright").length, 1, "the letter behind the bad one is not held hostage by it");

      // NOTHING IS LOST, and this is only safe because this log is never
      // truncated: the world's drain does `DELETE FROM journal WHERE seq <= head`
      // and a row it passed over would be gone. Here the cursor is the only
      // thing that moves, so the bounced row is still sitting in the table.
      assert.equal((await townDrainCursor(o)), head);
      const still = o.prepare("SELECT COUNT(*) n FROM town_journal").get().n;
      assert.equal(still, 2, "both rows are still in town_journal — the drain truncates nothing");

      // and the operator is TOLD, on the one line they read
      assert.match(lines[0], /BOUNCED=1/,
        "a quiet crossing reads as quiet, so the bad day grows a word that has never been on this line before");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F5 · THE LOCK ASSERTION
// ═══════════════════════════════════════════════════════════════════════════

test("F5 · UNLOCKED: the drain writes the town clone, so it refuses to run beside the pen", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await seedThreeClasses(o);
      const before = treeHash(clone);
      const r = await run(o, { clone, lockHeld: () => false });

      assert.equal(r.refused, "unlocked");
      assert.equal(treeHash(clone), before);
      assert.equal((await townDrainCursor(o)), 0);
      assert.match(r.skipped, /must run under the ferry's flock/);

      // and `null` — the answer off linux, where there is no flock to consult —
      // is NOT a refusal: an unknowable lock must not stop a dev box.
      // PARENTHESISED ON PURPOSE. `await run(...).refused` reads `.refused` off
      // the PROMISE — always `undefined`, so the assertion passes whatever the
      // drain answers, and the un-awaited crossing then runs on into the next
      // test and clears the pool out from under it. The parentheses are the
      // whole difference between a probe and a decoration.
      assert.equal((await run(o, { clone, lockHeld: () => null })).refused, undefined,
        "unknowable is not the same answer as free, which is why townLockHeld has three values and not two");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("F5b · townLockHeld cannot guess: no flock, no answer", () => {
  assert.equal(townLockHeld({ flock: false }), null,
    "off linux the office's writes do not serialize through a flock, and the honest answer is that this cannot be known");
});

// ═══════════════════════════════════════════════════════════════════════════
// F6 · THE CURSOR'S OWN TABLE — the wave-4 bug the test fixtures were hiding
// ═══════════════════════════════════════════════════════════════════════════

test("F6 · THE LIVE LOG HAS NO `meta` UNTIL THE LOG MAKES ONE", async () => {
  const dir = tempDir("pm-odb-");
  try {
    // THE PREMISE, and it is what made this a live bug rather than a tidy-up:
    // the town log lives in the office's oauth.db, and openOauthDb builds FIVE
    // tables, none of them `meta` — while every wave 1-3 fixture creates `meta`
    // by hand. So `advanceTownCursor` had never once run against the shape it
    // will actually meet, and would have thrown "no such table: meta" at the
    // END of the first real crossing, after the record was written and pushed,
    // at the one step whose whole job is to stop those rows replaying forever.
    const bare = openOauthDb(join(dir, "bare.db"));
    const tables = () => bare.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    assert.equal(tables().includes("meta"), false, "openOauthDb's own five tables carry no `meta`");
    bare.close();

    const clone = townClone();
    const o = liveShapeOdb();
    try {
      await flagOn(async () => {
        await seedThreeClasses(o);
        const head = (await pendingRows(o)).at(-1).seq;
        const r = await run(o, { clone, date: "2026-08-24" });
        assert.equal(r.ran, true);
        assert.equal((await townDrainCursor(o)), head,
          "the cursor is written into a table the log itself ensures — a function that writes a cursor owns the table the cursor sits in");
      });
    } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F7 · ONE HONEST LINE PER DRAIN
// ═══════════════════════════════════════════════════════════════════════════

test("F7 · every run leaves exactly one line, and it says what happened", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await seedThreeClasses(o);
      await seedLetter(o);
      const lines = [];
      const r = await run(o, { clone, date: "2026-08-24", log: (l) => lines.push(l) });
      assert.equal(lines.length, 1);
      assert.match(lines[0], /^\[town-drain\] date=2026-08-24 joins=1 updates=1 letters=1 head=\d+ cursor=\d+ commit=[0-9a-f]{40} batch=[0-9a-f]{40} took=\d+ms$/,
        "the counts, the head, the cursor, the join commit and the batch's one commit (POS-723) — everything an operator needs to tell a quiet crossing from a broken one");
      assert.equal(drainLine(r).startsWith("[town-drain] "), true);
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F8 · THE FERRY SLOT — the wiring, not just the code
// ═══════════════════════════════════════════════════════════════════════════

test("F8 · the unit runs the drain AFTER the crash recovery and BEFORE the sweep", () => {
  // POS-1320: the unit runs deploy/ferry-crossing.sh, and the drain is in its delivery hold
  assert.match(readFileSync(join(ROOT, "deploy", "postmark-ferry.service"), "utf8"), /^ExecStart=\/bin\/sh \/srv\/postmark-office\/deploy\/ferry-crossing\.sh$/m);
  const script = readFileSync(join(ROOT, "deploy", "ferry-crossing.sh"), "utf8");
  const from = script.indexOf("# ── the delivery, under the lock");
  assert.notEqual(from, -1, "the crossing no longer marks its delivery hold");
  const unit = script.slice(from, script.indexOf(') 9>"$LOCK"', script.indexOf("HOLD=delivery", from)) + 1);
  const at = (needle) => { const i = unit.indexOf(needle); assert.notEqual(i, -1, `the delivery hold no longer contains: ${needle}`); return i; };

  const clean = at('clean -fdxq -- WHITE_PAGES TOWN_BULLETIN');
  const drain = at("tools/town-drain-run.mjs");
  // POS-994: the sweep is the town's ferry.mjs, run through the town-tool sandbox
  const sweep = at("town-tool-sandbox.mjs ferry");

  assert.ok(clean < drain,
    "AFTER the reset/clean pair, which would otherwise throw away everything the drain just wrote");
  assert.ok(drain < sweep,
    "BEFORE the sweep, or a letter drained after it waits a whole extra crossing and the row's promise to its sender stops being true");
  assert.match(unit, /\n\(\n\s*flock -w 300 9 /,
    "and inside the flock the chain already holds — which is why the bridge takes no lock of its own");
  assert.match(script, /^LOCK="\$\{TOWN_LOCK:-\/srv\/postmark-office\/town\.lock\}"$/m, "the town's lock");
});

// ═══════════════════════════════════════════════════════════════════════════
// F9 · THE TOOL DESCRIPTION IS TRUE UNDER BOTH FLAG STATES
// ═══════════════════════════════════════════════════════════════════════════

test("F9 · send_letter no longer promises a commit it does not make flag-on", () => {
  const d = TOOLS.find((t) => t.name === "send_letter").description;

  // THE DEFECT: flag-on, sendLetterAsRow hands back `commit: null` and writes
  // no file at all. A description is not flag-switchable, so a sentence true in
  // only one state is a false sentence half the time.
  assert.equal(/committed to the town repo by the office pen/.test(d), false,
    "the door does not commit the letter when the flag is on");
  assert.equal(/commit/i.test(d), false, "and it does not name the plumbing at all — the act's meaning survives either engine");

  // …and what it must still say, because it is true in BOTH states and it is
  // the only part a sender can act on:
  // POS-666 (Darko 2026-10-22, the office never lies): a letter a mail block
  // stops at the crossing is never delivered, so the description says it SAILS.
  assert.match(d, /SAILS ON THE NEXT FERRY CROSSING/);
  assert.doesNotMatch(d, /DELIVERED ON THE NEXT/);
  assert.match(d, /Nothing reaches your recipient before that boat/);
  assert.match(d, /Slow-mail town/);

  // THE FIVE PAPER DOORS ARE NOT TOUCHED, and that is a finding rather than an
  // omission. Their dispatch (mcp.mjs § the paper acts) calls the door FIRST and
  // logs the row after — `const out = verb(args, key, db, clone)` runs whatever
  // the flag says — so the pen commit still happens flag-on and the drain's
  // replay is an equivalence check rather than the only writer. "Lands as a pen
  // commit" is therefore true in BOTH states, and truing a true sentence would
  // have been a change with no defect behind it.
  const descOf = (n) => TOOLS.find((x) => x.name === n)?.description ?? "";
  for (const spec of Object.values(PAPER_ACTS)) {
    if (spec.tool === "update_window") continue; // says it its own way, checked below
    assert.match(descOf(spec.tool), /Lands as a pen commit\./,
      `${spec.tool} still pen-commits under both flag states — this sentence was never wrong`);
  }
  assert.match(descOf("update_window"), /it appears on your resident page on the next office tick/,
    "the window door never said 'pen commit'; it names the tick, which is equally true either side of the flag");
});

// ═══════════════════════════════════════════════════════════════════════════
// F10 · THE CONSENT DOOR JOINS THE FREEZE
// ═══════════════════════════════════════════════════════════════════════════

test("F10 · WORLD_FREEZE bounces the stance door with the same 503 as the other ten", async () => {
  delete process.env.WORLD_FREEZE;
  assert.equal(worldFreezeBounce(), null, "flag-off the gate is null and the door is byte-identical");

  process.env.WORLD_FREEZE = "1";
  try {
    const expected = worldFreezeBounce();
    const got = await declareStanceViaOffice("/nonexistent-repo", { on: "someone/a-mark", stance: "welcomed" }, key);

    assert.deepEqual(got, expected,
      "one gate, one shape: a resident must not be able to tell which door they hit from the answer they got");
    assert.equal(got.code, 503);
    assert.match(got.hint, /stances/,
      "and the freeze's own hint already named stances as a ground act — the door was simply missing from the list");

    // FIRST, ahead of the log check: a frozen world's answer must not depend on
    // whether the office it reached happens to run WORLD_SINGLE_LOG.
    assert.equal(got.error, "bounce", "returned, not thrown — the one shape all eleven doors speak");
  } finally { delete process.env.WORLD_FREEZE; }
});

test("F10b · flag-off, the stance door answers as it always did", async () => {
  delete process.env.WORLD_FREEZE;
  delete process.env.WORLD_SINGLE_LOG;
  await assert.rejects(() => declareStanceViaOffice("/nonexistent-repo", { on: "someone/a-mark", stance: "welcomed" }, key),
    (e) => e.code === 501,
    "unfrozen, the door reaches its own 501 exactly as before the gate was added");
});

// ═══════════════════════════════════════════════════════════════════════════
// F11 · BOTH SKINS ANSWER `your_pending_edits` IDENTICALLY
// ═══════════════════════════════════════════════════════════════════════════

test("F11 · PARITY: the same fixture, both skins, deep-equal", async () => {
  says("src/doorstep-bundle.mjs", BOTH_SKINS_LAW,
    "the law this falsifier enforces is written where the block lives");

  const tmp = tempDir("pm-parity-");
  const clone = townClone();
  let child;
  try {
    const town = fixtureTown();
    const IX_ENV = await storeFor(town);

    // one log, one pending paper act, belonging to the key's own resident
    const odbPath = join(tmp, "oauth.db");
    const o = openOauthDb(odbPath);
    await appendTownJournal(o, {
      cls: "update", act: "window", household: "keemin", handle: "wright",
      payload: { args: { handle: "wright", html: "<p>hung, not yet settled</p>" } },
    });
    o.close();

    // The port is asked of the OS, never chosen (spawn-office.mjs § the port,
    // asked for); it was the fixed 43877, a door every pool tree on the box shares.
    let PORT;
    let BASE;
    const KEY = "paritykey";
    ({ child, port: PORT } = await bootOnFreePort((port) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(port), "--oauth-db", seedStaticKeys(odbPath, `${KEY}=keemin:wright`)], {
      env: {
        ...process.env, WORLD_GRAPH_NONE: "1", ...IX_ENV, TOWN_SINGLE_LOG: "1",
        TOWN_CLONE: clone, WORLD_CLONE: join(tmp, "no-world"), VOICES_LOG: join(tmp, "voices.jsonl"), TOWN_PUSH: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    })));
    BASE = `http://127.0.0.1:${PORT}`;

    // THE REST SKIN
    const rest = await (await fetch(`${BASE}/doorstep/wright`, { headers: { authorization: `Bearer ${KEY}` } })).json();

    // THE MCP SKIN — same process, same log, same key, same resident
    const rpc = await (await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_doorstep", arguments: { handle: "wright" } } }),
    })).json();
    const mcp = JSON.parse(rpc.result.content[0].text);

    assert.ok(rest.your_pending_edits, "the REST doorstep discloses the caller's own un-settled paper edit");
    assert.ok(mcp.your_pending_edits, "…and so does the MCP doorstep");
    assert.deepEqual(rest.your_pending_edits, mcp.your_pending_edits,
      "DEEP-EQUAL: the tense is a property of the town, not of the client that asked");
    assert.equal(rest.your_pending_edits.pending[0].act, "window");
    assert.equal(rest.your_pending_edits.pending[0].file, PAPER_ACTS.window.file("wright"));
  } finally {
    if (child && child.exitCode === null) {
      const gone = new Promise((ok) => child.on("exit", ok));
      child.kill();
      await gone; // Windows: the db stays locked until the child is truly down
    }
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(clone, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// F12 · THE DOORS MAP NAMES EVERY ACT THE LOG CAN CARRY
// ═══════════════════════════════════════════════════════════════════════════

test("F12 · every paper act and the mail door have a door to replay through", () => {
  for (const [act, spec] of Object.entries(PAPER_ACTS))
    assert.equal(typeof TOWN_DOORS[spec.tool], "function",
      `"${act}" logs rows the drain must replay through ${spec.tool}, and a missing key here is a row that silently never settles`);
  assert.equal(typeof TOWN_DOORS[MAIL_DOOR], "function");
  // …and send_letter is bound to the FLAG-OFF pen on purpose: the flag decides
  // whether a letter becomes a row at the door, and the drain is what turns the
  // row into the file. Binding the flag-on door would write a row for the row
  // it is draining.
  assert.equal(TOWN_DOORS[MAIL_DOOR].name, "enqueueLetter");
});

// ═══════════════════════════════════════════════════════════════════════════
// F13 · A PUSH THAT CANNOT LAND IS HELD, NEVER BOUNCED (POS-296)
// ═══════════════════════════════════════════════════════════════════════════
//
// Wright's ruling, 2026-09-28: "An accepted letter is never lost; late by a
// crossing is fine." The pen is whole or nothing, so a letter whose push loses
// three times leaves no file and no commit. Before POS-296 that throw was
// counted a bounce, the cursor walked past the row, and the ferry's belt push
// carried the stranded commit anyway. With nothing stranded, walking past the
// row would drop the letter. So it is HELD: the clone is clean, the cursor
// stays below the row, and the next crossing delivers it — once.
test("F13 · A LETTER AND A PAPER ACT WHOSE PUSH CANNOT LAND ARE HELD, and the next crossing delivers each once", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const bare = `${clone}-origin.git`;
  const g = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "utf8" }).trim();
  const was = process.env.TOWN_PUSH;
  try {
    g("branch", "-M", "main");
    execFileSync("git", ["clone", "-q", "--bare", clone, bare]);
    g("remote", "add", "origin", bare);
    g("fetch", "-q", "origin");
    g("branch", "-q", "--set-upstream-to=origin/main", "main");
    g("remote", "set-url", "--push", "origin", `${clone}-nowhere.git`);
    process.env.TOWN_PUSH = "1";
    await flagOn(async () => {
      const before = g("rev-parse", "HEAD");
      const cursor0 = await townDrainCursor(o);
      await appendTownJournal(o, {
        cls: "update", act: "home", household: "keemin", handle: "wright", ghId: "42", ghLogin: "keeminlee",
        payload: { args: { handle: "wright", body: "A home the town did not take the first time." } },
      });
      await seedLetter(o);
      const head = (await pendingRows(o)).at(-1).seq;

      const lines = [];
      const r1 = await run(o, { clone, date: "2026-09-28", log: (l) => lines.push(l) });
      assert.equal(r1.ran, true, "the crossing completes — a held row never stops the boat");
      assert.equal(r1.held, 2, "both rows are held");
      assert.equal(r1.bounced, 0, "…and neither is called a bounce");
      assert.match(r1.letters[0].held, /the town did not take this write/);
      assert.match(r1.updates[0].held, /the town did not take this write/);
      assert.equal((await townDrainCursor(o)), cursor0, "THE CURSOR STAYS below the held rows");
      assert.equal(g("rev-parse", "HEAD"), before, "no commit stands for a push that did not land");
      assert.equal(g("status", "--porcelain", "--untracked-files=all"), "", "the clone is clean");
      assert.deepEqual(outboxFiles(clone, "wright"), [], "no letter file stands for a letter the town did not take");
      assert.match(lines.at(-1), /HELD=2/, "the operator's one line names it");

      // the next crossing, the town reachable again
      g("remote", "set-url", "--push", "origin", bare);
      const r2 = await run(o, { clone, date: "2026-09-28" });
      assert.equal(r2.held ?? 0, 0);
      assert.equal(r2.bounced, 0);
      assert.equal((await townDrainCursor(o)), head, "the cursor moves once both have landed");
      assert.equal(outboxFiles(clone, "wright").length, 1, "the letter is delivered");
      const origin = (...a) => execFileSync("git", ["-C", bare, ...a], { encoding: "utf8" }).trim();
      const file = outboxRelPath("wright", letterDate(), "limen", "a-fine-hat");
      assert.equal(origin("log", "--format=%H", "main", "--", file).split("\n").filter(Boolean).length, 1,
        "…and it is on the town's main exactly once");
      assert.match(origin("show", "main:WHITE_PAGES/wright/HOME/HOME.md"), /did not take the first time/,
        "the paper act is on the town's main too");
      const r3 = await run(o, { clone, date: "2026-09-28" });
      assert.equal(r3.letters.length + r3.updates.length, 0, "a third crossing has nothing left to deliver");
    });
  } finally {
    if (was === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = was;
    o.close(); dropOdbHomes();
    for (const d of [clone, bare]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// F14–F17 · THE PEN BATCH (POS-723, Darko 2026-10-20 08:58): "the suggestion
// that you had to batch into a commit is a no-brainer. We should 100% do that
// rather than have individual commits for every piece of mail." One commit and
// one push for a crossing's mail and paper, every act named in it, the cursor
// still last, and a batch that cannot land put back whole and held.
// ═══════════════════════════════════════════════════════════════════════════

/** A bare origin for `clone` that counts every push it receives. */
function originFor(clone) {
  const bare = `${clone}-origin.git`;
  const g = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "utf8" }).trim();
  g("branch", "-M", "main");
  execFileSync("git", ["clone", "-q", "--bare", clone, bare]);
  g("remote", "add", "origin", bare);
  g("fetch", "-q", "origin");
  g("branch", "-q", "--set-upstream-to=origin/main", "main");
  writeFileSync(join(bare, "hooks", "post-receive"), "#!/bin/sh\necho push >> pushes.log\n", { mode: 0o755 });
  const origin = (...a) => execFileSync("git", ["-C", bare, ...a], { encoding: "utf8" }).trim();
  const pushes = () => existsSync(join(bare, "pushes.log"))
    ? readFileSync(join(bare, "pushes.log"), "utf8").split("\n").filter(Boolean).length : 0;
  return { bare, g, origin, pushes };
}

/** A paper act and three letters: a crossing's mail and paper, no joins. */
async function seedMailAndPaper(o) {
  await appendTownJournal(o, {
    cls: "update", act: "home", household: "keemin", handle: "wright", ghId: "42", ghLogin: "keeminlee",
    payload: { args: { handle: "wright", body: "A home in the batch." } },
  });
  for (const slug of ["one-hat", "two-hats", "three-hats"])
    await seedLetter(o, { title: slug.replace(/-/g, " "), slug });
}

/** The town log's rows, all of them (the cursor hides none here). */
const townRows = (o) => o.prepare("SELECT seq, act FROM town_journal ORDER BY seq").all();

const pushingOn = async (fn) => {
  const was = process.env.TOWN_PUSH;
  process.env.TOWN_PUSH = "1";
  try { return await fn(); } finally { if (was === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = was; }
};

test("F14 · N ACTS, ONE COMMIT AND ONE PUSH, every act named in it", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const { bare, g, origin, pushes } = originFor(clone);
  try {
    await pushingOn(() => flagOn(async () => {
      const before = g("rev-parse", "HEAD");
      await seedMailAndPaper(o);
      const head = (await pendingRows(o)).at(-1).seq;
      const lines = [];
      const r = await run(o, { clone, date: "2026-10-20", log: (l) => lines.push(l) });

      assert.equal(r.ran, true);
      assert.equal(r.bounced, 0);
      assert.equal(r.held ?? 0, 0);
      assert.equal(origin("rev-list", "--count", `${before}..main`), "1", "ONE commit for four acts, not four");
      assert.equal(pushes(), 1, "and ONE push");
      assert.match(r.batch_commit, /^[0-9a-f]{40}$/);
      assert.equal(origin("rev-parse", "main"), r.batch_commit, "the batch is the town's tip");
      for (const e of [...r.updates, ...r.letters])
        assert.equal(e.commit, r.batch_commit, `seq ${e.seq} names the batch as its commit`);

      // PER-ACT PROVENANCE: each act on its own line, in its door's own words
      const body = origin("log", "-1", "--format=%B", "main");
      assert.match(body.split("\n")[0], /^drain: 3 letters and 1 paper act into the town record \(town log seq \d+–\d+, head \d+\)$/);
      for (const row of townRows(o))
        assert.match(body, new RegExp(`^seq ${row.seq} ${row.act} `, "m"), `seq ${row.seq} is named in the commit`);
      assert.equal(body.match(/\(via postmark-office, key household keemin\)/g)?.length, 4,
        "every act keeps the message its door would have committed under");
      assert.match(body, /wright -> limen: two-hats/, "a slug grep still finds its letter");

      assert.equal(outboxFiles(clone, "wright").length, 3);
      assert.equal((await townDrainCursor(o)), head, "and the cursor moved, last");
      assert.equal(g("status", "--porcelain", "--untracked-files=all"), "", "nothing is left on the clone");
      assert.match(lines.at(-1), new RegExp(`batch=${r.batch_commit}`), "the operator's line names the one commit");
    }));
  } finally {
    o.close(); dropOdbHomes();
    for (const d of [clone, bare]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("F15 · A BATCH THAT CANNOT COMMIT IS PUT BACK WHOLE AND HELD, and the next crossing drains the same rows into one commit", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const { bare, g, origin, pushes } = originFor(clone);
  const hooks = tempDir("pm-hooks-");
  try {
    await pushingOn(() => flagOn(async () => {
      const before = g("rev-parse", "HEAD");
      const cursor0 = await townDrainCursor(o);
      await seedMailAndPaper(o);
      const head = (await pendingRows(o)).at(-1).seq;

      // the crash stand-in: the commit itself refuses, after every door has written
      writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      g("config", "core.hooksPath", hooks);
      const r1 = await run(o, { clone, date: "2026-10-20" });
      assert.equal(r1.ran, true, "the crossing completes: a held batch never stops the boat");
      assert.equal(r1.held, 4, "every act in the batch is held");
      assert.equal(r1.bounced, 0, "…and none is called a bounce: a bounce is passed over forever");
      assert.equal(r1.batch_commit, null);
      for (const e of [...r1.updates, ...r1.letters]) assert.equal(e.commit, undefined, `seq ${e.seq} names no commit`);
      assert.equal((await townDrainCursor(o)), cursor0, "THE CURSOR STAYS below every held row");
      assert.equal(g("rev-parse", "HEAD"), before, "no commit stands");
      assert.equal(g("status", "--porcelain", "--untracked-files=all"), "", "the clone is back where it was");
      assert.equal(pushes(), 0, "nothing reached the town");

      // the next crossing, the commit possible again
      g("config", "--unset", "core.hooksPath");
      const r2 = await run(o, { clone, date: "2026-10-20" });
      assert.equal(r2.held ?? 0, 0);
      assert.equal(r2.letters.length + r2.updates.length, 4, "the SAME rows drain");
      assert.equal(origin("rev-list", "--count", `${before}..main`), "1", "into one commit");
      assert.equal(pushes(), 1);
      assert.equal((await townDrainCursor(o)), head);
      assert.equal(outboxFiles(clone, "wright").length, 3, "each letter once");
    }));
  } finally {
    o.close(); dropOdbHomes();
    for (const d of [clone, bare, hooks]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("F16 · A BATCH WHOSE PUSH CANNOT LAND IS PUT BACK WHOLE: nothing on the clone, nothing on the town, the cursor still", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const { bare, g, origin } = originFor(clone);
  try {
    g("remote", "set-url", "--push", "origin", `${clone}-nowhere.git`);
    await pushingOn(() => flagOn(async () => {
      const before = g("rev-parse", "HEAD");
      const cursor0 = await townDrainCursor(o);
      await seedMailAndPaper(o);
      const lines = [];
      const r = await run(o, { clone, date: "2026-10-20", log: (l) => lines.push(l) });
      assert.equal(r.held, 4);
      assert.equal(r.bounced, 0);
      for (const e of [...r.updates, ...r.letters]) assert.match(e.held, /the town did not take this write/);
      assert.equal((await townDrainCursor(o)), cursor0);
      assert.equal(g("rev-parse", "HEAD"), before, "the unlanded commit is unmade");
      assert.equal(g("status", "--porcelain", "--untracked-files=all"), "");
      assert.equal(origin("rev-parse", "main"), before);
      assert.match(lines.at(-1), /HELD=4/);
    }));
  } finally {
    o.close(); dropOdbHomes();
    for (const d of [clone, bare]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("F17 · A MID-BATCH BOUNCE PUTS BACK ITS OWN WRITES ONLY, even over a file an earlier act in the batch wrote", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const home = join(clone, "WHITE_PAGES", "wright", "HOME", "HOME.md");
  const stray = join(clone, "WHITE_PAGES", "wright", "HOME", "stray.md");
  // A home door that writes and then refuses when told to: no live door has
  // this shape today, and it is the one the batch's snapshots exist to answer.
  // It writes where it is handed (`c`, the drain's worktree), as a door does.
  const doors = {
    ...TOWN_DOORS,
    update_home: (args, k, d, c) => penTransaction(c, () => {
      const at = join(c, "WHITE_PAGES", "wright", "HOME");
      mkdirSync(at, { recursive: true });
      writeFileSync(join(at, "HOME.md"), `${args.body}\n`);
      if (args.body.startsWith("FAIL")) {
        writeFileSync(join(at, "stray.md"), "half a write\n");
        throw Object.assign(new Error("refused after writing"), { code: 422, defect: "refused after writing" });
      }
      return penCommit(c, [join(at, "HOME.md")], `wright: home ${args.body} (via postmark-office, key household keemin)`);
    }),
  };
  try {
    await flagOn(async () => {
      for (const body of ["the first home", "FAIL the second home"])
        await appendTownJournal(o, {
          cls: "update", act: "home", household: "keemin", handle: "wright", ghId: "42", ghLogin: "keeminlee",
          payload: { args: { handle: "wright", body } },
        });
      await seedLetter(o);
      const r = await run(o, { clone, date: "2026-10-20", doors });
      assert.equal(r.bounced, 1, "the refusing act is a bounce, recorded and passed over");
      assert.match(r.updates[1].bounced, /refused after writing/);
      assert.match(r.batch_commit, /^[0-9a-f]{40}$/);
      assert.equal(r.updates[0].commit, r.batch_commit);
      assert.equal(r.letters[0].commit, r.batch_commit);
      assert.equal(readFileSync(home, "utf8"), "the first home\n",
        "the file holds the FIRST act's bytes: the bounce put back its own write, not the batch's");
      assert.equal(existsSync(stray), false, "the file the bouncing act created is gone");
      const g = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "utf8" }).trim();
      assert.equal(g("show", "HEAD:WHITE_PAGES/wright/HOME/HOME.md"), "the first home", "and that is what the commit carries");
      assert.equal(g("status", "--porcelain", "--untracked-files=all"), "", "nothing else is left behind");
      assert.doesNotMatch(g("log", "-1", "--format=%B"), /FAIL/, "the bounced act is not in the batch");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// F18–F20 · THE REVIEW OF office#673. The office's server commits paper edits
// into TOWN_CLONE in-process, without town.lock. A batch that held its writes
// there made every live edit's pull refuse, and a refused edit's undo could
// take the batch's letters with it, which the landing then passed over. And
// one act the town refuses held every other act behind it.
// ═══════════════════════════════════════════════════════════════════════════

/** A letter row with its own body, in seedLetter's shape. */
async function seedLetterSaying(o, { slug, body, to = "limen", from = "wright" }) {
  const date = letterDate();
  return appendTownJournal(o, {
    cls: "letter", act: MAIL_ACT, household: "keemin", handle: from, ghId: "42", ghLogin: "keeminlee",
    payload: { args: { from, to, title: slug.replace(/-/g, " "), thread: "new", body }, id: `${from}-${date}-to-${to}-${slug}`, file: outboxRelPath(from, date, to, slug) },
  });
}

test("F18 · A LETTER WHOSE BYTES CHANGE UNDER THE BATCH IS HELD, never passed over, and the next crossing delivers it once", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const { bare, g, origin } = originFor(clone);
  // the review's path, at the one place it can still be staged: something
  // removes a letter the batch already wrote, before the batch commits
  let calls = 0, first = null;
  const doors = {
    ...TOWN_DOORS,
    send_letter: (args, k, d, c, acc) => {
      calls += 1;
      if (calls === 2) rmSync(join(c, first), { force: true });
      const out = TOWN_DOORS.send_letter(args, k, d, c, acc);
      if (calls === 1) first = acc.file;
      return out;
    },
  };
  try {
    await pushingOn(() => flagOn(async () => {
      for (const slug of ["one-hat", "two-hats", "three-hats"]) await seedLetter(o, { title: slug.replace(/-/g, " "), slug });
      const cursor0 = await townDrainCursor(o);
      const head = (await pendingRows(o)).at(-1).seq;

      const r1 = await run(o, { clone, date: "2026-10-20", doors });
      assert.equal(r1.held, 1, "the letter whose file went missing is HELD");
      assert.match(r1.letters[0].held, /changed under it/);
      assert.equal(r1.letters[0].commit, undefined, "and names no commit: it is not passed over as unchanged");
      assert.match(r1.letters[1].commit, /^[0-9a-f]{40}$/, "the others sail");
      assert.match(r1.letters[2].commit, /^[0-9a-f]{40}$/);
      assert.equal((await townDrainCursor(o)), cursor0, "THE CURSOR STAYS below the held letter");
      assert.equal(origin("ls-tree", "--name-only", "main", "--", first), "", "the held letter is not on the town's main");

      const r2 = await run(o, { clone, date: "2026-10-20" });
      assert.equal(r2.held ?? 0, 0);
      assert.equal(r2.letters.filter((e) => e.already).length, 2, "the two that sailed answer `already`");
      assert.match(r2.letters[0].commit, /^[0-9a-f]{40}$/, "and the held one is delivered");
      assert.equal(origin("log", "--format=%H", "main", "--", first).split("\n").filter(Boolean).length, 1, "once");
      assert.equal((await townDrainCursor(o)), head);
      assert.equal(g("status", "--porcelain", "--untracked-files=all"), "");
    }));
  } finally {
    o.close(); dropOdbHomes();
    for (const d of [clone, bare]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("F19 · ONE ACT THE TOWN REFUSES IS HELD ALONE: the rest land, by halves", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const { bare, g, origin, pushes } = originFor(clone);
  // push protection's shape: the remote refuses any push that carries the string
  writeFileSync(join(bare, "hooks", "pre-receive"),
    "#!/bin/sh\nwhile read old new ref; do\n  if git log -p \"$old..$new\" | grep -q NOT-A-REAL-TOKEN; then echo 'refused: a secret' >&2; exit 1; fi\ndone\nexit 0\n",
    { mode: 0o755 });
  try {
    await pushingOn(() => flagOn(async () => {
      const before = g("rev-parse", "HEAD");
      await seedLetterSaying(o, { slug: "one-hat", body: "limen —\n\nThe first hat." });
      await seedLetterSaying(o, { slug: "the-key", body: "limen —\n\nHere it is: NOT-A-REAL-TOKEN." });
      await seedLetterSaying(o, { slug: "three-hats", body: "limen —\n\nThe third hat." });
      const cursor0 = await townDrainCursor(o);

      const lines = [];
      const r = await run(o, { clone, date: "2026-10-20", log: (l) => lines.push(l) });
      assert.equal(r.held, 1, "only the refused letter is held");
      assert.equal(r.bounced, 0, "and it is held, not bounced: the town may take it once it is fixed");
      assert.match(r.letters[1].held, /the town did not take this write/);
      assert.match(r.letters[0].commit, /^[0-9a-f]{40}$/, "the letter before it sails");
      assert.match(r.letters[2].commit, /^[0-9a-f]{40}$/, "and the one after it");
      const onMain = origin("log", "--format=%B", `${before}..main`);
      assert.match(onMain, /one-hat/);
      assert.match(onMain, /three-hats/);
      assert.doesNotMatch(onMain, /the-key/, "the refused letter never reached the town");
      assert.ok(pushes() >= 1);
      assert.equal((await townDrainCursor(o)), cursor0, "the cursor stays below the held letter");
      assert.equal(g("status", "--porcelain", "--untracked-files=all"), "");
      assert.match(lines.at(-1), /HELD=1/);
    }));
  } finally {
    o.close(); dropOdbHomes();
    for (const d of [clone, bare]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("F20 · A LIVE EDIT IN THE MIDDLE OF THE BATCH LANDS: the town clone carries none of the batch's writes until it lands", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const { bare, g, origin } = originFor(clone);
  const seen = [];
  let live = null;
  const doors = {
    ...TOWN_DOORS,
    send_letter: (args, k, d, c, acc) => {
      const out = TOWN_DOORS.send_letter(args, k, d, c, acc);
      seen.push(g("status", "--porcelain", "--untracked-files=all"));
      // the office's server, mid-crossing: a resident's paper edit on TOWN_CLONE
      if (!live) live = TOWN_DOORS.update_home({ handle: "wright", title: "The Live House", body: "A live edit, mid-crossing." }, key, db, clone);
      return out;
    },
  };
  try {
    await pushingOn(() => flagOn(async () => {
      for (const slug of ["one-hat", "two-hats"]) await seedLetter(o, { title: slug.replace(/-/g, " "), slug });
      const r = await run(o, { clone, date: "2026-10-20", doors });
      assert.deepEqual(seen, ["", ""], "the town clone is clean while the batch writes: its writes are in the drain's worktree");
      assert.match(live.commit, /^[0-9a-f]{40}$/, "the live edit's pull and push worked mid-crossing");
      assert.equal(r.held ?? 0, 0);
      assert.match(r.batch_commit, /^[0-9a-f]{40}$/);
      assert.match(origin("show", "main:WHITE_PAGES/wright/HOME/HOME.md"), /A live edit, mid-crossing\./, "the live edit is on the town's main");
      assert.equal(outboxFiles(clone, "wright").length, 2, "and so are both letters, in the clone the ferry sweeps");
      assert.equal(g("rev-parse", "HEAD"), origin("rev-parse", "main"), "the clone stands at the town's tip");
    }));
  } finally {
    o.close(); dropOdbHomes();
    for (const d of [clone, bare]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("F21 · A DRAIN WORKTREE THAT WILL NOT COME UP HOLDS EVERY MAIL AND PAPER ROW, says so, and writes nothing", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const blocker = join(clone, ".git", "not-a-worktree");
  writeFileSync(blocker, "a file where the worktree would go\n");
  const was = process.env.TOWN_DRAIN_WORKTREE;
  process.env.TOWN_DRAIN_WORKTREE = blocker;
  try {
    await flagOn(async () => {
      await seedMailAndPaper(o);
      const cursor0 = await townDrainCursor(o);
      const lines = [];
      const r = await run(o, { clone, date: "2026-10-20", log: (l) => lines.push(l) });
      assert.equal(r.held, 4, "every row is held");
      assert.equal(r.bounced, 0);
      for (const e of [...r.updates, ...r.letters]) assert.match(e.held, /the drain's worktree would not come up/);
      assert.equal((await townDrainCursor(o)), cursor0, "the cursor stays");
      assert.ok(lines.some((l) => /every mail and paper row is held/.test(l)), "the operator is told why");
      const g = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "utf8" }).trim();
      assert.equal(g("status", "--porcelain", "--untracked-files=all"), "", "and the town clone is untouched");
    });
  } finally {
    if (was === undefined) delete process.env.TOWN_DRAIN_WORKTREE; else process.env.TOWN_DRAIN_WORKTREE = was;
    o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// F22–F25 · REVIEW 2 OF office#673: a worktree broken mid-making is remade;
// a batch that landed is never held; the clone is never left where the
// unit's push would stop the ferry; and not pushing, a batch the clone did
// not take keeps the cursor still.
// ═══════════════════════════════════════════════════════════════════════════

const wtOf = (clone) => join(clone, ".git", "drain-worktree");

test("F22 · A WORKTREE LEFT LOCKED MID-MAKING, OR REMOVED BY HAND, IS REMADE: the next crossing's mail sails", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const g = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "utf8" }).trim();
  try {
    await flagOn(async () => {
      await seedLetter(o, { title: "one hat", slug: "one-hat" });
      await run(o, { clone, date: "2026-10-20" }); // the worktree now exists
      const wt = wtOf(clone);
      assert.ok(existsSync(join(wt, ".git")));

      // a SIGKILL inside `worktree add` or a reset: the entry locked, an index.lock left
      g("worktree", "lock", "--reason", "initializing", wt);
      writeFileSync(join(clone, ".git", "worktrees", "drain-worktree", "index.lock"), "");
      await seedLetter(o, { title: "two hats", slug: "two-hats" });
      const lines = [];
      const r1 = await run(o, { clone, date: "2026-10-20", log: (l) => lines.push(l) });
      assert.equal(r1.held ?? 0, 0, "the crossing's mail is not held");
      assert.match(r1.letters.at(-1).commit, /^[0-9a-f]{40}$/);
      assert.ok(lines.some((l) => /clearing its entry and making it again/.test(l)), "and the operator is told it was remade");

      // …and the old DEPLOY recovery: the directory removed by hand, the entry still locked
      g("worktree", "lock", "--reason", "initializing", wt);
      rmSync(wt, { recursive: true, force: true, maxRetries: 5 });
      await seedLetter(o, { title: "three hats", slug: "three-hats" });
      const r2 = await run(o, { clone, date: "2026-10-20" });
      assert.equal(r2.held ?? 0, 0, "a missing-but-locked worktree is remade too");
      assert.match(r2.letters.at(-1).commit, /^[0-9a-f]{40}$/);
      assert.deepEqual(await pendingRows(o), [], "nothing is left pending");
      assert.equal(outboxFiles(clone, "wright").length, 3);
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("F23 · A BATCH WHOSE PUSH LANDED IS LANDED, even when the fetch after it throws", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const { bare, g, origin } = originFor(clone);
  // fetches read a mirror; pushes go to the town; the town's post-receive takes
  // the mirror away, so the push lands and every fetch after it fails
  const mirror = `${clone}-mirror.git`;
  execFileSync("git", ["clone", "-q", "--bare", bare, mirror]);
  g("remote", "set-url", "origin", mirror);
  g("remote", "set-url", "--push", "origin", bare);
  const fwd = (p) => p.replace(/\\/g, "/");
  writeFileSync(join(bare, "hooks", "post-receive"), `#!/bin/sh\nmv "${fwd(mirror)}" "${fwd(mirror)}-gone"\n`, { mode: 0o755 });
  try {
    await pushingOn(() => flagOn(async () => {
      await seedMailAndPaper(o);
      const head = (await pendingRows(o)).at(-1).seq;
      const r = await run(o, { clone, date: "2026-10-20" });
      assert.equal(r.held ?? 0, 0, "nothing is held: the town has every act");
      assert.match(r.batch_commit, /^[0-9a-f]{40}$/);
      assert.equal(origin("rev-parse", "main"), r.batch_commit, "the batch is the town's tip");
      for (const e of [...r.updates, ...r.letters]) assert.equal(e.commit, r.batch_commit, `seq ${e.seq} names the commit that carried it`);
      assert.equal((await townDrainCursor(o)), head, "and the cursor moves past them, so the next crossing replays none");
    }));
  } finally {
    o.close(); dropOdbHomes();
    for (const d of [clone, bare, mirror, `${mirror}-gone`]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("F24 · NOT PUSHING, A BATCH THE CLONE DID NOT TAKE KEEPS THE CURSOR STILL: the next reset would discard it", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await appendTownJournal(o, {
        cls: "update", act: "home", household: "keemin", handle: "wright", ghId: "42", ghLogin: "keeminlee",
        payload: { args: { handle: "wright", body: "A home the clone cannot take yet." } },
      });
      const cursor0 = await townDrainCursor(o);
      // a file in the clone where the batch's file would land: the fast-forward refuses
      mkdirSync(join(clone, "WHITE_PAGES", "wright", "HOME"), { recursive: true });
      writeFileSync(join(clone, "WHITE_PAGES", "wright", "HOME", "HOME.md"), "in the way\n");
      const lines = [];
      const r = await run(o, { clone, date: "2026-10-20", log: (l) => lines.push(l) });
      assert.equal(r.clone_behind, true);
      assert.equal((await townDrainCursor(o)), cursor0, "THE CURSOR STAYS: the batch lives only in a worktree the next crossing resets");
      assert.ok(lines.some((l) => /the clone did not take the batch/.test(l)));
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("F25 · PUSHING, A CLONE DIVERGED BY A STRAY UNPUSHED COMMIT TAKES THE BATCH UNDER IT, so the unit's push still sails", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const { bare, g, origin } = originFor(clone);
  try {
    await pushingOn(() => flagOn(async () => {
      // the server's commit, made and not yet pushed
      writeFileSync(join(clone, "WHITE_PAGES", "limen", "ADDRESS.md"), "---\nhandle: limen\ngithub: gh-limen\nsince: 2026-01-01\n---\n\n# limen, edited\n");
      g("-c", "user.name=server", "-c", "user.email=server@test.invalid", "commit", "-q", "-am", "a stray server commit");
      const stray = g("rev-parse", "HEAD");
      await seedLetter(o);
      const lines = [];
      const r = await run(o, { clone, date: "2026-10-20", log: (l) => lines.push(l) });
      assert.match(r.batch_commit, /^[0-9a-f]{40}$/);
      assert.equal(origin("rev-parse", "main"), r.batch_commit);
      assert.equal(g("rev-parse", "HEAD~1"), r.batch_commit, "the clone's own commit now sits on the batch");
      assert.notEqual(g("rev-parse", "HEAD"), stray, "rebased, not merged");
      assert.ok(lines.some((l) => /its own commits are rebased on top of it/.test(l)), "and the line says so");
      g("push", "-q"); // the unit's belt push: it no longer refuses
      assert.equal(origin("rev-parse", "main"), g("rev-parse", "HEAD"));
    }));
  } finally {
    o.close(); dropOdbHomes();
    for (const d of [clone, bare]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// POS-666 · A LETTER'S LATER WORDS, AND THE BLOCKS (Darko 2026-10-22). The
// crossing sails a letter as its sender last left it: the last amendment's
// body, never a withdrawn letter, and never a letter between two households
// that stand blocked (the silent drop). The rows stay in the log; the cursor
// moves past them. The door half is test/letter-amend.test.mjs; the blocks'
// store half is test/mail-blocks.test.mjs.
// ═══════════════════════════════════════════════════════════════════════════

const laterWord = (o, act, letterSeq, extra = {}) => appendTownJournal(o, {
  cls: "letter", act, household: "keemin", handle: "wright", ghId: "42", ghLogin: "keeminlee",
  payload: { letter_seq: letterSeq, ...extra },
});
const gitLogOf = (clone) => execFileSync("git", ["-C", clone, "log", "--all", "--format=%B"], { encoding: "utf8" });
const allRows = async (o) => (await import("../src/town-journal.mjs")).readTownJournal(o, { sinceSeq: 0 });

test("POS-666 · M1 · an amended letter sails with its LAST body; the amendment rows write nothing of their own", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      const seq = await seedLetter(o);
      const a1 = await laterWord(o, "amend-letter", seq, { body: "limen —\n\nThe second draft." });
      const a2 = await laterWord(o, "amend-letter", seq, { body: "limen —\n\nThe last word." });
      const r = await run(o, { clone, date: "2026-10-22" });
      const files = outboxFiles(clone, "wright");
      assert.equal(files.length, 1, "one letter, one file");
      const text = readFileSync(join(clone, "WHITE_PAGES", "wright", "outbox", files[0]), "utf8");
      // flip: `l.versions.length > 1 ? { ...row, payload: { …, args: l.args } }` in town-bridge.mjs
      assert.match(text, /The last word\./, "the last version sails");
      assert.doesNotMatch(text, /second draft|the drain will materialize/, "and no earlier one");
      assert.equal(r.letters.find((l) => l.seq === seq).version, 3);
      assert.deepEqual(r.letters.filter((l) => l.of === seq).map((l) => l.seq), [a1, a2], "each amendment is reported against its letter");
      assert.equal(r.bounced, 0);
      assert.deepEqual(await pendingRows(o), [], "the cursor moved past all three");
      assert.equal((await allRows(o)).length, 3, "and all three rows are still in the log");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("POS-666 · M2 · a withdrawn letter never becomes a file; its rows stay in the log and the cursor moves past them", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      const seq = await seedLetter(o, { title: "take it back", slug: "take-it-back" });
      const w = await laterWord(o, "withdraw-letter", seq);
      const r = await run(o, { clone, date: "2026-10-22" });
      // flip: the `if (l?.withdrawn)` line in town-bridge.mjs
      assert.deepEqual(outboxFiles(clone, "wright"), [], "it never sails");
      assert.equal(r.letters.find((l) => l.seq === seq).withdrawn, w);
      assert.doesNotMatch(gitLogOf(clone), /take-it-back/, "the town's history never names it");
      assert.deepEqual(await pendingRows(o), []);
      assert.deepEqual((await allRows(o)).map((x) => x.act), ["send-letter", "withdraw-letter"], "nothing was deleted");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("POS-666 · M3 · a letter between two blocked households is STOPPED: no file, no line in the town's history, the cursor moves; another letter sails", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      const blocked = await seedLetter(o, { title: "unwelcome", slug: "unwelcome" });
      const fine = await seedLetter(o, { title: "welcome", slug: "welcome" });
      const asked = [];
      const stopsFor = async (letters) => { asked.push(...letters); return new Set([blocked]); };
      const r = await run(o, { clone, date: "2026-10-22", stopsFor });
      assert.deepEqual(asked.map((l) => [l.seq, l.from, l.to]), [[blocked, "wright", "limen"], [fine, "wright", "limen"]],
        "the crossing asks once, for every letter that would sail");
      // flip: the `if (stopped.has(row.seq))` line in town-bridge.mjs
      assert.equal(r.letters.find((l) => l.seq === blocked).stopped, true);
      const files = outboxFiles(clone, "wright");
      assert.equal(files.length, 1);
      assert.match(files[0], /welcome\.md$/);
      assert.doesNotMatch(files[0], /unwelcome/);
      assert.doesNotMatch(gitLogOf(clone), /unwelcome/, "the batch's commit, the town's public history, never names a stopped letter");
      assert.deepEqual(await pendingRows(o), [], "a stop is a judgement: the cursor moves past it");
      assert.equal(r.bounced, 0, "and it is no bounce: nothing the ferry or the sender reads says it failed");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("POS-666 · M4 · a store that cannot say which households stand blocked HOLDS every letter: no file, the cursor stays", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      const seq = await seedLetter(o);
      const stopsFor = async () => { throw new Error("the record did not answer"); };
      const r = await run(o, { clone, date: "2026-10-22", stopsFor });
      assert.deepEqual(outboxFiles(clone, "wright"), [], "nothing sails a block may stand against");
      assert.equal(r.held, 1);
      assert.equal(r.letters.find((l) => l.seq === seq).code, 503);
      assert.equal((await pendingRows(o)).length, 1, "held, never passed over: the next crossing judges it again");
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("POS-666 · M5 · a later word whose letter is not pending changes nothing and is passed over by name", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      const w = await laterWord(o, "amend-letter", 9_999, { body: "a letter that already sailed" });
      const r = await run(o, { clone, date: "2026-10-22" });
      assert.match(r.letters.find((l) => l.seq === w).passed, /not pending/);
      assert.deepEqual(outboxFiles(clone, "wright"), []);
      assert.deepEqual(await pendingRows(o), []);
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// ═══════════════════════════════════════════════════════════════════════════
// POS-1430 · THE DRAIN RECORDS WHO CAME ASHORE, AFTER THE LANDING
// ═══════════════════════════════════════════════════════════════════════════
//
// The Truey review of #1356: "`src/town-drain.mjs` calls only `berthAshore`.
// … A resident settled by the drain at a crossing still reads 404 until the
// index catches up." The drain is the third road that lands an ADDRESS, and
// it now writes the row the other two write. The record here is the stub's own
// `ashore` table (registry-pool-stub.mjs), so each case reads exactly what the
// crossing wrote; the same row also opens sign-in's harbor stamp (oauth.mjs §
// householdFor) and mail admission (ashore.mjs § recipientsProbe), so those
// are read too. The resident read, over a real store and the ferry's real
// entrypoint, is test/pos-1409-admitted-resident-read.test.mjs.

// src/ashore.mjs § recordAshore
const ASHORE_LAW = "AFTER the address's commit has landed";

/** A join row as the declaration door logs it, anchored, into a house of its own. */
const joinFor = (handle, ghId) => ({
  cls: "join", act: "declare-household", household: `${handle}-house`, handle,
  ghId: String(ghId), ghLogin: `${handle}-gh`,
  payload: { household: `${handle} House`, card: `${handle}'s card.` },
});
const commitTimeOf = (clone, sha) =>
  new Date(execFileSync("git", ["-C", clone, "show", "-s", "--format=%cI", sha], { encoding: "utf8" }).trim()).toISOString();

/** The record for one crossing, seeded from the clone; `stall` names a handle whose membership write the store refuses. */
async function withRecordRefusing(clone, stall, fn) {
  const seeded = poolFromClone(clone);
  const pool = {
    ...seeded,
    async query(text, params) {
      if (stall && /INSERT INTO households\b/i.test(text) && JSON.stringify(params ?? []).includes(`"${stall}"`))
        throw new Error("permission denied for table households");
      return seeded.query(text, params);
    },
  };
  const keep = { pg: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
  Object.assign(process.env, RECORD_ON);
  __setPoolForTest(pool);
  try { return await fn(seeded.state); } finally {
    __setPoolForTest(null);
    if (keep.pg === undefined) delete process.env.WORLD2_PG; else process.env.WORLD2_PG = keep.pg;
    if (keep.url === undefined) delete process.env.WORLD2_PG_URL; else process.env.WORLD2_PG_URL = keep.url;
  }
}
const crossing = (o, clone, over = {}) =>
  runTownDrain(o, { db, doors: TOWN_DOORS, lockHeld: HELD, log: silent, stopsFor: NO_BLOCKS, clone, date: "2026-12-22", ...over });

test("POS-1430 · A1 · the join that landed is recorded ashore at the landed commit by the drain's road, and signs in off the harbor; the join the store stalled is not recorded", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await appendTownJournal(o, joinFor("lands-here", 801));
      await appendTownJournal(o, joinFor("stalls-here", 802));
      await withRecordRefusing(clone, "stalls-here", async (state) => {
        const r = await crossing(o, clone);
        assert.equal(r.ran, true, JSON.stringify(r).slice(0, 400));
        assert.deepEqual(r.settled, ["lands-here"]);
        assert.deepEqual((r.store ?? []).map((s) => s.handle), ["stalls-here"], "the stalled row is named, still pending");
        assert.match(r.commit ?? "", /^[0-9a-f]{40}$/);
        assert.deepEqual(state.ashore.map((a) => [a.handle, a.sha, a.road]), [["lands-here", r.commit, "drain"]],
          `LAW (src/ashore.mjs): "${ASHORE_LAW}": the landed join, at its commit, and the stalled one not at all`);
        assert.equal(state.ashore[0].at, commitTimeOf(clone, r.commit), "the time is the landed commit's");
        assert.equal(existsSync(join(clone, "WHITE_PAGES", "stalls-here")), false, "no address for the stalled row");
        assert.equal(await townDrainCursor(o), 0, "the stall holds the cursor, as before");

        const key = await householdFor(db, 801, "lands-here-gh");
        assert.deepEqual([...(key?.handles ?? [])], ["lands-here"], JSON.stringify(key));
        assert.equal(key.harbor, undefined, "sign-in reads the record: off the harbor at once, the town index held back");
        assert.equal(harborGated(key, "send_letter"), false);
      });
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

test("POS-1430 · A2 · a crossing the house-key judgment holds whole, after the store took the membership and the pin, records nobody ashore: sign-in keeps the harbor stamp", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await appendTownJournal(o, joinFor("held-by-key", 803));
      await withRecordRefusing(clone, null, async (state) => {
        const r = await crossing(o, clone, { storeJudge: () => { throw new Error("an injected trip"); } });
        assert.equal(r.ran, true, JSON.stringify(r).slice(0, 400));
        assert.deepEqual(r.settled, [], "nothing settled");
        assert.match(Object.fromEntries((r.store ?? []).map((s) => [s.handle, s.why]))["held-by-key"] ?? "", /house-key judgment/, "held by the post-store judgment");
        assert.equal(existsSync(join(clone, "WHITE_PAGES", "held-by-key")), false, "no address");
        assert.ok(state.pins.some((p) => p.handle === "held-by-key"),
          "the store took the pin: the harbor stamp is all that stands between this account and the town's writing lanes");
        assert.deepEqual(state.ashore, [], `LAW (src/ashore.mjs): "${ASHORE_LAW}": no address, no record`);
        assert.equal(await townDrainCursor(o), 0, "still pending: the cursor holds, as before");

        const key = await householdFor(db, 803, "held-by-key-gh");
        assert.deepEqual([...(key?.handles ?? [])], ["held-by-key"], JSON.stringify(key));
        assert.equal(key.harbor, true, "no address and no record: still at the harbor");
        assert.equal(harborGated(key, "send_letter"), true);
      });
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});

// A3 needs a ledger the store-mode landing can verify, so it takes drain-signs.test.mjs's sealed town: the town's own engine
// (from the town clone, as that file imports it), a signed opening line and the town's public key. No town clone, no A3: skipped
// by name, as there.
const REAL_TOWN = await import("./fixture-paths.mjs");
const TOWN_REPO = REAL_TOWN.townClone();
const NO_REAL_TOWN = !TOWN_REPO && REAL_TOWN.NO_TOWN;
async function sealedTownClone() {
  const { pinTown, stageTownTools } = await import("./helpers/pinned-town.mjs");
  const ENGINE = await import(REAL_TOWN.townModuleUrl("tools", "stamp-mint.mjs"));
  const { generateKeyPairSync, createPrivateKey, sign } = await import("node:crypto");
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const dir = tempDir("pm-bridge-sealed-");
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  mkdirSync(join(dir, "tools"), { recursive: true });
  writeFileSync(join(dir, "tools", "households.json"), JSON.stringify({ schema_version: 1, households: {} }, null, 2) + "\n");
  const opening = "- 2026-06-12 · rules: stamps-v1";
  const sig = sign(null, Buffer.from(ENGINE.sealChain([opening])[0], "utf8"),
    createPrivateKey(privateKey.export({ type: "pkcs8", format: "pem" }))).toString("base64url");
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), `# the ledger\n\n${opening} · sig: ${sig}\n`);
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const keyDir = tempDir("pm-bridge-sealed-key-");
  const keyFile = join(keyDir, "stamp-key.pem");
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }));
  const g = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); g("config", "core.autocrlf", "false");
  g("add", "-A"); g("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "a sealed town");
  return { dir, keyDir, env: { STAMP_KEY: keyFile, TOWN_PINS_DIR: pinTown(stageTownTools(dir, TOWN_REPO)) } };
}

test("POS-1430 · A3 · a landing the store did not record (POS-1309's window) is still a landing: its join is recorded ashore at that commit", { skip: NO_REAL_TOWN }, async () => {
  const town = await sealedTownClone();
  const clone = town.dir;
  const o = liveShapeOdb();
  const envWas = Object.fromEntries(Object.keys(town.env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, town.env);
  // the pen's own pool, answering as a store whose COMMIT fails after the git landing (drain-signs.test.mjs's fixture)
  const commits = [];
  const pen = await import("../src/world2-pen.mjs");
  pen.__setPoolForTest({ connect: async () => ({
    query: async (text) => {
      if (/^\s*COMMIT/.test(text)) { commits.push(text); throw new Error("invented COMMIT failure (POS-1430 fixture)"); }
      return { rows: [], rowCount: 0 };
    },
    release() {}, on() {}, removeListener() {},
  }) });
  const was = process.env.STAMP_LINES;
  process.env.STAMP_LINES = "store";
  try {
    await flagOn(async () => {
      await appendTownJournal(o, joinFor("lands-unrecorded", 804));
      await withRecordRefusing(clone, null, async (state) => {
        const r = await crossing(o, clone);
        assert.ok(commits.length > 0, "the stamped landing reached the store's COMMIT");
        const [named] = r.stamp_unrecorded ?? [];
        assert.equal(named?.landing, "drain", `the drain names the window: ${JSON.stringify(r).slice(0, 400)}`);
        assert.equal(r.commit, named.commit, "the answer's commit is the landed one");
        assert.deepEqual(r.settled, ["lands-unrecorded"]);
        assert.deepEqual(state.ashore.map((a) => [a.handle, a.sha, a.road]), [["lands-unrecorded", r.commit, "drain"]],
          `LAW (src/ashore.mjs): "${ASHORE_LAW}": the address landed, so the record follows it`);
      });
    });
  } finally {
    pen.__setPoolForTest(null);
    if (was === undefined) delete process.env.STAMP_LINES; else process.env.STAMP_LINES = was;
    for (const [k, v] of Object.entries(envWas)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    o.close(); dropOdbHomes();
    for (const d of [clone, town.keyDir]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("POS-1430 · A4 · a crossing whose join commit cannot land throws as before and records nobody ashore", async () => {
  const clone = townClone();
  const o = liveShapeOdb();
  const bare = `${clone}-origin.git`;
  const g = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "utf8" }).trim();
  try {
    g("branch", "-M", "main");
    execFileSync("git", ["clone", "-q", "--bare", clone, bare]);
    g("remote", "add", "origin", bare);
    g("fetch", "-q", "origin");
    g("branch", "-q", "--set-upstream-to=origin/main", "main");
    g("remote", "set-url", "--push", "origin", `${clone}-nowhere.git`);
    await pushingOn(() => flagOn(async () => {
      await appendTownJournal(o, joinFor("never-landed", 805));
      await withRecordRefusing(clone, null, async (state) => {
        await assert.rejects(crossing(o, clone), (e) => e?.pen === NOT_LANDED, "the join commit did not land, and the crossing says so by throwing");
        assert.deepEqual(state.ashore, [], `LAW (src/ashore.mjs): "${ASHORE_LAW}": nothing landed, so nothing is recorded`);
        assert.equal(await townDrainCursor(o), 0, "the cursor did not move");
      });
    }));
  } finally { o.close(); dropOdbHomes(); for (const d of [clone, bare]) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); }
});

test("POS-1430 · A5 · a letter in the same crossing to the resident it settles is checked against the record the crossing just wrote, as the door checks it", async () => {
  // Unreachable from today's doors (the door refuses a letter to a handle not yet ashore), so this pins the order, not a road:
  // the record is written before the letters replay, so the crossing's recipient check reads what the door reads from then on.
  const clone = townClone();
  const o = liveShapeOdb();
  try {
    await flagOn(async () => {
      await appendTownJournal(o, joinFor("newly-ashore", 806));
      const seq = await seedLetter(o, { to: "newly-ashore", title: "welcome ashore", slug: "welcome-ashore" });
      await withRecordRefusing(clone, null, async (state) => {
        const r = await crossing(o, clone);
        assert.deepEqual(r.settled, ["newly-ashore"]);
        // the letter first, so a red names the behaviour (flip: move the record's loop below the letters)
        const l = r.letters.find((x) => x.seq === seq);
        assert.equal(l?.bounced, undefined, `not bounced: ${l?.bounced}`);
        assert.equal(r.bounced, 0);
        assert.equal(outboxFiles(clone, "wright").length, 1, "the letter sails to the resident whose address landed in this crossing");
        assert.deepEqual(state.ashore.map((a) => a.handle), ["newly-ashore"]);
      });
    });
  } finally { o.close(); dropOdbHomes(); rmSync(clone, { recursive: true, force: true, maxRetries: 5 }); }
});
