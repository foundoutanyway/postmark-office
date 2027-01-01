// settlement-leaves-a-mark-out.test.mjs — A SETTLEMENT LEAVES OUT A MARK IT CAN'T PLACE, AND PRINTS THE REST.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/world-pins-env.mjs --test test/settlement-leaves-a-mark-out.test.mjs
//
// THE RIG (settlement-printout-inner-marks.test.mjs's): a small World with the real engine, a real store, the real seal and the real printout,
// one settlement after another. Every place is read back from the World's own fold. Every name is invented.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
import { renderRecord } from "../world2/tools/mark-render.mjs";
import { sealSnapshot } from "../world2/tools/world-snapshot-seal.mjs";
import { printSettlement, recordPrintout, leftOutOf, waitedOf, framesToLeaveOut, MAX_CAUSES } from "../world2/tools/settlement-printout.mjs";
import { FoldInputRefusal, normalizeMark, planStoreWriteDown } from "../src/store-writedown.mjs";
import { fmtVal, plain } from "../src/mark-record.mjs";
import { receiptFrom } from "../src/mark-receipt.mjs";
import { heldEvidenceOf } from "../src/locked-receipt-facts.mjs";
import { bodyFor, escalate } from "../deploy/settlement-escalate.mjs";
import { bottle, cross, SH_OK } from "./helpers/settlement-bottle.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const store = await startStore({ db: "printout_leaves_out" });
after(() => store.stop());
const skip = store.skip ?? (existsSync(join(PINNED, "tools", "marks-fold.mjs")) ? false : "no World clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const as = async (role, fn) => { const c = await store.connect(role); try { return await fn((t, a) => c.query(t, a)); } finally { await c.end(); } };
const read = (sql, args = []) => as("world2_owner", async (q) => (await q(sql, args)).rows);
const WIDE = new Set(["sable/the-quay", "sable/the-hall", "sable/the-yard", "sable/the-shed", "sable/the-pier", "sable/the-dock", "sable/the-meadow", "sable/the-lodge", "sable/the-annex"]);
const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;

/** A World of its own: the pinned one's engine and files, its root mark, and no other mark. */
const WORLD = join(tempDir("left-out-"), "world");
if (!skip) {
  cpSync(join(PINNED, "tools"), join(WORLD, "tools"), { recursive: true });
  for (const f of readdirSync(join(PINNED, "WORLD"), { withFileTypes: true })) if (f.name !== "marks") cpSync(join(PINNED, "WORLD", f.name), join(WORLD, "WORLD", f.name), { recursive: true });
  mkdirSync(join(WORLD, "WORLD", "marks", "let-there-be-light"), { recursive: true });
  cpSync(join(PINNED, "WORLD", "marks", "let-there-be-light", "mark.md"), join(WORLD, "WORLD", "marks", "let-there-be-light", "mark.md"));
  writeFileSync(join(WORLD, "WORLD", "settlement-publications.json"), `${JSON.stringify({ version: 1, published: {} }, null, 2)}\n`);
  writeFileSync(join(WORLD, "WORLD", "world-state.json"), `${JSON.stringify({ marks: [] })}\n`);
  execFileSync("git", ["init", "-q", "-b", "main", WORLD]);
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.invalid"], ["core.autocrlf", "false"]]) git(WORLD, "config", k, v);
}
const fileAt = (path) => join(WORLD, path);
const commit = (what) => { git(WORLD, "add", "-A"); git(WORLD, "commit", "-qm", what); return git(WORLD, "rev-parse", "HEAD"); };

/** A mark and the folder it is filed in; `from` is the centre its file's numbers are written from. One with others inside it is wide. */
const mark = (slug, at, { dir = `WORLD/marks/${slug}`, from = { x: 0, y: 0 } } = {}) => ({ slug, at, path: `${dir}/mark.md`, from, ext: WIDE.has(slug) ? { w: 200, h: 200 } : { w: 4, h: 4 } });
const inside = (outer, slug, at) => mark(slug, at, { dir: `${dirname(outer.path)}/${slug.split("/")[1]}`, from: outer.at });
const QUAY = mark("sable/the-quay", { x: -5000, y: -5000 }), LAMP = inside(QUAY, "sable/the-lamp", { x: -4990, y: -4995 });
const HALL = mark("sable/the-hall", { x: 7000, y: -3000 }), DESK = inside(HALL, "rei/the-desk", { x: 7004, y: -2990 });
const YARD = mark("sable/the-yard", { x: 2000, y: 6000 }), SHED = inside(YARD, "sable/the-shed", { x: 2020, y: 6030 }), AWL = inside(SHED, "sable/the-awl", { x: 2022, y: 6034 }), TOOL = inside(SHED, "sable/the-tool", { x: 2021, y: 6033 });
const PIER = mark("sable/the-pier", { x: -8000, y: 4000 }), BOAT = inside(PIER, "rei/the-boat", { x: -7990, y: 4010 });
const DOCK = mark("sable/the-dock", { x: -12000, y: 2000 }), ROPE = { ...inside(DOCK, "sable/the-rope", { x: -11995, y: 2005 }), says: "sable/the-dock" };   // its row names its parent too
// three deep: the lodge and the annex, on the meadow's edge, reach beyond it, and each has a mark inside
const MEADOW = mark("sable/the-meadow", { x: 20000, y: 20000 }), LODGE = inside(MEADOW, "sable/the-lodge", { x: 20095, y: 20000 }), ANNEX = inside(MEADOW, "sable/the-annex", { x: 20000, y: 20095 });
const COT = inside(LODGE, "sable/the-cot", { x: 20090, y: 20000 }), STOOL = inside(ANNEX, "rei/the-stool", { x: 20000, y: 20090 });
const BENCH = mark("rei/the-bench", { x: 300, y: 300 });
// twelve in one folder
const BEADS = Array.from({ length: 12 }, (_, i) => inside(QUAY, `sable/bead-${i}`, { x: -5060 + 10 * i, y: -5050 }));
const ALL = [...BEADS, QUAY, LAMP, HALL, DESK, YARD, SHED, AWL, TOOL, PIER, BOAT, DOCK, ROPE, MEADOW, LODGE, COT, ANNEX, STOOL, BENCH];

let window = 700;
/** One settlement: `gone` leave, `moved` ([mark, its new place]) are changed by their owners, and the real seal and printout run. */
async function settle({ gone = [], moved = [], byHand = null } = {}) {
  window += 1;
  await as("world2_owner", async (q) => {
    await q("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1::int, timestamptz '2026-01-01Z' + $1::int * interval '12 hours', timestamptz '2026-01-01Z' + ($1::int + 1) * interval '12 hours', 'closed')", [window]);
    for (const m of gone) {
      await q("UPDATE marks SET status = 'retired', retired_window = $2, retired_cause = 'settlement-withdraw' WHERE slug = $1", [m.slug, window]);
      await q("UPDATE settlement_publications SET to_window = $2 WHERE slug = $1 AND to_window IS NULL", [m.slug, window]);
    }
    for (const [m, at, e] of moved) { if (e) m.ext = e; await q("UPDATE marks SET geometry = $2, bbox = $3::box, locked_window = $4 WHERE slug = $1", [m.slug, JSON.stringify({ at, extent: m.ext }), box(at, m.ext), window]); }
  });
  await as("clearing_job", async (q) => { await q("BEGIN"); await sealSnapshot(q, { windowId: window, settlement: 90000 + window }); await q("COMMIT"); });
  if (byHand) byHand();
  const printed = await as("clearing_job", (q) => printSettlement(q, { world: WORLD, window, stakes: ALL.map((m) => ({ mark: m.slug, holder: "rei", n: 1 })) }));
  await as("clearing_job", (q) => recordPrintout(q, { window, commit: printed.commit }));
  return printed;
}
/** Where the printed World's own fold says each mark stands, or null. */
const stands = (...marks) => { const at = new Map(JSON.parse(readFileSync(fileAt("WORLD/world-state.json"), "utf8")).marks.map((m) => [m.id, m.at])); return marks.map((m) => at.get(m.slug) ?? null); };
const wrote = (p) => p.written.map((w) => [w.id, w.path]).sort();
const by = (m, dx, dy) => ({ x: m.at.x + dx, y: m.at.y + dy });

test("setup: a few marks printed, half of them inside another's folder", { skip }, async () => {
  for (const m of ALL) {
    mkdirSync(dirname(fileAt(m.path)), { recursive: true });
    writeFileSync(fileAt(m.path), renderRecord({ slug: m.slug, kind: "sited", owner: m.slug.split("/")[0], body: "Invented.", geometry: { at: { x: m.at.x - m.from.x, y: m.at.y - m.from.y }, extent: m.ext }, data: { by: m.slug.split("/")[0], date: "2026-08-20" } }));
  }
  writeFileSync(fileAt("WORLD/settlement-publications.json"), `${JSON.stringify({ version: 1, published: Object.fromEntries(ALL.map((m) => [m.slug, { household: m.slug.startsWith("rei") ? "otter" : "rabbit", path: m.path, class: "commons" }])) }, null, 2)}\n`);
  let base = commit("a small World, for what a settlement leaves out");
  pinFixtureWorld(WORLD);
  await as("world2_owner", async (q) => {
    await q("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('rabbit', 0, 'Rabbit', ARRAY['sable', 'coral'], '2026-08-01', 'sable', '[]'), ('otter', 1, 'Otter', ARRAY['rei'], '2026-08-01', 'rei', '[]')");
    await q("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01'), ('coral', 'coral', 206, '2026-08-01'), ('rei', 'rei', 205, '2026-08-01')");
    await q("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1::int, timestamptz '2026-01-01Z' + $1::int * interval '12 hours', timestamptz '2026-01-01Z' + ($1::int + 1) * interval '12 hours', 'closed')", [window]);
    for (const [i, m] of ALL.entries()) {
      const owner = m.slug.split("/")[0];
      await q("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES (gen_random_uuid(), $1, 'sited', $2, $3, 'Invented.', $4, $5::box, 'standing', $6, $7)",
        [m.slug, owner, owner === "rei" ? "hh:otter" : "hh:rabbit", JSON.stringify({ at: m.at, extent: m.ext }), box(m.at, m.ext), window, JSON.stringify({ by: owner, date: "2026-08-20", ...(m.says ? { parent_id: m.says } : {}) })]);
      await q("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $2, $3)", [m.slug, i, window]);
    }
  });
  await as("clearing_job", async (q) => { await q("BEGIN"); await sealSnapshot(q, { windowId: window, settlement: 90000 + window }); await q("COMMIT"); });
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [base, window]);
  // one quiet settlement, so the World's own fold is in the tree
  await settle();
  assert.deepEqual(stands(...ALL), ALL.map((m) => m.at));
});

