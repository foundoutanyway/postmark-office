// office-keep-receipt.test.mjs — the keeping tick leaves exactly ONE receipt per run, naming every step truly (POS-524).
//
//   node --test --test-concurrency=1 test/office-keep-receipt.test.mjs
//
// The SHIPPED TEXT of deploy/office-keep.sh, run whole under dash (the box's
// /bin/sh) or sh, the way test/tick-and-ferry-whole-or-nothing.test.mjs runs
// it. The only edit is the path seam: every absolute path the script names
// (/srv/postmark-office, /srv/postmark-harbor, /var/www/postmark-panes and its
// /tmp prefixes) is moved into this run's own fixture root, and the projection
// asserts none is left. OFFICE_KEEP_LOG and HOUSEHOLD_KEYS_LOG point into the
// same root.
//
// Each run gets a scratch town (a local bare origin plus a clone) and a fake
// office whose every tool is a STUB that keeps only its shell-facing contract
// (an exit code, a ledger append, a line of JSON). The one real module copied
// in is deploy/keep-history.mjs, the writer under test. PATH is ONLY the run's
// own bin: symlinks to a fixed list of real utilities (node, git, mktemp, date,
// cp, cmp, rm, grep, cat, tail, cut, sleep) and a stub flock. Anything else the
// script tried (systemctl, sudo, curl) would not be found and the run would
// fail, so nothing can fall through to a real tool or a real path. No key,
// store, network or production path is touched, and nothing here runs the
// real office-keep.
//
// KEEP_BASELINE_REF=<sha> runs the same tests over that commit's script (the
// baseline-red proof: the train's script leaves no receipt).
//
// suite-file-timeout: 600000
// (83 whole keep ticks, each the shipped script under sh with its own scratch town; no one test is long (the largest
// ~10 s) and the process exits within ~1 s of its last test, so the file is the sum of its ticks. CI measured it at 173.6 s
// on week 53 (run 49115036420, shard 3) and cut it at the 180 s default five times on week 52 (run 49115018463 twice,
// run 49119829676 among them) with tests 67–83 not yet reported, its first 66 alone 146.1 s, so ~186 s whole. The cap
// is about 3× that, as suite-lib.mjs § a file's own cap asks. Raise it when the ticks grow.)

import test from "node:test";
import assert from "node:assert/strict";
import { copyTownModule, pinTown } from "./helpers/pinned-town.mjs"; // POS-994: fixture towns pinned to themselves
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const LEDGER = "WHITE_PAGES/stamp-ledger.md";
const GIT_ENV = {
  GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@postmark.invalid",
  GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@postmark.invalid",
  GIT_CONFIG_NOSYSTEM: "1",
};

/** The absolute path of `name` on this process's PATH, or null. */
function which(name) {
  for (const d of String(process.env.PATH || "").split(":")) {
    if (!d) continue;
    try { accessSync(join(d, name), constants.X_OK); return join(d, name); } catch { /* next */ }
  }
  return null;
}
const REAL = ["git", "mktemp", "date", "cp", "cmp", "rm", "grep", "cat", "tail", "cut", "sleep", "chmod", "timeout"];
const SH = which("dash") ?? which("sh");
const missing = REAL.filter((n) => !which(n));
const skip = process.platform === "win32" ? "the PATH-only seam needs symlinks and a POSIX shell (CI runs it)"
  : !SH ? "no POSIX shell on this machine"
    : missing.length ? `missing ${missing.join(", ")}` : false;

// ── the stubs: each records its name, then does its one effect, then may hang or refuse ──
const PRELUDE = `
import { appendFileSync } from "node:fs";
const trail = (n) => {
  appendFileSync(process.env.STUB_CALLS, n + "\\n");
  // review-593 a: no child of the tick but the world step may hold a store password
  for (const k of Object.keys(process.env)) if (/^PG_[A-Z0-9_]*_PASSWORD$/.test(k)) appendFileSync(process.env.STUB_CALLS, "LEAK:" + n + ":" + k + "\\n");
  // POS-904: the Bluesky credential is scoped to the publisher's own call; no other child may hold it
  for (const k of Object.keys(process.env)) if (/^BSKY_/.test(k) && n !== "bluesky") appendFileSync(process.env.STUB_CALLS, "LEAK:" + n + ":" + k + "\\n");
};
const outcome = async (n) => {
  if (process.env.STUB_HANG === n) { appendFileSync(process.env.STUB_HANG_MARK, "x"); await new Promise((r) => setTimeout(r, 20000)); }
  if ((process.env.STUB_FAIL || "").split(",").includes(n)) { console.error("stub " + n + ": refused"); process.exit(7); }
};
`;
const plain = (name, effect = "") => `${PRELUDE}\ntrail(${JSON.stringify(name)});\n${effect}\nawait outcome(${JSON.stringify(name)});\n`;

const TOWN_TOOLS = {
  // A line written "<row> after:<the line before it>" is a CHAINED line (POS-1030): it stands for a signed
  // line, whose seal chains to the line before it, so a chained line moved onto another tail (a rebase) or
  // written twice reads red here, as a re-sealed line would to the town's verifier.
  // POS-994: the verifier's public key is pinned with it, and the office verifies with the pinned one
  "tools/stamp-pubkey.pem": "a stub public key\n",
  // POS-994: the tick's verify passes --registry, which the office's runner hands to the pinned
  // registry-source (in stamp-verify's closure, as in the town's)
  // (POS-1166: it records the registry file each verify was handed through the loader, so a test can prove the carriage)
  "tools/registry-source.mjs": `import { appendFileSync } from "node:fs";
export async function registryFromArgv(argv) {
  const i = argv.indexOf("--registry");
  if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS + ".registry", (i === -1 ? "none" : argv[i + 1]) + "\\n");
  return { registry: null };
}
`,
  "tools/stamp-verify.mjs": `${PRELUDE}
import { readFileSync } from "node:fs";
import "./registry-source.mjs";
trail("verify");
// POS-1166 FIX: the commit each verify read (its cwd is the snapshot it verifies), so a test can hold every completion to a verified head
{ const { execFileSync } = await import("node:child_process");
  try { appendFileSync(process.env.STUB_CALLS + ".verified", execFileSync(${JSON.stringify(which("git") ?? "git")}, ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() + "\\n"); } catch {} }
// POS-1166 FIX-c205: the checkouts SNAP holds while this verify runs ("<this one>:<every checkout beside it>"), for the peak
{ const { readdirSync, existsSync } = await import("node:fs"); const { dirname, basename, join } = await import("node:path");
  try { const up = dirname(process.cwd()); appendFileSync(process.env.STUB_CALLS + ".checkouts", basename(process.cwd()) + ":" + readdirSync(up).filter((d) => existsSync(join(up, d, ".git"))).sort().join(",") + "\\n"); } catch {} }
// POS-1166: the deliberately slow full verifier (STUB_VERIFY_MS); STUB_VERIFY_MARK says it has begun
if (process.env.STUB_VERIFY_MS) { appendFileSync(process.env.STUB_VERIFY_MARK, "x"); await new Promise((r) => setTimeout(r, Number(process.env.STUB_VERIFY_MS))); }
// POS-1166 FIX: a verify that never finishes (an OOM kill), only for the repo whose path holds the given text. "parent:" kills
// the owed tool above this verifier as well (the dry pass's own child), "self:" only this one (the owed tool then answers a bare 1)
if (process.env.STUB_VERIFY_KILL) {
  const [who, where] = [process.env.STUB_VERIFY_KILL.split(":")[0], process.env.STUB_VERIFY_KILL.slice(process.env.STUB_VERIFY_KILL.indexOf(":") + 1)];
  if (process.cwd().includes(where)) { if (who === "parent") process.kill(process.ppid, "SIGKILL"); process.kill(process.pid, "SIGKILL"); }
}
const lines = readFileSync(${JSON.stringify(LEDGER)}, "utf8").split("\\n");
const bad = lines.findIndex((l) => l.includes("RED"));
if (bad !== -1) { console.log("stamp-ledger verification FAILED: line " + (bad + 1)); process.exit(1); }
const unchained = lines.findIndex((l, i) => l.includes(" after:") && l.slice(l.indexOf(" after:") + 7) !== lines[i - 1]);
if (unchained !== -1) { console.log("stamp-ledger verification FAILED: line " + (unchained + 1) + " does not chain to the line before it"); process.exit(1); }
// green: the office's runner (src/stamp-verify-pinned.mjs) asks the pinned verifier's library
export function verifyStampLedger() { return { ok: true, lines: 1, minted: 0, notes: [] }; }
`,
  // STUB_OWED is the derivation: each named payment the ledger does not yet hold is appended once, chained
  // to the tail it was decided on; one the ledger already holds is owed no more.
  "tools/stamp-mint.mjs": plain("mint", `
import { readFileSync } from "node:fs";
if (process.env.STUB_APPEND) for (const r of process.env.STUB_APPEND.split("|")) appendFileSync(${JSON.stringify(LEDGER)}, r + "\\n");
if (process.env.STUB_OWED) for (const r of process.env.STUB_OWED.split("|")) {
  const held = readFileSync(${JSON.stringify(LEDGER)}, "utf8").split("\\n").filter(Boolean);
  if (held.some((l) => l.startsWith(r + " after:"))) continue;
  appendFileSync(${JSON.stringify(LEDGER)}, r + " after:" + held[held.length - 1] + "\\n");
}`),
  "tools/household-keys.mjs": plain("hhkeys", `
if (!(process.env.STUB_FAIL || "").split(",").includes("hhkeys")) console.log(JSON.stringify({ split_households: [], shared_keys: [] }));`),
};

