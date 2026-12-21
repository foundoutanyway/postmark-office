// git-net.mjs — THE OFFICE'S ONE BOUND ON A GIT CALL THAT WAITS ON GITHUB (POS-1720).
//
// On 19 December 2026 at 00:35Z a household act's push landed, and the fetch after it then sat in a TLS handshake with GitHub for
// five minutes, until curl's own connect timeout (300 s, which git gives no way to change) ended it with "SSL connection timeout".
// It ran on the office's own thread, so every say, MCP act and apex write waited behind it, mid-gathering. A git call that reaches
// the network now fails in seconds instead, on git's existing failure path: whatever its caller did when git exited non-zero, it
// still does (a push caught and verified, a pull that serves local, a pen write unmade and refused). Nothing here retries.
//
//   · LOW SPEED (git's own option, `http.lowSpeedLimit` / `http.lowSpeedTime`): a transfer that has started and then moves under
//     LOW_SPEED_LIMIT bytes a second for LOW_SPEED_SEC is ended by git itself, which cleans up as it does for any failure.
//   · A WALL CLOCK on the whole call (NET_WAIT_SEC). The low-speed rule only runs once a transfer is under way; a TLS handshake
//     that never answers is still "connecting", and only curl's connect timeout ends it. So the call is killed at the wall clock.
//     ON LINUX (the box) IT IS coreutils `timeout`, because it signals the whole PROCESS GROUP: git hands the connection to a
//     `git-remote-https` child that it does not kill when it is killed, and an exec under `flock … town.lock` passes the lock's
//     descriptor down to that child, so killing git alone would leave the orphan holding town.lock until curl gave up anyway.
//     TERM first, so git removes its lock files; KILL after KILL_AFTER_SEC. Node's own `timeout` stands behind it. Off linux (dev,
//     tests) there is no such `timeout`, and Node's kills git itself.
//
// The values (measured on the box's journal, 16 to 19 December 2026): a whole crossing exec under the town lock, which pulls,
// commits, pushes and fetches, took 0.9 s at the median and 5.3 s at the 99th percentile of 496 runs, and 30 s at the slowest
// (lock wait included). So 30 s is several times what a normal push, pull or fetch of the town needs, and the low-speed rule
// leaves 20 s of no progress before it calls a transfer stalled.
//
// OFFICE_GIT_NET_WAIT_SEC and OFFICE_GIT_LOW_SPEED_SEC change the two waits (a test's short bound; an operator's, if ever needed).

import { existsSync } from "node:fs";

export const NET_WAIT_SEC = 30;
export const LOW_SPEED_LIMIT = 1000; // bytes a second
export const LOW_SPEED_SEC = 20;
export const KILL_AFTER_SEC = 5;

const seconds = (v, fallback) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : fallback; };
export const netWaitSec = (env = process.env) => seconds(env.OFFICE_GIT_NET_WAIT_SEC, NET_WAIT_SEC);
export const lowSpeedSec = (env = process.env) => seconds(env.OFFICE_GIT_LOW_SPEED_SEC, LOW_SPEED_SEC);
export const groupTimeout = () => process.platform === "linux" && existsSync("/usr/bin/timeout");

/**
 * A git call that reaches the network, bounded: `[file, args, options]` for `execFileSync` or `execFile`
 * (`execFileSync(...gitNet(["-C", clone, "push", "-q", "origin", "main"], { encoding: "utf8" }))`).
 * `args` are git's own, as the call site spelled them; `options` are the call site's, with the wall clock added.
 */
export function gitNet(args, options = {}, { env = process.env, wrap = groupTimeout() } = {}) {
  const wait = netWaitSec(env);
  const git = ["-c", `http.lowSpeedLimit=${LOW_SPEED_LIMIT}`, "-c", `http.lowSpeedTime=${lowSpeedSec(env)}`, ...args];
  if (wrap)
    return ["/usr/bin/timeout", ["-k", String(KILL_AFTER_SEC), String(wait), "git", ...git],
      { ...options, timeout: (wait + KILL_AFTER_SEC + 5) * 1000, killSignal: "SIGKILL" }];
  return ["git", git, { ...options, timeout: wait * 1000, killSignal: "SIGKILL" }];
}
