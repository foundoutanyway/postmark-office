// settlement-candle-remote.test.mjs — THE CANDLE OFF THE BOX, AND ITS WHOLE LOCAL FALLBACK (POS-1732).
//
//   node --test test/settlement-candle-remote.test.mjs
//
// Darko, 22 December 2026: "The settlement's tests move off the box … If the result doesn't come back right, the box runs
// them itself as it does today. No new secret is needed." Two halves:
//
//   THE JUDGEMENT  deploy/settlement-candle-remote.mjs over a fake Actions API. Every negative is paired with the same
//                  fixture's matched green, so a test that passes because the reader says "fallback" to everything fails
//                  its control.
//   THE WIRING     the REAL deploy/settlement-auto.sh in the bottle (test/helpers/settlement-bottle.mjs), whose local
//                  candle is RED, against a local HTTP stub of the API in its own process. A remote green is the only way
//                  that crossing's receipt reads green; every other road must show the local red, its log and its warning.
//                  The caller's state (the clone at WORLD_TO, and a sentinel planted in it when the reader first asks)
//                  must come out byte-unchanged on both roads.
//
// It never reaches GitHub: every request goes to a fake or to 127.0.0.1.

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULTS, awaitRemoteCandle, judgeJobs, pickRun } from "../deploy/settlement-candle-remote.mjs";
import { OFFICE, SH_OK, bottle, cross, g, scratch } from "./helpers/settlement-bottle.mjs";

const REPO = "postmark-town/postmark-world";
const SHA = "a".repeat(40);
const OTHER = "b".repeat(40);
const T0 = Date.parse("2026-12-22T06:00:00Z");

const runOf = (over = {}) => ({
  id: 9001, run_number: 12, run_attempt: 1, event: "push", path: ".github/workflows/settlement-candle.yml",
  head_sha: SHA, status: "completed", conclusion: "success", html_url: "https://github.com/x/runs/9001",
  repository: { full_name: REPO }, head_repository: { full_name: REPO },
  created_at: "2026-12-22T06:00:00Z", run_started_at: "2026-12-22T06:00:20Z", ...over,
});
const stepOf = (name, over = {}) => ({ name, status: "completed", conclusion: "success",
  started_at: "2026-12-22T06:02:00Z", completed_at: "2026-12-22T06:20:00Z", ...over });
const jobOf = (over = {}, steps = null) => ({
  id: 77, name: "candle", head_sha: SHA, run_attempt: 1, status: "completed", conclusion: "success",
  started_at: "2026-12-22T06:00:30Z", completed_at: "2026-12-22T06:21:00Z", html_url: "https://github.com/x/job/77",
  steps: steps ?? [stepOf("Set up job"), stepOf(DEFAULTS.profileStep, { started_at: "2026-12-22T06:01:00Z", completed_at: "2026-12-22T06:01:30Z" }),
    stepOf(DEFAULTS.candleStep)], ...over,
});
const want = { repo: REPO, sha: SHA, workflow: DEFAULTS.workflow };
const jwant = { sha: SHA, attempt: 1, job: DEFAULTS.job, profileStep: DEFAULTS.profileStep, candleStep: DEFAULTS.candleStep };

// ── THE JUDGEMENT, PURE ─────────────────────────────────────────────────────

test("pickRun · CONTROL: the intended workflow, push, this repository, this commit, completed success — is the run", () => {
  assert.equal(pickRun([runOf()], want).state, "run");
  assert.equal(pickRun([runOf({ path: ".github/workflows/settlement-candle.yml@refs/heads/main" })], want).state, "run", "the API's @ref suffix is the same file");
});

test("pickRun · the wrong commit, workflow, event or repository (a fork) is no run at all: it waits, never passes", () => {
  for (const [why, over] of [
    ["another commit", { head_sha: OTHER }],
    ["another workflow", { path: ".github/workflows/suite.yml" }],
    ["a pull_request", { event: "pull_request" }],
    ["a workflow_dispatch", { event: "workflow_dispatch" }],
    ["a fork's head", { head_repository: { full_name: "someone/postmark-world" } }],
    ["another repository", { repository: { full_name: "someone/postmark-world" } }],
  ]) assert.equal(pickRun([runOf(over)], want).state, "wait", why);
  assert.equal(pickRun([], want).state, "wait");
  assert.equal(pickRun(null, want).state, "wait");
});