const OFFICE_FILES = {
  "stamp-key.pem": "not a key\n",
  // POS-904: the Bluesky publisher, run twice a tick (crossing, settlement); STUB_FAIL=bluesky refuses it
  "tools/bluesky-publish.mjs": plain("bluesky"),
  // POS-341: the arrival check is the office's owed-tolerant verify, the REAL
  // tool, over the town's stub verify above (which records "verify" in the trail)
  "tools/stamp-verify-owed.mjs": readFileSync(join(OFFICE, "tools", "stamp-verify-owed.mjs"), "utf8"),
  // POS-1166: the operator's read-only dry pass, the REAL tool, over the same stub verify
  "tools/keep-dry-pass.mjs": readFileSync(join(OFFICE, "tools", "keep-dry-pass.mjs"), "utf8"),
  "deploy/registry-file.mjs": plain("registry", `
import { writeFileSync } from "node:fs";
writeFileSync(process.argv[2], "{}\\n");`),
  "deploy/settle-pass.mjs": plain("settle"),
  "tools/standing-drain.mjs": plain("standing"),
  "tools/gangway-drain.mjs": plain("gangway"),
  // the welcome pass appends its row; STUB_LOCK_INDEX then takes the clone's
  // index lock, so a roll-back's `git reset` cannot run (the roll-back failure)
  "deploy/welcome-pass.mjs": plain("welcome", `
import { join } from "node:path";
import { writeFileSync } from "node:fs";
const town = process.argv[process.argv.indexOf("--town") + 1];
if (process.env.STUB_WELCOME) appendFileSync(join(town, ${JSON.stringify(LEDGER)}), process.env.STUB_WELCOME + "\\n");
if (process.env.STUB_LOCK_INDEX) writeFileSync(join(town, ".git", "index.lock"), "");`),
  // Bring a neighbour's pass (POS-816), after the welcome pass. STUB_OTHER_WRITER makes it the moment
  // another writer (the Bug Catcher, 2026-11-13 15:24Z) lands a chained line on the town's main, from its
  // own clone, after this tick's pull and before its push: the tick's push then loses the race.
  "deploy/invite-pass.mjs": plain("invite", `
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
if (process.env.STUB_OTHER_WRITER) {
  const g = (...a) => execFileSync(${JSON.stringify(which("git") ?? "git")}, a, { stdio: "ignore" });
  const w = process.env.STUB_CALLS + ".other-" + process.pid;
  g("clone", "-q", process.env.STUB_ORIGIN, w);
  const held = readFileSync(join(w, ${JSON.stringify(LEDGER)}), "utf8").split("\\n").filter(Boolean);
  appendFileSync(join(w, ${JSON.stringify(LEDGER)}), process.env.STUB_OTHER_WRITER + " after:" + held[held.length - 1] + "\\n");
  g("-C", w, "commit", "-qam", "bugcatcher: another writer's line");
  g("-C", w, "push", "-q");
}`),
  "tools/bug-stage-plan.mjs": plain("bugstage"),
  "tools/ballots-backfill.mjs": plain("ballots"),
  // The event-sparks pass (POS-1035), after the mint's commit and before the snapshot. Its one guard is the real pass's: a stamp
  // ledger holding lines nobody committed is not touched (exit 3, the next tick asks again). Otherwise nothing is due here.
  // POS-1166: it records the verdict it was handed (--verified-head) beside the trail, one line per call.
  // POS-1327: PREPARED off the lock (--prepare <plan>: trail "sparks_prepare", the town lock's state in <calls>.locks as the Hearth
  // stub records it; it writes the plan, numbered by how many preparations the tick has made; STUB_SPARKS_PREP_RC is its own exit,
  // no plan written; STUB_HANG=sparks_prepare hangs it). APPLIED under the lock (--plan <plan>): with no plan, or a plan numbered
  // STUB_SPARKS_STALE or lower (a preparation an interleaved write overtook), every due event waits (exit 5) and nothing is written,
  // as the real pass's stale-preparation wait; --progress <file> gets the completions this call landed.
  "deploy/event-sparks-pass.mjs": `${PRELUDE}
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync as planThere, readFileSync as readPlan, writeFileSync as writePlan } from "node:fs";
const lockFree = () => (process.env.TOWN_LOCK && ${JSON.stringify(which("flock") ?? "")}
  ? (spawnSync(${JSON.stringify(which("flock") ?? "")}, ["-n", process.env.TOWN_LOCK, ${JSON.stringify(which("true") ?? "true")}]).status === 0 ? "unlocked" : "locked") : "unknown");
if (process.argv.includes("--prepare")) {
  trail("sparks_prepare");
  appendFileSync(process.env.STUB_CALLS + ".locks", "sparks_prepare " + lockFree() + "\\n");
  await outcome("sparks_prepare");
  if (process.env.STUB_SPARKS_PREP_RC) process.exit(Number(process.env.STUB_SPARKS_PREP_RC));
  const count = process.env.STUB_CALLS + ".sparks-preps";
  appendFileSync(count, "x");
  writePlan(process.argv[process.argv.indexOf("--prepare") + 1], JSON.stringify({ kind: "event-sparks-plan", v: 1, n: readPlan(count, "utf8").length }) + "\\n");
  process.exit(0);
}
trail("sparks");
appendFileSync(process.env.STUB_CALLS + ".locks", "sparks " + lockFree() + "\\n");
const progress = (n) => { if (process.argv.includes("--progress")) writePlan(process.argv[process.argv.indexOf("--progress") + 1], n + "\\n"); };
progress(0);
const planAt = process.argv.includes("--plan") ? process.argv[process.argv.indexOf("--plan") + 1] : null;
const plan = planAt && planThere(planAt) ? JSON.parse(readPlan(planAt, "utf8")) : null;
const prepared = !planAt || (plan?.kind === "event-sparks-plan" && plan.n > Number(process.env.STUB_SPARKS_STALE || 0));
appendFileSync(process.env.STUB_CALLS + ".plans", (planAt ? (plan ? "n" + plan.n : "none") : "unplanned") + (prepared ? "" : " stale") + "\\n");
const town = process.argv[process.argv.indexOf("--town") + 1];
appendFileSync(process.env.STUB_CALLS + ".verdict", process.argv[process.argv.indexOf("--verified-head") + 1] + "\\n");
const dirty = execFileSync(${JSON.stringify(which("git") ?? "git")}, ["-C", town, "status", "--porcelain", "--", ${JSON.stringify(LEDGER)}], { encoding: "utf8" }).trim();
if (dirty) { console.error("[event-sparks] the stamp ledger holds lines nobody committed — stub"); process.exit(3); }
if (process.env.STUB_SPARKS_RC) process.exit(Number(process.env.STUB_SPARKS_RC)); // the pass's own exit, as the shell maps it
// POS-1166 FIX: the due batch, as the real pass takes it. STUB_SPARKS_DUE names staked events in due order; each not yet in the
// ledger completes (a chained "spark <name>" line, committed and pushed by itself) only while HEAD is the verdict handed in,
// else it waits; the pass goes on, and every STUB_SPARKS_FREE event is taken (once, recorded) in the same call. Exit 5 if a
// staked one waited, 4 on a red verdict. STUB_SPARKS_STUCK answers 5 every call, landing nothing (a clone kept moving).
if (process.env.STUB_SPARKS_STUCK) process.exit(5);
if (process.env.STUB_SPARKS_DUE || process.env.STUB_SPARKS_FREE) {
  const { readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const g = (...a) => execFileSync(${JSON.stringify(which("git") ?? "git")}, ["-C", town, ...a], { encoding: "utf8" }).trim();
  const verified = process.argv[process.argv.indexOf("--verified-head") + 1];
  const log = process.env.STUB_CALLS + ".sparked";
  const done = existsSync(log) ? readFileSync(log, "utf8") : "";
  let waited = 0, completed = 0;
  for (const f of (process.env.STUB_SPARKS_FREE || "").split("|").filter(Boolean)) {
    if (done.includes("free " + f + " ")) continue;
    if (!prepared) { waited += 1; continue; }
    appendFileSync(log, "free " + f + " " + g("rev-parse", "HEAD") + "\\n");
    completed += 1;
  }
  for (const name of (process.env.STUB_SPARKS_DUE || "").split("|").filter(Boolean)) {
    const held = readFileSync(join(town, ${JSON.stringify(LEDGER)}), "utf8").split("\\n").filter(Boolean);
    if (held.some((l) => l.startsWith("spark " + name + " after:"))) continue;
    if (!prepared) { waited += 1; continue; }
    if (verified === "red") process.exit(4);
    const head = g("rev-parse", "HEAD");
    if (verified !== head) { waited += 1; continue; }
    appendFileSync(join(town, ${JSON.stringify(LEDGER)}), "spark " + name + " after:" + held[held.length - 1] + "\\n");
    g("commit", "-qam", "spark: " + name);
    g("push", "-q");
    appendFileSync(log, "staked " + name + " " + head + "\\n");
    completed += 1;
  }
  progress(completed);
  process.exit(waited ? 5 : 0);
}
await outcome("sparks");
`,
  // The Hearth joins (STAR-237), right after the sparks and before the snapshot: its own exit, as the shell maps it (0 ok, 4 ok and owed, else refused)
  // POS-1327: PREPARED off the lock (--prepare: reads its --town snapshot's head into the plan; trail "hearth_prepare"; STUB_HEARTH_PREP_RC
  // is its own exit, STUB_HANG=hearth_prepare hangs it), APPLIED under it (--apply: trail "hearth_joins"; a plan whose head is not the
  // live clone's answers 6, as the real step does; STUB_HEARTH_JOIN commits a joined design, as the amend act lands its commit;
  // STUB_HEARTH_MOVE_AFTER_PREPARE lands another writer's commit right after the plan is written). Each records whether the town lock
  // was free while it ran (a `flock -n` of its own, with the real flock), in <calls>.locks.
  "deploy/hearth-joins.mjs": `${PRELUDE}
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
const a = process.argv;
const at = (f) => a[a.indexOf(f) + 1];
const g = (dir, ...args) => execFileSync(${JSON.stringify(which("git") ?? "git")}, ["-C", dir, ...args], { encoding: "utf8" }).trim();
const lockFree = () => (process.env.TOWN_LOCK && ${JSON.stringify(which("flock") ?? "")}
  ? (spawnSync(${JSON.stringify(which("flock") ?? "")}, ["-n", process.env.TOWN_LOCK, ${JSON.stringify(which("true") ?? "true")}]).status === 0 ? "unlocked" : "locked") : "unknown");
if (a.includes("--prepare")) {
  trail("hearth_prepare");
  appendFileSync(process.env.STUB_CALLS + ".locks", "hearth_prepare " + lockFree() + "\\n");
  await outcome("hearth_prepare");
  if (process.env.STUB_HEARTH_PREP_RC) process.exit(Number(process.env.STUB_HEARTH_PREP_RC));
  writeFileSync(at("--prepare"), JSON.stringify({ kind: "hearth-joins-plan", v: 1, base: g(at("--town"), "rev-parse", "HEAD") }) + "\\n");
  if (process.env.STUB_HEARTH_MOVE_AFTER_PREPARE && (process.env.STUB_HEARTH_MOVE_AFTER_PREPARE === "every" || !readFileSync(process.env.STUB_CALLS, "utf8").includes("hearth_moved"))) {
    const live = at("--live-town");
    appendFileSync(join(live, "WHITE_PAGES", "a-letter.md"), "a resident's letter\\n");
    g(live, "add", "-A"); g(live, "commit", "-qm", "a resident's letter"); g(live, "push", "-q");
    appendFileSync(process.env.STUB_CALLS, "hearth_moved\\n");
  }
  process.exit(0);
}
trail("hearth_joins");
appendFileSync(process.env.STUB_CALLS + ".locks", "hearth_joins " + lockFree() + "\\n");
await outcome("hearth_joins");
if (a.includes("--apply")) {
  const town = at("--town");
  const plan = JSON.parse(readFileSync(at("--apply"), "utf8"));
  if (plan.base !== g(town, "rev-parse", "HEAD")) { console.error("[hearth-joins] STALE (stub)"); process.exit(6); }
  if (process.env.STUB_HEARTH_JOIN) {
    writeFileSync(join(town, "WHITE_PAGES", "ballot-hearth-default.json"), JSON.stringify({ candidates: process.env.STUB_HEARTH_JOIN.split("|") }) + "\\n");
    g(town, "add", "-A"); g(town, "commit", "-qm", "ballot: hearth-default · amend (by office's hand)"); g(town, "push", "-q");
  }
}
if (process.env.STUB_HEARTH_RC) process.exit(Number(process.env.STUB_HEARTH_RC));
`,
  // STAMP_LINES=store (POS-1166): the store's mint PLANS on the tick's snapshot (--prepare: appends its lines there and writes the
  // plan; STUB_FAIL=mint-run refuses it) and LANDS under the lock (--land: commits and pushes what the shell put in the shared
  // clone; STUB_HANG=land hangs it, STUB_STORE_MOVED=1 answers 4, the chain's head moved, nothing landed)
  "world2/tools/stamp-mint-run.mjs": plain("mint-run", `
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const a = process.argv;
const clone = a[a.indexOf("--clone") + 1];
if (a.includes("--prepare")) {
  const rows = process.env.STUB_APPEND ? process.env.STUB_APPEND.split("|") : [];
  if (!(process.env.STUB_FAIL || "").split(",").includes("mint-run")) {
    for (const r of rows) appendFileSync(join(clone, ${JSON.stringify(LEDGER)}), r + "\\n");
    // POS-1309: STUB_PLAN_EMPTY is a prepare that answered 0 and wrote no plan (the landing's defensive no-plan refusal)
    if (!process.env.STUB_PLAN_EMPTY) writeFileSync(a[a.indexOf("--prepare") + 1], JSON.stringify({ appended: rows.length }) + "\\n");
  }
}
if (a.includes("--land")) {
  trail("land");
  await outcome("land");
  if (process.env.STUB_STORE_MOVED) { console.error("FATAL: the stamp chain's head moved since the plan was decided"); process.exit(4); }
  execFileSync("git", ["-C", clone, "commit", "-qam", "mint: store pass"]);
  // a push that loses its race is the pen's: the commit is unmade, the store rolls back, and the plan is overtaken (exit 4)
  try { execFileSync("git", ["-C", clone, "push", "-q"], { stdio: "ignore" }); }
  catch { execFileSync("git", ["-C", clone, "reset", "-q", "--keep", "HEAD~1"]); console.error("FATAL: the plan's push lost a race"); process.exit(4); }
  // POS-1309: STUB_LAND_UNRECORDED is the one window: the push landed and the store's COMMIT failed (exit 5, UNRECORDED_EXIT)
  if (process.env.STUB_LAND_UNRECORDED) { console.error("[stamp-lines] LANDED, NOT RECORDED: commit x is the act's, and the store's transaction failed after it"); process.exit(5); }
}`),
  "world2/tools/stamp-lines.mjs": plain("sync"),
  // The run prints its four soft steps' lines, as the real tool does (POS-612,
  // POS-627); STUB_<STEP>_FAIL makes one a non-fatal failure, which leaves the
  // run's exit 0. `--soft-step <step>` is softStepStatus's shell contract on
  // that output (stdin): the step's done line (wrote, stocked, restored) → ok,
  // any other line → refused write-failed, no line → notrun. It records no
  // call: it is a reading.
  "world2/tools/settlements-backfill.mjs": `${PRELUDE}
import { readFileSync } from "node:fs";
const at = process.argv.indexOf("--soft-step");
if (at !== -1) {
  const step = process.argv[at + 1];
  const line = readFileSync(0, "utf8").split("\\n").find((l) => l.startsWith(step + ": "));
  const done = ["wrote", "stocked", "restored", "ended"].some((w) => line?.startsWith(step + ": " + w + " "));
  console.log(!line ? "notrun" : done ? "ok" : "refused write-failed");
  process.exit(0);
}
trail("settlements");
await outcome("settlements");
console.log("0 rows written");
console.log(process.env.STUB_CARRIED_FAIL ? "carried: NOT recorded (non-fatal) — stub" : "carried: wrote 0; the table holds 0");
console.log(process.env.STUB_CHESTS_FAIL ? "chests: NOT stocked (non-fatal) — stub" : "chests: stocked 0");
console.log(process.env.STUB_AMENDS_FAIL ? "amends: NOT recorded (non-fatal) — stub" : "amends: wrote 0; the table holds 0");
console.log(process.env.STUB_DROPS_FAIL ? "drops: NOT reconciled (non-fatal) — stub" : "drops: restored 0");
console.log(process.env.STUB_ENDINGS_FAIL ? "endings: NOT ended (non-fatal) — stub" : "endings: ended 0 at S1, cutoff 2026-10-26T18:00:00.000Z");
`,
  "world2/tools/position-snapshot.mjs": plain("positions", `console.log("positions: none owed");`),
  // The durable rooms pass (POS-1203), its own step in the tick that already runs: STUB_ROOMS_RC is the pass's own exit, as the shell maps it
  "deploy/durable-rooms-pass.mjs": plain("rooms", `if (process.env.STUB_ROOMS_RC) process.exit(Number(process.env.STUB_ROOMS_RC));`),
  // The world step (POS-268 5b; review-593 a and c), in shell builtins only, since the run's PATH
  // has no env or sed: it records which store passwords it was handed, and STUB_FAIL=world makes it
  // exit 4 (the credential unreadable).
  "deploy/office-world-hydrate.sh": [
    "#!/bin/sh",
    "echo world >> \"$STUB_CALLS\"",
    ...["PG_WORLD2_OWNER_PASSWORD", "PG_OFFICE_API_PASSWORD", "PG_LAW_INGESTER_PASSWORD", "PG_SNAPSHOT_READER_PASSWORD"]
      .map((k) => "[ -n \"${" + k + ":-}\" ] && echo WORLD-SAW:" + k + " >> \"$STUB_CALLS\""),
    "case \",${STUB_FAIL:-},\" in *,world,*) exit 4;; esac",
    "exit 0",
    "",
  ].join("\n"),
  "deploy/publish-windows.mjs": plain("publish", `
import { mkdirSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
const out = process.argv[process.argv.indexOf("--out") + 1];
// POS-1166 FIX-c205: the checkouts SNAP holds while the panes publish (the panes' own, and any scratch left behind)
{ const t = process.argv[process.argv.indexOf("--town") + 1], up = dirname(t);
  try { appendFileSync(process.env.STUB_CALLS + ".checkouts", basename(t) + ":" + readdirSync(up).filter((d) => existsSync(join(up, d, ".git"))).sort().join(",") + "\\n"); } catch {} }
if (!(process.env.STUB_FAIL || "").split(",").includes("publish")) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, "published"), "yes\\n"); }`),
};

// The lock is the box's: fd 9 is the town lock, fd 8 the receipt log's.
const FLOCK_STUB = `#!/bin/sh
fd=""; for a in "$@"; do fd="$a"; done
[ "$fd" = 9 ] && [ -n "$STUB_LOCK_WORK_FAIL" ] && exit 1
[ "$fd" = 8 ] && [ -n "$STUB_LOCK_RECEIPT_FAIL" ] && exit 1
exit 0
`;

const write = (root, files, mode) => {
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body, mode ? { mode } : undefined);
  }
};

