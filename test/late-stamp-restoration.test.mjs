// late-stamp-restoration.test.mjs — WHICH MARK A LATE STAMP BRINGS BACK, AND WHICH IT DOESN'T (POS-1776).
//
//   LAW: Darko, 2026-12-22, POS-1776/a: "yes, at the next settlement". "If the stamp is still behind the mark by then,
//   the mark goes back where it stood, with nothing more asked."
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/late-stamp-restoration.test.mjs
//
// THE RIG is settlement-decides.test.mjs's: a real Postgres, the real `clearing-job.mjs` and `settlement-seal.mjs`, the World's own
// unpublish rule at the pinned law. Each window's ledger is the escrow this file writes at that window's own town sha, so a stamp is
// "late" when window A's pin does not hold it and window B's does. The race itself, over a signed ledger and through the printout, is
// late-stamp-road.test.mjs's. Every house, handle and id here is invented.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { alertsFor } from "../src/alerts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = (name) => join(ROOT, "world2", "tools", name);
const WORLD = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const LAW_SHA = execFileSync("git", ["-C", WORLD, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const A = 410, B = 411, C = 412;
const PIN = { [A]: "a".repeat(40), [B]: "b".repeat(40), [C]: "c".repeat(40) };
const OPENED = Date.UTC(2026, 10, 1, 5, 45, 40);
const opens = (w) => new Date(OPENED + (w - A) * 12 * 3600e3).toISOString();

const store = await startStore({ db: "late_stamp_restoration_test" });
after(() => store.stop());
const skip = store.skip ?? false;

async function owner(fn) {
  const c = await store.connect("world2_owner");
  try { return await fn(c); } finally { await c.end(); }
}
const read = (sql, args = []) => owner(async (c) => (await c.query(sql, args)).rows);
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;
const EXT = { w: 4, h: 4 };
const ANCHOR = "rei/the-anchor", LAMP = "sable/the-lamp", CUP = "sable/the-cup";

let n = 0;
/** A standing mark of an earlier window, registered as the settlement registers one, with its locking claim. */
async function mark(slug, { x = 9000, kind = "sited", data = {}, parent = null, status = "standing", cause = null, window = null } = {}) {
  const by = slug.split("/")[0], id = `d0000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, placed = kind === "sited";
  const at = { x, y: 9000 }, geometry = placed ? JSON.stringify({ at, extent: EXT }) : null, bbox = placed ? box(at, EXT) : null;
  const d = JSON.stringify({ by, date: "2026-10-01", ...data });
  await owner(async (c) => {
    await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug, parent)
      VALUES ($1, $2, $3, $4, 'hh:rabbit', 'locked', now(), $5, $6, $7::box, 1, $8, $9, $10)`, [id, A - 1, kind, by, `${slug}, as it stood.`, geometry, bbox, d, slug, parent]);
    await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data, parent, retired_window, retired_cause)
      VALUES ($1, $2, $3, $4, 'hh:rabbit', $5, $6, $7::box, $8, $9, $10, $11, $12, $13)`, [id, slug, kind, by, `${slug}, as it stood.`, geometry, bbox, status, A - 1, d, parent, window, cause]);
    if (status === "standing") await c.query(`INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $2, 0)`, [slug, n]);
  });
  return id;
}

async function seed() {
  n = 0;
  await owner(async (c) => {
    await c.query("TRUNCATE settlement_publications, world_snapshot_folds, world_snapshots, world_snapshot_marks, mark_versions, world_snapshot_register, register_versions, escrow_projection, stamp_projection, acts, claims, marks, windows, projection_heads, households, household_pins, settlements CASCADE");
    for (const w of [A - 1, A]) await c.query(
      `INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $3, $4, $5)`, [w, opens(w), opens(w + 1), w === A ? "open" : "closed", w === A ? null : opens(A)]);
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", [LAW_SHA, PIN[A]]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('rabbit', 0, 'Rabbit', ARRAY['sable','rei'], '2026-08-01', 'sable', '[]')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01'), ('rei', 'rei', 205, '2026-08-01')");
  });
  await mark(ANCHOR, { x: 5000 });   // always backed, so no window's ledger is empty (an empty one is unread, not zero)
}
/** The ledger as window `w` will read it: its pin, and the stamps open there. */
const pin = (w, stamps = {}, { anchor = 1 } = {}) => owner(async (c) => {
  await c.query("UPDATE projection_heads SET sha = $1 WHERE repo = 'town'", [PIN[w]]);
  for (const [slug, k] of Object.entries({ ...(anchor ? { [ANCHOR]: anchor } : {}), ...stamps })) await c.query(
    `INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:rabbit', 'hh:rabbit', $3, 1)`, [PIN[w], slug, k]);
});
const env = () => ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") });
function run(tool, ...args) {
  const r = spawnSync(process.execPath, [TOOL(tool), ...args], { cwd: ROOT, encoding: "utf8", env: env() });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}