const said = () => git(WORLD, "log", "-1", "--format=%B").split("\n").filter((l) => /^(Left-out|Back-in): /.test(l));
const rowOf = (m) => JSON.parse(readFileSync(fileAt("WORLD/settlement-publications.json"), "utf8")).published[m.slug] ?? null;

test("one mark it can't place stays as it was and is named; the rest is printed", { skip }, async () => {
  const file = readFileSync(fileAt(BOAT.path), "utf8"), row = rowOf(BOAT);
  const p = await settle({ gone: [LAMP], moved: [[BOAT, by(BOAT, 5000, 0)], [BENCH, by(BENCH, 1, 1)]] });
  assert.equal(p.status, "printed");
  assert.deepEqual(p.left_out.map((m) => [m.id, m.reason, m.locked_window]), [[BOAT.slug, "mark-outside-declared-parent", window]]);
  assert.match(p.left_out[0].detail, /^rei\/the-boat lands at/);
  assert.deepEqual(wrote(p), [[BENCH.slug, BENCH.path]]);
  assert.deepEqual(stands(BOAT, BENCH, LAMP), [BOAT.at, by(BENCH, 1, 1), null]);
  assert.equal(readFileSync(fileAt(BOAT.path), "utf8"), file);
  assert.deepEqual(rowOf(BOAT), row);
  assert.deepEqual(said(), ["Left-out: rei/the-boat"]);
  assert.equal(git(WORLD, "status", "--porcelain"), "", "nothing of the first attempt is left in the tree");
});

