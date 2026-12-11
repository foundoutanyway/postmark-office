// ferry-ingest-sandbox.test.mjs — POS-341's last blocker: the ferry's sandbox
// lets the town-index ingest run, and gives it one password, not the file.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/ferry-ingest-sandbox.test.mjs
//
// ── WHAT FAILED (the 2026-10-20 box sitting, RUNBOOK gap 1, found item 1) ────
// In store mode deploy/postmark-ferry.service runs deploy/town-index-ingest.sh as
// meepo under ProtectSystem=strict with ReadWritePaths=/srv/postmark-office. The
// ingest could not read PG_LAW_INGESTER_PASSWORD (it lives only in the root-0600
// world2 env file, which also carries the owner's password), and its clone and
// state directory were read-only. It is the only writer of town_mail_lines, so
// every delivering crossing's store mint decided on stale deliveries and went red.
//
// ── WHAT RUNS HERE ──────────────────────────────────────────────────────────
// 1. The unit's text: the sandbox grants exactly the ingest's two write paths
//    (the paths the script and world2-lib.sh resolve to, read from their text),
//    loads exactly one credential by ID (never a path: a missing absolute path
//    fails the whole unit, every crossing), and never names the world2 env file.
// 2. The SHIPPED SCRIPT, run whole by bash against a scratch lab: a local origin
//    for its clone and a stub for the tool that reports what it was handed. The
//    password comes from $CREDENTIALS_DIRECTORY when the environment has none;
//    the environment still wins (the timer's path); with neither it refuses by
//    name; and a second run waits on the first's lock instead of checking out
//    another sha under it. Part 2 needs bash, flock, git and python3 (the box
//    has all four; the script's JSON escaping is python3); without them it SKIPS.
// 3. ONE COPY (Darko 2026-10-20 15:38): the timer's unit runs the release's
//    script too, keeps its own credential file, and the roll-call's ops-scripts
//    row no longer compares the retired ops copy (nothing execs it).

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fileURLToPath } from "node:url";

import { compareFileCopy } from "../tools/box-rollcall.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(OFFICE, p), "utf8");
const UNIT = read("deploy/postmark-ferry.service");
const SCRIPT = read("deploy/town-index-ingest.sh");
const LIB = read("deploy/world2-lib.sh");
const CRED_ID = "postmark-law-ingester-password";

