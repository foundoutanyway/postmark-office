// settlement-seal.test.mjs — SAVE FIRST, THEN PAY, THEN SEAL, IN NUMBER ORDER (POS-1025/d, POS-1177/a).
//
//   node --test test/settlement-seal.test.mjs
//
// THE RULINGS. Darko 2026-11-21 21:17 EST, POS-1025/d: "Save first, then pay." Wright 02:20Z: "Before any stamps move, the
// settlement durably records what it decided, so a retry repeats the same removals. Each payback carries a town-owned once-only
// id. Stakers are paid at the same moment as today, and POS-1138's rule is unchanged." Wright 03:26Z: "the office seals the saved
// decisions in number order, so a blocked return holds the later seals until it clears"; "A held seal is a blocked settlement,
// and it alarms like one"; and the proof he asked for: "block one return, close two more windows, clear it, and see three seals
// in order with one return paid." Darko 2026-11-21 23:46 EST, POS-1177/a, "Yes, refuse them": between the decided removal and its
// seal the stake door refuses new stakes on the mark ("this mark is being removed at the next seal"); withdrawing still works.
//
// THE RIG is test/town-return.test.mjs's, for the same seam: a real Postgres (test/helpers/settlement-seed.mjs, S10 and S11
// sealed, the town's opposed word on bo/shed before S11), a stand-in World engine that returns whatever the town opposes with its
// subtree (WLD-203's shape), and a scratch town whose tools are the office's OWN pins (POS-1175's once-only writer at town
// 90c49b3a), with a test key. The writer is the real one: src/town-return.mjs § runTownReturn spawns town-return-exec.mjs under
// the flock and every mark's lock, which runs the pinned engine and lands the ledger. The stake door is the real exec
// (src/world-stake.mjs § runExec). The decisions are saved by the clearing's own statements (world-snapshot-seal.mjs §
// saveDecision, after § sealPrepare, at § NEXT_SETTLEMENT_SQL's number) and sealed by the crossing's own tool
// (world2/tools/settlement-seal.mjs § sealSaved). Nothing is pushed. Synthetic handles and marks.

process.env.TOWN_PINS_DIR = "";

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createPublicKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs"; // POS-1078: the stand-in engine is one the office has pinned
import { pinnedTown, pinTown } from "./helpers/pinned-town.mjs";
import { LANDED_UNRECORDED, syncStampLinesVia } from "../src/stamp-lines.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { settlementRig, MARKS, git } from "./helpers/settlement-seed.mjs";
import { runTownReturn, townDate, removalOf } from "../src/town-return.mjs";
import { settlementTakesAway, stancesAtSeal } from "../src/world-settlement.mjs";
import { preflightDecision } from "../src/settlement-preflight.mjs";
import { sealPrepare, saveDecision, sealDecision, NEXT_SETTLEMENT_SQL } from "../world2/tools/world-snapshot-seal.mjs";
import { takeawaysBeforeSeal, PREVIOUS_LIST_SQL } from "../world2/tools/settlement-decides.mjs";
import { sealSaved, SealRefusal, refusedAnswer } from "../world2/tools/settlement-seal.mjs";
import { pendingRemovalOf } from "../src/mark-stake-lock.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const store = await startStore({ db: "settlement_seal_test" });
after(() => store.stop());
const skip = store.skip ?? false;
const { owner, asOffice, seed } = settlementRig(store);

// The stand-in engine: the town's word returns the mark with its declared children, whatever is staked on them.
const ENGINE = tempDir("settlement-seal-engine-");
mkdirSync(join(ENGINE, "tools"));
writeFileSync(join(ENGINE, "tools", "consent.mjs"), 'export const TOWN_WORDS = new Set(["neutral", "opposed"]);\nexport const STANCE_RETURNS_ALONE = true;\n');
writeFileSync(join(ENGINE, "tools", "marks-fold.mjs"), [
  "export function fold({ marks, townWords = null }) {",
  "  const opposed = new Set([...(townWords ?? new Map())].filter(([, w]) => w === 'opposed').map(([id]) => id));",
  "  const kids = (id) => marks.filter((m) => m.parent === id).map((m) => m.id);",
  "  const returned = [...opposed].sort().map((mark) => ({ mark, authority: 'the town (absolute)', returned_from: 'the-town', subtree: kids(mark), state: 'returned' }));",
  "  const away = new Set(returned.flatMap((r) => [r.mark, ...r.subtree]));",
  "  return { marks: marks.filter((m) => !away.has(m.id)).map((m) => ({ id: m.id, parent: m.parent ?? null })), parcels: [], returned };",
  "}", ""].join("\n"));
git(ENGINE, "init", "-q");
git(ENGINE, "-c", "user.name=t", "-c", "user.email=t@t", "add", ".");
git(ENGINE, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "stand-in engine: the town's return, WLD-203's shape");
const LAW = git(ENGINE, "rev-parse", "HEAD");
pinFixtureWorld(ENGINE);   // POS-1078: the stand-in engine is one the office has pinned (its law_sha runs its own code)

