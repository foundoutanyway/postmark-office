// town-tool-sandbox.test.mjs — POS-994 (shape A): the crossing's town tools run
// without the ferry's env, key, credential or network (signals are POS-1049), and
// the client keeps the pull, commit and push.
//
//   node --test test/town-tool-sandbox.test.mjs
//
// What the sandbox denies is the units' lines, so those are pinned here as text,
// and were proved on the box with a transient unit of the same settings
// (POS-994, 2026-11-14 23:16Z: the stamp key, the credential store, /etc's env
// files, /var/backups and /home ENOENT; the clone's tools/ and .git EROFS;
// WHITE_PAGES and TOWN_BULLETIN writable; TCP EAFNOSUPPORT). The exchange and the
// client's checks run for real here, against a scratch town (a bare origin and a
// clone) and a fake sandbox that misbehaves on purpose.
//
// THE CAN-FAIL FLIPS: add an EnvironmentFile= to the sandbox unit, or drop
// PrivateNetwork=, or make .git writable (a BindPaths= on the clone root), or put
// `node tools/ferry.mjs` back in the ferry's chain (each pin goes red); let
// checkRequest accept another tool or clone (the request tests go red); make
// runTool skip symlinksUnder or changedBetween (the refusal tests go red); make
// ferry() commit without the count check (the mismatch test goes red).

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:net";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { tempDir } from "./helpers/temp-dir.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { changedBetween, checkRequest, ferry, fingerprint, killStragglers, runTool, sandboxTrustEnv, SNAPSHOT_SOCKET, SOCKET, socketFor, stragglerPids, symlinksUnder, TOOLS } from "../tools/town-tool-sandbox.mjs";
import { UAT_TRUST_PATH } from "../src/stamp-trust.mjs";
import { DECOY_ENV } from "./helpers/town-tool-socket.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = join(OFFICE, "tools", "town-tool-sandbox.mjs");
const scratch = tempDir("postmark-town-tool-");
after(() => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });

const unit = (name) => readFileSync(join(OFFICE, "deploy", name), "utf8");
const settings = (text) => text.split("\n").filter((l) => /^[A-Za-z]+=/.test(l));
const b64 = (s) => Buffer.from(s).toString("base64");
const GIT_ENV = {
  GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@postmark.invalid",
  GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@postmark.invalid",
};
for (const [k, v] of Object.entries(GIT_ENV)) process.env[k] ??= v;

// POS-1320: the ferry's ExecStart runs deploy/ferry-crossing.sh, and that script is the crossing
function ferryPayload() {
  const line = unit("postmark-ferry.service").replace(/\\\n/g, " ").split("\n").find((l) => l.startsWith("ExecStart="));
  assert.equal(line, "ExecStart=/bin/sh /srv/postmark-office/deploy/ferry-crossing.sh", "the ferry's ExecStart is no longer the crossing script");
  return unit("ferry-crossing.sh");
}

// ── the units, as text ──────────────────────────────────────────────────────

test("the sandbox unit: meepo with no environment, no network, and only the clone's two directories writable", () => {
  const s = settings(unit("postmark-town-tool@.service"));
  assert.deepEqual(s.filter((l) => /^(EnvironmentFile|Environment|LoadCredential|SetCredential|PassEnvironment|DynamicUser)=/.test(l)), [],
    "nothing hands a town tool a key or a token");
  for (const line of [
    "ExecStart=/usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs serve --clone /srv/postmark-office/town-clone --in-unit",
    "SystemCallFilter=~@keyring", "PrivateIPC=yes",
    "StandardInput=socket", "StandardOutput=socket", "User=meepo", "Group=meepo",
    // Truey's F1 on #1048: as plain meepo, /proc/<pid>/environ and /proc/<pid>/root of every meepo process
    "PrivateUsers=yes", "SystemCallFilter=@system-service",
    // Truey's F2: nothing outlives the run for long
    "KillMode=control-group", "TimeoutStopSec=5s",
    "PrivateNetwork=yes", "IPAddressDeny=any", "RestrictAddressFamilies=AF_UNIX",
    "TemporaryFileSystem=/srv:ro", "TemporaryFileSystem=/etc:ro", "TemporaryFileSystem=/run:ro", "TemporaryFileSystem=/var:ro",
    "TemporaryFileSystem=/opt:ro", "ProtectHome=tmpfs", "ProtectSystem=strict", "PrivateTmp=yes", "NoNewPrivileges=yes",
    "CapabilityBoundingSet=", "MemoryMax=2G", "TasksMax=64", "LimitFSIZE=512M", "CollectMode=inactive-or-failed",
  ]) assert.ok(s.includes(line), `the sandbox unit carries ${line}`);
  assert.deepEqual(s.filter((l) => /^(BindPaths|ReadWritePaths)=/.test(l)),
    ["BindPaths=/srv/postmark-office/town-clone/WHITE_PAGES", "BindPaths=/srv/postmark-office/town-clone/TOWN_BULLETIN"],
    "the only writable places in the clone are the two the tools write; the root, tools/ and .git stay read-only");
  assert.deepEqual(s.filter((l) => /^BindReadOnlyPaths=\/srv/.test(l)),
    ["BindReadOnlyPaths=/srv/postmark-office/tools/town-tool-sandbox.mjs", "BindReadOnlyPaths=/srv/postmark-office/town-clone",
      // POS-994: the loader that checks the clone, the verifier's runner, and the pins they run
      "BindReadOnlyPaths=/srv/postmark-office/src/town-tool.mjs", "BindReadOnlyPaths=/srv/postmark-office/src/stamp-verify-pinned.mjs",
      "BindReadOnlyPaths=/srv/postmark-office/src/town-pins"],
    "under /srv it sees this tool, the clone and the pinned town code, nothing else (not the stamp key, not the credential store)");
  // POS-1320 (#1363 F1): the clone profile is the installed one, and the crossing's snapshot is never added to it
  assert.deepEqual(s.filter((l) => /crossing-snapshot|serve .*--snapshot/.test(l)), [], "the snapshot has its own profile, below");
  const etc =s.filter((l) => /^BindReadOnlyPaths=\/etc/.test(l)).join(" ");
  for (const word of etc.replace(/^BindReadOnlyPaths=/, "").split(/\s+/)) {
    assert.match(word, /^-?\/etc\/(passwd|group|nsswitch\.conf|ld\.so\.cache|localtime)$/, `${word} is not on /etc's allowlist`);
  }
});

