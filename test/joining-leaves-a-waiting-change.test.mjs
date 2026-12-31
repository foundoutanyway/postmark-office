// joining-leaves-a-waiting-change.test.mjs — A HOUSE ADOPTS NO MARK ITS MAKER HAS SOMETHING WAITING ON (POS-1941).
//
//   node --test test/joining-leaves-a-waiting-change.test.mjs
//
// THE RULE. Joining a household adopts its people's `solo:` marks by filing a copy of each for the next settlement. A mark with a
// change or a withdrawal of its maker's waiting is left alone: the change, when it locks, files the mark under its maker's house by
// itself (materialize.mjs § the ownership grain), and a withdrawal takes it out. So every case asserts the HOUSEHOLD as well as the
// words: if a claim ever stops being filed under its owner's house, leaving it alone stops working, and that is where it shows.
//
// THE RIG is pending-claim-moves-with-it's: a throwaway world, a real Postgres with the whole schema, the real doors with prod's pen
// flags, the real ceremony, and the real `clearing-job.mjs` run as `clearing_job`.
//
// THE FLIPS (each run, then restored):
//   the ceremony adopts a mark with a claim waiting, as it did -> A1, C2, F1, H1, L1, L2, J1 red
//   a withdrawal is not counted as waiting                     -> D1 red
//   a change held for a ruling is not counted as waiting       -> I1 red
//   an adoption pins a rider at the clearing's carry (5.7)     -> C1 red
//   the marks' locks not taken                                 -> J1 red
//   the second look not kept to the locked marks               -> J3 red
//   the candle's not taken                                     -> J2 red
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";
import { markRecord } from "../src/mark-record.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const WORLD = worldClone();
const store = await startStore({ db: "joining_while_waiting" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const WIN = 300, TOWN_SHA = "t".repeat(40), LAW_SHA = "l".repeat(40);
const repo = mkdtempSync(join(tmpdir(), "pos1941-world-")), NO_TOWN = mkdtempSync(join(tmpdir(), "pos1941-no-town-"));
const put = (p, c) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, c); };
const P = { w: 25, h: 25 }, T = { w: 1, h: 1 };
const box = (at, e) => `((${at.x - e.w / 2},${at.y - e.h / 2}),(${at.x + e.w / 2},${at.y + e.h / 2}))`;