test("pickRun · only the NEWEST run and attempt speaks: an older green beside a newer red, cancelled or running is not a pass", () => {
  const older = runOf({ id: 1, run_number: 11 });
  assert.deepEqual(pickRun([older, runOf({ conclusion: "failure" })], want).state, "fallback");
  assert.equal(pickRun([older, runOf({ conclusion: "failure" })], want).reason, "run-failure");
  assert.equal(pickRun([runOf({ conclusion: "cancelled" }), older], want).reason, "run-cancelled");
  assert.equal(pickRun([older, runOf({ status: "in_progress", conclusion: null })], want).state, "wait");
  // a re-run attempt of the same run number outranks its first attempt
  assert.equal(pickRun([runOf(), runOf({ run_attempt: 2, conclusion: "failure" })], want).reason, "run-failure");
  assert.equal(pickRun([runOf({ conclusion: "failure" }), runOf({ run_attempt: 2 })], want).state, "run", "control: a green re-run outranks its red first attempt");
  assert.equal(pickRun([runOf({ conclusion: null })], want).reason, "run-no-conclusion");
  for (const c of ["skipped", "timed_out", "neutral", "action_required", "stale", "startup_failure"])
    assert.equal(pickRun([runOf({ conclusion: c })], want).state, "fallback", c);
});

test("judgeJobs · CONTROL green, against a missing/ambiguous job, wrong commit or attempt, and a step missing, skipped or red", () => {
  const ok = judgeJobs([jobOf()], jwant);
  assert.equal(ok.green, true);
  assert.equal(ok.steps.candle.name, DEFAULTS.candleStep);
  for (const [reason, jobs] of [
    ["job-missing", [jobOf({ name: "suite" })]],
    ["job-missing", []],
    ["job-ambiguous", [jobOf(), jobOf({ id: 78 })]],
    ["job-wrong-commit", [jobOf({ head_sha: OTHER })]],
    ["job-wrong-attempt", [jobOf({ run_attempt: 2 })]],
    ["job-failure", [jobOf({ conclusion: "failure" })]],
    ["job-in_progress", [jobOf({ status: "in_progress", conclusion: null })]],
    ["candle-step-missing", [jobOf({}, [stepOf(DEFAULTS.profileStep)])]],
    ["candle-step-skipped", [jobOf({}, [stepOf(DEFAULTS.profileStep), stepOf(DEFAULTS.candleStep, { conclusion: "skipped" })])]],
    ["candle-step-failure", [jobOf({}, [stepOf(DEFAULTS.profileStep), stepOf(DEFAULTS.candleStep, { conclusion: "failure" })])]],
    ["candle-step-ambiguous", [jobOf({}, [stepOf(DEFAULTS.profileStep), stepOf(DEFAULTS.candleStep), stepOf(DEFAULTS.candleStep)])]],
    ["profile-step-missing", [jobOf({}, [stepOf(DEFAULTS.candleStep)])]],
    ["profile-step-skipped", [jobOf({}, [stepOf(DEFAULTS.profileStep, { conclusion: "skipped" }), stepOf(DEFAULTS.candleStep)])]],
  ]) assert.deepEqual(judgeJobs(jobs, jwant), { green: false, reason }, reason);
});

// ── THE BOUNDED WAIT, OVER A FAKE API ───────────────────────────────────────

