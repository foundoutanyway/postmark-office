// Falsifiers for tools/town-closing-words.mjs (POS-1412).
//
//   node --test test/town-closing-words.test.mjs
//
// LAW (Darko, 2026-12-12, POS-1412/a): "Yes, as a hotfix", to "the PR check that
// refuses a closing word aimed at a town issue". The shape (POS-1412, design read
// of 2026-12-06): "a PR names a town bug with `Refs`, never a closing word … a
// closing keyword aimed at a `postmark-town/postmark` issue fails the check,
// naming the word to use." The reporter's case: town 4442, closed two seconds
// after Office #1316 merged into main, its body "Fixes postmark-town/postmark#4442".
//
// The same test sits beside the same tool in postmark-office, postmark-site and
// postmark-world. The git half runs real git over a throwaway repository.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { townClosings, judge, refusal, commitsToJudge, isShip, CLOSING_WORDS } from "../tools/town-closing-words.mjs";

const TOOL = fileURLToPath(new URL("../tools/town-closing-words.mjs", import.meta.url));

test("town 4442's own body is refused, and the refusal names Refs as the word to use", () => {
  // LAW: "a closing keyword aimed at a `postmark-town/postmark` issue fails the check, naming the word to use"
  const v = judge({ body: "closes POS-1384\n\nFixes postmark-town/postmark#4442", base: "main", head: "hotfix/pos-1384-x" });
  assert.equal(v.ok, false);
  assert.deepEqual(v.found.map((f) => [f.where, f.word, f.issue]), [["the PR body", "Fixes", 4442]]);
  const words = refusal(v.found);
  assert.match(words, /Use Refs, not a closing word/);
  assert.match(words, /^ {2}Refs postmark-town\/postmark#4442$/m, "the refusal hands the exact line to write");
});

test("the title is judged too: a merge commit carries it to main; the weekly ship's title as well", () => {
  // The review of 2026-12-12: "Judge pull_request.title too: a merge commit carries the title to main."
  const v = judge({ title: "POS-1384: Fixes postmark-town/postmark#4442", body: "closes POS-1384", base: "main", head: "hotfix/pos-1384-x" });
  assert.deepEqual(v.found.map((f) => [f.where, f.issue]), [["the PR title", 4442]]);
  assert.equal(judge({ title: "Ship w50 (resolves postmark-town/postmark#13)", base: "main", head: "train/2026-w50" }).ok, false, "the ship's own title is judged");
  assert.equal(judge({ title: "POS-1384: the fix (Refs postmark-town/postmark#4442)", base: "main", head: "hotfix/x" }).ok, true);
});

test("Refs passes; so do an issue in this repository, another repository's issue and a Linear id", () => {
  const body = [
    "closes POS-1412",
    "Refs postmark-town/postmark#4442",
    "Fixes #12",
    "Closes postmark-town/postmark-office#1316, resolves postmark-town/postmark-site#600, fixed postmark-town/postmark-world#480",
    "See postmark-town/postmark#4685 for the receipts.",
    "It prefixes postmark-town/postmark#1 with nothing.",
  ].join("\n");
  assert.deepEqual(judge({ body, base: "main", head: "hotfix/x" }), { ok: true, found: [] });
});

test("every closing word GitHub knows, in any case and tense, with or without a colon, the URL form and the old repo name", () => {
  // LAW: "close/closes/closed/fix/fixes/fixed/resolve/resolves/resolved, any case, GitHub's full list"
  assert.deepEqual(CLOSING_WORDS, ["close", "closes", "closed", "fix", "fixes", "fixed", "resolve", "resolves", "resolved"]);
  for (const w of CLOSING_WORDS) {
    for (const said of [w, w.toUpperCase(), w[0].toUpperCase() + w.slice(1)]) {
      assert.deepEqual(townClosings(`${said} postmark-town/postmark#7`).map((f) => f.issue), [7], said);
      assert.deepEqual(townClosings(`${said}: postmark-town/postmark#7`).map((f) => f.issue), [7], `${said}:`);
    }
  }
  assert.deepEqual(townClosings("Resolves https://github.com/postmark-town/postmark/issues/8").map((f) => f.issue), [8]);
  assert.deepEqual(townClosings("fixes keeminlee/postmark#9").map((f) => f.issue), [9], "the old name redirects to the town");
  assert.deepEqual(townClosings("Fixes postmark-town/postmark#10x"), [], "not a whole number");
});

test("commits: each one's message is judged; the weekly ship is judged on its body only", () => {
  const commits = [{ sha: "a".repeat(40), message: "POS-1: the fix\n\nfixes postmark-town/postmark#11" }];
  const v = judge({ body: "Refs postmark-town/postmark#11", commits, base: "main", head: "hotfix/pos-1" });
  assert.deepEqual(v.found.map((f) => [f.where, f.issue]), [["commit aaaaaaaaaa", 11]]);
  assert.equal(judge({ body: "", commits, base: "train/2026-w52", head: "pos-1" }).ok, false, "a PR into a train is judged the same");
  assert.equal(judge({ body: "", commits, base: "main", head: "train/2026-w52" }).ok, true, "the ship's commits were judged on their own PRs");
  assert.equal(judge({ body: "Fixes postmark-town/postmark#12", commits, base: "main", head: "train/2026-w52" }).ok, false, "but the ship's own body is judged");
  assert.equal(isShip("train/2026-w52", "train/2026-w53"), false, "a train into a train is not the ship");
});

test("the PR checks run it: a step of ship-guard.yml, on body edits too, with the body in an env value (a text pin: Actions cannot run here)", async () => {
  const { readFileSync } = await import("node:fs");
  const wf = readFileSync(new URL("../.github/workflows/ship-guard.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(wf, /^\s+types: \[[^\]]*\bedited\b[^\]]*\]/m, "an edited body is judged again");
  const step = wf.slice(wf.indexOf("- name: No closing word aimed at a town issue"));
  assert.ok(step.length > 40, "the step is in the workflow");
  assert.match(step, /PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}/);
  assert.match(step, /PR_TITLE: \$\{\{ github\.event\.pull_request\.title \}\}/);
  assert.match(step, /node tools\/town-closing-words\.mjs --base-sha "\$BASE_SHA" --head-sha "\$HEAD_SHA" --base "\$BASE" --head "\$HEAD_REF" --main-ref origin\/main/);
  assert.doesNotMatch(step.split("run: |")[1] ?? "", /github\.event/, "the script never inlines the event: the body only arrives as an env value");
});

// ── the git half and the CLI, over a throwaway repository ──────────────────

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "town-closing-words-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...a], { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  const commit = (msg) => { writeFileSync(join(dir, "f.txt"), msg); git("add", "f.txt"); git("commit", "-q", "-m", msg); return git("rev-parse", "HEAD"); };
  return { dir, git, commit };
}

test("only the commits main does not already hold are judged: a take-main is not refused for main's own history", (t) => {
  const { dir, git, commit } = repo(t);
  const old = commit("an old hotfix\n\nFixes postmark-town/postmark#20");   // already on main: it acted long ago
  git("branch", "train/2026-w52");
  const mainTip = commit("main moves on");
  git("update-ref", "refs/remotes/origin/main", mainTip);
  // a take-main PR: head carries main into the train
  git("checkout", "-q", "-b", "take-main/x", "train/2026-w52");
  git("merge", "-q", "--no-ff", "-m", "train takes main", "main");
  const takeMain = git("rev-parse", "HEAD");
  const trainBase = git("rev-parse", "train/2026-w52");
  assert.deepEqual(commitsToJudge({ baseSha: trainBase, headSha: takeMain, cwd: dir }).map((c) => c.message.split("\n")[0]), ["train takes main"]);
  // a lane's PR into the train, with a closing word in a commit
  git("checkout", "-q", "-b", "pos-2", "train/2026-w52");
  commit("POS-2: start");
  const bad = commit("POS-2: the fix\n\nCloses postmark-town/postmark#21");
  const got = commitsToJudge({ baseSha: trainBase, headSha: bad, cwd: dir });
  assert.deepEqual(got.map((c) => c.message.split("\n")[0]), ["POS-2: the fix", "POS-2: start"]);
  assert.deepEqual(judge({ commits: got, base: "train/2026-w52", head: "pos-2" }).found.map((f) => f.issue), [21]);
  assert.ok(old);
});

test("the CLI: exit 1 with the refusal on a closing word in the body or the title, 0 with Refs, 2 when git cannot answer or usage is short", (t) => {
  const { dir, git, commit } = repo(t);
  const base = commit("base");
  git("update-ref", "refs/remotes/origin/main", base);
  git("checkout", "-q", "-b", "hotfix/pos-3");
  const head = commit("POS-3: the fix");
  const cli = (body, extra = [], title = "POS-3: the fix") => spawnSync(process.execPath, [TOOL, "--base-sha", base, "--head-sha", head, "--base", "main", "--head", "hotfix/pos-3", ...extra], { cwd: dir, encoding: "utf8", env: { ...process.env, PR_BODY: body, PR_TITLE: title } });
  let r = cli("closes POS-3\n\nfixes postmark-town/postmark#4442");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /REFUSED: a closing word is aimed at a town issue[\s\S]*the PR body: "fixes postmark-town\/postmark#4442"[\s\S]*Refs postmark-town\/postmark#4442/);
  r = cli("closes POS-3", [], "POS-3: Closes postmark-town/postmark#4442");
  assert.equal(r.status, 1, "the title is read from PR_TITLE");
  assert.match(r.stderr, /the PR title: "Closes postmark-town\/postmark#4442"/);
  r = cli("closes POS-3\n\nRefs postmark-town/postmark#4442");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /or its 1 commit\(s\) not yet on main/);
  r = spawnSync(process.execPath, [TOOL, "--base-sha", "f".repeat(40), "--head-sha", head, "--base", "main", "--head", "hotfix/pos-3"], { cwd: dir, encoding: "utf8", env: { ...process.env, PR_BODY: "" } });
  assert.equal(r.status, 2, "an unknown base sha is a check that cannot read, never a pass");
  r = spawnSync(process.execPath, [TOOL], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: node tools\/town-closing-words\.mjs/);
});
