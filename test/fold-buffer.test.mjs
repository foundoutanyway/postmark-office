// fold-buffer.test.mjs — POS-710: a fold over a world past 1 MiB answers, never ENOBUFS.
//
// The stake forecast folds the world in a child (world-branches.mjs §
// foldedStateAtRef) and reads the whole folded state off its stdout. At Node's
// 1 MiB default every forecast failed ENOBUFS once world-state.json passed it
// (1.46 MB at S119, 2026-10-19). The fixture's fold prints a 1.5 MB state, the
// size prod's is today.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/fold-buffer.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs"; // POS-1078: the stand-in fold is one the office has pinned

const repo = tempDir("postmark-fold-buffer-");
after(() => { try { rmSync(repo, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });
const put = (path, text) => { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), text); };

// 1,500 marks of ~1 KB each: a prev state, and a folded state, of about 1.5 MB.
const MARKS = Array.from({ length: 1500 }, (_, i) => ({ id: `h${i}/m${i}`, by: `h${i}`, kind: "sited", tier: "market", stamps: 0, weight: 0, body: "x".repeat(1000) }));
const PREV = JSON.stringify({ tick: 119, dials: {}, parcels: [], determined: {}, vague: [], rivalries: [], portfolios: {}, terrain_weight: {}, errors: [], marks: MARKS });
put("WORLD/world-state.json", PREV);
put("WORLD/skeleton.json", JSON.stringify({ features: [], physics_registry: {} }));
put("WORLD/marks/.keep", "");
// The fold: the prev state carried one tick on, printed whole, as marks-fold --json does.
put("tools/marks-fold.mjs", `
import { readFileSync } from "node:fs";
const args = process.argv.slice(2);
const prev = JSON.parse(readFileSync(args[args.indexOf("--prev") + 1], "utf8"));
process.stdout.write(JSON.stringify({ ...prev, tick: prev.tick + 1 }));
`);
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
git("init", "-q", "-b", "main");
git("add", "-A");
git("-c", "user.name=f", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", "a world past 1 MiB");
pinFixtureWorld(repo);   // POS-1078: the stand-in fold is one the office has pinned (it runs as its own commit's code)

const { foldedStateAtRef } = await import("../src/world-branches.mjs");

test("POS-710 · a fold whose state is past 1 MiB is read whole (no ENOBUFS)", () => {
  assert.ok(PREV.length > 1024 * 1024, `the fixture is past the 1 MiB default: ${PREV.length} bytes`);
  const state = foldedStateAtRef(repo, "refs/heads/main", { stakes: [] });
  assert.equal(state.tick, 120);
  assert.equal(state.marks.length, 1500);
  assert.ok(JSON.stringify(state).length > 1024 * 1024, "the answer read back is the whole state");
});

// POS-1712: the forecast's memo kept every (main, pending book) fold for the process's life, a whole folded world each,
// on each thread that answered one. A new stake is a new book, so it grew without bound. It keeps the newest few now.
test("POS-1712 · the forecast memo keeps the newest folds only: an older book is let go and re-folds to the same answer", () => {
  const book = (n) => [{ holder: `h${n}`, mark: "h0/m0", n: 1, weight: 1, tick: 0 }];
  const first = foldedStateAtRef(repo, "refs/heads/main", { stakes: book(1) });
  assert.equal(foldedStateAtRef(repo, "refs/heads/main", { stakes: book(1) }), first, "the same book at the same main is the memo's own fold");
  // two later books, as two new stakes would make: past the cap, the first fold is no longer held
  foldedStateAtRef(repo, "refs/heads/main", { stakes: book(2) });
  foldedStateAtRef(repo, "refs/heads/main", { stakes: book(3) });
  const again = foldedStateAtRef(repo, "refs/heads/main", { stakes: book(1) });
  assert.notEqual(again, first, "the first book's fold was let go, so asking again folds again");
  assert.deepEqual(again, first, "and the re-fold is the same answer");
  assert.equal(again.marks.length, 1500);
});
