// Falsifiers for the world2 ingest lane's BRANCH DEFAULT.
//
// THE LAW, and it is a fact about the world rather than a preference: the world
// law lives on `main`. `world-2` is the retired tree, and on 2026-09-05 the two
// stood at different shas (main a23a8d1, world-2 cba817d). The ingest poll
// re-derives its persisted checkout with `fetch origin "$BRANCH"` (whole history
// for the world since POS-1875; town at --depth 1) and then `reset --hard
// FETCH_HEAD`, so the branch this script defaults to is not
// advisory — it is the tree every pen on that lane reads, and a wrong default
// silently pulls the checkout off the law and keeps reporting a sha for it.
//
// WHY THE DEFAULT IS THE WHOLE POLICY, measured on the box 2026-09-05:
//
//   · /etc/postmark-world2-dev.env carries no W2_WORLD_BRANCH (grep -c = 0)
//   · postmark-world2-ingest.service carries no inline `Environment=`
//   · it has no drop-ins (DropInPaths empty)
//
// so there is nothing between this line and the fetch. That is why this is a
// test and not a comment: the one place the branch is decided is the one place
// nobody re-reads.
//
// TWO ARMS, and the second is the one that reads the code's own oracle rather
// than a description of it:
//
//   1. STATIC — parse the shipped `case` block and assert the world arm's
//      default. Always runs; needs nothing but the file.
//   2. EXECUTED — slice the same `case` block out of the shipped file, run it
//      under bash with W2_WORLD_BRANCH unset, and read what BRANCH actually
//      becomes. This is the shipped text doing its own job. bash is not a
//      dependency the rest of this suite has, so when it is absent the arm
//      SKIPS with the reason printed — never silently, and never by weakening
//      arm 1.
//
// THE WORLD ARM ASKS SINCE 2026-12-31. The World may be live on a line of its own, and the office's World clone is the one place
// that says which (deploy/world-line.sh). So its default is that clone's answer: `main` without a setting, the line with one, and
// a stop when the clone can't be read. It must never guess `main`: the notary runs the World's fold out of this checkout.
//
// Put `main` or `world-2` back as the world arm's default and the arms below go red.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { damagedClones } from "./helpers/damaged-clones.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(ROOT, "deploy", "world2-refresh-clone.sh");
const SOURCE = readFileSync(SCRIPT, "utf8");

/**
 * The `case … esac` block, sliced out of the shipped file by its own opening
 * and closing words rather than by line number — a line number goes stale the
 * first time somebody adds a comment above it, and a test that then slices the
 * wrong region passes for the wrong reason.
 */
function caseBlock(source = SOURCE) {
  const start = source.indexOf('case "${1:-}" in');
  assert.notEqual(start, -1, 'the shipped script no longer opens its dispatch with `case "${1:-}" in` — this test is slicing a region that has moved, and its greens would mean nothing');
  const end = source.indexOf("\nesac", start);
  assert.notEqual(end, -1, "the shipped script's `case` block has no closing `esac` after it");
  return source.slice(start, end + "\nesac".length);
}

/** The default in `BRANCH="${VAR:-default}"` on the arm named by `arm`. */
function defaultFor(arm, block = caseBlock()) {
  const line = block.split("\n").find((l) => l.trim().startsWith(`${arm})`));
  assert.ok(line, `the dispatch has no \`${arm})\` arm any more`);
  const m = /BRANCH="\$\{[A-Z0-9_]+:-([^}"]+)\}"/.exec(line);
  assert.ok(m, `the \`${arm})\` arm no longer sets BRANCH from an env var with a default: ${line.trim()}`);
  return m[1];
}

test("the world arm's default is what the office's own World clone says, and a stop when it says nothing", () => {
  const line = caseBlock().split("\n").find((l) => l.trim().startsWith("world)"));
  assert.match(line, /BRANCH="\$\{W2_WORLD_BRANCH:-\$\(line_followed\)\}" \|\| exit 2 ;;$/,
    "the world checkout would be reset --hard onto a branch that isn't the live one; " +
    "the pens would keep reporting a sha, and it would be the wrong tree's");
});

test("the town arm's default branch is main, unchanged", () => {
  // Asserted alongside so a future edit that fixes one arm by rewriting the
  // whole block cannot quietly move the other one.
  assert.equal(defaultFor("town"), "main");
});

