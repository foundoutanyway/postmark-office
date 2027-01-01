// world2-refresh-clone-history.test.mjs — THE BLESSED CHECKOUT CAN PLACE THE PIN
// (POS-635, 2026-10-14).
//
// The law pen moves the clearing's pin only to a descendant of where it stands,
// and asks `git merge-base --is-ancestor` in the world-blessed checkout
// (world2/tools/law-ingest.mjs § pinMove). That checkout was `--depth 1`, so a
// pin one settlement back was never there to place: git exited 128, the pen
// held the pin and exited 0. On the box the pin sat at b0db90f from
// 2026-10-11 15:04Z while S103..S109 were blessed on top of it. The fixture in
// test/law-pin-forward.test.mjs has full history, so it never asked this.
//
// These tests run the SHIPPED deploy/world2-refresh-clone.sh against a local
// origin (git's url.<base>.insteadOf points the script's github URL at it), the
// way the law unit runs it, and then ask the pen's own question with the pen's
// own pinMove.
//
// The flip: put `--depth 1` back on the world-blessed arm and the move tests go
// red (held, "this checkout cannot place the pin").
//
// The clearing's `world` checkout keeps whole history too (POS-1875, its section
// below): the law it folds at must be in it, whichever commit main has moved to.
//
//   node --test test/world2-refresh-clone-history.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ancestryIn, pinMove } from "../world2/tools/law-ingest.mjs";
import { materializeAtRef } from "../src/world-branches.mjs";
import { ancestorOfWorldPin } from "../src/world-tool.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(ROOT, "deploy", "world2-refresh-clone.sh");
const WORLD_URL = "https://github.com/postmark-town/postmark-world.git";

const bashOk = spawnSync("bash", ["-c", "exit 0"], { stdio: "ignore" }).status === 0;
const skip = bashOk ? false : "bash is not on PATH here, so the shipped refresh script cannot run";

