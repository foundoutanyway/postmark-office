#!/usr/bin/env node
// read-eval/run.mjs — the read-shape eval: candidate bare-read shapes, measured by
// fresh test agents on real errands (POS-486).
//
//   node tools/read-eval/run.mjs --out <dir> [--variants v0,v1,v2] [--tasks 1-8] [--repeats 2]
//                                [--handle sol-of-garrison] [--model sonnet] [--effort medium]
//   node tools/read-eval/run.mjs --report <dir>        # the results page again, from the run files
//   node tools/read-eval/run.mjs --regrade <dir>       # grade a round's kept answers again (a grader fix), no agent, no office;
//                                                      # it rewrites <dir>/runs/*.json and results.md, so run it on a copy of the round
//   node tools/read-eval/run.mjs --sweep               # drop read_eval_* databases a killed round left
//   node tools/read-eval/run.mjs --controls --out <dir> # every grader passes a scripted solution and fails an empty run (no agent)
//
// THE BENCHMARK ROUND (POS-790), one command, on the code and read shape prod serves:
//
//   node tools/read-eval/run.mjs --door bench --office-ref release/<week>.<n> --out <dir> [--repeats 2]
//
// `--door bench` is bench-tasks.mjs's eight tasks at the one variant `prod`;
// `--office-ref` serves that ref's office from a detached worktree under this
// tree's .read-eval/ (officeAt, below) while the harness and its tasks are this tree's, and
// the round file names both shas. Add `--controls` first to prove the graders on
// that office with no agent. The release prod serves is the newest
// `release/<week>.<n>` tag (postmark-internal SHIPPING § 2.9).
//
// One ROUND builds the seeded town once (office.mjs § prepareRound, ~3½ minutes),
// then for each (variant, task, repeat) boots a local office on a fresh copy of
// the seed at that WORLD_READ_SHAPE, hands one fresh agent the errand
// (agent.mjs), grades what the run left behind (tasks.mjs), asks the agent the
// closing feedback question, and writes `<out>/runs/<run>.json`. The results
// page is `<out>/results.md`.
//
// LOAD. The meeps' Letta server shares this machine (POS-416), so runs go one
// at a time (it would allow two; the shared town clone does not).
//
// Everything is local: the office, its store (a database on this tree's own
// Postgres) and its clones. Nothing reaches dev or prod.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { PROD_SHAPE, bootRun, callTool, clonesClean, prepareRound } from "./office.mjs";
import { claudeCommand, isStoreName, codexHome, runAgent, runCodexAgent } from "./agent.mjs";
import { FEEDBACK_PROMPT, TASKS, onParcel, systemPrompt, truthFor } from "./tasks.mjs";
import { DOOR_TASKS, SEED, doorTruthFor } from "./door-tasks.mjs";
import { BENCH_TASKS, benchTruthFor, callsBeforeAnswer } from "./bench-tasks.mjs";
import { writeReport } from "./report.mjs";
import { SOLVED } from "./controls.mjs";

const OFFICE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

function argv(names) {
  const a = process.argv.slice(2);
  const out = {};
  for (let i = 0; i < a.length; i++) {
    const k = a[i].replace(/^--/, "");
    if (!names.includes(k)) throw new Error(`unknown argument ${a[i]} (known: ${names.map((n) => `--${n}`).join(" ")})`);
    out[k] = a[i + 1] && !a[i + 1].startsWith("--") ? a[++i] : true;
  }
  return out;
}

const range = (s) => String(s).split(",").flatMap((p) => {
  const m = /^(\d+)-(\d+)$/.exec(p);
  return m ? Array.from({ length: Number(m[2]) - Number(m[1]) + 1 }, (_, i) => Number(m[1]) + i) : [Number(p)];
});

const stamp = () => new Date().toISOString();
const log = (s) => console.log(`[${stamp().slice(11, 19)}Z] ${s}`);

