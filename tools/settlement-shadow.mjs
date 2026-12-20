#!/usr/bin/env node
// settlement-shadow.mjs — THE SETTLEMENT SHADOW ON THE BEELINK, AND PROD'S END OF IT (POS-1462, POS-1446).
//
//   node tools/settlement-shadow.mjs accept --verdict <file> [--slot <dir>]   (prod: the receiver's install step)
//   node tools/settlement-shadow.mjs read [--slot <dir>] [--json]              (prod: what the slot says)
//   node tools/settlement-shadow.mjs capture --out <outbox> --town <clone> --world <clone> [--office <tree>] [--pg-dump <bin>]
//                                                                              (prod: one consistent capture, § capture.mjs)
//   node tools/settlement-shadow.mjs run --capture <dir>|--inbox <dir> --out <outbox> --work <dir> --pg-bin <dir> --town <clone>
//                                        --world <clone> [--office <tree>] [--sock <dir>]
//                                                                              (the Beelink: one run, one verdict file out)
//   node tools/settlement-shadow.mjs cleanup --work <dir> --pg-bin <dir> [--sock <dir>] [--inbox <dir>]
//                                                                              (the Beelink unit's own cleanup, § cleanup)
//
// INERT UNTIL THE BOX GO. Nothing in a release runs this: no unit that ships enables it, and the units that name it
// (deploy/postmark-settlement-shadow-capture.*, deploy/settlement-shadow-uat.*) are installed only on Darko's box go
// (deploy/settlement-shadow-box-packet.md).
//
// `accept` is the Office's half of the receiver (POS-1463 owns the transport and its key): it validates the verdict
// against the closed contract and installs it into the slot only when it is newer than the slot's
// (src/settlement-shadow/verdict.mjs § acceptVerdict). Exit 0 installed; 1 refused, with the reason word on stderr;
// 2 bad arguments. `read` prints the readers' answer (§ readSlot); it exits 0 only for a green verdict.
//
// `capture` connects to prod's store with the nightly backup's own credential, read from the unit's environment exactly
// as deploy/world2-lib.sh § w2_secret reads it under systemd (PG_WORLD2_OWNER_PASSWORD, WORLD2_DB, WORLD2_PGHOST,
// WORLD2_PGPORT); it never opens a credential file itself, and it has no default database: a capture names its store.
// Exit 0 captured (the outbox directory on stdout); 1 refused (its code); 2 bad arguments or no credential.
//
// `run` FIRST REMOVES EVERY PG* AND WORLD2_* SETTING FROM ITS OWN ENVIRONMENT, so nothing in this process (pg's own
// defaults included) can reach a store but the run's private cluster; each child's environment is then built from
// nothing (src/settlement-shadow/bind.mjs). It writes `verdict-<run_id>.json` to the outbox by one rename and removes its
// work directory. Exit 0 a verdict was written (whatever its status: the status is the verdict's to say); 1 no
// verdict (the capture names nothing); 2 bad arguments.

import { closeSync, mkdirSync, openSync, readdirSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { acceptVerdict, MAX_VERDICT_BYTES, readSlot, SLOT_DIR } from "../src/settlement-shadow/verdict.mjs";

const OFFICE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Remove every store setting from this process's own environment (the run's first act). Answers the names removed. */
export function scrubOwnEnv(env = process.env) {
  const gone = Object.keys(env).filter((k) => /^PG[A-Z_]*$/.test(k) || /^WORLD2_/.test(k) || k === "DATABASE_URL");
  for (const k of gone) delete env[k];
  return gone;
}

/**
 * A received file, read BOUNDED (Rivet's contract read, finding 3): at most `limit` bytes and one more, the sentinel that
 * says it is over, into a buffer of that size. Nothing larger is ever allocated or parsed, whatever the file's size (or
 * however a pipe or a growing file reports it).
 */
export function readBounded(file, limit) {
  const buf = Buffer.alloc(limit + 1);
  const fd = openSync(file, "r");
  let n = 0;
  try {
    for (;;) {
      const got = readSync(fd, buf, n, buf.length - n, null);
      if (got === 0) break;
      n += got;
      if (n === buf.length) break;
    }
  } finally { closeSync(fd); }
  return buf.subarray(0, n);
}

const USAGE = "usage: settlement-shadow.mjs accept --verdict <file> [--slot <dir>] | read [--slot <dir>] [--json]"
  + " | capture --out <outbox> --town <clone> --world <clone> [--office <tree>] [--pg-dump <bin>]"
  + " | run --capture <dir>|--inbox <dir> --out <outbox> --work <dir> --pg-bin <dir> --town <clone> --world <clone> [--office <tree>] [--sock <dir>]"
  + " | cleanup --work <dir> --pg-bin <dir> [--sock <dir>] [--inbox <dir>]";

