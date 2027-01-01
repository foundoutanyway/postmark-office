// pos-1839-warmer-key.test.mjs — THE WARMER KNOWS A NEW PUBLISH BY THE WORLD CACHE'S OWN KEY (POS-1839, Jetto, 24 December 2026).
//
//   node --test test/pos-1839-warmer-key.test.mjs
//
// world() keeps its assembled world under the published REF and checks its SHA (world.mjs § world), and the background preparation
// (startCurrentPlacesWarmer) must prepare again whenever that key moves. A settlement may be tagged at the very commit the last one
// names (settlement-auto.sh tags the pushed printout): the ref moves and the sha does not, world() folds a new world for it, and a
// warmer that watched the sha alone would leave that world unprepared for the first live page to pay.
//
// Over a PRIVATE shared clone of the pinned world clone, so the new tag is never made in the pin.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";

const wc = NO_WORLD ? null : join(mkdtempSync(join(tmpdir(), "pos1839-warmer-key-")), "world-clone");
let world = null;
if (!NO_WORLD) {
  execFileSync("git", ["clone", "-q", "--shared", worldClone(), wc], { stdio: "ignore" });
  // The pinned clone may hold its main only as a remote-tracking ref, checked out detached at the pin (as on CI), which a clone does
  // not carry over: give the private clone the pin's own main, or failing that its HEAD, as refs/heads/main.
  const src = (...a) => execFileSync("git", ["-C", worldClone(), ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const mainOf = ["refs/heads/main", "refs/remotes/origin/main", "HEAD"].map((r) => { try { return src("rev-parse", "--verify", "-q", `${r}^{commit}`); } catch { return null; } }).find(Boolean);
  execFileSync("git", ["-C", wc, "update-ref", "refs/heads/main", mainOf], { stdio: "ignore" });
  process.env.WORLD_CLONE = wc;
  world = await import("../src/world.mjs");
}
const git = (...a) => execFileSync("git", ["-C", wc, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const until = async (ok, ms) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); return ok(); };

test("a new settlement tagged at the same commit is a new published world, and the warmer prepares it", { skip: NO_WORLD || false }, async () => {
  const prepared = [];
  const was = console.log;
  console.log = (...a) => { const s = a.join(" "); if (s.includes("[current-places] prepared")) prepared.push(s); else was(...a); };
  try {
    world.startCurrentPlacesWarmer({ intervalMs: 25 });   // the server calls this once it listens
    assert.ok(await until(() => prepared.length >= 1, 30_000), "the published world is prepared once the office listens");
    const newest = git("for-each-ref", "--sort=-v:refname", "--count=1", "--format=%(refname:short)", "refs/tags/settlement/");
    const n = Number(/S(\d+)$/.exec(newest)[1]);
    git("tag", `settlement/S${n + 1}`, git("rev-parse", `${newest}^{commit}`));   // the same commit, a new settlement
    assert.ok(await until(() => prepared.length >= 2, 5_000),
      `settlement/S${n + 1}, at ${newest}'s own commit, was prepared too: ${JSON.stringify(prepared)}`);
  } finally { console.log = was; }
});
