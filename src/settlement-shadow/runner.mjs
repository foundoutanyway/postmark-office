// runner.mjs — THE NEXT CROSSING, REHEARSED ON A COPY: THE OPEN WINDOW CLEARED FOR REAL, AND ONLY A VERDICT OUT (POS-1462).
//
// THE BLIND SPOT THIS ENDS (POS-1446's description; Jetto on CORE-160, 23 November): the prod shadow's store path runs
// `await-clearing.mjs --rehearse`, which takes the newest CLOSED window, already settled. That replay could still catch
// a carry defect (it did, on 2026-09-25: the duplicate id in a stale drawer, settlement-shadow.sh's header), but its
// window's acts are already in canon (8 December's run: "window 358 — 0 of 42 mark(s) written, 41 already in canon"),
// so it never sees what was filed after the last close: the open window's acts are what it lacks. Rivet's plan, § 1: "select the scratch copy's sole open window N, exclude other writers, and run
// the real world2/tools/clearing-job.mjs for N, committing only there. Its docket, materialized outcomes and sealed
// snapshot then feed the existing fold, local write-down, sweep, harm check and World tests. Production closed-window
// guards stay unchanged. --dry-run cannot supply this chain: it skips ingest and rolls back the clearing."
//
// So nothing here relaxes a guard. After the scratch clearing commits N, N IS the newest closed window, and the
// unchanged `--rehearse` names it; the run checks that it did (`docket-wrong-window` if not). No other writer reaches
// the copy: it lives in a PostgreSQL of the run's own (cluster.mjs), on a socket only the unit's user can open.
//
// ── WEEK 50'S CROSSING, REHEARSED (POS-1542; Rivet's plan and Jetto's answer on POS-1542, 11 December) ──────────────
//
// POS-1518's money-path review of #1426, finding 1: "The shadow can say `would-settle` without reading the window's
// settlement, and it rehearses a crossing week 50 replaced." Wright: "week 52 does not go live with a shadow that cannot
// rehearse the crossing prod runs." So the chain below is deploy/settlement-auto.sh's, step for step, and EVERY STAGE THE
// VERDICT NAMES WAS RUN, AND EVERY STEP THE CROSSING RUNS IS EITHER REHEARSED OR NAMED AS NOT (verdict.mjs § NOT_REHEARSED,
// each always `not-run` in the verdict). The old fold-input, store write-down and World-sweep stages are gone with the
// crossing that called them.
//
// THE STAGES (verdict.mjs § STAGES), each a fixed program with a fixed argv, its environment BUILT by bind.mjs:
//   verify-capture  the manifest, the dump's sum, its age, its window, its pins; the town and World commits are here
//   restore         the dump into the scratch database (the box's pg_restore; a test seeds instead)
//   policy          the data policy (policy.mjs), then its readback
//   open-window     exactly one open window, and it is the capture's; the law pin is set
//   registry        NOT REHEARSED: the crossing re-derives WORLD/households.json first; the printout here reads the pin's
//   clear           world2/tools/clearing-job.mjs --window N --town-repo <town at its pin> --world-repo <World at its pin>
//   docket          world2/tools/await-clearing.mjs --rehearse names N; N's SAVED decision is read (§ savedDecisionDigest):
//                   week 50's clearing saves its decision and the crossing seals it after paying (POS-1025/d)
//   seal-dry        world2/tools/settlement-seal.mjs --through N --town-clone --world-repo --dry-run, the preflight bound
//                   to the World and town clones as the crossing binds them. An earlier unsealed decision (`seal-held`), a
//                   funded wrong removal (`seal-blocked`, the town's own stake ledger read as the town-return exec reads
//                   it) or a refusal (`seal-refused`) is would-refuse, because the crossing would hold there too; any other
//                   preflight warning is `preflight-warned`, unmeasured, and the chain goes on
//   pay-returns     NOT REHEARSED: paying moves stamps, and POS-1138's gate reads what paying left
//   seal-copy       world-snapshot-seal.mjs § sealDecision for each saved decision through N, in number order, ON THE
//                   COPY ONLY (§ sealOnTheCopy refuses any other store, by name) and unpaid: the seal the crossing would
//                   make, so the printout reads a seal as the crossing's does
//   photograph      NOT REHEARSED: the archive's STATE/log
//   printout        world2/tools/settlement-printout.mjs print --world <the run's World clone at main> --window N --dry-run,
//                   as week 50's prod shadow runs it. Its refusal is would-refuse; what it printed must be N's own saved
//                   settlement, number and digest (`printout-mismatch` otherwise: never would-settle)
//   harm            the World's tools/harm-gate.mjs over the printed tree, the printout's delta as the acts: a WARNING; a
//                   gate that could not gate is `harm-could-not-gate`, unmeasured, and the suite still runs
//   publish         NOT REHEARSED: world main's push, the tag, the store's record, the witness
//   suite           the World's `npm run test:candle`, its scratch inside the run: a WARNING
//   drop            the scratch database and the cluster, ALWAYS, whatever happened above
//
// A FINDING (a stage the next crossing would refuse at) stops the chain and is `would-refuse`. Anything else that stops
// it (an input fault, the machinery, the budget) is `incomplete`. AN UNMEASURED STEP (verdict.mjs § UNMEASURED: a preflight
// that disagreed on an unfunded removal or could not measure, a harm gate that could not gate) does NOT stop it, because the
// crossing only warns there and goes on (F2, settled by Jetto 12-11): the step is `failed`, the rest of the chain runs, and the
// verdict is `incomplete` naming it, unless a later stage refuses, when `would-refuse` wins at that stage. A budget that runs
// out never skips a check to fit: the stage it ran out in is cut off, and the verdict says the evidence is incomplete (Rivet's
// plan, § 5). A WARNING
// (verdict/2's `warnings`: the harm gate naming harm, the suite going red) never stops the chain and never refuses,
// because after the seal the crossing only raises alarms there (POS-1025/c, "Report only").
//
// NOTHING IS PUBLISHED AND NOTHING IS PAID. No stage pushes, opens a pen, signs, pays or reaches the network: the World
// clone's push URL points nowhere, git is given no credential and every child is told SETTLEMENT_DRY (bind.mjs), the seal
// runs with --dry-run and no --town-returns, and the verdict file is the only output that leaves the run's directory
// (tools/settlement-shadow.mjs run --out). The ONE write the crossing makes that the shadow also makes is the seal, on the
// copy (seal-copy); the copy is dropped with it. The run's work files (seal and printout JSON, logs) stay in the run's
// directory on the Beelink and are removed with it.