export async function main(argv = process.argv.slice(2), { log = console.log, err = console.error, now = Date.now(), env = process.env } = {}) {
  const [verb, ...rest] = argv;
  const opt = (name) => { const i = rest.indexOf(name); return i === -1 ? null : rest[i + 1] ?? null; };
  const slot = opt("--slot") ?? SLOT_DIR;
  if (verb === "accept") {
    const file = opt("--verdict");
    if (!file) { err(USAGE); return 2; }
    let bytes;
    try { bytes = readBounded(file, MAX_VERDICT_BYTES); }
    catch (e) { err(`[settlement-shadow] accept: the verdict does not read (${e.code ?? "error"})`); return 1; }
    if (bytes.length > MAX_VERDICT_BYTES) { err("[settlement-shadow] accept: refused (oversize)"); return 1; }
    const r = acceptVerdict(slot, bytes, { now });
    if (!r.accepted) { err(`[settlement-shadow] accept: refused (${r.reason})`); return 1; }
    log(`[settlement-shadow] accept: installed run ${r.delivered.verdict.run_id}, window ${r.delivered.verdict.window.id}, ${r.delivered.verdict.status}`);
    return 0;
  }
  if (verb === "read") {
    const r = readSlot(slot, { now });
    if (rest.includes("--json")) log(JSON.stringify({ health: r.health, state: r.state, age_h: r.age_h ?? null, why: r.why }));
    else log(`[settlement-shadow] ${r.state} (${r.health}): ${r.why}`);
    return r.health === "ok" ? 0 : 1;
  }
  if (verb === "capture") {
    const out = opt("--out"), town = opt("--town"), world = opt("--world");
    if (!out || !town || !world) { err(USAGE); return 2; }
    const pw = env.PG_WORLD2_OWNER_PASSWORD, db = env.WORLD2_DB;
    if (!pw || !db) { err("[settlement-shadow] capture: no PG_WORLD2_OWNER_PASSWORD or WORLD2_DB in the unit's environment"); return 2; }
    const host = env.WORLD2_PGHOST || "localhost", port = Number(env.WORLD2_PGPORT || 5432);
    const { default: pg } = await import("pg");
    const client = new pg.Client({ host, port, user: "world2_owner", password: pw, database: db, application_name: "settlement-shadow-capture" });
    await client.connect();
    try {
      const { takeCapture } = await import("../src/settlement-shadow/capture.mjs");
      const r = await takeCapture({ client, pgDump: opt("--pg-dump") ?? "pg_dump", outDir: out, townRepo: town, worldRepo: world,
        officeRepo: opt("--office") ?? OFFICE, dumpEnv: { PGHOST: host, PGPORT: String(port), PGUSER: "world2_owner", PGPASSWORD: pw, PGDATABASE: db } });
      if (!r.ok) { err(`[settlement-shadow] capture: refused (${r.code})`); return 1; }
      log(r.dir);
      err(`[settlement-shadow] capture: window ${r.manifest.window.id} at ${r.manifest.captured_at}; ${r.manifest.dump_bytes} bytes; cost ${r.manifest.cost.cpu_s} cpu s, ${r.manifest.cost.wall_s} wall s`);
      return 0;
    } finally { await client.end(); }
  }
  if (verb === "run") {
    const inbox = opt("--inbox");
    const out = opt("--out"), work = opt("--work"), pgBin = opt("--pg-bin"), town = opt("--town"), world = opt("--world");
    const capture = opt("--capture") ?? (inbox ? newestCapture(inbox) : null);
    if (!(opt("--capture") || inbox) || !out || !work || !pgBin || !town || !world) { err(USAGE); return 2; }
    scrubOwnEnv(env);
    // THE CAPTURE'S LIFETIME ON THE BEELINK (Rivet's lead review M1): from its delivery to the moment its restore has
    // succeeded. With --inbox, every capture there (the one restored, and any older one superseded before it ran) is
    // removed right after the restore, BEFORE the first town or World program runs (runner.mjs § onRestored), and again
    // when the run ends whatever its outcome (a restore that failed, a capture that named nothing). A hard stop that
    // skips both is the unit's ExecStopPost `cleanup` to finish.
    const consume = () => { if (inbox) for (const d of captureDirs(inbox)) removeCapture(join(inbox, d)); };
    if (!capture) { err("[settlement-shadow] run: no capture in the inbox"); consume(); return 1; }
    try { return await runOnce({ capture, out, work, pgBin, town, world, opt, log, err, onRestored: inbox ? consume : null }); }
    finally { consume(); }
  }
  if (verb === "cleanup") {
    const work = opt("--work"), pgBin = opt("--pg-bin");
    if (!work || !pgBin) { err(USAGE); return 2; }
    return cleanup({ work, pgBin, sock: opt("--sock"), inbox: opt("--inbox"), err });
  }
  err(USAGE);
  return 2;
}

