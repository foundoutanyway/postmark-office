#!/usr/bin/env node
// owners.mjs — a change to the Office needs a yes from each side whose files it touches.
//
// Some files here are shared, some are the World's, and some are both. tools/owners.txt says which, and who speaks for
// each side. A pull request that touches a side's files waits for that side's yes; a file that is both needs both.
//
// A SIDE HAS SAID YES when one of its people opened the pull request, or approved its last commit after that commit
// arrived. "Changes requested" by one of its people holds the pull request until that person approves or the request is
// withdrawn. Somebody on both sides answers for both.
//
// WHOSE IS A FILE: its line in the list, or its folder's. A renamed file counts under both its names. Then two rules for a file
// that has neither. A test belongs to whoever owns what it tests, by its name (test/crossings-late.test.mjs goes with
// src/crossings.mjs). Everything else is both, the safe name, and the answer names it, so that the list can be kept.
// The list, this tool and its workflow need both sides, so neither can move a file, or weaken the check, alone.
//
// WHERE THE RULE COMES FROM: this tool always runs from main (pull_request_target), and nothing of the pull request is
// ever checked out or run. The list is read from the branch the pull request goes into: a train knows its own new files.
//
// IT WATCHES FIRST. Until OWNERS_BLOCK is 1 it exits 0 whatever it finds, and says "would hold" where it would. The
// merge tool stops at any red check, required or not, so a red one would already block.
//
// The reading is the World's tools/canon-review.mjs (WLD-159, CORE-405), and so are its reasons: GitHub's file list can
// be a moment behind the last commit, or cut short, and it can carry an approval over to a newer commit by itself.
//
//   GH_TOKEN=… REPO=postmark-town/postmark-office PR=<n> HEAD_SHA=<sha> node tools/owners.mjs
//
// Exit 0: every side has said yes, or it only watches. 1: somebody's yes is missing. 2: it could not tell.
// After an approval, run the check again: a review doesn't start it.
//
// WHAT IT CANNOT SEE: whoever can write here can withdraw somebody else's request on GitHub, and then it is withdrawn.
// And a yes by opening covers what others push to the same pull request later.

import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const LIST = "tools/owners.txt";
export const GATE_FILES = new Set([LIST, "tools/owners.mjs", ".github/workflows/owners.yml"]);
const SIDES = ["shared", "world"];
const SAID = { shared: "the shared files", world: "the World's files" };
const lower = (s) => String(s ?? "").toLowerCase();

/** The list: `@shared <login>…` and `@world <login>…` say who speaks for a side, `shared|world|both|both? <path>` whose a
 *  file is (or a folder, with a slash at its end). `both?` is both as well: nobody has read it, or wasn't sure. A line it can't
 *  read, a path named twice or a side nobody speaks for throws: a wrong list is no list. Pure. */
export function parseList(text) {
  const people = {}, files = new Map(), unread = new Set();
  for (const [i, raw] of String(text).split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(@?)(shared|world|both)(\??) +([^\s?].*)$/.exec(line);
    if (!m || (m[1] && m[2] === "both") || (m[3] && (m[1] || m[2] !== "both"))) throw new Error(`${LIST} line ${i + 1} can't be read: ${line.slice(0, 80)}`);
    if (m[1]) { people[m[2]] = [...(people[m[2]] ?? []), ...m[4].split(/\s+/).map(lower)]; continue; }
    if (files.has(m[4])) throw new Error(`${LIST} line ${i + 1} names ${m[4]} a second time`);
    files.set(m[4], m[2]);
    if (m[3]) unread.add(m[4]);
  }
  for (const s of SIDES) if (!people[s]?.length) throw new Error(`${LIST} names nobody for ${s}`);
  return { people, files, unread, tested: testedBy(files) };
}

/** What a test can be named for: each code file's name without its ending, longest first. Two files of one name and
 *  different owners make it both. Pure. */
function testedBy(files) {
  const names = new Map();
  for (const [path, owner] of files) {
    if (path.startsWith("test/")) continue;
    const name = path.split("/").at(-1).replace(/\.[^.]+$/, "");
    names.set(name, names.has(name) && names.get(name) !== owner ? "both" : owner);
  }
  return [...names].sort((a, b) => b[0].length - a[0].length);
}

/** { owner: "shared" | "world" | "both", by: "gate" | "line" | "folder" | "test" | "none" }. "none" is a file nobody has named
 *  yet, and counts as both. Pure. */
