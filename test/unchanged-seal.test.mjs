// unchanged-seal.test.mjs — the seal's own small parts (world2/tools/unchanged-seal.mjs;
// the Clocks campaign, POS-1522): when a seal is too near a deploy to be believed,
// where an office reads its own commit and the time it landed, the one seam that
// names a run's start, and a seal file written whole or not at all.
//
// What the two pens DO with these, on a real Postgres, is
// test/law-skip-unchanged.test.mjs (test 7 is the deploy window end to end) and
// test/world-hydrate-skip-unchanged.test.mjs.
//
//   node --test test/unchanged-seal.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { tempDir } from "./helpers/temp-dir.mjs";
import { OFFICE_ROOT } from "./fixture-paths.mjs";
import { DEPLOY_GRACE_MINUTES, officeNow, readSeal, runStartedAt, sealTooNearADeploy, writeSeal } from "../world2/tools/unchanged-seal.mjs";

const dir = tempDir("unchanged-seal-");
const MIN = 60_000;

test("a seal is believed only when its run started thirty minutes clear of the release landing", () => {
  assert.equal(DEPLOY_GRACE_MINUTES, 30, "two fires of either timer, and several times the release train's copy");
  const landed = Date.parse("2026-12-13T15:00:00Z");
  const seal = (minute) => ({ started_at: new Date(landed + minute * MIN).toISOString() });
  assert.match(sealTooNearADeploy(seal(1), landed), /^the seal's run started 2026-12-13T15:01:00\.000Z, less than 30 minutes after this office's release landed on disk \(2026-12-13T15:00:00\.000Z\): a deploy may still have been copying code under it$/);
  assert.notEqual(sealTooNearADeploy(seal(29.99), landed), null, "one second short of the grace is inside it");
  assert.equal(sealTooNearADeploy(seal(30), landed), null, "the grace's last instant is clear");
  assert.equal(sealTooNearADeploy(seal(600), landed), null);
  assert.notEqual(sealTooNearADeploy(seal(-600), landed), null, "a seal from before the landing is the release before's");
});

test("a seal that cannot be dated, or an office that cannot say when it landed, is never believed", () => {
  const landed = Date.parse("2026-12-13T15:00:00Z");
  assert.match(sealTooNearADeploy({}, landed), /does not say when its run started/, "a seal from before seals carried a start");
  assert.match(sealTooNearADeploy({ started_at: "soon" }, landed), /does not say when its run started/);
  assert.match(sealTooNearADeploy(null, landed), /does not say when its run started/);
  for (const unknown of [null, undefined, NaN]) {
    assert.match(sealTooNearADeploy({ started_at: "2026-12-13T16:00:00Z" }, unknown), /cannot say when its release last landed on disk/);
  }
});

test("a tree the release train placed names itself by its receipt, and its landing is the disk's own time for the file, not the builder's", () => {
  const root = join(dir, "placed");
  mkdirSync(root);
  assert.deepEqual(officeNow(root), { sha: null, landedMs: null }, "no checkout and no receipt: this office cannot name itself, and nothing is ever held");
  const SHA = "ab".repeat(20);
  const file = join(root, "release.json");
  writeFileSync(file, JSON.stringify({ tag: "release/2026-w51", sha: SHA, deployed_at: "2026-12-13T15:00:00Z" }));
  // `rsync -a` carries the builder's mtime onto the box: here, a week ago
  const built = new Date(Date.now() - 7 * 24 * 3600_000);
  utimesSync(file, built, built);
  assert.ok(Math.abs(statSync(file).mtimeMs - built.getTime()) < 2000, "the premise: the file's modified time is the builder's");
  const o = officeNow(root);
  assert.equal(o.sha, SHA);
  assert.ok(Math.abs(o.landedMs - Date.now()) < 120_000, `the landing was read off the builder's clock (${new Date(o.landedMs).toISOString()}): a week-old receipt would make every seal near a deploy look clear of it`);
});

