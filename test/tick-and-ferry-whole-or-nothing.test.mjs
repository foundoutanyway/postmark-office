// tick-and-ferry-whole-or-nothing.test.mjs — POS-295 A: the tick's mint
// catch-up and the ferry's crossing either land whole or leave nothing.
//
//   node --test --test-timeout=180000 test/tick-and-ferry-whole-or-nothing.test.mjs
//
// ── THE INCIDENT THESE WATCH ────────────────────────────────────────────────
//
// 2026-09-28, 18:37Z: the office tick's welcome pass appended Corey's welcome
// to the town ledger. The verify after it failed on an OLDER committed line
// (Wildcat's, red since 13:59Z), the `&&` chain skipped the commit, and nothing
// put the file back. The town clone stayed dirty until 23:31Z and every office
// write that pulls it refused. The ferry's chain had the same shape: a gate that
// refuses after a write left that step's rows on disk until the next crossing's
// opening `reset --hard`, twelve hours later.
//
// ── WHAT RUNS HERE ──────────────────────────────────────────────────────────
//
// The SHIPPED TEXT of both, not a copy of their logic: `deploy/office-keep.sh` (the keeping half of the tick since POS-268's split)
// read from disk and run whole, and the ferry's `ExecStart` script lifted out of
// `deploy/postmark-ferry.service` the way systemd joins it. The one edit is the
// path: `/srv/postmark-office` becomes a fixture office root (and the ferry's
// `/usr/bin/node` becomes `node`), counted so a moved path fails loudly.
//
// Each run gets its own scratch town: a bare origin plus a clone, never the
// office tree's pinned town-clone and never the box's. The town's tools in it
// are STUBS, and on purpose: what is under test is the shell's control flow
// around them. Each stub keeps the one contract the shell reads from the real
// tool: `stamp-verify` reads the working-tree ledger and exits 1 on a bad line
// (here, any line carrying RED); `stamp-mint --append` and the welcome pass
// append to that file; `ferry.mjs` commits and pushes its own delivery, as the
// real one does (town tools/ferry.mjs, `git: committed`).
//
// Runs under `dash` where it exists (the box's /bin/sh), else `sh`; where
// neither is a real shell the file SKIPS rather than passes.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fileURLToPath } from "node:url";
import { sealSkip, startSealSocket, stopSealSockets } from "./helpers/seal-socket.mjs";
import { MODULES, collect, manifest } from "../tools/town-pins.mjs";
import { startSnapshotSocket, startToolSocket, stopToolSockets } from "./helpers/town-tool-socket.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = tempDir("postmark-whole-");
after(() => { stopSealSockets(); stopToolSockets(); try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });

const works = (shell) => spawnSync(shell, ["-c", "true"], { stdio: "ignore" }).status === 0;
const SH = works("dash") ? "dash" : works("sh") ? "sh" : null;
const skip = SH ? false : "no POSIX shell on this machine";
// The crossings reach the seal stage, which needs the socket stand-in (POSIX only).
const fskip = skip || sealSkip;
const fwd = (p) => p.replace(/\\/g, "/");

const LEDGER = "WHITE_PAGES/stamp-ledger.md";
const GIT_ENV = {
  GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@postmark.invalid",
  GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@postmark.invalid",
};

// ── the town's tools, stubbed to their shell-facing contract ────────────────
// POS-994: the ferry, the verify and the quests run in the town-tool sandbox,
// whose tools see PATH, HOME and TOWN_TZ only. So the stubs take their orders
// from the environment where they have one (the tick runs them directly) and
// from an orders file at a fixed path otherwise, which run() writes from the
// same STUB_ values (the stand-in socket does not confine reads). __ORDERS__ is
// that path, filled in per fixture.
const ORDERS = `
import { existsSync, readFileSync } from "node:fs";
export const O = { ...process.env, ...(existsSync("__ORDERS__") ? JSON.parse(readFileSync("__ORDERS__", "utf8")) : {}) };
`;
const CALLS = `
import { appendFileSync } from "node:fs";
import { O } from "./stub-orders.mjs";
export const call = (name) => { if (O.STUB_CALLS) appendFileSync(O.STUB_CALLS, name + "\\n"); };
`;
// The ferry's commit message, as the client writes it from the stub's report.
const FERRY_DATE = "2026-11-15";
const FERRY_SUBJECT = `ferry: 1 delivered, 0 bounced (${FERRY_DATE})`;
const APPEND = `
import { appendFileSync } from "node:fs";
export const append = (file, rows) => { for (const r of String(rows).split("|")) appendFileSync(file, r + "\\n"); };
`;
const TOWN_TOOLS = {
  "tools/stub-orders.mjs": ORDERS,
  "tools/stub-calls.mjs": CALLS,
  "tools/stub-append.mjs": APPEND,
  // POS-994: the verifier's public key is pinned with it, and the office verifies with the pinned one
  "tools/stamp-pubkey.pem": "a stub public key\n",
  // POS-994: the office-keep verify passes --registry, which the office's runner hands to the
  // pinned registry-source (in stamp-verify's closure, as in the town's)
  "tools/registry-source.mjs": `export async function registryFromArgv() { return { registry: null }; }\n`,
  "tools/stamp-verify.mjs": `
import { readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import "./registry-source.mjs";
import { call } from "./stub-calls.mjs";
import { O } from "./stub-orders.mjs";
call("verify");
const n = existsSync(O.STUB_VERIFY_COUNT) ? Number(readFileSync(O.STUB_VERIFY_COUNT, "utf8")) + 1 : 1;
writeFileSync(O.STUB_VERIFY_COUNT, String(n));
if (O.STUB_VERIFY_HANG === String(n)) {
  writeFileSync(O.STUB_HANG_MARK, "hanging");
  // POS-1320's barrier: with a gate named, the verify waits for the test to open it (at most 60 s), else the old 8 s hang
  if (O.STUB_VERIFY_GATE) { for (let i = 0; i < 600 && !existsSync(O.STUB_VERIFY_GATE); i++) await new Promise((r) => setTimeout(r, 100)); }
  else await new Promise((r) => setTimeout(r, 8000));
}
const bad = readFileSync("${LEDGER}", "utf8").split("\\n").findIndex((l) => l.includes("RED"));
// POS-341: STUB_OWED_UNTIL names the row that pays this crossing's mints; until
// the ledger holds it, the town's own "behind the mail" sentence is printed, in
// the town's own words and on stderr, as tools/stamp-verify.mjs prints it
const owed = O.STUB_OWED_UNTIL && !readFileSync("${LEDGER}", "utf8").includes(O.STUB_OWED_UNTIL);
if (bad !== -1 || owed) {
  const problems = [];
  if (bad !== -1) problems.push("line " + (bad + 1) + ": RED");
  if (owed) problems.push("ledger is 1 line(s) behind the derivation — mints owed, run the mint pass (not a tamper)");
  console.error("✗ stamp-ledger verification FAILED:\\n" + problems.map((p) => "  - " + p).join("\\n"));
  process.exit(1);
}
// POS-994: green, the office's runner (src/stamp-verify-pinned.mjs) asks the pinned verifier's library
export function verifyStampLedger() { return { ok: true, lines: 1, minted: 0, notes: [] }; }
`,
  "tools/stamp-mint.mjs": `
import { call } from "./stub-calls.mjs";
import { append } from "./stub-append.mjs";
call("mint " + process.argv.slice(2).filter((a) => a.startsWith("--") && a !== "--key").join(" "));
if (process.env.STUB_APPEND) append("${LEDGER}", process.env.STUB_APPEND);
`,
  // POS-994: the ferry runs --no-git in the sandbox, as ferry.mjs does then: it
  // moves the mail and writes its report, and the client commits and pushes.
  "tools/ferry.mjs": `
import { mkdirSync, writeFileSync } from "node:fs";
import { call } from "./stub-calls.mjs";
import { O } from "./stub-orders.mjs";
call("ferry");
const a = process.argv;
if (!a.includes("--no-git")) { console.error("the stub ferry was run with git"); process.exit(9); }
const d = O.STUB_FERRY_DELIVER ? 1 : 0;
if (d) {
  mkdirSync("WHITE_PAGES/inbox", { recursive: true });
  writeFileSync("WHITE_PAGES/inbox/" + O.STUB_FERRY_DELIVER + ".md", "a delivered letter\\n");
}
const report = a.includes("--report") ? a[a.indexOf("--report") + 1] : null;
if (report) writeFileSync(report, JSON.stringify({ ran: true, crossing: 293, town_sha: null, date: "${FERRY_DATE}", delivered: d, bounced: 0, committed: false, pushed: false, files: [] }));
`,
  "tools/quest-progress.mjs": `
import { writeFileSync } from "node:fs";
import { call } from "./stub-calls.mjs";
import { O } from "./stub-orders.mjs";
call("quests");
if (O.STUB_QUESTS) writeFileSync("TOWN_BULLETIN/quests.md", O.STUB_QUESTS + "\\n");
`,
  "TOWN_BULLETIN/quests.md": "quests at the founding\n",
  "PROJECTS/the-town-seal/seal.json": "{\"seal\":\"founding\"}\n",
  "PROJECTS/the-town-seal/the-town-seal.html": "<p>founding</p>\n",
  // the seal's fourth input, sent to the sandbox with the other three (POS-988)
  "WHITE_PAGES/mail-ledger.md": "the mail ledger at the founding\n",
};

// POS-988: the seal pair runs in the sandbox, which is sent these two files, the
// seal and the mail ledger, and nothing else: no tools/stub-calls.mjs and no
// environment. So the stubs stand alone, and take their orders from a control
// file at a fixed path that run() writes from the same STUB_SEAL and
// STUB_SEAL_VERIFY_EXIT as before (the stand-in socket does not confine reads).
// The seal writes the HTML too, as the real one does: the sandbox answers with both.
const sealStubs = (ctl) => ({
  "PROJECTS/the-town-seal/seal.mjs": `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
const ctl = existsSync(${JSON.stringify(ctl)}) ? JSON.parse(readFileSync(${JSON.stringify(ctl)}, "utf8")) : {};
if (ctl.calls) appendFileSync(ctl.calls, "seal\\n");
if (ctl.env) writeFileSync(ctl.env, JSON.stringify(Object.keys(process.env).sort()));
const seal = ctl.seal || JSON.parse(readFileSync("PROJECTS/the-town-seal/seal.json", "utf8")).seal;
writeFileSync("PROJECTS/the-town-seal/seal.json", JSON.stringify({ seal }) + "\\n");
writeFileSync("PROJECTS/the-town-seal/the-town-seal.html", "<p>" + seal + "</p>\\n");
`,
  "PROJECTS/the-town-seal/verify.mjs": `
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const ctl = existsSync(${JSON.stringify(ctl)}) ? JSON.parse(readFileSync(${JSON.stringify(ctl)}, "utf8")) : {};
if (ctl.calls) appendFileSync(ctl.calls, "seal-verify\\n");
process.exit(Number(ctl.verifyExit || 0));
`,
});