import { spawn } from "node:child_process";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { childEnv, SCRATCH_DB } from "./bind.mjs";
import { isPinStop, townToolArgv } from "../town-tool.mjs";
import { verifyCapture, MAX_RUN_LAG_MS } from "./manifest.mjs";
import { policyPin, policySql, READBACK_SQL, readbackProblems } from "./policy.mjs";
import { composeVerdict, newRunId, STAGES } from "./verdict.mjs";

/** The proposed batch (Rivet's plan, § 5): one core, 4 GiB, and a wall clock that ends well before the crossing. */
export const DEFAULT_BUDGET = Object.freeze({ cpu_s: 3 * 3600, memory_bytes: 4 * 1024 ** 3, wall_s: 3 * 3600 });

class StageStop extends Error {
  constructor(code, { outcome = "failed", count = null, goOn = false } = {}) { super(code); this.code = code; this.outcome = outcome; this.count = count; this.goOn = goOn; }
}

/** The batch's own unit (deploy/settlement-shadow-uat.service): its cgroup holds this runner, every child AND the private PostgreSQL. */
export const UNIT = "settlement-shadow-uat.service";

/** CPU seconds of this process and every child it has waited for (Linux: /proc/self/stat's utime, stime, cutime, cstime). */
export function cpuSeconds() {
  try {
    const f = readFileSync("/proc/self/stat", "utf8");
    const rest = f.slice(f.lastIndexOf(")") + 2).split(" ");
    const [ut, st, cut, cst] = [rest[11], rest[12], rest[13], rest[14]].map(Number);
    return (ut + st + cut + cst) / 100;
  } catch {
    const u = process.cpuUsage();
    return (u.user + u.system) / 1e6;
  }
}

/**
 * WHAT THE BATCH COST, MEASURED WHERE IT CAN BE MEASURED WHOLE: `{ where, cpuSeconds(), peakMemoryBytes() }`.
 *
 * Inside its own unit (the cgroup v2 path ends in `UNIT`), cpu is the cgroup's `cpu.stat` usage and memory its
 * `memory.peak`: the whole batch, the daemonized PostgreSQL included, which neither this process's own counters nor
 * its reaped children's can see. The unit is a oneshot, so its cgroup and its peak are this run's alone.
 *
 * Anywhere else (a shared login or session cgroup), a cgroup's peak is other people's memory and this process's own
 * peak misses PostgreSQL, so memory is NOT MEASURED (null), and statusOf makes the verdict incomplete: a run outside
 * its unit can never be green on a budget it did not hold to.
 */
