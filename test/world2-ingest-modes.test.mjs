// Falsifiers for the LAW PEN'S OWN CLOCK — postmark#2893, founder-ruled
// 2026-09-19 ("split for now is good").
//
// ── WHAT IS BEING HELD, AND WHY IT IS WORTH A SUITE ─────────────────────────
// `deploy/world2-ingest.sh` carries both projection pens: `law-ingest` (the
// rulebook → law_projection + identities) and `stamp-ingest` (the ledger →
// stamp_projection). Its unit, postmark-world2-ingest.timer, is PARKED at the
// founder's word of 2026-08-31 — and the law pen is the only writer of
// law_projection anywhere in the office, so the park froze the rulebook copy:
// a23a8d17 (09-05) → one hand-run to 1688a5af (09-17) → 37 commits behind world
// main by 09-19. The split gives the law pen its own unit, and the split IS the
// mode argument. One copy of each pen; one script; a word on the command line.
//
// That makes the dispatch the load-bearing line in the change. If `law` ever
// runs the stamp pen too, this lane silently re-adopts the rail the founder
// parked — and it would do so while every surface still said PARKED, which is
// the exact failure shape #2893 is about.
//
// ── THREE ARMS, INCREASING IN STRENGTH ──────────────────────────────────────
//   1. STATIC   — parse the shipped `case` block; assert each arm's flags and
//                 that the unknown-mode arm refuses. Needs nothing but the file.
//   2. UNIT     — read the shipped .service/.timer: ExecStart names the mode,
//                 the timer keeps the parked poll's marks, and the parked
//                 unit's own files are NOT rewritten to carry a mode.
//   3. EXECUTED — run the WHOLE shipped script under bash against a stubbed
//                 tree: a stub `node` on PATH that logs its argv, a stub
//                 refresh-clone that prints a 40-char sha, and the PG password
//                 handed in through the environment (w2_secret reads the env
//                 first, so no credential file is opened). This is the only arm
//                 that proves which PEN FILE was invoked rather than which
//                 variable was set.
//
// bash is not a dependency the rest of this suite has, so arm 3 SKIPS with its
// reason printed when bash is absent — never silently, and never by weakening
// arms 1 and 2.
//
// THE FLIP, run before this file was committed: collapse the dispatch so every
// mode sets RUN_LAW=1 and RUN_STAMPS=1 (the pre-split behaviour). Arms 1 and 3
// go red; arm 2 stays green, which is correct and is why arm 3 exists.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, chmodSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY = join(ROOT, "deploy");
const SCRIPT = join(DEPLOY, "world2-ingest.sh");
const SOURCE = readFileSync(SCRIPT, "utf8");

/**
 * The mode `case … esac`, sliced out of the shipped file by its own opening
 * words rather than by line number — a line number goes stale the first time
 * somebody adds a comment above it, and a test that then slices the wrong
 * region passes for the wrong reason.
 */
function modeBlock(source = SOURCE) {
  const start = source.indexOf('case "${1:-both}" in');
  assert.notEqual(start, -1,
    'the shipped script no longer opens its mode dispatch with `case "${1:-both}" in` — ' +
    "this test is slicing a region that has moved, and its greens would mean nothing");
  const end = source.indexOf("\nesac", start);
  assert.notEqual(end, -1, "the mode dispatch has no closing `esac` after it");
  return source.slice(start, end + "\nesac".length);
}

/** The `RUN_LAW`/`RUN_STAMPS`/`STATE` a named arm sets. */
function armOf(name, block = modeBlock()) {
  const line = block.split("\n").find((l) => l.trim().startsWith(`${name})`));
  assert.ok(line, `the mode dispatch has no \`${name})\` arm any more`);
  const num = (key) => {
    const m = new RegExp(`${key}=(\\d+)`).exec(line);
    assert.ok(m, `the \`${name})\` arm no longer sets ${key}: ${line.trim()}`);
    return Number(m[1]);
  };
  const state = /STATE=([\w.-]+)/.exec(line);
  assert.ok(state, `the \`${name})\` arm names no STATE file: ${line.trim()}`);
  return { law: num("RUN_LAW"), stamps: num("RUN_STAMPS"), state: state[1] };
}

