// dev-target.mjs — a local stand-in for the dev office, for tools/dev-rehearsal.mjs's
// own test (POS-354): an embedded store with every migration, scratch clones of
// this tree's town and world, the two env files the box holds, and this tree's
// office booted on them.
//
//   const dev = await localDevTarget();
//   const report = await runRehearsal(dev.target);
//   await dev.stop();
//
// The store is seeded the way the box's was: the registry from the town's two
// printouts, then the town index from a snapshot (town-index-ingest --seed), as
// law_ingester; then the settlement printout's cutover preconditions (POS-1025):
// the settlements backfilled from the world's tags and its registry seeded. The town clone has no remote, so nothing it does can leave the
// machine; the office's GITHUB_API_URL names a loopback port the rehearsal's
// stub takes. A store that cannot start FAILS (embedded-store.mjs § NO_STORE).

import { execFileSync, spawn } from "node:child_process";
import { readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { startStore, freePort } from "./embedded-store.mjs";
import { seedRegistry } from "./office-under-test.mjs";
import { awaitListening } from "../spawn-office.mjs";
import { tempDir } from "./temp-dir.mjs";
import { standinClone } from "./clone-sparse.mjs";
import { seedLetterFields } from "../fixture.mjs"; // POS-1165

const OFFICE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const g = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, windowsHide: true }).trim();

// A port the OS says is free now: embedded-store.mjs's probe, re-exported because
// tools/sandbox.mjs and tools/read-eval/office.mjs import it from here.
export { freePort };

/**
 * A scratch clone with no remote, committing as the harness. SPARSE (POS-652): a stand-in
 * leaves out the town's older letters and the world's older STATE/log/*.meta.json, which
 * its office never writes (test/helpers/clone-sparse.mjs § standinPatterns); a full clone
 * here was ~25,000 files written on every sandbox setup or reset.
 */
/**
 * POS-1165: the door judges a letter's fields through the office's PINNED copy of the town's tools/letter-fields.mjs, and the clone is held to that
 * pin, so the stand-in's scratch town must hold the reviewed file. A town that predates it (the suite's clone) gets it as ONE harness commit, made
 * AFTER the seed tag, so the seed stays the source's own commit (the re-sign reads prod's key there). A town that ALREADY holds exactly that file (a
 * newer source, or one seeded before) has nothing to commit, so nothing is committed: no empty commit, no abort, and the seed is the source's HEAD
 * all the same. Answers true when it committed.
 */
export function carryLetterFields(town) {
  seedLetterFields(town);
  g(town, "add", "tools/letter-fields.mjs");
  if (!g(town, "status", "--porcelain", "--", "tools/letter-fields.mjs")) return false;
  g(town, "commit", "-qm", "harness: the reviewed letter-field policy the office's pins name (POS-1165)");
  return true;
}

function scratchClone(which, source, dest) {
  standinClone(which, source, dest);
  g(dest, "checkout", "-q", "-B", "main"); // the box's clones sit on main, and the settlement pins it
  g(dest, "remote", "remove", "origin");
  g(dest, "config", "user.name", "dev-rehearsal-harness");
  g(dest, "config", "user.email", "harness@postmark.invalid");
  return dest;
}

/**
 * Run `fn` with this target's own pins named as TOWN_PINS_DIR, and put the variable back as it was (set, or absent) on every path out.
 *
 * WHY (POS-686). The stand-in's children (`asFreshen` below) are handed the generated pin folder, but the seed's IN-PROCESS steps (the index's derivation, the stamp lines'
 * sync) load the town's pinned tools through src/town-tool.mjs, which reads TOWN_PINS_DIR at each call. With none set they read the office's committed pins (the town
 * commit the office ships with), a different town from this stand-in's re-signed clone, and stopped with TownPinMismatch (the refusal is right and stays: the pinned code
 * and the clone it is checked against must be one town). Naming the target's pins here makes the in-process steps check the clone they actually read, the same check the
 * children make. Nothing leaks into another round: the manifest is cached per pin ROOT and the pinned modules load by their own path, so a second target's folder is a
 * second root, and the variable is restored before any later work in this process.
 */
export async function withTownPins(pinsDir, fn) {
  const had = Object.hasOwn(process.env, "TOWN_PINS_DIR");
  const was = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pinsDir;
  try { return await fn(); }
  finally { if (had) process.env.TOWN_PINS_DIR = was; else delete process.env.TOWN_PINS_DIR; }
}