// The [Service] section's directives, as systemd reads them: comments dropped,
// backslash continuations joined.
function directives(text, name) {
  const section = text.split(/^\[/m).find((s) => s.startsWith(`${name}]`)) ?? "";
  const out = [];
  let cur = null;
  for (const raw of section.split("\n").slice(1)) {
    const line = raw.replace(/\r$/, "");
    if (cur === null && (/^\s*[#;]/.test(line) || line.trim() === "")) continue;
    cur = cur === null ? line : `${cur} ${line.trim()}`;
    if (cur.endsWith("\\")) { cur = cur.slice(0, -1); continue; }
    const i = cur.indexOf("=");
    out.push([cur.slice(0, i).trim(), cur.slice(i + 1).trim()]);
    cur = null;
  }
  return out;
}
const service = directives(UNIT, "Service");
const all = (key) => service.filter(([k]) => k === key).map(([, v]) => v);

// What the script writes, resolved from its own text and the lib's defaults.
const libDefault = (name) => {
  const m = LIB.match(new RegExp(`^${name}="\\$\\{${name}:-([^}]+)\\}"$`, "m"));
  assert.ok(m, `world2-lib.sh no longer defaults ${name} the way this test reads it`);
  return m[1];
};
const LAB = libDefault("WORLD2_LAB");
const STATE_DIR = libDefault("WORLD2_STATE_DIR").replace("$WORLD2_LAB", LAB);
const dirMatch = SCRIPT.match(/^DIR="\$WORLD2_LAB\/([^"]+)"$/m);
assert.ok(dirMatch, "town-index-ingest.sh no longer names its clone the way this test reads it");
const CLONE_DIR = `${LAB}/${dirMatch[1]}`;
// POS-1320: the unit runs deploy/ferry-crossing.sh, and the crossing runs the ingest, under this unit's lines
const ferryRuns = () => {
  assert.deepEqual(all("ExecStart"), ["/bin/sh /srv/postmark-office/deploy/ferry-crossing.sh"]);
  return read("deploy/ferry-crossing.sh");
};

test("the unit: the ferry runs the shipped ingest script, so these sandbox lines are the ones it runs under", () => {
  assert.match(ferryRuns(), /\/bin\/bash \/srv\/postmark-office\/deploy\/town-index-ingest\.sh/);
  assert.deepEqual(all("User"), ["meepo"]);
  assert.deepEqual(all("ProtectSystem"), ["strict"], "the sandbox stays strict: the fix grants paths, it does not loosen the system");
  assert.deepEqual(all("NoNewPrivileges"), ["yes"]);
  assert.deepEqual(all("PrivateTmp"), ["yes"], "the script's mktemp lands in the unit's private /tmp");
});

test("the unit: write access is the office tree plus exactly the ingest's clone and state directory, each optional", () => {
  assert.equal(CLONE_DIR, "/srv/world2-lab/ingest-clones/town-index");
  assert.equal(STATE_DIR, "/srv/world2-lab/state");
  assert.deepEqual(all("ReadWritePaths"), ["/srv/postmark-office", `-${CLONE_DIR}`, `-${STATE_DIR}`],
    "nothing wider than the two paths the script writes (not /srv/world2-lab, not ingest-clones), and the '-' keeps a missing one from stopping the crossing");
  assert.match(SCRIPT, /^LOCK="\$WORLD2_STATE_DIR\/\.town-index\.lock"$/m, "the lock lives inside a granted path");
});

test("the unit: the ingest gets ONE credential, by ID from the credstore, and never the world2 env file", () => {
  assert.deepEqual(all("LoadCredential"), [CRED_ID],
    "an ID with no path: systemd looks in /etc/credstore/ and skips a missing one, where a missing absolute path fails every crossing");
  assert.deepEqual(all("LoadCredentialEncrypted"), []);
  assert.deepEqual(all("SetCredential"), [], "the password is never written into the unit text");
  assert.deepEqual(all("EnvironmentFile"), ["/etc/postmark-office.env"]);
  assert.doesNotMatch(service.map(([k, v]) => `${k}=${v}`).join("\n"), /postmark-world2-dev\.env/,
    "the world2 env file carries the owner's password and is never handed to the ferry");
  assert.ok(SCRIPT.includes(`CRED="\${CREDENTIALS_DIRECTORY:-}/${CRED_ID}"`), "the script reads the credential the unit loads, by the same ID");
});

test("one copy: the timer's unit runs the release's script, the file the ferry runs, with its own credential file", () => {
  const timer = directives(read("deploy/postmark-town-index.service"), "Service");
  const get = (key) => timer.filter(([k]) => k === key).map(([, v]) => v);
  assert.deepEqual(get("ExecStart"), ["/bin/bash /srv/postmark-office/deploy/town-index-ingest.sh"],
    "the deployed release's copy, never /srv/world2-lab/ops/ (two copies drift, and the lock only holds when both take it)");
  assert.deepEqual(get("EnvironmentFile"), ["/etc/postmark-world2-dev.env"], "the timer keeps its own credential path");
  assert.deepEqual(get("User"), ["meepo"]);
  assert.match(ferryRuns(), /\/bin\/bash \/srv\/postmark-office\/deploy\/town-index-ingest\.sh/, "and the ferry runs the same file");
});

test("one copy: the roll-call's ops-scripts row no longer compares the retired ops copy, and still compares every other script", () => {
  const manifest = JSON.parse(read("deploy/box-rollcall-manifest.json"));
  const find = (o) => { if (o && typeof o === "object") { if (o.id === "world2-ops-scripts") return o; for (const v of Object.values(o)) { const r = find(v); if (r) return r; } } return null; };
  const row = find(manifest);
  assert.ok(row, "the manifest has no world2-ops-scripts row");
  const box = { "town-index-ingest.sh": "the old copy", "world2-lib.sh": "lib", "world2-ingest.sh": "ingest" };
  const release = { "town-index-ingest.sh": "the release copy", "world2-lib.sh": "lib", "world2-ingest.sh": "ingest" };
  const fake = (over = {}) => ({
    exists: () => true,
    readdir: () => Object.keys(box),
    read: (path) => { const name = path.replace(/\\/g, "/").split("/").pop(); return Buffer.from(path.replace(/\\/g, "/").startsWith("/box/") ? (over[name] ?? box[name]) : release[name]); },
  });
  const c = compareFileCopy("/box/ops", "/release/deploy", new RegExp(row.match), fake());
  assert.deepEqual([c.differing, c.missing, c.scanned], [[], [], 2], "the stale town-index-ingest.sh left on the box reddens nothing");
  const d = compareFileCopy("/box/ops", "/release/deploy", new RegExp(row.match), fake({ "world2-lib.sh": "a drifted lib" }));
  assert.deepEqual(d.differing, ["world2-lib.sh"], "the control: a drifted ops script is still red");
  assert.match(row.retired_copies ?? "", /town-index-ingest\.sh/, "the row says why the copy is not compared");
});

// ── part 2: the shipped script, run whole ─────────────────────────────────────

const works = (cmd, args) => { try { return spawnSync(cmd, args, { stdio: "ignore" }).status === 0; } catch { return false; } };
const missing = [["bash", ["-c", "true"]], ["flock", ["--version"]], ["git", ["--version"]], ["python3", ["-c", "pass"]]]
  .filter(([c, a]) => !works(c, a)).map(([c]) => c);
const skip = missing.length ? `needs ${missing.join(", ")} (the box has them)` : false;

const scratch = tempDir("ferry-ingest-");
after(() => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });
const fwd = (p) => p.replace(/\\/g, "/");
const GIT_ENV = {
  GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@postmark.invalid",
  GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@postmark.invalid",
};

// A lab with the clone already made (from a local origin, so nothing touches the
// network) and an office whose ingest tool is a stub: it lists no seals and, for
// the delta, writes down who it connected as and with what, then sleeps if asked.
function lab(name) {
  const root = join(scratch, name);
  const origin = join(root, "origin");
  mkdirSync(origin, { recursive: true });
  const g = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { env: { ...process.env, ...GIT_ENV }, stdio: "pipe" });
  g(origin, "init", "-q", "-b", "main");
  writeFileSync(join(origin, "README.md"), "a town\n");
  g(origin, "add", "-A");
  g(origin, "commit", "-qm", "the town");
  const clone = join(root, "lab", "ingest-clones", "town-index");
  mkdirSync(dirname(clone), { recursive: true });
  execFileSync("git", ["clone", "-q", fwd(origin), fwd(clone)], { stdio: "pipe" });
  const tool = join(root, "office", "world2", "tools", "town-index-ingest.mjs");
  mkdirSync(dirname(tool), { recursive: true });
  writeFileSync(tool, `
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--seals-to")) process.exit(0);
const { PGUSER, PGPASSWORD, PGDATABASE } = process.env;
appendFileSync(process.env.STUB_SEEN, JSON.stringify({ at: Date.now(), PGUSER, PGPASSWORD, PGDATABASE }) + "\\n");
if (process.env.STUB_SLEEP_MS) await new Promise((r) => setTimeout(r, Number(process.env.STUB_SLEEP_MS)));
console.log(process.env.STUB_ANSWER ?? "delta · nothing new");
`);
  const creds = join(root, "creds");
  mkdirSync(creds);
  return { root, clone, creds, state: join(root, "lab", "state"), seen: join(root, "seen.jsonl") };
}

function envFor(l, extra = {}) {
  const env = { ...process.env };
  delete env.PG_LAW_INGESTER_PASSWORD;
  delete env.CREDENTIALS_DIRECTORY;
  for (const k of Object.keys(env)) if (k.startsWith("PG")) delete env[k];
  return {
    ...env,
    WORLD2_LAB: fwd(join(l.root, "lab")),
    WORLD2_OFFICE: fwd(join(l.root, "office")),
    WORLD2_ENV_FILE: fwd(join(l.root, "no-such.env")),   // the world2 env file is unreadable here, as under the ferry
    STAMP_LINES: "off",                                  // set, so the script never reads /etc/postmark-office.env
    SITE_REFRESH_POKE_DIR: "",                           // set (and empty: no poke), for the same reason (POS-1522)
    STUB_SEEN: fwd(l.seen),
    ...extra,
  };
}
const script = fwd(join(OFFICE, "deploy", "town-index-ingest.sh"));
const runSync = (env) => spawnSync("bash", [script], { env, encoding: "utf8" });
const seen = (l) => existsSync(l.seen) ? readFileSync(l.seen, "utf8").trim().split("\n").map((s) => JSON.parse(s)) : [];
const state = (l) => JSON.parse(readFileSync(join(l.state, "town-index.json"), "utf8"));

test("the script: under the ferry the password comes from $CREDENTIALS_DIRECTORY, and the run ends ok", { skip }, () => {
  const l = lab("cred");
  writeFileSync(join(l.creds, CRED_ID), "from-the-credstore\n");
  const r = runSync(envFor(l, { CREDENTIALS_DIRECTORY: fwd(l.creds) }));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(seen(l).map(({ PGUSER, PGPASSWORD }) => ({ PGUSER, PGPASSWORD })),
    [{ PGUSER: "law_ingester", PGPASSWORD: "from-the-credstore" }], "the pen connects as law_ingester with the credential, its newline trimmed");
  assert.equal(seen(l)[0].PGDATABASE, "world2_dev", "the store's name falls back as it does on the box today");
  assert.equal(state(l).status, "ok");
});

test("the script: the environment still wins over the credential (the timer's path is unchanged)", { skip }, () => {
  const l = lab("env-wins");
  writeFileSync(join(l.creds, CRED_ID), "from-the-credstore\n");
  const r = runSync(envFor(l, { CREDENTIALS_DIRECTORY: fwd(l.creds), PG_LAW_INGESTER_PASSWORD: "from-the-env" }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(seen(l)[0].PGPASSWORD, "from-the-env");
});

test("the script: with neither, it refuses by name, exit 2, and the tool never runs", { skip }, () => {
  const l = lab("neither");
  const r = runSync(envFor(l, { CREDENTIALS_DIRECTORY: fwd(l.creds) }));   // a credentials directory with no such file
  assert.equal(r.status, 2, r.stderr);
  assert.deepEqual(seen(l), []);
  assert.equal(state(l).status, "cannot-run");
  assert.match(state(l).detail, /PG_LAW_INGESTER_PASSWORD unreadable/);
});

test("the script: a second run waits for the first's lock, so two runs never share the checkout", { skip }, async () => {
  const l = lab("two-runs");
  const env = envFor(l, { PG_LAW_INGESTER_PASSWORD: "pw" });
  const exit = (p) => new Promise((res) => p.on("exit", (code) => res(code)));
  const first = spawn("bash", [script], { env: { ...env, STUB_SLEEP_MS: "2500" }, stdio: "ignore" });
  const firstDone = exit(first);
  // the first run is inside its tool (it has written what it saw) before the second starts
  for (let i = 0; i < 200 && seen(l).length === 0; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(seen(l).length, 1, "the first run reached its tool");
  const second = spawn("bash", [script], { env, stdio: "ignore" });
  const [a, b] = await Promise.all([firstDone, exit(second)]);
  assert.deepEqual([a, b], [0, 0]);
  const [s1, s2] = seen(l);
  assert.ok(s2.at - s1.at >= 2000, `the second run's tool started ${s2.at - s1.at} ms after the first's: it waited for the lock`);
});

test("the script: a state directory it cannot write is exit 2 before any git step", { skip: skip || (process.getuid?.() === 0 && "root writes anything") }, () => {
  const l = lab("read-only");
  mkdirSync(l.state, { recursive: true });
  chmodSync(l.state, 0o555);
  try {
    const before = execFileSync("git", ["-C", l.clone, "rev-parse", "HEAD"], { encoding: "utf8" });
    const r = runSync(envFor(l, { PG_LAW_INGESTER_PASSWORD: "pw" }));
    assert.equal(r.status, 2);
    assert.match(r.stderr, /cannot open .*\.town-index\.lock/);
    assert.deepEqual(seen(l), []);
    assert.equal(execFileSync("git", ["-C", l.clone, "rev-parse", "HEAD"], { encoding: "utf8" }), before);
  } finally { chmodSync(l.state, 0o755); }
});

// CORE-165 (2026-11-28): a box that is not prod clones the town from W2_TOWN_URL. GitHub's URL is pointed at a
// path that does not exist, so the first clone succeeds only through the override; the control without it fails.
test("the script: a first clone takes W2_TOWN_URL, never GitHub's URL, when it is set", { skip }, () => {
  const l = lab("town-url");
  rmSync(l.clone, { recursive: true, force: true });
  const blockGithub = {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.${fwd(join(l.root, "no-such-github"))}/.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/",
  };
  const control = runSync(envFor(l, { ...blockGithub, PG_LAW_INGESTER_PASSWORD: "pw" }));
  assert.equal(control.status, 2, "the control: unset, the first clone reads GitHub's URL, which this test makes unreadable");
  assert.match(state(l).detail, /first clone failed/);
  const r = runSync(envFor(l, { ...blockGithub, PG_LAW_INGESTER_PASSWORD: "pw", W2_TOWN_URL: fwd(join(l.root, "origin")) }));
  assert.equal(r.status, 0, r.stderr);
  const url = execFileSync("git", ["-C", l.clone, "remote", "get-url", "origin"], { encoding: "utf8" }).trim();
  assert.equal(url, fwd(join(l.root, "origin")), "the checkout's origin is the override");
  assert.equal(state(l).status, "ok");
});

// ── part 4: the clone a stopped run left half-moved (POS-1522) ────────────────
//
// A run can be stopped while git is moving the checkout: at its unit's limit, and since POS-1522 at the site refresh's own bound on
// the run it starts (120 s, then KILL). The checkout is then left with HEAD and the index at the old commit and some files already
// the new one's, and after a KILL with git's .git/index.lock in it. A plain `git checkout` refuses the first and every git command
// that writes the index refuses the second, so every later run, the timer's and the ferry's too, failed until someone repaired the
// clone by hand. run() now checks out with --force, and the script removes a stale index.lock once it holds its own lock.
//
// The first tests run the script's own two lines against the state a stopped checkout leaves, built by hand (a real kill landing
// mid-checkout cannot be aimed); they need bash and git only. The last runs the script whole and needs what part 2 needs.

const CHECKOUT = SCRIPT.match(/^  (git -C "\$DIR" checkout [^\n]*\|\| return 2)$/m)?.[1];
const UNLOCK = SCRIPT.match(/^rm -f "\$DIR\/\.git\/index\.lock"$/m)?.[0];
const piecesSkip = ["bash", "git"].filter((c) => !works(c, c === "bash" ? ["-c", "true"] : ["--version"])).join(", ") || false;
const gitIn = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { env: { ...process.env, ...GIT_ENV }, encoding: "utf8", stdio: "pipe" }).trim();
const FILES = ["README.md", "WHITE_PAGES/a.md", "WHITE_PAGES/b.md"];

// An origin with two commits, A then B (B rewrites three files and adds one), and a clone of it detached at A.
function twoCommits(name) {
  const root = join(scratch, name);
  const origin = join(root, "origin");
  mkdirSync(join(origin, "WHITE_PAGES"), { recursive: true });
  gitIn(origin, "init", "-q", "-b", "main");
  gitIn(origin, "config", "core.autocrlf", "false");   // the bytes written are the bytes compared, on a Windows dev machine too
  for (const f of FILES) writeFileSync(join(origin, f), `${f} at A\n`);
  gitIn(origin, "add", "-A"); gitIn(origin, "commit", "-qm", "A");
  const A = gitIn(origin, "rev-parse", "HEAD");
  for (const f of FILES) writeFileSync(join(origin, f), `${f} at B\n`);
  writeFileSync(join(origin, "WHITE_PAGES", "new-at-b.md"), "new at B\n");
  gitIn(origin, "add", "-A"); gitIn(origin, "commit", "-qm", "B");
  const B = gitIn(origin, "rev-parse", "HEAD");
  const clone = join(root, "clone");
  execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", fwd(origin), fwd(clone)], { stdio: "pipe" });
  gitIn(clone, "checkout", "-q", "--detach", A);
  return { root, origin, clone, A, B };
}
// What a checkout from A to B leaves when it is stopped while writing files: HEAD and the index still A's, two of the files already B's.
function halfMove(c) {
  for (const f of FILES.slice(0, 2)) writeFileSync(join(c.clone, f), `${f} at B\n`);
  assert.equal(gitIn(c.clone, "rev-parse", "HEAD"), c.A, "the fixture: HEAD is still A");
  assert.notEqual(gitIn(c.clone, "status", "--porcelain"), "", "the fixture: the tree no longer matches the index");
}
// The script's own run() line (or a stand-in for it), then what the clone looks like.
function checkout(c, line = CHECKOUT, before = "") {
  const r = spawnSync("bash", ["-c", `set -uo pipefail\nDIR=${JSON.stringify(fwd(c.clone))}\n${before}\nrun() {\n  ${line}\n}\nrun ${c.B}`], { encoding: "utf8" });
  return { status: r.status, stderr: r.stderr, head: gitIn(c.clone, "rev-parse", "HEAD"),
    tree: FILES.map((f) => readFileSync(join(c.clone, f), "utf8")).join("") };
}
const AT_B = FILES.map((f) => `${f} at B\n`).join("");

test("a half-moved clone: the script's checkout takes it over, where the plain one it used to run refuses it", { skip: piecesSkip }, () => {
  assert.ok(CHECKOUT, "town-index-ingest.sh no longer checks out in run() the way this test reads it");
  assert.match(CHECKOUT, /checkout --quiet --force --detach "\$1" && git -C "\$DIR" clean -qfdx/, "forced, with the clean beside it");
  // THE DEFECT, reproduced with the line as it was: every later run stops here
  const old = twoCommits("half-moved-plain"); halfMove(old);
  const refused = checkout(old, CHECKOUT.replace("--force ", ""));
  assert.equal(refused.status, 2, "the plain checkout refuses the half-moved tree (run() returns 2, and the ingest exits 1)");
  assert.match(refused.stderr, /would be overwritten by checkout/);
  assert.equal(refused.head, old.A, "and the clone stays where the stopped run left it");
  // THE POINT: the shipped line goes through, and leaves exactly B
  const c = twoCommits("half-moved"); halfMove(c);
  const taken = checkout(c);
  assert.equal(taken.status, 0, taken.stderr);
  assert.deepEqual([taken.head, taken.tree], [c.B, AT_B], "HEAD and every file are B's");
  assert.equal(gitIn(c.clone, "status", "--porcelain", "--ignored"), "", "nothing left over: not a modified file, not an untracked one");
  assert.equal(readFileSync(join(c.clone, "WHITE_PAGES", "new-at-b.md"), "utf8"), "new at B\n");
});

test("a stale index.lock: the script's own line removes it, and only then can git move the clone", { skip: piecesSkip }, () => {
  assert.ok(UNLOCK, "town-index-ingest.sh no longer removes its clone's stale index.lock the way this test reads it");
  // only once the run holds its own lock (no other ingest is in the clone), and before its first git step
  const at = (re) => SCRIPT.search(re);
  assert.ok(at(/^flock -w 300 9$/m) > 0 && at(/^flock -w 300 9$/m) < SCRIPT.indexOf(UNLOCK), "after the run has taken $LOCK");
  assert.ok(SCRIPT.indexOf(UNLOCK) < at(/^git -C "\$DIR" fetch /m), "before the fetch, the run's first git step in the clone");
  assert.deepEqual(SCRIPT.split("\n").filter((line) => line.includes("/index.lock") && !line.trimStart().startsWith("#")), [UNLOCK], "this one path, in one place");
  // THE DEFECT: with the lock a KILL left, even the forced checkout cannot start
  const c = twoCommits("stale-lock"); halfMove(c);
  writeFileSync(join(c.clone, ".git", "index.lock"), "");
  const stuck = checkout(c);
  assert.equal(stuck.status, 2);
  assert.match(stuck.stderr, /index\.lock/);
  // THE POINT: the script's line, then its checkout
  const freed = checkout(c, CHECKOUT, UNLOCK);
  assert.equal(freed.status, 0, freed.stderr);
  assert.deepEqual([freed.head, freed.tree], [c.B, AT_B]);
  assert.equal(existsSync(join(c.clone, ".git", "index.lock")), false);
});

test("a clean clone: the forced checkout and the lock line change nothing a plain run did not (the timer's and the ferry's ordinary run)", { skip: piecesSkip }, () => {
  const plain = twoCommits("clean-plain");
  const forced = twoCommits("clean-forced");
  const was = checkout(plain, CHECKOUT.replace("--force ", ""));
  const now = checkout(forced, CHECKOUT, UNLOCK);
  assert.deepEqual([was.status, now.status], [0, 0], `${was.stderr}${now.stderr}`);
  assert.deepEqual([now.head === forced.B, now.tree], [was.head === plain.B, was.tree], "the same commit and the same files");
  for (const c of [plain, forced]) assert.equal(gitIn(c.clone, "status", "--porcelain", "--ignored"), "", "and a clean tree either way");
  assert.equal(gitIn(forced.clone, "rev-parse", "HEAD^{tree}"), gitIn(forced.origin, "rev-parse", `${forced.B}^{tree}`), "the tree git records is B's own");
  // already at the target (a run with nothing new): still nothing
  const again = checkout(forced, CHECKOUT, UNLOCK);
  assert.deepEqual([again.status, again.head, again.tree], [0, forced.B, AT_B]);
});

test("the script, run whole on a clone a killed run left: it ingests the new head and ends ok", { skip }, () => {
  const l = lab("killed-run");
  const origin = join(l.root, "origin");
  writeFileSync(join(origin, "README.md"), "a town, a commit later\n");
  writeFileSync(join(origin, "second.md"), "new\n");
  gitIn(origin, "add", "-A"); gitIn(origin, "commit", "-qm", "the town moved");
  const head = gitIn(origin, "rev-parse", "HEAD");
  // the state a checkout to that commit leaves when it is killed: a file already the new one's, and git's own lock
  writeFileSync(join(l.clone, "README.md"), "a town, a commit later\n");
  writeFileSync(join(l.clone, ".git", "index.lock"), "");
  const r = runSync(envFor(l, { PG_LAW_INGESTER_PASSWORD: "pw" }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(state(l).status, "ok");
  assert.equal(state(l).sha, head, "the run reached the town's new head");
  assert.equal(seen(l).length, 1, "and its tool ran once");
  assert.equal(gitIn(l.clone, "rev-parse", "HEAD"), head);
  assert.equal(gitIn(l.clone, "status", "--porcelain"), "");
  assert.equal(existsSync(join(l.clone, ".git", "index.lock")), false);
});

// ── part 5: a poke for the site refresh, when the index's head moved (POS-1522, slice 1e) ──
//
// The site refresh keys on the index's version and learned of a move at its next half-hour tick. The ingest now leaves an empty
// file named `ingest` in SITE_REFRESH_POKE_DIR when a run moved the head, and a path unit starts the refresh. This script is the
// timer's and the ferry's, so what matters most is what the lines CANNOT do: with the setting unset they do nothing; a poke that
// cannot be left is one line and the same exit code; a run that found nothing new leaves none.

const POKE = SCRIPT.match(/^moved=""\n[\s\S]*?\n^fi\n/m)?.[0];
const POKE_SETTING = SCRIPT.match(/^if \[ -z "\$\{SITE_REFRESH_POKE_DIR\+set\}" \][^\n]*\n[\s\S]*?\n^fi\n/m)?.[0];
const MOVED = "delta 0123456789ab from ba9876543210 (3 commits) in 412 ms — wrote town_letters +2/-0";
const NOTHING_NEW = "delta 0123456789ab from 0123456789ab (0 commits) in 9 ms — wrote nothing";

// The script's own poke lines, with the run's answers as the script holds them (`seals`, `out`) and the unit's environment.
function poke({ dir, out = MOVED, seals = "", env = {}, before = "" }) {
  const clean = { ...process.env };
  delete clean.SITE_REFRESH_POKE_DIR;
  const r = spawnSync("bash", ["-c", `set -uo pipefail\nseals=${JSON.stringify(seals)}\nout=${JSON.stringify(out)}\n${before}\n${POKE}echo "status=$?"`],
    { encoding: "utf8", env: { ...clean, ...(dir === undefined ? {} : { SITE_REFRESH_POKE_DIR: fwd(dir) }), ...env } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const pokeDir = (name) => { const d = join(scratch, name); mkdirSync(d, { recursive: true }); return d; };
const left = (d) => readdirSync(d);

test("the poke: left when the head moved (commits, or a seal), by the one name, and never when the run found nothing new", { skip: piecesSkip }, () => {
  assert.ok(POKE, "town-index-ingest.sh no longer leaves its poke the way this test reads it");
  const d = pokeDir("poke-moved");
  assert.deepEqual([poke({ dir: d }).stdout, left(d)], ["status=0\n", ["ingest"]], "the delta carried commits: one empty file, named for who left it");
  assert.equal(readFileSync(join(d, "ingest"), "utf8"), "", "it says nothing: the refresh reads the version for itself");
  const again = poke({ dir: d });
  assert.deepEqual([again.stdout, again.stderr, left(d)], ["status=0\n", "", ["ingest"]], "a second poke on top of one not yet taken is the same one file");
  const quiet = pokeDir("poke-nothing-new");
  assert.deepEqual([poke({ dir: quiet, out: NOTHING_NEW }).stdout, left(quiet)], ["status=0\n", []], "nothing new: no poke");
  assert.deepEqual(left(pokeDir("poke-stub")), []);
  assert.deepEqual([poke({ dir: quiet, out: "delta · nothing new" }).stdout, left(quiet)], ["status=0\n", []], "an answer that names no commits is not a move");
  const seal = pokeDir("poke-seal");
  assert.deepEqual([poke({ dir: seal, out: NOTHING_NEW, seals: "a".repeat(40) }).stdout, left(seal)], ["status=0\n", ["ingest"]], "a crossing's seal was ingested on the way: the head moved");
  for (const n of ["(10 commits)", "(1 commits)", "(207 commits)"]) {
    const each = pokeDir(`poke-${n.replace(/\W/g, "")}`);
    poke({ dir: each, out: MOVED.replace("(3 commits)", n) });
    assert.deepEqual(left(each), ["ingest"], n);
  }
});

test("the poke: OFF unless the setting names a directory that exists, and the script never makes one", { skip: piecesSkip }, () => {
  const d = pokeDir("poke-off");
  for (const [what, args] of [
    ["unset", { dir: undefined }],
    ["set and empty (what the site refresh hands its own levelling run)", { dir: undefined, env: { SITE_REFRESH_POKE_DIR: "" } }],
    ["naming a directory that is not there", { dir: join(d, "no-such-directory") }],
    ["naming a file, not a directory", { dir: (writeFileSync(join(scratch, "poke-is-a-file"), ""), join(scratch, "poke-is-a-file")) }],
  ]) {
    const r = poke(args);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "status=0\n", ""], `${what}: nothing is done and nothing is said`);
  }
  assert.deepEqual(left(d), [], "and nothing was made anywhere");
  assert.equal(existsSync(join(d, "no-such-directory")), false);
});

test("the poke: one that cannot be left is one line, the same exit code, and the run goes on", { skip: piecesSkip }, () => {
  const d = pokeDir("poke-unwritable");
  // the touch fails (a read-only directory, a full disk): stood in for by a touch that cannot, so this runs on any machine
  const r = poke({ dir: d, before: "touch() { return 1; }" });
  assert.equal(r.stdout, "status=0\n", "the lines end 0 whatever the touch did, and the script's last line (its state file) still decides the exit code");
  assert.equal(r.stderr.trim().split("\n").length, 1, "one line");
  assert.match(r.stderr, /^\[town-index\] no poke could be left in .*poke-unwritable for the site refresh \(its next tick surveys anyway\)$/m);
  assert.deepEqual(left(d), []);
  // where the lines sit: after the delta has committed, above the run's last line, so the exit code is the state file's as before
  assert.ok(SCRIPT.indexOf(POKE) > SCRIPT.indexOf('if ! out="$(run "$TARGET")"; then'), "after the delta's own run");
  assert.match(SCRIPT.slice(SCRIPT.indexOf(POKE) + POKE.length), /^echo "\[town-index\] \$out"\nw2_state "\$STATE" [^\n]*\n$/, "and the script still ends on the two lines it ended on");
});

test("the poke's setting: read from the office's env file only when UNSET, so the timer's run finds it and an empty one stays empty", { skip: piecesSkip }, () => {
  assert.ok(POKE_SETTING, "town-index-ingest.sh no longer looks the poke directory up the way this test reads it");
  assert.equal(POKE_SETTING.split("/etc/postmark-office.env").length - 1, 2, "the one file, tested for and read");
  const envFile = join(scratch, "office.env");
  writeFileSync(envFile, 'TOWN_PUSH=1\nSITE_REFRESH_POKE_DIR="/srv/postmark-office/refresh-poke"\nSTAMP_LINES=store\n');
  const lookup = (env) => {
    const clean = { ...process.env };
    delete clean.SITE_REFRESH_POKE_DIR;
    const r = spawnSync("bash", ["-c", `set -uo pipefail\n${POKE_SETTING.split("/etc/postmark-office.env").join(fwd(envFile))}printf '%s' "\${SITE_REFRESH_POKE_DIR-UNSET}"`], { encoding: "utf8", env: { ...clean, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.equal(lookup({}), "/srv/postmark-office/refresh-poke", "unset (the timer's unit): the office's line, its quotes dropped");
  assert.equal(lookup({ SITE_REFRESH_POKE_DIR: "" }), "", "set and empty: left empty, never looked up (the refresh's own levelling run must not poke the refresh)");
  assert.equal(lookup({ SITE_REFRESH_POKE_DIR: "/elsewhere" }), "/elsewhere", "set (the ferry's unit, from its env file): the environment wins");
  writeFileSync(envFile, "TOWN_PUSH=1\n");
  assert.equal(lookup({}), "", "no such line there: nothing");
});

test("the script, run whole: a run that moved the head leaves the poke; with the setting empty, or nothing new, it leaves none and ends the same", { skip }, () => {
  const l = lab("poke-whole");
  const d = pokeDir("poke-whole-dir");
  const off = runSync(envFor(l, { PG_LAW_INGESTER_PASSWORD: "pw", STUB_ANSWER: MOVED }));
  assert.deepEqual([off.status, state(l).status, left(d)], [0, "ok", []], "the setting empty: the run is the run it was");
  const quiet = runSync(envFor(l, { PG_LAW_INGESTER_PASSWORD: "pw", SITE_REFRESH_POKE_DIR: fwd(d), STUB_ANSWER: NOTHING_NEW }));
  assert.deepEqual([quiet.status, left(d)], [0, []], "nothing new: no poke");
  const moved = runSync(envFor(l, { PG_LAW_INGESTER_PASSWORD: "pw", SITE_REFRESH_POKE_DIR: fwd(d), STUB_ANSWER: MOVED }));
  assert.deepEqual([moved.status, state(l).status, left(d)], [0, "ok", ["ingest"]]);
  assert.equal(moved.stdout, off.stdout, "and it printed what the run without a poke printed");
});
