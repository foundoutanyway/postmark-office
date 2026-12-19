// world-tool.test.mjs — the office runs only the World code it pinned, for the two next to the store (POS-1078 /a).
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/world-tool.test.mjs
//
// LAW (Darko, POS-1078 /a, 2026-11-16, "Only the store ones"; the rule it extends,
// POS-994 /b, 2026-11-15): "Every place the office runs town code next to a key or
// the store, it runs a reviewed, pinned copy, and a mismatch stops that part by name."
// Held here:
//   · a World folder equal to the pins loads the PINNED file; one that differs in the
//     module or anywhere in its closure stops, naming the file;
//   · the falsifier: a World that changes only AFTER the check never runs;
//   · the office's own pins are whole (marks-fold, consent, their closure) and equal
//     to the World at their commit;
//   · the control: the pinned copy and the clone's copy compute the same fold.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { gitBlobSha, readPins } from "../src/town-tool.mjs";
import { WORLD_MODULES, WORLD_PIN_ROOT, WORLD_PIN_STOP_HINT, WorldPinMismatch, WorldToolUnpinned, importWorldTool, isWorldPinStop, worldTool, worldToolAt, worldToolAtHead, ancestorOfWorldPin, forgetWorldGitAnswers } from "../src/world-tool.mjs";
import { checkWorldPins, collectWorld, coverage, worldManifest } from "../tools/world-pins.mjs";
import { materializeAtRef } from "../src/world-branches.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LAW = '"a mismatch stops that part by name" (POS-994 /b, extended to marks-fold and consent by POS-1078 /a)';

// A tiny World: the two modules, a closure file, and the office's pins of them.
function fixture(files) {
  const base = tempDir("world-tool-");
  const world = join(base, "world"), pins = join(base, "pins");
  const write = (dir, p, text) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); };
  for (const [p, text] of Object.entries(files)) { write(world, p, text); write(pins, p, text); }
  const read = (p) => Buffer.from(files[p]);
  writeFileSync(join(pins, "PINS.json"), JSON.stringify(worldManifest(collectWorld(read), { worldCommit: "d".repeat(40), readAt: "2026-11-30T00:00:00Z" })));
  return { base, world, pins, write, done: () => rmSync(base, { recursive: true, force: true }) };
}

const WORLD = {
  "tools/marks-fold.mjs": 'import { ring } from "./geometry.mjs";\nimport { word } from "./consent.mjs";\nexport const who = "pinned";\nexport const r = ring;\nexport const w = word;\n',
  "tools/consent.mjs": 'import { ring } from "./geometry.mjs";\nexport const word = "yes";\nexport const r = ring;\n',
  "tools/geometry.mjs": 'export const ring = "square";\n',
};

test("a World equal to the pins returns the PINNED path, never the World's", () => {
  const f = fixture(WORLD);
  try {
    for (const m of WORLD_MODULES) {
      const p = worldTool(f.world, m, { root: f.pins });
      assert.equal(p, join(f.pins, "tools", m));
      assert.ok(!resolve(p).startsWith(resolve(f.world)));
    }
  } finally { f.done(); }
});

test("marks-fold itself differs by one byte: the step stops, naming the file and both blobs", () => {
  const f = fixture(WORLD);
  try {
    f.write(f.world, "tools/marks-fold.mjs", WORLD["tools/marks-fold.mjs"] + " ");
    assert.throws(() => worldTool(f.world, "marks-fold.mjs", { root: f.pins }), (e) =>
      e instanceof WorldPinMismatch && e.pinCode === "WORLD_PIN_MISMATCH" && e.file === "tools/marks-fold.mjs" &&
      // the answer's shape rides the error (POS-1078 /c): any door that answers a caught error's code, defect and hint answers these
      e.code === 503 && e.defect === "world-pin-mismatch" && e.hint === WORLD_PIN_STOP_HINT && !e.hint.includes("tools/") &&
      e.pinned === gitBlobSha(Buffer.from(WORLD["tools/marks-fold.mjs"])) && /this step stops/.test(e.message) &&
      /tools\/world-pins\.mjs/.test(e.message) && isWorldPinStop(e), LAW);
  } finally { f.done(); }
});

