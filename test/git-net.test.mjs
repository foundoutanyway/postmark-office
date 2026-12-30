// git-net.test.mjs — A GIT CALL THAT WAITS ON GITHUB FAILS IN SECONDS, ON ITS OWN FAILURE PATH (POS-1720).
//
// LAW (POS-1720, what's asked 1, a hotfix on Darko's go, POS-1720/a-hotfix-after-the-gathering: "agreed with rec"):
//   "Bound the network wait on every git operation the Office makes against GitHub inside a request or under the town lock …
//    so a hang fails in seconds, not minutes."
// Filed from the gathering of 19 December 2026: a household act's push landed at 00:35Z, the fetch after it sat in a TLS handshake
// with GitHub until curl's 300 s connect timeout ("SSL connection timeout", 00:40:00Z), and every write in the town waited behind it.
//
// The GitHub here is a local TCP server that accepts and never answers. Over https:// that is the incident's own shape: the
// handshake never completes, curl stays "connecting", and nothing but its 300 s connect timeout ends an unbounded git. Each act runs
// in a child (helpers/git-net-stall.mjs) held to CAP_MS, far under 300 s: unbounded, the child is still waiting at the cap and the
// test is red by the cap; bounded, the act fails within its bound and the test reads what the existing failure path left behind.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { KILL_AFTER_SEC, groupTimeout } from "../src/git-net.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CHILD = join(HERE, "helpers", "git-net-stall.mjs");
const WAIT_SEC = 2; // the bound under test (OFFICE_GIT_NET_WAIT_SEC); production's is git-net.mjs NET_WAIT_SEC
const CAP_MS = 45_000; // the test's cap: far past the bound, far under curl's 300 s
const SLACK_MS = 8_000; // node start-up and git's own local work, on a loaded runner

// ── THE GITHUB THAT NEVER ANSWERS ───────────────────────────────────────────
const sockets = new Set();
let accepted = 0;
// it reads (and drops) what it is sent, so a client's going away reaches it as EOF and its socket closes: a paused socket never
// reads the EOF, never closes, and would make every client look alive
const silent = createServer((s) => { accepted++; sockets.add(s); s.on("error", () => {}); s.on("close", () => sockets.delete(s)); s.resume(); });
await new Promise((res) => silent.listen(0, "127.0.0.1", res));
const PORT = silent.address().port;
const HTTPS = `https://127.0.0.1:${PORT}/postmark.git`;
after(() => { for (const s of sockets) s.destroy(); silent.close(); });

const sh = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
const originMain = (origin) => execFileSync("git", ["--git-dir", origin, "rev-parse", "main"], { encoding: "utf8" }).trim();