// The scratch town: the office's pinned tools, a test key, and a ledger the tests reset to (§ freshTown).
const SHED = "bo/shed", NAME = "bo/shed-name", BENCH = MARKS.bench.slug;
const TOWN = tempDir("settlement-seal-town-");
pinnedTown(TOWN);
mkdirSync(join(TOWN, "WHITE_PAGES"), { recursive: true });
const { privateKey } = generateKeyPairSync("ed25519");
const PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const KEY = join(tempDir("settlement-seal-key-"), "stamp-key.pem");
writeFileSync(KEY, PEM);
execFileSync("git", ["init", "-q", "-b", "main", TOWN]);
const MINT = await import(pathToFileURL(join(TOWN, "tools", "stamp-mint.mjs")).href);
const STAKE = await import(pathToFileURL(join(TOWN, "tools", "world-stake.mjs")).href);
const commitTown = (m) => { git(TOWN, "add", "-A"); git(TOWN, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", m); };
MINT.appendSigned(TOWN, ["- 2026-06-12 · rules: stamps-v1"], PEM);
MINT.appendSigned(TOWN, ["bo", "ann", "cy", "dot"].map((handle) => MINT.giftLine({ date: "2026-09-01", handle, n: 20, slug: "seed", by: "the-town" })), PEM);
STAKE.worldStakeApply(TOWN, { handle: "bo", mark: SHED, n: 6, via: "api", date: "2026-10-02" }, PEM);
STAKE.worldStakeApply(TOWN, { handle: "ann", mark: SHED, n: 3, via: "api", date: "2026-10-02" }, PEM);
STAKE.worldStakeApply(TOWN, { handle: "cy", mark: SHED, n: 5, via: "api", date: "2026-10-02" }, PEM);
STAKE.worldStakeApply(TOWN, { handle: "cy", mark: NAME, n: 2, via: "api", date: "2026-10-02" }, PEM);
STAKE.worldStakeApply(TOWN, { handle: "dot", mark: BENCH, n: 4, via: "api", date: "2026-10-02" }, PEM);
// the town's own dials (POS-1292): the settlement's fold reads the town at a header's position, weight dial included, as a crossing's does
copyFileSync(join(ROOT, "town-clone", "ECONOMY-DIALS.json"), join(TOWN, "ECONOMY-DIALS.json"));
commitTown("fixture town");
const FIXTURE = git(TOWN, "rev-parse", "HEAD");
const freshTown = () => { git(TOWN, "reset", "-q", "--hard", FIXTURE); git(TOWN, "clean", "-qfd"); };

const saved = {};
const setEnv = (k, v) => { if (!(k in saved)) saved[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; };
setEnv("TOWN_CLONE", TOWN);
setEnv("STAMP_KEY", KEY);
setEnv("TOWN_LOCK", join(tempDir("settlement-seal-lock-"), "town.lock"));
setEnv("BOT_NAME", "fixture"); setEnv("BOT_EMAIL", "fixture@test.invalid");
setEnv("TOWN_PUSH", undefined); setEnv("STAMP_LINES", undefined); setEnv("SETTLEMENT_DRY", undefined);
setEnv("TOWN_TZ", "America/New_York");
if (!skip) { setEnv("WORLD2_PG", "1"); setEnv("WORLD2_PG_URL", store.url("office_api")); } // the execs hold each mark's lock in the store
after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
const { runExec } = await import("../src/world-stake.mjs");   // after TOWN_CLONE: the stake door's exec, as the office runs it

const ledger = () => readFileSync(join(TOWN, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
const returnLines = (n) => (ledger().match(new RegExp(` · for: town-return:S${n} · sig: `, "g")) ?? []).length;
const open = () => { const o = new Map(); for (const [k, n] of STAKE.worldStakeState(TOWN).positions) if (n > 0) { const m = k.slice(0, k.lastIndexOf("|")); o.set(m, (o.get(m) ?? 0) + n); } return o; };
const read = (sql, args = []) => owner(async (c) => (await c.query(sql, args)).rows);
const asClearing = async (fn) => { const c = await store.connect("clearing_job"); try { return await fn(c); } finally { await c.end(); } };

// The shed and its name stand in the store, as the cutover's store holds them, so the clearing's statements see them.
const standing = (c) => c.query(
  `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES
     ($1, $2, 'sited', 'bo', 'hh:bo', 'A shed.', $3, '((3,3),(7,7))'::box, 'standing', 501, '{"date":"2026-10-01T00:00:00Z"}'),
     ($4, $5, 'naming', 'bo', 'hh:bo', 'The Lean-To.', NULL, NULL, 'standing', 501, $6)`,
  [randomUUID(), SHED, JSON.stringify({ at: { x: 5, y: 5 }, extent: { w: 4, h: 4 } }), randomUUID(), NAME, JSON.stringify({ date: "2026-10-01T00:00:01Z", name: "The Lean-To", parent_id: SHED })]);
const TOWN_WORD = async () => ({ actor: (await import("../src/town-stance.mjs")).TOWN_SPEAKER, on: SHED, stance: "opposed", as: "town" });
async function setUp() {
  freshTown();
  await seed({ lawSha: LAW, cutover: "S10", sealWords: [await TOWN_WORD()], before: async (c) => {
    await c.query("TRUNCATE marks CASCADE");
    await standing(c);
  } });
  // the rig sealed S10 and S11 under explicit ids: the sequence moves past them, as a clearing's own seals would have
  await owner((c) => c.query("SELECT setval('world_snapshots_id_seq', (SELECT max(id) FROM world_snapshots))"));
}

/**
 * CLOSE A WINDOW AS THE CLEARING'S STEP 8 DOES: in one clearing_job transaction, the versions and lists (§ sealPrepare), the
 * number (§ NEXT_SETTLEMENT_SQL, counting the saved decisions), and the decision saved with its removal's day and town returns.
 */
async function closeWindow(win, { townReturns = null, at, countStances = false }) {
  // the candle tiles time: each window opens where the one before it closed
  await owner((c) => c.query(
    `INSERT INTO windows (id, opens_at, closes_at, status, cleared_at)
     SELECT $1, closes_at, closes_at + interval '12 hours', 'closed', closes_at + interval '12 hours' FROM windows WHERE id = $1 - 1
     ON CONFLICT (id) DO NOTHING`, [win]));
  return asClearing(async (c) => {
    const q = (t, a) => c.query(t, a);
    await q("BEGIN");
    try {
      const prepared = await sealPrepare(q);
      const { rows: [{ next }] } = await q(NEXT_SETTLEMENT_SQL);
      const held = townReturns ? townReturns.flatMap((r) => r.leaving.map((slug) => ({ slug, held: "town-return", mark: r.mark }))) : null;
      // `countStances` (POS-1292): the stance decision recorded as the clearing records it (clearing-job.mjs § takeAway), so the
      // World's verdict rebuilt from the saved header counts the town's words, as a real decision's does
      const stances = countStances ? await stancesAtSeal({ query: q }, { env: { TOWN_STANCE_CUTOVER: "S10" }, number: Number(next) }) : null;
      const d = await saveDecision(q, { windowId: win, stances, settlement: Number(next), held, day: townDate(new Date(at)), townReturns, at, prepared });
      await q("COMMIT");
      return d;
    } catch (e) { await q("ROLLBACK"); throw e; }
  });
}
const RETURNS = [{ mark: SHED, leaving: [SHED, NAME] }];
const writer = (env = process.env) => (a) => runTownReturn(a, { townClone: TOWN, env });
/** The crossing's seal step over the clearing pen; `failSealOnce` makes the first header write fail, after the payment. */
const crossing = ({ through = 999, write = writer(), failSealOnce = false } = {}) => asClearing((c) => {
  let failed = !failSealOnce;
  const client = { query: (t, a) => {
    if (!failed && /INSERT INTO world_snapshots/.test(t)) { failed = true; return Promise.reject(new Error("the store went away mid-seal")); }
    return c.query(t, a);
  } };
  return sealSaved(client, { through, townClone: TOWN, write });
});
const decisionOf = async (win) => (await read("SELECT settlement, day::text AS day, header, town_returns, decided_at FROM settlement_decisions WHERE window_id = $1", [win]))[0];
const sealOf = async (win) => (await read("SELECT * FROM world_snapshots WHERE window_id = $1", [win]))[0];

// ─────────────────────────── port 5: the removal, decided before the seal ────────────────────────────────

test("PORT 5 · THE TOWN'S RETURN IS DECIDED BEFORE THE SEAL: the shed and its name are held by it, its targets saved to pay, and nothing is paid or read of the ledger", { skip }, async () => {
  await setUp();
  const before = ledger();
  const header = (await read("SELECT * FROM world_snapshots WHERE id = 2"))[0];
  const taken = await asClearing(async (c) => {
    const q = (t, a) => c.query(t, a);
    return takeawaysBeforeSeal(q, await settlementTakesAway({ query: q }, { ...header, settlement: 11 }, { worldRepo: ENGINE, townRepo: TOWN, decide: true }));
  });
  assert.deepEqual([...taken.held.values()], [
    { slug: SHED, held: "town-return", mark: SHED },
    { slug: NAME, held: "town-return", mark: SHED },
  ], "both leave with the town's return: held by the seal, never printed or registered, their store rows kept");
  assert.deepEqual(taken.townReturns, RETURNS, "the return the settlement crossing pays");
  assert.equal(ledger(), before, "deciding pays nobody");
  // the fold that cannot run holds w48's fallback (the over-limit forecasts), and says so
  const blind = await asClearing((c) => takeawaysBeforeSeal((t, a) => c.query(t, a), null, { unread: "no engine" }));
  assert.deepEqual(blind.townReturns, []);
  assert.equal(blind.account.unread, "no engine");
});

test("PORT 5 · THE CLEARING ITSELF SAVES THE REMOVAL: clearing-job closes the window with the town's return decided, held in the saved header and its targets saved to pay; nothing is paid or sealed", { skip }, async () => {
  await setUp();
  await owner(async (c) => {
    // window 502 tiles on from 501 and is due; the store's heads name the stand-in engine's law, as the box's ingest would
    await c.query(`INSERT INTO windows (id, opens_at, closes_at, status) SELECT 502, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = 501`);
    await c.query(`INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now()), ('world-marks', $1, now())
                   ON CONFLICT (repo) DO UPDATE SET sha = EXCLUDED.sha`, [LAW, "a".repeat(40)]);
  });
  const before = ledger();
  const r = spawnSync(process.execPath, [join(ROOT, "world2", "tools", "clearing-job.mjs"), "--window", "502", "--world-repo", ENGINE], {
    cwd: ROOT, encoding: "utf8",
    // WORLD_PINS_DIR: the stand-in engine's pins (POS-1078), handed to the clearing as the box hands it the office's own
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job"), TOWN_STANCE_CUTOVER: "S10", TOWN_TZ: "America/New_York", WORLD_PINS_DIR: process.env.WORLD_PINS_DIR },
  });
  const out = `${r.stdout}\n${r.stderr}`;
  assert.equal(r.status, 0, out);
  assert.match(out, /⚑ held: bo\/shed — taken away by the settlement \(town-return\); not published, its store row kept/);
  assert.match(out, /⚑ town return: bo\/shed \(\d mark\(s\)\) is S12's removal, saved for the settlement crossing to pay on \d{4}-\d{2}-\d{2}/);
  const d = await decisionOf(502);
  assert.equal(d.settlement, 12);
  assert.deepEqual(d.town_returns.map((x) => x.mark), [SHED], "the return its removal pays");
  assert.ok(d.header.held.some((h) => h.slug === SHED && h.held === "town-return"), "held by the seal it will be");
  assert.equal(await sealOf(502), undefined, "saved, not sealed");
  assert.equal(ledger(), before, "the clearing pays nobody: it holds no town pen");
  const [{ status }] = await read("SELECT status FROM marks WHERE slug = $1", [SHED]);
  assert.equal(status, "standing", "its store row is kept");
});

// ─────────────────────────── /d: pay, a failed seal, the retry ────────────────────────────────────────────

test("PAY → FAILED SEAL → RETRY ACROSS MIDNIGHT AND A LIVE-INPUT CHANGE: one return, under the saved S and day; the retry pays nobody, names the first, and seals the saved header", { skip }, async () => {
  await setUp();
  // decided one minute before midnight, town time: the removal's day is the 2nd, whatever day the retry runs on
  const d = await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T03:59:00Z" });
  assert.equal(d.settlement, 12, "past S11, the store's newest");
  assert.equal(d.day, "2026-10-02");
  // 1 · paid, then the header write fails: the crossing refuses by name; the stamps are home, the decision stands, nothing sealed
  await assert.rejects(crossing({ failSealOnce: true }), (e) => e instanceof SealRefusal && /S12 \(window 502\) could not be sealed: the store went away mid-seal/.test(e.detail));
  assert.equal(returnLines(12), 4, "the stakers were paid: ann 3, bo 4, cy 5, and cy 2 on the name");
  assert.equal(open().get(SHED), undefined);
  assert.equal(await sealOf(502), undefined, "not sealed");
  assert.deepEqual(await decisionOf(502).then((x) => [x.settlement, x.day, x.header.digest]), [12, "2026-10-02", d.header.digest], "the decision is as it was saved");
  // 2 · the world moves on: the town opposes another mark, and the clock is weeks past the removal's day (today)
  await owner(async (c) => c.query("INSERT INTO acts (at, actor, action, object, class, payload, household) VALUES (now(), $1, 'declare-stance-on', $2, 'stance', $3, $1)",
    [(await import("../src/town-stance.mjs")).TOWN_SPEAKER, BENCH, JSON.stringify({ stance: "opposed", as: "town" })]));
  assert.notEqual(townDate(new Date()), d.day, "the retry runs on another day than the removal's");
  // 3 · the retry: the same decision, the same S and day, the town's once-only answer naming the first, then the saved header
  const out = await crossing();
  assert.equal(out.status, "sealed", JSON.stringify(out));
  const [s] = out.sealed;
  assert.equal(s.settlement, 12);
  assert.equal(s.town_return.removal, "S12");
  assert.equal(s.town_return.date, "2026-10-02", "the SAVED day, never the retry's clock (another day would be the town's 409)");
  assert.equal(s.town_return.already_returned, true);
  assert.equal(s.town_return.id, "town-return:S12");
  assert.equal(s.town_return.first.id, "town-return:S12", "the repeat names the first");
  assert.equal(s.town_return.first.total, 16);
  assert.deepEqual(s.town_return.returned, [], "and pays nobody");
  assert.equal(returnLines(12), 4, "ONE return in the ledger");
  const h = await sealOf(502);
  assert.equal(h.sealed_settlement, 12, "the final seal is the removal the return names");
  assert.equal(removalOf(h.sealed_settlement), s.town_return.removal);
  assert.equal(h.digest, d.header.digest, "the saved header, not one re-read after the town spoke again");
  assert.equal(new Date(h.taken_at).toISOString(), "2026-10-03T03:59:00.000Z", "sealed as of its decision");
  assert.deepEqual(h.held.map((x) => x.slug), [SHED, NAME]);
  // 4 · and again: a sealed decision is not paid or sealed twice
  const again = await crossing();
  assert.equal(again.status, "nothing-to-seal");
  assert.equal(returnLines(12), 4);
});

// ─────────────────────────── POS-1177/a: no new stake on a mark being removed ──────────────────────────────

test("POS-1177/a · THE STAKE DOOR REFUSES A NEW STAKE WHILE THE SAVED REMOVAL AWAITS ITS SEAL, under the lock, in the ruling's words; withdrawing still works; after the seal the rule is gone", { skip }, async () => {
  await setUp();
  await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T06:00:00Z" });
  const before = ledger();
  for (const mark of [SHED, NAME]) {
    const r = await runExec({ verb: "stake", handle: "dot", mark, n: 1, date: "2026-10-03" });
    assert.equal(r.code, 409, JSON.stringify(r));
    assert.match(r.defect, /^this mark is being removed at the next seal \(".+", S12\)$/);
    assert.match(r.hint, /Withdrawing a stake you already hold still works\. Nothing was staked/);
  }
  assert.equal(ledger(), before, "no line written");
  const back = await runExec({ verb: "unstake", handle: "ann", mark: SHED, n: 1, date: "2026-10-03" });
  assert.equal(back.applied, 1, `an existing stake comes home: ${JSON.stringify(back)}`);
  const elsewhere = await runExec({ verb: "stake", handle: "dot", mark: BENCH, n: 1, date: "2026-10-03" });
  assert.equal(elsewhere.applied, 1, "a mark no removal takes is staked as ever");
  // the return pays every stake there is, the gate reads them home, and the seal lands
  const out = await crossing();
  assert.equal(out.status, "sealed", JSON.stringify(out));
  assert.equal(out.sealed[0].town_return.total, 15, "ann's 2 left, bo 4, cy 5 and 2: everything that stood");
  assert.equal(await asOffice((c) => pendingRemovalOf(c, SHED)), null, "sealed: no longer pending");
  const later = await runExec({ verb: "stake", handle: "dot", mark: SHED, n: 1, date: "2026-10-04" });
  assert.equal(later.applied, 1, "POS-1177's refusal covers only the wait for the seal");
});

test("POS-1177/a · THE QUESTION IS ASKED INSIDE THE LOCK BOUNDARY: the exec holds the town flock and the mark's lock, asks before the engine runs, and the return writes under the same flock and locks", () => {
  const exec = readFileSync(join(ROOT, "src", "world-stake-exec.mjs"), "utf8");
  const held = exec.indexOf("withMarkHeld(payload.mark");
  const asked = exec.indexOf("stakeRefusalUnderLock(client, payload.mark)");
  const engine = exec.indexOf("worldStakeApply(CLONE");
  assert.ok(held > 0 && held < asked && asked < engine, "the mark's lock, then the question, then the engine");
  const lock = readFileSync(join(ROOT, "src", "mark-stake-lock.mjs"), "utf8");
  assert.match(lock, /export async function stakeRefusalUnderLock[\s\S]*?pendingRemovalOf\(client, id\)/, "the stake's question asks the pending removal");
  const door = readFileSync(join(ROOT, "src", "world-stake.mjs"), "utf8");
  assert.match(door, /execUnderTownLock\(exec, JSON\.stringify\(payload\), env\)/, "the exec runs under the town flock");
  const ret = readFileSync(join(ROOT, "src", "town-return-exec.mjs"), "utf8");
  assert.match(ret, /withMarksHeld\(marks, \(\) => penTransaction/, "and the return lands under every mark's lock");
});

// ─────────────────────────── 03:26Z: blocked, and the catch-up in order ────────────────────────────────────

test("BLOCKED, THEN CAUGHT UP IN ORDER: one return blocked, two more windows close, the return clears, and three seals land in number order, each its own frozen header, with one return paid", { skip }, async () => {
  await setUp();
  const d12 = await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T06:00:00Z" });
  // 1 · BLOCK IT: the pen has no key, so the return does not land and the gate holds it (stamps still stand)
  const nokey = { ...process.env, STAMP_KEY: join(tempDir("settlement-seal-nokey-"), "absent.pem") };
  const blocked = await crossing({ write: writer(nokey) });
  assert.equal(blocked.status, "blocked");
  assert.deepEqual(blocked.sealed, []);
  const b = blocked.blocked;
  assert.deepEqual([b.settlement, b.window, b.removal, b.day], [12, 502, "S12", "2026-10-03"]);
  assert.match(b.reason, /^the town's return did not land \(409: not-yet-open\), so its stamps are not home$/);
  assert.deepEqual(b.held[0].stakers, { [SHED]: [{ handle: "ann", n: 3 }, { handle: "bo", n: 6 }, { handle: "cy", n: 5 }], [NAME]: [{ handle: "cy", n: 2 }] },
    "the receipt names who holds the stamps");
  assert.equal(returnLines(12), 0, "nothing paid");
  // 2 · TWO MORE WINDOWS CLOSE (the candle never waits): numbered past the saved S12, each based on the decision before it
  await owner((c) => c.query("UPDATE households SET name = 'Rabbit, renamed after S12 was decided' WHERE true"));
  const d13 = await closeWindow(503, { at: "2026-10-03T18:00:00Z" });
  await owner((c) => c.query("UPDATE marks SET body = 'A bench, painted after S13 was decided.' WHERE slug = $1", [SHED]));
  const d14 = await closeWindow(504, { at: "2026-10-04T06:00:00Z" });
  assert.deepEqual([d13.settlement, d14.settlement], [13, 14], "numbering includes the saved decisions");
  assert.notEqual(d14.header.marks_digest, d13.header.marks_digest, "S14 saw the store as it was when its window closed");
  const prev = await asClearing((c) => c.query(PREVIOUS_LIST_SQL, [504, [SHED]]));
  assert.deepEqual(prev.rows.map((r) => r.slug), [SHED], "the previous state of window 504 is S13's saved list, not the last SEALED one");
  assert.equal(JSON.parse(prev.rows[0].row).body, "A shed.", "as S13 decided it");
  // still blocked: nothing seals past S12
  const still = await crossing({ write: writer(nokey) });
  assert.equal(still.status, "blocked");
  assert.deepEqual(still.waiting, [{ window: 503, settlement: 13 }, { window: 504, settlement: 14 }]);
  assert.deepEqual(await read("SELECT window_id FROM world_snapshots WHERE window_id >= 502"), [], "no seal lands out of order");
  // 3 · CLEARED: the key is back; the same decision pays once, and all three seal in number order
  const out = await crossing();
  assert.equal(out.status, "sealed", JSON.stringify(out));
  assert.deepEqual(out.sealed.map((s) => [s.window, s.settlement]), [[502, 12], [503, 13], [504, 14]]);
  assert.equal(out.sealed[0].town_return.already_returned, false);
  assert.equal(out.sealed[0].town_return.total, 16);
  assert.equal(out.sealed[1].town_return, undefined); assert.equal(out.sealed[2].town_return, undefined);
  assert.equal(returnLines(12), 4, "one return paid");
  assert.equal(returnLines(13) + returnLines(14), 0);
  for (const [win, d] of [[502, d12], [503, d13], [504, d14]]) {
    const h = await sealOf(win);
    assert.deepEqual([h.sealed_settlement, h.digest, h.marks_digest, h.register_digest, new Date(h.taken_at).toISOString()],
      [d.settlement, d.header.digest, d.header.marks_digest, d.header.register_digest, new Date(d.decided_at).toISOString()],
      `window ${win}: its own frozen header`);
  }
});

test("SEALS LAND ONLY IN NUMBER ORDER: the store refuses a later decision's seal while an earlier one waits", { skip }, async () => {
  await setUp();
  await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T06:00:00Z" });
  await closeWindow(503, { at: "2026-10-03T18:00:00Z" });
  const { sealDecision } = await import("../world2/tools/world-snapshot-seal.mjs");
  await assert.rejects(asClearing(async (c) => {
    await c.query("BEGIN");
    try { return await sealDecision((t, a) => c.query(t, a), { windowId: 503 }); } finally { await c.query("ROLLBACK"); }
  }), (e) => e.reason === "out-of-order" && /S13 \(window 503\) waits for S12 \(window 502\)/.test(e.message));
});

// ─────────────────────────── POS-1292: a funded wrong removal blocks before the seal ───────────────────────────────────────
//
// Darko 2026-11-30, POS-1292/a: "Serious means it can't be undone: a settlement about to pay stamps back on a mark it shouldn't be
// removing. That blocks, before the seal." "Everything else warns, and we fix it." Wright, settled: the saved decision is checked
// against "the World's own keep-or-return verdict, rebuilt from the same frozen header and the pinned law"; "Where that verdict
// cannot be rebuilt or measured, it warns and escalates and does not refuse." The town opposes the shed (its word before S11);
// the bench carries dot's 4 stamps and nobody opposes it, so the World keeps it. A saved decision that also returns the bench is
// the wrong one this preflight is for: the declaration-based gate (all its marks closed after its own return) passes it.

// the store's heads, as the box's ingest names them, so a saved header records the law it was decided under (the clearing test's own)
const heads = () => owner((c) => c.query(`INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now()), ('world-marks', $1, now())
                   ON CONFLICT (repo) DO UPDATE SET sha = EXCLUDED.sha`, [LAW, FIXTURE]));
const setUpChecked = async () => { await setUp(); await heads(); };
const WRONG = [{ mark: BENCH, leaving: [BENCH] }, ...RETURNS];
const STOOL = "ann/stool"; // a mark no stamps stand on, which the World keeps too
const checked = ({ worldRepo = ENGINE } = {}) => (q, d) => preflightDecision(q, d, { worldRepo, townRepo: TOWN });
const crossingChecked = ({ write = writer(), preflight = checked() } = {}) =>
  asClearing((c) => sealSaved({ query: (t, a) => c.query(t, a) }, { through: 999, townClone: TOWN, write, preflight }));

test("POS-1292 · THE LEGITIMATE FUNDED RETURN STILL PAYS AND SEALS: the frozen verdict agrees, one return, no warning, and a retry pays nobody", { skip }, async () => {
  await setUpChecked();
  await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T06:00:00Z", countStances: true });
  const out = await crossingChecked();
  assert.equal(out.status, "sealed", JSON.stringify(out));
  assert.equal(out.preflight, undefined, "the verdict agrees: nothing to warn");
  assert.equal(out.sealed[0].town_return.total, 16, "ann 3, bo 6, cy 5 and cy 2 on the name");
  assert.equal(returnLines(12), 4);
  assert.equal((await crossingChecked()).status, "nothing-to-seal", "a sealed decision is not paid or checked twice");
  assert.equal(returnLines(12), 4, "once only");
});

test("POS-1292 · A FUNDED SAVED REMOVAL THE FROZEN VERDICT KEEPS BLOCKS BEFORE ANY RETURN OR SEAL; the declaration-based check alone pays it", { skip }, async () => {
  // THE OLD CHECK: no preflight, the gate alone. It pays dot's 4 back on the bench, reads every declared mark closed, and seals.
  await setUpChecked();
  await closeWindow(502, { townReturns: WRONG, at: "2026-10-03T06:00:00Z", countStances: true });
  const old = await crossing();
  assert.equal(old.status, "sealed", "the declaration-based gate passes the wrong removal");
  assert.equal(old.sealed[0].town_return.total, 20, "and pays dot's 4 back on the bench with the shed's 16");
  // THE NEW CHECK, over the same saved decision: blocked before any return line or seal
  await setUpChecked();
  await closeWindow(502, { townReturns: WRONG, at: "2026-10-03T06:00:00Z", countStances: true });
  const before = ledger();
  const out = await crossingChecked();
  assert.equal(out.status, "blocked", JSON.stringify(out));
  assert.equal(ledger(), before, "no return line: not the shed's, not the bench's");
  assert.equal(open().get(BENCH), 4, "dot's stamps still stand on the bench");
  assert.equal(await sealOf(502), undefined, "nothing sealed");
  assert.deepEqual(out.blocked.funded_wrong_removal, { keeps: [BENCH], funded: { [BENCH]: 4 } });
  assert.equal(out.blocked.reason, "BLOCKED, a funded wrong removal: S12 (window 502) would pay stamps back on cy/bench (4✦), which the World's own verdict, rebuilt from its frozen header and pinned law, keeps. Nothing was paid back and nothing is sealed for it or after it; the decision stands as saved, and a person reads it (POS-1292/a)");
  assert.deepEqual((await decisionOf(502)).town_returns, WRONG, "the decision is never changed");
  // the next crossing asks the same decision again, and blocks again: never re-decided on new inputs
  assert.equal((await crossingChecked()).status, "blocked");
  assert.equal(ledger(), before);
});

test("POS-1292 · AN UNFUNDED DISAGREEMENT WARNS: nothing pays back on the kept mark, the settlement pays its real return and seals, and the warning says why", { skip }, async () => {
  await setUpChecked();
  await closeWindow(502, { townReturns: [{ mark: STOOL, leaving: [STOOL] }, ...RETURNS], at: "2026-10-03T06:00:00Z", countStances: true });
  const out = await crossingChecked();
  assert.equal(out.status, "sealed", JSON.stringify(out));
  assert.equal(out.sealed[0].town_return.total, 16, "the shed's return, and nothing on the stool");
  assert.deepEqual(out.preflight.map((w) => [w.settlement, w.status, w.keeps]), [[12, "disagrees", [STOOL]]]);
  assert.equal(out.preflight[0].words, "warning: S12 (window 502) takes away ann/stool, which the World's own verdict, rebuilt from its frozen header and pinned law, keeps; no stamps stand on it, so nothing pays back, and the settlement goes on (POS-1292/a: we fix it)");
});

test("POS-1292 · A VERDICT THAT CANNOT BE REBUILT WARNS AND ESCALATES, AND REFUSES NOTHING: the saved returns pay as decided, exactly as before", { skip }, async () => {
  await setUpChecked();
  await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T06:00:00Z", countStances: true });
  const broken = tempDir("settlement-seal-no-engine-"); // a World repository with no engine at the header's law
  execFileSync("git", ["init", "-q", broken]);
  const out = await crossingChecked({ preflight: checked({ worldRepo: broken }) });
  assert.equal(out.status, "sealed", JSON.stringify(out));
  assert.equal(out.sealed[0].town_return.total, 16, "the existing payment and gate, unchanged");
  assert.equal(out.preflight[0].status, "unmeasured");
  assert.match(out.preflight[0].words, /^could not measure: S12 \(window 502\)'s town returns were not checked against the World's own verdict, so they pay as decided — the World's verdict could not be rebuilt from S12's frozen header: .+\. A person reads it \(POS-1292\/a: a warning, not a refusal\)$/);
  // and with no World repository at all, the same warning (never silence)
  await setUpChecked();
  await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T06:00:00Z", countStances: true });
  const none = await crossingChecked({ preflight: checked({ worldRepo: null }) });
  assert.equal(none.status, "sealed");
  assert.match(none.preflight[0].words, /no World repository to rebuild the verdict in \(no --world-repo\)/);
});

test("POS-1292 · THE COMPARISON IS FROZEN: a town word said today on the bench changes nothing; the verdict is the saved header's", { skip }, async () => {
  await setUpChecked();
  await closeWindow(502, { townReturns: WRONG, at: "2026-10-03T06:00:00Z", countStances: true });
  const d = await decisionOf(502).then((x) => ({ ...x, window_id: 502 }));
  const ask = () => asClearing((c) => preflightDecision((t, a) => c.query(t, a), d, { worldRepo: ENGINE, townRepo: TOWN }));
  const first = await ask();
  assert.deepEqual([first.status, first.keeps], ["disagrees", [BENCH]]);
  // today the town opposes the bench too: today's World would return it, the frozen header's does not
  await owner(async (c) => c.query("INSERT INTO acts (at, actor, action, object, class, payload, household) VALUES (now(), $1, 'declare-stance-on', $2, 'stance', $3, $1)",
    [(await import("../src/town-stance.mjs")).TOWN_SPEAKER, BENCH, JSON.stringify({ stance: "opposed", as: "town" })]));
  const again = await ask();
  assert.deepEqual([again.status, again.keeps], ["disagrees", [BENCH]], "the same answer: the words at the saved header's seal, never today's");
});

test("POS-1292 · THE FUNDING IS READ WHERE THE MONEY MOVES: a stake that lands on a kept mark after the preview is caught by the exec under its locks", { skip }, async () => {
  await setUpChecked();
  await closeWindow(502, { townReturns: [{ mark: STOOL, leaving: [STOOL] }, ...RETURNS], at: "2026-10-03T06:00:00Z", countStances: true });
  // the preview finds the stool unfunded (a warning); then, before the write, a stake lands on it
  const racing = (q, d) => checked()(q, d).then((p) => {
    STAKE.worldStakeApply(TOWN, { handle: "ann", mark: STOOL, n: 2, via: "api", date: "2026-10-02" }, PEM);
    commitTown("a stake after the preview");
    return p;
  });
  const out = await crossingChecked({ preflight: racing });
  assert.equal(out.status, "blocked", JSON.stringify(out));
  assert.deepEqual(out.blocked.funded_wrong_removal.funded, { [STOOL]: 2 }, "counted at the call, not at the preview");
  assert.equal(returnLines(12), 0, "nothing returned: no town-return line at all");
  assert.equal(open().get(STOOL), 2, "the late stake stands");
  assert.equal(await sealOf(502), undefined);
});

test("POS-1292 · A DRY PREFLIGHT CHANGES NOTHING: it names the disagreement, and pays, seals and writes nothing", { skip }, async () => {
  await setUpChecked();
  await closeWindow(502, { townReturns: WRONG, at: "2026-10-03T06:00:00Z", countStances: true });
  const before = ledger();
  const out = await asClearing((c) => sealSaved({ query: (t, a) => c.query(t, a) }, { through: 999, townClone: TOWN, write: writer(), dryRun: true, preflight: checked() }));
  assert.equal(out.status, "dry");
  assert.equal(out.preflight[0].words, "dry: S12 (window 502) takes away cy/bench, which the World's own verdict, rebuilt from its frozen header and pinned law, keeps; a real crossing reads the stamps on it when it pays, and blocks before the seal if any stand (POS-1292/a)");
  assert.equal(ledger(), before);
  assert.equal(await sealOf(502), undefined);
});

// POS-1292 review (FIX, 2026-11-30): a decision that warned has paid and sealed, so no later crossing asks it again. A later seal in
// the same pass that refuses must still carry that warning into the CLI's refused answer (§ refusedAnswer), which the receipt and the
// preflight-warning escalation read; it stays a refusal.
/** The checked crossing whose `n`th header write fails (the store going away mid-seal), after everything before it. */
const crossingFailingSeal = (n) => asClearing((c) => {
  let writes = 0;
  const client = { query: (t, a) => (/INSERT INTO world_snapshots/.test(t) && ++writes === n ? Promise.reject(new Error("the store went away mid-seal")) : c.query(t, a)) };
  return sealSaved(client, { through: 999, townClone: TOWN, write: writer(), preflight: checked() });
});

test("POS-1292 · AN EARLIER WARNING SURVIVES A LATER SEAL'S REFUSAL into the refused answer: still refused, the warned decision sealed, its words kept", { skip }, async () => {
  await setUpChecked();
  await closeWindow(502, { townReturns: [{ mark: STOOL, leaving: [STOOL] }, ...RETURNS], at: "2026-10-03T06:00:00Z", countStances: true });
  await closeWindow(503, { at: "2026-10-03T18:00:00Z" });
  let thrown;
  await assert.rejects(crossingFailingSeal(2), (e) => { thrown = e; return e instanceof SealRefusal; });
  assert.ok(await sealOf(502), "S12 warned, paid and sealed before the refusal: no later crossing asks it again");
  assert.equal(await sealOf(503), undefined, "S13 refused");
  const out = refusedAnswer(thrown);
  assert.equal(out.status, "refused", "still a refusal, never a seal");
  assert.equal(out.refused, "seal-failed");
  assert.match(out.detail, /^S13 \(window 503\) could not be sealed: the store went away mid-seal/);
  assert.deepEqual(out.preflight.map((w) => [w.settlement, w.status, w.keeps]), [[12, "disagrees", [STOOL]]]);
  assert.equal(out.preflight[0].words, "warning: S12 (window 502) takes away ann/stool, which the World's own verdict, rebuilt from its frozen header and pinned law, keeps; no stamps stand on it, so nothing pays back, and the settlement goes on (POS-1292/a: we fix it)");
});

test("POS-1292 · A REFUSAL WITH NO EARLIER WARNING carries none: the refused answer is as it always was", { skip }, async () => {
  await setUpChecked();
  await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T06:00:00Z", countStances: true });
  let thrown;
  await assert.rejects(crossingFailingSeal(1), (e) => { thrown = e; return e instanceof SealRefusal; });
  assert.deepEqual(refusedAnswer(thrown), { status: "refused", refused: "seal-failed", detail: thrown.detail }, "no preflight key at all");
  // and an error that is not a SealRefusal keeps its own refused shape, a warning carried or not
  const tripped = Object.assign(new Error("a socket closed"), { preflight: [] });
  assert.deepEqual(refusedAnswer(tripped), { status: "refused", refused: "seal-tripped", detail: "a socket closed" });
});

// ─────────────────────────── POS-1543 item 4: an existing seal that is not its saved decision ──────────────────────────
//
// POS-1518's money-path review: "The seal's refusal when a sealed digest isn't the saved one (world-snapshot-seal.mjs) is read in
// the code and held by no test. The shadow's retarget leans on it." sealDecision on a window already sealed answers that seal again
// (a retry) only when it says what the decision saved, its digest and its number; otherwise it refuses, `seal-disagrees`, writing
// nothing. The disagreement is made as the store's owner can make it (the decision row rewritten after its seal), so the stored seal
// is the crossing's own and the test can show it unchanged.

/** sealDecision for `win` in one clearing_job transaction, as sealOne runs it; rolled back on a refusal. → the answer, or the error. */
const sealAgain = (win) => asClearing(async (c) => {
  const q = (t, a) => c.query(t, a);
  await q("BEGIN");
  try { const h = await sealDecision(q, { windowId: win }); await q("COMMIT"); return h; }
  catch (e) { await q("ROLLBACK"); return e; }
});

test("POS-1543 · SEAL-DISAGREES: a window sealed as one header refuses to answer as a saved decision that is not it, by digest or by number, and the stored seal is unchanged; the agreeing re-seal answers the seal again", { skip }, async () => {
  await setUp();
  const d = await closeWindow(502, { at: "2026-10-03T03:59:00Z" });
  const sealed = await crossing();
  assert.equal(sealed.status, "sealed", JSON.stringify(sealed));
  const seal = await sealOf(502);
  assert.equal(seal.digest, d.header.digest);

  // THE CONTROL: the matching re-seal is a retry, answered with the same seal and nothing written
  const again = await sealAgain(502);
  assert.ok(!(again instanceof Error), String(again?.message));
  assert.deepEqual([again.sealed_now, Number(again.id), again.digest, Number(again.sealed_settlement)], [false, Number(seal.id), seal.digest, 12]);
  assert.deepEqual(await sealOf(502), seal, "the stored seal, byte for byte");

  // BY DIGEST: the saved decision now names another header
  const other = `${"f".repeat(63)}0`;
  await owner((c) => c.query("UPDATE settlement_decisions SET header = jsonb_set(header, '{digest}', to_jsonb($2::text)) WHERE window_id = $1", [502, other]));
  const byDigest = await sealAgain(502);
  assert.ok(byDigest instanceof Error, "refused, not answered");
  assert.equal(byDigest.reason, "seal-disagrees");
  assert.equal(byDigest.message, `window 502 is sealed as ${seal.digest.slice(0, 12)} (S12), not as its saved decision ${other.slice(0, 12)} (S12)`);
  assert.deepEqual(await sealOf(502), seal, "the stored seal is unchanged by the refusal");

  // BY NUMBER: the digest agrees again and the saved number does not
  await owner((c) => c.query("UPDATE settlement_decisions SET header = jsonb_set(header, '{digest}', to_jsonb($2::text)), settlement = 13 WHERE window_id = $1", [502, seal.digest]));
  const byNumber = await sealAgain(502);
  assert.ok(byNumber instanceof Error, "refused, not answered");
  assert.equal(byNumber.reason, "seal-disagrees");
  assert.equal(byNumber.message, `window 502 is sealed as ${seal.digest.slice(0, 12)} (S12), not as its saved decision ${seal.digest.slice(0, 12)} (S13)`);
  assert.deepEqual(await sealOf(502), seal, "still unchanged");

  // put back to what was sealed: the window answers again, so the refusals above were the disagreement and nothing else
  await owner((c) => c.query("UPDATE settlement_decisions SET settlement = 12 WHERE window_id = $1", [502]));
  const back = await sealAgain(502);
  assert.equal(back.sealed_now, false, "put back, the re-seal answers again: the refusal was the disagreement, not the window");
});

// ─────────────────────────── POS-1543 item 3: the return's `unrecorded` note reaches the sealed receipt ──────────────────────────
//
// POS-1518's money-path review: "settlement-seal's paidOf drops it". deploy/STAMP-STORE-CUTOVER.md names the town's return among
// the acts whose answer carries `unrecorded: { code: "landed-unrecorded", commit, defect, hint }`, "(the settlement's receipt)".
// The return is the real one, with STAMP_LINES=store: runTownReturn spawns town-return-exec.mjs, which lands its lines through the
// store (stamp-lines.mjs § landStampedTold). The fault is the store's own way to fail at COMMIT: a deferred constraint trigger on the
// return's lines, so Git has the commit and the store does not (test/stamp-path-writers.test.mjs § failAtCommit, the same fixture).
// For the store's signature check the rig's town carries the public key of the key that signs its lines, and is pinned to itself
// for these two tests only (helpers/pinned-town.mjs § pinTown); every other test here runs the office's own pins, as before.

/** `fn(env)` with the rig's town carrying its own public key, pinned to itself, its chain recorded in the store; restored after. */
async function withStoreTown(fn) {
  writeFileSync(join(TOWN, "tools", "stamp-pubkey.pem"), createPublicKey(privateKey).export({ type: "spki", format: "pem" }));
  commitTown("the fixture's own public key (POS-1543)");
  const pins = pinTown(TOWN);
  const was = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pins;
  const office = await store.connect("office_api");
  try {
    await owner((c) => c.query("DELETE FROM stamp_lines"));
    await office.query("BEGIN"); await syncStampLinesVia(office, TOWN, { engine: MINT }); await office.query("COMMIT");
    return await fn({ ...process.env, STAMP_LINES: "store", TOWN_PINS_DIR: pins }, office);
  } finally {
    await office.end().catch(() => {});
    await owner((c) => c.query("DROP TRIGGER IF EXISTS pos1543_return_fails_at_commit ON stamp_lines"));
    await owner((c) => c.query("DROP FUNCTION IF EXISTS pos1543_return_fails_at_commit()"));
    await owner((c) => c.query("DELETE FROM stamp_lines"));
    if (was === undefined) process.env.TOWN_PINS_DIR = ""; else process.env.TOWN_PINS_DIR = was;
  }
}
const heldLines = (office) => office.query("SELECT count(*)::int AS n FROM stamp_lines").then((r) => r.rows[0].n);

test("POS-1543 · A RETURN THAT LANDED AND WAS NOT RECORDED SAYS SO IN THE SEALED RECEIPT: its commit, its defect and its do-not-retry hint; the stamps are home once and nothing pays again", { skip }, async () => {
  await setUp();
  const d = await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T03:59:00Z" });
  assert.equal(d.settlement, 12);
  await withStoreTown(async (env, office) => {
    const held = await heldLines(office);
    // the store's COMMIT fails for the town's return lines only, after Git has them
    await owner((c) => c.query(`CREATE OR REPLACE FUNCTION pos1543_return_fails_at_commit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.canonical LIKE '% · for: town-return:S12' THEN RAISE EXCEPTION 'invented COMMIT failure (POS-1543 fixture)'; END IF; RETURN NULL; END $$`));
    await owner((c) => c.query(`CREATE CONSTRAINT TRIGGER pos1543_return_fails_at_commit AFTER INSERT ON stamp_lines DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION pos1543_return_fails_at_commit()`));
    const out = await crossing({ write: writer(env) });
    assert.equal(out.status, "sealed", JSON.stringify(out));
    const [s] = out.sealed;
    const head = git(TOWN, "rev-parse", "HEAD");
    // THE LANDED ACT: the return is the town's, at the town's head, and it is not rolled back
    assert.equal(returnLines(12), 4, "the stakers were paid: ann 3, bo 4, cy 5, and cy 2 on the name");
    assert.match(git(TOWN, "log", "-1", "--format=%s"), /^town return: S12/);
    assert.equal(s.town_return.commit, head, "the receipt's commit is the landed one");
    // THE NOTE (the fix): the exec's own block, carried whole into the sealed receipt
    assert.deepEqual(Object.keys(s.town_return.unrecorded ?? {}).sort(), ["code", "commit", "defect", "hint"],
      `the seal's receipt carries the return's unrecorded block: ${JSON.stringify(s.town_return)}`);
    assert.equal(s.town_return.unrecorded.code, LANDED_UNRECORDED);
    assert.equal(s.town_return.unrecorded.commit, head, "the commit that landed");
    assert.match(s.town_return.unrecorded.defect, new RegExp(`the act landed as ${head}, and the store did not record its lines`));
    assert.match(s.town_return.unrecorded.hint, /do NOT retry the act: it happened, and a retry would pay twice/);
    // THE STORE IS BEHIND, AND NOTHING RETRIES: the seal landed, the next crossing has nothing to pay, and the ledger holds one return
    assert.equal(await heldLines(office), held, "the store did not record the return's lines");
    assert.equal((await sealOf(502))?.sealed_settlement, 12, "the decision is sealed");
    const again = await crossing({ write: writer(env) });
    assert.equal(again.status, "nothing-to-seal");
    assert.equal(returnLines(12), 4, "ONE return: nothing paid twice");
    // RECOVERY records the existing lines once (the cutover's --sync), and the store then equals its export
    await owner((c) => c.query("DROP TRIGGER pos1543_return_fails_at_commit ON stamp_lines"));
    await office.query("BEGIN");
    const synced = await syncStampLinesVia(office, TOWN, { engine: MINT });
    await office.query("COMMIT");
    assert.deepEqual(synced, { held, inserted: 4 }, "the four landed lines, recorded once");
  });
});

test("POS-1543 · THE CONTROL: the same return through the store with no fault is recorded, and its sealed receipt carries no `unrecorded`", { skip }, async () => {
  await setUp();
  await closeWindow(502, { townReturns: RETURNS, at: "2026-10-03T03:59:00Z" });
  await withStoreTown(async (env, office) => {
    const held = await heldLines(office);
    const out = await crossing({ write: writer(env) });
    assert.equal(out.status, "sealed", JSON.stringify(out));
    const [s] = out.sealed;
    assert.equal(s.town_return.commit, git(TOWN, "rev-parse", "HEAD"));
    assert.equal("unrecorded" in s.town_return, false, "a recorded return's receipt reads as it always did");
    assert.deepEqual(Object.keys(s.town_return).sort(), ["already_returned", "commit", "date", "id", "removal", "returned", "source", "total"].sort(),
      "exactly the fields a recorded receipt carried before POS-1543");
    assert.equal(s.town_return.already_returned, false, "a first return");
    assert.equal(returnLines(12), 4);
    assert.equal(await heldLines(office), held + 4, "the store recorded the return's four lines with its commit");
  });
});