test("it is asked for again at every settlement, until one carries it", { skip }, async () => {
  const quiet = await settle();
  assert.deepEqual([quiet.status, quiet.left_out.map((m) => m.id), said()], ["quiet", [BOAT.slug], ["Left-out: rei/the-boat"]]);
  assert.equal(quiet.left_out[0].locked_window, window - 1, "the window its change was locked at, which its maker's receipt reads");
  await settle({ moved: [[PIER, by(PIER, 5000, 0)]] });   // nothing of the boat's changes: what it is in comes to where it was put
  assert.deepEqual([stands(BOAT), said()], [[by(BOAT, 5000, 0)], ["Back-in: rei/the-boat"]]);
  const after = await settle({ moved: [[BENCH, by(BENCH, 2, 2)]] });
  assert.deepEqual([after.left_out, after.back_in, said()], [undefined, undefined, []]);
});

test("several, each for itself", { skip }, async () => {
  const p = await settle({ moved: [[DESK, by(DESK, 5000, 0)], [ROPE, by(ROPE, 5000, 0)], [COT, by(COT, 1, 1)]] });
  assert.deepEqual(p.left_out.map((m) => m.id).sort(), [DESK.slug, ROPE.slug]);
  assert.deepEqual(stands(DESK, ROPE, COT), [DESK.at, ROPE.at, by(COT, 1, 1)]);
  const q = await settle({ moved: [[DESK, by(DESK, 1, 0)]] });
  assert.deepEqual([q.left_out.map((m) => m.id), said()], [[ROPE.slug], ["Left-out: sable/the-rope", "Back-in: rei/the-desk"]]);
  await settle({ gone: [ROPE] });
  assert.deepEqual([stands(ROPE), said()], [[null], ["Back-in: sable/the-rope"]], "one withdrawn meanwhile leaves, and is asked for no more");
});

