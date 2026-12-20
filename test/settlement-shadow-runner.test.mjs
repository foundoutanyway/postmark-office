// settlement-shadow-runner.test.mjs — THE OPEN WINDOW, CLEARED FOR REAL ON A COPY, AND ONLY A VERDICT OUT (POS-1462).
//
//   node --test --test-timeout=600000 test/settlement-shadow-runner.test.mjs
//
// suite-file-timeout: 1500000
// (ten runs through the real chain, each a clearing, a seal's dry run and most a printout. CI measured the file at 500.3 s at
// 19e9f412, POS-1542's FIX round (run 48804433978, shard 4), its tests ~280 s of it; at five runs it had been 115 s. The cap is
// about 3× that, as suite-lib.mjs § a file's own cap asks, and is the suite's ceiling: a file that grows past it splits)
//
// THE COPY'S DATA POLICY (src/settlement-shadow/policy.mjs; Wright's fit on POS-1446, condition 3: "named in the box
// packet, against CORE-165's own scrub. It keeps every fold input and nothing that can sign in.") is held here first:
// every statement decided, the two it retains each still read by the chain where it says, every capability removed,
// and the whole policy run for real on the suite's store. ITS CAN-FAIL FLIPS: mark a capability statement `retain` (the
// capability test goes red); delete a retained reader's line from its file, or retain a statement with no reader (the
// evidence test goes red); apply the drafts statement (the store test finds the draft gone); drop a statement from
// CORE165 (the verbatim test goes red where train/2026-w50 reads).
//
// The brief's falsifiers, on invented data:
//   (a) an open claim absent from the last closed docket reaches the rehearsal: the old `--rehearse` on the same copy
//       names the closed window, whose docket does not hold it; the runner clears the open window, seals its saved
//       decision on the copy and PRINTS it (POS-1542: week 50's crossing), the printout's settlement being the saved one;
//   (b) what holds the town refuses (an earlier unsealed decision, a funded wrong removal at the preflight, a printout that
//       refuses), and what the crossing only alarms on after the seal (a harm finding, a red suite) is a would-settle WITH its
//       warning (POS-1025/c); a step the crossing warns on and goes past (an unfunded preflight disagreement, a harm gate that
//       could not gate) is gone past here too, and the run is incomplete naming it unless a later stage refuses (F2, Jetto);
//       a printout of something other than the saved decision is never would-settle (F4);
//   (c) a stale copy, a wrong copy and an absent pin fail closed (incomplete, never would-settle);
//   (d) environment leakage cannot connect to prod or Testing: the runner's process carries decoy store settings that
//       name a second database, and nothing in that database moves;
//   (e) no publication is reachable: the World's origin is untouched, and the run's World clone pushes nowhere.
//
// WHAT RUNS FOR REAL: the runner (src/settlement-shadow/runner.mjs), the real world2/tools/clearing-job.mjs with its
// stamp ingest over the suite's own town clone, the real await-clearing.mjs --rehearse, settlement-seal.mjs --dry-run
// with its preflight, world-snapshot-seal.mjs § sealDecision on the copy, settlement-printout.mjs print --dry-run (with
// the World's pinned marks-fold), and the World's own harm-gate.mjs, against the suite's store (a real PostgreSQL), whose
// copy holds window WIN-1 sealed and printed as S1 by the store's own seal (the printout's base). WHAT DOES NOT: the dump
// and its restore (pg_dump and pg_restore are the box's; the copy is seeded here instead), the World's full suite, which
// a fixture commit replaces with one quick script (its outcome is what the run reads), and, where a case says so, the
// World's harm gate, replaced by one that names harm or cannot gate. THE PREFLIGHT (POS-1542 review F1) runs for real: a
// fixture trigger on the copy gives the open window's saved decision town returns on a mark the World keeps, the real seal
// --dry-run asks the real preflight (the copy's law seeded as the law ingester projects it), and the runner reads the stamps
// through the town's own stake view, by the office's loader. THE PRINTOUT'S MISMATCH (F4) is a fixture office whose printout
// is the real one with its digest misreported.
//
// Run with the World pins helper, as package.json and CI do: --import ./test/helpers/world-pins-env.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_STORE, startStore } from "./helpers/embedded-store.mjs";
import { cpuSeconds, runShadow, UNIT, unitMeter } from "../src/settlement-shadow/runner.mjs";
import { buildManifest, DUMP_FILE, MANIFEST_FILE } from "../src/settlement-shadow/manifest.mjs";
import { NOT_REHEARSED, verdictProblems } from "../src/settlement-shadow/verdict.mjs";
import { CORE165, policyPin, policySql, READBACK_SQL, readbackProblems } from "../src/settlement-shadow/policy.mjs";
import { townToolArgv } from "../src/town-tool.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// ── the copy's data policy ───────────────────────────────────────────────────

test("POLICY: every CORE-165 statement is decided by name, and each one retained names the chain's line that reads it", () => {
  for (const s of CORE165) {
    assert.ok(["apply", "retain"].includes(s.shadow), `${s.label}: decided`);
    assert.ok(s.ruled, `${s.label}: where Darko's word is`);
    if (s.shadow === "retain") {
      assert.ok(s.reader?.file && s.reader?.reads && s.why, `${s.label}: a retained statement says what reads it and why`);
      assert.ok(readFileSync(join(ROOT, s.reader.file), "utf8").includes(s.reader.reads),
        `${s.label}: ${s.reader.file} still reads "${s.reader.reads}" (if it no longer does, the statement can apply)`);
    }
  }
  assert.deepEqual(CORE165.filter((s) => s.shadow === "retain").map((s) => s.label), ["claims_drafts", "households_human_likeness"]);
  assert.equal(new Set(CORE165.map((s) => s.label)).size, CORE165.length);
});

test("POLICY: nothing that can sign in or sign survives: every capability statement is applied, whatever else is retained", () => {
  const caps = CORE165.filter((s) => s.capability);
  assert.deepEqual(caps.map((s) => s.label), ["oauth_tokens", "oauth_codes", "oauth_pending", "oauth_key_claims", "berths_token_hash", "harness_secret_address"]);
  for (const s of caps) assert.equal(s.shadow, "apply", `${s.label} is a capability`);
  const sql = policySql();
  for (const s of caps) assert.ok(sql.includes(s.sql), `${s.label} is in what the shadow applies`);
  for (const s of CORE165.filter((x) => x.shadow === "retain")) assert.ok(!sql.includes(s.sql), `${s.label} is not`);
  assert.match(sql, /^BEGIN;\n[\s\S]*\nCOMMIT;$/, "one transaction");
  assert.match(policyPin(), /^shadow-policy\/1@[0-9a-f]{64}$/);
});

