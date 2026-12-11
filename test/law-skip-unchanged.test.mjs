// law-skip-unchanged.test.mjs — THE UNCHANGED LAW IS LEFT ALONE, EXACTLY (the
// Clocks campaign, POS-1522).
//
// The law unit fires 96 times a day for an input, the newest settlement, that
// moves twice. With `--seal` the pen asks the store first and, when it already
// holds this law, derives nothing and writes nothing (world2/tools/law-ingest.mjs
// § THE SEAL; world2/tools/unchanged-seal.mjs). The claim is exact, so the test
// is: a REAL Postgres (the suite's store), the REAL pen run as the unit runs it
// (the CLI, as law_ingester), and a REAL world checkout at the newest settlement
// tag the suite's world clone carries, read by the world's own parser.
//
//   1  a second run at the same sha is UNCHANGED: every row of both tables the
//      pen writes is the same row (content, ctid, xmin, ingested_at), the tables'
//      insert/update/delete counters do not move, and it finishes while another
//      session holds a lock that excludes every writer
//   2  a FORCED run at the same sha writes rows equal to the ones already there:
//      what the skip left is what a rewrite leaves
//   3  a NEW sha ingests as it always did, and the old sha's rows are not touched
//   4  a damaged projection (a row edited, rows deleted, a row added), a missing
//      pin, a seal that is edited or another office's: none is skipped; each is
//      found and written whole
//   5  a day after the last full write, the pen writes in full whatever the seal says
//   6  without `--seal` every run rewrites: a caller that was not changed sees no change
//
// The flip, run before this file was committed: make `lawHeld` answer held
// whenever the head names the sha (drop the digest comparison), and 4 goes red
// ("an edited row passed as unchanged"), and 5 after it, which starts from the
// store 4 leaves.
//
//   node --test test/law-skip-unchanged.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "./helpers/temp-dir.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { worldClone, NO_WORLD, OFFICE_ROOT } from "./fixture-paths.mjs";
import { LAW_REPO_KEY, lawHeld, officeSha } from "../world2/tools/law-ingest.mjs";
import { FULL_RUN_HOURS, readSeal } from "../world2/tools/unchanged-seal.mjs";

const skip = NO_WORLD || false;
const git = (repo, ...args) => execFileSync("git", ["-C", repo, "-c", "core.longpaths=true", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// ── the fixture: one store, one checkout at the newest settlement ───────────
const store = skip ? null : await startStore({ db: "law_skip_unchanged_test" });
after(async () => { await store?.stop(); });

const dir = skip ? null : tempDir("law-skip-");
const SEAL = skip ? null : join(dir, "state", "ingest-law.seal.json");
const OFFICE_SHA = skip ? null : officeSha();

/** A checkout of the world at its newest settlement tag: only what the pen reads (WORLD/, tools/, LOGOS/, the root files). */
function settlementCheckout() {
  const clone = worldClone();
  const newest = git(clone, "for-each-ref", "--format=%(refname:short)", "refs/tags/settlement/").split("\n")
    .map((t) => ({ tag: t, n: Number(/^settlement\/S(\d+)$/.exec(t)?.[1] ?? NaN) })).filter((t) => Number.isFinite(t.n))
    .sort((a, b) => b.n - a.n)[0];
  assert.ok(newest, `the world clone at ${clone} carries no settlement/S<n> tag`);
  const sha = git(clone, "rev-parse", `${newest.tag}^{commit}`);
  const at = join(dir, "world");
  execFileSync("git", ["-c", "core.longpaths=true", "clone", "-q", "--shared", "--no-checkout", clone, at], { stdio: "ignore" });
  git(at, "config", "core.longpaths", "true");
  git(at, "config", "user.name", "skip-unchanged-fixture");
  git(at, "config", "user.email", "fixture@postmark.invalid");
  git(at, "sparse-checkout", "set", "--no-cone", "/*", "!/*/", "/WORLD/", "/tools/", "/LOGOS/");
  git(at, "-c", "advice.detachedHead=false", "checkout", "-q", sha);
  return { repo: at, sha, tag: newest.tag };
}
const world = skip ? null : settlementCheckout();

/** The pen, as the law unit runs it: the CLI, connecting as law_ingester through PG*. */
function pen(args, extraEnv = {}) {
  const u = new URL(store.url("law_ingester"));
  const env = { ...process.env, PGHOST: u.hostname, PGPORT: u.port, PGUSER: u.username, PGPASSWORD: u.password, PGDATABASE: u.pathname.slice(1), ...extraEnv };
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [join(OFFICE_ROOT, "world2", "tools", "law-ingest.mjs"), ...args], { encoding: "utf8", env, cwd: OFFICE_ROOT });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, seconds: Number(process.hrtime.bigint() - t0) / 1e9 };
}
const ingest = (sha, ...more) => pen(["--law-repo", world.repo, "--sha", sha, "--seal", SEAL, ...more]);

