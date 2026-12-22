#!/usr/bin/env node
// settlement-candle-remote.mjs — THE SETTLEMENT'S CANDLE, READ BACK FROM A GITHUB RUNNER (POS-1732).
//
//   node deploy/settlement-candle-remote.mjs --repo <owner/name> --sha <world commit> [--workflow settlement-candle.yml]
//        [--job candle] [--profile-step <name>] [--candle-step <name>] [--api https://api.github.com]
//        [--wait-min 45] [--poll-s 120] [--max-requests 40] [--rate-reserve 5]
//
// RULED (Darko, 22 December 2026, POS-1732, "1 and 2 are yeses"): "The settlement's tests move off the box … the same tests,
// all of them, on GitHub's machines instead. If the result doesn't come back right, the box runs them itself as it does today.
// No new secret is needed." The settlement's own push to World main starts the candle workflow on the exact commit it pushed
// (no dispatch, no token). This reads that run's PUBLIC metadata, unauthenticated, and says one of two things:
//
//   green     the intended workflow, started by a push, in this repository (not a fork), on exactly this commit, on its newest
//             run and newest attempt, completed success; its one named job completed success on the same commit and attempt;
//             and inside it the profile step and the candle step BOTH ran and succeeded (a skipped step is not a pass).
//   fallback  anything else, with why: no run yet when the wait ran out, still running when it ran out, cancelled, failed (a
//             red: its log needs a signed-in read, which is not this reader's, so the box runs the whole candle itself and keeps
//             its own log, exactly as today), the wrong workflow, event, repository or commit, a job or step missing or skipped,
//             an API error, a rate limit near its floor, or this reader's own request budget spent.
//
// It NEVER answers green on anything it did not read as green, and it changes nothing: no write, no rerun, no dispatch, no state.
// The caller (deploy/settlement-auto.sh) runs today's local candle on every fallback. Exit 0 green, 3 fallback, 2 usage; the
// verdict is always written as one JSON object on stdout.

import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULTS = Object.freeze({
  workflow: "settlement-candle.yml",
  job: "candle",
  profileStep: "the box's profile",
  candleStep: "npm run test:candle",
  api: "https://api.github.com",
  waitMin: 45,
  pollS: 120,
  maxRequests: 40,
  rateReserve: 5,
});

const SHA_RE = /^[0-9a-f]{40}$/;
const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.\.?$)[A-Za-z0-9_.-]+$/;
const PENDING = new Set(["queued", "in_progress", "waiting", "requested", "pending"]);

/**
 * WHICH RUN SPEAKS FOR THIS COMMIT. PURE. `runs` is the API's `workflow_runs`. Only runs of this workflow file, started by a
 * push, in this repository from this repository, on exactly `sha` are candidates; the newest of them (run number, then attempt)
 * is the only one that speaks. An older green beside a newer red or a newer pending run is not a pass.
 * Returns { state: "wait" } (none yet, or the newest still running), { state: "fallback", reason }, or { state: "run", run }.
 */
export function pickRun(runs, { repo, sha, workflow }) {
  const path = `.github/workflows/${workflow}`;
  const mine = (runs ?? []).filter((r) => r && r.head_sha === sha && String(r.path ?? "").split("@")[0] === path
    && r.event === "push" && r.repository?.full_name === repo && r.head_repository?.full_name === repo);
  if (!mine.length) return { state: "wait", reason: "no run of the workflow on this commit yet" };
  mine.sort((a, b) => (b.run_number - a.run_number) || ((b.run_attempt ?? 1) - (a.run_attempt ?? 1)));
  const run = mine[0];
  if (PENDING.has(run.status)) return { state: "wait", reason: `the run is ${run.status}`, run };
  if (run.status !== "completed") return { state: "fallback", reason: `run-status-${run.status}`, run };
  if (run.conclusion !== "success") return { state: "fallback", reason: `run-${run.conclusion ?? "no-conclusion"}`, run };
  return { state: "run", run };
}

/**
 * DID THE CANDLE ITSELF RUN, AND PASS. PURE. `jobs` is the API's `jobs` for the run's attempt. Exactly one job of this name;
 * it completed success on the same commit and attempt; its profile step and its candle step each exist, completed, success.
 * Returns { green: true, job, steps } or { green: false, reason }.
 */
export function judgeJobs(jobs, { sha, attempt, job, profileStep, candleStep }) {
  const named = (jobs ?? []).filter((j) => j && j.name === job);
  if (named.length !== 1) return { green: false, reason: named.length ? "job-ambiguous" : "job-missing" };
  const j = named[0];
  if (j.head_sha !== sha) return { green: false, reason: "job-wrong-commit" };
  if ((j.run_attempt ?? 1) !== attempt) return { green: false, reason: "job-wrong-attempt" };
  if (j.status !== "completed" || j.conclusion !== "success") return { green: false, reason: `job-${j.conclusion ?? j.status}` };
  const steps = {};
  for (const [key, name] of [["profile", profileStep], ["candle", candleStep]]) {
    const s = (j.steps ?? []).filter((x) => x && x.name === name);
    if (s.length !== 1) return { green: false, reason: s.length ? `${key}-step-ambiguous` : `${key}-step-missing` };
    if (s[0].status !== "completed" || s[0].conclusion !== "success") return { green: false, reason: `${key}-step-${s[0].conclusion ?? s[0].status}` };
    steps[key] = { name, started_at: s[0].started_at ?? null, completed_at: s[0].completed_at ?? null };
  }
  return { green: true, job: { id: j.id, name: j.name, started_at: j.started_at ?? null, completed_at: j.completed_at ?? null, html_url: j.html_url ?? null }, steps };
}