// ── ARM 1: the shipped dispatch, read ───────────────────────────────────────

test("STATIC: `law` runs the law pen and not the ledger pen", () => {
  const arm = armOf("law");
  assert.equal(arm.law, 1, "the law mode would not run the law pen");
  assert.equal(arm.stamps, 0,
    "the law mode would ALSO run stamp-ingest — that re-adopts the rail the founder parked " +
    "on 2026-08-31, on a unit whose every surface still says PARKED (postmark#2893)");
});

test("STATIC: `stamps` runs the ledger pen and not the law pen", () => {
  const arm = armOf("stamps");
  assert.equal(arm.law, 0);
  assert.equal(arm.stamps, 1);
});

test("STATIC: no argument is both pens — today's behaviour, unchanged", () => {
  const arm = armOf("both");
  assert.equal(arm.law, 1);
  assert.equal(arm.stamps, 1);
  assert.equal(arm.state, "ingest.json",
    "the no-argument run stopped writing the state file it has always written; " +
    "the parked unit's ExecStart takes no argument and this is its receipt");
  assert.match(modeBlock(), /case "\$\{1:-both\}" in/,
    "the dispatch's default stopped being `both` — a bare run would change behaviour");
});

test("STATIC: each mode writes its OWN state file", () => {
  // Not tidiness. A roll-call heartbeat must be able to say which thing it
  // measured: one shared path would let the law row go green on a run that was
  // not the law pen's, race two units on the same `mv -f`, and overwrite the
  // parked rail's 2026-09-17 receipt every fifteen minutes.
  const files = ["law", "stamps", "both"].map((m) => armOf(m).state);
  assert.equal(new Set(files).size, 3, `two modes share a state file: ${files.join(", ")}`);
  assert.equal(armOf("law").state, "ingest-law.json",
    "the law mode's state file is the path box-rollcall-manifest.json's law row reads as its heartbeat");
});

test("STATIC: an unknown mode REFUSES with exit 2 rather than defaulting to both", () => {
  const block = modeBlock();
  const star = block.split("\n").find((l) => l.trim().startsWith("*)"));
  assert.ok(star, "the mode dispatch has no `*)` arm — an unknown word would fall through silently");
  assert.match(star, /exit 2/,
    "an unknown mode does not exit 2. This is the carry check: a box whose ops copy PREDATES " +
    "the mode argument ignores `law` and runs BOTH pens, and `world2-ingest.sh nonsense` " +
    "returning 2 is how an operator proves the carry landed (DEPLOY.md § Install)");
});

// ── ARM 2: the shipped units ────────────────────────────────────────────────

test("UNIT: the law unit's ExecStart names the law mode", () => {
  const unit = readFileSync(join(DEPLOY, "postmark-world2-law-ingest.service"), "utf8");
  const exec = unit.split("\n").find((l) => l.startsWith("ExecStart="));
  assert.ok(exec, "the law unit has no ExecStart");
  assert.match(exec, /world2-ingest\.sh law$/,
    `the law unit does not pass \`law\` to the script, so it runs BOTH pens: ${exec}`);
});

test("UNIT: the law timer keeps the parked poll's marks", () => {
  const timer = readFileSync(join(DEPLOY, "postmark-world2-law-ingest.timer"), "utf8");
  assert.match(timer, /^OnCalendar=\*-\*-\* \*:04,19,34,49:00 UTC$/m,
    "the law timer moved off :04/:19/:34/:49 — those marks are deliberately clear of the " +
    ":07/:22/:37/:52 that office-rehydrate and stripe-watch occupy, and a new cadence here " +
    "would be a second decision riding along with a ruling that was only about the split");
  assert.match(timer, /^Persistent=false$/m);
});

test("UNIT: the PARKED poll's own files are untouched — it still takes no argument", () => {
  // The ruling was "split", not "re-shape the parked unit". If this ever reds,
  // somebody edited the rail the founder parked while fixing the one he didn't.
  const parked = readFileSync(join(DEPLOY, "postmark-world2-ingest.service"), "utf8");
  const exec = parked.split("\n").find((l) => l.startsWith("ExecStart="));
  assert.match(exec, /world2-ingest\.sh$/,
    `the parked unit's ExecStart grew an argument: ${exec}`);
});

