// world-hydrate-skip-unchanged.test.mjs — THE UNCHANGED WORLD IS LEFT ALONE,
// EXACTLY (the Clocks campaign, POS-1522).
// suite-file-timeout: 400000
//
// The keeping tick hydrates the world graph 96 times a day and the snapshot's
// key, (the newest blessing, the office release), moves about twice. With
// `--seal` the hydration asks the store first and, when it already holds what
// this run would write, parses no mark and writes nothing (src/world-hydrate.mjs
// § THE UNCHANGED WORLD IS LEFT ALONE; world2/tools/graph-ingest.mjs § graphHeld).
//
// On a REAL Postgres (the suite's store), with the REAL hydrator run as the tick
// runs it (the CLI, as law_ingester, lints and gexf on), over the REAL world the
// suite's clone carries, at its newest settlement. The refs this test moves
// (main, one more settlement tag) are its own scratch clone's.
//
//   0  a snapshot written without a seal is never skipped
//   1  a second run at the same key is UNCHANGED: every row of all seven tables
//      is the same row (content, ctid, xmin), the counters do not move, the two
//      .gexf files and the seal are not rewritten, and it finishes while another
//      session holds a lock that excludes every writer
//   2  a FORCED run at the same key writes the same rows, cell for cell, except
//      the stamps of when it ran, and those are named here one by one
//   3  the .gexf files: edited or missing, the hydration runs in full and rewrites them
//   4  a damaged snapshot (a row edited, deleted or added, in any table), a
//      snapshot the office would not load, a seal for another key: none is held;
//      and once it is a day old it is not held either
//   5  main moving ahead of the blessing (meta.candidate_ahead) is not a function
//      of the tag's tree, so it hydrates in full, and so does anything else in
//      STAMPS: three more of them (node_version, world_path, as_of_settlement) are
//      driven through the real CLI, each naming its stamp
//   6  a new blessing hydrates as it always did, beside the old snapshot, untouched
//   7  the deploy window: a seal made within thirty minutes of the office's
//      receipt landing is not believed; the first run clear of it hydrates in full
//
// The flips, each run before its test was committed: make `graphHeld` skip its
// per-table count-and-digest comparison, and 4 goes red at its first damaged row;
// have the hydrator hand `graphHeld` its stamps without node_version, and 5's
// node_version test goes red; with only candidate_ahead and node_version, 5's
// world_path and as_of_settlement tests go red; drop `graphHeld`'s deploy-grace
// check, and 7 goes red (the run thirty-one minutes on reads "unchanged").
//
//   node --test test/world-hydrate-skip-unchanged.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "./helpers/temp-dir.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { worldClone, NO_WORLD, OFFICE_ROOT } from "./fixture-paths.mjs";
import { graphHeld } from "../world2/tools/graph-ingest.mjs";
import { officeNow, readSeal } from "../world2/tools/unchanged-seal.mjs";

const skip = NO_WORLD || false;
const git = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const store = skip ? null : await startStore({ db: "hydrate_skip_unchanged_test" });
after(async () => { await store?.stop(); });
const owner = skip ? null : await store.connect("world2_owner");
after(async () => { await owner?.end(); });

const dir = skip ? null : tempDir("hydrate-skip-");