// CORE-165's file lives on train/2026-w50 (the UAT kit); this train was cut from main and does not carry it. Where the
// ref is in the clone, every statement here is checked against it verbatim, and it holds no statement this file lacks.
const W50 = (() => {
  try { return execFileSync("git", ["-C", ROOT, "show", "origin/train/2026-w50:deploy/uat/scrub.sql"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
  catch { return null; }
})();
test("POLICY: the decided statements are CORE-165's own, verbatim, and all of them", { skip: W50 ? false : "origin/train/2026-w50 is not in this clone (CI fetches one branch); the statements are pinned by label above" }, () => {
  const statements = W50.split("\n").filter((l) => /^(DELETE|UPDATE) /.test(l)).map((l) => l.replace(/\s+--.*$/, ""));
  assert.deepEqual(new Set(statements), new Set(CORE165.map((s) => s.sql)), "the same statements, no more and no fewer");
});

test("POLICY on a real store: it removes every capability and the private rows it applies to, keeps the drafts and the households whole, and its readback holds", async (t) => {
  const store = await startStore({ db: "shadow_policy_test" }).catch((e) => ({ failed: e }));
  if (store.failed) assert.fail(`${NO_STORE}: ${store.failed.message}`);
  t.after(() => store.stop());
  const c = await store.connect("world2_owner");
  try {
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (900, now() - interval '1 hour', now() + interval '11 hours', 'open')");
    await c.query("INSERT INTO households (slug, ord, since, declared_by, human, likeness_state) VALUES ('ember', 1, '2026-01-01', 'rei', 'Rei R.', '{\"request\": {\"x\": 1}, \"official\": \"p\"}')");
    await c.query("INSERT INTO claims (window_id, class, claimant, status) VALUES (900, 'mark', 'rei', 'draft')");
    await c.query("INSERT INTO oauth_tokens (token_hash) VALUES ('a-real-token-hash')");
    await c.query("INSERT INTO oauth_codes (code) VALUES ('a-code')");
    await c.query("INSERT INTO oauth_key_claims (ask_hash) VALUES ('an-ask')");
    await c.query("INSERT INTO oauth_berths (slug, token_hash) VALUES ('ember-berth', 'a-berth-hash')");
    await c.query("INSERT INTO household_harnesses (handle, household, kind, address, registered_at, secret) VALUES ('rei', 'ember', 'webhook', 'https://rei.example/agent', now(), 's3cret')");
    await c.query("INSERT INTO resident_notes (handle, household, body, written_at) VALUES ('rei', 'ember', 'a private note', now())");

    const before = (await c.query("SELECT count(*)::int AS n FROM claims WHERE status = 'draft'")).rows[0].n;
    await c.query(policySql());
    const { rows } = await c.query(READBACK_SQL);
    assert.deepEqual(readbackProblems(rows), [], JSON.stringify(rows));
    assert.equal((await c.query("SELECT count(*)::int AS n FROM claims WHERE status = 'draft'")).rows[0].n, before, "the drafts the clearing reads are kept");
    assert.deepEqual((await c.query("SELECT human, likeness_state FROM households WHERE slug = 'ember'")).rows[0],
      { human: "Rei R.", likeness_state: { request: { x: 1 }, official: "p" } }, "the households the seal hashes are kept whole");
    assert.equal((await c.query("SELECT token_hash FROM oauth_berths WHERE slug = 'ember-berth'")).rows[0].token_hash, "uat-scrubbed:ember-berth");
    assert.match((await c.query("SELECT address FROM household_harnesses")).rows[0].address, /^https:\/\/harness\.invalid\/uat-scrubbed\//, "no harness a run could reach");
  } finally { await c.end(); }
});

test("POLICY: the readback fails closed: a capability left, a label missing or twice, or an empty copy", () => {
  const good = [...READBACK_SQL.matchAll(/'((?:zero|present)_[a-z_]+)'/g)].map((m) => ({ label: m[1], n: m[1].startsWith("zero_") ? 0 : 3 }));
  assert.deepEqual(readbackProblems(good), []);
  assert.deepEqual(readbackProblems(good.map((r) => (r.label === "zero_oauth_tokens" ? { ...r, n: 1 } : r))), ["zero_oauth_tokens is 1"]);
  assert.deepEqual(readbackProblems(good.filter((r) => r.label !== "zero_oauth_codes")), ["zero_oauth_codes missing"]);
  assert.deepEqual(readbackProblems([...good, good[0]]), [`${good[0].label} counted twice`]);
  assert.deepEqual(readbackProblems(good.map((r) => (r.label === "present_households" ? { ...r, n: 0 } : r))), ["present_households is 0"]);
  assert.notDeepEqual(readbackProblems([]), []);
});

// ── the run ──────────────────────────────────────────────────────────────────
const TOWN = join(ROOT, "town-clone");
const WORLD = process.env.POSTMARK_WORLD_CLONE ?? join(ROOT, "world-clone");
const WHY_SKIP = !existsSync(join(TOWN, "WHITE_PAGES")) ? "no town clone beside the office (the suite's town-clone)"
  : !existsSync(join(WORLD, "tools", "settlement-sweep.mjs")) ? "no World checkout (set POSTMARK_WORLD_CLONE)"
  : !wrightsGround(WORLD) ? "the World holds no standing parcel of wright's to file the bell on" : false;
const scratch = tempDir("postmark-shadow-runner-");
after(() => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });
let seq = 0;
const fresh = (n) => join(scratch, `${n}-${++seq}`);
const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "fx", GIT_AUTHOR_EMAIL: "fx@x.invalid", GIT_COMMITTER_NAME: "fx", GIT_COMMITTER_EMAIL: "fx@x.invalid" } }).trim();
const hex24 = () => Array.from({ length: 24 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

// the World's own suite, replaced by one quick script: green, or one that refuses a World holding the open window's bell
const SUITES = {
  green: "node -e \"process.exit(0)\"",
  "refuses-the-bell": "node -e \"const r=require('fs').readdirSync('WORLD/marks',{recursive:true}).some((p)=>String(p).split('/').includes('the-bell'));if(r)console.log('not ok 1 - the bell may not stand');process.exit(r?1:0)\"",
};
/**
 * The World at the suite's commit, with its full suite replaced by one quick script (SUITES): the crossing runs
 * `npm run test:candle` (settlement-auto.sh § THE GRAMMAR SUITE), so both names run it. `harm: "names"` replaces the World's
 * harm gate with one that names harm on any printout (exit 1 with its checks), as the real gate answers a finding.
 */
function fixtureWorld({ suite = "green", harm = null } = {}) {
  const dir = fresh("world");
  execFileSync("git", ["-c", "advice.detachedHead=false", "clone", "-q", "--local", WORLD, dir], { stdio: "ignore" });
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  pkg.scripts = { test: SUITES[suite], "test:candle": SUITES[suite] };
  writeFileSync(join(dir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  if (harm === "names") writeFileSync(join(dir, "tools", "harm-gate.mjs"), "console.log(JSON.stringify({ checks: [{ name: 'a resident harmed (fixture)', ok: false, rows: ['wright/the-bell'] }] }));\nprocess.exit(1);\n");
  // a gate that cannot gate: an exit that is neither pass nor a finding, and no checks (POS-1542 F2)
  if (harm === "cannot") writeFileSync(join(dir, "tools", "harm-gate.mjs"), "console.error('the gate could not read its inputs (fixture)');\nprocess.exit(2);\n");
  git(dir, "commit", "-qam", "fixture: the World's suite, quick");
  return { dir, sha: git(dir, "rev-parse", "HEAD"), originHead: git(dir, "rev-parse", "HEAD") };
}

const WIN = 400;
// one instant for every window, whole seconds: the candle's windows tile time exactly (a trigger refuses a hole)
const BASE = Math.floor((Date.now() - 2 * 3600e3) / 1000) * 1000;
const OPENS = (id) => new Date(BASE - (WIN - id) * 12 * 3600e3);
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;

/**
 * THE GROUND THE BELL IS FILED ON: wright's own standing parcel in the suite's World, read from it rather than invented.
 * The sweep publishes only what stands at home (or has escrow behind it), and the World caps a resident at one parcel,
 * so an invented parcel would be quarantined and the bell left drafted, never reaching the composition the World judges.
 */
function wrightsGround(worldDir) {
  try {
    const p = JSON.parse(readFileSync(join(worldDir, "WORLD", "world-state.json"), "utf8")).marks
      .find((m) => m.kind === "parcel" && m.by === "wright" && m.at && m.extent);
    return p ? { slug: p.id, at: p.at, extent: p.extent } : null;
  } catch { return null; }
}
const GROUND = wrightsGround(WORLD);
const HH = "hh:starforge"; // wright's household, as WORLD/households.json names it

/**
 * A copy of prod: window WIN-1 closed, with claim A (the lamp, invented ground) locked into a standing mark; window WIN
 * open, holding claim B (the bell) pending on wright's household's own parcel.
 *
 * WHAT PROD HOLDS BEFORE WIN CLOSES (week 50's crossing, POS-1542): WIN-1 settled as S1, sealed by the store's own seal and
 * PRINTED at the World's main (`printed: "sealed"`, the default: the printout's base, its P). `printed: "saved"` is a WIN-1
 * whose decision was saved and never sealed (a held seal: the crossing would seal it first, or hold); `printed: "none"` is a
 * copy with no printout at all, which the printout refuses (`no-base`).
 */
async function seedCopy(store, { secondOpen = false, noLaw = false, law = "1".repeat(40), printed = "sealed", printedAt = law, savedReturns = null } = {}) {
  const c = await store.connect("world2_owner");
  try {
    // A SAVED DECISION THE WORLD DISAGREES WITH (POS-1542 review F1): the clearing saves WIN's decision on the copy, and this
    // fixture trigger names `savedReturns` as its town returns, marks the World's verdict (rebuilt by the real preflight from the
    // same frozen header) does not take away. Nothing in the runner is stood in for: the real seal --dry-run asks the real
    // preflight, and the runner reads the stamps on the kept marks through the town's own stake view.
    if (savedReturns) {
      const returns = JSON.stringify(savedReturns.map((mark) => ({ mark, leaving: [mark] })));
      await c.query(`CREATE FUNCTION fixture_saved_returns() RETURNS trigger LANGUAGE plpgsql AS $f$
        BEGIN IF NEW.window_id = ${WIN} THEN NEW.town_returns := '${returns.replaceAll("'", "''")}'::jsonb; END IF; RETURN NEW; END $f$`);
      await c.query("CREATE TRIGGER fixture_saved_returns BEFORE INSERT ON settlement_decisions FOR EACH ROW EXECUTE FUNCTION fixture_saved_returns()");
      // the law the verdict is rebuilt under, as the law ingester would have projected it (test/settlement-limits.test.mjs's seed)
      const skeleton = JSON.parse(git(WORLD, "show", "HEAD:WORLD/skeleton.json")); // the fixture World's commit changes only its suite
      for (const [key, data] of Object.entries(skeleton))
        await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'skeleton', 'WORLD/skeleton.json', $2, $3)", [law, key, JSON.stringify(data)]);
      await c.query(`INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'class', 'LOGOS/classes/hall/mark.md', 'hall', '{"id":"the-town/hall","kind":"class","class":"hall"}')`, [law]);
      await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'roster', 'WORLD/households.json', 'wright', $2)", [law, JSON.stringify({ household: HH })]);
    }
    for (const id of [WIN - 1, WIN]) {
      const opens = OPENS(id).toISOString();
      await c.query(`INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4)`,
        [id, opens, id === WIN ? "open" : "closed", id === WIN ? null : new Date(OPENS(id).getTime() + 12 * 3600e3).toISOString()]);
    }
    if (secondOpen) await c.query(`INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $2::timestamptz + interval '12 hours', 'open')`, [WIN + 1, OPENS(WIN + 1).toISOString()]);
    // the law the copy was cleared under is a World commit (the fold reads its ruling at that sha)
    if (!noLaw) await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now())", [law]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ('starforge', 0, 'Starforge', ARRAY['rei','wright'], '2026-08-01', 'wright')`);
    const A = { x: 9100, y: 9100 }, B = { ...GROUND.at }, ext = { w: 4, h: 4 };
    // the household's parcel, standing in the copy exactly as the World holds it: the bell sited at its centre stands at
    // home, so no stake is owed behind it and the sweep publishes it
    await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
       VALUES ('c0000000-0000-4000-8000-000000001462', $1, 'parcel', 'wright', $2, 'Ground.', $3, $4::box, 'standing', $5, '{}')`,
      [GROUND.slug, HH, JSON.stringify({ at: GROUND.at, extent: GROUND.extent }), box(GROUND.at, GROUND.extent), WIN - 1]);
    const { rows: [a] } = await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
       VALUES ($1, 'sited', 'wright', 'solo:wright', 'locked', now(), 'A lamp.', $2, $3::box, 0, '{"tier":"home"}', 'wright/the-lamp') RETURNING id`,
      [WIN - 1, JSON.stringify({ slug: "wright/the-lamp", at: A, extent: ext }), box(A, ext)]);
    await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
       VALUES ($1, 'wright/the-lamp', 'sited', 'wright', 'solo:wright', 'A lamp.', $2, $3::box, 'standing', $4, '{"tier":"home"}')`,
      [a.id, JSON.stringify({ at: A, extent: ext }), box(A, ext), WIN - 1]);
    await c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
       VALUES ($1, 'sited', 'wright', $4, 'pending', 'A bell, filed after the last close.', $2, $3::box, 0, '{"tier":"home","date":"2026-12-20"}', 'wright/the-bell')`,
      [WIN, JSON.stringify({ slug: "wright/the-bell", at: B, extent: ext }), box(B, ext), HH]);
    // S1 for window WIN-1, by the store's own seal (world-snapshot-seal.mjs), as prod's last settlement left it
    const { sealSnapshot, sealPrepare, saveDecision } = await import("../world2/tools/world-snapshot-seal.mjs");
    const q = (t, a) => c.query(t, a);
    if (printed === "sealed") {
      await sealSnapshot(q, { windowId: WIN - 1, settlement: 1 });
      await c.query("SELECT * FROM record_printout($1, $2)", [WIN - 1, printedAt]);
    } else if (printed === "saved") {
      const prepared = await sealPrepare(q);
      await saveDecision(q, { windowId: WIN - 1, settlement: 1, day: "2026-12-19", at: new Date(OPENS(WIN).getTime()).toISOString(), prepared });
    }
  } finally { await c.end(); }
}