/** The world's law into the store at the world clone's HEAD (world2/tools/law-ingest.mjs, its main run). */
export async function ingestLaw(store, world) {
  const { deriveLaw, writeLaw, lossyRefusal } = await import("../../world2/tools/law-ingest.mjs");
  const { rows, lossy } = await deriveLaw({ lawRepo: world });
  const lawSha = g(world, "rev-parse", "HEAD");
  const refusal = lossyRefusal(lawSha, lossy); // the main run refuses a lossy law whole (POS-619)
  if (refusal) throw new Error(refusal);
  const c = await store.connect("law_ingester");
  try { await writeLaw(c, { lawSha, rows }); } // the main run: it sets projection_heads['world-law'], the clearing's pin
  finally { await c.end(); }
}

/**
 * Build the stand-in. `db` is the store's database name (the guard reads it from
 * the env file this writes). `envOverrides` changes lines of the dev env file,
 * so a test can hand the rehearsal a misconfigured office. `mistsAtLastKeyframe`
 * moves the world's Mists schedule so its last keyframe stands now (POS-595).
 */
export async function localDevTarget({
  db = "w2_devsandbox_rehearsal",
  townSource = join(OFFICE, "town-clone"),
  worldSource = join(OFFICE, "world-clone"),
  envOverrides = {},
  rolesOverrides = {},
  boot = true,
  // the candle's id: by default the crossing after the newest window the world's settlements name (below), and at least 240
  windowId = null,
  worldSuite = false,
  // POS-595: the world's Mists at their last keyframe from now on (below)
  mistsAtLastKeyframe = false,
  // The local sandbox (tools/sandbox.mjs, POS-560) builds its seed here and keeps it:
  // `dir` is a folder of its own (kept by stop), `store` a database it made (not stopped).
  dir: keptDir = null,
  store: givenStore = null,
  log = () => {},
} = {}) {
  const dir = keptDir ?? tempDir("dev-target-");
  const cleanups = keptDir ? [] : [() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })];
  const stop = async () => { for (const c of cleanups.reverse()) { try { await c(); } catch { /* litter */ } } };
  try {
    const store = givenStore ?? await startStore({ db });
    if (!givenStore) cleanups.push(() => store.stop());
    const town = scratchClone("town", townSource, join(dir, "town-clone"));
    // THE STAND-IN'S OWN SEED (POS-940; POS-354, Darko 2026-10-10 14:26:41Z's class fix): the re-sign
    // reads prod's public key at refs/tags/sandbox/seed (tools/dev-ledger-resign.mjs § SEED_REF). Taken
    // from the source clone, that tag was the BOX's, which moves, and CI fetches only the tags reachable
    // at the office's town pin, so a cache miss reddened every run with "the clone has no
    // refs/tags/sandbox/seed". The stand-in tags its own scratch clone instead: its HEAD, the pinned
    // town, prod-signed as the box's seed is, before the re-sign, whatever tag the source carries.
    g(town, "tag", "-f", "sandbox/seed", "HEAD");
    carryLetterFields(town); // POS-1165: AFTER the seed tag, so the seed stays the source's own commit
    const world = scratchClone("world", worldSource, join(dir, "world-clone"));
    // The world's own checker suite (test:candle) runs after a settlement publishes, as a
    // warning, never a hold; on this machine it costs ~25 minutes a settlement. The box's
    // run keeps it. Here it is replaced in the scratch world, and the stand-in says so.
    if (!worldSuite) {
      const pkgPath = join(world, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.scripts["test:candle"] = "node -e \"console.log('# the local stand-in skips the world checker suite (test/helpers/dev-target.mjs); the box runs it')\"";
      writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
      g(world, "commit", "-qam", "harness: the world checker suite skipped in the local stand-in");
    }
    // THE MISTS AT THEIR LAST KEYFRAME (POS-595). The town clock is the wall clock
    // (src/crossings.mjs), so a rehearsal cannot be run at crossing 400. The same
    // world is had by moving the schedule instead: every keyframe earlier by as
    // many crossings as the last stands ahead of now, so the wall stands at its
    // last front (and holds there) from this crossing on. The door reads the
    // skeleton at the BLESSED ref (src/world-branches.mjs § publishedSkeleton), so
    // the moved schedule is committed on main and blessed by a harness tag, the
    // newest settlement; the rehearsal's own blessings follow it on main.
    if (mistsAtLastKeyframe) {
      const path = join(world, "WORLD", "skeleton.json");
      const skeleton = JSON.parse(readFileSync(path, "utf8"));
      const schedule = skeleton.mists?.schedule ?? [];
      if (!schedule.length) throw new Error("the stand-in's world has no Mists schedule to move to its last keyframe");
      const { currentCrossing } = await import("../../src/crossings.mjs");
      const by = Math.max(0, schedule.at(-1).crossing - currentCrossing());
      // Once the wall clock has reached the last keyframe (crossing 282, 2026-10-31), there is
      // nothing to move: the schedule already stands at its last front, and an empty commit
      // would fail. The harness tag below still blesses the stand-in's newest main.
      if (by > 0) {
        skeleton.mists.schedule = schedule.map((k) => ({ ...k, crossing: k.crossing - by }));
        writeFileSync(path, JSON.stringify(skeleton, null, 2) + "\n");
        g(world, "commit", "-qam", `harness: the Mists' schedule ${by} crossings earlier, so its last keyframe stands now`);
      }
      const newest = Math.max(0, ...g(world, "tag", "-l", "settlement/S*").split("\n").map((t) => Number(t.slice(12))).filter(Number.isInteger));
      g(world, "tag", "-a", `settlement/S${newest + 1}`, "-m", `S${newest + 1} (the local stand-in's harness): the Mists at their last keyframe`);
      log(`world: the Mists' last keyframe (crossing ${schedule.at(-1).crossing}) stands from crossing ${schedule.at(-1).crossing - by}, blessed as S${newest + 1}`);
    }
    log(`clones: town ${g(town, "rev-parse", "--short", "HEAD")}, world ${g(world, "rev-parse", "--short", "HEAD")}`);

    // THE STAMP KEY. The dev box keeps its own (/srv/postmark-office-dev/stamp-key.pem),
    // and postmark-dev-freshen moves the clone onto it every night with
    // tools/dev-ledger-resign.mjs; here a throwaway key, a stand-in "prod" key
    // the tool must refuse, and the same tool. Real residents' outboxes are then
    // set aside so only the rehearsal's letters cross.
    const { generateKeyPairSync } = await import("node:crypto");
    const pemOf = () => generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" });
    const keyPem = pemOf();
    const stampKey = join(dir, "stamp-key.pem");
    writeFileSync(stampKey, keyPem);
    const prodKey = join(dir, "prod-stamp-key.pem");
    writeFileSync(prodKey, pemOf());
    // DEV PINS ITS OWN RE-SIGNED TOWN (POS-994; Wright, 2026-11-16), as the box's freshen does
    // (deploy/postmark-dev-freshen.sh): its own commands, each its own process, in its order:
    // pin the seed (the engine the re-sign loads), re-sign, pin the re-signed town, into a
    // folder outside the clone that the dev office and the rehearsal name (the dev units'
    // TOWN_PINS_DIR). Each is a CHILD, as on the box: a process that has read a pin folder
    // keeps that manifest (the dev office restarts after a re-pin), so this harness reads
    // none of it itself before the rehearsal does.
    const pinsDir = join(dir, "town-pins-dev");
    const asFreshen = (rel, args) => execFileSync(process.execPath, [join(OFFICE, rel), ...args], {
      encoding: "utf8", env: { ...process.env, TOWN_PINS_DIR: pinsDir }, stdio: ["ignore", "pipe", "pipe"],
    });
    const pin = () => asFreshen("tools/town-pins.mjs", ["--write", "--town", town, "--ref", "HEAD", "--out", pinsDir]);
    pin();
    try { asFreshen("tools/dev-ledger-resign.mjs", ["--town", town, "--key", stampKey, "--not-key", prodKey]); }
    catch (e) { throw new Error(`the stand-in's re-sign: ${String(e.stderr ?? e.stdout ?? e.message).trim().split("\n").slice(-2).join(" | ")}`); }
    pin();
    log(`pins: dev's own, from the re-signed town, at ${pinsDir}`);
    const wp = join(town, "WHITE_PAGES");
    for (const room of readdirSync(wp, { withFileTypes: true })) {
      const ob = join(wp, room.name, "outbox");
      if (!room.isDirectory() || !existsSync(ob)) continue;
      for (const f of readdirSync(ob)) if (f !== ".gitkeep") rmSync(join(ob, f), { recursive: true, force: true });
    }
    g(town, "add", "-A");
    g(town, "commit", "-q", "-m", "harness: real outboxes set aside");

    // the registry, from the town's two printouts (019 needs since/declared_by; a printout may omit them)
    const read = (rel) => (existsSync(join(town, rel)) ? JSON.parse(readFileSync(join(town, rel), "utf8")) : null);
    const doc = read("tools/households.json") ?? { schema_version: 1, households: {} };
    const houses = {};
    for (const [slug, rec] of Object.entries(doc.households ?? {}))
      houses[slug] = { since: "2026-01-01", declared_by: (rec?.residents ?? [])[0] ?? slug, ...rec };
    await seedRegistry(store, { ...doc, households: houses }, read("tools/github-ids.json") ?? {});

    // the town index, derived from the clone (the one derivation the ingest writes
    // from, src/town-index.mjs) and written into the store with its head at the
    // clone's HEAD, so the rehearsal's ingests are deltas (the suites' seam,
    // test/helpers/index-to-store.mjs; the git-walking seed costs as much again
    // for the same rows)
    const t0 = Date.now();
    const { deriveTownIndex, TOWN_TABLES } = await import("../../src/town-index.mjs");
    const { tables } = await withTownPins(pinsDir, () => deriveTownIndex(town, { log: { log() {}, warn() {}, error() {} } }));
    const rows = Object.fromEntries(Object.entries(TOWN_TABLES).map(([name, { cols }]) =>
      [name, (tables[name] ?? []).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])))]));
    const { seedTownIndex } = await import("./index-to-store.mjs");
    const { HEAD_KEY } = await import("../../world2/tools/town-index-ingest.mjs");
    const { writeMintInputs } = await import("../../src/mint-inputs.mjs");
    const w = await store.connect("law_ingester");
    try {
      await w.query("BEGIN");
      await seedTownIndex(w, rows);
      // and the mint's inputs, town_rooms and town_mail_lines, as the box's seed writes them in the index's
      // own transaction (town-index-ingest.mjs § seed → mintInputs, DEPLOY.md § The dev rehearsal, step 7):
      // the preflight's stamp-mint-parity reads them (POS-940), and an empty pair is a seed the box never has
      await writeMintInputs(w, town);
      await w.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ($1, $2, now()) ON CONFLICT (repo) DO UPDATE SET sha = EXCLUDED.sha, ingested_at = now()", [HEAD_KEY, g(town, "rev-parse", "HEAD")]);
      await w.query("COMMIT");
    } finally { await w.end(); }
    log(`store: registry seeded; the town index derived and written in ${Math.round((Date.now() - t0) / 1000)} s`);

    // THE STORE'S STAMP CHAIN, in the box's switch order (066/067, one ingest, one
    // stamp-lines --sync, then STAMP_LINES=store; deploy/DEPLOY.md § The dev
    // rehearsal): recorded from the clone AFTER the re-sign, so it carries dev's signatures.
    const { syncStampLinesVia } = await import("../../src/stamp-lines.mjs");
    const pen = await store.connect("office_api");
    try {
      await pen.query("BEGIN");
      const synced = await withTownPins(pinsDir, () => syncStampLinesVia(pen, town));
      await pen.query("COMMIT");
      log(`store: stamp_lines holds the clone's ${synced.inserted} ledger lines`);
    } catch (e) { await pen.query("ROLLBACK").catch(() => {}); throw e; }
    finally { await pen.end(); }

    // THE WINDOWS THE WORLD'S SETTLEMENTS NAME, CLOSED, AS THE DEV STORE HOLDS THEM (POS-1401). From S187 on, each crossing's
    // published commit carries a `Window: <id>` trailer (settlement-auto.sh § name_window), and the settlements-backfill below
    // writes a row only when that window is in the store, `closed`, and cleared no later than the crossing published
    // (world2/tools/settlements-backfill.mjs § heldWindow; POS-940): otherwise the row is HELD and the backfill exits 1. The box's
    // store holds every one of them, closed by its own clearing; this stand-in's store is new, so it is given exactly the windows
    // the backfill will ask about, read by the backfill's own readers (the same tags, trailers and publish instants), each
    // closed and cleared at the instant its crossing published. They tile as the store's trigger requires (005/011: a window
    // opens where the one before it closed; twelve hours before its close where the one before is not here). Nothing is
    // relaxed: the backfill's guard still judges every row, and a window it names that is not here is still HELD.
    const { readTagLines, settlementRowsFrom, readWindowTrailers } = await import("../../world2/tools/settlements-backfill.mjs");
    const settled = settlementRowsFrom(readTagLines(world));
    const named = readWindowTrailers(world, settled.map((s) => s.tag_sha));
    const history = [...new Map(settled.filter((s) => named.get(s.tag_sha) != null)
      .map((s) => [named.get(s.tag_sha), s.published_at])).entries()].sort((a, b) => a[0] - b[0]);
    // THE CANDLE: one open window, as the dev store always holds one (the clearing
    // opens the next in the same transaction). The id is a crossing number past the
    // world's newest settlement, so a blessed rehearsal settlement names a real window,
    // and past every window the settlements name (until POS-1401 it was 240, past the
    // world's newest settlement at S173's pins).
    const candle = windowId ?? Math.max(240, ...history.map(([id]) => id + 1));
    if (history.some(([id]) => id >= candle))
      throw new Error(`the stand-in's candle (window ${candle}) is not past the windows the world's settlements name (newest ${history.at(-1)[0]})`);
    const o = await store.connect("world2_owner");
    try {
      const closes = new Map();
      for (const [id, at] of history) {
        const opens = closes.get(id - 1) ?? new Date(at.getTime() - 12 * 3600_000);
        await o.query("INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $3, 'closed', $3)", [id, opens, at]);
        closes.set(id, at);
      }
      const newest = history.length ? history.at(-1) : null;
      if (newest && newest[0] === candle - 1)
        await o.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, date_trunc('second', now()) + interval '11 hours', 'open')", [candle, newest[1]]);
      else
        await o.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, date_trunc('second', now()) - interval '1 hour', date_trunc('second', now()) + interval '11 hours', 'open')", [candle]);
      log(`store: ${history.length} closed window(s) the settlements name${history.length ? ` (${history[0][0]}…${history.at(-1)[0]})` : ""}, and the candle, window ${candle}`);
    } finally { await o.end(); }
    // THE LAW the candle computes against (the dev store holds a world-law head; a
    // clearing refuses without one), ingested from the world clone as law_ingester.
    await ingestLaw(store, world);

    // THE PRINTOUT'S CUTOVER PRECONDITIONS (POS-1025, deploy/DEPLOY.md § 095), as the dev box holds them.
    // The settlements table current with the world's tags (the keeping tick's settlements-backfill), so the
    // clearing numbers its seal past every real settlement/S<n> the world carries; and the sweep's registry
    // copied into the store once (publications-seed), so the first printout renders the registry the world
    // already carries rather than an empty one. The first printout's base is the rehearsal's own cutover step.
    const noPg = { ...process.env };
    for (const k of Object.keys(noPg)) if (/^(PG[A-Z]*|WORLD2_[A-Z_]*URL)$/.test(k)) delete noPg[k];
    execFileSync(process.execPath, [join(OFFICE, "world2", "tools", "settlements-backfill.mjs"), "--world-repo", world, "--apply", "--prod", "--quiet", "--pg-url", store.url("office_api")],
      { cwd: OFFICE, env: noPg, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const { seedRowsOf, seedPublications, REGISTRY_REL } = await import("../../world2/tools/publications-seed.mjs");
    const worldMain = g(world, "rev-parse", "HEAD");
    const onMain = new Set(g(world, "ls-tree", "-r", "--name-only", worldMain, "--", "WORLD/marks").split("\n").filter(Boolean));
    const seedRows = seedRowsOf(g(world, "show", `${worldMain}:${REGISTRY_REL}`), (p) => onMain.has(p));
    const so = await store.connect("world2_owner");
    try {
      await so.query("BEGIN");
      const seeded = await seedPublications((text, args) => so.query(text, args), seedRows);
      if (seeded.status !== "seeded") throw new Error(`the stand-in's publications seed: ${seeded.status} ${seeded.why ?? ""}`);
      await so.query("COMMIT");
    } catch (e) { await so.query("ROLLBACK").catch(() => {}); throw e; }
    finally { await so.end(); }
    log(`store: settlements current with the world's tags; the registry seeded (${seedRows.length} rows)`);

    const officePort = await freePort();
    const ghPort = await freePort();
    const env = {
      TOWN_CLONE: town, TOWN_PUSH: "0", TOWN_TZ: "America/New_York",
      BOT_NAME: "Postmark Pen", BOT_EMAIL: "harness@postmark.invalid",
      PUBLIC_BASE: `http://127.0.0.1:${officePort}`,
      POSTMARK_PEN_TOKEN: "pen-harness-token", POSTMARK_TOWN_REPO: "postmark-town/postmark", POSTMARK_TOWN_BRANCH: "main",
      GITHUB_API_URL: `http://127.0.0.1:${ghPort}`,
      WORLD_CLONE: world,
      WORLD_EMISSIONS: "1", WORLD_PRESENCE: "1", WORLD_APEX: "1", WORLD_MOVEMENT_V2: "1", LEDGER_FREEZE: "1",
      WORLD_SINGLE_LOG: "1", TOWN_SINGLE_LOG: "1",
      WORLD2_PG: "1", WORLD2_CANDLE: "1",
      WORLD2_PG_URL: store.url("office_api"), WORLD2_STANCE_URL: store.url("stance_reader"),
      W2_PEN: "stance,hold,say,walk,frame,mark", W2_GUARDS: "1", WORLD_POSITIONS: "1",
      OFFICE_READ_WORKERS: "0", STAMP_KEY: stampKey, STAMP_LINES: "store",
      TOWN_PINS_DIR: pinsDir, // the dev units' line (deploy/postmark-office-dev.service-dropin-town-pins.conf)
      STATE_LOG_SOURCE: "store", OFFICE_PAPERWORK_STORE: "1",
      // The lock this suite file runs on (POS-1468: the shard gives each file its own), carried into the env file so the
      // rehearsal's locked jobs (tools/dev-rehearsal.mjs § locked reads the env file's TOWN_LOCK, else <officeRoot>/town.lock),
      // the drain's "something holds the lock" probe and the dev office all take ONE lock. Unset (a run outside the shard),
      // it is dropped below and all three fall back to the checkout's town.lock together, as before.
      TOWN_LOCK: process.env.TOWN_LOCK,
      ...envOverrides,
    };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
    const envFile = join(dir, "postmark-office-dev.env");
    writeFileSync(envFile, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
    const roles = { WORLD2_INGEST_URL: store.url("law_ingester"), WORLD2_CLEARING_URL: store.url("clearing_job"), ...rolesOverrides };
    for (const [k, v] of Object.entries(roles)) if (v === undefined) delete roles[k];
    const rolesFile = join(dir, "postmark-dev-rehearsal.env");
    writeFileSync(rolesFile, Object.entries(roles).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");

    let office = null;
    if (boot) {
      const childEnv = { ...process.env };
      for (const k of Object.keys(childEnv)) if (/^(PG[A-Z]*|WORLD2_[A-Z_]*URL|OFFICE_KEYS)$/.test(k)) delete childEnv[k];
      const child = spawn(process.execPath, [join(OFFICE, "src", "server.mjs"), "--port", String(officePort),
        "--oauth-db", join(dir, "oauth.db"), "--roles-db", join(dir, "roles.db")],
      { cwd: OFFICE, env: { ...childEnv, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      // the office writes its instruments under the tree's telemetry/ by port (src/loop-lag.mjs, store-txn-watch.mjs);
      // registered before the kill, so (cleanups run in reverse) they go after the office has stopped writing them
      for (const f of [`loop-lag-${officePort}.json`, `store-txn-${officePort}.json`]) cleanups.push(() => rmSync(join(OFFICE, "telemetry", f), { force: true }));
      cleanups.push(async () => { if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; } });
      let errText = "";
      child.stderr.on("data", (d) => { errText = (errText + d).slice(-20000); });
      await awaitListening(child, { budgetMs: 60_000 });
      office = { child, stderr: () => errText };
      log(`office: listening on :${officePort}`);
    }
    return { dir, store, town, world, envFile, rolesFile, prodKey, pinsDir, officeBase: `http://127.0.0.1:${officePort}`, ghPort, office, stop };
  } catch (e) { await stop(); throw e; }
}
