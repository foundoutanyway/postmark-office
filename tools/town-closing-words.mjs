#!/usr/bin/env node
// town-closing-words.mjs — A PULL REQUEST NAMES A TOWN BUG WITH `Refs`, NEVER A CLOSING WORD (POS-1412).
//
// The law: Darko, 2026-12-12, POS-1412/a, "Yes, as a hotfix", to the call:
// "Build the shape above as a hotfix: the live line on each town bug issue at
// release, plus the PR check that refuses a closing word aimed at a town issue?"
// The shape (Jetto's design read on POS-1412, 2026-12-06): "a PR names a town
// bug with `Refs`, never a closing word. The check is one step in each code
// repo's PR checks (office, site, world): a closing keyword aimed at a
// `postmark-town/postmark` issue fails the check, naming the word to use."
//
// Why: GitHub closes an issue named by a closing keyword the moment the PR (or
// the commit) carrying it lands on the default branch, which is before its fix
// is live. Town 4442 closed two seconds after Office #1316 merged into main,
// eleven hours before that fix was live, with its post at briefed. Now the
// release machinery says on the town issue when the fix goes live
// (postmark-office deploy/live-line.mjs), and whoever records "shipped" closes
// it: the issue follows the post, never the merge.
//
// WHAT IT READS.
//   · the PR's title (a merge commit carries it to main, in its message) and
//     its body (GitHub acts on a body's keywords when the PR merges into the
//     default branch); both are judged for every PR, the weekly ship's included;
//   · the message of every commit the PR would bring that the default branch
//     does not already hold (`git log <base>..<head> --not <main>`). A commit
//     already on main has already acted, or never will, so a take-main PR is
//     not refused for main's history. The weekly ship (a `train/*` head into
//     main) is judged on its body only: its commits were each judged on their
//     own PR into the train, and a train's history cannot be rewritten.
// WHAT IT REFUSES. A closing keyword, in any case and any tense (close, closes,
//   closed, fix, fixes, fixed, resolve, resolves, resolved: GitHub's full
//   list), with an optional colon, aimed at the town's issues by the short form
//   (`postmark-town/postmark#N`, or the old `keeminlee/postmark#N`, which
//   redirects to it) or the issue's URL.
// WHAT IT LEAVES ALONE. `Refs postmark-town/postmark#N`; an issue in this
//   repository (`Fixes #12`, or this repo's full name); a Linear id
//   (`closes POS-1412`); any other repository's issue.
//
// It reads and never writes. The same file sits in postmark-office,
// postmark-site and postmark-world, byte for byte; a change to it is made in all three.
//
//   node tools/town-closing-words.mjs --base-sha <sha> --head-sha <sha> --base <ref> --head <ref> [--main-ref origin/main]
//     The PR title and body come from the environment, PR_TITLE and PR_BODY, as
//     the workflow passes them (an env value is never run as shell, whatever it says).
// Exit 0 = nothing aimed at a town issue · 1 = refused, naming each place and the
// word to use · 2 = cannot run (usage, or git could not answer). Every non-zero
// exit fails the step: a check that cannot read is never a pass.

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

/** GitHub's closing keywords, every tense ("Linking a pull request to an issue"). */
export const CLOSING_WORDS = ["close", "closes", "closed", "fix", "fixes", "fixed", "resolve", "resolves", "resolved"];

const TOWN_AIM = new RegExp(
  String.raw`(?<![\w/-])(${CLOSING_WORDS.join("|")})\b:?\s*`
  + String.raw`((?:postmark-town|keeminlee)\/postmark#(\d+)|https?:\/\/github\.com\/(?:postmark-town|keeminlee)\/postmark\/issues\/(\d+))(?![\w-])`,
  "gi",
);

/** Every closing word aimed at a town issue in a text: [{ word, issue, said }]. */
export function townClosings(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(TOWN_AIM)) {
    out.push({ word: m[1], issue: Number(m[3] ?? m[4]), said: m[0].trim() });
  }
  return out;
}