// ── the office's side, stubbed where the tick and the ferry call it ─────────
const OFFICE_FILES = {
  "stamp-key.pem": "not a key\n",
  // POS-988: the real client, which sends the seal to the socket stand-in
  "tools/town-seal-sandbox.mjs": readFileSync(join(OFFICE, "tools", "town-seal-sandbox.mjs"), "utf8"),
  // POS-994: the real client, which runs the ferry, the verify and the quests through the socket stand-in
  "tools/town-tool-sandbox.mjs": readFileSync(join(OFFICE, "tools", "town-tool-sandbox.mjs"), "utf8"),
  // POS-341: the real tool, run against the town's stub verifier above
  "tools/stamp-verify-owed.mjs": readFileSync(join(OFFICE, "tools", "stamp-verify-owed.mjs"), "utf8"),
  // POS-1320: the real snapshot cutter, which the crossing runs under the lock for the sandbox's verify
  "tools/ferry-snapshot.mjs": readFileSync(join(OFFICE, "tools", "ferry-snapshot.mjs"), "utf8"),
  "deploy/settle-pass.mjs": `
import { appendFileSync } from "node:fs";
if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS, "settle\\n");
process.exit(Number(process.env.STUB_SETTLE_EXIT || 0));
`,
  "deploy/welcome-pass.mjs": `
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const town = process.argv[process.argv.indexOf("--town") + 1];
if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS, "welcome\\n");
if (process.env.STUB_WELCOME) appendFileSync(join(town, "${LEDGER}"), process.env.STUB_WELCOME + "\\n");
if (process.env.STUB_WELCOME_MAKES) {
  const p = join(town, process.env.STUB_WELCOME_MAKES);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, "made by the pass\\n");
}
process.exit(Number(process.env.STUB_WELCOME_EXIT || 0));
`,
  // POS-1309: STUB_DRAIN_ROW leaves a ledger row in the shared clone that no landing carried (a writer outside the stamped seam)
  "tools/town-drain-run.mjs": `
import { appendFileSync } from "node:fs";
import { join } from "node:path";
if (process.env.STUB_DRAIN_ROW) appendFileSync(join(process.env.TOWN_CLONE, "${LEDGER}"), process.env.STUB_DRAIN_ROW + "\\n");
process.exit(Number(process.env.STUB_DRAIN_EXIT || 0));
`,
  // POS-349: the ballot pass is the office's (it judges from the store); the
  // ferry runs it from inside the town clone, so the stub writes there.
  // POS-1320: the crossing runs it twice. --plan <file> on the snapshot (--town): the rows and the receipt are written THERE and
  // the plan says so; --land <file> in the shared clone (--town): the planned rows and receipt are put there, for the shell's
  // commit. Without either, the one pass in the working directory, as before.
  // POS-1309 (week 52 taking main): with STAMP_LINES=store, --land lands each planned stake's rows AND its receipt in its own
  // commit, pushed, as src/ballots-store.mjs § landPlannedStake does through the store, so the shell's catch-all finds nothing of
  // it. STUB_LAND_UNRECORDED lands it and then answers B as the real --land does (said by name, exit 0); STUB_LAND_RAW leaves the
  // rows on disk uncommitted instead (a landing outside the stamped seam). The store's own transaction is the real landing's,
  // tested in test/ballot-posts.test.mjs and test/stamp-path-writers.test.mjs.
  "tools/ballot-pass-run.mjs": `
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const a = process.argv;
const at = (f) => (a.includes(f) ? a[a.indexOf(f) + 1] : null);
const town = at("--town") ?? ".";
const mode = at("--plan") ? "--plan" : at("--land") ? "--land" : null;
if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS, (mode ? "ballot " + mode : "ballot") + "\\n");
const put = (rows) => {
  for (const r of rows) appendFileSync(join(town, "${LEDGER}"), r + "\\n");
  mkdirSync(join(town, "WHITE_PAGES/office/outbox"), { recursive: true });
  writeFileSync(join(town, "WHITE_PAGES/office/outbox/ballot-receipt.md"), "your ballot was counted\\n");
};
if (mode === "--land") {
  const plan = JSON.parse(readFileSync(at("--land"), "utf8"));
  if (plan.rows.length) {
    put(plan.rows);
    if (process.env.STAMP_LINES === "store" && !process.env.STUB_LAND_RAW) {
      execFileSync("git", ["-C", town, "add", "--", "${LEDGER}", "WHITE_PAGES/office/outbox/ballot-receipt.md"]);
      execFileSync("git", ["-C", town, "commit", "-qm", "ballot: crossing pass (stub-letter)"]);
      execFileSync("git", ["-C", town, "push", "-q"]);
      if (process.env.STUB_LAND_UNRECORDED) {
        const c = execFileSync("git", ["-C", town, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
        console.error("[ballot-pass] LANDED, NOT RECORDED stub-letter (commit " + c + "): the stake landed in the town's ledger, and the office's record did not take its vote or its ledger lines — do NOT stake it again");
      }
    }
  }
} else {
  const rows = process.env.STUB_BALLOT ? String(process.env.STUB_BALLOT).split("|") : [];
  if (rows.length) put(rows);
  if (mode) writeFileSync(at("--plan"), JSON.stringify({ rows }) + "\\n");
}
`,
  // POS-1309: the operator's landing for a town verb's lines. Its shell-facing contract is tools/stamp-land.mjs's: the ledger
  // alone, when it holds new lines past HEAD, lands as ONE commit with --message, pushed; nothing new is exit 0 and no commit; a
  // moved past or a red verify (a "RED" line) is exit 1 with nothing committed. Week 52's single-hold unit ran it as its landstore
  // guard; since week 52 took main's short holds (POS-1320) NOTHING IN THE CROSSING CALLS IT (its whole-ledger verify would put the
  // locked scan back under the lock: Rivet on POS-1309, 2026-12-10), so it stays stubbed here only to record a call, and the
  // store-mode cases assert there is none. The real landing is tested in test/stamp-path-writers.test.mjs.
  "tools/stamp-land.mjs": `
import { appendFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const a = process.argv;
const clone = a[a.indexOf("--clone") + 1];
const msg = a[a.indexOf("--message") + 1];
if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS, "stamp-land\\n");
if (!clone || !msg || !a.includes("--clone") || !a.includes("--message")) { console.error("usage: stamp-land.mjs --clone <town clone> --message <commit message>"); process.exit(2); }
const now = readFileSync(join(clone, "${LEDGER}"), "utf8");
const committed = execFileSync("git", ["-C", clone, "show", "HEAD:${LEDGER}"], { encoding: "utf8" });
if (now === committed) { console.log("[stamp-land] the ledger holds nothing new: nothing to land"); process.exit(0); }
if (!now.startsWith(committed)) { console.error("[stamp-land] NOT LANDED: the stamp ledger on disk is not its committed bytes plus new lines"); process.exit(1); }
if (now.slice(committed.length).includes("RED")) { console.error("[stamp-land] NOT LANDED: the town's stamp-verify is red over the ledger as it stands"); process.exit(1); }
execFileSync("git", ["-C", clone, "add", "--", "${LEDGER}"]);
execFileSync("git", ["-C", clone, "commit", "-qm", msg, "--", "${LEDGER}"]);
execFileSync("git", ["-C", clone, "push", "-q"]);
console.log("[stamp-land] landed through the store");
`,
  // POS-349: the tick takes the ballot files in as posts, store-only and non-fatal.
  "tools/ballots-backfill.mjs": `process.exit(0);\n`,
  // POS-347: the standing drain renders the town's standing ledger from the
  // store; this tick has no store, and the drain is non-fatal either way.
  "tools/standing-drain.mjs": `process.exit(0);\n`,
  // POS-353: the gangway drain, the same shape.
  "tools/gangway-drain.mjs": `process.exit(0);\n`,
  // POS-341: the mint pass is the office's runner, deciding from the store. Its
  // shell-facing contract: append the owed rows, verify, and only a green verify
  // commits and pushes them (with --message's subject); a red one leaves the
  // export as it arrived and exits 1. It records "mint-run --append", so the call
  // trail says which branch of the STAMP_LINES switch ran.
  "world2/tools/stamp-mint-run.mjs": `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const a = process.argv;
const clone = a[a.indexOf("--clone") + 1];
const msg = a.includes("--message") ? a[a.indexOf("--message") + 1] : "mint: crossing pass";
const ledger = join(clone, "${LEDGER}");
// POS-1166, the keep tick's two halves. --prepare <plan>: on the tick's snapshot, append the owed rows and verify them (a red one
// leaves the snapshot as it arrived, exit 1), then write the plan. --land <plan>: in the shared clone, under the lock, commit and
// push the candidate the shell put there; STUB_RUN_LOST_RACE makes the push lose to another writer (the clone ends at the remote's
// tip, nothing of the tick's landed, exit 4: overtaken).
if (a.includes("--prepare")) {
  if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS, "mint-run --prepare\\n");
  const plan = a[a.indexOf("--prepare") + 1];
  // POS-1912: STUB_PREPARE_STAKED is another writer's row landing on the shared clone after the snapshot was cut (every time; with
  // STUB_PREPARE_STAKED_ONCE, only the first). The store is then ahead of the snapshot, and the runner's contract is: told of the
  // shared clone (--shared), it sees the town carries the row and answers 4; not told, it refuses, exit 1. STUB_PREPARE_LOST is a
  // row the store holds and the town does not: exit 1 either way. The real judgment is tested in test/stamp-mint-run.test.mjs.
  const lost = () => { console.error("FATAL: the stamp ledger's export holds 1 lines and the store 2: the export lost lines the store recorded. Nothing was written."); process.exit(1); };
  if (process.env.STUB_PREPARE_LOST) lost();
  const town = process.env.TOWN_CLONE, stakedOnce = town + ".staked-once";
  if (process.env.STUB_PREPARE_STAKED && !(process.env.STUB_PREPARE_STAKED_ONCE && existsSync(stakedOnce))) {
    writeFileSync(stakedOnce, "staked\\n");
    appendFileSync(join(town, "${LEDGER}"), process.env.STUB_PREPARE_STAKED + "\\n");
    execFileSync("git", ["-C", town, "commit", "-qam", "a stake"]);
    execFileSync("git", ["-C", town, "push", "-q"]);
    if (!a.includes("--shared") || a[a.indexOf("--shared") + 1] !== town) lost();
    console.error("FATAL: the town's record moved after this snapshot was taken");
    process.exit(4);
  }
  const rows = process.env.STUB_APPEND ? process.env.STUB_APPEND.split("|") : [];
  const arrived = readFileSync(ledger, "utf8");
  for (const r of rows) appendFileSync(ledger, r + "\\n");
  if (readFileSync(ledger, "utf8").split("\\n").some((l) => l.includes("RED"))) {
    writeFileSync(ledger, arrived);
    console.error("FATAL: stamp-verify is red over the appended ledger; nothing committed");
    process.exit(1);
  }
  // POS-1309: STUB_PREPARE_NOPLAN appends the rows and leaves the plan empty, a store-mode candidate with no store plan
  writeFileSync(plan, process.env.STUB_PREPARE_NOPLAN ? "" : JSON.stringify({ appended: rows.length }) + "\\n");
  process.exit(0);
}
if (a.includes("--land")) {
  if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS, "mint-run --land\\n");
  // POS-1320: STUB_RUN_LOST_RACE_ONCE loses only the first landing's race, so the crossing's second plan can land
  const once = clone + ".lost-once";
  if (process.env.STUB_RUN_LOST_RACE && !(process.env.STUB_RUN_LOST_RACE_ONCE && existsSync(once))) {
    if (process.env.STUB_RUN_LOST_RACE_ONCE) writeFileSync(once, "lost\\n");
    const w = clone + ".other-" + process.pid; // one per lost race: the crossing may lose more than one
    execFileSync("git", ["clone", "-q", execFileSync("git", ["-C", clone, "remote", "get-url", "origin"], { encoding: "utf8" }).trim(), w]);
    appendFileSync(join(w, "${LEDGER}"), process.env.STUB_RUN_LOST_RACE + "\\n");
    execFileSync("git", ["-C", w, "commit", "-qam", "mint: the other writer's pass"]);
    execFileSync("git", ["-C", w, "push", "-q"]);
    execFileSync("git", ["-C", clone, "checkout", "-q", "HEAD", "--", "${LEDGER}"]);
    execFileSync("git", ["-C", clone, "pull", "-q", "--ff-only"]);
    console.error("FATAL: the plan's push lost a race (another writer landed on the town's main first); its commit is unmade and nothing is decided again in this tick: the next tick decides from the new head");
    process.exit(4);
  }
  execFileSync("git", ["-C", clone, "add", "${LEDGER}"]);
  execFileSync("git", ["-C", clone, "commit", "-qm", msg]);
  execFileSync("git", ["-C", clone, "push", "-q"]);
  // POS-1309: STUB_MINT_LAND_UNRECORDED is the runner's B: the commit landed and the store's COMMIT failed after it (exit 5)
  if (process.env.STUB_MINT_LAND_UNRECORDED) { console.error("[stamp-lines] LANDED, NOT RECORDED: commit " + execFileSync("git", ["-C", clone, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() + " is the act's, and the store's transaction failed after it (stub)"); process.exit(5); }
  process.exit(0);
}
if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS, "mint-run --append\\n");
// POS-447: a pass that lost its push race to another writer and then refused
// (its last re-decide) leaves the clone at the remote's tip, clean, and exits 1.
// The other writer's row reaches origin here, and the clone follows it.
if (process.env.STUB_RUN_LOST_RACE) {
  appendFileSync(ledger, process.env.STUB_RUN_LOST_RACE + "\\n");
  execFileSync("git", ["-C", clone, "commit", "-qam", "mint: the other writer's pass"]);
  execFileSync("git", ["-C", clone, "push", "-q"]);
  execFileSync("git", ["-C", clone, "reset", "-q", "--hard", "HEAD~1"]);
  execFileSync("git", ["-C", clone, "merge", "-q", "--ff-only", "origin/main"]);
  console.error("FATAL: the stamp chain's head moved under the mint 3 times running (another writer is appending; 3 of them a lost push race); nothing appended — the next pass decides again");
  process.exit(1);
}
if (process.env.STUB_APPEND) {
  const arrived = readFileSync(ledger, "utf8");
  for (const r of process.env.STUB_APPEND.split("|")) appendFileSync(ledger, r + "\\n");
  if (readFileSync(ledger, "utf8").split("\\n").some((l) => l.includes("RED"))) {
    writeFileSync(ledger, arrived);
    console.error("FATAL: stamp-verify is red over the appended ledger; nothing committed");
    process.exit(1);
  }
  execFileSync("git", ["-C", clone, "add", "${LEDGER}"]);
  execFileSync("git", ["-C", clone, "commit", "-qm", msg]);
  execFileSync("git", ["-C", clone, "push", "-q"]);
}
`,
  // POS-341 part 4: the quest snapshot on the store's key base, the switch's
  // branch of the ferry's quest step. Its shell-facing contract is --snapshot's:
  // write TOWN_BULLETIN/quests.md (the shell commits it). "quests-run" in the
  // call trail says which branch ran.
  "world2/tools/quest-snapshot-run.mjs": `
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const a = process.argv;
const clone = a[a.indexOf("--clone") + 1];
if (process.env.STUB_CALLS) appendFileSync(process.env.STUB_CALLS, "quests-run\\n");
if (process.env.STUB_QUESTS) writeFileSync(join(clone, "TOWN_BULLETIN/quests.md"), process.env.STUB_QUESTS + "\\n");
`,
  // the store's catch-up of lines a shell committed, and the ferry's ingest: no-ops here
  "world2/tools/stamp-lines.mjs": `process.exit(0);\n`,
  "deploy/town-index-ingest.sh": 'echo "[town-index] stub" >&2; exit "${STUB_INGEST_EXIT:-0}"\n',
  "world2/tools/settlements-backfill.mjs": `console.log("0 rows written");\n`,
  "src/hydrate.mjs": `
import { writeFileSync } from "node:fs";
writeFileSync(process.argv[process.argv.indexOf("--db") + 1], "hydrated\\n");
`,
  "src/world-hydrate.mjs": `
import { writeFileSync } from "node:fs";
writeFileSync(process.argv[process.argv.indexOf("--db") + 1], "hydrated\\n");
`,
  // The keeping tick's last step and the witness that it ran past the lock.
  // office.db is no script's to write since POS-268 5b; the world hydration
  // (deploy/office-world-hydrate.sh, not staged here) reports itself skipped.
  "deploy/publish-windows.mjs": `
import { writeFileSync } from "node:fs";
writeFileSync("panes-published", "yes\\n");
`,
};