/** A fake fetch: `answers` is a list (one per request, the last repeats) of { runs } | { jobs } | { status } | { throw }. */
function fakeApi(script, { rate = "50" } = {}) {
  const asked = [];
  let clock = T0;
  const fetchImpl = async (url) => {
    asked.push(url);
    const isJobs = /\/jobs\?/.test(url);
    const step = script(isJobs, asked.length);
    if (step.throw) throw new Error(step.throw);
    const headers = new Map([["x-ratelimit-remaining", step.rate ?? rate]]);
    return { status: step.status ?? 200, headers: { get: (k) => headers.get(k) ?? null },
      json: async () => (step.bad ? JSON.parse("{") : isJobs ? { jobs: step.jobs ?? [jobOf()] } : { workflow_runs: step.runs ?? [runOf()] }) };
  };
  return { asked, fetchImpl, now: () => clock, sleep: async (ms) => { clock += ms; } };
}
const wait = (api, over = {}) => awaitRemoteCandle({ repo: REPO, sha: SHA, waitMin: 10, pollS: 120, ...api, ...over });

test("awaitRemoteCandle · CONTROL: a matched green answers green, with the run, the job, both steps and the job's own timing", async () => {
  const api = fakeApi(() => ({}));
  const v = await wait(api);
  assert.equal(v.verdict, "green");
  assert.equal(v.reason, "matched");
  assert.equal(v.run.id, 9001);
  assert.equal(v.job_detail.name, "candle");
  assert.deepEqual(v.timing_min, { queued: 0.33, job: 20.5, candle_step: 18, push_to_result: 21 });
  assert.equal(api.asked.length, 2);
  assert.match(api.asked[0], new RegExp(`/repos/${REPO}/actions/workflows/settlement-candle\\.yml/runs\\?head_sha=${SHA}&event=push`));
  assert.match(api.asked[1], /\/actions\/runs\/9001\/attempts\/1\/jobs/);
});

test("awaitRemoteCandle · a run that turns up late is waited for; then the same matched green", async () => {
  const api = fakeApi((isJobs, n) => (isJobs ? {} : n === 1 ? { runs: [] } : n === 2 ? { runs: [runOf({ status: "queued", conclusion: null })] } : {}));
  const v = await wait(api);
  assert.equal(v.verdict, "green");
  assert.equal(v.waited_min, 4, "two polls of two minutes");
});

test("awaitRemoteCandle · every road that did not come back right is a FALLBACK with its reason, never green", async () => {
  const cases = [
    ["timeout-no-run", () => ({ runs: [] })],
    ["timeout-no-run", () => ({ runs: [runOf({ head_sha: OTHER })] })],
    ["timeout-still-running", (j) => (j ? {} : { runs: [runOf({ status: "in_progress", conclusion: null })] })],
    ["run-failure", () => ({ runs: [runOf({ id: 1, run_number: 11 }), runOf({ conclusion: "failure" })] })],
    ["run-cancelled", () => ({ runs: [runOf({ conclusion: "cancelled" })] })],
    ["candle-step-skipped", (j) => (j ? { jobs: [jobOf({}, [stepOf(DEFAULTS.profileStep), stepOf(DEFAULTS.candleStep, { conclusion: "skipped" })])] } : {})],
    ["job-wrong-attempt", (j) => (j ? { jobs: [jobOf({ run_attempt: 2 })] } : {})],
    ["job-missing", (j) => (j ? { jobs: [] } : {})],
    ["api-error", () => ({ status: 500 })],
    ["api-error", () => ({ status: 404 })],
    ["api-error", (j) => (j ? { status: 502 } : {})],
    ["api-error", () => ({ throw: "ECONNREFUSED" })],
    ["api-error", () => ({ bad: true })],
    ["rate-limit", () => ({ status: 403 })],
    ["rate-limit", () => ({ status: 429 })],
    ["rate-limit", () => ({ runs: [], rate: "3" })],
  ];
  for (const [reason, script] of cases) {
    const v = await wait(fakeApi(script));
    assert.equal(v.verdict, "fallback", reason);
    assert.equal(v.reason, reason, `${reason}: ${JSON.stringify(v)}`);
  }
});