test("UNIT: the roll-call's law row reads the law pen's own state file", () => {
  const manifest = JSON.parse(readFileSync(join(DEPLOY, "box-rollcall-manifest.json"), "utf8"));
  const row = manifest.units.find((r) => r.unit === "postmark-world2-law-ingest.timer");
  assert.ok(row, "box-rollcall-manifest.json has no row for the law pen's timer — the checker " +
    "globs the box and would report ALARM-unmanifested for it");
  assert.equal(row.stage, "live");
  assert.equal(row.heartbeat.path, `/srv/world2-lab/state/${armOf("law").state}`,
    "the law row's heartbeat and the law mode's state file have drifted apart — the roll-call " +
    "would be watching a path nothing writes, which reads as ALARM forever or green forever " +
    "depending on which file it landed on");
  const parked = manifest.units.find((r) => r.unit === "postmark-world2-ingest.timer");
  assert.equal(parked.stage, "parked", "the split must not un-park the original unit");
  assert.notEqual(parked.heartbeat, row.heartbeat);
});

// ── ARM 3: the shipped script, executed ─────────────────────────────────────

/**
 * Run the WHOLE shipped script against a stubbed tree and return the pen files
 * it invoked, in order, plus its exit code and the state files it wrote.
 */
function runShipped(mode, { penBody = "echo stubbed-pen-ok\nexit 0", prior = null, holdsBody = "exit 3", shaOnlyBody = null, extraEnv = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "w2-ingest-modes-"));
  const ops = join(dir, "ops"), bin = join(dir, "bin"), lab = join(dir, "lab");
  for (const d of [ops, bin, lab, join(lab, "state"), join(dir, "office")]) mkdirSync(d, { recursive: true });
  const stateFile = join(lab, "state", mode === "law" ? "ingest-law.json" : mode === "stamps" ? "ingest-stamps.json" : "ingest.json");
  // The previous run's state, as the box would have left it (POS-628: ok_at is carried from it).
  if (prior != null) writeFileSync(stateFile, JSON.stringify(prior) + "\n");

  // The shipped script and the library it sources, verbatim.
  for (const f of ["world2-ingest.sh", "world2-lib.sh"]) {
    writeFileSync(join(ops, f), readFileSync(join(DEPLOY, f)));
  }
  // A refresh-clone that always succeeds, printing a 40-char sha on its last line.
  const SHA = "0".repeat(40);
  // It logs which checkout it was asked for, so a test can say whose law the pen read (POS-364).
  const refreshLog = join(dir, "refresh.log");
  // `--sha-only` (POS-1522) asks which commit is blessed and refreshes no checkout, so it
  // is logged apart: `checkouts` stays the checkouts that were refreshed.
  const shaOnlyLog = join(dir, "sha-only.log");
  // STUB_REFRESH_FAILS=<words> makes the full refresh fail with those words (exit 2), as the real one does with no tag or no GitHub.
  writeFileSync(join(ops, "world2-refresh-clone.sh"), `#!/bin/bash\nif [ "\${2:-}" = --sha-only ]; then echo "$1" >> ${JSON.stringify(shaOnlyLog)}\n${shaOnlyBody ?? `echo ${SHA}`}\nexit 0\nfi\nif [ -n "\${STUB_REFRESH_FAILS:-}" ]; then echo "$STUB_REFRESH_FAILS" >&2; exit 2; fi\necho "$1" >> ${JSON.stringify(refreshLog)}\necho ${SHA}\n`);
  // A `node` that records which pen it was asked to run and, by default, exits 0
  // (`penBody` replaces what it prints and how it exits: POS-619's refusal) — the pen
  // that did not really run. A `--blessed` run is logged with its flag, so the
  // law mode's two law-ingest runs can be told apart (POS-270).
  const log = join(dir, "calls.log");
  // The pen's `--holds` question (POS-1522) ingests nothing, so it is logged apart, with
  // its whole argv: `pens` stays the pens that were run to ingest. `holdsBody` is its
  // answer; by default 3, "to be written", so every older test still drives the full run.
  // Every ingesting call's whole argv is kept too (`argv`), for the flags handed through.
  const holdsLog = join(dir, "holds.log"), argvLog = join(dir, "argv.log");
  writeFileSync(join(bin, "node"), `#!/bin/bash\ncase " $* " in *" --holds "*) printf '%s\\n' "$*" >> ${JSON.stringify(holdsLog)}\n${holdsBody}\n;; esac\nprintf '%s\\n' "$*" >> ${JSON.stringify(argvLog)}\ncase " $* " in *" --blessed "*) printf '%s --blessed\\n' "$1" ;; *) printf '%s\\n' "$1" ;; esac >> ${JSON.stringify(log)}\n${penBody}\n`);
  for (const f of ["world2-refresh-clone.sh", "world2-ingest.sh", "world2-lib.sh"]) chmodSync(join(ops, f), 0o755);
  chmodSync(join(bin, "node"), 0o755);

  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    WORLD2_LAB: lab,
    WORLD2_OFFICE: join(dir, "office"),
    // w2_secret reads the environment BEFORE the credential file, so nothing
    // here opens /etc/postmark-world2-dev.env. That is deliberate: a test that
    // needed a real secret would be a test nobody could run.
    WORLD2_ENV_FILE: join(dir, "no-such-env-file"),
    PG_LAW_INGESTER_PASSWORD: "stub-not-a-secret",
    WORLD2_DB: "stubdb",
    ...extraEnv,
  };

  let code = 0;
  try {
    execFileSync("bash", [join(ops, "world2-ingest.sh"), ...(mode ? [mode] : [])], { env, stdio: "pipe" });
  } catch (err) {
    code = err.status ?? 1;
  }
  const pens = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
  const checkouts = existsSync(refreshLog) ? readFileSync(refreshLog, "utf8").trim().split("\n").filter(Boolean) : [];
  const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean) : []);
  const state = JSON.parse(readFileSync(stateFile, "utf8"));
  const asked = { holds: lines(holdsLog), shaOnly: lines(shaOnlyLog), argv: lines(argvLog) };
  rmSync(dir, { recursive: true, force: true });
  return { code, pens, state, checkouts, ...asked };
}