// ann: no household, marks under solo:sbx-ann. cy: a house. dee: a ONE-PERSON HOUSE on the roll whose old mark still stands under solo:sbx-dee.
const HOME = { x: 1010, y: 10 }, CYH = { x: 3000, y: 10 }, DEEH = { x: 2000, y: 10 };
const STANDS = { "sbx-ann": { x: 1012, y: 12 }, "sbx-cy": CYH, "sbx-dee": { x: 2002, y: 12 } };
const id = (n) => `c0000000-0000-4000-8000-0000000000${n}`;
const M = {
  home:  { id: "sbx-ann/home", by: "sbx-ann", kind: "parcel", at: HOME, extent: P, body: "ann's home ground.", house: "solo:sbx-ann", uuid: id("01") },
  bench: { id: "sbx-ann/a-bench", by: "sbx-ann", kind: "sited", at: { x: 1005, y: 5 }, extent: T, body: "OLD WORDS bench.", house: "solo:sbx-ann", uuid: id("02") },
  sign:  { id: "sbx-ann/a-sign", by: "sbx-ann", kind: "sited", at: { x: 500, y: 10 }, extent: T, body: "OLD WORDS sign.", house: "solo:sbx-ann", uuid: id("03"), escrow: 1 },
  cyh:   { id: "sbx-cy/home", by: "sbx-cy", kind: "parcel", at: CYH, extent: P, body: "cy's home ground.", house: "hh:sbx-cy", uuid: id("04") },
  deeh:  { id: "sbx-dee/home", by: "sbx-dee", kind: "parcel", at: DEEH, extent: P, body: "dee's home ground.", house: "hh:sbx-dee", uuid: id("05") },
  stool: { id: "sbx-dee/a-stool", by: "sbx-dee", kind: "sited", at: { x: 2003, y: 8 }, extent: T, body: "OLD WORDS stool.", house: "solo:sbx-dee", uuid: id("06") },
};
const rec = (m) => ({ id: m.id, by: m.by, slug: m.id.split("/")[1], kind: m.kind, at: m.at, extent: m.extent });
const FLAGS = ["WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "WORLD2_PG", "WORLD2_PG_URL", "WORLD2_CANDLE", "W2_PEN", "W2_GUARDS", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
let pool, claimsMod, world, callHoldTool, writeThingHolding, appendActFlipped, currentCrossing, __clearHouseCache, joinHousehold, adoptSolo;
if (!skip) {
mkdirSync(join(repo, "tools"), { recursive: true });
for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))) copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
put("tools/where-is.mjs", `
export const NOWHERE = Object.freeze({ x: null, y: null, placed: false, source: null, mark_id: null });
export const QUAY_MARK_ID = "the-town/the-quay";
const STANDS = ${JSON.stringify(STANDS)};
export function homeOf(handle) { const h = STANDS[handle]; return h ? { ...h, mark_id: handle + "/home", placed: true, source: "home", parcel: null } : NOWHERE; }
export function whereIs(handle) { const h = homeOf(handle); return h.placed ? { ...h, position: null } : NOWHERE; }
export function publicResidents() { return []; }
export function porchOf() { return null; }
export function householdOf() { return null; }
export function parcelsFor() { return []; }
export function parcelFor() { return null; }
export function sourceLabel() { return "home"; }
`);
const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
put(`WORLD/marks/let-there-be-light/mark.md`, markRecord(root, "Synthetic world frame."));
for (const m of Object.values(M)) put(`WORLD/marks/${m.id}/mark.md`, markRecord(rec(m), m.body));
put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, ...Object.values(M).map((m) => ({ ...rec(m), body: m.body }))] }));
copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
execFileSync("git", ["init", "-q", "-b", "main", repo]);
execFileSync("git", ["-C", repo, "config", "core.autocrlf", "false"]);
execFileSync("git", ["-C", repo, "add", "-A", "WORLD", "tools"]);
execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);

const { default: pg } = await import("pg");
pool = new pg.Pool({ connectionString: store.url("office_api") });
Object.assign(process.env, { WORLD_CLONE: repo, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), WORLD2_CANDLE: "1", W2_PEN: "hold,mark", W2_GUARDS: "1", TOWN_CLONE: NO_TOWN });
(await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
claimsMod = await import("../src/world2-claims.mjs"); claimsMod.__setPoolForTest(pool);
world = await import("../src/world.mjs");
({ callHoldTool } = await import("../src/world-hold.mjs"));
({ writeThingHolding } = await import("../src/world-units.mjs"));
({ appendActFlipped } = await import("../src/world-journal.mjs"));
({ currentCrossing } = await import("../src/crossings.mjs"));
({ __clearHouseCache } = await import("../src/household-deriver.mjs"));
({ joinHousehold } = await import("../src/ceremony.mjs"));
({ adoptSolo } = await import("../world2/tools/adopt-solo.mjs"));
}
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  if (!skip) { (await import("../src/world2-pen.mjs")).__setPoolForTest(null); claimsMod.__setPoolForTest(null); }
  if (pool) await pool.end();
  await store.stop();
  rmSync(repo, { recursive: true, force: true });
  rmSync(NO_TOWN, { recursive: true, force: true });
});

