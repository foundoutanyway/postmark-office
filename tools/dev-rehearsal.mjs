#!/usr/bin/env node
// dev-rehearsal.mjs — one crossing, end to end, through the dev office's doors,
// every step asserted against the dev office's STORE (POS-354).
//
// ── WHY ─────────────────────────────────────────────────────────────────────
//
// Darko, 2026-10-04: "we have an entire dev environment. I don't think we're
// really using it to its full potential when we're shipping things." The 10-03
// failures (a household minting as two, file-only binds blocking the clearing,
// the by-hand settlement dead since the cutover) were each found by a resident
// or a meep, never by a test. This script rehearses a crossing on dev before
// every tag, so the next one is found here.
//
// ── WHAT IT RUNS ────────────────────────────────────────────────────────────
//
//   node tools/dev-rehearsal.mjs [--env-file /etc/postmark-office-dev.env]
//                                [--roles-file /etc/postmark-dev-rehearsal.env]
//                                [--office http://127.0.0.1:4381] [--user meepo]
//                                [--only <step,…>] [--keep] [--json] [--report <file>]
//
// On the box, from the dev office's own tree, so the tools it runs are the ones
// the dev office was carried with:
//
//   cd /srv/postmark-office-dev && sudo node tools/dev-rehearsal.mjs --user meepo
//
// Root reads the two files (both 0600) and the process then becomes meepo
// before anything runs: root-owned files in the dev clones stop the nightly
// freshen. The roles file holds the two pens the crossing's jobs write with,
// both naming the dev office's database (the guard refuses anything else):
//
//   WORLD2_INGEST_URL=postgres://law_ingester:…@localhost:5432/<the dev db>
//   WORLD2_CLEARING_URL=postgres://clearing_job:…@localhost:5432/<the dev db>
//
// THE STEPS, in the crossing's order (`plan()` below is the list):
//
//   guard       the target is the dev office's store and is not world2_dev
//   preflight   the office answers; the store holds every table this tree's
//               migrations create; the office's flags read the store as prod's
//               do (STAMP_LINES=store included); its pens sign with dev's own
//               key, never prod's, and the town clone is on it; the store's
//               stamp chain agrees with the clone; stamp-mint-parity is green
//               (the mint's gate before the store, POS-940); nothing it can reach pushes
//               (TOWN_PUSH=0, GitHub stubbed); and the rehearsal's ground is
//               found, inside the Mists at every keyframe, on free ground
//               (POS-595; it never stands on fixed coordinates)
//   sign-in     the one seam that is not a door: a household key minted for a
//               synthetic GitHub account, through the office's own key desk
//               function, into the store's paperwork (on prod it is GitHub's
//               OAuth dance, which a script cannot do)
//   join        POST /households declares the rehearsal's house, and (POS-896) a
//               second house, signed in the same way, whose first parcel the
//               by-hand road takes
//   resident   POST /household add-resident: a house adding its own is bound at
//               admission (POS-297); where the door opens a join PR instead (a
//               frozen gangway), the PR lands on this script's stub GitHub, its
//               merge on the dev town clone, and the keeping tick's settle-pass binds it
//   letters     POST /letters both ways; they wait in the store's town log
//   crossing    the box's crossing on the dev town clone, job for job
//               (CROSSING: postmark-ferry.service, then the keep tick's locked
//               section), never pushed; then the town-index ingest. The house
//               must mint as ONE.
//   claim       a parcel through POST /world/marks, put forward (stamps: 0)
//   clearing    the candle closes the window as clearing_job, while the
//               scheduled settlement waits for it (the box fires both at once)
//   settle      settlement-auto.sh from the store, into a bare copy of the world
//   bless       an annotated settlement tag on the copy, then settlements-backfill
//   recovery    the clearing re-run refuses and moves nothing; the second house's
//               first claim settled BY HAND; a claim the clearing cannot file (the 10-04
//               instance, planted) refuses alone while its window locks and crosses
//   sandbox     CI's `stamp sandbox` check is GREEN on the sha carried to dev
//
// Every step's checks read the store: the store is the record (RULED 10-04), and
// the 10-03 failures were each a file that disagreed with it. The mint's chain is
// the store's with STAMP_LINES=store (POS-341), and the crossing still compares
// the store's balances against the town's ledger and counts the ledger's welcomes.
// A FINDING is a defect measured and named on every run that does not gate (a
// ruling or another lane's fix is owed).
//
// ── WHAT IT NEVER DOES ──────────────────────────────────────────────────────
//
//   · connect to world2_dev (PROD's store; the name lies, POS-243), or to any
//     database but the one the dev office's env file names. The first line of
//     output says which database it will write and why;
//   · push or open anything on GitHub: TOWN_PUSH=0 is required of the dev
//     office, the pen's GitHub calls go to this script's stub (GITHUB_API_URL
//     in the dev env names it), and the settlement crosses into a bare copy of
//     the world in the scratch directory;
//   · touch prod's tree, clones, env or units.
//
// What it leaves on dev: the rehearsal's households, letters and claims in the
// dev store (named rh-<run>-…), local commits on the dev town clone (the nightly
// freshen resets it to sandbox/seed), and one cleared window. Dev is the
// sandbox; that is its job.
//
// Exit 0 green · 1 red (the step and the check that failed are named) · 2 the
// rehearsal could not start (a refusal before any write, named).
//
// Node 22+. Prints no secrets: credentials are read into memory, handed to the
// children that need them, and never printed.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { importTownTool, townToolArgv } from "../src/town-tool.mjs"; // POS-994: the town's modules are the office's pinned copies
import { MODULES as PINNED_MODULES } from "./town-pins.mjs";
const PINNED_TOWN = new Set(PINNED_MODULES.map((m) => `tools/${m}`));

import { prodKeyRefusal, publicOf } from "./dev-ledger-resign.mjs";
import { SOCKET as SEAL_SOCKET } from "./town-seal-sandbox.mjs";
import { owedOnly } from "./stamp-verify-owed.mjs"; // POS-1320: the pure classifier, on the snapshot verify's words

const HERE = dirname(fileURLToPath(import.meta.url));
export const OFFICE = resolve(HERE, "..");
const importFrom = (path) => import(pathToFileURL(path).href);

/** PROD's store. The name is historical; every lane must refuse it (AGENTS.md, POS-243). */
export const PROD_DB = "world2_dev";
export const DEFAULT_ENV_FILE = "/etc/postmark-office-dev.env";
export const DEFAULT_ROLES_FILE = "/etc/postmark-dev-rehearsal.env";
export const DEFAULT_OFFICE = "http://127.0.0.1:4381";
/** PROD's signing key, where every office pen defaults to (src/ledger-pen.mjs). Dev's must not be it. */
export const PROD_STAMP_KEY = "/srv/postmark-office/stamp-key.pem";
/** PROD's PUBLIC key (its town clone's tools/stamp-pubkey.pem): what dev's key is compared with, so prod's private key is never read. */
export const PROD_PUBKEY = "/srv/postmark-office/town-clone/tools/stamp-pubkey.pem";

// ── the env files ────────────────────────────────────────────────────────────

/** KEY=value lines (systemd EnvironmentFile shape), quotes stripped. Never printed. */
export function parseEnvFile(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const i = line.indexOf("=");
    if (i < 1) continue;
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}

/** The database a postgres URL names, or null. */
export function databaseOf(url) {
  try { return decodeURIComponent(new URL(url).pathname.replace(/^\//, "")) || null; } catch { return null; }
}

/** The role a postgres URL connects as, or null. */
export const roleOf = (url) => { try { return decodeURIComponent(new URL(url).username) || null; } catch { return null; } };

// ── THE GUARD ────────────────────────────────────────────────────────────────
//
// The rehearsal writes a store. The only store it may write is the one the dev
// office itself is configured with, and that store must not be PROD's. Both
// are decided from the dev office's own env file before anything connects; the
// connection then asks Postgres which database it reached (a second instrument:
// a URL can name one database and a pooler route to another).

/**
 * Judge the URLs the rehearsal will connect with against the dev office's
 * configured store. Answers `{ ok, db, line, problems }`; `line` is the first
 * line of output either way.
 */
export function storeGuard({ configuredUrl, urls, source }) {
  const problems = [];
  const db = configuredUrl ? databaseOf(configuredUrl) : null;
  if (!configuredUrl) problems.push(`${source} names no WORLD2_PG_URL: the dev office has no store configured, so there is nothing to rehearse against`);
  else if (!db) problems.push(`${source}'s WORLD2_PG_URL names no database`);
  if (db === PROD_DB) problems.push(`${source} names ${PROD_DB}, which is PROD's store: the dev office is pointed at prod, and that is Wright's to hear at once`);
  for (const [name, url] of Object.entries(urls)) {
    if (!url) { problems.push(`no URL for ${name}`); continue; }
    const d = databaseOf(url);
    if (d === PROD_DB) problems.push(`${name} names ${PROD_DB}, PROD's store`);
    else if (db && d !== db) problems.push(`${name} names the database ${d ?? "(none)"}, not the dev office's ${db}`);
  }
  const ok = problems.length === 0;
  const line = ok
    ? `dev-rehearsal: target store ${db} (the dev office's, from ${source}); not ${PROD_DB}`
    : `dev-rehearsal: REFUSED, the target store is not the dev office's own: ${problems[0]}`;
  return { ok, db, line, problems };
}

// ── small helpers ────────────────────────────────────────────────────────────

const git = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, windowsHide: true }).trim();
const gitQuiet = (repo, ...args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, windowsHide: true });
const tail = (s, n = 4) => String(s ?? "").trim().split("\n").filter(Boolean).slice(-n).join(" | ");
/** A throw, named: its message and the frame it came from (a stack's tail is the caller's frames, not the cause). */
const thrown = (e) => String(e?.stack ?? e).split("\n").filter(Boolean).slice(0, 2).map((l) => l.trim()).join(" ");