let scratch = null;
let seq = 0;
/** A fresh fixture: a bare origin and clone with the given ledger, a fake office, a bin, a harbor. */
function fixture(ledger = ["row 1", "row 2"], { realFlock = false } = {}) {
  scratch ??= tempDir("postmark-keep-receipt-");
  const root = join(scratch, `run-${++seq}`);
  const fx = {
    root, origin: join(root, "town.git"), town: join(root, "town"), office: join(root, "office"),
    bin: join(root, "bin"), harbor: join(root, "harbor"), tmp: join(root, "tmp"), panes: join(root, "panes"),
  };
  const g = (...a) => execFileSync(which("git"), a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...GIT_ENV } });
  fx.g = g;
  const seed = join(root, "seed");
  write(seed, { ...TOWN_TOOLS, [LEDGER]: ledger.map((l) => `${l}\n`).join("") });
  g("init", "-q", "-b", "main", seed);
  g("-C", seed, "config", "core.autocrlf", "false");
  g("-C", seed, "add", "-A");
  g("-C", seed, "commit", "-qm", "founding");
  g("init", "-q", "--bare", "-b", "main", fx.origin);
  g("-C", seed, "push", "-q", fx.origin, "main");
  g("clone", "-q", "-c", "core.autocrlf=false", fx.origin, fx.town);
  g("-C", fx.town, "config", "user.email", "pen@postmark.invalid");
  g("-C", fx.town, "config", "user.name", "pen");
  // the box's refusals, on demand: the origin refuses a push, the clone a commit
  write(fx.origin, { "hooks/pre-receive": `#!/bin/sh\n[ -z "$STUB_REJECT_PUSH" ]\n` }, 0o755);
  // STUB_FREEZE_LEDGER (POS-1166): the landing's commit is refused AND the ledger's directory is left unwritable, so the
  // landing's roll-back cannot put the arrival bytes back (the roll-back failure, which only the landing can have now)
  write(fx.town, { ".git/hooks/pre-commit": `#!/bin/sh\nif [ -n "$STUB_FREEZE_LEDGER" ]; then chmod a-w WHITE_PAGES; exit 1; fi\n[ -z "$STUB_REJECT_COMMIT" ]\n` }, 0o755);
  write(fx.office, OFFICE_FILES);
  // POS-904: the projected script's credential file (the seam moves /etc/postmark-bsky.env here): fixture values only
  writeFileSync(join(root, "postmark-bsky.env"), "BSKY_IDENTIFIER=fixture.test\nBSKY_APP_PASSWORD=not-a-password\n");
  write(fx.office, { "deploy/keep-history.mjs": readFileSync(join(OFFICE, "deploy", "keep-history.mjs"), "utf8") });
  // POS-994: the tick runs the town's mint, verifier and household keys through the
  // office's loader, as the office's pinned copies; the fixture office carries the
  // real loader and pins of THIS town's stubs (its env names no TOWN_PINS_DIR).
  write(fx.office, {
    "src/town-tool.mjs": readFileSync(join(OFFICE, "src", "town-tool.mjs"), "utf8"),
    "src/stamp-verify-pinned.mjs": readFileSync(join(OFFICE, "src", "stamp-verify-pinned.mjs"), "utf8"),
  });
  pinTown(fx.town, join(fx.office, "src", "town-pins"));
  for (const d of [fx.bin, fx.harbor, fx.tmp]) mkdirSync(d, { recursive: true });
  symlinkSync(process.execPath, join(fx.bin, "node"));
  symlinkSync(SH, join(fx.bin, "sh"));   // the tick runs its world step as `sh deploy/office-world-hydrate.sh`
  for (const n of REAL) symlinkSync(which(n), join(fx.bin, n));
  if (realFlock) symlinkSync(which("flock"), join(fx.bin, "flock"));
  else write(fx.bin, { flock: FLOCK_STUB }, 0o755);
  return fx;
}

/** The script under test: the shipped text (or KEEP_BASELINE_REF's), every absolute path moved into the fixture. */
function projected(fx) {
  const ref = process.env.KEEP_BASELINE_REF;
  let text = ref
    ? execFileSync(which("git"), ["-C", OFFICE, "show", `${ref}:deploy/office-keep.sh`], { encoding: "utf8" })
    : readFileSync(join(OFFICE, "deploy", "office-keep.sh"), "utf8");
  for (const [from, to] of [["/srv/postmark-office", fx.office], ["/srv/postmark-harbor", fx.harbor],
    ["/var/www/postmark-panes", fx.panes], ["/tmp/postmark-tick", join(fx.tmp, "postmark-tick")],
    // POS-904: the Bluesky publisher's credential file and state, moved into the fixture (no file there: the step skips)
    ["/etc/postmark-bsky.env", join(fx.root, "postmark-bsky.env")], ["/var/lib/postmark-bsky", join(fx.root, "postmark-bsky")]]) {
    assert.ok(text.includes(from), `the script no longer names ${from}; the seam would miss it`);
    text = text.replaceAll(from, to);
  }
  // every absolute path left on a line the shell runs (comments may name the box's files) is the fixture's
  const code = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n").replaceAll(fx.root, "FIXTURE");
  const left = code.match(/(?<![\w.-])\/(?:srv|var|etc|tmp|usr|opt|home|root)\/[^\s"']*/g);
  assert.equal(left, null, `the projection left an absolute path: ${left}`);
  const out = join(fx.root, "office-keep.sh");
  writeFileSync(out, text);
  return out;
}

function envFor(fx, extra = {}) {
  return {
    ...GIT_ENV,
    PATH: fx.bin, HOME: fx.root, LANG: "C",
    TOWN_CLONE: fx.town, WORLD_CLONE: fx.town, TOWN_LOCK: join(fx.root, "town.lock"),
    OFFICE_KEEP_LOG: join(fx.harbor, "office-keep.jsonl"),
    HOUSEHOLD_KEYS_LOG: join(fx.harbor, "household-keys.jsonl"),
    STUB_CALLS: join(fx.root, "calls.txt"), STUB_HANG_MARK: join(fx.root, "hanging"), STUB_VERIFY_MARK: join(fx.root, "verifying"),
    STUB_ORIGIN: fx.origin, STUB_PUSHED_MARK: join(fx.root, "pushed"),
    ...extra,
  };
}

const run = (fx, extra) => spawnSync(SH, [projected(fx)], { cwd: fx.office, env: envFor(fx, extra), encoding: "utf8", timeout: 120000 });

/** Start the run, wait for the stub named by STUB_HANG to hang, then TERM the whole process group (a stopped unit's cgroup). */
async function runStopped(fx, extra) {
  const child = spawn(SH, [projected(fx)], { cwd: fx.office, env: envFor(fx, extra), detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d; });
  const done = new Promise((ok) => child.on("exit", (code, signal) => ok({ code, signal })));
  for (let i = 0; i < 600 && !existsSync(join(fx.root, "hanging")); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(existsSync(join(fx.root, "hanging")), "the stub never reached its hang");
  await new Promise((r) => setTimeout(r, 200));
  process.kill(-child.pid, "SIGTERM");
  const r = await done;
  return { ...r, stderr };
}

const logText = (fx, name = "office-keep.jsonl") => (existsSync(join(fx.harbor, name)) ? readFileSync(join(fx.harbor, name), "utf8") : "");
const receipts = (fx) => logText(fx).split("\n").filter(Boolean).map((l) => JSON.parse(l));
/** The run's ONE receipt: asserts there is exactly one line, and it is keep-v1. */
function receipt(fx) {
  const lines = logText(fx).split("\n").filter(Boolean);
  assert.equal(lines.length, 1, `exactly one receipt per run; the log holds ${lines.length}`);
  const r = JSON.parse(lines[0]);
  assert.equal(r.v, 1);
  assert.equal(r.kind, "office-keep");
  return r;
}
const calls = (fx) => (existsSync(join(fx.root, "calls.txt")) ? readFileSync(join(fx.root, "calls.txt"), "utf8").trim().split("\n") : []);
/** What each sparks call was told of the tick's verdict (POS-1166: --verified-head). */
const verdicts = (fx) => (existsSync(join(fx.root, "calls.txt.verdict")) ? readFileSync(join(fx.root, "calls.txt.verdict"), "utf8").trim().split("\n") : []);
const status = (fx) => fx.g("-C", fx.town, "status", "--porcelain", "--untracked-files=all").trim();
const published = (fx) => existsSync(join(fx.panes, "live", "published"));
/** No SNAP and no HOLD directory left behind: the cleanup ran after the receipt. */
const tmpLeft = (fx) => readdirSync(fx.tmp);
/** Every step's status as `s` or `s:r`, for one exact comparison. */
const steps = (r) => Object.fromEntries(Object.entries(r.steps).map(([k, v]) => [k, v.r ? `${v.s}:${v.r}` : v.s]));

// The quiet tick with one row owed: everything ok, the switch off.
const GREEN = {
  lock: "ok", pull: "ok", fetch: "ok", registry: "ok", settle: "ok", standing: "ok", gangway: "ok",
  mint: "ok", welcome: "ok", invite: "ok", bugstage: "ok", ballots: "ok", verify: "ok", commit: "ok", push: "ok",
  sync: "ok:switch-off", rollback: "ok:not-needed", sparks: "ok", hearth_joins: "ok", snapshot: "ok", settlements: "ok", carried: "ok", chests: "ok", amends: "ok", drops: "ok", endings: "ok", positions: "ok", rooms: "ok",
  hhkeys: "ok", hhkeys_log: "ok", world: "ok", bluesky: "ok", publish: "ok",
};
const OWED = { STUB_APPEND: "mint row 3" };

test("all green: one receipt, every step ok, source scheduled, the run's own id, and SNAP cleaned after it", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, INVOCATION_ID: "0123456789abcdef0123456789abcdef" });
  assert.equal(r.status, 0, r.stderr);
  const rec = receipt(fx);
  assert.deepEqual(steps(rec), GREEN);
  assert.equal(rec.source, "scheduled");
  assert.equal(rec.run, "0123456789abcdef0123456789abcdef");
  assert.equal(rec.exit, 0);
  assert.equal(Object.hasOwn(rec, "signal"), false);
  assert.deepEqual(tmpLeft(fx), [], "SNAP and HOLD are gone");
  assert.equal(status(fx), "");
  assert.ok(published(fx));
  assert.doesNotMatch(r.stderr, /RECEIPT NOT WRITTEN/);
});

test("the quiet tick (nothing owed): verify, commit, push and sync are ok with the reason no-change", { skip }, () => {
  const fx = fixture();
  const r = run(fx, {});
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, verify: "ok:no-change", commit: "ok:no-change", push: "ok:no-change", sync: "ok:no-change" });
});

test("by-hand: POSTMARK_KEEP_SOURCE=by-hand is recorded; an id the log cannot hold becomes `unnamed`, and the line stays JSON", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { POSTMARK_KEEP_SOURCE: "by-hand", INVOCATION_ID: "x\"},{\"source\":\"scheduled" });
  assert.equal(r.status, 0, r.stderr);
  const rec = receipt(fx);
  assert.equal(rec.source, "by-hand");
  assert.equal(rec.run, "unnamed");
  const odd = fixture();
  run(odd, { POSTMARK_KEEP_SOURCE: "cron" });
  assert.equal(receipt(odd).source, "unknown", "a source the writer does not know is written as unknown, never dropped");
});

// Each soft failure alone: the step's own status, every later step still runs and is ok, one receipt, exit 0.
const SOFT = [
  ["registry", { STUB_FAIL: "registry" }, { registry: "refused:exit:7" }],
  ["settle", { STUB_FAIL: "settle" }, { settle: "refused:exit:7" }],
  ["standing", { STUB_FAIL: "standing" }, { standing: "refused:exit:7" }],
  ["gangway", { STUB_FAIL: "gangway" }, { gangway: "refused:exit:7" }],
  ["welcome (its row still lands, a later success)", { STUB_FAIL: "welcome", STUB_WELCOME: "welcome row 4" }, { welcome: "refused:exit:7" }],
  ["invite", { STUB_FAIL: "invite" }, { invite: "refused:exit:7" }],
  ["bugstage", { STUB_FAIL: "bugstage" }, { bugstage: "refused:exit:7" }],
  ["ballots", { STUB_FAIL: "ballots" }, { ballots: "refused:exit:7" }],
  // POS-1035: the event-sparks pass refused (a completion it could not finish), or met a ledger nobody committed (exit 3)
  ["sparks", { STUB_FAIL: "sparks" }, { sparks: "refused:exit:7" }],
  ["sparks (a ledger with lines nobody committed: skipped, asked again next tick)", { STUB_SPARKS_RC: "3" }, { sparks: "skip:prereq:clean_ledger" }],
  ["sparks (an event due on a red ledger: refused as the mint refuses it)", { STUB_SPARKS_RC: "4" }, { sparks: "refused:ledger-red" }],
  // STAR-237: the Hearth joins refused (a join or a plan it could not finish), or finding the entry pay owed: ok, with the word that says so
  ["hearth_joins", { STUB_FAIL: "hearth_joins" }, { hearth_joins: "refused:exit:7" }],
  ["hearth_joins (a refusal's own exit, here 1)", { STUB_HEARTH_RC: "1" }, { hearth_joins: "refused:exit:1" }],
  ["hearth_joins (the pay is owed, a hand's to make: ok, and the receipt says so)", { STUB_HEARTH_RC: "4" }, { hearth_joins: "ok:owed:hearth_entry" }],
  // a failed run prints no soft-step lines, so carried and amends never ran
  ["settlements", { STUB_FAIL: "settlements" }, { settlements: "refused:exit:7", carried: "notrun", chests: "notrun", amends: "notrun", drops: "notrun", endings: "notrun" }],
  // POS-612: each soft step's failure leaves the run's exit 0 and settlements ok,
  // and is recorded as its own step so the roll-call can alarm on it
  ["carried (non-fatal: settlements stays ok)", { STUB_CARRIED_FAIL: "1" }, { carried: "refused:write-failed" }],
  ["amends (non-fatal: settlements stays ok)", { STUB_AMENDS_FAIL: "1" }, { amends: "refused:write-failed" }],
  // POS-627: the same for the chest stock and the orphaned set-downs
  ["chests (non-fatal: settlements stays ok)", { STUB_CHESTS_FAIL: "1" }, { chests: "refused:write-failed" }],
  ["drops (non-fatal: settlements stays ok)", { STUB_DROPS_FAIL: "1" }, { drops: "refused:write-failed" }],
  // WLD-25: a named creature's ending, the same
  ["endings (non-fatal: settlements stays ok)", { STUB_ENDINGS_FAIL: "1" }, { endings: "refused:write-failed" }],
  ["positions", { STUB_FAIL: "positions" }, { positions: "refused:exit:7" }],
  // POS-1203: the durable rooms pass refused (a write it could not make; asked again next tick), or has nothing it can tell yet (exit 3), and the tick goes on
  ["rooms", { STUB_FAIL: "rooms" }, { rooms: "refused:exit:7" }],
  ["rooms (a write that failed: exit 1, refused, the next tick asks again)", { STUB_ROOMS_RC: "1" }, { rooms: "refused:exit:1" }],
  ["rooms (migration 103 not landed, or no settlement yet: skipped)", { STUB_ROOMS_RC: "3" }, { rooms: "skip:prereq:no_migration" }],
  ["hhkeys (the predicate left no JSON: the append succeeds, the step is refused)", { STUB_FAIL: "hhkeys" }, { hhkeys: "refused:unchecked" }],
  // POS-904: the Bluesky publisher refused (a crash's exit, here 7) is its own refused step, and the tick goes on
  ["bluesky", { STUB_FAIL: "bluesky" }, { bluesky: "refused:exit:7" }],
  // POS-904: not installed (no credential file) is one skip, and nothing runs
  ["bluesky (no credential file: switch-off)", { BSKY_ENV_FILE: "/nonexistent/postmark-bsky.env" }, { bluesky: "skip:switch-off" }],
];
for (const [name, env, expect] of SOFT) {
  test(`soft · ${name}: refused in the receipt, later work runs, one receipt, exit 0`, { skip }, () => {
    const fx = fixture();
    const r = run(fx, { ...OWED, ...env });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(steps(receipt(fx)), { ...GREEN, ...expect });
    assert.ok(published(fx), "the panes still published");
    assert.equal(status(fx), "", "the clone ends clean");
    assert.deepEqual(tmpLeft(fx), []);
  });
}

