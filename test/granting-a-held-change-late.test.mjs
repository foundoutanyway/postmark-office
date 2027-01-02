// granting-a-held-change-late.test.mjs — A RULING GRANTS WHAT ITS MAKER STILL ASKS FOR, AND NOTHING OLDER (POS-2172, POS-2026).
//
//   node --test test/granting-a-held-change-late.test.mjs
//
// THE RULE. A change held for a ruling can wait a long time, and its maker can't take it back or replace it. So before a grant the ruling
// asks what happened to the mark since: its maker withdrew it, asked for something newer (standing, or waiting for the settlement), it was
// carried, or it left. Any of those refuses the run and moves nothing. A mark that had already left when the change was asked for is brought
// back as the settlement brings it back: the same row, the same id, its last words kept (POS-241, POS-1805).
//
// THE RIG is joining-leaves-a-waiting-change's: a throwaway world, a real Postgres with the whole schema, the real doors with prod's pen
// flags, and the real `clearing-job.mjs` and `review-rule.mjs` run as `clearing_job`.
//
// THE FLIPS (each run, then restored):
//   a withdrawal since the claim is not asked about        -> B1, B2, B3 red
//   a newer version standing is not asked about            -> C1, C2, D1 red
//   versions ordered by their windows, not their acts      -> C2 red (E1, E2 by their words)
//   a carried mark counts as unchanged                     -> E1, E2 red
//   a newer change waiting is not asked about              -> D1, D2 red
//   a mark that left by another door is brought back       -> B4 red
//   the grant never brings a row back                      -> A1 red
//   the check on rulings doesn't read what was brought back -> A1 red
//   the ruling doesn't take the candle's lock (POS-2144)   -> G1 red
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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
const store = await startStore({ db: "grant_over_retired" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const WIN = 300, TOWN_SHA = "t".repeat(40), LAW_SHA = "l".repeat(40);
const repo = mkdtempSync(join(tmpdir(), "pos2172-world-")), NO_TOWN = mkdtempSync(join(tmpdir(), "pos2172-no-town-"));
const put = (p, c) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, c); };
const P = { w: 25, h: 25 };
const box = (at, e) => `((${at.x - e.w / 2},${at.y - e.h / 2}),(${at.x + e.w / 2},${at.y + e.h / 2}))`;