/**
 * THE OFFICE AT A REF (POS-790): a detached worktree of `ref` at
 * <this tree>/.read-eval/office-<sha> (git-ignored), made once and reused.
 * Nothing is installed, fetched or linked into it: a package it imports
 * resolves up the folders to this tree's node_modules, and the stand-in is
 * handed this tree's town and world clones as its sources (office.mjs §
 * prepareRound); the office itself writes only to the stand-in's scratch
 * clones, named in its env. That holds only while the ref and this tree agree
 * on those two, so it refuses otherwise: the lockfile and the clone pins
 * (test/clone-pins.json). The town's pinned code is the served ref's own
 * (its src/town-pins, and the stand-in writes its pins from the town clone with
 * the ref's tools/town-pins.mjs), so this tree's is not compared: it parted from
 * release/2026-w48.35's when week 52 took week 50's restoration (#1426). No link
 * means no junction for a remover to follow on Windows (CRAFT/WINDOWS-AND-BASH),
 * so the worktree goes with a plain `git worktree remove <dir>` when the round
 * is done; the harness leaves it.
 */
function officeAt(ref) {
  const g = (...a) => execFileSync("git", ["-C", OFFICE, ...a], { encoding: "utf8" }).trim();
  const sha = g("rev-parse", "--verify", `${ref}^{commit}`);
  for (const p of ["package-lock.json", "test/clone-pins.json"]) {
    try { g("diff", "--quiet", sha, "HEAD", "--", p); }
    catch { throw new Error(`${ref} (${sha.slice(0, 9)}) and this tree differ in ${p}: its office cannot use this tree's node_modules and clones; serve it from a pool tree of its own`); }
  }
  const dir = join(OFFICE, ".read-eval", `office-${sha.slice(0, 9)}`);
  if (!existsSync(dir)) {
    mkdirSync(dirname(dir), { recursive: true });
    g("worktree", "add", "--detach", dir, sha);
    log(`office ${ref} at ${dir} (${sha.slice(0, 9)}); when the round is done: git worktree remove ${dir}`);
  }
  if (execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== sha) throw new Error(`${dir} is not at ${ref} (${sha})`);
  return dir;
}

/** Put a clone back at the round's head after a run that committed to it (a stake commits to the town clone's ledger). */
function restoreClones(round) {
  const g = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  for (const [repo, head] of [[round.clones.town, round.clones.townHead], [round.clones.world, round.clones.worldHead]]) {
    if (g(repo, "rev-parse", "HEAD") === head && g(repo, "status", "--porcelain") === "") continue;
    if (g(repo, "status", "--porcelain", "--untracked-files=normal").split("\n").some((l) => l.startsWith("??")))
      throw new Error(`${repo} holds untracked files after a run; the round stops rather than guess what wrote them`);
    g(repo, "checkout", "-q", "-f", "-B", "main", head); // the harness's own scratch clone, back to the seed
  }
  if (!clonesClean(round)) throw new Error("a clone would not go back to the round's seed");
}

async function sweep() {
  const { default: pg } = await import("pg");
  const ready = readFileSync(join(OFFICE, "..", `${OFFICE.replace(/\\/g, "/").split("/").pop()}.pg`, "READY"), "utf8");
  const port = Number(/(\d{4,5})/.exec(ready)?.[1]);
  const c = new pg.Client({ host: "127.0.0.1", port, user: "postgres", password: "local", database: "postgres" });
  await c.connect();
  try {
    const dbs = (await c.query("SELECT datname FROM pg_database WHERE datname LIKE 'read\\_eval\\_%'")).rows.map((r) => r.datname);
    for (const d of dbs) {
      await c.query(`ALTER DATABASE ${d} IS_TEMPLATE false`).catch(() => {});
      await c.query(`DROP DATABASE IF EXISTS ${d} WITH (FORCE)`);
    }
    log(`dropped ${dbs.length}: ${dbs.join(", ") || "none"}`);
  } finally { await c.end(); }
}