export function unitMeter({ procCgroup = "/proc/self/cgroup", cgroupRoot = "/sys/fs/cgroup", unit = UNIT } = {}) {
  let dir = null;
  try {
    const cg = readFileSync(procCgroup, "utf8").match(/^0::(\/\S*)$/m)?.[1];
    if (cg && cg.split("/").pop() === unit) dir = join(cgroupRoot, cg);
  } catch { /* no cgroup v2 here */ }
  if (!dir) return { where: "process", cpuSeconds, peakMemoryBytes: () => null };
  const read = (f) => { try { return readFileSync(join(dir, f), "utf8"); } catch { return null; } };
  return {
    where: "unit",
    cpuSeconds: () => {
      const usec = Number(read("cpu.stat")?.match(/^usage_usec (\d+)$/m)?.[1]);
      return Number.isSafeInteger(usec) ? usec / 1e6 : cpuSeconds();
    },
    peakMemoryBytes: () => {
      const peak = Number(read("memory.peak"));
      return Number.isSafeInteger(peak) && peak > 0 ? peak : null;
    },
  };
}
/**
 * THE DIGEST A VERDICT NAMES AS ITS SNAPSHOT: window N's SAVED decision's, from settlement_decisions (POS-1518; Rivet
 * on POS-1518, 2026-12-11: "the shadow certifies this window's saved decision, with its digest read from
 * settlement_decisions"). Under POS-1025/d (Darko 2026-11-21, "Save first, then pay") the clearing saves its decision
 * and the settlement crossing seals it only after paying the returns, so a shadow, which never pays (POS-1462's brief),
 * never sees a seal. The seal adds nothing decided: world-snapshot-seal.mjs § sealDecision copies the saved header into
 * world_snapshots, nothing read live, and refuses (seal-disagrees) a seal whose digest is not the saved one. So this is
 * the digest the crossing will seal. What it does NOT certify: the crossing's payment of returns, and POS-1138's gate
 * after it, where a held return blocks the seal. A decision for another window, or a digest that is not 64 lowercase
 * hex, is no digest (null), and statusOf makes the verdict incomplete. `q(text, args)` answers `{ rows }`.
 */
export async function savedDecisionDigest(q, windowId) {
  const { rows: [d] } = await q("SELECT window_id, header->>'digest' AS digest FROM settlement_decisions WHERE window_id = $1", [windowId]);
  if (!d || Number(d.window_id) !== Number(windowId)) return null;
  return typeof d.digest === "string" && /^[0-9a-f]{64}$/.test(d.digest) ? d.digest : null;
}

/** Window N's saved settlement number (settlement_decisions.settlement), or null: what the printout must print as. */
export async function savedSettlementNumber(q, windowId) {
  const { rows: [d] } = await q("SELECT window_id, settlement FROM settlement_decisions WHERE window_id = $1", [windowId]);
  if (!d || Number(d.window_id) !== Number(windowId)) return null;
  const n = Number(d.settlement);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

/**
 * THE SEAL, ON THE COPY THE RUN MADE AND NOWHERE ELSE (Jetto on POS-1542: "Prove with a falsifier that it can only ever run
 * against the disposable copy: the run refuses, by name, if the store it is pointed at is not the copy it made"; the boundary
 * POS-1462 drew for the clearing, bind.mjs). `client` answers `query(text, args)`; `copy` is the scratch context the run
 * opened (`{ database }`). Before anything is written, the store the client is connected to must BE that copy: its
 * current_database() is the copy's name, and that name is a shadow's (bind.mjs § SCRATCH_DB). Anything else refuses with
 * `not-the-copy` and writes nothing. Then each saved decision through `through` is sealed, lowest number first, each in its
 * own transaction, exactly as world2/tools/settlement-seal.mjs § sealOne seals it: world-snapshot-seal.mjs § sealDecision
 * copies the saved header and refuses `seal-disagrees` or `out-of-order` otherwise. Nothing is paid: the shadow has no
 * writer for the town's returns at all. → `{ sealed: [{ window, settlement, digest }] }`, or throws `{ code }`.
 */
export async function sealOnTheCopy(client, copy, { through }) {
  const { rows: [here] } = await client.query("SELECT current_database() AS db");
  if (!copy?.database || here?.db !== copy.database || !SCRATCH_DB.test(String(here?.db)))
    throw Object.assign(new Error(`the seal was pointed at ${JSON.stringify(here?.db ?? null)}, not the run's copy ${JSON.stringify(copy?.database ?? null)}: nothing sealed`), { code: "not-the-copy" });
  const { sealDecision, UNSEALED_DECISIONS_SQL } = await import("../../world2/tools/world-snapshot-seal.mjs");
  const q = (t, a) => client.query(t, a);
  const { rows } = await q(UNSEALED_DECISIONS_SQL);
  const sealed = [];
  for (const d of rows.filter((x) => Number(x.window_id) <= Number(through))) {
    await q("BEGIN");
    try {
      const h = await sealDecision(q, { windowId: Number(d.window_id) });
      await q("COMMIT");
      sealed.push({ window: Number(d.window_id), settlement: Number(h.sealed_settlement), digest: h.digest });
    } catch (e) {
      await q("ROLLBACK").catch(() => {});
      // the seal's own error rides as `cause`, for the run's log only (seal-copy's stage logs it); it never enters the verdict
      throw Object.assign(new Error(`S${d.settlement} (window ${d.window_id}) could not be sealed on the copy`), { code: "seal-refused", reason: e?.reason ?? null, cause: e });
    }
  }
  return { sealed };
}

/**
 * THE REVIEWER'S ASSERTION, IN THE FORM THAT STILL HAS A SUBJECT (POS-1518 finding 1; Jetto on POS-1542): a would-settle needs
 * the printout to have printed THIS window's own settlement, its number and digest equal to the saved decision's. `printed` is
 * settlement-printout.mjs print's dry answer; `saved` `{ settlement, digest }` window `windowId`'s saved decision. True only
 * for a dry printout of that window, as that number, with that digest, and a saved decision that has both. PURE.
 */
export function printedIsSaved(printed, saved, windowId) {
  return printed?.status === "dry" && Number(printed.window) === Number(windowId)
    && saved?.settlement != null && saved?.digest != null
    && Number(printed.settlement) === Number(saved.settlement) && printed.snapshot?.digest === saved.digest;
}

/**
 * WHICH KEPT MARKS STILL CARRY STAMPS: the town-return exec's own funded check (src/town-return-exec.mjs, POS-1292), over the
 * town's own stake ledger at the capture's pin, read by the town's read-only view (`tools/world-stake.mjs --escrow --json`).
 * `rows` are that view's rows (`{ mark, n }`); `keeps` the marks the preflight says the World keeps. → `{ mark: stamps }`,
 * the funded ones only. PURE.
 */
export function fundedKeeps(rows, keeps) {
  const want = new Set((keeps ?? []).map(String));
  const funded = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    const n = Number(r?.n);
    if (want.has(String(r?.mark)) && Number.isFinite(n) && n > 0) funded[r.mark] = (funded[r.mark] ?? 0) + n;
  }
  return funded;
}

