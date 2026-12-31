// world-tool.mjs — THE OFFICE RUNS ONLY THE WORLD CODE IT PINNED, FOR THE TWO NEXT TO THE STORE (POS-1078 /a /c).
//
// Ruled by Darko, 2026-11-16 08:19 EST (POS-1078 /a, "Only the store ones"): the
// rule POS-994 /b made for the town ("Every place the office runs town code next
// to a key or the store, it runs a reviewed, pinned copy, and a mismatch stops
// that part by name", 2026-11-15) holds for the World's `marks-fold.mjs` and
// `consent.mjs`, the two the office runs next to the settlement and snapshot
// writes. The other World modules the office reaches are accepted as they are.
// And (POS-1078 /c, 2026-11-30, "Pin it, and the World waits"): the settlement's
// and the snapshot's own folds at their law_sha are held by the same pins.
//
// ── THE SAME LOADER AS THE TOWN'S ───────────────────────────────────────────
// src/town-tool.mjs's header is the design, and its pieces are reused here: the
// pins are byte-exact copies read at ONE World commit (`tools/world-pins.mjs
// --write`), with every file the two import by a relative path (their closure:
// mark-kind, geometry, claim-instant and the rest), under `src/world-pins/` in
// the World's own layout; `src/world-pins/PINS.json` names the commit and each
// file's blob and closure. `worldTool(world, "marks-fold.mjs")` hashes the
// world's copy of the module and of its whole closure against the pins. Every
// one equal: it returns the PINNED path, which is what loads. Any one different
// or missing: it throws `WorldPinMismatch` naming the file, both blobs and the
// pin's World commit. A copy and not hash-then-load, for the town's reason: the
// clone moves under a running office, and a pinned copy cannot change between
// the check and the load.
//
// ── THE AT RULE: ONE RULE AT EVERY DOOR, KEYED ON THE COMMIT IT READS ───────
// Every reach reads the World at a commit: the blessing's sha, main's sha, a
// snapshot's law_sha, or the clone's HEAD. `worldToolAt(dir, commit, name)`:
//   · the commit IS the pins' World commit or one of its ancestors
//     (`git merge-base --is-ancestor <commit> <pin>`, exit 0): its OWN code runs,
//     as before this rule: the module and its closure from `dir`, each held to
//     git's blob at that commit (a folder edited by hand never runs). A replay of
//     old law at its own commit, and a stale parked draft, run unchanged;
//   · any other commit (after the pin, exit 1, or one git cannot place, 128):
//     through the pins: `dir`'s copy byte-equal to the pins runs the PINNED copy
//     (the same bytes, so the same result); a copy that differs stops by name.
// Never a changed result: a step either computes what it computed before, or stops.
// `worldToolAtHead(clone, name)` is the rule for a working tree: the commit is
// the clone's HEAD, and the working files must be HEAD's blobs (if they differ,
// or HEAD cannot be read, the step stops by name).
//
// ── ONLY AS A LIBRARY ───────────────────────────────────────────────────────
// marks-fold.mjs's own folder is its `ROOT` (join(HERE, "..")): its CLI reads
// and WRITES `ROOT/WORLD/…`, and `snapshotFor` compares WORLD_SNAPSHOT_ROOT with
// it. A pinned copy's ROOT is src/world-pins, so the pinned copy is imported
// for its functions, or run as a child only with every path named and
// `--no-write` (world-branches.mjs § foldedStateAtRef; for a World carrying
// its ground welcomes, the clone and commit its printed frame is read at too,
// `--welcomes-repo`/`--welcomes-at`, POS-2039). Nothing in the office
// sets WORLD_SNAPSHOT_ROOT (POS-1078's lane read src/, world2/, tools/, deploy/).
//
// ── WHAT A STOP SAYS, AND WHERE ─────────────────────────────────────────────
// The error's sentence names the file, both blobs and the World commit, all
// public; never a path on the box. The World folder it read is logged beside it
// (logWorldPinStop), every time a reach stops, so the office's log names it
// whatever the caller does next.
//
// ── A WORLD CHANGE TO A PINNED FILE ─────────────────────────────────────────
// The World waits (POS-1078 /c): a World change to marks-fold.mjs, consent.mjs
// or anything in their closure merges once the live office pins it
// (`node tools/world-pins.mjs --covers <its head>`), and the pin moves in an
// office PR (`tools/world-pins.mjs --write --world <checkout> --ref <commit>`),
// reviewed as office code. A World that runs ahead stops each pinned step by
// name; it never runs unreviewed.

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cloneBlob, gitBlobSha, readPins, relativeImports } from "./town-tool.mjs";

