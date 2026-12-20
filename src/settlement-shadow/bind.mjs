// bind.mjs — EVERY CHILD OF THE SHADOW SEES THE SCRATCH COPY AND NOTHING ELSE (POS-1462).
//
// Rivet's plan on POS-1446, § 1: "Bind all database paths to scratch: WORLD2_CLEARING_URL, WORLD2_PG_URL and standard PG
// settings, which stamp ingest actually uses." Measured on this train: world2/tools/stamp-ingest.mjs opens
// `new pg.Client()` with no arguments, so it reads libpq's PGHOST, PGPORT, PGDATABASE, PGUSER and PGPASSWORD (and
// node-postgres falls back to them for anything a connection string leaves out); clearing-job.mjs reads
// WORLD2_CLEARING_URL and hands the ingest WORLD2_INGEST_URL as WORLD2_PG_URL; await-clearing.mjs and fold-input-cli.mjs
// read WORLD2_PG and WORLD2_PG_URL. A child that inherited any of those from the unit's environment would reach whatever
// they name.
//
// SO NOTHING IS INHERITED. A child's environment is BUILT: a short allowlist of process plumbing (PATH, LANG, TZ), the
// run's own HOME and TMPDIR, git told it has no credentials and no prompt, and the scratch bindings. Every database
// binding is then read back and refused unless it names the scratch server and the scratch database, so a binding that
// slipped through by name or by value stops the run before any child starts (`bindingProblems`). The unit that runs
// this has no EnvironmentFile with a store credential either (the box packet, § 2): there is nothing on the Beelink to
// leak, and nothing here would pass it if there were.

/** The store's roles, as the box makes them and test/helpers/embedded-store.mjs makes them for the suite. */
export const ROLES = Object.freeze(["world2_owner", "office_api", "clearing_job", "law_ingester", "snapshot_reader",
  "review_publisher", "earpiece", "stance_reader"]);
/** Which role each binding connects as: the clearing's pen, the ingest's pen, and the crossing's own store read. */
export const BINDING_ROLES = Object.freeze({ WORLD2_CLEARING_URL: "clearing_job", WORLD2_INGEST_URL: "law_ingester", WORLD2_PG_URL: "office_api", PG: "law_ingester" });
/**
 * A scratch database's name: `shadow_<24 hex>`, never a store's (world2, world2_dev, world2_uat, world2_uat_prev, …).
 * The suite's pool-tree server prefixes every database it makes with `t<pid>_<n>_` (test/helpers/embedded-store.mjs §
 * treeStore), and that prefix alone is allowed in front.
 */
export const SCRATCH_DB = /^(?:t\d+_\d+_)?shadow_[0-9a-f]{24}$/;
/**
 * The process plumbing a child may keep from the runner's own environment. Nothing else crosses. TOWN_PINS_DIR is the
 * suite's (test/helpers/town-pins-env.mjs: pins written for the suite's town clone); nothing on the box sets it, and
 * src/town-tool.mjs refuses a pins root inside the clone it checks, so it can choose which pinned copy the town's code is
 * held to and nothing more. It names no database and carries no credential. WORLD_PINS_DIR is the same for the World
 * (POS-1078: test/helpers/world-pins-env.mjs, src/world-tool.mjs, which refuses a pins root inside the World folder it
 * checks); nothing on the box sets it either.
 */
export const PASSED = Object.freeze(["PATH", "LANG", "LC_ALL", "TZ", "SystemRoot", "TOWN_PINS_DIR", "WORLD_PINS_DIR"]);

/**
 * A role's connection string on the scratch server. `scratch` is `{ host, port, database, password }`: a socket
 * directory (an absolute path: the private cluster, no TCP at all) or a loopback address (the suite's store), and
 * the password the suite's store uses, or null for the private cluster's trust-on-its-own-socket.
 */
export function scratchUrl(scratch, role) {
  if (!ROLES.includes(role)) throw new Error(`scratchUrl: ${role} is not a store role`);
  if (!SCRATCH_DB.test(scratch.database)) throw new Error("scratchUrl: the scratch database's name is not a shadow's");
  if (String(scratch.host).startsWith("/")) {
    return `postgresql://${role}@/${scratch.database}?host=${encodeURIComponent(scratch.host)}&port=${Number(scratch.port)}`;
  }
  const auth = scratch.password == null ? role : `${role}:${encodeURIComponent(scratch.password)}`;
  return `postgresql://${auth}@${scratch.host}:${Number(scratch.port)}/${scratch.database}`;
}