function bashAvailable() {
  try { execFileSync("bash", ["-c", "exit 0"], { stdio: "ignore" }); return true; }
  catch { return false; }
}

test("EXECUTED: `law` invokes law-ingest.mjs and never stamp-ingest.mjs", (t) => {
  if (!bashAvailable()) {
    t.skip("bash is not on PATH here, so the shipped script cannot be executed — the static " +
      "arms above still bound the dispatch, but nothing here proves which pen file runs");
    return;
  }
  const { code, pens, state, checkouts } = runShipped("law");
  assert.equal(code, 0, "the law mode did not exit 0 against a stubbed tree where both pens succeed");
  assert.deepEqual(pens, ["world2/tools/law-ingest.mjs"],
    `the law mode invoked ${pens.length} pen(s): ${pens.join(", ")} — ONE law-ingest, the settlement's law, which moves ` +
    "the pin (POS-364); a second run, or the ledger pen, re-adopts the rail the founder parked on 2026-08-31");
  assert.deepEqual(checkouts, ["world-blessed"],
    "the law pen reads the NEWEST SETTLEMENT's checkout, never world main on a clock (POS-364, R2)");
  assert.equal(state.mode, "law");
  assert.equal(state.law.sha, "0".repeat(40));
  assert.equal(state.law_blessed, undefined, "there is no second, blessed-only run in law mode any more");
  assert.equal(state.stamp, undefined,
    "the law mode's state carries a `stamp` line for a pen that did not run — a zero-exit line " +
    "that reads like a receipt is worse than no line");
});

test("EXECUTED: `stamps` invokes stamp-ingest.mjs and never law-ingest.mjs", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { code, pens, state } = runShipped("stamps");
  assert.equal(code, 0);
  assert.deepEqual(pens, ["world2/tools/stamp-ingest.mjs"]);
  assert.equal(state.mode, "stamps");
  assert.equal(state.law, undefined);
});

