// site-refresh-net-blip.test.mjs — POS-1717: a GitHub blip skips the site refresh's tick instead of failing the unit (new file).
//
// THE INSTANCE (18 December 2026): the sentinel barked site_refresh DOWN four times, each the box's site refresh failing on one short GitHub failure
// ("Failed to connect to github.com port 443", "The requested URL returned error: 503", "FAILED at line 448 (exit 128)"), and two of them held the hotfix
// release/2026-w50.12 back about forty minutes. survey() ran its two fetches and its ls-remote bare under `set -Eeuo pipefail`, so one failed read ended the run.
//
// WHAT THIS HOLDS, on the shipped text of deploy/site-refresh.sh run under bash (test/helpers/site-refresh-survey.mjs: a fake git that can fail a read N times,
// a local office), the survey, the skipped tick, the decision and the convergence loop all verbatim, only build_once a stand-in:
//   · a read that fails once and then answers is tried again, and the tick builds as it would have;
//   · one that keeps failing before any build exits 0 with one WARN naming it, leaves the board and state.json byte for byte, builds nothing, and spends its pokes;
//   · one that fails only on the re-survey after a publish still reports `published`, names the read, and exits 0;
//   · a read that failed never becomes part of a key;
//   · a failure that is not the network's still fails the run, untried;
// and, outside the fake git: each try is bounded by the real `timeout`, and git's real words for an unreachable remote count as the network's while a
// remote path that is no repository does not.
//
//   node --test test/site-refresh-net-blip.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { GITHUB_BLIP, SCRIPT, fn, keyBefore, localOffice, runSurvey, surveyDir } from "./helpers/site-refresh-survey.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";