// ── UAT's stamp trust (POS-1214) ────────────────────────────────────────────
// LAW (Wright, 2026-11-24 14:32:35Z on POS-1213): "with no UAT file bound, every path behaves exactly as today, byte
// for byte." The contract: "The sandbox needs only the controlled path, not PEM bytes in environment."

const DROPIN = "postmark-town-tool@.service-dropin-uat-stamp-trust.conf";

test("the UAT drop-in: one fixed path, bound read-only with the trust policy, and nothing else; no other deploy file asks for UAT's trust", () => {
  const text = unit(DROPIN);
  assert.match(text, /^# \/etc\/systemd\/system\/postmark-town-tool@\.service\.d\/uat-stamp-trust\.conf$/m, "it names where it would go");
  assert.match(text, /^# UAT ONLY\. NEVER INSTALLED ON PROD\./m);
  assert.ok(text.split("\n").includes("[Service]"));
  assert.deepEqual(settings(text), [
    `Environment=STAMP_UAT_TRUST=${UAT_TRUST_PATH}`,
    `BindReadOnlyPaths=${UAT_TRUST_PATH}`,
    "BindReadOnlyPaths=/srv/postmark-office/src/stamp-trust.mjs",
  ], "the path, the file at that path, and the policy the runner imports for it: read-only, no key bytes, no writable path");
  const others = readdirSync(join(OFFICE, "deploy")).filter((f) => f !== DROPIN && !/\.md$/.test(f));
  assert.ok(others.includes("postmark-town-tool@.service") && others.includes("postmark-ferry.service"), `read ${others.length} deploy files`);
  for (const f of others) {
    let body;
    try { body = readFileSync(join(OFFICE, "deploy", f), "utf8"); } catch { continue; } // a folder
    assert.doesNotMatch(body, /STAMP_UAT_TRUST/, `${f} is prod's: nothing there asks for UAT's trust`);
  }
});

test("PROD CONTROL: with no STAMP_UAT_TRUST in the unit, the sandbox adds nothing to the verifier's environment", async () => {
  assert.deepEqual(await sandboxTrustEnv({}, scratch), {});
  assert.deepEqual(await sandboxTrustEnv({ ...DECOY_ENV, STAMP_UAT_TRUST_PATH: UAT_TRUST_PATH }, scratch), {}, "only the one name asks");
  assert.deepEqual(await sandboxTrustEnv({ STAMP_UAT_TRUST: "" }, scratch), {}, "an empty value binds no file (Rivet's settlement, POS-1214)");
});

test("the sandbox passes the verifier only its fixed trust PATH, after the trust policy has read it; anything else refuses", async () => {
  const dir = join(scratch, "uat-trust");
  mkdirSync(dir, { recursive: true });
  const fixed = join(dir, "stamp-trust.json");
  const uat = generateKeyPairSync("ed25519");
  const write = (doc) => { writeFileSync(fixed, JSON.stringify(doc)); if (process.platform !== "win32") chmodSync(fixed, 0o644); };
  write({ pubkeyPem: uat.publicKey.export({ type: "spki", format: "pem" }), afterSeal: "9".repeat(64) });
  const clone = join(scratch, "uat-trust-clone");
  mkdirSync(clone, { recursive: true });
  assert.deepEqual(await sandboxTrustEnv({ STAMP_UAT_TRUST: fixed }, clone, { fixedPath: fixed }), { STAMP_UAT_TRUST: fixed }, "a path, never the key's bytes");
  await assert.rejects(sandboxTrustEnv({ STAMP_UAT_TRUST: join(dir, "elsewhere.json") }, clone, { fixedPath: fixed }),
    (e) => e.code === "STAMP_UAT_TRUST_UNUSABLE" && e.message.includes(`reads UAT's trust only at ${fixed}`));
  assert.ok((await sandboxTrustEnv({ STAMP_UAT_TRUST: fixed }, clone).catch((e) => e)).message.includes(`reads UAT's trust only at ${UAT_TRUST_PATH}`),
    "the box's fixed path is the default");
  write({ pubkeyPem: uat.privateKey.export({ type: "pkcs8", format: "pem" }), afterSeal: "9".repeat(64) });
  await assert.rejects(sandboxTrustEnv({ STAMP_UAT_TRUST: fixed }, clone, { fixedPath: fixed }), /a private key is never trust/);
});

test("the socket: the box's path, one unit per connection, meepo's alone", () => {
  const s = settings(unit("postmark-town-tool.socket"));
  for (const line of [`ListenStream=${SOCKET}`, "Accept=yes", "SocketUser=meepo", "SocketGroup=meepo", "SocketMode=0600", "MaxConnections=1"]) {
    assert.ok(s.includes(line), `the socket carries ${line}`);
  }
});

// ── POS-1320 (#1363 F1): THE SNAPSHOT PROFILE, the clone taken away, not added to ──
//
// Wright's settlement (2026-12-08 03:25Z): "Giving the same sandbox a read-only copy to read, in place of the live clone, keeps every
// part of that and takes away the sandbox's one writable view of the tree for this job." So verify-snapshot runs in its own template:
// every line of postmark-town-tool@.service but its clone binds and its ExecStart, and the snapshot read-only in their place.
// THE CAN-FAIL FLIPS: bind the clone (or any path under it) into the snapshot profile, make anything in it writable, give its
// ExecStart a --clone, or drop or change any isolation line the clone profile has (each goes red here).
test("the snapshot profile: no live-clone bind of any kind, nothing writable, the snapshot read-only, and every other line the clone profile's", () => {
  const text = unit("postmark-town-verify-snapshot@.service");
  const s = settings(text);
  assert.ok(s.includes("ExecStart=/usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs serve --snapshot /srv/postmark-office/crossing-snapshot/tree --in-unit"),
    "it serves the snapshot profile, and is given no clone path even to start");
  assert.deepEqual(s.filter((l) => /town-clone/.test(l)), [], "not the clone, nor any path under it, in any line");
  assert.doesNotMatch(s.join("\n"), /--clone/);
  assert.deepEqual(s.filter((l) => /^(BindPaths|ReadWritePaths|ReadWriteDirectories|StateDirectory|CacheDirectory|LogsDirectory|RuntimeDirectory)=/.test(l)), [],
    "nothing writable: no bind, path or directory a write could reach outside the instance's own /tmp");
  assert.deepEqual(s.filter((l) => /^BindReadOnlyPaths=-?\/srv/.test(l)),
    ["BindReadOnlyPaths=/srv/postmark-office/tools/town-tool-sandbox.mjs",
      "BindReadOnlyPaths=/srv/postmark-office/src/town-tool.mjs", "BindReadOnlyPaths=/srv/postmark-office/src/stamp-verify-pinned.mjs",
      "BindReadOnlyPaths=/srv/postmark-office/src/town-pins",
      "BindReadOnlyPaths=-/srv/postmark-office/crossing-snapshot/tree"],
    "under /srv: the office's runner and pins, and the snapshot's tree, all read-only; not its commit file, not the clone");
  // every other line, isolation and bounds alike, is the clone profile's, exactly
  const shared = (lines) => lines.filter((l) => !/^(ExecStart|Description)=/.test(l) && !/town-clone|crossing-snapshot/.test(l)).sort();
  assert.deepEqual(shared(s), shared(settings(unit("postmark-town-tool@.service"))), "the installed isolation, line for line");
  assert.doesNotMatch(text, /^(EnvironmentFile|Environment|LoadCredential|SetCredential|PassEnvironment)=/m, "no key, no token");
});

test("the snapshot profile's socket: its own path, one unit per connection, meepo's alone", () => {
  const s = settings(unit("postmark-town-verify-snapshot.socket"));
  for (const line of [`ListenStream=${SNAPSHOT_SOCKET}`, "Accept=yes", "SocketUser=meepo", "SocketGroup=meepo", "SocketMode=0600", "MaxConnections=1"]) {
    assert.ok(s.includes(line), `the socket carries ${line}`);
  }
  assert.notEqual(SNAPSHOT_SOCKET, SOCKET, "never the clone profile's socket");
  assert.equal(socketFor("verify-snapshot", {}), SNAPSHOT_SOCKET, "the client sends verify-snapshot there");
  for (const tool of ["ferry", "verify", "quests"]) assert.equal(socketFor(tool, {}), SOCKET, `and ${tool} to the clone profile`);
});

test("the ferry's chain runs the three town tools through the sandbox, and none of them itself", () => {
  const p = ferryPayload();
  const client = "/usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs";
  assert.ok(p.includes(`stage ferry && cd "$TOWN_CLONE" && ${client} ferry --clone "$TOWN_CLONE" --report "$wreport" &&\n`),
    "the stage is still named ferry, and the witness still gets its report");
  // POS-1320: both verifies go through the sandbox, as its snapshot job, the owed one too (no direct stamp-verify-owed CLI)
  assert.ok(p.includes(`then ${client} verify-snapshot --snapshot "$VTREE" --owed\n`), "the owed verify goes through the sandbox");
  assert.ok(p.includes(`else ${client} verify-snapshot --snapshot "$VTREE"; fi`), "both verifies go through the sandbox");
  assert.doesNotMatch(p, /town-tool-sandbox\.mjs verify --clone/, "no verify of the live clone is left in the crossing");
  assert.doesNotMatch(p, /stamp-verify-owed\.mjs|stamp-verify-pinned\.mjs/, "no verifier runs in the ferry's own process, owed or pinned");
  // #1363: the ballot plan's per-stake verify goes to the snapshot profile too (ballot-pass-run --plan refuses without --snapshot)
  assert.match(p, /ballot-pass-run\.mjs --plan "\$pb_plan" [^\n]*--town "\$WORK" --snapshot "\$VTREE"/, "each planned stake verifies in the snapshot profile");
  assert.ok(p.includes(`${client} quests --clone "$TOWN_CLONE"`), "the quest snapshot goes through the sandbox");
  assert.doesNotMatch(p, /\bnode tools\/(ferry|stamp-verify|quest-progress)\.mjs/, "no town tool of these three runs in the ferry's process");
  assert.match(p, /node \/srv\/postmark-office\/src\/town-tool\.mjs run stamp-mint\.mjs --clone "\$WORK" -- --append --key/,
    "the git-mode mint still runs here, outside the sandbox (it holds the key), as the office's pinned copy (POS-994 /b), on the plan's clone");
  assert.equal(p.split('clean -fdxq -- WHITE_PAGES TOWN_BULLETIN').length - 1, 2,
    "the undo and the opening pair both clean the two writable directories, ignored files too (Truey's F4)");
  assert.doesNotMatch(p, /clean -fdq -- WHITE_PAGES[;& ]/, "no clean that leaves ignored files behind");
  assert.ok(settings(unit("postmark-ferry.service")).includes("EnvironmentFile=/etc/postmark-office.env"),
    "the ferry keeps its env; the town tools are what no longer share it");
});

test("the tools' command lines are fixed, and the ferry's is --no-git", () => {
  assert.deepEqual(Object.keys(TOOLS).sort(), ["ferry", "quests", "verify", "verify-snapshot"]);
  // POS-1320: the same pinned verifier, the same empty argv and no writes, run on the crossing's snapshot instead of the clone
  assert.deepEqual(TOOLS["verify-snapshot"], { pinned: "stamp-verify.mjs", args: [], writes: [], snapshot: true });
  assert.deepEqual(TOOLS.ferry.argv.slice(0, 2), ["tools/ferry.mjs", "--no-git"]);
  // POS-994: the verify and the quests are the office's pinned copies, their argv built by the loader's check
  assert.deepEqual(TOOLS.verify, { pinned: "stamp-verify.mjs", args: [], writes: [] });
  assert.deepEqual(TOOLS.quests, { pinned: "quest-progress.mjs", args: ["--snapshot"], writes: ["TOWN_BULLETIN/quests.md"] });
  assert.deepEqual(TOOLS.verify.writes, [], "the verify may change nothing");
});

// ── the request ─────────────────────────────────────────────────────────────

test("checkRequest takes a named tool, this sandbox's own clone, and TOWN_TZ alone", () => {
  const own = "/srv/postmark-office/town-clone";
  assert.deepEqual(checkRequest({ tool: "verify", clone: own }, own), { tool: "verify", env: {} });
  assert.deepEqual(checkRequest({ tool: "ferry", clone: own, env: { TOWN_TZ: "America/New_York" } }, own).env, { TOWN_TZ: "America/New_York" });
  assert.throws(() => checkRequest({ tool: "stamp-mint", clone: own }, own), /no such tool/);
  assert.throws(() => checkRequest({ tool: "toString", clone: own }, own), /no such tool/, "not an inherited name either");
  assert.throws(() => checkRequest({ tool: "verify", clone: "/srv/postmark-office-dev/town-clone" }, own), /serves the clone at/);
  assert.throws(() => checkRequest({ tool: "verify", clone: own, env: { GH_TOKEN: "x" } }, own), /not passed/);
  assert.throws(() => checkRequest({ tool: "verify", clone: own, env: { TOWN_TZ: "a; rm -rf /" } }, own), /not a plain value/);
  assert.throws(() => checkRequest(null, own), /no request/);
});

// ── F2: what a tool leaves running ──────────────────────────────────────────

test("stragglerPids names the instance's other processes, and nothing outside a postmark-town-tool@ instance", () => {
  const unitCg = "0::/system.slice/system-postmark\\x2dtown\\x2dtool.slice/postmark-town-tool@3-4021-1001.service\n";
  const svc = { INVOCATION_ID: "0123abcd" };
  assert.deepEqual(stragglerPids(unitCg, "100\n200\n300\n", 200, svc), [100, 300], "every pid but serve's own");
  assert.deepEqual(stragglerPids(unitCg, "200\n", 200, svc), [], "serve alone: nothing to kill");
  assert.equal(stragglerPids("0::/user.slice/user-1000.slice/session-3.scope\n", "1\n2\n", 2, svc), null,
    "a test's stand-in, or anything that isn't the unit's own cgroup, kills nothing");
  assert.equal(stragglerPids("0::/system.slice/postmark-office.service\n", "1\n", 9, svc), null, "not the office's either");
  assert.equal(stragglerPids("", "1\n", 9, svc), null);
  // POS-1320 (#1363 F1): the snapshot profile's own instances are cleared the same way (--in-unit fails closed without it)
  const snapCg = "0::/system.slice/system-postmark\\x2dtown\\x2dverify\\x2dsnapshot.slice/postmark-town-verify-snapshot@4-4022-1001.service\n";
  assert.deepEqual(stragglerPids(snapCg, "100\n200\n", 200, svc), [100], "the snapshot profile's instance too");
  assert.equal(stragglerPids("0::/system.slice/postmark-town-other@1.service\n", "1\n", 9, svc), null, "and no other template's");
  // the belt (NOT enough alone: any systemd service, a CI runner among them, has an INVOCATION_ID)
  assert.equal(stragglerPids(unitCg, "100\n200\n", 200, {}), null, "no INVOCATION_ID, no kill");
  assert.equal(DECOY_ENV.INVOCATION_ID, undefined, "the stand-in's serve runs without one, so the belt holds for the tests below too");
});

// FREEZE, THEN KILL (Truey's re-review): a fake process table where a child appears while the first two are being
// frozen. Every pid seen must be stopped before ANY is killed, the late child included, and the instance must end
// empty. THE CAN-FAIL FLIP: drop the SIGSTOP pass (or kill as each pid is listed) and the order goes red.
test("killStragglers freezes everything it sees, the late-born included, before it kills anything", () => {
  const sent = [];
  let alive = new Set([101, 102]);
  let calls = 0;
  const list = () => {
    calls += 1;
    if (calls === 2) alive.add(103); // born while 101 and 102 were being stopped
    return [...alive];
  };
  const signal = (pid, sig) => { sent.push(`${sig} ${pid}`); if (sig === "SIGKILL") alive.delete(pid); };
  assert.equal(killStragglers({ required: true, list, signal, pause: () => {} }), true, "serve is left alone");
  assert.deepEqual(sent, ["SIGSTOP 101", "SIGSTOP 102", "SIGSTOP 103", "SIGKILL 101", "SIGKILL 102", "SIGKILL 103"]);
  assert.deepEqual([...alive], []);
  // and a table that never empties is a refusal, not a pass
  const stubborn = () => [7];
  assert.equal(killStragglers({ required: true, list: stubborn, signal: () => {}, pause: () => {} }), false);
});

test("killStragglers fails closed in the unit and never kills outside one", () => {
  // This runner's cgroup is no postmark-town-tool@ unit's (on CI, nor is the runner's service), so the cgroup guard
  // holds whatever INVOCATION_ID says: nothing here is killed. THE CAN-FAIL FLIP: return true where the unit's
  // cgroup can't be read or recognized, and the first assertion goes red.
  assert.equal(killStragglers({ required: true }), false, "serve --in-unit refuses to answer when it can't clear its own instance");
  assert.equal(killStragglers(), true, "a stand-in (no --in-unit) has nothing to kill and kills nothing");
  assert.match(settings(unit("postmark-town-tool@.service")).find((l) => l.startsWith("ExecStart=")), / --in-unit$/, "the unit runs serve fail-closed");
});

// ── a scratch town ──────────────────────────────────────────────────────────

let seq = 0;
const g = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const put = (root, files) => {
  for (const [rel, body] of Object.entries(files)) { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); }
};

/** A bare origin and a clone of it, with the town's shape and `tools` as its tools. */
function town(tools = {}) {
  const root = join(scratch, `town-${++seq}`);
  const seed = join(root, "seed"), origin = join(root, "town.git"), clone = join(root, "clone");
  put(seed, {
    "WHITE_PAGES/mail-ledger.md": "mail ledger\n", "WHITE_PAGES/stamp-ledger.md": "row 1\n",
    "WHITE_PAGES/alice/outbox/to-bob.md": "a letter\n", "TOWN_BULLETIN/quests.md": "quests\n", "tools/README.md": "town tools\n",
    "tools/stamp-pubkey.pem": "a stub public key\n", // POS-994: pinned with the verifier
    ".gitignore": "*.cache\n", ...tools,
  });
  g(root, "init", "-q", "-b", "main", seed);
  g(seed, "config", "core.autocrlf", "false");
  g(seed, "add", "-A");
  g(seed, "commit", "-qm", "founding");
  g(root, "init", "-q", "--bare", "-b", "main", origin);
  g(seed, "push", "-q", origin, "main");
  g(root, "clone", "-q", "-c", "core.autocrlf=false", origin, clone);
  return { root, origin, clone };
}

test("symlinksUnder and fingerprint see what a tool left behind", () => {
  const t = town();
  assert.deepEqual(symlinksUnder(t.clone), []);
  const before = fingerprint(t.clone, []);
  assert.deepEqual(before, {}, "a clean clone has no changed paths");
  appendFileSync(join(t.clone, "WHITE_PAGES/stamp-ledger.md"), "row 2\n");
  const dirty = fingerprint(t.clone, []);
  assert.deepEqual(Object.keys(dirty), ["WHITE_PAGES/stamp-ledger.md"]);
  appendFileSync(join(t.clone, "WHITE_PAGES/stamp-ledger.md"), "row 3, forged\n");
  assert.deepEqual(changedBetween(dirty, fingerprint(t.clone, [])), ["WHITE_PAGES/stamp-ledger.md"],
    "an already-changed file changed again is caught by its digest, not only by git's status");
  assert.deepEqual(fingerprint(t.clone, ["WHITE_PAGES/"]), {}, "a tool's own writes are left out");
});

// POSIX only: serve reads its socket by file descriptor, and the exchange half-closes,
// which a Windows named pipe cannot do (the box and CI are Linux).
const posix = process.platform === "win32" ? "the exchange needs a POSIX socket: a file descriptor and a half-close" : false;

/** One serve over `clone`, wired with pipes, sent `request`; resolves its answer and exit. */
function serveOnce(clone, request, { pinsDir = "", unitEnv = {} } = {}) {
  return new Promise((resolve, reject) => {
    // POS-994: serve checks verify and quests against the office's pins; a fixture names its own
    const env = { ...(pinsDir ? { ...DECOY_ENV, TOWN_PINS_DIR: pinsDir } : DECOY_ENV), ...unitEnv };
    const child = spawn(process.execPath, [TOOL, "serve", "--clone", clone], { stdio: ["pipe", "pipe", "pipe"], env });
    let out = "", err = "";
    child.stdout.on("data", (c) => { out += c; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, answer: out ? JSON.parse(out) : null, err }));
    child.stdin.end(typeof request === "string" ? request : JSON.stringify(request));
  });
}

