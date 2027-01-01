// settlement-printout-set-down.test.mjs — A THING SET DOWN PRINTS WHERE IT WAS SET DOWN (POS-2044).
// suite-file-timeout: 600000
//
// A mark's folder is its historical filing and never moves (WORLD/filing-freeze.json): it carries no claim. A thing filed inside a house's
// folder is still a thing, and a resident may carry it out and set it down anywhere. The printout then keeps its file where it is and
// writes the numbers that place it where it was set down. The rule that an AMENDMENT keeps a mark inside the mark its folder names
// (src/mark-declared-parent.mjs, postmark#3020) is about an author's word, and is asked of amendments as before.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/world-pins-env.mjs --test test/settlement-printout-set-down.test.mjs
//
// THE RIG: a small World with the real engine, a real store, and each settlement as the server runs it: the real `clearing-job.mjs` (which
// reads the hold acts and writes where each thing is), the real `settlement-seal.mjs` and the real printout, then the World's own checker
// (`mark-lint.mjs`) and its harm gate. Every place is read back from the World's own fold. Every name is invented.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
import { renderRecord } from "../world2/tools/mark-render.mjs";
import { containmentParentOf, rankCandidates, recordOf, worldRootOf } from "../world2/tools/standing.mjs";
import { marksFromRows } from "../src/world2-fold.mjs";
import { placedCentreOfRow } from "../src/held.mjs";
import { printSettlement, recordPrintout } from "../world2/tools/settlement-printout.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = (name) => join(ROOT, "world2", "tools", name);
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const store = await startStore({ db: "printout_set_down" });
after(() => store.stop());
const skip = store.skip ?? (existsSync(join(PINNED, "tools", "marks-fold.mjs")) ? false : "no World clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const as = async (role, fn) => { const c = await store.connect(role); try { return await fn((t, a) => c.query(t, a)); } finally { await c.end(); } };
const read = (sql, args = []) => as("world2_owner", async (q) => (await q(sql, args)).rows);
const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;
const TOWN = "t".repeat(40);

/** A World of its own: the pinned one's engine and files, its root mark, the marks that declare its classes, and no other. */
const WORLD = join(tempDir("set-down-"), "world");
if (!skip) {
  cpSync(join(PINNED, "tools"), join(WORLD, "tools"), { recursive: true });
  for (const f of readdirSync(join(PINNED, "WORLD"), { withFileTypes: true })) if (f.name !== "marks") cpSync(join(PINNED, "WORLD", f.name), join(WORLD, "WORLD", f.name), { recursive: true });
  mkdirSync(join(WORLD, "WORLD", "marks", "let-there-be-light"), { recursive: true });
  // the root, and the works that declare the World's classes: a thing is a thing to the checker because they say so
  for (const f of ["mark.md", "the-town-centre/mark.md", "the-town-centre/the-keeping-works"]) cpSync(join(PINNED, "WORLD", "marks", "let-there-be-light", f), join(WORLD, "WORLD", "marks", "let-there-be-light", f), { recursive: true });
  writeFileSync(join(WORLD, "WORLD", "filing-freeze.json"), `${JSON.stringify({ frozen_at: "2026-08-25", count: 0, marks: {} })}\n`);
  writeFileSync(join(WORLD, "WORLD", "world-state.json"), `${JSON.stringify({ marks: [] })}\n`);
  execFileSync("git", ["init", "-q", "-b", "main", WORLD]);
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.invalid"], ["core.autocrlf", "false"]]) git(WORLD, "config", k, v);
}
const fileAt = (path) => join(WORLD, path);

const mark = (slug, kind, at, extent, inside = null) => ({ slug, kind, at, extent, inside, by: slug.split("/")[0],
  path: `${inside ? dirname(inside.path) : `WORLD/marks/${slug.split("/")[0]}`}/${slug.split("/")[1]}/mark.md` });
const HOUSE = mark("rei/the-house", "sited", { x: 1088, y: -794.5 }, { w: 12, h: 12 }), LANTERN = mark("rei/the-lantern", "thing", { x: 1089, y: -793 }, { w: 0.5, h: 0.5 }, HOUSE);
const SHOP = mark("sable/the-shop", "sited", { x: 578, y: -1504.5 }, { w: 6.5, h: 4.5 }), BEETLE = mark("sable/the-beetle", "thing", { x: 578, y: -1504.5 }, { w: 0.2, h: 0.1 }, SHOP);
const PORCH = mark("moth/the-porch", "sited", { x: 1128, y: -794.5 }, { w: 10, h: 10 });
const CHEST = mark("rei/the-chest", "thing", { x: 1085, y: -797 }, { w: 1, h: 1 }, HOUSE), LETTER = mark("rei/the-letter", "thing", { x: 1085, y: -797 }, { w: 0.1, h: 0.1 }, CHEST);
const TABLE = mark("moth/the-table", "thing", { x: 1500, y: -300 }, { w: 2, h: 1 }), BOAT = mark("moth/the-boat", "thing", { x: 1500.5, y: -300 }, { w: 0.2, h: 0.1 }, TABLE);
const BELL = mark("rei/the-bell", "thing", { x: 1091, y: -797 }, { w: 0.3, h: 0.3 }, HOUSE);
const BARN = mark("sable/the-barn", "sited", { x: 2500, y: 500 }, { w: 20, h: 20 }), FORK = mark("sable/the-fork", "thing", { x: 2503, y: 498 }, { w: 1, h: 0.2 }, BARN);
const YARD = mark("sable/the-yard", "sited", { x: 2600, y: 900 }, { w: 60, h: 60 }), SHED = mark("sable/the-shed", "sited", { x: 2610, y: 905 }, { w: 6, h: 6 }, YARD), PAIL = mark("sable/the-pail", "thing", { x: 2611, y: 904 }, { w: 0.3, h: 0.3 }, SHED);
const HUT = mark("sable/the-hut", "sited", { x: 2800, y: 300 }, { w: 8, h: 8 }), CUP = mark("sable/the-cup", "thing", { x: 2801, y: 301 }, { w: 0.1, h: 0.1 }, HUT);
// POS-2044: another household's mark filed in a house that moves, and a thing of the town's own filed in a resident's orchard. The town's
// own outranks the orchard, so the World's loader reads its numbers from the World's centre (`onRoot`), not from the orchard it's filed in.
const LOFT = mark("moth/the-loft", "sited", { x: 3300.3, y: -1200.7 }, { w: 30, h: 30 }), CRATE = mark("rei/the-crate", "sited", { x: 3303.6, y: -1198.9 }, { w: 2, h: 2 }, LOFT);
const ORCHARD = mark("sable/the-orchard", "sited", { x: -900.4, y: 2100.6 }, { w: 40, h: 40 });
const BUCKET = { ...mark("the-town/the-bucket", "thing", { x: -897.2, y: 2103.9 }, { w: 0.5, h: 0.5 }, ORCHARD), onRoot: true };
// TWO DEEP UNDER A MARK THAT LEAVES (POS-2044, the reviews of #1780): rei's kiln is filed in sable's quarry, and rei's anvil and tongs in
// the kiln. When the quarry leaves the World, the kiln is framed from the World's centre and its numbers are written again; the anvil and
// the tongs are measured from the kiln, so they are placed only against where the kiln finally stands.
const QUARRY = mark("sable/the-quarry", "sited", { x: -2400.35, y: -3100.65 }, { w: 80, h: 80 }), KILN = mark("rei/the-kiln", "sited", { x: -2391.15, y: -3093.45 }, { w: 6, h: 6 }, QUARRY);
const ANVIL = mark("rei/the-anvil", "thing", { x: -2392.85, y: -3092.05 }, { w: 0.6, h: 0.4 }, KILN), TONGS = mark("rei/the-tongs", "thing", { x: -2389.6, y: -3094.7 }, { w: 0.5, h: 0.1 }, KILN);
const ALL = [HOUSE, LANTERN, BELL, CHEST, LETTER, SHOP, BEETLE, PORCH, TABLE, BOAT, BARN, FORK, YARD, SHED, PAIL, HUT, CUP, LOFT, CRATE, ORCHARD, BUCKET, QUARRY, KILN, ANVIL, TONGS];
const HOUSES = { rei: "otter", sable: "rabbit", moth: "heron" };
/** A maker's household as the store spells it: the town's is its own. */
const hhOf = (by) => (by === "the-town" ? "solo:the-town" : `hh:${HOUSES[by]}`);
/** The centre a mark's file numbers are measured from, as the World's loader reads it. */
const originOf = (m) => (m.onRoot ? { x: 0, y: 0 } : m.inside?.at ?? null);

let open = 800, act = 100;
/** One hold act on the record, as the hold door writes it. */
const hold = (actor, action, m, place = null) => read(
  `INSERT INTO acts (id, at, crossing, actor, action, object, at_dx, at_dy, class, payload) OVERRIDING SYSTEM VALUE VALUES ($1, now(), $2, $3, $4, $5, $6, $7, 'holding', $8)`,
  [++act, open + 0.1, actor, action, m.slug, place?.x ?? null, place?.y ?? null, JSON.stringify({ thing: m.slug, holder: action === "drop" ? null : actor, policy: action === "drop" ? "detach" : "cascade", made_by: m.by })]);
const take = (m, actor = "moth") => hold(actor, "take", m), drop = (m, place, actor = "moth") => hold(actor, "drop", m, place);
/** Its maker takes it out of the World, at the next settlement. */
const withdraw = (m) => { left.add(m.slug); return read("INSERT INTO acts (id, at, crossing, actor, action, object, class) OVERRIDING SYSTEM VALUE VALUES ($1, now(), $2, $3, 'withdraw', $4, 'mark')", [++act, open + 0.1, m.by, m.slug]); };
const left = new Set();
/** Its maker's amendment, put forward: `body` new words, `at` the place it says. */
async function amend(m, { body = "Said again.", at }) {
  const [row] = await read("SELECT id::text, data, geometry FROM marks WHERE slug = $1", [m.slug]);
  const { _fileAt, _origin, _placed, _held_through, _carried_by, held_by, ...data } = row.data;   // the door writes none of the clearing's own words
  await read(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
    VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7::box, 1, $8, $9, $10)`, [open, m.kind, m.by, hhOf(m.by), body, JSON.stringify({ at, extent: m.extent }), box(at, m.extent), JSON.stringify({ ...data, _act_id: String(++act) }), m.slug, row.id]);
}
const env = () => ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, WORLD_PINS_DIR: process.env.WORLD_PINS_DIR, WORLD2_CLEARING_URL: store.url("clearing_job") });
const run = (file, ...args) => { const r = spawnSync(process.execPath, [file, ...args], { cwd: ROOT, encoding: "utf8", env: env() }); return { code: r.status, out: `${r.stdout}\n${r.stderr}` }; };
/** The clearing of the open window: the real job. */
async function clear() {
  const r = run(TOOL("clearing-job.mjs"), "--window", String(open), "--world-repo", WORLD);
  assert.equal(r.code, 0, r.out);
  open += 1;
  return r.out;
}
const STAKES = () => ALL.filter((m) => !left.has(m.slug)).map((m) => ({ mark: m.slug, holder: "rei", n: 1 }));
/** One settlement, whole: clearing, seal, printout, its record; and what the World's own checker and harm gate say of it. */
async function settle() {
  await clear();
  const window = open - 1, base = git(WORLD, "rev-parse", "HEAD");
  const sealed = run(TOOL("settlement-seal.mjs"), "--through", String(window), "--world-repo", WORLD);
  assert.equal(sealed.code, 0, sealed.out);
  const p = await as("clearing_job", (q) => printSettlement(q, { world: WORLD, window, stakes: STAKES() }));
  assert.ok(["printed", "quiet"].includes(p.status), JSON.stringify(p));
  await as("clearing_job", (q) => recordPrintout(q, { window, commit: p.commit }));
  const acts = join(WORLD, ".git", "acts.json"), ids = (xs) => (xs ?? []).map((x) => ({ id: x.id ?? x.slug }));
  writeFileSync(acts, JSON.stringify({ published: ids(p.written), unpublished: ids(p.removed), withdrawn: [], reframed: ids(p.reframed) }));
  const harm = spawnSync(process.execPath, [join(WORLD, "tools", "harm-gate.mjs"), "--repo", WORLD, "--sweep", acts, "--base", base, "--stakes", join(WORLD, ".git", "printout-stakes.json"), "--json"], { cwd: WORLD, encoding: "utf8" });
  return { ...p, wrote: p.written.map((w) => [w.id, w.path]), harm: JSON.parse(harm.stdout), refused: checker() };
}
/** What the World's own checker refuses in the tree as it stands. The small World lacks the documents its class marks render, so it starts with some. */
const checker = () => JSON.parse(spawnSync(process.execPath, [join(WORLD, "tools", "mark-lint.mjs"), "--json"], { cwd: WORLD, encoding: "utf8", maxBuffer: 1 << 28 }).stdout)
  .findings.filter((f) => f.sev === "ERROR").map((f) => `${f.file}: ${f.msg}`);
let refusedAtFirst = [];
/** A mark in the printed World's own fold. */
const folded = (m) => JSON.parse(readFileSync(fileAt("WORLD/world-state.json"), "utf8")).marks.find((x) => x.id === m.slug) ?? null;
const near = (m, dx, dy) => ({ x: m.at.x + dx, y: m.at.y + dy });

test("setup: a few marks in the World, and the lantern in somebody's hands", { skip }, async () => {
  for (const m of ALL) {
    mkdirSync(dirname(fileAt(m.path)), { recursive: true });
    const o = originOf(m) ?? { x: 0, y: 0 };
    writeFileSync(fileAt(m.path), renderRecord({ slug: m.slug, kind: m.kind, owner: m.by, body: "Invented.", geometry: { at: { x: m.at.x - o.x, y: m.at.y - o.y }, extent: m.extent }, data: { by: m.by, date: "2026-08-20" } }));
  }
  writeFileSync(fileAt("WORLD/settlement-publications.json"), `${JSON.stringify({ version: 1, published: Object.fromEntries(ALL.map((m) => [m.slug, { household: HOUSES[m.by] ?? m.by, path: m.path, class: "commons" }])) }, null, 2)}\n`);
  git(WORLD, "add", "-A"); git(WORLD, "commit", "-qm", "a small World");
  pinFixtureWorld(WORLD);
  refusedAtFirst = checker();
  assert.ok(!refusedAtFirst.some((f) => /rei|sable|moth/.test(f)));
  const base = git(WORLD, "rev-parse", "HEAD");
  await as("world2_owner", async (q) => {
    for (const w of [open - 1, open]) await q("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1::int, timestamptz '2026-01-01Z' + $1::int * interval '12 hours', timestamptz '2026-01-01Z' + ($1::int + 1) * interval '12 hours', $2)", [w, w === open ? "open" : "closed"]);
    await q("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('world-marks', $1, now()), ('town', $2, now())", [base, TOWN]);
    for (const [i, [by, slug]] of Object.entries(HOUSES).entries()) {
      await q("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ($1, $2, $1, ARRAY[$3], '2026-08-01', $3, '[]')", [slug, i, by]);
      await q("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ($1, $1, $2, '2026-08-01')", [by, 300 + i]);
    }
    for (const [i, m] of ALL.entries()) {
      const o = originOf(m);
      const g = JSON.stringify({ at: m.at, extent: m.extent }), data = JSON.stringify({ by: m.by, date: "2026-08-20", tier: m.by === "the-town" ? "constitution" : "market", ...(m.inside ? { _fileAt: { x: m.at.x - o.x, y: m.at.y - o.y }, _origin: o, _parentMarkId: m.inside.slug } : {}) });
      const { rows: [c] } = await q("INSERT INTO claims (window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug) VALUES ($1, $2, $3, $4, 'locked', now(), 'Invented.', $5, $6::box, 1, $7, $8) RETURNING id", [open - 1, m.kind, m.by, hhOf(m.by), g, box(m.at, m.extent), data, m.slug]);
      await q("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES ($1, $2, $3, $4, $5, 'Invented.', $6, $7::box, 'standing', $8, $9)", [c.id, m.slug, m.kind, m.by, hhOf(m.by), g, box(m.at, m.extent), open - 1, data]);
      await q("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $2, $3)", [m.slug, i, open - 1]);
      await q("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:otter', 'hh:otter', 1, 5)", [TOWN, m.slug]);
    }
    await q("INSERT INTO settlements (number, tag_sha, published_at, window_id, blessed_at) VALUES (90000, $1, '2026-01-01Z', NULL, '2026-01-01Z')", [base]);
  });
  await as("clearing_job", async (q) => { const { sealSnapshot } = await import("../world2/tools/world-snapshot-seal.mjs"); await q("BEGIN"); await sealSnapshot(q, { windowId: open - 1, settlement: 90001 }); await q("COMMIT"); });
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [base, open - 1]);
  // the first settlement: the lantern is taken up, and prints in moth's hands
  await take(LANTERN);
  const p = await settle();
  clean(p, [LANTERN]);
  assert.deepEqual([folded(LANTERN).at ?? null, folded(LANTERN).held_by], [null, "moth"]);
});

/** A settlement that wrote exactly these marks, each to its own old file, and that the World's own checker and harm gate have nothing against. */
function clean(p, marks) {
  assert.deepEqual([...p.wrote].sort(), marks.map((m) => [m.slug, m.path]).sort());
  assert.deepEqual(p.refused.filter((f) => !refusedAtFirst.includes(f)), []);
  assert.deepEqual(p.harm.checks.filter((c) => c.name !== "lint" && !c.ok), []);
}
/** Where a mark stands and on whose ground, by the World's own fold. */
const where = (m) => { const f = folded(m); return [f.at, f.placementParent ?? null]; };
/** The same, by the Office's own reads of the store: where a hand must reach for it, the ground its standing is walked from, and the ground its fold gives it. */
async function byTheOffice(m) {
  const rows = await read("SELECT id, slug, kind, owner, household, body, geometry, data, parent FROM marks WHERE status = 'standing' ORDER BY slug");
  const root = { id: "r", slug: "the-town/let-there-be-light", kind: "sited", owner: "the-town", household: "solo:the-town", body: "", geometry: { at: { x: 0, y: 0 }, extent: { w: 320000, h: 320000 } }, data: { tier: "constitution" }, parent: null };
  const classes = new Map([["thing", "sited"], ["sited", "mark"], ["mark", null]]), records = [root, ...rows].map(recordOf), mine = records.find((x) => (x.id ?? x.slug) === m.slug || x.slug === m.slug);
  const engine = await import(pathToFileURL(join(WORLD, "tools", "marks-fold.mjs")).href);
  const law = engine.loadMarks(join(WORLD, "WORLD", "marks")).filter((x) => x.kind === "class");
  return { reach: placedCentreOfRow(rows.find((x) => x.slug === m.slug)), standing: containmentParentOf(mine, records, worldRootOf(records), rankCandidates(records, { classes }), classes),
    fold: engine.containmentParents([...marksFromRows([root, ...rows]), ...law]).parent.get(m.slug) };
}
const OUTSIDE = near(HOUSE, 40, 0), INSIDE = near(HOUSE, 2, -3);

test("OUT OF THE HOUSE: the lantern is set down on moth's porch, forty metres away. It prints there, stands on the porch and not in the house, and its file keeps its folder", { skip }, async () => {
  await drop(LANTERN, OUTSIDE);
  clean(await settle(), [LANTERN]);
  assert.deepEqual(where(LANTERN), [OUTSIDE, PORCH.slug]);
  assert.deepEqual(await byTheOffice(LANTERN), { reach: OUTSIDE, standing: PORCH.slug, fold: PORCH.slug }, "and the Office reads it there too");
  assert.match(readFileSync(fileAt(LANTERN.path), "utf8"), /^at: \{ x: 40, y: 0 \}$/m, "the file's numbers are its folder's");
  clean(await settle(), []);
  assert.deepEqual(where(LANTERN), [OUTSIDE, PORCH.slug], "and at the settlement after");
});

test("AND BACK IN, AND OUT AGAIN, each taken up and set down within one settlement", { skip }, async () => {
  for (const [at, on] of [[INSIDE, HOUSE.slug], [OUTSIDE, PORCH.slug], [{ x: 3000, y: 3000 }, "the-town/let-there-be-light"]]) {
    await take(LANTERN); await drop(LANTERN, at);
    clean(await settle(), [LANTERN]);
    assert.deepEqual(where(LANTERN), [at, on]);
    assert.deepEqual(await byTheOffice(LANTERN), { reach: at, standing: on, fold: on });
  }
});

test("FROM THE FLOOR OF A SHOP: the beetle is taken up at one settlement and set down outside at the next; then both at once", { skip }, async () => {
  await take(BEETLE);
  clean(await settle(), [BEETLE]);
  assert.equal(folded(BEETLE).held_by, "moth");
  await drop(BEETLE, near(SHOP, 0, 25));
  clean(await settle(), [BEETLE]);
  assert.deepEqual(folded(BEETLE).at, near(SHOP, 0, 25));
  await take(BEETLE); await drop(BEETLE, near(SHOP, -90, 0));
  clean(await settle(), [BEETLE]);
  assert.deepEqual(folded(BEETLE).at, near(SHOP, -90, 0));
});

test("SET DOWN AND SAID AGAIN IN ONE SETTLEMENT: the later of the two says where it is", { skip }, async () => {
  const there = near(SHOP, 60, 60);
  await amend(BEETLE, { body: "New words, then moved.", at: near(SHOP, -90, 0) }); await take(BEETLE); await drop(BEETLE, there);
  clean(await settle(), [BEETLE]);
  assert.deepEqual([folded(BEETLE).at, folded(BEETLE).body], [there, "New words, then moved."]);
  await take(BEETLE); await drop(BEETLE, near(SHOP, 70, 70)); await amend(BEETLE, { body: "Moved, then said to be home.", at: SHOP.at });
  clean(await settle(), [BEETLE]);
  assert.deepEqual([folded(BEETLE).at, folded(BEETLE).body], [SHOP.at, "Moved, then said to be home."]);
});

test("NEW WORDS KEEP THE PLACE HANDS GAVE IT, also when the settlement in between was never printed", { skip }, async () => {
  const there = near(SHOP, 33, 0);
  await take(BEETLE); await drop(BEETLE, there);
  await clear();   // sealed later, and never printed by itself
  await amend(BEETLE, { body: "Only the words.", at: there });
  clean(await settle(), [BEETLE]);
  assert.deepEqual([folded(BEETLE).at, folded(BEETLE).body], [there, "Only the words."]);
});

/** It prints at `at`, to the last place a coordinate is kept to, and the store says the same. */
async function standsAt(m, at) {
  const [{ geometry }] = await read("SELECT geometry FROM marks WHERE slug = $1", [m.slug]);
  for (const p of [folded(m).at, geometry.at]) assert.ok(Math.hypot(p.x - at.x, p.y - at.y) < 1e-6, `${m.slug} is at ${JSON.stringify(p)}, not ${JSON.stringify(at)}`);
}

test("WHAT A THING IS FILED IN IS IN SOMEBODY'S HANDS: the boat is filed in a table nobody has set down. It is set down where it is set down, read from the World's own centre", { skip }, async () => {
  const there = { x: 1127, y: -793 }, again = { x: 1700.5, y: -310.25 };
  await take(BOAT); clean(await settle(), [BOAT]);
  await take(TABLE, "rei"); clean(await settle(), [TABLE]);
  assert.deepEqual([folded(TABLE).at ?? null, folded(TABLE).held_by], [null, "rei"]);
  await drop(BOAT, there);
  clean(await settle(), [BOAT]);
  assert.deepEqual(where(BOAT), [there, PORCH.slug]);
  assert.deepEqual(await byTheOffice(BOAT), { reach: there, standing: PORCH.slug, fold: PORCH.slug });
  // new words, and a place of its maker's own, while the table is still in hands
  await amend(BOAT, { body: "Folded from a page.", at: there }); clean(await settle(), [BOAT]);
  assert.deepEqual([folded(BOAT).at, folded(BOAT).body], [there, "Folded from a page."]);
  await amend(BOAT, { at: again }); clean(await settle(), [BOAT]);
  assert.deepEqual(folded(BOAT).at, again);
  // the table is set down: the boat stays where it is
  await drop(TABLE, { x: 1600, y: -350 }, "rei");
  clean(await settle(), [TABLE]);
  assert.deepEqual(folded(TABLE).at, { x: 1600, y: -350 });
  await standsAt(BOAT, again);
});

test("THE TABLE IS TAKEN UP IN THE SETTLEMENT THE BOAT IS SET DOWN IN: the boat is not measured from where the table was", { skip }, async () => {
  const there = { x: 1126, y: -796 };
  await take(BOAT); clean(await settle(), [BOAT]);
  await drop(BOAT, there); await take(TABLE, "rei");
  clean(await settle(), [BOAT, TABLE]);
  await standsAt(BOAT, there);
});

test("THE LETTER IN THE CHEST IN THE HOUSE: both set down outside in one settlement, then the letter while the chest is in hands", { skip }, async () => {
  const chest = { x: 1125, y: -798 }, letter = { x: 1131, y: -791 };
  await take(LETTER); clean(await settle(), [LETTER]);
  await take(CHEST); clean(await settle(), [CHEST]);
  await drop(CHEST, chest); await drop(LETTER, letter);
  clean(await settle(), [CHEST, LETTER]);
  for (const [m, at] of [[CHEST, chest], [LETTER, letter]]) {
    assert.deepEqual(where(m), [at, PORCH.slug]);
    assert.deepEqual(await byTheOffice(m), { reach: at, standing: PORCH.slug, fold: PORCH.slug });
  }
  await take(LETTER); clean(await settle(), [LETTER]);
  await take(CHEST); clean(await settle(), [CHEST]);
  await drop(LETTER, { x: 700, y: 700 }); clean(await settle(), [LETTER]);
  assert.deepEqual(folded(LETTER).at, { x: 700, y: 700 });
  await drop(CHEST, { x: 1090, y: -790 }); clean(await settle(), [CHEST]);
  await standsAt(LETTER, { x: 700, y: 700 });
});

test("THE BARN LEAVES THE WORLD IN THE SETTLEMENT THE FORK IS SET DOWN OUTSIDE IN: the fork prints where it was set down; and again when it's set down later, with the barn long gone", { skip }, async () => {
  const there = { x: 2600.5, y: 480 }, later = { x: 1127, y: -792 };
  await withdraw(BARN); await take(FORK); await drop(FORK, there);
  clean(await settle(), [FORK]);
  assert.equal(folded(BARN), null);
  await standsAt(FORK, there);
  clean(await settle(), []);
  await standsAt(FORK, there);
  await take(FORK); await drop(FORK, later);
  clean(await settle(), [FORK]);
  assert.deepEqual(where(FORK), [later, PORCH.slug]);
});

test("THE SHED LEAVES AND THE YARD AROUND IT STAYS: the pail, filed in both, is measured from the yard", { skip }, async () => {
  const there = { x: 2700, y: 1000 };
  await withdraw(SHED); await take(PAIL); await drop(PAIL, there);
  clean(await settle(), [PAIL]);
  assert.deepEqual([folded(SHED), folded(YARD).at], [null, YARD.at]);
  await standsAt(PAIL, there);
  assert.match(readFileSync(fileAt(PAIL.path), "utf8"), /^at: \{ x: 100, y: 100 \}$/m);
});

test("THE HUT LEAVES WHILE THE CUP IN IT IS AMENDED: the cup prints where its maker says", { skip }, async () => {
  await withdraw(HUT); await amend(CUP, { body: "Moved along the shelf.", at: near(HUT, 2, 1) });
  clean(await settle(), [CUP]);
  assert.equal(folded(HUT), null);
  await standsAt(CUP, near(HUT, 2, 1));
});

// A house that moves takes its household's things with it (carry.mjs). That move is the house's, and gives none of them a place of its own:
// whose word a thing's place is stays what it was.
const nothingNew = (p) => assert.deepEqual(p.refused.filter((f) => !refusedAtFirst.includes(f)), []);
test("THE HOUSE MOVES IN THE SETTLEMENT THE BELL IS SET DOWN OUTSIDE IN: it prints where it was set down, and new words keep it there", { skip }, async () => {
  await take(LANTERN); await drop(LANTERN, INSIDE); clean(await settle(), [LANTERN]);   // out of hands: a house can't take along what somebody holds
  await amend(HOUSE, { at: { x: 1087, y: -794 } }); await take(BELL); await drop(BELL, OUTSIDE);
  nothingNew(await settle());
  assert.deepEqual(folded(HOUSE).at, { x: 1087, y: -794 });
  assert.deepEqual(where(BELL), [OUTSIDE, PORCH.slug]);
  // once more, never printed by itself, then said again. The move's claim and the hands' have one time: the store may hand them back in either order
  const there = { x: 1126, y: -793 };
  await amend(HOUSE, { at: { x: 1088, y: -794.5 } }); await take(BELL); await drop(BELL, there);
  await clear();
  const both = await read("SELECT id, submitted_at::text AS t, geometry->'at' AS at FROM claims WHERE slug = $1 AND window_id = $2", [BELL.slug, open - 1]);
  assert.deepEqual([both.length, new Set(both.map((c) => c.t)).size], [2, 1]);
  await as("world2_owner", async (q) => {   // the same row written once more, so the move's claim is the last on the page
    for (const s of ["BEGIN", "ALTER TABLE claims DISABLE TRIGGER USER"]) await q(s);
    await q("UPDATE claims SET stake = stake WHERE id = $1", [both.find((c) => c.at.x !== there.x).id]);
    for (const s of ["ALTER TABLE claims ENABLE TRIGGER USER", "COMMIT"]) await q(s);
  });
  await amend(BELL, { body: "Rung.", at: there });
  nothingNew(await settle());
  assert.deepEqual([folded(BELL).at, folded(BELL).body], [there, "Rung."]);
});

test("SET DOWN OUTSIDE, SAID AGAIN, AND THEN THE HOUSE MOVES, by numbers that don't come out even", { skip }, async () => {
  const there = { x: 2129.37, y: -2794.6 }, dx = 1088 + 0.1 - 1088, dy = -794.5 + 0.7 + 794.5;
  assert.ok(there.x + dx - there.x !== dx || there.y + dy - there.y !== dy, "the lantern's own numbers move by a hair more or less than the house's");
  await take(LANTERN); await drop(LANTERN, there); clean(await settle(), [LANTERN]);
  await amend(LANTERN, { body: "Trimmed.", at: there }); clean(await settle(), [LANTERN]);
  await amend(HOUSE, { at: { x: 1088 + 0.1, y: -794.5 + 0.7 } });
  nothingNew(await settle());
  await standsAt(HOUSE, { x: 1088.1, y: -793.8 });
  await standsAt(LANTERN, { x: 2129.47, y: -2793.9 });
});

// ── ANOTHER HOUSEHOLD'S MARK KEEPS ITS PLACE WHEN THE MARK AROUND IT MOVES (POS-2044) ────────────────────────────────────────────────
// The World lead's rule: "the other household's mark keeps its absolute World place in the printout too … don't relocate the mark to fit
// the moving folder." A house's move carries its own household's marks and no other's (carry.mjs), so the crate, rei's, filed in moth's
// loft, stays where it stood in the store; the printout writes its numbers again so the printed World says the same. Only its numbers.
const LOFT_AWAY = { x: 3311.45, y: -1193.15 };
test("THE LOFT MOVES, AND THE CRATE IN IT IS ANOTHER HOUSEHOLD'S: the crate stays where it stood, filed where it was, and only its numbers change", { skip }, async () => {
  const was = readFileSync(fileAt(CRATE.path), "utf8");
  await amend(LOFT, { at: LOFT_AWAY });
  const p = await settle();
  clean(p, [LOFT]);
  await standsAt(LOFT, LOFT_AWAY);
  await standsAt(CRATE, CRATE.at);
  assert.deepEqual(where(CRATE)[0], CRATE.at, "by the World's own fold");
  assert.ok(p.reframed.some((r) => r.id === CRATE.slug), "its numbers were written again, and the receipt says so");
  const now = readFileSync(fileAt(CRATE.path), "utf8");
  assert.notEqual(now, was);
  assert.equal(now.replace(/^at: .*$/m, ""), was.replace(/^at: .*$/m, ""), "and nothing but its `at:` line");
});

test("…ITS OWNER'S NEW WORDS PRINT WHERE IT STANDS, and when the loft moves again it stays", { skip }, async () => {
  await amend(CRATE, { body: "Restacked.", at: CRATE.at });
  clean(await settle(), [CRATE]);
  await standsAt(CRATE, CRATE.at);
  assert.equal(folded(CRATE).body, "Restacked.");
  await amend(LOFT, { at: { x: 3307.7, y: -1205.35 } });
  clean(await settle(), [LOFT]);
  await standsAt(CRATE, CRATE.at);
});

// THE LOFT MOVES AWAY IN THE SAME SETTLEMENT THE CRATE'S OWNER MOVES IT: the owner's amendment stood inside the loft where the loft stood,
// and the loft's household moved the loft. That is no displacement of the owner's own (src/mark-declared-parent.mjs § movedAwayUnder).
test("THE CRATE'S OWNER MOVES IT WITHIN THE LOFT, AND THE LOFT MOVES AWAY IN THE SAME SETTLEMENT: the crate prints where its owner said, filed where it was", { skip }, async () => {
  const far = { x: 3360.85, y: -1205.35 }, there = { x: 3296.05, y: -1196.35 };
  assert.ok(Math.abs(there.x - 3307.7) <= 15 && Math.abs(there.x - far.x) > 15, "the control: inside the loft where it stands now, outside where it goes");
  await amend(LOFT, { at: far });
  await amend(CRATE, { body: "Pushed to the wall.", at: there });
  clean(await settle(), [LOFT, CRATE]);
  await standsAt(LOFT, far);
  await standsAt(CRATE, there);
  // and the loft's next move leaves it there
  await amend(LOFT, { at: { x: 3355.4, y: -1210.9 } });
  clean(await settle(), [LOFT]);
  await standsAt(CRATE, there);
});

// A THING OF THE TOWN'S OWN FILED IN A RESIDENT'S ORCHARD: the town's own outranks the orchard, so the World's loader reads its file from
// the World's own centre. Written again, its numbers are written in that frame, not the orchard's; and the orchard's move carries it nowhere.
test("THE TOWN'S BUCKET IN SABLE'S ORCHARD IS SET DOWN ELSEWHERE IN IT: it prints there, its numbers in the World's own frame, and the orchard's move leaves it", { skip }, async () => {
  const there = { x: -888.65, y: 2111.35 };
  await take(BUCKET); await drop(BUCKET, there);
  clean(await settle(), [BUCKET]);
  await standsAt(BUCKET, there);
  assert.match(readFileSync(fileAt(BUCKET.path), "utf8"), /^at: \{ x: -888\.65, y: 2111\.35 \}$/m, "the file says the World's own numbers");
  await amend(ORCHARD, { at: { x: -873.15, y: 2096.85 } });
  clean(await settle(), [ORCHARD]);
  await standsAt(BUCKET, there);
});

test("THE QUARRY LEAVES THE WORLD WHILE THE TONGS IN THE KILN IN IT ARE SAID AGAIN: the kiln, the anvil and the tongs all stay where they stood, filed where they were", { skip }, async () => {
  const words = (m) => readFileSync(fileAt(m.path), "utf8").replace(/^at: .*$/m, "");
  const anvilWas = words(ANVIL);
  await withdraw(QUARRY);
  await amend(TONGS, { body: "Hung back up.", at: TONGS.at });
  const p = await settle();
  // each of the three, by the World's own fold: the kiln re-framed, the anvil nobody touched, the tongs this printout wrote
  const off = [KILN, ANVIL, TONGS].filter((m) => Math.hypot(folded(m).at.x - m.at.x, folded(m).at.y - m.at.y) >= 1e-6).map((m) => `${m.slug} at ${JSON.stringify(folded(m).at)}`);
  assert.deepEqual(off, [], "none of them is moved by the quarry's leaving");
  clean(p, [TONGS]);   // and the World's own checker and harm gate find nothing moved
  assert.equal(folded(QUARRY), null);
  for (const m of [KILN, ANVIL, TONGS]) await standsAt(m, m.at);
  assert.equal(folded(TONGS).body, "Hung back up.");
  assert.equal(words(ANVIL), anvilWas, "the anvil, which nobody touched, changes only its numbers, if those");
});

test("AN AMENDMENT IS ASKED AS BEFORE: its author's own word can't put a mark outside the mark its folder names, whether or not hands ever moved it", { skip }, async () => {
  await take(BEETLE); await drop(BEETLE, near(SHOP, 1, 0));
  clean(await settle(), [BEETLE]);
  await amend(BEETLE, { at: near(SHOP, 500, 0) });
  const was = where(BEETLE), p = await settle();
  clean(p, []);
  assert.deepEqual([p.left_out.map((m) => [m.id, m.reason]), where(BEETLE)], [[[BEETLE.slug, "mark-outside-declared-parent"]], was], "left out as it was (POS-2199), and the harm gate finds no harm");
});
