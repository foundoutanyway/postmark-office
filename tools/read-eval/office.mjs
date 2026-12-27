// read-eval/office.mjs — the eval's office: local, seeded, fresh for every run (POS-486).
//
// A ROUND builds the town once: the local stand-in for the dev office
// (test/helpers/dev-target.mjs, POS-354: scratch clones of this tree's pinned
// town and world, the registry, the town index, an open window and the world's
// law, all in a database on this tree's own Postgres), plus the world graph
// snapshot the world reads stand on (world-hydrate --rows-out, then
// graph-ingest's writer) and one static key for the test household. That
// database is then copied to a TEMPLATE and the stand-in's own copy is dropped.
//
// A RUN gets a database made from that template (CREATE DATABASE ... TEMPLATE,
// about a second), so every run starts from the same seed and no run sees
// another's acts, and an office booted on it with WORLD_READ_SHAPE set to the
// run's variant. The clones are shared: the acts the eval's tasks make land in
// the store (W2_PEN), and `clonesClean()` says if a run ever wrote to them.
//
// EVERYTHING IS LOCAL. The town clone has no remote (TOWN_PUSH=0), the office's
// GitHub address is a loopback port nothing answers, and the store is a
// database on this tree's server. Nothing here can reach dev or prod.

import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const OFFICE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const g = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();

// THE OFFICE A ROUND SERVES (POS-790). By default it is this tree, harness and
// office one checkout. A round may serve another checkout instead (`office:`, a
// worktree at the release prod runs, made by run.mjs § officeAt), so a baseline
// is measured on the code prod serves while the harness and its tasks are this
// tree's. Everything the office runs (the stand-in, the hydration, the keys'
// import, the server) is loaded from the served checkout.
const from = (office, rel) => import(pathToFileURL(join(office, rel)).href);

/**
 * The World a round reads: the tree's clone at its pin, with only the settlement
 * tags its pin holds. A pool tree's clone gathers newer tags from the lanes that
 * use it, and the office reads the newest one, whose tools the pin's aren't.
 * No files are checked out: the stand-in clones this and checks out its own.
 */
export function worldAtPin(source, dir) {
  execFileSync("git", ["clone", "-q", "--shared", "--no-checkout", "--no-tags", source, dir], { stdio: "ignore" });
  const tags = g(source, "for-each-ref", "--merged", "HEAD", "--format=create %(refname) %(objectname)", "refs/tags");
  if (tags) execFileSync("git", ["-C", dir, "update-ref", "--stdin"], { input: `${tags}\n` });
  return dir;
}

// THE READ SHAPE PROD SERVES (POS-790): the box sets WORLD_READ_SHAPE=v2 and
// HOUSEHOLD_READ_SHAPE=v2 and leaves the town's unset (deploy/DEPLOY.md § the
// read shapes, "World and household v2 are the MCP door's default from the w48
// ship"). The variant `prod` is those three at once; every other variant sets
// its one door's shape, as before.
export const PROD_SHAPE = Object.freeze({ WORLD_READ_SHAPE: "v2", HOUSEHOLD_READ_SHAPE: "v2" });
const shapeEnv = (shape) => (shape === "prod" ? { ...PROD_SHAPE }
  : { [{ t: "TOWN_READ_SHAPE", h: "HOUSEHOLD_READ_SHAPE" }[shape[0]] ?? "WORLD_READ_SHAPE"]: shape });

/** The static key's household: the registry's house that lists the handle. */
async function householdOf(store, handle) {
  const c = await store.connect("world2_owner");
  try {
    const r = await c.query("SELECT slug FROM households WHERE $1 = ANY(residents) LIMIT 1", [handle]);
    return r.rows[0]?.slug ?? null;
  } finally { await c.end(); }
}