/** The graders' controls: each must pass the scripted solution and fail the empty run. */
async function controls({ round, truth, taskIds, out, door = "world", SUITE = TASKS, shape = "v0" }) {
  const rows = [];
  for (const id of taskIds) {
    const task = SUITE.find((t) => t.id === id);
    for (const kind of ["solved", "empty"]) {
      const office = await bootRun(round, { shape, runId: `${process.pid}_ctl_${kind}_${id}`, log });
      try {
        const done = kind === "solved" ? await SOLVED[door][id]({ office, truth }) : {};
        const graded = await task.grade({ answer: done.answer ?? "", truth, query: office.query, round, calls: done.log ?? [] });
        // POS-790: a solved bench run's own read must hold the answer (the new number's check, on the seeded town's real answers)
        const held = task.holds ? (done.log ?? []).some((c) => !c.is_error && c.text && task.holds(c.text, truth)) : null;
        const ok = kind === "solved" ? graded.pass && held !== false : !graded.pass;
        rows.push({ task: id, kind, pass: graded.pass, ok, why: graded.why, ...(held != null && kind === "solved" ? { read_holds_answer: held } : {}),
          refusals: [...(done.calls ?? []).filter((c) => c.isError).map((c) => c.body?.defect ?? c.body), ...(done.log ?? []).filter((c) => c.is_error).map((c) => String(c.text).slice(0, 300))],
          // a wrong control keeps what it needs to name itself: each call's answer, whether the office had exited, its stderr's tail
          ...(ok ? {} : { calls: (done.log ?? []).map((c) => ({ tool: c.tool, args: c.args, is_error: c.is_error, answer: String(c.text ?? "").slice(0, 300) })),
            office_exited: office.exited() || null, office_stderr: office.stderr().slice(-2000) }) });
        log(`control ${id} ${task.name} ${kind}: ${ok ? "OK" : "WRONG"} (pass=${graded.pass}${held != null && kind === "solved" ? `, its read holds the answer: ${held}` : ""}) · ${graded.why}`);
      } finally { await office.stop(); restoreClones(round); }
    }
  }
  writeFileSync(join(out, "controls.json"), JSON.stringify(rows, null, 2));
  if (rows.some((r) => !r.ok)) throw new Error(`${rows.filter((r) => !r.ok).length} control(s) WRONG: see ${join(out, "controls.json")}`);
  log(`controls: all ${rows.length} OK`);
}

// The fold the round served: this tree's world clone at the pin (the round's scratch clone is the pin plus a package.json commit).
const fold = () => new Map(JSON.parse(readFileSync(join(OFFICE, "world-clone", "WORLD", "world-state.json"), "utf8")).marks.map((m) => [m.id, m]));
/**
 * Task 4 regraded from the door's own record of the run (the proxy's log of each
 * call and the office's answer to it), because the run's store is gone: a
 * leave-mark the office did not refuse, sited inside the parcel or laid on a mark
 * that stands on it. Used only to lift a verdict the first grader got wrong.
 */
function leaveMarkFromTheDoor(rec, truth) {
  const byId = fold();
  const t = { ...truth, atOf: (id) => byId.get(id)?.at ?? null };
  const inside = (at) => at && Math.abs(at.x - t.parcel.at.x) <= t.parcel.extent.w / 2 && Math.abs(at.y - t.parcel.at.y) <= t.parcel.extent.h / 2;
  const marks = (rec.transcript ?? []).filter((c) => c.method === "tools/call" && c.args?.do === "leave-mark" && !c.is_error && /"did": "leave-mark"/.test(c.head ?? ""));
  const on = marks.filter((c) => inside(c.args?.args?.at) || onParcel(c.args?.args?.parent_id, t));
  return { pass: on.length > 0, why: `(from the door's log) ${marks.length} leave-mark(s) the office took; ${on.length} on ${t.parcel.id}` };
}

/** The question errands graded again from their stored answers (a grader fix); each changed verdict keeps its old one. */
function regrade(dir) {
  const file = ["round-claude.json", "round.json"].map((f) => join(dir, f)).find((f) => existsSync(f));
  const round = JSON.parse(readFileSync(file, "utf8"));
  const questions = new Set([1, 2, 8]); // graded from the answer alone; an act's grade needs the run's store, which is gone
  let changed = 0;
  return Promise.all(readdirSync(join(dir, "runs")).filter((f) => f.endsWith(".json")).map(async (f) => {
    const file = join(dir, "runs", f);
    const rec = JSON.parse(readFileSync(file, "utf8"));
    if (rec.harness_error) return;
    let g;
    if (round.door === "bench") {
      // THE BENCH (POS-790): a knowledge answer and the glance regrade from what the run kept (its answer, its
      // calls, the round's truth); an operation's verdict stays as run, since its store is gone
      const task = BENCH_TASKS.find((t) => t.id === rec.task);
      if (!task || task.kind === "operation") return;
      g = await task.grade({ answer: rec.answer ?? "", truth: round.truth, calls: rec.transcript ?? [] });
    } else if (questions.has(rec.task)) g = await TASKS.find((t) => t.id === rec.task).grade({ answer: rec.answer ?? "", truth: round.truth });
    else if (rec.task === 4 && !rec.pass) g = leaveMarkFromTheDoor(rec, round.truth);
    else return;
    if (g.pass !== rec.pass || g.why !== rec.why) {
      if (g.pass !== rec.pass) changed++;
      rec.regraded = [...(rec.regraded ?? []), { at: stamp(), was: { pass: rec.pass, why: rec.why } }];
      rec.pass = g.pass; rec.why = g.why;
      writeFileSync(file, JSON.stringify(rec, null, 2));
    }
  })).then(() => { log(`regraded: ${changed} verdict(s) changed`); log(`results page: ${writeReport(dir)}`); });
}