test("soft · hhkeys_log: the household-keys line cannot be written — write-failed, observable apart from the predicate", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, HOUSEHOLD_KEYS_LOG: join(fx.root, "no-such-dir", "household-keys.jsonl") });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, hhkeys_log: "refused:write-failed" });
  assert.match(r.stderr, /household keys line NOT written/);
});

test("mint · a ledger that arrives red: mint refused ledger-red (exit 0 is not a mint), the passes after it notrun", { skip }, () => {
  const fx = fixture(["row 1", "a line RED since 13:59Z"]);
  const r = run(fx, { ...OWED, STUB_WELCOME: "a welcome" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), {
    ...GREEN, mint: "refused:ledger-red", welcome: "notrun", invite: "notrun", bugstage: "notrun", ballots: "notrun",
    verify: "notrun", commit: "notrun", push: "notrun", sync: "notrun", rollback: "ok:not-needed",
  });
  // POS-1035: the sparks pass runs (nothing is due here, so it judges no ledger; with an event due it refuses a red one, exit 4)
  assert.deepEqual(calls(fx).slice(0, 10), ["registry", "settle", "standing", "gangway", "verify", "sparks_prepare", "sparks", "hearth_prepare", "hearth_joins", "settlements"]);
  assert.deepEqual(verdicts(fx), ["red"], "the sparks hear the plan's red verdict, and verify nothing again under the lock");
  assert.ok(published(fx));
});

test("mint · the plan cannot make its snapshot of the arrival commit: mint refused prep-failed, nothing written, the tick goes on", { skip }, () => {
  const fx = fixture();
  // git refuses ONLY the plan's snapshot clone (POS-1166: SNAP/work); every other call is the real one
  unlinkSync(join(fx.bin, "git"));
  write(fx.bin, { git: `#!/bin/sh\nif [ "$1" = clone ] && [ -n "$STUB_SNAPSHOT_FAIL" ]; then for a in "$@"; do last="$a"; done; case "$last" in */work) exit 1;; esac; fi\nexec ${which("git")} "$@"\n` }, 0o755);
  const head = fx.g("-C", fx.town, "rev-parse", "HEAD");
  const r = run(fx, { ...OWED, STUB_SNAPSHOT_FAIL: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), {
    ...GREEN, mint: "refused:prep-failed", welcome: "notrun", invite: "notrun", bugstage: "notrun", ballots: "notrun",
    verify: "notrun", commit: "notrun", push: "notrun", sync: "notrun", rollback: "ok:not-needed",
  });
  assert.equal(calls(fx).includes("mint"), false, "nothing was minted without an arrival copy");
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD"), head);
  assert.equal(status(fx), "");
  assert.ok(published(fx));
});

test("mint · the mint itself fails: mint-failed, nothing after it in the pass, and the shared clone never held its row (POS-1166)", { skip }, () => {
  const fx = fixture();
  const head = fx.g("-C", fx.town, "rev-parse", "HEAD");
  const r = run(fx, { ...OWED, STUB_FAIL: "mint" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), {
    ...GREEN, mint: "refused:mint-failed", welcome: "notrun", invite: "notrun", bugstage: "notrun", ballots: "notrun",
    verify: "notrun", commit: "notrun", push: "notrun", sync: "notrun", rollback: "ok:not-needed",
  });
  assert.equal(status(fx), "", "the appended row was only ever in the plan's snapshot");
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD"), head);
  assert.ok(published(fx));
});

// POS-994 (Truey's review of #1065, findings 4 and 7): a pin stop is named as one in
// the receipt (town-pin-mismatch), never as a red ledger or a failed mint.
const unreviewed = (fx, file) => {
  write(fx.town, { [file]: readFileSync(join(fx.town, file), "utf8") + "// a town change the office has not reviewed\n" });
  fx.g("-C", fx.town, "commit", "-qam", "an unreviewed change");
  fx.g("-C", fx.town, "push", "-q");
};

test("mint · POS-994: the town's verifier is not the pinned copy: the arrival check stops by name, mint refused town-pin-mismatch, not ledger-red", { skip }, () => {
  const fx = fixture();
  unreviewed(fx, "tools/stamp-verify.mjs");
  const r = run(fx, { ...OWED, STUB_WELCOME: "a welcome" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), {
    ...GREEN, mint: "refused:town-pin-mismatch", welcome: "notrun", invite: "notrun", bugstage: "notrun", ballots: "notrun",
    verify: "notrun", commit: "notrun", push: "notrun", sync: "notrun", rollback: "ok:not-needed",
  });
  assert.match(r.stderr, /the town's code is not the office's pinned copy/);
  assert.equal(calls(fx).includes("verify"), false, "the town's verifier never ran");
});

test("mint · POS-994: the town's mint is not the pinned copy: mint refused town-pin-mismatch, never mint-failed, nothing minted", { skip }, () => {
  const fx = fixture();
  unreviewed(fx, "tools/stamp-mint.mjs");
  const r = run(fx, { ...OWED });
  assert.equal(r.status, 0, r.stderr);
  const s = steps(receipt(fx));
  assert.equal(s.mint, "refused:town-pin-mismatch");
  assert.equal(s.welcome, "notrun");
  assert.match(s.rollback, /^ok:/);
  assert.equal(calls(fx).includes("mint"), false, "the town's mint never ran");
  assert.equal(status(fx), "");
});

// Truey's re-read of #1065 (finding 2): the household-keys predicate's pin stop is
// named as one in the receipt, apart from a predicate that left no JSON.
test("hhkeys · POS-994: the town's household-keys is not the pinned copy: hhkeys refused town-pin-mismatch, never unchecked; the line still lands", { skip }, () => {
  const fx = fixture();
  unreviewed(fx, "tools/household-keys.mjs");
  const r = run(fx, { ...OWED });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, hhkeys: "refused:town-pin-mismatch" });
  assert.equal(calls(fx).includes("hhkeys"), false, "the town's predicate never ran");
  const line = JSON.parse(readFileSync(join(fx.harbor, "household-keys.jsonl"), "utf8").trim().split("\n").pop());
  assert.equal(line.checked, false, "a predicate the pin stopped is a line that says it did not run");
  assert.match(line.error, /tools\/household-keys\.mjs is not the copy the office pinned/);
});

// Truey's re-read of #1065 (finding 4): an arrival check the office could not
// prepare (here, pins that carry no public key) is the office's defect, named
// prep-failed, never a red ledger.
test("mint · POS-994: the office's pins carry no public key: the arrival check exits 2, mint refused prep-failed, not ledger-red", { skip }, () => {
  const fx = fixture();
  rmSync(join(fx.office, "src", "town-pins", "tools", "stamp-pubkey.pem"));
  const r = run(fx, { ...OWED, STUB_WELCOME: "a welcome" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), {
    ...GREEN, mint: "refused:prep-failed", welcome: "notrun", invite: "notrun", bugstage: "notrun", ballots: "notrun",
    verify: "notrun", commit: "notrun", push: "notrun", sync: "notrun", rollback: "ok:not-needed",
  });
  assert.match(r.stderr, /the office could not prepare the arrival check/);
  assert.doesNotMatch(r.stderr, /the ledger arrived red/);
  assert.equal(calls(fx).includes("verify"), false, "the town's verifier never ran");
});

test("mint · the verify after the write is red: verify-red, nothing landed, and the shared clone never held it (POS-1166)", { skip }, () => {
  const fx = fixture();
  const head = fx.g("-C", fx.town, "rev-parse", "HEAD");
  const r = run(fx, { ...OWED, STUB_WELCOME: "a welcome the verify refuses: RED" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), {
    ...GREEN, verify: "refused:verify-red", commit: "notrun", push: "notrun", sync: "notrun", rollback: "ok:not-needed",
  });
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD"), head);
  assert.equal(status(fx), "");
  assert.doesNotMatch(r.stderr, /mint catch-up ROLLED BACK/, "nothing to roll back: the red bytes were only in the plan's snapshot");
  // the sparks keep the ARRIVAL's green verdict: the arrival commit was verified whole, and the rejected bytes never landed on it
  assert.deepEqual(verdicts(fx), [head.trim()]);
});

test("mint · the landing's roll-back itself fails: rollback refused rollback-failed, and the tick still finishes", { skip }, () => {
  const fx = fixture();
  try {
    const r = run(fx, { ...OWED, STUB_FREEZE_LEDGER: "1" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(steps(receipt(fx)), {
      ...GREEN, commit: "refused:commit-failed", push: "notrun", sync: "notrun", rollback: "refused:rollback-failed",
      sparks: "skip:prereq:clean_ledger", // the ledger was left holding lines nobody committed: no completion signs onto it
      hearth_joins: "refused:prereq:clean_clone", // POS-1327: nor is a Hearth plan read for a view that is not a commit
    });
    assert.match(r.stderr, /ROLL-BACK FAILED/);
    assert.ok(published(fx));
  } finally { execFileSync(which("chmod"), ["-R", "u+w", join(fx.town, "WHITE_PAGES")]); }
});

test("mint · the commit is refused: commit-failed, the landing rolled back, push and sync notrun", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, STUB_REJECT_COMMIT: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, commit: "refused:commit-failed", push: "notrun", sync: "notrun", rollback: "ok:rolled-back" });
  assert.equal(status(fx), "");
});

test("mint · the push fails AFTER the commit: commit ok, push refused, the commit unmade to the head it was made on (POS-1030), sync notrun", { skip }, () => {
  const fx = fixture();
  const pushed = fx.g("-C", fx.origin, "rev-parse", "main");
  const r = run(fx, { ...OWED, STUB_REJECT_PUSH: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD"), pushed, "the unlanded commit is unmade: the clone is back where it arrived");
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, push: "refused:push-failed", sync: "notrun", rollback: "ok:unmade" });
  assert.equal(fx.g("-C", fx.origin, "rev-parse", "main"), pushed, "origin did not move");
  assert.equal(status(fx), "");
  assert.equal(unlandedRecord(fx), null, "nothing is left to settle");
});

test("mint · STAMP_LINES=store: the store's mint and the sync are recorded; a failed sync is sync-failed", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { STAMP_LINES: "store", STUB_APPEND: "store row 3", STUB_WELCOME: "welcome row 4" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, sync: "ok" });
  assert.ok(calls(fx).includes("mint-run"));
  const bad = fixture();
  const r2 = run(bad, { STAMP_LINES: "store", STUB_APPEND: "store row 3", STUB_WELCOME: "welcome row 4", STUB_FAIL: "sync" });
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(steps(receipt(bad)), { ...GREEN, sync: "refused:sync-failed" });
  const failed = fixture();
  run(failed, { STAMP_LINES: "store", STUB_APPEND: "store row 3", STUB_FAIL: "mint-run" });
  assert.equal(steps(receipt(failed)).mint, "refused:mint-failed");
});

// POS-1309: the bypass this closes. With the switch on and NO mint owed, the welcome pass's line used to be committed raw by the
// shell, pushed, and recorded in the store only by a --sync after the push. Now it lands through the store's own landing (--land,
// whose plan names the head it decided against), and the raw commit is the switch-off road only. CAN-FAIL FLIP: put back the
// `! grep -q '"appended":0'` condition on the store landing (the trail loses "land", and the origin's commit is the shell's).
test("mint · POS-1309 · STAMP_LINES=store, no mint owed: the welcome pass's line lands through the store's landing, never a raw commit", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { STAMP_LINES: "store", STUB_WELCOME: "welcome row 4" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(calls(fx).includes("land"), `the store's landing ran: ${calls(fx).join(" ")}`);
  assert.equal(fx.g("-C", fx.origin, "log", "-1", "--format=%s", "main").trim(), "mint: store pass", "the commit on the town's main is the landing's, not the shell's raw 'mint: tick pass'");
  assert.match(fx.g("-C", fx.origin, "show", "main:WHITE_PAGES/stamp-ledger.md"), /welcome row 4/);
  const rec = steps(receipt(fx));
  assert.deepEqual([rec.commit, rec.push, rec.sync], ["ok", "ok", "ok"]);
});

// POS-1309 (the FIX of 82c668a5, F2): the landing's exit 5, LANDED and NOT recorded by the store, is its own branch. The tick's
// lines are on the town (never re-planned, never paid again), the receipt says the recording failed (`sync refused unconfirmed`)
// even after the recovery sync records them, and the tick's mint handler names it as landed: never the green receipt, never
// the "overtaken" or "refused" of a landing that did not happen, and never "the town clone holds nothing of it". The mint pass
// stays non-fatal (the tick's exit is 0, as for any mint failure): the receipt is the record. CAN-FAIL FLIP: drop the
// `land_rc -eq 5` branch (it reads `commit refused mint-failed`).
test("mint · POS-1309 · STAMP_LINES=store: a landing that LANDED and was not recorded (exit 5) is said so in the receipt and the log, and recovered by the sync", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { STAMP_LINES: "store", STUB_WELCOME: "welcome row 4", STUB_LAND_UNRECORDED: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /mint catch-up LANDED, NOT RECORDED — the store is behind/);
  assert.match(r.stderr, /the recovery sync recorded the landed lines/);
  assert.match(r.stderr, /mint catch-up LANDED, NOT RECORDED \(non-fatal\) — its lines are on the town/);
  assert.doesNotMatch(r.stderr, /the town clone holds nothing of it/, "never the words of a landing that did not happen");
  const trail = calls(fx);
  assert.ok(trail.indexOf("land") !== -1 && trail.indexOf("sync") > trail.indexOf("land"), `the landing, then the recovery sync: ${trail.join(" ")}`);
  assert.match(fx.g("-C", fx.origin, "show", "main:WHITE_PAGES/stamp-ledger.md"), /welcome row 4/, "the tick's line is on the town");
  const rec = steps(receipt(fx));
  assert.deepEqual([rec.commit, rec.push, rec.sync], ["ok", "ok", "refused:unconfirmed"]);
});