/** A capture directory for the seeded copy: a stand-in dump (the restore is the box's), its manifest, at `capturedAt`. */
async function captureFor({ town, world, capturedAt = new Date(Date.now() - 10 * 60e3).toISOString(), window = WIN } = {}) {
  const dir = fresh("capture");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, DUMP_FILE), "a stand-in for prod's custom-format dump; the copy is seeded, not restored\n");
  const opens = OPENS(window).toISOString(), closes = new Date(OPENS(window).getTime() + 12 * 3600e3).toISOString();
  const m = await buildManifest({ capturedAt, dumpPath: join(dir, DUMP_FILE), window: { id: window, opens_at: opens, closes_at: closes },
    pins: { office: null, town, world }, cost: { cpu_s: 12.5, wall_s: 30 } });
  writeFileSync(join(dir, MANIFEST_FILE), `${JSON.stringify(m, null, 1)}\n`);
  return dir;
}

/** The suite's store as the scratch copy: named a shadow's, seeded rather than restored, dropped by stopping it. */
async function storeScratch(seedOpts = {}) {
  const store = await startStore({ db: `shadow_${hex24()}` });
  let dropped = false;
  return {
    store,
    dropped: () => dropped,
    provider: {
      async open() {
        await seedCopy(store, seedOpts);
        return { host: "127.0.0.1", port: Number(new URL(store.url("world2_owner")).port), database: store.database, password: "local", ownerClient: () => store.connect("world2_owner") };
      },
      async restore() { /* seeded in open: pg_restore is the box's */ },
      async drop() { await store.stop(); dropped = true; return true; },
    },
  };
}

const townSha = () => git(TOWN, "rev-parse", "HEAD");
// no test runs inside the batch's unit, whose cgroup is what measures it on the Beelink (unitMeter, tested below); the
// suite's host is shared, so the runs here are metered by this process alone
const TEST_METER = { where: "test", cpuSeconds, peakMemoryBytes: () => process.resourceUsage().maxRSS * 1024 };

test("THE METER: only the batch's own unit cgroup measures it; anywhere else memory is unmeasured, so never green", () => {
  const root = fresh("cg");
  const unitDir = join(root, "system.slice", UNIT), shared = join(root, "user.slice", "user-1000.slice", "session-1.scope");
  for (const [d, peak, usec] of [[unitDir, 1234567890, 4500000], [shared, 7373955072, 99000000]]) {
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "memory.peak"), `${peak}\n`);
    writeFileSync(join(d, "cpu.stat"), `usage_usec ${usec}\nuser_usec 1\nsystem_usec 1\n`);
  }
  const proc = (p) => { const f = join(root, `cgroup-${++seq}`); writeFileSync(f, `0::${p}\n`); return f; };
  const inUnit = unitMeter({ procCgroup: proc(`/system.slice/${UNIT}`), cgroupRoot: root });
  assert.deepEqual([inUnit.where, inUnit.peakMemoryBytes(), inUnit.cpuSeconds()], ["unit", 1234567890, 4.5], "inside the unit: the cgroup's peak and cpu, PostgreSQL included");
  const outside = unitMeter({ procCgroup: proc("/user.slice/user-1000.slice/session-1.scope"), cgroupRoot: root });
  assert.deepEqual([outside.where, outside.peakMemoryBytes()], ["process", null], "a shared cgroup's 7 GB is not the run's: unmeasured");
  const lookalike = unitMeter({ procCgroup: proc(`/system.slice/not-${UNIT}`), cgroupRoot: root });
  assert.equal(lookalike.peakMemoryBytes(), null, "a unit merely named like it is not it");
  assert.equal(unitMeter({ procCgroup: join(root, "no-such-file"), cgroupRoot: root }).peakMemoryBytes(), null, "no cgroup v2: unmeasured");
});

/** One run of the shadow over a capture, with the suite's meter; `env` is laid over the runner's OWN process while it runs. */
async function run({ world, scratch, capture, maxLagMs, env = {}, t, onRestored = null }) {
  const work = fresh("work");
  const log = [];
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    const { verdict } = await runShadow({ captureDir: capture, workDir: work, office: ROOT, officeSha: git(ROOT, "rev-parse", "HEAD"),
      townRepo: TOWN, worldRepo: world.dir, scratch, log: (l) => log.push(l), meter: TEST_METER, ...(maxLagMs ? { maxLagMs } : {}),
      ...(onRestored ? { onRestored: () => onRestored(work) } : {}) });
    t?.diagnostic(log.join("\n").slice(0, 3000));
    return { verdict, work };
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

/** Everything a leaked clearing, ingest or fold would move in a store, as one string. */
async function fingerprint(store) {
  const c = await store.connect("world2_owner");
  try {
    const { rows: [r] } = await c.query(`SELECT
      (SELECT json_agg(w ORDER BY w.id) FROM (SELECT id, status, cleared_at FROM windows) w) AS windows,
      (SELECT json_agg(x ORDER BY x.slug) FROM (SELECT slug, status, decided_at FROM claims) x) AS claims,
      (SELECT json_agg(m ORDER BY m.slug) FROM (SELECT slug, status, data FROM marks) m) AS marks,
      (SELECT json_agg(h ORDER BY h.repo) FROM (SELECT repo, sha FROM projection_heads) h) AS heads,
      (SELECT count(*) FROM world_snapshots) AS snapshots`);
    return JSON.stringify(r);
  } finally { await c.end(); }
}

test("(a)(d)(e) THE OPEN WINDOW: a claim filed after the last close reaches the rehearsal, where the old --rehearse never sees it; a decoy store named by the runner's own environment never moves; nothing is published", { skip: WHY_SKIP }, async (t) => {
  const world = fixtureWorld();
  const s = await storeScratch({ law: world.sha }).catch((e) => ({ failed: e }));
  if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
  // the old question on the same copy, before the run: the newest CLOSED window, whose docket cannot hold the bell
  const ctx = await s.provider.open();
  const old = spawnSync(process.execPath, [join(ROOT, "world2/tools/await-clearing.mjs"), "--since", new Date().toISOString(), "--rehearse"],
    { cwd: ROOT, encoding: "utf8", env: { PATH: process.env.PATH, WORLD2_PG: "1", WORLD2_PG_URL: s.store.url("office_api") } });
  assert.equal(JSON.parse(old.stdout).window, WIN - 1, "the prod shadow's question names the settled window");
  s.provider.open = async () => ctx; // seeded once
  // (d) a decoy "prod": the same open window and the same pending bell, in another database on the same server, named by
  // every store setting the runner's own process carries; a leak anywhere in the chain would clear it
  const decoy = await startStore({ db: "decoy_prod" });
  t.after(() => decoy.stop());
  await seedCopy(decoy, { law: world.sha });
  const before = await fingerprint(decoy);
  const d = new URL(decoy.url("world2_owner"));
  const decoyEnv = {
    PGHOST: d.hostname, PGPORT: d.port, PGDATABASE: decoy.database, PGUSER: "world2_owner", PGPASSWORD: "local",
    WORLD2_PG: "1", WORLD2_PG_URL: decoy.url("office_api"), WORLD2_CLEARING_URL: decoy.url("clearing_job"),
    WORLD2_INGEST_URL: decoy.url("law_ingester"), DATABASE_URL: decoy.url("world2_owner"),
  };
  // M1 (Rivet's lead review): the raw capture is consumed right after the restore, before any town or World program runs
  const consumed = [];
  const { verdict, work } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha }), env: decoyEnv, t,
    onRestored: (w) => consumed.push({ clearingRan: existsSync(join(w, "clearing.out")), townCloned: existsSync(join(w, "town")), worldCloned: existsSync(join(w, "world-cap")) }) });
  assert.deepEqual(consumed, [{ clearingRan: false, townCloned: false, worldCloned: false }], "consumed once, after the restore and before the first repository program");
  assert.equal(await fingerprint(decoy), before, "(d) the decoy store did not move: no window cleared, no claim decided, no head ingested, nothing sealed");
  assert.deepEqual(verdictProblems(verdict), []);
  // THE WALLS FIRST (Jetto, from #1426's re-stamp; POS-1542's first commit): the copy was dropped and nothing was published
  // are asserted before any status or stage assertion, so a red status further down can never skip them
  assert.equal(verdict.copy.dropped, true);
  assert.equal(s.dropped(), true, "the scratch copy was dropped");
  // (e) nothing was published: the World's origin did not move, and the run's clone pushes nowhere
  assert.equal(git(world.dir, "rev-parse", "HEAD"), world.originHead);
  assert.match(git(join(work, "shadow"), "remote", "get-url", "--push", "origin"), /nonexistent\/postmark-shadow-publishes-nothing/);
  assert.equal(spawnSync("git", ["-C", join(work, "shadow"), "push", "-q", "origin", "HEAD:refs/heads/shadow-probe"], { env: { PATH: process.env.PATH } }).status === 0, false,
    "(e) a push from the run's World clone has nowhere to go");
  assert.equal(git(world.dir, "branch", "--list", "shadow-probe"), "", "(e) and the World's origin holds nothing from it");
  assert.match(readFileSync(join(work, "clearing.out"), "utf8"), /CLEARED window 400 .*"locked":1,"refused":0/, "the scratch clearing locked the bell");
  const docket = JSON.parse(readFileSync(join(work, "docket.json"), "utf8"));
  assert.equal(docket.window, WIN, "the rehearsal's docket is the OPEN window's, cleared on the copy");
  // WEEK 50'S CROSSING, REHEARSED (POS-1542): the seal's dry run named WIN's saved decision, and nothing before it
  const sealDry = JSON.parse(readFileSync(join(work, "seal-dry.json"), "utf8"));
  assert.equal(sealDry.status, "dry");
  assert.deepEqual(sealDry.would.map((d) => d.window), [WIN], "the one saved decision through WIN is WIN's: no earlier seal holds it");
  const printout = JSON.parse(readFileSync(join(work, "printout.json"), "utf8"));
  assert.ok(printout.written.some((w) => w.id === "wright/the-bell"), `the printout prints the bell: ${JSON.stringify(printout.written)}`);
  // THE REVIEWER'S ASSERTION, IN ITS NEW FORM (POS-1518 finding 1, kept on Wright's word; Jetto on POS-1542): a would-settle
  // needs the printout to have printed THIS window's own settlement, its number and digest equal to the saved decision's
  assert.equal(printout.window, WIN, "the printout printed window WIN");
  assert.equal(printout.settlement, 2, "as S2, the number WIN's decision was saved under (S1 is WIN-1's, printed)");
  assert.equal(printout.snapshot.digest, verdict.snapshot.digest, "and the digest it printed is the saved decision's, which the verdict names");
  assert.notEqual(printout.base.printout_sha, null, "measured from the last printout (S1), as the crossing's is");
  assert.equal(verdict.status, "would-settle", JSON.stringify({ ...verdict, stages: undefined }));
  assert.deepEqual(verdict.warnings, [], "a green World raises no warning");
  assert.equal(verdict.window.id, WIN);
  assert.equal(verdict.snapshot.window_id, WIN);
  assert.match(verdict.snapshot.digest, /^[0-9a-f]{64}$/, "the saved decision's digest");
  // every stage the verdict names was run, and every step of the crossing it does not run is named as not
  assert.deepEqual(verdict.stages.filter((x) => x.outcome !== "ok").map((x) => [x.name, x.outcome]),
    [["registry", "not-run"], ["pay-returns", "not-run"], ["photograph", "not-run"], ["publish", "not-run"]]);
  const { readDelivered, verdictDigest, DELIVERED_SCHEMA } = await import("../src/settlement-shadow/verdict.mjs");
  const read = readDelivered({ schema: DELIVERED_SCHEMA, verdict_sha256: verdictDigest(verdict), high_water_capture_at: verdict.capture.at, verdict });
  assert.equal(read.health, "ok");
  assert.match(read.why, /sealed on the copy, unpaid; not certified: .*the town's returns paying and POS-1138's gate/, "a reader of the verdict alone sees what a green does not certify");
});