export const WORLD_PIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "world-pins");

/** The World modules the office pins (POS-1078 /a): the two next to the settlement and snapshot writes. Their closure is pinned with them. */
export const WORLD_MODULES = Object.freeze(["marks-fold.mjs", "consent.mjs"]);

// The office suite's World clone sits at test/clone-pins.json's sha, which moves
// on its own schedule, so its helper writes pins for THAT clone
// (test/helpers/world-pins-env.mjs) and names them here. Nothing on the box sets
// it; a root inside the World folder is refused below.
const pinRoot = () => process.env.WORLD_PINS_DIR || WORLD_PIN_ROOT;

const STOPS = "this step stops. A World change to pinned code waits for the office to pin it (tools/world-pins.mjs).";

// WHAT A RESIDENT READS WHEN THE WORLD PIN STOPS A DOOR: the office's own words, the town's
// (town-tool.mjs § PIN_STOP_HINT, POS-568's rule) for the World, under the fixed defect
// `503 world-pin-mismatch`. What differs, the file, both blobs, the World commit and the
// folder, goes to the office's log (§ logWorldPinStop), never into an answer.
export const WORLD_PIN_DEFECT = "world-pin-mismatch";
export const WORLD_PIN_STOP_HINT = "the office runs only World code it has reviewed, and the World's copy of the code this act needs is not the copy the office reviewed, so nothing was written. What differs is in the office's log; the office's next release carries the review.";

// THE STOP CARRIES THE OFFICE'S BOUNCE SHAPE (POS-1078, Jetto 2026-11-30: "every door that can
// surface it answers a fixed office sentence under a fixed defect, 503 world-pin-mismatch …
// never the raw message"). Many doors turn a caught error with a `code` and a `defect` into
// their answer (`{ code: e.code, defect: e.defect, hint: e.hint }`), and some fall back to
// `e.message`: so the stop's own `code`, `defect` and `hint` ARE the answer's, and the named
// sentence lives in `message` alone, for the log. `pinCode` says which stop it is.
function asBounce(e, pinCode) {
  Object.assign(e, { pinCode, code: 503, defect: WORLD_PIN_DEFECT, hint: WORLD_PIN_STOP_HINT });
}

export class WorldPinMismatch extends Error {
  constructor({ file, pinned = null, found = null, worldCommit = null, world = null, reason = null }) {
    super(reason
      ? `the World's ${file}: ${reason}: ${STOPS}`
      : `the World's ${file} is not the copy the office pinned ` +
        `(pinned ${String(pinned).slice(0, 12)} from world ${String(worldCommit).slice(0, 12)}; ` +
        `${found ? `the World holds ${found.slice(0, 12)}` : "the World has no such file"}): ${STOPS}`);
    this.name = "WorldPinMismatch";
    asBounce(this, "WORLD_PIN_MISMATCH");
    Object.assign(this, { file, pinned, found, worldCommit, world });
  }
}

export class WorldToolUnpinned extends Error {
  constructor(file, root) {
    super(`the World's ${file} is not in the office's World pins: the office runs no World code next to the store that it has not pinned (POS-1078)`);
    this.name = "WorldToolUnpinned";
    asBounce(this, "WORLD_TOOL_UNPINNED");
    Object.assign(this, { file, root });
  }
}

/** Did the World pin stop this (a mismatch, or a module the office never pinned)? */
export const isWorldPinStop = (e) => e?.pinCode === "WORLD_PIN_MISMATCH" || e?.pinCode === "WORLD_TOOL_UNPINNED";

/** The answer a door gives for a World pin stop, after logging what differs: `{ code: 503, defect, hint }`. */
export function worldPinStopAnswer(e) {
  logWorldPinStop(e);
  return { code: 503, defect: WORLD_PIN_DEFECT, hint: WORLD_PIN_STOP_HINT };
}

/**
 * A READ's segment that the World pin stopped: `unavailable` is this object, the town's read shape (queries.mjs: `unavailable:
 * { defect: "town-pin-mismatch", hint }`) with the 503, so the segment never reads as "the record did not answer" and the
 * other segments still answer. `null` when `e` is no World pin stop (the caller keeps its own words).
 */
export const worldPinUnavailable = (e) => (isWorldPinStop(e) ? worldPinStopAnswer(e) : null);

