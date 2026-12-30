// world-cache-eviction.test.mjs — THE OFFICE HOLDS ONLY THE LIVE SETTLEMENT'S WORLD (POS-1831).
//
//   node --test test/world-cache-eviction.test.mjs
//
// THE INSTANCE: src/world.mjs kept `_worlds` by the selected settlement ref and never dropped one. Every settlement
// blesses a new `settlement/S<n>` tag, so every assembled World it ever served stayed held. Wright read the live office
// on 23 December: seven restarts in about four days, 3.6 GB two hours after its last start, on a box with 9 GB.
//
// THE COUNT (Bevel's test): held Worlds across settlement refs. After the ref changes and a read selects the new one,
// ONE World is held, not two; a read already in flight on the old ref finishes on the old World; the same input is the
// same assembly; a changed sha under the same ref is a fresh one. Remove the eviction and the count reds.
//
// THE FIXTURE is the one bless-tag-refreshes-the-header.test.mjs uses: a World clone whose engine at the blessed ref
// is the smallest fold there is, and settlement tags cut by hand. Each commit's skeleton names its commit, so which
// World a read was served is read off the object it returns. (Not for the read in flight: world() reads the skeleton
// after its await, at whatever is blessed by then, so a blessing that lands mid-read pairs the old state with the new
// skeleton. That is the selector's, outside this eviction; the in-flight read is judged by its settlement and sha.)

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";

const repo = tempDir("postmark-world-eviction-");
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const put = (p, t) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); };
const sha = (ref) => git("rev-parse", `${ref}^{commit}`).trim();
const bless = (n, rev, force = false) =>
  git("-c", "user.name=keeper", "-c", "user.email=k@t.invalid", "tag", ...(force ? ["-f"] : []), "-a", "-m", `S${n}`, `settlement/S${n}`, rev);
/** One settlement's World: its marks and a skeleton that names it. */
function settle(name, marks) {
  put("WORLD/skeleton.json", JSON.stringify({ name }));
  put("WORLD/world-state.json", JSON.stringify({ marks }));
  git("add", "-A");
  git("-c", "user.name=f", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", `settlement: ${name}`);
  return sha("refs/heads/main");
}

put("tools/world-build.mjs", "export function assembleWorld({ worldState }) { return { marks: worldState.marks }; }\n");
put("tools/world-verbs.mjs", "export {};\n");
git("init", "-q", "-b", "main");
const C1 = settle("S1", [{ id: "a/one", at: { x: 1, y: 1 } }]);
bless(1, C1);

process.env.WORLD_CLONE = repo;
const { worldCanon, worldSkeletonRaw, __heldWorldsForTest } = await import("../src/world.mjs");

after(() => rmSync(repo, { recursive: true, force: true }));

let s2Skeleton = null;

test("IN FLIGHT: a read that selected S1 finishes on S1's World although S2 is blessed and read before it lands; then ONE World is held", async () => {
  assert.equal(__heldWorldsForTest(), 0, "nothing is cached before the first read");
  // The first read selects S1 synchronously and then waits on the engine's import: it is in flight.
  const old = worldCanon();
  const C2 = settle("S2", [{ id: "a/one", at: { x: 1, y: 1 } }, { id: "b/two", at: { x: 2, y: 2 } }]);
  bless(2, C2);
  const fresh = worldCanon();
  const [oldCanon, newCanon] = await Promise.all([old, fresh]);
  assert.equal(oldCanon.as_of_settlement, "S1", "the in-flight read finished on the World it selected");
  assert.equal(oldCanon.canon_sha, C1);
  assert.equal(newCanon.as_of_settlement, "S2");
  assert.equal(newCanon.canon_sha, C2);
  // whichever of the two landed last, the next read selects S2 and the cache holds that one World
  assert.equal((await worldCanon()).as_of_settlement, "S2");
  assert.deepEqual(await worldSkeletonRaw(), { name: "S2" });
  assert.equal(__heldWorldsForTest(), 1, "two settlement refs read, and both assembled Worlds are still held: the old one was never dropped");
});

test("THE SAME INPUT is the same assembly: repeated reads at one ref and sha reuse it, and nothing more is held", async () => {
  const a = await worldSkeletonRaw();
  const b = await worldSkeletonRaw();
  assert.equal(a, b, "a repeated read at the same ref and sha assembled the World again");
  assert.deepEqual(a, { name: "S2" });
  s2Skeleton = a;
  assert.equal(__heldWorldsForTest(), 1);
});

test("A CHANGED SHA under the same ref is a fresh World, and still only one is held", async () => {
  const before = await worldSkeletonRaw();
  const C3 = settle("S2 re-cut", [{ id: "c/three", at: { x: 3, y: 3 } }]);
  bless(2, C3, true);
  const canon = await worldCanon();
  assert.equal(canon.as_of_settlement, "S2");
  assert.equal(canon.canon_sha, C3);
  const after = await worldSkeletonRaw();
  assert.notEqual(after, before, "the ref's commit moved and the old assembly was served");
  assert.deepEqual(after, { name: "S2 re-cut" });
  assert.equal(__heldWorldsForTest(), 1);
});

test("THE COUNT ACROSS ANOTHER REF: S3 blessed and read, one World held; an old World's object a reader holds is untouched", async () => {
  const C4 = settle("S3", [{ id: "d/four", at: { x: 4, y: 4 } }]);
  bless(3, C4);
  assert.equal((await worldCanon()).as_of_settlement, "S3");
  assert.deepEqual(await worldSkeletonRaw(), { name: "S3" });
  assert.equal(__heldWorldsForTest(), 1, "three settlement refs read, and more than the live one is held");
  assert.deepEqual(s2Skeleton, { name: "S2" }, "dropping an old World from the cache changed the object a reader still holds");
});
