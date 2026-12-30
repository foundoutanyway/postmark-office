// site-refresh-install-leftover.test.mjs: a World install that was killed does not stop the next one (POS-1897).
//
// THE INSTANCE. On 23 and 26 December 2026 systemd stopped the site refresh at its 45 minutes while npm was replacing the World.
// npm had renamed node_modules/postmark-world to .postmark-world-XXxKdh9r and never removed it. The name is a hash of the package's own
// path, so the next install renamed onto the same folder, failed with ENOTEMPTY, and so did every refresh after it until somebody
// moved the folder by hand.
//
// WHAT RUNS. The script's own World step (from the pin's decision to the verify) and the functions it calls, cut from
// deploy/site-refresh.sh and run verbatim under its own shell options. npm is a stand-in that does the few things the fault turns on, and
// the cases that matter most also run with the real npm, so the stand-in is held to what npm really does.
//
//   node --test test/site-refresh-install-leftover.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { tempDir } from "./helpers/temp-dir.mjs";

const DEPLOY = fileURLToPath(new URL("../deploy/", import.meta.url));
const SCRIPT = readFileSync(join(DEPLOY, "site-refresh.sh"), "utf8").replace(/\r\n/g, "\n");
const HAS_BASH = spawnSync("bash", ["--version"], { encoding: "utf8" }).status === 0;
const HAS_NPM = spawnSync("npm", ["--version"], { encoding: "utf8", shell: process.platform === "win32" }).status === 0;
const posix = (p) => p.replace(/\\/g, "/").replace(/\/$/, "");