const relOf = (name) => (name.includes("/") ? name : `tools/${name}`);

/**
 * The pinned path of the World's `tools/<name>`, after the copy in `world` of it
 * and of its whole closure are found equal to the pins. Throws WorldPinMismatch
 * or WorldToolUnpinned; never returns a path into `world`.
 */
export function worldTool(world, name, { root = pinRoot() } = {}) {
  if (!world) throw new Error(`worldTool(${name}): no World folder was named`);
  const inside = relative(resolve(world), resolve(root));
  if (!inside.startsWith("..") && !isAbsolute(inside)) {
    throw new Error(`worldTool(${name}): the pins (${root}) are inside the World folder (${world}); the office never checks World code against the World's own folder`);
  }
  const pins = readPins(root);
  const rel = relOf(name);
  const entry = pins.files[rel];
  if (!entry) throw new WorldToolUnpinned(rel, root);
  for (const file of [rel, ...entry.closure]) {
    const pinned = pins.files[file]?.blob;
    if (!pinned) throw new WorldToolUnpinned(file, root);
    const found = cloneBlob(join(world, file));
    if (found !== pinned) throw new WorldPinMismatch({ file, pinned, found, worldCommit: pins.world_commit, world });
  }
  return join(root, rel);
}

// ── the at rule ─────────────────────────────────────────────────────────────
// refs/replace never answers for the World's history here (the town's rule, Truey's review of #1065; Rivet's P2a on #1281:
// every git call that names the pins' World, here, in tools/world-pins.mjs and in world-branches' materialise and peel paths,
// runs with replacements off, so a replace ref can never stand a pin-equal commit in for a later, differing one).
export const gitEnvNoReplace = () => ({ ...process.env, GIT_NO_REPLACE_OBJECTS: "1" });
const GIT_ENV = gitEnvNoReplace;

// ── A COMMIT'S ANSWERS ARE KEPT (Jetto's review of POS-1078, 2026-11-30) ─────
// The at rule sits under hot reads (the stances read, the doorstep's stances
// segment, every mark act's engine), and each call asked git the same questions
// again: what commit a sha names, whether it is inside the pins' history, and a
// blob per closure file (about a dozen spawns a load, measured in the PR). What a
// COMMIT holds never changes, so those answers are kept per (repository, sha,
// pins' commit): the ancestry verdict, and the commit's tools/ blobs from ONE
// `git ls-tree`. What is never kept: a failure (git could not tell, exit 128, or
// a read that failed is asked again next time), a moving ref's answer (HEAD, a
// branch or a tag is resolved every call; only a full sha's commit is kept), and
// the folder's own bytes, which are hashed on every call (that is what catches a
// folder edited after its commit was read).
const KEPT_MAX = 512;
const kept = { commit: new Map(), ancestry: new Map(), blobs: new Map() };
const keep = (m, k, v) => { if (m.size >= KEPT_MAX) m.delete(m.keys().next().value); m.set(k, v); return v; };
const repoKey = (gitRepo) => resolve(String(gitRepo));
const FULL_SHA = /^[0-9a-f]{40}$/;
/** Tests only: forget every kept answer. */
export function forgetWorldGitAnswers() { for (const m of Object.values(kept)) m.clear(); }

/** The commit `ref` names in `gitRepo`, or null when git cannot name one. Kept only for a full sha (a ref moves). */
export function worldCommitOf(gitRepo, ref) {
  const key = FULL_SHA.test(String(ref)) ? `${repoKey(gitRepo)}\0${ref}` : null;
  if (key && kept.commit.has(key)) return kept.commit.get(key);
  const r = spawnSync("git", ["-C", String(gitRepo), "rev-parse", "--verify", "-q", `${ref}^{commit}`], { encoding: "utf8", env: GIT_ENV() });
  const sha = r.status === 0 ? r.stdout.trim() : null;
  return key && sha ? keep(kept.commit, key, sha) : sha;
}

/** The `git merge-base --is-ancestor` exit for <sha> → the pins' World commit: 0 inside the review, 1 after it, 128 git could not tell. 0 and 1 are kept per (repository, sha, pins' commit); 128 never. */
export function ancestorOfWorldPin(gitRepo, sha, { root = pinRoot() } = {}) {
  const pin = readPins(root).world_commit;
  const key = `${repoKey(gitRepo)}\0${sha}\0${pin}`;
  if (kept.ancestry.has(key)) return kept.ancestry.get(key);
  const r = spawnSync("git", ["-C", String(gitRepo), "merge-base", "--is-ancestor", String(sha), String(pin)], { stdio: "ignore", env: GIT_ENV() });
  const status = r.status ?? 128;
  return status === 0 || status === 1 ? keep(kept.ancestry, key, status) : status;
}