test("EXECUTED: no argument invokes both pens, law first — the parked unit's behaviour, unchanged", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { code, pens, state } = runShipped(null);
  assert.equal(code, 0);
  assert.deepEqual(pens, ["world2/tools/law-ingest.mjs", "world2/tools/stamp-ingest.mjs"],
    "a bare run stopped being both pens in that order — that is the ExecStart the PARKED unit " +
    "still carries, and the day it is resumed it must do what its row says it does");
  assert.equal(state.mode, "both");
  assert.equal(state.status, "ok");
  assert.ok(state.law && state.stamp, "a bare run's state lost a pen's line");
  assert.equal(state.law_blessed, undefined, "the parked unit's bare run grew a blessed pass it never had");
});

test("EXECUTED: an unknown mode exits 2 and writes no state at all", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  // Deliberately not through runShipped: the point is that NOTHING is written,
  // so there is no state file to read back.
  const dir = mkdtempSync(join(tmpdir(), "w2-ingest-badmode-"));
  mkdirSync(join(dir, "lab", "state"), { recursive: true });
  writeFileSync(join(dir, "world2-lib.sh"), readFileSync(join(DEPLOY, "world2-lib.sh")));
  writeFileSync(join(dir, "world2-ingest.sh"), readFileSync(join(DEPLOY, "world2-ingest.sh")));
  let code = 0, stderr = "";
  try {
    execFileSync("bash", [join(dir, "world2-ingest.sh"), "stamp"], {
      env: { ...process.env, WORLD2_LAB: join(dir, "lab") }, stdio: "pipe",
    });
  } catch (err) { code = err.status ?? 1; stderr = String(err.stderr ?? ""); }
  assert.equal(code, 2, "an unknown mode did not exit 2 — `stamp` is the singular somebody will type");
  assert.match(stderr, /usage: world2-ingest\.sh \[law\|stamps\|both\]/);
  rmSync(dir, { recursive: true, force: true });
});

// ── POS-619: a refused law is LOUD, never a quiet stall ─────────────────────
// law-ingest refuses a law the parser would read diminished WHOLE (exit 1,
// nothing written), so every law update waits until the mark is fixed. The
// state file must say so in a field of its own, from its head: `detail` keeps
// only the output's last 600 characters. The sentinel's law_pen probe pages on
// it (tools/site-sentinel.mjs § 12, test/site-sentinel.test.mjs).
test("EXECUTED: a REFUSED law reads law-failed, exits 1, and carries the refusal whole in its own field (POS-619)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const head = `REFUSED: the law at ${"0".repeat(40)} carries 1 mark(s) with a value the parser would silently lose, ` +
    "so law_projection would hold less than the law says. Nothing was written; the law stays where it was (POS-619).";
  const line = "  WORLD/marks/let-there-be-light/the-town-centre/the-keeping-works/postmark-node/mark/thing/consumable/candy/mark.md: " +
    'dials: { stolen: true, clue: "No such thing as candy exists" } is not strict JSON, so the record keeps only its number pairs and ' +
    'silently drops stolen, clue (it reads as {}) — write it as strict JSON, every key quoted: dials: { "stolen": true, "clue": "No such thing as candy exists" }';
  // A noisy tail after it, long enough that `detail`'s last 600 characters lose the REFUSED line.
  const noise = Array.from({ length: 12 }, (_, i) => `[law-ingest] a later line ${i} that pushes the head out of the tail`);
  const out = join(mkdtempSync(join(tmpdir(), "w2-refusal-")), "pen-output.txt");
  writeFileSync(out, [head, line, ...noise].join("\n") + "\n");
  const { code, state } = runShipped("law", { penBody: `cat ${JSON.stringify(out)} >&2\nexit 1` });
  rmSync(dirname(out), { recursive: true, force: true });
  assert.equal(code, 1, "a refused law must fail the unit, so systemd's Result and the roll-call's ALARM-failed see it");
  assert.equal(state.status, "law-failed");
  assert.equal(state.law.exit, 1);
  assert.ok(state.refusal.startsWith(`${head}\n${line}`), `the refusal rides whole, head first, with the lint's sentence:\n${state.refusal}`);
  assert.ok(!state.detail.includes("REFUSED: the law"), "the premise: detail's tail alone would have lost the REFUSED line");
});