test("awaitRemoteCandle · the wait, the request budget and the rate floor are BOUNDED", async () => {
  const api = fakeApi(() => ({ runs: [] }));
  const v = await wait(api, { waitMin: 45, pollS: 120 });
  assert.equal(v.reason, "timeout-no-run");
  assert.ok(v.waited_min <= 45, `waited ${v.waited_min}m`);
  assert.equal(api.asked.length, 23, "one look per two minutes over 45 minutes, and no more");
  const budget = fakeApi(() => ({ runs: [] }));
  const b = await wait(budget, { waitMin: 600, maxRequests: 5 });
  assert.equal(b.reason, "request-budget-spent");
  assert.equal(budget.asked.length, 5);
  const floor = fakeApi((j, n) => ({ runs: [], rate: String(9 - n) }));
  const f = await wait(floor, { waitMin: 600, rateReserve: 5 });
  assert.equal(f.reason, "rate-limit");
  assert.equal(floor.asked.length, 4, "it stops when the unauthenticated hour is at its reserve");
});

test("awaitRemoteCandle · a bad repository or sha never asks at all", async () => {
  for (const [reason, over] of [["bad-sha", { sha: "HEAD" }], ["bad-sha", { sha: SHA.slice(0, 12) }], ["bad-sha", { sha: SHA.toUpperCase() }], ["bad-repo", { repo: "../x" }], ["bad-repo", { repo: "x/.." }], ["bad-repo", { repo: "x/y/z" }], ["bad-repo", { repo: "x/y?z" }]]) {
    const api = fakeApi(() => ({}));
    assert.equal((await wait(api, over)).reason, reason);
    assert.equal(api.asked.length, 0);
  }
});

// ── THE WIRING: the real script, a red local candle, a local API stub ───────

const skip = !SH_OK && "no POSIX sh";
const BOTTLE_REPO = "fixture/world";

// The stub runs in its own process: the bottle's cross() blocks this one. It answers for whatever sha it is asked about,
// logs every request, and on its first request plants a sentinel in the caller's clone and records the clone's HEAD.
const STUB = join(scratch, "candle-api-stub.mjs");
writeFileSync(STUB, `
import { createServer } from "node:http";
import { appendFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const [portFile, log, mode, clone] = process.argv.slice(2);
const repo = ${JSON.stringify(BOTTLE_REPO)};
let planted = false;
let lastSha = "";
createServer((req, res) => {
  appendFileSync(log, req.url + "\\n");
  if (!planted) {
    planted = true;
    writeFileSync(join(clone, "caller-sentinel"), "the caller's state, as it stood when the reader first asked\\n");
    writeFileSync(log + ".head", execFileSync("git", ["-C", clone, "rev-parse", "HEAD"], { encoding: "utf8" }));
  }
  const sha = new URL(req.url, "http://x").searchParams.get("head_sha") ?? "";
  const run = { id: 4242, run_number: 3, run_attempt: 1, event: "push", path: ".github/workflows/settlement-candle.yml",
    head_sha: sha, status: "completed", conclusion: mode === "red" ? "failure" : "success", html_url: "https://example.invalid/runs/4242",
    repository: { full_name: repo }, head_repository: { full_name: repo }, created_at: "2026-12-22T06:00:00Z", run_started_at: "2026-12-22T06:00:10Z" };
  res.setHeader("content-type", "application/json");
  res.setHeader("x-ratelimit-remaining", "55");
  if (req.url.includes("/jobs")) {
    const step = (name, conclusion = "success") => ({ name, status: "completed", conclusion, started_at: "2026-12-22T06:01:00Z", completed_at: "2026-12-22T06:15:00Z" });
    res.end(JSON.stringify({ jobs: [{ id: 1, name: "candle", head_sha: lastSha, run_attempt: 1, status: "completed", conclusion: "success",
      started_at: "2026-12-22T06:00:20Z", completed_at: "2026-12-22T06:16:00Z",
      steps: [step(${JSON.stringify(DEFAULTS.profileStep)}), step(${JSON.stringify(DEFAULTS.candleStep)}, mode === "skipped" ? "skipped" : "success")] }] }));
    return;
  }
  lastSha = sha;
  res.end(JSON.stringify({ workflow_runs: mode === "none" ? [] : [run] }));
}).listen(0, "127.0.0.1", function () { writeFileSync(portFile, String(this.address().port)); });
`);

