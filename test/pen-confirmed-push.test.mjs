// pen-confirmed-push.test.mjs — WHEN THE FETCH AFTER A PUSH FAILS, THE PEN ANSWERS FROM THE PUSH'S OWN RECEIPT (POS-2046).
//
//   node --test test/pen-confirmed-push.test.mjs
//
// LAW (POS-2046, what's left 3): "The words after a timed-out push are true." git moves origin/main itself when the remote reports
// that it took the ref, so the pen can know a commit landed even when the fetch that would show it never answers.
//
// THE QUESTION THIS FILE ANSWERS: can origin/main ever hold this commit when the remote does not? Each case below pushes at a real bare
// repository whose fetches fail from the push on, and compares three facts: what the remote's main holds, what origin/main says, and
// what the pen answered. The one case where the note outlives the fact is named as itself (the last test).

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { loseAnswers } from "./helpers/lost-answer.mjs";
import { NOT_LANDED, UNCONFIRMED, penCommit } from "../src/write.mjs";

const litter = [];
const was = process.env.TOWN_PUSH;
process.env.TOWN_PUSH = "1";
after(() => {
  if (was === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = was;
  for (const d of litter) { try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } }
});

const fwd = (p) => p.replace(/\\/g, "/");
const sh = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const ident = ["-c", "user.name=t", "-c", "user.email=t@t"];
const holds = (repo, ref, sha) => spawnSync("git", ["-C", repo, "merge-base", "--is-ancestor", sha, ref], { stdio: "ignore" }).status === 0;