/** One door call. Answers `{ status, body }`; a refusal is an answer, not a throw. */
async function door(target, method, path, { key = null, body = undefined } = {}) {
  const res = await fetch(new URL(path.replace(/^\//, ""), target.office.replace(/\/?$/, "/")), {
    method,
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = { text: text.slice(0, 400) }; }
  return { status: res.status, body: parsed };
}

/** A door's answer, named for a problem line. */
const said = (r) => `${r.status} ${r.body?.defect ?? r.body?.error?.defect ?? ""}${r.body?.hint ? ` (${String(r.body.hint).slice(0, 160)})` : ""}`.trim();

// ── the GitHub stub ──────────────────────────────────────────────────────────
//
// The pen's join road (request_residency) opens a PR on the town repo through
// the GitHub API, and the keeping tick's settle-pass lists merged PRs from it.
// On dev both would reach the REAL town repo: the dev env carries the pen's
// token. So the dev office's GITHUB_API_URL names this stub, which answers the
// calls those two roads make, records the PR's file set, and reports it merged
// once the script lands it on the dev town clone. With no rehearsal running the
// stub is down and those roads fail closed (connection refused), which is the
// right answer for dev.

export function githubStub({ owner, repo, branch = "main", townClone }) {
  const prs = [];
  const trees = new Map();   // sha -> { base_tree, tree: [{ path, content }] }
  const commits = new Map(); // sha -> { tree, parents, message }
  const refs = new Map();    // "heads/x" -> sha
  let seq = 0;
  const sha = (tag) => (tag + "0".repeat(40)).slice(0, 2) + (++seq).toString(16).padStart(38, "0");
  const base = `/repos/${owner}/${repo}`;
  const readBody = (req) => new Promise((ok) => { let s = ""; req.on("data", (d) => { s += d; }); req.on("end", () => ok(s ? JSON.parse(s) : {})); });

  const server = createServer(async (req, res) => {
    res.setHeader("connection", "close");
    const url = new URL(req.url, "http://stub");
    const p = url.pathname;
    const json = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    try {
      if (!p.startsWith(base)) return json(404, { message: "the rehearsal's stub answers only the town repo" });
      const rest = p.slice(base.length);
      if (req.method === "GET" && rest === `/git/ref/heads/${branch}`) return json(200, { object: { sha: git(townClone, "rev-parse", "HEAD") } });
      if (req.method === "GET" && rest.startsWith("/git/commits/")) {
        const c = commits.get(rest.slice(13));
        return json(200, { sha: rest.slice(13), tree: { sha: c?.tree ?? git(townClone, "rev-parse", `${rest.slice(13)}^{tree}`) } });
      }
      if (req.method === "POST" && rest === "/git/trees") { const b = await readBody(req); const s = sha("t"); trees.set(s, b); return json(201, { sha: s }); }
      if (req.method === "POST" && rest === "/git/commits") { const b = await readBody(req); const s = sha("c"); commits.set(s, b); return json(201, { sha: s }); }
      if (req.method === "POST" && rest === "/git/refs") { const b = await readBody(req); refs.set(b.ref.replace(/^refs\//, ""), b.sha); return json(201, { ref: b.ref, object: { sha: b.sha } }); }
      if (req.method === "POST" && rest === "/pulls") {
        const b = await readBody(req);
        const number = 900000 + prs.length + 1;
        const head = b.head.includes(":") ? b.head.split(":").pop() : b.head;
        prs.push({ number, title: b.title, body: b.body, head: { ref: head, sha: refs.get(`heads/${head}`) ?? null, label: `${owner}:${head}` },
          base: { ref: b.base ?? branch }, state: "open", merged_at: null, html_url: `https://stub.invalid/pull/${number}`, user: { login: "postmark-pen" } });
        return json(201, prs.at(-1));
      }
      if (req.method === "GET" && rest === "/pulls") {
        const state = url.searchParams.get("state") ?? "open";
        const head = url.searchParams.get("head");
        let list = prs.filter((x) => state === "all" || x.state === state);
        if (head) list = list.filter((x) => x.head.label === head || x.head.ref === head.split(":").pop());
        return json(200, url.searchParams.get("page") && url.searchParams.get("page") !== "1" ? [] : list);
      }
      if (req.method === "GET" && /^\/pulls\/\d+$/.test(rest)) {
        const pr = prs.find((x) => x.number === Number(rest.slice(7)));
        return pr ? json(200, pr) : json(404, {});
      }
      if (req.method === "GET" && rest.startsWith("/contents/")) {
        const rel = decodeURIComponent(rest.slice(10));
        const r = gitQuiet(townClone, "show", `HEAD:${rel}`);
        return r.status === 0 ? json(200, { path: rel, encoding: "base64", content: Buffer.from(r.stdout, "utf8").toString("base64") }) : json(404, { message: "Not Found" });
      }
      return json(404, { message: `the rehearsal's stub does not answer ${req.method} ${rest}` });
    } catch (e) { return json(500, { message: String(e?.message ?? e) }); }
  });

  return {
    server, prs,
    /** The file set a PR's head commit carries (the tree entries the pen posted). */
    filesOf(pr) {
      const c = commits.get(pr.head.sha);
      const t = c ? trees.get(c.tree) : null;
      return (t?.tree ?? []).filter((e) => typeof e.content === "string").map((e) => ({ path: e.path, content: e.content }));
    },
    /** Mark a PR merged now (its files already landed on the town clone). */
    merged(pr) { pr.state = "closed"; pr.merged_at = new Date().toISOString(); pr.merge_commit_sha = git(townClone, "rev-parse", "HEAD"); },
    listen(port) { return new Promise((ok, no) => { server.once("error", no); server.listen(port, "127.0.0.1", () => ok(server.address().port)); }); },
    close() { return new Promise((ok) => server.close(() => ok())); },
  };
}

// ── the target ───────────────────────────────────────────────────────────────

/**
 * The rehearsal's target from the dev office's env file and the roles file.
 * Reads files only; connects to nothing. `office` is the dev office's base URL.
 */
export function targetFromFiles({ envFile = DEFAULT_ENV_FILE, rolesFile = DEFAULT_ROLES_FILE, office = DEFAULT_OFFICE, officeRoot = OFFICE, prodPubKey = PROD_PUBKEY, pinsDir = join(officeRoot, "town-pins-dev") } = {}) {
  const env = parseEnvFile(readFileSync(envFile, "utf8"));
  const roles = existsSync(rolesFile) ? parseEnvFile(readFileSync(rolesFile, "utf8")) : {};
  return {
    source: envFile,
    rolesSource: existsSync(rolesFile) ? rolesFile : null,
    office,
    officeRoot,
    env,
    urls: {
      office_api: env.WORLD2_PG_URL ?? null,
      law_ingester: roles.WORLD2_INGEST_URL ?? null,
      clearing_job: roles.WORLD2_CLEARING_URL ?? null,
    },
    townClone: env.TOWN_CLONE ?? null,
    worldClone: env.WORLD_CLONE ?? null,
    // the key the office's own pens sign with (src/ledger-pen.mjs § DRAIN_KEY_PATH, the same default)
    stampKey: env.STAMP_KEY ?? PROD_STAMP_KEY,
    // prod's public key, read only to prove dev's is not it (a missing one is red, never a skip)
    prodPubKey,
    // POS-994 (Wright, 2026-11-16): dev runs its OWN pinned town, the pins the freshen writes after
    // its re-sign (deploy/postmark-dev-freshen.sh, <dev tree>/town-pins-dev), as the dev units name them
    pinsDir,
  };
}

/** The env a child job runs with: the dev office's own, the store's pens named, nothing that pushes. */
function childEnv(t, extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(PG[A-Z]*|WORLD2_[A-Z_]*URL|TOWN_CLONE|WORLD_CLONE|TOWN_PUSH|GITHUB_API_URL)$/.test(k)) delete env[k];
  return { ...env, ...t.env, TOWN_PUSH: "0", TOWN_PINS_DIR: t.pinsDir, ...extra };
}

/** PG* for a child that reads them (the town-index ingest, the stamp ingest). */
function pgEnv(url) {
  const u = new URL(url);
  return { PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)) };
}

// ── the store ────────────────────────────────────────────────────────────────

/** The store's pens for a target, one connection per role (also the local sandbox's, tools/sandbox.mjs). */
export async function storeClients(t) {
  const { default: pg } = await import("pg");
  const clients = new Map();
  const client = async (role) => {
    if (!clients.has(role)) {
      const url = t.urls[role];
      if (!url) throw new Error(`no URL for the ${role} pen`);
      const c = new pg.Client({ connectionString: url, application_name: "dev-rehearsal" });
      await c.connect();
      clients.set(role, c);
    }
    return clients.get(role);
  };
  return {
    client,
    q: async (role, text, params = []) => (await (await client(role)).query(text, params)).rows,
    end: async () => { for (const c of clients.values()) await c.end().catch(() => {}); clients.clear(); },
    pg,
  };
}

/** Every table this tree's migrations create (CREATE TABLE / VIEW names). */
export function treeTables(officeRoot = OFFICE) {
  const dir = join(officeRoot, "world2", "schema");
  const names = new Set();
  for (const f of readdirSync(dir).filter((n) => /^\d+.*\.sql$/.test(n) && !n.startsWith("003_")).sort()) {
    const sql = readFileSync(join(dir, f), "utf8").replace(/--[^\n]*/g, "");
    for (const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi)) names.add(m[1].toLowerCase());
    for (const m of sql.matchAll(/DROP\s+(?:TABLE|VIEW)\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi)) names.delete(m[1].toLowerCase());
  }
  return names;
}

// ── the crossing, as the box runs it ─────────────────────────────────────────
//
// A REHEARSAL MUST RUN THE PATH THE BOX RUNS. The first version of this step
// (10-07) ran the town's own mint and ballot pass; by 10-09 the box's ferry had
// moved to the store's mint behind STAMP_LINES (POS-341) and the office's
// ballot pass (POS-349), so it rehearsed a chain prod no longer runs. This list
// is postmark-ferry.service's ExecStart, job for job, then the keep tick's mint
// block (deploy/office-keep.sh), with dev's clone, dev's key and nothing pushed.
// test/dev-rehearsal.test.mjs reads both box files and holds this list to them,
// so a job added to the box's crossing reds the rehearsal's own test until it is
// added here.
//
// Each job: `name`; `box`, the path the box's file names (office-relative, or
// `town:` for the town clone's); `when` ("store" or "git": one side of the
// STAMP_LINES switch); `phase` ("ferry" or "keep"); `run(ctx)`; `commit`, the
// message the box commits what the job wrote with; `nonFatal`, where the box
// carries on past a refusal (`|| echo`); `onlyIf(ctx)`, where the box's own
// `if` decides whether it runs.
//
// A FAILED INGEST SKIPS THE STORE MINT (POS-341, Darko 2026-10-20 15:38). On
// the box, a crossing whose town-index ingest failed skips stamp-mint-run, and
// its two verifies read "mints owed" as not red (the pure classifier of
// tools/stamp-verify-owed.mjs, on the sandbox's answer since POS-1320): the keep
// tick pays them. Here the ingest's refusal sets ctx.mintSkipped, and the same
// three jobs follow it.
//
// THE VERIFIES READ A SNAPSHOT (POS-1320). On the box the crossing cuts the
// verifier's input from one commit under the lock (tools/ferry-snapshot.mjs),
// lays the plan's ledger over it, and runs the pinned verifier on it in the
// keyless sandbox (town-tool-sandbox.mjs verify-snapshot), off the lock. Here
// the same snapshot is cut in the scratch directory from dev's clone, the
// clone's ledger is laid over it, and the same pinned verifier runs there, with
// the dev office's rights, as the clone's verify ran before.
//
// ONLY THE STORE SIDE RUNS (#453 review F10). The preflight requires
// STAMP_LINES=store, so on a green preflight every `when: "git"` job is skipped.
// They are listed so the census can hold this list to the whole unit, both arms
// of its switch, not because the rehearsal exercises the town's own mint.

const officeJob = (ctx, rel, args, opts) => ctx.locked([process.execPath, join(ctx.t.officeRoot, rel), ...args], opts);
// POS-994: the town modules the box runs as the office's pinned copies run that
// way here too (checked against the clone, handed it by --repo); the ferry,
// which the box runs in its own keyless sandbox, is still the clone's own.
const townArgv = (clone, rel, args, root) => PINNED_TOWN.has(rel)
  ? townToolArgv(clone, rel.slice("tools/".length), args, { root })
  : [join(clone, rel), ...args];
const townJob = (ctx, rel, args) => ctx.locked([process.execPath, ...townArgv(ctx.t.townClone, rel, args, ctx.t.pinsDir)], { cwd: ctx.t.townClone });
// POS-1320: the crossing's snapshot of dev's clone at its HEAD, and the verify on it (the box's verify_snapshot)
const snapshotTree = (ctx) => join(ctx.scratch, "crossing-snapshot", "tree");
const snapshotJob = (ctx) => officeJob(ctx, "tools/ferry-snapshot.mjs", ["--clone", ctx.t.townClone, "--commit", git(ctx.t.townClone, "rev-parse", "HEAD"), "--dest", snapshotTree(ctx)]);
async function snapshotVerify(ctx, { owed = false } = {}) {
  const tree = snapshotTree(ctx), ledger = join("WHITE_PAGES", "stamp-ledger.md");
  writeFileSync(join(tree, ledger), readFileSync(join(ctx.t.townClone, ledger)));
  const r = await ctx.spawn([process.execPath, ...townToolArgv(tree, "stamp-verify.mjs", [], { root: ctx.t.pinsDir })], { cwd: tree });
  if (!owed || r.code !== 1) return r;
  const { owed: o, other } = owedOnly(r.out);
  return o.length && !other.length ? { code: 0, out: `${r.out}\n[verify-snapshot] behind the mail and nothing else (${o.length} owed sentence(s)): green for this check` } : r;
}

export const CROSSING = [
  { phase: "ferry", name: "drain", box: "tools/town-drain-run.mjs",
    run: (ctx) => officeJob(ctx, "tools/town-drain-run.mjs", ["--clone", ctx.t.townClone, "--date", ctx.today, ...(ctx.useFlock ? [] : ["--unlocked"])]),
    // `ledgerLanded` (POS-1309): the box's ledger_landed (deploy/ferry-crossing.sh) before this job's catch-all commit, in store mode
    ledgerLanded: true,
    commit: (ctx) => `town-log: crossing ${ctx.today} (dev rehearsal ${ctx.run})` },
  // POS-994: on the box the town's ferry, verify and quests run in postmark-town-tool@.service through
  // tools/town-tool-sandbox.mjs, which serves prod's clone only and fixes their arguments (no --date). The
  // rehearsal runs the same town tools on dev's clone itself, with the dev office's rights, as before; the
  // client's own checks and its commit are tested in test/town-tool-sandbox.test.mjs.
  { phase: "ferry", name: "ferry", box: "tools/town-tool-sandbox.mjs ferry",
    run: (ctx) => townJob(ctx, "tools/ferry.mjs", ["--no-git", "--date", ctx.today]),
    commit: (ctx) => `ferry: crossing ${ctx.today} (dev rehearsal ${ctx.run})` },
  { phase: "ferry", name: "snapshot", box: "tools/ferry-snapshot.mjs", run: snapshotJob },
  { phase: "ferry", name: "index-before-mint", box: "deploy/town-index-ingest.sh", when: "store", nonFatal: true,
    run: async (ctx) => {
      const r = await ctx.ingest("world2/tools/town-index-ingest.mjs", ["--town-repo", ctx.t.townClone, "--sha", git(ctx.t.townClone, "rev-parse", "HEAD")]);
      ctx.mintSkipped = r.code !== 0;
      return r;
    } },
  { phase: "ferry", name: "mint", box: "world2/tools/stamp-mint-run.mjs", when: "store", onlyIf: (ctx) => !ctx.mintSkipped,
    run: (ctx) => officeJob(ctx, "world2/tools/stamp-mint-run.mjs", ["--append", "--key", ctx.stampKey, "--clone", ctx.t.townClone]) },
  { phase: "ferry", name: "mint", box: "town:tools/stamp-mint.mjs", when: "git",
    run: (ctx) => townJob(ctx, "tools/stamp-mint.mjs", ["--append", "--key", ctx.stampKey]) }, // committed after the verify, as the box does
  { phase: "ferry", name: "verify", box: "tools/town-tool-sandbox.mjs verify-snapshot", onlyIf: (ctx) => !ctx.mintSkipped,
    run: (ctx) => snapshotVerify(ctx), ledgerLanded: true, commit: "mint: crossing pass" },
  { phase: "ferry", name: "verify-owed", box: "tools/town-tool-sandbox.mjs verify-snapshot", onlyIf: (ctx) => !!ctx.mintSkipped,
    run: (ctx) => snapshotVerify(ctx, { owed: true }), ledgerLanded: true, commit: "mint: crossing pass" },
  // the box cuts a fresh snapshot at the mint's landing, and the ballot plan verifies on it
  { phase: "ferry", name: "snapshot-landed", box: "tools/ferry-snapshot.mjs", run: snapshotJob },
  { phase: "ferry", name: "ballot", box: "tools/ballot-pass-run.mjs",
    run: (ctx) => officeJob(ctx, "tools/ballot-pass-run.mjs", ["--key", ctx.stampKey]) },
  { phase: "ferry", name: "verify-ballot", box: "tools/town-tool-sandbox.mjs verify-snapshot", onlyIf: (ctx) => !ctx.mintSkipped,
    run: (ctx) => snapshotVerify(ctx), ledgerLanded: true, commit: "ballot: crossing pass" },
  { phase: "ferry", name: "verify-ballot-owed", box: "tools/town-tool-sandbox.mjs verify-snapshot", onlyIf: (ctx) => !!ctx.mintSkipped,
    run: (ctx) => snapshotVerify(ctx, { owed: true }), ledgerLanded: true, commit: "ballot: crossing pass" },
  { phase: "ferry", name: "lines-sync", box: "world2/tools/stamp-lines.mjs", when: "store",
    run: (ctx) => officeJob(ctx, "world2/tools/stamp-lines.mjs", ["--sync", "--clone", ctx.t.townClone]) },
  { phase: "ferry", name: "quests", box: "world2/tools/quest-snapshot-run.mjs", when: "store",
    run: (ctx) => officeJob(ctx, "world2/tools/quest-snapshot-run.mjs", ["--clone", ctx.t.townClone]), commit: "quests: crossing leaderboard" },
  { phase: "ferry", name: "quests", box: "tools/town-tool-sandbox.mjs quests", when: "git",
    run: (ctx) => townJob(ctx, "tools/quest-progress.mjs", ["--snapshot"]), commit: "quests: crossing leaderboard" },
  // POS-988: the seal and its verify run in postmark-town-seal@.service, reached through its socket, as on the box.
  // The socket installs only after the release that carries it is live (DEPLOY.md § The seal runs in its own
  // sandbox), so a pre-tag rehearsal on a box without it skips this one job and says so in its notes.
  { phase: "ferry", name: "seal", box: "tools/town-seal-sandbox.mjs",
    skipIf: () => existsSync(process.env.TOWN_SEAL_SOCKET || SEAL_SOCKET) ? null
      : `${process.env.TOWN_SEAL_SOCKET || SEAL_SOCKET} is not here: postmark-town-seal.socket installs after the release that carries it is live (POS-988), so the seal is not rehearsed on this box yet`,
    run: (ctx) => officeJob(ctx, "tools/town-seal-sandbox.mjs", ["--clone", ctx.t.townClone]), commit: "seal: re-seal at the crossing" },
  // the keep tick under its lock: the store's registry for the town's tools (deploy/registry-file.mjs, never
  // the printouts), the binds, the two store-to-file drains, then the mint block
  { phase: "keep", name: "registry-file", box: "deploy/registry-file.mjs",
    run: (ctx) => officeJob(ctx, "deploy/registry-file.mjs", [ctx.registryFile]) },
  { phase: "keep", name: "settle-pass", box: "deploy/settle-pass.mjs", nonFatal: true,
    run: (ctx) => {
      const cursor = join(ctx.scratch, "tick-settle.cursor");
      if (!existsSync(cursor)) writeFileSync(cursor, new Date(Date.now() - 3600_000).toISOString() + "\n");
      return officeJob(ctx, "deploy/settle-pass.mjs", ["--town", ctx.t.townClone, "--cursor", cursor]);
    } },
  { phase: "keep", name: "standing-drain", box: "tools/standing-drain.mjs", nonFatal: true,
    run: (ctx) => officeJob(ctx, "tools/standing-drain.mjs", ["--apply", "--clone", ctx.t.townClone]) },
  { phase: "keep", name: "gangway-drain", box: "tools/gangway-drain.mjs", nonFatal: true,
    run: (ctx) => officeJob(ctx, "tools/gangway-drain.mjs", ["--apply", "--clone", ctx.t.townClone]) },
  // the arrival check: the box skips the mint on a red arrival (mints owed are
  // what the mint pays, so they are not red here: POS-341); here a red ledger is red
  { phase: "keep", name: "arrival-verify", box: "tools/stamp-verify-owed.mjs",
    run: (ctx) => officeJob(ctx, "tools/stamp-verify-owed.mjs", ["--registry", ctx.registryFile], { cwd: ctx.t.townClone }) },
  { phase: "keep", name: "tick-mint", box: "world2/tools/stamp-mint-run.mjs", when: "store",
    run: (ctx) => officeJob(ctx, "world2/tools/stamp-mint-run.mjs", ["--append", "--key", ctx.stampKey, "--clone", ctx.t.townClone, "--message", "mint: tick catch-up pass"]) },
  { phase: "keep", name: "tick-mint", box: "town:tools/stamp-mint.mjs", when: "git",
    run: (ctx) => townJob(ctx, "tools/stamp-mint.mjs", ["--append", "--key", ctx.stampKey]) },
  { phase: "keep", name: "welcome", box: "deploy/welcome-pass.mjs", nonFatal: true,
    run: (ctx) => officeJob(ctx, "deploy/welcome-pass.mjs", ["--town", ctx.t.townClone, "--key", ctx.stampKey, "--date", ctx.today]) },
  // Bring a neighbour (POS-816): after the welcome, as the keep tick runs it
  { phase: "keep", name: "invite", box: "deploy/invite-pass.mjs", nonFatal: true,
    run: (ctx) => officeJob(ctx, "deploy/invite-pass.mjs", ["--town", ctx.t.townClone, "--key", ctx.stampKey, "--date", ctx.today]) },
  { phase: "keep", name: "bug-stages", box: "tools/bug-stage-plan.mjs", nonFatal: true,
    run: (ctx) => officeJob(ctx, "tools/bug-stage-plan.mjs", ["--town", ctx.t.townClone, "--apply", "--quiet", "--key", ctx.stampKey]) },
  { phase: "keep", name: "ballots-in", box: "tools/ballots-backfill.mjs", nonFatal: true,
    run: (ctx) => officeJob(ctx, "tools/ballots-backfill.mjs", ["--town", ctx.t.townClone, "--hand", "keemin", "--apply", "--quiet"]) },
  { phase: "keep", name: "tick-verify", box: "town:tools/stamp-verify.mjs",
    run: (ctx) => townJob(ctx, "tools/stamp-verify.mjs", ["--registry", ctx.registryFile]), commit: "mint: tick pass (welcome, bug stages)" },
  { phase: "keep", name: "tick-lines-sync", box: "world2/tools/stamp-lines.mjs", when: "store",
    run: (ctx) => officeJob(ctx, "world2/tools/stamp-lines.mjs", ["--sync", "--clone", ctx.t.townClone]) },
];

// ── the plan ─────────────────────────────────────────────────────────────────
//
// Each step: `id`, `title`, `run(ctx)` (the act, through a door or the job the
// box runs) and `check(ctx, result)` (problems, read from the store). A step
// marked `pending` names what it waits for and is reported, never run.

export function plan() {
  return [
    {
      id: "preflight",
      title: "the office answers; the store holds this tree's tables; the flags read the store as prod's do; nothing pushes",
      async run(ctx) {
        const r = await door(ctx.t, "GET", "/release");
        ctx.release = r.body;
        return r;
      },
      async check(ctx, r, rec) {
        const p = [];
        if (r.status !== 200) p.push(`GET /release answered ${said(r)}`);
        // Read from the catalog, not information_schema: information_schema
        // lists only what the asking role holds a privilege on, and a private
        // table no pen may touch (073's berth_heard, POS-570) exists all the same.
        const have = new Set((await ctx.s.q("office_api",
          "SELECT tablename AS table_name FROM pg_tables WHERE schemaname = 'public' UNION SELECT viewname FROM pg_views WHERE schemaname = 'public'")).map((x) => x.table_name));
        const missing = [...treeTables(ctx.t.officeRoot)].filter((n) => !have.has(n)).sort();
        if (missing.length) p.push(`the store lags this tree's migrations: ${missing.join(", ")} missing (apply them to ${ctx.db} first)`);
        const e = ctx.t.env;
        // The flags prod reads the store with (/etc/postmark-office.env, measured 2026-10-07), and
        // STAMP_LINES=store, which the w42 ship sets on prod (POS-341): the rehearsal runs the next tag's path.
        for (const [k, v] of [["OFFICE_PAPERWORK_STORE", "1"], ["STATE_LOG_SOURCE", "store"], ["WORLD2_PG", "1"], ["TOWN_SINGLE_LOG", "1"], ["WORLD_SINGLE_LOG", "1"], ["STAMP_LINES", "store"]])
          if (e[k] !== v) p.push(`the dev office runs without ${k}=${v} (prod has it${k === "STAMP_LINES" ? " from the w42 ship" : ""}): a rehearsal on dev would not run the path the box runs`);
        p.push(...(await keyProblems(ctx)));
        if (e.TOWN_PUSH !== "0") p.push(`the dev office's TOWN_PUSH is ${e.TOWN_PUSH ?? "unset"}, not 0: its pen could push the real town`);
        if (!ctx.stubPort) p.push(`the dev office's GITHUB_API_URL (${e.GITHUB_API_URL ?? "unset"}) is not a loopback address this script can stub: the join road would open a real PR on ${e.POSTMARK_TOWN_REPO ?? "the town repo"}`);
        if (!ctx.t.townClone || !existsSync(join(ctx.t.townClone, ".git"))) p.push(`no town clone at ${ctx.t.townClone}`);
        else {
          // The store's town index must sit on the clone's history: the crossing's ingest is a delta from
          // its head. The nightly freshen resets the clone to sandbox/seed and leaves the store where it was.
          const [h] = await ctx.s.q("office_api", "SELECT sha FROM projection_heads WHERE repo = 'town-index'");
          const head = git(ctx.t.townClone, "rev-parse", "HEAD");
          if (!h) p.push("the store has no town-index head: seed it from the dev town clone first (town-index-ingest.mjs --seed)");
          else if (gitQuiet(ctx.t.townClone, "merge-base", "--is-ancestor", h.sha, head).status !== 0)
            p.push(`the store's town index is at ${h.sha.slice(0, 9)}, which is not on the dev town clone's history (HEAD ${head.slice(0, 9)}): reseed it at HEAD (node world2/tools/town-index-ingest.mjs --town-repo ${ctx.t.townClone} --sha ${head} --seed --reseed, as law_ingester)`);
        }
        // THE MINT'S GATE (POS-940; POS-354 fix a, ruled 2026-10-04 Q3): before anything mints from the
        // store, its key base, deliveries, ledger and replay equal the town clone's. The gate is
        // world2/tools/stamp-mint-parity.mjs itself, read-only, run as the dev office's job (its env, its
        // pins); prod runs the same line before its switch (DEPLOY.md § the store mint, step 6). On 10-10
        // dev's household_pins was a 09-25 copy and the crossing's mint replay diverged mid-run; this names
        // that here instead. A difference is a stop, reconciled nowhere (the ruling).
        if (!p.length) {
          const par = await ctx.job("world2/tools/stamp-mint-parity.mjs", ["--clone", ctx.t.townClone]);
          const lines = String(par.out ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          if (par.code !== 0)
            p.push(`stamp-mint-parity ${par.code === 1 ? "names a DIFFERENCE" : "could not run"} (exit ${par.code}) between the store and ${ctx.t.townClone}: ` +
              `${lines.slice(-8).join(" | ").slice(0, 1200)} — a stale registry (household_pins) is DEPLOY.md § The dev seed advance, step 3`);
          else rec.notes.push(`stamp-mint-parity: ${lines.filter((l) => /^(key base|ledger|replay)/.test(l)).join(" · ")} · PARITY`);
        }
        // THE GROUND (POS-595), last: a store that lags or an office misread is named first
        if (!p.length) {
          try {
            const ground = await rehearsalGround(ctx);
            Object.assign(ctx, { parcelAt: ground.parcelAt, parcelAt2: ground.parcelAt2, ground });
            rec.notes.push(ground.line);
          } catch (e) { p.push(e?.refusal ? e.message : `finding the rehearsal's ground threw: ${thrown(e)}`); }
        }
        return p;
      },
    },
    {
      id: "sign-in",
      title: "a household key for a synthetic GitHub account, through the office's own key desk function (the one seam that is not a door)",
      async run(ctx) {
        const { mintHouseholdKey } = await importFrom(join(ctx.t.officeRoot, "src", "oauth.mjs"));
        const { paperOnPool, paperworkPoolTypes } = await importFrom(join(ctx.t.officeRoot, "src", "paperwork.mjs"));
        const pool = new ctx.s.pg.Pool({ connectionString: ctx.t.urls.office_api, max: 1, types: paperworkPoolTypes(ctx.s.pg) });
        // the second house's account signs in the same way (its key is handed to the join below)
        try { ctx.key = await mintHouseholdKey(paperOnPool(pool), ctx.who.ghId, ctx.who.login); ctx.key2 = await mintHouseholdKey(paperOnPool(pool), ctx.who.ghId2, ctx.who.login2); }
        finally { await pool.end(); }
        return door(ctx.t, "GET", "/me", { key: ctx.key });
      },
      async check(ctx, me) {
        const p = [];
        const rows = await ctx.s.q("office_api", "SELECT kind FROM oauth_tokens WHERE gh_id = $1", [ctx.who.ghId]);
        if (rows.length !== 1) p.push(`the store holds ${rows.length} tokens for the rehearsal account, not 1`);
        const rows2 = await ctx.s.q("office_api", "SELECT kind FROM oauth_tokens WHERE gh_id = $1", [ctx.who.ghId2]);
        if (rows2.length !== 1) p.push(`the store holds ${rows2.length} tokens for the second house's account, not 1`);
        if (me.status !== 200 || me.body?.visitor !== true) p.push(`GET /me with the new key answered ${said(me)} ${JSON.stringify(me.body).slice(0, 200)}, not a visitor pass`);
        return p;
      },
    },
    {
      id: "join",
      title: "POST /households declares the rehearsal's house",
      async run(ctx) {
        const first = await door(ctx.t, "POST", "/households", { key: ctx.key, body: {
          handle: ctx.who.a, household: ctx.who.house,
          card: `${ctx.who.a} is a dev rehearsal resident (POS-354, run ${ctx.run}). Nobody lives here; the next freshen forgets it.`,
        } });
        // The second house (POS-896), declared the same way and before the crossing, so the town index carries it ashore as it carries the first:
        // the by-hand road's parcel is its first.
        const second = await door(ctx.t, "POST", "/households", { key: ctx.key2, body: {
          handle: ctx.who.c, household: ctx.who.house2,
          card: `${ctx.who.c} is the dev rehearsal's second house (POS-896, run ${ctx.run}). Nobody lives here; the next freshen forgets it.`,
        } });
        return { first, second };
      },
      async check(ctx, { first: r, second }, rec) {
        const p = [];
        if (r.status !== 201) return [`POST /households answered ${said(r)}`];
        if (second.status !== 201) return [`POST /households for the second house answered ${said(second)}`];
        if (second.body?.credential) ctx.key2 = second.body.credential;
        else p.push("the second house's declaration handed back no credential: its sign-in key was rotated dead with nothing in its place");
        const houses2 = await ctx.s.q("office_api", "SELECT slug, residents FROM households WHERE $1 = ANY(residents)", [ctx.who.c]);
        if (houses2.length !== 1) p.push(`${houses2.length} households in the store hold ${ctx.who.c}, not 1`);
        else ctx.houseSlug2 = houses2[0].slug;
        rec.notes.push(`the door says: tier ${r.body?.household?.tier ?? "?"}, settled ${r.body?.household?.settled}, member of ${r.body?.household?.member_of ?? "?"}`);
        // The door mints the house its own key and rotates the sign-in's dead (one live key per account).
        if (r.body?.credential) ctx.key = r.body.credential;
        else p.push("the declaration handed back no credential: the sign-in's key was rotated dead with nothing in its place");
        ctx.ashore = r.body?.household?.settled === true;
        const pin = await ctx.s.q("office_api", "SELECT login, gh_id FROM household_pins WHERE handle = $1", [ctx.who.a]);
        if (pin.length !== 1 || Number(pin[0].gh_id) !== ctx.who.ghId) p.push(`the store's pin for ${ctx.who.a} is ${JSON.stringify(pin)}, not the account ${ctx.who.ghId}`);
        const houses = await ctx.s.q("office_api", "SELECT slug, residents FROM households WHERE $1 = ANY(residents)", [ctx.who.a]);
        if (houses.length !== 1) p.push(`${houses.length} households in the store hold ${ctx.who.a}, not 1`);
        else ctx.houseSlug = houses[0].slug;
        return p;
      },
    },
    {
      id: "resident",
      title: "the house adds a second resident (add-resident): bound at admission, or, where the door opens a join PR instead, the PR on the stub, its merge on the dev town clone and the keeping tick's settle-pass",
      async run(ctx) {
        const prsBefore = ctx.stub?.prs.length ?? 0;
        const asked = await door(ctx.t, "POST", "/household", { key: ctx.key, body: { do: "add-resident", args: {
          handle: ctx.who.b, card: `${ctx.who.b} is the rehearsal house's second resident (POS-354, run ${ctx.run}).`,
        } } });
        if (asked.status >= 300 || asked.body?.error) return { asked };
        // A house adding its own is pre-vouched: the door binds it in the same act
        // (POS-297, "bound at admission") and opens no PR. The PR road is the
        // frozen gangway's and an unvouched join's; when the door takes it, the
        // merge and the tick's bind are rehearsed too.
        const pr = (ctx.stub?.prs.length ?? 0) > prsBefore ? ctx.stub.prs.at(-1) : null;
        if (!pr) return { asked, road: asked.body?.household?.lane ?? "no PR" };
        // The merge, as town main receives it: the PR's file set, committed on the dev town clone.
        const files = ctx.stub.filesOf(pr);
        for (const f of files) { mkdirSync(dirname(join(ctx.t.townClone, f.path)), { recursive: true }); writeFileSync(join(ctx.t.townClone, f.path), f.content); }
        git(ctx.t.townClone, "add", "-A", "--", ...files.map((f) => f.path));
        git(ctx.t.townClone, "-c", "user.name=dev-rehearsal", "-c", "user.email=dev-rehearsal@postmark.invalid", "commit", "-q", "-m", `Merge pull request #${pr.number} (dev rehearsal ${ctx.run}): ${pr.title}`);
        ctx.stub.merged(pr);
        // The keeping tick's bind (deploy/office-keep.sh runs it inside the town lock).
        const cursor = join(ctx.scratch, "settle-pass.cursor");
        writeFileSync(cursor, new Date(Date.now() - 3600_000).toISOString() + "\n");
        const bind = await ctx.job("deploy/settle-pass.mjs", ["--town", ctx.t.townClone, "--cursor", cursor]);
        return { asked, road: `join PR #${pr.number}, merged, bound by settle-pass`, pr: pr.number, files: files.map((f) => f.path), bind };
      },
      async check(ctx, r, rec) {
        if (r.asked.status >= 300 || r.asked.body?.error) return [`add-resident answered ${said(r.asked)}`];
        const p = [];
        rec.notes.push(`road: ${r.road}; the door says ${JSON.stringify(r.asked.body).slice(0, 300)}`);
        if (r.bind && r.bind.code !== 0) p.push(`settle-pass exited ${r.bind.code}: ${tail(r.bind.out)}`);
        const pins = await ctx.s.q("office_api", "SELECT handle, login, gh_id FROM household_pins WHERE handle = ANY($1)", [[ctx.who.a, ctx.who.b]]);
        if (pins.length !== 2) p.push(`the store pins ${pins.map((x) => x.handle).join(", ") || "neither"} of ${ctx.who.a}, ${ctx.who.b}: the bind did not reach the store (the 10-03 file-only bind)`);
        const houses = await ctx.s.q("office_api", "SELECT slug, residents FROM households WHERE residents && $1", [[ctx.who.a, ctx.who.b]]);
        if (houses.length !== 1) p.push(`the two residents sit in ${houses.length} households in the store (${houses.map((h) => h.slug).join(", ")}), not 1: the house would mint as two (10-03)`);
        else if (!houses[0].residents.includes(ctx.who.b)) p.push(`the store's house ${houses[0].slug} holds ${houses[0].residents.join(", ")}, not ${ctx.who.b}`);
        return p;
      },
    },
    {
      id: "letters",
      title: "POST /letters, both ways between the two residents; each waits in the store's town log for the crossing",
      async run(ctx) {
        const send = async () => {
          const out = [];
          for (const [from, to] of [[ctx.who.a, ctx.who.b], [ctx.who.b, ctx.who.a]])
            out.push(await door(ctx.t, "POST", "/letters", { key: ctx.key, body: {
              from, to, title: `rehearsal ${ctx.run} ${from}`, body: `A dev rehearsal letter (POS-354, run ${ctx.run}).`,
            } }));
          return out;
        };
        let out = await send();
        // A HOUSE THE DOOR CALLED SETTLED, STILL AT THE HARBOR. The harbor gate
        // asks the store's town index whether a handle stands ashore, and only
        // the town-index ingest writes that index (postmark-town-index.service,
        // :05/:20/:35/:50 UTC on the box); the office re-reads it every 5 s. So a
        // house declared ashore is refused mail until the next ingest. Named as a
        // finding, then the ingest runs as the box's unit would and the letters go again.
        const harbor = out.filter((r) => r.status === 403 && /harbor/.test(r.body?.defect ?? "")).length;
        if (harbor === out.length) {
          ctx.findings.push(`letters: a house the declaration door answered "settled: true" was refused mail as a harbor act (${harbor}/${out.length} letters, 403 "${out[0].body.defect}") until the town-index ingest ran; on the box that is up to 15 minutes after joining`);
          const ing = await ctx.ingest("world2/tools/town-index-ingest.mjs", ["--town-repo", ctx.t.townClone, "--sha", git(ctx.t.townClone, "rev-parse", "HEAD")]);
          if (ing.code !== 0) return { out, ingest: ing };
          await new Promise((ok) => setTimeout(ok, 6_000)); // the office's reload poll (OFFICE_RELOAD_POLL_MS, 5 s)
          out = await send();
        }
        return { out };
      },
      async check(ctx, { out: rs, ingest }) {
        const p = [];
        if (ingest) return [`the town-index ingest exited ${ingest.code}: ${tail(ingest.out)}`];
        for (const r of rs) if (r.status !== 202) p.push(`POST /letters answered ${said(r)}`);
        if (p.length) return p;
        const rows = await ctx.s.q("office_api", "SELECT seq, act, handle FROM office_town_journal WHERE handle = ANY($1) ORDER BY seq", [[ctx.who.a, ctx.who.b]]);
        const sends = rows.filter((x) => /send|letter/.test(x.act));
        if (sends.length !== 2) p.push(`the store's town log holds ${sends.length} letters from the rehearsal house, not 2 (acts: ${rows.map((x) => x.act).join(", ") || "none"})`);
        const early = await ctx.s.q("office_api", "SELECT id FROM town_letters WHERE from_h = ANY($1) AND delivered_at IS NOT NULL", [[ctx.who.a, ctx.who.b]]);
        if (early.length) p.push(`${early.length} rehearsal letters read as delivered before any crossing (slow mail broken)`);
        return p;
      },
    },
    {
      id: "crossing",
      title: "the box's crossing on the dev town clone, job for job (postmark-ferry.service, then the keep tick's mint block), then the town-index ingest into the store",
      async run(ctx) {
        const steps = [];
        for (const job of CROSSING) {
          if (job.when && job.when !== (ctx.storeMint ? "store" : "git")) continue;
          if (job.onlyIf && !job.onlyIf(ctx)) continue;
          const skipped = job.skipIf?.(ctx);
          if (skipped) { steps.push([job.name, { code: 0, out: "", skipped }, job]); continue; }
          const r = await job.run(ctx);
          steps.push([job.name, r, job]);
          if (r.code !== 0 && !job.nonFatal) break; // the unit's `&&`: the first refusal stops the chain
          // POS-1309: the box's ledger_landed before a catch-all commit (deploy/ferry-crossing.sh; Rivet on POS-1309, 2026-12-10): in
          // store mode every writer landed its lines through the store, so a ledger line left on disk is a suffix no landing carried. It
          // is refused, never committed raw by the catch-all and never landed here (stamp-land's whole-ledger verify stays off the lock)
          if (job.ledgerLanded && ctx.storeMint && git(ctx.t.townClone, "status", "--porcelain", "--", "WHITE_PAGES/stamp-ledger.md")) {
            steps.push([`${job.name}:unlanded`, { code: 1, out: `STAMP_LINES=store and the stamp ledger holds lines ${job.name} did not land through the store (POS-1309): refused, as the box's ledger_landed refuses them; nothing was committed` }, { ...job, nonFatal: false }]);
            break;
          }
          if (job.commit) ctx.commitTown(typeof job.commit === "function" ? job.commit(ctx) : job.commit);
        }
        // the store's town index catches up to the clone (on the box: postmark-town-index.service, every 15 min)
        if (steps.every(([, r, job]) => r.code === 0 || job.nonFatal))
          steps.push(["index", await ctx.ingest("world2/tools/town-index-ingest.mjs", ["--town-repo", ctx.t.townClone, "--sha", git(ctx.t.townClone, "rev-parse", "HEAD")]), {}]);
        return steps;
      },
      async check(ctx, steps, rec) {
        const p = [];
        for (const [name, r, job] of steps) {
          if (r.skipped) { rec.notes.push(`${name} SKIPPED: ${r.skipped}`); continue; }
          if (r.code === 0) continue;
          if (job.nonFatal) rec.notes.push(`${name} exited ${r.code} (the box runs it non-fatal): ${tail(r.out, 6)}`);
          else p.push(`${name} exited ${r.code}: ${tail(r.out)}`);
        }
        if (p.length) return p;
        rec.notes.push(`the chain: ${steps.map(([name]) => name).join(" → ")} (${ctx.storeMint ? "STAMP_LINES=store: the store's mint" : "the town's own --append"})`);
        if (ctx.storeMint) {
          // the store's chain and its export agree, line for line (the switch's own verifier)
          const v = await ctx.job("world2/tools/stamp-lines.mjs", ["--verify", "--clone", ctx.t.townClone]);
          if (v.code !== 0) p.push(`stamp-lines --verify after the crossing exited ${v.code}: ${tail(v.out)}`);
        }
        const delivered = await ctx.s.q("office_api", "SELECT id, from_h, to_h FROM town_letters WHERE from_h = ANY($1) AND delivered_at IS NOT NULL", [[ctx.who.a, ctx.who.b]]);
        if (delivered.length < 2) p.push(`the store reads ${delivered.length} of the rehearsal's 2 letters as delivered after the crossing`);
        const ashore = await ctx.s.q("office_api", "SELECT handle FROM town_residents WHERE handle = ANY($1)", [[ctx.who.a, ctx.who.b]]);
        if (ashore.length !== 2) p.push(`the store's town index holds ${ashore.map((x) => x.handle).join(", ") || "neither"} of the two residents after the crossing`);
        // THE HOUSE MINTS AS ONE (10-03). The mint's record is still the town's
        // ledger (the store mint is POS-341); the store's projection must agree
        // with it, and the ledger must hold one welcome for the house.
        const engine = await importTownTool(ctx.t.townClone, "stamp-mint.mjs", { root: ctx.t.pinsDir }); // POS-994: dev's own pinned copy
        const entries = engine.parseStampLedger(readFileSync(join(ctx.t.townClone, "WHITE_PAGES", "stamp-ledger.md"), "utf8"));
        const welcomes = entries.map((e) => engine.classifyEntry(e.canonical)).filter((c) => c?.kind === "welcome" && [ctx.who.a, ctx.who.b].includes(c.handle));
        if (welcomes.length !== 1) p.push(`the ledger holds ${welcomes.length} welcome bundles for the rehearsal house, not 1: the house minted as ${welcomes.length ? welcomes.map((w) => w.household).join(" and ") : "nothing"}`);
        const stamps = await ctx.s.q("office_api", "SELECT handle, balance FROM town_stamps WHERE handle = ANY($1)", [[ctx.who.a, ctx.who.b]]);
        const fold = engine.foldBalances(entries);
        for (const h of [ctx.who.a, ctx.who.b]) {
          const store = Number(stamps.find((x) => x.handle === h)?.balance ?? 0);
          if (store !== (fold.get(h) ?? 0)) p.push(`the store reads ${h}'s balance as ${store}, the ledger as ${fold.get(h) ?? 0}`);
        }
        ctx.minted = { welcomes: welcomes.map((w) => `${w.handle} ✦${w.n} (${w.household})`), balances: Object.fromEntries([ctx.who.a, ctx.who.b].map((h) => [h, fold.get(h) ?? 0])) };
        rec.notes.push(`delivered ${delivered.length} letters; welcome ${ctx.minted.welcomes.join(", ") || "none"}; balances ${JSON.stringify(ctx.minted.balances)} (ledger = store)`);
        return p;
      },
    },
    {
      id: "cutover",
      title: "the settlement printout's cutover, where the store has printed nothing yet (POS-1025, DEPLOY.md § 095): the settlements current with the world's tags, the registry seeded, and the first printout's base named (SETTLEMENT_SINCE_WINDOW): the newest window sealed below the open one, or with none, the open window cleared first as that base",
      async run(ctx) {
        const [{ printed }] = await ctx.s.q("clearing_job", "SELECT count(*)::int AS printed FROM world_snapshots WHERE printout_sha IS NOT NULL");
        if (printed) return { printed };
        // the preconditions, read before any seal is numbered: a seal numbered under a real tag would refuse its tag
        const pre = [];
        const [{ n }] = await ctx.s.q("office_api", "SELECT coalesce(max(number), 0)::int AS n FROM settlements");
        const tags = ctx.t.worldClone && existsSync(join(ctx.t.worldClone, ".git"))
          ? git(ctx.t.worldClone, "tag", "-l", "settlement/S*").split("\n").map((x) => Number(x.slice(12))).filter(Number.isInteger) : [];
        const newestTag = Math.max(0, ...tags);
        if (n < newestTag) pre.push(`the store's settlements reach S${n} and the dev world clone's tags S${newestTag}: the clearing would number its seal under a real settlement/S<n> and the crossing's tag would refuse. Run settlements-backfill (the keeping tick's, --apply --prod) over the dev world clone first`);
        const [{ live }] = await ctx.s.q("clearing_job", "SELECT count(*)::int AS live FROM settlement_publications WHERE to_window IS NULL");
        if (!live) pre.push("the store holds no settlement_publications: the first printout would render an empty registry over the world's. Seed it once from the dev world clone's main (world2/tools/publications-seed.mjs, as world2_owner) first");
        if (pre.length) return { printed, pre };
        const [open] = await ctx.s.q("office_api", "SELECT id FROM windows WHERE status = 'open' ORDER BY id DESC LIMIT 1");
        if (!open) return { printed, pre: ["the store has no open window: the candle is out"] };
        const [base] = await ctx.s.q("clearing_job", "SELECT window_id, sealed_settlement FROM world_snapshots WHERE window_id < $1 ORDER BY window_id DESC LIMIT 1", [open.id]);
        if (base) { ctx.sinceWindow = Number(base.window_id); return { printed, base: ctx.sinceWindow, seal: base.sealed_settlement }; }
        // NO SEALED WINDOW AT ALL (the local stand-in's store): the open window, holding no rehearsal claim yet,
        // is cleared now as the base, the clock compressed as the clearing step compresses it. Its seal is
        // numbered and never printed: the ruled gap (POS-1025/a).
        await ctx.s.q("clearing_job", "UPDATE windows SET closes_at = date_trunc('second', now()) WHERE id = $1 AND status = 'open' AND closes_at > now()", [open.id]);
        // the clearing SAVES its decision and the settlement crossing seals it (POS-1025/d): the base is sealed here, by the seal step
        let cleared = await ctx.clearing(Number(open.id));
        if (cleared.code === 0) {
          const sealed = await ctx.seal(Number(open.id));
          cleared = { code: sealed.code, out: `${cleared.out ?? ""}\n${sealed.out ?? ""}` };
        }
        if (cleared.code === 0) ctx.sinceWindow = Number(open.id);
        const [sealed] = cleared.code === 0 ? await ctx.s.q("clearing_job", "SELECT sealed_settlement FROM world_snapshots WHERE window_id = $1", [open.id]) : [];
        return { printed, base: Number(open.id), seal: sealed?.sealed_settlement ?? null, cleared };
      },
      async check(ctx, r, rec) {
        if (r.printed) { rec.notes.push(`the store has recorded ${r.printed} printout(s): the settlement measures from the last of them, no cutover`); return []; }
        if (r.pre) return r.pre;
        if (r.cleared && r.cleared.code !== 0) return [`clearing the open window ${r.base} as the first printout's base: clearing-job exited ${r.cleared.code}: ${tail(r.cleared.out)}`];
        const [snap] = await ctx.s.q("clearing_job", "SELECT id FROM world_snapshots WHERE window_id = $1", [r.base]);
        if (!snap) return [`window ${r.base}, the first printout's base, has no sealed snapshot`];
        rec.notes.push(`the first printout measures from window ${r.base}${r.cleared ? ", cleared now with no rehearsal claim" : ", the newest sealed below the open one"} (${r.seal == null ? "sealed before 095" : `S${r.seal}, sealed and never printed: the ruled gap`}); SETTLEMENT_SINCE_WINDOW=${r.base} rides the next settlement once`);
        return [];
      },
    },
    {
      id: "claim",
      title: "the first resident claims a parcel through POST /world/marks (free: min stake 0), into the open window",
      async run(ctx) {
        const [win] = await ctx.s.q("office_api", "SELECT id FROM windows WHERE status = 'open' ORDER BY id DESC LIMIT 1");
        ctx.window = win?.id ?? null;
        ctx.mark = `rh-${ctx.run}-ground`;
        return door(ctx.t, "POST", "/world/marks", { key: ctx.key, body: {
          by: ctx.who.a, slug: ctx.mark, kind: "parcel", at: ctx.parcelAt, stamps: 0, body: `The dev rehearsal's ground (POS-354, run ${ctx.run}).`,
        } });
      },
      async check(ctx, r, rec) {
        if (ctx.window == null) return ["the store has no open window: the candle is out, nothing can be claimed or cleared"];
        if (r.status >= 300 || r.body?.error) return [`POST /world/marks answered ${said(r)}`];
        // claims carry row-level security scoped to a household; the clearing's pen reads them all
        const claims = await ctx.s.q("clearing_job", "SELECT id, status, window_id, claimant, household FROM claims WHERE slug = $1 AND claimant = $2", [`${ctx.who.a}/${ctx.mark}`, ctx.who.a]).catch((e) => [{ error: e.message }]);
        ctx.claims = claims;
        if (!claims.length) return [`the store holds no claim for ${ctx.mark} after the door answered ${r.status}`];
        if (claims[0].error) return [`reading the claim: ${claims[0].error}`];
        const mine = claims.find((c) => Number(c.window_id) === Number(ctx.window));
        if (!mine) return [`the claim sits in window ${claims.map((c) => c.window_id).join(", ")}, not the open ${ctx.window}`];
        rec.notes.push(`claim ${mine.id}: ${mine.status} in window ${mine.window_id}, household ${mine.household}`);
        return mine.status === "pending" ? [] : [`the claim reads ${mine.status}, not pending: the door did not put it forward, so the candle will not rule on it`];
      },
    },
    {
      id: "clearing",
      title: "the clearing closes the open window as clearing_job (stamp-ingest first, the parcel cap read from the world clone)",
      async run(ctx) {
        // The box fires postmark-world2-clearing and postmark-settlement at the same
        // instant, and the settlement waits for the candle to lock its docket. So the
        // scheduled settlement starts first here too, and the next step awaits it.
        ctx.settling = ctx.settlement();
        await new Promise((ok) => setTimeout(ok, 5_000));
        // THE CLOCK, COMPRESSED. The box clears a window at its boundary; the rehearsal
        // clears it now, so the window's close comes to now first (as clearing_job, the
        // pen that writes windows; the newest window has no successor to tile against).
        // Left in the future, every reader keyed on closes_at misses this crossing:
        // settlements-backfill names a settlement's window as the newest closed at or
        // before its publish, and a settlement S<n> would carry no window. And a close
        // already PAST is pulled to now too (POS-940; POS-354 fix b): on 10-10 dev's
        // open window had been past due since 09-25, the clearing opened a successor
        // whose close was past as well, and the bless named 212, not 211. Here and at
        // the by-hand and refused-alone clearings below.
        await ctx.s.q("clearing_job", "UPDATE windows SET closes_at = date_trunc('second', now()) WHERE id = $1 AND status = 'open'", [ctx.window]);
        return ctx.clearing(ctx.window);
      },
      async check(ctx, r) {
        if (r.code !== 0) return [`clearing-job --window ${ctx.window} exited ${r.code}: ${tail(r.out)}`];
        const p = [];
        const [w] = await ctx.s.q("office_api", "SELECT status, cleared_at, town_sha, receipts FROM windows WHERE id = $1", [ctx.window]);
        if (w?.status !== "closed") p.push(`window ${ctx.window} reads ${w?.status ?? "missing"} after the clearing, not closed`);
        const next = await ctx.s.q("office_api", "SELECT id FROM windows WHERE id = $1 AND status = 'open'", [ctx.window + 1]);
        if (!next.length) p.push(`the clearing left no open window ${ctx.window + 1}: the candle went out`);
        ctx.clearedReceipts = w?.receipts ?? null;
        const [c] = await ctx.s.q("clearing_job", "SELECT status, refusal_check FROM claims WHERE slug = $1 AND claimant = $2 AND window_id = $3", [`${ctx.who.a}/${ctx.mark}`, ctx.who.a, ctx.window]);
        if (c?.status !== "locked") p.push(`the rehearsal's parcel reads ${c?.status ?? "missing"}${c?.refusal_check ? ` (${c.refusal_check})` : ""} after the clearing, not locked`);
        const marks = await ctx.s.q("clearing_job", "SELECT slug FROM marks WHERE slug = $1", [`${ctx.who.a}/${ctx.mark}`]);
        if (marks.length !== 1) p.push(`the store's marks hold ${marks.length} rows for ${ctx.mark}, not 1`);
        return p;
      },
    },
    {
      id: "settle",
      title: "the settlement prints the cleared window's sealed snapshot, tags it settlement/S<n> and records it (settlement-auto.sh), into a bare copy of the world",
      async run(ctx) { return (ctx.settled = await (ctx.settling ?? ctx.settlement())); },
      async check(ctx, r) { return settled(ctx, r, { byHand: false, window: ctx.window }); },
    },
    {
      id: "bless",
      title: "the settlement's own tag (settlement/S<n>, cut by the crossing at its printout and pushed to the copy), then the keeping tick's settlements-backfill writes its row",
      async run(ctx) {
        // THE CROSSING CUTS THE TAG NOW (POS-1025/a): the keeper's hand no longer blesses, so this step reads
        // the number from the receipt, the commit from the tag the crossing pushed, and holds the two together.
        const settled = ctx.settled ?? (ctx.settling ? await ctx.settling : null);
        let receipt = null;
        try { receipt = JSON.parse(readFileSync(settled?.report ?? "", "utf8")); } catch { /* named below */ }
        if (!receipt) return { setup: `no settlement receipt to read the tag from (${settled?.report ?? "the settlement did not run"})` };
        if (!["tagged", "already-tagged"].includes(receipt.tag?.status)) return { setup: `the settlement's receipt names no tag it cut: ${JSON.stringify(receipt.tag ?? null)} (${receipt.status ?? "no status"}: ${String(receipt.detail ?? "").slice(0, 200)})` };
        ctx.blessed = Number(receipt.settlement);
        ctx.blessedSha = receipt.tag.commit;
        const tag = `settlement/S${ctx.blessed}`;
        const onCopy = gitQuiet(ctx.worldBare, "rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`).stdout.trim();
        if (onCopy !== ctx.blessedSha) return { setup: `the copy's ${tag} stands at ${onCopy || "nothing"}, not at the receipt's ${ctx.blessedSha}` };
        // THE ROW, FROM A VIEW HOLDING ONLY THIS BLESSING. The backfill writes a row
        // for every tag its checkout carries and REFUSES a tag whose row disagrees
        // ("a moved tag is a person's finding"). The dev store keeps each rehearsal's
        // row, and the world's real S<n> arrives later with another sha, so a view
        // carrying every tag would refuse the next rehearsal for the last one's row.
        const view = join(ctx.scratch, `bless-${ctx.blessed}`);
        // refs only (the backfill reads its tags), so no working tree (POS-652)
        execFileSync("git", ["clone", "-q", "--no-checkout", "--no-tags", "--single-branch", "--branch", "main", ctx.worldBare, view], { windowsHide: true });
        git(view, "fetch", "-q", "origin", `refs/tags/${tag}:refs/tags/${tag}`);
        // The blessed commit into the dev world clone too (a tag, never main, never
        // pushed), so the dev office can read the settlement its store now names;
        // the nightly freshen's forced tag fetch puts the world's own back.
        if (ctx.t.worldClone && existsSync(join(ctx.t.worldClone, ".git"))) gitQuiet(ctx.t.worldClone, "fetch", "-q", ctx.worldBare, `+refs/tags/${tag}:refs/tags/${tag}`);
        // `--prod` is the tool's own override of its name check ("lab"/"scratch");
        // the rehearsal's guard has already proved this is the dev office's database.
        return ctx.job("world2/tools/settlements-backfill.mjs", ["--world-repo", view, "--apply", "--prod", "--quiet"]);
      },
      async check(ctx, r) {
        if (r.setup) return [r.setup];
        if (r.code !== 0) return [`settlements-backfill exited ${r.code}: ${tail(r.out)}`];
        const [row] = await ctx.s.q("office_api", "SELECT tag_sha, window_id, blessed_at FROM settlements WHERE number = $1", [ctx.blessed]);
        if (!row) return [`the store holds no settlements row for S${ctx.blessed} after the backfill`];
        const p = [];
        if (row.tag_sha !== ctx.blessedSha) p.push(`S${ctx.blessed}'s row names ${row.tag_sha}, not the tagged printout ${ctx.blessedSha}`);
        const [snap] = await ctx.s.q("clearing_job", "SELECT sealed_settlement, printout_sha FROM world_snapshots WHERE window_id = $1", [ctx.window]);
        if (Number(snap?.sealed_settlement) !== ctx.blessed) p.push(`window ${ctx.window}'s seal is numbered S${snap?.sealed_settlement ?? "none"}, its tag S${ctx.blessed}`);
        if (snap?.printout_sha !== ctx.blessedSha) p.push(`window ${ctx.window}'s seal records the printout ${snap?.printout_sha ?? "none"}, its tag ${ctx.blessedSha}`);
        if (Number(row.window_id) !== Number(ctx.window)) p.push(`S${ctx.blessed}'s row names window ${row.window_id}, not the cleared ${ctx.window}`);
        if (!row.blessed_at) p.push(`S${ctx.blessed}'s row has no blessed_at (an annotated tag carries one)`);
        return p;
      },
    },
    // ── the recovery paths ──
    {
      id: "clearing-rerun",
      title: "recovery: the clearing re-run on the window it already closed refuses by name and moves nothing",
      async run(ctx) {
        ctx.before = await storeFacts(ctx);
        return ctx.clearing(ctx.window);
      },
      async check(ctx, r) {
        const p = [];
        if (r.code === 0) p.push(`clearing-job --window ${ctx.window} ran a second time and exited 0`);
        else if (!/is not open/.test(r.out)) p.push(`the re-run exited ${r.code} without naming the closed window: ${tail(r.out)}`);
        const after = await storeFacts(ctx);
        if (JSON.stringify(after) !== JSON.stringify(ctx.before)) p.push(`the re-run moved the store: ${JSON.stringify(ctx.before)} → ${JSON.stringify(after)}`);
        return p;
      },
    },
    {
      id: "by-hand",
      title: "recovery: the second house's first claim, its window cleared, and the settlement taken BY HAND (SETTLEMENT_BY_HAND=1, the operator's road)",
      async run(ctx) {
        ctx.window2 = ctx.window + 1;
        ctx.mark2 = `rh-${ctx.run}-by-hand`;
        // THE SECOND HOUSE'S FIRST PARCEL (POS-896). The first house holds its one parcel (the claim step's), and a house declared after
        // 10-31 is given room for one (POS-762), so the by-hand road's parcel is not the first house's second: it is a second house's first.
        const claim = await door(ctx.t, "POST", "/world/marks", { key: ctx.key2, body: {
          by: ctx.who.c, slug: ctx.mark2, kind: "parcel", at: ctx.parcelAt2, stamps: 0, body: `The by-hand road's ground (POS-354, run ${ctx.run}).`,
        } });
        if (claim.status >= 300 || claim.body?.error) return { claim };
        await ctx.s.q("clearing_job", "UPDATE windows SET closes_at = date_trunc('second', now()) WHERE id = $1 AND status = 'open'", [ctx.window2]);
        const clearing = await ctx.clearing(ctx.window2);
        if (clearing.code !== 0) return { claim, clearing };
        return { claim, clearing, settle: await ctx.settlement({ byHand: true }) };
      },
      async check(ctx, r) {
        if (r.claim.status >= 300 || r.claim.body?.error) return [`the second house's claim: POST /world/marks answered ${said(r.claim)}`];
        if (r.clearing.code !== 0) return [`clearing-job --window ${ctx.window2} exited ${r.clearing.code}: ${tail(r.clearing.out)}`];
        return settled(ctx, r.settle, { byHand: true, window: ctx.window2, mark: ctx.mark2 });
      },
    },
    {
      id: "refused-alone",
      title: "recovery: a claim the clearing cannot file refuses only itself (POS-356), and the rest of its window locks and crosses",
      // THE 10-04 INSTANCE, PLANTED. Window 228 held ten lawful claims and one
      // from a claimant the store's roll did not name; the clearing threw and the
      // whole window waited a night. No door on this train can let that claim in
      // (the mark door files under the acting handle's house, and no door removes
      // a resident), so the rehearsal writes it the way the 10-04 door did: the
      // door's own pen (office_api) puts a copy of a lawful door claim on the
      // docket under a claimant the roll does not carry. Then the candle runs as
      // the box runs it, and the crossing follows.
      async run(ctx) {
        ctx.window3 = ctx.window2 + 1;
        ctx.mark3 = `rh-${ctx.run}-lamp`;
        ctx.ghost = `rh-${ctx.run}-gone`;
        const claim = await door(ctx.t, "POST", "/world/marks", { key: ctx.key, body: {
          by: ctx.who.a, slug: ctx.mark3, kind: "sited", at: ctx.parcelAt, extent: GROUND.lamp, stamps: 0, body: `A lamp on the rehearsal's own ground (POS-354, run ${ctx.run}).`,
        } });
        if (claim.status >= 300 || claim.body?.error) return { claim };
        const [good] = await ctx.s.q("clearing_job", "SELECT id::text, window_id FROM claims WHERE slug = $1 AND claimant = $2 AND status = 'pending'", [`${ctx.who.a}/${ctx.mark3}`, ctx.who.a]);
        if (!good) return { claim, setup: `the door answered ${claim.status} and the store holds no pending claim for ${ctx.mark3}` };
        if (Number(good.window_id) !== ctx.window3) return { claim, setup: `the claim sits in window ${good.window_id}, not the open ${ctx.window3}` };
        ctx.goodClaim = good.id;
        ctx.ghostSlug = `${ctx.ghost}/${ctx.mark3}`;
        // every column the door wrote, copied, but the claimant and the name
        const cols = (await ctx.s.q("office_api", "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'claims' AND column_name <> 'id' AND is_generated = 'NEVER' AND is_identity = 'NO' ORDER BY ordinal_position")).map((r) => r.column_name);
        // ITS OWN GROUND (#453 review F8): the 10-04 claim was an ordinary separate claim, so the
        // copy moves GROUND.plantedShiftM (ten metres) east (geometry's at.x and the bbox) and is submitted now, and the
        // step tests only "unfileable refuses alone", never an overlap or a tie on time
        const named = "CASE WHEN geometry ? 'slug' THEN jsonb_set(geometry, '{slug}', to_jsonb($3::text)) ELSE geometry END";
        const pick = cols.map((c) => c === "claimant" ? "$2::text" : c === "slug" ? "$3::text"
          : c === "geometry" ? `CASE WHEN jsonb_typeof(geometry #> '{at,x}') = 'number' THEN jsonb_set(${named}, '{at,x}', to_jsonb((geometry #>> '{at,x}')::numeric + ${GROUND.plantedShiftM})) ELSE ${named} END`
          : c === "bbox" ? `CASE WHEN bbox IS NULL THEN NULL ELSE bbox + point(${GROUND.plantedShiftM}, 0) END`
          : c === "submitted_at" || c === "created_at" ? "now()"
          : `"${c}"`);
        const [planted] = await ctx.s.q("office_api", `INSERT INTO claims (${cols.map((c) => `"${c}"`).join(", ")}) SELECT ${pick.join(", ")} FROM claims WHERE id = $1 RETURNING id::text`, [good.id, ctx.ghost, ctx.ghostSlug]);
        ctx.plantedClaim = planted.id;
        const houses = await ctx.s.q("office_api", "SELECT slug FROM households WHERE $1 = ANY(residents)", [ctx.ghost]);
        if (houses.length) return { claim, setup: `the planted claimant ${ctx.ghost} stands in ${houses[0].slug}: the instance did not plant` };
        // the box's order: the scheduled settlement starts first and waits for the candle
        ctx.settling = ctx.settlement();
        await new Promise((ok) => setTimeout(ok, 5_000));
        await ctx.s.q("clearing_job", "UPDATE windows SET closes_at = date_trunc('second', now()) WHERE id = $1 AND status = 'open'", [ctx.window3]);
        const clearing = await ctx.clearing(ctx.window3);
        const settle = await ctx.settling;
        ctx.settling = null;
        return { claim, clearing, settle };
      },
      async check(ctx, r, rec) {
        if (r.claim.status >= 300 || r.claim.body?.error) return [`the lawful claim: POST /world/marks answered ${said(r.claim)}`];
        if (r.setup) return [r.setup];
        if (r.clearing.code !== 0) return [`clearing-job --window ${ctx.window3} exited ${r.clearing.code} with a claim it could not file in the docket (the 10-04 failure: one claim held the window): ${tail(r.clearing.out)}`];
        const p = [];
        const rows = await ctx.s.q("clearing_job", "SELECT id::text, status, refusal_check FROM claims WHERE id::text = ANY($1::text[])", [[ctx.goodClaim, ctx.plantedClaim]]);
        const planted = rows.find((x) => x.id === ctx.plantedClaim), good = rows.find((x) => x.id === ctx.goodClaim);
        if (planted?.status !== "refused") p.push(`the planted claim reads ${planted?.status ?? "missing"}, not refused`);
        else if (!/^unfileable: no such household stands in the town for /.test(planted.refusal_check ?? "")) p.push(`the planted claim was refused for "${planted.refusal_check}", not as unfileable (no house on the roll)`);
        if (good?.status !== "locked") p.push(`the lawful claim beside it reads ${good?.status ?? "missing"}${good?.refusal_check ? ` (${good.refusal_check})` : ""}, not locked: one claim held another`);
        const [w] = await ctx.s.q("office_api", "SELECT status, receipts FROM windows WHERE id = $1", [ctx.window3]);
        if (w?.status !== "closed") p.push(`window ${ctx.window3} reads ${w?.status ?? "missing"} after the clearing, not closed`);
        const unfiled = (w?.receipts?.unfileable ?? []).map((u) => u.slug);
        if (JSON.stringify(unfiled) !== JSON.stringify([ctx.ghostSlug])) p.push(`the window's receipt names ${JSON.stringify(unfiled)} unfileable, not [${ctx.ghostSlug}]`);
        if (!(await ctx.s.q("office_api", "SELECT 1 FROM windows WHERE id = $1 AND status = 'open'", [ctx.window3 + 1])).length) p.push(`the clearing left no open window ${ctx.window3 + 1}: the candle went out`);
        const marks = await ctx.s.q("clearing_job", "SELECT slug FROM marks WHERE slug = ANY($1)", [[`${ctx.who.a}/${ctx.mark3}`, ctx.ghostSlug]]);
        if (marks.map((m) => m.slug).join() !== `${ctx.who.a}/${ctx.mark3}`) p.push(`the store's marks hold ${JSON.stringify(marks.map((m) => m.slug))}, not the lawful mark alone`);
        if (p.length) return p;
        rec.notes.push(`refused alone: ${planted.refusal_check.slice(0, 160)}`);
        const crossed = await settled(ctx, r.settle, { byHand: false, window: ctx.window3, mark: ctx.mark3 });
        if (!crossed.length) {
          const head = git(ctx.worldBare, "rev-parse", "main");
          if (git(ctx.worldBare, "ls-tree", "-r", "--name-only", head, "--", "WORLD/marks").split("\n").some((f) => f.includes(`/${ctx.ghost}/`)))
            crossed.push(`the copy's main carries a file for the refused claimant ${ctx.ghost}`);
        }
        return crossed;
      },
    },
    {
      id: "stamp-sandbox",
      title: "the stamp sandbox is GREEN on the carried sha (CI's `stamp sandbox` check, POS-366): every stamp event and the store's clearing, on a throwaway store and ledger",
      async run(ctx) {
        const { sha, ref } = carried(ctx.t.officeRoot);
        return { sha, ref, verdict: sha ? await (ctx.t.sandboxVerdict ?? sandboxVerdictFromGitHub)(sha) : null };
      },
      async check(ctx, r, rec) {
        const p = sandboxProblems(r.sha, r.verdict ?? {}, r.ref);
        // THE MERGE-REF GAP, named (#453 review F3): a PR's sandbox run checks out the PR's merge
        // ref (refs/pull/N/merge, main merged into the train) and reports on the train's tip, so a
        // green here attests main+train, not exactly the carried tree; a hotfix on main the train
        // lacks is in what was tested and not in what dev runs
        if (!p.length) rec.notes.push(`${SANDBOX_CHECK}: success on ${r.verdict.head_sha ?? r.sha} (${r.ref}; ${r.verdict.url}). A PR's run tests its merge ref (main merged into ${r.ref ?? "the train"}), not exactly the carried tree`);
        return p;
      },
    },
  ];
}

/**
 * DEV SIGNS WITH ITS OWN KEY (POS-354, Darko 2026-10-07). Each fact read, none
 * printed: the dev env names a STAMP_KEY and it is a key; its public half is
 * not prod's (on 10-07 the dev root's key was a byte-identical copy of prod's);
 * and the dev town clone's tools/stamp-pubkey.pem is that public half (the
 * freshen's re-sign put it there), so every line dev's pens sign verifies. With
 * STAMP_LINES=store, also: the store's chain agrees with the clone's export. A
 * freshen stands the clone back on the seed and leaves the store's lines past
 * it, and every stamped write then refuses; the dev reset trims them
 * (deploy/DEPLOY.md § The dev rehearsal).
 */
async function keyProblems(ctx) {
  const t = ctx.t;
  if (!t.env.STAMP_KEY) return ["the dev office sets no STAMP_KEY, so its pens sign with PROD's key file (/srv/postmark-office/stamp-key.pem, src/ledger-pen.mjs); set it to the dev root's own key"];
  if (!existsSync(t.stampKey)) return [`no stamp key at ${t.stampKey}: the crossing cannot mint`];
  let pub;
  try { pub = publicOf(readFileSync(t.stampKey, "utf8")); }
  catch (e) { return [`the dev key at ${t.stampKey} could not be read as a key (${e.code ?? e.message})`]; }
  const p = [];
  // prod's PUBLIC half only, never its private key (#453 review, F2): the dev clone's seed
  // pubkey, and the prod public key the target names; either one unreadable is red, never a skip
  const prod = t.townClone ? prodKeyRefusal(pub, { town: t.townClone, notKey: t.prodPubKey ? { path: t.prodPubKey } : null }) : "no dev town clone to read the seed's public key from";
  if (prod) p.push(`dev's STAMP_KEY (${t.stampKey}): ${prod}`);
  const pubPath = t.townClone ? join(t.townClone, "tools", "stamp-pubkey.pem") : null;
  const installed = pubPath && existsSync(pubPath) ? readFileSync(pubPath, "utf8").replace(/\r\n/g, "\n") : null;
  if (installed !== pub) p.push(`the dev town clone's tools/stamp-pubkey.pem is not the public half of dev's STAMP_KEY: the clone is not on dev's key, so every line dev's pens sign fails the town's verifier (the freshen moves it and pins the re-signed town, POS-994: sudo systemctl start postmark-dev-freshen.service)`);
  if (ctx.storeMint && !p.length) {
    const v = await ctx.job("world2/tools/stamp-lines.mjs", ["--verify", "--clone", t.townClone]);
    if (v.code !== 0) p.push(`the store's stamp chain and the dev clone's ledger disagree (stamp-lines --verify exited ${v.code}: ${tail(v.out, 3)}): before a rehearsal the store's lines are trimmed to the clone and synced (deploy/DEPLOY.md § The dev rehearsal)`);
  }
  return p;
}

// ── the stamp sandbox, on the carried sha ────────────────────────────────────
//
// POS-366: the sandbox runs as part of this rehearsal on every train. It cannot
// run ON the dev box: the carry installs `npm ci --omit=dev`
// (deploy/remote-deploy.sh), so its store (the embedded-postgres devDependency)
// is not there, and a 10-40 minute run would share prod's box. So it runs where
// every stamp-touching PR's run already does, CI's `stamp sandbox` check, on the
// exact sha carried to dev, and this step gates on that check's verdict: no run,
// a run still going, or any conclusion but success is RED.

export const SANDBOX_CHECK = "stamp sandbox";

/**
 * What the dev office was carried with: `{ sha, ref }` from its release.json
 * (the carry writes `tag`, the ref it carried, e.g. train/2026-w42, and `sha`),
 * else the tree's own HEAD and branch. Either may be null.
 */
export function carried(officeRoot) {
  try {
    const r = JSON.parse(readFileSync(join(officeRoot, "release.json"), "utf8"));
    if (r?.sha) return { sha: String(r.sha), ref: r.tag ? String(r.tag) : null };
  } catch { /* not a carried tree */ }
  const g = gitQuiet(officeRoot, "rev-parse", "HEAD");
  const b = gitQuiet(officeRoot, "symbolic-ref", "--short", "-q", "HEAD");
  return { sha: g.status === 0 ? g.stdout.trim() : null, ref: b.status === 0 ? b.stdout.trim() : null };
}

/**
 * The newest `stamp sandbox` check run on `sha`, from GitHub's public API (read
 * only, no token: the office repo is public). `{ runs, status, conclusion, url,
 * head_sha }`, or `{ error }` when GitHub did not answer.
 */
export async function sandboxVerdictFromGitHub(sha, { api = "https://api.github.com", repo = "postmark-town/postmark-office", fetchImpl = fetch } = {}) {
  let r;
  try {
    r = await fetchImpl(`${api}/repos/${repo}/commits/${encodeURIComponent(sha)}/check-runs?check_name=${encodeURIComponent(SANDBOX_CHECK)}&per_page=100`,
      { headers: { accept: "application/vnd.github+json", "user-agent": "postmark-dev-rehearsal" }, signal: AbortSignal.timeout(30_000) });
  } catch (e) { return { error: `GitHub's check runs for ${sha} could not be read: ${e.message}` }; }
  if (!r.ok) return { error: `GitHub answered ${r.status} for ${sha}'s check runs` };
  const all = ((await r.json()).check_runs ?? []).filter((c) => c.name === SANDBOX_CHECK);
  // A skipped or cancelled run judged nothing (#453 review F3): a later `labeled` event for
  // another label cancels the running sandbox and skips its own job, and the newest run
  // would otherwise shadow a real verdict. They are counted, never chosen.
  const NOT_RUN = new Set(["skipped", "cancelled"]);
  const runs = all.filter((c) => !NOT_RUN.has(c.conclusion));
  const newest = runs.sort((a, b) => String(b.started_at ?? "").localeCompare(String(a.started_at ?? "")))[0] ?? null;
  return { runs: runs.length, not_run: all.length - runs.length, status: newest?.status ?? null, conclusion: newest?.conclusion ?? null, url: newest?.html_url ?? null, head_sha: newest?.head_sha ?? null };
}

/**
 * The sandbox step's verdict, as problems. Every red names the sha and the ref
 * carried (Wright, 10-09), so whoever reads it knows exactly what to dispatch.
 */
export function sandboxProblems(sha, v, ref = null) {
  if (!sha) return ["the dev office names no carried sha (no release.json, not a git checkout): the sandbox's verdict cannot be looked up"];
  const at = `${sha} (${ref ?? "the ref carried is unnamed: read release.json"})`;
  const train = ref ?? "<the train carried>";
  if (v.error) return [`${v.error}: the sandbox's verdict on ${at} is unknown, so this step is red until it can be read`];
  if (!v.runs && v.not_run) return [`every "${SANDBOX_CHECK}" run on ${at} was skipped or cancelled (${v.not_run}), so none judged the code: re-run the sandbox (re-label the ship PR from ${train} \`stamp-sandbox\`, or \`gh run rerun\` its run), then run this step again`];
  if (!v.runs) return [`no "${SANDBOX_CHECK}" run on ${at}: label the ship PR from ${train} into main \`stamp-sandbox\` (its runs report on ${train}'s tip), or once sandbox.yml is on main, \`gh workflow run sandbox.yml -R postmark-town/postmark-office --ref ${train}\`; then run this step again`];
  if (v.status !== "completed") return [`the "${SANDBOX_CHECK}" run on ${at} is ${v.status} (${v.url}): wait for its verdict, then run this step again`];
  if (v.conclusion !== "success") return [`the "${SANDBOX_CHECK}" run on ${at} concluded ${v.conclusion} (${v.url}): a stamp event is red on the code carried to dev; fix it on ${train}, re-carry, and run the rehearsal again`];
  return [];
}

/** The store facts a re-run must not move: the window, its claims, the marks. */
async function storeFacts(ctx) {
  const [w] = await ctx.s.q("office_api", "SELECT status, cleared_at::text AS cleared_at, town_sha, md5(receipts::text) AS receipts FROM windows WHERE id = $1", [ctx.window]);
  const claims = await ctx.s.q("clearing_job", "SELECT id::text, status FROM claims WHERE window_id = $1 ORDER BY id", [ctx.window]);
  const [{ marks }] = await ctx.s.q("clearing_job", "SELECT count(*)::int AS marks FROM marks");
  const [{ open }] = await ctx.s.q("office_api", "SELECT count(*)::int AS open FROM windows WHERE status = 'open'");
  return { window: w, claims, marks, open };
}

/** A settlement's checks: it crossed, its receipt is in the store, the mark is on the copy's main. */
async function settled(ctx, r, { byHand, window, mark = ctx.mark }) {
  if (r.setup) return [r.setup];
  const p = [];
  let receipt = null;
  try { receipt = JSON.parse(readFileSync(r.report, "utf8")); } catch { /* named below */ }
  if (r.code !== 0) p.push(`settlement-auto.sh${byHand ? " (by hand)" : ""} exited ${r.code}: ${receipt?.status ?? ""} ${receipt?.detail ?? tail(r.out)}`.trim());
  if (!receipt) return [...p, `no receipt at ${r.report}`];
  if (p.length) return p;
  const rows = await ctx.s.q("office_api", "SELECT status, by_hand, world_to FROM crossing_receipts WHERE world_to = $1 ORDER BY id DESC LIMIT 1", [receipt.world_to ?? ""]);
  if (!rows.length) p.push(`the store holds no crossing_receipts row for this crossing (world_to ${receipt.world_to ?? "none"})`);
  else if (rows[0].by_hand !== byHand) p.push(`the store's receipt says by_hand ${rows[0].by_hand}, not ${byHand}`);
  const head = git(ctx.worldBare, "rev-parse", "main");
  const files = git(ctx.worldBare, "ls-tree", "-r", "--name-only", head, "--", "WORLD/marks").split("\n");
  // the receipt rides the line: "quiet" (nothing eligible) and "published" both exit 0, and
  // CI keeps only this line, so a red that names no receipt cannot be read (POS-595's KF red,
  // 6 times 10-12..10-17, cause unread)
  if (!files.some((f) => f.includes(`/${mark}/`) || f.endsWith(`/${mark}.md`))) p.push(`the copy's main (${head.slice(0, 9)}) carries no file for ${mark} after the crossing (receipt: ${receipt.status ?? "no status"}: ${String(receipt.detail ?? "").slice(0, 300)})`);
  if (receipt.docket?.window != null && Number(receipt.docket.window) !== Number(window)) p.push(`the crossing printed window ${receipt.docket.window}, not ${window}`);
  return p;
}

// ── THE REHEARSAL'S GROUND (POS-595) ─────────────────────────────────────────
//
// Until crossing 244 the rehearsal stood on fixed ground, 30 km out at x 30000,
// y 30000. That crossing the Mists' wall rose at the border (the skeleton's
// mists.border_m, x −4600..5850, y −4600..9700), the ground was behind it, and
// the door refused the claim 422 "this ground stands behind the wall of the
// Mists". The code had not regressed; the ground had gone out of the world.
//
// So the preflight finds the ground when the rehearsal starts:
//   · THE SAFE BOX. The clear box the engine gives at EVERY keyframe of the
//     schedule (tools/world-engine.mjs § mistsAt), intersected, then inset by the
//     fringe and GROUND.marginM. Between two keyframes each front moves in a
//     straight line, so the intersection is clear at every crossing, the last
//     keyframe's and after included, even if a front ever pulls back. The
//     skeleton is the one the office's own wall check reads (the blessed ref,
//     src/world-branches.mjs § publishedSkeleton), the engine the clone's, as
//     src/world.mjs § mistsWallOn imports it. A world with no Mists keeps the old
//     strip of ground: any free ground there will do.
//   · FREE GROUND IN IT. All four footprints (groundOf) on ground no standing
//     mark of any kind and no pending parcel claim covers, asked of the store
//     with the clearing's own overlap (world2/tools/overlap.mjs: one question,
//     one owner). The clearing judges parcels alone; keeping off every standing
//     mark is stricter, so safe, and keeps the rehearsal off residents' homes
//     and lamps in dev's copy of the town.
//     The two parcels stand GROUND.parcelGapM apart, so they never meet; the lamp
//     and the planted copy stand on the first parcel, the rehearsal's own ground.
//   · FREE IN CANON TOO (POS-928). The world's parcels, read from the clone the
//     settlement's bare copy is made of. A store can hold fewer than canon (the
//     suite's stand-in seeds none), and then the clearing locks a parcel the
//     sweep sets aside for overlapping one ("parcels never overlap", MARKS.md):
//     a quiet crossing with no file for the mark. Parcels only: a new parcel over
//     a resident's other marks crosses.
//   · THE RUN ID picks where the walk over the places starts, so two runs on dev
//     do not reach for the same spot.
//   · NOTHING FITS: the preflight goes red, naming the box and how many places
//     it tried. It never falls back to fixed ground.

export const GROUND = {
  /** past the fringe, the safe box's inset */
  marginM: 100,
  /** the by-hand road's parcel stands this far south (+y) of the first, as it always did */
  parcelGapM: 100,
  /** the lamp on the first parcel (refused-alone) and the planted copy's shift east (at.x + 10) */
  lamp: { w: 2, h: 2 },
  plantedShiftM: 10,
  /** the walk's stride over the box: across, then down */
  stepX: 60, stepY: 200,
  /** a bounded search: at most this many places asked of the store */
  maxTries: 2000,
  /** the old strip, for a world with no Mists: anchors x 30000..53940, y 30000 */
  noMists: { x0: 30000, x1: 30000 + 399 * 60, y0: 30000, y1: 30000 },
};

/** The rehearsal's four footprints, `{ name, at, extent }`, with the first parcel's centre at `at`. */
export function groundOf(at, parcelM) {
  const parcel = { w: parcelM, h: parcelM };
  return [
    { name: "the claim's parcel", at: { x: at.x, y: at.y }, extent: parcel },
    { name: "the by-hand parcel", at: { x: at.x, y: at.y + GROUND.parcelGapM }, extent: parcel },
    { name: "the lamp", at: { x: at.x, y: at.y }, extent: GROUND.lamp },
    { name: "the planted copy", at: { x: at.x + GROUND.plantedShiftM, y: at.y }, extent: GROUND.lamp },
  ];
}

const edgesOf = ({ at, extent }) => ({ minX: at.x - extent.w / 2, maxX: at.x + extent.w / 2, minY: at.y - extent.h / 2, maxY: at.y + extent.h / 2 });

/**
 * The box clear of the Mists at every keyframe, inset by the fringe and
 * `marginM`: `{ box, insetM, keyframes }`, or null when the world has no Mists
 * (no schedule, or the engine reads none at any keyframe, as the door then
 * sees no wall). `mistsAt` is the engine's. An empty box is returned, not
 * refused: the search names it.
 */
export function mistsSafeBox(mists, mistsAt, { marginM = GROUND.marginM } = {}) {
  const schedule = Array.isArray(mists?.schedule) ? mists.schedule : [];
  let box = null, fringeM = 0;
  const keyframes = [];
  for (const k of schedule) {
    const m = mistsAt(k.crossing, mists);
    if (!m) continue;
    keyframes.push(m.crossing);
    fringeM = Math.max(fringeM, m.fringeM);
    box = box ? { minX: Math.max(box.minX, m.clear.minX), maxX: Math.min(box.maxX, m.clear.maxX), minY: Math.max(box.minY, m.clear.minY), maxY: Math.min(box.maxY, m.clear.maxY) } : { ...m.clear };
  }
  if (!box) return null;
  const insetM = fringeM + marginM;
  return { box: { minX: box.minX + insetM, maxX: box.maxX - insetM, minY: box.minY + insetM, maxY: box.maxY - insetM }, insetM, keyframes };
}

/**
 * Walk the places the rehearsal's ground could stand inside `safe` (a
 * mistsSafeBox answer, or null for the old strip), starting where `run` says,
 * and answer the first one `taken(footprints)` calls free (it answers null, or
 * a name for what covers it): `{ parcelAt, parcelAt2, footprints, tried, of }`.
 * Refuses (an Error with `refusal`) when none is free in `maxTries`.
 */
export async function findGround({ run, safe, parcelM, taken, maxTries = GROUND.maxTries }) {
  // the anchor's range: where the first parcel's centre may stand with all four inside the box
  const env = groundOf({ x: 0, y: 0 }, parcelM).map(edgesOf);
  const lo = { x: Math.min(...env.map((e) => e.minX)), y: Math.min(...env.map((e) => e.minY)) };
  const hi = { x: Math.max(...env.map((e) => e.maxX)), y: Math.max(...env.map((e) => e.maxY)) };
  // whole metres, as the old ground was: the range rounded inward
  const a = safe ? { x0: Math.ceil(safe.box.minX - lo.x), x1: Math.floor(safe.box.maxX - hi.x), y0: Math.ceil(safe.box.minY - lo.y), y1: Math.floor(safe.box.maxY - hi.y) } : GROUND.noMists;
  const cols = a.x1 >= a.x0 ? Math.floor((a.x1 - a.x0) / GROUND.stepX) + 1 : 0;
  const rows = a.y1 >= a.y0 ? Math.floor((a.y1 - a.y0) / GROUND.stepY) + 1 : 0;
  const of = cols * rows;
  const where = safe
    ? `inside the Mists' safe box x ${safe.box.minX}..${safe.box.maxX}, y ${safe.box.minY}..${safe.box.maxY} (clear at keyframes ${safe.keyframes.join(", ")}, inset ${safe.insetM} m)`
    : `on the old strip x ${a.x0}..${a.x1}, y ${a.y0} (the world has no Mists)`;
  const refuse = (msg) => { throw Object.assign(new Error(msg), { refusal: true }); };
  if (!of) refuse(`no ground for the rehearsal ${where}: the box holds no place for its two ${parcelM} m parcels ${GROUND.parcelGapM} m apart (0 places tried)`);
  const start = (parseInt(run, 36) || 0) % of;
  let last = null, tried = 0;
  for (; tried < Math.min(of, maxTries); tried += 1) {
    const k = (start + tried) % of;
    const at = { x: a.x0 + (k % cols) * GROUND.stepX, y: a.y0 + Math.floor(k / cols) * GROUND.stepY };
    const footprints = groundOf(at, parcelM);
    last = await taken(footprints);
    if (!last) return { parcelAt: footprints[0].at, parcelAt2: footprints[1].at, footprints, tried: tried + 1, of, where };
  }
  return refuse(`no free ground for the rehearsal ${where}: ${tried} of ${of} places tried, each covered (the last by ${last})`);
}

/** The store's answer for one place: null when free, else what covers it ("the standing <kind> "slug"" or "the pending parcel claim "slug""), by the clearing's OVERLAP; claims are read as clearing_job, past their row security. */
export function groundTakenIn(s, OVERLAP, boxOf) {
  return async (footprints) => {
    const boxes = footprints.map((f) => boxOf(f.at, f.extent));
    const rows = await s.q("clearing_job",
      // every resident's standing mark, of ANY kind (Wright's review of #494): stricter than the clearing,
      // which judges parcels alone, and so always safe; and on dev the ground no longer sits 30 km out, so
      // a resident's home or lamp in the town's copy is ground the rehearsal keeps off. The town's own
      // grounds are not (owner, the mark's `by`, = the-town): its root `let-there-be-light` is sited over
      // the whole map, and its water and peaks over most of it, so counting them left no place free
      // (dev, 10-18: 0 of 7,729). Every resident's mark and every pending parcel claim still refuse.
      `SELECT 'the standing ' || b.kind || ' "' || b.slug || '"' AS what FROM marks b, (SELECT unnest($1::text[])::box AS bbox) a
        WHERE b.status = 'standing' AND b.owner <> 'the-town' AND ${OVERLAP}
       UNION ALL
       SELECT 'the pending parcel claim "' || b.slug || '"' FROM claims b, (SELECT unnest($1::text[])::box AS bbox) a
        WHERE b.class = 'parcel' AND b.status = 'pending' AND ${OVERLAP}
       LIMIT 1`, [boxes]);
    return rows[0]?.what ?? null;
  };
}

/**
 * Canon's answer for one place (POS-928): null when free, else the parcel it touches. `parcels` is `[{ id, at, extent }]`,
 * the parcels the world holds. Edges count, as the clearing's OVERLAP counts them; the sweep's test (an area above zero) is looser, so this is safe.
 */
export function groundTakenInCanon(parcels) {
  const held = parcels.map((p) => ({ id: p.id, ...edgesOf(p) }));
  return (footprints) => {
    for (const f of footprints) {
      const e = edgesOf(f);
      const hit = held.find((p) => p.minX <= e.maxX && e.minX <= p.maxX && p.minY <= e.maxY && e.minY <= p.maxY);
      if (hit) return `the canon parcel "${hit.id}"`;
    }
    return null;
  };
}

/** The preflight's ground for `ctx`: the safe box from the target's world, then ground free in its canon and its store. */
export async function rehearsalGround(ctx) {
  const t = ctx.t;
  const refuse = (msg) => { throw Object.assign(new Error(msg), { refusal: true }); };
  if (!t.worldClone || !existsSync(join(t.worldClone, ".git"))) refuse(`no world clone at ${t.worldClone}: the rehearsal cannot read the Mists to find its ground`);
  const { publishedSkeleton, blessedRef, materializeAtRef } = await importFrom(join(t.officeRoot, "src", "world-branches.mjs"));
  const { OVERLAP } = await importFrom(join(t.officeRoot, "world2", "tools", "overlap.mjs"));
  const { boxOf } = await importFrom(join(t.officeRoot, "world2", "tools", "seed-import.mjs"));
  const { ref, skeleton } = publishedSkeleton(t.worldClone);
  let safe = null;
  if (skeleton?.mists) {
    // as the door does, fail closed: a world with Mists and an engine that cannot read them is no ground at all
    let eng = null;
    try { eng = await importFrom(join(t.worldClone, "tools", "world-engine.mjs")); } catch { /* named below */ }
    if (typeof eng?.mistsAt !== "function") refuse(`the world at ${ref} has Mists, and its engine (${join(t.worldClone, "tools", "world-engine.mjs")}) has no mistsAt to read them: the rehearsal cannot find ground the door will take`);
    safe = mistsSafeBox(skeleton.mists, eng.mistsAt);
  }
  // the parcel dial, as the door reads it (src/world.mjs § parcelDial: the clone's marks-fold at the blessed ref)
  let parcelM = 25;
  try { parcelM = Number((await importFrom(join(materializeAtRef(t.worldClone, blessedRef(t.worldClone), "tools"), "tools", "marks-fold.mjs"))).PARCEL_EXTENT_M) || 25; } catch { /* the door's own fallback */ }
  // the parcels the settlement's sweep will hold a new parcel against, from the clone its bare copy is made of; fail closed, as above
  let canon;
  try {
    const { loadMarks } = await importFrom(join(t.worldClone, "tools", "marks-fold.mjs"));
    canon = loadMarks(join(t.worldClone, "WORLD", "marks")).filter((m) => m.kind === "parcel" && m.at)
      .map((m) => ({ id: m.id, at: m.at, extent: { w: m.extent?.w || parcelM, h: m.extent?.h || parcelM } }));
  } catch (e) { refuse(`the rehearsal cannot read the parcels of the world at ${t.worldClone}, so it cannot find ground the settlement will take: ${thrown(e)}`); }
  // loadMarks answers [] for a missing WORLD/marks and drops a record it cannot parse: no parcels is a read that failed, never a world with none
  if (!canon.length) refuse(`the world at ${t.worldClone} reads no parcels (is WORLD/marks there?), so the rehearsal cannot find ground the settlement will take`);
  const inCanon = groundTakenInCanon(canon);
  const inStore = groundTakenIn(ctx.s, OVERLAP, boxOf);
  const g = await findGround({ run: ctx.run, safe, parcelM, taken: async (f) => inCanon(f) ?? inStore(f) });
  return { ...g, line: `ground: the parcels at (${g.parcelAt.x}, ${g.parcelAt.y}) and (${g.parcelAt2.x}, ${g.parcelAt2.y}), ${g.where}, place ${g.tried} of ${g.of} asked (${parcelM} m parcels, world ${ref}, clear of its ${canon.length} parcels)` };
}

// ── the run ──────────────────────────────────────────────────────────────────

/** A short run id, unique enough for a handle: base36 minutes since 2026-01-01. */
const runId = () => Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 60_000).toString(36);

// ── the crossing's context ───────────────────────────────────────────────────
//
// What a crossing needs, apart from the rehearsal's own residents and checks:
// the box's jobs with the dev office's env, the town lock, the store's pens,
// the clearing and the settlement with every outward edge pointed into
// `scratch`. runRehearsal builds its context here and adds its residents; the
// local sandbox (tools/sandbox.mjs, POS-560) builds one to run a crossing by
// hand through the same plan() steps. `s` is storeClients(t)'s, `stub` the
// GitHub stub (or null). Callers add their own fields with Object.assign, never
// a spread: the methods close over this object.

export function crossingContext({ t, s, db, run, scratch, stub = null, stubPort = null, log = () => {} }) {
  const ctx = {
    t, s, db, run, scratch, stub, stubPort, log,
    /** A job the box runs (an office deploy/ or tools/ script), with the dev office's env. */
    job(rel, args = [], { extraEnv = {}, cwd = t.officeRoot } = {}) {
      return ctx.spawn([process.execPath, join(t.officeRoot, rel), ...args], { extraEnv, cwd });
    },
    /**
     * A child job, ASYNCHRONOUSLY. The GitHub stub lives in this process, so a
     * child that calls it (the settle pass, the pen's join road) is answered
     * only while this event loop runs: under spawnSync the child waited out
     * fetch's headers timeout (300 s) and threw (the 10-09 local proof).
     */
    spawn(argv, { extraEnv = {}, cwd = t.officeRoot } = {}) {
      return new Promise((ok) => {
        let out = "", done = false;
        const finish = (code, extra = "") => { if (!done) { done = true; ok({ code, out: out + extra }); } };
        const child = spawn(argv[0], argv.slice(1), { cwd, env: childEnv(t, extraEnv), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        const add = (d) => { out += d; if (out.length > 32 * 1024 * 1024) out = out.slice(-16 * 1024 * 1024); };
        child.stdout.on("data", add);
        child.stderr.on("data", add);
        child.on("error", (e) => finish(127, String(e.message)));
        child.on("close", (code) => finish(code));
      });
    },
    /**
     * A crossing job under the dev office's town lock, as the ferry and the
     * keeping tick take it (flock -w 300 <root>/town.lock): a dev door write
     * landing mid-crossing waits its turn instead of racing the chain. Where
     * there is no flock (a laptop), the job runs bare and the drain is told so.
     */
    locked(argv, { extraEnv = {}, cwd = t.officeRoot } = {}) {
      const lock = t.env.TOWN_LOCK ?? join(t.officeRoot, "town.lock");
      return ctx.useFlock ? ctx.spawn(["/usr/bin/flock", "-w", "300", lock, ...argv], { extraEnv, cwd }) : ctx.spawn(argv, { extraEnv, cwd });
    },
    useFlock: process.platform === "linux" && existsSync("/usr/bin/flock"),
    // STAMP_LINES=store: the mint decides from the store (POS-341), as prod's will after the w42 ship
    storeMint: t.env.STAMP_LINES === "store",
    // the keep tick's registry, written from the store by deploy/registry-file.mjs
    registryFile: join(scratch, "registry.json"),
    /** Commit what a crossing job wrote on the dev town clone, as the pen would (never pushed). */
    commitTown(message) {
      if (!git(t.townClone, "status", "--porcelain")) return null;
      git(t.townClone, "add", "-A");
      git(t.townClone, "-c", `user.name=${t.env.BOT_NAME ?? "dev-rehearsal"}`, "-c", `user.email=${t.env.BOT_EMAIL ?? "dev-rehearsal@postmark.invalid"}`, "commit", "-q", "-m", message);
      return git(t.townClone, "rev-parse", "HEAD");
    },
    /** An ingest the box runs as law_ingester (the town index, the stamps), against the dev store. */
    ingest(rel, args = []) {
      return ctx.job(rel, args, { extraEnv: { ...pgEnv(t.urls.law_ingester), WORLD2_INGEST_URL: t.urls.law_ingester } });
    },
    /** The candle's close for one window, as world2-clearing.sh runs it. */
    clearing(windowId, extra = []) {
      return ctx.job("world2/tools/clearing-job.mjs", ["--window", String(windowId), "--town-repo", t.townClone, ...(t.worldClone ? ["--world-repo", t.worldClone] : []), ...extra],
        // the first step (stamp-ingest) dials PG*, as the box's clearing unit env file supplies them for law_ingester
        { extraEnv: { ...pgEnv(t.urls.law_ingester), WORLD2_CLEARING_URL: t.urls.clearing_job, WORLD2_INGEST_URL: t.urls.law_ingester } });
    },
    /**
     * The settlement crossing's seal step alone (POS-1025/d): the saved decisions through `windowId`, sealed in number order. No
     * --town-returns, so nothing is paid: a decision with a town return is sealed only if the gate reads its stamps home, and
     * otherwise answers blocked, by name.
     */
    seal(windowId) {
      return ctx.job("world2/tools/settlement-seal.mjs", ["--through", String(windowId), "--town-clone", t.townClone],
        { extraEnv: { WORLD2_CLEARING_URL: t.urls.clearing_job } });
    },
    /**
     * The settlement, as postmark-settlement(-by-hand).service runs it, with
     * every edge that leaves the run pointed into the scratch directory:
     *   · world: SETTLEMENT_CLONE clones from WORLD_CLONE's origin, and that
     *     origin is a bare copy of the dev world clone, so publish_main's push
     *     and the crossing's settlement/S<n> tag land there and nowhere else;
     *   · town: the crossing pins origin/main of TOWN_CLONE, so its town is a
     *     view whose origin is the dev town clone (the rehearsal's commits),
     *     never GitHub's town;
     *   · the receipt: SETTLEMENT_REPORT, never /srv/postmark-harbor (prod's
     *     public receipt, which the keeper reads before he blesses);
     *   · escalation: SETTLEMENT_ESCALATE_CRED names a file that does not
     *     exist, so a red files no GitHub issue (the tool prints ISSUE-WANTED).
     */
    async settlement({ byHand = false } = {}) {
      if (!ctx.worldBare) {
        if (!t.worldClone || !existsSync(join(t.worldClone, ".git"))) return { setup: `no world clone at ${t.worldClone}` };
        ctx.worldBare = join(scratch, "world.git");
        // tags come along: the crossing's tag must not stand where a real settlement/S<n> already does
        execFileSync("git", ["clone", "-q", "--bare", "--local", t.worldClone, ctx.worldBare], { windowsHide: true });
        const branch = gitQuiet(t.worldClone, "symbolic-ref", "--short", "-q", "HEAD").stdout.trim();
        if (branch !== "main") git(ctx.worldBare, "update-ref", "refs/heads/main", git(t.worldClone, "rev-parse", "HEAD"));
        git(ctx.worldBare, "symbolic-ref", "HEAD", "refs/heads/main");
        ctx.worldView = join(scratch, "world-view");
        // settlement-auto.sh reads WORLD_CLONE for its origin URL only, as TOWN_CLONE below:
        // no working tree (POS-652; the sweep makes its own clone)
        execFileSync("git", ["clone", "-q", "--no-checkout", ctx.worldBare, ctx.worldView], { windowsHide: true });
        ctx.townView = join(scratch, "town-view");
        execFileSync("git", ["clone", "-q", "--local", "--no-checkout", t.townClone, ctx.townView], { windowsHide: true });
        const tb = gitQuiet(t.townClone, "symbolic-ref", "--short", "-q", "HEAD").stdout.trim();
        if (tb !== "main") return { setup: `the dev town clone is on ${tb || "a detached HEAD"}, not main: the settlement pins origin/main` };
      }
      const n = (ctx.settlements = (ctx.settlements ?? 0) + 1);
      // the cutover's base (the cutover step) rides the first settlement only; every later one measures from the last printout
      const since = ctx.sinceWindow ?? null;
      ctx.sinceWindow = null;
      const report = join(scratch, `settlement-${n}.json`);
      const logPath = join(scratch, `settlement-${n}.log`);
      // Asynchronous, its output to a file: the scheduled crossing STARTS before
      // the clearing and waits for the candle (await-clearing), as the box's two
      // units fire at the same instant; a pipe would stall it while this process
      // waits on the clearing.
      const fd = openSync(logPath, "w");
      const child = spawn("sh", [join(t.officeRoot, "deploy", "settlement-auto.sh")], {
        cwd: t.officeRoot, stdio: ["ignore", fd, fd], windowsHide: true,
        env: childEnv(t, {
          OFFICE_ROOT: t.officeRoot,
          TOWN_CLONE: ctx.townView, WORLD_CLONE: ctx.worldView,
          SETTLEMENT_CLONE: join(scratch, `sweep-${n}`),
          SETTLEMENT_REPORT: report,
          STATE_LOG_SOURCE: "store",
          ...(since != null ? { SETTLEMENT_SINCE_WINDOW: String(since) } : {}),
          SETTLEMENT_BY_HAND: byHand ? "1" : "0",
          SETTLEMENT_ESCALATE_CRED: join(scratch, "no-credentials-on-purpose"),
          SETTLEMENT_CLEARING_WAIT_S: "180",
          SETTLEMENT_ATTEMPT: "1",
          WORLD2_CLEARING_URL: t.urls.clearing_job,
        }),
      });
      return new Promise((ok) => child.on("exit", (code) => {
        try { closeSync(fd); } catch { /* closed */ }
        ok({ code, out: readFileSync(logPath, "utf8"), report, log: logPath });
      }));
    },
    // the town's date, as the ferry dates a crossing
    today: new Intl.DateTimeFormat("en-CA", { timeZone: t.env.TOWN_TZ ?? "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
    stampKey: t.stampKey,
  };
  return ctx;
}

/**
 * Run the rehearsal against `t` (a target from `targetFromFiles`, or a test's).
 * Answers `{ green, guard, steps: [{ id, title, ok, problems, notes, ms }] }`.
 * Stops at the first red step.
 */
// POS-994: the rehearsal runs as dev: the office modules it loads in this process
// check the town against dev's own pins too, for the run's length.
export async function runRehearsal(t, opts = {}) {
  const before = process.env.TOWN_PINS_DIR;
  if (t.pinsDir) process.env.TOWN_PINS_DIR = t.pinsDir;
  try { return await rehearse(t, opts); }
  finally { if (before === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = before; }
}

async function rehearse(t, { only = null, keep = false, log = () => {}, run = runId() } = {}) {
  const t0 = Date.now();
  const report = { green: false, run, office: t.office, steps: [] };
  const guard = storeGuard({ configuredUrl: t.env.WORLD2_PG_URL, urls: t.urls, source: t.source });
  report.guard = guard.line;
  log(guard.line);
  if (!guard.ok) { report.refused = guard.problems; report.setup_failed = true; return report; }

  const scratch = mkdtempSync(join(tmpdir(), "dev-rehearsal-"));
  const s = await storeClients(t);
  let stub = null;
  let ctx = null;
  try {
    // The second instrument: ask each connection which database it reached.
    for (const role of Object.keys(t.urls)) {
      const [{ db }] = await s.q(role, "SELECT current_database() AS db");
      if (db !== guard.db || db === PROD_DB) throw Object.assign(new Error(`the ${role} connection reached ${db}, not ${guard.db}`), { refusal: true });
    }
    log(`store: every pen (${Object.keys(t.urls).join(", ")}) answers from ${guard.db}`);

    // The GitHub stub, on the port the dev office's env names (loopback only).
    let stubPort = null;
    try {
      const u = new URL(t.env.GITHUB_API_URL ?? "");
      if (["127.0.0.1", "localhost"].includes(u.hostname) && u.port) stubPort = Number(u.port);
    } catch { /* no URL, no stub: the preflight names it */ }
    if (stubPort) {
      const [owner, repo] = String(t.env.POSTMARK_TOWN_REPO ?? "postmark-town/postmark").split("/");
      stub = githubStub({ owner, repo, branch: t.env.POSTMARK_TOWN_BRANCH ?? "main", townClone: t.townClone });
      await stub.listen(stubPort);
      log(`github: the stub answers ${owner}/${repo} on :${stubPort}`);
    }

    ctx = crossingContext({ t, s, db: guard.db, run, scratch, stub, stubPort, log });
    Object.assign(ctx, {
      // a defect the rehearsal measured and names on every run but does not gate on (a ruling or another lane's fix is owed)
      findings: [],
      who: {
        a: `rh-${run}-a`, b: `rh-${run}-b`, house: `rh-${run}-house`,
        // A synthetic GitHub account: above every real id today (~2.4e8) and below 2^31.
        ghId: 2_100_000_000 + (parseInt(run, 36) % 40_000_000), login: `rh-${run}-human`,
        // THE SECOND HOUSE (POS-896): the by-hand road's parcel is the FIRST parcel of a house of its own. A new house holds one parcel
        // (POS-762, src/parcel-room.mjs), so the first house's second claim would be capped; a second house, with its own synthetic account
        // (a band apart from the first's, still below 2^31) and its own run-named handle, claims its first.
        c: `rh-${run}-c`, house2: `rh-${run}-house2`,
        ghId2: 2_140_000_000 + (parseInt(run, 36) % 7_000_000), login2: `rh-${run}-human2`,
      },
      // the rehearsal's ground (parcelAt, parcelAt2) is found by the preflight (rehearsalGround, POS-595)
    });

    for (const step of plan()) {
      if (only && !only.includes(step.id) && step.id !== "preflight") continue;
      const rec = { id: step.id, title: step.title, ok: false, problems: [], notes: [] };
      report.steps.push(rec);
      if (step.pending) { rec.pending = step.pending; rec.ok = true; log(`· ${step.id} PENDING: ${step.pending}`); continue; }
      const s0 = Date.now();
      const f0 = ctx.findings.length;
      log(`· ${step.id}: ${step.title}`);
      let result;
      try { result = await step.run(ctx); }
      catch (e) { rec.problems.push(`the step threw: ${thrown(e)}`); }
      if (!rec.problems.length) {
        try { rec.problems.push(...((await step.check(ctx, result, rec)) ?? [])); }
        catch (e) { rec.problems.push(`the step's check threw: ${thrown(e)}`); }
      }
      rec.findings = ctx.findings.slice(f0);
      for (const f of rec.findings) log(`  FINDING: ${f}`);
      rec.ms = Date.now() - s0;
      rec.ok = rec.problems.length === 0;
      log(`  ${rec.ok ? "green" : "RED"} (${Math.round(rec.ms / 100) / 10} s)${rec.ok ? "" : "\n    " + rec.problems.join("\n    ")}`);
      if (!rec.ok) break;
    }
    report.green = report.steps.length > 0 && report.steps.every((x) => x.ok);
  } catch (e) {
    report.error = String(e?.message ?? e);
    report.setup_failed = Boolean(e?.refusal) || !report.steps.length;
  } finally {
    if (ctx?.settling) await ctx.settling.catch(() => {}); // never leave a settlement running behind the report
    await s.end();
    if (stub) await stub.close();
    if (keep) log(`kept: ${scratch}`);
    else { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* litter in tmp */ } }
    report.ms = Date.now() - t0;
  }
  return report;
}

// ── the report ───────────────────────────────────────────────────────────────

export function renderReport(r) {
  const out = [r.guard ?? "dev-rehearsal: (no guard line)"];
  out.push(`# dev rehearsal ${r.run}: ${r.green ? "GREEN" : "RED"}${r.ms != null ? ` (${Math.round(r.ms / 1000)} s)` : ""}`);
  for (const p of r.refused ?? []) out.push(`  refused: ${p}`);
  if (r.error) out.push(`THE REHEARSAL ${r.setup_failed ? "COULD NOT START" : "TRIPPED"}: ${r.error}`);
  for (const s of r.steps) {
    out.push(`${s.pending ? "…  " : s.ok ? "ok " : "RED"} ${s.id}: ${s.title}${s.ms != null ? ` (${Math.round(s.ms / 100) / 10} s)` : ""}`);
    if (s.pending) out.push(`      PENDING: ${s.pending}`);
    for (const n of s.notes ?? []) out.push(`      note: ${n}`);
    for (const f of s.findings ?? []) out.push(`      FINDING: ${f}`);
    for (const p of s.problems ?? []) out.push(`      ✗ ${p}`);
  }
  const red = r.steps.find((x) => !x.ok);
  out.push(r.green ? "GREEN: one crossing ran end to end through the dev office's doors and the store agreed at every step."
    : red ? `RED at ${red.id}: ${red.problems[0]}` : `RED: ${r.error ?? (r.refused ?? [])[0] ?? "no step ran"}`);
  return out.join("\n");
}

// ── CLI ──────────────────────────────────────────────────────────────────────

const USAGE = "usage: node tools/dev-rehearsal.mjs [--env-file <dev office env>] [--roles-file <pens env>] [--office <base url>] [--user meepo] [--only <step,…>] [--keep] [--json] [--report <file>]";

async function main(argv = process.argv.slice(2)) {
  if (argv.includes("--help") || argv.includes("-h")) { console.log(USAGE); return 0; }
  const known = new Set(["--env-file", "--roles-file", "--office", "--only", "--user", "--keep", "--json", "--report"]);
  for (const a of argv) if (a.startsWith("--") && !known.has(a)) { console.error(`unknown flag ${a}\n${USAGE}`); return 2; }
  const arg = (n, d = null) => { const i = argv.indexOf(n); return i === -1 ? d : argv[i + 1]; };
  const envFile = arg("--env-file", DEFAULT_ENV_FILE);
  if (!existsSync(envFile)) { console.error(`dev-rehearsal: REFUSED, no dev office env file at ${envFile}\n${USAGE}`); return 2; }
  let t;
  try { t = targetFromFiles({ envFile, rolesFile: arg("--roles-file", DEFAULT_ROLES_FILE), office: arg("--office", DEFAULT_OFFICE) }); }
  catch (e) { console.error(`dev-rehearsal: REFUSED, could not read ${envFile}: ${e.code ?? e.message}`); return 2; }
  // NEVER AS ROOT. The dev office's env file is root's (0600), but every write
  // the rehearsal makes on the dev clones must be meepo's: root-owned files there
  // stop the nightly freshen (the 2026-09-22 roll-call row, 1,918 of them). So
  // root reads the two files above and then becomes --user before anything runs.
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    const user = arg("--user");
    if (!user) { console.log("dev-rehearsal: REFUSED, running as root with no --user: pass --user meepo (root reads the env files, then everything runs as that user, so the dev clones never gain root-owned files)"); return 2; }
    try { process.initgroups(user, user); process.setgid(user); process.setuid(user); }
    catch (e) { console.log(`dev-rehearsal: REFUSED, could not become ${user}: ${e.message}`); return 2; }
  }
  const json = argv.includes("--json");
  const only = arg("--only")?.split(",").map((x) => x.trim()).filter(Boolean) ?? null;
  // The guard's line is the first line of output in every mode, --json included (the JSON follows it).
  const report = await runRehearsal(t, { only, keep: argv.includes("--keep"), log: json ? (l) => { if (l.startsWith("dev-rehearsal: ")) console.log(l); } : (l) => console.log(l) });
  const text = renderReport(report);
  const reportPath = arg("--report");
  if (reportPath) writeFileSync(reportPath, (json ? JSON.stringify(report, null, 2) : text) + "\n");
  console.log(json ? JSON.stringify(report, null, 2) : `\n${text}`);
  return report.green ? 0 : report.setup_failed ? 2 : 1;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) main().then((code) => process.exit(code), (e) => { console.error(String(e?.stack ?? e)); process.exit(2); });
