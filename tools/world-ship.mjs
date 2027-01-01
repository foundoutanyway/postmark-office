#!/usr/bin/env node
// world-ship.mjs — puts what is merged in the World's `main` on the line that is live.
//
//   node tools/world-ship.mjs --world <clone>                              what would ship, and whether it may
//   node tools/world-ship.mjs --world <clone> --go                         ship everything on main
//   node tools/world-ship.mjs --world <clone> --to <commit of main> --go   ship up to there
//   node tools/world-ship.mjs --world <clone> --merge <pr> --reviewed <sha> --go    merge it and ship it, in one command
//     --all                also what others merged and nobody shipped yet; without it, that stops a --merge before it merges
//     --read <sha>         a commit that no pull request accounts for, which you have read and ship too (again for each)
//     --in-hours "<why>"   also near a settlement
//     --gh "<command>"     how to call GitHub's command line (default: gh)
//     --line <branch>      the line that is live (default: live)
//
// A SHIP IS ONE MOVE FORWARD of one branch, to a commit that is already on main. Nothing is merged here, so what goes live is
// exactly what was tested. GitHub refuses the move unless it is forward, so a settlement that printed meanwhile can't be lost.
//
// EVERY STEP OF MAIN THAT WOULD GO LIVE IS ACCOUNTED FOR (waitingOn): GitHub names the merged pull request it came with, whatever
// its subject says, or it is what the bring-back makes, made again here and compared. Anything else stops the ship and is shown.
//
// IT ASKS FIRST: is everything that is live already in main (deploy/world-bring-back.mjs sees to that); is the commit on main;
// did its checks pass; does the office that is live run this World code (tools/world-pins.mjs --covers); is no settlement near.
// Not known is never yes. WHAT WAITS AND THE HOUR ARE ASKED AGAIN RIGHT BEFORE THE MOVE: a merge can take many minutes, and
// whatever came in meanwhile was never agreed to. What is merged by then stays merged, and it says plainly that it isn't live.
//
// `--merge` runs the house's merge tool (MERGE_ONE, a path) with its own refusals, then ships that merge. So a resident's pull
// request waits no longer than it did when a merge alone was enough.
// Exit 0: shipped, or it could be. 1: refused, and says why. 2: it couldn't tell.
import { execFileSync, spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mergeByPath } from "../deploy/world-bring-back.mjs";
import { mustBeAClone } from "../src/clone-line.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = "postmark-town/postmark-world";
const FULL = /^[0-9a-f]{40}$/;

export class Refused extends Error {}

