// stamp-path-writers.test.mjs — EVERY STAMP WRITER LANDS THROUGH THE STORE (POS-1309), on a real Postgres.
//
//   node --test test/stamp-path-writers.test.mjs
//
// Darko, 2026-12-08 (POS-1309/b): "finish the store path". With STAMP_LINES=store every supported successful stamp landing leaves
// the store's chain and its signed export at the same verified head, and the readers of that chain read the committed record.
// This file holds the pieces the rest of the suite does not:
//
//   THE LANDING      src/stamp-landing.mjs § landLedger, the one supported landing for lines a town verb wrote (tools/stamp-land.mjs,
//                    bug-stage-plan --land; never the crossing, which refuses an unlanded line: deploy/ferry-crossing.sh
//                    § ledger_landed): it lands an append through the store with the switch on, and with
//                    the switch off it is the pen commit and the store is never touched (the switch is never turned on here); a
//                    ledger whose past moved, or a red verifier, lands nothing.
//   THE ONE WINDOW   git lands and the store's COMMIT then fails: the act is LANDED and UNRECORDED, at the helper and at its callers,
//                    never a plain success and never a refusal a caller would retry (and pay twice); a refusal before git stays a
//                    refusal; the store is behind until a --sync records the existing suffix, which then appears ONCE.
//   THE WARM READER  the public bug history's chain memo (post-history.mjs), warm at 72 paid stage stamps with gifts beside them,
//                    reads 77 after a stage line lands through the store, without the memo being reset (Lyra's regression).
//   THE CENSUS       every office file that writes stamp lines (or drives a town verb that does) is named below with how its lines
//                    land: through the store's seam, or written only and landed by a named caller, or only named. A new writer
//                    is red until it is classified; a lander that loses its seam is red.
//
// The ledgers here are signed by the town's own engine under a throwaway key; the stage lines are the real grammar
// (src/bugs.mjs § stagePaidOf), the stamps invented.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_STORE, startStore } from "./helpers/embedded-store.mjs";
import { LANDED_UNRECORDED, UNRECORDED_EXIT, landStamped, landStampedTold, stampedCommit, syncStampLinesVia, verifyStampLinesVia } from "../src/stamp-lines.mjs";
import { landLedger, ledgerAppendOf } from "../src/stamp-landing.mjs";
import { postPaymentsVia } from "../src/post-history.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLONE = join(ROOT, "town-clone");
const skip = existsSync(join(CLONE, "tools", "stamp-mint.mjs")) ? false : "no town-clone beside the office: the town's engine signs the fixtures";
const LEDGER = join("WHITE_PAGES", "stamp-ledger.md");

const tmp = tempDir("stamp-path-writers-");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const PRIV = privateKey.export({ type: "pkcs8", format: "pem" });
const PUB = publicKey.export({ type: "spki", format: "pem" });
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const GREEN = async () => ({ ok: true, problems: [] }); // the landing's verifier, for fixtures whose throwaway key the pins cannot know
let n = 0;

let engine, store, office, owner;
const ON = () => ({ ...process.env, STAMP_LINES: "store" });
const OFF = () => { const e = { ...process.env }; delete e.STAMP_LINES; return e; };

/** A town whose ledger holds `canonicals`, signed, committed and pushed to a bare origin beside it. */
function town(canonicals) {
  const dir = join(tmp, `town-${++n}`);
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), PUB);
  engine.appendSigned(dir, canonicals, PRIV);
  git(dir, "init", "-q", "-b", "main"); git(dir, "config", "core.autocrlf", "false");
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "seed");
  const origin = `${dir}.git`;
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  git(dir, "remote", "add", "origin", origin); git(dir, "push", "-q", "-u", "origin", "main");
  return dir;
}
const rules = (i) => `- 2026-07-0${1 + (i % 9)} · rules: stamps-v1-${i}`;
const stage = (date, handle, n, post, st) => `- ${date} · MINT → ${handle} · ${n} · for: post:${post}/${st} · by: the-town`;
const gift = (date, handle, n, slug) => `- ${date} · MINT → ${handle} · ${n} · for: gift:${slug} · by: keemin`;
const held = async () => Number((await office.query("SELECT count(*) n FROM stamp_lines")).rows[0].n);
const exported = (dir) => engine.parseStampLedger(readFileSync(join(dir, LEDGER), "utf8")).length;
const originLedger = (dir) => execFileSync("git", ["-C", `${dir}.git`, "show", `main:${LEDGER.split("\\").join("/")}`], { encoding: "utf8" });
const sync = async (dir) => { await office.query("BEGIN"); try { const r = await syncStampLinesVia(office, dir, { engine }); await office.query("COMMIT"); return r; } catch (e) { await office.query("ROLLBACK"); throw e; } };
const reset = () => owner.query("DELETE FROM stamp_lines");

before(async () => {
  if (skip) return;
  engine = await import(pathToFileURL(join(CLONE, "tools", "stamp-mint.mjs")).href);
  store = await startStore({ db: "stamp_path_writers" }).catch((e) => ({ failed: e }));
  if (store.failed) return;
  office = await store.connect("office_api");
  owner = await store.connect("world2_owner");
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), TOWN_PUSH: "1",
    BOT_NAME: "postmark-office[bot]", BOT_EMAIL: "office@postmark.invalid" });
  delete process.env.STAMP_LINES;
});
after(async () => {
  for (const c of [office, owner]) if (c) await c.end().catch(() => {});
  if (store?.stop) await store.stop();
  rmSync(tmp, { recursive: true, force: true });
});
const needStore = (t) => { if (skip) { t.skip(skip); return false; } if (store?.failed) assert.fail(`${NO_STORE}: ${store.failed.message}`); return true; };

// ── THE LANDING ──────────────────────────────────────────────────────────────

test("THE LANDING · with STAMP_LINES=store a town verb's lines land through the store: the store's head is the export's, on the town's main", async (t) => {
  if (!needStore(t)) return;
  await reset();
  const dir = town([rules(0), rules(1), rules(2)]);
  await sync(dir);
  engine.appendSigned(dir, [gift("2026-12-01", "ada", 5, "a-lantern")], PRIV); // what `stamp-mint.mjs --gift` writes: the file only
  assert.deepEqual(ledgerAppendOf(dir).appended?.length, 1);
  const out = await landLedger(dir, { message: "gift: a lantern for ada (by hand)", env: ON(), verify: GREEN, engine, log: () => {} });
  assert.equal(out.landed, true, JSON.stringify(out));
  assert.equal(out.through, "store");
  assert.equal(await held(), 4, "the store holds the line");
  assert.equal(exported(dir), 4);
  assert.match(originLedger(dir), /gift:a-lantern/, "and it is on the town's main");
  const v = await verifyStampLinesVia(office, dir, { engine, pubkeyPem: PUB });
  assert.deepEqual(v.problems, [], "the store's chain verifies and is its export byte for byte");
  assert.deepEqual(await landLedger(dir, { message: "again", env: ON(), verify: GREEN, engine, log: () => {} }), { landed: false, nothing: true }, "nothing new: nothing lands");
});

test("THE LANDING · with the switch OFF it is the pen commit, and the store is never written (the switch is never turned on here)", async (t) => {
  if (!needStore(t)) return;
  await reset();
  const dir = town([rules(0), rules(1)]);
  await sync(dir);
  engine.appendSigned(dir, [gift("2026-12-01", "ada", 5, "a-kettle")], PRIV);
  const out = await landLedger(dir, { message: "gift: a kettle (switch off)", env: OFF(), verify: GREEN, engine, log: () => {} });
  assert.deepEqual([out.landed, out.through], [true, "git"]);
  assert.match(originLedger(dir), /gift:a-kettle/);
  assert.equal(await held(), 2, "the store did not move: with the switch off nothing writes it");
});

