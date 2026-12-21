// cluster.mjs — THE SCRATCH STORE: A POSTGRES OF THE RUN'S OWN, ON A SOCKET ONLY ITS USER CAN OPEN (POS-1462).
//
// Rivet's plan on POS-1446, § 2: "Restore into a shadow-owned disposable database, never world2_uat; the kit's live swap
// stops Testing and replaces tester state." § 5: one batch, "including disposable PostgreSQL and restore/test children".
// Wright's condition 3: who can read the scratch database while it lives, and that it is dropped after each run, are
// stated, not assumed.
//
// So the copy does not live in Testing's server at all. Each run starts a PostgreSQL of its own, inside the shadow's unit
// (so the unit's CPU and memory limits cover it), with:
//   · NO TCP LISTENER (`listen_addresses = ''`): nothing on the network, and nothing on the Beelink but a Unix socket;
//   · the socket in a directory of mode 0700 owned by the unit's user: no other user on the box can connect at all, so
//     the `trust` the cluster's pg_hba.conf allows is trust in the one user who could already read its files;
//   · the store's roles made with LOGIN and no password, so a dump restored with its owners and grants keeps prod's
//     privileges, and the chain connects as clearing_job, law_ingester and office_api exactly as on prod;
//   · a data directory under the run's own directory, removed whole when the run ends (`teardown`), but only once the
//     server is confirmed stopped; a server that will not stop leaves its files, and the run says its copy was NOT
//     dropped. After a hard stop (SIGKILL, OOM) the unit's own ExecStopPost cleanup does the same (box packet § 2.3).
// Testing's server, its databases and its users are never touched, and nothing here takes a credential.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROLES } from "./bind.mjs";

/** The cluster's own superuser: it exists only in this cluster, and only the unit's user can reach its socket. */
export const SUPERUSER = "shadow_super";

/** One cluster tool; its output goes to `<dir>/<tool>.log` (the cluster's own directory), and a failure names that file. */
const run = (dir, cmd, args, { env = {}, timeoutMs = 120_000 } = {}) => new Promise((resolve, reject) => {
  const logFile = join(dir, `${cmd.split("/").pop()}.log`);
  const fd = openSync(logFile, "a", 0o600);
  let child;
  try { child = spawn(cmd, args, { stdio: ["ignore", fd, fd], env: { PATH: process.env.PATH, LANG: "C", ...env } }); }
  finally { closeSync(fd); }
  const t = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
  child.on("error", (e) => { clearTimeout(t); reject(e); });
  child.on("close", (code) => { clearTimeout(t); code === 0 ? resolve() : reject(new Error(`${cmd.split("/").pop()} exit ${code} (its output: ${logFile})`)); });
});

/** The postmaster's PID from `<data>/postmaster.pid` (its first line), or null when there is no such file. */
export function postmasterPid(data) {
  try {
    const pid = Number(readFileSync(join(data, "postmaster.pid"), "utf8").split("\n")[0]);
    return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
  } catch { return null; }
}
/** Whether process `pid` exists (signal 0: EPERM means it exists, ESRCH means it does not). */
export function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

/**
 * A PRIVATE CLUSTER, AS A HANDLE BEFORE IT IS A SERVER (Rivet's lead review M2 of 25b74738). The handle is made first,
 * with every path it will own, and only then started, so a start that fails part-way (initdb done, server up, a role
 * refused) still leaves its owner holding something that can tear it down. `{ host, port, data, start(),
 * superClient(database), createDatabase(name), dropDatabase(name), stop(), teardown(), mode() }`: `host` is the socket
 * directory, the only way in.
 *
 *   stop()      true only when no postmaster of this data directory is left: the PID in postmaster.pid is read BEFORE
 *               asking, pg_ctl stop is asked (fast, then immediate), and the answer is whether that PID still exists,
 *               never pg_ctl's exit code and never whether files are gone. A cluster never started (no PID file) is
 *               stopped.
 *   teardown()  stop(); then, only if that is confirmed, remove the data and socket directories. True only when the
 *               server is confirmed gone AND its files are. When the stop is not confirmed it removes NOTHING and
 *               answers false: unlinking a running server's files proves nothing (Linux keeps them open for it), and
 *               leaving them is what lets an operator find and stop it.
 */