async function withStub(mode, clone, fn) {
  const tag = `${mode}-${Math.random().toString(36).slice(2, 8)}`;
  const portFile = join(scratch, `port-${tag}`);
  const log = join(scratch, `asked-${tag}`);
  writeFileSync(log, "");
  const child = spawn(process.execPath, [STUB, portFile, log, mode, clone], { stdio: "ignore" });
  try {
    for (let i = 0; i < 200 && !existsSync(portFile); i++) await new Promise((r) => setTimeout(r, 25));
    const port = readFileSync(portFile, "utf8");
    const asked = () => readFileSync(log, "utf8").split("\n").filter(Boolean);
    const head = () => (existsSync(`${log}.head`) ? readFileSync(`${log}.head`, "utf8").trim() : null);
    return await fn(`http://127.0.0.1:${port}`, asked, head);
  } finally {
    child.kill();
  }
}

/** One crossing: a bottle whose LOCAL candle is red, the reader copied in beside the real script. */
async function crossing(mode, env = {}, { localRed = true } = {}) {
  const b = bottle({ suiteRed: localRed, suiteReds: ["not ok 7 - a red only the box candle sees"] });
  copyFileSync(join(OFFICE, "deploy", "settlement-candle-remote.mjs"), join(b.office, "deploy", "settlement-candle-remote.mjs"));
  const clone = join(b.root, "the-clone");
  return withStub(mode, clone, async (api, asked, head) => {
    const run = cross(b, { SETTLEMENT_CLONE: clone, SETTLEMENT_CANDLE_REPO: BOTTLE_REPO, SETTLEMENT_CANDLE_API: api,
      SETTLEMENT_CANDLE_WAIT_MIN: "0", SETTLEMENT_CANDLE_POLL_S: "1", ...env });
    return { ...run, b, asked: asked(), headAtAsk: head() };
  });
}
/** The caller's state after the run: where the clone stands, what it carries, and the sentinel's bytes. */
const callerState = (clone) => ({
  head: g(clone, "rev-parse", "HEAD"),
  porcelain: g(clone, "status", "--porcelain"),
  sentinel: existsSync(join(clone, "caller-sentinel")) ? readFileSync(join(clone, "caller-sentinel"), "utf8") : null,
});
const SENTINEL = "the caller's state, as it stood when the reader first asked\n";
/** The crossing's closing line: what the service journal keeps. */
const journal = (run) => run.res.stdout.split("\n").filter((l) => l.startsWith("[settlement-auto] S")).pop() ?? "";
const localRan = (run) => run.receipt?.suite?.red === true && /SUITE WARNING/.test(run.res.stderr);

test("THE WIRING · CONTROL: a matched remote green is the receipt's green — the box's red candle never ran — and the caller's state is untouched", { skip }, async () => {
  const run = await crossing("green", { SETTLEMENT_CANDLE_REMOTE: "1" });
  assert.equal(run.res.status, 0, run.res.stderr.slice(-1500));
  assert.equal(run.receipt?.status, "published");
  assert.deepEqual(run.receipt?.suite, { ran: true, red: false, reds: [], reds_total: 0, log: null });
  assert.ok(!localRan(run), "the local red candle ran although the Actions result came back right");
  assert.ok(!existsSync(join(run.b.office, "settlement-last-suite.log")), "a local red log was kept");
  assert.equal(run.escalations, null, "nothing escalated");
  assert.match(journal(run), /\(suite green \(on Actions, run 4242 attempt 1 https:\/\/example\.invalid\/runs\/4242\)\)$/, "the journal line names the run");
  // it asked about exactly the commit the crossing pushed, and that commit is where the caller still stands
  const worldTo = run.receipt?.world_to;
  assert.match(worldTo ?? "", /^[0-9a-f]{40}$/);
  assert.match(run.asked[0], new RegExp(`/repos/${BOTTLE_REPO}/actions/workflows/settlement-candle\\.yml/runs\\?head_sha=${worldTo}&event=push`));
  assert.equal(g(run.b.origin, "rev-parse", "main"), worldTo, "WORLD_TO is origin's main");
  assert.equal(run.headAtAsk, worldTo);
  assert.deepEqual(callerState(run.clone), { head: worldTo, porcelain: "?? caller-sentinel", sentinel: SENTINEL });
});