/** A world origin with a line of settlements: S1 ← c ← S2 ← c ← S3, tagged. */
function origin(t) {
  const dir = tempDir("w2-blessed-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, "origin");
  const g = (...a) => execFileSync("git", ["-C", src, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  execFileSync("git", ["init", "-q", src]);
  const commit = (n) => { writeFileSync(join(src, "f"), n); g("add", "f"); g("commit", "-qm", n); return g("rev-parse", "HEAD"); };
  const tag = (n) => g("tag", `settlement/S${n}`);
  // the office's own World clone: it says which line the `world` checkout follows, `main` while it has no setting
  const worldClone = join(dir, "office", "world-clone");
  execFileSync("git", ["init", "-q", worldClone]);
  execFileSync("git", ["-C", worldClone, "remote", "add", "origin", WORLD_URL]);
  return { dir, src, commit, tag, lab: join(dir, "lab"), worldClone };
}

/** Run the shipped script as the law unit does, with github pointed at `o.src`. */
function refresh(o) {
  const env = {
    ...process.env,
    WORLD2_LAB: o.lab,
    WORLD_CLONE: o.worldClone,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(o.src).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: WORLD_URL,
  };
  const r = spawnSync("bash", [SCRIPT, "world-blessed"], { encoding: "utf8", env });
  assert.equal(r.status, 0, `the refresh script failed: ${r.stderr}`);
  return r.stdout.trim().split("\n").pop();
}

/** The pen's own ancestry question (law-ingest.mjs § ancestryIn, which main() hands writeLaw). */
const isAncestorIn = (repo) => ancestryIn(repo);

test("pinMove names a checkout that cannot place the pin apart from a law that does not descend", () => {
  const throws = () => { const e = new Error("fatal: Not a valid commit name"); e.status = 128; throw e; };
  const cannot = pinMove("a".repeat(40), "b".repeat(40), throws);
  assert.equal(cannot.move, false);
  assert.match(cannot.why, /this checkout cannot place the pin a{12} against b{12}/);
  const behind = pinMove("a".repeat(40), "b".repeat(40), () => false);
  assert.equal(behind.move, false);
  assert.match(behind.why, /^b{12} does not descend from the pin a{12}: the pin stays/);
  assert.match(pinMove("a".repeat(40), "b".repeat(40), null).why, /cannot place/, "no way to ask is cannot place");
});

test("EXECUTED: the next settlement's checkout places the pin one settlement back, and the pin moves", { skip }, (t) => {
  const o = origin(t);
  const s1 = o.commit("S1"); o.tag(1);
  assert.equal(refresh(o), s1, "the first run checks out S1");
  o.commit("between");
  const s2 = o.commit("S2"); o.tag(2);
  const head = refresh(o);
  assert.equal(head, s2, "the second run checks out S2");
  const v = pinMove(s1, s2, isAncestorIn(join(o.lab, "ingest-clones", "world-blessed")));
  assert.equal(v.move, true, `the pin at S1 must move to S2: ${v.why}`);
  assert.ok(!existsSync(join(o.lab, "ingest-clones", "world-blessed", ".git", "shallow")), "the blessed checkout is not shallow");
});

test("EXECUTED: a checkout the box left shallow is unshallowed once, then places the pin", { skip }, (t) => {
  const o = origin(t);
  const s1 = o.commit("S1"); o.tag(1);
  o.commit("between");
  const s2 = o.commit("S2"); o.tag(2);
  // The box today: a --depth 1 checkout at S2 (the shape the old script left).
  const dir = join(o.lab, "ingest-clones", "world-blessed");
  execFileSync("git", ["-c", "advice.detachedHead=false", "clone", "-q", "--depth", "1", "--branch", "settlement/S2", pathToFileURL(o.src).href, dir]);
  assert.ok(existsSync(join(dir, ".git", "shallow")), "the fixture starts shallow, as the box does");
  assert.throws(() => isAncestorIn(dir)(s1, s2), "a shallow checkout cannot place S1: the bug");
  const s3 = o.commit("S3"); o.tag(3);
  assert.equal(refresh(o), s3);
  assert.ok(!existsSync(join(dir, ".git", "shallow")), "the refresh unshallowed it");
  for (const pin of [s1, s2]) {
    const v = pinMove(pin, s3, isAncestorIn(dir));
    assert.equal(v.move, true, `a pin at ${pin.slice(0, 7)} must move to S3: ${v.why}`);
  }
});

test("EXECUTED: a pin that is not an ancestor still holds, with the fact named", { skip }, (t) => {
  const o = origin(t);
  const base = o.commit("base");
  o.tag(1);
  refresh(o);
  // main ran ahead of S1 and the pin went with it (the 10-11 deploy's first run)
  const ahead = o.commit("main ahead");
  execFileSync("git", ["-C", o.src, "checkout", "-q", "-b", "side", base]);
  const s2 = o.commit("S2 off base"); o.tag(2);
  assert.equal(refresh(o), s2);
  const dir = join(o.lab, "ingest-clones", "world-blessed");
  execFileSync("git", ["-C", dir, "fetch", "-q", pathToFileURL(o.src).href, ahead]);
  const v = pinMove(ahead, s2, isAncestorIn(dir));
  assert.equal(v.move, false);
  assert.match(v.why, /does not descend from the pin/);
});

test("ancestryIn: a shallow checkout that holds the old pin, cut off from it, says it cannot place it, never 'does not descend'", { skip }, (t) => {
  const o = origin(t);
  const s1 = o.commit("S1"); o.tag(1);
  o.commit("between");
  const s2 = o.commit("S2"); o.tag(2);
  // The old script's two runs: a --depth 1 clone at S1, then a --depth 1 fetch of S2.
  const dir = join(o.lab, "ingest-clones", "world-blessed");
  execFileSync("git", ["-c", "advice.detachedHead=false", "clone", "-q", "--depth", "1", "--branch", "settlement/S1", pathToFileURL(o.src).href, dir]);
  execFileSync("git", ["-C", dir, "fetch", "-q", "--depth", "1", "origin", "settlement/S2"]);
  const v = pinMove(s1, s2, ancestryIn(dir));
  assert.equal(v.move, false);
  assert.match(v.why, /this checkout cannot place the pin/, "git answered 1 at the cut, which is not a fact about the law");
});

// ── THE CLEARING'S WORLD CHECKOUT HOLDS THE LAW IT FOLDS AT (POS-1875, 2026-12-29) ──
// The clearing folds at the previous settlement's commit, read from `world` through
// world-branches.mjs § materializeAtRef. At --depth 1 that checkout held only main's tip
// at its last refresh, so an evening settlement's commit, never the tip when anything
// refreshed, was never in it: every morning clearing from 20 to 25 December fell back
// ("rev-parse 6ec6f64231ca…^{commit}" failed). Here the box's day is replayed on an
// invented origin: the morning settlement is refreshed while it is the tip, the evening
// settlement and the midnight crossing land on top unrefreshed, and the next morning's
// refresh must still hold the evening's law, for the clearing's extraction and for the
// World pins' ancestry question (world-tool.mjs § ancestorOfWorldPin).
//
// The flips: put `--depth 1` back on the world arm (the old `DEPTH` line) and the
// world tests go red, while the town control stays green. Put it back on the first
// clone alone, with the fetch arms left whole-history, and the cold-start test goes
// red while the two fetch-arm tests stay green.

/** A world origin on `main` whose every commit has tools/law.mjs saying its own name. */
function lawOrigin() {
  const dir = tempDir("w2-world-history-");
  const src = join(dir, "origin");
  const g = (...a) => execFileSync("git", ["-C", src, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  execFileSync("git", ["init", "-q", "-b", "main", src]);
  mkdirSync(join(src, "tools"));
  const commit = (n) => { writeFileSync(join(src, "tools", "law.mjs"), `export const LAW = ${JSON.stringify(n)};\n`); g("add", "tools/law.mjs"); g("commit", "-qm", n); return g("rev-parse", "HEAD"); };
  const worldClone = join(dir, "office", "world-clone"); // no setting, so the World's line is main
  execFileSync("git", ["init", "-q", worldClone]);
  execFileSync("git", ["-C", worldClone, "remote", "add", "origin", WORLD_URL]);
  return { dir, src, commit, lab: join(dir, "lab"), cache: join(dir, "engine-cache"), worldClone };
}

/**
 * The shipped script for `which`, with both URLs pointed at the invented origin; its last line, the checkout's HEAD.
 * As a file:// URL, never a raw path: git ignores --depth on a clone from a local path, so a raw path would make every
 * first clone full whatever the script asked, and a first-clone depth could never fail here.
 */
function refreshFrom(o, which) {
  const url = pathToFileURL(o.src).href;
  const r = spawnSync("bash", [SCRIPT, which], { encoding: "utf8", env: { ...process.env, WORLD2_LAB: o.lab, WORLD_CLONE: o.worldClone, W2_WORLD_URL: url, W2_TOWN_URL: url } });
  assert.equal(r.status, 0, `the refresh script failed for ${which}: ${r.stderr}`);
  return r.stdout.trim().split("\n").pop();
}

/** What the clearing extracts at `law` from `repo`: tools/law.mjs's bytes, through the clearing's own materializeAtRef. */
const lawAt = (o, repo, law) => readFileSync(join(materializeAtRef(repo, law, "tools", o.cache), "tools", "law.mjs"), "utf8");

/** The World pins' ancestry exit for `sha` against pins whose commit is `pin` (0 inside, 1 after, 128 git cannot tell). */
function ancestryToPin(o, repo, sha, pin) {
  const root = join(o.dir, `pins-${pin.slice(0, 12)}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "PINS.json"), JSON.stringify({ world_commit: pin }));
  return ancestorOfWorldPin(repo, sha, { root });
}

test("EXECUTED: a cold start: the first clone of a world origin that already carries the evening's law holds it, for the extraction and the pins' ancestry", { skip }, () => {
  // a fresh or rebuilt lab: the first refresh is a clone, made after the evening's law and the crossing exist
  const o = lawOrigin();
  const dir = join(o.lab, "ingest-clones", "world");
  const morning = o.commit("S1 morning");
  const evening = o.commit("S2 evening");
  const crossing = o.commit("crossing 1");
  assert.equal(refreshFrom(o, "world"), crossing, "the first clone lands on main's tip");
  assert.equal(lawAt(o, dir, evening), 'export const LAW = "S2 evening";\n', "straight after the first clone, the clearing extracts the evening's law");
  assert.equal(lawAt(o, dir, morning), 'export const LAW = "S1 morning";\n', "and the morning's");
  assert.equal(ancestryToPin(o, dir, evening, crossing), 0, "the evening's law is inside pins at the crossing: git can tell");
  assert.ok(!existsSync(join(dir, ".git", "shallow")), "the first clone is not shallow");
});

test("EXECUTED: a fresh world checkout keeps the evening's law through successive main advances, for the extraction and the pins' ancestry", { skip }, () => {
  const o = lawOrigin();
  const dir = join(o.lab, "ingest-clones", "world");
  const morning = o.commit("S1 morning");
  assert.equal(refreshFrom(o, "world"), morning, "the morning settlement is refreshed while it is the tip");
  const evening = o.commit("S2 evening");          // never the tip when anything refreshes
  const crossing = o.commit("crossing 1");
  assert.equal(refreshFrom(o, "world"), crossing, "the next morning's refresh lands on the crossing");
  assert.equal(lawAt(o, dir, evening), 'export const LAW = "S2 evening";\n', "the clearing extracts the evening's law at its own commit");
  assert.equal(ancestryToPin(o, dir, evening, crossing), 0, "the evening's law is inside pins at the crossing: git can tell");
  assert.ok(!existsSync(join(dir, ".git", "shallow")), "the world checkout is not shallow");
  // a second day: another evening and crossing on top, and every older law stays readable
  const evening2 = o.commit("S4 evening");
  const crossing2 = o.commit("crossing 2");
  assert.equal(refreshFrom(o, "world"), crossing2);
  for (const [law, name] of [[morning, "S1 morning"], [evening, "S2 evening"], [evening2, "S4 evening"]]) {
    assert.equal(lawAt(o, dir, law), `export const LAW = ${JSON.stringify(name)};\n`, `${name} is still extractable`);
    assert.equal(ancestryToPin(o, dir, law, crossing2), 0, `${name} is inside pins at the second crossing`);
  }
  assert.equal(ancestryToPin(o, dir, crossing2, evening), 1, "and a later commit is after older pins, not 'cannot tell'");
});

test("EXECUTED: a world checkout the box left shallow is unshallowed once, then holds every law main carried", { skip }, () => {
  const o = lawOrigin();
  const dir = join(o.lab, "ingest-clones", "world");
  const morning = o.commit("S1 morning");
  const evening = o.commit("S2 evening");
  const crossing = o.commit("crossing 1");
  // the box today: the old script's --depth 1 checkout at main's tip
  execFileSync("git", ["clone", "-q", "--depth", "1", "--branch", "main", pathToFileURL(o.src).href, dir]);
  assert.ok(existsSync(join(dir, ".git", "shallow")), "the fixture starts shallow, as the box does");
  assert.throws(() => lawAt(o, dir, evening), "a shallow checkout cannot give the clearing the evening's law: the bug");
  assert.equal(ancestryToPin(o, dir, evening, crossing), 128, "nor can it tell the pins' ancestry");
  const evening2 = o.commit("S4 evening");
  const crossing2 = o.commit("crossing 2");
  assert.equal(refreshFrom(o, "world"), crossing2);
  for (const [law, name] of [[morning, "S1 morning"], [evening, "S2 evening"], [evening2, "S4 evening"]]) {
    assert.equal(lawAt(o, dir, law), `export const LAW = ${JSON.stringify(name)};\n`, `${name} is extractable`);
    assert.equal(ancestryToPin(o, dir, law, crossing2), 0, `${name} is inside pins at the crossing`);
  }
  assert.ok(!existsSync(join(dir, ".git", "shallow")), "the refresh unshallowed it");
});

test("EXECUTED, the control: town stays --depth 1 across main advances", { skip }, () => {
  const o = lawOrigin();
  const dir = join(o.lab, "ingest-clones", "town");
  o.commit("town 1");
  const second = o.commit("town 1b");
  assert.equal(refreshFrom(o, "town"), second);
  assert.ok(existsSync(join(dir, ".git", "shallow")), "the town checkout is shallow straight after its first clone");
  const between = o.commit("town 2");
  const tip = o.commit("town 3");
  assert.equal(refreshFrom(o, "town"), tip, "the town checkout lands on main's tip");
  assert.ok(existsSync(join(dir, ".git", "shallow")), "the town checkout is still shallow");
  const r = spawnSync("git", ["-C", dir, "rev-parse", "--verify", "-q", `${between}^{commit}`], { encoding: "utf8" });
  assert.notEqual(r.status, 0, "a commit no refresh landed on is not fetched into the town checkout");
});

// ── THE LINE THAT IS LIVE ───────────────────────────────────────────────────
// The notary runs the World's fold out of this checkout every night, so it must hold what is live and never what is only merged.
test("EXECUTED: the world checkout stands on the line the office's World clone follows, goes back with it, and stays where it was when that clone can't be read", { skip }, (t) => {
  const o = origin(t), g = (...a) => execFileSync("git", ["-C", o.src, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  const live = o.commit("live"); g("branch", "-M", "main"); g("branch", "live"); const merged = o.commit("merged, and nobody shipped it");
  const url = pathToFileURL(o.src).href, set = (v) => execFileSync("git", ["-C", o.worldClone, "config", "--replace-all", "remote.origin.push", v]);
  const held = () => execFileSync("git", ["-C", join(o.lab, "ingest-clones", "world"), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(refreshFrom(o, "world"), merged, "without a setting it is main, as it always was");
  set("refs/heads/main:refs/heads/live"); assert.equal(refreshFrom(o, "world"), live, "a checkout that stood on main moves to the line");
  const again = { ...o, lab: join(o.dir, "lab-2") }; assert.equal(refreshFrom(again, "world"), live, "and so does one made anew");
  rmSync(join(o.worldClone, ".git"), { recursive: true, force: true });
  const r = spawnSync("bash", [SCRIPT, "world"], { encoding: "utf8", env: { ...process.env, WORLD2_LAB: o.lab, WORLD_CLONE: o.worldClone, W2_WORLD_URL: url, W2_TOWN_URL: url } });
  assert.equal(r.status, 2, r.stdout); assert.match(r.stderr, /can't be read, so nobody can say which line is live/); assert.equal(held(), live);
  assert.equal(refreshFrom(o, "town"), merged, "the town has one line and asks nobody");
});

// ── W2_*_URL: A BOX THAT IS NOT PROD READS ITS OWN REPOS (CORE-165, 2026-11-28) ──
// UAT's clearing ingested prod's live town, and its blessed checkout chose prod's
// newest settlement tag, because the URL was GitHub's with no way to say
// otherwise. Here GitHub's URL is pointed at a path that does not exist, so any
// read of it fails: the run passes only if it read the override.
// The flip: put the hardcoded URL back on any arm and these go red.
function refreshVia(o, which, envUrl) {
  const env = {
    ...process.env,
    WORLD2_LAB: o.lab,
    WORLD_CLONE: o.worldClone,
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(join(o.dir, "no-such-github")).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/",
    GIT_CONFIG_KEY_1: "advice.detachedHead",
    GIT_CONFIG_VALUE_1: "false",
    ...envUrl,
  };
  return spawnSync("bash", [SCRIPT, which], { encoding: "utf8", env });
}

test("EXECUTED: W2_WORLD_URL wins for world-blessed: the newest tag is read from it, never GitHub's", { skip }, (t) => {
  const o = origin(t);
  o.commit("S1"); o.tag(1);
  const s2 = o.commit("S2"); o.tag(2);
  const unset = refreshVia(o, "world-blessed", {});
  assert.notEqual(unset.status, 0, "the control: with no override the script reads GitHub's URL, which this test makes unreadable");
  const r = refreshVia(o, "world-blessed", { W2_WORLD_URL: o.src });
  assert.equal(r.status, 0, `the refresh script failed: ${r.stderr}`);
  assert.equal(r.stdout.trim().split("\n").pop(), s2, "the blessed checkout is the override's newest settlement");
  const url = execFileSync("git", ["-C", join(o.lab, "ingest-clones", "world-blessed"), "remote", "get-url", "origin"], { encoding: "utf8" }).trim();
  assert.equal(url, o.src, "the first clone's origin is the override");
});

test("EXECUTED: W2_TOWN_URL and W2_WORLD_URL win for town and world", { skip }, (t) => {
  const o = origin(t);
  const tip = o.commit("main tip");
  execFileSync("git", ["-C", o.src, "branch", "-M", "main"]);
  // first, on a fresh lab: the world's override is not the town's, so a first town clone still reads its own URL
  assert.notEqual(refreshVia(o, "town", { W2_WORLD_URL: o.src }).status, 0, "town must not take W2_WORLD_URL");
  for (const [which, envUrl] of [["town", { W2_TOWN_URL: o.src }], ["world", { W2_WORLD_URL: o.src }]]) {
    const r = refreshVia(o, which, envUrl);
    assert.equal(r.status, 0, `${which}: ${r.stderr}`);
    assert.equal(r.stdout.trim().split("\n").pop(), tip, `${which} checks out the override's main`);
  }
});

test("TEXT PIN (weak): town-index-ingest.sh takes W2_TOWN_URL, defaulting to prod's origin", () => {
  const sh = readFileSync(join(ROOT, "deploy", "town-index-ingest.sh"), "utf8");
  assert.match(sh, /^URL="\$\{W2_TOWN_URL:-https:\/\/github\.com\/postmark-town\/postmark\.git\}"$/m);
  const rc = readFileSync(SCRIPT, "utf8");
  assert.match(rc, /^TOWN_URL="\$\{W2_TOWN_URL:-https:\/\/github\.com\/postmark-town\/postmark\.git\}"$/m, "prod's town default unchanged");
  assert.match(rc, /^WORLD_URL="\$\{W2_WORLD_URL:-https:\/\/github\.com\/postmark-town\/postmark-world\.git\}"$/m, "prod's world default unchanged");
});

// ── --sha-only: WHICH COMMIT IS BLESSED, AND NO CHECKOUT (POS-1522) ─────────
// The law pen asks origin which commit the newest settlement blesses before it
// decides whether to refresh a checkout at all (deploy/world2-ingest.sh § THE
// UNCHANGED LAW IS LEFT ALONE). The answer must be the commit the full refresh
// would have landed on, or the pen would ask the store about the wrong law.

/** `world-blessed --sha-only` against `o.src`: `{ status, sha, stderr }`. */
function shaOnly(o, mode = "world-blessed") {
  const env = {
    ...process.env,
    WORLD2_LAB: o.lab,
    WORLD_CLONE: o.worldClone,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(o.src).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: WORLD_URL,
  };
  const r = spawnSync("bash", [SCRIPT, mode, "--sha-only"], { encoding: "utf8", env });
  return { status: r.status, sha: r.stdout.trim().split("\n").pop(), stderr: r.stderr };
}

test("EXECUTED: --sha-only names the commit the refresh would land on, and makes no checkout", { skip }, (t) => {
  const o = origin(t);
  o.commit("S9"); o.tag(9);
  const s10 = o.commit("S10"); o.tag(10);          // by NUMBER: S10 is newer than S9, and sorts before it as text
  const only = shaOnly(o);
  assert.equal(only.status, 0, only.stderr);
  assert.equal(only.sha, s10);
  assert.ok(!existsSync(o.lab), "--sha-only made a checkout (or its folder): it asks origin and touches nothing");
  assert.equal(refresh(o), s10, "the full refresh lands on the commit --sha-only named");
});

test("EXECUTED: --sha-only peels an ANNOTATED tag to its commit, as the refresh's reset does", { skip }, (t) => {
  const o = origin(t);
  const s1 = o.commit("S1");
  // The keeper's tags are annotated: origin prints the tag OBJECT's sha and, on the `^{}` line, the commit.
  execFileSync("git", ["-C", o.src, "-c", "user.name=t", "-c", "user.email=t@t", "tag", "-a", "settlement/S1", "-m", "S1"]);
  const tagObject = execFileSync("git", ["-C", o.src, "rev-parse", "refs/tags/settlement/S1"], { encoding: "utf8" }).trim();
  assert.notEqual(tagObject, s1, "the fixture's tag is annotated: its own sha is not the commit's");
  const only = shaOnly(o);
  assert.equal(only.status, 0, only.stderr);
  assert.equal(only.sha, s1, "the tag object's sha was answered: the store holds law by COMMIT, so the pen would never find it held");
  assert.equal(refresh(o), s1);
});

test("EXECUTED: --sha-only refuses when nothing is blessed, and is world-blessed's alone", { skip }, (t) => {
  const o = origin(t);
  o.commit("no tag yet");
  const none = shaOnly(o);
  assert.equal(none.status, 2, "no settlement tag is a refusal, never a fall back to main");
  assert.match(none.stderr, /nothing is blessed/);
  const world = shaOnly(o, "world");
  assert.equal(world.status, 2);
  assert.match(world.stderr, /usage: world2-refresh-clone\.sh world-blessed --sha-only/);
});
