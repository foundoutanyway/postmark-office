// a-ruling-carries.test.mjs: A RULING THAT GRANTS A MOVE CARRIES WHAT STANDS ON THE LAND (POS-2144).
//
//   node --test test/a-ruling-carries.test.mjs
//
// THE RULE (POS-441, Darko 2026-10-07: "That should just always be the default rule"): moving a mark carries its household's marks
// inside it. The candle does it at steps 5.7 and 6.1; a mind's ruling (review-rule.mjs) now does it with the same code
// (carry-file.mjs). A rider that cannot move refuses the RUN, and the claim stays held for the mind.
//
// THE RIG is pending-claim-moves-with-it's (real store, real doors, the real clearing-job and review-rule): Ann's land with her bench
// on it, Dee's rival parcel contesting the spot it moves to.
//
// THE FLIPS (each run, then restored):
//   review-rule files the granted claim alone, as it did   -> R1, R2 red
//   a ruling's stuck rider is not a blocker                -> R2 red
//   an adoption pins nothing in a ruling, as in the candle -> R3 red
//   the ruling doesn't take the candle's lock              -> R4, R5 red
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const WORLD = worldClone();
const store = await startStore({ db: "a_ruling_carries" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const WIN = 300, TOWN_SHA = "t".repeat(40), LAW_SHA = "l".repeat(40);
const repo = mkdtempSync(join(tmpdir(), "pos2144-world-")), NO_TOWN = mkdtempSync(join(tmpdir(), "pos2144-no-town-"));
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
const annKey = () => ({ household: "sbx-ann", handles: new Set(["sbx-ann"]) });
// a maker with no household: her change is kept a draft until a stamp is behind it, so she stakes it, by the stake door's own promotion
const post = async (m, extra) => { await amend(m, "sbx-ann", extra); const s = await claimsMod.promoteDraftOnStake({ actor: "sbx-ann", householdName: "sbx-ann", key: annKey(), slug: m.id, stamps: 1 }); if (!m.escrow) await owner((c) => c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,'sbx-ann','solo:sbx-ann','solo:sbx-ann',1,1)", [TOWN_SHA, m.id])); return s; };

const markOf = async (m) => (await read("SELECT status, body, household, geometry->'at' AS at FROM marks WHERE slug=$1", [m.id]))[0];
const settled = (c) => { assert.equal(c.code, 0, c.out.slice(-1500)); return c; };
const rule = (claim, extra = []) => spawnSync(process.execPath, [join(ROOT, "world2", "tools", "review-rule.mjs"), "--claim", claim, "--rule", "grant", "--by", "a-mind", "--because", "hers", ...extra], { cwd: ROOT, encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job"), WORLD2_OFFICE_URL: store.url("office_api") } });
const CY = "hh:sbx-cy";
const MOVED = { x: 1110, y: 10 }, BENCH_MOVED = { x: 1105, y: 5 };
/** Ann is in Cy's house all along. She moves her land; Dee's rival parcel contests the spot, so both are held for a ruling. */
async function contested({ benchSolo = false } = {}) {
  await owner(async (c) => { await c.query("UPDATE households SET residents = ARRAY['sbx-cy','sbx-ann'] WHERE slug='sbx-cy'"); await c.query("UPDATE marks SET household='hh:sbx-cy' WHERE owner='sbx-ann' AND NOT (slug = $1 AND $2)", [M.bench.id, benchSolo]); });
  __clearHouseCache();
  await amend(M.home, "sbx-ann", { at: MOVED, body: M.home.body });
  await owner((c) => c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug) VALUES ($1,'parcel','sbx-dee','hh:sbx-dee','pending','rival.',$2,$3::box,0,'{}','sbx-dee/rival')`, [WIN, JSON.stringify({ slug: "sbx-dee/rival", at: { x: 1115, y: 10 }, extent: P }), box({ x: 1115, y: 10 }, P)]));
  settled(clear());
  const [h] = await read("SELECT id::text FROM claims WHERE slug=$1 AND status='held_review'", [M.home.id]);
  assert.ok(h, "the move is held for a ruling");
  return h.id;
}

run("R0 control: an ordinary move, nobody contests it, carries the bench", async () => {
  await owner(async (c) => { await c.query("UPDATE households SET residents = ARRAY['sbx-cy','sbx-ann'] WHERE slug='sbx-cy'"); await c.query("UPDATE marks SET household='hh:sbx-cy' WHERE owner='sbx-ann'"); });
  __clearHouseCache();
  await amend(M.home, "sbx-ann", { at: MOVED, body: M.home.body }); settled(clear());
  assert.deepEqual((await markOf(M.home)).at, MOVED);
  assert.deepEqual((await markOf(M.bench)).at, BENCH_MOVED, "the settlement's carry (POS-441)");
});
run("R1 a ruling grants the contested move: the bench goes with the land", async () => {
  const held = await contested();
  const r = rule(held); assert.equal(r.status, 0, (r.stdout + r.stderr).slice(-1500));
  assert.deepEqual((await markOf(M.home)).at, MOVED, "the land moved");
  assert.deepEqual((await markOf(M.bench)).at, BENCH_MOVED, "POS-441's rule, 'always the default': the bench rides with its land");
  assert.equal((await markOf(M.bench)).household, CY, "and stays the household's");
  settled(clear(WIN + 1));
  assert.deepEqual((await markOf(M.bench)).at, BENCH_MOVED, "and the next settlement keeps it there");
});
run("R2 a ruling that would carry a bench with its own change waiting refuses the run, and writes nothing", async () => {
  const held = await contested();
  await amend(M.bench, "sbx-ann", { body: "NEW WORDS bench." });   // the bench's own change, waiting in the open window
  const r = rule(held);
  assert.notEqual(r.status, 0, "the run is refused: the settlement would refuse this move, so the ruling cannot apply it");
  assert.match(r.stdout + r.stderr, /a-bench/, "naming the bench");
  assert.deepEqual((await markOf(M.home)).at, HOME, "nothing was written: the land is where it was");
  assert.equal((await read("SELECT status FROM claims WHERE id=$1", [held]))[0].status, "held_review", "and the claim is still held for the mind");
});
run("R3 the bench is adopted while its land's move is held: the ruling is refused until the settlement files the copy, then carries it", async () => {
  const held = await contested({ benchSolo: true });
  const { adoptAtCeremony } = await import("../src/solo-adoption.mjs");
  const adopted = await adoptAtCeremony({ slug: "sbx-cy", actor: "sbx-ann" });
  assert.deepEqual(adopted.marks, [M.bench.id], `the house adopts the bench alone: ${JSON.stringify(adopted)}`);
  const first = rule(held);
  assert.notEqual(first.status, 0, "refused: the adoption's copy would put the bench back when it locks");
  assert.match(first.stdout + first.stderr, /a-bench/, "naming the bench");
  assert.deepEqual((await markOf(M.home)).at, HOME, "nothing was written");
  settled(clear(WIN + 1));
  assert.equal((await markOf(M.bench)).household, CY, "the settlement files the copy");
  const again = rule(held); assert.equal(again.status, 0, (again.stdout + again.stderr).slice(-1500));
  assert.deepEqual((await markOf(M.home)).at, MOVED, "the land moved");
  assert.deepEqual((await markOf(M.bench)).at, BENCH_MOVED, "and the bench went with it");
  settled(clear(WIN + 2));
  assert.deepEqual((await markOf(M.bench)).at, BENCH_MOVED, "and the next settlement keeps it there");
});
run("R4 an adoption already filing when the ruling starts: the ruling waits for it, sees its copy and is refused, and the bench is never put back", async () => {
  const held = await contested({ benchSolo: true });
  // a stamp on the bench, so a copy of its old place is not refused for want of one (it would be a commons mark there) and the harm can show
  await owner((c) => c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,'sbx-ann','hh:sbx-ann','hh:sbx-ann',1,1)", [TOWN_SHA, M.bench.id]));
  const { DOOR_SHARES_THE_CANDLE } = await import("../world2/tools/candle-lock.mjs");
  const { ADOPTED_KEY } = await import("../src/solo-adoption.mjs");
  // THE DOOR, BY HAND, as the joining's adoption files (solo-adoption.mjs § adoptAtCeremony): the candle shared, then its reading of
  // the bench, then the copy. It holds still between the reading and the copy, which is the moment Rivet named.
  const door = await store.connect("world2_owner");
  await door.query("BEGIN");
  await door.query(DOOR_SHARES_THE_CANDLE);
  const { rows: [b] } = await door.query("SELECT id, kind, owner, body, geometry, bbox, parent, data, slug FROM marks WHERE slug = $1", [M.bench.id]);
  const child = spawn(process.execPath, [join(ROOT, "world2", "tools", "review-rule.mjs"), "--claim", held, "--rule", "grant", "--by", "a-mind", "--because", "hers"],
    { cwd: ROOT, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job"), WORLD2_OFFICE_URL: store.url("office_api") } });
  let out = ""; child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  const done = new Promise((res) => child.on("exit", (code) => res(code)));
  let exited = null; done.then((c) => { exited = c; });
  // until the ruling is either queued behind the door's lock or finished: read from Postgres, not guessed from a sleep
  let queued = false;
  for (let i = 0; i < 150 && exited === null && !queued; i += 1) {
    queued = (await read("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted"))[0].n > 0;
    if (!queued) await new Promise((r) => setTimeout(r, 100));
  }
  await door.query(`INSERT INTO claims (window_id, class, claimant, household, body, geometry, bbox, stake, supersedes, parent, data, slug, status)
    VALUES ((SELECT id FROM windows WHERE status = 'open' ORDER BY id DESC LIMIT 1), $1, $2, $3, $4, $5, $6, 0, $7, $8,
            COALESCE($9::jsonb, '{}'::jsonb) || jsonb_build_object('${ADOPTED_KEY}', jsonb_build_object('from', 'solo:sbx-ann', 'to', $3::text, 'at', 'ceremony')), $10, 'pending')`,
    [b.kind, b.owner, CY, b.body, b.geometry, b.bbox, b.id, b.parent, b.data, b.slug]);
  await door.query("COMMIT"); await door.end();
  const first = await done;
  let next = WIN + 1;   // the window open now; the settlement after a refusal opens the one after it
  if (first !== 0) {
    assert.match(out, /a-bench/, "refused, naming the bench");
    assert.deepEqual((await markOf(M.home)).at, HOME, "nothing was written");
    settled(clear(next)); next += 1;
    const again = rule(held); assert.equal(again.status, 0, (again.stdout + again.stderr).slice(-1500));
  }
  settled(clear(next));
  assert.deepEqual((await markOf(M.home)).at, MOVED, "the land moved");
  assert.deepEqual((await markOf(M.bench)).at, BENCH_MOVED, "and after the settlement the bench is still with its land");
  assert.ok(queued, "the ruling waited for the door's lock before it read anything");
  assert.notEqual(first, 0, "and the first ruling was refused, since it saw the copy");
});
run("R5 the same moment with the real joining, stopped between its reading of the bench and its copy", async () => {
  const held = await contested({ benchSolo: true });
  // a stamp on the bench, as in R4, so the harm can show; and ann out of the house, so she can really join it
  await owner(async (c) => {
    await c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,'sbx-ann','hh:sbx-ann','hh:sbx-ann',1,1)", [TOWN_SHA, M.bench.id]);
    await c.query("UPDATE households SET residents = ARRAY['sbx-cy'] WHERE slug = 'sbx-cy'");
  }); __clearHouseCache();
  const until = async (f) => { for (let i = 0; i < 200; i += 1) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const queued = async (what) => (await read(`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND ${what}`))[0].n > 0;
  // SHARE on the table lets every read through and stops the joining at its first INSERT: its reading of the bench is done, its copy is not
  const stop = await store.connect("world2_owner"); await stop.query("BEGIN"); await stop.query("LOCK TABLE claims IN SHARE MODE");
  const joining = joinCy(), stopped = await until(() => queued("relation = 'claims'::regclass"));
  const child = spawn(process.execPath, [join(ROOT, "world2", "tools", "review-rule.mjs"), "--claim", held, "--rule", "grant", "--by", "a-mind", "--because", "hers"],
    { cwd: ROOT, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job"), WORLD2_OFFICE_URL: store.url("office_api") } });
  let out = ""; child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  let over = false; const done = new Promise((res) => child.on("exit", (code) => { over = true; res(code); }));
  // queued behind the joining's lock; without that lock it reads on and stops at its own first write to claims
  await until(async () => over || await queued("locktype = 'advisory'") || (await read("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND relation = 'claims'::regclass"))[0].n > 1);
  const waited = await queued("locktype = 'advisory'");
  await stop.query("COMMIT"); await stop.end(); const joined = await joining, first = await done;   // all let go before anything is asserted, so a failure is red and never a hang
  assert.ok(stopped, "the rig: the joining was stopped at its copy"); assert.deepEqual(joined.adopted?.marks, [M.bench.id], "and it adopts the bench");
  let next = WIN + 1;
  if (first !== 0) { settled(clear(next)); next += 1; const again = rule(held); assert.equal(again.status, 0, (again.stdout + again.stderr).slice(-1500)); }
  settled(clear(next));
  assert.deepEqual((await markOf(M.home)).at, MOVED, "the land moved");
  assert.deepEqual((await markOf(M.bench)).at, BENCH_MOVED, "and the bench is still with its land");
  assert.ok(waited, "the ruling waited for the joining before it read anything");
  assert.notEqual(first, 0, "and was refused, since it then saw the copy"); assert.match(out, /a-bench/, "naming the bench");
});
