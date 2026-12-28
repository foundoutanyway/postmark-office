// settlement-town-copy.test.mjs — THE SETTLEMENT'S COPY OF THE TOWN IS SMALL, AND READS THE ONE COMMIT IT WAS ASKED FOR (POS-1957).
//
// Seven of eight copies on the server were half a gigabyte each. `git clone --shared` borrows a full clone's objects and copies nothing; from
// a SHALLOW clone git shares nothing, copies everything, and says nothing. The clearing hands over a shallow one (deploy/world2-refresh-clone.sh
// town, --depth 1). Real git over invented towns; the lifecycle of the copies is cache-lifecycle.test.mjs's.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { townAtSha, withTownAtSha } from "../src/world-settlement.mjs";
import { ancestorOfPin, gitBlobSha, importTownToolAtHead } from "../src/town-tool.mjs";

const box = tempDir("town-copy-");
after(() => rmSync(box, { recursive: true, force: true }));
const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.name=f", "-c", "user.email=f@test.invalid", "-c", "core.autocrlf=false", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const bytes = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? bytes(join(dir, e.name)) : statSync(join(dir, e.name)).size), 0);
const ancestor = (repo, a, b) => spawnSync("git", ["-C", repo, "merge-base", "--is-ancestor", a, b], { stdio: "ignore" }).status;
const LETTERS = 2_000_000;

let n = 0;
/** A town of three commits, each with a new ledger, and letters no settlement opens. */
function town() {
  const dir = join(box, `town-${n += 1}`);
  mkdirSync(join(dir, "tools"), { recursive: true }); mkdirSync(join(dir, "WHITE_PAGES", "ana"), { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  const shas = [];
  for (const v of [1, 2, 3]) {
    writeFileSync(join(dir, "tools", "engine.mjs"), `export const v = ${v};\n`);
    writeFileSync(join(dir, "ECONOMY-DIALS.json"), `{"v":${v}}\n`);
    writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), `line ${v}\n`);
    writeFileSync(join(dir, "WHITE_PAGES", "ana", "ADDRESS.md"), "ana\n");
    writeFileSync(join(dir, "WHITE_PAGES", "ana", `letter-${v}.bin`), randomBytes(LETTERS));
    git(dir, "add", "-A"); git(dir, "commit", "-qm", `day ${v}`);
    shas.push(git(dir, "rev-parse", "HEAD"));
  }
  return { dir, shas };
}
const url = (dir) => pathToFileURL(dir).href;
/** The clearing's own source, made and moved as deploy/world2-refresh-clone.sh does it. */
const shallowOf = (t) => { const dir = join(box, `ingest-${n += 1}`); execFileSync("git", ["clone", "-q", "--depth", "1", "--branch", "main", url(t.dir), dir]); return dir; };
const refresh = (dir) => { git(dir, "fetch", "-q", "--depth", "1", "origin", "main"); git(dir, "reset", "-q", "--hard", "FETCH_HEAD"); git(dir, "clean", "-qfdx"); };
const root = () => join(box, `copies-${n += 1}`);
const reads = (dir) => ({ head: git(dir, "rev-parse", "HEAD"), ledger: readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), engine: readFileSync(join(dir, "tools", "engine.mjs"), "utf8"),
  dials: readFileSync(join(dir, "ECONOMY-DIALS.json"), "utf8"), address: readFileSync(join(dir, "WHITE_PAGES", "ana", "ADDRESS.md"), "utf8"), letters: existsSync(join(dir, "WHITE_PAGES", "ana", "letter-3.bin")) });
const day = (t, v) => ({ head: t.shas[v - 1], ledger: `line ${v}\n`, engine: `export const v = ${v};\n`, dials: `{"v":${v}}\n`, address: "ana\n", letters: false });