/** The `git merge-base --is-ancestor` exit for <sha> → <descendant> in `gitRepo`, replacements off: 0 it has reached it, 1 it has not, 128 git could not tell (a commit this clone has not fetched). Never kept: asked rarely (world.mjs § journalWithdraw, a waiting mark's proof, POS-2054). */
export function worldCommitReaches(gitRepo, sha, descendant) {
  const r = spawnSync("git", ["-C", String(gitRepo), "merge-base", "--is-ancestor", String(sha), String(descendant)], { stdio: "ignore", env: GIT_ENV() });
  return r.status ?? 128;
}

/** Every blob under tools/ at <sha> (path → blob), from one `git ls-tree`, kept per (repository, sha); null when git could not answer (asked again next time). */
function toolsBlobsAt(gitRepo, sha) {
  const key = `${repoKey(gitRepo)}\0${sha}`;
  if (kept.blobs.has(key)) return kept.blobs.get(key);
  const r = spawnSync("git", ["-C", String(gitRepo), "ls-tree", "-r", "-z", String(sha), "--", "tools/"], { encoding: "utf8", env: GIT_ENV(), maxBuffer: 1 << 26 });
  if (r.status !== 0) return null;
  const map = new Map();
  for (const entry of r.stdout.split("\0").filter(Boolean)) {
    const tab = entry.indexOf("\t");
    const [, type, blob] = entry.slice(0, tab).split(" ");
    if (type === "blob") map.set(entry.slice(tab + 1), blob);
  }
  return keep(kept.blobs, key, map);
}