test("no arm defaults to the retired world-2 tree", () => {
  const block = caseBlock();
  assert.ok(!/:-world-2\}/.test(block),
    "an arm of the dispatch still defaults to `world-2`, the retired tree:\n" + block);
});

test("the env var still wins — this is a default, not a lock", () => {
  const line = caseBlock().split("\n").find((l) => l.trim().startsWith("world)"));
  assert.match(line, /\$\{W2_WORLD_BRANCH:-/,
    "the world arm stopped reading W2_WORLD_BRANCH; a hand-run against the retired tree " +
    "(a bisect, a comparison) is a legitimate call and must stay possible");
});

test("EXECUTED: the shipped dispatch asks the office's World clone: main without a setting, the line with one, and never a guess", (t) => {
  if (spawnSync("bash", ["-c", "exit 0"], { stdio: "ignore" }).status !== 0) {
    // Named, not swallowed: the static arms above still bound the default on this machine.
    t.skip("bash is not on PATH here, so the shipped dispatch cannot be executed — the static arms above still assert it");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "w2-refresh-branch-")), probe = join(dir, "probe.sh"), office = join(dir, "office"), clone = join(office, "world-clone");
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  // The shipped text verbatim, from the function to the end of the dispatch, plus one line that prints what it decided.
  const from = SOURCE.indexOf("line_followed() {"), to = SOURCE.indexOf("\nesac", from) + "\nesac".length;
  assert.ok(from > 0 && to > from, "the function stands before the dispatch");
  writeFileSync(probe, `set -uo pipefail\n${SOURCE.slice(from, to)}\nprintf '%s' "$BRANCH"\n`);
  const { W2_WORLD_BRANCH: _a, WORLD_CLONE: _b, ...bare } = process.env;
  const run = (env = {}, which = "world") => { const r = spawnSync("bash", [probe, which], { encoding: "utf8", env: { ...bare, WORLD_URL: "w", TOWN_URL: "t", WORLD2_OFFICE: office, ...env } }); return [r.status, r.stdout, r.stderr]; };
  const stops = (env, says) => { const [status, out, err] = run(env); assert.equal(status, 2); assert.equal(out, "", "no branch is named, so nothing can be fetched"); assert.match(err, says); };

  mkdirSync(office); stops({}, /world-clone can't be read, so nobody can say which line is live; nothing was refreshed/);
  git("init", "-q", office); mkdirSync(clone); // a folder inside another repository: git alone would answer from that one
  stops({}, /can't be read/);
  const named = (at) => { git("init", "-q", at); git("-C", at, "remote", "add", "origin", "https://world.invalid/world.git"); };
  named(clone); assert.deepEqual(run().slice(0, 2), [0, "main"], "a clone without the setting follows main");
  git("-C", clone, "config", "remote.origin.push", "refs/heads/main:refs/heads/live"); assert.deepEqual(run().slice(0, 2), [0, "live"]);
  const other = join(dir, "elsewhere"); named(other);
  assert.deepEqual(run({ WORLD_CLONE: other }).slice(0, 2), [0, "main"], "where the settlement looks for that clone, this looks too");
  for (const odd of ["HEAD", "refs/heads/main:refs/heads/Live it", "refs/heads/x:refs/heads/live"]) { git("-C", clone, "config", "--replace-all", "remote.origin.push", odd); stops({}, /follows something this doesn't know/); }
  git("-C", clone, "config", "--replace-all", "remote.origin.push", "refs/heads/main:refs/heads/live"); git("-C", clone, "config", "--add", "remote.origin.push", "refs/heads/main:refs/heads/other"); stops({}, /doesn't know/);
  writeFileSync(join(clone, ".git", "config"), "[broken\n"); stops({}, /can't be read|doesn't know/);
  // every kind of damage, inside a repository that would gladly answer for it
  const d = damagedClones(join(dir, "damaged"), (at) => { named(at); git("-C", at, "config", "remote.origin.push", "refs/heads/main:refs/heads/live"); }); t.after(d.heal);
  for (const [name, at] of d.all) { const [status, out, err] = run({ WORLD_CLONE: at }); assert.deepEqual([status, out], [2, ""], name); assert.match(err, /nothing was refreshed/, name); }
  // the setting for a hand-run still wins, also where the clone can't be read; and the town asks nobody
  assert.deepEqual(run({ W2_WORLD_BRANCH: "world-2" }).slice(0, 2), [0, "world-2"]); assert.deepEqual(run({}, "town").slice(0, 2), [0, "main"]);
});