/** One office on the round's seed, kept up for probing until <out>/stop exists; <out>/serve.json says where. */
async function serve({ round, out }) {
  const office = await bootRun(round, { shape: "v0", runId: `${process.pid}_serve`, log });
  try {
    writeFileSync(join(out, "serve.json"), JSON.stringify({ base: office.base, key: office.key, db: office.db, handle: round.handle, town: round.clones.town, world: round.clones.world }, null, 2));
    log(`serving ${office.base} until ${join(out, "stop")} exists`);
    while (!existsSync(join(out, "stop"))) await new Promise((ok) => setTimeout(ok, 2000));
  } finally { await office.stop(); }
}

async function main() {
  const a = argv(["out", "variants", "tasks", "repeats", "concurrency", "handle", "model", "effort", "report", "sweep", "controls", "regrade", "runtime", "serve", "door", "office-ref"]);
  if (a.sweep) return sweep();
  if (a.regrade) return regrade(resolve(a.regrade));
  if (a.report) { const p = writeReport(resolve(a.report)); log(`results page: ${p}`); return; }
  if (!a.out) throw new Error("--out <dir> is required (the round's results folder)");
  const out = resolve(a.out);
  // NOTHING THAT REACHES A REAL STORE, from the shell that started the round
  // (truey-2's review of #1430, finding 4): every such name leaves this process
  // before anything runs, so the stand-in's own in-process steps and the children
  // they start see none either. The office's children are an allowlist besides
  // (office.mjs § officeEnv); the agents' strip the same names (agent.mjs § agentEnv).
  const scrubbed = Object.keys(process.env).filter((k) => isStoreName(k, process.env[k])).sort();
  for (const k of scrubbed) delete process.env[k];
  if (scrubbed.length) log(`left out of the round's environment: ${scrubbed.join(", ")}`);
  // the door: world (the first suite), town or household (Darko's comment on POS-486, 10-09),
  // or bench, the benchmark's tasks across the doors (POS-790)
  const door = a.door ?? "world";
  if (!["world", "town", "household", "bench"].includes(door)) throw new Error("--door is world, town, household or bench");
  const SUITE = door === "world" ? TASKS : door === "bench" ? BENCH_TASKS : DOOR_TASKS[door];
  const P = { world: "v", town: "t", household: "h", bench: "prod" }[door];
  const variants = String(a.variants ?? (door === "bench" ? "prod" : `${P}0,${P}1,${P}2`)).split(",");
  if (door === "bench" ? variants.some((v) => v !== "prod") : variants.some((v) => !v.startsWith(P)))
    throw new Error(door === "bench" ? "the bench's one variant is prod, the read shapes prod serves" : `the ${door} door's variants are ${P}0, ${P}1, ${P}2`);
  mkdirSync(out, { recursive: true });
  // the office served: this tree, or the ref's own office in a worktree under .read-eval/ (officeAt)
  const served = a["office-ref"] ? officeAt(String(a["office-ref"])) : OFFICE;
  const taskIds = range(a.tasks ?? `1-${SUITE.length}`);
  const repeats = Number(a.repeats ?? 2);
  // ONE AT A TIME. The Letta server allows two, but the runs share the round's
  // town clone, and a stake commits to it until the run ends; a second run beside
  // it would read that stake as its own seed.
  if (a.concurrency != null && Number(a.concurrency) !== 1) throw new Error("--concurrency is 1: the runs share the round's town clone (a stake commits to it)");
  const concurrency = 1;
  const handle = a.handle ?? "sol-of-garrison";
  // the runtime: claude (Sonnet) or codex (GPT Terra 5.6), each at medium effort unless told
  const runtime = a.runtime ?? "claude";
  if (!["claude", "codex"].includes(runtime)) throw new Error("--runtime is claude or codex");
  const model = a.model ?? (runtime === "codex" ? "gpt-5.6-terra" : "sonnet");
  const effort = a.effort ?? "medium";
  mkdirSync(join(out, "runs"), { recursive: true });

  log(`round: the ${door} door, ${variants.join("/")} × tasks ${taskIds.join(",")} × ${repeats}, ${concurrency} at a time, as ${handle}, ${model} at ${effort}`);
  const round = await prepareRound({ handle, dir: join(out, "seed"), seed: ["world", "bench"].includes(door) ? null : SEED, office: served, ingest: door === "bench", log });
  try {
    // THE TRUTH, read at the start through an office of its own at the control shape;
    // and THE SIZES: the bare read at every variant, section by section (the bench's is the household's, its glance)
    const sizes = {};
    let truth;
    for (const v of variants) {
      const probe = await bootRun(round, { shape: v, runId: `${process.pid}_probe_${v}`, log });
      try {
        const bare = await callTool(probe.base, probe.key, door === "bench" ? "household" : door, {});
        sizes[v] = { total: bare.chars, sections: Object.fromEntries(Object.entries(bare.body ?? {}).map(([k, x]) => [k, JSON.stringify(x ?? null).length])) };
        const call = (d, x) => callTool(probe.base, probe.key, d, x);
        if (v === variants[0]) truth = door === "world" ? truthFor(round, { bare: bare.body })
          : door === "bench" ? await benchTruthFor(round, { call, query: probe.query }) : await doorTruthFor(round, call);
      } finally { await probe.stop(); restoreClones(round); }
    }
    writeFileSync(join(out, `sizes-${runtime}.json`), JSON.stringify(sizes, null, 2));
    log(`bare read sizes: ${variants.map((v) => `${v} ${sizes[v].total}`).join(", ")}`);
    // one round file per runtime, so a door's folder holds both runtimes' rounds side by side
    writeFileSync(join(out, `round-${runtime}.json`), JSON.stringify({
      started: stamp(), door, variants, tasks: taskIds, repeats, concurrency, handle, household: round.household, runtime, model, effort,
      clones: { town: round.clones.townHead, world: round.clones.worldHead },
      // the office code every run served, by sha, and the harness that ran it (one sha unless --office-ref)
      office: round.officeHead, office_ref: a["office-ref"] ?? null,
      harness: execFileSync("git", ["-C", OFFICE, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      read_shape: variants.map((v) => (v === "prod" ? `prod: ${Object.entries(PROD_SHAPE).map(([k, x]) => `${k}=${x}`).join(" ")}, TOWN_READ_SHAPE unset` : v)).join("; "),
      env_left_out: scrubbed, // names only
      claude: runtime === "claude" && !a.controls && !a.serve ? claudeCommand() : null, // how `claude` was found (agent.mjs § claudeCommand); the controls run no agent
      truth: { ...truth, householdOf: undefined, atOf: undefined }, seeded: round.seeded ?? null,
      system_prompt: systemPrompt(handle), feedback_prompt: FEEDBACK_PROMPT,
      prompts: Object.fromEntries(SUITE.map((t) => [t.id, t.prompt(truth)])),
    }, null, 2));

    if (a.controls) return await controls({ round, truth, taskIds, out, door, SUITE, shape: door === "bench" ? "prod" : `${P}0` });
    if (a.serve) return await serve({ round, out });

    // repeats outermost, then tasks, then variants: a slow hour or a busy box falls on every variant alike
    const plan = [];
    for (let r = 1; r <= repeats; r++) for (const id of taskIds) for (const v of variants) plan.push({ v, id, r });
    let next = 0;
    const worker = async () => {
      while (next < plan.length) {
        const { v, id, r } = plan[next++];
        const task = SUITE.find((t) => t.id === id);
        const runId = `${runtime === "codex" ? "codex-" : ""}${v}-t${id}-r${r}`; // the variant names the door (v, t, h)
        const file = join(out, "runs", `${runId}.json`);
        if (existsSync(file)) { log(`${runId}: already done, kept`); continue; }
        const office = await bootRun(round, { shape: v, runId: `${process.pid}_${runId}`.replace(/-/g, "_"), log });
        let rec;
        try {
          const prompt = task.prompt(truth);
          const started = stamp();
          const run = runtime === "codex" ? (o) => runCodexAgent({ ...o, home: codexHome(join(tmpdir(), "read-eval-codex-home")) }) : runAgent;
          const agent = await run({ base: office.base, key: office.key, prompt, system: systemPrompt(handle), feedback: FEEDBACK_PROMPT,
            dir: join(OFFICE, ".read-eval", "runs", runId), model, effort, holds: task.holds ? (text) => task.holds(text, truth) : null });
          const answer = agent.result?.result ?? "";
          const graded = await task.grade({ answer, truth, query: office.query, round, calls: agent.calls });
          const u = agent.result?.usage ?? {};
          rec = {
            run: runId, door, runtime, model, variant: v, task: id, task_name: task.name, repeat: r, started, prompt,
            office: round.officeHead,
            pass: graded.pass, why: graded.why,
            ...(graded.salience ? { salience: graded.salience } : {}),
            ...(task.holds ? callsBeforeAnswer(agent.calls) : {}),
            // Claude's input excludes its cache; Codex's input includes its cached tokens and its output its reasoning (agent.mjs)
            tokens: runtime === "codex" ? {
              input: u.input_tokens ?? null, cached: u.cached_input_tokens ?? null, output: u.output_tokens ?? null,
              reasoning: u.reasoning_output_tokens ?? null, total: (u.input_tokens ?? 0) + (u.output_tokens ?? 0),
            } : {
              input: u.input_tokens ?? null, cache_creation: u.cache_creation_input_tokens ?? null,
              cache_read: u.cache_read_input_tokens ?? null, output: u.output_tokens ?? null,
              total: ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"].reduce((s, k) => s + (u[k] ?? 0), 0),
            },
            codex_items: agent.result?.codex_items, codex_errors: agent.result?.errors,
            cost_usd: agent.result?.total_cost_usd ?? null,
            turns: agent.result?.num_turns ?? null,
            calls: agent.calls.filter((c) => c.method === "tools/call").length,
            call_chars: agent.calls.filter((c) => c.method === "tools/call").reduce((s, c) => s + (c.chars ?? 0), 0),
            wall_ms: agent.result?.wall_ms ?? null,
            agent_error: agent.result?.is_error ?? null, exit_code: agent.result?.exit_code ?? null, stderr: agent.result?.stderr,
            answer,
            feedback: agent.feedback?.result ?? null,
            feedback_tokens: agent.feedback?.usage ?? null,
            calls_during_feedback: agent.calls_during_feedback,
            transcript: agent.calls,
            model_usage: agent.result?.modelUsage ?? null,
            // an office that exited on its own during the run, and on a failed run the tail of what it wrote to stderr
            office_exited: office.exited() || null,
            ...(!graded.pass || office.exited() ? { office_stderr: office.stderr().slice(-2000) } : {}),
          };
        } catch (e) {
          if (String(e?.message ?? e).startsWith("AUTH_MOVED")) throw e; // the round stops (the finally still stops the office); no record for a run that never ran honestly
          rec = { run: runId, variant: v, task: id, repeat: r, pass: false, why: `the harness failed: ${String(e?.stack ?? e).slice(0, 600)}`, harness_error: true };
        } finally {
          await office.stop();
          restoreClones(round);
        }
        writeFileSync(file, JSON.stringify(rec, null, 2));
        log(`${runId}: ${rec.pass ? "PASS" : "fail"} · ${rec.tokens?.total ?? "?"} tokens · ${rec.calls ?? "?"} calls · ${Math.round((rec.wall_ms ?? 0) / 1000)} s · ${rec.why}`);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
  } finally { await round.stop(); }
  const page = writeReport(out);
  log(`results page: ${page}`);
}

main().catch((e) => { console.error(e?.stack ?? e); process.exit(1); });