// POS-1309: a store-mode candidate with no store plan is refused, never committed raw (the prepare wrote none)
test("mint · POS-1309 · STAMP_LINES=store and no store plan: nothing is committed raw, and the receipt says the prepare failed", { skip }, () => {
  const fx = fixture();
  const before = fx.g("-C", fx.origin, "rev-parse", "main").trim();
  const r = run(fx, { STAMP_LINES: "store", STUB_WELCOME: "welcome row 4", STUB_PLAN_EMPTY: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /mint catch-up NOT LANDED — STAMP_LINES=store and this tick has no store plan/);
  assert.equal(fx.g("-C", fx.origin, "rev-parse", "main").trim(), before, "nothing reached the town");
  assert.ok(!calls(fx).includes("land"), "no landing without a plan");
  assert.equal(steps(receipt(fx)).commit, "refused:prep-failed");
});

// ── POS-1030: THE TICK'S LOST PUSH NEVER WEDGES THE CLONE ───────────────────
//
// 2026-11-13 15:24Z: the tick minted two owed bug-stage payments (2 → little-bird, 3 → wayward-archivist),
// committed them, and lost its push race to the Bug Catcher. The commit stayed in the clone ahead of main,
// every later tick's `pull --ff-only` refused, and the clone was wedged until a hand reset it at 16:02Z.
// Each test below runs two ticks where the incident needed a hand between them: the first loses (or cannot
// confirm) its push, and the second must land each owed payment once, on main's tail, beside the other
// writer's line. KEEP_BASELINE_REF=<the train's sha> is the control: the train's script leaves the clone
// diverged (the first assertion each test makes), and its next tick's pull refuses.

const PAYMENTS = { STUB_OWED: "2 → little-bird|3 → wayward-archivist" };
const ORIGIN_LEDGER = (fx) => fx.g("-C", fx.origin, "show", `main:${LEDGER}`).split("\n").filter(Boolean);
const ledgerOf = (fx) => readFileSync(join(fx.town, LEDGER), "utf8");
/** The clone against the town's main, after a fresh fetch: how many commits it holds that main does not, and the reverse. */
function divergence(fx) {
  fx.g("-C", fx.town, "fetch", "-q", "origin");
  const [behind, ahead] = fx.g("-C", fx.town, "rev-list", "--left-right", "--count", "origin/main...HEAD").trim().split(/\s+/).map(Number);
  return { ahead, behind };
}
/** The tick's record of a mint commit not yet known to have landed (office-keep.sh § the tick's own unlanded commit), or null. */
function unlandedRecord(fx) {
  const p = join(fx.town, ".git", "office-keep-unlanded");
  return existsSync(p) ? readFileSync(p, "utf8").trim() : null;
}
/** Another writer lands a chained line on the town's main from its own clone, between two ticks. */
function otherWriterLands(fx, row) {
  const w = join(fx.root, `other-${++seq}`);
  fx.g("clone", "-q", fx.origin, w);
  const held = readFileSync(join(w, LEDGER), "utf8").split("\n").filter(Boolean);
  writeFileSync(join(w, LEDGER), `${held.join("\n")}\n${row} after:${held[held.length - 1]}\n`);
  fx.g("-C", w, "commit", "-qam", "bugcatcher: another writer's line");
  fx.g("-C", w, "push", "-q");
}
/** The git the tick runs, with the box's network faults on demand: a push whose acknowledgement is lost after the remote took it, a fetch that fails once a push was tried, a push that hangs, and another writer committing on top just before the push. */
function gitWithFaults(fx) {
  unlinkSync(join(fx.bin, "git"));
  write(fx.bin, { git: `#!/bin/sh
real=${JSON.stringify(which("git"))}
sub="$1"; [ "$1" = "-C" ] && sub="$3"
if [ "$sub" = fetch ] && [ -n "$STUB_FETCH_FAIL_AFTER_PUSH" ] && [ -f "$STUB_PUSHED_MARK" ]; then echo "fatal: stub: the network is down" >&2; exit 128; fi
if [ "$sub" = push ]; then
  if [ -n "$STUB_PUSH_HANG" ]; then echo x >> "$STUB_HANG_MARK"; sleep 20; fi
  if [ -n "$STUB_PUSH_ON_TOP" ]; then "$real" commit -q --allow-empty -m "another writer's commit, on top"; fi
  "$real" "$@"; rc=$?
  echo pushed >> "$STUB_PUSHED_MARK"
  if [ -n "$STUB_PUSH_ACK_LOST" ]; then echo "fatal: stub: the remote end hung up unexpectedly" >&2; exit 128; fi
  exit $rc
fi
exec "$real" "$@"
` }, 0o755);
}
const NOTHING_OWED = { verify: "ok:no-change", commit: "ok:no-change", push: "ok:no-change", sync: "ok:no-change" };

test("POS-1030 · a push that loses its race: the tick's own commit is unmade, and the next tick lands each owed payment once, beside the other writer's line", { skip }, () => {
  const fx = fixture();
  const arrived = fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
  const r1 = run(fx, { ...PAYMENTS, STUB_OTHER_WRITER: "the bug catcher's line" });
  assert.equal(r1.status, 0, r1.stderr);
  assert.deepEqual(divergence(fx), { ahead: 0, behind: 1 }, "the clone holds nothing the town's main does not: it is behind, never diverged");
  assert.deepEqual(steps(receipts(fx)[0]), { ...GREEN, push: "refused:push-failed", sync: "notrun", rollback: "ok:unmade" });
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD").trim(), arrived, "unmade to the head the pass was made on");
  assert.equal(status(fx), "");
  assert.equal(unlandedRecord(fx), null);
  assert.match(r1.stderr, /PUSH LOST .* UNMADE/);
  assert.deepEqual(ORIGIN_LEDGER(fx), ["row 1", "row 2", "the bug catcher's line after:row 2"], "the other writer's line stands, and none of the tick's");

  const r2 = run(fx, PAYMENTS);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(steps(receipts(fx)[1]), GREEN, "the next tick pulls, mints and lands as any green tick");
  assert.deepEqual(ORIGIN_LEDGER(fx), [
    "row 1", "row 2", "the bug catcher's line after:row 2",
    "2 → little-bird after:the bug catcher's line after:row 2",
    "3 → wayward-archivist after:2 → little-bird after:the bug catcher's line after:row 2",
  ], "each owed payment once, decided again on main's new tail, never the old commit rebased");
  assert.deepEqual(divergence(fx), { ahead: 0, behind: 0 });
});

test("POS-1030 · a push the remote took but whose answer was lost: the push is done, and nothing is minted again", { skip }, () => {
  const fx = fixture();
  gitWithFaults(fx);
  const r1 = run(fx, { ...PAYMENTS, STUB_PUSH_ACK_LOST: "1" });
  assert.equal(r1.status, 0, r1.stderr);
  assert.deepEqual(divergence(fx), { ahead: 0, behind: 0 });
  assert.deepEqual(steps(receipts(fx)[0]), { ...GREEN, push: "ok:landed-unacked" }, "local failure is not proof that nothing landed");
  assert.equal(unlandedRecord(fx), null);
  const landed = ORIGIN_LEDGER(fx);
  assert.equal(landed.length, 4);

  const r2 = run(fx, PAYMENTS);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(steps(receipts(fx)[1]), { ...GREEN, ...NOTHING_OWED }, "the next tick owes nothing");
  assert.deepEqual(ORIGIN_LEDGER(fx), landed, "no payment twice");
});

test("POS-1030 · a lost push that cannot be confirmed is KEPT, and the next tick settles it before its pull: unmade, then each payment once", { skip }, () => {
  const fx = fixture();
  gitWithFaults(fx);
  const arrived = fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
  const r1 = run(fx, { ...PAYMENTS, STUB_REJECT_PUSH: "1", STUB_FETCH_FAIL_AFTER_PUSH: "1" });
  assert.equal(r1.status, 0, r1.stderr);
  // POS-1327: the Hearth plans nothing onto a clone holding a commit not known to have landed (the sizing's acceptance rule)
  assert.deepEqual(steps(receipts(fx)[0]), { ...GREEN, push: "refused:push-failed", sync: "notrun", rollback: "refused:unconfirmed", hearth_joins: "refused:prereq:clean_clone" });
  const kept = fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD^").trim(), arrived, "the uncertain commit is kept, on the head it was made on");
  assert.equal(unlandedRecord(fx), `${kept} ${arrived}`, "and recorded as the tick's");
  assert.match(r1.stderr, /PUSH NOT CONFIRMED \(unconfirmed\)/);

  otherWriterLands(fx, "the bug catcher's line");
  const r2 = run(fx, PAYMENTS);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(steps(receipts(fx)[1]), { ...GREEN, pull: "ok:unmade" });
  assert.equal(unlandedRecord(fx), null);
  assert.deepEqual(ORIGIN_LEDGER(fx), [
    "row 1", "row 2", "the bug catcher's line after:row 2",
    "2 → little-bird after:the bug catcher's line after:row 2",
    "3 → wayward-archivist after:2 → little-bird after:the bug catcher's line after:row 2",
  ]);
  assert.deepEqual(divergence(fx), { ahead: 0, behind: 0 });
});

test("POS-1030 · a push that landed but could not be confirmed is kept, and the next tick finds it on main: nothing is minted again", { skip }, () => {
  const fx = fixture();
  gitWithFaults(fx);
  const r1 = run(fx, { ...PAYMENTS, STUB_PUSH_ACK_LOST: "1", STUB_FETCH_FAIL_AFTER_PUSH: "1" });
  assert.equal(r1.status, 0, r1.stderr);
  // POS-1327: the Hearth plans nothing onto a clone holding a commit not known to have landed (the sizing's acceptance rule)
  assert.deepEqual(steps(receipts(fx)[0]), { ...GREEN, push: "refused:push-failed", sync: "notrun", rollback: "refused:unconfirmed", hearth_joins: "refused:prereq:clean_clone" });
  const landed = ORIGIN_LEDGER(fx);
  assert.equal(landed.length, 4, "the remote took it");

  const r2 = run(fx, PAYMENTS);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(steps(receipts(fx)[1]), { ...GREEN, ...NOTHING_OWED, pull: "ok:landed-unacked" });
  assert.equal(unlandedRecord(fx), null);
  assert.deepEqual(ORIGIN_LEDGER(fx), landed, "no payment twice");
  assert.deepEqual(divergence(fx), { ahead: 0, behind: 0 });
});

test("POS-1030 · another writer's commit on top of the unlanded one is never taken away: kept, named, and no new line is signed onto it", { skip }, () => {
  const fx = fixture();
  gitWithFaults(fx);
  const r1 = run(fx, { ...PAYMENTS, STUB_REJECT_PUSH: "1", STUB_PUSH_ON_TOP: "1" });
  assert.equal(r1.status, 0, r1.stderr);
  assert.deepEqual(steps(receipts(fx)[0]), { ...GREEN, push: "refused:push-failed", sync: "notrun", rollback: "refused:moved", hearth_joins: "refused:prereq:clean_clone" });
  assert.equal(fx.g("-C", fx.town, "log", "-1", "--format=%s").trim(), "another writer's commit, on top", "the other writer's commit stands");
  const ledger = ledgerOf(fx);

  const r2 = run(fx, PAYMENTS);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(steps(receipts(fx)[1]), {
    ...GREEN, mint: "refused:prereq:unlanded", welcome: "notrun", invite: "notrun", bugstage: "notrun", ballots: "notrun",
    verify: "notrun", commit: "notrun", push: "notrun", sync: "notrun",
    hearth_joins: "refused:prereq:clean_clone", // POS-1327: nor is a Hearth join planned onto it
  });
  assert.equal(ledgerOf(fx), ledger, "nothing appended onto a tail main may never hold");
  assert.match(r2.stderr, /could not be settled \(moved\): it is KEPT/);
});

test("POS-1030 · STAMP_LINES=store: a landing that loses its push race lands nothing; its commit is unmade and the clone is back where it arrived (POS-1166)", { skip }, () => {
  const fx = fixture();
  const arrived = fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
  const r = run(fx, { STAMP_LINES: "store", STUB_APPEND: "store row 3", STUB_WELCOME: "welcome row 4", STUB_OTHER_WRITER: "the bug catcher's line" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(divergence(fx), { ahead: 0, behind: 1 });
  assert.deepEqual(steps(receipts(fx)[0]), { ...GREEN, commit: "refused:moved", push: "notrun", sync: "notrun", rollback: "ok:rolled-back" });
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD").trim(), arrived, "unmade: the clone stands where it arrived");
  assert.equal(status(fx), "", "and clean");
  assert.deepEqual(ORIGIN_LEDGER(fx), ["row 1", "row 2", "the bug catcher's line after:row 2"], "the other writer's line stands, and nothing of the tick's: its rows re-derive next tick");
  assert.equal(calls(fx).includes("sync"), false, "the store is not told of lines main does not hold");
});

test("POS-1030 · a tick stopped between its commit and its push leaves the record, and the next tick settles it", { skip }, async () => {
  const fx = fixture();
  gitWithFaults(fx);
  const arrived = fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
  const r1 = await runStopped(fx, { ...PAYMENTS, STUB_PUSH_HANG: "1" });
  assert.equal(r1.code, 143, r1.stderr);
  const kept = fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
  assert.equal(unlandedRecord(fx), `${kept} ${arrived}`, "the commit was recorded before the push began");

  otherWriterLands(fx, "the bug catcher's line");
  const r2 = run(fx, PAYMENTS);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(steps(receipts(fx)[1]), { ...GREEN, pull: "ok:unmade" });
  assert.equal(ORIGIN_LEDGER(fx).filter((l) => l.startsWith("2 → little-bird")).length, 1);
  assert.deepEqual(divergence(fx), { ahead: 0, behind: 0 });
});

test("fatal · the pull fails: the tick fails with git's code, and its receipt says pull refused and nothing after it ran", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { TOWN_CLONE: join(fx.root, "not-a-clone") });
  assert.notEqual(r.status, 0);
  const rec = receipt(fx);
  assert.equal(rec.exit, r.status, "the receipt carries the tick's own exit");
  const s = steps(rec);
  assert.equal(s.lock, "ok");
  assert.equal(s.pull, `refused:exit:${r.status}`);
  for (const id of ["fetch", "registry", "mint", "snapshot", "settlements", "hhkeys", "publish"]) assert.equal(s[id], "notrun", id);
  assert.equal(published(fx), false);
  assert.deepEqual(tmpLeft(fx), []);
});

test("fatal · the town lock is not taken: lock refused, exit kept", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { STUB_LOCK_WORK_FAIL: "1" });
  assert.equal(r.status, 1);
  const s = steps(receipt(fx));
  assert.equal(s.lock, "refused:exit:1");
  assert.equal(s.pull, "notrun");
});