/**
 * THE CHILD'S ENVIRONMENT, BUILT. `from` is the runner's own environment (only PASSED is read from it); `home` and `tmp`
 * the run's own directories. Every store binding points at the scratch copy, as the role the crossing uses for it.
 */
export function childEnv(scratch, { from = process.env, home, tmp } = {}) {
  const env = {};
  for (const k of PASSED) if (typeof from[k] === "string") env[k] = from[k];
  Object.assign(env, {
    HOME: home, TMPDIR: tmp, TMP: tmp, TEMP: tmp,
    // the store, the scratch copy's, by every name the chain reads
    WORLD2_PG: "1",
    WORLD2_PG_URL: scratchUrl(scratch, BINDING_ROLES.WORLD2_PG_URL),
    WORLD2_CLEARING_URL: scratchUrl(scratch, BINDING_ROLES.WORLD2_CLEARING_URL),
    WORLD2_INGEST_URL: scratchUrl(scratch, BINDING_ROLES.WORLD2_INGEST_URL),
    PGHOST: String(scratch.host), PGPORT: String(Number(scratch.port)), PGDATABASE: scratch.database, PGUSER: BINDING_ROLES.PG,
    ...(scratch.password == null ? {} : { PGPASSWORD: scratch.password }),
    // the store crossing is the one the box runs (settlement-auto.sh's own variable)
    SETTLEMENT_SOURCE: "store",
    // NO TOWN RETURN IS EVER WRITTEN (POS-1542): the town's writer pays only when SETTLEMENT_DRY is absent from the environment
    // at all (src/town-return.mjs § townReturnWrite), so a child that were ever asked with --town-returns still pays nobody
    SETTLEMENT_DRY: "1",
    // git has no credential, no prompt, no config but the repository's own: nothing a push could authenticate with
    GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false", SSH_ASKPASS: "/bin/false", GIT_SSH_COMMAND: "/bin/false",
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "the settlement shadow (uat)", GIT_AUTHOR_EMAIL: "postmark-shadow@users.noreply.github.com",
    GIT_COMMITTER_NAME: "the settlement shadow (uat)", GIT_COMMITTER_EMAIL: "postmark-shadow@users.noreply.github.com",
  });
  const problems = bindingProblems(env, scratch);
  if (problems.length) throw new Error(`the shadow refuses its own binding: ${problems.join("; ")}`);
  return env;
}

/** Where a postgres URL points: `{ host, port, database }`, or null when it does not parse. */
export function urlTarget(url) {
  try {
    const u = new URL(url);
    if (!/^postgres(ql)?:$/.test(u.protocol)) return null;
    const host = u.searchParams.get("host") ?? decodeURIComponent(u.hostname);
    const port = Number(u.searchParams.get("port") ?? (u.port || 5432));
    return { host, port, database: decodeURIComponent(u.pathname.replace(/^\//, "")) };
  } catch { return null; }
}

/**
 * EVERY WAY AN ENVIRONMENT COULD NAME A DATABASE, READ BACK. [] when every one names the scratch server and database.
 * Any key that holds a postgres URL counts, whatever its name (a DATABASE_URL, a stray *_URL), and so does every libpq
 * variable, including the ones that redirect a connection elsewhere (PGSERVICE, PGSERVICEFILE, PGPASSFILE, PGHOSTADDR).
 */
export function bindingProblems(env, scratch) {
  const p = [];
  const same = (t) => t && t.host === String(scratch.host) && t.port === Number(scratch.port) && t.database === scratch.database;
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== "string") continue;
    if (/^postgres(ql)?:\/\//i.test(v) && !same(urlTarget(v))) p.push(`${k} names a database that is not the scratch copy`);
    if (/^PG/.test(k)) {
      if (["PGSERVICE", "PGSERVICEFILE", "PGPASSFILE", "PGHOSTADDR", "PGOPTIONS", "PGSSLROOTCERT", "PGSSLCERT", "PGSSLKEY"].includes(k)) p.push(`${k} is set`);
      if (k === "PGHOST" && v !== String(scratch.host)) p.push("PGHOST is not the scratch server");
      if (k === "PGPORT" && Number(v) !== Number(scratch.port)) p.push("PGPORT is not the scratch server's");
      if (k === "PGDATABASE" && v !== scratch.database) p.push("PGDATABASE is not the scratch copy");
    }
  }
  for (const need of ["PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "WORLD2_PG_URL", "WORLD2_CLEARING_URL", "WORLD2_INGEST_URL"]) {
    if (!env[need]) p.push(`${need} is unbound (a child would fall back to a default server)`);
  }
  if (!SCRATCH_DB.test(scratch.database)) p.push("the scratch database's name is not a shadow's");
  return p;
}