test("FROM THE CLEARING'S SHALLOW CLONE: the copy holds the files a settlement opens and not the town's letters, and git answers for its history as it did before", () => {
  const t = town(), src = shallowOf(t), dir = townAtSha(src, t.shas[2], root());
  assert.deepEqual(reads(dir), day(t, 3));
  assert.ok(bytes(dir) < LETTERS / 10, `the copy is ${bytes(dir)} bytes; one letter alone is ${LETTERS}`);
  assert.equal(git(dir, "status", "--porcelain"), "");
  // WHICH ENGINE RUNS is asked of this copy's history (town-tool.mjs § ancestorOfPin). Shallow, git can't place an older or newer commit (128), and
  // the office's reviewed copy runs or the step stops. A smaller copy must not turn that into "inside the reviewed history" (0).
  assert.equal(ancestor(dir, t.shas[2], t.shas[1]), 128);
  assert.equal(git(dir, "rev-parse", `${t.shas[2]}:tools/engine.mjs`), git(t.dir, "rev-parse", `${t.shas[2]}:tools/engine.mjs`), "its files can be held to git's blobs");
});

test("THE SOURCE MOVES ON: asked for the commit it was at, the copy is that commit; and a copy already made doesn't change", () => {
  const t = town(), at2 = join(box, `ingest-${n += 1}`);
  git(t.dir, "branch", "day2", t.shas[1]);
  execFileSync("git", ["clone", "-q", "--depth", "1", "--branch", "day2", url(t.dir), at2]);
  const r = root(), before = townAtSha(at2, t.shas[1], r);
  refresh(at2);
  assert.equal(git(at2, "rev-parse", "HEAD"), t.shas[2], "control: the source has moved");
  assert.deepEqual(reads(before), day(t, 2), "the copy made before");
  assert.deepEqual(reads(townAtSha(at2, t.shas[1], root())), day(t, 2), "one made after, for the same settlement");
  assert.deepEqual(reads(townAtSha(at2, t.shas[2], root())), day(t, 3));
});

/**
 * THE SOURCE, COUNTED AND CAPPED: `calls(fn)` runs `fn` with every road from git to a `file://` source going through a script that counts,
 * and that refuses after CAP. A copy that may fetch what it lacks can fetch inside its own fetch without end (over a thousand processes, on
 * the first probe), and a time limit stops only the first of them. The road is the ssh one, since no setting in a copy can go round it; its
 * own `remote.origin.uploadpack` would win over one named here. The test below proves the count sees the source before it asks anything.
 */
const CAP = 3;
function calls(fn) {
  const at = join(box, `source-${n += 1}`), script = `${at}.sh`, tally = `${at}.calls`, posix = (p) => p.replaceAll("\\", "/");
  writeFileSync(tally, "");
  // the last argument is the command for the far side; on Windows its path arrives as /C:/…
  writeFileSync(script, `#!/bin/sh\necho x >> "${posix(tally)}"\n[ "$(wc -l < "${posix(tally)}")" -gt ${CAP} ] && exit 1\nfor last; do :; done\neval "$(printf '%s' "$last" | sed "s#'/\\([A-Za-z]:\\)#'\\1#")"\n`);
  const env = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "url.ssh://counted/.insteadOf", GIT_CONFIG_VALUE_0: "file:///", GIT_SSH_COMMAND: `sh "${posix(script)}"`, GIT_SSH_VARIANT: "ssh" };
  const was = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  const done = () => { for (const [k, v] of Object.entries(was)) { if (v == null) delete process.env[k]; else process.env[k] = v; } return readFileSync(tally, "utf8").split("\n").length - 1; };
  let r;
  try { r = fn(); } catch (e) { done(); throw e; }
  return typeof r?.then === "function" ? r.then((answer) => ({ answer, asked: done() }), (e) => { done(); throw e; }) : { answer: r, asked: done() };
}
/** Pins that name `commit` as the reviewed town, and the engine in `dir` as the reviewed one. */
function pinsAt(commit, dir) {
  const r = join(box, `pins-${n += 1}`), engine = readFileSync(join(dir, "tools", "engine.mjs"));
  mkdirSync(join(r, "tools"), { recursive: true });
  writeFileSync(join(r, "tools", "engine.mjs"), engine);
  writeFileSync(join(r, "PINS.json"), JSON.stringify({ town_commit: commit, files: { "tools/engine.mjs": { blob: gitBlobSha(engine), closure: [] } } }));
  return { root: r };
}