test("many marks with one cause are left out together, and come back together", { skip }, async () => {
  const p = await settle({ moved: [...BEADS.map((m) => [m, by(m, 5000, 0)]), [BENCH, by(BENCH, 2, 3)]] });
  assert.deepEqual([p.left_out.map((m) => m.id).sort(), stands(BENCH)], [BEADS.map((m) => m.slug).sort(), [by(BENCH, 2, 3)]]);
  const q = await settle({ moved: BEADS.map((m) => [m, by(m, 1, 1)]) }); assert.deepEqual([q.left_out, q.back_in.length, stands(...BEADS)], [undefined, 12, BEADS.map((m) => by(m, 1, 1))]);
});

test("other reasons a mark can have", { skip }, async () => {
  const plaque = "WORLD/marks/sable/the-yard/the-plaque/mark.md";
  mkdirSync(dirname(fileAt(plaque)), { recursive: true });
  writeFileSync(fileAt(plaque), "---\nkind: predicate\nby: sable\ndate: 2026-08-20\nparent_id: sable/the-yard\n---\n\nInvented.\n");
  commit("a plaque, by hand");
  await as("world2_owner", async (q) => {
    const put = async (slug, kind, geometry, data = {}) => q("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES (gen_random_uuid(), $1, $2, $3, 'hh:otter', 'Invented.', $4, $5::box, 'standing', $6, $7)",
      [slug, kind, slug.split("/")[0], JSON.stringify(geometry), geometry.at ? box(geometry.at, geometry.extent) : null, window, JSON.stringify({ by: slug.split("/")[0], date: "2026-08-20", ...data })]);
    await put("nobody/the-kite", "sited", { at: { x: -700, y: 700 }, extent: { w: 4, h: 4 } });
    await put("coral/the-plaque", "predicate", {}, { parent_id: "sable/the-yard" });
    await put("rei/the-note", "predicate", {}, { parent_id: "sable/nowhere" });
    for (const [i, slug] of ["nobody/the-kite", "coral/the-plaque", "rei/the-note", "sable/the-ghost"].entries())
      await q("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $2, $3)", [slug, 100 + i, window + 1]);
  });
  const p = await settle({ moved: [[BENCH, by(BENCH, 6, 6)]] });
  assert.deepEqual(p.left_out.map((m) => [m.id, m.reason]).sort(), [["coral/the-plaque", "filing-held-by-another-id"], ["nobody/the-kite", "no-sealed-household"], ["rei/the-note", "filing-held-unfileable"], ["sable/the-ghost", "registry-unprintable"]]);
  assert.deepEqual([stands(BENCH), wrote(p)], [[by(BENCH, 6, 6)], [[BENCH.slug, BENCH.path]]]);
  assert.match(readFileSync(fileAt(plaque), "utf8"), /^by: sable$/m);
  await as("world2_owner", async (q) => {
    await q("UPDATE marks SET status = 'retired', retired_window = $1, retired_cause = 'settlement-withdraw' WHERE slug = ANY($2::text[])", [window, ["nobody/the-kite", "coral/the-plaque", "rei/the-note"]]);
    await q("UPDATE settlement_publications SET to_window = $1 WHERE ord >= 100", [window + 1]);
  });
  const q = await settle();
  assert.deepEqual([q.left_out, q.back_in.length], [undefined, 4], "one that is gone is asked for no more");
});