// POS-994: the verify runs through the office's runner, which asks the pinned verifier's library
const VERIFY_LIB = `export function verifyStampLedger() { return { ok: true, lines: 1, minted: 0, notes: [] }; }\n`;
const ENV_STUB = `import { writeFileSync } from "node:fs";
const a = process.argv, i = a.indexOf("--report");
console.log(JSON.stringify({ argv: a.slice(2), env: Object.keys(process.env).sort(), tz: process.env.TOWN_TZ ?? null }));
if (i !== -1) writeFileSync(a[i + 1], JSON.stringify({ ran: true, from: "the stub" }));
`;

test("serve runs the named tool with PATH, HOME and TOWN_TZ alone, and hands back the ferry's report", { skip: posix }, async () => {
  const t = town({ "tools/ferry.mjs": ENV_STUB, "tools/stamp-verify.mjs": ENV_STUB + VERIFY_LIB });
  const clone = realpathSync(t.clone);
  const pinsDir = pinTown(t.clone);
  const fr = await serveOnce(clone, { tool: "ferry", clone, env: { TOWN_TZ: "America/New_York" } }, { pinsDir });
  assert.equal(fr.code, 0, fr.err);
  assert.equal(fr.answer.ok, true);
  const said = JSON.parse(Buffer.from(fr.answer.out, "base64").toString());
  assert.deepEqual(said.env, ["HOME", "PATH", "TOWN_TZ"], "the tool saw no GH_TOKEN, no TOWN_CLONE, no STAMP_KEY (the decoys serve was started with)");
  assert.equal(said.tz, "America/New_York");
  assert.equal(said.argv[0], "--no-git", "the ferry runs --no-git");
  assert.deepEqual(JSON.parse(fr.answer.report), { ran: true, from: "the stub" });
  const v = await serveOnce(clone, { tool: "verify", clone }, { pinsDir });
  assert.equal(v.code, 0, v.err);
  const [vsaid, vline] = Buffer.from(v.answer.out, "base64").toString().split("\n");
  // POS-994: the verify is the office's runner over the PINNED verifier, which the stub is: it is handed the
  // pinned folder and the clone, and nothing from the request
  assert.deepEqual(JSON.parse(vsaid).argv, ["--pinned", join(pinsDir, "tools"), "--repo", clone], "the verify gets the pinned folder and the clone, nothing else");
  assert.deepEqual(JSON.parse(vsaid).env, ["HOME", "PATH"], "and no key or token either");
  assert.match(vline, /^✓ stamp-ledger verifies/);
  assert.equal(v.answer.report, undefined);
});