export function ownerOf(path, list) {
  if (GATE_FILES.has(path)) return { owner: "both", by: "gate" };
  if (list.files.has(path)) return { owner: list.files.get(path), by: "line" };
  for (let i = path.lastIndexOf("/"); i > 0; i = path.lastIndexOf("/", i - 1)) {
    const owner = list.files.get(path.slice(0, i + 1));
    if (owner) return { owner, by: "folder" };
  }
  const test = /^test\/(?:.*\/)?([^/]+)\.test\.mjs$/.exec(path)?.[1];
  const hit = test && list.tested.find(([name]) => test === name || test.startsWith(`${name}-`));
  return hit ? { owner: hit[1], by: "test" } : { owner: "both", by: "none" };
}

/** Every path a pull request changes, a rename under both its names (GitHub's file objects). Pure. */
export const changedPaths = (fileObjs) => fileObjs.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));

/** One side's answer. A person's newest approval, request or withdrawal is the one that counts; a comment isn't one. Pure. */
function sideSays(people, { author, reviews, headSha, arrivedAt }) {
  const latest = new Map();
  for (const r of [...reviews].sort((a, b) => String(a.submitted_at).localeCompare(String(b.submitted_at)))) {
    const who = lower(r.user?.login);
    if (people.includes(who) && ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state)) latest.set(who, r);
  }
  const asks = [...latest.values()].filter((r) => r.state === "CHANGES_REQUESTED").map((r) => r.user.login);
  if (asks.length) return { yes: false, why: `${asks.join(" and ")} asked for changes` };
  if (people.includes(lower(author))) return { yes: true, why: `${author} opened it` };
  const approvals = [...latest.values()].filter((r) => r.state === "APPROVED");
  const atHead = approvals.filter((r) => r.commit_id === headSha);
  if (atHead.length) {
    const arrived = Date.parse(arrivedAt ?? "");
    const good = atHead.find((r) => Date.parse(r.submitted_at) > arrived); // false when the arrival isn't known
    if (good) return { yes: true, why: `${good.user.login} approved the last commit` };
    return { yes: false, why: Number.isFinite(arrived) ? "the approval came before the last commit did" : "GitHub has no record of when the last commit arrived, so an approval can't be placed" };
  }
  if (approvals.length) return { yes: false, why: `${approvals.at(-1).user.login} approved an earlier commit` };
  return { yes: false, why: "nobody has said yes yet" };
}

/** The verdict. `whole` is false when GitHub's list may be missing files: then any file could be among them, so both
 *  sides are asked. Answers { ok, sides: [{ side, files, yes, why }], unlisted }. Pure. */
export function verdict({ paths, list, author, reviews, headSha, arrivedAt = null, whole = true }) {
  const mine = { shared: [], world: [] }, unlisted = [];
  for (const p of new Set(paths)) {
    const { owner, by } = ownerOf(p, list);
    if (by === "none") unlisted.push(p);
    for (const s of SIDES) if (owner === s || owner === "both") mine[s].push(p);
  }
  const sides = SIDES.filter((s) => mine[s].length || !whole)
    .map((side) => ({ side, files: mine[side], ...sideSays(list.people[side], { author, reviews, headSha, arrivedAt }) }));
  return { ok: sides.every((s) => s.yes), sides, unlisted, whole };
}

const few = (a, n = 4) => a.slice(0, n).join(", ") + (a.length > n ? `, and ${a.length - n} more` : "");

/** What a person reads. Pure. */
export function words(v) {
  const out = v.sides.map((s) => `${s.yes ? "yes" : "NO "} ${SAID[s.side]}: ${s.why}${s.files.length ? ` (${few(s.files)})` : ""}`);
  if (!v.whole) out.push("GitHub didn't list every file of this pull request, or not yet of its last commit, so both sides are asked.");
  if (v.unlisted.length) out.push(`Not on the list, so both: ${few(v.unlisted, 10)}`);
  if (!v.ok) out.push("Whoever's yes is missing reads the last commit, approves it, and somebody runs this check again.");
  return out;
}

/** Is GitHub's file list the judged commit's, and whole? `before` and `pr` are the pull request read before and after it.
 *  Files are counted by name, and each says which commit it is of (a removed one doesn't). Pure. */
export function listCheck(fileObjs, pr, headSha, before = pr) {
  if (before?.head?.sha !== headSha || pr?.head?.sha !== headSha) return { moved: true, whole: false };
  const marked = fileObjs.every((f) => f.status === "removed" || /[?&]ref=([0-9a-f]{40})\b/.exec(f.contents_url ?? "")?.[1] === headSha);
  return { moved: false, whole: marked && new Set(fileObjs.map((f) => f.filename)).size === pr.changed_files };
}

/** When the last commit arrived on its branch, by GitHub's activity log, or null. Only the log's newest entry is
 *  believed: an older one for the same commit means that the log is a moment behind. A branch deleted after its merge
 *  brought no commit, so that entry doesn't count. Pure. */