test("EXECUTED: a law run that succeeds carries no refusal field (POS-619)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { code, state } = runShipped("law");
  assert.equal(code, 0);
  assert.equal(state.refusal, undefined);
});

// ── POS-628: `at` is the last run; `ok_at` is the last HEALTHY one ──────────
// The roll-call's law row reads ok_at (deploy/box-rollcall-manifest.json). A
// held pin exits 0, and it read as ok for three days (2026-10-11..14, POS-635).
const PIN = "b0db90f0644ee4a0719f4d02c3c4e3b2cc10fe22";
const OLD_OK = "2026-10-11T15:04:52Z";
const LAW_SHA = "0".repeat(40);
const heldPen = [
  `echo "[law-ingest] PIN HELD — projection_heads['world-law'] stays at ${PIN}: this checkout cannot place the pin b0db90f0644e against 000000000000 (a shallow checkout, or a pin it does not hold): the pin stays, and the rows for 000000000000 are written beside it" >&2`,
  `echo "ingested law ${LAW_SHA}"`,
  `echo "  projection_heads['world-law'] = ${PIN} (HELD: this checkout cannot place the pin)"`,
  "exit 0",
].join("\n");
const movedPen = [`echo "ingested law ${LAW_SHA}"`, `echo "  projection_heads['world-law'] = ${LAW_SHA}"`, "exit 0"].join("\n");

test("EXECUTED: an ok run stamps ok_at with this run, and pin names where the pin now stands (POS-628)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { code, state } = runShipped("law", { penBody: movedPen, prior: { at: OLD_OK, status: "ok", ok_at: OLD_OK } });
  assert.equal(code, 0);
  assert.equal(state.status, "ok");
  assert.ok(Date.parse(state.ok_at) > Date.parse(OLD_OK), `ok_at was not stamped by this ok run: ${state.ok_at}`);
  assert.ok(Math.abs(Date.parse(state.ok_at) - Date.parse(state.at)) <= 2000, "ok_at and at are this run's, together");
  assert.deepEqual(state.pin, { state: "current", sha: LAW_SHA });
});

test("EXECUTED: a HELD pin reads law-pin-held, exits 0, carries the old ok_at, and names the pin and why (POS-628)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { code, state } = runShipped("law", { penBody: heldPen, prior: { at: "2026-10-14T23:49:00Z", status: "law-pin-held", ok_at: OLD_OK } });
  assert.equal(code, 0, "the rows were written: a held pin is not a failed run");
  assert.equal(state.status, "law-pin-held", "a held pin read ok: the 10-11 freeze, again");
  assert.equal(state.ok_at, OLD_OK, "a held run must not refresh ok_at, or the roll-call never sees three in a row");
  assert.equal(state.pin.state, "held");
  assert.equal(state.pin.sha, PIN);
  assert.match(state.pin.why, /^\[law-ingest\] PIN HELD — .*this checkout cannot place the pin/);
});

test("EXECUTED: a refused run carries the old ok_at; with none before it, it writes none (POS-628)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const refuse = "echo 'REFUSED: the law at x carries 1 mark(s)' >&2\nexit 1";
  const carried = runShipped("law", { penBody: refuse, prior: { at: "2026-10-14T23:49:00Z", status: "law-failed", ok_at: OLD_OK } });
  assert.equal(carried.code, 1);
  assert.equal(carried.state.ok_at, OLD_OK);
  assert.equal(carried.state.pin, undefined, "a failed run says nothing about the pin");
  const fresh = runShipped("law", { penBody: refuse });
  assert.equal(fresh.state.ok_at, undefined, "a pen never healthy since this file began has no ok_at to show");
});

// ── POS-1522: THE UNCHANGED LAW IS LEFT ALONE ───────────────────────────────
// The newest settlement moves twice a day and the unit fires 96 times. The pen
// asks first (world2-refresh-clone.sh --sha-only, then law-ingest.mjs --holds),
// and when the store already holds that law it refreshes no checkout and runs no
// ingest. What is held here is the SHELL's side of that: which calls it makes, in
// which order, and what the state file says. That the store's rows are untouched,
// and what "holds" means, is test/law-skip-unchanged.test.mjs, on a real Postgres.
const HELD = [
  `echo "[law-ingest] UNCHANGED — the store already holds the law at ${LAW_SHA}: 3 rows (digest d), ingested 2026-12-10T18:54:09.000Z. Nothing derived, nothing rewritten."`,
  `echo "  projection_heads['world-law'] = ${LAW_SHA}"`,
  "exit 0",
].join("\n");

