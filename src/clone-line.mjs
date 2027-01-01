// clone-line.mjs — which branch of GitHub's a clone here calls `main`.
//
// The World's repository may keep what is live on a line of its own, apart from the `main` its work is merged into. Every
// program here goes on saying `main` and `origin/main`; the CLONE says what that is on GitHub, in two settings of git's own
// (deploy/world-line.sh writes them):
//
//   remote.origin.fetch   +refs/heads/<line>:refs/remotes/origin/main, first
//   remote.origin.push    refs/heads/main:refs/heads/<line>
//
// So a plain `git push`, `git push origin main` and `git fetch origin` need nothing. Only a command that spells out GitHub's
// own name has to ask here first. A clone without the settings follows `main`, as every clone did before.
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const LINE = /^refs\/heads\/main:refs\/heads\/([a-z][a-z0-9-]*)$/;

/** One of the clone's own settings. ITS OWN .git, NAMED, never `git -C`: with a damaged .git that one climbs up and answers from the
 *  repository the folder lies in, which has no such setting, and so says `main`. */
const setting = (clone, name) => execFileSync("git", ["--git-dir", join(String(clone), ".git"), "config", "--get-all", name], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Throws unless this folder is a clone that can be read, with an origin. Until then no answer about it means anything. */
export function mustBeAClone(clone) {
  try { setting(clone, "remote.origin.url"); }
  catch (e) { throw new Error(`${clone} can't be read as a clone: ${String(e.stderr ?? "").trim().slice(0, 200) || "it names no origin"}`); }
}

/** The line a clone follows: "main" unless its own setting names another. What can't be read throws: never a guess. */
export function lineOf(clone) {
  mustBeAClone(clone);
  let set;
  try { set = setting(clone, "remote.origin.push"); }
  catch (e) { if (e.status === 1) return "main"; throw e; } // 1: there is no such setting
  const m = LINE.exec(set);
  if (!m) throw new Error(`${clone} has a remote.origin.push this doesn't know: ${set.slice(0, 120)}`);
  return m[1];
}

/** `git fetch`'s arguments for bringing `origin/main` up to date. Asked every time: a running process must hear of a change. */
export function fetchMainArgs(clone) {
  const line = lineOf(clone);
  return line === "main" ? ["fetch", "-q", "origin", "main"] : ["fetch", "-q", "origin", `+refs/heads/${line}:refs/remotes/origin/main`];
}