function blobAt(gitRepo, sha, path) {
  // under tools/ (every file the two modules' closures hold): the commit's kept listing, where absent means absent
  if (path.startsWith("tools/") && FULL_SHA.test(String(sha))) {
    const map = toolsBlobsAt(gitRepo, sha);
    if (map) return map.get(path) ?? null;
  }
  const r = spawnSync("git", ["-C", String(gitRepo), "rev-parse", "--verify", "-q", `${sha}:${path}`], { encoding: "utf8", env: GIT_ENV() });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Holds `dir`'s copy of <rel> and its relative-import closure to git's blobs at <sha>; throws WorldPinMismatch naming the first that differs. */
function heldToCommit(dir, gitRepo, sha, rel) {
  const seen = new Set();
  const walk = (p) => {
    if (seen.has(p)) return;
    seen.add(p);
    const at = join(dir, p);
    // node imports by REAL path, so a symlinked module's own imports would resolve outside the folder checked here
    if (existsSync(at) && lstatSync(at).isSymbolicLink()) {
      throw new WorldPinMismatch({ file: p, pinned: blobAt(gitRepo, sha, p) ?? "(absent at that commit)", found: "a symlink", worldCommit: sha, world: dir });
    }
    const want = blobAt(gitRepo, sha, p);
    const found = existsSync(at) ? gitBlobSha(readFileSync(at)) : null;
    // Absent at the commit AND in the folder: nothing of it can run, so its import fails as it always did (a law with no
    // consent.mjs reads as "none", as before this rule). Never a stop: the commit's own code is exactly what is there.
    if (!want && found === null) return;
    if (!want || found !== want) throw new WorldPinMismatch({ file: p, pinned: want ?? "(absent at that commit)", found, worldCommit: sha, world: dir });
    for (const d of relativeImports(p, readFileSync(at, "utf8"))) walk(d);
  };
  walk(rel);
}

/**
 * The path to load for the World's `tools/<name>` read at <commit> from `dir` (the folder holding that commit's
 * `tools/`; `gitRepo` the repository that can answer for the commit, default `dir`). Inside the pins' history:
 * `dir`'s own file, held to git's blobs at that commit. Otherwise: the pinned path, checked as worldTool checks it.
 */
export function worldToolAt(dir, commit, name, { gitRepo = dir, root = pinRoot() } = {}) {
  if (!commit) throw new Error(`worldToolAt(${name}): no commit was named for the World at ${dir}`);
  const rel = relOf(name);
  const sha = worldCommitOf(gitRepo, commit);
  // FAIL CLOSED ON A COMMIT GIT CANNOT NAME (Rivet's delta review on #1281): a folder claimed under a commit no one can resolve
  // can be held to nothing, so it never reaches the pins' byte compare on its claim alone; it stops by name. (A RESOLVED commit
  // whose ancestry git cannot tell, exit 128, still goes to the byte compare below, after being held to its own blobs.)
  if (!sha) throw new WorldPinMismatch({ file: rel, world: dir, reason: `git cannot name the commit ${String(commit).slice(0, 40)} this folder is claimed to be` });
  if (ancestorOfWorldPin(gitRepo, sha, { root }) === 0) {
    heldToCommit(dir, gitRepo, sha, rel);
    return join(dir, rel);
  }
  // THE LATER BRANCH HOLDS THE FOLDER TO ITS OWN COMMIT FIRST (Rivet's P2a on #1281): a folder materialised under the named
  // commit's key (a cached one included, built by any process) must BE that commit's bytes before it is compared with the pins,
  // or a pin-equal folder could stand in for a later, differing commit. Then the pins.
  heldToCommit(dir, gitRepo, sha, rel);
  return worldTool(dir, name, { root });
}

/**
 * worldToolAt for a working tree: the commit is the clone's HEAD, and its working files must be HEAD's blobs.
 * THE BYTES CHECKED ARE THE BYTES LOADED (Truey's F4 on #1281): a working tree moves under a running office (the write pen
 * parks the shared clone on draft branches), so with a `materialize(repo, sha, subdir)` (world-branches § materializeAtRef)
 * the first branch hands back HEAD's tools/ materialised BY SHA, an immutable folder held to git's blobs, never the live
 * tree. Where that materialisation fails, the working files (held just above) load, as before this rule.
 */
export function worldToolAtHead(clone, name, { root = pinRoot(), materialize = null } = {}) {
  const rel = relOf(name);
  const sha = worldCommitOf(clone, "HEAD");
  if (!sha) throw new WorldPinMismatch({ file: rel, reason: "git cannot name the commit its working tree stands on", world: clone });
  heldToCommit(clone, clone, sha, rel);
  if (ancestorOfWorldPin(clone, sha, { root }) !== 0) return worldTool(clone, name, { root });
  if (!materialize) return join(clone, rel);
  let dir;
  try { dir = materialize(clone, sha, "tools"); } catch { return join(clone, rel); }
  heldToCommit(dir, clone, sha, rel);
  return join(dir, rel);
}

// ── saying the stop ─────────────────────────────────────────────────────────
// THE STOP IS SAID BY NAME, WHATEVER THE CALLER DOES NEXT. Some reaches turn any
// failed load into their own "engine unavailable" path (a door's safe read, a
// fail-closed gate). A pin stop is logged here, every time, as the town's
// pinStopHint logs each stop, so the office's log names it in every case; the
// caller then stops that step as it stops for an engine it cannot load.
/** Logs a pin stop's own sentence and the World folder it read; anything else is left to its caller. */
export function logWorldPinStop(e) {
  if (!isWorldPinStop(e) || e.said === true) return;   // once per stop: the loader says it, a door's answer does not say it again (Truey's nit on #1281)
  e.said = true;
  console.error(`[world-tool] ${e.message}${e.world ? ` (the World read at ${e.world})` : ""}`);
}

const said = (fn) => { try { return fn(); } catch (e) { logWorldPinStop(e); throw e; } };

/** worldTool, with a pin stop logged by name before it is thrown. */
export const worldToolSaid = (world, name, opts) => said(() => worldTool(world, name, opts));
/** worldToolAt, with a pin stop logged by name before it is thrown. */
export const worldToolAtSaid = (dir, commit, name, opts) => said(() => worldToolAt(dir, commit, name, opts));
/** worldToolAtHead, with a pin stop logged by name before it is thrown. */
export const worldToolAtHeadSaid = (clone, name, opts) => said(() => worldToolAtHead(clone, name, opts));

/** `import()` of the pinned World module, checked as worldTool checks it. */
export async function importWorldTool(world, name, opts) {
  return import(pathToFileURL(worldToolSaid(world, name, opts)).href);
}
/** `import()` under the at rule (worldToolAt). */
export async function importWorldToolAt(dir, commit, name, opts) {
  return import(pathToFileURL(worldToolAtSaid(dir, commit, name, opts)).href);
}
/** `import()` under the at rule for a working tree (worldToolAtHead). */
export async function importWorldToolAtHead(clone, name, opts) {
  return import(pathToFileURL(worldToolAtHeadSaid(clone, name, opts)).href);
}