test("THE LANDING · a ledger whose past moved, or a red verifier, lands nothing and records nothing", async (t) => {
  if (!needStore(t)) return;
  await reset();
  const dir = town([rules(0), rules(1)]);
  await sync(dir);
  // the past moved: the committed bytes are no longer a prefix of the disk's
  const path = join(dir, LEDGER);
  writeFileSync(path, readFileSync(path, "utf8").replace("stamps-v1-0", "stamps-v1-X"));
  const moved = await landLedger(dir, { message: "x", env: ON(), verify: GREEN, engine, log: () => {} });
  assert.equal(moved.landed, false);
  assert.match(moved.refused, /its past moved/);
  git(dir, "checkout", "--", LEDGER);
  // a red verifier
  engine.appendSigned(dir, [gift("2026-12-01", "ada", 5, "a-red-one")], PRIV);
  const red = await landLedger(dir, { message: "x", env: ON(), verify: async () => ({ ok: false, problems: ["line 3: invented red"] }), log: () => {} });
  assert.equal(red.landed, false);
  assert.match(red.refused, /stamp-verify is red .*invented red/);
  assert.equal(await held(), 2);
  assert.doesNotMatch(originLedger(dir), /a-red-one/, "nothing reached the town's main");
});

// ── THE ONE WINDOW: GIT LANDED, THE STORE'S COMMIT FAILED ────────────────────