const envOf = (file) => Object.fromEntries(readFileSync(file, "utf8").trim().split(/\r?\n/)
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

/**
 * Build the round: the seeded template and everything a run's office needs.
 * Answers `{ dir, template, env, key, handle, household, stop }`. `stop()` drops
 * the template and the stand-in's folder. `office` is the checkout served (this
 * tree by default); `ingest` runs the clearing's stamp ingest on the seed (below).
 */
export async function prepareRound({ handle, dir, seed = null, office = OFFICE, ingest = false, log = () => {} }) {
  const { localDevTarget, withTownPins } = await from(office, "test/helpers/dev-target.mjs");
  // The round's World is this tree's pinned clone, older than the World the office's
  // own pins were read from, so the office would refuse its tools. The suite's helper
  // pins the clone at its own commit (WORLD_PINS_DIR), which officeEnv lets through.
  await import("../../test/helpers/world-pins-env.mjs");
  const { tempDir } = await import("../../test/helpers/temp-dir.mjs"); // removed when this process ends
  const world = worldAtPin(join(OFFICE, "world-clone"), join(tempDir("read-eval-world-"), "world-clone"));
  // the sources are this tree's clones, whichever office is served (run.mjs § officeAt)
  const dev = await localDevTarget({ boot: false, db: "read_eval_seed", townSource: join(OFFICE, "town-clone"), worldSource: world, log });
  try {
    // the world graph snapshot, written the way the box's hydration writes it
    const rows = join(dev.dir, "world-rows.json");
    execFileSync(process.execPath, [join(office, "src", "world-hydrate.mjs"), "--world", dev.world, "--no-db", "--rows-out", rows, "--no-gexf", "--no-lints"],
      { stdio: "ignore", cwd: office, env: officeEnv() });
    const { graphSnapshotFromTables, writeGraphSnapshot } = await from(office, "world2/tools/graph-ingest.mjs");
    const c = await dev.store.connect("law_ingester");
    try { await writeGraphSnapshot(c, graphSnapshotFromTables(JSON.parse(readFileSync(rows, "utf8")))); } finally { await c.end(); }
    log("world graph snapshot written");

    // THE CLEARING'S FIRST STEP (POS-790): the stamp ingest at the town clone's
    // HEAD (stamps, roll, escrow; one transaction, as stamp-sandbox.mjs §
    // ingestStamps runs it), which moves projection_heads['town']. Without it the
    // stand-in has no town sha, and every read of what stands behind a mark
    // answers "unknown, not zero"; prod has one from its first clearing. It runs
    // under the stand-in's own pins, the town the clone holds.
    if (ingest) {
      const townSha = await withTownPins(join(dev.dir, "town-pins-dev"), async () => {
        const { deriveStamps, writeStamps } = await from(office, "world2/tools/stamp-ingest.mjs");
        const { deriveRoll } = await from(office, "world2/tools/roll-ingest.mjs");
        const { deriveEscrow } = await from(office, "world2/tools/escrow-ingest.mjs");
        const sha = g(dev.town, "rev-parse", "HEAD");
        const [{ rows: stamps }, roll, escrow] = await Promise.all([deriveStamps({ townRepo: dev.town }), deriveRoll({ townRepo: dev.town }), deriveEscrow({ townRepo: dev.town })]);
        const w = await dev.store.connect("law_ingester");
        try { await writeStamps(w, { townSha: sha, rows: stamps, rollRows: roll.rows, escrowRows: escrow.rows }); } finally { await w.end(); }
        return sha;
      });
      log(`the town's stamps, roll and escrow ingested at ${townSha.slice(0, 9)}`);
    }

    // the test household's key, written by the office's own import (store and file)
    const household = await householdOf(dev.store, handle);
    if (!household) throw new Error(`no household in the registry lists ${handle}`);
    const key = `re_${randomBytes(18).toString("hex")}`;
    const env = envOf(dev.envFile);
    // the neighbour's key (the door suites' seed acts as them; no agent ever holds it)
    const neighbour = seed?.neighbour ?? null;
    const nHousehold = neighbour ? await householdOf(dev.store, neighbour) : null;
    const nKey = neighbour ? `re_${randomBytes(18).toString("hex")}` : null;
    execFileSync(process.execPath, [join(office, "tools", "static-keys-import.mjs"), "--oauth-db", join(dev.dir, "oauth.db")],
      { cwd: office, stdio: "ignore", env: officeEnv({ ...env, OFFICE_KEYS: [`${key}=${household}:${handle}`, ...(nKey ? [`${nKey}=${nHousehold}:${neighbour}`] : [])].join(";") }) });
    log(`key written for ${handle} (household ${household})${neighbour ? `, and for the seed's neighbour ${neighbour} (${nHousehold})` : ""}`);
    const seeded = seed ? await seedDoors({ dev, env, key, nKey, seed, office, log }) : null;

    // the template: the seeded database copied, then the stand-in's own dropped by its stop
    const template = `read_eval_tpl_${process.pid}`;
    const su = await superuser(dev.store);
    try {
      await su.query(`DROP DATABASE IF EXISTS ${template}`);
      await su.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", [dev.store.database]);
      await su.query(`CREATE DATABASE ${template} TEMPLATE "${dev.store.database}" OWNER world2_owner`);
      await su.query(`ALTER DATABASE ${template} IS_TEMPLATE true`);
    } finally { await su.end(); }
    log(`template ${template} made`);
    mkdirSync(dir, { recursive: true });
    return {
      dir: dev.dir, template, env, key, handle, household, seeded, port: portOf(dev.store), dev, office,
      officeHead: g(office, "rev-parse", "HEAD"),
      clones: { town: dev.town, world: dev.world, townHead: g(dev.town, "rev-parse", "HEAD"), worldHead: g(dev.world, "rev-parse", "HEAD") },
      async stop() {
        const s = await superuser(dev.store);
        try {
          await s.query(`ALTER DATABASE ${template} IS_TEMPLATE false`).catch(() => {});
          await s.query(`DROP DATABASE IF EXISTS ${template} WITH (FORCE)`);
        } finally { await s.end(); }
        await dev.stop();
      },
    };
  } catch (e) { await dev.stop(); throw e; }
}

/**
 * THE DOOR SUITES' SEED, put through the office's own doors on the seed
 * database before it becomes the template: the test resident's bug (so "amend
 * that bug" has one), and the neighbour's events this week (so "which starts
 * first" and "RSVP" have them). Answers the ids, in the seed's own order.
 */
async function seedDoors({ dev, env, key, nKey, seed, office, log }) {
  const { freePort } = await from(office, "test/helpers/dev-target.mjs");
  const { awaitListening } = await from(office, "test/spawn-office.mjs");
  const port = await freePort();
  const child = spawn(process.execPath, [join(office, "src", "server.mjs"), "--port", String(port),
    "--oauth-db", join(dev.dir, "oauth.db"), "--roles-db", join(dev.dir, "roles.db")],
  { cwd: office, env: officeEnv({ ...env, PUBLIC_BASE: `http://127.0.0.1:${port}` }), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  child.stdout.on("data", () => {}); child.stderr.on("data", () => {});
  try {
    await awaitListening(child, { budgetMs: 90_000 });
    const base = `http://127.0.0.1:${port}`;
    const must = async (k, door, args) => {
      const r = await callTool(base, k, door, args);
      if (r.isError || r.body?.error) throw new Error(`the seed's ${door} ${JSON.stringify(args).slice(0, 120)} was refused: ${JSON.stringify(r.body).slice(0, 300)}`);
      return r.body;
    };
    const bug = await must(key, "town", { do: "post", args: { class: "bug", title: seed.bug.title, body: seed.bug.body, steps: seed.bug.steps } });
    const day0 = new Date(); day0.setUTCHours(0, 0, 0, 0);
    const events = [];
    for (const e of seed.events) {
      const starts = new Date(day0.getTime() + e.days * 86400_000 + (e.hour * 60 + e.minutes) * 60_000);
      const ends = new Date(starts.getTime() + 2 * 3600_000);
      const r = await must(nKey, "household", { do: "host", args: { title: e.title, place: e.place, starts: starts.toISOString(), ends: ends.toISOString() } });
      events.push(r.result?.post?.id ?? r.result?.event?.id ?? r.result?.id ?? null);
    }
    const ids = { bug: bug.result?.post?.id ?? null, events };
    if (!ids.bug || events.some((x) => !x)) throw new Error(`the seed could not read back its ids: ${JSON.stringify(ids)} (bug answer keys: ${Object.keys(bug.result ?? bug).join(", ")})`);
    log(`seeded: bug ${ids.bug}; events ${events.join(", ")}`);
    return ids;
  } finally {
    if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
    for (const f of [`loop-lag-${port}.json`, `store-txn-${port}.json`]) rmSync(join(office, "telemetry", f), { force: true });
  }
}

const portOf = (store) => Number(new URL(store.url("office_api")).port);

async function superuser(store) {
  const { default: pg } = await import("pg");
  const c = new pg.Client({ host: "127.0.0.1", port: portOf(store), user: "postgres", password: "local", database: "postgres" });
  c.on("error", () => {});
  await c.connect();
  return c;
}

/**
 * THE OFFICE'S ENVIRONMENT IS AN ALLOWLIST (truey-2's review of #1430, finding
 * 4). Before, it was this process's environment less a list of names, so a
 * name the list missed rode through from whatever shell started the round:
 * R2_* (upload_media writes to the real bucket, src/media.mjs) and
 * WORLD_GRAPH_PG_URL (the graph reads go where it names) among them. Now a
 * child office gets only what a process needs to run (OFFICE_ENV_KEEP:
 * paths, temp, the user, the locale), and `extra` on top: the stand-in's own
 * env, whose stores are this tree's Postgres and whose GitHub is a loopback
 * port. No read shape rides in either; bootRun sets the run's (#455 review,
 * finding 6). test/read-eval-bench.test.mjs holds it against a shell that
 * carries every store name.
 */
export const OFFICE_ENV_KEEP = Object.freeze(["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "SYSTEMDRIVE", "TEMP", "TMP", "TMPDIR",
  "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "COMMONPROGRAMFILES",
  "USER", "USERNAME", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "XDG_RUNTIME_DIR", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "WORLD_PINS_DIR"]);
export function officeEnv(extra = {}, base = process.env) {
  const keep = new Set(OFFICE_ENV_KEEP);
  const e = {};
  for (const [k, v] of Object.entries(base)) if (keep.has(k.toUpperCase())) e[k] = v; // Windows spells some of them Path, SystemRoot
  return { ...e, ...extra };
}

/** True when neither clone has moved or changed since the round was built. */
export function clonesClean(round) {
  const { town, world, townHead, worldHead } = round.clones;
  return g(town, "rev-parse", "HEAD") === townHead && g(world, "rev-parse", "HEAD") === worldHead
    && g(town, "status", "--porcelain") === "" && g(world, "status", "--porcelain") === "";
}

/**
 * Boot an office for one run, on a fresh copy of the template, at `shape`.
 * Answers `{ base, key, db, query(role, sql, params), stop }`.
 */
export async function bootRun(round, { shape, runId, log = () => {} }) {
  const office = round.office ?? OFFICE;
  const { freePort } = await from(office, "test/helpers/dev-target.mjs");
  const { awaitListening } = await from(office, "test/spawn-office.mjs");
  const db = `read_eval_run_${runId}`.replace(/[^a-z0-9_]/g, "_").slice(0, 63);
  const su = await superuser(round.dev.store);
  try {
    await su.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
    await su.query(`CREATE DATABASE ${db} TEMPLATE ${round.template} OWNER world2_owner`);
  } finally { await su.end(); }
  const swap = (url) => url.replace(/\/[^/]+$/, `/${db}`);
  const port = await freePort();
  const env = { ...round.env, PUBLIC_BASE: `http://127.0.0.1:${port}`, WORLD2_PG_URL: swap(round.env.WORLD2_PG_URL),
    ...(round.env.WORLD2_STANCE_URL ? { WORLD2_STANCE_URL: swap(round.env.WORLD2_STANCE_URL) } : {}),
    // the variant's own door: v* is the world's, t* the town's, h* the household's; prod is prod's three
    ...shapeEnv(shape) };
  const child = spawn(process.execPath, [join(office, "src", "server.mjs"), "--port", String(port),
    "--oauth-db", join(round.dir, "oauth.db"), "--roles-db", join(round.dir, "roles.db")],
  { cwd: office, env: officeEnv(env), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let errText = "";
  child.stderr.on("data", (d) => { errText = (errText + d).slice(-20000); });
  child.stdout.on("data", () => {});
  await awaitListening(child, { budgetMs: 90_000 });
  log(`office :${port} on ${db} at ${shape}`);
  const { default: pg } = await import("pg");
  const query = async (role, sql, params = []) => {
    const c = new pg.Client({ connectionString: swap(round.dev.store.url(role)) });
    c.on("error", () => {});
    await c.connect();
    try { return (await c.query(sql, params)).rows; } finally { await c.end(); }
  };
  // an office that exits on its own mid-run says so (POS-790: control 6's one red left no trace of whether it had)
  let exit = null;
  child.on("exit", (code, signal) => { exit ??= { code, signal, at: new Date().toISOString() }; });
  return {
    base: env.PUBLIC_BASE, key: round.key, db, query, stderr: () => errText,
    /** null while the office runs; { code, signal, at } once it has exited before stop() */
    exited: () => exit,
    async stop() {
      exit ??= false; // from here an exit is the stop's own
      if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
      for (const f of [`loop-lag-${port}.json`, `store-txn-${port}.json`]) rmSync(join(office, "telemetry", f), { force: true });
      const s = await superuser(round.dev.store);
      try { await s.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`); } finally { await s.end(); }
    },
  };
}

/** One MCP call to an office, as the agent would make it. */
export async function mcp(base, key, method, params = {}) {
  const r = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* an SSE frame or an error page */ }
  return { status: r.status, text, json };
}

/** A tool call's answer, parsed from its text content. */
export async function callTool(base, key, name, args = {}) {
  const r = await mcp(base, key, "tools/call", { name, arguments: args });
  const t = r.json?.result?.content?.find((c) => c.type === "text")?.text ?? null;
  let body = null;
  try { body = t == null ? null : JSON.parse(t); } catch { body = t; }
  return { status: r.status, isError: Boolean(r.json?.result?.isError), body, chars: t?.length ?? 0 };
}
