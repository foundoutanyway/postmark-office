#!/usr/bin/env node
// world-bring-back.mjs — what is live comes back into the World's `main`, so that work there always starts from today's marks.
//
//   node deploy/world-bring-back.mjs --world <clone> [--receipt <file>] [--dry-run]
//
// Run after every push to the line that is live (src/clone-line.mjs): by the settlement and by the crossing save. It is one
// question, asked again each time: does `main` hold everything the line holds? If so, nothing. If `main` only fell behind, it
// moves up. If both moved, they are merged beside the clone: none of its files and
// none of its branches is touched.
//
// IT NEVER DECIDES BETWEEN TWO TEXTS. When the same lines changed on both, or a file that a settlement writes did, or one side has
// a file where the other has a folder, nothing is pushed: the line stays live as it is,
// `main` keeps the change it has, the receipt names the files, and a person is told, again at every run until it is settled.
// Until then nothing new can be shipped (tools/world-ship.mjs asks the same question first).
//
// A clone that follows `main` has nothing to bring back, and this says nothing and exits 0.
// Exit 0: `main` holds it all. 1: a person has to look. 2: it couldn't tell, or couldn't push.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lineOf } from "../src/clone-line.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MAIN = "refs/world-line/main", LIVE = "refs/world-line/live"; // names of its own, so no reader of the clone sees them move
const ID = { GIT_AUTHOR_NAME: "the World's line (box)", GIT_AUTHOR_EMAIL: "postmark-settlement@users.noreply.github.com", GIT_COMMITTER_NAME: "the World's line (box)", GIT_COMMITTER_EMAIL: "postmark-settlement@users.noreply.github.com" };

/** What a settlement writes out of the store beside the marks (world2/tools/settlement-printout.mjs § DERIVED, the registry, the
 *  welcomes; deploy/settlement-registry.mjs). None can be made from the tree alone, so a change on both sides is a person's. */
export const PRINTED = ["WORLD/world-state.json", "WORLD/INDEX.md", "WORLD/region-outsiders.json", "WORLD/region-outsiders.md", "WORLD/settlement-publications.json", "WORLD/ground-welcomes.json", "WORLD/households.json"];
const neverByLines = (p) => PRINTED.includes(p) || p.startsWith("STATE/");
/** The one file that the marks alone decide: a list that counts itself. It is never merged, it is made again (remade, below). */
export const CONTAINMENT = "WORLD/containment.json";
const MARKS = "WORLD/marks";

// asked of the World's own fold, in a process that is given no setting of this one's
const FOLD = `const m = await import(process.env.FOLD); process.stdout.write(JSON.stringify(m.containmentMap(m.loadMarks(process.env.MARKS)), null, 2) + "\\n");`;

/**
 * What `live` changed, laid over `main`, one path at a time: { tree } or { files }, the ones a person has to settle.
 * GIT'S OWN MERGE IS NOT USED, because it looks for renames and git 2.43 can't be told not to. A settlement that removes one
 * mark and adds a similar one looks like a rename, and git then puts a change made to the first into the second, without a word.
 */