const minutesBetween = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 600) / 100 : null);

/**
 * THE BOUNDED WAIT. `fetchImpl`, `now` and `sleep` are injected so every road can be driven without GitHub or a clock.
 * Polls until a verdict or the deadline; spends at most `maxRequests` and stops at `rateReserve` remaining.
 */
export async function awaitRemoteCandle(opts) {
  const o = { ...DEFAULTS, ...opts };
  const { repo, sha, fetchImpl = globalThis.fetch, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = o;
  const started = now();
  const deadline = started + o.waitMin * 60_000;
  let requests = 0;
  let rateRemaining = null;
  const out = (verdict, reason, extra = {}) => ({
    verdict, reason, repo, sha, workflow: o.workflow, job: o.job,
    waited_min: Math.round((now() - started) / 600) / 100, requests, rate_remaining: rateRemaining, ...extra,
  });
  if (!REPO_RE.test(String(repo ?? ""))) return out("fallback", "bad-repo");
  if (!SHA_RE.test(String(sha ?? ""))) return out("fallback", "bad-sha");

  const get = async (path) => {
    if (requests >= o.maxRequests) throw Object.assign(new Error("request budget spent"), { reason: "request-budget-spent" });
    if (rateRemaining !== null && rateRemaining <= o.rateReserve) throw Object.assign(new Error("rate limit at its floor"), { reason: "rate-limit" });
    requests++;
    let res;
    try {
      res = await fetchImpl(`${o.api}${path}`, { headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "postmark-settlement-candle" }, signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      throw Object.assign(new Error(`network: ${e?.message ?? e}`), { reason: "api-error" });
    }
    const left = Number(res.headers?.get?.("x-ratelimit-remaining"));
    if (Number.isFinite(left)) rateRemaining = left;
    if (res.status === 403 || res.status === 429) throw Object.assign(new Error(`HTTP ${res.status}`), { reason: "rate-limit" });
    if (res.status !== 200) throw Object.assign(new Error(`HTTP ${res.status}`), { reason: "api-error" });
    try { return await res.json(); } catch { throw Object.assign(new Error("unreadable JSON"), { reason: "api-error" }); }
  };

  const runsPath = `/repos/${repo}/actions/workflows/${encodeURIComponent(o.workflow)}/runs?head_sha=${sha}&event=push&per_page=20`;
  let last = null;
  try {
    for (;;) {
      const picked = pickRun((await get(runsPath)).workflow_runs, { repo, sha, workflow: o.workflow });
      last = picked;
      if (picked.state === "fallback") return out("fallback", picked.reason, { run: runOf(picked.run) });
      if (picked.state === "run") {
        const attempt = picked.run.run_attempt ?? 1;
        const jobs = (await get(`/repos/${repo}/actions/runs/${picked.run.id}/attempts/${attempt}/jobs?per_page=50`)).jobs;
        const j = judgeJobs(jobs, { sha, attempt, job: o.job, profileStep: o.profileStep, candleStep: o.candleStep });
        if (!j.green) return out("fallback", j.reason, { run: runOf(picked.run) });
        return out("green", "matched", {
          run: runOf(picked.run), job_detail: j.job, steps: j.steps,
          timing_min: {
            queued: minutesBetween(picked.run.created_at, picked.run.run_started_at ?? j.job.started_at),
            job: minutesBetween(j.job.started_at, j.job.completed_at),
            candle_step: minutesBetween(j.steps.candle.started_at, j.steps.candle.completed_at),
            push_to_result: minutesBetween(picked.run.created_at, j.job.completed_at),
          },
        });
      }
      if (now() + o.pollS * 1000 > deadline) return out("fallback", last?.run ? "timeout-still-running" : "timeout-no-run", { run: runOf(last?.run) });
      await sleep(o.pollS * 1000);
    }
  } catch (e) {
    return out("fallback", e?.reason ?? "api-error", { detail: String(e?.message ?? e).slice(0, 200), run: runOf(last?.run) });
  }
}

const runOf = (r) => (r ? { id: r.id, run_number: r.run_number, attempt: r.run_attempt ?? 1, event: r.event, path: r.path, head_sha: r.head_sha,
  status: r.status, conclusion: r.conclusion, html_url: r.html_url ?? null, created_at: r.created_at ?? null, run_started_at: r.run_started_at ?? null } : null);

function args(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith("--")) continue;
    a[k.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv[++i];
  }
  for (const n of ["waitMin", "pollS", "maxRequests", "rateReserve"]) if (a[n] !== undefined) a[n] = Number(a[n]);
  return a;
}

async function main() {
  const a = args(process.argv.slice(2));
  if (!a.repo || !a.sha) {
    process.stderr.write("usage: settlement-candle-remote.mjs --repo <owner/name> --sha <commit> [options]\n");
    process.exit(2);
  }
  for (const n of ["waitMin", "pollS", "maxRequests", "rateReserve"]) {
    if (a[n] !== undefined && !(Number.isFinite(a[n]) && a[n] >= 0)) { process.stderr.write(`--${n} is not a number\n`); process.exit(2); }
  }
  const verdict = await awaitRemoteCandle(a);
  process.stdout.write(`${JSON.stringify(verdict, null, 1)}\n`);
  process.exit(verdict.verdict === "green" ? 0 : 3);
}

// Entry guard: real paths, as settlement-escalate.mjs (the junction lesson); the URL compare is only the fallback.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) main();