test("THE WIRING · no run came back (wait spent): the WHOLE local candle runs, its red, its log and its warning stand; caller state untouched", { skip }, async () => {
  const run = await crossing("none", { SETTLEMENT_CANDLE_REMOTE: "1" });
  assert.equal(run.res.status, 0, run.res.stderr.slice(-1500));
  assert.match(run.res.stderr, /did not come back right \(timeout-no-run\) — the box runs the whole candle itself/);
  assert.ok(localRan(run), run.res.stderr.slice(-1500));
  assert.deepEqual(run.receipt.suite.reds, ["not ok 7 - a red only the box candle sees"]);
  assert.equal(run.receipt.suite.log, "settlement-last-suite.log");
  assert.match(readFileSync(join(run.b.office, "settlement-last-suite.log"), "utf8"), /not ok 7/);
  assert.equal(run.escalations, "FILED suite-warning\n");
  assert.deepEqual(callerState(run.clone), { head: run.receipt.world_to, porcelain: "?? caller-sentinel", sentinel: SENTINEL });
  assert.equal(run.headAtAsk, run.receipt.world_to);
});

test("THE WIRING · a remote RED is never read as anything but a fallback: the box runs the whole candle and reports its own red", { skip }, async () => {
  const run = await crossing("red", { SETTLEMENT_CANDLE_REMOTE: "1" });
  assert.equal(run.res.status, 0, run.res.stderr.slice(-1500));
  assert.match(run.res.stderr, /\(run-failure\) — the box runs the whole candle itself/);
  assert.ok(localRan(run));
  assert.equal(run.escalations, "FILED suite-warning\n");
  assert.equal(run.asked.length, 1, "a red run's jobs are not even read");
  assert.match(journal(run), /suite RED after the push — a warning, filed; run on the box because the Actions result run-failure \(run 4242 attempt 1\)\)$/);
});

test("THE WIRING · a SKIPPED candle step under a green run falls back to the whole local candle", { skip }, async () => {
  const run = await crossing("skipped", { SETTLEMENT_CANDLE_REMOTE: "1" });
  assert.equal(run.res.status, 0, run.res.stderr.slice(-1500));
  assert.match(run.res.stderr, /\(candle-step-skipped\)/);
  assert.ok(localRan(run));
  assert.equal(run.asked.length, 2);
});

test("THE WIRING · switched OFF (the default) never asks: today's local candle, byte for byte", { skip }, async () => {
  const run = await crossing("green", {});
  assert.equal(run.res.status, 0, run.res.stderr.slice(-1500));
  assert.deepEqual(run.asked, [], "the reader asked the API although the remote road is off");
  assert.ok(localRan(run));
  assert.doesNotMatch(run.res.stderr, /Actions result/);
  assert.match(journal(run), /\(suite RED after the push — a warning, filed\)$/, "today's closing line, unchanged");
});

test("THE WIRING · a DRY run stays on the local road even when switched on", { skip }, async () => {
  const run = await crossing("green", { SETTLEMENT_CANDLE_REMOTE: "1", SETTLEMENT_DRY: "1" });
  assert.equal(run.res.status, 0, run.res.stderr.slice(-1500));
  assert.deepEqual(run.asked, [], "a dry run asked the API");
  assert.equal(run.receipt?.suite?.red, true, "the dry rehearsal's own candle ran");
});

test("THE WIRING · the fallback's reason stays on the journal line even when the box's own whole candle then goes GREEN", { skip }, async () => {
  const run = await crossing("none", { SETTLEMENT_CANDLE_REMOTE: "1" }, { localRed: false });
  assert.equal(run.res.status, 0, run.res.stderr.slice(-1500));
  assert.deepEqual(run.receipt?.suite, { ran: true, red: false, reds: [], reds_total: 0, log: null });
  assert.doesNotMatch(run.res.stderr, /SUITE WARNING/);
  assert.match(journal(run), /\(suite green; run on the box because the Actions result timeout-no-run\)$/, "a box green must not read as an Actions green");
  assert.doesNotMatch(journal(run), /on Actions/);
});