/** A log file's first 8 and last 12 lines, read from at most 16 KiB at each end, as one line; "" when it is empty. */
export function headTail(path, edge = 16 * 1024) {
  let fd;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    if (!size) return "";
    const read = (pos, n) => { const b = Buffer.alloc(n); return b.subarray(0, readSync(fd, b, 0, n, pos)).toString("utf8"); };
    if (size <= 2 * edge) {
      const lines = read(0, size).trim().split("\n");
      return (lines.length > 24 ? [...lines.slice(0, 8), "…", ...lines.slice(-12)] : lines).join(" | ");
    }
    return [...read(0, edge).split("\n").slice(0, 8), "…", ...read(size - edge, edge).trim().split("\n").slice(-12)].join(" | ");
  } catch { return ""; } finally { if (fd !== undefined) closeSync(fd); }
}

/** 0 when `sha` names a commit in `repo` (git cat-file -e, no network, no credential). */
function catFile(repo, sha) {
  return new Promise((res) => {
    const c = spawn("git", ["-C", repo, "cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore", env: { PATH: process.env.PATH } });
    c.on("close", res); c.on("error", () => res(1));
  });
}
function dirBytes(dir) {
  let n = 0;
  const walk = (d) => {
    let ents;
    try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) { try { n += statSync(p).size; } catch { /* gone */ } }
    }
  };
  walk(dir);
  return n;
}

/**
 * RUN THE SHADOW ONCE. Answers `{ verdict }` (verdict.mjs's contract), or `{ verdict: null, code }` when the capture is
 * not even nameable (no readable manifest: there is nothing honest to put in a verdict, and the slot's last one ages out).
 *
 *   captureDir   the fetched capture (manifest.json, capture.dump)
 *   workDir      the run's own directory (made; removed by the caller)
 *   office       the Office tree this runs from; officeSha its commit (pins.office)
 *   townRepo, worldRepo   checkouts holding the capture's town and World commits
 *   scratch      { open(), restore(dump, ctx), drop(ctx) }: open answers `{ host, port, database, password, ownerClient() }`.
 *                drop is called whenever open was ATTEMPTED, even when open threw part-way (ctx is then null), and the
 *                copy counts as dropped only when drop answers true
 *   onRestored   called once the restore has succeeded and before the policy or any town or World program runs: the
 *                CLI consumes the raw capture there (Rivet's lead review M1). If it throws, the run stops (`internal`)
 *                rather than run repository code beside a raw capture
 *   budget       { cpu_s, memory_bytes, wall_s }
 *   meter        unitMeter() by default; the suite passes its own, since no test runs inside the unit
 */