const BIN = {
  // The lock is the box's; one run at a time here, so it only has to succeed.
  flock: "#!/bin/sh\nexit 0\n",
  // The door answers with what the snapshot holds, so the receipt loop ends at once.
  curl: `#!/bin/sh\nprintf 'HTTP/1.1 200 OK\\r\\nX-Postmark-As-Of: %s\\r\\n\\r\\n' "$(git -C "$TOWN_CLONE" rev-parse HEAD)"\n`,
};

let seq = 0;
const write = (root, files) => {
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
};

/** A scratch town (bare origin + a clone) and an office root. `ledger` is the committed ledger. */
function fixture(ledger) {
  const root = join(scratch, `run-${++seq}`);
  const origin = join(root, "town.git");
  const seed = join(root, "seed");
  const town = join(root, "town");
  const office = join(root, "office");
  const bin = join(root, "bin");
  const g = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...GIT_ENV } });

  const orders = fwd(join(root, "orders.json"));
  const tools = Object.fromEntries(Object.entries(TOWN_TOOLS).map(([k, v]) => [k, v.replaceAll("__ORDERS__", orders)]));
  const townFiles = { ...tools, ...sealStubs(fwd(join(root, "seal-ctl.json"))) };
  write(seed, { ...townFiles, [LEDGER]: ledger.map((l) => `${l}\n`).join("") });
  // Byte-exact on every platform: a CRLF checkout would read as a dirty clone.
  g("init", "-q", "-b", "main", seed);
  g("-C", seed, "config", "core.autocrlf", "false");
  g("-C", seed, "add", "-A");
  g("-C", seed, "commit", "-qm", "founding");
  g("init", "-q", "--bare", "-b", "main", origin);
  g("-C", seed, "push", "-q", origin, "main");
  g("clone", "-q", "-c", "core.autocrlf=false", origin, town);
  g("-C", town, "config", "user.email", "pen@postmark.invalid");
  g("-C", town, "config", "user.name", "pen");
  write(office, OFFICE_FILES);
  // POS-994: the tick and the ferry run the town's modules through the office's
  // loader, as the office's pinned copies. The fixture office carries the real
  // loader and pins of THIS town's stubs, so the stubs are what run.
  write(office, {
    "src/town-tool.mjs": readFileSync(join(OFFICE, "src", "town-tool.mjs"), "utf8"),
    "src/stamp-verify-pinned.mjs": readFileSync(join(OFFICE, "src", "stamp-verify-pinned.mjs"), "utf8"),
  });
  const pinned = collect((p) => Buffer.from(townFiles[p]), MODULES.filter((m) => townFiles[`tools/${m}`] !== undefined));
  for (const [p, { bytes }] of pinned) write(join(office, "src", "town-pins"), { [p]: bytes });
  write(join(office, "src", "town-pins"), { "PINS.json": JSON.stringify(manifest(pinned, { townCommit: "d".repeat(40), readAt: "2026-11-16T00:00:00Z" })) });
  write(bin, BIN);
  return { root, origin, town, office, bin, g };
}

function envFor(fx, extra) {
  return {
    ...process.env,
    ...GIT_ENV,
    TOWN_PINS_DIR: "", // the fixture office's own pins, never the suite clone's
    PATH: `${fx.bin}${delimiter}${process.env.PATH}`,
    TOWN_CLONE: fwd(fx.town),
    WORLD_CLONE: fwd(fx.town),
    TOWN_LOCK: fwd(join(fx.root, "town.lock")),
    STUB_CALLS: join(fx.root, "calls.txt"),
    STUB_VERIFY_COUNT: join(fx.root, "verify-count.txt"),
    STUB_HANG_MARK: join(fx.root, "hanging"),
    TOWN_SEAL_SOCKET: fx.sealSocket,
    TOWN_TOOL_SOCKET: fx.toolSocket,
    TOWN_VERIFY_SNAPSHOT_SOCKET: fx.snapshotSocket,
    ...extra,
  };
}

/** The shipped tick, with its office root moved into the fixture. */
function tickScript(fx) {
  const text = readFileSync(join(OFFICE, "deploy", "office-keep.sh"), "utf8");
  const hits = text.split("/srv/postmark-office").length - 1;
  assert.ok(hits >= 4, `the tick names /srv/postmark-office ${hits} time(s); the key (x2), the welcome pass and the lock were expected`);
  const out = join(fx.root, "office-keep.sh");
  writeFileSync(out, text.replaceAll("/srv/postmark-office", fwd(fx.office)));
  return out;
}

/** The ferry's ExecStart, joined the way systemd joins it. */
function ferryExecStart() {
  const unit = readFileSync(join(OFFICE, "deploy", "postmark-ferry.service"), "utf8");
  const line = unit.replace(/\\\n/g, " ").split("\n").find((l) => l.startsWith("ExecStart="));
  assert.ok(line, "the ferry unit has no ExecStart");
  return line.slice("ExecStart=".length).trim();
}

/** The crossing the unit runs (POS-1320: deploy/ferry-crossing.sh, which takes the town lock itself, in short holds). */
const ferryText = () => readFileSync(join(OFFICE, "deploy", "ferry-crossing.sh"), "utf8");