/** The verdict's outcomes, the four steps it does not rehearse named `not-run` and every other stage `ok`, as one list. */
const ALL_RAN = ["ok", "ok", "ok", "ok", "not-run", "ok", "ok", "ok", "not-run", "ok", "not-run", "ok", "ok", "not-run", "ok", "ok"];

test("(b) A RED SUITE AFTER THE SEAL WARNS, NEVER REFUSES (POS-1025/c, \"Report only\"): a World whose own tests refuse the bell is a would-settle WITH its warning, and never plain green", { skip: WHY_SKIP }, async (t) => {
  const world = fixtureWorld({ suite: "refuses-the-bell" });
  const s = await storeScratch({ law: world.sha }).catch((e) => ({ failed: e }));
  if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
  const { verdict, work } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha }), t });
  t.diagnostic(`suite: ${readFileSync(join(work, "suite.log"), "utf8").slice(0, 500)}`);
  assert.deepEqual(verdictProblems(verdict), []);
  assert.equal(verdict.status, "would-settle", JSON.stringify({ ...verdict, stages: undefined }));
  assert.equal(verdict.refusal, null);
  assert.deepEqual(verdict.warnings, [{ stage: "suite", code: "suite-red" }]);
  assert.deepEqual(verdict.stages.map((x) => x.outcome), ALL_RAN, "every stage ran; the suite's red is a warning, not an outcome");
  const { readDelivered, verdictDigest, DELIVERED_SCHEMA } = await import("../src/settlement-shadow/verdict.mjs");
  const read = readDelivered({ schema: DELIVERED_SCHEMA, verdict_sha256: verdictDigest(verdict), high_water_capture_at: verdict.capture.at, verdict });
  assert.deepEqual([read.health, read.state], ["warn", "would-settle"], "a would-settle with warnings is never plain green");
  assert.match(read.why, /^WARNINGS: suite-red at suite/);
  assert.equal(s.dropped(), true);
});

test("(b) A HARM FINDING AFTER THE SEAL WARNS, NEVER REFUSES: a World whose harm gate names harm on the printout is a would-settle with harm-named", { skip: WHY_SKIP }, async (t) => {
  const world = fixtureWorld({ harm: "names" });
  const s = await storeScratch({ law: world.sha }).catch((e) => ({ failed: e }));
  if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
  const { verdict, work } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha }), t });
  assert.deepEqual(verdictProblems(verdict), []);
  const acts = JSON.parse(readFileSync(join(work, "acts.json"), "utf8"));
  assert.deepEqual(acts.published, JSON.parse(readFileSync(join(work, "printout.json"), "utf8")).written.map((w) => ({ id: w.id })), "the gate is asked about the printout's own delta");
  assert.ok(acts.published.some((a) => a.id === "wright/the-bell"), "the bell among it");
  assert.equal(verdict.status, "would-settle", JSON.stringify({ ...verdict, stages: undefined }));
  assert.deepEqual(verdict.warnings, [{ stage: "harm", code: "harm-named" }]);
  assert.deepEqual(verdict.stages.map((x) => x.outcome), ALL_RAN);
});

test("(b) WHAT HOLDS THE TOWN STILL REFUSES: an earlier saved decision left unsealed holds the seal (seal-held), and a printout with no base refuses (printout-refused); each is would-refuse at its stage, and the copy is dropped", { skip: WHY_SKIP }, async (t) => {
  const world = fixtureWorld();
  for (const [what, printed, stage, code, count] of [
    ["WIN-1's decision saved and never sealed", "saved", "seal-dry", "seal-held", 1],
    ["no printout before this one", "none", "printout", "printout-refused", null],
  ]) {
    const s = await storeScratch({ law: world.sha, printed }).catch((e) => ({ failed: e }));
    if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
    const { verdict, work } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha }), t });
    assert.deepEqual(verdictProblems(verdict), [], what);
    assert.equal(verdict.status, "would-refuse", `${what}: ${JSON.stringify({ ...verdict, stages: undefined })}`);
    assert.deepEqual(verdict.refusal, { stage, code, count }, what);
    assert.equal(verdict.stages.find((x) => x.name === stage).outcome, "refused", what);
    assert.ok(verdict.stages.slice(verdict.stages.findIndex((x) => x.name === stage) + 1, -1).every((x) => x.outcome === "not-run"), `${what}: nothing after it ran`);
    assert.equal(verdict.stages.at(-1).outcome, "ok", `${what}: the drop still ran`);
    assert.equal(s.dropped(), true, what);
    if (code === "printout-refused") assert.equal(JSON.parse(readFileSync(join(work, "printout.json"), "utf8")).refused, "no-base", "the printout's own refusal");
  }
});

/**
 * A mark the suite's town holds stamps on, read through the office's own loader (src/town-tool.mjs § townToolArgv) from the town's
 * own stake view, the read the runner makes at seal-dry: so "funded" is the town's answer, never this file's.
 */
function fundedTownMark() {
  const rows = JSON.parse(execFileSync(process.execPath, townToolArgv(TOWN, "world-stake.mjs", ["--escrow", "--json"]), { cwd: TOWN, encoding: "utf8", maxBuffer: 64 * 1024 ** 2 }));
  return rows.find((r) => Number(r.n) > 0)?.mark ?? null;
}

/** THE WALLS FIRST (Jetto, from #1426's re-stamp): the copy was dropped and nothing was published, before any status assertion. */
function wallsHeld(verdict, s, world, what) {
  assert.equal(verdict.copy.dropped, true, `${what}: the verdict says the copy was dropped`);
  assert.equal(s.dropped(), true, `${what}: the scratch copy was dropped`);
  assert.equal(git(world.dir, "rev-parse", "HEAD"), world.originHead, `${what}: nothing published`);
  assert.equal(verdict.stages.at(-1).outcome, "ok", `${what}: the drop ran`);
}
/** The real preflight disagreed: WIN's saved returns take away `mark`, which the World's own verdict, rebuilt by it, keeps. */
function preflightDisagreed(work, mark, what) {
  const sealDry = JSON.parse(readFileSync(join(work, "seal-dry.json"), "utf8"));
  assert.deepEqual(sealDry.preflight?.map((p) => [p.window, p.status, p.keeps]), [[WIN, "disagrees", [mark]]], `${what}: ${JSON.stringify(sealDry.preflight)}`);
  assert.ok(existsSync(join(work, "escrow.json")), `${what}: the runner read the stamps through the town's stake view`);
}
const outcomes = (verdict) => Object.fromEntries(verdict.stages.map((x) => [x.name, x.outcome]));
const UNFUNDED = "wright/the-lamp"; // a mark the copy holds and the town holds no stamps on

// CAN-FAIL FLIP: in runner.mjs § seal-dry, delete the `seal-blocked` throw (or stop consulting fundedKeeps): the funded case
// goes on to seal and print, and is no longer would-refuse at seal-dry, so this goes red.
test("(b) THE PREFLIGHT'S BLOCK, THROUGH THE RUNNER (POS-1542 review F1): a saved decision taking away a kept mark that carries stamps is would-refuse, seal-blocked at seal-dry; nothing after it runs and the copy is dropped", { skip: WHY_SKIP }, async (t) => {
  const world = fixtureWorld();
  const funded = fundedTownMark();
  assert.ok(funded, "the suite's town holds stamps on at least one mark");
  const what = `a funded kept mark (${funded})`;
  const s = await storeScratch({ law: world.sha, savedReturns: [funded] }).catch((e) => ({ failed: e }));
  if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
  const { verdict, work } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha }), t });
  wallsHeld(verdict, s, world, what);
  preflightDisagreed(work, funded, what);
  assert.deepEqual(verdictProblems(verdict), [], what);
  assert.equal(verdict.status, "would-refuse", `${what}: ${JSON.stringify({ ...verdict, stages: undefined })}`);
  assert.deepEqual(verdict.refusal, { stage: "seal-dry", code: "seal-blocked", count: 1 }, what);
  assert.equal(outcomes(verdict)["seal-dry"], "refused", what);
  assert.ok(verdict.stages.slice(verdict.stages.findIndex((x) => x.name === "seal-dry") + 1, -1).every((x) => x.outcome === "not-run"), `${what}: nothing after it ran`);
  assert.equal(existsSync(join(work, "printout.json")), false, `${what}: no printout was asked for`);
});