/** The inbox's capture directories (`capture-<instant>-<id>`, as capture writes them), oldest first. */
const captureDirs = (inbox) => {
  try { return readdirSync(inbox, { withFileTypes: true }).filter((e) => e.isDirectory() && /^capture-\d{8}T\d+Z-[0-9a-f]{12}$/.test(e.name)).map((e) => e.name).sort(); }
  catch { return []; }
};
const newestCapture = (inbox) => { const all = captureDirs(inbox); return all.length ? join(inbox, all[all.length - 1]) : null; };
const removeCapture = (dir) => rmSync(dir, { recursive: true, force: true });

/**
 * THE UNIT'S OWN CLEANUP (Rivet's lead review M2: "do not promise automatic one-run deletion for an unhandled hard
 * stop"). deploy/settlement-shadow-uat.service runs it as ExecStopPost, which systemd runs after every stop, a SIGKILL
 * or an OOM kill included, once the unit's cgroup (PostgreSQL with it) has been killed; and as ExecStartPre with
 * --work only, for what a power loss left. It stops a postmaster still holding the work's data directory (it should
 * be gone with the cgroup), removes the work directory only once none is left, and with --inbox removes every capture.
 * Exit 0 when nothing of the run is left; 1 when a server would not stop, whose files are then kept and named.
 */
async function cleanup({ work, pgBin, sock = null, inbox = null, err }) {
  const { privateCluster } = await import("../src/settlement-shadow/cluster.mjs");
  const { removeWork } = await import("../src/settlement-shadow/runner.mjs");
  let ok = true;
  const pgDir = join(work, "scratch", "pg");
  const cluster = privateCluster({ pgBin, dir: pgDir, sockDir: sock ?? join(pgDir, "sock") });
  if (await cluster.stop()) removeWork(work);
  else { ok = false; err(`[settlement-shadow] cleanup: a server still holds ${cluster.data}; its files are kept for an operator`); }
  if (inbox) for (const d of captureDirs(inbox)) removeCapture(join(inbox, d));
  return ok ? 0 : 1;
}

/** One run over one capture: the verdict file into `out` by rename, the work directory removed. 0 a verdict; 1 none. */
async function runOnce({ capture, out, work, pgBin, town, world, opt, log, err, onRestored = null }) {
  const office = opt("--office") ?? OFFICE;
  const { runShadow, removeWork } = await import("../src/settlement-shadow/runner.mjs");
  const { clusterScratch } = await import("../src/settlement-shadow/cluster.mjs");
  const scratch = clusterScratch({ pgBin, dir: join(work, "scratch"), ...(opt("--sock") ? { sockDir: opt("--sock") } : {}) });
  let officeSha = null;
  try { officeSha = execFileSync("git", ["-C", office, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { /* null: incomplete */ }
  let r = null;
  try {
    r = await runShadow({ captureDir: capture, workDir: work, office, officeSha, townRepo: town, worldRepo: world, scratch, onRestored, log: err });
  } finally {
    // THE WORK GOES ONLY WITH ITS SERVER (Rivet's lead review M2): when the copy is confirmed dropped (or none was ever
    // begun) the work directory is removed; when the drop failed, the server's files stay where an operator (or the
    // unit's ExecStopPost cleanup) can find and stop it, and the verdict already says `dropped: false`. A runner that
    // threw is asked to drop once more, and the work goes only if that answers true.
    const droppedOk = r ? r.verdict === null || r.verdict.copy.dropped === true : await scratch.drop(null).catch(() => false);
    if (droppedOk) removeWork(work);
    else err(`[settlement-shadow] run: the copy was not confirmed dropped; ${work} is kept for the cleanup`);
  }
  if (!r.verdict) { err(`[settlement-shadow] run: no verdict (${r.code})`); return 1; }
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const tmp = join(out, `.verdict-${r.verdict.run_id}.tmp`);
  writeFileSync(tmp, `${JSON.stringify(r.verdict)}\n`, { mode: 0o600 });
  renameSync(tmp, join(out, `verdict-${r.verdict.run_id}.json`));
  log(join(out, `verdict-${r.verdict.run_id}.json`));
  err(`[settlement-shadow] run: window ${r.verdict.window.id} ${r.verdict.status}${r.verdict.refusal ? ` (${r.verdict.refusal.stage}: ${r.verdict.refusal.code})` : ""}`);
  return 0;
}

// Script only when run as one (the realpath compare: deploy/welcome-pass.mjs § entry guard).
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) process.exitCode = await main();