/** The shipped crossing, with its office root moved into the fixture: the path of the copy to run. */
function ferryScript(fx) {
  const text = ferryText();
  assert.ok(text.includes("/srv/postmark-office/tools/town-drain-run.mjs") && text.includes("/usr/bin/node"),
    "the ferry's drain path moved; the fixture root substitution would miss it");
  fx.sealSocket ??= startSealSocket(join(fx.root, "seal.sock"));
  // the sandbox checks the clone against THIS fixture's pins, as the box's checks prod's (POS-994)
  fx.toolSocket ??= startToolSocket(join(fx.root, "tool.sock"), fx.town, { pinsDir: join(fx.office, "src", "town-pins") });
  // POS-1320 (#1363 F1): the verifies' own profile, serving the crossing's snapshot (deploy/ferry-crossing.sh § VTREE) and no clone
  fx.snapshotSocket ??= startSnapshotSocket(join(fx.root, "verify-snapshot.sock"), join(dirname(fx.town), "crossing-snapshot", "tree"),
    { pinsDir: join(fx.office, "src", "town-pins") });
  const out = join(fx.root, "ferry-crossing.sh");
  writeFileSync(out, text.replaceAll("/usr/bin/node", "node").replaceAll("/srv/postmark-office", fwd(fx.office)));
  return out;
}

/** The seal stubs' orders, and the sandboxed town tools' (POS-994), from the same STUB_ variables the other stubs read. */
function sealOrders(fx, extra = {}) {
  writeFileSync(join(fx.root, "seal-ctl.json"), JSON.stringify({
    calls: join(fx.root, "calls.txt"), seal: extra.STUB_SEAL, verifyExit: extra.STUB_SEAL_VERIFY_EXIT, env: extra.STUB_SEAL_ENV,
  }));
  const env = envFor(fx, extra);
  writeFileSync(join(fx.root, "orders.json"), JSON.stringify(Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith("STUB_")))));
}

const run = (fx, argv, extra) => (sealOrders(fx, extra), spawnSync(SH, argv, { cwd: fx.office, env: envFor(fx, extra), encoding: "utf8", timeout: 120000 }));

/**
 * Run under a wrapper that signals the whole process group with TERM once the
 * verify stub says it is hanging — systemd stopping the unit kills its cgroup
 * the same way. The wrapper traps TERM itself so it lives to report.
 */
function runKilled(fx, argv, extra) {
  sealOrders(fx, extra);
  const quoted = argv.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ");
  const mark = fwd(join(fx.root, "hanging"));
  const wrapper = `${SH} ${quoted} & p=$!; trap 'echo wrapper-saw-term' TERM; `
    + `n=0; while [ ! -f '${mark}' ] && [ $n -lt 600 ]; do sleep 0.1; n=$((n+1)); done; `
    + `sleep 0.3; kill -TERM 0; wait $p; echo "rc=$?"`;
  return spawnSync(SH, ["-c", wrapper], {
    cwd: fx.office, env: envFor(fx, extra), encoding: "utf8", timeout: 120000,
    detached: process.platform !== "win32",
  });
}

const status = (fx) => fx.g("-C", fx.town, "status", "--porcelain", "--untracked-files=all").trim();
const tracked = (fx) => fx.g("-C", fx.town, "status", "--porcelain", "--untracked-files=no").trim();
const head = (fx) => fx.g("-C", fx.town, "rev-parse", "HEAD").trim();
const originHead = (fx) => fx.g("-C", fx.origin, "rev-parse", "main").trim();
const ledgerAt = (fx) => readFileSync(join(fx.town, LEDGER), "utf8");
const calls = (fx) => existsSync(join(fx.root, "calls.txt")) ? readFileSync(join(fx.root, "calls.txt"), "utf8").trim().split("\n") : [];

// ═════════════════════════════════════════════════════════════════════════════
// THE TICK
// ═════════════════════════════════════════════════════════════════════════════

