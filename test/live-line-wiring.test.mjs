// The live line's wiring: the deploy scripts call deploy/live-line.mjs when a
// release goes live, and only then (POS-1412).
//
//   node --test test/live-line-wiring.test.mjs
//
// LAW (Darko, 2026-12-12, POS-1412/a): "Yes, as a hotfix", to "the live line on
// each town bug issue at release". The tool itself is test/live-line.test.mjs's;
// this file proves the doors reach it. The shipped shell lines are sliced out of
// deploy/remote-deploy.sh and deploy/site-refresh.sh and run verbatim under bash,
// with the tool replaced by a recorder in a temp dir: nothing reaches GitHub,
// the box or a real office.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const REMOTE = read("deploy/remote-deploy.sh");
const REFRESH = read("deploy/site-refresh.sh");
const posix = (p) => p.replace(/\\/g, "/");
const hasBash = (() => { try { execFileSync("bash", ["-c", "exit 0"], { stdio: "ignore" }); return true; } catch { return false; } })();
const skip = hasBash ? false : "bash is not on PATH here, so the shipped lines cannot be run";

function slice(src, re, what) {
  const m = src.match(re);
  assert.ok(m, `the shipped ${what} is no longer where this test reads it`);
  return m[0];
}

/** A temp dir holding a recorder in place of live-line.mjs: each call appends its argv as one JSON line. */
function recorder(t, { exit = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "live-line-wiring-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "deploy"));
  const log = join(dir, "calls.jsonl");
  writeFileSync(join(dir, "deploy", "live-line.mjs"),
    `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n"); process.exitCode = ${exit};\n`);
  return { dir, calls: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []) };
}

const bash = (script, env = {}) => spawnSync("bash", ["-c", script], { encoding: "utf8", env: { ...process.env, ...env } });

// ── the office deploy ───────────────────────────────────────────────────────