export function mergeByPath(world, main, live) {
  const git = (args, o = {}) => execFileSync("git", ["-C", world, "-c", "core.autocrlf=false", ...args], { maxBuffer: 1 << 28, timeout: 300_000, stdio: ["pipe", "pipe", "pipe"], ...o });
  const said = (args, o) => String(git(args, o)).trim();
  const bases = said(["merge-base", "--all", main, live]).split("\n");
  if (bases.length !== 1) throw new Error(`main and live have ${bases.length} common starts, so a person has to merge them`);
  const changed = (to) => { // path → { mode, sha, was, old }
    const f = String(git(["diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-abbrev", bases[0], to])).split("\0"), m = new Map();
    for (let i = 0; i + 1 < f.length; i += 2) { const [was, mode, old, sha] = f[i].slice(1).split(" "); m.set(f[i + 1], { mode, sha, was, old }); }
    return m;
  };
  const ours = changed(main), files = [], entries = new Map(), dir = mkdtempSync(join(tmpdir(), "world-bring-back-"));
  try {
    for (const [path, l] of changed(live)) {
      if (path === CONTAINMENT) continue;
      const m = ours.get(path);
      if (m && m.mode === l.mode && m.sha === l.sha) continue;
      let sha = l.sha;
      if (m) {
        const plain = [l.was, l.mode, m.mode].every((x) => x === l.was && x.startsWith("100"));
        if (!plain || neverByLines(path)) { files.push(path); continue; }
        ["main", "base", "live"].forEach((n, i) => writeFileSync(join(dir, n), git(["cat-file", "blob", [m.sha, l.old, l.sha][i]])));
        const r = spawnSync("git", ["merge-file", "-p", join(dir, "main"), join(dir, "base"), join(dir, "live")], { maxBuffer: 1 << 28 });
        if (r.status !== 0) { files.push(path); continue; }
        sha = said(["hash-object", "-w", "--no-filters", "--stdin"], { input: r.stdout });
      }
      entries.set(path, { mode: l.mode, sha }); // mode 000000 takes the path away
    }
    // A FILE ON ONE SIDE AND A FOLDER OF THE SAME NAME ON THE OTHER: git's index would drop one of them without a word
    const all = new Set(String(git(["ls-tree", "-r", "-z", "--name-only", main])).split("\0").filter(Boolean));
    for (const [path, { mode }] of entries) if (/^0+$/.test(mode)) all.delete(path); else all.add(path);
    const folders = new Set(); // every folder of the joined tree
    for (const p of all) for (let i = p.lastIndexOf("/"); i > 0 && !folders.has(p.slice(0, i)); i = p.lastIndexOf("/", i - 1)) folders.add(p.slice(0, i));
    files.push(...[...folders].filter((p) => all.has(p)));
    if (files.length) return { files: [...new Set(files)] };

    const index = { env: { ...process.env, GIT_INDEX_FILE: join(dir, "index") } }; // an index of its own: the clone's isn't touched
    git(["read-tree", main], index);
    const put = (rows) => git(["update-index", "-z", "--index-info"], { ...index, input: rows.map(([p, x]) => `${x.mode} ${x.sha}\t${p}\0`).join("") });
    put([...entries]);
    const list = remade({ git, said, main, live, dir, index, joined: said(["write-tree"], index) });
    if (list.wrong) return { files: [CONTAINMENT], why: list.wrong };
    put([[CONTAINMENT, list]]);
    const tree = said(["write-tree"], index);
    const got = String(git(["ls-tree", "-r", "-z", "--name-only", tree])).split("\0").filter((p) => p && p !== CONTAINMENT); all.delete(CONTAINMENT);
    if (got.length !== all.size || got.some((p) => !all.has(p))) throw new Error("the joined tree doesn't hold the files it should, so nothing was pushed");
    return { files, tree };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * WORLD/containment.json of the joined tree: { mode, sha }, or { wrong }. When the joined marks are one side's, it is that side's.
 * Otherwise the LIVE line's own fold makes it, never main's: nothing that isn't shipped runs here. Main may have changed the
 * fold, so it is asked first for main's own list over main's own marks, and compared with the one that stands there.
 */
function remade({ git, said, main, live, dir, index, joined }) {
  const at = (tree, path) => { const r = said(["ls-tree", tree, "--", path]); if (!r) return { mode: "000000", sha: "0".repeat(40) }; const [mode, , sha] = r.split(/\s+/); return { mode, sha }; };
  const same = (a, b) => a.mode === b.mode && a.sha === b.sha;
  const marks = at(joined, MARKS), mine = at(main, CONTAINMENT), theirs = at(live, CONTAINMENT);
  if (same(mine, theirs)) { if (same(marks, at(main, MARKS)) || same(marks, at(live, MARKS)) || /^0+$/.test(mine.mode)) return mine; }
  else if (same(marks, at(live, MARKS))) return theirs;
  else if (same(marks, at(main, MARKS))) return mine;
  if (/^0+$/.test(mine.mode) || /^0+$/.test(theirs.mode)) return { wrong: "one side has the list and the other hasn't" };
  const lay = (name, tree, path) => { // one folder of a tree, as files
    const to = join(dir, name), env = { env: { ...process.env, GIT_INDEX_FILE: join(dir, `${name}.index`) } };
    git(["read-tree", `${tree}:${path}`], env);
    git(["checkout-index", "-a", "-f", `--prefix=${to.replace(/\\/g, "/")}/`], env);
    return to;
  };
  const tools = lay("tools", live, "tools");
  writeFileSync(join(dir, "package.json"), '{ "type": "module" }\n');
  const list = (name, tree) => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", FOLD], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 300_000,
      env: { PATH: process.env.PATH, ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}), FOLD: pathToFileURL(join(tools, "marks-fold.mjs")).href, MARKS: lay(name, tree, MARKS) } });
    if (r.status !== 0) throw new Error(`the live World's fold couldn't make ${CONTAINMENT}: ${(/^\w*Error.*$/m.exec(String(r.stderr)) ?? [String(r.stderr).trim()])[0].slice(0, 200)}`);
    return r.stdout;
  };
  if (list("main-marks", main) !== String(git(["cat-file", "blob", mine.sha])).replace(/\r\n/g, "\n"))
    return { wrong: "main's own list isn't what the live World's fold makes of main's marks: main changed the fold, or its list is behind its marks" };
  return { mode: mine.mode, sha: said(["hash-object", "-w", "--no-filters", "--stdin"], { input: list("joined-marks", joined) }) };
}

