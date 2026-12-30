// settlement-printout-town-edit.test.mjs — THE TOWN'S EDIT OF ITS OWN MARK IN THE WORLD'S REPOSITORY IS ITS WORD (POS-2050, B).
//
// The town writes its own marks in the World's repository, and nothing carries that edit into the store. A later printout that writes
// such a mark again for another reason (the post it stands in moves and carries it, its standing is written again, a partial amendment
// the door fills in from the store's older words) never puts the store's older fields back over the file's. A field an act has changed
// since the last printed settlement is the act's, and prints as it always did.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/world-pins-env.mjs --test test/settlement-printout-town-edit.test.mjs
//
// THE RIG: test/settlement-printout-set-down.test.mjs's, a small World with the real engine, a real store, and each settlement as the
// server runs it: the real `clearing-job.mjs`, the real `settlement-seal.mjs` and the real printout, then the World's own checker
// (`mark-lint.mjs`) and its harm gate. What a file says is read back from the World's own fold. Every name is invented.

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
import { printSettlement, recordPrintout, townEditKept } from "../world2/tools/settlement-printout.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = (name) => join(ROOT, "world2", "tools", name);
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const store = await startStore({ db: "printout_town_edit" });
after(() => store.stop());
const skip = store.skip ?? (existsSync(join(PINNED, "tools", "marks-fold.mjs")) ? false : "no World clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const as = async (role, fn) => { const c = await store.connect(role); try { return await fn((t, a) => c.query(t, a)); } finally { await c.end(); } };
const read = (sql, args = []) => as("world2_owner", async (q) => (await q(sql, args)).rows);
const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;
const TOWN = "t".repeat(40);

/** A World of its own: the pinned one's engine and files, its root mark, the marks that declare its classes, and no other. */
const WORLD = join(tempDir("town-edit-"), "world");
if (!skip) {
  cpSync(join(PINNED, "tools"), join(WORLD, "tools"), { recursive: true });
  for (const f of readdirSync(join(PINNED, "WORLD"), { withFileTypes: true })) if (f.name !== "marks") cpSync(join(PINNED, "WORLD", f.name), join(WORLD, "WORLD", f.name), { recursive: true });
  mkdirSync(join(WORLD, "WORLD", "marks", "let-there-be-light"), { recursive: true });
  for (const f of ["mark.md", "the-town-centre/mark.md", "the-town-centre/the-keeping-works"]) cpSync(join(PINNED, "WORLD", "marks", "let-there-be-light", f), join(WORLD, "WORLD", "marks", "let-there-be-light", f), { recursive: true });
  writeFileSync(join(WORLD, "WORLD", "filing-freeze.json"), `${JSON.stringify({ frozen_at: "2026-08-25", count: 0, marks: {} })}\n`);
  writeFileSync(join(WORLD, "WORLD", "world-state.json"), `${JSON.stringify({ marks: [] })}\n`);
  execFileSync("git", ["init", "-q", "-b", "main", WORLD]);
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.invalid"], ["core.autocrlf", "false"]]) git(WORLD, "config", k, v);
}
const fileAt = (path) => join(WORLD, path);

const mark = (slug, kind, at, extent, inside = null, data = {}) => ({ slug, kind, at, extent, inside, data, by: slug.split("/")[0],
  path: `${inside ? dirname(inside.path) : `WORLD/marks/${slug.split("/")[0]}`}/${slug.split("/")[1]}/mark.md` });
// The town's post, and in it its notice (words), its ferry's wheel (a timetable) and a jar anybody may pick up. Far away, a resident's
// fence and its gate, the control: a resident's mark is printed from the store, as ever.
const POST = mark("the-town/the-post", "sited", { x: 5000, y: 5000 }, { w: 20, h: 20 });
const NOTICE = mark("the-town/the-notice", "sited", { x: 5002, y: 5001 }, { w: 1, h: 1 }, POST);
const WHEEL = mark("the-town/the-wheel", "sited", { x: 4996, y: 4998 }, { w: 2, h: 2 }, POST, { mechanic: "timetable", timetable: { vessel: "the-town/the-post", pace: 60, stops: [{ mark: "the-town/the-post", departs: ["06:00Z"] }, { mark: "sable/the-fence", departs: ["07:30Z"] }] } });
const JAR = mark("the-town/the-jar", "thing", { x: 5005, y: 4995 }, { w: 0.3, h: 0.3 }, POST);
const FENCE = mark("sable/the-fence", "sited", { x: -5000, y: -5000 }, { w: 30, h: 30 });
const GATE = mark("sable/the-gate", "sited", { x: -4998, y: -5001 }, { w: 2, h: 1 }, FENCE);
const ALL = [POST, NOTICE, WHEEL, JAR, FENCE, GATE];
const HOUSES = { sable: "rabbit", moth: "heron" };
const hhOf = (by) => (by === "the-town" ? "solo:the-town" : `hh:${HOUSES[by]}`);

let open = 800, act = 100;
const hold = (actor, action, m, place = null) => read(
  `INSERT INTO acts (id, at, crossing, actor, action, object, at_dx, at_dy, class, payload) OVERRIDING SYSTEM VALUE VALUES ($1, now(), $2, $3, $4, $5, $6, $7, 'holding', $8)`,
  [++act, open + 0.1, actor, action, m.slug, place?.x ?? null, place?.y ?? null, JSON.stringify({ thing: m.slug, holder: action === "drop" ? null : actor, policy: action === "drop" ? "detach" : "cascade", made_by: m.by })]);
/**
 * Its maker's amendment, as the door puts it forward: what it sends over the store's row (`data`, `body`), the rest the store's own.
 * So `amend(m, { data: { version: 4 } })` is a partial amendment, the words filled in from the store.
 */
async function amend(m, { body, at, data: sent = {} } = {}) {
  const [row] = await read("SELECT id::text, body, data, geometry FROM marks WHERE slug = $1", [m.slug]);
  const { _fileAt, _origin, _placed, _held_through, _carried_by, held_by, ...data } = row.data;
  const g = { at: at ?? row.geometry.at, extent: m.extent };
  await read(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
    VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7::box, 1, $8, $9, $10)`, [open, m.kind, m.by, hhOf(m.by), body ?? row.body, JSON.stringify(g), box(g.at, g.extent), JSON.stringify({ ...data, ...sent, _act_id: String(++act) }), m.slug, row.id]);
}
const env = () => ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, WORLD_PINS_DIR: process.env.WORLD_PINS_DIR, WORLD2_CLEARING_URL: store.url("clearing_job") });
const run = (file, ...args) => { const r = spawnSync(process.execPath, [file, ...args], { cwd: ROOT, encoding: "utf8", env: env() }); return { code: r.status, out: `${r.stdout}\n${r.stderr}` }; };
async function clear() {
  const r = run(TOOL("clearing-job.mjs"), "--window", String(open), "--world-repo", WORLD);
  assert.equal(r.code, 0, r.out);
  open += 1;
}
const STAKES = () => ALL.map((m) => ({ mark: m.slug, holder: "sable", n: 1 }));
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
  return { ...p, wrote: (p.written ?? []).map((w) => w.id).sort(), harm: JSON.parse(harm.stdout), refused: checker() };
}
const checker = () => JSON.parse(spawnSync(process.execPath, [join(WORLD, "tools", "mark-lint.mjs"), "--json"], { cwd: WORLD, encoding: "utf8", maxBuffer: 1 << 28 }).stdout)
  .findings.filter((f) => f.sev === "ERROR").map((f) => `${f.file}: ${f.msg}`);
let refusedAtFirst = [];
const folded = (m) => JSON.parse(readFileSync(fileAt("WORLD/world-state.json"), "utf8")).marks.find((x) => x.id === m.slug) ?? null;
/** A settlement that wrote exactly these marks, and that the World's own checker and harm gate have nothing against. */
function clean(p, marks) {
  assert.deepEqual(p.wrote, marks.map((m) => m.slug).sort());
  assert.deepEqual(p.refused.filter((f) => !refusedAtFirst.includes(f)), []);
  assert.deepEqual(p.harm.checks.filter((c) => c.name !== "lint" && !c.ok), []);
}
const near = (m, dx, dy) => ({ x: m.at.x + dx, y: m.at.y + dy });
const close = (p, at) => Math.hypot(p.x - at.x, p.y - at.y) < 1e-6;
/** The town's own edit, in the World's repository: a line of its file said again, by hand, and committed. */
function edit(m, change) {
  const before = readFileSync(fileAt(m.path), "utf8"), after = change(before);
  assert.notEqual(after, before, "the edit changes the file");
  writeFileSync(fileAt(m.path), after);
  git(WORLD, "commit", "-qam", `the town edits ${m.slug}`);
}
const STOPS = [{ mark: "the-town/the-post", departs: ["06:00Z"] }, { mark: "sable/the-fence", departs: ["07:30Z"] }, { mark: "sable/the-gate", departs: ["07:40Z"] }];
const EDITED = "The post closes at the noon crossing on 31 December.";

test("setup: the town's post and what is in it, a resident's fence, and one settlement printed", { skip }, async () => {
  for (const m of ALL) {
    mkdirSync(dirname(fileAt(m.path)), { recursive: true });
    const o = m.inside?.at ?? { x: 0, y: 0 };
    writeFileSync(fileAt(m.path), renderRecord({ slug: m.slug, kind: m.kind, owner: m.by, body: "Invented.", geometry: { at: { x: m.at.x - o.x, y: m.at.y - o.y }, extent: m.extent }, data: { by: m.by, date: "2026-08-20", ...m.data } }));
  }
  writeFileSync(fileAt("WORLD/settlement-publications.json"), `${JSON.stringify({ version: 1, published: Object.fromEntries(ALL.map((m) => [m.slug, { household: HOUSES[m.by] ?? m.by, path: m.path, class: "commons" }])) }, null, 2)}\n`);
  git(WORLD, "add", "-A"); git(WORLD, "commit", "-qm", "a small World");
  pinFixtureWorld(WORLD);
  refusedAtFirst = checker();
  assert.ok(!refusedAtFirst.some((f) => /the-post|the-notice|the-wheel|the-jar|sable/.test(f)), refusedAtFirst.join("\n"));
  const base = git(WORLD, "rev-parse", "HEAD");
  await as("world2_owner", async (q) => {
    for (const w of [open - 1, open]) await q("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1::int, timestamptz '2026-01-01Z' + $1::int * interval '12 hours', timestamptz '2026-01-01Z' + ($1::int + 1) * interval '12 hours', $2)", [w, w === open ? "open" : "closed"]);
    await q("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('world-marks', $1, now()), ('town', $2, now())", [base, TOWN]);
    for (const [i, [by, slug]] of Object.entries(HOUSES).entries()) {
      await q("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ($1, $2, $1, ARRAY[$3], '2026-08-01', $3, '[]')", [slug, i, by]);
      await q("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ($1, $1, $2, '2026-08-01')", [by, 300 + i]);
    }
    for (const [i, m] of ALL.entries()) {
      const o = m.inside?.at;
      const g = JSON.stringify({ at: m.at, extent: m.extent }), data = JSON.stringify({ by: m.by, date: "2026-08-20", tier: m.by === "the-town" ? "constitution" : "market", ...m.data,
        ...(m.inside ? { _fileAt: { x: m.at.x - o.x, y: m.at.y - o.y }, _origin: o, _parentMarkId: m.inside.slug } : {}) });
      const { rows: [c] } = await q("INSERT INTO claims (window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug) VALUES ($1, $2, $3, $4, 'locked', now(), 'Invented.', $5, $6::box, 1, $7, $8) RETURNING id", [open - 1, m.kind, m.by, hhOf(m.by), g, box(m.at, m.extent), data, m.slug]);
      await q("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES ($1, $2, $3, $4, $5, 'Invented.', $6, $7::box, 'standing', $8, $9)", [c.id, m.slug, m.kind, m.by, hhOf(m.by), g, box(m.at, m.extent), open - 1, data]);
      await q("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $2, $3)", [m.slug, i, open - 1]);
      await q("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'sable', 'hh:rabbit', 'hh:rabbit', 1, 5)", [TOWN, m.slug]);
    }
    await q("INSERT INTO settlements (number, tag_sha, published_at, window_id, blessed_at) VALUES (90000, $1, '2026-01-01Z', NULL, '2026-01-01Z')", [base]);
  });
  await as("clearing_job", async (q) => { const { sealSnapshot } = await import("../world2/tools/world-snapshot-seal.mjs"); await q("BEGIN"); await sealSnapshot(q, { windowId: open - 1, settlement: 90001 }); await q("COMMIT"); });
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [base, open - 1]);
  clean(await settle(), []);
  assert.equal(folded(NOTICE).body, "Invented.");
});

test("THE TOWN EDITS ITS NOTICE AND ITS TIMETABLE IN THE REPOSITORY, THEN MOVES THE POST: the carry prints the notice and the wheel where they are carried, with the town's new words and stops", { skip }, async () => {
  edit(NOTICE, (t) => t.replace("\nInvented.\n", `\n${EDITED}\n`).replace(/^date: .*$/m, "$&\nversion: 3"));
  edit(WHEEL, (t) => t.replace(/^timetable: .*$/m, `timetable: ${JSON.stringify({ vessel: "the-town/the-post", pace: 60, stops: STOPS })}`));
  assert.equal((await read("SELECT body FROM marks WHERE slug = $1", [NOTICE.slug]))[0].body, "Invented.", "the store still holds the older words");
  clean(await settle(), []);   // nothing to print: the edit is the file's, and the World's fold reads it so
  assert.equal(folded(NOTICE).body, EDITED);

  const to = near(POST, 120, -40);
  await amend(POST, { at: to });
  const p = await settle();
  assert.ok(p.wrote.includes(POST.slug));
  assert.deepEqual(p.refused.filter((f) => !refusedAtFirst.includes(f)), []);
  assert.deepEqual(p.harm.checks.filter((c) => c.name !== "lint" && !c.ok), []);
  for (const m of [NOTICE, WHEEL]) assert.ok(close(folded(m).at, near(m, 120, -40)), `${m.slug} is carried with the post: ${JSON.stringify(folded(m).at)}`);
  assert.equal(folded(NOTICE).body, EDITED, "the store's older words did not come back");
  assert.deepEqual(folded(WHEEL).timetable.stops, STOPS, "nor the older timetable");
  assert.match(readFileSync(fileAt(NOTICE.path), "utf8"), /^version: 3$/m);
});

// A town mark's standing is never written again by the walk: every mark of the town's is the constitution (standing.mjs § townOwned), so
// the standing case is townEditKept's own (below). The derived write the town's marks do meet is the carry, and it comes again.
test("…AND AGAIN: a fresh edit, and the post moves on. The row is carried a second time, and the words and the stops are still the file's", { skip }, async () => {
  const words = "The post opens again on 2 January.", stops = [...STOPS.slice(0, 2), { mark: "sable/the-gate", departs: ["07:40Z", "19:40Z"] }];
  edit(NOTICE, (t) => t.replace(/\n[^\n]*\n$/, `\n${words}\n`));
  edit(WHEEL, (t) => t.replace(/^timetable: .*$/m, `timetable: ${JSON.stringify({ vessel: "the-town/the-post", pace: 60, stops })}`));
  clean(await settle(), []);
  await amend(POST, { at: near(POST, 150, -40) });
  const p = await settle();
  assert.ok(p.wrote.includes(POST.slug));
  assert.deepEqual(p.refused.filter((f) => !refusedAtFirst.includes(f)), []);
  // THE HARM GATE NAMES WHAT THE POST CARRIED AND THE PRINTOUT DID NOT WRITE (as it already does at the base, for the jar): a file whose own
  // numbers did not change is no written act, and the gate's `moved` asks for one. Each is the post's own, moved by the post's 30 m and no other.
  assert.deepEqual(p.harm.checks.filter((c) => !["lint", "moved"].includes(c.name) && !c.ok), []);
  for (const row of p.harm.checks.find((c) => c.name === "moved").rows) {
    const [, id, x0, y0, x1, y1] = /^(\S+): (\S+),(\S+) -> (\S+),(\S+) \(no act names it\)$/.exec(row) ?? [];
    assert.ok([JAR, NOTICE, WHEEL].some((m) => m.slug === id) && Number(x1) - Number(x0) === 30 && Number(y1) === Number(y0), row);
  }
  for (const m of [NOTICE, WHEEL]) assert.ok(close(folded(m).at, near(m, 150, -40)), `${m.slug} is carried again: ${JSON.stringify(folded(m).at)}`);
  assert.equal(folded(NOTICE).body, words);
  assert.deepEqual(folded(WHEEL).timetable.stops, stops);
  assert.match(readFileSync(fileAt(NOTICE.path), "utf8"), /^version: 3$/m);
});

test("A PARTIAL AMENDMENT BY THE TOWN, which the door fills in from the store's older words: what it said prints, and the town's file keeps the rest", { skip }, async () => {
  const words = "The post opens again on 3 January.";
  edit(NOTICE, (t) => t.replace(/\n[^\n]*\n$/, `\n${words}\n`));
  clean(await settle(), []);
  await amend(NOTICE, { data: { version: 4 } });   // the body sent is the store's, "Invented."
  const p = await settle();
  assert.ok(p.wrote.includes(NOTICE.slug), JSON.stringify(p.wrote));
  assert.deepEqual(p.refused.filter((f) => !refusedAtFirst.includes(f)), []);
  const text = readFileSync(fileAt(NOTICE.path), "utf8");
  assert.match(text, /^version: 4$/m, "the act's own field");
  assert.equal(folded(NOTICE).body, words, "the words it did not change are the file's");
  assert.ok(close(folded(NOTICE).at, near(NOTICE, 150, -40)), "and it stays where it was carried");
});

test("A GENUINELY NEWER ACT STILL COUNTS: the town says new words through the door, and they print over the file's", { skip }, async () => {
  await amend(NOTICE, { body: "Said by the town at the door." });
  await amend(WHEEL, { data: { timetable: { vessel: "the-town/the-post", pace: 45, stops: STOPS.slice(0, 2) } } });
  const p = await settle();
  assert.deepEqual(p.wrote.filter((s) => s.startsWith("the-town/the-")), [NOTICE.slug, WHEEL.slug]);
  assert.equal(folded(NOTICE).body, "Said by the town at the door.");
  assert.deepEqual(folded(WHEEL).timetable, { vessel: "the-town/the-post", pace: 45, stops: STOPS.slice(0, 2) });
});

test("HELD: the town's jar, its words edited in the file, is taken up: it prints in moth's hands with the file's words, and comes back with them", { skip }, async () => {
  edit(JAR, (t) => t.replace("\nInvented.\n", "\nA jar of the town's, for anybody's buttons.\n"));
  await hold("moth", "take", JAR);
  clean(await settle(), [JAR]);
  assert.equal(folded(JAR).held_by, "moth");
  assert.equal(folded(JAR).body, "A jar of the town's, for anybody's buttons.");
  const there = near(POST, 120 + 3, -40 - 2);
  await hold("moth", "drop", JAR, there);
  clean(await settle(), [JAR]);
  assert.ok(close(folded(JAR).at, there));
  assert.equal(folded(JAR).body, "A jar of the town's, for anybody's buttons.");
});

test("NOT THE TOWN'S: a resident's gate, edited by hand in the file, prints from the store when its fence moves, as it always did", { skip }, async () => {
  edit(GATE, (t) => t.replace("\nInvented.\n", "\nWritten in by hand.\n"));
  await amend(FENCE, { at: near(FENCE, 50, 0) });
  const p = await settle();
  assert.deepEqual(p.refused.filter((f) => !refusedAtFirst.includes(f)), []);
  assert.ok(close(folded(GATE).at, near(GATE, 50, 0)));
  assert.equal(folded(GATE).body, "Invented.", "only the town's own file is its word");
});

test("townEditKept weighs each field against the last printed settlement's row", () => {
  const { parseRecord, lossyValues } = { parseRecord: (t) => ({ ...Object.fromEntries(t.split("\n---\n")[0].split("\n").slice(1).map((l) => [l.slice(0, l.indexOf(":")), JSON.parse(l.slice(l.indexOf(":") + 1))])), body: t.split("\n---\n")[1].trim() }), lossyValues: (t) => (t.includes("#") ? [{ key: "x" }] : []) };
  const file = `---\nkind: "sited"\nby: "the-town"\ntier: "market"\nat: {"x":9,"y":9}\nversion: 3\nstatus: "open"\n---\nThe file's words.\n`;
  const P = { slug: "the-town/n", kind: "sited", owner: "the-town", body: "Old.", data: { tier: "constitution", version: 2, status: "open", locked_by: "founder", _fileAt: { x: 1, y: 1 } } };
  const opts = { parseRecord, lossyValues };
  // a derived write since P (the standing): the file's words and version, the store's standing, place and own keys
  const derived = townEditKept({ ...P, data: { ...P.data, tier: "market" } }, P, file, opts);
  assert.deepEqual(derived.fields, ["body", "version"]);
  assert.deepEqual(derived.row.data, { tier: "market", version: 3, status: "open", locked_by: "founder", _fileAt: { x: 1, y: 1 } });
  assert.equal(derived.row.body, "The file's words.");
  // an act since P said a new status and new words: both the act's, the version the file's
  const acted = townEditKept({ ...P, body: "Said at the door.", data: { ...P.data, status: "closed" } }, P, file, opts);
  assert.deepEqual(acted.fields, ["version"]);
  assert.equal(acted.row.body, "Said at the door.");
  assert.equal(acted.row.data.status, "closed");
  // a field the town took out of its file goes out of the row, unless an act said it since
  const without = townEditKept({ ...P, data: { ...P.data, ask: "two buttons" } }, { ...P, data: { ...P.data, ask: "two buttons" } }, file, opts);
  assert.equal("ask" in without.row.data, false);
  // nothing to weigh: no row at P, no file, a file the World's reader would read with a loss, or a file that already says it all
  assert.equal(townEditKept(P, null, file, opts), null);
  assert.equal(townEditKept(P, P, null, opts), null);
  assert.equal(townEditKept(P, P, file.replace("open", "open #1"), opts), null);
  assert.equal(townEditKept({ ...P, body: "The file's words.", data: { ...P.data, version: 3 } }, { ...P, body: "The file's words.", data: { ...P.data, version: 3 } }, file, opts), null);
});