// ann lives in cy's house and has her own land; dee is the neighbour whose land claim she collides with.
const HOME = { x: 1010, y: 10 }, CYH = { x: 3000, y: 10 }, DEEH = { x: 2000, y: 10 };
const STANDS = { "sbx-ann": { x: 1012, y: 12 }, "sbx-cy": CYH, "sbx-dee": { x: 2002, y: 12 } };
const id = (n) => `c0000000-0000-4000-8000-0000000000${n}`;
const M = {
  home:  { id: "sbx-ann/home", by: "sbx-ann", kind: "parcel", at: HOME, extent: P, body: "ann's home ground.", house: "hh:sbx-cy", uuid: id("01") },
  cyh:   { id: "sbx-cy/home", by: "sbx-cy", kind: "parcel", at: CYH, extent: P, body: "cy's home ground.", house: "hh:sbx-cy", uuid: id("04") },
  deeh:  { id: "sbx-dee/home", by: "sbx-dee", kind: "parcel", at: DEEH, extent: P, body: "dee's home ground.", house: "hh:sbx-dee", uuid: id("05") },
};
const rec = (m) => ({ id: m.id, by: m.by, slug: m.id.split("/")[1], kind: m.kind, at: m.at, extent: m.extent });
const FLAGS = ["WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "WORLD2_PG", "WORLD2_PG_URL", "WORLD2_CANDLE", "W2_PEN", "W2_GUARDS", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
let pool, claimsMod, world, __clearHouseCache;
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
({ __clearHouseCache } = await import("../src/household-deriver.mjs"));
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
      ('sbx-cy',0,'Cy',ARRAY['sbx-cy','sbx-ann'],'2026-08-01','sbx-cy'),('sbx-dee',1,'Dee',ARRAY['sbx-dee'],'2026-08-01','sbx-dee')`);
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
const ok = (r, what) => { if (r?.error) throw new Error(`${what}: ${JSON.stringify(r).slice(0, 900)}`); return r; };
const LAND = M.home.id, RIVAL = "sbx-dee/rival", RIVAL_TWO = "sbx-dee/rival-two", FIELD = "sbx-cy/the-field", FID = id("77");
const THERE = { x: 1110, y: 10 }, FAR = { x: 1210, y: 10 }, SOUTH = { x: 1010, y: 60 };
const ANN = { household: "sbx-cy", handles: new Set(["sbx-ann", "sbx-cy"]) };
let w = WIN;
const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", ...a]).toString().trim();
const canon = skip ? null : git("rev-parse", "HEAD");
const run = (name, fn) => test(name, { skip }, async () => { git("reset", "-q", "--hard", canon); w = WIN; await seed(); await fn(); });
const settle = () => { const r = spawnSync(process.execPath, [JOB, "--window", String(w)], { cwd: ROOT, encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") } });
  assert.equal(r.status, 0, `the settlement of window ${w} runs:\n${`${r.stdout}${r.stderr}`.slice(-1500)}`); w += 1; };
const rule = (claim) => { assert.ok(claim, "the rig: a claim is held"); const r = spawnSync(process.execPath, [join(ROOT, "world2", "tools", "review-rule.mjs"), "--claim", claim, "--rule", "grant", "--by", "a-mind", "--because", "theirs came first"],
  { cwd: ROOT, encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job"), WORLD2_OFFICE_URL: store.url("office_api") } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const homeRow = async () => (await read("SELECT id::text, status, body, geometry->'at' AS at FROM marks WHERE slug = $1", [LAND]))[0];
const held = async (slug = LAND) => (await read("SELECT id::text FROM claims WHERE slug = $1 AND status = 'held_review' ORDER BY submitted_at", [slug])).map((r) => r.id);
const statusOf = async (slug) => (await read("SELECT status FROM claims WHERE slug = $1 ORDER BY submitted_at DESC LIMIT 1", [slug]))[0]?.status;
const ask = async (body, at, amending = true) => {
  ok(await world.leaveMarkViaOffice(repo, { by: "sbx-ann", slug: "home", ...(amending ? { amend: true } : {}), kind: "parcel", at, body }, ANN), "the leave door");
  if ((await read("SELECT 1 FROM claims WHERE slug = $1 AND status = 'draft'", [LAND])).length) {   // new land waits as a draft for its first stamp
    await claimsMod.promoteDraftOnStake({ actor: "sbx-ann", householdName: "sbx-cy", key: ANN, slug: LAND, stamps: 1 });
    await owner((c) => c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,'sbx-ann','hh:sbx-cy','hh:sbx-cy',1,1)", [TOWN_SHA, LAND])); }
};
const rivalFor = (at, slug = RIVAL) => { const near = { x: at.x + 5, y: at.y }; return owner((c) => c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
  VALUES ($1,'parcel','sbx-dee','hh:sbx-dee','pending','A rival.',$2,$3::box,0,'{}',$4)`, [w, JSON.stringify({ slug, at: near, extent: P }), box(near, P), slug])); };
/** Ann asks to move her land where Dee is claiming too, and the settlement holds both. */
const asksAndIsHeld = async (body = "ASKED FIRST.") => { await ask(body, THERE); await rivalFor(THERE); settle(); assert.equal((await held()).length, 1, "the rig: held for a ruling"); };
/** The World as it is printed once her land has left it, so the door will take it as new. */
const printedWithout = () => { rmSync(join(repo, "WORLD/marks", LAND), { recursive: true, force: true }); const f = join(repo, "WORLD/world-state.json");
  const s = JSON.parse(readFileSync(f, "utf8")); writeFileSync(f, JSON.stringify({ ...s, marks: s.marks.filter((m) => m.id !== LAND) })); git("add", "-A", "WORLD"); git("commit", "-qm", "printed without it"); };