test("THE ONE WINDOW · git lands and the store's COMMIT fails: LANDED and UNRECORDED at the helper and at its callers (never a success, never a refusal to retry); a pre-Git refusal stays a refusal; --sync records the existing suffix once", async (t) => {
  if (!needStore(t)) return;
  await reset();
  // a COMMIT-time failure for marked lines: a deferred constraint trigger, the store's own way to fail at COMMIT
  await owner.query(`CREATE OR REPLACE FUNCTION stamp_path_fail_at_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.canonical LIKE '%FAIL-AT-COMMIT%' THEN RAISE EXCEPTION 'invented COMMIT failure (POS-1309 fixture)'; END IF; RETURN NULL; END $$`);
  await owner.query(`CREATE CONSTRAINT TRIGGER stamp_path_fail_at_commit AFTER INSERT ON stamp_lines DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION stamp_path_fail_at_commit()`);
  const tip = (dir) => execFileSync("git", ["-C", `${dir}.git`, "rev-parse", "main"], { encoding: "utf8" }).trim();
  try {
    const dir = town([rules(0), rules(1), rules(2)]);
    await sync(dir);
    const acts = ["lamp", "kettle", "bell", "cup"].map((s, i) => gift(`2026-12-0${2 + i}`, "ada", 7, `FAIL-AT-COMMIT-${s}`));
    const opts = (said) => ({ env: ON(), engine, log: (l) => said.push(l) });

    // THE HELPER: the act's commit is on the town's main, and the answer is neither a sha (a success) nor a refusal
    engine.appendSigned(dir, [acts[0]], PRIV);
    const said = [];
    const thrown = await stampedCommit(dir, [join(dir, LEDGER)], "gift: a lamp", opts(said)).then(() => null, (e) => e);
    assert.equal(thrown?.pen, LANDED_UNRECORDED, "stampedCommit never answers this window as a plain success");
    assert.equal(thrown.commit, tip(dir), "it carries the commit that landed, which is the town's main");
    assert.match(thrown.hint, /do NOT retry/);
    assert.match(said.join("\n"), /LANDED, NOT RECORDED: commit [0-9a-f]{40} .*invented COMMIT failure.* nothing is appended or paid again/);
    assert.equal(await held(), 3, "the store is behind its export by the one line");

    // landStamped (the door execs' seam) never turns the window into the `{ error }` a door would answer as not-landed
    engine.appendSigned(dir, [acts[1]], PRIV);
    const viaDoorSeam = await landStamped(dir, [join(dir, LEDGER)], "gift: a kettle", opts([])).then((v) => ({ value: v }), (e) => ({ thrown: e }));
    assert.equal(viaDoorSeam.thrown?.pen, LANDED_UNRECORDED, `not a refusal and not a success: ${JSON.stringify(viaDoorSeam.value ?? null)}`);
    assert.equal(viaDoorSeam.thrown.commit, tip(dir));

    // a caller that names the window: landed, with the unrecorded store said
    engine.appendSigned(dir, [acts[2]], PRIV);
    const told = await landStampedTold(dir, [join(dir, LEDGER)], "gift: a bell", opts([]));
    assert.deepEqual(Object.keys(told), ["unrecorded"]);
    assert.deepEqual([told.unrecorded.code, told.unrecorded.commit], [LANDED_UNRECORDED, tip(dir)]);

    // THE ACTUAL CALLER of stamp-land and bug-stage-plan --land: landed, through git, and unrecorded
    engine.appendSigned(dir, [acts[3]], PRIV);
    const landed = await landLedger(dir, { message: "gift: a cup (by hand)", env: ON(), verify: GREEN, engine, log: () => {} });
    assert.deepEqual([landed.landed, landed.through, landed.commit, landed.unrecorded?.code], [true, "git", tip(dir), LANDED_UNRECORDED],
      "never `through: store`: the store did not record it");
    assert.equal(await held(), 3, "four acts landed, none recorded: the store is behind by exactly those four lines");

    // A PRE-GIT REFUSAL STAYS A REFUSAL: the town's remote refuses the push, so nothing lands and nothing is recorded
    await owner.query("DROP TRIGGER stamp_path_fail_at_commit ON stamp_lines");
    const hook = join(`${dir}.git`, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho 'invented: the town refuses this push' >&2\nexit 1\n", { mode: 0o755 });
    const before = tip(dir);
    engine.appendSigned(dir, [gift("2026-12-06", "ada", 5, "refused-before-git")], PRIV);
    const refused = await landStampedTold(dir, [join(dir, LEDGER)], "gift: refused before git", opts([]));
    assert.ok(refused?.error && !refused.unrecorded, `a refusal, not the window: ${JSON.stringify(refused)}`);
    assert.equal(tip(dir), before, "nothing reached the town's main");
    assert.equal(await held(), 3, "and nothing was recorded: the store rolled back with the push");
    rmSync(hook);
    git(dir, "checkout", "--", LEDGER);

    // RECOVERY records the EXISTING signed suffix, once: nothing is appended or paid again
    assert.deepEqual(await sync(dir), { held: 3, inserted: 4 });
    for (const act of acts) {
      const inStore = (await office.query("SELECT count(*) n FROM stamp_lines WHERE canonical = $1", [act])).rows[0].n;
      const inExport = originLedger(dir).split("\n").filter((l) => l.startsWith(`${act} · sig:`)).length;
      assert.deepEqual([Number(inStore), inExport], [1, 1], `${act.slice(0, 60)}… is recorded once and exported once`);
    }
    assert.equal(exported(dir), 7);
    assert.deepEqual((await verifyStampLinesVia(office, dir, { engine, pubkeyPem: PUB })).problems, []);
  } finally {
    await owner.query("DROP TRIGGER IF EXISTS stamp_path_fail_at_commit ON stamp_lines");
    await owner.query("DROP FUNCTION IF EXISTS stamp_path_fail_at_commit()");
  }
});

// ── THE ONE WINDOW AT THE REPORTING BOUNDARIES (the FIX of 82c668a5, F2) ─────────
//
// The window above is proved at the helpers. These drive it through the boundaries a resident or an operator reads: the ops
// desk's gift door (src/ops.mjs § giftViaOffice → src/gift-exec.mjs under the town lock → the seam), and tools/stamp-land.mjs's
// own exit. The town is the monthly close's fixture (the town's own tools, pinned; a signed ledger under a throwaway key;
// residents with rooms; a bare origin), so every child runs the code the office runs.

/** A deferred COMMIT-time failure for every stamp line whose text holds `marker`. Answers its own removal. */
async function failAtCommit(marker) {
  await owner.query(`CREATE OR REPLACE FUNCTION stamp_path_fail_at_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.canonical LIKE '%${marker}%' THEN RAISE EXCEPTION 'invented COMMIT failure (POS-1309 fixture)'; END IF; RETURN NULL; END $$`);
  await owner.query(`CREATE CONSTRAINT TRIGGER stamp_path_fail_at_commit AFTER INSERT ON stamp_lines DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION stamp_path_fail_at_commit()`);
  return async () => {
    await owner.query("DROP TRIGGER IF EXISTS stamp_path_fail_at_commit ON stamp_lines");
    await owner.query("DROP FUNCTION IF EXISTS stamp_path_fail_at_commit()");
  };
}

/** `fn` with these process variables set (the gift door hands process.env to its exec), restored after. */
async function withEnv(vars, fn) {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); }
  finally { for (const [k, v] of Object.entries(was)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

test("THE ONE WINDOW AT A REAL MONEY DOOR · the ops desk's gift: git lands, the store's COMMIT fails, and the door answers the gift with its commit and `unrecorded`, never the trip's 'try again'", async (t) => {
  if (!needStore(t)) return;
  const { makeTown } = await import("./helpers/month-close-town.mjs");
  const { giftViaOffice } = await import("../src/ops.mjs");
  const pins = process.env.TOWN_PINS_DIR;
  const town = await makeTown({ tmp, townSource: CLONE });   // sets TOWN_PINS_DIR to the fixture's own pins
  const lock = join(tmp, `gift-door-${n++}.lock`);
  const tipOf = () => execFileSync("git", ["-C", town.origin, "rev-parse", "main"], { encoding: "utf8" }).trim();
  // admitted as Wright's own gift role (POS-810: the door's author is the admitting role's), so the landing is held for his lines too
  const door = (slug, env) => withEnv({ STAMP_KEY: town.keyFile, TOWN_PUSH: "1", TOWN_LOCK: lock, ...env },
    () => giftViaOffice(town.dir, { handle: "ana", amount: 3, slug }, null, { ok: true, role: "gift-wright", by: "wright" }));
  await reset();
  await sync(town.dir);
  const drop = await failAtCommit("fail-at-commit");
  try {
    const before = await held();
    const out = await door("fail-at-commit-lamp", { STAMP_LINES: "store" });
    assert.equal(out.error, undefined, `answered, not refused: ${JSON.stringify(out)}`);
    assert.equal(out.commit, tipOf(), "the gift's commit is the town's main: it landed");
    assert.equal(out.unrecorded?.code, LANDED_UNRECORDED, "and the answer says the store did not record it");
    assert.equal(out.unrecorded.commit, out.commit);
    assert.match(out.unrecorded.hint, /do NOT retry/);
    assert.doesNotMatch(JSON.stringify(out), /try again shortly/, "never the trip's words (FAULT_LOGGED)");
    assert.match(out.line, /gift:fail-at-commit-lamp · by: wright · sig:/, "the admitting role's author");
    assert.equal(await held(), before, "the store is behind by the gift's line");

    // THE CONTROL, switch off: the same door, the plain pen commit, no `unrecorded`, the store untouched
    const plain = await door("a-plain-kettle", { STAMP_LINES: undefined });
    assert.equal(plain.unrecorded, undefined);
    assert.equal(plain.commit, tipOf());
    assert.equal(await held(), before);

    // RECOVERY records the existing lines once: the gift is in the store once and on the town once
    await drop();
    const recovered = await sync(town.dir);
    assert.equal(recovered.inserted, 2, "the two gifts' lines, each recorded once");
    const gift = (await office.query("SELECT count(*) n FROM stamp_lines WHERE canonical LIKE '%gift:fail-at-commit-lamp%'")).rows[0].n;
    assert.equal(Number(gift), 1);
    assert.equal(execFileSync("git", ["-C", town.origin, "show", `main:${LEDGER.split("\\").join("/")}`], { encoding: "utf8" }).split("\n").filter((l) => l.includes("gift:fail-at-commit-lamp")).length, 1);
  } finally {
    await drop();
    if (pins === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pins;
  }
});

test("THE ONE WINDOW AT A PLANNED LANDING · the ballot stake (POST /votes/stake's own stakeViaOffice): git lands, the store's COMMIT fails, and the answer is the stake with its commit, `recorded: false` and `unrecorded`, never its rolled-back vote and never a refusal; the backfill records the vote once", async (t) => {
  if (!needStore(t)) return;
  const { makeTown } = await import("./helpers/month-close-town.mjs");
  const { stakeViaOffice } = await import("../src/votes.mjs");
  const { ingestBallotFiles } = await import("../src/ballots-store.mjs");
  const { ballotPostId } = await import("../src/ballots.mjs");
  const pins = process.env.TOWN_PINS_DIR;
  const town = await makeTown({ tmp, townSource: CLONE });   // sets TOWN_PINS_DIR to the fixture's own pins
  const topic = "fail-at-commit-vote";
  writeFileSync(join(town.dir, "WHITE_PAGES", `ballot-${topic}.json`), JSON.stringify({ topic, title: "The window vote", status: "staking",
    cap_per_household_per_candidate: 20, candidates: ["lumen", "vela"], notes: [] }, null, 2));
  git(town.dir, "add", "-A"); git(town.dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "the ballot"); git(town.dir, "push", "-q");
  await ingestBallotFiles(town.dir, { hand: "keemin" });
  const lock = join(tmp, `ballot-door-${n++}.lock`);
  const tipOf = () => execFileSync("git", ["-C", town.origin, "rev-parse", "main"], { encoding: "utf8" }).trim();
  const votes = async () => Number((await owner.query("SELECT count(*) n FROM responses WHERE post = $1 AND kind = 'vote'", [ballotPostId(topic)])).rows[0].n);
  const door = (handle, candidate, stamps, env) => withEnv({ STAMP_KEY: town.keyFile, TOWN_PUSH: "1", TOWN_LOCK: lock, ...env },
    () => stakeViaOffice(town.dir, { from: handle, topic, candidate, stamps }, { household: handle, handles: new Set([handle]) }));
  const backfill = (...a) => spawnSync(process.execPath, [join(ROOT, "tools", "ballots-backfill.mjs"), "--town", town.dir, ...a], { encoding: "utf8" });
  await reset();
  await sync(town.dir);
  const drop = await failAtCommit("fail-at-commit");
  try {
    // THE PRE-GIT REFUSAL stays a refusal, with nothing landed
    const head = tipOf();
    await assert.rejects(door("ana", "nobody", 3, { STAMP_LINES: "store" }), (e) => e.code === 422 && /not on the ballot/.test(e.defect));
    assert.equal(tipOf(), head, "a refusal lands nothing");

    const before = await held();
    const out = await door("ana", "lumen", 3, { STAMP_LINES: "store" });
    assert.equal(out.error, undefined, `answered, not refused: ${JSON.stringify(out)}`);
    assert.equal(out.refused, undefined);
    assert.equal(out.applied, 3, "the stake's own numbers");
    assert.equal(out.commit, tipOf(), "its commit is the town's main: it landed");
    assert.deepEqual([out.recorded, out.landed], [false, true]);
    assert.equal(out.unrecorded?.code, LANDED_UNRECORDED, "and the answer says the store did not record it");
    assert.equal(out.unrecorded.commit, out.commit);
    assert.match(out.unrecorded.hint, /do NOT stake it again/);
    assert.match(out.note, /Do not stake it again/);
    assert.equal(out.act_id, undefined, "never the rolled-back vote's act");
    assert.equal(out.choice, undefined, "nor the choice's standing with it");
    assert.doesNotMatch(JSON.stringify(out), /try again|invented COMMIT failure/, "no retry words, no cause");
    assert.equal(await votes(), 0, "the vote rolled back with the store's transaction");
    assert.equal(await held(), before, "the store is behind by the stake's line");
    assert.equal(execFileSync("git", ["-C", town.origin, "show", `main:${LEDGER.split("\\").join("/")}`], { encoding: "utf8" })
      .split("\n").filter((l) => l.includes(`stake:${topic}/lumen`)).length, 1, "the stake is on the town once");

    // THE CONTROL, switch off: another resident on the other choice, the plain answer with its act, no `unrecorded`
    const plain = await door("bo", "vela", 2, { STAMP_LINES: undefined });
    assert.equal(plain.unrecorded, undefined);
    assert.equal(plain.recorded, undefined);
    assert.ok(plain.act_id, "a recorded stake names its act");
    assert.equal(plain.commit, tipOf());
    assert.equal(await votes(), 1);

    // RECOVERY: the check names the missing vote, the backfill records it once, a second backfill writes nothing
    await drop();
    assert.equal(backfill("--check").status, 1, "the instrument names the stake the store lacks");
    assert.equal(backfill("--hand", "keemin", "--apply", "--quiet").status, 0);
    assert.equal(backfill("--check").status, 0);
    assert.equal(await votes(), 2, "the window's vote, recorded once beside the control's");
    assert.equal(backfill("--hand", "keemin", "--apply", "--quiet").status, 0);
    assert.equal(await votes(), 2);
  } finally {
    await drop();
    if (pins === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pins;
  }
});

test("THE ONE WINDOW AT THE MAIL BALLOT PASS · a letter's stake lands and the store's COMMIT fails: the pass names it LANDED, NOT RECORDED, never HELD, and the next crossing does not stake it again", async (t) => {
  if (!needStore(t)) return;
  const { makeTown } = await import("./helpers/month-close-town.mjs");
  const { ballotPassRun } = await import("../tools/ballot-pass-run.mjs");
  const { ingestBallotFiles } = await import("../src/ballots-store.mjs");
  const { ballotPostId } = await import("../src/ballots.mjs");
  const pins = process.env.TOWN_PINS_DIR;
  const town = await makeTown({ tmp, townSource: CLONE });   // sets TOWN_PINS_DIR to the fixture's own pins
  const topic = "fail-at-commit-mail", letter = "ana-2026-12-09-to-postmaster-my-ballot";
  writeFileSync(join(town.dir, "WHITE_PAGES", `ballot-${topic}.json`), JSON.stringify({ topic, title: "The mailed vote", status: "staking",
    cap_per_household_per_candidate: 20, candidates: ["lumen", "vela"], notes: [] }, null, 2));
  const inbox = join(town.dir, "WHITE_PAGES", "postmaster", "inbox");
  mkdirSync(inbox, { recursive: true });
  writeFileSync(join(inbox, `${letter}.md`), `---\nid: ${letter}\nfrom: ana\nto: postmaster\nstake_topic: ${topic}\nstake_candidate: lumen\nstake_stamps: 4\n---\n\nmy ballot\n`);
  git(town.dir, "add", "-A"); git(town.dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "the ballot and a letter"); git(town.dir, "push", "-q");
  await ingestBallotFiles(town.dir, { hand: "keemin" });
  const tipOf = () => execFileSync("git", ["-C", town.origin, "rev-parse", "main"], { encoding: "utf8" }).trim();
  const votes = async () => Number((await owner.query("SELECT count(*) n FROM responses WHERE post = $1 AND kind = 'vote'", [ballotPostId(topic)])).rows[0].n);
  const pass = () => withEnv({ STAMP_KEY: town.keyFile, TOWN_PUSH: "1", STAMP_LINES: "store" },
    () => ballotPassRun(town.dir, town.pem, "2026-12-09", { env: { ...process.env }, verify: GREEN }));
  await reset();
  await sync(town.dir);
  const drop = await failAtCommit("fail-at-commit");
  try {
    const before = await held();
    const r = await pass();
    assert.deepEqual([r.processed, r.receipts, r.held], [1, 0, []], `never held for re-reading: ${JSON.stringify(r)}`);
    assert.equal(r.unrecorded.length, 1);
    assert.equal(r.unrecorded[0].letter, letter);
    assert.equal(r.unrecorded[0].code, LANDED_UNRECORDED);
    assert.equal(r.unrecorded[0].commit, tipOf(), "the stake's commit is the town's main: it landed");
    assert.match(r.unrecorded[0].hint, /do NOT stake it again/);
    assert.equal(await votes(), 0, "the vote rolled back with the store's transaction");
    assert.equal(await held(), before);
    const onTown = () => execFileSync("git", ["-C", town.origin, "show", `main:${LEDGER.split("\\").join("/")}`], { encoding: "utf8" })
      .split("\n").filter((l) => l.includes(`via: mail:${letter}`)).length;
    assert.equal(onTown(), 1, "the letter's stake is on the town once");

    // THE NEXT CROSSING reads the ledger's mail stakes and does not stake the letter again
    const again = await pass();
    assert.deepEqual([again.processed, again.unrecorded.length], [0, 0]);
    assert.equal(onTown(), 1);
  } finally {
    await drop();
    if (pins === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pins;
  }
});

// ── THE ONE WINDOW AT THE CROSSING'S PLANNED LANDING (week 52 taking main: POS-1320 with POS-1309) ───────────────────────────────
//
// Rivet on POS-1309, 2026-12-10: "B also applies to `landPlannedStake`. Return `recorded: false`, `landed: true`, commit, the
// existing safe `unrecorded` block and note; no rolled-back `act_id` or `choice`. Cover both an inner `LANDED_UNRECORDED` marker and
// failure of the enclosing store COMMIT after Git landed: the marker can throw before the local `landed` assignment. … In
// `landBallotPlan`, recognize B before ordinary success, retain the landed commit, report it through that function's correctly scoped
// `out.unrecorded`, and preserve its stop-the-remaining-items behavior. Never retry the landed stake."
//
// The crossing plans a letter's stake on a snapshot (ballot-pass-run --plan) and lands it in the shared clone (--land). Each case
// below plans one letter, switch on, and lands it three ways: the store's COMMIT fails after the landing (a deferred trigger, as
// above); landPlannedVia's own post-push sync fails, which throws the marker before `landed` is set (a test-only load hook on
// src/stamp-lines.mjs, in the --land child only: nothing in src/ carries a seam for it, test/helpers/fake-pen.mjs's precedent); and
// the control, with no fault, which records the vote (the writer is live).

async function plannedLetter(topic, letter) {
  const { makeTown } = await import("./helpers/month-close-town.mjs");
  const { planBallotPass } = await import("../tools/ballot-pass-run.mjs");
  const { ingestBallotFiles } = await import("../src/ballots-store.mjs");
  const { ballotPostId } = await import("../src/ballots.mjs");
  const town = await makeTown({ tmp, townSource: CLONE });   // sets TOWN_PINS_DIR to the fixture's own pins
  writeFileSync(join(town.dir, "WHITE_PAGES", `ballot-${topic}.json`), JSON.stringify({ topic, title: "The planned vote", status: "staking",
    cap_per_household_per_candidate: 20, candidates: ["lumen", "vela"], notes: [] }, null, 2));
  const inbox = join(town.dir, "WHITE_PAGES", "postmaster", "inbox");
  mkdirSync(inbox, { recursive: true });
  writeFileSync(join(inbox, `${letter}.md`), `---\nid: ${letter}\nfrom: ana\nto: postmaster\nstake_topic: ${topic}\nstake_candidate: lumen\nstake_stamps: 4\n---\n\nmy ballot\n`);
  git(town.dir, "add", "-A"); git(town.dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "the ballot and a letter"); git(town.dir, "push", "-q");
  await ingestBallotFiles(town.dir, { hand: "keemin" });
  await reset();
  await sync(town.dir);
  // the crossing's plan, on a snapshot clone of the shared one: nothing reaches the store or the shared clone
  // the snapshot is the commit's bytes, as on the box: a Windows checkout's autocrlf would make the plan's ledger no prefix of the clone's
  const snap = join(tmp, `snap-${++n}`), planDir = join(tmp, `plan-${++n}`);
  execFileSync("git", ["clone", "-c", "core.autocrlf=false", "--local", "--no-checkout", "--quiet", town.dir, snap]);
  git(snap, "checkout", "--quiet", "-B", "main", git(town.dir, "rev-parse", "HEAD").trim());
  mkdirSync(planDir, { recursive: true });
  const plan = await withEnv({ STAMP_KEY: town.keyFile, STAMP_LINES: "store" },
    () => planBallotPass(snap, town.pem, "2026-12-10", { env: { ...process.env }, verify: GREEN, planDir }));
  assert.deepEqual([plan.items.length, plan.items[0]?.kind, plan.held], [1, "stake", []], `one planned stake: ${JSON.stringify(plan)}`);
  const planFile = join(planDir, "ballot-1.json");
  writeFileSync(planFile, `${JSON.stringify(plan)}\n`);
  const votes = async () => Number((await owner.query("SELECT count(*) n FROM responses WHERE post = $1 AND kind = 'vote'", [ballotPostId(topic)])).rows[0].n);
  const tipOf = () => execFileSync("git", ["-C", town.origin, "rev-parse", "main"], { encoding: "utf8" }).trim();
  const onTown = () => execFileSync("git", ["-C", town.origin, "show", `main:${LEDGER.split("\\").join("/")}`], { encoding: "utf8" })
    .split("\n").filter((l) => l.includes(`via: mail:${letter}`)).length;
  // the crossing's own call, in its own process, as deploy/ferry-crossing.sh runs it in the landing hold
  const land = (extraArgv = []) => spawnSync(process.execPath, [...extraArgv, join(ROOT, "tools", "ballot-pass-run.mjs"), "--land", planFile, "--town", town.dir],
    { encoding: "utf8", env: { ...process.env, STAMP_KEY: town.keyFile, TOWN_PUSH: "1", STAMP_LINES: "store" } });
  const replan = () => withEnv({ STAMP_KEY: town.keyFile, STAMP_LINES: "store" }, async () => {
    const s = join(tmp, `snap-${++n}`), d = join(tmp, `plan-${++n}`);
    execFileSync("git", ["clone", "-c", "core.autocrlf=false", "--local", "--no-checkout", "--quiet", town.dir, s]);
    git(s, "checkout", "--quiet", "-B", "main", git(town.dir, "rev-parse", "HEAD").trim());
    mkdirSync(d, { recursive: true });
    return planBallotPass(s, town.pem, "2026-12-10", { env: { ...process.env }, verify: GREEN, planDir: d });
  });
  return { town, plan, planDir, votes, tipOf, onTown, land, replan };
}

test("THE ONE WINDOW AT THE PLANNED LANDING · the store's COMMIT fails after the stake landed: landPlannedStake answers B (recorded: false, landed: true, its commit, unrecorded, a note; no act id, no choice), never { error } and never a throw", async (t) => {
  if (!needStore(t)) return;
  const { landPlannedStake } = await import("../src/ballots-store.mjs");
  const pins = process.env.TOWN_PINS_DIR;
  const L = await plannedLetter("fail-at-commit-planned", "ana-2026-12-10-to-postmaster-planned-commit");
  const drop = await failAtCommit("fail-at-commit-planned");
  try {
    // what landBallotPlan does first, under the lock: the plan's exact verified ledger bytes and its receipt in the shared clone
    const item = L.plan.items[0];
    writeFileSync(join(L.town.dir, LEDGER), readFileSync(join(L.planDir, item.ledger), "utf8"));
    const receipt = join(L.town.dir, item.receipt.rel);
    mkdirSync(dirname(receipt), { recursive: true });
    writeFileSync(receipt, item.receipt.content);
    const before = await held();
    const done = await withEnv({ STAMP_KEY: L.town.keyFile, TOWN_PUSH: "1", STAMP_LINES: "store" },
      () => landPlannedStake({ clone: L.town.dir, plan: { ...item.stake, paths: [receipt] }, message: item.message, env: { ...process.env } }));
    // LAW (Rivet on POS-1309, 2026-12-10): "Return `recorded: false`, `landed: true`, commit, the existing safe `unrecorded` block and note; no rolled-back `act_id` or `choice`."
    assert.deepEqual([done.recorded, done.landed, done.commit], [false, true, L.tipOf()], `"recorded: false, landed: true, commit": ${JSON.stringify(done)}`);
    assert.deepEqual(Object.keys(done.unrecorded ?? {}).sort(), ["code", "commit", "defect", "hint"], "the existing safe unrecorded block, and nothing else in it");
    assert.deepEqual([done.unrecorded.code, done.unrecorded.commit], [LANDED_UNRECORDED, L.tipOf()]);
    assert.match(done.unrecorded.hint, /do NOT stake it again/);
    assert.match(done.note, /landed in the town's ledger at [0-9a-f]{40}.*Do not stake it again/);
    assert.equal("act_id" in done, false, "no rolled-back act id");
    assert.equal("choice" in done, false, "no rolled-back choice");
    assert.equal("error" in done, false, "B is not { error }: until week 52 took main, this window answered { error: { landed: true, … } }");
    assert.equal(await L.votes(), 0, "the vote rolled back with the store's transaction");
    assert.equal(await held(), before, "and its stamp rows");
    assert.equal(L.onTown(), 1, "the stake is on the town once");
  } finally {
    await drop();
    if (pins === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pins;
  }
});

test("THE ONE WINDOW AT THE PLANNED LANDING · landPlannedVia's post-push sync fails (the marker thrown before `landed` is set): ballot-pass-run --land says LANDED, NOT RECORDED, exits 0, keeps the commit, and the letter is never staked again", async (t) => {
  if (!needStore(t)) return;
  const pins = process.env.TOWN_PINS_DIR;
  const L = await plannedLetter("inner-marker-planned", "ana-2026-12-10-to-postmaster-planned-inner");
  // THE PROBE: a load hook, in the --land child only, that makes landPlannedVia's post-push step fail AFTER its commit exists, so
  // landedNotRecorded throws the LANDED_UNRECORDED marker from inside the landing. It refuses unless its anchor is there exactly once.
  const hook = join(tmp, `inner-marker-hook-${++n}.mjs`);
  writeFileSync(hook, [
    `import { registerHooks } from "node:module";`,
    `const ANCHOR = 'if (plan && commit && gitIn(clone, "rev-parse", ';`,
    `registerHooks({ load(url, context, nextLoad) {`,
    `  const r = nextLoad(url, context);`,
    `  if (!url.endsWith("/src/stamp-lines.mjs")) return r;`,
    `  const src = String(r.source);`,
    `  if (src.split(ANCHOR).length !== 2) throw new Error("inner-marker probe: its anchor is not in src/stamp-lines.mjs exactly once");`,
    `  return { ...r, source: src.split(ANCHOR).join('if (plan && commit) throw new Error("probe: the post-push sync failed (POS-1309 inner marker)"); ' + ANCHOR) };`,
    `} });`,
    "",
  ].join("\n"));
  try {
    const before = { held: await held(), tip: L.tipOf() };
    const cli = L.land(["--import", pathToFileURL(hook).href]);
    assert.equal(cli.status, 0, `a landed stake is never a trip: ${cli.stderr}`);
    assert.doesNotMatch(cli.stderr, /tripped/);
    assert.match(cli.stderr, /\[stamp-lines\] LANDED, NOT RECORDED: .*probe: the post-push sync failed/, "the probe fired inside the landing, after its commit");
    const tip = L.tipOf();
    assert.notEqual(tip, before.tip, "the stake's commit is on the town: it landed");
    // LAW (Rivet on POS-1309, 2026-12-10): "In `landBallotPlan`, recognize B before ordinary success, retain the landed commit, report it through that function's correctly scoped `out.unrecorded`"
    assert.match(cli.stderr, new RegExp(`\\[ballot-pass\\] LANDED, NOT RECORDED ana-2026-12-10-to-postmaster-planned-inner \\(commit ${tip}\\): .*do NOT stake it again`),
      "said by name with its landed commit");
    assert.match(cli.stdout, /ballot-pass: 0 planned stake\(s\) landed, 1 receipt\(s\) written/, "not counted as an ordinary landing");
    assert.equal(await L.votes(), 0, "the vote rolled back with the store's transaction");
    assert.equal(await held(), before.held, "and its stamp rows");
    assert.equal(L.onTown(), 1, "the stake is on the town once");
    // "Never retry the landed stake": the next crossing reads the ledger's mail stakes and plans nothing for the letter
    const next = await L.replan();
    assert.deepEqual([next.items, next.held], [[], []], "the letter is answered");
    assert.equal(L.onTown(), 1);
  } finally {
    if (pins === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pins;
  }
});

test("THE PLANNED LANDING · control: with no fault the planned stake lands AND is recorded (its vote and its rows), and nothing says unrecorded", async (t) => {
  if (!needStore(t)) return;
  const pins = process.env.TOWN_PINS_DIR;
  const L = await plannedLetter("recorded-planned", "ana-2026-12-10-to-postmaster-planned-recorded");
  try {
    const before = await held();
    const cli = L.land();
    assert.equal(cli.status, 0, cli.stderr);
    assert.doesNotMatch(cli.stderr, /NOT RECORDED|tripped/);
    assert.match(cli.stdout, /ballot-pass: 1 planned stake\(s\) landed, 1 receipt\(s\) written/);
    assert.equal(await L.votes(), 1, "the vote is recorded");
    assert.ok(await held() > before, "and the stake's rows are in the store");
    assert.equal(L.onTown(), 1);
  } finally {
    if (pins === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pins;
  }
});

test("THE ONE WINDOW AT AN OPERATOR'S COMMAND · tools/stamp-land.mjs exits 5 (landed, not recorded), 0 when the store records, 1 before git", async (t) => {
  if (!needStore(t)) return;
  const { makeTown } = await import("./helpers/month-close-town.mjs");
  const { main } = await import("../tools/stamp-land.mjs");
  const pins = process.env.TOWN_PINS_DIR;
  const town = await makeTown({ tmp, townSource: CLONE });
  const said = [];
  const land = (message, env) => main(["--clone", town.dir, "--message", message], { log: (l) => said.push(l), err: (l) => said.push(l), env: { ...process.env, ...env } });
  const gift = (slug) => town.M.appendSigned(town.dir, [town.M.giftLine({ date: "2026-12-01", handle: "bo", n: 2, slug, by: "keemin" })], town.pem);
  await reset();
  await sync(town.dir);
  const drop = await failAtCommit("fail-at-commit");
  try {
    gift("fail-at-commit-bell");
    assert.equal(await land("gift: a bell (by hand)", { STAMP_LINES: "store" }), UNRECORDED_EXIT, said.join("\n"));
    assert.match(said.join("\n"), /\[stamp-land\] LANDED, NOT RECORDED: .*do NOT retry/);
    assert.match(town.ledgerText(), /gift:fail-at-commit-bell/);
    await drop();
    gift("a-plain-cup");
    assert.equal(await land("gift: a cup (by hand)", { STAMP_LINES: "store" }), 0, "a recorded landing is 0");
    // before git: the town's remote refuses the push
    const hook = join(town.origin, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    gift("refused-before-git");
    assert.equal(await land("gift: refused", { STAMP_LINES: "store" }), 1, "a refusal before git is 1, never 5");
    rmSync(hook);
  } finally {
    await drop();
    if (pins === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pins;
  }
});

// ── POS-1543 item 2: THE ONE WINDOW AT THE QUEST PASS ─────────────────────────
//
// POS-1518's money-path review: "'Landed, not recorded' is held by no test in the quest pass or the mint runner ... no quest test
// sets STAMP_LINES." The quest pass (tools/quest-pay-plan.mjs) is the command Wright runs by hand: the plan, its digest, then
// --apply, which runs the town's own --quest-mint and stamp-verify and lands the lines through landStampedTold (§ main's apply).
// Here it runs as that command, a child process, end to end: the Hearth quest (its evidence is the town's own main, so no GitHub
// and no store bindings), a fixture town signed by this file's throwaway key and pinned to itself (helpers/pinned-town.mjs §
// pinTown), a bare origin, TOWN_PUSH=1 and STAMP_LINES=store. The fault is the store's own COMMIT-time failure (§ failAtCommit) on
// the quest's line, so the push has happened first. Each run has its controls: clean (exit 0, recorded) and refused before Git
// (exit 1, nothing landed, nothing recorded, the apply put back).

/** A Hearth-quest town: the pinned town's tools, wren's roll and pin, one merged entry, a founded ledger, pushed to a bare origin. */
async function questTown() {
  const { copyTownTools } = await import("./helpers/town-tools.mjs");
  const { pinTown } = await import("./helpers/pinned-town.mjs");
  const dir = join(tmp, `quest-town-${++n}`);
  mkdirSync(dir, { recursive: true });
  copyTownTools(CLONE, dir);
  const mint = readFileSync(join(dir, "tools", "stamp-mint.mjs"), "utf8");
  assert.ok(mint.includes("'hearth-entry': Object.freeze({ amount: 10, once_per: 'household', from: '2026-11-15', until: null })"),
    "the pinned town names the Hearth quest once, open from 2026-11-15 (test/quest-pay-plan.test.mjs § windowTown reads it the same way)");
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), PUB);
  writeFileSync(join(dir, "tools", "github-ids.json"), JSON.stringify({ wren: { login: "wren-gh", id: 4242 } }));
  writeFileSync(join(dir, "tools", "households.json"), JSON.stringify({ households: {
    "the-lantern-house": { name: "The Lantern House", accounts: [{ login: "wren-gh", id: 4242 }], residents: ["wren"] } } }));
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), "# Mail ledger\n\n");
  engine.appendSigned(dir, ["- 2026-06-12 · rules: stamps-v1"], PRIV);
  const g = (args, at) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", "-C", dir, ...args],
    { encoding: "utf8", env: { ...process.env, ...(at ? { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : {}) } });
  g(["init", "-q", "-b", "main"]);
  g(["add", "."]); g(["commit", "-q", "-m", "the fixture town"], "2026-11-08T21:00:00Z");
  const H = join(dir, "PROJECTS", "household-hearths", "the-lantern-house");
  mkdirSync(H, { recursive: true });
  writeFileSync(join(H, "hearth.html"), "<hearth-house></hearth-house>\n");
  writeFileSync(join(H, "hearth.md"), "---\nauthor: wren\n---\nA lantern in the hall.\n");
  g(["add", "."]); g(["commit", "-q", "-m", "the-lantern-house: a Hearth (#5202)"], "2026-12-01T15:00:00Z");
  const origin = `${dir}.git`;
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  g(["remote", "add", "origin", origin]); g(["push", "-q", "-u", "origin", "main"]);
  const keyFile = join(tmp, `quest-key-${n}.pem`);
  writeFileSync(keyFile, PRIV);
  const env = { ...process.env, TOWN_PINS_DIR: pinTown(dir), TOWN_LOCK: join(tmp, `quest-${n}.lock`), TOWN_PUSH: "1", STAMP_LINES: "store" };
  delete env.OFFICE_KEEP; delete env.INVOCATION_ID; // the pass refuses a scheduled run; this is the hand's
  /** The command, as the hand runs it: `{ status, stdout, stderr }`. */
  const pass = (extra = []) => spawnSync(process.execPath, [join(ROOT, "tools", "quest-pay-plan.mjs"), "--town", dir, "--quest", "hearth-entry", "--date", "2026-12-06", ...extra],
    { encoding: "utf8", env, timeout: 300_000 });
  /** Plan, then apply exactly that plan. */
  const apply = () => {
    const plan = pass();
    assert.equal(plan.status, 0, plan.stderr);
    const digest = /^digest: (sha256:[0-9a-f]+)$/m.exec(plan.stdout)?.[1];
    assert.ok(digest, plan.stdout);
    return { plan, out: pass(["--apply", "--key", keyFile, "--expect", digest]) };
  };
  const tipOf = () => execFileSync("git", ["-C", origin, "rev-parse", "main"], { encoding: "utf8" }).trim();
  return { dir, origin, pass, apply, tipOf };
}
const QUEST_LINE = "MINT → wren · 10 · for: quest:hearth-entry/gh:4242 · by: the-town";
const questLinesIn = (text) => text.split("\n").filter((l) => l.includes(QUEST_LINE)).length;

test("POS-1543 · THE ONE WINDOW AT THE QUEST PASS · --apply lands the quest's line and the store's COMMIT fails: exit 5, LANDED, NOT RECORDED with its commit, the act kept; the next pass pays nothing twice", async (t) => {
  if (!needStore(t)) return;
  await reset();
  const q = await questTown();
  await sync(q.dir);
  const before = await held();
  const base = q.tipOf();
  const drop = await failAtCommit("for: quest:hearth-entry/");
  let out;
  try { ({ out } = q.apply()); } finally { await drop(); }
  // THE OUTCOME: exit 5, named as landed and unrecorded, with the do-not-retry hint
  assert.equal(out.status, UNRECORDED_EXIT, `exit 5, landed and not recorded: ${out.stderr}`);
  assert.match(out.stdout, /\[quest-pay-plan\] minted 10 → wren · quest:hearth-entry\/gh:4242 \(hearth:the-lantern-house\)/);
  const said = /\[quest-pay-plan\] LANDED, NOT RECORDED at ([0-9a-f]{40}) — the act landed as \1, and the store did not record its lines: the store is behind its export\. do NOT retry the act: it happened, and a retry would pay twice\./.exec(out.stderr);
  assert.ok(said, `the pass says it, with the commit and the hint: ${out.stderr}`);
  assert.doesNotMatch(out.stderr, /Put back, nothing written/, "never the put-back of a refusal");
  // THE LANDED ACT, kept: the commit is the town's main, holding the quest's line once
  const tip = q.tipOf();
  assert.notEqual(tip, base, "the push happened");
  assert.equal(said[1], tip, "the commit it names is the town's main");
  assert.equal(execFileSync("git", ["-C", q.dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(), tip, "the clone stands on it: no rollback");
  const landed = execFileSync("git", ["-C", q.origin, "show", "main:WHITE_PAGES/stamp-ledger.md"], { encoding: "utf8" });
  assert.equal(questLinesIn(landed), 1, "the quest's line is on the town, once");
  assert.equal(await held(), before, "and the store recorded none of it");
  // NO RETRY, NO DUPLICATE: the next plan finds the household paid, and its apply lands nothing
  const { plan, out: again } = q.apply();
  assert.match(plan.stdout, /0 owed/, plan.stdout);
  assert.match(plan.stdout, /ALREADY PAID/);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /\[quest-pay-plan\] nothing owed/);
  assert.equal(q.tipOf(), tip, "nothing more landed");
  // RECOVERY records the existing line once
  assert.deepEqual(await sync(q.dir), { held: before, inserted: 1 });
  assert.equal(questLinesIn(execFileSync("git", ["-C", q.origin, "show", "main:WHITE_PAGES/stamp-ledger.md"], { encoding: "utf8" })), 1, "still paid once");
});

test("POS-1543 · THE QUEST PASS'S CONTROLS · refused before Git it exits 1 and lands, records and keeps nothing; clean it exits 0 and the store records the line", async (t) => {
  if (!needStore(t)) return;
  await reset();
  const q = await questTown();
  await sync(q.dir);
  const before = await held();
  const base = q.tipOf();
  const ledgerAtBase = readFileSync(join(q.dir, LEDGER), "utf8");
  // PRE-LANDING: the origin refuses the push
  const hook = join(q.origin, "hooks", "pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho 'invented: the town refuses this push (POS-1543 fixture)' >&2\nexit 1\n", { mode: 0o755 });
  let refused;
  try { ({ out: refused } = q.apply()); } finally { rmSync(hook, { force: true }); }
  assert.equal(refused.status, 1, `refused, exit 1: ${refused.stderr}`);
  assert.match(refused.stderr, /quest-pay-plan: the quest lines could not land \(.*\)\. Put back, nothing written\./);
  assert.doesNotMatch(refused.stderr, /LANDED, NOT RECORDED/);
  assert.equal(q.tipOf(), base, "nothing reached the town");
  assert.equal(await held(), before, "nothing recorded");
  assert.equal(readFileSync(join(q.dir, LEDGER), "utf8"), ledgerAtBase, "and the apply was put back: the clone holds no quest line");
  // CLEAN: the same pass lands and the store records its line
  const { out } = q.apply();
  assert.equal(out.status, 0, out.stderr);
  assert.doesNotMatch(`${out.stdout}${out.stderr}`, /NOT RECORDED/);
  assert.notEqual(q.tipOf(), base);
  assert.equal(await held(), before + 1, "the store recorded the quest's line with its commit");
  assert.deepEqual((await verifyStampLinesVia(office, q.dir, { engine, pubkeyPem: PUB })).problems, []);
});

// ── THE WARM READER: 72, THEN 77, GIFTS APART ────────────────────────────────

test("THE WARM READER · the bug history's chain memo, warm at 72 paid stage stamps with gifts beside them, reads 77 after a stage lands through the store, never reset", async (t) => {
  if (!needStore(t)) return;
  await reset();
  // lyra's history: 24 confirmed stages (2 each) and 8 reproduced (3 each) = 72, with three gifts (10 each) interleaved that are not stage pay
  const lines = [rules(0)];
  for (let i = 1; i <= 24; i++) {
    lines.push(stage("2026-10-01", "lyra", 2, `lyra/bug-${i}`, "confirmed"));
    if (i <= 8) lines.push(stage("2026-10-02", "lyra", 3, `lyra/bug-${i}`, "reproduced"));
    if (i % 8 === 0) lines.push(gift("2026-10-03", "lyra", 10, `thanks-${i}`));
  }
  const dir = town(lines);
  await sync(dir);
  const lyraTotal = (paid) => [...paid].filter(([k]) => k.startsWith("lyra/")).reduce((s, [, v]) => s + v, 0);
  // WARM: the memo has read the whole chain (this process's first read, or a later one: either way it is not reset below)
  const warm = await postPaymentsVia(office);
  assert.equal(warm.unavailable, null);
  assert.equal(lyraTotal(warm.paid), 72, "72 stage stamps, the three gifts apart");
  assert.ok(![...warm.paid.keys()].some((k) => k.includes("thanks")), "no gift is read as stage pay");
  // the tick pays bug-9's diagnosis: 5 more, landed through the store as the keep and bug-stage-plan --land land it
  engine.appendSigned(dir, [stage("2026-12-04", "lyra", 5, "lyra/bug-9", "diagnosed"), gift("2026-12-04", "lyra", 10, "thanks-again")], PRIV);
  const out = await landLedger(dir, { message: "mint: bug stage pass", env: ON(), verify: GREEN, engine, log: () => {} });
  assert.equal(out.through, "store");
  // the same memo, warm, never reset: the delta read finds the new head and reads only past it
  const after77 = await postPaymentsVia(office);
  assert.equal(lyraTotal(after77.paid), 77, "77: the new stage, read from the committed chain without resetting the memo");
  assert.equal(after77.paid.get("lyra/bug-9/diagnosed"), 5);
  assert.ok(![...after77.paid.keys()].some((k) => k.includes("thanks")), "and the gifts still apart");
});

// ── THE CENSUS ───────────────────────────────────────────────────────────────
//
// Every office file that writes stamp-ledger lines, or names a verb that does, and how its lines land. "lands": the file itself
// lands through the store's seam, and must keep naming it. "writes": it only writes (or plans) lines; `by` names the caller that
// lands them. "names": a comment, a reader, a runner or a report: no line is written here. CAN-FAIL: a writer added anywhere in
// src/, tools/, world2/tools/ or deploy/ without a row is red; a "lands" row whose file no longer names the seam is red.

const APPENDS = /appendHouseKey\b|appendSigned\(|writeFirstIdeaSweep\(|signedRegistryLines\b|carryApply\b|clipApply\(|world(Stake|Unstake|TownReturn)Apply\(|--stage-mint|--stage-recredit|"--welcome"|--invite-mint|"--gift"|--quest-mint|--award-mint|--town-issuance|epoch-close|--meep-correction|"--first-idea"|town-tool\.mjs run stamp-mint\.mjs/;
const SEAM = /landStamped(Told)?\b|stampedCommit\b|landPlannedVia\b|landLedger\b|stamp-land\.mjs|stamp-mint-run|landPlannedMint\b|mintFromStore\b/;

const CENSUS = {
  // through the store's seam
  "deploy/office-keep.sh": { lands: "every store-mode candidate through stamp-mint-run --land (POS-1309); the raw commit is the switch-off road" },
  // POS-1320 with POS-1309 (week 52 taking main): the unit's ExecStart is deploy/ferry-crossing.sh, which lands in short holds (the
  // unit itself no longer names a writer, so it has no row)
  "deploy/ferry-crossing.sh": { lands: "the store mint's plan through stamp-mint-run --land and each planned stake through ballot-pass-run --land (landPlannedStake), inside the holds; a ledger left unlanded is refused, never committed raw (ledger_landed)" },
  "src/ballots-store.mjs": { lands: "stakes and vote mints with landPlannedVia, in the post's transaction" },
  "src/declare-exec.mjs": { lands: "the house's key line with landStamped (POS-1309)" },
  "src/event-sparks.mjs": { lands: "event stakes and returns with landPlannedVia" },
  "src/fund-exec.mjs": { lands: "the funding receipt with landStamped" },
  "src/gift-exec.mjs": { lands: "the gift with landStamped" },
  "src/join-bind.mjs": { lands: "the house's key line with landStamped (POS-1309)" },
  "src/month-close.mjs": { lands: "the close's rows with planStampedCommit + landPlannedVia; refuses with the switch off" },
  "src/parcel-room-exec.mjs": { lands: "the parcel burn with landStamped" },
  "src/post-stake-exec.mjs": { lands: "post stakes with landStamped" },
  "src/pot-stake-exec.mjs": { lands: "pot stakes with landStamped" },
  "src/pot-keep-exec.mjs": { lands: "a staying pot stake's one change (pot-keep, POS-1305) with landStamped" },
  "src/settle-join.mjs": { lands: "the house's key line with landStamped (POS-1309), door and keep settle-pass" },
  "src/stamp-landing.mjs": { lands: "landLedger: the supported landing for a town verb's lines (POS-1309)" },
  "src/town-return-exec.mjs": { lands: "town returns with landStamped" },
  "src/world-stake-exec.mjs": { lands: "world stakes with landStamped" },
  "tools/admit-hand-join.mjs": { lands: "the handle's registry line through settle-join's own act (landStamped), and on a resume appendHouseKey with stampedCommit, the default commit (POS-1829, POS-1309)" },
  "tools/bind-household-account.mjs": { lands: "the house's key lines (admission's appendHouseKey) with stampedCommit, the default commit (POS-1829, POS-1309)" },
  "tools/bug-stage-plan.mjs": { lands: "a hand-run pass with --land (landLedger, POS-1309); the tick lands its own" },
  "tools/convert-idea-marks.mjs": { lands: "stake carries with landStamped" },
  "tools/move-housemate.mjs": { lands: "the key line with stampedCommit, the default commit (POS-1309)" },
  "tools/move-resident.mjs": { lands: "the key line with stampedCommit, the default commit (POS-1309)" },
  "tools/post-award-plan.mjs": { lands: "award mints with landStamped" },
  "tools/quest-pay-plan.mjs": { lands: "quest mints with landStamped" },
  "tools/rekey-household.mjs": { lands: "the re-key lines with landStamped (POS-1309)" },
  "tools/stamp-land.mjs": { lands: "the operator's landLedger CLI (POS-1309)" },
  "world2/tools/stamp-mint-run.mjs": { lands: "mints with mintFromStore / landPlannedMint, the store committing last" },
  // written here, landed by a named caller
  "deploy/invite-pass.mjs": { writes: "invite mints on the keep's snapshot", by: "deploy/office-keep.sh" },
  "deploy/welcome-pass.mjs": { writes: "welcome mints on the keep's snapshot", by: "deploy/office-keep.sh" },
  "src/first-idea-sweep.mjs": { writes: "first-idea mints", by: "src/town-bridge.mjs (the drain's first-idea commit)" },
  "src/house-key.mjs": { writes: "appendHouseKey, the key line helper", by: "each admission and key road above (and src/town-bridge.mjs for the drain)" },
  "src/ledger-pen.mjs": { writes: "signedRegistryLines: signs, appends nothing", by: "its callers" },
  "src/post-stake-engine.mjs": { writes: "carryApply and post stake lines", by: "src/post-stake-exec.mjs, tools/convert-idea-marks.mjs" },
  "src/town-drain.mjs": { writes: "the drain's key lines", by: "src/town-bridge.mjs (the drain's commit)" },
  "src/town-bridge.mjs": { lands: "the drain's commit and the first-idea commit with stampedCommit (POS-1309; landed-unrecorded named in stamp_unrecorded)" },
  "src/town-return.mjs": { writes: "worldTownReturnApply", by: "src/town-return-exec.mjs" },
  "tools/stamp-sandbox-script.mjs": { writes: "the sandbox's scripted events", by: "the sandbox's own throwaway clone (no remote, nothing pushes)" },
  "tools/stamp-sandbox.mjs": { writes: "the sandbox", by: "its throwaway clone (no remote, nothing pushes)" },
  // only named
  "deploy/postmark-paypal-watch.service": { names: "the watcher's docs (it lands through src/fund-exec.mjs)" },
  "deploy/postmark-stripe-watch.service": { names: "the watcher's docs (it lands through src/fund-exec.mjs)" },
  "src/bugs.mjs": { names: "the stage ladder's comments and readers" },
  "src/fund.mjs": { names: "the funding plan's comments (fund-exec lands)" },
  "src/funding.mjs": { names: "the funding grammar's reader" },
  "src/invite-facts.mjs": { names: "the invite plan's reader" },
  "src/quest-standing.mjs": { names: "the quest evidence reader" },
  "src/town-tool.mjs": { names: "the pinned town-tool runner's list (its callers land)" },
  "src/usdc-witness.mjs": { names: "the witness's comments (fund-exec lands)" },
  "tools/funding-report.mjs": { names: "a report" },
  "tools/month-close.mjs": { names: "the close's CLI (src/month-close.mjs lands)" },
  "tools/paypal-watch.mjs": { names: "the watcher (src/fund-exec.mjs lands)" },
  "tools/stripe-watch.mjs": { names: "the watcher (src/fund-exec.mjs lands)" },
  "tools/town-pins.mjs": { names: "the pin list of town tools" },
};

function sourceFiles() {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(join(ROOT, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) { if (rel !== "src/town-pins") walk(rel); continue; }
      if (/\.(mjs|sh|service)$/.test(e.name)) out.push(rel);
    }
  };
  for (const d of ["src", "tools", "world2/tools", "deploy"]) if (existsSync(join(ROOT, d)) && statSync(join(ROOT, d)).isDirectory()) walk(d);
  return out.sort();
}

test("THE CENSUS · every office file that writes stamp lines is named with how they land; every lander still names the store's seam", () => {
  const writers = sourceFiles().filter((f) => APPENDS.test(readFileSync(join(ROOT, f), "utf8")));
  const unnamed = writers.filter((f) => !CENSUS[f]);
  assert.deepEqual(unnamed, [], "a stamp writer the census does not name: say how its lines land (and land them through the store)");
  const stale = Object.keys(CENSUS).filter((f) => !writers.includes(f));
  assert.deepEqual(stale, [], "a census row whose file no longer writes or names stamp lines: take the row out");
  const lost = Object.entries(CENSUS).filter(([, c]) => c.lands).map(([f]) => f).filter((f) => !SEAM.test(readFileSync(join(ROOT, f), "utf8")));
  assert.deepEqual(lost, [], "a lander that no longer names the store's seam");
  for (const [f, c] of Object.entries(CENSUS)) {
    if (c.writes) assert.ok(c.by, `${f}: a writer names the caller that lands its lines`);
    if (c.writes && c.by.startsWith("src/") || c.by?.startsWith("deploy/")) {
      const lander = c.by.split(" ")[0].replace(/,$/, "");
      if (existsSync(join(ROOT, lander))) assert.ok(SEAM.test(readFileSync(join(ROOT, lander), "utf8")) || CENSUS[lander]?.writes, `${f}: its lander ${lander} names the seam`);
    }
  }
});