/**
 * Moves GitHub's `main` to a commit of the clone's, FROM A REPOSITORY WITHOUT REMOTES. After a push git also moves the pushing clone's
 * own name for the branch, and here that name, origin/main, means the live line: everything that reads it would take work nobody
 * shipped for live. Pushing to the address isn't enough: a newer git knows the clone's remote by it (2.56 does, 2.43 doesn't).
 */
function pushToMain(world, git, to) {
  const url = git(["remote", "get-url", "--push", "origin"]), objects = resolve(world, git(["rev-parse", "--git-path", "objects"]));
  const helpers = spawnSync("git", ["-C", world, "config", "--local", "--get-all", "credential.helper"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  const dir = mkdtempSync(join(tmpdir(), "world-bring-back-"));
  try {
    execFileSync("git", ["init", "-q", "--bare", `--object-format=${git(["rev-parse", "--show-object-format"])}`, dir], { stdio: ["ignore", "ignore", "pipe"] });
    execFileSync("git", ["--git-dir", dir, ...helpers.flatMap((h) => ["-c", `credential.helper=${h}`]), "push", "-q", url, `${to}:refs/heads/main`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 300_000, env: { ...process.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects } });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** { status: "main" | "held" | "brought" | "would-bring" | "conflict" | "failed", … }. `between` runs before each push (tests). */
export function bringBack(world, { dryRun = false, tries = 3, between = () => {} } = {}) {
  const line = lineOf(world);
  if (line === "main") return { status: "main" };
  const git = (args) => execFileSync("git", ["-C", world, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, timeout: 300_000, env: { ...process.env, ...ID } }).trim();
  const inside = (a, b) => { const r = spawnSync("git", ["-C", world, "merge-base", "--is-ancestor", a, b], { stdio: "ignore" }); if (r.status > 1 || r.status == null) throw new Error(`git can't say whether ${a} is in ${b}`); return r.status === 0; };
  const r = bring(world, { git, inside, line, dryRun, tries, between }), astray = dryRun ? null : putRight({ git, inside, line });
  return astray ? { ...r, status: r.status === "conflict" ? r.status : "failed", detail: [astray, r.detail].filter(Boolean).join("; ") } : r;
}

/** AND THEN IT LOOKS (Wright, 1 January 2027): does the clone's origin/main still stand on the live line? Whatever moved it off, a git with
 *  new habits or a hand, it's put back, and these words ring: something may have read it in between. Null when it stands right. */
function putRight({ git, inside, line }) {
  const stands = git(["rev-parse", "refs/remotes/origin/main"]);
  if (inside(stands, git(["rev-parse", LIVE]))) return null;
  try { git(["fetch", "-q", "--refmap=", "origin", `+refs/heads/${line}:${LIVE}`]); } catch { /* the line as it was read a moment ago is never ahead of itself */ }
  const live = git(["rev-parse", LIVE]);
  if (inside(stands, live)) return null; // only the line went on meanwhile
  git(["update-ref", "refs/remotes/origin/main", live, stands]);
  return `the clone's origin/main stood on ${stands.slice(0, 12)}, which isn't live; it is back on ${live.slice(0, 12)}. Look whether anything took work from it that nobody shipped`;
}

function bring(world, { git, inside, line, dryRun, tries, between }) {
  let why = "";
  for (let i = 0; i < tries; i++) {
    // --refmap=: only these two names move. Without it git also moves the clone's own origin/main, which the line and main would both claim.
    git(["fetch", "-q", "--refmap=", "origin", `+refs/heads/main:${MAIN}`, `+refs/heads/${line}:${LIVE}`]);
    const main = git(["rev-parse", MAIN]), live = git(["rev-parse", LIVE]), at = { line, main, live };
    if (inside(live, main)) return { status: "held", ...at };
    let to = live, merged = false;
    if (!inside(main, live)) {
      const { tree, files, why: because } = mergeByPath(world, main, live);
      if (files.length) return { status: "conflict", ...at, files, ...(because ? { detail: because } : {}) };
      to = git(["commit-tree", tree, "-p", main, "-p", live, "-m", `what is live comes back into main (${git(["log", "-1", "--format=%s", live]).slice(0, 80)})`]);
      merged = true;
    }
    if (dryRun) return { status: "would-bring", ...at, to, merged };
    between();
    try { pushToMain(world, git, to); return { status: "brought", ...at, to, merged }; }
    catch (e) { why = String(e.stderr ?? e.message).trim().split("\n").slice(0, 3).join(" "); } // main moved meanwhile: look again
  }
  return { status: "failed", line, detail: `main wasn't moved after ${tries} tries: ${why.slice(0, 300)}` };
}

const argOf = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] ?? null : null; };
function run() {
  const world = argOf("--world");
  if (!world) { console.error("usage: node deploy/world-bring-back.mjs --world <clone> [--receipt <file>] [--dry-run]"); return 2; }
  const dryRun = process.argv.includes("--dry-run");
  let r;
  try { r = bringBack(world, { dryRun }); } catch (e) { r = { status: "failed", detail: String(e.stderr || e.message).trim().slice(0, 300) }; }
  if (r.status === "main") return 0;
  const receipt = argOf("--receipt") ?? join(process.env.OFFICE_ROOT ?? join(HERE, ".."), "world-bring-back.json");
  const good = ["held", "brought", "would-bring"].includes(r.status);
  if (!dryRun) {
    try { writeFileSync(receipt, JSON.stringify({ at: new Date().toISOString(), ...r }, null, 1) + "\n"); } catch (e) { console.error(`[world-bring-back] the receipt couldn't be written: ${e.message}`); }
    if (!good) spawnSync(process.execPath, [join(HERE, "settlement-escalate.mjs"), "--class", "bring-back", "--receipt", receipt], { stdio: ["ignore", 2, 2] });
  }
  console.error(`[world-bring-back] ${r.status}${r.to ? `: main is ${r.to.slice(0, 12)}${r.merged ? ", a merge" : ""}` : ""}${r.files ? `: main and ${r.line} don't go together in ${r.files.join(", ")}` : ""}${r.detail ? `: ${r.detail}` : ""}`);
  return good ? 0 : r.status === "conflict" ? 1 : 2;
}

// The realpath compare: a URL compare is false through a Windows junction (test/cli-guard.test.mjs).
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) process.exitCode = run();