test("one cause may hold many marks; more than ten new causes stop the whole, and what already waited doesn't count", { skip }, async () => {
  const head = () => git(WORLD, "rev-parse", "HEAD"), row = (slug, i) => read("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $2, $3)", [slug, 200 + i, window + 1]);
  const many = Array.from({ length: 15 }, (_, i) => `nobody/kite-${i}`);
  await as("world2_owner", async (q) => { for (const [i, slug] of many.entries()) { const at = { x: -900 - 10 * i, y: 900 };
    await q("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES (gen_random_uuid(), $1, 'sited', 'nobody', 'hh:otter', 'Invented.', $2, $3::box, 'standing', $4, '{\"by\": \"nobody\", \"date\": \"2026-08-20\"}')", [slug, JSON.stringify({ at, extent: { w: 4, h: 4 } }), box(at, { w: 4, h: 4 }), window]); } });
  const p = await settle(); assert.deepEqual([p.left_out.length, p.left_out.every((m) => m.reason === "no-sealed-household")], [15, true], "one household that isn't on the register: one cause");
  for (let i = 0; i < 6; i++) await row(`sable/ghost-${i}`, i);
  const q = await settle(); assert.deepEqual([q.left_out.length, q.waits["nobody/kite-3"], q.waits["sable/ghost-0"]], [21, 2, 1]);
  for (let i = 6; i < 6 + MAX_CAUSES; i++) await row(`sable/ghost-${i}`, i);
  const r = await settle(); assert.deepEqual([r.left_out.length, r.waits["nobody/kite-3"], r.waits["sable/ghost-0"], r.waits["sable/ghost-9"]], [31, 3, 2, 1], "ten new ones beside seven that waited");
  for (let i = 30; i < 31 + MAX_CAUSES; i++) await row(`sable/ghost-${i}`, i);
  const before = head();
  await assert.rejects(settle({ moved: [[BENCH, by(BENCH, 8, 8)]] }), (e) => e.reason === "too-many-left-out" && !e.each && /would leave out 11 mark\(s\) for 11 different causes, more than 10/.test(e.detail) && /sable\/ghost-30 \(registry-unprintable: /.test(e.detail));
  assert.deepEqual([head(), git(WORLD, "status", "--porcelain")], [before, ""]);
  await as("world2_owner", async (q) => { await q("UPDATE settlement_publications SET to_window = $1 WHERE ord >= 200", [window + 1]); await q("UPDATE marks SET status = 'retired', retired_window = $1, retired_cause = 'settlement-withdraw' WHERE owner = 'nobody' AND status = 'standing'", [window]); });
  const t = await settle(); assert.deepEqual([t.left_out, t.waits, stands(BENCH)], [undefined, undefined, [by(BENCH, 8, 8)]]);
});

test("a register that names nobody stops the whole", { skip }, async () => {
  const was = await read("SELECT slug, residents FROM households");
  await as("world2_owner", async (q) => { await q("UPDATE households SET residents = '{}'"); });
  const pins = await read("SELECT * FROM household_pins"); await read("DELETE FROM household_pins");
  await assert.rejects(settle({ moved: [[BENCH, by(BENCH, 9, 9)]] }), (e) => e.reason === "sealed-register-unreadable" && !e.each);
  for (const h of was) await read("UPDATE households SET residents = $2 WHERE slug = $1", [h.slug, h.residents]);
  for (const p of pins) await read("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ($1, $2, $3, $4)", [p.handle, p.login, p.gh_id, p.pinned]);
  await settle(); assert.deepEqual(stands(BENCH), [by(BENCH, 9, 9)]);
});

test("an error that is no refusal stops the whole", { skip }, async () => {
  const head = git(WORLD, "rev-parse", "HEAD"), shape = (points) => read("UPDATE marks SET geometry = CASE WHEN $2::jsonb IS NULL THEN geometry - 'points' ELSE geometry || jsonb_build_object('points', $2::jsonb) END WHERE slug = $1", [BENCH.slug, points]);
  await shape("[null]");
  await assert.rejects(settle({ moved: [[BOAT, by(BOAT, 5001, 0)]] }), (e) => e instanceof TypeError && !e.each);
  assert.deepEqual([git(WORLD, "rev-parse", "HEAD"), git(WORLD, "status", "--porcelain")], [head, ""]);
  await shape(null); await settle();
  assert.deepEqual(stands(BOAT), [by(BOAT, 5001, 0)]);
});

test("the planner says which mark a refusal is about", () => {
  const path = "WORLD/marks/sable/the-yard/the-pot/mark.md";
  const pot = (rest = {}) => normalizeMark({ slug: "rei/the-pot", kind: "sited", by: "rei", household: "hh:otter", locked_window: 9, fileRec: { kind: "sited", by: "rei", date: "2026-08-20", at: { x: 1, y: 2 }, extent: { w: 1, h: 1 } }, body: "Invented.", at_frame: "world", ...rest });
  const refusal = (m, toFileFrame) => { try { planStoreWriteDown([m], { publishedPathOf: () => path, canonBytesAt: () => null, toFileFrame }); return null; } catch (e) { assert.ok(e instanceof FoldInputRefusal, String(e)); return [e.reason, e.mark]; } };
  const framer = (shift) => Object.assign(() => shift, { batch: () => {} });
  assert.equal(refusal(pot(), framer({ at: { x: 0, y: 0 } })), null);
  assert.deepEqual(refusal(pot({ at_frame: null }), framer({})), ["mark-frame-unnamed", "rei/the-pot"]);
  assert.deepEqual(refusal(pot(), framer({})), ["mark-frame-unresolved", "rei/the-pot"]);
  assert.deepEqual(refusal({ ...pot(), kind: null, fileRec: { ...pot().fileRec, kind: undefined } }, framer({})), ["mark-without-kind", "rei/the-pot"]);
  assert.deepEqual(refusal(pot(), null), ["mark-frame-unavailable", null], "no frame for any mark is the World's, and stops the whole");
});

test("what is wrong with the whole stops the whole", { skip }, async () => {
  const head = git(WORLD, "rev-parse", "HEAD");
  await assert.rejects(settle({ moved: [[BENCH, by(BENCH, 3, 3)]], byHand: () => writeFileSync(fileAt("WORLD/dirt.txt"), "x") }), (e) => e.reason === "dirty-world" && !e.each);
  assert.equal(git(WORLD, "rev-parse", "HEAD"), head);
  assert.ok(existsSync(fileAt("WORLD/dirt.txt")), "what was there before is not its to clear");
  git(WORLD, "clean", "-fdq", "--", "WORLD");
  await settle();
  assert.deepEqual(stands(BENCH), [by(BENCH, 3, 3)]);
});

test("numbers are written in plain digits", { skip }, async () => {
  const there = { x: STOOL.at.x - 0.000000000004, y: 20095 };
  await settle({ moved: [[STOOL, there], [BENCH, { x: 1e-7, y: -300 }]] });
  assert.deepEqual(stands(STOOL, BENCH), [there, { x: 1e-7, y: -300 }]);
  for (const n of [1e-7, -9.094947017729282e-13, 5e-324, 1.5e21, -1e300, 0.1, -3, 0]) assert.ok(Number(plain(n)) === n && /^-?[\d.]+$/.test(plain(n)), String(n));
  assert.equal(fmtVal({ x: 1, y: -2.5 }), "{ x: 1, y: -2.5 }", "every other number as before");
});

test("the receipt names each file written again, once, also where that took a second round", { skip }, async () => {
  const file = fileAt(TOOL.path), was = readFileSync(file, "utf8"), next = was.replace(/^at: /m, "at:");
  assert.notEqual(next, was); writeFileSync(file, next); commit("a place written by hand in another form");
  const at = stands(AWL, TOOL), p = await settle({ gone: [SHED] });
  assert.deepEqual([p.left_out, stands(SHED, AWL, TOOL)], [undefined, [null, ...at]]);
  assert.deepEqual([p.reframed.map((r) => [r.id, r.file]).sort(), p.summary.reframed], [[[AWL.slug, AWL.path], [TOOL.slug, TOOL.path]], 2]);
});

test("leftOutOf reads the printouts' own words, the newest first; framesToLeaveOut names only what this settlement changed (PURE)", () => {
  const log = ["settlement: S9 printout — 1 written\n\nBack-in: a/one\nWindow: 9\n", "\nsomebody's commit\n\nLeft-out: a/never\n", "\nsettlement: S8 printout — 0 written\n\nLeft-out: a/one\nLeft-out: b/two\nWindow: 8\n"].join("\0");
  assert.deepEqual(leftOutOf(log), ["b/two"]);
  assert.deepEqual(leftOutOf(""), []);
  const runs = [["a/one", "b/two"], ["a/one"], ["a/one", "b/two"], [], ["a/one"]].map((ids, i) => `settlement: S${9 - i} printout — x\n\n${ids.map((id) => `Left-out: ${id}`).join("\n")}\nWindow: 1\n`).join("\0");
  assert.deepEqual([...waitedOf(runs)], [["a/one", 3], ["b/two", 1]], "how many in a row, up to the newest");
  const r = [{ id: "k", frame_from: "a/gone", frame_to: "a/wide" }];
  assert.deepEqual(framesToLeaveOut(r, new Set(["a/gone", "a/wide"])), ["a/gone"]);
  assert.deepEqual(framesToLeaveOut(r, new Set(["a/wide"])), ["a/wide"]);
  assert.deepEqual(framesToLeaveOut(r, new Set(["a/other"])), []);
});

const LEFT = { id: "rei/the-boat", reason: "mark-outside-declared-parent", detail: "rei/the-boat lands outside", locked_window: 40 };
test("its maker's receipt says that the change waits", () => {
  const facts = { settled_window: 41, ...heldEvidenceOf({ printout: { ran: true, status: "printed", left_out: [LEFT] } }) };
  const read = (claim, canon) => receiptFrom({ id: claim.slug, canon, claims: [claim], published_at: canon ? { s: 3, sha: "a".repeat(40) } : null, ...facts });
  const claim = { slug: LEFT.id, status: "locked", window_id: 40 };
  for (const canon of [null, { id: LEFT.id }]) {
    const r = read(claim, canon);
    assert.deepEqual([r.status, r.cause], ["locked", "left-out"]);
    assert.match(r.says, /^locked at candle 40 and kept for a later settlement: this one could not place it/);
  }
  assert.equal(read({ ...claim, window_id: 39 }, { id: LEFT.id }).status, "published");
  assert.equal(read({ ...claim, slug: "rei/the-desk" }, { id: "rei/the-desk" }).status, "published");
  assert.equal(heldEvidenceOf({ printout: { ran: true, status: "refused", left_out: [LEFT] } }), null);
});

test("the keepers are told", async () => {
  const receipt = { status: "published", at: "2026-01-01", settlement: 5, printout: { ran: true, status: "printed", left_out: [LEFT] } };
  const body = bodyFor("left-out", receipt, {});
  assert.match(body, /PUBLISHED and left out 1 mark/);
  assert.match(body.split("\n").slice(0, 4).join("\n"), /- `rei\/the-boat` has waited since this settlement/, "in its first lines");
  assert.match(bodyFor("left-out", { ...receipt, printout: { ...receipt.printout, waits: { [LEFT.id]: 4 } } }, {}), /- `rei\/the-boat` has waited for 4 settlements in a row/);
  assert.match(body, /- `rei\/the-boat` — mark-outside-declared-parent: rei\/the-boat lands outside/);
  const pairs = [["rei/the-note", "write-down"], ["rei/the-crate", "seal"]].map(([thing, source]) => ({ ground: "sable/the-yard", thing, word: "welcomed", absent: [{ id: thing, source, held: "parent-unresolved" }] }));
  const welcomes = (ps) => ({ ...receipt, printout: { ran: true, status: "printed", welcomes_left_out: { read_from: { settlement: 5, id: 7, digest: "abcdef0123456789" }, pairs: ps } } });
  const told = bodyFor("left-out", welcomes(pairs), {}), head = told.slice(0, told.indexOf("```json"));
  assert.match(head, /left out 1 welcome\(s\) of a mark that is not on the map/);
  assert.match(head, /read from S5 \(snapshot 7, abcdef012345\)[\s\S]*- `rei\/the-note` on `sable\/the-yard` \("welcomed"\) — `rei\/the-note` is not on the map: parent-unresolved/);
  assert.doesNotMatch(head, /the-crate/, "what the settlement itself took away is told elsewhere");
  assert.equal((await escalate({ klass: "left-out", receipt: welcomes([pairs[0]]), token: null, repo: "x/y", log: () => {} })).reason, "no-credential", "a welcome alone is reason enough");
  assert.equal((await escalate({ klass: "left-out", receipt: welcomes([pairs[1]]), token: null, repo: "x/y", log: () => {} })).reason, "not-a-left-out");
  const none = await escalate({ klass: "left-out", receipt: { ...receipt, printout: { ran: true, status: "printed" } }, token: null, repo: "x/y", log: () => {} });
  assert.deepEqual([none.filed, none.reason], [false, "not-a-left-out"]);
});

test("the crossing carries it", { skip: !SH_OK && "no POSIX sh" }, () => {
  const b = bottle({ suiteRed: false });
  const run = cross(b, { PRINTOUT_LEFT_OUT: JSON.stringify([LEFT]) });
  assert.equal(run.res.status, 0, run.res.stderr);
  assert.deepEqual([run.receipt.status, run.receipt.printout.left_out, run.receipt.record.status], ["published", [LEFT], "recorded"]);
  assert.match(run.escalations ?? "", /FILED left-out/);
  const pair = { ground: "sable/the-yard", thing: "rei/the-note", word: "welcomed", absent: [{ id: "rei/the-note", source: "write-down", held: "parent-unresolved" }] };
  const w = cross(bottle({ suiteRed: false }), { PRINTOUT_WELCOMES: JSON.stringify([pair]) });
  assert.deepEqual([w.receipt.status, w.receipt.printout.welcomes_left_out.pairs, w.receipt.printout.welcomes_left_out.read_from.settlement], ["published", [pair], w.receipt.settlement], "a welcome of a mark that isn't on the map: the pair, why, and the seal it was read from");
  assert.match(w.escalations ?? "", /FILED left-out/, "and the keepers are told, at every settlement in which it waits");
  assert.match(w.res.stderr, /WELCOME LEFT OUT — rei\/the-note on sable\/the-yard \(S\d+\): rei\/the-note is not on the map, write-down parent-unresolved/);
  const plainRun = cross(bottle({ suiteRed: false }));
  assert.deepEqual([plainRun.receipt.printout.left_out, plainRun.receipt.printout.welcomes_left_out, plainRun.escalations], [undefined, undefined, null]);
});