// ── the fixture ─────────────────────────────────────────────────────────────
// THE WORLD: a clone of the suite's clone that borrows its objects and checks
// nothing out (the hydrator reads the tree AT THE SHA, never the working
// directory; the one directory its first gate looks for is made empty). Its refs
// are this test's to move: main stands ON the newest blessing to begin with.
// THE OFFICE: a fixed copy of this office's src/ (the graph's code half is
// parsed from it, and other suites write into the real tree while this one
// runs: the cli-guard lesson) with the release train's receipt naming its sha.
const OFFICE_SHA = "c1".repeat(20);
function fixture() {
  const clone = worldClone();
  const world = join(dir, "world");
  execFileSync("git", ["clone", "-q", "--shared", "--no-checkout", clone, world], { stdio: "ignore" });
  mkdirSync(join(world, "WORLD", "marks"), { recursive: true });
  const newest = git(world, "for-each-ref", "--format=%(refname:short)", "refs/tags/settlement/").split("\n")
    .map((t) => ({ tag: t, n: Number(/^settlement\/S(\d+)$/.exec(t)?.[1] ?? NaN) })).filter((t) => Number.isFinite(t.n))
    .sort((a, b) => b.n - a.n)[0];
  assert.ok(newest, `the world clone at ${clone} carries no settlement/S<n> tag`);
  const sha = git(world, "rev-parse", `${newest.tag}^{commit}`);
  for (const ref of git(world, "for-each-ref", "--format=%(refname)", "refs/remotes/").split("\n").filter(Boolean)) git(world, "update-ref", "-d", ref);
  git(world, "update-ref", "refs/heads/main", sha);
  const office = join(dir, "office");
  mkdirSync(office);
  cpSync(join(OFFICE_ROOT, "src"), join(office, "src"), { recursive: true });
  writeFileSync(join(office, "release.json"), JSON.stringify({ tag: "release/skip-unchanged-fixture", sha: OFFICE_SHA, deployed_at: "2026-12-10T00:00:00Z" }));
  return { world, office, sha, n: newest.n, tag: newest.tag, parent: git(world, "rev-parse", `${sha}^`), seal: join(office, "world-graph.seal.json") };
}
const fx = skip ? null : fixture();
const GEXF = skip ? [] : ["world-graph.gexf", "world-graph-static.gexf"].map((f) => join(fx.office, f));

// WHEN A RUN STARTED. A seal is believed only if its run started thirty minutes
// clear of the office's release landing on disk (unchanged-seal.mjs § THE DEPLOY
// WINDOW), and this fixture's receipt was written a moment ago. So every run
// names its start (the seam answers only under node --test): two hours on, clear
// of any landing, unless the test is about the window itself (test 7).
const CLEAR = () => new Date(Date.now() + 2 * 3600_000).toISOString();

/** The hydrator, as the keeping tick runs it (deploy/office-world-hydrate.sh), plus whatever the case adds. */
function hydrate(args = [], extraEnv = {}) {
  const u = new URL(store.url("law_ingester"));
  const env = { ...process.env, UNCHANGED_SEAL_STARTED_AT: CLEAR(), TMP: dir, TEMP: dir, TMPDIR: dir,   // a private world cache: another suite's hydration must not prune this one's tree
    PGHOST: u.hostname, PGPORT: u.port, PGUSER: u.username, PGPASSWORD: u.password, PGDATABASE: u.pathname.slice(1), ...extraEnv };
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [join(OFFICE_ROOT, "src", "world-hydrate.mjs"), ...args, "--world", fx.world, "--office", fx.office, "--ref", "blessed", "--to-store"],
    { encoding: "utf8", env, cwd: fx.office, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, seconds: Number(process.hrtime.bigint() - t0) / 1e9 };
}
const sealed = (...more) => hydrate(["--seal", fx.seal, ...more]);