const posix = (p) => p.replace(/\\/g, "/");
// bash's own spelling of an absolute path: on Windows (Git Bash) a drive is /g/…, so the poke directory reads as absolute there as it does on the box
const bashAbs = (p) => posix(p).replace(/^([A-Za-z]):\//, (_, d) => `/${d.toLowerCase()}/`);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const piece = (re, what) => { const m = SCRIPT.match(re); assert.ok(m, `deploy/site-refresh.sh no longer has ${what}; this test reads it`); return m[0]; };

const SKIP = () => piece(/^if \[ -n "\$SURVEY_MISSED" \]; then\n[\s\S]*?\n^fi\n/m, "the skipped tick after the first survey (POS-1717)");
const DECIDE = () => piece(/^LAST="\$\( \[ -f "\$STATE" \][\s\S]*?(?=\n# ── dependencies, installed only)/m, "the decision after the first survey");
const LOOP = () => piece(/^while :; do\n[\s\S]*?\n^done\n/m, "the convergence loop");
const STATE_WRITE = () => piece(/^ {2}printf '\{\\n "key": "%s"[^\n]*\n[^\n]*> "\$STATE"\n/m, "the state line a pass writes");
const REPORT = () => piece(/^report\(\) \{ # status detail\n[\s\S]*?\n\}\n/m, "report(), the board's writer");
const SETTINGS = () => piece(/^NET_SECS="\$\{SITE_REFRESH_NET_SECS:-60\}"\n[\s\S]*?^NET_WAIT=\$\(\(10#\$NET_WAIT\)\)\n/m, "the network reads' settings (NET_SECS, NET_WAIT)");

// The three reads, by the fake git's name for each, and the label the script gives it: read from the script, never retyped.
const LABELS = Object.fromEntries([...fn("survey").matchAll(/net_read "([^"]+)" git (-C "\$TOWN" fetch|-C "\$SITE" fetch|ls-remote)/g)]
  .map(([, label, read]) => [read.includes("TOWN") ? "town-fetch" : read.includes("SITE") ? "site-fetch" : "ls-remote", label]));
const READS = ["town-fetch", "site-fetch", "ls-remote"];
// the hash of an empty answer: what the old `ls-remote | sha1sum` made of a failed listing, had pipefail not stopped it first
const EMPTY_SHA1 = "da39a3ee5e6b4b0d3255bfef95601890afd80709";

// A stand-in pass: it counts, says the shipped pass line's head, rings the office's /__built (where a test changes the weather "during the pass"), and writes
// state.json with the shipped pass's own line. Everything that decides is the script's.
const stubPass = () => ["build_once() {", "  PASSES=$((PASSES + 1))", '  local index_seen="$INDEX_AS_OF" rel=x', '  say "pass $PASSES — town $(echo "$TOWN_SHA" | cut -c1-8)"',
  '  curl -fsS --max-time 5 "$API/__built" >/dev/null 2>&1 || true', "  PUBLISHED=x", STATE_WRITE(), "}"].join("\n");

let onBuilt = () => {};
const office = await localOffice({ "/__built": () => { onBuilt(); return { status: 200, headers: {} }; } });
after(() => office.close());

const BUILT = "a".repeat(40);
const NOW = "b".repeat(40);
const BOARD_BEFORE = '{\n "at": "2026-12-18T21:10:00Z",\n "status": "quiet",\n "detail": "the run before"\n}\n';

/** A survey folder whose last build was the town BUILT (state.json, and the board that run left), whose town is now NOW, and a poke directory beside it. */
function tick() {
  const dir = surveyDir(NOW);
  writeFileSync(join(dir, "state.json"), `{\n "key": "${keyBefore(BUILT)}",\n "built_at": "x",\n "town_sha": "${BUILT}",\n "index_as_of": "",\n "site_main": "x",\n "release_tag": "x",\n "release_dir": "x"\n}\n`);
  writeFileSync(join(dir, "board.json"), BOARD_BEFORE);
  const pokes = join(dir, "refresh-poke");
  mkdirSync(pokes);
  return {
    dir, pokes,
    fail: (read, times, said) => { writeFileSync(join(dir, `fail-${read}`), String(times)); if (said) writeFileSync(join(dir, `fail-${read}.said`), `${said}\n`); },
    asked: () => (existsSync(join(dir, "git-asked")) ? readFileSync(join(dir, "git-asked"), "utf8").split("\n").filter(Boolean) : []),
    board: () => readFileSync(join(dir, "board.json"), "utf8"),
    state: () => readFileSync(join(dir, "state.json"), "utf8"),
  };
}
const askedOf = (asked, read) => asked.filter((l) => (read === "ls-remote" ? l.startsWith("ls-remote ") : l.startsWith(`-C ${read.split("-")[0]} ${read.split("-")[1]} `)));

/** One whole start below the lock: the survey, the skipped tick, the decision and the loop, all shipped text; only the pass is a stand-in. */
function run(t, { poke = "" } = {}) {
  if (poke) writeFileSync(join(t.pokes, poke), "");
  const d = posix(t.dir);
  return runSurvey({ api: office.api, dir: t.dir,
    functions: ["key_term", "moved_terms", "take_pokes", "index_as_of", "store_as_of", "events_as_of", "level_index", "survey"],
    vars: { STATE: `${d}/state.json`, OUT: `${d}/board.json`, STARTED: "2026-12-18T21:40:00Z", MAX_PASSES: "3", PASSES: "0", PUBLISHED: "", SITE_MAIN: "", TAG: "",
      POKE_DIR: bashAbs(t.pokes) },
    prelude: `${REPORT()}${stubPass()}\n`,
    then: `${SKIP()}${DECIDE()}\n${LOOP()}\nprintf 'KEYEND=%s\\n' "$KEY"\n` });
}
const keyEnd = (r) => /^KEYEND=(.*)$/m.exec(r.out)?.[1] ?? null;
const warns = (r) => r.said.filter((l) => /WARN/.test(l));

test("the three reads are named by the script, one label each", () => {
  assert.deepEqual(Object.keys(LABELS).sort(), [...READS].sort(), `survey() makes each network read through net_read: ${JSON.stringify(LABELS)}`);
});

test("A BLIP THAT PASSES: a read that fails once and then answers is tried again, and the tick builds exactly as it would have", async () => {
  for (const read of READS) {
    const t = tick();
    t.fail(read, 1);
    const r = await run(t);
    assert.equal(r.status, 0, `${read}: ${r.err}`);
    assert.deepEqual(r.said.filter((l) => /^\[site-refresh\] net: /.test(l)), [
      `[site-refresh] net: ${LABELS[read]} did not answer (${GITHUB_BLIP}); trying once more in 0s`,
      `[site-refresh] net: ${LABELS[read]} answered on the second try`,
    ], `${read}: the retry, said`);
    assert.ok(r.said.includes("[site-refresh] pass 1 — town bbbbbbbb"), `${read}: the pass ran: ${r.said.join(" | ")}`);
    assert.deepEqual(warns(r), [], `${read}: no warning for a blip the retry covered`);
    const board = JSON.parse(t.board());
    assert.equal(board.status, "published", read);
    assert.match(board.detail, /^converged after 1 pass\(es\) at town bbbbbbbb$/, read);
    assert.equal(JSON.parse(t.state()).key, keyBefore(NOW), `${read}: the key is the one an untroubled survey makes, the world tags' hash byte for byte`);
    assert.equal(askedOf(t.asked(), read).length, 3, `${read}: twice in the first survey, once in the re-survey`);
  }
});

test("A BLIP THAT LASTS, BEFORE ANY BUILD: exit 0, one WARN naming the read, the board and state.json byte for byte, nothing built, and the pokes spent", async () => {
  for (const read of READS) {
    const t = tick();
    t.fail(read, 99);
    const stateBefore = t.state();
    const r = await run(t, { poke: "pen" });
    assert.equal(r.status, 0, `${read}: a blip is not a failed unit: ${r.err}`);
    assert.deepEqual(warns(r), [
      `[site-refresh] WARN: the survey could not read ${LABELS[read]} (${GITHUB_BLIP}), tried twice; this tick is skipped: nothing is built and no report is written, so the board keeps the last survey's stamp; the pokes it took (pen) are spent, and the next tick surveys again`,
    ], `${read}: one WARN line`);
    // LAW (the brief, item 2): "No report is written, so the board keeps the last real survey's stamp … Never report `quiet` for a survey that didn't happen"
    assert.equal(t.board(), BOARD_BEFORE, `${read}: no report is written, so the board keeps the last real survey's stamp`);
    assert.equal(t.state(), stateBefore, `${read}: state.json is untouched`);
    assert.ok(!r.said.some((l) => /pass \d|quiet|converged|moved/.test(l)), `${read}: nothing decided, nothing built: ${r.said.join(" | ")}`);
    assert.equal(r.key, "", `${read}: no key was made`);
    assert.deepEqual(readdirSync(t.pokes), [], `${read}: the poke was taken and not put back, so the path unit does not start the service again into the same weather`);
    const asked = t.asked();
    assert.equal(askedOf(asked, read).length, 2, `${read}: tried twice`);
    const later = READS.slice(READS.indexOf(read) + 1);
    for (const l of later) assert.equal(askedOf(asked, l).length, 0, `${read}: ${l} is not asked once a read before it has failed`);
    assert.ok(!asked.some((l) => / rev-parse /.test(l) || / tag /.test(l)), `${read}: no input was read off the clones: ${asked.join(" | ")}`);
    assert.doesNotMatch(r.out, new RegExp(EMPTY_SHA1), `${read}: nothing hashed an empty answer`);
  }
});

test("A BLIP AFTER A PUBLISH: the re-survey cannot read, and the run still reports published, names the read, and exits 0", async () => {
  for (const read of READS) {
    const t = tick();
    onBuilt = () => t.fail(read, 99);   // the weather turns while the pass builds
    const r = await run(t);
    onBuilt = () => {};
    assert.equal(r.status, 0, `${read}: ${r.err}`);
    const board = JSON.parse(t.board());
    assert.equal(board.status, "published", `${read}: what was built is serving`);
    assert.equal(board.detail, `published at town bbbbbbbb after 1 pass(es); the re-survey could not read ${LABELS[read].replace(/"/g, "'")} (${GITHUB_BLIP.replace(/"/g, "'")}) — the next tick takes the rest`, read);
    assert.equal(board.passes, 1, read);
    assert.equal(board.town_sha, NOW, `${read}: the board names the town this pass built`);
    assert.deepEqual(warns(r), [`[site-refresh] WARN: published, but the re-survey could not read ${LABELS[read]} (${GITHUB_BLIP}), tried twice — the next tick takes the rest`], read);
    assert.ok(!r.said.some((l) => /converged|building once more/.test(l)), `${read}: ${r.said.join(" | ")}`);
    assert.equal(JSON.parse(t.state()).key, keyBefore(NOW), `${read}: the pass's own state stands`);
  }
});

test("A READ THAT FAILED NEVER BECOMES A KEY: the town moves during the pass and the re-survey's ls-remote fails, so nothing of that survey is kept", async () => {
  const t = tick();
  onBuilt = () => { writeFileSync(join(t.dir, "town-remote"), "c".repeat(40)); t.fail("ls-remote", 99); };
  const r = await run(t);
  onBuilt = () => {};
  assert.equal(r.status, 0, r.err);
  assert.equal(askedOf(t.asked(), "town-fetch").length, 2, "the re-survey's town fetch ran, and found the town moved");
  assert.equal(keyEnd(r), keyBefore(NOW), "the run ends on the key it built, not one made with the failed listing");
  assert.doesNotMatch(r.out, new RegExp(EMPTY_SHA1), "an empty answer was never hashed");
  const board = JSON.parse(t.board());
  assert.equal(board.town_sha, NOW, "and the board's town is the built one, not the newer one the half-read survey fetched");
  assert.match(board.detail, /^published at town bbbbbbbb after 1 pass\(es\); the re-survey could not read the World's settlement tags \(ls-remote\)/);
});

test("A FAILURE THAT IS NOT THE NETWORK'S still fails the run, as before: untried, the board says failed, state.json untouched", async () => {
  const t = tick();
  t.fail("town-fetch", 99, "fatal: not a git repository (or any of the parent directories): .git");
  const stateBefore = t.state();
  const r = await run(t);
  assert.equal(r.status, 1, `a local failure is a failed unit: ${r.out}`);
  const board = JSON.parse(t.board());
  assert.equal(board.status, "failed");
  assert.equal(board.detail, "the town's fetch failed, and not on the network (exit 128): fatal: not a git repository (or any of the parent directories): .git".replace(/"/g, "'"));
  assert.equal(askedOf(t.asked(), "town-fetch").length, 1, "no retry for a local failure");
  assert.deepEqual(warns(r), []);
  assert.equal(t.state(), stateBefore);
});

// Local faults whose words sound like the network's, each git's real output: the review's probe (office #1692; a warning about a local file, then
// a local fatal), and the box missing its CA bundle, an https URL in the fatal line but the cause on this machine. Both CA wordings were produced
// with real git pointed at a missing http.sslCAInfo: openssl's (Git for Windows) and libcurl-gnutls's (Ubuntu's git, the box's kind).
const LOCAL_FAULTS = {
  "a warning before a local fatal": ["warning: unable to access '/home/postmark/.config/git/attributes': Permission denied\nfatal: bad object refs/remotes/origin/main",
    "fatal: bad object refs/remotes/origin/main"],
  "a missing CA bundle (openssl)": ["fatal: unable to access 'https://github.com/postmark-town/postmark-site.git/': error setting certificate file: /no/such/ca-bundle.pem"],
  "a missing CA bundle (gnutls)": ["fatal: unable to access 'https://github.com/postmark-town/postmark-site.git/': Problem with the SSL CA cert (path? access rights?)"],
};

test("A LOCAL FAULT THAT SOUNDS LIKE THE NETWORK is not a blip (a warning before a local fatal; a missing CA bundle): one try, exit 1, a failed board", async () => {
  for (const [name, [said, quoted = said]] of Object.entries(LOCAL_FAULTS)) {
    const t = tick();
    t.fail("site-fetch", 99, said);
    const stateBefore = t.state();
    const r = await run(t);
    assert.equal(r.status, 1, `${name}: a local failure is a failed unit, not a skipped tick: ${r.out}`);
    const board = JSON.parse(t.board());
    assert.equal(board.status, "failed", name);
    assert.equal(board.detail, `the site's fetch failed, and not on the network (exit 128): ${quoted}`.replace(/"/g, "'"), name);
    assert.equal(askedOf(t.asked(), "site-fetch").length, 1, `${name}: no retry for a local failure`);
    assert.deepEqual(warns(r), [], name);
    assert.equal(t.state(), stateBefore, name);
  }
});

// ── the real `timeout` and real git, outside the fake: net_read and net_blip as shipped ──

test("WHAT net_blip CALLS THE NETWORK'S: git's first fatal or error line decides, never a warning, and never a TLS library's name alone", () => {
  const blips = [
    "fatal: unable to access 'https://github.com/postmark-town/postmark-site.git/': Failed to connect to github.com port 443 after 21 ms: Couldn't connect to server",
    "fatal: unable to access 'https://github.com/postmark-town/postmark.git/': Could not resolve host: github.com",
    "fatal: unable to access 'https://github.com/postmark-town/postmark.git/': gnutls_handshake() failed: The TLS connection was non-properly terminated.",
    "fatal: unable to access 'https://github.com/postmark-town/postmark.git/': The requested URL returned error: 502",
    "error: RPC failed; HTTP 429 curl 22 The requested URL returned error: 429\nfatal: expected flush after ref listing",
    "error: RPC failed; curl 92 HTTP/2 stream 5 was not closed cleanly: CANCEL (err 8)\nerror: 5873 bytes of body are still expected\nfetch-pack: unexpected disconnect while reading sideband packet\nfatal: early EOF\nfatal: fetch-pack: invalid index-pack output",
    "fatal: the remote end hung up unexpectedly",
    "fatal: early EOF",
    "warning: redirecting to https://github.com/postmark-town/postmark-site.git/\nfatal: unable to access 'https://github.com/postmark-town/postmark-site.git/': Could not resolve host: github.com",
    "ssh: connect to host github.com port 22: Connection timed out\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.",
    "kex_exchange_identification: read: Connection reset by peer\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.",
  ];
  const locals = [
    "warning: unable to access '/home/postmark/.config/git/attributes': Permission denied\nfatal: bad object refs/remotes/origin/main",
    "warning: unable to access '/home/postmark/.config/git/ignore': Permission denied\nwarning: gnutls and openssl are both linked; using openssl\nfatal: not a git repository (or any of the parent directories): .git",
    "fatal: unable to access '/home/postmark/.config/git/config': Permission denied",
    "error: cannot lock ref 'refs/remotes/origin/main': Unable to create '/srv/site/.git/refs/remotes/origin/main.lock': File exists.",
    ...Object.values(LOCAL_FAULTS).slice(1).map(([said]) => said),
    "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    "fatal: '/srv/no-such-world' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.",
    "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.",
    "Host key verification failed.\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.",
    "",
  ];
  const dir = tempDir("site-refresh-net-blip-table-");
  const d = posix(dir);
  const cases = [...blips.map((s) => ["blip", s]), ...locals.map((s) => ["local", s])];
  cases.forEach(([, s], i) => writeFileSync(join(dir, `said-${i}`), s ? `${s}\n` : ""));
  const program = ["set -Eeuo pipefail", fn("net_blip"),
    `for i in $(seq 0 ${cases.length - 1}); do if net_blip 128 "$(cat ${JSON.stringify(d)}/said-$i)"; then echo "$i blip"; else echo "$i local"; fi; done`,
    "net_blip 124 '' && echo 'timeout blip'", "net_blip 137 'fatal: bad object x' && echo 'kill blip'"].join("\n");
  writeFileSync(join(dir, "table.sh"), program);
  const r = spawnSync("bash", [`${d}/table.sh`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const got = r.stdout.trim().split("\n");
  assert.deepEqual(got.slice(0, cases.length), cases.map(([want], i) => `${i} ${want}`), cases.map(([want, s], i) => `${i} ${want}: ${s.split("\n")[0]}`).join("\n"));
  assert.deepEqual(got.slice(cases.length), ["timeout blip", "kill blip"], "a try the bound ended is the network's, whatever it printed");
});

/** net_read, verbatim, around one command, with the shipped board and die. Prints what it left in NET_MISSED. */
function netRead(label, command, { secs = "20", wait = "0" } = {}) {
  const dir = tempDir("site-refresh-net-read-");
  const d = posix(dir);
  const program = ["set -Eeuo pipefail", `DIR=${JSON.stringify(d)}`, `OUT="$DIR/board.json" STARTED=x TOWN_SHA= SITE_MAIN= TAG= PUBLISHED= PASSES=0`,
    `NET_SECS=${secs} NET_WAIT=${wait} NET_ERR="$DIR/net.err"`, 'say() { echo "[site-refresh] $*"; }', REPORT(), piece(/^die\(\) .*\n/m, "die()"),
    fn("net_blip"), fn("net_read"), `net_read ${JSON.stringify(label)} ${command}`, "printf 'MISSED=%s\\n' \"$NET_MISSED\""].join("\n");
  writeFileSync(join(dir, "probe.sh"), program);
  const started = Date.now();
  const r = spawnSync("bash", [`${d}/probe.sh`], { encoding: "utf8", timeout: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" } });
  return { ...r, ms: Date.now() - started, dir, missed: /^MISSED=(.*)$/m.exec(r.stdout)?.[1] ?? null,
    board: existsSync(join(dir, "board.json")) ? JSON.parse(readFileSync(join(dir, "board.json"), "utf8")) : null };
}
const hasGit = spawnSync("git", ["--version"]).status === 0;

test("EACH TRY IS BOUNDED: a read that never answers is ended by the real timeout, twice, and is the network's", () => {
  const r = netRead("a read that hangs", "sleep 30", { secs: "1" });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.equal(r.missed, "a read that hangs (no answer within 1s)");
  assert.match(r.stdout, /^\[site-refresh\] net: a read that hangs did not answer \(no answer within 1s\); trying once more in 0s$/m);
  assert.ok(r.ms < 20_000, `two 1-second tries took ${r.ms} ms: the bound did not hold`);
});

test("GIT'S REAL WORDS: an https remote nobody answers is the network's; a remote path that is no repository is local, and fails the run", { skip: hasGit ? false : "needs git on PATH" }, () => {
  const net = netRead("a remote nobody answers", "git ls-remote https://127.0.0.1:1/postmark-world.git 'refs/tags/settlement/*'");
  assert.equal(net.status, 0, `${net.stdout}${net.stderr}`);
  assert.match(net.missed, /^a remote nobody answers \(fatal: unable to access 'https:\/\/127\.0\.0\.1:1\/postmark-world\.git\/': /, net.stdout);
  const local = netRead("a remote that is no repository", `git ls-remote ${JSON.stringify(posix(join(tempDir("site-refresh-no-world-"), "no-such-world")))}`);
  assert.equal(local.status, 1, `${local.stdout}${local.stderr}`);
  assert.equal(local.board?.status, "failed");
  assert.match(local.board.detail, /^a remote that is no repository failed, and not on the network \(exit 128\): fatal: '.*no-such-world' does not appear to be a git repository$/,
    "and it quotes git's first fatal line, not its closing boilerplate");
  assert.doesNotMatch(local.stdout, /trying once more/, "a local failure is not tried again");
});

test("the settings: whole seconds or the default; a bound of 0 is the default (timeout 0 is no bound), a wait of 0 is no wait", () => {
  const read = (env) => {
    const clean = { ...process.env }; delete clean.SITE_REFRESH_NET_SECS; delete clean.SITE_REFRESH_NET_WAIT_SECS;
    const r = spawnSync("bash", ["-c", `set -Eeuo pipefail\n${SETTINGS()}printf '%s %s' "$NET_SECS" "$NET_WAIT"`], { encoding: "utf8", env: { ...clean, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.equal(read({}), "60 10");
  assert.equal(read({ SITE_REFRESH_NET_SECS: "0", SITE_REFRESH_NET_WAIT_SECS: "0" }), "60 0");
  assert.equal(read({ SITE_REFRESH_NET_SECS: "abc", SITE_REFRESH_NET_WAIT_SECS: "-3" }), "60 10");
  assert.equal(read({ SITE_REFRESH_NET_SECS: "090", SITE_REFRESH_NET_WAIT_SECS: "5" }), "90 5");
});