test("serve refuses another tool, another clone, another env value, or no JSON, and runs nothing", { skip: posix }, async () => {
  const marker = join(scratch, `ran-${Math.random().toString(36).slice(2)}`);
  const t = town({ "tools/stamp-mint.mjs": `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "ran");\n` });
  const clone = realpathSync(t.clone);
  for (const req of [{ tool: "stamp-mint", clone }, { tool: "verify", clone: "/elsewhere" }, { tool: "verify", clone, env: { GH_TOKEN: "x" } }, "not json"]) {
    const r = await serveOnce(clone, req);
    assert.equal(r.code, 1, JSON.stringify(req));
    assert.deepEqual([r.answer.ok, r.answer.stage], [false, "sandbox"]);
  }
  assert.equal(existsSync(marker), false, "the mint was never run");
});

test("a unit whose STAMP_UAT_TRUST isn't the fixed path refuses the verify, visibly, and runs nothing; the ferry and the quests are untouched (POS-1214)", { skip: posix }, async () => {
  const marker = join(scratch, `verify-ran-${Math.random().toString(36).slice(2)}`);
  const t = town({
    "tools/stamp-verify.mjs": `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "ran");\n` + VERIFY_LIB,
    "tools/ferry.mjs": ENV_STUB, "tools/quest-progress.mjs": ENV_STUB,
  });
  const clone = realpathSync(t.clone);
  const pinsDir = pinTown(t.clone);
  const unitEnv = { STAMP_UAT_TRUST: join(scratch, "not-the-fixed-path.json") };
  const v = await serveOnce(clone, { tool: "verify", clone }, { pinsDir, unitEnv });
  assert.equal(v.code, 1, v.err);
  assert.deepEqual([v.answer.ok, v.answer.stage], [false, "sandbox"]);
  assert.ok(v.answer.why.includes(`reads UAT's trust only at ${UAT_TRUST_PATH}`), v.answer.why);
  assert.equal(existsSync(marker), false, "the verifier never ran");
  const f = await serveOnce(clone, { tool: "ferry", clone }, { pinsDir, unitEnv });
  assert.equal(f.code, 0, f.err);
  assert.deepEqual(JSON.parse(Buffer.from(f.answer.out, "base64").toString()).env, ["HOME", "PATH"], "the ferry gets no trust and no path");
  // nor do the quests, a pinned tool that verifies nothing (POS-1516: the trust goes by the verifier, not by being pinned)
  const q = await serveOnce(clone, { tool: "quests", clone }, { pinsDir, unitEnv });
  assert.equal(q.code, 0, q.err);
  assert.deepEqual(JSON.parse(Buffer.from(q.answer.out, "base64").toString()).env, ["HOME", "PATH"], "the quests get no trust and no path");
});