const owner = skip ? null : await store.connect("world2_owner");
after(async () => { await owner?.end(); });

// Both tables the pen writes, every row, in one fixed order. `content` is what a
// row says. `law` and `heads` are the rows whole, with their physical selves:
// the place (ctid), the transaction that wrote them (xmin) and their own stamp.
// A rewrite keeps the first and moves the second.
async function dump() {
  const law = (await owner.query(`SELECT law_sha, kind, key, path, data::text AS data, ingested_at, ctid::text AS ctid, xmin::text AS xmin
                                    FROM law_projection ORDER BY law_sha, kind COLLATE "C", key COLLATE "C"`)).rows;
  const heads = (await owner.query("SELECT repo, sha, ingested_at, ctid::text AS ctid, xmin::text AS xmin FROM projection_heads ORDER BY repo")).rows;
  const content = (r) => ({ law_sha: r.law_sha, kind: r.kind, key: r.key, path: r.path, data: r.data });
  return {
    law, heads,
    content: law.map(content),
    head: heads.find((h) => h.repo === LAW_REPO_KEY) ?? null,
  };
}

// The tables' own counters, once the pen's session has gone (a backend flushes
// its counts as it exits) and with this session's cached view dropped.
async function counters() {
  for (let i = 0; i < 100; i++) {
    const { rows: [r] } = await owner.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND usename = 'law_ingester'");
    if (r.n === 0) break;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  await owner.query("SELECT pg_stat_clear_snapshot()");
  const { rows } = await owner.query(`SELECT relname, n_tup_ins::int AS ins, n_tup_upd::int AS upd, n_tup_del::int AS del
                                        FROM pg_stat_user_tables WHERE relname IN ('law_projection', 'projection_heads') ORDER BY relname`);
  return Object.fromEntries(rows.map((r) => [r.relname, { ins: r.ins, upd: r.upd, del: r.del }]));
}

const asPen = async (fn) => { const c = await store.connect("law_ingester"); try { return await fn(c); } finally { await c.end(); } };
const heldNow = (lawSha, over = {}) => asPen((c) => lawHeld(c, { lawSha, seal: readSeal(SEAL), derivedBy: OFFICE_SHA, ...over }));

let first = null;   // the store as the first ingest left it
let law = skip ? null : world.sha;   // the law the store is at: the settlement's, then (from test 3) the one after it

test("the first sealed run ingests the settlement's law and leaves a seal that says what it wrote", { skip }, async (t) => {
  assert.match(OFFICE_SHA ?? "", /^[0-9a-f]{40}$/, "this office can name its own commit (a checkout, or a release.json): without it nothing is ever held");
  assert.equal(existsSync(SEAL), false);
  const r = ingest(world.sha);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^ingested law ${world.sha}`), "the first run is an ingest");
  assert.match(r.stderr, /\[law-ingest\] writing in full: there is no seal/);
  first = await dump();
  assert.ok(first.law.length > 100, `a real law has more than ${first.law.length} rows`);
  assert.ok(first.law.every((row) => row.law_sha === world.sha));
  assert.equal(first.head.sha, world.sha, "the clearing's pin is on the law");
  const seal = readSeal(SEAL);
  assert.deepEqual({ law_sha: seal.law_sha, derived_by: seal.derived_by, rows: seal.rows }, { law_sha: world.sha, derived_by: OFFICE_SHA, rows: first.law.length });
  assert.match(seal.digest, /^[0-9a-f]{32}$/);
  t.diagnostic(`${world.tag} ${world.sha.slice(0, 12)}: ${first.law.length} law_projection rows; the first ingest took ${r.seconds.toFixed(2)} s`);
});

test("1 · a second run at the same sha is UNCHANGED: no row of either table is touched, and no write lock is taken", { skip, timeout: 170_000 }, async (t) => {
  const before = await dump();
  const counted = await counters();
  // A lock that excludes every writer (INSERT, UPDATE and DELETE all need ROW
  // EXCLUSIVE, which SHARE refuses) and lets a reader through. Held by another
  // session for the whole of the run: a run that finishes under it wrote nothing.
  const locker = await store.connect("world2_owner");
  try {
    await locker.query("BEGIN");
    await locker.query("LOCK TABLE law_projection, projection_heads IN SHARE MODE");
    const r = ingest(world.sha);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`^\\[law-ingest\\] UNCHANGED — the store already holds the law at ${world.sha}: ${first.law.length} rows`));
    assert.match(r.stdout, new RegExp(`\\n  projection_heads\\['world-law'\\] = ${world.sha}$`, "m"), "the line the unit's script reads the pin from");
    assert.doesNotMatch(r.stdout, /ingested law/, "a run that wrote nothing said it ingested");
    // the same question with no checkout at all, as the unit asks it before it refreshes one
    const asked = pen(["--holds", world.sha, "--seal", SEAL]);
    assert.equal(asked.status, 0, asked.stderr);
    assert.match(asked.stdout, /^\[law-ingest\] UNCHANGED — /);
    // THE CONTROL: under the same lock a rewrite cannot finish, so the lock is real and the two runs above took none like it
    const forced = pen(["--law-repo", world.repo, "--sha", world.sha, "--seal", SEAL, "--force"], { PGOPTIONS: "-c lock_timeout=2000" });
    assert.notEqual(forced.status, 0, "a forced rewrite finished while every writer was locked out: the lock proves nothing");
    assert.match(forced.stderr, /lock timeout/, `the rewrite failed for another reason: ${forced.stderr.slice(-300)}`);
    t.diagnostic(`an UNCHANGED run took ${r.seconds.toFixed(2)} s; the question alone (--holds) ${asked.seconds.toFixed(2)} s`);
  } finally { await locker.query("ROLLBACK"); await locker.end(); }
  const after_ = await dump();
  assert.deepEqual(after_.law, before.law, "a law_projection row changed: content, place, writing transaction or stamp");
  assert.deepEqual(after_.heads, before.heads, "the pin row changed: an UNCHANGED run must not move even its ingested_at");
  assert.deepEqual(await counters(), counted, "the tables' insert/update/delete counters moved on runs that should have written nothing");
});

test("2 · a FORCED run at the same sha writes rows equal to the ones already there (what the skip left is what a rewrite leaves)", { skip }, async (t) => {
  const before = await dump();
  const counted = await counters();
  const sealBefore = readSeal(SEAL);
  const r = ingest(world.sha, "--force");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^ingested law ${world.sha}`));
  const after_ = await dump();
  assert.deepEqual(after_.content, before.content, "the rewrite's rows are not the rows the skip left standing");
  assert.equal(after_.head.sha, before.head.sha);
  assert.ok(after_.law.every((row, i) => row.xmin !== before.law[i].xmin), "the control: a rewrite gives every row a new writing transaction, which is what test 1 did not see");
  assert.ok(new Date(after_.head.ingested_at) > new Date(before.head.ingested_at), "a real ingest moves ingested_at");
  const now = await counters();
  assert.equal(now.law_projection.del - counted.law_projection.del, before.law.length, "a rewrite deletes every row of the sha");
  assert.equal(now.law_projection.ins - counted.law_projection.ins, before.law.length, "and inserts every row again");
  const seal = readSeal(SEAL);
  assert.deepEqual([seal.rows, seal.digest], [sealBefore.rows, sealBefore.digest], "the same rows seal to the same digest");
  t.diagnostic(`a rewrite deletes ${before.law.length} rows and inserts ${before.law.length}, and took ${r.seconds.toFixed(2)} s`);
});