test("tick · control: a green ledger gets the pass's rows committed and pushed, and the clone ends clean", { skip }, () => {
  const fx = fixture(["row 1", "row 2"]);
  const r = run(fx, [tickScript(fx)], { STUB_APPEND: "mint row 3", STUB_WELCOME: "welcome row 4" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(status(fx), "", "the clone ends clean");
  const shown = fx.g("-C", fx.origin, "show", `main:${LEDGER}`);
  assert.match(shown, /mint row 3\nwelcome row 4\n$/, "both rows reached origin");
  assert.deepEqual(calls(fx), ["settle", "verify", "mint --append --repo", "welcome", "verify"], "the joins settle first; a verify before the write and one after it");
  assert.doesNotMatch(r.stderr, /ROLLED BACK|catch-up OFF|FAILED/);
  assert.ok(existsSync(join(fx.office, "panes-published")), "the tick went on to publish the panes");
});

test("tick · a ledger that arrives red gets nothing appended, and the journal says the catch-up is off", { skip }, () => {
  const fx = fixture(["row 1", "Wildcat's line, RED since 13:59Z"]);
  const before = ledgerAt(fx);
  const at = head(fx);
  const r = run(fx, [tickScript(fx)], { STUB_APPEND: "mint row 3", STUB_WELCOME: "Corey's welcome" });
  assert.equal(r.status, 0, `the tick itself carries on: ${r.stderr}`);
  assert.deepEqual(calls(fx), ["settle", "verify"], "neither the mint nor the welcome pass ran onto a red ledger");
  assert.equal(ledgerAt(fx), before, "not one byte appended");
  assert.equal(status(fx), "", "the clone is as clean as it arrived");
  assert.equal(head(fx), at);
  assert.match(r.stderr, /mint catch-up OFF — the ledger arrived red/, "the journal names why the catch-up is off");
  assert.ok(existsSync(join(fx.office, "panes-published")), "the tick's real work still ran");
});

test("tick · a verify that fails after the write restores the ledger and removes what the pass created, and nothing else", { skip }, () => {
  const fx = fixture(["row 1", "row 2"]);
  // A resident's untracked file that was there before the tick: not the pass's to remove.
  mkdirSync(join(fx.town, "WHITE_PAGES", "someone"), { recursive: true });
  writeFileSync(join(fx.town, "WHITE_PAGES", "someone", "draft.md"), "a draft that predates the tick\n");
  const before = ledgerAt(fx);
  const at = head(fx);
  const pushed = originHead(fx);
  const r = run(fx, [tickScript(fx)], {
    STUB_APPEND: "mint row 3", STUB_WELCOME: "a welcome the verify refuses: RED",
    STUB_WELCOME_MAKES: "WHITE_PAGES/made-by-the-pass.md",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(calls(fx), ["settle", "verify", "mint --append --repo", "welcome", "verify"]);
  assert.equal(tracked(fx), "", "no tracked file left modified: every pull and pen write can proceed");
  assert.equal(ledgerAt(fx), before, "the ledger is back to its arrival bytes");
  assert.equal(existsSync(join(fx.town, "WHITE_PAGES", "made-by-the-pass.md")), false, "the path the pass created is gone");
  assert.equal(readFileSync(join(fx.town, "WHITE_PAGES", "someone", "draft.md"), "utf8"), "a draft that predates the tick\n",
    "an untracked file that was there before the pass is left alone");
  assert.equal(head(fx), at, "no commit");
  assert.equal(originHead(fx), pushed, "no push");
  // POS-1166: the pass wrote only its own snapshot, never the shared clone, so there is nothing to roll back there
  assert.doesNotMatch(r.stderr, /mint catch-up ROLLED BACK/);
  assert.match(r.stderr, /mint catch-up FAILED \(non-fatal\) — the plan's lines above name why; nothing reached the town clone/);
});

test("tick · a tick killed during the post-write verify leaves the shared clone exactly as it arrived (POS-1166: the verify runs on the plan's snapshot)", { skip }, () => {
  const fx = fixture(["row 1", "row 2"]);
  const before = ledgerAt(fx);
  const at = head(fx);
  const r = runKilled(fx, [tickScript(fx)], { STUB_APPEND: "mint row 3", STUB_WELCOME: "welcome row 4", STUB_VERIFY_HANG: "2" });
  assert.ok(existsSync(join(fx.root, "hanging")), `the kill never happened: ${r.stdout} ${r.stderr}`);
  assert.match(r.stdout, /rc=(143|130|129)/, `the tick died of the signal: ${r.stdout}`);
  assert.equal(ledgerAt(fx), before, `the killed tick's rows never reached the shared clone: ${r.stdout} ${r.stderr}`);
  assert.equal(head(fx), at, "no commit");
  assert.equal(status(fx), "", "and the clone is clean");
});

test("tick · a quiet tick (nothing owed) costs one verify, as before", { skip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [tickScript(fx)], {});
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(calls(fx), ["settle", "verify", "mint --append --repo", "welcome"],
    "the arrival check already read these bytes; a second verify would lengthen every tick's lock hold for nothing");
  assert.equal(status(fx), "");
});

test("tick · merged joins settle BEFORE the join-bundle pass, and a failed settle stops nothing", { skip }, () => {
  // THE ORDER IS THE WHOLE FIX (Keemin, 2026-09-29). A handle bound before the
  // welcome pass is paid under its GitHub id; one bound after it is paid under
  // its card username, and binding it then puts two welcome lines in one house
  // (Wildcat, 2026-09-28). Read from the calls the shipped tick makes, not its text.
  const fx = fixture(["row 1"]);
  const r = run(fx, [tickScript(fx)], { STUB_WELCOME: "welcome row 2", STUB_SETTLE_EXIT: "1" });
  assert.equal(r.status, 0, r.stderr);
  const seen = calls(fx);
  assert.ok(seen.indexOf("settle") !== -1 && seen.indexOf("settle") < seen.indexOf("welcome"),
    `the settle pass runs before the welcome pass: ${seen.join(", ")}`);
  assert.equal(seen.filter((c) => c === "settle").length, 1, "once per tick");
  assert.match(r.stderr, /settle pass FAILED \(non-fatal\)/, "a settle that fails says so");
  assert.match(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /welcome row 2\n$/, "and the welcome still ran and landed");
});

// ═════════════════════════════════════════════════════════════════════════════
// THE FERRY
// ═════════════════════════════════════════════════════════════════════════════

test("ferry · the unit's script survives systemd's reading of it", () => {
  // POS-1320: the ExecStart is one command, the crossing's script, which systemd reads no further than its path
  const exec = ferryExecStart();
  assert.equal(exec, "/bin/sh /srv/postmark-office/deploy/ferry-crossing.sh", "the unit runs the crossing's script, and nothing holds town.lock around it");
  assert.doesNotMatch(exec, /%|#|\$\{/, "systemd expands % specifiers, comments and ${VAR} in ExecStart before sh sees them");
  // every hold that writes the shared clone arms its undo before its first write, and the crossing's end trap before anything
  const text = ferryText();
  const end = text.indexOf("trap finish EXIT");
  assert.ok(end !== -1, "the ferry carries no EXIT trap");
  const undo = text.indexOf("trap hold_undo EXIT");
  assert.ok(undo !== -1 && end < undo, "the crossing's end trap comes first, then the delivery's undo");
  assert.ok(undo < text.indexOf("tools/town-drain-run.mjs &&") && undo < text.indexOf("town-tool-sandbox.mjs ferry"),
    "the undo is armed before the first write");
  assert.ok(text.indexOf("reset --hard -q HEAD", undo) !== -1, "the opening reset/clean pair stays as the backstop");
});

test("ferry · control: a green crossing commits every pass and ends clean, with no rollback", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], {
    STUB_FERRY_DELIVER: "letter-1", STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3",
    STUB_QUESTS: "quests moved", STUB_SEAL: "resealed",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx), "everything pushed");
  const log = fx.g("-C", fx.town, "log", "--format=%s", "-6").trim().split("\n");
  assert.deepEqual(log.slice(0, 5), ["seal: re-seal at the crossing", "quests: crossing leaderboard", "ballot: crossing pass", "mint: crossing pass", FERRY_SUBJECT]);
  assert.doesNotMatch(r.stderr, /a gate refused/);
});

// ── POS-1112: A PUSH THAT LOST A RACE IS REBASED ONCE AND PUSHED ONCE MORE, AT THE GATE, THE QUESTS AND THE SEAL ONLY ──
// LAW (Wright, 18 November 2026): "On 'fetch first', the publish step rebases once onto the new main and retries. A conflict (not just
// 'fetch first') still fails loudly, as now". Rivet (11 December): the gate's push, the quests and the seal; never the mint or the ballots.
// The race is real: a `git` on the crossing's PATH that, just before the push whose commit carries the named subject, lets another
// writer land on origin's main (a clone of the same bare origin), and then runs the real push, which meets "fetch first".
// test/ferry-push-once-more.test.mjs holds each branch of push_once_more itself (conflict, second refusal, other refusals).
// THE CAN-FAIL FLIP: push_once_more `return 1` straight after the first refusal → the gate, quests and window-seal tests red.
function raceBefore(fx, subject, file, body) {
  const realGit = spawnSync(SH, ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  const other = fwd(join(fx.root, "other-writer"));
  writeFileSync(join(fx.root, "race.sh"), `"${realGit}" clone -q "${fwd(fx.origin)}" "${other}" && mkdir -p "$(dirname "${other}/${file}")" && printf '%s\\n' ${JSON.stringify(body)} > "${other}/${file}" && "${realGit}" -C "${other}" add -A && "${realGit}" -C "${other}" commit -qm "another writer: ${file}" && "${realGit}" -C "${other}" push -q\n`);
  writeFileSync(join(fx.bin, "git"), `#!/bin/sh
d=.; [ "$1" = "-C" ] && d="$2"
case " $* " in *" push "*)
  if [ ! -e "${fwd(fx.root)}/raced" ] && [ "$("${realGit}" -C "$d" log -1 --format=%s 2>/dev/null)" = ${JSON.stringify(subject)} ]; then
    : > "${fwd(fx.root)}/raced"; . "${fwd(join(fx.root, "race.sh"))}"
  fi ;;
esac
exec "${realGit}" "$@"
`);
  chmodSync(join(fx.bin, "git"), 0o755);
  return () => existsSync(join(fx.root, "raced"));
}
const GREEN = { STUB_FERRY_DELIVER: "letter-1", STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3", STUB_QUESTS: "quests moved", STUB_SEAL: "resealed" };
const originLog = (fx) => fx.g("-C", fx.origin, "log", "--format=%s", "main").trim().split("\n");

test("ferry · POS-1112: the gate's push after the drain meets a clone behind main, rebases once, and the crossing lands whole", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  // the Testing site, 2026-11-28: the gate pushes right after the drain with no pull first, and the clone was behind
  const raced = raceBefore(fx, "founding", "WITNESS/record-1.json", "{\"n\":1}");
  const r = run(fx, [ferryScript(fx)], GREEN);
  assert.ok(raced(), "control: another writer landed before the gate's push");
  assert.match(r.stderr, /\(fetch first\)/, "control: the gate's push was refused as fetch first");
  assert.equal(r.status, 0, `the crossing completed: ${r.stderr}`);
  assert.match(r.stderr, /the gate's push after the drain: rebased once and pushed/);
  assert.equal(head(fx), originHead(fx), "everything pushed");
  assert.ok(originLog(fx).includes("another writer: WITNESS/record-1.json"), "the other writer's commit stands");
  assert.deepEqual(originLog(fx).slice(0, 2), ["seal: re-seal at the crossing", "quests: crossing leaderboard"]);
});

test("ferry · POS-1112: the quests push loses a race to a resident's window push, rebases once, and the leaderboard and the seal land", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  // crossing 351 (4 December): a resident's own window push landed about a minute before the leaderboard's
  const raced = raceBefore(fx, "quests: crossing leaderboard", "WHITE_PAGES/someone/WINDOW/window.html", "<p>a window</p>");
  const r = run(fx, [ferryScript(fx)], GREEN);
  assert.ok(raced(), "control: the window landed before the leaderboard's push");
  assert.equal(r.status, 0, `the crossing completed: ${r.stderr}`);
  assert.match(r.stderr, /the quests leaderboard: rebased once and pushed/);
  assert.deepEqual(originLog(fx).slice(0, 3), ["seal: re-seal at the crossing", "quests: crossing leaderboard", "another writer: WHITE_PAGES/someone/WINDOW/window.html"]);
  assert.equal(head(fx), originHead(fx));
  assert.equal(status(fx), "");
});

test("ferry · POS-1112: the seal push loses a race to a window push and lands; a race that moved the mail ledger fails loudly and lands no seal", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const raced = raceBefore(fx, "seal: re-seal at the crossing", "WHITE_PAGES/someone/WINDOW/window.html", "<p>a window</p>");
  const r = run(fx, [ferryScript(fx)], GREEN);
  assert.ok(raced(), "control: the race ran");
  assert.equal(r.status, 0, `the crossing completed: ${r.stderr}`);
  assert.match(r.stderr, /the seal: rebased once and pushed/);
  assert.equal(originLog(fx)[0], "seal: re-seal at the crossing");
  // THE GUARD: the seal reads WHITE_PAGES/mail-ledger.md, so a seal computed before the ledger moved never lands over it
  const fy = fixture(["row 1"]);
  const raced2 = raceBefore(fy, "seal: re-seal at the crossing", "WHITE_PAGES/mail-ledger.md", "the mail ledger, moved");
  const g = run(fy, [ferryScript(fy)], GREEN);
  assert.ok(raced2(), "control: the race ran");
  assert.notEqual(g.status, 0, "the unit fails loudly");
  assert.match(g.stderr, /the seal: what landed first touches what this step read or wrote \(WHITE_PAGES\/mail-ledger\.md \)/);
  assert.equal(originLog(fy)[0], "another writer: WHITE_PAGES/mail-ledger.md", "no seal landed over the moved ledger");
  assert.equal(originLog(fy)[1], "quests: crossing leaderboard", "what landed before the seal stands");
  assert.equal(tracked(fy), "", "the hold's undo left the clone clean");
});

for (const [what, subject] of [["the mint's push", "mint: crossing pass"], ["the ballot belt's push", "ballot: crossing pass"]]) {
  test(`ferry · POS-1112: ${what} that loses a race is NOT rebased: the crossing fails as before, and the next one plans again`, { skip: fskip }, () => {
    const fx = fixture(["row 1"]);
    const raced = raceBefore(fx, subject, "WHITE_PAGES/someone/WINDOW/window.html", "<p>a window</p>");
    const r = run(fx, [ferryScript(fx)], GREEN);
    assert.ok(raced(), `control: the race ran before ${what}`);
    assert.match(r.stderr, /\(fetch first\)/, "control: the push was refused as fetch first");
    // Rivet (POS-1112): "A blind rebase there would land a plan verified against an older base."
    assert.notEqual(r.status, 0, "the unit fails, as before");
    assert.doesNotMatch(r.stderr, /rebas/, "nothing was rebased");
    assert.ok(!originLog(fx).includes(subject), `${what}'s commit did not land`);
  });
}

test("ferry · a red verify after the mint leaves the clone at its last commit, and the delivery stays", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { STUB_FERRY_DELIVER: "letter-1", STUB_APPEND: "mint row 2 RED" });
  assert.notEqual(r.status, 0, "the refusal is still loud: the unit fails");
  assert.equal(status(fx), "", "no mint row left on disk");
  assert.equal(fx.g("-C", fx.town, "log", "--format=%s", "-1").trim(), FERRY_SUBJECT, "the committed delivery stays");
  assert.equal(ledgerAt(fx), "row 1\n");
  // POS-1320: the red verify was the snapshot's, off the lock, so the shared clone was never written and there is nothing to undo
  assert.match(r.stderr, /\[ferry\] the crossing stopped \(exit 1\) at stage verify/);
  assert.doesNotMatch(r.stderr, /\[ferry\] town lock held \d+ ms \(landing\)/, "nothing was landed: the landing hold never ran");
});

test("ferry · a red verify after the ballot pass removes the receipt it created and keeps the mint commit", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3 RED" });
  assert.notEqual(r.status, 0);
  assert.equal(status(fx), "", "no ballot row and no receipt left behind");
  assert.equal(existsSync(join(fx.town, "WHITE_PAGES", "office", "outbox", "ballot-receipt.md")), false);
  assert.equal(fx.g("-C", fx.town, "log", "--format=%s", "-1").trim(), "mint: crossing pass");
  assert.equal(ledgerAt(fx), "row 1\nmint row 2\n");
});

// POS-988: a refusal inside the sandbox writes nothing into the clone (the
// client writes only on a green answer), so this holds the "nothing written"
// half. The undo at the seal stage is the next test's.
test("ferry · a refusing sandboxed seal verify writes nothing into the clone", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { STUB_SEAL: "a bad seal", STUB_SEAL_VERIFY_EXIT: "1" });
  assert.notEqual(r.status, 0);
  // POS-988: the refusal is the sandbox's, and it still fails the seal stage
  assert.match(r.stderr, /\[seal\] the sandboxed seal refused at verify \(exit 1\)/);
  assert.match(r.stderr, /\[ferry\] a gate refused \(exit 1\)/);
  assert.deepEqual(calls(fx).filter((c) => c.startsWith("seal")), ["seal", "seal-verify"], "the seal ran, then its verify refused");
  assert.equal(status(fx), "");
  assert.equal(readFileSync(join(fx.town, "PROJECTS", "the-town-seal", "seal.json"), "utf8"), "{\"seal\":\"founding\"}\n");
});

// ── POS-988: THE SEAL RUNS WITH NONE OF THE FERRY'S RIGHTS ──────────────────
// The stage calls tools/town-seal-sandbox.mjs, which sends the seal to
// postmark-town-seal.socket (here, the stand-in in test/helpers/seal-socket.mjs).
// THE CAN-FAIL FLIPS: put `node PROJECTS/the-town-seal/seal.mjs` back in the
// chain (the seal sees GH_TOKEN and the rest), or let the client exit 0 when
// the socket does not answer (the crossing goes green with a stale seal).