// F2, SETTLED BY JETTO (12-11 14:06Z): "The shadow runs the rest of the chain after a preflight warning or a harm "could not gate",
// and ends `incomplete`, naming the warning, unless a later stage reaches `would-refuse`. Then `would-refuse` wins, at the stage that
// refused." His two cases, on the unfunded twin of F1's. CAN-FAIL FLIPS: in runner.mjs drop `goOn: true` from the preflight-warned
// throw (the run stops at seal-dry again: the clean case finds the later stages not-run, the refusing case is incomplete at seal-dry,
// never would-refuse at printout); or compose the verdict's refusal as `unmeasured[0] ?? refusal` (the refusing case is filed as
// incomplete, which the receiver refuses: verdict.mjs § no refusal hides behind an unmeasured step).
for (const [what, printed, status, refusal] of [
  ["followed by a clean chain it is incomplete, naming the warning, with every later stage run", "sealed", "incomplete", { stage: "seal-dry", code: "preflight-warned", count: 1 }],
  ["followed by a printout with no base, which refuses, it is would-refuse AT THE PRINTOUT, not incomplete at seal-dry", "none", "would-refuse", { stage: "printout", code: "printout-refused", count: null }],
]) test(`(b) F2 · A PREFLIGHT WARNING, AND THE CHAIN GOES ON (Jetto): ${what}`, { skip: WHY_SKIP }, async (t) => {
  const world = fixtureWorld();
  const { readDelivered, verdictDigest, DELIVERED_SCHEMA } = await import("../src/settlement-shadow/verdict.mjs");
  const reading = (v) => readDelivered({ schema: DELIVERED_SCHEMA, verdict_sha256: verdictDigest(v), high_water_capture_at: v.capture.at, verdict: v });
  {
    const s = await storeScratch({ law: world.sha, savedReturns: [UNFUNDED], printed }).catch((e) => ({ failed: e }));
    if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
    const { verdict, work } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha }), t });
    wallsHeld(verdict, s, world, what);
    preflightDisagreed(work, UNFUNDED, what);
    assert.deepEqual(verdictProblems(verdict), [], what);
    assert.equal(verdict.status, status, `${what}: ${JSON.stringify({ ...verdict, stages: undefined })}`);
    assert.deepEqual(verdict.refusal, refusal, what);
    const o = outcomes(verdict);
    assert.equal(o["seal-dry"], "failed", `${what}: the preflight is an unmeasured step`);
    assert.equal(o["seal-copy"], "ok", `${what}: the chain went on past it, and sealed on the copy`);
    assert.ok(existsSync(join(work, "printout.json")), `${what}: the printout was rehearsed`);
    const read = reading(verdict);
    assert.match(read.why, /not measured, and the chain went on past it: preflight-warned at seal-dry/, `${what}: the warning is named`);
    if (status === "incomplete") {
      assert.deepEqual(["printout", "harm", "suite"].map((n) => o[n]), ["ok", "ok", "ok"], `${what}: every later stage ran`);
      assert.deepEqual(Object.keys(NOT_REHEARSED).map((n) => o[n]), ["not-run", "not-run", "not-run", "not-run"], what);
      assert.equal(JSON.parse(readFileSync(join(work, "printout.json"), "utf8")).snapshot?.digest, verdict.snapshot.digest, `${what}: it printed the saved decision`);
      assert.equal(read.health, "warn");
      assert.doesNotMatch(read.why, /stopped at/, `${what}: nothing stopped it`);
    } else {
      assert.equal(o.printout, "refused", what);
      assert.deepEqual(["harm", "suite"].map((n) => o[n]), ["not-run", "not-run"], `${what}: a finding still stops the chain`);
      assert.equal(JSON.parse(readFileSync(join(work, "printout.json"), "utf8")).refused, "no-base", "the printout's own refusal");
      assert.match(read.why, /^the next crossing would refuse at printout: printout-refused/);
    }
  }
});

// CAN-FAIL FLIP: drop `goOn: true` from the harm stage's could-not-gate throws (the suite is not run again, so it is not-run and
// carries no warning).
test("(b) F2 · A HARM GATE THAT COULD NOT GATE, AND THE CHAIN GOES ON: the suite still runs and still warns, and the verdict is incomplete naming the gate, never green", { skip: WHY_SKIP }, async (t) => {
  const world = fixtureWorld({ harm: "cannot", suite: "refuses-the-bell" });
  const s = await storeScratch({ law: world.sha }).catch((e) => ({ failed: e }));
  if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
  const { verdict } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha }), t });
  wallsHeld(verdict, s, world, "harm could not gate");
  assert.deepEqual(verdictProblems(verdict), []);
  assert.equal(verdict.status, "incomplete", JSON.stringify({ ...verdict, stages: undefined }));
  assert.deepEqual(verdict.refusal, { stage: "harm", code: "harm-could-not-gate", count: null });
  assert.deepEqual(["printout", "harm", "suite"].map((n) => outcomes(verdict)[n]), ["ok", "failed", "ok"], "the suite ran after it");
  assert.deepEqual(verdict.warnings, [{ stage: "suite", code: "suite-red" }], "and its red is still reported");
});

/**
 * AN OFFICE WHOSE PRINTOUT MISREPORTS ITS DIGEST (F4): every top-level entry of the Office tree, and of world2/ and world2/tools/,
 * linked in place, except world2/tools/settlement-printout.mjs, which runs the real printout with the same argv and then reports
 * another digest. The linked programs run from their real paths (Node resolves a linked entry point to its target), so only the
 * printout's answer differs; the runner's loader, identity and copy boundaries are its own. (Another window or number is held at
 * the predicate, below: printedIsSaved; this case holds the runner's call of it.)
 */
function officeWhosePrintoutMisreportsItsDigest() {
  const dir = fresh("office");
  const mirror = (from, to, except) => {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) if (name !== except) symlinkSync(join(from, name), join(to, name));
  };
  mirror(ROOT, dir, "world2");
  mirror(join(ROOT, "world2"), join(dir, "world2"), "tools");
  mirror(join(ROOT, "world2", "tools"), join(dir, "world2", "tools"), "settlement-printout.mjs");
  const real = JSON.stringify(join(ROOT, "world2", "tools", "settlement-printout.mjs"));
  writeFileSync(join(dir, "world2", "tools", "settlement-printout.mjs"), `import { spawnSync } from "node:child_process";
const r = spawnSync(process.execPath, [${real}, ...process.argv.slice(2)], { encoding: "utf8", maxBuffer: 64 * 1024 ** 2 });
process.stderr.write(r.stderr ?? "");
const p = JSON.parse(r.stdout);
p.snapshot = { ...p.snapshot, digest: "${"0".repeat(64)}" };
process.stdout.write(JSON.stringify(p));
process.exit(r.status ?? 1);
`);
  return dir;
}

// CAN-FAIL FLIP: in runner.mjs § printout, delete the `printedIsSaved` check: the misreported printout is would-settle, red here.
test("(b) F4 · A PRINTOUT THAT IS NOT THE SAVED DECISION'S, THROUGH THE RUNNER: another digest is printout-mismatch, incomplete, never would-settle", { skip: WHY_SKIP }, async (t) => {
  const world = fixtureWorld();
  const s = await storeScratch({ law: world.sha }).catch((e) => ({ failed: e }));
  if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
  const work = fresh("work");
  const log = [];
  const { verdict } = await runShadow({ captureDir: await captureFor({ town: townSha(), world: world.sha }), workDir: work, office: officeWhosePrintoutMisreportsItsDigest(),
    officeSha: git(ROOT, "rev-parse", "HEAD"), townRepo: TOWN, worldRepo: world.dir, scratch: s.provider, log: (l) => log.push(l), meter: TEST_METER });
  t.diagnostic(log.join("\n").slice(0, 2000));
  wallsHeld(verdict, s, world, "a misreported printout");
  const printed = JSON.parse(readFileSync(join(work, "printout.json"), "utf8"));
  assert.equal(printed.window, WIN, "the window and number are the saved ones");
  assert.equal(printed.snapshot.digest, "0".repeat(64), "only the digest differs from the saved decision's");
  assert.deepEqual(verdictProblems(verdict), []);
  assert.equal(verdict.status, "incomplete", JSON.stringify({ ...verdict, stages: undefined }));
  assert.deepEqual(verdict.refusal, { stage: "printout", code: "printout-mismatch", count: null });
  assert.deepEqual(["harm", "suite"].map((n) => outcomes(verdict)[n]), ["not-run", "not-run"], "nothing is rehearsed over a printout of something else");
  assert.ok(log.some((l) => /printout: printed .*saved/.test(l)), "the mismatch is logged, both sides");
});

/** A scratch provider that must never be opened: a capture refused at verify-capture never reaches a database. */
const untouchable = () => {
  const calls = [];
  return { calls, provider: { async open() { calls.push("open"); throw new Error("opened"); }, async restore() { calls.push("restore"); }, async drop() { calls.push("drop"); return true; } } };
};