export function privateCluster({ pgBin, dir, sockDir = join(dir, "sock"), port = 5432, roles = ROLES }) {
  // a Unix socket's path is at most 107 bytes (sun_path), `.s.PGSQL.<port>` included: say so here, not in a server log
  if (Buffer.byteLength(join(sockDir, `.s.PGSQL.${port}`)) > 107) throw new Error(`the socket directory's path is too long for a Unix socket: ${sockDir}`);
  const data = join(dir, "data"), sock = sockDir;
  let pgMod = null;
  const superClient = async (database = "postgres") => {
    pgMod ??= (await import("pg")).default;
    const c = new pgMod.Client({ host: sock, port, user: SUPERUSER, database, password: undefined });
    await c.connect();
    return c;
  };
  const handle = {
    host: sock, port, data,
    superClient,
    async start() {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      chmodSync(dir, 0o700);
      mkdirSync(sock, { recursive: true, mode: 0o700 });
      chmodSync(sock, 0o700);
      await run(dir, join(pgBin, "initdb"), ["-D", data, "-U", SUPERUSER, "-A", "trust", "-E", "UTF8", "--locale=C", "--no-sync", "--no-instructions"]);
      // one line: the local socket, which only the unit's user can open; no host line, so not even loopback TCP would be allowed
      writeFileSync(join(data, "pg_hba.conf"), "local all all trust\n");
      await run(dir, join(pgBin, "pg_ctl"), ["-D", data, "-l", join(dir, "server.log"), "-w", "-o",
        `-c listen_addresses='' -c unix_socket_directories='${sock}' -c unix_socket_permissions=0700 -c port=${port} -c fsync=off -c full_page_writes=off`, "start"]);
      const su = await superClient();
      try {
        for (const role of roles) await su.query(`CREATE ROLE ${role} LOGIN`);
      } finally { await su.end(); }
    },
    async createDatabase(name) {
      const c = await superClient();
      try { await c.query(`CREATE DATABASE "${name}" OWNER world2_owner`); } finally { await c.end(); }
    },
    async dropDatabase(name) {
      const c = await superClient();
      try { await c.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); } finally { await c.end(); }
    },
    async stop() {
      const pid = postmasterPid(data);
      if (!pid) return true;
      for (const mode of ["fast", "immediate"]) {
        if (!alive(pid)) break;
        try { await run(dir, join(pgBin, "pg_ctl"), ["-D", data, "-m", mode, "-w", "-t", "60", "stop"]); } catch { /* the PID check below decides */ }
      }
      return !alive(pid);
    },
    async teardown() {
      if (!(await handle.stop())) return false;
      rmSync(dir, { recursive: true, force: true });
      rmSync(sock, { recursive: true, force: true });
      return !existsSync(dir) && !existsSync(sock);
    },
    mode: () => statSync(sock).mode & 0o777,
  };
  return handle;
}

/** Start a private cluster (privateCluster, then start). A start that fails is torn down before the error is rethrown. */
export async function startPrivateCluster(opts) {
  const c = privateCluster(opts);
  try { await c.start(); } catch (e) { await c.teardown().catch(() => false); throw e; }
  return c;
}

/** Bytes under `dir`, for the run's disk peak. */
function bytesUnder(dir) {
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
 * THE RUN'S SCRATCH PROVIDER on the Beelink (runner.mjs § scratch): `{ open(), restore(dump, ctx), drop() }`.
 *   open     starts the private cluster in `dir` (its socket in `sockDir`, which the unit's RuntimeDirectory keeps short)
 *            and makes one database, `shadow_<24 hex>`, owned by world2_owner;
 *   restore  pg_restore of the capture's dump into it as the cluster's superuser, owners and grants kept, stopping at
 *            the first error; its output goes to `<dir>/pg_restore.log`, never into the verdict;
 *   drop     drops the database, then tears the cluster down (privateCluster § teardown), and answers true only when its
 *            server is confirmed stopped and its files are gone. It owns the cluster from the moment open BEGINS, so an
 *            open that threw part-way (the server up, a role or the database refused) is torn down too.
 * `roles` is the store's roles (bind.mjs § ROLES); the suite passes one the server refuses, to fail a start after the
 * server is up.
 */
export function clusterScratch({ pgBin, pgRestore = join(pgBin, "pg_restore"), dir, sockDir = join(dir, "sock"), roles = ROLES }) {
  let cluster = null, database = null;
  return {
    async open() {
      cluster = privateCluster({ pgBin, dir: join(dir, "pg"), sockDir, roles }); // owned before anything starts
      await cluster.start();
      database = `shadow_${randomBytes(12).toString("hex")}`;
      await cluster.createDatabase(database);
      const { default: pg } = await import("pg");
      return {
        host: cluster.host, port: cluster.port, database, password: null,
        ownerClient: async () => {
          const c = new pg.Client({ host: cluster.host, port: cluster.port, user: "world2_owner", database });
          await c.connect();
          return c;
        },
        diskBytes: () => bytesUnder(dir),
      };
    },
    async restore(dump) {
      await run(dir, pgRestore, ["--exit-on-error", "--host", cluster.host, "--port", String(cluster.port), "--username", SUPERUSER,
        "--dbname", database, dump], { timeoutMs: 3 * 3600e3 });
    },
    async drop() {
      if (!cluster) return true; // open never began: nothing was made
      if (database && alive(postmasterPid(cluster.data))) {
        try { await cluster.dropDatabase(database); } catch { /* the teardown below takes the whole cluster either way */ }
      }
      const gone = await cluster.teardown();
      if (gone) { cluster = null; database = null; }
      return gone;
    },
  };
}