const owner = async (fn) => { const c = await store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } };
const read = (sql, a = []) => owner(async (c) => (await c.query(sql, a)).rows);
async function seed() {
  __clearHouseCache();
  await owner(async (c) => {
    await c.query("TRUNCATE acts, stamp_projection, escrow_projection, claims, marks, windows, settlements, projection_heads, households, household_pins CASCADE");
    const opened = Date.now() - 6 * 3600e3;
    for (const w of [WIN - 1, WIN]) { const open = w === WIN, opens = new Date(opened - (open ? 0 : 12 * 3600e3)).toISOString();
      await c.query(`INSERT INTO windows (id, opens_at, closes_at, status, cleared_at, receipts) VALUES ($1,$2,$2::timestamptz + interval '12 hours',$3,$4,$5)`,
        [w, opens, open ? "open" : "closed", open ? null : new Date(opened).toISOString(), open ? null : JSON.stringify({ hold_through: 0 })]); }
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law',$1,now()),('town',$2,now())", [LAW_SHA, TOWN_SHA]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES
      ('sbx-cy',0,'Cy',ARRAY['sbx-cy'],'2026-08-01','sbx-cy'),('sbx-dee',1,'Dee',ARRAY['sbx-dee'],'2026-08-01','sbx-dee')`);
    await c.query(`INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sbx-cy','sbx-cy',401,'2026-08-01'),('sbx-dee','sbx-dee',402,'2026-08-01'),('sbx-ann','sbx-ann',403,'2026-08-01')`);
    for (const m of Object.values(M)) {
      const g = JSON.stringify({ slug: m.id, at: m.at, extent: m.extent });
      const { rows: [a] } = await c.query(`INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now()-interval '1 day',$1,$2,'leave-mark',$3,'mark',$4) RETURNING id`,
        [WIN - 1, m.by, m.id, JSON.stringify({ ...rec(m), body: m.body })]);
      const data = JSON.stringify({ by: m.by, kind: m.kind, tier: m.escrow ? "market" : "home", _act_id: String(a.id) });
      await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, submitted_at, body, geometry, bbox, stake, data, slug) VALUES ($1,$2,$3,$4,$5,'locked',now(),now()-interval '1 day',$6,$7,$8::box,0,$9,$10)`,
        [m.uuid, WIN - 1, m.kind, m.by, m.house, m.body, g, box(m.at, m.extent), data, m.id]);
      await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::box,'standing',$9,$10)`,
        [m.uuid, m.id, m.kind, m.by, m.house, m.body, g, box(m.at, m.extent), WIN - 1, data]);
      if (m.escrow) await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,$3,$4,$4,$5,1)`, [TOWN_SHA, m.id, m.by, `hh:${m.by}`, m.escrow]);
    }
    await c.query("INSERT INTO stamp_projection (town_sha, handle, household, balance) VALUES ($1,'sbx-ann','hh:sbx-ann',4),($1,'sbx-cy','hh:sbx-cy',4),($1,'sbx-dee','hh:sbx-dee',4)", [TOWN_SHA]);
  });
}
const keyOf = (h) => ({ household: h, handles: new Set([h]) });
const ok = (r, what) => { if (r?.error) throw new Error(`${what}: ${JSON.stringify(r).slice(0, 900)}`); return r; };
const amend = async (m, by, extra) => ok(await world.leaveMarkViaOffice(repo, { by, slug: m.id.split("/")[1], amend: true, kind: m.kind, ...extra }, keyOf(by)), "amend");
const joinCy = () => joinHousehold({ slug: "sbx-cy", handle: "sbx-ann", coSign: { ghId: 403, ghLogin: "sbx-ann" }, drain: async () => ({ ok: true, stubbed: true }) });
const annJoinsDee = () => joinHousehold({ slug: "sbx-dee", handle: "sbx-ann", coSign: { ghId: 403, ghLogin: "sbx-ann" }, drain: async () => ({ ok: true, stubbed: true }) });
function clear(w = WIN) {
  const r = spawnSync(process.execPath, [JOB, "--window", String(w)], { cwd: ROOT, encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") } });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}
const carry = (thing, who) => writeThingHolding({
  stamp: async () => ({ at: { anchor: null, dx: null, dy: null, unplaced: true }, witnesses: { source: "presence", list: [] } }),
  crossing: () => currentCrossing(), household: () => who,
  append: (e, o = {}) => appendActFlipped(null, { ...e, writtenAt: new Date().toISOString() }, o),
}, { household: who, handles: new Set([who]) }, who, [], { did: "take", thing, holder: who, previous: null, madeBy: thing.split("/")[0] });
const run = (name, fn) => test(name, { skip }, async () => { await seed(); await fn(); });
// THE STAND-IN TOWN'S STAKE RECORD: one stamp behind the bench. The door's ground walk judges only for an owner the roll puts in a house,
// ann has none, and a set-down waits while the ground is unread (POS-1977), unless stamps already stand behind the thing.
const withStampBehindBench = (name, fn) => run(name, async () => {
  mkdirSync(join(NO_TOWN, "tools"), { recursive: true });
  writeFileSync(join(NO_TOWN, "tools", "world-stake.mjs"), [
    `const BENCH = ${JSON.stringify(M.bench.id)};`,
    "export function worldStakeState() { return { positions: new Map([[BENCH + '|sbx-ann', 1]]) }; }",
    "export function deriveWorldMarkWeights() { return { k: null, marks: [] }; }",
    "export function markEscrow(_clone, mark) { return mark === BENCH ? 1 : 0; }",
    "export function retirementBlocked() { return null; }",
    "",
  ].join("\n"));
  const before = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pinTown(NO_TOWN);
  try { await fn(); } finally { // the other cases' town keeps no stake record
    if (before == null) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = before;
    rmSync(join(NO_TOWN, "tools"), { recursive: true, force: true });
  }
});
const annKey = () => ({ household: "sbx-ann", handles: new Set(["sbx-ann"]) });
// a maker with no household: her change is kept a draft until a stamp is behind it, so she stakes it, by the stake door's own promotion
const post = async (m, extra) => { await amend(m, "sbx-ann", extra); const s = await claimsMod.promoteDraftOnStake({ actor: "sbx-ann", householdName: "sbx-ann", key: annKey(), slug: m.id, stamps: 1 }); if (!m.escrow) await owner((c) => c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,'sbx-ann','solo:sbx-ann','solo:sbx-ann',1,1)", [TOWN_SHA, m.id])); return s; };

// ── the assertions ──
const markOf = async (m) => (await read("SELECT status, body, household, geometry->'at' AS at FROM marks WHERE slug=$1", [m.id]))[0];
const settled = (c) => { assert.equal(c.code, 0, c.out.slice(-1500)); return c; };
const expectMark = async (m, want, why) => {
  const got = await markOf(m);
  for (const [k, v] of Object.entries(want)) assert.deepEqual(got?.[k], v, `${why}: ${m.id} ${k}`);
};
const CY = "hh:sbx-cy", DEE = "hh:sbx-dee";

run("K1 join, nothing waiting", async () => {
  await joinCy(); settled(clear());
  await expectMark(M.bench, { household: CY, body: M.bench.body }, "adopted, words unchanged");
  await expectMark(M.home, { household: CY }, "her land adopted");
});
run("A1 posted words, then join", async () => {
  await post(M.bench, { body: "NEW WORDS bench." }); await joinCy(); settled(clear());
  await expectMark(M.bench, { household: CY, body: "NEW WORDS bench." }, "POS-1941: the waiting words stand, in the house");
});
run("A2 join, then posted words", async () => {
  await joinCy(); await amend(M.bench, "sbx-ann", { body: "NEW WORDS bench." }); settled(clear());
  await expectMark(M.bench, { household: CY, body: "NEW WORDS bench." }, "the change after the join");
});
run("A3 posted move, then join", async () => {
  await post(M.bench, { at: { x: 1015, y: 15 }, extent: T, body: M.bench.body }); await joinCy(); settled(clear());
  await expectMark(M.bench, { household: CY, at: { x: 1015, y: 15 } }, "the waiting move stands, in the house");
});
run("B1 draft, join, settle, put forward, settle", async () => {
  await owner((c) => c.query("DELETE FROM escrow_projection WHERE mark=$1", [M.sign.id]));
  await amend(M.sign, "sbx-ann", { body: "NEW WORDS sign." }); await joinCy();
  await claimsMod.promoteDraftOnStake({ actor: "sbx-ann", householdName: "sbx-cy", key: { household: "sbx-cy", handles: new Set(["sbx-ann", "sbx-cy"]) }, slug: M.sign.id, stamps: 1 });
  await owner((c) => c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,'sbx-ann','hh:sbx-cy','hh:sbx-cy',1,1)`, [TOWN_SHA, M.sign.id]));
  settled(clear());
  await expectMark(M.sign, { household: CY, body: "NEW WORDS sign." }, "a private draft put forward after the join");
});
run("C1 land moves with a bench on it, then join", async () => {
  await post(M.home, { at: { x: 1110, y: 10 }, body: M.home.body }); await joinCy(); settled(clear());
  await expectMark(M.home, { household: CY, at: { x: 1110, y: 10 } }, "the land's waiting move stands, in the house");
  await expectMark(M.bench, { household: CY, at: { x: 1105, y: 5 } }, "the bench rides with its land, and lands in the house");
});
run("C2 land's words, then join", async () => {
  await post(M.home, { body: "NEW WORDS home." }); await joinCy(); settled(clear());
  await expectMark(M.home, { household: CY, body: "NEW WORDS home." }, "the land's waiting words stand, in the house");
});
withStampBehindBench("E1 set down, then join", async () => {
  await carry(M.bench.id, "sbx-ann");
  const out = await callHoldTool("world_hold", { thing: M.bench.id, accept: true }, keyOf("sbx-ann"), { verb: "drop" });
  assert.deepEqual(out.set_down?.at && { x: out.set_down.at.x, y: out.set_down.at.y }, STANDS["sbx-ann"], `the rig: set down where she stands: ${JSON.stringify(out.set_down)}`);
  await joinCy(); settled(clear());
  await expectMark(M.bench, { household: CY, at: STANDS["sbx-ann"] }, "#1710's half: the set-down stands, in the house");
});
run("F1 one-person house, a newcomer joins", async () => {
  await amend(M.stool, "sbx-dee", { body: "NEW WORDS stool." }); await annJoinsDee(); settled(clear());
  await expectMark(M.stool, { household: DEE, body: "NEW WORDS stool." }, "a housemate's waiting words survive a newcomer's join");
});
run("G1 the batch while words wait", async () => {
  await amend(M.stool, "sbx-dee", { body: "NEW WORDS stool." });
  await owner((c) => adoptSolo(c, { law: { cap: 5, sha: "x" } })); settled(clear());
  await expectMark(M.stool, { household: DEE, body: "NEW WORDS stool." }, "the batch, then the settlement");
});
run("H1 a waiting change the settlement refuses, then her next one", async () => {
  await post(M.bench, { body: "NEW WORDS bench." });
  await owner(async (c) => { await c.query("DELETE FROM escrow_projection WHERE mark=$1", [M.bench.id]); await c.query("UPDATE stamp_projection SET balance=0 WHERE handle='sbx-ann'"); });
  await joinCy(); settled(clear());
  await expectMark(M.bench, { household: "solo:sbx-ann", body: M.bench.body }, "THE COST, NAMED: refused, the mark waits outside the house for her next change");
  await owner((c2) => c2.query("UPDATE stamp_projection SET balance=4 WHERE handle='sbx-ann'"));
  ok(await world.leaveMarkViaOffice(repo, { by: "sbx-ann", slug: "a-bench", amend: true, kind: "sited", body: "THIRD WORDS bench." }, { household: "sbx-cy", handles: new Set(["sbx-ann", "sbx-cy"]) }), "third");
  settled(clear(WIN + 1));
  await expectMark(M.bench, { household: CY, body: "THIRD WORDS bench." }, "her next change lands, in the house");
});
run("I1 a change held for a person's ruling, then join, then the ruling, then settle", async () => {
  const MOVED = { x: 1110, y: 10 }, RIVAL = { x: 1115, y: 10 };
  // this case is the land's own: the bench on it is filed under the house already, so the joining has no copy of it to file
  await owner((c) => c.query("UPDATE marks SET household = $2 WHERE slug = $1", [M.bench.id, CY]));
  await post(M.home, { at: MOVED, body: "NEW WORDS home." });
  await owner((c) => c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
    VALUES ($1, 'parcel', 'sbx-dee', 'hh:sbx-dee', 'pending', 'A rival.', $2, $3::box, 0, '{}', 'sbx-dee/rival')`,
    [WIN, JSON.stringify({ slug: "sbx-dee/rival", at: RIVAL, extent: P }), box(RIVAL, P)]));
  settled(clear());
  const [held] = await read("SELECT id::text FROM claims WHERE slug = $1 AND status = 'held_review'", [M.home.id]);
  assert.ok(held, "the rig: the two parcel claims contest the ground, and both are held");
  const j = await joinCy();
  assert.ok(j.adopted.left.some((l) => l.slug === M.home.id), `the land is left alone: ${JSON.stringify(j.adopted)}`);
  const r = spawnSync(process.execPath, [join(ROOT, "world2", "tools", "review-rule.mjs"), "--claim", held.id, "--rule", "grant", "--by", "a-mind", "--because", "hers"],
    { cwd: ROOT, encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job"), WORLD2_OFFICE_URL: store.url("office_api") } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(-1500));
  settled(clear(WIN + 1));
  await expectMark(M.home, { household: CY, at: MOVED, body: "NEW WORDS home." }, "the ruling stands after the next settlement, in the house");
});
run("L1 the joining's act names what it filed", async () => {
  await amend(M.stool, "sbx-dee", { body: "NEW WORDS stool." });
  const j = await annJoinsDee();
  const [act] = await read("SELECT effect, payload->'marks' AS marks FROM acts WHERE class='household' AND action='adopt' ORDER BY id DESC LIMIT 1");
  const filed = (await read("SELECT slug FROM claims WHERE window_id=$1 AND status='pending' AND data ? '_adopted' ORDER BY slug", [WIN])).map((r) => r.slug);
  assert.deepEqual([...(act?.marks ?? [])].sort(), filed, "the act names exactly the marks it filed");
  assert.match(act.effect, new RegExp(`adopts ${filed.length} mark`), "and counts them");
  assert.ok(!filed.includes(M.stool.id), "the stool, whose change waits, is not adopted");
  assert.ok((j.adopted?.left ?? []).some((l) => l.slug === M.stool.id && /change is waiting/.test(l.why)), `the stool is listed apart with its reason: ${JSON.stringify(j.adopted)}`);
});
run("L2 the only mark has a change waiting", async () => {
  await amend(M.stool, "sbx-dee", { body: "NEW WORDS stool." });
  await owner((c) => c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sbx-eve','sbx-eve',404,'2026-08-01')"));
  const j = await joinHousehold({ slug: "sbx-dee", handle: "sbx-eve", coSign: { ghId: 404, ghLogin: "sbx-eve" }, drain: async () => ({ ok: true }) });
  assert.ok(!/no open window/.test(JSON.stringify(j.adopted)), `no false reason: ${JSON.stringify(j.adopted)}`);
  assert.equal((await read("SELECT 1 FROM acts WHERE class='household' AND action='adopt'")).length, 0, "no act for an adoption that filed nothing");
  settled(clear());
  await expectMark(M.stool, { household: DEE, body: "NEW WORDS stool." }, "the change files it");
});
const standingNow = async (m) => (await read("SELECT status FROM marks WHERE slug=$1", [m.id]))[0]?.status;
run("D1 a withdrawal, then join", async () => {
  ok(await world.withdrawMarkViaOffice(repo, { mark: M.bench.id, by: "sbx-ann", slug: "a-bench" }, keyOf("sbx-ann")), "withdraw");
  await joinCy(); settled(clear());
  assert.equal(await standingNow(M.bench), "retired", "what she took down is gone at the first settlement, as the door told her");
  await expectMark(M.home, { household: CY }, "and her other marks are adopted all the same");
});
run("D2 join, then a withdrawal", async () => {
  await joinCy();
  ok(await world.withdrawMarkViaOffice(repo, { mark: M.bench.id, by: "sbx-ann", slug: "a-bench" }, { household: "sbx-cy", handles: new Set(["sbx-ann", "sbx-cy"]) }), "withdraw");
  settled(clear());
  assert.equal(await standingNow(M.bench), "retired", "control: gone at the first settlement when she joined first");
  await expectMark(M.home, { household: CY }, "and her other marks are adopted all the same");
});
// THE TWO MOMENTS (J1, J2): the real locks the other doors take, held open across the join
const until = (ms) => new Promise((r) => setTimeout(r, ms));
run("J1 a change is being saved at the moment of the joining", async () => {
  const { orderOnMark } = claimsMod; const { DOOR_SHARES_THE_CANDLE } = await import("../world2/tools/candle-lock.mjs");
  const c0 = await store.connect("office_api"); await c0.query("BEGIN"); await c0.query(DOOR_SHARES_THE_CANDLE); await orderOnMark(c0, M.stool.id);
  await c0.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes) VALUES ($1,'sited','sbx-dee','hh:sbx-dee','pending','NEW WORDS stool.',$2,$3::box,0,'{}',$4,$5)`, [WIN, JSON.stringify({ slug: M.stool.id, at: M.stool.at, extent: T }), box(M.stool.at, T), M.stool.id, M.stool.uuid]);
  const joining = annJoinsDee(); await until(500); await c0.query("COMMIT"); await c0.end();
  const j = await joining; settled(clear());
  await expectMark(M.stool, { household: DEE, body: "NEW WORDS stool." }, "the change being saved survives the join");
  const [act] = await read("SELECT payload->'marks' AS marks FROM acts WHERE class='household' AND action='adopt' ORDER BY id DESC LIMIT 1");
  assert.deepEqual([...act.marks].sort(), [...j.adopted.marks].sort(), "and the act names only what was filed");
});
run("J3 a mark becomes free to adopt after the joining has taken its locks", async () => {
  // the stool has a change waiting when the joining looks first, so it isn't locked; the change is taken back before the joining looks again
  await amend(M.stool, "sbx-dee", { body: "NEW WORDS stool." });
  const { orderOnMark } = claimsMod; const c0 = await store.connect("office_api"); await c0.query("BEGIN"); await orderOnMark(c0, M.bench.id);
  const joining = annJoinsDee(); await until(500);
  await owner((c) => c.query("UPDATE claims SET status = 'retracted', decided_at = now() WHERE slug = $1 AND status = 'pending'", [M.stool.id]));
  await c0.query("COMMIT"); await c0.end();
  const j = await joining;
  assert.deepEqual([...j.adopted.marks].sort(), [M.bench.id, M.sign.id, M.home.id].sort(), "only the marks it holds a lock for are filed");
  settled(clear());
  await expectMark(M.stool, { household: "solo:sbx-dee", body: M.stool.body }, "the stool waits for the next joining, its words untouched");
  await expectMark(M.bench, { household: DEE }, "and the others are adopted");
});
run("J2 a settlement is running at the moment of the joining", async () => {
  const { CLEARING_TAKES_THE_CANDLE } = await import("../world2/tools/candle-lock.mjs");
  const c0 = await store.connect("world2_owner"); await c0.query("BEGIN"); await c0.query(CLEARING_TAKES_THE_CANDLE);
  await c0.query("UPDATE windows SET status='clearing' WHERE id=$1", [WIN]);
  const joining = joinCy(); await until(500);
  await c0.query("UPDATE windows SET status='closed', cleared_at=now(), receipts='{\"hold_through\":0}' WHERE id=$1", [WIN]);
  await c0.query("INSERT INTO windows (id, opens_at, closes_at, status) SELECT $1, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = $2", [WIN + 1, WIN]);
  await c0.query("COMMIT"); await c0.end(); await joining;
  assert.deepEqual((await read("SELECT DISTINCT window_id::int AS w FROM claims WHERE data ? '_adopted'")).map((r) => r.w), [WIN + 1], "the adoption is filed in the window the settlement opened, never in the one it closed");
  settled(clear(WIN + 1));
  await expectMark(M.bench, { household: CY }, "and it is settled");
});