export function arrivalOf(activity, headSha) {
  const came = activity.filter((a) => a.activity_type !== "branch_deletion");
  const newest = Math.max(...came.map((a) => Date.parse(a.timestamp)));
  return came.find((a) => a.after === headSha && Date.parse(a.timestamp) === newest)?.timestamp ?? null;
}

/** One pull request, read and judged. `gh(path, { pages, raw })` answers GitHub's reads and throws an error with `status`. */
export async function judge({ repo, pr, headSha, gh, ownList, tries = 4, waitMs = 5000 }) {
  const wait = () => new Promise((r) => setTimeout(r, waitMs));
  let before, listed, now, c;
  for (let i = 1; ; i++) {
    before = gh(`repos/${repo}/pulls/${pr}`);
    listed = gh(`repos/${repo}/pulls/${pr}/files?per_page=100`, { pages: true });
    now = gh(`repos/${repo}/pulls/${pr}`);
    c = listCheck(listed, now, headSha, before);
    if ((c.whole && listed.length) || i >= tries) break; // right after a push GitHub can still answer with the commit before
    await wait();
  }
  if (c.moved) return { moved: true };
  let text;
  try { text = gh(`repos/${repo}/contents/${LIST}?ref=${encodeURIComponent(now.base.ref)}`, { raw: true }); }
  catch (e) { if (e.status !== 404) throw e; text = ownList(); } // a branch from before the list goes by main's
  const list = parseList(text);
  const reviews = gh(`repos/${repo}/pulls/${pr}/reviews?per_page=100`, { pages: true });
  const facts = { paths: changedPaths(listed), list, author: now.user?.login, reviews, headSha, whole: c.whole };
  const speaks = new Set(Object.values(list.people).flat());
  let arrivedAt = null;
  if (now.head?.repo?.full_name && now.head.ref && reviews.some((r) => r.state === "APPROVED" && r.commit_id === headSha && speaks.has(lower(r.user?.login)))) {
    for (let i = 1; !arrivedAt && i <= tries; i++) { // the log of the repository the branch is in; a fork's is public
      if (i > 1) await wait();
      try { arrivedAt = arrivalOf(gh(`repos/${now.head.repo.full_name}/activity?ref=${encodeURIComponent(`refs/heads/${now.head.ref}`)}&per_page=100`), headSha); }
      catch (e) { console.error(`owners: the activity log couldn't be read: ${e.message}`); }
    }
  }
  return verdict({ ...facts, arrivedAt });
}

/** GitHub's reads through its own command line. A big pull request's list overran the default buffer once (World #517). */
function ghRead(path, { pages = false, raw = false } = {}) {
  const args = ["api", ...(pages ? ["--paginate", "--slurp"] : []), ...(raw ? ["-H", "Accept: application/vnd.github.raw"] : []), path];
  let out;
  try { out = execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) {
    const said = String(e.stderr ?? e.message).trim().split("\n").at(-1);
    throw Object.assign(new Error(`GitHub ${path.split("?")[0]}: ${said}`), { status: Number(/HTTP (\d+)/.exec(said)?.[1]) || null });
  }
  return raw ? out : pages ? JSON.parse(out).flat() : JSON.parse(out);
}

export async function run(env = process.env, { gh = ghRead, log: say = console.log, waitMs = 5000 } = {}) {
  // a file's name may hold a line end, and GitHub takes a log line that begins with "::" for a command
  const log = (s) => say(s.replace(/[\x00-\x1f\x7f\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));
  const { REPO, PR, HEAD_SHA } = env, blocks = env.OWNERS_BLOCK === "1";
  const end = (code) => (blocks ? code : 0);
  if (!REPO || !/^\d+$/.test(PR ?? "") || !/^[0-9a-f]{40}$/.test(HEAD_SHA ?? "")) { console.error("owners: REPO, PR and HEAD_SHA are required"); return 2; }
  const watching = blocks ? "" : "watching only, nothing is blocked. ";
  try {
    const v = await judge({ repo: REPO, pr: PR, headSha: HEAD_SHA, gh, waitMs, ownList: () => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "owners.txt"), "utf8") });
    if (v.moved) { log(`owners: ${watching}A newer commit came while this one was read. It gets a check of its own, and that one counts.`); return end(1); }
    log(`owners: ${watching}${v.ok ? "every side has said yes" : blocks ? "held" : "would hold"} · #${PR} at ${HEAD_SHA.slice(0, 8)}`);
    for (const line of words(v)) log(`  ${line}`);
    return end(v.ok ? 0 : 1);
  } catch (e) {
    log(`owners: ${watching}could not tell: ${e.message}`);
    return end(2);
  }
}

// ── entry guard ─────────────────────────────────────────────────────────────
// The realpath compare: a URL compare is false when the entry path reaches this
// file through a Windows junction, and the tool would exit 0 having done nothing.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) process.exitCode = await run();