const STEP7 = () => slice(REMOTE, /^# ── 7\. the live line[\s\S]*?^fi\n/m, "step 7 of remote-deploy.sh apply");
const WAS = () => slice(REMOTE, /^WAS_LIVE="\$\(curl[\s\S]*?\|\| true\)"\n/m, "WAS_LIVE read of remote-deploy.sh apply");

test("office: after the proven restart, prod's deploy says the new tag's fixes, from the release that was live", { skip }, (t) => {
  const rec = recorder(t);
  const run = (env) => bash(`set -euo pipefail\nsay() { echo "  $*"; }\n${STEP7()}\necho END`, { ROOT: posix(rec.dir), TAG: "release/2026-w50", ...env });
  let r = run({ SERVICE: "postmark-office", WAS_LIVE: "release/2026-w48.36" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(rec.calls(), [["--repo", "postmark-town/postmark-office", "--to", "release/2026-w50", "--from", "release/2026-w48.36"]]);
  r = run({ SERVICE: "postmark-office", WAS_LIVE: "" });
  assert.deepEqual(rec.calls()[1], ["--repo", "postmark-town/postmark-office", "--to", "release/2026-w50"], "no --from when the live release could not be read");
  r = run({ SERVICE: "postmark-office-dev", WAS_LIVE: "release/2026-w48.36" });
  assert.equal(rec.calls().length, 2, "dev is not live: its deploy says nothing");
});

test("office: a live line that fails never fails the deploy, and says how to finish it", { skip }, (t) => {
  const rec = recorder(t, { exit: 1 });
  const r = bash(`set -euo pipefail\nsay() { echo "  $*"; }\n${STEP7()}\necho END`, { ROOT: posix(rec.dir), TAG: "release/2026-w50", SERVICE: "postmark-office", WAS_LIVE: "release/2026-w49" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /the live line did not finish[\s\S]*To finish it: node .*live-line\.mjs --repo postmark-town\/postmark-office --to release\/2026-w50 --from release\/2026-w49\nEND/);
});

test("office: the release that was live is read from the running process before the restart", { skip }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "live-line-was-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const curl = (body) => `curl() { printf '%s' '${body}'; }\n`;
  const ask = (body) => bash(`set -euo pipefail\nPORT=4380\n${curl(body)}${WAS()}printf 'was=%s' "$WAS_LIVE"`).stdout;
  assert.equal(ask('{"deployed":true,"tag":"release/2026-w48.36","sha":"abc"}'), "was=release/2026-w48.36");
  assert.equal(ask('{"deployed":false}'), "was=", "an unstamped office names no release");
  assert.equal(ask("not json"), "was=");
  assert.equal(bash(`set -euo pipefail\nPORT=4380\ncurl() { return 7; }\n${WAS()}printf 'was=%s' "$WAS_LIVE"`).stdout, "was=", "an office that does not answer names no release, and the deploy goes on");
  const restart = REMOTE.indexOf('sudo -n systemctl restart "$SERVICE"');
  assert.ok(REMOTE.indexOf("WAS_LIVE=") < restart && restart < REMOTE.indexOf("# ── 7. the live line"), "read before the restart; said after it (text pin: the order of the shipped lines)");
});

// ── the site's refresh: the site's code tag and the World's settlement ──────

const LIVE_LINE = () => slice(REFRESH, /^live_line\(\) \{[\s\S]*?^\}\n/m, "live_line() of site-refresh.sh");

test("site-refresh: a publish serving a new code tag or settlement says it; a repeat, a hold, a dev build or the selftest says nothing", { skip }, (t) => {
  const rec = recorder(t);
  const run = (args, env = {}) => bash(`set -Eeuo pipefail\ntrap 'echo ERR-TRAP; exit 1' ERR\nsay() { echo "[site-refresh] $*"; }\nCODE_BRANCH="\${CODE_BRANCH:-}"\nSELF_DIR=${JSON.stringify(posix(join(rec.dir, "deploy")))}\n${LIVE_LINE()}\nlive_line ${args}\necho END`, env);
  let r = run("postmark-town/postmark-site release/2026-w49 release/2026-w50");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  r = run("postmark-town/postmark-world settlement/S170 settlement/S171");
  r = run("postmark-town/postmark-world '' settlement/S171");
  assert.deepEqual(rec.calls(), [
    ["--repo", "postmark-town/postmark-site", "--to", "release/2026-w50", "--from", "release/2026-w49"],
    ["--repo", "postmark-town/postmark-world", "--to", "settlement/S171", "--from", "settlement/S170"],
    ["--repo", "postmark-town/postmark-world", "--to", "settlement/S171"],
  ]);
  run("postmark-town/postmark-site release/2026-w50 release/2026-w50");
  run("postmark-town/postmark-world settlement/S171 ''");
  run("postmark-town/postmark-site release/2026-w49 release/2026-w50", { CODE_BRANCH: "train/2026-w52" });
  run("postmark-town/postmark-site release/2026-w49 release/2026-w50", { SITE_REFRESH_LIVE_LINE: "0" });
  assert.equal(rec.calls().length, 3, "the same tag again, a held World, a dev hand build and the selftest's sandbox each say nothing");
});

test("site-refresh: a live line that fails never fails the publish (and never trips the ERR trap)", { skip }, (t) => {
  const rec = recorder(t, { exit: 1 });
  const r = bash(`set -Eeuo pipefail\ntrap 'echo ERR-TRAP; exit 1' ERR\nsay() { echo "[site-refresh] $*"; }\nCODE_BRANCH=""\nSELF_DIR=${JSON.stringify(posix(join(rec.dir, "deploy")))}\n${LIVE_LINE()}\nlive_line postmark-town/postmark-site release/2026-w49 release/2026-w50\necho END`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /ERR-TRAP/);
  assert.match(r.stdout, /it did not finish for postmark-town\/postmark-site release\/2026-w50[\s\S]*\nEND/);
});

test("site-refresh: build_once calls it last, after the swap, the manifest move, the state write and the prune, from the replaced release's stamp read before the prune", () => {
  // A text pin (the weakest instrument, labelled so): build_once needs a whole site build to run, and the
  // behaviour of live_line itself is run above. This pins only where and with what it is called.
  const build = slice(REFRESH, /^build_once\(\) \{\n[\s\S]*?\n\}\n/m, "build_once() of site-refresh.sh");
  const at = (s) => { const i = build.indexOf(s); assert.ok(i > 0, `build_once no longer holds: ${s}`); return i; };
  const swap = at('mv -Tf "$tmplink" "$link"');
  const stamp = at('was_world="$(node -e');
  const manifest = at('mv -f "$NEW_MANIFEST"');
  const state = at('> "$STATE"');
  const prune = at('rm -rf "$old"');
  const site = at('live_line postmark-town/postmark-site "$was_code" "$TAG"');
  const world = at('live_line postmark-town/postmark-world "$was_world" "$world_ref"');
  assert.ok(swap < stamp && stamp < prune, "the replaced release's stamp is read after the swap and before the prune can take it");
  for (const [what, i] of [["the swap", swap], ["the manifest move", manifest], ["the state write", state], ["the prune", prune]]) {
    assert.ok(site > i && world > i, `both calls come after ${what}: a TERM inside them leaves the pass's state whole`);
  }
  assert.match(build.slice(world), /^live_line postmark-town\/postmark-world "\$was_world" "\$world_ref"\n\}\n$/, "and nothing follows them");
  assert.match(build, /was_code="\$\(node -e '[^']*code_ref[^']*' "\$prev\/build\.json"/);
  assert.match(build, /was_world="\$\(node -e '[^']*world_ref[^']*' "\$prev\/build\.json"/);
  assert.match(read("deploy/site-refresh-selftest.sh"), /SITE_REFRESH_LIVE_LINE=0 \\\n\s+"\$@" bash "\$SCRIPT"/, "the selftest's sandbox uses real tag names, so it must never reach the live line");
});