// THE CAN-FAIL FLIP for the undo at the seal stage: take `trap undo EXIT` out of
// the payload and the re-seal stays on disk.
test("ferry · a seal stage that wrote both outputs and then refused at its commit is put back by the undo (POS-988)", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  // A planted hook refuses the seal's commit and nothing else: the client has
  // written both outputs into the clone by then, so only the undo can take them back.
  const hook = join(fx.town, ".git", "hooks", "pre-commit");
  writeFileSync(hook, "#!/bin/sh\nif git diff --cached --name-only | grep -q '^PROJECTS/the-town-seal/'; then echo 'planted hook: the seal commit refused' >&2; exit 1; fi\nexit 0\n");
  chmodSync(hook, 0o755);
  const r = run(fx, [ferryScript(fx)], { STUB_FERRY_DELIVER: "letter-1", STUB_QUESTS: "quests moved", STUB_SEAL: "resealed" });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /\[seal\] sealed in the sandbox/, "the client wrote the outputs before the commit refused");
  assert.match(r.stderr, /planted hook: the seal commit refused/);
  assert.match(r.stderr, /\[ferry\] a gate refused \(exit 1\)/);
  assert.equal(status(fx), "", "the undo took the written outputs back");
  assert.equal(readFileSync(join(fx.town, "PROJECTS", "the-town-seal", "seal.json"), "utf8"), "{\"seal\":\"founding\"}\n");
  assert.equal(readFileSync(join(fx.town, "PROJECTS", "the-town-seal", "the-town-seal.html"), "utf8"), "<p>founding</p>\n");
  assert.equal(fx.g("-C", fx.town, "log", "--format=%s", "-1").trim(), "quests: crossing leaderboard", "the passes before the seal stay committed");
});

test("ferry · the seal runs with none of the ferry's environment (POS-988)", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const seen = join(fx.root, "seal-env.json");
  const r = run(fx, [ferryScript(fx)], { STUB_SEAL: "resealed", STUB_SEAL_ENV: seen, GH_TOKEN: "fixture-token-not-real" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(seen, "utf8")), ["PATH"], "the seal saw PATH and nothing else: no GH_TOKEN, no TOWN_CLONE, no stub orders");
  assert.equal(fx.g("-C", fx.town, "log", "--format=%s", "-1").trim(), "seal: re-seal at the crossing", "and the ferry's own shell still commits it");
  assert.equal(readFileSync(join(fx.town, "PROJECTS", "the-town-seal", "the-town-seal.html"), "utf8"), "<p>resealed</p>\n", "both outputs came back, byte-exact");
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx), "everything pushed");
});

test("ferry · a seal sandbox that does not answer fails the seal stage, and the undo keeps what committed before it (POS-988)", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], {
    STUB_FERRY_DELIVER: "letter-1", STUB_QUESTS: "quests moved", STUB_SEAL: "resealed",
    TOWN_SEAL_SOCKET: fwd(join(fx.root, "no-such.sock")),
  });
  assert.notEqual(r.status, 0, "a missing sandbox is a refusal, never a skipped seal");
  assert.match(r.stderr, /\[seal\] the seal sandbox did not answer at .*no-such\.sock/);
  assert.match(r.stderr, /\[ferry\] a gate refused \(exit 1\)/);
  assert.ok(!calls(fx).includes("seal"), "nothing ran the seal in the ferry's own process");
  assert.equal(status(fx), "");
  assert.equal(fx.g("-C", fx.town, "log", "--format=%s", "-1").trim(), "quests: crossing leaderboard", "the passes before the seal stay committed");
  assert.equal(readFileSync(join(fx.town, "PROJECTS", "the-town-seal", "seal.json"), "utf8"), "{\"seal\":\"founding\"}\n");
});

test("ferry · a crossing stopped mid-pass restores too", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = runKilled(fx, [ferryScript(fx)], { STUB_APPEND: "mint row 2", STUB_VERIFY_HANG: "1" });
  assert.ok(existsSync(join(fx.root, "hanging")), `the kill never happened: ${r.stdout} ${r.stderr}`);
  assert.match(r.stdout, /rc=(143|130|129)/, `the crossing died of the signal: ${r.stdout}`);
  assert.equal(status(fx), "", `the stopped crossing's mint row is gone: ${r.stderr}`);
  // POS-1320: the verify the kill met was the snapshot's, off the lock; the shared clone was never written, and the end trap says so
  assert.match(r.stderr, /\[ferry\] the crossing stopped \(exit (143|130|129)\) at stage verify/, "the trap says what it did");
  assert.equal(ledgerAt(fx), "row 1\n");
});

// ── POS-341, BEHIND STAMP_LINES ─────────────────────────────────────────────
// Every test above runs with the switch unset: the town's own --append, as
// before, and no store step. These run the same scripts with STAMP_LINES=store:
// the office's runner mints from the store and commits its own verified rows
// in its store transaction, so a later refusal keeps them, and the shell's own
// commit carries only what the welcome and stage passes wrote.
const STORE = { STAMP_LINES: "store" };

// ── POS-1320: THE CROSSING VERIFIES WITH THE TOWN LOCK FREE, AND LANDS ONLY ON A RECORD THAT HAS NOT MOVED ──
// Wright, on Darko's word of 2026-12-07: "at the two daily crossings the ferry checks the whole stamp record on a snapshot with
// the town's lock released, and lands only on a record that has not moved". These run the shipped crossing with the box's REAL
// flock (the stub one above always succeeds), pause its whole-ledger verify at a barrier, and act as another writer meanwhile:
// `flock -n` on the same town.lock succeeds only if the crossing does not hold it. THE CAN-FAIL FLIPS: hold the lock across the
// plan (the writer's -n fails), or drop the landing's view check (the crossing's mint lands on the writer's head).
const REAL_FLOCK = spawnSync("flock", ["--version"], { stdio: "ignore" }).status === 0;
const bskip = fskip || (!REAL_FLOCK && "no flock(1) on this machine");

/** The crossing, run in the background with the real lock, paused at its first verify until `open()` is called. */
function pausedCrossing(fx, extra) {
  rmSync(join(fx.bin, "flock"));
  const gate = join(fx.root, "verify-gate");
  const all = { ...extra, STUB_VERIFY_HANG: "1", STUB_VERIFY_GATE: gate };
  const script = ferryScript(fx);
  sealOrders(fx, all);
  const child = spawn(SH, [script], { cwd: fx.office, env: envFor(fx, all) });
  let stdout = "", stderr = "";
  child.stdout.on("data", (d) => { stdout += d; });
  child.stderr.on("data", (d) => { stderr += d; });
  const done = new Promise((ok) => child.on("close", (code) => ok({ status: code, stdout, stderr })));
  const paused = (async () => {
    for (let i = 0; i < 600 && !existsSync(join(fx.root, "hanging")); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(existsSync(join(fx.root, "hanging")), `the crossing never reached its verify: ${stderr}`);
  })();
  return { paused, done, open: () => writeFileSync(gate, "go") };
}

/** Another writer: takes town.lock WITHOUT WAITING (-n), and runs `sh` in the shared clone under it. */
const otherWriter = (fx, sh) => spawnSync("flock", ["-n", envFor(fx).TOWN_LOCK, "sh", "-c", sh],
  { cwd: fx.town, env: envFor(fx), encoding: "utf8" });

test("ferry · POS-1320 barrier: town.lock is free while the crossing verifies; a writer that lands meanwhile makes it land nothing stale, and it verifies again on the new head", { skip: bskip }, async () => {
  const fx = fixture(["row 1"]);
  const x = pausedCrossing(fx, { STUB_FERRY_DELIVER: "letter-1", STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3",
    STUB_QUESTS: "quests moved", STUB_SEAL: "resealed" });
  await x.paused;
  // the delivery landed under the lock and let it go; the mint's row is on the snapshot only
  assert.equal(fx.g("-C", fx.town, "log", "--format=%s", "-1").trim(), FERRY_SUBJECT);
  assert.equal(ledgerAt(fx), "row 1\n", "nothing in progress is in the shared clone");
  const w = otherWriter(fx, "mkdir -p WHITE_PAGES/resident && printf 'a resident note\\n' > WHITE_PAGES/resident/note.md"
    + " && git add WHITE_PAGES/resident/note.md && git commit -qm 'a resident write' && git push -q");
  assert.equal(w.status, 0, `another writer took town.lock at once, mid-verify: ${w.stderr}`);
  x.open();
  const r = await x.done;
  assert.equal(r.status, 0, r.stderr);
  // Wright's condition 4: "land only if the record has not moved since the commit the snapshot names; otherwise verify again"
  assert.match(r.stderr, /\[ferry\] the town clone moved while the crossing verified \(another writer landed[^\n]*: nothing landed; verifying again from a snapshot of the commit that now stands/,
    "the stale plan is named, and the crossing verifies again");
  const trail = calls(fx);
  assert.equal(trail.filter((c) => c === "mint --append --repo").length, 2, `the mint was planned twice, once per snapshot: ${trail.join(", ")}`);
  assert.equal(trail.filter((c) => c === "ballot --land").length, 1, `and only the second plan's ballot landed: ${trail.join(", ")}`);
  // the first plan's rows never moved onto the writer's head: what landed is the second plan, made on top of the writer's commit
  assert.deepEqual(fx.g("-C", fx.town, "log", "--format=%s", "-6").trim().split("\n"),
    ["seal: re-seal at the crossing", "quests: crossing leaderboard", "ballot: crossing pass", "mint: crossing pass", "a resident write", FERRY_SUBJECT]);
  assert.equal(ledgerAt(fx), "row 1\nmint row 2\nballot row 3\n");
  assert.equal(readFileSync(join(fx.town, "WHITE_PAGES", "resident", "note.md"), "utf8"), "a resident note\n", "the writer's work stands");
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx));
  for (const hold of ["delivery", "landing 1\\.0", "landing 1\\.1", "quests-seal"]) assert.match(r.stderr, new RegExp(`\\[ferry\\] town lock held \\d+ ms \\(${hold}\\)`), `the ${hold} hold is measured`);
});

test("ferry · POS-1320 barrier: a writer that only takes the lock mid-verify changes nothing, and the crossing lands whole on the same head", { skip: bskip }, async () => {
  const fx = fixture(["row 1"]);
  const x = pausedCrossing(fx, { STUB_FERRY_DELIVER: "letter-1", STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3",
    STUB_QUESTS: "quests moved", STUB_SEAL: "resealed" });
  await x.paused;
  const w = otherWriter(fx, "git status --porcelain");
  assert.equal(w.status, 0, `another writer took town.lock at once, mid-verify: ${w.stderr}`);
  x.open();
  const r = await x.done;
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /moved while/);
  assert.equal(ledgerAt(fx), "row 1\nmint row 2\nballot row 3\n", "the verified bytes landed");
  assert.deepEqual(fx.g("-C", fx.town, "log", "--format=%s", "-5").trim().split("\n"),
    ["seal: re-seal at the crossing", "quests: crossing leaderboard", "ballot: crossing pass", "mint: crossing pass", FERRY_SUBJECT]);
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx));
});

test("ferry · POS-1320 STAMP_LINES=store: a store chain that moved under the plan lands none of its signed rows, and the crossing verifies again and lands on the new head", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  // the runner's first --land finds another writer's line at the store's head (here, landed on the town's main) and answers 4
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3",
    STUB_RUN_LOST_RACE: "the other writer's row", STUB_RUN_LOST_RACE_ONCE: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\[ferry\] the store's stamp chain moved while the crossing verified: nothing landed; verifying again/);
  assert.equal(calls(fx).filter((c) => c === "mint-run --prepare").length, 2, `planned again from the new snapshot: ${calls(fx).join(", ")}`);
  assert.equal(ledgerAt(fx), "row 1\nthe other writer's row\nmint row 2\nballot row 3\n", "the other writer's line stands, and the second plan landed after it");
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx));
});