test("fatal · the panes publish fails: publish refused, the tick fails as before, the receipt is still written", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, STUB_FAIL: "publish" });
  assert.equal(r.status, 7);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, publish: "refused:exit:7" });
  assert.equal(receipts(fx)[0].exit, 7);
});

test("TERM while a step runs: one receipt, exit 143, signal TERM, the step and everything after it notrun", { skip }, async () => {
  const fx = fixture();
  const r = await runStopped(fx, { ...OWED, STUB_HANG: "settle" });
  assert.equal(r.code, 143, r.stderr);
  const rec = receipt(fx);
  assert.equal(rec.signal, "TERM");
  assert.equal(rec.exit, 143);
  const s = steps(rec);
  assert.deepEqual([s.lock, s.pull, s.fetch, s.registry], ["ok", "ok", "ok", "ok"]);
  for (const id of ["settle", "mint", "snapshot", "publish"]) assert.equal(s[id], "notrun", id);
  assert.deepEqual(tmpLeft(fx), [], "SNAP removed after the receipt");
});

test("TERM while the landing is armed: the roll-back is never reported as not needed, and the clone is put back", { skip }, async () => {
  const fx = fixture();
  const head = fx.g("-C", fx.town, "rev-parse", "HEAD");
  const r = await runStopped(fx, { STAMP_LINES: "store", STUB_APPEND: "store row 3", STUB_HANG: "land", STUB_WELCOME: "welcome row 4" });
  assert.equal(r.code, 143, r.stderr);
  const s = steps(receipt(fx));
  assert.equal(s.mint, "ok");
  assert.ok(["ok:rolled-back", "notrun"].includes(s.rollback), `rollback reads ${s.rollback}`);
  // the landing's own trap puts the clone back (POS-295), whatever the receipt caught of it
  for (let i = 0; i < 100 && status(fx) !== ""; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(status(fx), "");
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD"), head);
});

test("POS-1166 · TERM during the plan (off the lock) leaves the shared clone exactly as it arrived: nothing armed, nothing to put back", { skip }, async () => {
  const fx = fixture();
  const head = fx.g("-C", fx.town, "rev-parse", "HEAD");
  const r = await runStopped(fx, { ...OWED, STUB_HANG: "welcome", STUB_WELCOME: "welcome row 4" });
  assert.equal(r.code, 143, r.stderr);
  const s = steps(receipt(fx));
  assert.equal(s.mint, "ok");
  assert.equal(s.rollback, "ok:not-needed", "the plan never writes the shared clone");
  assert.equal(status(fx), "");
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD"), head);
});

test("receipt failures are loud and change nothing: the receipt lock not free, its directory missing, the log unwritable", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, STUB_LOCK_RECEIPT_FAIL: "1" });
  assert.equal(r.status, 0, "the tick's exit is its own");
  assert.equal(logText(fx), "", "no receipt");
  assert.match(r.stderr, /RECEIPT NOT WRITTEN — the receipt log's lock was not free within 20 s/);
  assert.ok(published(fx));

  const gone = fixture();
  const r2 = run(gone, { ...OWED, OFFICE_KEEP_LOG: join(gone.root, "no-such-dir", "office-keep.jsonl") });
  assert.equal(r2.status, 0);
  assert.match(r2.stderr, /RECEIPT NOT WRITTEN — .*office-keep\.jsonl\.lock could not be opened/);

  const dir = fixture();
  mkdirSync(join(dir.harbor, "office-keep.jsonl"));
  const r3 = run(dir, { ...OWED });
  assert.equal(r3.status, 0);
  assert.match(r3.stderr, /keep-history: .*EISDIR/);
  assert.match(r3.stderr, /RECEIPT NOT WRITTEN to .*the tick's work is unaffected/);

  // and a fatal tick keeps its fatal exit when its receipt also fails
  const both = fixture();
  const r4 = run(both, { STUB_LOCK_RECEIPT_FAIL: "1", TOWN_CLONE: join(both.root, "not-a-clone") });
  assert.notEqual(r4.status, 0);
  assert.match(r4.stderr, /RECEIPT NOT WRITTEN/);
  for (const f of [fx, gone, dir, both]) assert.deepEqual(tmpLeft(f), []);
});

test("overlapping finishers (the real flock): six ticks finishing at once into one log lose no receipt", { skip: skip || (!which("flock") && "no flock here") }, async () => {
  const runs = Array.from({ length: 6 }, () => fixture(["row 1"], { realFlock: true }));
  const shared = join(runs[0].harbor, "shared.jsonl");
  const ids = runs.map((_, i) => `overlap-${i}`);
  const results = await Promise.all(runs.map((fx, i) => new Promise((ok) => {
    const c = spawn(SH, [projected(fx)], { cwd: fx.office, env: envFor(fx, { OFFICE_KEEP_LOG: shared, INVOCATION_ID: ids[i] }), stdio: "ignore" });
    c.on("exit", (code) => ok(code));
  })));
  assert.deepEqual(results, [0, 0, 0, 0, 0, 0]);
  const lines = readFileSync(shared, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.run).sort(), [...ids].sort(), "every run's receipt, once");
});