/** A clone and its remote. From the first push the hook sees, every fetch fails: `hook` is that hook's own body. */
function stage({ name, hook }) {
  const dir = tempDir("pen-confirmed-"); litter.push(dir);
  const origin = join(dir, "origin.git"), clone = join(dir, "clone"), other = join(dir, "other"), gone = join(dir, "gone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["clone", "-q", origin, clone], { stdio: "ignore" });
  writeFileSync(join(clone, "ledger.md"), "- row one\n");
  sh(clone, "add", "."); sh(clone, ...ident, "commit", "-qm", "seed"); sh(clone, "push", "-q", "-u", "origin", "HEAD:main");
  execFileSync("git", ["clone", "-q", origin, other], { stdio: "ignore" });
  const upload = join(dir, "upload-pack.sh");
  writeFileSync(upload, `#!/bin/sh\n[ -e "${fwd(gone)}" ] && exit 1\nexec git upload-pack "$@"\n`, { mode: 0o755 });
  sh(clone, "config", "remote.origin.uploadpack", `sh '${fwd(upload)}'`);
  if (name) writeFileSync(join(origin, "hooks", name), `#!/bin/sh\n${name === "update" ? "" : "cat >/dev/null\n"}: > "${fwd(gone)}"\n${hook}\n`, { mode: 0o755 });
  return { dir, origin, clone, other, gone, seed: sh(clone, "rev-parse", "HEAD"), stopFetches: () => writeFileSync(gone, "") };
}

/** One pen write; what it answered, the commit it made (kept by a hook, since a refused one is unmade), and the three facts. */
function write(s) {
  const made = join(s.dir, "made");
  writeFileSync(join(s.clone, ".git", "hooks", "post-commit"), `#!/bin/sh\n[ -e "${fwd(made)}" ] || git rev-parse HEAD > "${fwd(made)}"\n`, { mode: 0o755 });
  appendFileSync(join(s.clone, "ledger.md"), "- row two\n");
  let answered = null, thrown = null;
  try { answered = penCommit(s.clone, ["ledger.md"], "row two"); } catch (e) { thrown = e; }
  const commit = readFileSync(made, "utf8").trim();
  assert.ok(existsSync(s.gone), "control: the fetch after the push was one that fails");
  return { answered, thrown, commit, noted: holds(s.clone, "origin/main", commit), held: holds(s.origin, "main", commit) };
}

function knownNotLanded(s, r, what) {
  assert.equal(r.held, false, `control: ${what}: the remote's main does not hold the commit`);
  assert.equal(r.noted, false, `${what}: and origin/main does not say it does`);
  assert.equal(r.answered, null, `${what}: so the pen answers no landing`);
  assert.ok(r.thrown, `${what}: it throws`);
  assert.notEqual(r.thrown.pen, UNCONFIRMED, `${what}: the remote said no, so this is known`);
  assert.equal(sh(s.clone, "status", "--porcelain"), "", `${what}: the clone is clean`);
  assert.ok(!holds(s.clone, "HEAD", r.commit), `${what}: and the commit is unmade`);
}

test("THE PUSH IS CONFIRMED, the fetch after it fails: landed, with the commit the remote holds", () => {
  const s = stage({ name: "post-receive", hook: "exit 0" });
  const r = write(s);
  assert.equal(r.thrown, null, `a confirmed push is a landed write: ${r.thrown?.message}`);
  assert.equal(r.answered, r.commit);
  assert.equal(sh(s.origin, "rev-parse", "main"), r.answered, "the remote's tip is the answer");
  assert.equal(r.noted, true);
});

test("THE PUSH IS REFUSED by the remote, then the fetch fails: not landed", () => {
  const s = stage({ name: "pre-receive", hook: "exit 1" });
  knownNotLanded(s, write(s), "refused by a hook");
});

test("THE PUSH LOSES A RACE (somebody landed first), then the fetch fails: not landed", () => {
  const s = stage({});
  appendFileSync(join(s.other, "other.md"), "mail\n");
  sh(s.other, "add", "."); sh(s.other, ...ident, "commit", "-qm", "mail"); sh(s.other, "push", "-q", "origin", "HEAD:main");
  s.stopFetches();
  knownNotLanded(s, write(s), "fetch first");
});

test("THE PUSH LANDS IN PART (another ref is taken, main is refused), then the fetch fails: not landed", () => {
  const s = stage({ name: "update", hook: `[ "$1" = refs/heads/main ] && exit 1\nexit 0` });
  sh(s.clone, "config", "--add", "remote.origin.push", "HEAD:refs/heads/side");
  sh(s.clone, "config", "--add", "remote.origin.push", "HEAD:refs/heads/main");
  const r = write(s);
  assert.equal(sh(s.origin, "rev-parse", "side"), r.commit, "control: the remote does hold the commit, on the other ref");
  knownNotLanded(s, r, "main refused, side taken");
});

test("THE PUSH LANDS AND ITS ANSWER IS LOST, then the fetch fails: origin/main does not claim it, so neither does the pen", () => {
  const s = stage({});
  loseAnswers(s.clone, s.dir, { then: s.gone });
  const r = write(s);
  assert.equal(r.held, true, "control: the remote's main holds the commit");
  assert.equal(r.noted, false, "origin/main moves only on the remote's own report, and none came");
  assert.equal(r.answered, null, "so the pen does not call it landed");
  assert.equal(r.thrown?.pen, UNCONFIRMED, "and it answers that it does not know, never that nothing was recorded");
});

test("NO PUSH IS ANSWERED, and the fetch says the commit is not there yet: after the last try the pen still does not know, because a slow remote may be taking it", () => {
  const s = stage({});
  const pushes = join(s.dir, "pushes");
  loseAnswers(s.clone, s.dir, { then: pushes, taken: false });
  const before = sh(s.clone, "rev-parse", "HEAD");
  appendFileSync(join(s.clone, "ledger.md"), "- row two\n");
  let thrown = null;
  try { penCommit(s.clone, ["ledger.md"], "row two"); } catch (e) { thrown = e; }
  assert.equal(readFileSync(pushes, "utf8").trim().split("\n").length, 3, "control: three pushes, none of them answered");
  assert.equal(sh(s.clone, "rev-parse", "origin/main"), before, "control: the fetch did answer, and the commit is not there");
  assert.equal(thrown?.pen, UNCONFIRMED, `"nothing was recorded" is said only when the remote itself refused: ${thrown?.message}`);
  assert.equal(sh(s.clone, "status", "--porcelain"), ""); assert.equal(sh(s.clone, "rev-parse", "HEAD"), before, "the commit is unmade here");
});

test("EVERY PUSH IS REFUSED, however the remote words it, and the fetch answers: known not to have landed", () => {
  for (const [what, refuse] of [
    ["a hook's refusal", (s) => writeFileSync(join(s.origin, "hooks", "pre-receive"), "#!/bin/sh\ncat >/dev/null\nexit 1\n", { mode: 0o755 })],
    ["no such repository", (s) => sh(s.clone, "remote", "set-url", "--push", "origin", join(s.dir, "nowhere.git"))],
  ]) {
    const s = stage({}); refuse(s);
    appendFileSync(join(s.clone, "ledger.md"), "- row two\n");
    assert.throws(() => penCommit(s.clone, ["ledger.md"], "row two"), (e) => e.pen === NOT_LANDED, what);
  }
});

test("MAIN WAS FORCED ELSEWHERE BEFORE THE PUSH, then the fetch fails: the push is refused, and it is not landed", () => {
  const s = stage({});
  sh(s.other, "checkout", "-q", "--orphan", "elsewhere"); appendFileSync(join(s.other, "ledger.md"), "- another past\n");
  sh(s.other, "add", "."); sh(s.other, ...ident, "commit", "-qm", "another past"); sh(s.other, "push", "-q", "--force", "origin", "HEAD:main");
  s.stopFetches();
  knownNotLanded(s, write(s), "main forced elsewhere first");
});

// THE ONE CASE WHERE THE NOTE OUTLIVES THE FACT. The remote took the commit and said so; then somebody forced its main back, and the
// fetch that would have shown it failed. The answer was true when the remote gave it. No receipt outlives a forced main: one read a
// moment earlier would say the same.
test("MAIN IS FORCED BACK AFTER THE PUSH WAS CONFIRMED, and the fetch fails: the pen still answers the landing the remote confirmed", () => {
  const s = stage({ name: "post-receive", hook: `git update-ref refs/heads/main "$(git rev-parse refs/heads/main^)"` });
  const r = write(s);
  assert.equal(r.held, false, "control: the remote's main no longer holds it");
  assert.equal(r.noted, true);
  assert.equal(r.answered, r.commit);
});