// ── the shipped lines ──────────────────────────────────────────────────────────────────────────────────────────
const fn = (name) => SCRIPT.match(new RegExp(`^${name}\\(\\) \\{[^\\n]*\\n[\\s\\S]*?\\n\\}\\n`, "m"))?.[0];
function shippedStep() {
  const from = "\n  local pin decision sha settlement want have\n", to = "\n  # BUILD_CROSSING rides into the build too";
  assert.equal(SCRIPT.split(from).length, 2, "deploy/site-refresh.sh no longer begins the World step the way this test cuts it");
  const body = SCRIPT.split(from)[1].split(to);
  assert.equal(body.length, 2, "deploy/site-refresh.sh no longer ends the World step the way this test cuts it");
  assert.match(body[0], /npm install [^\n]*"postmark-world@/, "the cut holds the World install");
  assert.match(body[0], /world pin mismatch/, "the cut holds the verify");
  return `world_step() {${from}${body[0]}\n}\n`;
}

// ── npm, stood in ──────────────────────────────────────────────────────────────────────────────────────────────
// What npm 10 does with `npm install postmark-world@<spec>#<sha>`, measured on real npm (the tests marked "real npm" keep it honest):
//   * a World on disk with a package.json, and a package-lock.json that already names <sha>: nothing on disk is changed, however much is missing;
//   * otherwise the World's folder is renamed to .postmark-world-<hash of its path>, and a non-empty folder already there fails the install;
//   * the new World is unpacked, the renamed one is removed, and only then are package-lock.json and npm's own record written.
// NPM_KILLED=1 stops it half way through unpacking, as the unit's limit does. NPM_FAILS=1 is a fetch that fails: npm stops before it touches the disk.
const STAND_IN = `
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
const arg = process.argv.at(-1), sha = arg.split("#")[1], store = join(process.env.STORE, sha);
const world = resolve("node_modules/postmark-world");
const retired = resolve("node_modules", ".postmark-world-" + createHash("sha1").update(world).digest("base64").replace(/[^a-zA-Z0-9]+/g, "").slice(0, 8));
const read = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return { packages: {} }; } };
appendFileSync(process.env.CALLS, JSON.stringify({ sha, worldThere: existsSync(world) }) + "\\n");
if (process.env.NPM_FAILS === "1") { console.error("npm error network"); process.exit(1); }
const lock = read("package-lock.json"), key = "node_modules/postmark-world";
const unchanged = existsSync(join(world, "package.json")) && String(lock.packages[key]?.resolved).endsWith("#" + sha);
if (!unchanged) {
  const renamed = existsSync(world);
  if (renamed) try { renameSync(world, retired); } catch (e) { console.error("npm error code " + e.code); process.exit(217); }
  mkdirSync(world, { recursive: true });
  for (const [i, f] of readdirSync(store).entries()) {
    if (process.env.NPM_KILLED === "1" && i === 2) process.exit(143);
    cpSync(join(store, f), join(world, f), { recursive: true });
  }
  if (renamed) rmSync(retired, { recursive: true, force: true });
}
const entry = { version: "0.1.0", resolved: "git+ssh://git@github.com/postmark-town/postmark-world.git#" + sha };
const pkg = read("package.json"), spec = arg.slice("postmark-world@".length);
pkg.dependencies["postmark-world"] = spec;
lock.packages[""] = { dependencies: { "postmark-world": spec } }; lock.packages[key] = entry;
writeFileSync("package.json", JSON.stringify(pkg)); writeFileSync("package-lock.json", JSON.stringify(lock));
writeFileSync("node_modules/.package-lock.json", JSON.stringify({ packages: { [key]: entry } }));
`;

// ── a build tree ───────────────────────────────────────────────────────────────────────────────────────────────
const PARTS = ["LOGOS", "STATE", "WORLD", "tools"];
const worldFiles = (label) => ({ "package.json": JSON.stringify({ name: "postmark-world", version: "0.1.0" }), ...Object.fromEntries(PARTS.map((d) => [`${d}/f`, `${d} ${label}\n`])) });
const put = (dir, files) => { for (const [f, text] of Object.entries(files)) { mkdirSync(join(dir, f, ".."), { recursive: true }); writeFileSync(join(dir, f), text); } };
/** Every file under a folder, by path, with its text. */
function files(dir) {
  const out = {};
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else out[posix(relative(dir, p))] = readFileSync(p, "utf8").replace(/\r\n/g, "\n"); } };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** A build tree with the World S1 installed, as the refresh left it one settlement ago. `real` uses the real npm and a local git World. */
function tree({ real = false } = {}) {
  const dir = realpathSync.native(tempDir("sr-leftover-"));
  const build = join(dir, "build"), nm = join(build, "node_modules"), store = join(dir, "store"), calls = join(dir, "calls");
  mkdirSync(join(build, "tools"), { recursive: true });
  writeFileSync(join(dir, "npm.mjs"), STAND_IN); writeFileSync(calls, "");
  writeFileSync(join(build, "tools", "resolve-world-pin.mjs"), "console.log(process.env.PIN);\n");
  let S1 = "1".repeat(40), S2 = "2".repeat(40), WORLD_PACKAGE = "github:postmark-town/postmark-world";
  if (real) {
    const src = join(dir, "src"), bare = join(dir, "world.git"); mkdirSync(src);
    const git = (...a) => { const r = spawnSync("git", ["-c", "core.autocrlf=false", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd: src, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
    git("init", "-q", "-b", "main");
    [S1, S2] = ["S1", "S2"].map((label) => { put(src, worldFiles(label)); git("add", "."); git("commit", "-q", "-m", label); return git("rev-parse", "HEAD"); });
    git("clone", "-q", "--bare", src, bare);
    WORLD_PACKAGE = `git+${pathToFileURL(bare).href}`;
  } else { put(join(store, S1), worldFiles("S1")); put(join(store, S2), worldFiles("S2")); }

  const env = { ...process.env, STORE: store, CALLS: calls, npm_config_cache: join(dir, "npm-cache"), npm_config_update_notifier: "false" };
  const run = (program, more = {}) => {
    const f = join(dir, "run.sh");
    writeFileSync(f, ["set -Eeuo pipefail", "trap 'echo \"ERR trap, line $LINENO\" >&2; exit 1' ERR", `BUILD='${posix(build)}'; SELF_DIR='${posix(DEPLOY)}'; WORLD_REMOTE=unused; WORLD_PACKAGE='${WORLD_PACKAGE}'`,
      ...(real ? [] : [`npm() { node '${posix(join(dir, "npm.mjs"))}' "$@"; }`]), program].join("\n"));
    const r = spawnSync("bash", [posix(f)], { encoding: "utf8", env: { ...env, ...more } });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const t = {
    build, nm, S1, S2, world: join(nm, "postmark-world"),
    leftover: `.postmark-world-${createHash("sha1").update(join(nm, "postmark-world")).digest("base64").replace(/[^a-zA-Z0-9]+/g, "").slice(0, 8)}`,
    /** npm asked directly, with none of the script's step around it. */
    npm: (sha) => run(`( cd "$BUILD" && npm install --no-audit --no-fund --silent "postmark-world@$WORLD_PACKAGE#${sha}" )`),
    /** The shipped World step, for one decision of the resolver's. */
    step: (pin, more = {}, prelude = "") => run([prelude, "say() { echo \"[site-refresh] $*\"; }", "report() { :; }", "die() { echo \"[site-refresh] FAILED: $1\" >&2; exit 1; }",
      fn("world_sha_of"), fn("clear_killed_install") ?? "", shippedStep(), "world_step"].filter(Boolean).join("\n"), { PIN: JSON.stringify(pin), ...more }),
    advance: (more) => t.step({ decision: "advance", sha: t.S2, settlement: 2 }, more),
    record: () => JSON.parse(readFileSync(join(nm, ".package-lock.json"), "utf8")).packages["node_modules/postmark-world"].resolved.split("#")[1],
    calls: () => readFileSync(calls, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)),
    leaveOldWorldBehind: () => cpSync(join(dir, "at-S1", "node_modules", "postmark-world"), join(nm, t.leftover), { recursive: true }),
    /** The World as the kill of 26 December left it: a few of its folders. */
    halve: () => { for (const d of ["STATE", "WORLD"]) rmSync(join(t.world, d), { recursive: true }); },
    /** What `git checkout` of the release does to the tree on every pass: its package.json and lockfile are back at the floor. */
    floorAt: (label) => { for (const f of ["package.json", "package-lock.json"]) cpSync(join(dir, `at-${label}`, f), join(build, f)); },
  };
  writeFileSync(join(build, "package.json"), JSON.stringify({ name: "t", version: "0.0.0", dependencies: {} }));
  for (const label of ["S2", "S1"]) {
    const r = t.npm(t[label]); assert.equal(r.status, 0, r.out);
    assert.deepEqual(files(t.world), worldFiles(label), "the fixture installs a whole World");
    cpSync(build, join(dir, `at-${label}`), { recursive: true });
  }
  writeFileSync(calls, "");
  return t;
}
const clearingLines = (out) => out.split("\n").filter((l) => /a killed install left/.test(l));

const ARMS = [
  ["a stand-in npm", { real: false }, HAS_BASH ? false : "needs bash on PATH"],
  ["real npm", { real: true }, !HAS_BASH || !HAS_NPM ? "needs bash and npm on PATH" : process.platform === "win32" ? "npm copies over the folder on Windows, so the fault is Linux's" : false],
];
for (const [arm, opts, skip] of ARMS) {
  test(`${arm}, control: an install onto a leftover fails and leaves everything as it was`, { skip }, () => {
    const t = tree(opts); t.leaveOldWorldBehind();
    const before = files(t.nm), r = t.npm(t.S2);
    assert.notEqual(r.status, 0, "npm refuses the rename");
    assert.deepEqual(files(t.nm), before, "and the next tick meets the same folder");
  });

  test(`${arm}: the refresh gets past a leftover, says so in one line, and ends with the whole new World`, { skip }, () => {
    const t = tree(opts); t.leaveOldWorldBehind();
    const r = t.advance();
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(files(t.world), worldFiles("S2"));
    assert.equal(t.record(), t.S2);
    assert.equal(existsSync(join(t.nm, t.leftover)), false, "the leftover is gone");
    assert.equal(clearingLines(r.out).length, 1, r.out);
    assert.ok(clearingLines(r.out)[0].includes(`node_modules/${t.leftover}`), "the line names the folder");
  });

  test(`${arm}: a half World ends whole even where npm alone would keep the half and the verify would pass it`, { skip }, () => {
    // the release's lockfile already names the World asked for, and the half on disk still has its package.json
    const half = () => {
      const t = tree(opts), record = readFileSync(join(t.nm, ".package-lock.json"));
      assert.equal(t.npm(t.S2).status, 0);
      t.halve(); writeFileSync(join(t.nm, ".package-lock.json"), record);
      // the record is older than what the kill did to the folders, so real npm reads the disk and not the record
      const before = Date.now() / 1000 - 3600; utimesSync(join(t.nm, ".package-lock.json"), before, before);
      return t;
    };
    const alone = half();
    assert.equal(alone.npm(alone.S2).status, 0, "control: npm alone says it is done");
    assert.equal(alone.record(), alone.S2, "control: its record, which is all the verify reads, names the World asked for");
    assert.equal("WORLD/f" in files(alone.world), false, "control: and half the World is missing");

    const t = half(); t.leaveOldWorldBehind();
    const r = t.advance();
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(files(t.world), worldFiles("S2"));
  });
}

const skip = HAS_BASH ? false : "needs bash on PATH";

test("the whole story: an install is killed half way, and the next refresh ends with a whole World", { skip }, () => {
  const t = tree();
  const killed = t.advance({ NPM_KILLED: "1" });
  assert.equal(killed.status, 1, killed.out);
  assert.ok(existsSync(join(t.nm, t.leftover)), "the kill leaves npm's renamed folder");
  assert.equal("WORLD/f" in files(t.world), false, "and half a World");
  t.floorAt("S1");
  const next = t.advance();
  assert.equal(next.status, 0, next.out);
  assert.deepEqual(files(t.world), worldFiles("S2"));
  assert.equal(existsSync(join(t.nm, t.leftover)), false);
});

test("a hold at the World npm's record still names installs it again when a leftover says the install was killed", { skip }, () => {
  const t = tree(); t.halve(); t.leaveOldWorldBehind();
  assert.equal(t.record(), t.S1, "the record agrees with the floor, so nothing else would start an install");
  const r = t.step({ decision: "hold" });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(files(t.world), worldFiles("S1"));
});

for (const [decision, pin, wanted] of [
  ["an advance", (t) => ({ decision: "advance", sha: t.S2, settlement: 2 }), "S2"],
  ["a hold", () => ({ decision: "hold" }), "S1"],
]) {
  test(`a repairing install that fails recovers on the next tick, though npm's record already named the World wanted (${decision})`, { skip }, () => {
    const t = tree();
    if (wanted === "S2") { assert.equal(t.npm(t.S2).status, 0); t.floorAt("S1"); }
    t.leaveOldWorldBehind();
    assert.equal(t.record(), t[wanted], "the record names the World wanted before anything runs");
    const failed = t.step(pin(t), { NPM_FAILS: "1" });
    assert.equal(failed.status, 1, failed.out);
    assert.match(failed.out, /FAILED: the world this build decided on would not install/);
    t.floorAt("S1");
    const next = t.step(pin(t));
    assert.equal(next.status, 0, next.out);
    assert.deepEqual(files(t.world), worldFiles(wanted), "the next tick installs the World");
  });
}

test("the clear goes in order: npm's record, the World, the leftover, so a stop part way leaves the leftover to be found", { skip }, () => {
  const t = tree(); t.leaveOldWorldBehind();
  // the shipped lines, with rm saying after each removal which of the three are still there
  const watched = `rm() { command rm "$@"; local left="" p; for p in .package-lock.json postmark-world ${t.leftover}; do [ ! -e "$BUILD/node_modules/$p" ] || left="$left $p"; done; echo "still there:$left"; }`;
  const r = t.step({ decision: "advance", sha: t.S2, settlement: 2 }, {}, watched);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.out.split("\n").filter((l) => l.startsWith("still there:")), [`still there: postmark-world ${t.leftover}`, `still there: ${t.leftover}`, "still there:"]);
});

test("nothing else in node_modules is touched: other dot-folders, a package whose name starts the same, and that package's own leftover", { skip }, () => {
  const t = tree();
  const others = { ".bin/astro": "bin", ".site-refresh-lock": "stamp", ".vite/deps/x.js": "cache", ".astro-AbCd1234/f": "another package's leftover", ".postmark-world/f": "no hash",
    ".postmark-world-atlas-AbCd1234/f": "postmark-world-atlas's leftover", ".postmark-world-spectator-AbCd1234/f": "a leftover whose first eight letters pass for a hash", "postmark-world-atlas/package.json": "{}", "postmark-world-AbCd1234/f": "no dot", "astro/package.json": "{}" };
  put(t.nm, others);
  const rest = () => Object.fromEntries(Object.entries(files(t.nm)).filter(([f]) => f !== ".package-lock.json" && !f.startsWith("postmark-world/") && !f.startsWith(`${t.leftover}/`)));
  assert.deepEqual(rest(), others);
  t.leaveOldWorldBehind();
  const r = t.advance();
  assert.equal(r.status, 0, r.out);
  assert.equal(clearingLines(r.out).length, 1, r.out);
  assert.deepEqual(rest(), others);
});

test("with no leftover the step is what it was: npm replaces the World in place, and a steady tick installs nothing", { skip }, () => {
  const t = tree();
  put(t.nm, { ".postmark-world-atlas-AbCd1234/f": "another package's leftover is not ours" });
  let r = t.advance();
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(clearingLines(r.out), []);
  assert.deepEqual(t.calls(), [{ sha: t.S2, worldThere: true }], "npm was handed the old World to replace, so a failed install can still put it back");
  assert.deepEqual(files(t.world), worldFiles("S2"));
  t.floorAt("S1");
  r = t.advance();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /re-locked without an install/);
  assert.equal(t.calls().length, 1, "no second install");
});