const letGo = async () => { await world.withdrawMarkViaOffice(repo, { mark: LAND, by: "sbx-ann", slug: "home" }, ANN); };
const letGoAndGone = async () => { await letGo(); settle(); assert.equal((await homeRow()).status, "retired", "the rig: it left"); printedWithout(); };
const refused = async (r, why, want) => {
  assert.notEqual(r.code, 0, "the grant is refused"); assert.match(r.out, why); assert.doesNotMatch(r.out, /marks_slug_key/, "in words, never the store's own");
  const m = await homeRow(); for (const [k, v] of Object.entries(want)) assert.deepEqual(m[k], v, `nothing moved: ${k}`);
  assert.equal(await statusOf(RIVAL), "held_review", "the neighbour is still waiting for a ruling, not turned away"); };
const closure = async () => { const { reviewClosure } = await import("../world2/tools/falsifier-review-closure.mjs");
  return reviewClosure({ claims: await read("SELECT id::text, slug, geometry, supersedes::text, status, ruling FROM claims WHERE ruling IS NOT NULL"), marks: await read("SELECT id::text, slug FROM marks WHERE status = 'standing'"),
    acts: await read("SELECT id::text, actor, payload FROM acts WHERE class = 'review' AND action = 'rule'"), windows: await read("SELECT id, receipts FROM windows WHERE receipts ? 'review_rulings'") }).findings; };

const AT0 = { x: 1010, y: 10 }, FX = { w: 120, h: 120 };
const field = async () => owner(async (c) => { const g = JSON.stringify({ slug: FIELD, at: AT0, extent: FX }), d = JSON.stringify({ by: "sbx-cy", kind: "sited", tier: "market" });
  await c.query("INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, submitted_at, body, geometry, bbox, stake, data, slug) VALUES ($1,$2,'sited','sbx-cy','hh:sbx-cy','locked',now(),now()-interval '1 day','a field.',$3,$4::box,0,$5,$6)", [FID, WIN - 1, g, box(AT0, FX), d, FIELD]);
  await c.query("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES ($1,$2,'sited','sbx-cy','hh:sbx-cy','a field.',$3,$4::box,'standing',$5,$6)", [FID, FIELD, g, box(AT0, FX), WIN - 1, d]);
  await c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,'sbx-cy','hh:sbx-cy','hh:sbx-cy',1,1)", [TOWN_SHA, FIELD]); });
const moveField = async (withAct = true) => owner(async (c) => { const at = { x: 1010, y: 410 };
  const { rows: [a] } = await c.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(),$1,'sbx-cy','amend',$2,'mark','{}') RETURNING id", [w, FIELD]);
  await c.query("INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes) VALUES ($1,'sited','sbx-cy','hh:sbx-cy','pending','a field.',$2,$3::box,0,$4,$5,$6)", [w, JSON.stringify({ slug: FIELD, at, extent: FX }), box(at, FX), JSON.stringify({ by: "sbx-cy", kind: "sited", ...(withAct ? { _act_id: String(a.id) } : {}) }), FIELD, FID]); });