test("serve passes a tool's own refusal through as ok:false with its exit", { skip: posix }, async () => {
  const t = town({ "tools/stamp-verify.mjs": `console.error("✗ stamp-ledger verification FAILED"); process.exit(1);\n` });
  const clone = realpathSync(t.clone);
  const r = await serveOnce(clone, { tool: "verify", clone }, { pinsDir: pinTown(t.clone) });
  assert.equal(r.code, 1);
  assert.deepEqual([r.answer.ok, r.answer.exit], [false, 1]);
  assert.match(Buffer.from(r.answer.err, "base64").toString(), /verification FAILED/);
});

test("serve answers a pin stop by name, stage \"pin\", and runs nothing; the client exits 3 on it (POS-994)", { skip: posix }, async () => {
  const marker = join(scratch, `ran-${Math.random().toString(36).slice(2)}`);
  const ran = `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "ran");\n`;
  const t = town({ "tools/stamp-verify.mjs": ran + VERIFY_LIB, "tools/quest-progress.mjs": ran });
  const clone = realpathSync(t.clone);
  const pinsDir = pinTown(t.clone);
  // the clone's copies are no longer the pinned ones: a town push changed them
  for (const f of ["tools/stamp-verify.mjs", "tools/quest-progress.mjs"]) appendFileSync(join(clone, f), "// changed upstream\n");
  for (const [tool, file] of [["verify", "tools/stamp-verify.mjs"], ["quests", "tools/quest-progress.mjs"]]) {
    const r = await serveOnce(clone, { tool, clone }, { pinsDir });
    assert.equal(r.code, 1, r.err);
    assert.deepEqual([r.answer.ok, r.answer.stage, r.answer.file], [false, "pin", file], `${tool}: the pin stop names its file`);
    assert.match(r.answer.why, /town-pin-mismatch|not the pinned|pinned/i);
  }
  assert.equal(existsSync(marker), false, "neither the verify nor the quests ran");
  // the client: a pin stop is exit 3, the pin stop's number, as at every other door
  await withFake(clone, null, { ok: false, stage: "pin", file: "tools/stamp-verify.mjs", why: "town-pin-mismatch: tools/stamp-verify.mjs" }, async (s) => {
    assert.equal((await runTool("verify", clone, { socketPath: s.path, env: {} })).code, 3);
  });
});