test("NO QUESTION REACHES THE SOURCE: it has stood at the pinned commit, and the copy still says it can't tell, at once, and asks nobody", async () => {
  const t = town(), src = join(box, `ingest-${n += 1}`);
  git(t.dir, "branch", "day2", t.shas[1]);
  execFileSync("git", ["clone", "-q", "--depth", "1", "--branch", "day2", url(t.dir), src]);
  const early = townAtSha(src, t.shas[1], root());
  refresh(src);
  const { answer: late, asked: making } = calls(() => townAtSha(src, t.shas[2], root())), afterwards = townAtSha(src, t.shas[1], root());
  assert.ok(making > 0, "the count doesn't see the source, so its cap would not hold: nothing below is asked");
  for (const sha of [t.shas[1], t.shas[2]]) assert.equal(git(src, "cat-file", "-t", sha), "commit", "control: the source holds both days");

  for (const [which, dir, sha, pin] of [["made before the source moved on", early, t.shas[1], t.shas[2]], ["made after, of the day before", afterwards, t.shas[1], t.shas[2]], ["pinned to a day the source has left", late, t.shas[2], t.shas[1]]]) {
    const pins = pinsAt(pin, dir), ask = (...a) => () => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8", timeout: 60_000 }).status, can = (...a) => () => ask(...a)() === 0;
    const letter = git(t.dir, "rev-parse", `${sha}:WHITE_PAGES/ana/letter-2.bin`);
    // EVERY GIT QUESTION A SETTLEMENT ASKS OF ITS COPY, through the functions that ask it or in their words. The keep tick asks these copies
    // nothing: it makes its own, whole, with `git clone --local` (deploy/office-keep.sh).
    for (const [question, fn, answer] of [
      ["town-tool.mjs § ancestorOfPin: does its commit come before the pin's?", () => ancestorOfPin(dir, sha, pins), 128],
      ["town-tool.mjs § importTownToolAtHead: its HEAD, that question, and the reviewed engine", () => importTownToolAtHead(dir, "engine.mjs", pins).then((m) => m.v), sha === t.shas[1] ? 2 : 3],
      ["world-snapshot.mjs § householdsAt: which commit is it at?", ask("rev-parse", "--verify", "-q", "HEAD"), 0],
      ["world-snapshot.mjs § stakesAt, parcel-cap.mjs: the same", ask("rev-parse", "HEAD"), 0],
      ["town-tool.mjs § blobAt: git's name for a file it runs", ask("rev-parse", "--verify", "-q", `${sha}:tools/engine.mjs`), 0],
      ["town-tool.mjs § blobAt: for one that isn't there", ask("rev-parse", "--verify", "-q", `${sha}:tools/none.mjs`), 1],
      // and what nothing asks today: whatever a copy lacks, it says so
      ["the pin's commit itself", can("cat-file", "-e", pin), false],
      ["a file of the pin's commit", can("rev-parse", "--verify", "-q", `${pin}:tools/engine.mjs`), false],
      ["a letter it never took", can("cat-file", "blob", letter), false],
      ["what changed since the pin", can("diff", "--quiet", pin, sha), false],
      ["is it clean?", can("status", "--porcelain"), true],
      ["its log", can("log", "--oneline"), true],
    ]) assert.deepEqual(await calls(fn), { answer, asked: 0 }, `${which}: ${question}`);
    assert.equal(spawnSync("git", ["-C", dir, "config", "--get-regexp", "^remote\\.|partialclone"], { encoding: "utf8" }).stdout, "", "it names no source at all");
  }

  // CONTROL: joined to its source again, the same copy does call it, so the count above can see one
  for (const [k, v] of [["remote.origin.url", url(src)], ["remote.origin.promisor", "true"], ["remote.origin.partialclonefilter", "blob:none"], ["extensions.partialClone", "origin"]]) git(early, "config", k, v);
  assert.ok((await calls(() => ancestorOfPin(early, t.shas[1], pinsAt(t.shas[2], early)))).asked > 0);
});