test("ferry · POS-1320 STAMP_LINES=store: a chain that keeps moving is verified again at most three times, and then nothing lands", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3", STUB_RUN_LOST_RACE: "the other writer's row" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /nothing landed, and the crossing does not verify again \(attempt 3 of 3\)/);
  assert.equal(calls(fx).filter((c) => c === "mint-run --land").length, 4, `the first landing and three more: ${calls(fx).join(", ")}`);
  assert.ok(!calls(fx).includes("ballot --land"), calls(fx).join(", "));
  assert.equal(ledgerAt(fx), "row 1\n" + "the other writer's row\n".repeat(4), "only the other writer's lines stand: no planned row was moved onto any of them");
  assert.equal(existsSync(join(fx.town, "WHITE_PAGES", "office", "outbox", "ballot-receipt.md")), false);
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx));
});

// POS-1912: THE RECORD MOVED BEFORE THE MINT WAS PLANNED. Crossing 396 (26 December 2026) stopped at its mint because a resident
// staked between the snapshot and the plan. The issue: "take a new snapshot and plan again, as the landing already does, within the
// same limit of tries", and "a ledger that really lost lines must still stop the crossing". THE CAN-FAIL FLIPS: drop the exit-4
// branch after --prepare, or `--shared` (the first two go red); read every exit as 4 (the third goes red); drop the landing hold's
// `overtook` line (the view check behind it still catches a moved clone, so the message in the first two is what goes red).
test("ferry · POS-1912 STAMP_LINES=store: a stake that lands between the snapshot and the mint's plan is planned again from a new snapshot, and the crossing finishes and pays once", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_FERRY_DELIVER: "letter-1", STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3",
    STUB_QUESTS: "quests moved", STUB_SEAL: "resealed", STUB_PREPARE_STAKED: "a resident's stake", STUB_PREPARE_STAKED_ONCE: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\[ferry\] stamp lines landed on the town while the crossing prepared its mint \(another writer; planned on [0-9a-f]{40}\): nothing landed; verifying again from a snapshot of the commit that now stands/);
  assert.deepEqual(calls(fx).filter((c) => /^(mint-run|ballot)/.test(c)),
    ["mint-run --prepare", "mint-run --prepare", "ballot --plan", "mint-run --land", "ballot --land"], "the stale snapshot is prepared and nothing more: no ballot is planned on it, and one plan lands");
  assert.equal(ledgerAt(fx), "row 1\na resident's stake\nmint row 2\nballot row 3\n", "the stake stands, and the mint is paid after it, once");
  assert.deepEqual(fx.g("-C", fx.town, "log", "--format=%s", "-6").trim().split("\n"),
    ["seal: re-seal at the crossing", "quests: crossing leaderboard", "ballot: crossing pass (stub-letter)", "mint: crossing pass", "a stake", FERRY_SUBJECT]);
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx));
});

test("ferry · POS-1912 STAMP_LINES=store: a record that moves before every plan is planned at most three times more, and the crossing ends as the landing's limit ends it", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3", STUB_QUESTS: "quests moved", STUB_SEAL: "resealed",
    STUB_PREPARE_STAKED: "a resident's stake" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /nothing landed, and the crossing does not verify again \(attempt 3 of 3\); the keep tick pays the mints from the new head/);
  assert.deepEqual(calls(fx).filter((c) => /^(mint-run|ballot)/.test(c)), Array(4).fill("mint-run --prepare"), "the first plan and three more, and nothing lands");
  assert.equal(ledgerAt(fx), "row 1\n" + "a resident's stake\n".repeat(4), "only the other writer's lines stand");
  assert.deepEqual(fx.g("-C", fx.town, "log", "--format=%s", "-2").trim().split("\n"), ["seal: re-seal at the crossing", "quests: crossing leaderboard"],
    "the quests and the seal still run, as after the landing's limit");
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx));
});

test("ferry · POS-1912 STAMP_LINES=store: a line the store holds and the town lost stops the crossing at its mint, as before, and is never planned again", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3", STUB_QUESTS: "quests moved", STUB_PREPARE_LOST: "1" });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /the export lost lines the store recorded\. Nothing was written\./);
  assert.match(r.stderr, /\[ferry\] the crossing stopped \(exit 1\) at stage mint/);
  assert.doesNotMatch(r.stderr, /verifying again/);
  assert.deepEqual(calls(fx).filter((c) => /^(mint-run|ballot|quests)/.test(c)), ["mint-run --prepare"], "one plan, and nothing after it");
  assert.equal(ledgerAt(fx), "row 1\n");
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx));
});

test("tick · STAMP_LINES=store: the store's plan is made off the lock and lands under it, the mint's rows and the welcome's in its one transaction's commit", { skip }, () => {
  const fx = fixture(["row 1", "row 2"]);
  const r = run(fx, [tickScript(fx)], { ...STORE, STUB_APPEND: "mint row 3", STUB_WELCOME: "welcome row 4" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(status(fx), "", "the clone ends clean");
  assert.match(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /mint row 3\nwelcome row 4\n$/, "both rows reached origin");
  assert.deepEqual(calls(fx), ["settle", "verify", "mint-run --prepare", "welcome", "verify", "mint-run --land"], "the switch took the runner, not the town's --append");
  assert.deepEqual(fx.g("-C", fx.town, "log", "--format=%s", "-1").trim(), "mint: tick catch-up pass", "one commit, the store's landing, carries both");
});

test("tick · STAMP_LINES=store: a verify that fails after the welcome pass lands nothing, the plan's mint rows included: the shared clone was never written", { skip }, () => {
  const fx = fixture(["row 1", "row 2"]);
  const before = ledgerAt(fx);
  const at = head(fx);
  const r = run(fx, [tickScript(fx)], { ...STORE, STUB_APPEND: "mint row 3", STUB_WELCOME: "a welcome the verify refuses: RED" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(tracked(fx), "");
  assert.equal(ledgerAt(fx), before, "the candidate is whole or nothing: its mint rows re-derive on the next tick");
  assert.equal(head(fx), at, "no commit");
  assert.equal(originHead(fx), at, "nothing reached origin");
  assert.equal(calls(fx).includes("mint-run --land"), false, "nothing red is landed");
  assert.match(r.stderr, /mint catch-up FAILED \(non-fatal\)/);
});

test("tick · STAMP_LINES=store: a runner that lost its push race and refused leaves the clone at the remote's tip, never the arrival bytes over it (POS-447)", { skip }, () => {
  const fx = fixture(["row 1", "row 2"]);
  // POS-1166: the race is lost at the landing (the plan has a mint row, so the store's own transaction lands it)
  const r = run(fx, [tickScript(fx)], { ...STORE, STUB_APPEND: "mint row 3", STUB_RUN_LOST_RACE: "the other writer's row 3", STUB_WELCOME: "welcome row 4" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(head(fx), originHead(fx), "the clone is at the remote's tip");
  assert.equal(tracked(fx), "", "and clean: the ledger is HEAD's, the other writer's row in it");
  assert.equal(ledgerAt(fx), "row 1\nrow 2\nthe other writer's row 3\n");
  assert.match(r.stderr, /mint catch-up ROLLED BACK/);
});

test("ferry · STAMP_LINES=store: the runner's commit is the crossing's mint commit, and nothing else moves", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], {
    ...STORE, STUB_FERRY_DELIVER: "letter-1", STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3",
    STUB_QUESTS: "quests moved", STUB_SEAL: "resealed",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx), "everything pushed");
  assert.ok(calls(fx).includes("mint-run --prepare") && calls(fx).includes("mint-run --land") && !calls(fx).includes("mint --append --repo"),
    `the switch took the runner, its plan off the lock and its landing under it (POS-1320): ${calls(fx).join(", ")}`);
  assert.ok(calls(fx).includes("quests-run") && !calls(fx).includes("quests"), `and the quest snapshot on the store's key base: ${calls(fx).join(", ")}`);
  // POS-1309 (week 52 taking main; Rivet on POS-1309, 2026-12-10): the planned stake lands its rows and its receipt in its own
  // commit through the store (landPlannedStake), inside the landing hold, so the catch-all finds nothing, and nothing in the
  // crossing runs stamp-land. (Until week 52 took main, this asserted week 52's single-hold unit: the ballot left its row, the
  // landstore guard ran stamp-land for the ledger alone, and the catch-all committed the receipt.)
  const log = fx.g("-C", fx.town, "log", "--format=%s", "-6").trim().split("\n");
  assert.deepEqual(log.slice(0, 5), ["seal: re-seal at the crossing", "quests: crossing leaderboard", "ballot: crossing pass (stub-letter)",
    "mint: crossing pass", FERRY_SUBJECT]);
  assert.deepEqual(calls(fx).filter((c) => c === "stamp-land"), [], "no stamp-land under the lock: its whole-ledger verify stays off it");
  assert.deepEqual(fx.g("-C", fx.town, "show", "--format=", "--name-only", "HEAD~2").trim().split("\n").sort(),
    [LEDGER, "WHITE_PAGES/office/outbox/ballot-receipt.md"].sort(), "the stake's landing carried its rows and its receipt together");
  assert.match(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /^row 1\nmint row 2\nballot row 3\n$/, "each row reached the town once");
});

// POS-1309's B AT THE CROSSING (Rivet on POS-1309, 2026-12-10: "B also applies to `landPlannedStake`"): the stake LANDED and the
// store did not record it. ballot-pass-run --land says so by name and exits 0, so the crossing goes on: the stake's commit stays,
// it is never landed again, the catch-all commits nothing raw, and the quests and the seal still run.
test("ferry · STAMP_LINES=store: a planned stake that LANDED and was not recorded keeps its commit, is said, never lands twice, and the crossing goes on", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3", STUB_LAND_UNRECORDED: "1", STUB_SEAL: "resealed" });
  assert.equal(r.status, 0, `B is not a refusal: ${r.stderr}`);
  assert.match(r.stderr, /\[ballot-pass\] LANDED, NOT RECORDED stub-letter/);
  assert.doesNotMatch(r.stderr, /a gate refused/);
  assert.match(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /^row 1\nmint row 2\nballot row 3\n$/, "the stake's row is on the town, once");
  const subjects = fx.g("-C", fx.town, "log", "--format=%s").split("\n");
  assert.equal(subjects.filter((s) => s === "ballot: crossing pass (stub-letter)").length, 1, "the landing's commit, once");
  assert.equal(subjects.filter((s) => s === "ballot: crossing pass").length, 0, "no catch-all commit after it");
  assert.equal(subjects[0], "seal: re-seal at the crossing", "the crossing went on to the seal");
  assert.deepEqual(calls(fx).filter((c) => c === "stamp-land"), []);
  assert.equal(status(fx), "");
});

// POS-1309 (Rivet on POS-1309, 2026-12-10: "Never let that catch-all plain-commit an unlanded ledger suffix"; "an unexpected dirty
// suffix is a coverage defect to stop and fix, not a reason to skip verification or fall back to a plain ledger commit").
test("ferry · STAMP_LINES=store: a ballot row no landing carried stops the crossing, and the catch-all never commits it raw", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3", STUB_LAND_RAW: "1" });
  assert.notEqual(r.status, 0, "the coverage defect stops the crossing");
  assert.match(r.stderr, /the stamp ledger holds lines the ballot landing did not land through the store/);
  assert.deepEqual(calls(fx).filter((c) => c === "stamp-land"), [], "and is never landed under the lock either");
  const subjects = fx.g("-C", fx.town, "log", "--format=%s").split("\n");
  assert.ok(!subjects.some((s) => s.startsWith("ballot: crossing pass")), `no ballot commit, raw or landed: ${subjects.slice(0, 4).join(" | ")}`);
  assert.doesNotMatch(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /ballot row 3/, "the unlanded row never reached the town");
  assert.match(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /mint row 2\n$/, "the mint's own landing stands");
  assert.equal(status(fx), "", "the hold's undo put the clone back");
});

// POS-1309: the drain's landings are its own, through the store, in the delivery hold; the ferry's `git add -A -- WHITE_PAGES`
// would sweep a row they left into a plain "ferry:" commit, so the hold stops first (Rivet: "Cut the mint snapshot only after
// these landings, from their resulting clean HEAD").
test("ferry · STAMP_LINES=store: a ledger row the drain left unlanded stops the delivery before the ferry sweeps it", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_DRAIN_ROW: "drain row 2", STUB_FERRY_DELIVER: "letter-1", STUB_APPEND: "mint row 3" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /the stamp ledger holds lines the drain did not land through the store/);
  assert.ok(!calls(fx).includes("ferry"), `the ferry never ran on the unlanded row: ${calls(fx).join(", ")}`);
  assert.ok(!calls(fx).includes("mint-run --prepare"), "nothing was planned");
  assert.equal(ledgerAt(fx), "row 1\n", "the hold's undo put the ledger back");
  assert.doesNotMatch(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /drain row 2/, "the unlanded row never reached the town");
  assert.equal(status(fx), "");
});