test("EXECUTED: a law the store already holds — no checkout refreshed, no ingest run, and the state reads ok and unchanged (POS-1522)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { code, pens, checkouts, holds, shaOnly, state } = runShipped("law", { holdsBody: HELD, prior: { at: OLD_OK, status: "ok", ok_at: OLD_OK } });
  assert.equal(code, 0);
  assert.deepEqual(shaOnly, ["world-blessed"], "the blessed commit is asked of origin, once");
  assert.equal(holds.length, 1, "the store is asked once");
  assert.match(holds[0], new RegExp(`^world2/tools/law-ingest\.mjs --holds ${LAW_SHA} --seal .*/state/ingest-law\.seal\.json$`),
    "the question names the sha origin answered and the law pen's own seal, beside its state file");
  assert.deepEqual(checkouts, [], "a held law refreshed a checkout nothing was going to read");
  assert.deepEqual(pens, [], "a held law ran an ingest");
  assert.equal(state.status, "ok", "a run that looked and found the newest settlement's law in place is a healthy run");
  assert.deepEqual(state.law, { exit: 0, sha: LAW_SHA, unchanged: true }, "the state says it rewrote nothing, in a field of its own");
  assert.deepEqual(state.pin, { state: "current", sha: LAW_SHA }, "held means the pin names this law, and the state says where it stands");
  assert.ok(Date.parse(state.ok_at) > Date.parse(OLD_OK), "the heartbeat the roll-call reads moved: the pen ran and looked");
  // (not the dash: `detail` goes through python's json.dumps, which a Windows locale spells differently)
  assert.match(state.detail, /^law: \[law-ingest\] UNCHANGED .* the store already holds the law at 0{40}/);
});

test("EXECUTED: a law that is to be written — the question, then the full run exactly as before, with the seal handed to the pen (POS-1522)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { code, pens, checkouts, holds, shaOnly, argv, state } = runShipped("law", { penBody: movedPen });
  assert.equal(code, 0);
  assert.deepEqual(shaOnly, ["world-blessed"]);
  assert.equal(holds.length, 1);
  assert.deepEqual(checkouts, ["world-blessed"], "the checkout is refreshed for the run that reads it");
  assert.deepEqual(pens, ["world2/tools/law-ingest.mjs"]);
  assert.match(argv[0], new RegExp(`^world2/tools/law-ingest\.mjs --law-repo .*/ingest-clones/world-blessed --sha ${LAW_SHA} --seal .*/state/ingest-law\.seal\.json$`),
    "the ingest is handed the seal's path and no --force: it leaves the seal the next fire reads");
  assert.equal(state.status, "ok");
  assert.deepEqual(state.law, { exit: 0, sha: LAW_SHA }, "a run that ingested does not say unchanged");
});

test("EXECUTED: W2_LAW_FORCE=1 asks nothing and rewrites in full (POS-1522)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { code, pens, checkouts, holds, shaOnly, argv } = runShipped("law", { holdsBody: HELD, penBody: movedPen, extraEnv: { W2_LAW_FORCE: "1" } });
  assert.equal(code, 0);
  assert.deepEqual([shaOnly, holds], [[], []], "a forced run asked whether it could skip");
  assert.deepEqual(checkouts, ["world-blessed"]);
  assert.deepEqual(pens, ["world2/tools/law-ingest.mjs"]);
  assert.match(argv[0], / --seal \S+ --force$/, "the pen is told to write without asking its seal, and still leaves one");
});

test("EXECUTED: exit 0 without the pen's own UNCHANGED line is NOT held — the law is never held back on a guess (POS-1522)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  // A `node` that answers 0 to a question it did not understand (a wrapper, an alias, a pen that changed).
  const { pens, checkouts, state } = runShipped("law", { holdsBody: "echo something-else\nexit 0", penBody: movedPen });
  assert.deepEqual(checkouts, ["world-blessed"]);
  assert.deepEqual(pens, ["world2/tools/law-ingest.mjs"]);
  assert.equal(state.law.unchanged, undefined);
});