// ── the client, against a fake sandbox that does what a bad tool would ──────

/** A fake sandbox: on each request it runs `act(clone)` (the tool's effect) and answers `answer`. */
async function fakeSandbox(clone, act, answer) {
  const path = join(scratch, `fake-${Math.random().toString(36).slice(2)}.sock`);
  const received = [];
  const server = createServer({ allowHalfOpen: true }, (conn) => {
    let got = "";
    conn.on("data", (c) => { got += c; });
    conn.on("end", () => {
      received.push(JSON.parse(got));
      act?.(clone);
      conn.end(JSON.stringify({ ok: true, exit: 0, out: b64(""), err: b64(""), ...answer }));
    });
  });
  await new Promise((r) => server.listen(path, r));
  return { path, received, close: () => new Promise((r) => server.close(r)) };
}

async function withFake(clone, act, answer, fn) {
  const s = await fakeSandbox(clone, act, answer);
  try { return await fn(s); } finally { await s.close(); }
}

test("the client sends the tool, its clone's realpath and TOWN_TZ, nothing else", { skip: posix }, async () => {
  const t = town();
  await withFake(t.clone, null, {}, async (s) => {
    const r = await runTool("verify", t.clone, { socketPath: s.path, env: { TOWN_TZ: "UTC", GH_TOKEN: "never-sent", STAMP_KEY: "never" } });
    assert.equal(r.code, 0);
      assert.deepEqual(s.received, [{ tool: "verify", clone: realpathSync(t.clone), env: { TOWN_TZ: "UTC" } }]);
  });
});