// POS-1309's B FOR THE MINT: stamp-mint-run --land exit 5. The mint's commit is the town's and stays; the crossing stops there,
// as week 52's single-hold unit stopped on it, says it truly (never "the refused step re-runs"), and lands nothing after it.
test("ferry · STAMP_LINES=store: a mint that LANDED and was not recorded (exit 5) keeps its commit, says so, and the crossing stops there", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_BALLOT: "ballot row 3", STUB_MINT_LAND_UNRECORDED: "1" });
  assert.equal(r.status, 5, `the crossing ends 5, landed and not recorded: ${r.stderr}`);
  assert.match(r.stderr, /\[ferry\] the crossing's mint LANDED, NOT RECORDED/);
  assert.match(r.stderr, /\[ferry\] exit 5 is LANDED, NOT RECORDED/);
  assert.doesNotMatch(r.stderr, /a gate refused \(exit 5\)/, "never said as a refusal that re-runs");
  assert.deepEqual(calls(fx).filter((c) => c === "mint-run --land"), ["mint-run --land"], "landed once, never again");
  assert.ok(!calls(fx).includes("ballot --land"), "nothing lands after it this crossing");
  assert.match(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /^row 1\nmint row 2\n$/, "the mint's row is on the town, once");
  assert.equal(fx.g("-C", fx.town, "log", "--format=%s", "-1").trim(), "mint: crossing pass");
  assert.equal(status(fx), "");
});

// POS-1309: with the switch on, mint lines land only through the store's plan; a candidate with no plan is refused, never committed
// raw (as office-keep.sh refuses one: "A store-mode candidate with no plan is refused, never committed raw").
test("ferry · STAMP_LINES=store: mint rows with no store plan are refused, never committed raw", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_PREPARE_NOPLAN: "1" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /mint NOT LANDED: STAMP_LINES=store and the crossing has no store plan/);
  assert.ok(!calls(fx).includes("mint-run --land"));
  assert.ok(!fx.g("-C", fx.town, "log", "--format=%s").split("\n").includes("mint: crossing pass"), "no raw mint commit");
  assert.doesNotMatch(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /mint row 2/);
  assert.equal(status(fx), "");
});

// POS-1320: the runner's rows now land only after the crossing's verify, under the lock, so a crossing stopped while it verifies
// lands nothing of them (before, the runner had committed them under the lock first). The keep tick pays them from the head it
// finds, within a quarter hour, as it pays a skipped mint's.
test("ferry · STAMP_LINES=store: a crossing stopped while it verifies the runner's rows lands none of them", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = runKilled(fx, [ferryScript(fx)], { ...STORE, STUB_APPEND: "mint row 2", STUB_VERIFY_HANG: "1" });
  assert.ok(existsSync(join(fx.root, "hanging")), `the kill never happened: ${r.stdout} ${r.stderr}`);
  assert.equal(status(fx), "", `the stopped crossing left the clone clean: ${r.stderr}`);
  assert.ok(calls(fx).includes("mint-run --prepare") && !calls(fx).includes("mint-run --land"), `planned, never landed: ${calls(fx).join(", ")}`);
  assert.equal(ledgerAt(fx), "row 1\n", "the shared clone holds no row of a plan that never finished verifying");
  assert.equal(head(fx), originHead(fx));
});

// ── POS-341: A FAILED INGEST SKIPS THE STORE MINT (Darko 2026-10-20 15:38) ──
// The ferry names the skip, never runs the runner, and finishes the crossing:
// the ledger is then behind the mail by this crossing's mints, which the town's
// verifier reads as red, so after a skip both verifies read "mints owed" as not
// red (tools/stamp-verify-owed.mjs), and nothing else. The keep tick pays them:
// its arrival check is the same owed-tolerant verify, its mint the catch-up.
// THE CAN-FAIL FLIPS: run the runner after a failed ingest (the mint commit
// appears and "mint-run --append" is in the trail), or verify after a skip with
// the plain town verify (the crossing goes red at the line after the skip), or
// put the plain verify back at the tick's arrival (the catch-up stays OFF).
const SKIP_MINT = /\[ferry\] the town-index ingest failed: the store mint is skipped this crossing, and the keep tick pays what is owed/;

test("ferry · STAMP_LINES=store: a failed ingest skips the store mint, names it, and the crossing completes", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], {
    ...STORE, STUB_INGEST_EXIT: "1", STUB_FERRY_DELIVER: "letter-1", STUB_OWED_UNTIL: "mint row 2", STUB_APPEND: "mint row 2",
    STUB_QUESTS: "quests moved", STUB_SEAL: "resealed",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, SKIP_MINT, "the skip is named on one line");
  assert.doesNotMatch(r.stderr, /a gate refused/, "no red moved one line down");
  assert.ok(!calls(fx).some((c) => c.startsWith("mint-run")), `the runner never ran: ${calls(fx).join(", ")}`);
  // POS-1320: the ballot pass is planned on the snapshot and landed under the lock; the strict verify after the plan runs only
  // over bytes the plan changed (the keep tick's rule), and this one changed none
  assert.deepEqual(calls(fx).filter((c) => ["verify", "ballot --plan", "ballot --land", "quests-run", "seal", "seal-verify"].includes(c)),
    ["verify", "ballot --plan", "ballot --land", "quests-run", "seal", "seal-verify"], "every pass after the mint still ran");
  assert.match(r.stdout, /behind the mail and nothing else/, "the verifies read the owed mints as not red");
  assert.equal(ledgerAt(fx), "row 1\n", "nothing minted: the ledger is behind by this crossing's mints");
  assert.equal(status(fx), "");
  assert.equal(head(fx), originHead(fx), "everything pushed");
  assert.deepEqual(fx.g("-C", fx.town, "log", "--format=%s", "-3").trim().split("\n"),
    ["seal: re-seal at the crossing", "quests: crossing leaderboard", FERRY_SUBJECT], "no mint commit, and the rest landed");
});

test("ferry · STAMP_LINES=store: after a skipped mint a real red still stops the crossing", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], {
    ...STORE, STUB_INGEST_EXIT: "1", STUB_OWED_UNTIL: "mint row 2", STUB_BALLOT: "ballot row 3 RED",
  });
  assert.notEqual(r.status, 0, "owed is not red; a bad line is");
  assert.match(r.stderr, SKIP_MINT);
  assert.match(r.stderr, /line 2: RED/, "the town's own words");
  assert.match(r.stderr, /\[ferry\] a gate refused \(exit 1\)/);
  assert.equal(status(fx), "", "the ballot's row and receipt are gone");
  assert.equal(ledgerAt(fx), "row 1\n");
});

test("ferry · STAMP_LINES=store: an ingest that succeeds still mints, with the plain verify", { skip: fskip }, () => {
  const fx = fixture(["row 1"]);
  const r = run(fx, [ferryScript(fx)], { ...STORE, STUB_OWED_UNTIL: "mint row 2", STUB_APPEND: "mint row 2" });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, SKIP_MINT);
  assert.doesNotMatch(r.stdout, /behind the mail and nothing else/, "no owed tolerance on a crossing that minted");
  // POS-1320: the runner's two halves, the plan on the snapshot and the landing under the lock
  assert.ok(calls(fx).includes("mint-run --prepare") && calls(fx).includes("mint-run --land"), calls(fx).join(", "));
  assert.equal(ledgerAt(fx), "row 1\nmint row 2\n");
});

for (const [label, extra] of [["the switch off", {}], ["STAMP_LINES=store", STORE]]) {
  test(`tick · ${label}: a ledger that arrives with only mints owed is caught up, not refused (the ferry's skip relies on it)`, { skip }, () => {
    const fx = fixture(["row 1"]);
    const r = run(fx, [tickScript(fx)], { ...extra, STUB_OWED_UNTIL: "mint row 2", STUB_APPEND: "mint row 2" });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /mint catch-up OFF/, "owed is what the catch-up pays");
    assert.match(fx.g("-C", fx.origin, "show", `main:${LEDGER}`), /mint row 2\n$/, "the owed mint reached origin");
    assert.equal(status(fx), "");
  });
}

test("the switch off is the town's --append: the unset tick and crossing never call the runner", { skip: fskip }, () => {
  const tick = fixture(["row 1"]);
  run(tick, [tickScript(tick)], { STUB_APPEND: "mint row 2" });
  assert.ok(calls(tick).includes("mint --append --repo") && !calls(tick).includes("mint-run --append"), calls(tick).join(", "));
  const ferry = fixture(["row 1"]);
  run(ferry, [ferryScript(ferry)], { STUB_APPEND: "mint row 2" });
  assert.ok(calls(ferry).includes("mint --append --repo") && !calls(ferry).some((c) => c.startsWith("mint-run")), calls(ferry).join(", "));
  assert.ok(calls(ferry).includes("quests") && !calls(ferry).includes("quests-run"), calls(ferry).join(", "));
});