test("(c) STALE, DAMAGED AND UNPINNED CAPTURES FAIL CLOSED before a database is touched: incomplete, never green", { skip: WHY_SKIP }, async () => {
  const world = fixtureWorld();
  const cases = [
    ["a stale capture (older than the run's lag)", async () => ({ capture: await captureFor({ town: townSha(), world: world.sha }), maxLagMs: 60e3 }), "capture-stale"],
    ["a dump that is not the one the manifest names", async () => {
      const capture = await captureFor({ town: townSha(), world: world.sha });
      writeFileSync(join(capture, DUMP_FILE), "a different dump\n");
      return { capture };
    }, "capture-checksum"],
    ["a town pin this Beelink does not hold", async () => ({ capture: await captureFor({ town: "e".repeat(40), world: world.sha }) }), "pin-missing"],
    ["a World pin this Beelink does not hold", async () => ({ capture: await captureFor({ town: townSha(), world: "e".repeat(40) }) }), "pin-missing"],
  ];
  for (const [what, make, code] of cases) {
    const u = untouchable();
    const { verdict } = await run({ world, scratch: u.provider, ...(await make()) });
    assert.deepEqual(verdictProblems(verdict), [], what);
    assert.equal(verdict.status, "incomplete", what);
    assert.deepEqual([verdict.refusal.stage, verdict.refusal.code], ["verify-capture", code], what);
    assert.deepEqual(u.calls, [], `${what}: no copy was opened, so there was none to drop`);
    assert.equal(verdict.copy.restored_at, null, what);
  }
});

test("(c) WRONG COPIES AND ABSENT LAW FAIL CLOSED at the copy: incomplete, never green, and the copy is dropped", { skip: WHY_SKIP }, async () => {
  const world = fixtureWorld();
  const cases = [
    // the manifest says it captured window 399 while it was open; the copy restored holds window 400 open
    ["a copy that is not the capture's window", {}, () => ({ window: WIN - 1, capturedAt: new Date(OPENS(WIN).getTime() - 3600e3).toISOString() }), 6 * 3600e3, "wrong-copy"],
    ["a copy with two open windows", { secondOpen: true }, () => ({}), undefined, "open-window-count"],
    ["a copy with no law head", { noLaw: true }, () => ({}), undefined, "pin-missing"],
    ["a copy whose law is no World commit this Beelink holds", { law: "1".repeat(40) }, () => ({}), undefined, "pin-missing"],
  ];
  for (const [what, seed, capOpts, maxLagMs, code] of cases) {
    const s = await storeScratch({ law: world.sha, ...seed }).catch((e) => ({ failed: e }));
    if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
    const { verdict } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha, ...capOpts() }), maxLagMs });
    assert.deepEqual(verdictProblems(verdict), [], what);
    assert.equal(verdict.status, "incomplete", what);
    assert.deepEqual([verdict.refusal.stage, verdict.refusal.code], ["open-window", code], what);
    assert.equal(s.dropped(), true, `${what}: the copy was dropped`);
  }
});

// ── the seal on the copy, and the checks around it (POS-1542) ────────────────

test("THE SEAL ON THE COPY ONLY (Jetto: \"it can only ever run against the disposable copy\"): pointed at any other store, or at a copy that is not this run's, it refuses by name and writes nothing; on the run's own copy it seals the saved decision exactly", { skip: WHY_SKIP }, async (t) => {
  const { sealOnTheCopy } = await import("../src/settlement-shadow/runner.mjs");
  const count = async (store) => { const c = await store.connect("world2_owner"); try { return (await c.query("SELECT count(*)::int AS n FROM world_snapshots")).rows[0].n; } finally { await c.end(); } };
  // a store that is NOT a shadow's copy, holding a decision saved and not sealed: the case a leaked binding would reach
  const prod = await startStore({ db: "decoy_prod_seal" });
  t.after(() => prod.stop());
  await seedCopy(prod, { printed: "saved" });
  const copy = await startStore({ db: `shadow_${hex24()}` });
  t.after(() => copy.stop());
  await seedCopy(copy, { printed: "saved" });
  const [prodBefore, copyBefore] = [await count(prod), await count(copy)];
  const onProd = await prod.connect("world2_owner");
  try {
    await assert.rejects(sealOnTheCopy(onProd, { database: copy.database }, { through: WIN }), (e) => e.code === "not-the-copy", "the run's copy is named, and the store is another");
    await assert.rejects(sealOnTheCopy(onProd, { database: prod.database }, { through: WIN }), (e) => e.code === "not-the-copy", "a store whose name is no shadow's is never a copy, whatever the run was told");
  } finally { await onProd.end(); }
  assert.equal(await count(prod), prodBefore, "nothing was sealed on it");
  const onCopy = await copy.connect("world2_owner");
  try {
    await assert.rejects(sealOnTheCopy(onCopy, { database: `shadow_${hex24()}` }, { through: WIN }), (e) => e.code === "not-the-copy", "a copy that is not this run's");
    assert.equal(await count(copy), copyBefore, "nothing sealed by a refused call");
    const { rows: [d] } = await onCopy.query("SELECT header->>'digest' AS digest FROM settlement_decisions WHERE window_id = $1", [WIN - 1]);
    const r = await sealOnTheCopy(onCopy, { database: copy.database }, { through: WIN });
    assert.deepEqual(r.sealed, [{ window: WIN - 1, settlement: 1, digest: d.digest }], "the saved header, sealed as it was saved: the seal the crossing would make");
    assert.equal((await onCopy.query("SELECT count(*)::int AS n FROM world_snapshots WHERE window_id = $1 AND digest = $2", [WIN - 1, d.digest])).rows[0].n, 1);
  } finally { await onCopy.end(); }
});

test("THE PREFLIGHT'S BLOCK IS THE TOWN-RETURN EXEC'S OWN: a kept mark carrying stamps is funded (it blocks), one with none or a mark the World does not keep is not", async () => {
  const { fundedKeeps } = await import("../src/settlement-shadow/runner.mjs");
  const rows = [{ holder: "rei", mark: "ann/plot", n: 3 }, { holder: "bo", mark: "ann/plot", n: 2 }, { holder: "cy", mark: "cy/bench", n: 4 }, { holder: "dee", mark: "ann/shed", n: 0 }];
  assert.deepEqual(fundedKeeps(rows, ["ann/plot", "ann/shed"]), { "ann/plot": 5 }, "stamps summed per kept mark; a zero position funds nothing");
  assert.deepEqual(fundedKeeps(rows, ["ann/shed"]), {}, "a kept mark with no stamps: an unfunded disagreement, a warning in the crossing, never a block");
  assert.deepEqual(fundedKeeps(rows, []), {});
  assert.deepEqual(fundedKeeps(null, ["ann/plot"]), {});
});

test("THE REVIEWER'S ASSERTION, NEW FORM: a printout is the saved decision's only when it printed THIS window, as its saved number, with its saved digest; another window's printout is never would-settle", async () => {
  const { printedIsSaved } = await import("../src/settlement-shadow/runner.mjs");
  const D = "d".repeat(64), E = "e".repeat(64);
  const saved = { settlement: 2, digest: D };
  const printed = { status: "dry", window: WIN, settlement: 2, snapshot: { id: 9, digest: D } };
  assert.equal(printedIsSaved(printed, saved, WIN), true);
  for (const [what, p, s] of [
    ["another window's settlement", { ...printed, window: WIN - 1, settlement: 1 }, saved],
    ["another window, the same number", { ...printed, window: WIN - 1 }, saved],
    ["another number", { ...printed, settlement: 3 }, saved],
    ["another digest", { ...printed, snapshot: { id: 9, digest: E } }, saved],
    ["a printout that is not this run's dry one", { ...printed, status: "already-printed" }, saved],
    ["no saved decision's digest", printed, { settlement: 2, digest: null }],
    ["no saved decision's number", printed, { settlement: null, digest: D }],
  ]) assert.equal(printedIsSaved(p, s, WIN), false, what);
});

// ── prod's capture ───────────────────────────────────────────────────────────
// pg_dump is the box's (the suite has none), so a stand-in records what it was asked: the snapshot, the format, and
// that owners and grants are kept. The store, the transaction, the snapshot export and the window read are real.

/** An executable stand-in at `dir/name` that writes its argv (and the env keys named) as JSON to `--file=`, or to `record`. */
function standIn(dir, name, { exit = 0, record = null, envKeys = [] } = {}) {
  mkdirSync(dir, { recursive: true });
  const p = join(dir, name);
  writeFileSync(p, `#!/usr/bin/env node
const argv = process.argv.slice(2);
const out = ${JSON.stringify(record)} ?? argv.find((a) => a.startsWith("--file="))?.slice(7);
const env = Object.fromEntries(${JSON.stringify(envKeys)}.map((k) => [k, process.env[k] ?? null]));
if (out) require("node:fs").writeFileSync(out, JSON.stringify({ argv, env }));
process.exit(${exit});
`, { mode: 0o755 });
  return p;
}
/** A one-commit repo whose origin/main is that commit (prod's clones are fetched by their own units, never by the capture). */
function pinnedRepo(name) {
  const dir = fresh(name);
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  writeFileSync(join(dir, "README"), `${name}\n`);
  git(dir, "add", "README");
  git(dir, "commit", "-qm", name);
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  return { dir, sha: git(dir, "rev-parse", "HEAD") };
}