// ── POS-1166: A RESIDENT'S WRITE NEVER WAITS ON A WHOLE-LEDGER VERIFY ────────
//
// Rei's supper-walk request timed out behind the keep tick, which held town.lock through two full verifies (57–70 s on the
// box). The tick now verifies its own snapshot of the arrival commit off the lock and retakes the lock only to land that exact
// candidate on an unchanged view. Each test below runs the REAL flock with a deliberately slow verifier (STUB_VERIFY_MS) and a
// competitor taking the town lock the way a resident's write does, `flock -w 1`, while the verifier runs.
// KEEP_BASELINE_REF=a802d6a6 (main before this change) is the control: the old script verifies inside the lock, and the
// competitor's flock refuses (the first assertion each test makes).
const SLOW_MS = 3000;
const flockSkip = skip || (!which("flock") && "no flock here");
/** The tick's two hold lines, in ms: { arrival, landing }. */
function holds(stderr) {
  const at = (n) => Number(stderr.match(new RegExp(`town lock held (\\d+) ms \\(${n}\\)`))?.[1] ?? NaN);
  return { arrival: at("arrival"), landing: at("landing") };
}
/** Every hold line the tick printed, raw, for an assertion's evidence (POS-1166): a missing line, a `?` (unmeasured) and a negative figure read differently here. */
const holdLines = (stderr) => String(stderr).split("\n").filter((l) => /town lock held/.test(l)).join("\n") || "(no hold line was captured)";
/** Start the tick with the slow verifier, wait for the verifier to begin, then run `script` under `flock -w 1` on the town lock. */
async function whileVerifying(fx, extra, script) {
  const child = spawn(SH, [projected(fx)], { cwd: fx.office, env: envFor(fx, { STUB_VERIFY_MS: String(SLOW_MS), ...extra }), stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  let finished = false;
  child.stderr.on("data", (d) => { stderr += d; });
  // `close`, not `exit`: the child's stderr pipe can still hold lines when it has exited, and the hold lines the assertions read are on it
  const done = new Promise((ok) => child.on("close", (code) => { finished = true; ok(code); }));
  for (let i = 0; i < 1500 && !existsSync(join(fx.root, "verifying")); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(existsSync(join(fx.root, "verifying")), "the tick's verifier never began");
  // elapsed time here is monotonic (performance.now), never the calendar: a stepped wall clock must not move a waited or during-verify figure
  const began = performance.now();
  const c = spawnSync(which("flock"), ["-w", "1", join(fx.root, "town.lock"), SH, "-c", script], {
    env: { ...process.env, ...GIT_ENV, TOWN: fx.town }, encoding: "utf8",
  });
  const waited = Math.round(performance.now() - began);
  const competitor = { status: c.status, stderr: c.stderr, waited, duringVerify: !finished && waited < SLOW_MS };
  return { code: await done, stderr, competitor };
}
// A resident-style write: a letter committed to the shared clone and pushed, under the town lock.
const RESIDENT_WRITE = `cd "$TOWN" && mkdir -p WHITE_PAGES/a-room && echo "a supper-walk letter" > WHITE_PAGES/a-room/letter.md && git add -A && git commit -qm "a resident's letter" && git push -q`;

test("POS-1166 · a slow full verifier runs while a resident's lock user proceeds; both holds stay under the verify time, and the verified head is the sparks'", { skip: flockSkip }, async (t) => {
  const fx = fixture(["row 1", "row 2"], { realFlock: true });
  const r = await whileVerifying(fx, { ...OWED, STUB_WELCOME: "welcome row 4" }, "true");
  assert.equal(r.competitor.status, 0, `the competitor's flock -w 1 was refused while the tick verified: ${r.competitor.stderr}`);
  assert.ok(r.competitor.duringVerify, `the competitor had the lock within ${r.competitor.waited} ms, while the verifier ran`);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), GREEN, "both verifies ran in full, and the tick landed as any green tick");
  assert.equal(calls(fx).filter((c) => c === "verify").length, 2, "the arrival verify and the strict verify after the write, both off the lock");
  // the store's registry, carried: both verifies, run from the plan's snapshot through the office's pinned loader, were handed
  // the one registry file the arrival wrote under the lock
  const registries = readFileSync(join(fx.root, "calls.txt.registry"), "utf8").trim().split("\n");
  assert.equal(registries.length, 2, registries.join("\n"));
  for (const r of registries) assert.match(r, new RegExp(`^${fx.tmp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/postmark-tick\\.[^/]+/registry\\.json$`));
  const h = holds(r.stderr);
  t.diagnostic(`competitor waited ${r.competitor.waited} ms; town lock held ${h.arrival} ms (arrival), ${h.landing} ms (landing); each verify ${SLOW_MS} ms`);
  assert.ok(Number.isFinite(h.arrival) && Number.isFinite(h.landing), `both holds were measured and printed:\n${holdLines(r.stderr)}`);
  assert.ok(h.arrival < SLOW_MS && h.landing < SLOW_MS, `no hold spans a verify: ${JSON.stringify(h)}\n${holdLines(r.stderr)}`);
  assert.deepEqual(ORIGIN_LEDGER(fx), ["row 1", "row 2", "mint row 3", "welcome row 4"]);
  assert.deepEqual(verdicts(fx), [fx.g("-C", fx.town, "rev-parse", "HEAD").trim()], "the sparks are told the landed head, which the plan verified whole");
  assert.equal(status(fx), "");
});

// ── POS-1166, the hold-duration instrument ───────────────────────────────────────────────────────────────────────────────
// The repeated own-test reds were a hold line the test could not parse (a negative figure, or no line). The instrument is the
// kernel's monotonic uptime now, so a wall clock stepping BACKWARDS cannot corrupt a hold, and a hold that cannot be measured says
// `?`, which is never zero and never a refusal. Invented fixtures; no real clock is changed and nothing is run on a box.

/** A `date` that runs backwards: each millisecond read is 5 s EARLIER than the last (an NTP step per call), the calendar forms real. */
function steppedBackDate(fx) {
  unlinkSync(join(fx.bin, "date"));
  write(fx.bin, { date: `#!/bin/sh\ncase "$*" in\n*%s%3N*) n=$(cat "${join(fx.root, "date.counter")}" 2>/dev/null || echo 2000000000000); echo $((n - 5000)) > "${join(fx.root, "date.counter")}"; echo "$n" ;;\n*) exec ${which("date")} "$@" ;;\nesac\n` }, 0o755);
}

test("POS-1166 · a wall clock stepping BACKWARDS cannot corrupt a hold: every hold line is a plausible non-negative figure, and the tick is otherwise unchanged", { skip }, () => {
  const fx = fixture(["row 1", "row 2"]);
  steppedBackDate(fx);
  const r = run(fx, { ...OWED, STUB_WELCOME: "welcome row 4" });
  assert.equal(r.status, 0, r.stderr);
  const lines = holdLines(r.stderr).split("\n");
  assert.ok(lines.length >= 2, `an arrival hold and a landing hold were printed:\n${holdLines(r.stderr)}`);
  for (const l of lines) {
    const m = /town lock held (\d+) ms \(([^)]+)\)$/.exec(l);
    assert.ok(m, `a hold line the journal's reader can parse, with no negative figure and no ?: ${l}\n${holdLines(r.stderr)}`);
    assert.ok(Number(m[1]) < 120_000, `a plausible hold, not the clock's step: ${l}`);
  }
  assert.equal(existsSync(join(fx.root, "date.counter")), false, "the hold no longer reads the calendar at all");
  assert.deepEqual(steps(receipts(fx)[0]), GREEN, "the receipt and every ledger step are as on any green tick");
  assert.deepEqual(ORIGIN_LEDGER(fx), ["row 1", "row 2", "mint row 3", "welcome row 4"]);

  // THE CONTROL: the same stepped clock under the script as it stood before this change (main 13b167bc, `date` for holds) prints a
  // negative figure, the line the old test could not parse. Skipped only where that commit is not in this checkout.
  const BEFORE = "13b167bc36c761d31ac82ca2b44e5e9f7d039888";
  let old = null;
  try { old = execFileSync(which("git"), ["-C", OFFICE, "show", `${BEFORE}:deploy/office-keep.sh`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { /* shallow checkout */ }
  if (old) {
    const fy = fixture(["row 1", "row 2"]);
    steppedBackDate(fy);
    const prev = process.env.KEEP_BASELINE_REF;
    process.env.KEEP_BASELINE_REF = BEFORE;
    let ro;
    try { ro = run(fy, { ...OWED, STUB_WELCOME: "welcome row 4" }); } finally { if (prev === undefined) delete process.env.KEEP_BASELINE_REF; else process.env.KEEP_BASELINE_REF = prev; }
    assert.match(ro.stderr, /town lock held -\d+ ms/, `the old instrument goes negative under a stepped clock:\n${holdLines(ro.stderr)}`);
  }
});

test("POS-1166 · a hold that cannot be measured prints ? (never 0, never a negative) and is not a refusal; a measured one is whole milliseconds", { skip }, () => {
  const text = readFileSync(join(OFFICE, "deploy", "office-keep.sh"), "utf8");
  const body = (name) => new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?^\\}$`, "m").exec(text)?.[0];
  assert.ok(body("keep_now_ms") && body("keep_held"), "the two helpers are in the script");
  const drive = (uptimeFile) => {
    const script = `${body("keep_now_ms").replaceAll("/proc/uptime", uptimeFile)}\n${body("keep_held")}\na="$(keep_now_ms)"\nkeep_held probe "$a"\nkeep_held direct x\necho "now=$(keep_now_ms)"\n`;
    return spawnSync(SH, ["-c", script], { encoding: "utf8", env: { PATH: process.env.PATH } });
  };
  const gone = drive("/nonexistent/uptime");
  assert.equal(gone.status, 0, "an unreadable clock is not a failure of the tick");
  assert.match(gone.stderr, /town lock held \? ms \(probe\)/, `an unreadable clock is named unmeasured:\n${gone.stderr}`);
  assert.match(gone.stderr, /town lock held \? ms \(direct\)/);
  assert.match(gone.stdout, /now=x/);
  assert.doesNotMatch(gone.stderr, /held (0|-\d+) ms/, "unknown is never zero and never negative");
  const real = drive("/proc/uptime");
  assert.equal(real.status, 0);
  assert.match(real.stderr, /town lock held (\d+) ms \(probe\)/, `a readable clock measures:\n${real.stderr}`);
  assert.match(real.stderr, /town lock held \? ms \(direct\)/, "an unread START is unmeasured too");
});

test("POS-1166 · the hold-line evidence helper keeps raw lines, and says so when none was captured", () => {
  assert.equal(holdLines("x\n[office-keep] town lock held -5000 ms (arrival)\ny\n[office-keep] town lock held ? ms (landing)\n"),
    "[office-keep] town lock held -5000 ms (arrival)\n[office-keep] town lock held ? ms (landing)", "a negative figure and a ? are both visible in a failure message");
  assert.equal(holdLines("no holds here"), "(no hold line was captured)");
});

test("POS-1166 · another writer lands during the plan: commit refused moved, its commit kept, nothing restored over it, and the next tick mints each payment once", { skip: flockSkip }, async () => {
  const fx = fixture(["row 1", "row 2"], { realFlock: true });
  const arrived = fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
  const r = await whileVerifying(fx, PAYMENTS, RESIDENT_WRITE);
  assert.equal(r.competitor.status, 0, `the resident's write was refused while the tick verified: ${r.competitor.stderr}`);
  assert.ok(r.competitor.duringVerify);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(steps(receipts(fx)[0]), { ...GREEN, commit: "refused:moved", push: "notrun", sync: "notrun" });
  assert.match(r.stderr, /mint catch-up NOT LANDED — the town clone moved since this tick's arrival/);
  const theirs = fx.g("-C", fx.origin, "rev-parse", "main").trim();
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD").trim(), theirs, "the resident's commit is the clone's head, untouched");
  assert.equal(fx.g("-C", fx.town, "log", "-1", "--format=%s").trim(), "a resident's letter");
  assert.deepEqual(ORIGIN_LEDGER(fx), ["row 1", "row 2"], "the stale plan's lines never landed");
  assert.equal(readFileSync(join(fx.town, "WHITE_PAGES", "a-room", "letter.md"), "utf8"), "a supper-walk letter\n");
  assert.equal(status(fx), "");
  assert.deepEqual(verdicts(fx), [arrived], "the sparks hear the arrival's verdict, which the moved clone no longer is: a due completion waits");

  const r2 = run(fx, PAYMENTS);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(steps(receipts(fx)[1]), GREEN);
  assert.deepEqual(ORIGIN_LEDGER(fx), [
    "row 1", "row 2",
    "2 → little-bird after:row 2",
    "3 → wayward-archivist after:2 → little-bird after:row 2",
  ], "each owed payment once, decided again from the new head");
  assert.equal(fx.g("-C", fx.origin, "show", "main:WHITE_PAGES/a-room/letter.md").trim(), "a supper-walk letter", "the resident's letter stands on main");
  assert.deepEqual(divergence(fx), { ahead: 0, behind: 0 });
});

test("POS-1166 · STAMP_LINES=store: another writer lands during the plan: the landing refuses moved, the store lands nothing", { skip: flockSkip }, async () => {
  const fx = fixture(["row 1", "row 2"], { realFlock: true });
  const r = await whileVerifying(fx, { STAMP_LINES: "store", STUB_APPEND: "store row 3" }, RESIDENT_WRITE);
  assert.equal(r.competitor.status, 0, r.competitor.stderr);
  assert.equal(r.code, 0, r.stderr);
  // the store's plan ran the full verify over its own signed lines (--prepare), so the strict verify had no new bytes to read
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, verify: "ok:no-change", commit: "refused:moved", push: "notrun", sync: "notrun" });
  assert.equal(calls(fx).includes("land"), false, "the store's landing never ran against a moved clone");
  assert.deepEqual(ORIGIN_LEDGER(fx), ["row 1", "row 2"]);
  assert.equal(status(fx), "");
});

test("POS-1166 · a clone holding changes nobody committed at arrival: mint refused prereq:clean_clone, nothing verified against it, the change left as it was", { skip }, () => {
  const fx = fixture();
  write(fx.town, { "WHITE_PAGES/ADDRESS.md": "the town's addresses\n" });
  fx.g("-C", fx.town, "add", "-A");
  fx.g("-C", fx.town, "commit", "-qm", "addresses");
  fx.g("-C", fx.town, "push", "-q");
  write(fx.town, { "WHITE_PAGES/ADDRESS.md": "the town's addresses, half-edited by hand\n" });
  const head = fx.g("-C", fx.town, "rev-parse", "HEAD");
  const r = run(fx, { ...OWED, STUB_WELCOME: "a welcome" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), {
    ...GREEN, mint: "refused:prereq:clean_clone", welcome: "notrun", invite: "notrun", bugstage: "notrun", ballots: "notrun",
    verify: "notrun", commit: "notrun", push: "notrun", sync: "notrun", rollback: "ok:not-needed",
    hearth_joins: "refused:prereq:clean_clone", // POS-1327: the Hearth's plan, likewise, is only ever read from a commit
  });
  assert.match(r.stderr, /changes nobody committed at arrival/);
  assert.equal(calls(fx).includes("verify"), false, "no verdict about a view that is not a commit");
  assert.deepEqual(verdicts(fx), ["unverified"]);
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD"), head);
  assert.equal(status(fx), "M WHITE_PAGES/ADDRESS.md", "the hand's change is not the tick's to undo");
});

// ── POS-1166 FIX (Rivet 16:35Z): THE DUE BATCH STAYS IN ONE TICK ─────────────
// b649 let a tick complete one staked event: the first completion moved the head, and every later one waited for the next tick.
// The sparks rounds verify each new head off the lock and hand the pass that verdict, so the batch completes in the tick, and
// each staked completion signs onto a head a full verify read (the old per-completion arrival check, moved off the lock).
const lines = (fx, name) => (existsSync(join(fx.root, `calls.txt.${name}`)) ? readFileSync(join(fx.root, `calls.txt.${name}`), "utf8").trim().split("\n") : []);
const DUE = { STUB_SPARKS_DUE: "a|b|c", STUB_SPARKS_FREE: "f" };

test("POS-1166 FIX · three staked events and a free one due: all complete in ONE tick, each staked one on a head verified whole, the free one in the first pass", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, ...DUE });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), GREEN, "the batch is done: sparks ok, then the Hearth joins in the last hold");
  assert.deepEqual(ORIGIN_LEDGER(fx), ["row 1", "row 2", "mint row 3", "spark a after:mint row 3", "spark b after:spark a after:mint row 3",
    "spark c after:spark b after:spark a after:mint row 3"], "each staked event once, in due order, in this tick");
  const sparked = lines(fx, "sparked");
  assert.equal(sparked[0].split(" ").slice(0, 2).join(" "), "free f", "the free event is taken in the first pass, before any round");
  const staked = sparked.filter((l) => l.startsWith("staked ")).map((l) => { const [, name, head] = l.split(" "); return { name, head }; });
  assert.deepEqual(staked.map((s) => s.name), ["a", "b", "c"]);
  // a signed onto the landed mint commit (the plan verified its exact tree); b and c each onto a head a round's full verify read
  const verified = lines(fx, "verified");
  for (const s of staked.slice(1)) assert.ok(verified.includes(s.head), `${s.name} signed onto ${s.head}, which a full verify read: ${verified.join(", ")}`);
  assert.equal(calls(fx).filter((c) => c === "verify").length, 4, "the plan's two verifies, then one per round (two rounds), never one under the lock");
  assert.equal(calls(fx).filter((c) => c === "sparks").length, 3, "the landing's pass and one per round");
  const order = calls(fx).filter((c) => ["sparks", "hearth_joins"].includes(c));
  assert.deepEqual(order, ["sparks", "sparks", "sparks", "hearth_joins"], "the Hearth joins once, in the last hold, after every completion");
  assert.match(r.stderr, /town lock held \d+ ms \(sparks round 1\)/, `round 1's hold:\n${holdLines(r.stderr)}`);
  assert.match(r.stderr, /town lock held \d+ ms \(sparks round 2\)/, `round 2's hold:\n${holdLines(r.stderr)}`);
  assert.doesNotMatch(r.stderr, /sparks round 3/);
  assert.equal(status(fx), "");
  // THE PEAK (FIX-c205): one scratch checkout at a time. Each verify runs with only its own checkout in SNAP (the plan's is let
  // go before the rounds, each round's before the next), and the panes publish beside no scratch at all.
  assert.deepEqual(lines(fx, "checkouts"), ["work:work", "work:work", "sparks-1:sparks-1", "sparks-2:sparks-2", "town:town"]);
});

test("POS-1166 FIX · a completion that leaves the ledger red: the round's verify finds it, the next staked event refuses (ledger-red), nothing signs onto it", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, STUB_SPARKS_DUE: "a RED|b" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, sparks: "refused:ledger-red" });
  assert.deepEqual(lines(fx, "sparked").map((l) => l.split(" ")[1]), ["a"], "b never signed");
  assert.equal(ORIGIN_LEDGER(fx).some((l) => l.startsWith("spark b")), false);
  assert.equal(calls(fx).filter((c) => c === "hearth_joins").length, 1, "the tick still closes: the Hearth joins in its last hold");
});

test("POS-1166 FIX · rounds that land nothing (the clone kept moving) stop after two: what waits is asked on the next tick, and the tick closes", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, STUB_SPARKS_STUCK: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, sparks: "skip:prereq:verified_head" });
  assert.equal(calls(fx).filter((c) => c === "sparks").length, 3, "the landing's pass and two idle rounds, then no more");
  assert.equal(calls(fx).filter((c) => c === "hearth_joins").length, 1);
  assert.ok(published(fx));
});

test("POS-1166 FIX · a clone dirty at arrival: no round is tried (no verdict could stand for it), and the tick closes", { skip }, () => {
  const fx = fixture();
  write(fx.town, { "WHITE_PAGES/ADDRESS.md": "addresses\n" });
  fx.g("-C", fx.town, "add", "-A");
  fx.g("-C", fx.town, "commit", "-qm", "addresses");
  fx.g("-C", fx.town, "push", "-q");
  write(fx.town, { "WHITE_PAGES/ADDRESS.md": "addresses, half-edited by hand\n" });
  const r = run(fx, { ...DUE });
  assert.equal(r.status, 0, r.stderr);
  const s = steps(receipt(fx));
  assert.deepEqual([s.mint, s.sparks, s.hearth_joins], ["refused:prereq:clean_clone", "skip:prereq:verified_head", "refused:prereq:clean_clone"]);
  assert.equal(calls(fx).includes("verify"), false, "nothing verified against a view that is not a commit");
  assert.match(r.stderr, /no verdict could stand for it/);
  assert.deepEqual(lines(fx, "sparked").map((l) => l.split(" ").slice(0, 2).join(" ")), ["free f"], "the free event is still taken; no staked one signs");
});

// ── POS-1327: THE HEARTH IS PREPARED OFF THE LOCK, APPLIED UNDER IT ──────────
// Darko, 2026-12-03: "Week 50 train, Rivet sizes it today". The Hearth joins pass's reads (every design's history, the roll, the
// ledger) grew with the town and held the lock with them. Each test below runs the real flock: the stub itself asks for the town
// lock with `flock -n` while it runs, so "prepared off the lock" is a measurement, not a reading of the script.
const locks = (fx) => lines(fx, "locks");

test("POS-1327 · the Hearth is prepared with the town lock FREE and applied with it HELD; its own hold line, both pass lines, and the published head after it", { skip: flockSkip }, () => {
  const fx = fixture(["row 1", "row 2"], { realFlock: true });
  const r = run(fx, { ...OWED });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), GREEN);
  assert.deepEqual(locks(fx), ["sparks_prepare unlocked", "sparks locked", "hearth_prepare unlocked", "hearth_joins locked"], "prepared outside every hold, applied inside one");
  assert.match(r.stderr, /pass hearth_joins prepare \d+ ms \(unlocked, try 1, rc 0\)/);
  assert.match(r.stderr, /pass hearth_joins apply \d+ ms \(locked, rc 0\)/);
  assert.match(r.stderr, /pass sparks prepare \d+ ms \(unlocked, rc 0\)/);
  assert.match(r.stderr, /pass sparks apply \d+ ms \(locked, rc 0, completed 0\)/);
  assert.match(r.stderr, /town lock held \d+ ms \(landing\)[\s\S]*town lock held \d+ ms \(hearth\)/, "the Hearth's hold is its own, after the landing's");
  assert.match(r.stderr, /tick writes: mint landed · sparks 0 landed · hearth none/);
  assert.equal(calls(fx).filter((c) => c === "hearth_prepare").length, 1);
});

test("POS-1327 · a design that joins lands its commit under the lock, and that commit is the head the panes publish; a quiet tick says so", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { STUB_HEARTH_JOIN: "default|ember" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, ...NOTHING_OWED });
  assert.equal(fx.g("-C", fx.town, "log", "-1", "--format=%s").trim(), "ballot: hearth-default · amend (by office's hand)");
  assert.match(r.stderr, /tick writes: mint none · sparks 0 landed · hearth amended/, "no mint, but the tick wrote: never read as a quiet tick");
  const quiet = fixture();
  const q = run(quiet, {});
  assert.match(q.stderr, /tick writes: mint none · sparks 0 landed · hearth none/, "the quiet tick, by what it wrote, not by its hold's label");
});