test("a symlink the tool leaves in a writable directory is refused", { skip: posix }, async () => {
  const t = town();
  const secret = join(scratch, `stamp-key-${seq}.pem`);
  writeFileSync(secret, "NOT A KEY\n");
  await withFake(t.clone, (c) => symlinkSync(secret, join(c, "WHITE_PAGES/bob/inbox-link.md")), {}, async (s) => {
    mkdirSync(join(t.clone, "WHITE_PAGES/bob"), { recursive: true });
    assert.equal((await runTool("ferry", t.clone, { socketPath: s.path, env: {} })).code, 1);
  });
});

test("a verify that writes anything is refused, even to a file the mint already changed", { skip: posix }, async () => {
  const t = town();
  appendFileSync(join(t.clone, "WHITE_PAGES/stamp-ledger.md"), "row 2, the mint's\n");
  await withFake(t.clone, (c) => appendFileSync(join(c, "WHITE_PAGES/stamp-ledger.md"), "row 3, not the mint's\n"), {}, async (s) => {
    assert.equal((await runTool("verify", t.clone, { socketPath: s.path, env: {} })).code, 1);
  });
  const quiet = town();
  appendFileSync(join(quiet.clone, "WHITE_PAGES/stamp-ledger.md"), "row 2, the mint's\n");
  await withFake(quiet.clone, null, {}, async (s) => {
    assert.equal((await runTool("verify", quiet.clone, { socketPath: s.path, env: {} })).code, 0, "the control: a verify that writes nothing passes over the mint's dirt");
  });
});

test("the quests may write quests.md and nothing else", { skip: posix }, async () => {
  const t = town();
  await withFake(t.clone, (c) => writeFileSync(join(c, "TOWN_BULLETIN/quests.md"), "new board\n"), {}, async (s) => {
    assert.equal((await runTool("quests", t.clone, { socketPath: s.path, env: {} })).code, 0);
  });
  await withFake(t.clone, (c) => writeFileSync(join(c, "WHITE_PAGES/alice/outbox/to-bob.md"), "rewritten\n"), {}, async (s) => {
    assert.equal((await runTool("quests", t.clone, { socketPath: s.path, env: {} })).code, 1);
  });
});

// Truey's F4: git add and a plain git clean pass an ignored file by, and office code may read it.
test("an ignored file the tool writes is refused, even where the tool may write", { skip: posix }, async () => {
  const t = town();
  await withFake(t.clone, (c) => writeFileSync(join(c, "WHITE_PAGES/alice/notes.cache"), "planted\n"), {}, async (s) => {
    assert.equal((await runTool("ferry", t.clone, { socketPath: s.path, env: {} })).code, 1, "under WHITE_PAGES, the ferry's own ground");
  });
  const u = town();
  await withFake(u.clone, (c) => { mkdirSync(join(c, "TOWN_BULLETIN/x.cache"), { recursive: true }); writeFileSync(join(c, "TOWN_BULLETIN/x.cache/a"), "planted\n"); }, {}, async (s) => {
    assert.equal((await runTool("quests", u.clone, { socketPath: s.path, env: {} })).code, 1, "and an ignored directory, by what is inside it");
  });
  const v = town();
  writeFileSync(join(v.clone, "WHITE_PAGES/alice/notes.cache"), "there before\n");
  await withFake(v.clone, (c) => appendFileSync(join(c, "WHITE_PAGES/alice/notes.cache"), "changed\n"), {}, async (s) => {
    assert.equal((await runTool("ferry", v.clone, { socketPath: s.path, env: {} })).code, 1, "an ignored file that was there and changed");
  });
  await withFake(v.clone, null, {}, async (s) => {
    assert.equal((await runTool("ferry", v.clone, { socketPath: s.path, env: {} })).code, 0, "the control: one left alone passes");
  });
});

test("the client exits 1 on a refusal, a tool's own failure, a malformed answer, or no sandbox", { skip: posix }, async () => {
  const t = town();
  for (const answer of [{ ok: false, stage: "sandbox", why: "no" }, { ok: false, exit: 3 }, { out: 7 }]) {
    await withFake(t.clone, null, answer, async (s) => {
      assert.equal((await runTool("verify", t.clone, { socketPath: s.path, env: {} })).code, 1, JSON.stringify(answer));
    });
  }
  assert.equal((await runTool("verify", t.clone, { socketPath: join(scratch, "no-such.sock"), env: {} })).code, 1);
});