function stage() {
  const dir = tempDir("git-net-");
  const origin = join(dir, "origin.git"), clone = join(dir, "clone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["clone", "-q", origin, clone]);
  writeFileSync(join(clone, "ledger.md"), "- row one\n");
  sh(clone, "add", "."); sh(clone, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "seed");
  sh(clone, "push", "-q", "origin", "main");
  return { origin, clone, seed: sh(clone, "rev-parse", "HEAD") };
}

// The act, in a child, held to CAP_MS. `capped`: no answer, and the child was killed at the cap.
function run(op, clone, env = {}) {
  return new Promise((res) => {
    execFile(process.execPath, [CHILD, op, clone], {
      encoding: "utf8", timeout: CAP_MS, killSignal: "SIGKILL",
      env: { ...process.env, TOWN_PUSH: "1", OFFICE_GIT_NET_WAIT_SEC: String(WAIT_SEC), GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", ...env },
    }, (error, stdout, stderr) => {
      let answer = null;
      try { answer = JSON.parse(String(stdout).trim().split("\n").at(-1)); } catch { /* no answer line */ }
      res({ answer, capped: !answer && error?.killed === true, stderr: String(stderr) });
    });
  });
}

// It ended, and within `calls` bounds: each network call it made waited at most the bound (and the kill's grace).
function endedWithinBound(r, calls, what, wait = WAIT_SEC) {
  assert.ok(!r.capped, `${what}: still waiting on GitHub at the ${CAP_MS / 1000} s cap, so the network wait is not bounded`);
  assert.ok(r.answer, `${what}: the child gave no answer: ${r.stderr.slice(0, 400)}`);
  const ceiling = calls * (wait + KILL_AFTER_SEC) * 1000 + SLACK_MS;
  assert.ok(r.answer.ms < ceiling, `${what}: ended after ${r.answer.ms} ms, past ${calls} bound(s) of ${wait} s (ceiling ${ceiling} ms)`);
}
function failedWithinBound(r, calls, what) {
  endedWithinBound(r, calls, what);
  assert.equal(r.answer.ok, false, `${what}: an origin that never answers cannot succeed`);
}

const clean = (clone) => sh(clone, "status", "--porcelain");
const ledger = (clone) => readFileSync(join(clone, "ledger.md"), "utf8").replace(/\r\n/g, "\n");

// Until 30 December 2026 this asserted that the act failed (the fetch's own error, answered as the door's trip). LAW (POS-2046, what's
// left 3): "The words after a timed-out push are true." The push was confirmed, so the act landed and is answered as landed.
test("the incident: a push that lands, then a fetch that never answers, ends within the bound and is answered as landed; the clone is clean", async () => {
  const { origin, clone, seed } = stage();
  sh(clone, "remote", "set-url", "origin", HTTPS); // fetches go to the GitHub that never answers…
  sh(clone, "remote", "set-url", "--push", "origin", origin); // …and the push lands, as it did at 00:35Z
  const before = accepted;
  const wait = 10; // this push must be ANSWERED inside its bound, on a loaded runner too; only the fetch is meant to run out
  const r = await run("pen", clone, { OFFICE_GIT_NET_WAIT_SEC: String(wait) });
  endedWithinBound(r, 1, "the fetch after the push", wait);
  assert.equal(r.answer.ok, true, `a confirmed push is a landed act, whatever the fetch after it did: ${JSON.stringify(r.answer)}`);
  assert.ok(accepted > before, "the fetch did reach the silent server (the stall is real, not a refused connection)");
  const landed = originMain(origin);
  assert.notEqual(landed, seed, "the push landed before the fetch hung");
  assert.equal(r.answer.commit, landed, "and the answer names the commit the town holds");
  assert.equal(sh(clone, "rev-parse", "HEAD"), landed, "a commit that landed is never unmade (write.mjs § WHOLE OR NOTHING)");
  assert.equal(clean(clone), "", "nothing half-written in the clone");
});

test("nothing reaches GitHub: the push and the fetch each fail within the bound, and the act is not recorded", async () => {
  const { origin, clone, seed } = stage();
  sh(clone, "remote", "set-url", "origin", HTTPS);
  const r = await run("pen", clone);
  failedWithinBound(r, 2, "the push, then the fetch");
  assert.equal(originMain(origin), seed, "the town did not take the act");
  assert.equal(sh(clone, "rev-parse", "HEAD"), seed, "the commit that did not land is unmade");
  assert.equal(ledger(clone), "- row one\n", "the row is put back");
  assert.equal(clean(clone), "", "nothing half-written in the clone");
});

test("the pull every pen write begins with fails within the bound, as the machinery's failure it always was, and touches nothing", async () => {
  const { clone, seed } = stage();
  sh(clone, "remote", "set-url", "origin", HTTPS);
  const r = await run("freshen", clone);
  failedWithinBound(r, 1, "the pull");
  assert.equal(r.answer.tending, false, "a pull that timed out is not dirt: not the needs-tending refusal (clone-fresh.mjs)");
  assert.equal(sh(clone, "rev-parse", "HEAD"), seed);
  assert.equal(clean(clone), "");
});

test("a transfer that starts and then stalls is ended by git's own low-speed rule, well inside the wall clock", async () => {
  const { clone } = stage();
  sh(clone, "remote", "set-url", "origin", `http://127.0.0.1:${PORT}/postmark.git`); // plain http: connected at once, then nothing
  const r = await run("ls-remote", clone, { OFFICE_GIT_NET_WAIT_SEC: "120", OFFICE_GIT_LOW_SPEED_SEC: "2" });
  assert.ok(!r.capped, `still waiting at the ${CAP_MS / 1000} s cap: the low-speed rule did not end the stalled transfer`);
  assert.ok(r.answer, `the child gave no answer: ${r.stderr.slice(0, 400)}`);
  assert.equal(r.answer.ok, false);
  assert.match(r.answer.stderr, /too slow/i, "git's own low-speed failure ended it, not the 120 s wall clock");
  assert.ok(r.answer.ms < 2_000 + SLACK_MS, `ended after ${r.answer.ms} ms`);
});

test("the wall clock kills git's https helper too, so nothing it spawned keeps the connection (or an inherited town.lock) open", {
  skip: !groupTimeout() && "the process-group kill is coreutils timeout's, on linux (the box, CI); elsewhere Node's timeout kills git alone",
}, async () => {
  const { clone } = stage();
  sh(clone, "remote", "set-url", "origin", HTTPS);
  const before = accepted;
  const r = await run("freshen", clone);
  failedWithinBound(r, 1, "the pull");
  assert.ok(accepted > before, "the pull's helper did connect (control: there was a connection to close)");
  const t0 = Date.now();
  while (sockets.size && Date.now() - t0 < 5_000) await new Promise((res) => setTimeout(res, 100));
  assert.equal(sockets.size, 0, "every connection to the silent server closed: git-remote-https was killed with git, not orphaned until curl's 300 s");
});