test("a checkout names itself by HEAD, and its landing is when HEAD last moved", () => {
  const root = join(dir, "checkout");
  mkdirSync(root);
  const g = (...a) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  g("init", "-q");
  writeFileSync(join(root, "f"), "1"); g("add", "f"); g("commit", "-qm", "one");
  const one = officeNow(root);
  assert.equal(one.sha, g("rev-parse", "HEAD"));
  assert.ok(Math.abs(one.landedMs - Date.now()) < 120_000);
  // HEAD moves on the same branch (a pull, a commit): the HEAD file itself does not change, git's log of it does
  writeFileSync(join(root, "f"), "2"); g("add", "f"); g("commit", "-qm", "two");
  const two = officeNow(root);
  assert.equal(two.sha, g("rev-parse", "HEAD"));
  assert.notEqual(two.sha, one.sha);
  assert.ok(two.landedMs >= statSync(join(root, ".git", "logs", "HEAD")).mtimeMs, "the landing is no earlier than git's own log of HEAD moving");
  assert.ok(two.landedMs >= one.landedMs && Math.abs(two.landedMs - Date.now()) < 120_000);
  // a directory inside a checkout is not a checkout of its own: git must not answer for it from the tree above
  mkdirSync(join(root, "inner"));
  assert.deepEqual(officeNow(join(root, "inner")), { sha: null, landedMs: null });
});

test("this office can name itself and its landing (a checkout here, a placed tree on the box)", () => {
  const o = officeNow(OFFICE_ROOT);
  assert.match(o.sha ?? "", /^[0-9a-f]{40}$/);
  assert.equal(Number.isFinite(o.landedMs), true);
});

test("a run's start is the process's own, and only a test can name another", () => {
  assert.ok(Math.abs(Date.parse(runStartedAt()) - Date.now()) < 600_000, "this test's own process started within the last ten minutes");
  const ask = (env) => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e",
      `import { runStartedAt } from ${JSON.stringify(pathToFileURL(join(OFFICE_ROOT, "world2", "tools", "unchanged-seal.mjs")).href)}; console.log(runStartedAt());`],
    { encoding: "utf8", env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const NAMED = "2031-01-01T00:00:00.000Z";
  assert.equal(ask({ UNCHANGED_SEAL_STARTED_AT: NAMED }), NAMED, "under node --test a run can be told when it started");
  // THE BOX: no test runner above the process. The variable is ignored, so no environment file can date a seal.
  const onTheBox = ask({ UNCHANGED_SEAL_STARTED_AT: NAMED, NODE_TEST_CONTEXT: "" });
  assert.notEqual(onTheBox, NAMED, "outside node --test an environment variable dated the run");
  assert.ok(Math.abs(Date.parse(onTheBox) - Date.now()) < 120_000);
  assert.ok(Math.abs(Date.parse(ask({ UNCHANGED_SEAL_STARTED_AT: "not a time" })) - Date.now()) < 120_000, "a name that is no instant is the process's own start");
});

test("a seal is written whole, read back, and a write that fails leaves no temp file behind", () => {
  const path = join(dir, "state", "a.seal.json");
  const seal = { law_sha: "a".repeat(40), rows: 3, digest: "d", started_at: "2026-12-13T16:00:00.000Z" };
  writeSeal(path, seal);
  assert.deepEqual(readSeal(path), seal);
  assert.equal(readFileSync(path, "utf8"), `${JSON.stringify(seal)}\n`);
  assert.deepEqual(readdirSync(join(dir, "state")), ["a.seal.json"]);
  // no file, and a file that is not a seal, are no seal
  assert.equal(readSeal(join(dir, "state", "none.json")), null);
  writeFileSync(join(dir, "state", "torn.json"), "{ half");
  assert.equal(readSeal(join(dir, "state", "torn.json")), null);
  writeFileSync(join(dir, "state", "null.json"), "null");
  assert.equal(readSeal(join(dir, "state", "null.json")), null);
  // A DIRECTORY WHERE THE SEAL GOES: the rename fails. Each run used to leave one `<seal>.<pid>.tmp` beside it (the review's nit).
  const blocked = join(dir, "blocked");
  mkdirSync(join(blocked, "b.seal.json"), { recursive: true });
  writeFileSync(join(blocked, "b.seal.json", "keep"), "so the rename cannot replace an empty directory");
  assert.throws(() => writeSeal(join(blocked, "b.seal.json"), seal));
  assert.deepEqual(readdirSync(blocked), ["b.seal.json"], "the failed write left its temp file behind");
  assert.equal(existsSync(join(blocked, "b.seal.json", "keep")), true);
});