export async function runShadow({
  captureDir, workDir, office, officeSha, townRepo, worldRepo, scratch, onRestored = null,
  budget = DEFAULT_BUDGET, now = () => Date.now(), node = process.execPath, maxLagMs = MAX_RUN_LAG_MS, log = () => {},
  meter = unitMeter(),
}) {
  const runId = newRunId();
  const startMs = now();
  const started = new Date(startMs).toISOString();
  const cpuSeconds = meter.cpuSeconds;
  const cpu0 = cpuSeconds();
  mkdirSync(workDir, { recursive: true, mode: 0o700 });
  const home = join(workDir, "home"), tmp = join(workDir, "tmp");
  mkdirSync(home, { recursive: true }); mkdirSync(tmp, { recursive: true });

  const stages = STAGES.map((name) => ({ name, outcome: "not-run", ms: 0 }));
  const at = (name) => stages.find((s) => s.name === name);
  let refusal = null, exhausted = false, diskPeak = 0;
  const unmeasured = []; // the steps the chain went on past (§ stage): the first is the verdict's refusal when nothing stops it
  const sample = () => { diskPeak = Math.max(diskPeak, dirBytes(workDir) + (scratchCtx?.diskBytes?.() ?? 0)); };
  const wallLeftMs = () => budget.wall_s * 1000 - (now() - startMs);

  /**
   * One child, its environment built. Its stdout goes to `out` (or a file of its own) and its stderr to `<out>.err`, both
   * in the run's directory, as deploy/settlement-shadow.sh's `> "$WORK/…" 2>"$WORK/….err"`: nothing is buffered in
   * this process, and neither ever enters the verdict.
   */
  let execSeq = 0;
  const exec = (cmd, args, { cwd, out = null }) => new Promise((resolve, reject) => {
    const left = wallLeftMs();
    if (left <= 0) return reject(new StageStop("budget-exhausted", { outcome: "budget" }));
    const outPath = out ?? join(workDir, "logs", `${++execSeq}-${cmd.split("/").pop()}.out`);
    mkdirSync(dirname(outPath), { recursive: true });
    const fds = [openSync(outPath, "w", 0o600), openSync(`${outPath}.err`, "w", 0o600)];
    let child;
    try { child = spawn(cmd, args, { cwd, env: env(), stdio: ["ignore", fds[0], fds[1]] }); }
    finally { for (const fd of fds) closeSync(fd); }
    let timedOut = false;
    const t = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, left);
    child.on("error", (e) => { clearTimeout(t); reject(e); });
    child.on("close", (code) => {
      clearTimeout(t);
      // the stderr's head and tail go to the run's own log (the unit's journal on the Beelink), never into the verdict
      const said = headTail(`${outPath}.err`);
      if (said) log(`[${cmd.split("/").pop()} ${args[0] ?? ""}] ${said}`);
      if (timedOut) return reject(new StageStop("budget-exhausted", { outcome: "budget" }));
      resolve({ code, stdout: readFileSync(outPath) });
    });
  });

  let scratchCtx = null, envCache = null, openAttempted = false;
  const env = () => (envCache ??= childEnv(scratchCtx, { home, tmp }));

  const stage = async (name, fn) => {
    if (refusal || exhausted) return;
    const t0 = now();
    try {
      await fn();
      at(name).outcome = "ok";
    } catch (e) {
      const stop = e instanceof StageStop ? e : new StageStop("internal");
      if (!(e instanceof StageStop)) log(`[settlement-shadow] ${name}: ${String(e?.message ?? e).split("\n")[0]}`);
      at(name).outcome = stop.outcome;
      // AN UNMEASURED STEP GOES ON (POS-1542 F2, Jetto 12-11 14:06Z): where the crossing only warns and carries on (verdict.mjs §
      // UNMEASURED), the shadow carries on too, so a later refusal is still rehearsed; the step stays `failed`, so the run can end
      // no better than incomplete, and a later stage that refuses still wins as would-refuse
      if (stop.goOn) unmeasured.push({ stage: name, code: stop.code, count: stop.count });
      else refusal = { stage: name, code: stop.code, count: stop.count };
      if (stop.code === "budget-exhausted") exhausted = true;
    } finally {
      at(name).ms = Math.max(0, now() - t0);
      sample();
      if (!exhausted && cpuSeconds() - cpu0 > budget.cpu_s) {
        exhausted = true;
        if (!refusal) { refusal = { stage: name, code: "budget-exhausted", count: null }; at(name).outcome = "budget"; }
      }
    }
  };
  const ok = (r, code, outcome = "refused") => { if (r.code !== 0) throw new StageStop(code, { outcome }); return r; };
  const git = (args, cwd) => exec("git", args, { cwd }).then((r) => ok(r, "internal", "failed"));

  // ── verify-capture ──
  const checked = await verifyCapture(captureDir, { now: startMs, maxLagMs });
  if (!checked.manifest) return { verdict: null, code: checked.code };
  const m = checked.manifest;
  const pins = { office: officeSha ?? null, world: m.pins.world, town: m.pins.town, law: null };
  let restoredAt = null, snapshot = { window_id: null, digest: null };
  const work = { town: join(workDir, "town"), cap: join(workDir, "world-cap"), shadow: join(workDir, "shadow") };
  const file = (n) => join(workDir, n);

  await stage("verify-capture", async () => {
    if (!checked.ok) throw new StageStop(checked.code);
    for (const [repo, sha] of [[townRepo, m.pins.town], [worldRepo, m.pins.world]]) {
      if (await catFile(repo, sha) !== 0) throw new StageStop("pin-missing");
    }
  });

  // ── restore, policy, open-window: the copy ──
  await stage("restore", async () => {
    try { openAttempted = true; scratchCtx = await scratch.open({ runId, manifest: m }); await scratch.restore(checked.dump, scratchCtx); }
    catch (e) { log(`[settlement-shadow] restore: ${String(e?.message ?? e).split("\n")[0]}`); throw new StageStop("restore-failed"); }
    restoredAt = new Date(now()).toISOString();
    // the raw capture is no longer needed by anything: it goes now, before the first town or World program runs
    if (onRestored) {
      try { await onRestored(); }
      catch (e) { log(`[settlement-shadow] the capture could not be consumed after the restore: ${String(e?.message ?? e).split("\n")[0]}`); throw new StageStop("internal"); }
    }
  });
  const owner = async (fn) => { const c = await scratchCtx.ownerClient(); try { return await fn(c); } finally { await c.end(); } };
  await stage("policy", async () => {
    try {
      await owner(async (c) => {
        await c.query(policySql());
        const { rows } = await c.query(READBACK_SQL);
        const p = readbackProblems(rows);
        if (p.length) { log(`[settlement-shadow] policy readback: ${p.join(", ")}`); throw new StageStop("policy-failed"); }
      });
    } catch (e) { if (e instanceof StageStop) throw e; log(`[settlement-shadow] policy: ${e.message}`); throw new StageStop("policy-failed"); }
  });
  await stage("open-window", async () => {
    await owner(async (c) => {
      const { rows } = await c.query("SELECT id FROM windows WHERE status = 'open' ORDER BY id");
      if (rows.length !== 1) throw new StageStop("open-window-count", { count: rows.length });
      if (Number(rows[0].id) !== m.window.id) throw new StageStop("wrong-copy");
      const { rows: [law] } = await c.query("SELECT sha FROM projection_heads WHERE repo = 'world-law'");
      if (!law?.sha || !/^[0-9a-f]{40}$/.test(law.sha)) throw new StageStop("pin-missing");
      // the law the copy was cleared under must be a World commit we hold: the fold reads its ruling there, and a law it
      // cannot read leaves the settlement unread while every stage still exits 0
      if (await catFile(worldRepo, law.sha) !== 0) throw new StageStop("pin-missing");
      pins.law = law.sha;
    });
  });

  // ── the chain: the box's own programs, on the copy ──
  const N = String(m.window.id);
  await stage("clear", async () => {
    await git(["clone", "-q", "--local", "--no-checkout", townRepo, work.town], workDir);
    await git(["-C", work.town, "checkout", "-q", "--detach", m.pins.town], workDir);
    await git(["clone", "-q", "--local", "--no-checkout", worldRepo, work.cap], workDir);
    await git(["-C", work.cap, "checkout", "-q", "--detach", m.pins.world], workDir);
    const r = await exec(node, [join(office, "world2/tools/clearing-job.mjs"), "--window", N, "--town-repo", work.town, "--world-repo", work.cap],
      { cwd: office, out: file("clearing.out") });
    ok(r, "clearing-refused");
  });
  // the registry step is NOT REHEARSED (verdict.mjs § NOT_REHEARSED): its stage stays `not-run`
  let saved = { settlement: null, digest: null };
  await stage("docket", async () => {
    const r = ok(await exec(node, [join(office, "world2/tools/await-clearing.mjs"), "--since", started, "--rehearse"], { cwd: office, out: file("docket.json") }), "docket-wrong-window");
    let d = null;
    try { d = JSON.parse(r.stdout.toString("utf8")); } catch { /* below */ }
    if (Number(d?.window) !== m.window.id) throw new StageStop("docket-wrong-window", { outcome: "refused" });
    // THE DIGEST IS THE SAVED DECISION'S (POS-1518; Rivet: "the shadow certifies this window's saved decision, with its digest
    // read from settlement_decisions"): week 50's clearing saves, and only a paying crossing seals
    await owner(async (c) => {
      const q = (t, a) => c.query(t, a);
      saved = { settlement: await savedSettlementNumber(q, m.window.id), digest: await savedDecisionDigest(q, m.window.id) };
    });
    snapshot = { window_id: m.window.id, digest: saved.digest };
  });
  await stage("seal-dry", async () => {
    // the crossing's World clone: world main at the capture's pin, its push going nowhere
    await git(["clone", "-q", "--local", "--no-checkout", worldRepo, work.shadow], workDir);
    await git(["-C", work.shadow, "checkout", "-q", "-B", "main", m.pins.world], workDir);
    // NO PUBLICATION: the clone's only remote pushes nowhere, so nothing in the chain can reach the World's origin
    await git(["-C", work.shadow, "remote", "set-url", "--push", "origin", "file:///nonexistent/postmark-shadow-publishes-nothing"], workDir);
    // as settlement-auto.sh binds it: --town-clone and --world-repo for the preflight, --dry-run, and never --town-returns
    const r = await exec(node, [join(office, "world2/tools/settlement-seal.mjs"), "--through", N, "--town-clone", work.town,
      "--world-repo", work.shadow, "--dry-run"], { cwd: office, out: file("seal-dry.json") });
    let s = null;
    try { s = JSON.parse(r.stdout.toString("utf8")); } catch { /* below */ }
    if (r.code === 1 && s?.status) throw new StageStop("seal-refused", { outcome: "refused" });
    if (r.code !== 0 || s?.status !== "dry" || !Array.isArray(s.would)) throw new StageStop("internal");
    // AN EARLIER SAVED DECISION STILL UNSEALED holds this one: the crossing seals in number order, and one it could not seal
    // before (its return held) holds every later seal (Wright 2026-11-22 03:26Z)
    const earlier = s.would.filter((d) => Number(d.window) < m.window.id);
    if (earlier.length) throw new StageStop("seal-held", { outcome: "refused", count: earlier.length });
    if (!s.would.some((d) => Number(d.window) === m.window.id)) throw new StageStop("internal");
    // THE PREFLIGHT (POS-1292): a disagreement on a removal whose kept marks carry stamps BLOCKS the crossing, read here from the
    // town's own stake ledger exactly as the town-return exec counts it; any other disagreement, or a preflight that could not
    // measure, is a crossing warning the crossing goes on past: so does the shadow (F2, Jetto), and the step stays unmeasured
    const pre = Array.isArray(s.preflight) ? s.preflight : [];
    if (!pre.length) return;
    const keeps = pre.filter((p) => p.status === "disagrees").flatMap((p) => p.keeps ?? []);
    if (keeps.length) {
      // the town's own read-only view, THROUGH THE LOADER (src/town-tool.mjs § townToolArgv): the office runs only the town code it
      // pinned, held to the run's town checkout, `--repo` the checkout and nothing else
      let argv;
      try { argv = townToolArgv(work.town, "world-stake.mjs", ["--escrow", "--json"]); }
      catch (err) { log(`[settlement-shadow] seal-dry: the town's stake view is not the pinned one: ${isPinStop(err) ? err.code : "unreadable"}`); throw new StageStop("internal"); }
      const e = await exec(node, argv, { cwd: work.town, out: file("escrow.json") });
      let rows = null;
      try { rows = JSON.parse(e.stdout.toString("utf8")); } catch { /* below */ }
      if (e.code !== 0 || !Array.isArray(rows)) throw new StageStop("internal");
      const funded = fundedKeeps(rows, keeps);
      if (Object.keys(funded).length) throw new StageStop("seal-blocked", { outcome: "refused", count: Object.keys(funded).length });
    }
    throw new StageStop("preflight-warned", { outcome: "failed", count: pre.length, goOn: true });
  });
  // the town's returns and POS-1138's gate are NOT REHEARSED: the pay-returns stage stays `not-run`
  await stage("seal-copy", async () => {
    try { await owner((c) => sealOnTheCopy(c, scratchCtx, { through: m.window.id })); }
    catch (e) {
      if (e?.code === "not-the-copy") { log(`[settlement-shadow] seal-copy: ${e.message}`); throw new StageStop("not-the-copy"); }
      if (e?.code === "seal-refused") { log(`[settlement-shadow] seal-copy: ${e.message}: ${String(e.cause?.message ?? e.cause).split("\n")[0]}`); throw new StageStop("seal-refused", { outcome: "refused" }); }
      throw e;
    }
  });
  // the archive's photograph is NOT REHEARSED: its stage stays `not-run`
  let printed = null;
  await stage("printout", async () => {
    const r = await exec(node, [join(office, "world2/tools/settlement-printout.mjs"), "print", "--world", work.shadow, "--window", N, "--dry-run"],
      { cwd: office, out: file("printout.json") });
    try { printed = JSON.parse(r.stdout.toString("utf8")); } catch { printed = null; }
    if (r.code === 1 && printed?.status === "refused") throw new StageStop("printout-refused", { outcome: "refused" });
    if (r.code !== 0 || !printed) throw new StageStop("internal");
    if (!printedIsSaved(printed, saved, m.window.id)) {
      log(`[settlement-shadow] printout: printed ${JSON.stringify({ status: printed.status, window: printed.window, settlement: printed.settlement, digest: printed.snapshot?.digest ?? null })}, saved ${JSON.stringify(saved)}`);
      throw new StageStop("printout-mismatch");
    }
  });
  const warnings = [];
  await stage("harm", async () => {
    // A GATE THAT COULD NOT GATE is unmeasured, and the crossing reports it and goes on to publish (F2): so the suite still runs
    if (!existsSync(join(work.shadow, "tools/harm-gate.mjs"))) throw new StageStop("harm-could-not-gate", { goOn: true });
    // the printout's delta as the declared acts, as settlement-auto.sh and week 50's prod shadow write it
    const ids = (xs) => (xs ?? []).map((x) => x && (x.id ?? x.slug)).filter(Boolean).map((id) => ({ id }));
    writeFileSync(file("acts.json"), `${JSON.stringify({ published: ids(printed.written), unpublished: ids(printed.removed), withdrawn: [], reframed: ids(printed.reframed) })}\n`);
    const r = await exec(node, ["tools/harm-gate.mjs", "--repo", work.shadow, "--sweep", file("acts.json"), "--base", m.pins.world,
      "--stakes", join(work.shadow, ".git", "printout-stakes.json"), "--json"], { cwd: work.shadow, out: file("harm.json") });
    if (r.code === 0) return;
    let named = null;
    try { named = JSON.parse(r.stdout.toString("utf8")); } catch { /* could not gate */ }
    // A HARM FINDING IS A WARNING, never a refusal: after the seal the crossing reports it and publishes (POS-1025/c)
    if (r.code === 1 && Array.isArray(named?.checks)) { warnings.push({ stage: "harm", code: "harm-named" }); return; }
    throw new StageStop("harm-could-not-gate", { goOn: true });
  });
  // world main's push, the tag, the record and the witness are NOT REHEARSED: the publish stage stays `not-run`
  await stage("suite", async () => {
    // the crossing's own call, settlement-auto.sh § THE GRAMMAR SUITE: a red is a WARNING, filed, and holds nothing
    const r = await exec("npm", ["run", "test:candle", "--silent"], { cwd: work.shadow, out: file("suite.log") });
    if (r.code !== 0) warnings.push({ stage: "suite", code: "suite-red" });
  });

  // ── drop: always, whenever a copy was ever begun ──
  // Rivet's lead review M2: an open that threw part-way may have started a server, so "no context" is not "nothing to
  // drop". Only a run that never tried to open a copy has nothing to drop; otherwise the provider's own answer decides,
  // and it answers true only when its server is confirmed stopped and its files are gone.
  const tDrop = now();
  let dropped = !openAttempted;
  if (openAttempted) {
    try { dropped = (await scratch.drop(scratchCtx)) === true; } catch (e) { log(`[settlement-shadow] drop: ${String(e?.message ?? e).split("\n")[0]}`); dropped = false; }
  }
  at("drop").outcome = dropped ? "ok" : "failed";
  at("drop").ms = Math.max(0, now() - tDrop);
  if (!dropped && !refusal) refusal = { stage: "drop", code: "drop-failed", count: null };
  // THE PRECEDENCE (F2, Jetto): a stage that refused (a finding) is the refusal, whatever went unmeasured before it; else whatever
  // stopped the run; else the first step the chain went on past, so the verdict is incomplete and names it. verdict.mjs derives
  // the status from this and the stages, and the receiver checks no refused stage hides behind it
  if (!refusal && unmeasured.length) refusal = unmeasured[0];

  const end = now();
  const verdict = composeVerdict({
    run_id: runId,
    window: { id: m.window.id, opens_at: m.window.opens_at, closes_at: m.window.closes_at },
    capture: { id: m.id, at: m.captured_at, dump_sha256: m.dump_sha256, dump_bytes: m.dump_bytes, manifest_sha256: checked.manifest_sha256,
      cost: { cpu_s: m.cost?.cpu_s ?? null, wall_s: m.cost?.wall_s ?? null } },
    copy: { capture_id: m.id, restored_at: restoredAt, policy: policyPin(), dropped },
    pins, snapshot,
    started_at: started, completed_at: new Date(end).toISOString(),
    stages, refusal,
    // a warning from a stage the run did not finish (cut off after it) is still only reported from a stage that ran `ok`
    warnings: warnings.filter((w) => at(w.stage).outcome === "ok"),
    resources: {
      cpu_s: Math.round((cpuSeconds() - cpu0) * 100) / 100, max_rss_bytes: meter.peakMemoryBytes(), disk_peak_bytes: diskPeak,
      wall_s: Math.round((end - startMs) / 10) / 100, budget: { cpu_s: budget.cpu_s, memory_bytes: budget.memory_bytes, wall_s: budget.wall_s }, exhausted,
    },
  });
  return { verdict };
}

/** The run's directory, removed whole (the CLI's last act; the work files never leave the Beelink). */
export function removeWork(workDir) { rmSync(workDir, { recursive: true, force: true }); }