test("POS-1327 · another writer lands between the plan and its apply: the stale plan applies nothing, the tick prepares again from the new head and applies that", { skip: flockSkip }, () => {
  const fx = fixture(["row 1", "row 2"], { realFlock: true });
  const r = run(fx, { STUB_HEARTH_MOVE_AFTER_PREPARE: "once", STUB_HEARTH_JOIN: "default|ember" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, ...NOTHING_OWED });
  assert.deepEqual(calls(fx).filter((c) => ["hearth_prepare", "hearth_moved", "hearth_joins"].includes(c)), ["hearth_prepare", "hearth_moved", "hearth_prepare", "hearth_joins"],
    "the first plan is never applied; the second, read from the new head, is");
  assert.match(r.stderr, /the town clone moved since its plan was read — nothing applied; preparing again from the new head/);
  assert.deepEqual(fx.g("-C", fx.town, "log", "-2", "--format=%s").trim().split("\n"), ["ballot: hearth-default · amend (by office's hand)", "a resident's letter"],
    "the resident's commit stands, and the join lands after it");
  assert.equal((r.stderr.match(/town lock held \d+ ms \(hearth\)/g) ?? []).length, 2, "both Hearth holds are visible");
});

test("POS-1327 · the clone moves under BOTH plans: hearth_joins refused moved, nothing applied, and the tick still publishes its head", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { STUB_HEARTH_MOVE_AFTER_PREPARE: "every", STUB_HEARTH_JOIN: "default|ember" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, ...NOTHING_OWED, hearth_joins: "refused:moved" });
  assert.equal(calls(fx).includes("hearth_joins"), false, "no apply ran: a stale plan is never handed to the step");
  assert.equal(fx.g("-C", fx.town, "log", "-1", "--format=%s").trim(), "a resident's letter", "no join landed");
  assert.ok(published(fx));
});

test("POS-1327 · a preparation that fails, or outlives its deadline, is killed and writes nothing: hearth_joins refused prep-failed, no apply, the owed row untouched, the head still published", { skip }, async () => {
  const fx = fixture();
  const owed = join(fx.harbor, "hearth-entry-owed.json");
  writeFileSync(owed, "a row a hand has not read yet\n");
  const r = run(fx, { STUB_HEARTH_PREP_RC: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, ...NOTHING_OWED, hearth_joins: "refused:prep-failed" });
  assert.equal(calls(fx).includes("hearth_joins"), false);
  assert.equal(readFileSync(owed, "utf8"), "a row a hand has not read yet\n", "never raised, replaced or cleared by a plan that did not read");
  assert.ok(published(fx));
  // the deadline: a preparation that hangs is killed at KEEP_PREPARE_TIMEOUT, and the tick goes on
  const slow = fixture();
  const t0 = Date.now();
  const s = run(slow, { STUB_HANG: "hearth_prepare", KEEP_PREPARE_TIMEOUT: "2" });
  assert.equal(s.status, 0, s.stderr);
  assert.ok(Date.now() - t0 < 18000, `killed at its deadline, never waited out (${Date.now() - t0} ms)`);
  assert.deepEqual(steps(receipt(slow)), { ...GREEN, ...NOTHING_OWED, hearth_joins: "refused:prep-failed" });
  assert.match(s.stderr, /hearth joins NOT PREPARED \(exit 124: the lines above name why, or its deadline of 2 s passed\)/);
  assert.ok(published(slow));
});

// ── POS-1327: THE SPARKS ARE PREPARED OFF THE LOCK, APPLIED UNDER IT ─────────
// The pass's evidence (every say, the presence, the anchors, the archive, the settlements, the blessed provider) is read off the lock
// into the tick's plan; under the lock a completion uses it only while it stands (the pass's own fence: src/keep-preparation.mjs, the
// real-store tests in test/event-sparks.test.mjs). Here, the tick's side: where each runs, and what a missing or stale plan does.
test("POS-1327 · the sparks are prepared with the town lock FREE and applied with it HELD, in the landing and in every round; the batch still completes in one tick", { skip: flockSkip }, () => {
  const fx = fixture(["row 1", "row 2"], { realFlock: true });
  const r = run(fx, { ...OWED, ...DUE });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), GREEN);
  assert.deepEqual(locks(fx).filter((l) => l.startsWith("sparks")), ["sparks_prepare unlocked", "sparks locked", "sparks_prepare unlocked", "sparks locked", "sparks_prepare unlocked", "sparks locked"],
    "each apply (the landing's, then one per round) after its own preparation, outside every hold");
  assert.deepEqual(lines(fx, "plans"), ["n1", "n2", "n3"], "each apply hands the newest plan");
  assert.deepEqual(lines(fx, "sparked").map((l) => l.split(" ").slice(0, 2).join(" ")), ["free f", "staked a", "staked b", "staked c"]);
  assert.match(r.stderr, /pass sparks apply \d+ ms \(locked, rc 5, completed 2\)/, "the landing's pass: the free event and a");
  assert.match(r.stderr, /tick writes: mint landed · sparks 4 landed · hearth none/);
});

test("POS-1327 · a sparks preparation an interleaved write overtook applies nothing: the event waits, a round prepares it again off the lock (no second verify of the same head) and it completes", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, STUB_SPARKS_DUE: "a", STUB_SPARKS_STALE: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), GREEN);
  assert.deepEqual(lines(fx, "plans"), ["n1 stale", "n2"], "the stale preparation is refused before any effect, and the fresh one applied");
  assert.deepEqual(lines(fx, "sparked").map((l) => l.split(" ").slice(0, 2).join(" ")), ["staked a"], "a completes once");
  assert.deepEqual(ORIGIN_LEDGER(fx).filter((l) => l.startsWith("spark ")), ["spark a after:mint row 3"]);
  assert.equal(calls(fx).filter((c) => c === "verify").length, 2, "the plan's two verifies only: the round's head was already the verdict");
  assert.match(r.stderr, /town lock held \d+ ms \(sparks round 1\)/);
  assert.doesNotMatch(r.stderr, /sparks round 2/);
});

test("POS-1327 · a sparks preparation that fails, or outlives its deadline, writes nothing: every due event waits (none signs, the free one is not taken), and the tick closes", { skip }, () => {
  for (const [why, env] of [["fails", { STUB_SPARKS_PREP_RC: "1" }], ["hangs", { STUB_HANG: "sparks_prepare", KEEP_PREPARE_TIMEOUT: "2" }]]) {
    const fx = fixture();
    const t0 = Date.now();
    const r = run(fx, { ...OWED, ...DUE, ...env });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Date.now() - t0 < 40000, `${why}: killed at its deadline, never waited out (${Date.now() - t0} ms)`);
    assert.deepEqual(steps(receipt(fx)), { ...GREEN, sparks: "skip:prereq:verified_head" }, why);
    assert.deepEqual(lines(fx, "sparked"), [], `${why}: nothing completed`);
    assert.equal(ORIGIN_LEDGER(fx).some((l) => l.startsWith("spark ")), false, `${why}: nothing signed`);
    assert.ok(lines(fx, "plans").every((l) => l === "none stale"), `${why}: every apply met no plan: ${lines(fx, "plans").join(", ")}`);
    assert.match(r.stderr, why === "fails" ? /event sparks: the preparation did not finish whole \(exit 1:/ : /event sparks: the preparation did not finish whole \(exit 124:/);
    assert.equal(calls(fx).filter((c) => c === "sparks").length, 3, `${why}: the landing's pass and two idle rounds, then the next tick`);
    assert.equal(calls(fx).filter((c) => c === "hearth_joins").length, 1);
    assert.ok(published(fx));
  }
});

// The operator's read-only dry pass over prod's real clone (tools/keep-dry-pass.mjs): the old view's verdict against the
// snapshot's, what the snapshot cannot see, and its cost; the clone itself is never written.
test("POS-1166 · the dry pass: the same verdict on a clean clone; an untracked room is counted as unseen; a tracked change nobody committed is named, and a verdict it alone made differs", { skip }, () => {
  const fx = fixture();
  // the tick's own env (envFor): the fixture office's pins, and none of the suite's (CI loads its pins helper into every
  // child through NODE_OPTIONS, which would point the loader at the suite's town instead of this one)
  const dry = (extra = {}) => spawnSync(process.execPath, [join(fx.office, "tools", "keep-dry-pass.mjs"), "--town", fx.town, "--json"],
    { encoding: "utf8", env: envFor(fx, { TMPDIR: fx.tmp, ...extra }) });
  const head = fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
  const clean = dry();
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  const c = JSON.parse(clean.stdout);
  assert.equal(c.head, head);
  assert.equal(c.plan, "runs");
  assert.deepEqual([c.same_verdict, c.same_output, c.old_view.rc, c.snapshot_view.rc, c.unseen_by_snapshot, c.moved], [true, true, 0, 0, 0, false], clean.stdout);
  assert.ok(c.snapshot_ms >= 0 && c.checkout_kib > 0);

  // A VERIFY THAT DID NOT FINISH IS NO VERDICT (the FIX of b649): two killed verifies were "SAME VERDICT", exit 0; one killed
  // against a finished one was "DIFFERENT VERDICT". Each is exit 2 now, naming what each side did.
  const both = dry({ STUB_VERIFY_KILL: "parent:/" });
  assert.equal(both.status, 2, both.stdout + both.stderr);
  const b = JSON.parse(both.stdout);
  assert.deepEqual([b.same_verdict, b.old_view.rc, b.old_view.signal, b.snapshot_view.rc, b.snapshot_view.signal], [null, null, "SIGKILL", null, "SIGKILL"], both.stdout);
  assert.match(b.error, /^no verdict to compare: the working tree's the verify was killed by SIGKILL; the snapshot's the verify was killed by SIGKILL$/);
  const one = dry({ STUB_VERIFY_KILL: "parent:pos1166-dry-" }); // the snapshot's verify alone never finishes
  assert.equal(one.status, 2, one.stdout + one.stderr);
  const o = JSON.parse(one.stdout);
  assert.deepEqual([o.same_verdict, o.old_view.rc, o.old_view.incomplete, o.snapshot_view.signal], [null, 0, undefined, "SIGKILL"], one.stdout);
  assert.match(o.error, /^no verdict to compare: the snapshot's the verify was killed by SIGKILL$/);
  // the owed tool answers a bare 1 when its own verifier child is killed: no FAILED words, so not a red verdict either
  const bare = JSON.parse(dry({ STUB_VERIFY_KILL: "self:/" }).stdout);
  assert.deepEqual([bare.exit, bare.same_verdict, bare.old_view.rc, bare.snapshot_view.rc], [2, null, 1, 1], JSON.stringify(bare));
  assert.match(bare.snapshot_view.incomplete, /exit 1 without the verifier's FAILED words/);
  assert.deepEqual(tmpLeft(fx), [], "each pass's snapshot is gone, finished or not");

  write(fx.town, { "WHITE_PAGES/a-room/letter.md": "a room nobody committed\n" });
  const room = JSON.parse(dry().stdout);
  assert.deepEqual([room.plan, room.unseen_by_snapshot, room.unseen_paths, room.same_verdict], ["runs", 1, ["WHITE_PAGES/a-room/letter.md"], true]);

  write(fx.town, { [LEDGER]: "row 1\nrow 2\na hand's line, RED\n" });
  const before = status(fx);
  const dirty = dry();
  assert.equal(dirty.status, 1, "the working tree is red, the commit the snapshot holds is green: the verdicts differ");
  const d = JSON.parse(dirty.stdout);
  assert.deepEqual([d.plan, d.tracked_changes, d.tracked_paths, d.old_view.rc, d.snapshot_view.rc], ["refused prereq:clean_clone", 1, [` M ${LEDGER}`], 1, 0]);
  assert.equal(status(fx), before, "read-only: the clone is exactly as it was");
  assert.equal(fx.g("-C", fx.town, "rev-parse", "HEAD").trim(), head);
  assert.deepEqual(tmpLeft(fx), [], "the snapshot is the pass's own, and gone");
  assert.equal(spawnSync(process.execPath, [join(fx.office, "tools", "keep-dry-pass.mjs")], { encoding: "utf8", env: envFor(fx) }).status, 2, "usage");

  // a pin stop on both sides (the town's verifier is not the office's pinned copy) is no verdict either, never "the same"
  const pin = fixture();
  unreviewed(pin, "tools/stamp-verify.mjs");
  const stop = spawnSync(process.execPath, [join(pin.office, "tools", "keep-dry-pass.mjs"), "--town", pin.town, "--json"], { encoding: "utf8", env: envFor(pin, { TMPDIR: pin.tmp }) });
  assert.equal(stop.status, 2, stop.stdout + stop.stderr);
  const p = JSON.parse(stop.stdout);
  assert.deepEqual([p.same_verdict, p.old_view.rc, p.snapshot_view.rc], [null, 3, 3]);
  assert.match(p.error, /a pin stop/);
});

// ── THE WORLD STEP: A RECEIPT, AND THE ONLY CHILD WITH A STORE PASSWORD (review-593 a, c) ──

const STORE_PASSWORDS = { PG_WORLD2_OWNER_PASSWORD: "owner", PG_OFFICE_API_PASSWORD: "api", PG_LAW_INGESTER_PASSWORD: "law", PG_SNAPSHOT_READER_PASSWORD: "reader" };

test("review-593 a: the four store passwords reach no child of the tick; the world step alone is handed the law pen's", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, ...STORE_PASSWORDS });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(calls(fx).filter((l) => l.startsWith("LEAK:")), [], "no stub (stamp-verify, stamp-mint, household-keys, every pass) sees a PG_*_PASSWORD");
  assert.deepEqual(calls(fx).filter((l) => l.startsWith("WORLD-SAW:")), ["WORLD-SAW:PG_LAW_INGESTER_PASSWORD"], "the world step: the law pen's, and no other");
  assert.ok(calls(fx).includes("hhkeys") && calls(fx).includes("verify"), "the control: the town-repo tools ran in this run");
  assert.deepEqual(steps(receipt(fx)), GREEN);
});

test("review-593 c: a world step that fails is refused on the receipt with its exit code, and the tick goes on to the panes", { skip }, () => {
  const fx = fixture();
  const r = run(fx, { ...OWED, STUB_FAIL: "world" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(steps(receipt(fx)), { ...GREEN, world: "refused:exit:4" });
  assert.equal(published(fx), true, "the panes still publish");
});