const strip = (ref) => String(ref ?? "").replace(/^refs\/heads\//, "");
/** The weekly ship: a train/* head into main. */
export const isShip = (head, base) => /^train\/./.test(strip(head)) && strip(base) === "main";

/**
 * The verdict over a PR's body and its commits ([{ sha, message }]).
 * Returns { ok, found: [{ where, word, issue, said }] }.
 */
export function judge({ title = "", body = "", commits = [], head = "", base = "" }) {
  const found = [
    ...townClosings(title).map((f) => ({ where: "the PR title", ...f })),
    ...townClosings(body).map((f) => ({ where: "the PR body", ...f })),
  ];
  if (!isShip(head, base)) {
    for (const c of commits) {
      for (const f of townClosings(c.message)) found.push({ where: `commit ${String(c.sha).slice(0, 10)}`, ...f });
    }
  }
  return { ok: found.length === 0, found };
}

/** The refusal's words: each place, then the word to use instead. */
export function refusal(found) {
  const lines = ["REFUSED: a closing word is aimed at a town issue (POS-1412)."];
  for (const f of found) lines.push(`  ${f.where}: "${f.said}"`);
  const issues = [...new Set(found.map((f) => f.issue))].sort((a, b) => a - b);
  lines.push(
    "",
    "Use Refs, not a closing word, to name a town bug:",
    ...issues.map((n) => `  Refs postmark-town/postmark#${n}`),
    "",
    "A closing word closes the town issue the moment this lands on main, which is before its fix is live",
    "(town 4442 closed two seconds after Office #1316 merged, eleven hours before that fix was live).",
    "With Refs, the release machinery says on the issue when the fix goes live, and whoever records",
    "shipped closes it. An issue in this repository (Fixes #12) and a Linear id (closes POS-1412) are fine.",
    "In the PR title or body: edit it, and this check runs again. In a commit message: reword the commit and push",
    "the branch again, or open the PR from a fresh branch.",
  );
  return lines.join("\n");
}

/** The commits the PR would bring that main does not hold, newest first. */
export function commitsToJudge({ baseSha, headSha, mainRef = "origin/main", cwd = process.cwd() }) {
  const out = execFileSync("git", ["log", "--format=%H%x1f%B%x1e", `${baseSha}..${headSha}`, "--not", mainRef], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out.split("\x1e").map((r) => r.replace(/^\s+/, "")).filter(Boolean).map((r) => {
    const [sha, message = ""] = r.split("\x1f");
    return { sha, message };
  });
}

function argOf(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : null;
}

export function run() {
  const baseSha = argOf("base-sha"), headSha = argOf("head-sha"), head = argOf("head"), base = argOf("base");
  if (!baseSha || !headSha || head == null || base == null) {
    console.error("usage: node tools/town-closing-words.mjs --base-sha <sha> --head-sha <sha> --base <ref> --head <ref> [--main-ref origin/main]   (the PR title in PR_TITLE, its body in PR_BODY)");
    return 2;
  }
  const ship = isShip(head, base);
  let commits = [];
  if (!ship) {
    try { commits = commitsToJudge({ baseSha, headSha, mainRef: argOf("main-ref") ?? "origin/main" }); }
    catch (err) { console.error(`town-closing-words: git could not list the PR's commits (${String(err.message).split("\n")[0]}); a check that cannot read is never a pass`); return 2; }
  }
  const v = judge({ title: process.env.PR_TITLE ?? "", body: process.env.PR_BODY ?? "", commits, head, base });
  if (!v.ok) { console.error(refusal(v.found)); return 1; }
  console.log(`town-closing-words: no closing word aimed at a town issue in the PR title, the body${ship ? " (the weekly ship: its commits were judged on their own PRs)" : ` or its ${commits.length} commit(s) not yet on main`}`);
  return 0;
}

// ── entry guard ──────────────────────────────────────────────────────────────
// The realpath compare: a URL compare is false when the entry path reaches this
// file through a Windows junction, and the tool would exit 0 having done nothing.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) process.exitCode = run();