test("EXECUTED: an origin that will not say which commit is blessed is asked ONCE, and the run fails as a failed refresh always did (POS-1522)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const said = "no settlement/S<n> tag on https://github.com/postmark-town/postmark-world.git — nothing is blessed";
  const prior = { at: OLD_OK, status: "ok", ok_at: OLD_OK };
  const { code, pens, checkouts, holds, shaOnly, state } = runShipped("law", { shaOnlyBody: `echo '${said}' >&2\nexit 2`, holdsBody: HELD, penBody: movedPen, prior });
  assert.deepEqual(shaOnly, ["world-blessed"]);
  assert.deepEqual(holds, [], "the store was asked about a sha origin never gave");
  assert.deepEqual(checkouts, [], "origin was asked a second time in one fire: the full refresh makes the same ls-remote and fails the same way");
  assert.deepEqual(pens, [], "an ingest ran with no sha to ingest");
  // THE CONTROL: what the script did before it asked first, when its refresh failed (the same words, from the full path's own refresh)
  const before = runShipped("law", { penBody: movedPen, prior, extraEnv: { W2_LAW_FORCE: "1", STUB_REFRESH_FAILS: said } });
  assert.deepEqual(before.pens, [], "the control: a failed refresh runs no pen");
  for (const r of [{ code, state }, before]) {
    assert.equal(r.code, 1, "a refresh that failed fails the unit");
    assert.equal(r.state.status, "law-failed");
    assert.deepEqual(r.state.law, { exit: 2, sha: "" }, "no sha, exit 2, and never `unchanged`");
    assert.equal(r.state.ok_at, OLD_OK, "ok_at is carried, not stamped: three of these in a row is the roll-call's alarm");
    // (not the dash: `detail` goes through python's json.dumps, which a Windows locale spells differently)
    assert.match(r.state.detail, /^law: checkout refresh failed: no settlement\/S<n> tag on https:\/\/github\.com\/postmark-town\/postmark-world\.git .* nothing is blessed$/);
  }
  assert.equal(state.detail, before.state.detail, "the carried failure reads as the full path's own would have");
});

test("EXECUTED: no argument, the parked unit's `both`, asks nothing, skips nothing and is handed no seal (POS-1522)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  // Even with a store that would answer UNCHANGED: § MODE promises "no argument is today's behaviour, byte-for-byte", and the
  // law pen's seal has one writer, the law unit.
  const { code, pens, checkouts, holds, shaOnly, argv, state } = runShipped(null, { holdsBody: HELD, penBody: movedPen });
  assert.equal(code, 0);
  assert.deepEqual([shaOnly, holds], [[], []], "the parked unit's run asked whether it could skip");
  assert.deepEqual(checkouts, ["world-blessed", "town"]);
  assert.deepEqual(pens, ["world2/tools/law-ingest.mjs", "world2/tools/stamp-ingest.mjs"]);
  assert.match(argv[0], new RegExp(`^world2/tools/law-ingest\\.mjs --law-repo \\S+/ingest-clones/world-blessed --sha ${LAW_SHA}$`), "the law pen's command line is the one it always was: no --seal, no --force");
  assert.equal(state.law.unchanged, undefined);
  // and with the force switch set: it is the law unit's switch, and changes nothing here
  const forced = runShipped(null, { penBody: movedPen, extraEnv: { W2_LAW_FORCE: "1" } });
  assert.doesNotMatch(forced.argv[0], /--seal|--force/);
});

test("EXECUTED: the ledger pen is never asked the law's question (POS-1522)", (t) => {
  if (!bashAvailable()) { t.skip("bash is not on PATH here"); return; }
  const { pens, holds, shaOnly, argv } = runShipped("stamps", { holdsBody: HELD });
  assert.deepEqual([shaOnly, holds], [[], []]);
  assert.deepEqual(pens, ["world2/tools/stamp-ingest.mjs"]);
  assert.doesNotMatch(argv[0], /--seal|--force/, "the stamp pen was handed the law pen's seal");
});