test("a file in the closure differs (geometry): both modules that reach it stop on THAT file", () => {
  const f = fixture(WORLD);
  try {
    f.write(f.world, "tools/geometry.mjs", 'export const ring = "round";\n');
    for (const m of WORLD_MODULES) assert.throws(() => worldTool(f.world, m, { root: f.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/geometry.mjs", LAW);
  } finally { f.done(); }
});

test("consent differs: consent stops, and so does marks-fold, which imports it", () => {
  const f = fixture(WORLD);
  try {
    f.write(f.world, "tools/consent.mjs", WORLD["tools/consent.mjs"].replace('"yes"', '"no"'));
    for (const m of WORLD_MODULES) assert.throws(() => worldTool(f.world, m, { root: f.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/consent.mjs", LAW);
  } finally { f.done(); }
});

test("a World without a closure file stops too, saying so", () => {
  const f = fixture(WORLD);
  try {
    rmSync(join(f.world, "tools", "geometry.mjs"));
    assert.throws(() => worldTool(f.world, "consent.mjs", { root: f.pins }), (e) => e instanceof WorldPinMismatch && e.found === null && /has no such file/.test(e.message));
  } finally { f.done(); }
});

test("a module the office never pinned is refused by name (walk.mjs is accepted as it is, never through this loader)", () => {
  const f = fixture(WORLD);
  try {
    assert.throws(() => worldTool(f.world, "walk.mjs", { root: f.pins }), (e) => e instanceof WorldToolUnpinned && e.file === "tools/walk.mjs" && isWorldPinStop(e));
  } finally { f.done(); }
});

test("pins inside the World folder are refused: the World never vouches for itself", () => {
  const f = fixture(WORLD);
  try {
    assert.throws(() => worldTool(f.world, "marks-fold.mjs", { root: join(f.world, "tools") }), /inside the World folder/);
    assert.throws(() => worldTool(f.world, "marks-fold.mjs", { root: f.world }), /inside the World folder/);
  } finally { f.done(); }
});

test("FALSIFIER: the World changes after the check, and its code never runs", async () => {
  const f = fixture(WORLD);
  const marker = join(f.base, "the-world-ran");
  try {
    const checked = worldTool(f.world, "marks-fold.mjs", { root: f.pins });
    // A World PR lands between the check and the load: the World's module now
    // writes a marker the moment it is evaluated.
    f.write(f.world, "tools/marks-fold.mjs",
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "ran");\nexport const who = "world";\n`);
    const mod = await import(pathToFileURL(checked).href);
    assert.equal(mod.who, "pinned");
    assert.equal(mod.r, "square", "the closure loaded is the pinned one too");
    assert.equal(existsSync(marker), false, "the World's code ran");
    await assert.rejects(importWorldTool(f.world, "marks-fold.mjs", { root: f.pins }), WorldPinMismatch);
    assert.equal(existsSync(marker), false, "the World's code ran");
  } finally { f.done(); }
});

// ── THE OFFICE'S OWN PINS ───────────────────────────────────────────────────

test("the office's World pins are whole: marks-fold and consent, every byte its blob, every closure pinned", () => {
  assert.deepEqual(checkWorldPins(WORLD_PIN_ROOT), []);
  const pins = readPins(WORLD_PIN_ROOT);
  assert.deepEqual([...WORLD_MODULES], ["marks-fold.mjs", "consent.mjs"], "the ruled two, and only those (POS-1078 /a)");
  for (const m of WORLD_MODULES) assert.ok(pins.files[`tools/${m}`], `tools/${m} is not pinned`);
  assert.match(pins.world_commit, /^[0-9a-f]{40}$/);
  // geometry is in the closure (marks-fold and consent both import it): pinned as closure, not as a module
  assert.ok(pins.files["tools/marks-fold.mjs"].closure.includes("tools/geometry.mjs"));
  assert.ok(pins.files["tools/consent.mjs"].closure.includes("tools/geometry.mjs"));
});

test("the office's World pins equal the World at their commit (when the World clone holds that commit)", (t) => {
  const clone = join(ROOT, "world-clone");
  const { world_commit } = readPins(WORLD_PIN_ROOT);
  let have = false;
  try { execFileSync("git", ["-C", clone, "cat-file", "-e", `${world_commit}^{commit}`], { stdio: "ignore" }); have = true; } catch { /* below */ }
  if (!have) return t.skip(`the World clone does not hold the pins' commit ${world_commit.slice(0, 12)} (tools/world-pins.mjs --check --world <a clone that does> holds it)`);
  const worldBlob = (c, p) => { try { return execFileSync("git", ["-C", clone, "rev-parse", `${c}:${p}`]).toString().trim(); } catch { return null; } };
  assert.deepEqual(checkWorldPins(WORLD_PIN_ROOT, { worldBlob }), []);
  // and the closure is the whole closure the World's own imports name, read at that commit
  const files = collectWorld((p) => execFileSync("git", ["-C", clone, "show", `${world_commit}:${p}`]));
  assert.deepEqual(Object.keys(readPins(WORLD_PIN_ROOT).files).sort(), [...files.keys()].sort());
});

test("CONTROL: with the clone equal to the pins, the pinned and the clone's marks-fold fold the same input to the same world", async (t) => {
  const clone = join(ROOT, "world-clone");
  if (!existsSync(join(clone, "tools", "marks-fold.mjs"))) return t.skip("no World clone beside the office");
  // the suite's pins (WORLD_PINS_DIR, world-pins-env.mjs) are the clone's own; the loader must answer the pinned path
  const pinned = await importWorldTool(clone, "marks-fold.mjs");
  const own = await import(pathToFileURL(join(clone, "tools", "marks-fold.mjs")).href);
  assert.notEqual(pinned, own, "two module instances: the comparison is not of one binding with itself");
  const all = own.loadMarks(join(clone, "WORLD", "marks"));
  assert.ok(all.length > 10, `the clone's marks load (${all.length})`);
  // a slice keeps two real folds cheap (the whole clone takes ~10 s a fold); the same slice goes to both
  const marks = all.slice(0, 250);
  const terrain = JSON.parse(readFileSync(join(clone, "WORLD", "skeleton.json"), "utf8"));
  const input = () => ({ marks: structuredClone(marks), terrain, stakes: [] });
  const a = pinned.fold(input()), b = own.fold(input());
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(JSON.stringify(a).length > 10000, "the fold answered a world, not an empty one");
  assert.deepEqual(pinned.loadMarks(join(clone, "WORLD", "marks")).map((m) => m.id), all.map((m) => m.id), "the pinned loader reads the same marks");
});

// ── THE AT RULE (POS-1078 /c, Darko 2026-11-30: "Pin it, and the World waits") ──────────────────────────────────────────
// LAW: a commit inside the pins' history runs its own code at that commit, held to git's blobs; a later commit runs the
// pinned copy when its closure is byte-equal; a closure that differs stops by name. Never a changed result.
// The fixture's history: A (an OLDER engine: marks-fold differs from the pin) → P (the pins' commit) → C (after P, the
// closure untouched) → D (after P, geometry changed).

const ENV = { ...process.env, GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@invalid", GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@invalid" };
function history() {
  const base = tempDir("world-at-");
  const repo = join(base, "world"), pins = join(base, "pins");
  const g = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trim();
  mkdirSync(repo, { recursive: true });
  g("init", "-q", "-b", "main"); g("config", "core.autocrlf", "false");
  const put = (files) => { for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(repo, p)), { recursive: true }); writeFileSync(join(repo, p), text); } g("add", "-A"); };
  const commit = (m) => { g("commit", "-q", "-m", m); return g("rev-parse", "HEAD"); };
  put({ ...WORLD, "tools/marks-fold.mjs": WORLD["tools/marks-fold.mjs"].replace('"pinned"', '"older"') });
  const A = commit("A: an older engine");
  put(WORLD); const P = commit("P: the pins' commit");
  put({ "WORLD/notes.md": "after the pin\n" }); const C = commit("C: after, closure untouched");
  put({ "tools/geometry.mjs": 'export const ring = "round";\n' }); const D = commit("D: after, geometry changed");
  const files = collectWorld((p) => execFileSync("git", ["-C", repo, "show", `${P}:${p}`]));
  for (const [p, { bytes }] of files) { mkdirSync(dirname(join(pins, p)), { recursive: true }); writeFileSync(join(pins, p), bytes); }
  writeFileSync(join(pins, "PINS.json"), JSON.stringify(worldManifest(files, { worldCommit: P, readAt: "2026-11-30T00:00:00Z" })));
  const at = (sha) => { g("checkout", "-q", "--detach", sha); return repo; };   // the working tree stands at <sha>
  return { base, repo, pins, A, P, C, D, at, g };
}

test("AT RULE, branch 1: a commit INSIDE the pins' history (an ancestor) runs its OWN code, even where it differs from the pin", () => {
  const h = history();
  const p = worldToolAt(h.at(h.A), h.A, "marks-fold.mjs", { root: h.pins });
  assert.equal(p, join(h.repo, "tools", "marks-fold.mjs"), "the older engine's own file, not the pin's");
  assert.match(readFileSync(p, "utf8"), /"older"/);
  assert.equal(worldToolAt(h.at(h.P), h.P, "marks-fold.mjs", { root: h.pins }), join(h.repo, "tools", "marks-fold.mjs"), "the pins' own commit is inside too");
});

test("AT RULE, branch 1: held to git's blobs at that commit: a folder edited by hand never runs", () => {
  const h = history();
  h.at(h.A);
  writeFileSync(join(h.repo, "tools", "geometry.mjs"), 'export const ring = "edited";\n');
  assert.throws(() => worldToolAt(h.repo, h.A, "marks-fold.mjs", { root: h.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/geometry.mjs" && e.worldCommit === h.A);
});

test("AT RULE, branch 2: a LATER commit whose closure is byte-equal runs the PINNED copy (the same bytes)", () => {
  const h = history();
  const p = worldToolAt(h.at(h.C), h.C, "marks-fold.mjs", { root: h.pins });
  assert.equal(p, join(h.pins, "tools", "marks-fold.mjs"));
  assert.equal(gitBlobSha(readFileSync(p)), gitBlobSha(readFileSync(join(h.repo, "tools", "marks-fold.mjs"))), "the same bytes as the commit's own");
});

test("AT RULE, branch 3: a LATER commit whose closure differs STOPS by name (the old code ran it)", () => {
  const h = history();
  for (const m of WORLD_MODULES) {
    assert.throws(() => worldToolAt(h.at(h.D), h.D, m, { root: h.pins }), (e) =>
      e instanceof WorldPinMismatch && e.file === "tools/geometry.mjs" && isWorldPinStop(e) && /this step stops/.test(e.message), LAW);
  }
});

test("AT RULE, branch 1: a module ABSENT at the commit and in the folder (an old law with no consent.mjs) is no stop: its import fails as before", async () => {
  const base = tempDir("world-at-absent-");
  const repo = join(base, "world"), pins = join(base, "pins");
  const g = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trim();
  mkdirSync(join(repo, "tools"), { recursive: true });
  g("init", "-q", "-b", "main");
  writeFileSync(join(repo, "tools", "marks-fold.mjs"), "export const who = \"old\";\n");
  g("add", "-A"); g("commit", "-q", "-m", "a law before consent.mjs");
  const sha = g("rev-parse", "HEAD");
  mkdirSync(join(pins, "tools"), { recursive: true });
  writeFileSync(join(pins, "tools", "marks-fold.mjs"), "export const who = \"old\";\n");
  writeFileSync(join(pins, "PINS.json"), JSON.stringify({ world_commit: sha, files: { "tools/marks-fold.mjs": { blob: gitBlobSha(Buffer.from("export const who = \"old\";\n")), closure: [] } } }));
  const p = worldToolAt(repo, sha, "consent.mjs", { root: pins });
  assert.equal(p, join(repo, "tools", "consent.mjs"), "the commit's own (absent) file, not a stop");
  await assert.rejects(import(pathToFileURL(p).href), (e) => e.code === "ERR_MODULE_NOT_FOUND" && !isWorldPinStop(e));
});

// ── A COMMIT'S ANSWERS ARE KEPT, AND ONLY A COMMIT'S (Jetto's review of POS-1078, 2026-11-30) ──────────────────────────────

test("KEPT: a warm call asks git nothing (the ancestry verdict, the commit's blobs and a full sha's commit are kept)", async () => {
  const h = history();
  forgetWorldGitAnswers();
  const { createRequire, syncBuiltinESMExports } = await import("node:module");
  const cp = createRequire(import.meta.url)("node:child_process");
  const real = cp.spawnSync;
  let spawns = 0;
  cp.spawnSync = function (...a) { spawns++; return real.apply(this, a); };
  syncBuiltinESMExports();
  try {
    h.at(h.A);
    worldToolAt(h.repo, h.A, "marks-fold.mjs", { root: h.pins });
    const cold = spawns;
    spawns = 0;
    for (let i = 0; i < 5; i++) worldToolAt(h.repo, h.A, "marks-fold.mjs", { root: h.pins });
    assert.ok(cold > 0, `the first call asked git (${cold})`);
    assert.equal(spawns, 0, `five warm calls asked git ${spawns} time(s)`);
  } finally { cp.spawnSync = real; syncBuiltinESMExports(); }
});

test("KEPT, NEVER A FAILURE: 'git could not tell' (128) is asked again, and answers once the repository can", () => {
  const h = history();
  forgetWorldGitAnswers();
  // a repository holding A but not P, the pins' commit
  const other = join(h.base, "partial");
  mkdirSync(other);
  const o = (...a) => execFileSync("git", ["-C", other, ...a], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trim();
  o("init", "-q", "-b", "main");
  o("fetch", "-q", h.repo, `${h.A}:refs/heads/a`);
  assert.equal(ancestorOfWorldPin(other, h.A, { root: h.pins }), 128, "the pins' commit is not here: git cannot tell");
  o("fetch", "-q", h.repo, `${h.P}:refs/heads/p`);
  assert.equal(ancestorOfWorldPin(other, h.A, { root: h.pins }), 0, "asked again, and now inside: 128 was never kept");
});

test("KEPT, NEVER ANOTHER SHA'S: two commits of one repository each answer with their own blobs and their own verdict", () => {
  const h = history();
  forgetWorldGitAnswers();
  // P's blobs are kept first; a folder of P's bytes then claimed as A (whose marks-fold differs) must still be held to A's
  assert.equal(worldToolAt(h.at(h.P), h.P, "marks-fold.mjs", { root: h.pins }), join(h.repo, "tools", "marks-fold.mjs"));
  assert.throws(() => worldToolAt(h.repo, h.A, "marks-fold.mjs", { root: h.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/marks-fold.mjs" && e.worldCommit === h.A);
  // and C's verdict (after the pin) is not D's: D still stops on its geometry
  assert.equal(worldToolAt(h.at(h.C), h.C, "marks-fold.mjs", { root: h.pins }), join(h.pins, "tools", "marks-fold.mjs"));
  assert.throws(() => worldToolAt(h.at(h.D), h.D, "marks-fold.mjs", { root: h.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/geometry.mjs");
});

test("KEPT, BUT THE FOLDER IS HASHED EVERY CALL: an edit after the commit's answers were kept still stops", () => {
  const h = history();
  forgetWorldGitAnswers();
  h.at(h.A);
  worldToolAt(h.repo, h.A, "marks-fold.mjs", { root: h.pins });   // A's answers are now kept
  writeFileSync(join(h.repo, "tools", "geometry.mjs"), 'export const ring = "edited after";\n');
  assert.throws(() => worldToolAt(h.repo, h.A, "marks-fold.mjs", { root: h.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/geometry.mjs");
});

// ── RIVET'S P2a ON #1281: REPLACEMENT OBJECTS ───────────────────────────────────────────────────────────────────────────────
// LAW (POS-1078 /c): "a later commit runs the pinned copy when its closure is byte-equal, and stops by name when not". A replace ref
// (`git replace D P`) or a folder cached under D's key holding P's bytes must never make a later, DIFFERING D read as pin-equal P.

test("P2a: a folder of the pins' bytes claimed as a later, differing commit (a cached folder under D's key) stops: it is held to D's real blobs first", () => {
  const h = history();
  forgetWorldGitAnswers();
  h.at(h.P);   // the working tree holds P's bytes, pin-equal
  assert.throws(() => worldToolAt(h.repo, h.D, "marks-fold.mjs", { root: h.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/geometry.mjs" && e.worldCommit === h.D,
    "a later commit's folder must be that commit's bytes before it is compared with the pins");
});

test("P2a: a replace ref that swaps a later, differing D for pin-equal P: lawEngineAt stops for D, and --covers says D is not covered", async () => {
  const h = history();
  forgetWorldGitAnswers();
  execFileSync("git", ["-C", h.repo, "replace", h.D, h.P], { env: ENV, stdio: "ignore" });
  const before = process.env.WORLD_PINS_DIR;
  process.env.WORLD_PINS_DIR = h.pins;
  try {
    const { lawEngineAt } = await import("../src/world-settlement.mjs");
    await assert.rejects(lawEngineAt(h.repo, h.D), (e) => isWorldPinStop(e) && e.file === "tools/geometry.mjs", "the settlement's engine at D is D's real code, which differs");
    // the control: P itself, in the same repository, still runs (its own code)
    assert.equal(typeof (await lawEngineAt(h.repo, h.P)).engine.who, "string");
  } finally { if (before === undefined) delete process.env.WORLD_PINS_DIR; else process.env.WORLD_PINS_DIR = before; }
  // --covers, against an office whose pins are P's
  const office = join(h.base, "office-p2a");
  mkdirSync(join(office, "src", "world-pins"), { recursive: true });
  const o = (...a) => execFileSync("git", ["-C", office, ...a], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trim();
  o("init", "-q", "-b", "main");
  writeFileSync(join(office, "src", "world-pins", "PINS.json"), readFileSync(join(h.pins, "PINS.json"), "utf8"));
  o("add", "-A"); o("commit", "-q", "-m", "pins at P");
  const { main } = await import("../tools/world-pins.mjs");
  const said = [];
  const [log, err] = [console.log, console.error];
  console.log = (...a) => said.push(a.join(" ")); console.error = (...a) => said.push(a.join(" "));
  let code;
  try { code = await main(["--covers", h.D, "--office", "HEAD", "--world", h.repo], { officeRoot: office }); }
  finally { [console.log, console.error] = [log, err]; }
  assert.equal(code, 1, `D is not covered, whatever the replace ref says: ${said.join("\n")}`);
  assert.match(said.join("\n"), /^NOT covered: .*first tools\/geometry\.mjs/m);
});

// Rivet's delta review on #1281: FAIL CLOSED ON AN UNRESOLVABLE TARGET. A folder claimed under a commit git cannot name is held to
// nothing, so it never passes the pins' byte compare on its claim alone.
test("AT RULE: a pin-equal folder claimed under a commit git cannot name stops by name (it is never compared with the pins on its claim alone)", () => {
  const h = history();
  forgetWorldGitAnswers();
  h.at(h.P);   // the folder holds the pins' bytes exactly
  for (const claim of ["f".repeat(40), "refs/tags/settlement/no-such-blessing"]) {
    assert.throws(() => worldToolAt(h.repo, claim, "marks-fold.mjs", { root: h.pins }), (e) =>
      e instanceof WorldPinMismatch && isWorldPinStop(e) && /git cannot name the commit/.test(e.message), `claimed as ${claim}`);
  }
  // the control: the same folder under its real commit runs (its own code, P being the pins' commit)
  assert.equal(worldToolAt(h.repo, h.P, "marks-fold.mjs", { root: h.pins }), join(h.repo, "tools", "marks-fold.mjs"));
});

test("AT RULE: a repo that cannot place the pins' commit (exit 128) goes through the pins, never 'inside'", () => {
  const h = history();
  // a second repo holding only C's tree, with no history: git cannot say whether its commit is inside P's history
  const other = join(h.base, "other");
  mkdirSync(other);
  const o = (...a) => execFileSync("git", ["-C", other, ...a], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trim();
  o("init", "-q", "-b", "main");
  for (const [p, text] of Object.entries(WORLD)) { mkdirSync(dirname(join(other, p)), { recursive: true }); writeFileSync(join(other, p), text.replace('"pinned"', '"older"')); }
  o("add", "-A"); o("commit", "-q", "-m", "no shared history");
  assert.throws(() => worldToolAt(other, "HEAD", "marks-fold.mjs", { root: h.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/marks-fold.mjs");
});

test("AT RULE at HEAD (a working tree): a stale draft older than the pin runs as before; a later HEAD the pins'; an edit stops", () => {
  const h = history();
  h.g("checkout", "-q", "-b", "draft/old-house", h.A);   // a parked draft cut before the pin
  assert.equal(worldToolAtHead(h.repo, "marks-fold.mjs", { root: h.pins }), join(h.repo, "tools", "marks-fold.mjs"));
  h.at(h.C);
  assert.equal(worldToolAtHead(h.repo, "marks-fold.mjs", { root: h.pins }), join(h.pins, "tools", "marks-fold.mjs"));
  h.at(h.D);
  assert.throws(() => worldToolAtHead(h.repo, "marks-fold.mjs", { root: h.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/geometry.mjs");
  h.at(h.A);
  writeFileSync(join(h.repo, "tools", "consent.mjs"), "export const word = 'edited';\n");
  assert.throws(() => worldToolAtHead(h.repo, "marks-fold.mjs", { root: h.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/consent.mjs" && e.worldCommit === h.A, "the working files must be HEAD's");
});

// Truey's F4 on #1281: "branch 1 on a working tree checks the files and then loads them". LAW (this module's header, the town's
// reason): "a pinned copy cannot change between the check and the load". With a materialiser, branch 1 hands back HEAD's bytes BY SHA.
test("AT RULE at HEAD, branch 1 with a materialiser: the path is HEAD's tools/ by sha, outside the live tree, and a later checkout cannot change it", () => {
  const h = history();
  h.at(h.A);
  const p = worldToolAtHead(h.repo, "marks-fold.mjs", { root: h.pins, materialize: materializeAtRef });
  assert.ok(!resolve(p).startsWith(resolve(h.repo)), `not the live tree: ${p}`);
  const atA = readFileSync(p, "utf8");
  assert.match(atA, /"older"/, "HEAD's (A's) own bytes");
  h.at(h.D);   // the clone moves on: a draft checkout between the check and the child's load
  assert.equal(readFileSync(p, "utf8"), atA, "the loaded bytes are the checked bytes");
  // and after the pin it is still the pinned copy (the materialiser is only branch 1's)
  h.at(h.C);
  assert.equal(worldToolAtHead(h.repo, "marks-fold.mjs", { root: h.pins, materialize: materializeAtRef }), join(h.pins, "tools", "marks-fold.mjs"));
});

test("AT RULE at HEAD: a folder git cannot name a commit for stops by name", () => {
  const f = fixture(WORLD);
  try {
    assert.throws(() => worldToolAtHead(f.world, "marks-fold.mjs", { root: f.pins }), (e) => e instanceof WorldPinMismatch && /git cannot name the commit/.test(e.message));
  } finally { f.done(); }
});

test("a stop's sentence carries no path on the box (the World folder is logged beside it, never put in the error's words)", () => {
  const h = history();
  try { worldToolAt(h.at(h.D), h.D, "marks-fold.mjs", { root: h.pins }); assert.fail("it ran"); }
  catch (e) {
    assert.ok(e instanceof WorldPinMismatch);
    assert.equal(e.world, h.repo, "the folder rides on the error for the log");
    assert.ok(!e.message.includes(h.base) && !e.message.includes(h.repo.replace(/\\/g, "/")), `no path in: ${e.message}`);
  }
});

// ── THE PINS THIS OFFICE BUILD BUNDLES (e9ef3604, World #530's merge into World train/2026-w53, POS-1710) AND DEV'S TWO WORLDS ──────

// pin: the World commit this build's src/world-pins/ was written from: World #530's merge into the World train (WLD-281's quoted-text
// reader), whose first parent is the train 1cf18882 that the previous pin 25f885cf was blob-equal to, so only marks-fold.mjs moved
// (POS-1710; Jetto's staffing of 18 December); seed: an ancestor, which runs its own code; previous: the previous pin (25f885cf) and
// World #517's merge on main (fb9977d0), both now ancestors of the pin, so each runs its own code. Until 2026-12-18 this block pinned
// 25f885cf and asserted that fb9977d0, then after the pin with the closure byte-equal, ran the pinned copy; under #530's pin no World
// main commit holds the pinned closure, since #530 is on the World train only.
const SHIPPED = { pin: "e9ef3604afe310c064c8f0d205037b1ea3a2497c", seed: "90a869e12bb403bc897b3d46066fd364693b4bdf",
  previous: ["25f885cf11e8f566f34e56354f68bd92c44b5a1a", "fb9977d0111a719df8ca87ed134e383c3127befe"] };
const cloneHas = (sha) => { try { execFileSync("git", ["-C", join(ROOT, "world-clone"), "cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" }); return true; } catch { return false; } };

test("the pins this build bundles name World e9ef3604", () => {
  assert.equal(readPins(WORLD_PIN_ROOT).world_commit, SHIPPED.pin);
});

test("DEV, both Worlds green under one pin at e9ef3604: its seed tree (90a869e1, an ancestor) runs its own code, and the pinned commit too", (t) => {
  const clone = join(ROOT, "world-clone");
  if (!cloneHas(SHIPPED.pin)) return t.skip(`the World clone does not hold ${SHIPPED.pin.slice(0, 12)} (CI fetches only test/clone-pins.json's commit)`);
  for (const sha of [SHIPPED.seed, SHIPPED.pin]) {
    const dir = materializeAtRef(clone, sha, "tools");
    for (const m of WORLD_MODULES) assert.equal(worldToolAt(dir, sha, m, { gitRepo: clone, root: WORLD_PIN_ROOT }), join(dir, "tools", m), `${m} at ${sha.slice(0, 8)} runs its own code`);
  }
  // and the previous pin and World #517's merge, now ancestors of the pin, run their own code (the at rule's first branch)
  for (const sha of SHIPPED.previous.filter(cloneHas)) {
    const dir = materializeAtRef(clone, sha, "tools");
    for (const m of WORLD_MODULES) assert.equal(worldToolAt(dir, sha, m, { gitRepo: clone, root: WORLD_PIN_ROOT }), join(dir, "tools", m), `${m} at ${sha.slice(0, 8)}, an ancestor of the pin, runs its own code`);
  }
});

// ── --covers, THE MERGER'S CHECK ─────────────────────────────────────────────────────────────────────────────────────────

test("--covers (coverage): equal is covered, naming every file it compared; a differing closure file is NOT, naming it", () => {
  const h = history();
  const pins = JSON.parse(readFileSync(join(h.pins, "PINS.json"), "utf8"));
  const read = (sha) => (p) => execFileSync("git", ["-C", h.repo, "show", `${sha}:${p}`]);
  const yes = coverage(read(h.C), pins, { worldRef: "C", officeRef: "office" });
  assert.equal(yes.covered, true);
  assert.match(yes.line, /^covered: .* in all 3 files: consent\.mjs, geometry\.mjs, marks-fold\.mjs$/);
  const no = coverage(read(h.D), pins, { worldRef: "D", officeRef: "office" });
  assert.equal(no.covered, false);
  assert.deepEqual(no.differ.map((d) => d.file), ["tools/geometry.mjs"]);
  assert.match(no.line, /^NOT covered: .* in 1 of 3 files, first tools\/geometry\.mjs/);
  // a World whose closure GROWS a file the pins do not hold is not covered either
  const grown = coverage((p) => (p === "tools/geometry.mjs" ? Buffer.from('import "./extra.mjs";\nexport const ring = "square";\n') : p === "tools/extra.mjs" ? Buffer.from("export {};\n") : read(h.C)(p)), pins, { worldRef: "G", officeRef: "office" });
  assert.equal(grown.covered, false);
  assert.ok(grown.differ.some((d) => d.file === "tools/extra.mjs" && d.pin === null));
});

// Truey's F1 on #1281: "--covers answers covered, exit 0, when the office's PINS.json can't be read". LAW (the tool's own
// header): "2 could not tell … never 'covered' on a read that failed". Only a PINS.json git LISTS as absent is "pins no World code".
test("--covers: an office ref whose PINS.json git lists as ABSENT is covered (0); one that does not parse, or whose blob cannot be read, is 2, never covered", async () => {
  const h = history();
  const office = join(h.base, "office");
  mkdirSync(office);
  const o = (...a) => execFileSync("git", ["-C", office, ...a], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commit = (files, m) => { for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(office, p)), { recursive: true }); writeFileSync(join(office, p), text); } o("add", "-A"); o("commit", "-q", "-m", m); return o("rev-parse", "HEAD"); };
  o("init", "-q", "-b", "main");
  const none = commit({ "README.md": "an office before POS-1078\n" }, "no pins");
  const broken = commit({ "src/world-pins/PINS.json": "{ not json" }, "a PINS.json that does not parse");
  const good = commit({ "src/world-pins/PINS.json": readFileSync(join(h.pins, "PINS.json"), "utf8") }, "the pins");
  // a blob git cannot produce (the Truey's partial clone): the listing names it, the object is gone
  const lost = commit({ "src/world-pins/PINS.json": readFileSync(join(h.pins, "PINS.json"), "utf8") + " " }, "the pins, a blob to lose");
  const lostBlob = o("rev-parse", `${lost}:src/world-pins/PINS.json`);
  rmSync(join(office, ".git", "objects", lostBlob.slice(0, 2), lostBlob.slice(2)));
  const { main } = await import("../tools/world-pins.mjs");
  const run = async (officeRef) => {
    const said = [];
    const [log, err] = [console.log, console.error];
    console.log = (...a) => said.push(a.join(" ")); console.error = (...a) => said.push(a.join(" "));
    try { return { code: await main(["--covers", h.C, "--office", officeRef, "--world", h.repo], { officeRoot: office }), said: said.join("\n") }; }
    finally { [console.log, console.error] = [log, err]; }
  };
  const a = await run(none);
  assert.equal(a.code, 0, a.said); assert.match(a.said, /pins no World code \(git lists no src\/world-pins\/PINS\.json/);
  const b = await run(broken);
  assert.equal(b.code, 2, `a PINS.json that does not parse is "could not tell", never covered: ${b.said}`); assert.doesNotMatch(b.said, /^covered/m);
  const c = await run(lost);
  assert.equal(c.code, 2, `a blob git cannot produce is "could not tell", never covered: ${c.said}`); assert.doesNotMatch(c.said, /^covered/m);
  const d = await run(good);
  assert.equal(d.code, 0, `the control: readable pins equal to the World at C are covered: ${d.said}`); assert.match(d.said, /^covered: .* in all 3 files/m);
});

test("--list, the CLI SHIPPING names: every pinned World path, one a line, then `world <commit>`; at an office ref too; 2 when PINS.json cannot be read", () => {
  const list = (args) => spawnSync(process.execPath, [join(ROOT, "tools", "world-pins.mjs"), "--list", ...args], { cwd: ROOT, encoding: "utf8" });
  const pins = readPins(WORLD_PIN_ROOT);
  const want = [...Object.keys(pins.files).sort(), `world ${pins.world_commit}`];
  const here = list([]);
  assert.equal(here.status, 0, here.stderr);
  assert.deepEqual(here.stdout.trim().split(/\r?\n/), want, "the working tree's pins, in path order, then the World commit");
  assert.ok(want.includes("tools/marks-fold.mjs") && want.includes("tools/consent.mjs") && want.includes("tools/geometry.mjs"), "the two modules and their closure");
  const head = execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const atHead = JSON.parse(execFileSync("git", ["-C", ROOT, "show", `${head}:src/world-pins/PINS.json`], { encoding: "utf8" }));
  const office = list(["--office", head]);
  assert.equal(office.status, 0, office.stderr);
  assert.deepEqual(office.stdout.trim().split(/\r?\n/), [...Object.keys(atHead.files).sort(), `world ${atHead.world_commit}`], "read at the office ref, not the working tree");
  const none = list(["--office", "refs/heads/no-such-office-ref-pos1078"]);
  assert.equal(none.status, 2, `${none.stdout}${none.stderr}`);
  assert.equal(none.stdout, "", "nothing listed when the pins cannot be read");
  assert.match(none.stderr, /could not be read at refs\/heads\/no-such-office-ref-pos1078/);
});

test("--covers, the CLI: the office ref defaults to the sha the release names; an unreachable release is 2, never covered", async (t) => {
  const clone = join(ROOT, "world-clone");
  if (!existsSync(join(clone, ".git"))) return t.skip("no World clone beside the office");
  const { createServer } = await import("node:http");
  const { execFile } = await import("node:child_process");
  const head = execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const server = createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ deployed: true, tag: "release/test", sha: head })); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const run = (args) => new Promise((done) => execFile(process.execPath, [join(ROOT, "tools", "world-pins.mjs"), "--covers", ...args], { cwd: ROOT, encoding: "utf8", timeout: 60000 },
    (e, stdout, stderr) => done({ code: e ? e.code : 0, out: `${stdout}${stderr}`.trim() })));
  try {
    // the clone's HEAD against the pins the office at the release holds: equal is 0, different is 1, either names its files
    // the answer the CLI must give, derived in-process from the same two inputs (the clone at HEAD, the office's pins at HEAD)
    const pinsAtHead = JSON.parse(execFileSync("git", ["-C", ROOT, "show", `${head}:src/world-pins/PINS.json`], { encoding: "utf8" }));
    const want = coverage((p) => execFileSync("git", ["-C", clone, "show", `HEAD:${p}`]), pinsAtHead, { worldRef: "HEAD", officeRef: head }).covered ? 0 : 1;
    const r = await run(["HEAD", "--world", clone, "--release", `http://127.0.0.1:${port}/api/release`]);
    assert.equal(r.code, want, r.out);
    assert.match(r.out, new RegExp(`the office ${head}`), "the office ref is the sha the release named");
    assert.match(r.out, /claim-instant\.mjs.*marks-fold\.mjs.*region-outsiders\.mjs/, "it names the files it compared");
  } finally { await new Promise((r) => server.close(r)); }
  // the same port, now closed: the release cannot be read
  const down = await run(["HEAD", "--world", clone, "--release", `http://127.0.0.1:${port}/api/release`]);
  assert.equal(down.code, 2, down.out);
  assert.match(down.out, /could not read the live release/);
});