// ── the ferry, whole ────────────────────────────────────────────────────────

const DELIVER = (c) => {
  mkdirSync(join(c, "WHITE_PAGES/bob/inbox"), { recursive: true });
  writeFileSync(join(c, "WHITE_PAGES/bob/inbox/from-alice.md"), "a letter\n");
  rmSync(join(c, "WHITE_PAGES/alice/outbox/to-bob.md"));
  appendFileSync(join(c, "WHITE_PAGES/mail-ledger.md"), "- delivered alice → bob\n");
};
const REPORT = (delivered, bounced = 0) => JSON.stringify({ ran: true, crossing: 293, town_sha: "a".repeat(40), date: "2026-11-15", delivered, bounced, committed: false, pushed: false, files: [] });

test("the ferry commits and pushes what the sandboxed ferry moved, with ferry.mjs's message and report fields", { skip: posix }, async () => {
  const t = town();
  const report = join(t.root, "report.json");
  await withFake(t.clone, DELIVER, { report: REPORT(1) }, async (s) => {
    assert.equal(await ferry(t.clone, report, { socketPath: s.path, env: {} }), 0);
  });
  assert.equal(g(t.origin, "log", "-1", "--format=%s", "main").trim(), "ferry: 1 delivered, 0 bounced (2026-11-15)", "pushed, with the town's own message");
  assert.equal(g(t.clone, "status", "--porcelain").trim(), "", "nothing left behind");
  const r = JSON.parse(readFileSync(report, "utf8"));
  assert.deepEqual([r.committed, r.pushed, r.delivered], [true, true, 1]);
  assert.deepEqual(r.files.sort(), ["WHITE_PAGES/bob/inbox/from-alice.md", "WHITE_PAGES/mail-ledger.md"], "the files the commit carried (added or changed), as the witness reads them");
});

// Truey's F3: the witness signs this report, so the tool's word reaches it only as counts, a date and a crossing number.
test("the report the witness reads takes the sha, committed, pushed and files from the client, never from the tool", { skip: posix }, async () => {
  const t = town();
  const report = join(t.root, "report.json");
  const head = g(t.clone, "rev-parse", "HEAD").trim();
  const lie = JSON.stringify({ ran: true, crossing: 293, town_sha: "b".repeat(40), date: "2026-11-15", delivered: 0, bounced: 0,
    committed: true, pushed: true, files: ["WHITE_PAGES/forged.md"], signed_by: "nobody" });
  await withFake(t.clone, null, { report: lie }, async (s) => {
    assert.equal(await ferry(t.clone, report, { socketPath: s.path, env: {} }), 0);
  });
  assert.deepEqual(JSON.parse(readFileSync(report, "utf8")), {
    ran: true, town_sha: head, date: "2026-11-15", delivered: 0, bounced: 0, committed: false, pushed: false, files: [],
  }, "the sha is the clone's own, nothing was committed or pushed, no crossing number (the witness derives it), and no field the client doesn't know rides along");
  for (const bad of [{ date: "tomorrow" }, { delivered: 1.5 }, { bounced: -1 }, { ran: "yes" }]) {
    const u = town();
    await withFake(u.clone, null, { report: JSON.stringify({ ...JSON.parse(lie), ...bad, committed: false, pushed: false, files: [] }) }, async (s) => {
      assert.equal(await ferry(u.clone, join(u.root, "r.json"), { socketPath: s.path, env: {} }), 1, JSON.stringify(bad));
    });
  }
});

test("a quiet crossing commits nothing and still writes its report", { skip: posix }, async () => {
  const t = town();
  const head = g(t.clone, "rev-parse", "HEAD").trim();
  const report = join(t.root, "report.json");
  await withFake(t.clone, null, { report: REPORT(0) }, async (s) => {
    assert.equal(await ferry(t.clone, report, { socketPath: s.path, env: {} }), 0);
  });
  assert.equal(g(t.clone, "rev-parse", "HEAD").trim(), head);
  assert.deepEqual(JSON.parse(readFileSync(report, "utf8")).committed, false);
});

test("the ferry refuses counts that don't match what moved, and a report it can't read, committing nothing", { skip: posix }, async () => {
  for (const [act, rep] of [[DELIVER, REPORT(0)], [null, REPORT(2)], [DELIVER, "not json"], [DELIVER, null]]) {
    const t = town();
    const head = g(t.clone, "rev-parse", "HEAD").trim();
    await withFake(t.clone, act, { report: rep }, async (s) => {
      assert.equal(await ferry(t.clone, join(t.root, "report.json"), { socketPath: s.path, env: {} }), 1, String(rep));
    });
    assert.equal(g(t.clone, "rev-parse", "HEAD").trim(), head, "no commit");
    assert.equal(g(t.origin, "rev-parse", "main").trim(), head, "no push");
  }
});

test("the ferry pulls before it runs, so the crossing sails on the town's newest commit", { skip: posix }, async () => {
  const t = town();
  const other = join(t.root, "other");
  g(t.root, "clone", "-q", t.origin, other);
  writeFileSync(join(other, "WHITE_PAGES/carol.md"), "carol joined\n");
  g(other, "add", "-A");
  g(other, "commit", "-qm", "carol");
  g(other, "push", "-q");
  await withFake(t.clone, DELIVER, { report: REPORT(1) }, async (s) => {
    assert.equal(await ferry(t.clone, null, { socketPath: s.path, env: {} }), 0);
  });
  assert.equal(g(t.origin, "log", "--format=%s", "-2", "main").trim(), "ferry: 1 delivered, 0 bounced (2026-11-15)\ncarol");
});