test("CAPTURE: one snapshot holds the window and the dump; owners and grants kept; prod's cost measured; refusals leave the outbox empty", async (t) => {
  const { takeCapture } = await import("../src/settlement-shadow/capture.mjs");
  const { readdirSync } = await import("node:fs");
  const { verifyCapture } = await import("../src/settlement-shadow/manifest.mjs");
  const prod = await startStore({ db: "shadow_capture_prod" }).catch((e) => ({ failed: e }));
  if (prod.failed) assert.fail(`${NO_STORE}: ${prod.failed.message}`);
  t.after(() => prod.stop());
  const c = await prod.connect("world2_owner");
  t.after(() => c.end());
  for (const id of [WIN - 1, WIN]) {
    await c.query(`INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4)`,
      [id, OPENS(id).toISOString(), id === WIN ? "open" : "closed", id === WIN ? null : new Date(OPENS(id).getTime() + 12 * 3600e3).toISOString()]);
  }
  const town = pinnedRepo("town"), world = pinnedRepo("world");
  const bin = fresh("bin");
  const dumpEnv = { PGHOST: "prod-host", PGPORT: "5432", PGUSER: "world2_owner", PGPASSWORD: "from-the-unit", PGDATABASE: "world2" };
  const before = Date.now();
  const out = fresh("outbox");
  const r = await takeCapture({ client: c, pgDump: standIn(bin, "pg_dump", { envKeys: ["PGDATABASE", "PGUSER"] }), dumpEnv, outDir: out,
    townRepo: town.dir, worldRepo: world.dir, officeRepo: ROOT });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(readdirSync(out), [r.dir.split("/").pop()], "one capture directory, nothing staged beside it");
  const m = r.manifest;
  assert.deepEqual([m.window.id, m.window.opens_at], [WIN, OPENS(WIN).toISOString()], "the window open in the snapshot");
  assert.ok(Date.parse(m.captured_at) >= before - 1000 && Date.parse(m.captured_at) <= Date.now(), "captured_at is the snapshot's instant");
  assert.deepEqual([m.pins.town, m.pins.world, m.pins.office], [town.sha, world.sha, git(ROOT, "rev-parse", "HEAD")]);
  assert.ok(typeof m.cost.cpu_s === "number" && typeof m.cost.wall_s === "number", `prod's export cost, measured: ${JSON.stringify(m.cost)}`);
  const asked = JSON.parse(readFileSync(join(r.dir, DUMP_FILE), "utf8"));
  assert.ok(asked.argv.includes("--format=custom"));
  assert.match(asked.argv.find((a) => a.startsWith("--snapshot=")) ?? "", /^--snapshot=[0-9A-F]+-[0-9A-F]+-\d+$/, "the dump is the exported snapshot");
  assert.ok(!asked.argv.some((a) => /no-owner|no-acl|no-privileges/.test(a)), "owners and grants are kept");
  // M1 (Rivet's lead review of 25b74738): the rows of EVERY table the policy applies a statement to stay on prod, the
  // column-scrubbed five (the harnesses' plaintext webhook secret among them) as well as the emptied ones
  const excluded = asked.argv.filter((a) => a.startsWith("--exclude-table-data=")).map((a) => a.slice("--exclude-table-data=public.".length));
  assert.deepEqual([...excluded].sort(), ["arrival_heard", "arrival_source_pending", "arrival_sources", "berth_heard", "earpiece_wakes",
    "household_harnesses", "invite_holds", "letter_notes", "letter_opens", "mail_blocks", "oauth_berths", "oauth_codes", "oauth_key_claims",
    "oauth_pending", "oauth_tokens", "office_role_audit", "office_roles", "office_town_journal", "parcel_room_nonces", "refused_acts",
    "reports", "resident_notes", "town_pot_receipts"], "the rows of every table the policy applies a statement to never leave prod");
  for (const t of ["household_harnesses", "oauth_berths", "town_pot_receipts", "office_roles", "office_role_audit"]) {
    assert.ok(excluded.includes(t), `${t}: its column-held values (a capability or a private note) never travel`);
  }
  for (const t of ["claims", "households"]) assert.ok(!excluded.includes(t), `${t}: a retained statement's table travels, because the chain reads it`);
  // restore-safe: no foreign key in the store's schema points at a table whose rows stay behind
  const schemaSql = (await import("node:fs")).readdirSync(join(ROOT, "world2", "schema")).filter((f) => f.endsWith(".sql"))
    .map((f) => readFileSync(join(ROOT, "world2", "schema", f), "utf8")).join("\n");
  for (const t of excluded) assert.doesNotMatch(schemaSql, new RegExp(`REFERENCES\\s+${t}\\b`), `${t}: nothing references it, so a dump without its rows restores`);
  assert.ok(!asked.argv.some((a) => a.startsWith("--exclude-table=")), "no table's definition is dropped: the copy's schema is prod's");
  assert.deepEqual(asked.env, { PGDATABASE: "world2", PGUSER: "world2_owner" });
  assert.equal((await verifyCapture(r.dir)).ok, true, "the Beelink's check accepts what the capture wrote");
  assert.equal((await c.query("SELECT 1 AS one")).rows[0].one, 1, "the snapshot transaction is over: the client is usable");

  // refusals: no capture directory, nothing staged
  const refuse = async (what, opts, code) => {
    const o = fresh("outbox");
    const rr = await takeCapture({ client: c, pgDump: standIn(bin, "pg_dump"), dumpEnv, outDir: o, townRepo: town.dir, worldRepo: world.dir, officeRepo: ROOT, ...opts });
    assert.deepEqual(rr, { ok: false, code }, what);
    assert.deepEqual(readdirSync(o), [], `${what}: the outbox holds nothing`);
  };
  await refuse("pg_dump fails", { pgDump: standIn(bin, "pg_dump-fails", { exit: 3 }) }, "dump-failed");
  await refuse("a clone with no origin/main", { townRepo: fresh("not-a-repo") }, "pin-missing");
  await c.query(`INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $2::timestamptz + interval '12 hours', 'open')`, [WIN + 1, OPENS(WIN + 1).toISOString()]);
  await refuse("two open windows in the snapshot", {}, "open-window-count");
});

// ── the Beelink's private cluster ────────────────────────────────────────────
const PG_BIN = join(ROOT, "node_modules", "@embedded-postgres", "linux-x64", "native", "bin");
const NO_PG_BIN = existsSync(join(PG_BIN, "postgres")) ? false : "no embedded PostgreSQL binaries (node_modules/@embedded-postgres/linux-x64)";

test("CLUSTER: the run's PostgreSQL has no TCP listener and a 0700 socket, holds the store's roles, restores as its superuser, and leaves nothing when dropped", { skip: NO_PG_BIN }, async () => {
  const { clusterScratch } = await import("../src/settlement-shadow/cluster.mjs");
  const { default: pg } = await import("pg");
  const dir = fresh("cl");
  const record = join(scratch, `restore-asked-${++seq}.json`);
  const provider = clusterScratch({ pgBin: PG_BIN, pgRestore: standIn(fresh("bin"), "pg_restore", { record }), dir, sockDir: join(dir, "s") });
  const ctx = await provider.open();
  try {
    assert.match(ctx.database, /^shadow_[0-9a-f]{24}$/);
    assert.equal(ctx.host, join(dir, "s"));
    const { statSync } = await import("node:fs");
    assert.equal(statSync(ctx.host).mode & 0o777, 0o700, "only the unit's user can reach the socket");
    const c = await ctx.ownerClient();
    try {
      const { rows: [r] } = await c.query("SELECT current_user AS who, current_database() AS db, inet_server_addr() AS addr");
      assert.deepEqual(r, { who: "world2_owner", db: ctx.database, addr: null }, "a socket, as the owner, in the shadow's database");
      const roles = (await c.query("SELECT rolname FROM pg_roles WHERE rolcanlogin ORDER BY rolname")).rows.map((x) => x.rolname);
      for (const role of ["clearing_job", "law_ingester", "office_api", "world2_owner"]) assert.ok(roles.includes(role), `${role} exists to own and be granted`);
      assert.equal((await c.query("SHOW listen_addresses")).rows[0].listen_addresses, "");
    } finally { await c.end(); }
    const tcp = new pg.Client({ host: "127.0.0.1", port: ctx.port, user: "world2_owner", database: ctx.database, connectionTimeoutMillis: 3000 });
    await assert.rejects(tcp.connect(), "nothing listens on TCP");
    await provider.restore("/the/capture.dump", ctx);
    const asked = JSON.parse(readFileSync(record, "utf8")).argv;
    assert.deepEqual(asked, ["--exit-on-error", "--host", ctx.host, "--port", String(ctx.port), "--username", "shadow_super", "--dbname", ctx.database, "/the/capture.dump"],
      "pg_restore into the shadow's database through the socket, as the cluster's own superuser, stopping at the first error");
  } finally {
    assert.equal(await provider.drop(), true, "dropped: the database, the server and its files");
  }
  assert.equal(existsSync(join(dir, "pg")), false);
  assert.equal(existsSync(join(dir, "s")), false);
  assert.equal(await provider.drop(), true, "a second drop finds nothing to do");
});

// ── the run verb ─────────────────────────────────────────────────────────────

test("RUN VERB: it scrubs its own store settings first, writes one verdict to the outbox by rename, and removes its work", { skip: WHY_SKIP }, async () => {
  const { main, scrubOwnEnv } = await import("../tools/settlement-shadow.mjs");
  const env = { PATH: "/bin", PGHOST: "prod", PGPASSWORD: "x", PGSERVICEFILE: "/etc/pg", WORLD2_PG_URL: "postgres://prod", DATABASE_URL: "postgres://prod", HOME: "/h" };
  assert.deepEqual(scrubOwnEnv(env).sort(), ["DATABASE_URL", "PGHOST", "PGPASSWORD", "PGSERVICEFILE", "WORLD2_PG_URL"]);
  assert.deepEqual(env, { PATH: "/bin", HOME: "/h" });
  // a stale capture: the run stops at verify-capture with no cluster started, and still says so in a verdict
  const world = fixtureWorld();
  // taken four hours ago, while window WIN-1 was open: a real capture, older than the run's three-hour lag
  const capture = await captureFor({ town: townSha(), world: world.sha, window: WIN - 1, capturedAt: new Date(OPENS(WIN).getTime() - 2 * 3600e3).toISOString() });
  const out = fresh("outbox"), work = fresh("work");
  const lines = [], errs = [];
  const code = await main(["run", "--capture", capture, "--out", out, "--work", work, "--pg-bin", PG_BIN, "--town", TOWN, "--world", world.dir],
    { log: (l) => lines.push(l), err: (l) => errs.push(l), env: { ...process.env, PGHOST: "decoy", WORLD2_PG_URL: "postgres://decoy" } });
  assert.equal(code, 0, errs.join("\n"));
  const { readdirSync } = await import("node:fs");
  const files = readdirSync(out);
  assert.equal(files.length, 1);
  assert.match(files[0], /^verdict-[0-9a-f]{32}\.json$/);
  const v = JSON.parse(readFileSync(join(out, files[0]), "utf8"));
  assert.deepEqual(verdictProblems(v), []);
  assert.deepEqual([v.status, v.refusal.code], ["incomplete", "capture-stale"]);
  assert.equal(existsSync(work), false, "the run's work directory is gone");
  assert.equal(await main(["run", "--capture", capture], { log: () => {}, err: () => {} }), 2, "missing arguments: usage");
  assert.equal(await main(["run", "--capture", fresh("nothing"), "--out", out, "--work", fresh("work"), "--pg-bin", PG_BIN, "--town", TOWN, "--world", world.dir],
    { log: () => {}, err: () => {}, env: {} }), 1, "a capture that names nothing: no verdict");
  assert.equal(readdirSync(out).length, 1, "and nothing more in the outbox");

  // --inbox: the newest capture is run, and every capture there is gone when the run ends (prod's data lives on the
  // Beelink from its delivery to the end of the one run that reads it)
  const { renameSync } = await import("node:fs");
  const inbox = fresh("inbox");
  mkdirSync(inbox, { recursive: true });
  const older = join(inbox, "capture-20261208T200000000Z-aaaaaaaaaaaa"), newer = join(inbox, "capture-20261208T210000000Z-bbbbbbbbbbbb");
  renameSync(await captureFor({ town: townSha(), world: world.sha, window: WIN - 1, capturedAt: new Date(OPENS(WIN).getTime() - 3 * 3600e3).toISOString() }), older);
  renameSync(capture, newer);
  const newerId = JSON.parse(readFileSync(join(newer, MANIFEST_FILE), "utf8")).id;
  writeFileSync(join(inbox, "not-a-capture.txt"), "the transport's own note\n");
  const out2 = fresh("outbox");
  assert.equal(await main(["run", "--inbox", inbox, "--out", out2, "--work", fresh("work"), "--pg-bin", PG_BIN, "--town", TOWN, "--world", world.dir],
    { log: () => {}, err: () => {}, env: {} }), 0);
  const [only] = readdirSync(out2);
  assert.equal(JSON.parse(readFileSync(join(out2, only), "utf8")).capture.id, newerId, "the newest capture was the one run");
  assert.deepEqual(readdirSync(inbox), ["not-a-capture.txt"], "both captures are gone; nothing else in the inbox is touched");
  assert.equal(await main(["run", "--inbox", inbox, "--out", out2, "--work", fresh("work"), "--pg-bin", PG_BIN, "--town", TOWN, "--world", world.dir],
    { log: () => {}, err: () => {}, env: {} }), 1, "an empty inbox: no verdict");
});

