#!/usr/bin/env node
// world-line-print.mjs — ONE SETTLEMENT, PRINTED TWICE: on the World's `main`, and on a line of its own. The two prints must be the same.
//
//   node --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs test/by-hand/world-line-print.mjs
//
// By hand, and never in the suite: it takes minutes (the dev rehearsal's stand-in, tools/dev-rehearsal.mjs). Nothing leaves the
// machine: every World here is a bare copy in a temporary folder, and the store is the suite's own.
//
// The rehearsal runs a whole crossing, then clears a second window and is stopped where it would settle that one. The store is
// copied there, whole. Then the REAL deploy/settlement-auto.sh runs once on each copy:
//   ordinary   a World whose clones follow `main`, as the server's do today
//   the line   a World with a branch `live`, whose clones follow it, and with work on `main` that nobody shipped
// Exit 0: the same tree, the same words, the same tag, and the settled marks back in `main` beside that work. 1: not so.
import assert from "node:assert/strict";
import childProcess, { execFileSync, spawnSync } from "node:child_process";
import { cpSync, readFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OFFICE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ID = { GIT_AUTHOR_NAME: "rehearsal", GIT_AUTHOR_EMAIL: "r@x.invalid", GIT_COMMITTER_NAME: "rehearsal", GIT_COMMITTER_EMAIL: "r@x.invalid" };
const git = (d, ...a) => execFileSync("git", ["-C", d, ...a], { encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, ...ID } }).trim();

// the rehearsal's by-hand settlement is not run: its environment is kept, and it answers 1
let caught = null;
const spawn = childProcess.spawn;
childProcess.spawn = function (file, args, o) {
  if (file === "sh" && String(args?.[0]).endsWith("settlement-auto.sh") && o?.env?.SETTLEMENT_BY_HAND === "1") { caught = o; return spawn.call(this, "sh", ["-c", "exit 1"], o); }
  return spawn.apply(this, arguments);
};
syncBuiltinESMExports();
const { localDevTarget } = await import("../helpers/dev-target.mjs");
const { runRehearsal, targetFromFiles } = await import("../../tools/dev-rehearsal.mjs");

const dev = await localDevTarget({ mistsAtLastKeyframe: true });
let red = 1;
try {
  const t = { ...targetFromFiles({ envFile: dev.envFile, rolesFile: dev.rolesFile, office: dev.officeBase, prodPubKey: dev.prodKey, pinsDir: dev.pinsDir }), sandboxVerdict: async (sha) => ({ runs: 1, status: "completed", conclusion: "success", url: "(a stand-in)", head_sha: sha }) };
  const r = await runRehearsal(t, { keep: true, log: (l) => console.log(l) });
  assert.ok(caught, `the rehearsal never came to its by-hand settlement: ${r.steps.at(-1)?.problems}`);
  assert.equal(r.steps.at(-1).id, "by-hand", "and it stopped there");

  // the store, copied whole: nobody may be connected to it, so the office goes first
  const gone = new Promise((ok) => dev.office.child.once("exit", ok)); dev.office.child.kill(); await gone;
  const db = dev.store.database, twin = `${db}_line`, at = new URL(dev.store.url("postgres"));
  at.pathname = "/postgres";
  const su = new (await import("pg")).default.Client({ connectionString: at.href }); await su.connect();
  for (let i = 0; ; i++) {
    try { await su.query(`CREATE DATABASE "${twin}" TEMPLATE "${db}"`); break; }
    catch (e) { if (i > 30) throw e; await new Promise((ok) => setTimeout(ok, 1000)); }
  }

  const scratch = dirname(caught.env.WORLD_CLONE), base = git(join(scratch, "world.git"), "rev-parse", "main");
  const run = (name, line) => {
    const bare = join(scratch, `${name}.git`), view = join(scratch, `${name}-view`), clone = join(scratch, `${name}-clone`), report = join(scratch, `${name}.json`);
    cpSync(join(scratch, "world.git"), bare, { recursive: true });
    let work = null;
    if (line) {
      git(bare, "update-ref", `refs/heads/${line}`, base);
      const tree = spawnSync("git", ["-C", bare, "mktree"], { encoding: "utf8", input: `${git(bare, "ls-tree", base)}\n100644 blob ${spawnSync("git", ["-C", bare, "hash-object", "-w", "--stdin"], { input: "merged and not shipped\n", encoding: "utf8" }).stdout.trim()}\tnot-live-yet.md\n` }).stdout.trim();
      work = git(bare, "commit-tree", tree, "-p", base, "-m", "work nobody shipped"); git(bare, "update-ref", "refs/heads/main", work);
    }
    for (const d of [view, clone]) {
      execFileSync("git", ["clone", "-q", bare, d]);
      if (line) execFileSync("sh", [join(OFFICE, "deploy", "world-line.sh"), d, line], { stdio: "inherit" });
    }
    const env = Object.fromEntries(Object.entries({ ...caught.env, WORLD_CLONE: view, SETTLEMENT_CLONE: clone, SETTLEMENT_REPORT: report }).map(([k, v]) => [k, line ? String(v).split(db).join(twin) : v]));
    const res = spawnSync("sh", [join(OFFICE, "deploy", "settlement-auto.sh")], { cwd: caught.cwd, env, encoding: "utf8", maxBuffer: 1 << 28 });
    assert.equal(res.status, 0, `${name}: ${res.stderr.slice(-3000)}`);
    const receipt = JSON.parse(readFileSync(report, "utf8")), head = git(bare, "rev-parse", line ?? "main"), tag = `settlement/S${receipt.settlement}`;
    return { bare, work, receipt, head, tag, print: {
      status: receipt.status, commits: git(bare, "log", "--reverse", "--format=%s", `${base}..${head}`).split("\n"), tree: git(bare, "rev-parse", `${head}^{tree}`),
      files: git(bare, "diff", "--name-status", "--no-renames", base, head).split("\n"), tag: git(bare, "for-each-ref", "--format=%(contents)", `refs/tags/${tag}`), tagAtHead: git(bare, "rev-parse", `${tag}^{commit}`) === head } };
  };
  const a = run("ordinary", null), b = run("line", "live");
  console.log(`\nordinary  ${a.tag}  tree ${a.print.tree}  ${a.print.files.length} files\nthe line  ${b.tag}  tree ${b.print.tree}  ${b.print.files.length} files`);
  for (const f of a.print.files) console.log(`  ${f}`);
  if (a.print.tree !== b.print.tree) { git(b.bare, "fetch", "-q", a.bare, "main"); console.log(git(b.bare, "diff", "FETCH_HEAD", b.head).slice(0, 4000)); }
  assert.deepEqual(b.print, a.print);
  assert.ok(a.print.files.some((f) => f.includes("by-hand")), "the claim that was waiting is in the print");
  assert.deepEqual(git(b.bare, "log", "-1", "--format=%P", "main").split(" "), [b.work, b.head], "main holds the work and the settlement");
  assert.equal(git(b.bare, "show", "main:not-live-yet.md"), "merged and not shipped");
  assert.deepEqual(git(b.bare, "diff", "--name-only", "live", "main").split("\n"), ["not-live-yet.md"], "and differs from what is live by that work alone");
  await su.end();
  console.log("\nTHE SAME PRINT: the same tree, words and tag, and main holds both.");
  red = 0;
} catch (e) { console.error(`\nNOT THE SAME, or it couldn't run: ${e.stack ?? e}`); }
finally { await dev.stop().catch(() => {}); }
process.exit(red);