run("A1 left, then asked for again and held: the grant brings the same mark back, last words kept", async () => {
  await letGoAndGone(); await ask("BACK AGAIN.", THERE, false); await rivalFor(THERE); settle();
  await owner(async (c) => { await c.query("DELETE FROM world_snapshots"); await c.query("DELETE FROM mark_versions WHERE row::text LIKE '%' || $1 || '%'", [M.home.body]); });   // no saved World has its old words
  const r = rule((await held())[0]); assert.equal(r.code, 0, r.out.slice(-900));
  assert.deepEqual(await homeRow(), { id: M.home.uuid, status: "standing", body: "BACK AGAIN.", at: THERE }, "one id for life");
  assert.equal((await read("SELECT count(*)::int AS n FROM mark_versions WHERE row::text LIKE '%' || $1 || '%'", [M.home.body]))[0].n, 1, "the words it left with are kept");
  const [{ r: rulings }] = await read("SELECT receipts->'review_rulings' AS r FROM windows WHERE status = 'open'");
  assert.deepEqual(rulings.at(-1).revived, [{ slug: LAND, id: M.home.uuid, retired_window: WIN, locked_window_before: WIN - 1 }], "in the settlement's own shape");
  assert.deepEqual(await closure(), [], "and the town's check on rulings knows it");
  settle(); assert.equal((await homeRow()).status, "standing", "the next settlement keeps it");
});
run("A2 the row that left is somebody else's: refused by name", async () => {
  await letGoAndGone(); await ask("BACK AGAIN.", THERE, false); await rivalFor(THERE); settle();
  await owner((c) => c.query("UPDATE marks SET owner = 'sbx-dee' WHERE slug = $1", [LAND]));
  await refused(rule((await held())[0]), /a retired mark of sbx-dee carries this slug/, { status: "retired" });
});
run("B1 held, then let go and gone: refused, and the neighbour can be granted", async () => {
  await asksAndIsHeld(); await letGoAndGone();
  await refused(rule((await held())[0]), /sbx-ann withdrew "sbx-ann\/home" after asking/, { status: "retired", body: M.home.body });
  assert.equal(rule((await held(RIVAL))[0]).code, 0); assert.equal(await statusOf(RIVAL), "locked");
});
run("B2 held, then let go and not settled yet: refused, so nobody is turned away for land that is leaving", async () => {
  await asksAndIsHeld(); await letGo();
  await refused(rule((await held())[0]), /withdrew "sbx-ann\/home" after asking/, { status: "standing", body: M.home.body });
  settle(); assert.equal((await homeRow()).status, "retired", "and it leaves, as she asked");
});
run("B3 held, let go, left again somewhere new: the old change can't take the new land", async () => {
  await asksAndIsHeld(); await letGoAndGone(); await ask("A FRESH START.", SOUTH, false); settle();
  await refused(rule((await held())[0]), /withdrew "sbx-ann\/home" after asking/, { status: "standing", body: "A FRESH START.", at: SOUTH });
});
run("B4 held, then it left by another door than her withdrawal: refused, and no withdrawal is claimed", async () => {
  await asksAndIsHeld(); await owner((c) => c.query("UPDATE marks SET status = 'retired', retired_window = $2, retired_cause = 'settlement-unpublish' WHERE slug = $1", [LAND, w])); settle();
  const r = rule((await held())[0]); await refused(r, /left the World in window 301, after this claim was held in window 300/, { status: "retired" }); assert.doesNotMatch(r.out, /withdrew/);
});
run("C1 held, then a newer change stands: refused", async () => {
  await asksAndIsHeld(); await ask("ASKED SECOND.", SOUTH); settle();
  const r = rule((await held())[0]); await refused(r, /a version its maker asked for after this one/, { status: "standing", body: "ASKED SECOND.", at: SOUTH });
  assert.match(r.out, /refuse` to close it, and then if \S+ still wants what this claim asked for, they can leave it again with amend: true/, "and it says how to ask again, after a refuse");
});
run("C2 two held in turn: the newer can follow the older, and the older can't follow the newer", async () => {
  const both = async () => { await asksAndIsHeld(); await ask("ASKED SECOND.", FAR); await rivalFor(FAR, RIVAL_TWO); settle(); const two = await held(); assert.equal(two.length, 2, "the rig: both held"); return two; };
  let [older, newer] = await both();
  assert.equal(rule(older).code, 0, "no order is set among held claims"); assert.equal(rule(newer).code, 0, "her latest wish can still be granted"); assert.equal((await homeRow()).body, "ASKED SECOND.");
  w = WIN; await seed(); [older, newer] = await both();
  assert.equal(rule(newer).code, 0); await refused(rule(older), /a version its maker asked for after this one/, { body: "ASKED SECOND.", at: FAR });
});
run("D1 held, and a newer change waits for the settlement: refused until then", async () => {
  await asksAndIsHeld(); await ask("ASKED SECOND.", SOUTH); const [claim] = await held();
  await refused(rule(claim), /has asked for a newer change .* settles in window 301/, { body: M.home.body });
  settle(); assert.equal((await homeRow()).body, "ASKED SECOND."); await refused(rule(claim), /a version its maker asked for after this one/, { body: "ASKED SECOND." });
});
run("D2 the newer change then falls through: the older one can be granted", async () => {
  await asksAndIsHeld(); await ask("ASKED SECOND.", CYH); const [claim] = await held();   // onto cy's land, which the settlement refuses
  assert.notEqual(rule(claim).code, 0); settle(); assert.equal(rule(claim).code, 0); assert.equal((await homeRow()).body, "ASKED FIRST.");
});
for (const onRecord of [true, false]) run(`E${onRecord ? 1 : 2} held, then her land is carried by the ground it stands on (${onRecord ? "its move on record" : "a move with no act"}): refused`, async () => {
  await field(); await asksAndIsHeld(); await moveField(onRecord); settle();
  const r = rule((await held())[0]); await refused(r, /was carried to a new place in window 301/, { body: M.home.body, at: { x: 1010, y: 410 } });
  assert.match(r.out, /refuse` to close it, and then if \S+ still wants what this claim asked for, they can leave it again with amend: true/, "and it says how to ask again, after a refuse");
});
run("E3 carried first, then asked for and held: granted", async () => {
  await field(); await moveField(true); settle(); await asksAndIsHeld("ASKED AFTER."); assert.equal(rule((await held())[0]).code, 0); assert.equal((await homeRow()).body, "ASKED AFTER.");
});
run("F1 held, and nothing happened since: granted", async () => {
  await asksAndIsHeld(); assert.equal(rule((await held())[0]).code, 0); assert.deepEqual(await homeRow(), { id: M.home.uuid, status: "standing", body: "ASKED FIRST.", at: THERE });
  assert.equal(await statusOf(RIVAL), "refused"); assert.deepEqual(await closure(), []);
});

