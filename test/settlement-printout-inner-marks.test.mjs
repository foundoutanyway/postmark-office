// settlement-printout-inner-marks.test.mjs — A MARK FILED INSIDE ANOTHER MARK'S FOLDER PRINTS WHERE IT STANDS (POS-2044).
// suite-file-timeout: 600000
//
// A mark's folder is its historical filing and never moves (WORLD/filing-freeze.json); the numbers in its file are written from the centre
// of the nearest placed mark above it, as the World's loader reads them (marks-fold.mjs § frameMarks). So the printout must write them from
// the mark that will be there once it has printed, and from the World's own centre when there is none.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/world-pins-env.mjs --test test/settlement-printout-inner-marks.test.mjs
//
// THE RIG: a small World with the real engine, a real store, the real seal (world-snapshot-seal.mjs) and the real printout, one
// settlement after another. Every place is read back from the World's own fold, never from the file's numbers. Every name is invented.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
import { renderRecord } from "../world2/tools/mark-render.mjs";
import { sealSnapshot } from "../world2/tools/world-snapshot-seal.mjs";
import { keepPlacesAcrossFrames, printSettlement, recordPrintout } from "../world2/tools/settlement-printout.mjs";
import { normalizeMark, planStoreWriteDown } from "../src/store-writedown.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const store = await startStore({ db: "printout_inner_marks" });
after(() => store.stop());
const skip = store.skip ?? (existsSync(join(PINNED, "tools", "marks-fold.mjs")) ? false : "no World clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const as = async (role, fn) => { const c = await store.connect(role); try { return await fn((t, a) => c.query(t, a)); } finally { await c.end(); } };
const read = (sql, args = []) => as("world2_owner", async (q) => (await q(sql, args)).rows);
const WIDE = new Set(["sable/the-centre", "sable/the-shop", "sable/the-quay", "sable/the-hall", "sable/the-yard", "sable/the-shed", "sable/the-pier", "sable/the-dock", "sable/the-meadow", "sable/the-lodge", "sable/the-annex"]);
const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;

/** A World of its own: the pinned one's engine and files, its root mark, and no other mark. */
const WORLD = join(tempDir("inner-marks-"), "world");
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
const YARD = mark("sable/the-yard", { x: 2000, y: 6000 }), SHED = inside(YARD, "sable/the-shed", { x: 2020, y: 6030 }), TOOL = inside(SHED, "sable/the-tool", { x: 2021, y: 6033 });
const PIER = mark("sable/the-pier", { x: -8000, y: 4000 }), BOAT = inside(PIER, "rei/the-boat", { x: -7990, y: 4010 });
const DOCK = mark("sable/the-dock", { x: -12000, y: 2000 }), ROPE = { ...inside(DOCK, "sable/the-rope", { x: -11995, y: 2005 }), says: "sable/the-dock" };   // its row names its parent too
// three deep: the lodge and the annex, on the meadow's edge, reach beyond it, and each has a mark inside
const MEADOW = mark("sable/the-meadow", { x: 20000, y: 20000 }), LODGE = inside(MEADOW, "sable/the-lodge", { x: 20095, y: 20000 }), ANNEX = inside(MEADOW, "sable/the-annex", { x: 20000, y: 20095 });
const COT = inside(LODGE, "sable/the-cot", { x: 20090, y: 20000 }), STOOL = inside(ANNEX, "rei/the-stool", { x: 20000, y: 20090 });
// near the World's centre, where a place measured from the mark around it often has no exact number (POS-2212)
const CENTRE = mark("sable/the-centre", { x: -54, y: -79.5 }), SHOP = inside(CENTRE, "sable/the-shop", { x: 11, y: 7 }), STALL = inside(CENTRE, "rei/the-stall", { x: 21, y: 9 });
const PEG = inside(SHOP, "sable/the-peg", { x: 13, y: 9 }), NAIL = inside(SHOP, "rei/the-nail", { x: 11, y: 7 });
const BENCH = mark("rei/the-bench", { x: 300, y: 300 });
const ALL = [QUAY, LAMP, HALL, DESK, YARD, SHED, TOOL, PIER, BOAT, DOCK, ROPE, MEADOW, LODGE, COT, ANNEX, STOOL, BENCH, CENTRE, SHOP, STALL, PEG, NAIL];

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
    for (const [m, at] of moved) await q("UPDATE marks SET geometry = $2, bbox = $3::box, locked_window = $4 WHERE slug = $1", [m.slug, JSON.stringify({ at, extent: m.ext }), box(at, m.ext), window]);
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
  let base = commit("a small World");
  pinFixtureWorld(WORLD);
  await as("world2_owner", async (q) => {
    await q("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('rabbit', 0, 'Rabbit', ARRAY['sable'], '2026-08-01', 'sable', '[]'), ('otter', 1, 'Otter', ARRAY['rei'], '2026-08-01', 'rei', '[]')");
    await q("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01'), ('rei', 'rei', 205, '2026-08-01')");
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

test("THE FOLDER'S MARK HAS LEFT: the mark inside stays where it stands, and can be changed at any settlement after; it keeps its folder, and everything else is printed", { skip }, async () => {
  await settle({ gone: [QUAY] });
  assert.deepEqual(stands(QUAY, LAMP), [null, LAMP.at]);
  const p = await settle({ moved: [[LAMP, by(LAMP, 3, 2)], [BENCH, by(BENCH, 1, 1)]] });
  assert.deepEqual(wrote(p), [[BENCH.slug, BENCH.path], [LAMP.slug, LAMP.path]].sort());
  assert.deepEqual(stands(LAMP, BENCH), [by(LAMP, 3, 2), by(BENCH, 1, 1)]);
  await settle({ moved: [[LAMP, by(LAMP, 5, 0)]] });
  assert.deepEqual(stands(LAMP), [by(LAMP, 5, 0)]);
});

test("BOTH IN ONE SETTLEMENT: the folder's mark leaves as the one inside is changed; the numbers are written from what will be there, and only that says where it may stand", { skip }, async () => {
  const p = await settle({ gone: [HALL], moved: [[DESK, by(DESK, -2, 600)]] });
  assert.deepEqual(wrote(p), [[DESK.slug, DESK.path]]);
  assert.deepEqual(stands(HALL, DESK), [null, by(DESK, -2, 600)]);
});

test("A ROW THAT NAMES ITS PARENT IS READ THE SAME: only the folders say what a file's numbers are from", { skip }, async () => {
  await settle({ gone: [DOCK], moved: [[ROPE, by(ROPE, 1, 1)]] });
  assert.deepEqual(stands(DOCK, ROPE), [null, by(ROPE, 1, 1)]);
});

test("THE MARK IT IS IN LEAVES, AND THE ONE AROUND THAT STAYS: a place its maker gave it inside the first is not measured against the second, which nobody named", { skip }, async () => {
  const there = by(COT, 60, 10);   // in the lodge, beyond the meadow
  await settle({ gone: [LODGE], moved: [[COT, there]] });
  assert.deepEqual(stands(MEADOW, LODGE, COT), [MEADOW.at, null, there]);
});

test("THE MARK IT IS IN MOVES in the same settlement, and the place is inside it where it stands now: that mark is the one asked, not the one around it", { skip }, async () => {
  const there = by(STOOL, 140, 60);   // in the annex as it stands after the move; beyond the meadow
  await settle({ moved: [[ANNEX, by(ANNEX, 50, 0)], [STOOL, there]] });
  assert.deepEqual(stands(MEADOW, ANNEX, STOOL), [MEADOW.at, by(ANNEX, 50, 0), there]);
});

test("ONE OF TWO FOLDERS: the nearest mark above that still stands is the one its numbers are from, whether the one between left before or leaves now", { skip }, async () => {
  await settle({ gone: [SHED], moved: [[TOOL, by(TOOL, 1, 0)]] });
  assert.deepEqual(stands(YARD, SHED, TOOL), [YARD.at, null, by(TOOL, 1, 0)]);
  await settle({ moved: [[TOOL, by(TOOL, 0, 9)], [YARD, by(YARD, 10, 0)]] });
  assert.deepEqual(stands(YARD, TOOL), [by(YARD, 10, 0), by(TOOL, 0, 9)], "and from where that one stands after this same settlement");
});

/** Where the printed World has `m`, against where it was put: the largest difference, in metres. */
const beside = (m, at) => { const is = stands(m)[0]; return Math.max(Math.abs(is.x - at.x), Math.abs(is.y - at.y)); };
test("A PLACE WITH DECIMALS PRINTS, inside a mark near the World's centre too, and so do new words after it (POS-2212)", { skip }, async () => {
  const there = { x: 12.3, y: 7.7 };
  await settle({ moved: [[SHOP, there]] });
  assert.ok(beside(SHOP, there) < 1e-12);
  await as("world2_owner", (q) => q("UPDATE marks SET body = 'Invented again.', locked_window = $2 WHERE slug = $1", [SHOP.slug, window]));
  assert.deepEqual(wrote(await settle()), [[SHOP.slug, SHOP.path]]);
  assert.ok(beside(SHOP, there) < 1e-12);
  await settle({ moved: [[CENTRE, { x: -61.33, y: -70.1 }], [SHOP, { x: 0.1, y: 3.3 }]] });
  assert.ok(beside(SHOP, { x: 0.1, y: 3.3 }) < 1e-12, "and when the mark around it moves too");
  // the step by itself: a file decided here whose numbers are from another frame is written from this one, once, and then it is right
  const keep = { ...await import(pathToFileURL(fileAt("tools/marks-fold.mjs")).href), ...await import(pathToFileURL(fileAt("tools/reparent-keep-world.mjs")).href) };
  const marksDir = fileAt("WORLD/marks"), before = keep.snapshotWorld(marksDir), file = fileAt(SHOP.path), was = readFileSync(file, "utf8");
  writeFileSync(file, was.replace(/^at: .*$/m, "at: { x: 1, y: 1 }"));
  const step = () => keepPlacesAcrossFrames(keep, marksDir, before, { intended: new Map([[SHOP.slug, { at: { x: 0.1, y: 3.3 }, points: null }]]), decided: new Set([file]) });
  assert.deepEqual([step().map((k) => k.id), readFileSync(file, "utf8") === was, step()], [[SHOP.slug], true, []]);
});

test("A MARK ON THE LINE OF THE MARK AROUND IT, or on its centre, prints there where that one has no exact number itself (POS-2212)", { skip }, async () => {
  const near = (m, at, what) => assert.ok(beside(m, at) < 1e-6, `${what}: ${JSON.stringify(stands(m)[0])} is not at ${JSON.stringify(at)}`);
  await settle({ moved: [[CENTRE, { x: -54, y: -79.5 }], [SHOP, { x: 12.3, y: 7.7 }], [PEG, { x: 12.3, y: 9.7 }], [NAIL, { x: 12.3, y: 7.7 }]] });
  near(PEG, { x: 12.3, y: 9.7 }, "on its line"); near(NAIL, { x: 12.3, y: 7.7 }, "on its centre");
  assert.doesNotMatch(readFileSync(fileAt(PEG.path), "utf8") + readFileSync(fileAt(NAIL.path), "utf8"), /^at: .*\de/m, "no number a file can't say");
  // the neighbour's stays there when the shop moves onto its line, and when it leaves it
  for (const to of [{ x: 12.3, y: -3.1 }, { x: 0.1, y: 7.7 }, { x: 12.3, y: 7.7 }]) { await settle({ moved: [[SHOP, to]] }); near(NAIL, { x: 12.3, y: 7.7 }, "the neighbour's"); near(PEG, { x: 12.3, y: 9.7 }, "and the other"); }
  // every one of them on a line of its shop, over many places
  for (let i = 0; i < 40; i++) {
    const at = { x: Number((Math.sin(i) * 40 - 54).toFixed(1 + i % 3)), y: Number((Math.cos(i * 1.7) * 40 - 79.5).toFixed(1 + i % 2)) };
    await settle({ moved: [[SHOP, at], [PEG, { x: at.x, y: Number((at.y + i % 7).toFixed(2)) }], [NAIL, i % 2 ? at : { x: Number((at.x - 1.1).toFixed(2)), y: at.y }]] });
    near(PEG, { x: at.x, y: Number((at.y + i % 7).toFixed(2)) }, i); near(NAIL, i % 2 ? at : { x: Number((at.x - 1.1).toFixed(2)), y: at.y }, i);
  }
});

test("HUNDREDS OF PLACES WITH DECIMALS, in marks near the centre and far out, each alone or as its frame moves: every one prints where it was put (POS-2212)", { skip, timeout: 600000 }, async () => {
  let seed = 2212; const r = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 * n; }, dec = (v, d) => Number(v.toFixed(d));
  const inner = [[SHOP, CENTRE], [LAMP, QUAY], [DESK, HALL], [BOAT, PIER], [ROPE, DOCK]].filter(([m]) => stands(m)[0]);
  const held = new Set(inner.map(([, f]) => f).filter((f) => stands(f)[0]));
  let places = 0, rounded = 0, worst = 0;
  for (let i = 0; i < 150; i++) {
    const moved = [];
    for (const f of held) if (i % 2) moved.push([f, { x: dec(r(600) - 300, 1 + i % 3), y: dec(r(600) - 300, 2) }]); else if (i % 6 === 2) moved.push([f, { x: dec(r(90000) - 45000, 2), y: dec(r(90000) - 45000, 1) }]);
    const now = new Map([...held].map((f) => [f, moved.find(([m]) => m === f)?.[1] ?? stands(f)[0]]));
    for (const [m, f] of inner) { const c = now.get(f) ?? { x: 0, y: 0 }; moved.push([m, { x: dec(c.x + r(150) - 75, 1 + i % 3), y: dec(c.y + r(150) - 75, 1 + i % 2) }]); }
    await settle({ moved });
    for (const [m, at] of moved) { const d = beside(m, at); places++; if (d) rounded++; worst = Math.max(worst, d); }
  }
  assert.ok(places > 500 && rounded > 20, `${places} places, ${rounded} without an exact number`);
  assert.ok(worst < 1e-10, `the largest difference is ${worst} m`);
});

test("A NEIGHBOUR'S MARK STAYS when the mark around it moves far, also where its place has no exact number any more (POS-2212)", { skip, timeout: 600000 }, async () => {
  let worst = 0, inexact = 0;
  for (let i = 0; i < 40; i++) {
    const to = { x: Number((Math.sin(i * 7.3) * 60000).toFixed(1 + i % 3)), y: Number((Math.cos(i * 3.1) * 60000).toFixed(1 + i % 2)) };
    await settle({ moved: [[CENTRE, { x: -54, y: -79.5 }], [STALL, { x: Number((i * 0.37 - 7).toFixed(2)), y: Number((i * 0.9 - 21).toFixed(1)) }]] });
    const stays = stands(STALL)[0];
    await settle({ moved: [[CENTRE, to]] });
    assert.deepEqual(stands(CENTRE), [to]);
    const d = beside(STALL, stays); worst = Math.max(worst, d); if (d) inexact++;
  }
  assert.ok(inexact > 3, `${inexact} of 40 had no exact number`); assert.ok(worst < 1e-9, `the largest difference is ${worst} m`);
  // a number that is really off is a fault, and refused by name
  const keep = { ...await import(pathToFileURL(fileAt("tools/marks-fold.mjs")).href), ...await import(pathToFileURL(fileAt("tools/reparent-keep-world.mjs")).href) };
  const far = { ...keep, loadMarks: (dir) => keep.loadMarks(dir).map((m) => (m.id === STALL.slug ? Object.assign(m, { _origin: { x: 1e12, y: 1e12 } }) : m)) };
  const before = keep.snapshotWorld(fileAt("WORLD/marks")); before.get(STALL.slug).at = { x: 0.1, y: 0.2 };
  assert.throws(() => keepPlacesAcrossFrames(far, fileAt("WORLD/marks"), before), (e) => e.name === "ReframeRefusal" && /cannot keep their place/.test(e.message) && e.refused[0].id === STALL.slug);
});

test("WHAT IS THERE IS READ FROM THE WORLD'S FILES: a mark put above it by hand, that no fold has placed yet, is what its numbers are from", { skip }, async () => {
  await settle({ gone: [PIER] });
  await settle({ moved: [[BOAT, by(BOAT, 4, 4)]], byHand: () => {
    mkdirSync(dirname(fileAt(PIER.path)), { recursive: true });
    writeFileSync(fileAt(PIER.path), "---\nkind: sited\nby: someone\ndate: 2026-08-20\nat: { x: -8100, y: 4100 }\nextent: { w: 4, h: 4 }\n---\n\nBy hand.\n");
    commit("by hand");
  } });
  assert.deepEqual(stands(BOAT), [by(BOAT, 4, 4)]);
});

test("WHAT THE WRITER TELLS THE FRAMER: where each mark it writes will stand; that one has no place; and nothing about a file whose numbers are its folder's", () => {
  let told = null;
  const row = (id, rest) => normalizeMark({ slug: id, kind: "thing", by: id.split("/")[0], household: "hh:otter", locked_window: 9, ...rest });
  const record = (id, at) => ({ fileRec: { kind: "thing", by: id.split("/")[0], date: "2026-12-28", ...(at ? { at, extent: { w: 1, h: 1 } } : { held_by: "sable" }) }, body: "Invented.", at_frame: at ? "world" : null });
  const bytes = (at) => ({ at_frame: "file", bytes: `---\nkind: thing\nby: the-town\n${at ? "at: { x: 40.5, y: -7 }\nextent: { w: 1, h: 1 }\n" : "held_by: sable\n"}---\n\nInvented.\n` });
  const filed = { "the-town/in-a-folder": "WORLD/marks/the-town/the-square/in-a-folder/mark.md" };
  planStoreWriteDown([row("rei/set-down", record("rei/set-down", { x: 3, y: 4 })), row("rei/taken", record("rei/taken")), row("the-town/bell", bytes(true)), row("the-town/taken", bytes(false)), row("the-town/in-a-folder", bytes(true))],
    { publishedPathOf: (id) => filed[id] ?? null, canonBytesAt: () => null, toFileFrame: Object.assign(() => ({}), { batch: (r) => { told = r; } }), tree: { files: new Map(), leaving: new Set() } });
  assert.deepEqual(told.map((r) => [r.id, r.at]), [["rei/set-down", { x: 3, y: 4 }], ["rei/taken", null], ["the-town/bell", { x: 40.5, y: -7 }], ["the-town/taken", null]]);
});