const job = (w, ...more) => run("clearing-job.mjs", "--window", String(w), "--world-repo", WORLD, ...more);
const seal = (w) => run("settlement-seal.mjs", "--through", String(w));
function clear(w) {
  const r = job(w);
  assert.equal(r.code, 0, r.out);
  const s = seal(w);
  assert.equal(s.code, 0, s.out);
  return r.out;
}
const rowOf = async (slug) => (await read("SELECT id::text, status, retired_window, retired_cause, kind, owner, household, body, geometry, bbox::text AS bbox, parent::text AS parent, locked_window, data FROM marks WHERE slug = $1", [slug]))[0];
const lateOf = async (w) => (await read("SELECT receipts->'late_stamp' AS late FROM windows WHERE id = $1", [w]))[0].late ?? null;
const sealed = async (w) => (await read("SELECT sm.slug FROM world_snapshots s JOIN world_snapshot_marks sm ON sm.marks_digest = s.marks_digest WHERE s.window_id = $1", [w])).map((r) => r.slug);
const registered = async (slug) => (await read("SELECT class, from_window FROM settlement_publications WHERE slug = $1 AND to_window IS NULL", [slug]));
/** Window A takes `slugs`: none has a stamp at A's pin. */
async function takenAtA(...slugs) {
  await pin(A);
  clear(A);
  for (const s of slugs) assert.equal((await rowOf(s)).retired_cause, "settlement-unpublish", `the fixture: A takes ${s}`);
}

test("THE SAME MARK, BACK WHERE IT STOOD: one row, its own words and place, registered and sealed again; no claim, no act, no stamp is written", { skip }, async () => {
  await seed();
  await mark(LAMP);
  const before = await rowOf(LAMP);
  await takenAtA(LAMP);
  assert.deepEqual(await registered(LAMP), []);
  const count = "SELECT (SELECT count(*)::int FROM claims) AS claims, (SELECT count(*)::int FROM acts) AS acts, (SELECT count(*)::int FROM marks) AS marks";
  const rows = await read(count);
  await pin(B, { [LAMP]: 2 });
  const out = clear(B);
  const { data, ...was } = before, { data: now, ...is } = await rowOf(LAMP);
  assert.deepEqual(is, { ...was, retired_cause: "settlement-unpublish" }, "the cause it once left by stays on the row, as a revive leaves it");
  assert.deepEqual({ ...now, tier: undefined }, { ...data, tier: undefined });
  assert.equal(now.tier, "market", "its standing walked again, with the World's");
  assert.deepEqual(await read(count), rows);
  assert.deepEqual(await registered(LAMP), [{ class: "commons", from_window: B }]);
  assert.ok((await sealed(B)).includes(LAMP) && !(await sealed(A)).includes(LAMP));
  assert.deepEqual(await lateOf(B), { town_sha: PIN[B], restored: [{ slug: LAMP, id: before.id, left_window: A, left_town_sha: PIN[A], stamps: 2 }], not_restored: [], unchecked: [] });
  assert.match(out, /late stamp: sable\/the-lamp — back where it stood: 2✦ behind it at town bbbbbbbb, landed after window 410 read the ledger at aaaaaaaa/);
  assert.equal(await lateOf(A), null, "A's own record is untouched: it says what A read");
});

