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
import { renderedMark } from "../world2/tools/mark-render.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { readFileSync } from "node:fs";
import { alertsFor } from "../src/alerts.mjs";
import { claimEffectsFrom } from "../src/claim-effects.mjs";
import { RETURN_DROPS, SET_ASIDE_CAUSE } from "../world2/tools/materialize.mjs";
import { writeStamps } from "../world2/tools/stamp-ingest.mjs";
import { LANDED } from "../world2/tools/migrations-landed.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = (name) => join(ROOT, "world2", "tools", name);
const WORLD = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const LAW_SHA = execFileSync("git", ["-C", WORLD, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const A = 410, B = 411, C = 412, D = 413;
const PIN = { [A]: "a".repeat(40), [B]: "b".repeat(40), [C]: "c".repeat(40), [D]: "d".repeat(40) };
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
    await c.query("TRUNCATE settlement_publications, world_snapshot_folds, world_snapshots, world_snapshot_marks, mark_versions, world_snapshot_register, register_versions, escrow_projection, stamp_projection, town_roll, acts, claims, marks, windows, projection_heads, households, household_pins, settlements CASCADE");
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
/** What the clearing's own log says became of each restored mark's draft; the receipt says nothing of it. */
const draftsIn = (out) => Object.fromEntries([...out.matchAll(/late stamp: (\S+) — back where it stood(.*)$/gm)].map(([, slug, rest]) => [slug, /returned draft set aside/.test(rest) ? "set_aside" : /still holds a draft/.test(rest) ? "kept" : null]));
const receiptOf = async (w) => (await read("SELECT receipts FROM windows WHERE id = $1", [w]))[0].receipts;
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

// Wright, 2026-12-28 (POS-1776): "Yes, at the first settlement that can read it." "Once one settlement has read the ledger and found
// no stamp, it is over for good."
const unread = (w) => pin(w, {}, { anchor: 0 });   // no row at this window's pin: the store can't answer, which is not zero
test("ONE HEARING, AT THE FIRST SETTLEMENT THAT CAN READ THE LEDGER: unread at B and at C, the mark waits, by name; read at D, a stamp brings it back and none ends it", { skip }, async () => {
  await seed();
  const before = await mark(LAMP);
  await mark(CUP, { x: 9100 });
  await takenAtA(LAMP, CUP);
  for (const w of [B, C]) {
    await unread(w);
    clear(w);
    assert.deepEqual(await lateOf(w), { town_sha: PIN[w], restored: [], not_restored: [], unchecked: [CUP, LAMP].map((slug) => ({ slug, why: `the stamps at town ${PIN[w].slice(0, 8)} could not be read` })) });
    assert.equal((await rowOf(LAMP)).status, "retired", "what it can't read, it doesn't guess");
  }
  await pin(D, { [LAMP]: 1 });
  clear(D);
  assert.deepEqual((await lateOf(D)).restored, [{ slug: LAMP, id: before, left_window: A, left_town_sha: PIN[A], stamps: 1 }], "the hearing it was owed since A");
  assert.deepEqual([(await rowOf(LAMP)).status, (await rowOf(CUP)).status], ["standing", "retired"]);
  assert.deepEqual((await lateOf(D)).unchecked, [], "the cup was read at D, and had none: nobody waits any more");
});

// A clearing over twelve hours late clears several windows on one refresh of the town (deploy/world2-clearing.sh, MAX_CATCHUP), so B's
// pin can be the very commit A took the mark at. That is A's reading again, not a second one.
test("THE SAME COMMIT IS NOT A SECOND READING: B pinned where A was leaves the mark waiting, and so does C; the first window with a new pin hears it, either way", { skip }, async () => {
  for (const later of [1, 2]) for (const stamp of [1, 0]) {   // the reviewer's input, then three windows in one run
    await seed();
    await mark(LAMP);
    await takenAtA(LAMP);
    const run = [B, C].slice(0, later), next = [B, C, D][later];
    for (const w of run) {
      clear(w);   // no pin(w): the head is still A's
      assert.deepEqual(await lateOf(w), { town_sha: PIN[A], restored: [], not_restored: [], unchecked: [{ slug: LAMP, why: "the ledger was read at town aaaaaaaa, the commit it was read at when the mark left: nothing newer to count" }] });
    }
    await pin(next, stamp ? { [LAMP]: 1 } : {});
    clear(next);
    assert.equal((await rowOf(LAMP)).status, stamp ? "standing" : "retired", `${later + 1} windows on one pin, ${stamp ? "the stamp there" : "none there"} at the next`);
    assert.deepEqual((await lateOf(next))?.restored.map((r) => [r.slug, r.left_window]) ?? [], stamp ? [[LAMP, A]] : []);
  }
});

test("A REAL ZERO ENDS IT: unread at B, none at C, a stamp by D: gone for good; and read at B with none, an unread C reopens nothing", { skip }, async () => {
  await seed();
  await mark(LAMP);
  await takenAtA(LAMP);
  await unread(B);
  clear(B);
  await pin(C);
  clear(C);
  assert.equal(await lateOf(C), null);
  await pin(D, { [LAMP]: 1 });
  clear(D);
  assert.equal((await rowOf(LAMP)).status, "retired");

  await seed();
  await mark(LAMP);
  await takenAtA(LAMP);
  await pin(B);
  clear(B);
  await unread(C);
  clear(C);
  assert.equal(await lateOf(C), null, "it was judged at B, so nothing of it is unread at C");
  await pin(D, { [LAMP]: 1 });
  clear(D);
  assert.equal((await rowOf(LAMP)).status, "retired");
});

// ── A LEDGER WITH NO OPEN STAKE ANYWHERE IS A READING, AND ITS ANSWER IS ZERO ──
//
// Rivet's Office read of 8f177d33: the ingest of such a ledger commits with no escrow row at all, and no row used to mean unread. Every
// other test here writes a window's escrow by hand and keeps one mark backed; these two go through the real writer (stamp-ingest.mjs §
// writeStamps, as law_ingester), because what tells the two apart is what that one transaction leaves behind.
const ingest = async (w, stakes = {}) => {
  const c = await store.connect("law_ingester");
  try {
    await writeStamps(c, { townSha: PIN[w], rows: ["rei", "sable"].map((handle) => ({ handle, household: "hh:rabbit", balance: 5 })), rollRows: ["rei", "sable"].map((handle) => ({ handle, data: {} })),
      escrowRows: Object.entries(stakes).map(([slug, n]) => ({ mark: slug, holder: "rei", household: "hh:rabbit", own_household: "hh:rabbit", n, weight_k: 1 })) });
  } finally { await c.end(); }
};
const headAt = (w) => owner((c) => c.query("UPDATE projection_heads SET sha = $1 WHERE repo = 'town'", [PIN[w]]));

test("AN EMPTY LEDGER IS A REAL ZERO: B's ingest committed and no stake was open anywhere, so the hearing is over; a stamp by C brings nothing back by itself; and B says the same whatever is ingested after it, A again included", { skip }, async () => {
  await seed();
  await mark(LAMP);
  await ingest(A, { [ANCHOR]: 1 });
  clear(A);
  assert.equal((await rowOf(LAMP)).retired_cause, "settlement-unpublish");
  await ingest(B);
  assert.deepEqual(await read("SELECT count(*)::int AS n FROM escrow_projection WHERE town_sha = $1", [PIN[B]]), [{ n: 0 }], "the fixture: nothing is open anywhere at B");
  const said = (r) => { assert.equal(r.code, 0, r.out); return r.out.split("\n").filter((l) => /late stamp|settlement:/.test(l)); };
  const first = said(job(B, "--dry-run"));
  await ingest(C, { [ANCHOR]: 1, [LAMP]: 1 });
  await headAt(B);
  assert.deepEqual(said(job(B, "--dry-run")), first, "asked again at B's own pin, after C's ledger is in the store");
  // A, the only other reading from before B, is ingested again: its rows are replaced, so every escrow row in the store is younger than B's ingest
  await ingest(A, { [ANCHOR]: 1 });
  await headAt(B);
  assert.deepEqual(await read("SELECT count(*)::int AS n FROM escrow_projection WHERE ingested_at <= (SELECT max(ingested_at) FROM stamp_projection WHERE town_sha = $1)", [PIN[B]]), [{ n: 0 }], "the fixture");
  assert.deepEqual(said(job(B, "--dry-run")), first, "B's answer is its own: nothing ingested since changes it");
  await read(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
    VALUES ($1, 'sited', 'sable', 'hh:rabbit', 'pending', 'New.', $2, $3::box, 1, '{"by":"sable","date":"2026-11-02"}', 'sable/a-new-claim')`, [B, JSON.stringify({ slug: "sable/a-new-claim", at: { x: 7000, y: 9000 }, extent: EXT }), box({ x: 7000, y: 9000 }, EXT)]);
  clear(B);
  assert.deepEqual(await read("SELECT status, refusal_check FROM claims WHERE slug = 'sable/a-new-claim'"), [{ status: "locked", refusal_check: null }], "the gate for new claims is as it was too: with no row to read, it refuses nobody");
  assert.equal(await lateOf(B), null, "the lamp was heard at B, and had nothing: nobody waits");
  assert.equal((await rowOf(ANCHOR)).status, "standing");
  assert.deepEqual((await receiptOf(B)).settlement.unchecked, [{ slug: ANCHOR, why: "escrow-unread" }], "the commons rule itself is as it was: with no row to read, it takes nothing");
  await headAt(C);
  clear(C);
  assert.equal((await rowOf(LAMP)).status, "retired", "C's stamp is no late stamp");
  assert.equal(await lateOf(C), null);
});

test("ANYTHING LESS THAN A WHOLE INGEST IS STILL UNREAD: no ingest at B, half of one, two writes that don't belong together, one from before the store kept escrow, or no escrow table: the mark waits, and C's stamp brings it back", { skip }, async () => {
  const at = "UPDATE stamp_projection SET ingested_at = $2 WHERE town_sha = $1", rollAt = at.replace("stamp_projection", "town_roll");
  const LESS = {
    "no ingest at that commit": async () => { await headAt(B); },
    "the roll without the stamps": async (c) => { await ingest(B); await c.query("DELETE FROM stamp_projection WHERE town_sha = $1", [PIN[B]]); },
    "the stamps without the roll": async (c) => { await ingest(B); await c.query("DELETE FROM town_roll WHERE town_sha = $1", [PIN[B]]); },
    "two writes": async (c) => { await ingest(B); await c.query("UPDATE town_roll SET ingested_at = ingested_at + interval '1 second' WHERE town_sha = $1 AND handle = 'rei'", [PIN[B]]); },
    "an ingest from before the store kept escrow": async (c) => { await ingest(B); for (const sql of [at, rollAt]) await c.query(sql, [PIN[B], "2026-09-01T00:00:00Z"]); },
    "no escrow table": async (c) => { await ingest(B); await c.query("ALTER TABLE escrow_projection RENAME TO escrow_projection_away"); },
  };
  for (const [name, make] of Object.entries(LESS)) {
    await seed();
    await mark(LAMP);
    await ingest(A, { [ANCHOR]: 1 });
    clear(A);
    await owner(make);
    try { clear(B); }
    finally { await owner((c) => c.query("ALTER TABLE IF EXISTS escrow_projection_away RENAME TO escrow_projection")); }
    assert.deepEqual((await lateOf(B))?.unchecked, [{ slug: LAMP, why: "the stamps at town bbbbbbbb could not be read" }], name);
    await ingest(C, { [ANCHOR]: 1, [LAMP]: 1 });
    clear(C);
    assert.equal((await rowOf(LAMP)).status, "standing", name);
  }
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

test("THE NUMBERS IN ITS FILE ARE WORKED OUT AGAIN: a mark from inside another's folder comes back with its world place and no offset, since that folder's centre may have moved while it was out", { skip }, async () => {
  await seed();
  await mark(LAMP, { data: { _fileAt: { x: 30, y: 10 }, _origin: { x: 8970, y: 8990 } } });
  await takenAtA(LAMP);
  await pin(B, { [LAMP]: 1 });
  clear(B);
  const [row] = await read("SELECT slug, kind, owner, household, body, geometry, data FROM marks WHERE slug = $1 AND status = 'standing'", [LAMP]);
  const { at_frame, fileRec } = renderedMark({ ...row, first_claimed: null, first_claim_submitted_at: null });
  assert.deepEqual([at_frame, fileRec.at], ["world", { x: 9000, y: 9000 }]);
});

test("A MARK THAT CONTINUES ANOTHER comes back only onto that other: with its parent out it stays out, by name; with both backed, both come back", { skip }, async () => {
  for (const both of [false, true]) {
    await seed();
    const NAME = "rei/a-name";     // sorts before its parent, so the order is the step's own work
    const parent = await mark(LAMP);
    await mark(NAME, { kind: "naming", parent, data: { parent_id: LAMP } });
    await takenAtA(LAMP, NAME);
    const drafts = "SELECT * FROM claims WHERE status = 'draft' ORDER BY slug", was = await read(drafts);
    await pin(B, { [NAME]: 1, ...(both ? { [LAMP]: 1 } : {}) });
    clear(B);
    assert.equal((await rowOf(NAME)).status, both ? "standing" : "retired");
    const late = await lateOf(B);
    assert.deepEqual(late.restored.map((r) => r.slug), both ? [LAMP, NAME] : []);
    assert.deepEqual(late.not_restored, both ? [] : [{ slug: NAME, stamps: 1, why: `it continues ${LAMP}, which isn't in the World` }]);
    assert.deepEqual(await read(drafts), both ? [] : was, "a mark that stays out keeps its draft, untouched");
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
  assert.deepEqual(draftsIn(clear(B)), { [LAMP]: "kept" });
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

test("THE ALERTS: until a settlement has read the ledger again, the household hears that a late stamp counts; a mark that is back is said to have left nowhere", { skip }, async () => {
  await seed();
  await mark(LAMP);
  await mark(CUP, { x: 9100 });
  await takenAtA(LAMP, CUP);
  const ask = async () => (await alertsFor(["sable", "rei"], { now: new Date(Date.parse(opens(B)) + 3600e3), worldIds: async () => new Set(),
    store: async () => ({ query: async (t, a) => ({ rows: await read(t, a) }) }) })).alerts.map((a) => [a.kind, a.about.mark, a.message]);
  const told = await ask();
  assert.deepEqual(told.map((a) => a.slice(0, 2)), [["mark-taken", CUP], ["mark-taken", LAMP]]);
  // Wright's words, before the part that says to stake it; the rest as it was
  for (const [, slug, words] of told) assert.match(words, new RegExp(`^${slug} had no stamps behind it, so it left the world at the .* settlement\\. If your stamp arrived just too late to be counted, you don't need to do anything\\. If it's still behind the mark at the next settlement that counts stamps, the mark goes back where it stood\\. It's back in your household's drafts, and its author, sable, can stake it, or leave it again with a stamp, to bring it back\\.$`));
  await unread(B);
  clear(B);
  assert.deepEqual(await ask(), told, "and while a settlement couldn't read the ledger, it is still to come");
  await pin(C, { [LAMP]: 1 });
  clear(C);
  const [[kind, slug, words], ...more] = await ask();
  assert.deepEqual([kind, slug, more], ["mark-taken", CUP, []], "nothing about the lamp: not that it left, not that its stamps stand on nothing");
  assert.match(words, /settlement\. It's back in your household's drafts/, "and the cup, still out, is promised nothing");
});

// ── THE DRAFT THE SETTLEMENT WROTE BACK (108) ───────────────────────────────
//
// Wright, 2026-12-28 (POS-1776): "only the untouched copy the settlement wrote itself may go, and a draft its author has edited always
// stays." Bevel, the same day: untouched "must cover the full returned payload"; "geometry-only or data-only edits must not disappear."

/** Every key returnToDrafts leaves behind, on the mark it returns, so the SQL's list and the writer's are held together. */
const PLUMBING = Object.fromEntries(RETURN_DROPS.map((k) => [k, k === "_fileAt" || k === "_origin" ? { x: 1, y: 2 } : "7"]));
const asPen = async (role, keys, fn) => {
  const c = await store.connect(role);
  try {
    await c.query("BEGIN");
    if (keys) await c.query("SELECT set_config('app.household_keys', $1, true)", [keys]);
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { await c.end(); }
};
const copiesOf = (slug) => read("SELECT id::text, status, refusal_check, decided_at IS NOT NULL AS dated, window_id FROM claims WHERE slug = $1 AND jsonb_typeof(data->'_returned') = 'object' ORDER BY window_id", [slug]);
/** A write no pen can make: the owner's, with the table's triggers off, so what stands behind them can be tried. */
const planted = (sql, args) => owner(async (c) => {
  await c.query("ALTER TABLE claims DISABLE TRIGGER USER");
  try { await c.query(sql, args); } finally { await c.query("ALTER TABLE claims ENABLE TRIGGER USER"); }
});

test("THE SETTLEMENT'S OWN COPY IS SET ASIDE: out of the drafts, its row kept and still private, and nothing the household is told mentions it; staked again, the mark is simply backed; taken again, it is returned again", { skip }, async () => {
  const { readDraftClaims, claimRowsForSlug, promoteDraftOnStake, __setPoolForTest } = await import("../src/world2-claims.mjs");
  const { default: pg } = await import("pg");
  await seed();
  await mark(LAMP, { data: { colour: "green", ...PLUMBING } });
  await takenAtA(LAMP);
  const [copy] = await copiesOf(LAMP);
  assert.equal(copy.status, "draft");
  await pin(B, { [LAMP]: 1 });
  assert.deepEqual(draftsIn(clear(B)), { [LAMP]: "set_aside" });
  assert.deepEqual(await copiesOf(LAMP), [{ ...copy, status: "set_aside", refusal_check: SET_ASIDE_CAUSE, dated: true }], "the same row, its window and words as they were");
  const seen = (role, keys) => asPen(role, keys, async (c) => (await c.query("SELECT status FROM claims WHERE id = $1", [copy.id])).rows.map((r) => r.status));
  assert.deepEqual(await seen("office_api", "hh:rabbit"), ["set_aside"], "its own house may read it");
  for (const [role, keys] of [["office_api", null], ["office_api", "hh:otter"], ["snapshot_reader", null], ["clearing_job", null]])
    assert.deepEqual(await seen(role, keys), [], `${role}${keys ? ` for ${keys}` : ""}: as private as the draft it was`);
  const pool = new pg.Pool({ connectionString: store.url("office_api"), max: 2 });
  __setPoolForTest(pool);
  try {
    const on = { WORLD2_CANDLE: "1", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") };
    const key = { household: "rabbit", handles: new Set(["sable", "rei"]) };
    assert.deepEqual((await readDraftClaims(key, on)).drafts, []);
    const rows = await asPen("office_api", "hh:rabbit", (c) => claimRowsForSlug(LAMP, { p: c }));
    assert.deepEqual(rows.map((r) => r.status), ["locked"], "the mark's receipt is drawn from its own claim");
    assert.equal((await promoteDraftOnStake({ actor: "sable", householdName: "rabbit", slug: LAMP, stamps: 1 }, on)).promoted, false, "an ordinary stake on a standing mark");
  } finally { __setPoolForTest(null); await pool.end(); }
  const news = claimEffectsFrom({ rows: await read("SELECT * FROM claims WHERE slug = $1", [LAMP]), sinceCrossing: 0, nowCrossing: 1e9, mine: () => true });
  assert.deepEqual([...new Set(news.map((e) => e.window))], [A - 1], "the household's news is the mark's own claim: the copy never went forward");
  await pin(C);
  clear(C);
  assert.deepEqual((await copiesOf(LAMP)).map((r) => [r.window_id, r.status]), [[A, "set_aside"], [C, "draft"]]);
});

test("A DRAFT ITS AUTHOR EDITED STAYS, WHICHEVER PART THEY EDITED: composed again through the office's pen it loses the settlement's marker; and with the marker left on, one differing value is enough", { skip }, async () => {
  await seed();
  const other = await mark(CUP, { x: 9100 });
  const EDITS = {
    geometry: `geometry = jsonb_set(geometry, '{at,x}', '9001')`, data: `data = data || '{"colour":"blue"}'`, body: "body = 'The lamp, relit.'",
    bbox: "bbox = '((0,0),(1,1))'::box", class: "class = 'thing'", stake: "stake = 1", parent: `parent = '${other}'`, supersedes: `supersedes = '${other}'`,
    window: `data = jsonb_set(data, '{_returned,window}', '${A - 1}')`,   // not an edit any door makes: a marker that names another window than its row's
  };
  const names = Object.keys(EDITS), slugs = names.map((k) => `sable/lamp-${k}`), plain = "sable/lamp-as-written";
  for (const [i, s] of [...slugs, plain].entries()) await mark(s, { x: 8000 + 20 * i });
  await pin(A, { [CUP]: 1 });
  clear(A);
  // through the door's own pen, on two of them: the edit alone, and the marker goes with it
  for (const k of ["geometry", "data"]) await asPen("office_api", "hh:rabbit", (c) => c.query(`UPDATE claims SET ${EDITS[k]} WHERE slug = $1 AND status = 'draft'`, [`sable/lamp-${k}`]));
  for (const k of ["geometry", "data"]) assert.deepEqual(await copiesOf(`sable/lamp-${k}`), [], `${k}: composed again, it is its author's`);
  // and with the marker planted back, or never taken off: the payload is what is judged
  for (const k of names) await planted(`UPDATE claims SET ${k === "geometry" || k === "data" ? `data = data || jsonb_build_object('_returned', jsonb_build_object('mark', (SELECT m.id::text FROM marks m WHERE m.slug = $1), 'window', ${A}, 'cause', 'settlement-unpublish'))` : EDITS[k]} WHERE slug = $1 AND status = 'draft'`, [`sable/lamp-${k}`]);
  const drafts = await read("SELECT slug, class, body, geometry, bbox::text AS bbox, data, parent::text AS parent, stake, supersedes::text AS supersedes FROM claims WHERE status = 'draft' AND slug <> $1 ORDER BY slug", [plain]);
  assert.equal(drafts.length, names.length);
  await pin(B, { [CUP]: 1, [plain]: 1, ...Object.fromEntries(slugs.map((s) => [s, 1])) });
  assert.deepEqual(draftsIn(clear(B)), { [plain]: "set_aside", ...Object.fromEntries(slugs.map((s) => [s, "kept"])) }, "every mark is back; only the copy nobody touched is set aside");
  assert.deepEqual((await lateOf(B)).restored.map(({ slug, id: _id, ...said }) => [slug, said]), [...slugs, plain].sort().map((slug) => [slug, { left_window: A, left_town_sha: PIN[A], stamps: 1 }]), "and the receipt says the same of each");
  assert.deepEqual(await read("SELECT slug, class, body, geometry, bbox::text AS bbox, data, parent::text AS parent, stake, supersedes::text AS supersedes FROM claims WHERE status = 'draft' ORDER BY slug"), drafts, "and each edited draft is exactly as its author left it");
});

test("NO DOOR CAN MAKE THE MARKER, AND THE MARKER ALONE PROVES NOTHING: a forged one is refused at the door; planted behind it, a copy no settlement's receipt names stays", { skip }, async () => {
  await seed();
  const id = await mark(LAMP);
  await takenAtA(LAMP);
  const [returned] = await read("SELECT * FROM claims WHERE slug = $1 AND status = 'draft'", [LAMP]);
  const marker = JSON.stringify({ ...returned.data });
  const door = (sql, args) => asPen("office_api", "hh:rabbit", (c) => c.query(sql, args));
  const FORGED = /only the clearing writes data\._returned/;
  const file = `INSERT INTO claims (window_id, slug, class, claimant, household, status, body, geometry, bbox, stake, data) VALUES ($1, $2, 'sited', 'sable', 'hh:rabbit', $3, $4, $5, $6::box, 0, $7)`;
  const as = (slug, status) => [B, slug, status, returned.body, JSON.stringify(returned.geometry), "((8998,8998),(9002,9002))", marker];
  for (const status of ["draft", "pending"]) await assert.rejects(door(file, as("sable/forged", status)), FORGED, `filed ${status}`);
  await assert.rejects(door(file, as("sable/forged", "set_aside")), /never filed set_aside/);
  await door(file.replace("$7)", "$7::jsonb - '_returned')"), as("sable/plain", "draft"));
  await door("UPDATE claims SET data = data || $1::jsonb WHERE slug = 'sable/plain'", [marker]);
  assert.deepEqual(await copiesOf("sable/plain"), [], "composed with the marker, the draft doesn't keep it");
  await assert.rejects(door("UPDATE claims SET status = 'pending', data = data || $1::jsonb WHERE slug = 'sable/plain'", [marker]), FORGED);
  await assert.rejects(door("UPDATE claims SET status = 'set_aside' WHERE slug = $1 AND status = 'draft'", [LAMP]), /only the clearing sets a returned draft aside/);
  // a perfect copy of another mark, marker and all, that no settlement returned
  const cup = await mark(CUP, { x: 9100, status: "retired", cause: "settlement-unpublish", window: A });
  await owner((c) => c.query("UPDATE windows SET receipts = jsonb_set(receipts, '{settlement,unpublished}', receipts->'settlement'->'unpublished' || to_jsonb($2::text)) WHERE id = $1", [A, CUP]));
  await planted(`INSERT INTO claims (window_id, slug, class, claimant, household, status, body, geometry, bbox, stake, data)
    SELECT $2, slug, kind, owner, household, 'draft', body, jsonb_build_object('slug', slug) || geometry, bbox, 0, data || jsonb_build_object('_returned', jsonb_build_object('mark', id::text, 'window', $2::int, 'cause', 'settlement-unpublish')) FROM marks WHERE id = $1`, [cup, A]);
  await pin(B, { [LAMP]: 1, [CUP]: 1 });
  assert.deepEqual(draftsIn(clear(B)), { [CUP]: "kept", [LAMP]: "set_aside" });
  assert.equal((await rowOf(LAMP)).id, id);
});

test("THE CLEARING'S OWN PEN IS NARROW: set aside only once that very mark stands, on the word of the window that took it, with a cause, with nothing else changed, in a house it declared; and never undone or moved on", { skip }, async () => {
  await seed();
  const id = await mark(LAMP);
  await owner((c) => c.query("UPDATE marks SET geometry = jsonb_build_object('slug', slug) || geometry WHERE id = $1", [id]));   // as a row written at a door
  await takenAtA(LAMP);
  const [{ id: copy }] = await copiesOf(LAMP);
  const aside = "status = 'set_aside', refusal_check = 'why', decided_at = now()";
  const tryIt = (set, keys = "hh:rabbit") => asPen("clearing_job", keys, async (c) => (await c.query(`UPDATE claims SET ${set} WHERE id = $1`, [copy])).rowCount);
  const REFUSED = /may change a private row in one way/;
  await assert.rejects(tryIt(aside), REFUSED, "its mark is still out");
  const back = "UPDATE marks SET status = 'standing', retired_window = NULL WHERE id = $1";
  // the receipt of the window that took it must say so in both places, each on its own
  const receipt = (sql, value) => owner((c) => c.query(`UPDATE windows SET receipts = ${sql} WHERE id = $1`, [A, value]));
  await owner((c) => c.query(back, [id]));
  for (const [said, path] of [["that it took the mark", "{settlement,unpublished}"], ["that it returned the copy", "{settlement,drafts,returned}"]]) {
    const [{ receipts }] = await read("SELECT receipts FROM windows WHERE id = $1", [A]);
    await receipt("jsonb_set(receipts, $2::text[], '[]')", path);
    await assert.rejects(tryIt(aside), REFUSED, `a receipt that doesn't say ${said}`);
    await receipt("$2::jsonb", JSON.stringify(receipts));
  }
  // the mark that stands must be the one the copy was made of: its name, its owner and its house, each on its own. (A row written at a
  // door carries its name in its geometry too, so the name is asked of the mark itself.)
  const was = { slug: LAMP, ...await rowOf(LAMP) };
  for (const [column, other] of [["slug", "sable/another-lamp"], ["owner", "rei"], ["household", "hh:otter"]]) {
    const put = (v) => owner(async (c) => {
      await c.query("ALTER TABLE marks DISABLE TRIGGER USER");
      try { await c.query(`UPDATE marks SET ${column} = $2 WHERE id = $1`, [id, v]); } finally { await c.query("ALTER TABLE marks ENABLE TRIGGER USER"); }
    });
    await put(other);
    await assert.rejects(tryIt(aside), REFUSED, `a mark with another ${column}`);
    await put(was[column]);
  }
  await assert.rejects(tryIt("status = 'set_aside', decided_at = now()"), REFUSED, "no cause");
  for (const more of ["body = 'other'", "stake = 1", "window_id = window_id - 1", "submitted_at = now() - interval '1 day'"]) await assert.rejects(tryIt(`${aside}, ${more}`), REFUSED, more);
  for (const status of ["pending", "locked", "retracted"]) await assert.rejects(tryIt(`status = '${status}'`), REFUSED, status);
  assert.equal(await tryIt(aside, "hh:otter"), 0, "another house's");
  assert.equal(await tryIt(aside, null), 0, "no house declared");
  await assert.rejects(asPen("clearing_job", "hh:rabbit", (c) => c.query("DELETE FROM claims WHERE id = $1", [copy])), /permission denied/);
  assert.equal(await tryIt(aside), 1, "the control: the lawful one");
  assert.equal(await tryIt("status = 'locked'"), 0, "finished: the pen no longer reaches it");
  await assert.rejects(asPen("office_api", "hh:rabbit", (c) => c.query("UPDATE claims SET status = 'draft' WHERE id = $1", [copy])), /nothing changes it after/);
});

test("THE CODE BEFORE THE MIGRATION: on a store without 108 the mark is back all the same and its draft stays; 108's probe reads false, then true, running it again changes nothing, and the copy goes the next time the mark comes back", { skip }, async () => {
  const sql = (f) => readFileSync(join(ROOT, "world2", "schema", f), "utf8");
  const fn = (f, name) => new RegExp(`CREATE OR REPLACE FUNCTION ${name}\\(\\)[\\s\\S]*?\\nEND \\$\\$;`).exec(sql(f))[0];
  const probe = async () => (await read(`SELECT (${LANDED["108_returned_draft_set_aside.sql"].probe}) AS landed`))[0].landed;
  await seed();
  assert.equal(await probe(), true);
  // the store as 107 leaves it: each object as the last file before 108 wrote it
  await owner(async (c) => {
    await c.query("ALTER TABLE claims DROP CONSTRAINT claims_status_check");
    await c.query("ALTER TABLE claims ADD CONSTRAINT claims_status_check CHECK (status IN ('draft','pending','locked','refused','retracted','held_review'))");
    for (const p of ["claims_read", "claims_insert", "claims_update_office"]) await c.query(new RegExp(`ALTER POLICY ${p} ON claims[\\s\\S]*?;`).exec(sql("024_household_spellings.sql"))[0]);
    await c.query("ALTER POLICY claims_update_clearing ON claims USING (status <> 'draft') WITH CHECK (status <> 'draft')");
    await c.query(fn("007_private_drafts.sql", "claims_update_guard"));
    await c.query(fn("078_hold_printouts.sql", "claims_insert_carry_only"));
  });
  try {
    assert.equal(await probe(), false);
    await mark(LAMP);
    await takenAtA(LAMP);
    await pin(B, { [LAMP]: 1 });
    assert.deepEqual(draftsIn(clear(B)), { [LAMP]: "kept" });
    assert.equal((await rowOf(LAMP)).status, "standing");
    assert.deepEqual((await copiesOf(LAMP)).map((r) => r.status), ["draft"]);
  } finally {
    for (let i = 0; i < 2; i++) await owner((c) => c.query(sql("108_returned_draft_set_aside.sql")));
  }
  assert.equal(await probe(), true);
  assert.equal((await read("SELECT count(*)::int AS n FROM regexp_matches((SELECT ruling FROM registry WHERE object = 'claims'), '108:', 'g')"))[0].n, 1);
  await pin(C);
  clear(C);
  assert.deepEqual((await copiesOf(LAMP)).map((r) => [r.window_id, r.status]), [[A, "draft"]], "taken again, the house already holds a draft of it: A's copy");
  await pin(D, { [LAMP]: 1 });
  assert.deepEqual(draftsIn(clear(D)), { [LAMP]: "set_aside" });
  assert.deepEqual((await copiesOf(LAMP)).map((r) => [r.window_id, r.status]), [[A, "set_aside"]]);
});

test("ROLLING THE CODE BACK: DEPLOY.md § 108's one statement hides a set-aside copy from its own house too, and touches no draft; 108 run again puts the rule back", { skip }, async () => {
  const step = /-c "(ALTER POLICY claims_read ON claims [^"]*;)"/.exec(readFileSync(join(ROOT, "deploy", "DEPLOY.md"), "utf8").split("\n## 108:")[1])[1];
  await seed();
  await mark(LAMP);
  await mark(CUP, { x: 9100 });
  await takenAtA(LAMP, CUP);
  await pin(B, { [LAMP]: 1 });
  clear(B);
  const house = () => asPen("office_api", "hh:rabbit", async (c) => (await c.query("SELECT slug, status FROM claims WHERE jsonb_typeof(data->'_returned') = 'object' ORDER BY slug")).rows.map((r) => [r.slug, r.status]));
  assert.deepEqual(await house(), [[CUP, "draft"], [LAMP, "set_aside"]]);
  try {
    await owner((c) => c.query(step));
    assert.deepEqual(await house(), [[CUP, "draft"]], "older code can't tell a house what it can't read");
    assert.deepEqual(await asPen("office_api", null, async (c) => (await c.query("SELECT slug FROM claims WHERE status IN ('draft', 'set_aside')")).rows), [], "and no draft is any more public");
  } finally { await owner((c) => c.query(readFileSync(join(ROOT, "world2", "schema", "108_returned_draft_set_aside.sql"), "utf8"))); }
  assert.deepEqual(await house(), [[CUP, "draft"], [LAMP, "set_aside"]]);
});
