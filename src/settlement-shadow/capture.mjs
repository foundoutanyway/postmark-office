// capture.mjs — PROD'S HALF OF THE SHADOW: ONE CONSISTENT CAPTURE OF THE STORE, WITH THE WINDOW IT HELD OPEN (POS-1462).
//
// The nightly backup (deploy/world2-backup.sh) is not this capture and is not reused for it: it runs on its own clock, it
// drops owners and grants (`--no-owner --no-acl`), and nothing ties the window it saw to the bytes it wrote. The shadow
// needs all three: a capture taken LATE (Wright's fit, condition 2: late enough for the measured run, before the
// crossing), the owners and grants the chain's roles run under, and the open window read in the SAME snapshot as the
// dump. So:
//
//   1. one READ ONLY, REPEATABLE READ transaction on prod's store; its snapshot is exported (pg_export_snapshot) and its
//      instant (now(), the transaction's start) is the capture's `captured_at`: the data's instant, never the file's;
//   2. in that snapshot, the store must hold exactly one open window (the one the next crossing will clear): it is the
//      manifest's window; none, or more than one, takes no capture at all;
//   3. pg_dump --format=custom --snapshot=<that snapshot> writes the dump, so the dump IS that instant. Owners and grants
//      are kept (no --no-owner, no --no-acl). A database dump carries no role passwords. The rows of every table the
//      shadow's policy applies a statement to (policy.mjs § SOURCE_EXCLUDED_TABLES: the OAuth capabilities, the
//      harnesses' webhook secrets and addresses, the berths' token hashes and cards, pot payers, role notes, and the
//      private records CORE-165 removes whole) are left out of it, so none of them leaves prod. Their definitions
//      travel; of the tables CORE-165 touches, only the two the chain reads (claims, households) carry their rows;
//   4. what the dump cost prod, measured (Wright's fit, condition 1: export cost beside the saved shadow cost): the CPU
//      seconds pg_dump used, as this process's reaped children's (/proc/self/stat cutime + cstime), and its wall time;
//   5. the pins the Beelink must hold to run it: the town and World commits the crossing would read (each clone's
//      origin/main, NOT fetched here: the capture makes no network call of its own), and the Office's own HEAD;
//   6. the dump and its manifest land together in the outbox by one rename of a staging directory, so the carriage
//      (a box-go binding) never takes half a capture.
//
// Nothing here runs on ordinary shipping. deploy/postmark-settlement-shadow-capture.service is installed only at Darko's box go
// (deploy/settlement-shadow-box-packet.md § 4), and the capture holds prod's store for the length of one pg_dump.

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildManifest, DUMP_FILE, MANIFEST_FILE } from "./manifest.mjs";
import { SOURCE_EXCLUDED_TABLES } from "./policy.mjs";

/** CPU seconds of this process's reaped children (Linux: /proc/self/stat's cutime and cstime); null where unreadable. */
export function childCpuSeconds() {
  try {
    const f = readFileSync("/proc/self/stat", "utf8");
    const rest = f.slice(f.lastIndexOf(")") + 2).split(" ");
    return (Number(rest[13]) + Number(rest[14])) / 100;
  } catch { return null; }
}

const rev = (repo, ref) => {
  try {
    const sha = execFileSync("git", ["-C", repo, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { PATH: process.env.PATH } }).trim();
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  } catch { return null; }
};

class CaptureRefused extends Error {
  constructor(code, detail) { super(detail); this.code = code; }
}

/**
 * TAKE ONE CAPTURE. Answers `{ ok: true, dir, manifest }` or `{ ok: false, code }` (`open-window-count`, `dump-failed`,
 * `pin-missing`), and on a refusal leaves nothing in the outbox (its staging directory is removed, never renamed).
 *
 *   client      a connected pg client on prod's store, as the capture's role (the backup's: world2_owner)
 *   pgDump      the pg_dump binary; dumpEnv its libpq environment (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)
 *   outDir      the outbox the capture's carriage takes from (a box-go binding, box packet § 4.1; POS-1463 carries
 *               verdicts only)
 *   townRepo, worldRepo, officeRepo   prod's clones: their origin/main (town, World) and HEAD (Office) are the pins
 */
export async function takeCapture({ client, pgDump = "pg_dump", dumpEnv, outDir, townRepo, worldRepo, officeRepo, stamp = Date.now() }) {
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const staging = join(outDir, `.capture-staging-${process.pid}-${stamp}`);
  mkdirSync(staging, { mode: 0o700 });
  const dumpPath = join(staging, DUMP_FILE);
  let open = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    open = true;
    const { rows: [{ snap, at }] } = await client.query("SELECT pg_export_snapshot() AS snap, now() AS at");
    const { rows: wins } = await client.query("SELECT id, opens_at, closes_at FROM windows WHERE status = 'open' ORDER BY id");
    if (wins.length !== 1) throw new CaptureRefused("open-window-count", `${wins.length} open windows in the capture's snapshot`);
    const window = { id: Number(wins[0].id), opens_at: new Date(wins[0].opens_at).toISOString(), closes_at: new Date(wins[0].closes_at).toISOString() };

    const cpu0 = childCpuSeconds(), t0 = process.hrtime.bigint();
    const code = await new Promise((resolve) => {
      const c = spawn(pgDump, ["--format=custom", `--snapshot=${snap}`, ...SOURCE_EXCLUDED_TABLES.map((t) => `--exclude-table-data=public.${t}`), `--file=${dumpPath}`], {
        stdio: ["ignore", "ignore", "inherit"], env: { PATH: process.env.PATH, LANG: "C", ...dumpEnv },
      });
      c.on("error", () => resolve(-1));
      c.on("close", resolve);
    });
    const wall_s = Math.round(Number(process.hrtime.bigint() - t0) / 1e7) / 100;
    const cpu1 = childCpuSeconds();
    if (code !== 0) throw new CaptureRefused("dump-failed", `pg_dump exit ${code}`);
    await client.query("COMMIT");
    open = false;

    const pins = { office: rev(officeRepo, "HEAD"), town: rev(townRepo, "origin/main"), world: rev(worldRepo, "origin/main") };
    if (!pins.town || !pins.world) throw new CaptureRefused("pin-missing", "a clone has no origin/main commit");
    const cost = { cpu_s: cpu0 === null || cpu1 === null ? null : Math.round((cpu1 - cpu0) * 100) / 100, wall_s };
    const manifest = await buildManifest({ capturedAt: new Date(at).toISOString(), dumpPath, window, pins, cost });
    writeFileSync(join(staging, MANIFEST_FILE), `${JSON.stringify(manifest, null, 1)}\n`, { mode: 0o600 });
    const dir = join(outDir, `capture-${manifest.captured_at.replace(/[-:.]/g, "")}-${manifest.id.slice(0, 12)}`);
    renameSync(staging, dir);
    return { ok: true, dir, manifest };
  } catch (e) {
    if (open) { try { await client.query("ROLLBACK"); } catch { /* the connection ends with the caller */ } }
    rmSync(staging, { recursive: true, force: true }); // its own half-capture, never shipped
    if (e instanceof CaptureRefused) return { ok: false, code: e.code };
    throw e;
  }
}