test("THE SAME INPUTS, THE SAME ANSWER, AND NOTHING TWICE: B rehearsed twice and then run decides one thing; B again, and its seal again, change nothing", { skip }, async () => {
  await seed();
  await mark(LAMP);
  await mark(CUP, { x: 9100 });
  await takenAtA(LAMP, CUP);
  await pin(B, { [LAMP]: 1 });
  // the ledger moves on: a later commit is ingested beside B's pin, and B is still judged on its own
  await owner((c) => c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:rabbit', 'hh:rabbit', 1, 1)`, [PIN[C], CUP]));
  const said = (r) => { assert.equal(r.code, 0, r.out); return r.out.split("\n").filter((l) => /late stamp|settlement:/.test(l)); };
  const first = said(job(B, "--dry-run"));
  assert.equal((await rowOf(LAMP)).status, "retired", "a rehearsal writes nothing");
  assert.deepEqual(said(job(B, "--dry-run")), first);
  assert.deepEqual(said(job(B)), first);
  assert.equal(first.length, 1, "one mark, and not the one only the later ledger backs");
  assert.equal(seal(B).code, 0);
  const state = () => read(`SELECT (SELECT json_agg(m ORDER BY m.slug) FROM marks m)::text AS marks, (SELECT json_agg(p ORDER BY p.slug, p.from_window) FROM settlement_publications p)::text AS registry,
    (SELECT json_agg(e ORDER BY e.town_sha, e.mark) FROM escrow_projection e)::text AS stamps, (SELECT count(*)::int FROM claims) AS claims, (SELECT count(*)::int FROM world_snapshots) AS seals`);
  const after = await state();
  assert.notEqual(job(B).code, 0, "a cleared window is not cleared again");
  assert.equal(seal(B).code, 0);
  assert.deepEqual(await state(), after);
});

test("ONLY THE LAST WINDOW'S COMMONS TAKE: a withdrawal, a file-side removal, a take that window's receipt doesn't name and an older take stay out, whatever stands behind them", { skip }, async () => {
  await seed();
  const SHED = "rei/the-shed", STONE = "sable/the-stone", BENCH = "sable/the-bench";
  await mark(LAMP);
  await mark(SHED, { x: 9100 });
  await mark(STONE, { x: 9200, status: "retired", cause: "marks-ingest", window: A });
  await mark(BENCH, { x: 9300, status: "retired", cause: "settlement-unpublish", window: A });   // the cause and the window, written by a repair: no settlement decided it
  await owner((c) => c.query(`INSERT INTO acts (at, actor, action, object, class) VALUES (now() - interval '1 day', 'rei', 'withdraw', $1, 'mark')`, [SHED]));
  await takenAtA(LAMP);
  assert.equal((await rowOf(SHED)).retired_cause, "settlement-withdraw");
  const all = { [SHED]: 1, [STONE]: 1, [BENCH]: 1 };
  await pin(B, all);              // the lamp's stamp has gone by B
  clear(B);
  assert.equal(await lateOf(B), null);
  await pin(C, { ...all, [LAMP]: 1 });   // and one is there again by C
  clear(C);
  for (const s of [LAMP, SHED, STONE, BENCH]) assert.equal((await rowOf(s)).status, "retired", `${s} stays out`);
  assert.equal(await lateOf(C), null, "the next settlement had its say: a stamp that comes later is no late stamp");
});

test("WHAT B CANNOT READ, IT DOES NOT GUESS: with no ledger at B's pin the mark stays out, and the receipt names it", { skip }, async () => {
  await seed();
  await mark(LAMP);
  await takenAtA(LAMP);
  await pin(B, {}, { anchor: 0 });
  clear(B);
  assert.equal((await rowOf(LAMP)).status, "retired");
  assert.deepEqual(await lateOf(B), { town_sha: PIN[B], restored: [], not_restored: [], unchecked: [{ slug: LAMP, why: "the stamps at town bbbbbbbb could not be read" }] });
});

test("THE DOCKET DECIDES FIRST: put forward again and locked, the mark stands where its author put it; refused, it goes back where it stood", { skip }, async () => {
  await seed();
  await mark(LAMP);
  await mark(CUP, { x: 9100 });
  await takenAtA(LAMP, CUP);
  const again = (slug, x, stake) => read(
    `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
     VALUES ($1, 'sited', 'sable', 'hh:rabbit', 'pending', 'Left again.', $2, $3::box, $4, '{"by":"sable","date":"2026-11-02"}', $5)`,
    [B, JSON.stringify({ slug, at: { x, y: 9000 }, extent: EXT }), box({ x, y: 9000 }, EXT), stake, slug]);
  await again(LAMP, 7000, 1);
  await again(CUP, 7100, 5);   // asks for five; one is behind it and its author holds none: insufficient-stamps
  await pin(B, { [LAMP]: 1, [CUP]: 1 });
  clear(B);
  const [lamp, cup] = [await rowOf(LAMP), await rowOf(CUP)];
  assert.deepEqual([lamp.status, lamp.body, lamp.geometry.at.x], ["standing", "Left again.", 7000]);
  assert.match((await read("SELECT refusal_check FROM claims WHERE slug = $1 AND window_id = $2 AND status = 'refused'", [CUP, B]))[0].refusal_check, /^insufficient-stamps/);
  assert.deepEqual([cup.status, cup.body, cup.geometry.at.x], ["standing", `${CUP}, as it stood.`, 9100]);
  assert.deepEqual((await lateOf(B)).restored.map((r) => r.slug), [CUP]);
});

test("A MARK THAT IS BACK IS JUDGED AS ONE THAT STANDS: taken up in the gap, it is printed in those hands; let go by its author, it leaves by that door", { skip }, async () => {
  await seed();
  await mark(LAMP);
  await mark(CUP, { x: 9100 });
  await takenAtA(LAMP, CUP);
  await owner((c) => c.query(
    `INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES
       (now(), $1, 'rei', 'take', $2, 'holding', $3), (now(), $1, 'sable', 'withdraw', $4, 'mark', NULL)`,
    [B, LAMP, JSON.stringify({ thing: LAMP, holder: "rei", policy: "cascade", made_by: "sable", previous_holder: null }), CUP]));
  await pin(B, { [LAMP]: 1, [CUP]: 1 });
  clear(B);
  const lamp = await rowOf(LAMP);
  assert.deepEqual([lamp.status, lamp.data.held_by, lamp.geometry], ["standing", "rei", null]);
  assert.ok((await sealed(B)).includes(LAMP));
  const cup = await rowOf(CUP);
  assert.deepEqual([cup.status, cup.retired_cause, cup.retired_window], ["retired", "settlement-withdraw", B], "a withdrawal wins");
  assert.ok(!(await sealed(B)).includes(CUP));
  assert.deepEqual(await registered(CUP), []);
});

test("A MARK THAT CONTINUES ANOTHER comes back only onto that other: with its parent out it stays out, by name; with both backed, both come back", { skip }, async () => {
  for (const both of [false, true]) {
    await seed();
    const NAME = "rei/a-name";     // sorts before its parent, so the order is the step's own work
    const parent = await mark(LAMP);
    await mark(NAME, { kind: "naming", parent, data: { parent_id: LAMP } });
    await takenAtA(LAMP, NAME);
    await pin(B, { [NAME]: 1, ...(both ? { [LAMP]: 1 } : {}) });
    clear(B);
    assert.equal((await rowOf(NAME)).status, both ? "standing" : "retired");
    const late = await lateOf(B);
    assert.deepEqual(late.restored.map((r) => r.slug), both ? [LAMP, NAME] : []);
    assert.deepEqual(late.not_restored, both ? [] : [{ slug: NAME, stamps: 1, why: `it continues ${LAMP}, which isn't in the World` }]);
  }
});

test("ITS AUTHOR'S OWN DRAFT, WRITTEN WHILE IT WAS OUT, is a change to it once it is back: staked, it locks on the same mark; another resident's mark is never taken for it", { skip }, async () => {
  const { promoteDraftOnStake, __setPoolForTest } = await import("../src/world2-claims.mjs");
  const { default: pg } = await import("pg");
  await seed();
  const id = await mark(LAMP);
  await takenAtA(LAMP);
  // the author rewrites the draft A returned, at a new place: 007's draft -> draft
  await owner((c) => c.query(`UPDATE claims SET body = 'The lamp, moved.', geometry = $2, bbox = $3::box, data = '{"by":"sable","date":"2026-11-02"}' WHERE slug = $1 AND status = 'draft'`,
    [LAMP, JSON.stringify({ slug: LAMP, at: { x: 7000, y: 9000 }, extent: EXT }), box({ x: 7000, y: 9000 }, EXT)]));
  await pin(B, { [LAMP]: 1 });
  clear(B);
  assert.equal((await rowOf(LAMP)).geometry.at.x, 9000, "B brings back the mark, not the draft");
  assert.deepEqual(await read("SELECT body FROM claims WHERE slug = $1 AND status = 'draft'", [LAMP]), [{ body: "The lamp, moved." }], "the edited draft stays its author's");
  // a draft of rei's under a name whose mark is sable's (a shape no door writes): the promotion must not adopt it
  await owner((c) => c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug) VALUES ($1, 'sited', 'rei', 'hh:rabbit', 'draft', 'Not mine.', '{}', 0, '{}', $2)`, [C, ANCHOR.replace("rei", "sable")]));
  await owner((c) => c.query("UPDATE marks SET slug = $1, owner = 'sable' WHERE slug = $2", [ANCHOR.replace("rei", "sable"), ANCHOR]));
  const pool = new pg.Pool({ connectionString: store.url("office_api"), max: 2 });
  __setPoolForTest(pool);
  try {
    const on = { WORLD2_CANDLE: "1", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") };
    assert.equal((await promoteDraftOnStake({ actor: "sable", householdName: "rabbit", slug: LAMP, stamps: 1 }, on)).promoted, true);
    assert.equal((await promoteDraftOnStake({ actor: "rei", householdName: "rabbit", slug: ANCHOR.replace("rei", "sable"), stamps: 1 }, on)).promoted, true);
  } finally { __setPoolForTest(null); await pool.end(); }
  assert.deepEqual(await read("SELECT claimant, supersedes::text FROM claims WHERE status = 'pending' ORDER BY claimant", []), [{ claimant: "rei", supersedes: null }, { claimant: "sable", supersedes: id }]);
  await pin(C, { [LAMP]: 2 });
  clear(C);
  const lamp = await rowOf(LAMP);
  assert.deepEqual([lamp.id, lamp.status, lamp.body, lamp.geometry.at.x], [id, "standing", "The lamp, moved.", 7000]);
});

test("THE ALERTS: until B decides, the household hears that a late stamp counts at the next settlement; a mark that is back is said to have left nowhere", { skip }, async () => {
  await seed();
  await mark(LAMP);
  await mark(CUP, { x: 9100 });
  await takenAtA(LAMP, CUP);
  const ask = async () => (await alertsFor(["sable", "rei"], { now: new Date(Date.parse(opens(B)) + 3600e3), worldIds: async () => new Set(),
    store: async () => ({ query: async (t, a) => ({ rows: await read(t, a) }) }) })).alerts.map((a) => [a.kind, a.about.mark, a.message]);
  const told = await ask();
  assert.deepEqual(told.map((a) => a.slice(0, 2)), [["mark-taken", CUP], ["mark-taken", LAMP]]);
  for (const [, , words] of told) assert.ok(words.endsWith("If a stamp landed after that settlement had read the ledger, it counts at the next one: still behind the mark then, it puts the mark back where it stood, and nobody has to do anything."), words);
  await pin(B, { [LAMP]: 1 });
  clear(B);
  const [[kind, slug, words], ...more] = await ask();
  assert.deepEqual([kind, slug, more], ["mark-taken", CUP, []], "nothing about the lamp: not that it left, not that its stamps stand on nothing");
  assert.ok(words.endsWith("to bring it back."), "and the cup, still out, is promised nothing");
});