const git = (world, args) => execFileSync("git", ["-C", world, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
const inside = (world, a, b) => { const r = spawnSync("git", ["-C", world, "merge-base", "--is-ancestor", a, b], { stdio: "ignore" }); if (r.status > 1 || r.status == null) throw new Error(`git can't say whether ${a} is in ${b}`); return r.status === 0; };

/**
 * The steps of main from `live` to `to`, oldest first, each with what accounts for it: { sha, pr }, { sha, back: true }, or
 * { sha, words } for a step nothing accounts for. A step is a commit of main's own first-parent line: what a pull request brought
 * stands behind its one step. `live` is inside `to`.
 */
export async function waitingOn({ world, api, live, to }) {
  const steps = git(world, ["rev-list", "--first-parent", "--reverse", "--parents", `${live}..${to}`]).split("\n").filter(Boolean).map((l) => l.split(" "));
  const out = [];
  for (const [sha, ...parents] of steps) {
    const pulls = await api("GET", `repos/${REPO}/commits/${sha}/pulls?per_page=100`);
    const pr = pulls.find((p) => p.merged_at && p.base?.ref === "main" && p.base?.repo?.full_name === REPO)?.number;
    if (pr) { out.push({ sha, pr }); continue; }
    // what came back from the line: the same join, made again from the same two commits, has the same tree
    if (parents.length === 2 && inside(world, parents[1], live)) {
      let same = false;
      try { same = mergeByPath(world, parents[0], parents[1]).tree === git(world, ["rev-parse", `${sha}^{tree}`]); } catch { /* it can't be made again: shown, like any other */ }
      if (same) { out.push({ sha, back: true }); continue; }
    }
    out.push({ sha, words: git(world, ["log", "-1", "--format=%h \"%s\" by %an", sha]) });
  }
  return out;
}

/** Is a settlement near? It starts at 06:00 and 18:00 UTC and prints within half an hour. Pure. */
export function nearSettlement(now) {
  const h = now.getUTCHours(), m = now.getUTCMinutes();
  return h === 5 || h === 17 || ((h === 6 || h === 18) && m < 30);
}

/**
 * Asks everything, then moves the line. `api(method, path, body?)` answers GitHub and throws with `status`; `covers(sha)` and
 * `merge(pr, reviewed)` throw Refused with their own words; `clock()` is the time. Answers { shipped, from, to, prs }.
 */
export async function ship({ world, api, covers, merge = null, pr = null, reviewed = null, to = null, line = "live", all = false, read = [], inHours = null, go = false, clock = () => new Date(), say = () => {} }) {
  const at = async (branch) => (await api("GET", `repos/${REPO}/git/ref/heads/${branch}`)).object.sha;
  const names = (prs) => prs.map((n) => `#${n}`).join(", ");
  const hour = () => { if (nearSettlement(clock()) && !inHours) throw new Refused("a settlement is near (06:00 and 18:00 UTC). Give it its half hour, or say --in-hours \"<why>\""); };
  /** Where the line and main stand now, and every step between the line and `goal` (main, when it is null). */
  const look = async (goal) => {
    const live = await at(line), main = await at("main"), end = goal ?? main;
    git(world, ["fetch", "-q", "--refmap=", "origin", live, main]);
    if (!inside(world, live, main)) throw new Refused(`main doesn't hold everything that is live (${live.slice(0, 8)}). That has to come back into main first: deploy/world-bring-back.mjs, or its alarm, says what is in the way`);
    if (spawnSync("git", ["-C", world, "cat-file", "-e", `${end}^{commit}`], { stdio: "ignore" }).status !== 0 || !git(world, ["rev-list", "--first-parent", main]).split("\n").includes(end)) throw new Refused(`${end.slice(0, 8)} isn't one of main's own steps`);
    if (inside(world, end, live)) return { live, end, steps: [], prs: [] };
    if (!inside(world, live, end)) throw new Refused(`${end.slice(0, 8)} doesn't hold everything that is live`);
    const steps = await waitingOn({ world, api, live, to: end });
    const odd = steps.filter((s) => s.words && !read.some((r) => r === s.sha));
    if (odd.length) throw new Refused(`no pull request accounts for ${odd.map((s) => s.words).join("; ")}. Read ${odd.length > 1 ? "them" : "it"}; to ship ${odd.length > 1 ? "them" : "it"} too, say ${odd.map((s) => `--read ${s.sha}`).join(" ")}`);
    return { live, end, steps, prs: [...new Set(steps.map((s) => s.pr).filter(Boolean))] };
  };
  if (line === "main") throw new Refused("main isn't a line to ship to");
  mustBeAClone(world);
  hour();
  const first = await look(merge ? null : to);
  say(first.prs.length ? `merged and not live yet: ${names(first.prs)}` : "no pull request waits on main");

  if (merge) {
    if (first.prs.length && !all) throw new Refused(`shipping this would also ship ${names(first.prs)}. If they may go live too, say --all. Nothing was merged`);
    // a no after the merge would stand in the way of every later ship, so it is asked before: of GitHub's own trial merge, else of the head
    const p = await api("GET", `repos/${REPO}/pulls/${pr}`);
    if (p.merged) throw new Refused(`#${pr} is merged already. Ship it with --to ${p.merge_commit_sha}`);
    if (p.base.ref !== "main") throw new Refused(`#${pr} goes into ${p.base.ref}, not into main, so merging it ships nothing. Nothing was merged`);
    const trial = p.mergeable === true && FULL.test(p.merge_commit_sha ?? "") ? p.merge_commit_sha : p.head.sha;
    await covers(trial);
    if (!go) { say(`would merge #${pr} and ship it`); return { shipped: false, from: first.live, to: null, prs: [...first.prs, pr] }; }
    await merge(pr, reviewed);
    try {
      const m = await api("GET", `repos/${REPO}/pulls/${pr}`);
      if (!m.merged || !FULL.test(m.merge_commit_sha ?? "")) throw new Refused("GitHub doesn't read it as merged");
      return await move(m.merge_commit_sha, [...first.prs, pr]);
    } catch (e) {
      const words = `#${pr} WENT THROUGH THE MERGE TOOL AND IS NOT LIVE: ${e.message}. Once that is settled: node tools/world-ship.mjs --world <clone> --go`;
      throw e instanceof Refused ? new Refused(words) : new Error(words);
    }
  }
  if (!first.steps.length) { say("it is live already"); return { shipped: false, from: first.live, to: first.end, prs: [] }; }
  return move(first.end, first.prs);

  /** Everything once more for this commit, then the one move. `agreed` is what may go live. */
  async function move(goal, agreed) {
    if (!merge) { // a --merge has just passed the merge tool, which asked for every check of the pull request
      const { check_runs: runs } = await api("GET", `repos/${REPO}/commits/${goal}/check-runs?check_name=suite&per_page=100`);
      const suite = runs.sort((a, b) => b.id - a.id)[0];
      if (suite?.conclusion !== "success") throw new Refused(`the suite at ${goal.slice(0, 8)} is ${suite ? suite.conclusion ?? suite.status : "not there"}, not a success`);
    }
    git(world, ["fetch", "-q", "--refmap=", "origin", goal]);
    await covers(goal);
    const now = await look(goal), more = now.prs.filter((n) => !agreed.includes(n));
    if (more.length) throw new Refused(`${names(more)} came in meanwhile and would go live with it, and nobody was asked`);
    hour();
    if (!go) { say(`would ship ${goal.slice(0, 8)}: ${names(now.prs) || "no pull request"}`); return { shipped: false, from: now.live, to: goal, prs: now.prs }; }
    await api("PATCH", `repos/${REPO}/git/refs/heads/${line}`, { sha: goal, force: false });
    const stands = await at(line);
    if (stands !== goal) { git(world, ["fetch", "-q", "--refmap=", "origin", stands]); if (!inside(world, goal, stands)) throw new Error(`the line reads ${stands.slice(0, 8)} after the move, not ${goal.slice(0, 8)}`); }
    say(`shipped ${goal.slice(0, 8)}: ${names(now.prs) || "no pull request"}. It is live from the next settlement on.`);
    return { shipped: true, from: now.live, to: goal, prs: now.prs };
  }
}

const argOf = (n) => { const i = process.argv.indexOf(n); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : null; };
const every = (n) => process.argv.flatMap((a, i) => (a === n ? [process.argv[i + 1] ?? ""] : []));
async function run() {
  const world = argOf("--world"), pr = argOf("--merge"), reviewed = argOf("--reviewed"), flag = (n) => process.argv.includes(n);
  if (!world || (pr && (!/^\d+$/.test(pr) || !reviewed)) || (flag("--merge") && !pr)) { console.error("usage: node tools/world-ship.mjs --world <clone> [--to <commit> | --merge <pr> --reviewed <sha>] [--all] [--read <sha>] [--go]   (the header says the rest)"); return 2; }
  const gh = (argOf("--gh") ?? "gh").split(" ").filter(Boolean);
  const api = async (method, path, body) => {
    try { return JSON.parse(execFileSync(gh[0], [...gh.slice(1), "api", "-X", method, path, ...(body ? ["-f", `sha=${body.sha}`, "-F", `force=${body.force}`] : [])], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 })); }
    catch (e) { const said = String(e.stderr ?? e.message).trim().split("\n").at(-1); throw Object.assign(new Error(`GitHub ${path.split("?")[0]}: ${said}`), { status: Number(/HTTP (\d+)/.exec(said)?.[1]) || null }); }
  };
  const covers = async (sha) => {
    git(world, ["fetch", "-q", "--refmap=", "origin", sha]);
    const r = spawnSync(process.execPath, [join(HERE, "world-pins.mjs"), "--covers", sha, "--world", world], { encoding: "utf8" });
    if (r.status !== 0) throw new Refused(`the office that is live doesn't run this World code, or couldn't be asked: ${(r.stdout + r.stderr).trim().slice(0, 300)}`);
  };
  const merge = !pr ? null : async (n, sha) => {
    const tool = process.env.MERGE_ONE;
    if (!tool) throw new Refused("MERGE_ONE doesn't name the merge tool; nothing was merged");
    if (spawnSync("bash", [tool, REPO, String(n), "--reviewed", sha], { stdio: ["ignore", 1, 2] }).status !== 0) throw new Refused(`the merge tool didn't merge #${n} (its words are above); nothing was shipped`);
  };
  try {
    await ship({ world, api, covers, merge, pr: pr && Number(pr), reviewed, to: argOf("--to"), line: argOf("--line") ?? "live", all: flag("--all"), read: every("--read"), inHours: argOf("--in-hours"), go: flag("--go"), say: (s) => console.log(`world-ship: ${s}`) });
    return 0;
  } catch (e) { console.error(`world-ship: ${e instanceof Refused ? "refused" : "couldn't tell"}: ${e.message}`); return e instanceof Refused ? 1 : 2; }
}

// The realpath compare: a URL compare is false through a Windows junction (test/cli-guard.test.mjs).
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) process.exitCode = await run();