// Every table the hydration writes, every row whole (as jsonb), with its
// physical self beside it: its place (ctid) and the transaction that wrote it
// (xmin). `id` names a row by its table's own key.
const TABLES = {
  world_graphs: ["tag_sha", "office_sha"],
  world_graph_meta: ["tag_sha", "office_sha", "key"],
  world_graph_nodes: ["tag_sha", "office_sha", "id"],
  world_graph_edges: ["tag_sha", "office_sha", "seq"],
  world_graph_geometry: ["tag_sha", "office_sha", "seq"],
  world_graph_lints: ["tag_sha", "office_sha", "lint"],
  world_graph_events: ["tag_sha", "office_sha", "seq"],
};
async function dump() {
  const out = {};
  for (const [t, pk] of Object.entries(TABLES)) {
    const { rows } = await owner.query(`SELECT to_jsonb(r) AS row, ctid::text AS ctid, xmin::text AS xmin FROM ${t} r`);
    out[t] = rows.map((r) => ({ id: pk.map((c) => String(r.row[c])).join("|"), row: r.row, at: `${r.ctid}/${r.xmin}` }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return out;
}
const census = (d) => Object.fromEntries(Object.entries(d).map(([t, rows]) => [t, rows.length]));
const ofKey = (d, sha) => Object.fromEntries(Object.entries(d).map(([t, rows]) => [t, rows.filter((r) => r.row.tag_sha === sha)]));

/** Every cell that differs between two dumps, as `table.column` (meta: `world_graph_meta[<key>]`), and every row only one of them has. */
function differences(a, b) {
  const cells = new Set(), rowsOnlyInOne = [];
  for (const t of Object.keys(TABLES)) {
    const A = new Map(a[t].map((r) => [r.id, r.row])), B = new Map(b[t].map((r) => [r.id, r.row]));
    for (const id of new Set([...A.keys(), ...B.keys()])) {
      if (!A.has(id) || !B.has(id)) { rowsOnlyInOne.push(`${t} ${id}`); continue; }
      for (const col of Object.keys(A.get(id))) {
        if (JSON.stringify(A.get(id)[col]) !== JSON.stringify(B.get(id)[col])) cells.add(t === "world_graph_meta" ? `${t}[${A.get(id).key}]` : `${t}.${col}`);
      }
    }
  }
  return { cells: [...cells].sort(), rowsOnlyInOne };
}

async function counters() {
  for (let i = 0; i < 100; i++) {
    const { rows: [r] } = await owner.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND usename = 'law_ingester'");
    if (r.n === 0) break;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  await owner.query("SELECT pg_stat_clear_snapshot()");
  const { rows } = await owner.query(`SELECT relname, n_tup_ins::int AS ins, n_tup_upd::int AS upd, n_tup_del::int AS del
                                        FROM pg_stat_user_tables WHERE relname = ANY($1) ORDER BY relname`, [Object.keys(TABLES)]);
  return Object.fromEntries(rows.map((r) => [r.relname, { ins: r.ins, upd: r.upd, del: r.del }]));
}

const fileMark = (path) => { const b = readFileSync(path); return { bytes: b.length, sha256: createHash("sha256").update(b).digest("hex"), mtimeMs: statSync(path).mtimeMs }; };

// The stamps the store's snapshot carries at a key: what `graphHeld` holds a run's own STAMPS to.
const STAMP_KEYS = ["world_ref", "as_of_settlement", "candidate_ahead", "canon_disclosed", "world_path", "world_tree_path", "office_path", "node_version"];
const stampsOf = (d, sha) => Object.fromEntries(d.world_graph_meta.filter((r) => r.row.tag_sha === sha && STAMP_KEYS.includes(r.row.key)).map((r) => [r.row.key, r.row.value]));
const asPen = async (fn) => { const c = await store.connect("law_ingester"); try { return await fn(c); } finally { await c.end(); } };
const heldNow = (stamps, over = {}) => asPen((c) => graphHeld(c, { tagSha: fx.sha, officeSha: OFFICE_SHA, stamps, seal: readSeal(fx.seal), landedMs: officeNow(fx.office).landedMs, ...over }));

let held = null;   // the store as the sealed hydration left it

test("0 · a snapshot written without a seal is never skipped: the first sealed run hydrates in full and leaves the seal", { skip, timeout: 175_000 }, async (t) => {
  const plain = hydrate();
  assert.equal(plain.status, 0, plain.stderr.slice(-600));
  assert.match(plain.stdout, /^hydrated the store \(S\d+ [0-9a-f]{12}\)/m);
  assert.equal(existsSync(fx.seal), false, "a run that was handed no seal left one");
  const first = await dump();
  assert.equal(first.world_graphs.length, 1);
  assert.deepEqual([first.world_graphs[0].row.tag_sha, first.world_graphs[0].row.office_sha, first.world_graphs[0].row.settlement], [fx.sha, OFFICE_SHA, fx.n]);

  const r = sealed();
  assert.equal(r.status, 0, r.stderr.slice(-600));
  assert.match(r.stdout, /^hydrating in full: there is no seal/m);
  assert.match(r.stdout, /^hydrated the store /m);
  held = await dump();
  assert.ok(held.world_graph_nodes.length > 100 && held.world_graph_edges.length > 100, "a real world graph");
  assert.ok(held.world_graph_nodes.every((n, i) => n.at !== first.world_graph_nodes[i]?.at), "the sealed run rewrote the snapshot the unsealed run left");
  const seal = readSeal(fx.seal);
  assert.deepEqual([seal.tag_sha, seal.office_sha, seal.settlement], [fx.sha, OFFICE_SHA, fx.n]);
  for (const table of Object.keys(TABLES).filter((x) => x !== "world_graphs")) assert.equal(seal.tables[table].rows, held[table].length, `the seal's count of ${table}`);
  assert.deepEqual(seal.gexf.map((g) => g.file), ["world-graph.gexf", "world-graph-static.gexf"]);
  for (const [i, path] of GEXF.entries()) assert.equal(seal.gexf[i].sha256, fileMark(path).sha256, "the seal names the .gexf bytes this hydration wrote");
  t.diagnostic(`${fx.tag} ${fx.sha.slice(0, 12)}: ${JSON.stringify(census(held))}; a full hydration took ${plain.seconds.toFixed(1)} s, then ${r.seconds.toFixed(1)} s`);
});

test("1 · a second run at the same key is UNCHANGED: no row of any table is touched, the .gexf files and the seal are left, no write lock is taken", { skip, timeout: 175_000 }, async (t) => {
  const before = await dump();
  const counted = await counters();
  const old = new Date("2026-01-01T00:00:00Z");
  for (const path of [...GEXF, fx.seal]) utimesSync(path, old, old);   // so "not rewritten" does not rest on the clock's grain
  const files = [...GEXF, fx.seal].map(fileMark);
  // SHARE excludes every writer (INSERT, UPDATE and DELETE need ROW EXCLUSIVE) and lets a reader through.
  const locker = await store.connect("world2_owner");
  let r;
  try {
    await locker.query("BEGIN");
    await locker.query(`LOCK TABLE ${Object.keys(TABLES).join(", ")} IN SHARE MODE`);
    // THE CONTROL: under this lock the pen's own role cannot write these tables at all
    await asPen(async (c) => {
      await c.query("SET lock_timeout = '500ms'");
      await assert.rejects(c.query("DELETE FROM world_graphs WHERE tag_sha = 'no-such-snapshot'"), /lock timeout/, "the lock did not exclude the pen's writes: it proves nothing");
    });
    r = sealed();
  } finally { await locker.query("ROLLBACK"); await locker.end(); }
  assert.equal(r.status, 0, r.stderr.slice(-600));
  assert.match(r.stdout, new RegExp(`^unchanged: the store already holds the world graph for S${fx.n} ${fx.sha.slice(0, 12)} · office ${OFFICE_SHA.slice(0, 12)} `));
  assert.doesNotMatch(r.stdout, /^hydrated /m, "a run that wrote nothing said it hydrated");
  assert.deepEqual(await dump(), before, "a row changed: content, place or writing transaction");
  assert.deepEqual(await counters(), counted, "a table's insert/update/delete counters moved on a run that should have written nothing");
  assert.deepEqual([...GEXF, fx.seal].map(fileMark), files, "a .gexf file or the seal was rewritten (bytes or mtime moved)");
  t.diagnostic(`an UNCHANGED hydration took ${r.seconds.toFixed(1)} s`);
});

test("2 · a FORCED run at the same key writes the same rows, cell for cell, except the stamps of when it ran", { skip, timeout: 175_000 }, async (t) => {
  const before = await dump();
  const counted = await counters();
  const sealBefore = readSeal(fx.seal);
  const r = sealed("--force");
  assert.equal(r.status, 0, r.stderr.slice(-600));
  assert.match(r.stdout, /^--force: hydrating in full without asking the seal/m);
  assert.match(r.stdout, /^hydrated the store /m);
  const after_ = await dump();
  const d = differences(before, after_);
  assert.deepEqual(d.rowsOnlyInOne, [], "the rewrite has a row the standing snapshot lacked, or lacks one it had");
  // EVERYTHING a rewrite at the same key moves. Each is a stamp of WHEN the run ran, and nothing else may differ:
  //   world_graphs.built_at           the snapshot's own stamp (DEFAULT now())
  //   world_graph_meta[hydrated_at]   the hydration's clock
  //   world_graph_lints.hydrated_at   the same instant, on each finding
  //   world_graph_meta[lint_delta]    its account of the run before it (previous_hydrated_at), asserted below
  const allowed = ["world_graph_lints.hydrated_at", "world_graph_meta[hydrated_at]", "world_graph_meta[lint_delta]", "world_graphs.built_at"];
  assert.deepEqual(d.cells.filter((c) => !allowed.includes(c)), [], "a rewrite at the same key changed something that is not a stamp of when it ran: the skip is not exact");
  const delta = (dmp) => JSON.parse(dmp.world_graph_meta.find((m) => m.row.key === "lint_delta").row.value);
  const { previous_hydrated_at: _a, ...wasDelta } = delta(before), { previous_hydrated_at: _b, ...nowDelta } = delta(after_);
  assert.deepEqual(nowDelta, wasDelta, "lint_delta differs by more than the time of the run before");
  assert.deepEqual(nowDelta.changed, [], "a snapshot compared with itself reports no lint moving");
  assert.ok(after_.world_graph_nodes.every((n, i) => n.at !== before.world_graph_nodes[i].at), "the control: a rewrite gives every row a new writing transaction");
  const now = await counters();
  const moved = Object.fromEntries(Object.keys(TABLES).map((x) => [x, { del: now[x].del - counted[x].del, ins: now[x].ins - counted[x].ins }]));
  for (const x of Object.keys(TABLES)) assert.deepEqual(moved[x], { del: before[x].length, ins: before[x].length }, `a rewrite deletes and inserts every row of ${x}`);
  const seal = readSeal(fx.seal);
  for (const x of ["world_graph_nodes", "world_graph_edges", "world_graph_geometry", "world_graph_events"]) {
    assert.deepEqual(seal.tables[x], sealBefore.tables[x], `the same rows of ${x} seal to the same digest`);
  }
  held = after_;
  const total = Object.values(census(before)).reduce((a, b) => a + b, 0);
  t.diagnostic(`a rewrite deletes ${total} rows and inserts ${total} (${JSON.stringify(census(before))}), and took ${r.seconds.toFixed(1)} s`);
});

test("3 · the .gexf files are this key's or they are rewritten: edited or missing, the hydration runs in full", { skip, timeout: 175_000 }, async () => {
  const good = GEXF.map((p) => fileMark(p).sha256);
  writeFileSync(GEXF[0], `${readFileSync(GEXF[0], "utf8")}<!-- not what the hydration wrote -->`);
  rmSync(GEXF[1]);
  const r = sealed();
  assert.equal(r.status, 0, r.stderr.slice(-600));
  assert.match(r.stdout, /^hydrating in full: the \.gexf files beside the office are not the ones the sealed hydration wrote/m);
  assert.deepEqual(GEXF.map((p) => fileMark(p).sha256), good, "the full run did not put the two .gexf files back as they were");
  assert.match(sealed().stdout, /^unchanged: /, "and the run after it is left alone");
  held = await dump();
});

test("4 · a damaged snapshot, a snapshot the office would not load, another key's seal, and a day's age are never held", { skip, timeout: 175_000 }, async () => {
  const stamps = stampsOf(held, fx.sha);
  assert.deepEqual(Object.keys(stamps).sort(), [...STAMP_KEYS].sort());
  assert.equal((await heldNow(stamps)).held, true, "the premise: the store is held before it is touched");
  const at = [fx.sha, OFFICE_SHA];

  // a day's age (unchanged-seal.mjs § FULL_RUN_HOURS)
  await owner.query("UPDATE world_graphs SET built_at = now() - interval '23 hours' WHERE tag_sha = $1 AND office_sha = $2", at);
  assert.equal((await heldNow(stamps)).held, true, "23 hours is inside the day");
  await owner.query("UPDATE world_graphs SET built_at = now() - interval '25 hours' WHERE tag_sha = $1 AND office_sha = $2", at);
  assert.match((await heldNow(stamps)).why, /^the snapshot was built \S+, more than 24 hours ago$/);
  await owner.query("UPDATE world_graphs SET built_at = now() WHERE tag_sha = $1 AND office_sha = $2", at);

  // a snapshot the office would not load: a newer one stands in front of it (a release rolled back)
  await owner.query("INSERT INTO world_graphs (tag_sha, office_sha, settlement) VALUES ('another-world', 'another-office', $1)", [fx.n + 1000]);
  assert.match((await heldNow(stamps)).why, /not the store's newest snapshot, the one the office loads/);
  await owner.query("DELETE FROM world_graphs WHERE tag_sha = 'another-world'");
  assert.equal((await heldNow(stamps)).held, true);

  // the seal: another key's, edited, or none
  const seal = readSeal(fx.seal);
  assert.match((await heldNow(stamps, { officeSha: "d".repeat(40) })).why, /^the seal is for world /);
  assert.match((await heldNow(stamps, { seal: null })).why, /there is no seal/);
  assert.match((await heldNow(stamps, { seal: { ...seal, settlement: fx.n + 1 } })).why, /filed under settlement/);
  assert.match((await heldNow(stamps, { seal: { ...seal, tables: { ...seal.tables, world_graph_edges: { ...seal.tables.world_graph_edges, digest: "0".repeat(32) } } } })).why, /^world_graph_edges holds/);

  // DAMAGE, one table at a time, last table first, so each answer names the table just touched
  await owner.query("INSERT INTO world_graph_events (tag_sha, office_sha, seq, at, actor, type, payload) VALUES ($1, $2, 999999, '2026-01-01T00:00:00Z', 'nobody', 'departure', '{}')", at);
  assert.match((await heldNow(stamps)).why, /^world_graph_events holds \d+ rows/, "an added row passed as unchanged");
  await owner.query("UPDATE world_graph_lints SET verdict = 'GREEN-BY-HAND' WHERE tag_sha = $1 AND office_sha = $2 AND ord = 0", at);
  assert.match((await heldNow(stamps)).why, /^world_graph_lints holds/, "an edited verdict passed as unchanged");
  await owner.query("DELETE FROM world_graph_geometry WHERE tag_sha = $1 AND office_sha = $2 AND seq = (SELECT max(seq) FROM world_graph_geometry WHERE tag_sha = $1 AND office_sha = $2)", at);
  assert.match((await heldNow(stamps)).why, /^world_graph_geometry holds/, "a deleted row passed as unchanged");
  await owner.query("UPDATE world_graph_edges SET dst = 'somewhere-else' WHERE tag_sha = $1 AND office_sha = $2 AND seq = (SELECT min(seq) FROM world_graph_edges WHERE tag_sha = $1 AND office_sha = $2)", at);
  assert.match((await heldNow(stamps)).why, /^world_graph_edges holds/);
  await owner.query("UPDATE world_graph_nodes SET props = '{}' WHERE tag_sha = $1 AND office_sha = $2 AND ord = 0", at);
  assert.match((await heldNow(stamps)).why, /^world_graph_nodes holds/, "an edited node passed as unchanged");
  await owner.query("UPDATE world_graph_meta SET value = 'FAILED: by hand' WHERE tag_sha = $1 AND office_sha = $2 AND key = 'hydration_status'", at);
  assert.match((await heldNow(stamps)).why, /^world_graph_meta holds/);

  // and the hydration itself finds it and writes the snapshot whole
  const r = sealed();
  assert.equal(r.status, 0, r.stderr.slice(-600));
  assert.match(r.stdout, /^hydrating in full: world_graph_meta holds \d+ rows \(digest [0-9a-f]{32}\) and the sealed write left/m);
  const healed = await dump();
  const d = differences(held, healed);
  assert.deepEqual(d.rowsOnlyInOne, []);
  assert.deepEqual(d.cells.filter((c) => !["world_graph_lints.hydrated_at", "world_graph_meta[hydrated_at]", "world_graph_meta[lint_delta]", "world_graphs.built_at"].includes(c)), [],
    "the damage was not written out whole");
  assert.equal((await heldNow(stampsOf(healed, fx.sha))).held, true);
  held = healed;
});

test("5 · what is not a function of the tag's tree is held to the run's own stamps: main moving ahead of the blessing hydrates in full", { skip, timeout: 175_000 }, async () => {
  const stamps = stampsOf(held, fx.sha);
  assert.equal(stamps.candidate_ahead, "", "the fixture's main stands on the blessing");
  for (const key of STAMP_KEYS) {
    const v = await heldNow({ ...stamps, [key]: `${stamps[key]}-moved` });
    assert.equal(v.held, false, `a run that would stamp another ${key} was held`);
    assert.match(v.why, new RegExp(`^meta\\.${key} would be `));
  }
  // The crossing's candidate lands on main; the blessing has not moved. Same key, another candidate_ahead.
  git(fx.world, "update-ref", "refs/heads/main", fx.parent);
  const r = sealed();
  assert.equal(r.status, 0, r.stderr.slice(-600));
  assert.match(r.stdout, new RegExp(`^hydrating in full: meta\\.candidate_ahead would be "${fx.parent}" and the snapshot says ""`, "m"));
  const after_ = await dump();
  assert.equal(stampsOf(after_, fx.sha).candidate_ahead, fx.parent, "the snapshot says where main stands, as a rewrite always made it say");
  assert.deepEqual(differences(held, after_).cells.filter((c) => !["world_graph_lints.hydrated_at", "world_graph_meta[hydrated_at]", "world_graph_meta[lint_delta]", "world_graphs.built_at"].includes(c)),
    ["world_graph_meta[candidate_ahead]", "world_graph_meta[gates]"], "main moving changed more of the snapshot than the stamp that names it and the world-git gate's sentence, which quotes it");
  assert.match(sealed().stdout, /^unchanged: /, "and with main where the snapshot says it is, the next run is left alone");
  held = after_;
});

// THE HYDRATOR ITSELF, stamp by stamp (the review's finding 2). The loop above proves `graphHeld` refuses whatever stamp it is
// handed; it does not prove the hydrator hands them over. So here the STORE is made to say something else in one meta row, and
// the real CLI is run: it must refuse the skip and name the stamp it would have written differently. One of each sort: what the
// machine is (node_version), where things are (world_path), and what the clone's refs say (as_of_settlement). `graphHeld` asks
// the stamps before the digests, so the line names the stamp and not the meta table the edit also moved.
for (const key of ["node_version", "world_path", "as_of_settlement"]) {
  test(`5 · the hydrator holds the store to its own ${key}: a snapshot that says another is hydrated in full, and the line names the stamp`, { skip, timeout: 175_000 }, async () => {
    const mine = stampsOf(held, fx.sha)[key];
    const { rowCount } = await owner.query("UPDATE world_graph_meta SET value = $4 WHERE tag_sha = $1 AND office_sha = $2 AND key = $3", [fx.sha, OFFICE_SHA, key, `${mine}-as-another-run-left-it`]);
    assert.equal(rowCount, 1);
    const r = sealed();
    assert.equal(r.status, 0, r.stderr.slice(-600));
    assert.ok(r.stdout.split("\n").includes(`hydrating in full: meta.${key} would be ${JSON.stringify(mine)} and the snapshot says ${JSON.stringify(`${mine}-as-another-run-left-it`)}`),
      `the hydrator did not refuse the skip on ${key}: ${r.stdout.split("\n").slice(0, 2).join(" / ")}`);
    const after_ = await dump();
    assert.equal(stampsOf(after_, fx.sha)[key], mine, "the full run wrote the stamp this run would write");
    held = after_;
  });
}

test("6 · a new blessing hydrates as it always did: a new snapshot beside the old one, which is not touched", { skip, timeout: 175_000 }, async () => {
  // The keeper blesses the next settlement: here, the commit before the last one, under the next number.
  git(fx.world, "tag", `settlement/S${fx.n + 1}`, fx.parent);
  const r = sealed();
  assert.equal(r.status, 0, r.stderr.slice(-600));
  assert.match(r.stdout, new RegExp(`^hydrating in full: the seal is for world ${fx.sha.slice(0, 12)} · office ${OFFICE_SHA.slice(0, 12)}, not ${fx.parent.slice(0, 12)} `, "m"));
  const after_ = await dump();
  assert.deepEqual(after_.world_graphs.map((g) => [g.row.tag_sha, g.row.settlement]).sort(), [[fx.sha, fx.n], [fx.parent, fx.n + 1]].sort(), "two snapshots: the old blessing's and the new one's");
  assert.deepEqual(ofKey(after_, fx.sha), ofKey(held, fx.sha), "the old snapshot's rows were rewritten by a hydration at another key");
  const seal = readSeal(fx.seal);
  assert.deepEqual([seal.tag_sha, seal.settlement], [fx.parent, fx.n + 1], "the seal is the new snapshot's");
  const again = sealed();
  assert.match(again.stdout, new RegExp(`^unchanged: the store already holds the world graph for S${fx.n + 1} ${fx.parent.slice(0, 12)} `));
  assert.deepEqual(await dump(), after_);
});

test("7 · the deploy window: a snapshot sealed while a release was landing is not believed; the first run thirty minutes clear of it hydrates in full, and the next is left alone", { skip, timeout: 175_000 }, async () => {
  // The release train copies the receipt before the code (unchanged-seal.mjs § THE DEPLOY WINDOW). The receipt lands again:
  // the same commit here, since what is held is that the hydrator reads the landing off the disk and the start off the run.
  writeFileSync(join(fx.office, "release.json"), readFileSync(join(fx.office, "release.json")));
  const landed = officeNow(fx.office).landedMs;
  assert.ok(Math.abs(landed - Date.now()) < 120_000, "the receipt's landing is this disk's own time for it");
  const at = (minute) => ({ UNCHANGED_SEAL_STARTED_AT: new Date(landed + minute * 60_000).toISOString() });
  const run = (minute, ...more) => hydrate(["--seal", fx.seal, ...more], at(minute));
  // a tick fires one minute into the copy and writes (forced here: the seal before it was made long clear of this landing)
  const inWindow = run(1, "--force");
  assert.equal(inWindow.status, 0, inWindow.stderr.slice(-600));
  assert.equal(readSeal(fx.seal).started_at, at(1).UNCHANGED_SEAL_STARTED_AT, "the seal says when its run started");
  const before = await dump();
  // thirty-one minutes after the landing: the seal on disk is from inside the window, so this run does not believe it
  const past = run(31);
  assert.equal(past.status, 0, past.stderr.slice(-600));
  assert.match(past.stdout, /^hydrating in full: the seal's run started \S+, less than 30 minutes after this office's release landed on disk \(\S+\): a deploy may still have been copying code under it$/m);
  const after_ = await dump();
  const [was, now] = [before, after_].map((d) => ofKey(d, fx.parent).world_graph_nodes);
  assert.ok(now.length > 100 && now.every((n, i) => n.at !== was[i].at), "the run past the grace rewrote the snapshot");
  // and the run after it holds a seal made clear of the deploy
  assert.match(run(45).stdout, /^unchanged: /);
  assert.deepEqual(await dump(), after_);
});