// ── a ruling and a withdrawal at the same moment, the real door stopped halfway (the candle's lock, office#1840) ──
const waiting = async (n, over = () => false) => { for (let i = 0; i < 200 && !over(); i += 1) { if ((await read("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted"))[0].n >= n) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
const ruling = (claim) => { const c = spawn(process.execPath, [join(ROOT, "world2", "tools", "review-rule.mjs"), "--claim", claim, "--rule", "grant", "--by", "a-mind", "--because", "theirs came first"],
  { cwd: ROOT, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job"), WORLD2_OFFICE_URL: store.url("office_api") } });
  let out = ""; c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { out += d; }); return new Promise((done) => c.on("exit", (code) => done({ code, out }))); };
run("G1 she is withdrawing when the ruling starts: the ruling waits for her, and is refused", async () => {
  await asksAndIsHeld(); const [claim] = await held();
  // her door holds the candle and waits for its turn on the mark, which this client has: the real door, stopped after its lock and before its act
  const turn = await store.connect("office_api"); await turn.query("BEGIN"); await claimsMod.orderOnMark(turn, LAND);
  const leaving = letGo(), underWay = await waiting(1); let over = false;
  const r = ruling(claim).then((x) => { over = true; return x; }), waited = await waiting(2, () => over);
  await turn.query("COMMIT"); await turn.end(); await leaving; const said = await r;   // all let go before anything is asserted, so a failure is red and never a hang
  assert.ok(underWay, "the rig: her withdrawal is under way"); assert.ok(waited, "the ruling waits for her door before it reads anything");
  await refused(said, /withdrew "sbx-ann\/home" after asking/, { status: "standing", body: M.home.body });
});
run("G2 a ruling is under way when she withdraws: it is granted, and her land leaves at the next settlement", async () => {
  await asksAndIsHeld(); const [claim] = await held();
  const row = await store.connect("world2_owner"); await row.query("BEGIN"); await row.query("SELECT 1 FROM claims WHERE id = $1 FOR UPDATE", [claim]);   // stops the ruling at its first row, its lock taken
  const r = ruling(claim); for (let i = 0; i < 100 && !(await read("SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND mode = 'ExclusiveLock' AND granted")).length; i += 1) await new Promise((x) => setTimeout(x, 50));
  const leaving = letGo(), waited = await waiting(1);
  await row.query("COMMIT"); await row.end(); const said = await r; await leaving;
  assert.ok(waited, "her door waits for the ruling"); assert.equal(said.code, 0, said.out.slice(-600));
  assert.equal((await homeRow()).body, "ASKED FIRST."); settle(); assert.equal((await homeRow()).status, "retired", "she let it go after it was granted, and it goes");
});