test("3 · a NEW sha ingests as it always did: its rows are written, the pin moves, and the old sha's rows are not touched", { skip }, async () => {
  const before = await dump();
  // The next settlement's law: one more household on the roster (43 of the last 60 settlements touched this file).
  const file = join(world.repo, "WORLD", "households.json");
  const doc = JSON.parse(readFileSync(file, "utf8"));
  doc.households["zz-skip-unchanged-fixture"] = "solo:zz-skip-unchanged-fixture";
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  git(world.repo, "add", "-A");
  git(world.repo, "commit", "-q", "-m", "the next settlement (skip-unchanged fixture)");
  const next = git(world.repo, "rev-parse", "HEAD");

  const asked = pen(["--holds", next, "--seal", SEAL]);
  assert.equal(asked.status, 3, `a law the store has never seen is to be written: ${asked.stdout}${asked.stderr}`);
  assert.match(asked.stderr, /is to be written: the seal is for the law at/);

  const r = ingest(next);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^ingested law ${next}`));
  const after_ = await dump();
  assert.equal(after_.head.sha, next, "the pin moved to the new settlement's law");
  const rowsOf = (d, sha) => d.law.filter((row) => row.law_sha === sha);
  assert.deepEqual(rowsOf(after_, world.sha), rowsOf(before, world.sha), "the old law's rows were rewritten by a run for another sha");
  assert.equal(rowsOf(after_, next).length, rowsOf(before, world.sha).length + 1, "the new law is the old one and one roster row");
  assert.ok(rowsOf(after_, next).some((row) => row.kind === "roster" && row.key === "zz-skip-unchanged-fixture"));
  assert.equal(readSeal(SEAL).law_sha, next, "the seal is the new law's");
  assert.match(ingest(next).stdout, new RegExp(`^\\[law-ingest\\] UNCHANGED — the store already holds the law at ${next}`));
  assert.equal(pen(["--holds", world.sha, "--seal", SEAL]).status, 3, "the law before it is no longer the one the store is held to");
  law = next;
});

test("4 · a damaged projection, a missing pin, and a seal that is not this run's are never skipped", { skip, timeout: 170_000 }, async () => {
  const good = await dump();
  assert.equal((await heldNow(law)).held, true, "the premise: the store is held before it is damaged");

  // a row EDITED: the equality falsifier's own red-proof (falsifier-projection-equality.mjs § IT MUST BE ABLE TO FAIL)
  const klass = good.law.find((row) => row.kind === "class");
  await owner.query("UPDATE law_projection SET data = '{}'::jsonb WHERE law_sha = $1 AND kind = 'class' AND key = $2", [law, klass.key]);
  const edited = await heldNow(law);
  assert.equal(edited.held, false, "an edited row passed as unchanged");
  assert.match(edited.why, /law_projection holds \d+ rows \(digest [0-9a-f]{32}\) for this law and the sealed write left/);
  const healed = ingest(law);
  assert.equal(healed.status, 0, healed.stderr);
  assert.match(healed.stdout, /^ingested law /, "the damage was found and the law written whole");
  assert.deepEqual((await dump()).content, good.content, "the red-proof restores itself by running again");

  // rows DELETED, and a row ADDED: found by the same question, healed by one run
  await owner.query("DELETE FROM law_projection WHERE law_sha = $1 AND kind = 'grant' AND key IN (SELECT key FROM law_projection WHERE law_sha = $1 AND kind = 'grant' ORDER BY key LIMIT 3)", [law]);
  assert.equal((await heldNow(law)).held, false, "three deleted rows passed as unchanged");
  await owner.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'class', 'nowhere', 'zz-not-in-the-law', '{}')", [law]);
  assert.equal((await heldNow(law)).held, false, "an added row passed as unchanged");
  assert.equal(ingest(law).status, 0);
  assert.deepEqual((await dump()).content, good.content);

  // the seal itself: edited, or left by another office release
  const seal = readSeal(SEAL);
  assert.equal((await heldNow(law, { seal: { ...seal, digest: "0".repeat(32) } })).held, false, "a seal whose digest is not the rows' passed");
  assert.equal((await heldNow(law, { seal: { ...seal, rows: seal.rows + 1 } })).held, false);
  assert.match((await heldNow(law, { derivedBy: "f".repeat(40) })).why, /whose deriver may read the same law differently/);
  assert.match((await heldNow(law, { derivedBy: null })).why, /cannot name its own commit/);
  assert.match((await heldNow(law, { seal: null })).why, /there is no seal/);
  assert.match((await heldNow("e".repeat(40))).why, /the seal is for the law at/);

  // THE PIN IS THIS PEN'S TO MOVE: the rows whole and the pin elsewhere, or gone, is never "unchanged"
  await owner.query("UPDATE projection_heads SET sha = $2 WHERE repo = $1", [LAW_REPO_KEY, "d".repeat(40)]);
  assert.match((await heldNow(law)).why, /the clearing's pin stands at d{12}, not at this law/);
  await owner.query("DELETE FROM projection_heads WHERE repo = $1", [LAW_REPO_KEY]);
  assert.match((await heldNow(law)).why, /there is no world-law pin yet/);
  const repinned = ingest(law);
  assert.equal(repinned.status, 0, repinned.stderr);
  assert.match(repinned.stdout, /^ingested law /);
  assert.equal((await dump()).head.sha, law, "a NULL pin, which stops a clearing, was left unset by a run that found the rows in place");
  assert.equal((await heldNow(law)).held, true, "and after the repair the store is held again");
});

test("5 · a day after the last full write, the pen writes in full whatever the seal says", { skip }, async () => {
  assert.equal(FULL_RUN_HOURS, 24);
  await owner.query("UPDATE projection_heads SET ingested_at = now() - interval '23 hours' WHERE repo = $1", [LAW_REPO_KEY]);
  assert.equal((await heldNow(law)).held, true, "23 hours is inside the day");
  await owner.query("UPDATE projection_heads SET ingested_at = now() - interval '25 hours' WHERE repo = $1", [LAW_REPO_KEY]);
  const due = await heldNow(law);
  assert.equal(due.held, false);
  assert.match(due.why, /^the last full write was \S+, more than 24 hours ago$/);
  const before = await dump();
  const r = ingest(law);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^ingested law /, "the day's full run did not run");
  assert.match(r.stderr, /writing in full: the last full write was/);
  const after_ = await dump();
  assert.deepEqual(after_.content, before.content);
  assert.ok(Date.now() - new Date(after_.head.ingested_at).getTime() < 10 * 60_000, "the full run stamps ingested_at with its own time");
  assert.match(ingest(law).stdout, /^\[law-ingest\] UNCHANGED/, "and the run after it is left alone again");
});

test("6 · without --seal every run rewrites, and a --blessed run never asks: a caller that was not changed sees no change", { skip }, async () => {
  const before = await dump();
  const sealBefore = readFileSync(SEAL, "utf8");
  const sha = before.head.sha;
  const plain = pen(["--law-repo", world.repo, "--sha", sha]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, new RegExp(`^ingested law ${sha}`));
  const after_ = await dump();
  const rowsOf = (d) => d.law.filter((row) => row.law_sha === sha);
  assert.deepEqual(after_.content, before.content);
  assert.ok(rowsOf(after_).every((row, i) => row.xmin !== rowsOf(before)[i].xmin), "a run with no seal skipped the rewrite");
  assert.equal(readFileSync(SEAL, "utf8"), sealBefore, "a run that was handed no seal wrote one");
  const blessed = pen(["--law-repo", world.repo, "--sha", sha, "--blessed", "--seal", SEAL]);
  assert.equal(blessed.status, 0, blessed.stderr);
  assert.match(blessed.stdout, /^ingested blessed law /, "a --blessed run was skipped: it writes rows beside the pin and is never asked");
  assert.equal(readFileSync(SEAL, "utf8"), sealBefore, "a --blessed run left a seal");
});