// ── M1: a capture that cannot be consumed stops the run before any repository program ──
test("CONSUME: a capture that cannot be removed after the restore stops the run (internal); no town or World program runs; the copy is dropped", { skip: WHY_SKIP }, async () => {
  const world = fixtureWorld();
  const s = await storeScratch({ law: world.sha }).catch((e) => ({ failed: e }));
  if (s.failed) assert.fail(`${NO_STORE}: ${s.failed.message}`);
  let work = null;
  const { verdict } = await run({ world, scratch: s.provider, capture: await captureFor({ town: townSha(), world: world.sha }),
    onRestored: (w) => { work = w; throw new Error("EACCES: the inbox would not let go"); } });
  assert.deepEqual(verdictProblems(verdict), []);
  assert.equal(verdict.status, "incomplete");
  assert.deepEqual(verdict.refusal, { stage: "restore", code: "internal", count: null });
  assert.deepEqual(verdict.stages.filter((x) => x.outcome === "ok").map((x) => x.name), ["verify-capture", "drop"]);
  assert.equal(existsSync(join(work, "clearing.out")), false, "the clearing never ran");
  assert.equal(existsSync(join(work, "town")), false, "no repository was cloned");
  assert.equal(verdict.copy.dropped, true);
});

// ── M2: dropped means stopped, through a partial start and a failed stop ──
// Every server here is one this file started in its own temporary directory, on its own socket. Nothing else is touched.

/** A pgBin whose binaries are the embedded ones, except a pg_ctl that refuses to stop (start and status still work). */
function pgBinThatWillNotStop() {
  const dir = fresh("pgbin-nostop");
  mkdirSync(dir, { recursive: true });
  for (const b of ["initdb", "postgres"]) writeFileSync(join(dir, b), `#!/bin/sh\nexec ${JSON.stringify(join(PG_BIN, b))} "$@"\n`, { mode: 0o755 });
  writeFileSync(join(dir, "pg_ctl"), `#!/bin/sh\nfor a in "$@"; do [ "$a" = stop ] && { echo "pg_ctl: refusing to stop (fixture)" >&2; exit 1; }; done\nexec ${JSON.stringify(join(PG_BIN, "pg_ctl"))} "$@"\n`, { mode: 0o755 });
  return dir;
}

test("DROP M2(i): an open that fails AFTER the server is up is still torn down by drop: the postmaster is gone and so are its files", { skip: NO_PG_BIN }, async () => {
  const { clusterScratch, postmasterPid, alive } = await import("../src/settlement-shadow/cluster.mjs");
  const { ROLES } = await import("../src/settlement-shadow/bind.mjs");
  const dir = fresh("cl-partial");
  // a role the server refuses (a syntax error), so start() throws after initdb, after the server is up
  const provider = clusterScratch({ pgBin: PG_BIN, dir, sockDir: join(dir, "s"), roles: [...ROLES, "1-not-a-role"] });
  await assert.rejects(provider.open(), /syntax error/);
  const pid = postmasterPid(join(dir, "pg", "data"));
  assert.ok(alive(pid), "the partial start left a running postmaster: the case this guards");
  assert.equal(await provider.drop(), true, "drop owns the cluster from the moment open began");
  assert.equal(alive(pid), false, "the postmaster is gone");
  assert.equal(existsSync(join(dir, "pg")), false);
  assert.equal(existsSync(join(dir, "s")), false);
});

test("DROP M2(ii): a server that will not stop is NOT dropped: false, its files kept, nothing unlinked under it", { skip: NO_PG_BIN }, async () => {
  const { clusterScratch, privateCluster, postmasterPid, alive } = await import("../src/settlement-shadow/cluster.mjs");
  const dir = fresh("cl-nostop");
  const provider = clusterScratch({ pgBin: pgBinThatWillNotStop(), dir, sockDir: join(dir, "s") });
  await provider.open();
  const data = join(dir, "pg", "data");
  const pid = postmasterPid(data);
  try {
    assert.equal(await provider.drop(), false, "a refused stop is not a drop");
    assert.ok(alive(pid), "the postmaster is still running");
    assert.ok(existsSync(join(data, "PG_VERSION")) && existsSync(join(dir, "s")), "its files are kept for an operator, not unlinked under it");
  } finally {
    // this file's own server, stopped with the real binaries
    assert.equal(await privateCluster({ pgBin: PG_BIN, dir: join(dir, "pg"), sockDir: join(dir, "s") }).teardown(), true);
  }
  assert.equal(alive(pid), false);
});

test("DROP M2(iii): the runner calls drop after an open that threw, and reports the provider's answer, never 'dropped' by default", async () => {
  const world = { dir: fresh("unused-world") };
  for (const answer of [true, false]) {
    const calls = [];
    const provider = {
      async open() { calls.push("open"); throw new Error("the server started, then a role was refused"); },
      async restore() { calls.push("restore"); },
      async drop(ctx) { calls.push(`drop:${ctx === null ? "null" : "ctx"}`); return answer; },
    };
    const capture = await captureFor({ town: townSha(), world: git(WORLD, "rev-parse", "HEAD") });
    const { verdict } = await runShadow({ captureDir: capture, workDir: fresh("work"), office: ROOT, officeSha: git(ROOT, "rev-parse", "HEAD"),
      townRepo: TOWN, worldRepo: WORLD, scratch: provider, meter: TEST_METER });
    assert.deepEqual(calls, ["open", "drop:null"], "drop is called with no context: it owns what open began");
    assert.deepEqual(verdictProblems(verdict), []);
    assert.equal(verdict.copy.dropped, answer, `the copy is dropped exactly when the provider says so (${answer})`);
    assert.equal(verdict.stages.at(-1).outcome, answer ? "ok" : "failed");
    assert.equal(verdict.status, "incomplete");
    assert.equal(verdict.refusal.code, "restore-failed");
  }
  void world;
});

test("CLEANUP VERB (the unit's ExecStopPost): it stops a server a hard stop left, removes the work and every capture; a server that will not stop keeps its files and exits 1", { skip: NO_PG_BIN }, async () => {
  const { main } = await import("../tools/settlement-shadow.mjs");
  const { privateCluster, postmasterPid, alive } = await import("../src/settlement-shadow/cluster.mjs");
  const { readdirSync } = await import("node:fs");
  // what a SIGKILL of the runner leaves: the work directory with a running cluster in it, and a capture in the inbox
  const leftBehind = async (pgBin) => {
    const work = fresh("work"), sock = join(fresh("sk"), "s");
    const c = privateCluster({ pgBin, dir: join(work, "scratch", "pg"), sockDir: sock });
    await c.start();
    const inbox = fresh("inbox");
    mkdirSync(join(inbox, "capture-20261209T030000000Z-cccccccccccc"), { recursive: true });
    writeFileSync(join(inbox, "capture-20261209T030000000Z-cccccccccccc", DUMP_FILE), "prod's data\n");
    return { work, sock, inbox, pid: postmasterPid(c.data) };
  };
  const a = await leftBehind(PG_BIN);
  assert.ok(alive(a.pid));
  assert.equal(await main(["cleanup", "--work", a.work, "--pg-bin", PG_BIN, "--sock", a.sock, "--inbox", a.inbox], { log: () => {}, err: () => {} }), 0);
  assert.equal(alive(a.pid), false, "the left-behind server is stopped");
  assert.equal(existsSync(a.work), false, "the work is gone");
  assert.deepEqual(readdirSync(a.inbox), [], "and every capture");

  const noStop = pgBinThatWillNotStop();
  const b = await leftBehind(noStop);
  try {
    const errs = [];
    assert.equal(await main(["cleanup", "--work", b.work, "--pg-bin", noStop, "--sock", b.sock], { log: () => {}, err: (l) => errs.push(l) }), 1);
    assert.ok(alive(b.pid));
    assert.ok(existsSync(join(b.work, "scratch", "pg", "data", "PG_VERSION")), "a server that will not stop keeps its files");
    assert.match(errs.join("\n"), /a server still holds .*; its files are kept for an operator/);
  } finally {
    assert.equal(await privateCluster({ pgBin: PG_BIN, dir: join(b.work, "scratch", "pg"), sockDir: b.sock }).teardown(), true);
  }
  assert.equal(await main(["cleanup", "--work", b.work], { log: () => {}, err: () => {} }), 2, "missing arguments: usage");
});