test("NOR DOES ANY OTHER COPY'S: one borrowed from a full clone, one copied whole, and the keep tick's own, each asked about a commit it hasn't got", async () => {
  const t = town(), full = join(box, `full-${n += 1}`), src = join(box, `ingest-${n += 1}`), keep = join(box, `keep-${n += 1}`);
  git(t.dir, "branch", "day2", t.shas[1]);
  for (const [dir, depth] of [[full, []], [src, ["--depth", "1"]]]) execFileSync("git", ["clone", "-q", ...depth, "--branch", "day2", "--single-branch", url(t.dir), dir]);
  execFileSync("git", ["clone", "--local", "--no-checkout", "--quiet", full, keep], { stdio: "ignore" }); // as deploy/office-keep.sh makes it
  const error = console.error; console.error = () => {};
  const whole = townAtSha(src, t.shas[1], root(), { small: () => { throw new Error("not this time"); } }); console.error = error;
  const borrowed = townAtSha(full, t.shas[1], root());
  refresh(src);
  for (const [which, dir] of [["borrowed", borrowed], ["whole", whole], ["the keep tick's", keep]]) {
    assert.doesNotMatch(git(dir, "config", "--list", "--local"), /promisor|partialclone/i, `${which}: nothing lets it fetch what it lacks`);
    assert.deepEqual(await calls(() => ancestorOfPin(dir, t.shas[1], pinsAt(t.shas[2], whole))), { answer: 128, asked: 0 }, which);
  }
});

test("MAKING ONE asks the source for the commit and for its files, and no more", () => {
  const t = town(), src = shallowOf(t);
  const { answer, asked } = calls(() => townAtSha(src, t.shas[2], root()));
  assert.deepEqual(reads(answer), day(t, 3));
  assert.ok(existsSync(join(answer, ".git", "shallow")) && bytes(answer) < LETTERS / 10, "made small, not copied whole after a refusal");
  assert.ok(asked > 0 && asked <= 2, `${asked} calls`);
});

test("THE SOURCE IS PRUNED: a commit it no longer has is refused, no other commit is read in its place, and nothing half-made is left", () => {
  const t = town(), src = shallowOf(t), r = root();
  assert.throws(() => townAtSha(src, t.shas[0], r));
  assert.throws(() => townAtSha(src, "a".repeat(40), r));
  assert.deepEqual(readdirSync(join(r, "lease-v1")).filter((f) => !f.startsWith(".")), []);
});

test("THE SOURCE IS GONE: a copy made from the shallow clone stands alone; every read a settlement makes of it still answers", async () => {
  const t = town(), src = shallowOf(t), r = root();
  townAtSha(src, t.shas[2], r);
  renameSync(src, `${src}-away`);
  await withTownAtSha(src, t.shas[2], (dir) => {
    assert.deepEqual(reads(dir), day(t, 3));
    assert.equal(git(dir, "cat-file", "blob", `${t.shas[2]}:tools/engine.mjs`), "export const v = 3;");
    assert.equal(ancestor(dir, t.shas[2], t.shas[1]), 128);
  }, r);
});

test("FROM A FULL CLONE it borrows, as before, and knows the town's history; if that clone loses it, the files stay the commit's own and git never says yes", () => {
  const t = town(), full = join(box, `full-${n += 1}`), r = root();
  execFileSync("git", ["clone", "-q", url(t.dir), full]);
  const dir = townAtSha(full, t.shas[1], r);
  assert.ok(existsSync(join(dir, ".git", "objects", "info", "alternates")), "borrowed");
  assert.ok(bytes(dir) < LETTERS / 10);
  assert.equal(ancestor(dir, t.shas[1], t.shas[2]), 0, "a past settlement's replay runs its own engine only because of this answer");
  renameSync(join(full, ".git", "objects"), join(full, ".git", "objects-away")); mkdirSync(join(full, ".git", "objects"));
  assert.deepEqual(reads(townAtSha(full, t.shas[1], r)), day(t, 2), "what was read is what was asked for");
  assert.equal(ancestor(dir, t.shas[1], t.shas[2]), 128, "it can't tell, which is never yes");
  assert.throws(() => townAtSha(full, t.shas[2], r), "and a new copy is refused");
});

test("WHERE THE SMALL COPY CAN'T BE MADE, the settlement still gets its town, the old way, and the log says why it is big", () => {
  const t = town(), src = shallowOf(t), said = [], error = console.error;
  console.error = (...a) => said.push(a.join(" "));
  let dir;
  try { dir = townAtSha(src, t.shas[2], root(), { small: () => { throw new Error("filtering not recognized by server"); } }); } finally { console.error = error; }
  assert.deepEqual(reads(dir), day(t, 3));
  assert.match(said.join("\n"), /shallow.*copied whole.*filtering not recognized/s);
});
