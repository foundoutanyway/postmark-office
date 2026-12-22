// site-refresh-trigger.test.mjs — POS-1522, slice 1e: the box can say "survey now" to the site refresh, beside the timer.
//
// THE INSTANCE. The refresh surveys at :10 and :40. A change that lands at :41 waits twenty-nine minutes to be looked at, though every thing that can move the
// refresh's key lives on this box and knows the moment it moved. So each of them may leave an empty file, a POKE, in one directory (SITE_REFRESH_POKE_DIR), and a
// path unit starts the refresh's own service while the directory is not empty. A poke carries nothing: the survey reads the same six inputs and decides from them.
//
// WHAT THIS HOLDS, on the shipped text of deploy/site-refresh.sh run under bash (test/helpers/site-refresh-survey.mjs), with a stand-in for the path unit that does
// what systemd's does (start the service again while the directory is not empty):
//   · off: with no poke directory nothing is looked for, removed, said or stamped;
//   · the pokes are removed BEFORE the inputs are read, every survey; a poke left during the survey survives it and starts exactly one more run;
//   · a poke with nothing changed ends in one quiet survey and the script leaves no poke behind: it never creates one, anywhere;
//   · a start the path unit made inside the gap is held: the pokes go, one line says so, nothing is surveyed; a timed start and a run by hand never are;
//   · whose start it is comes from systemd's TRIGGER_UNIT alone, and the path unit is installed only where systemd sets it (252 or later, checked at the install):
//     a start under an older systemd is the timer's, so a stray file there never loops quiet surveys (office #1445's review, FIX 1);
//   · a start that stands down behind the lock takes the pokes with it, so the path unit does not start it again and again;
//   · the levelling ingest the refresh runs is handed no poke directory.
// The emitters have their own tests (test/refresh-poke.test.mjs for the office's; test/ferry-ingest-sandbox.test.mjs for the ingest's; the keeping tick's beside it).
// deploy/site-refresh-selftest.sh holds the consume-at-survey rule on the whole script, on a POSIX box.
//
//   node --test test/site-refresh-trigger.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { SCRIPT, fn, keyBefore, localOffice, runSurvey, surveyDir } from "./helpers/site-refresh-survey.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";

// bash's own spelling of a path: on Windows (Git Bash) a drive is /g/…, so a poke directory reads as absolute there as it does on the box
const posix = (p) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):\//, (_, d) => `/${d.toLowerCase()}/`);
const TOWN = "a".repeat(40);

// the shipped pieces that sit outside any function
const piece = (re, what) => { const m = SCRIPT.match(re); assert.ok(m, `deploy/site-refresh.sh no longer has ${what}; this test reads it`); return m[0]; };
const VARS = () => piece(/^POKE_DIR="\$\{SITE_REFRESH_POKE_DIR:-\}"\n[\s\S]*?^POKED=""\n/m, "the trigger's settings (POKE_DIR to POKED)");
const GUARD = () => piece(/^if \[\[ "\$\{TRIGGER_UNIT:-\}" == \*\.path \]\]; then\n[\s\S]*?\n^fi\n/m, "the path start that could never rest (M2)");
const GAP = () => piece(/^if by_trigger && [^\n]*\n[\s\S]*?\n^fi\n/m, "the trigger's gap (the held start)");
const STAND_DOWN = () => piece(/^exec 9>"\$LOCK"\n[\s\S]*?\n^fi\n/m, "the single-flight lock and its stand-down");

// A scratch root with a poke directory in it. `poke(name)` is what an emitter does; `pokes()` what the path unit looks at.
function box() {
  const root = tempDir("site-refresh-trigger-");
  const dir = join(root, "refresh-poke");
  mkdirSync(dir);
  return {
    root, dir,
    poke: (name) => writeFileSync(join(dir, name), ""),
    pokes: () => readdirSync(dir).sort(),
    // the last pass began or ended `secs` ago
    lastPass: (secs) => { const f = join(root, "last-pass.stamp"); writeFileSync(f, ""); const t = Date.now() / 1000 - secs; utimesSync(f, t, t); },
  };
}

/**
 * The top of a run, verbatim: the trigger's settings, the gap, then the lock and its stand-down. `env` is the unit's environment; `busy` makes the lock taken
 * (a stand-in flock: this machine has none, and the question here is what the script does once flock has answered). Prints "[went on to survey]" if it got there.
 */
function top(b, { env = {}, busy = false } = {}) {
  const program = [
    "set -Eeuo pipefail",
    `ROOT=${JSON.stringify(posix(b.root))}`, 'LOCK="$ROOT/refresh.lock"',
    'say() { echo "[site-refresh] $*"; }',
    VARS(), fn("take_pokes"), fn("by_trigger"), GUARD(), GAP(),
    `flock() { ${busy ? "return 1" : "return 0"}; }`,
    STAND_DOWN(),
    'echo "[went on to survey]"',
  ].join("\n");
  const clean = { ...process.env };
  for (const k of ["TRIGGER_UNIT", "INVOCATION_ID", "SITE_REFRESH_POKE_DIR", "SITE_REFRESH_TRIGGER_MIN_GAP_SECS"]) delete clean[k];
  const r = spawnSync("bash", ["-c", program], { encoding: "utf8", env: { ...clean, SITE_REFRESH_POKE_DIR: posix(b.dir), ...env } });
  return { status: r.status, lines: r.stdout.trim().split("\n").filter(Boolean), err: r.stderr, wentOn: r.stdout.includes("[went on to survey]") };
}
const BY_PATH = { TRIGGER_UNIT: "postmark-site-refresh.path", INVOCATION_ID: "0123456789abcdef" };
const BY_TIMER = { TRIGGER_UNIT: "postmark-site-refresh.timer", INVOCATION_ID: "0123456789abcdef" };
// A systemd before 252 names no trigger: it puts INVOCATION_ID alone in the service's environment, for the timer's start and a path unit's alike (and so does a
// run by hand inside a `systemd-run` scope).
const OLD_SYSTEMD = { INVOCATION_ID: "0123456789abcdef" };

// The proposed units, as the repo holds them.
const unitText = (f) => readFileSync(new URL(`../deploy/${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const unitSet = (text, key) => text.split("\n").filter((l) => l.startsWith(`${key}=`)).map((l) => l.slice(key.length + 1));

// THE INSTALL STEP'S PRECONDITION (the path unit's header, § INSTALL step 0), lifted from the shipped text and run under bash. `systemctl` is a stand-in
// printing the line `systemctl --version` prints first; an empty line is a systemctl that printed nothing.
const PRECONDITION = () => {
  const lines = unitText("postmark-site-refresh.path").split("\n").filter((l) => /^#\s+systemctl --version \| awk /.test(l));
  assert.equal(lines.length, 1, "deploy/postmark-site-refresh.path has one precondition line in its INSTALL step 0; this test runs it");
  return lines[0].replace(/^#\s+/, "");
};
function precondition(versionLine) {
  const program = `systemctl() { printf '%s\\n' ${JSON.stringify(versionLine)}; }\n${PRECONDITION()}`;
  const r = spawnSync("bash", ["-c", program], { encoding: "utf8" });
  return { status: r.status, out: r.stdout.trim(), err: r.stderr };
}

// the office the surveys ask: level with the town, and no store read (the trigger is about when a survey runs, never what it finds)
let onIndexRead = () => {};
const office = await localOffice({ "/residents": () => { onIndexRead(); return { status: 200, headers: { "x-postmark-town-index-as-of": TOWN } }; } });
after(() => office.close());

/** One start of the service, as far as the end of its first survey: the gap, then survey(). `env` is the unit's environment for this start. */
function start(b, { env = BY_PATH, gap = "1800", dir = surveyDir(TOWN) } = {}) {
  return runSurvey({ api: office.api, dir, env,
    vars: { POKE_DIR: posix(b.dir), TRIGGER_MIN_GAP: gap, PASS_STAMP: `${posix(b.root)}/last-pass.stamp` },
    prelude: `${fn("by_trigger")}${GUARD()}${GAP()}` });
}
/** The path unit, as systemd runs a DirectoryNotEmpty= one: while the directory is not empty and the service is not running, start it. Answers each start. */
async function pathUnit(b, opts = {}) {
  const starts = [];
  while (b.pokes().length && starts.length < 6) starts.push(await start(b, opts));
  return starts;
}

test("OFF: with no poke directory nothing is looked for, removed or said, whatever the unit's environment says", async () => {
  const b = box();
  b.poke("pen"); b.lastPass(10);
  // the survey, as on a box where the setting is unset: POKE_DIR is empty
  const r = await runSurvey({ api: office.api, dir: surveyDir(TOWN), env: BY_PATH });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.key, keyBefore(TOWN, TOWN));
  assert.deepEqual(r.said, [], "the survey says nothing it did not say before");
  assert.deepEqual(b.pokes(), ["pen"], "and a file in some directory is nobody's to remove");
  // the top of the run: unset, or naming a directory that is not there, is off (the script never makes the directory), for a start by hand or the
  // timer's (a path start with no directory is no longer quiet: M2, below)
  for (const env of [{ SITE_REFRESH_POKE_DIR: "" }, { SITE_REFRESH_POKE_DIR: `${posix(b.root)}/no-such-directory` }]) for (const unit of [{}, BY_TIMER]) {
    const t = top(b, { env: { ...unit, ...env } });
    assert.deepEqual([t.status, t.lines], [0, ["[went on to survey]"]], `${JSON.stringify(env)}: ${t.err}`);
    const busy = top(b, { env: { ...unit, ...env }, busy: true });
    assert.deepEqual(busy.lines, ["[site-refresh] a build is already running — this tick stands down (the running pass converges)"], "the stand-down's one old line, and nothing else");
  }
  assert.deepEqual(b.pokes(), ["pen"]);
  assert.equal(existsSync(join(b.root, "no-such-directory")), false, "the directory is never made by the script");
});

test("THE POKES ARE REMOVED FIRST, THEN THE INPUTS ARE READ: one survey takes them all, and says who left them by name", async () => {
  const b = box();
  b.poke("pen"); b.poke("act");
  let presentAtTheRead = null;
  onIndexRead = () => { presentAtTheRead = b.pokes(); };
  const r = await start(b, { env: BY_TIMER });
  onIndexRead = () => {};
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(presentAtTheRead, [], "by the time the survey asked the office anything, the pokes were already gone");
  assert.deepEqual(b.pokes(), []);
  assert.deepEqual(r.said, ["[site-refresh] poked by: act, pen"], "two pokes, one survey, both named");
  assert.equal(r.key, keyBefore(TOWN, TOWN), "and the key is made of the inputs alone: a poke carries nothing");
  const survey = fn("survey");
  assert.ok(survey.indexOf("take_pokes") > 0 && survey.indexOf("take_pokes") < survey.indexOf('git -C "$TOWN" fetch'), "take_pokes is the survey's first act, before its first fetch");
});

test("only a name an emitter writes is removed and named; a foreign plain file in the directory survives, unsaid", async () => {
  const b = box();
  b.poke("settlements"); b.poke("Some File;rm -rf x"); b.poke("state"); b.poke("penny");
  const r = await start(b, { env: BY_TIMER });
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(b.pokes(), ["Some File;rm -rf x", "penny", "state"].sort(), "a typo naming a flat directory of someone's own plain files empties nothing of theirs");
  assert.deepEqual(r.said, ["[site-refresh] poked by: settlements"], "and nothing is said of what was left");
  // left there, it is no poke the script can take, so a path start stops on it (M2) rather than loop
  const t = top(b, { env: BY_PATH });
  assert.equal(t.status, 1);
  assert.deepEqual(b.pokes(), ["Some File;rm -rf x", "penny", "state"].sort());
});

// take_pokes alone, pointed at `dir` as bash spells it
function takeIn(dir) {
  const program = ['say() { echo "[site-refresh] $*"; }', fn("take_pokes"), `POKE_DIR=${JSON.stringify(dir)}`, "take_pokes", 'echo "POKED=$POKED"'].join("\n");
  const r = spawnSync("bash", ["-c", program], { encoding: "utf8" });
  return { status: r.status, lines: r.stdout.trim().split("\n").filter(Boolean), err: r.stderr };
}

test("A POKE IS A FILE, NEVER A TREE (M1): a setting that names the office's own tree removes nothing, and says so once", () => {
  // the stand-in for /srv/postmark-office: a typo one component short names this, not refresh-poke/
  const tree = tempDir("site-refresh-not-a-poke-dir-");
  mkdirSync(join(tree, "town-clone"));
  writeFileSync(join(tree, "town-clone", "README.md"), "the town");
  writeFileSync(join(tree, "deploy.sh"), "a file beside it");
  const r = takeIn(posix(tree));
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(r.lines, [
    `[site-refresh] trigger: nothing is removed from ${posix(tree)}: it holds something that is not a plain file or a link, so it is not taken for a poke directory`,
    "POKED=",
  ]);
  assert.deepEqual(readdirSync(tree).sort(), ["deploy.sh", "town-clone"], "the file beside the subdirectory is left too: nothing is removed from a refused directory");
  assert.equal(readFileSync(join(tree, "town-clone", "README.md"), "utf8"), "the town", "and the subdirectory's file is untouched");
  // a relative setting is refused the same way, whatever it would resolve to
  const b = box();
  b.poke("pen");
  const rel = spawnSync("bash", ["-c", ['say() { echo "[site-refresh] $*"; }', fn("take_pokes"), 'POKE_DIR="refresh-poke"', "take_pokes", 'echo "POKED=$POKED"'].join("\n")], { encoding: "utf8", cwd: b.root });
  assert.match(rel.stdout, /nothing is removed from refresh-poke: it is not an absolute path/);
  assert.deepEqual(b.pokes(), ["pen"]);
  // and a plain poke directory is still emptied
  assert.deepEqual(takeIn(posix(b.dir)).lines, ["POKED=pen"]);
  assert.deepEqual(b.pokes(), []);
});

test("A POKE WITH NOTHING CHANGED: one quiet survey, and the script leaves no poke behind, so nothing starts it again", async () => {
  const b = box();
  b.poke("pen");
  const starts = await pathUnit(b);
  assert.equal(starts.length, 1, "the path unit started the service once");
  assert.equal(starts[0].key, keyBefore(TOWN, TOWN), "it surveyed, and found what the last build left (the quiet path)");
  assert.deepEqual(b.pokes(), [], "and the directory is empty: the path unit rests");
  // BY CONSTRUCTION: nothing in the script writes into the poke directory. It removes, and it tests for a file; no more.
  const uses = SCRIPT.split("\n").filter((l) => !l.trimStart().startsWith("#") && /POKE_DIR/.test(l));
  for (const l of uses) assert.doesNotMatch(l, /\b(touch|mkdir|cp|mv|ln|tee|install)\b[^|;&]*\$POKE_DIR|>\s*"?\$POKE_DIR/, `a line that could create something in the poke directory: ${l.trim()}`);
  assert.ok(uses.length >= 6, "(the check above read the lines it was meant to)");
});

test("A POKE DURING THE SURVEY survives it, and starts exactly one more run", async () => {
  const b = box();
  b.poke("pen");
  let once = true;
  onIndexRead = () => { if (once) { once = false; b.poke("act"); } };   // an act commits while the survey is reading its inputs
  const starts = await pathUnit(b);
  onIndexRead = () => {};
  assert.equal(starts.length, 2, "one more run, and then rest");
  assert.deepEqual(starts.map((s) => s.said), [["[site-refresh] poked by: pen"], ["[site-refresh] poked by: act"]]);
  assert.deepEqual(b.pokes(), []);
});

test("A START THE PATH UNIT MADE INSIDE THE GAP IS HELD: the pokes go, one line says so, nothing is surveyed", async () => {
  const b = box();
  b.poke("pen"); b.lastPass(100);
  office.asked.length = 0;
  const starts = await pathUnit(b);
  assert.equal(starts.length, 1, "one start, held, and the path unit rests: no loop");
  assert.equal(starts[0].status, 0, starts[0].err);
  assert.equal(starts[0].key, null, "no survey ran");
  assert.equal(office.asked.length, 0, "nothing was asked of the office (and nothing fetched: the hold is before the lock)");
  assert.equal(starts[0].said.length, 1);
  assert.match(starts[0].said[0], /^\[site-refresh\] trigger: held \(poked by: pen\) — the last pass was (9\d|1\d\d)s ago, inside the 1800s gap; nothing is surveyed now, and the next tick takes whatever moved$/);
  assert.deepEqual(b.pokes(), []);
  // THE TICK THAT FOLLOWS is not held, though it is just as soon after the pass: the gap is the trigger's alone
  b.poke("act");
  const tick = await start(b, { env: BY_TIMER });
  assert.equal(tick.key, keyBefore(TOWN, TOWN), "the timed start surveyed");
  assert.deepEqual(tick.said, ["[site-refresh] poked by: act"]);
});

test("the gap: past it, at 0, or with no pass yet, a triggered start surveys; the setting is a whole number or the default", () => {
  const went = (b, env) => { const t = top(b, { env: { ...BY_PATH, ...env } }); assert.equal(t.status, 0, t.err); return t.wentOn; };
  const b = box();
  b.poke("pen");
  assert.equal(went(b, {}), true, "no pass has ever run here: nothing to be too soon after");
  b.lastPass(1700);
  assert.equal(went(b, {}), false, "1700 s after a pass, default gap 1800: held");
  b.poke("pen"); b.lastPass(1900);
  assert.equal(went(b, {}), true, "1900 s after: past the gap");
  b.lastPass(5);
  assert.equal(went(b, { SITE_REFRESH_TRIGGER_MIN_GAP_SECS: "0" }), true, "0 is no gap at all");
  assert.equal(went(b, { SITE_REFRESH_TRIGGER_MIN_GAP_SECS: "600" }), false, "600: five seconds after a pass is inside it");
  b.poke("pen"); b.lastPass(700);
  assert.equal(went(b, { SITE_REFRESH_TRIGGER_MIN_GAP_SECS: "600" }), true);
  assert.equal(went(b, { SITE_REFRESH_TRIGGER_MIN_GAP_SECS: "0600" }), true, "read as decimal, never as octal");
  for (const junk of ["", "soon", "-1", "1.5", "10m"]) {
    b.poke("pen"); b.lastPass(700);
    assert.equal(went(b, { SITE_REFRESH_TRIGGER_MIN_GAP_SECS: junk }), false, `${JSON.stringify(junk)} is the default 1800, so 700 s is inside it`);
  }
  assert.deepEqual(b.pokes(), [], "(each held start took its poke)");
  // a stamp from the future (a clock set back) holds nothing
  b.poke("pen"); b.lastPass(-600);
  assert.equal(went(b, {}), true);
});

test("WHOSE START IT IS: TRIGGER_UNIT alone names the path unit's; the timer's, a hand's, and one under a systemd that names no trigger are never held", () => {
  const b = box();
  const held = (env) => { b.lastPass(60); const t = top(b, { env }); assert.equal(t.status, 0, t.err); return !t.wentOn; };
  b.poke("pen");
  assert.equal(held(BY_TIMER), false, "the timer's start, a minute after a pass, with a poke lying there: it surveys (the floor is the floor)");
  assert.deepEqual(b.pokes(), ["pen"], "and the poke is the survey's to take, not the gap's");
  assert.equal(held({}), false, "a run by hand is never held either");
  // Until 2026-12-19 this asserted the opposite: INVOCATION_ID with a poke present was taken for the path unit's start (by_trigger's fallback for a systemd
  // before 252). The fallback is retired (office #1445, FIX 1): the path unit is installed only where systemd sets TRIGGER_UNIT.
  assert.equal(held(OLD_SYSTEMD), false, "INVOCATION_ID alone is not the path unit's start: never held, a poke present or not");
  assert.deepEqual(b.pokes(), ["pen"], "and the poke is still the survey's to take");
  assert.equal(held(BY_PATH), true, "systemd saying so settles it");
  assert.deepEqual(b.pokes(), [], "(the held start took the poke)");
});

/** systemd's start limit over the path unit, as the drop-in sets it: while the directory is not empty, start the service; a start that fails counts, and at
 *  StartLimitBurst failed starts the service is start-limit-hit and the path unit fails with it (it stops watching). Answers each start, and whether it stopped. */
async function pathUnitToItsEnd(b, opts) {
  const burst = Number(unitSet(unitText("postmark-site-refresh.service-dropin-trigger.conf"), "StartLimitBurst")[0]);
  assert.ok(burst > 0, "the drop-in states its StartLimitBurst");
  const starts = [];
  let failed = 0;
  while (b.pokes().length && failed < burst && starts.length < burst + 3) {
    const s = await start(b, opts);
    starts.push(s);
    failed = s.status === 0 ? 0 : failed + 1;
  }
  return { starts, burst, stopped: failed >= burst };
}

test("AN OLDER SYSTEMD'S START IS THE TIMER'S, AND THE PATH UNIT IS NEVER INSTALLED THERE (FIX 1): a stray file with no pass stamp, or the gap expired, never loops quiet surveys", async () => {
  // THE REVIEWER'S CASE (office #1445, the independent review at 870d3d5f, FIX 1): no TRIGGER_UNIT, INVOCATION_ID set, one plain file no emitter writes in the
  // poke directory, and no last-pass stamp or an expired gap. By_trigger's fallback took that start for the path unit's, M2 never ran for it, and each start was
  // a whole quiet survey that left the file, so the path unit would start it again, back to back, for as long as nothing moved.
  // The box keeper's decision (Jetto, POS-1522, 2026-12-19): TRIGGER_UNIT (systemd 252 or later) is a precondition of installing the path unit, checked in the
  // install step, and the fallback goes. The accepted limit then holds as written: "a stray file in the poke directory switches the trigger off until it's cleared".
  const installed = (versionLine) => precondition(versionLine).status === 0;
  for (const [what, stamp] of [["no pass stamp", null], ["the gap expired", 1900]]) {
    // 1. A SYSTEMD BEFORE 252: every start names no trigger, so every start is the timer's, and the timer's start is what it was
    const old = box();
    old.poke("stray");
    if (stamp !== null) old.lastPass(stamp);
    office.asked.length = 0;
    const tick = await start(old, { env: OLD_SYSTEMD });
    assert.equal(tick.status, 0, tick.err);
    assert.equal(tick.key, keyBefore(TOWN, TOWN), `${what}: the timer's start under the old systemd surveyed, once, as the floor`);
    assert.ok(office.asked.length > 0, `${what}: (it asked the office, so it really surveyed)`);
    assert.deepEqual(tick.said, [], `${what}: nothing is said of a file that is no poke`);
    assert.deepEqual(old.pokes(), ["stray"], `${what}: the stray file is nobody's to remove`);
    const t = top(old, { env: OLD_SYSTEMD });
    assert.deepEqual([t.status, t.wentOn], [0, true], `${what}: never stopped by M2, which is the path unit's alone: ${t.err}`);
    // and inside the gap too: the fallback held this start (the timer's floor swallowed by a stray file); now it is the timer's
    old.lastPass(60);
    const soon = await start(old, { env: OLD_SYSTEMD });
    assert.equal(soon.key, keyBefore(TOWN, TOWN), `${what}: a minute after a pass, the timer's start under the old systemd still surveys (never held): ${soon.said.join(" | ")}`);
    // and that start, which leaves the stray file, is never started again by a path unit: on this systemd the install step refuses to put one there
    assert.equal(installed("systemd 251 (251.4-1ubuntu7.1)"), false, `${what}: there is no path unit on this box, so nothing re-fires on the file the survey left`);

    // 2. A SYSTEMD THAT PASSES: every start the path unit makes names it in TRIGGER_UNIT, so the same state ends at the start limit, every start failing
    //    before the lock and asking nothing, and the path unit stops. Driven to its end.
    const now = box();
    now.poke("stray");
    if (stamp !== null) now.lastPass(stamp);
    office.asked.length = 0;
    const end = await pathUnitToItsEnd(now, { env: BY_PATH });
    assert.equal(end.stopped, true, `${what}: the path unit reached the start limit and stopped`);
    assert.equal(end.starts.length, end.burst, `${what}: exactly StartLimitBurst (${end.burst}) starts, then none`);
    for (const s of end.starts) {
      assert.equal(s.status, 1, s.err);
      assert.equal(s.key, null, `${what}: no start surveyed`);
      assert.deepEqual(s.said, [`[site-refresh] trigger: started by the path unit, and pokes are still in ${posix(now.dir)} once taken; exit 1, so the start limit fails the path unit instead of a quiet loop`]);
    }
    assert.equal(office.asked.length, 0, `${what}: nothing was asked of the office (each start ended before the lock)`);
    assert.deepEqual(now.pokes(), ["stray"]);
    // and the timer's start on the same box, with the same stray file, is unaffected
    const floor = await start(now, { env: BY_TIMER });
    assert.equal(floor.status, 0, floor.err);
    assert.equal(floor.key, keyBefore(TOWN, TOWN), `${what}: the timer's start surveyed (the floor is the floor)`);
    assert.equal(installed("systemd 255 (255.4-1ubuntu8.4)"), true, `${what}: (and this is a box the install step lets the path unit onto)`);
  }

  // 3. THE INSTALL STEP ITSELF: it refuses every systemd that would start the service with INVOCATION_ID alone, and passes 252 and the box's 255
  const STOP_251 = "STOP: systemd 251 does not set TRIGGER_UNIT, which needs 252 or later: do not install the path unit";
  assert.deepEqual(precondition("systemd 251 (251.4-1ubuntu7.1)"), { status: 1, out: STOP_251, err: "" }, "251: the check says STOP and fails");
  assert.equal(precondition("systemd 249 (249.11-0ubuntu3.12)").status, 1);
  assert.deepEqual(precondition("systemd 252 (252.5-2ubuntu3)"), { status: 0, out: "ok: systemd 252 sets TRIGGER_UNIT", err: "" });
  assert.deepEqual(precondition("systemd 255 (255.4-1ubuntu8.4)"), { status: 0, out: "ok: systemd 255 sets TRIGGER_UNIT", err: "" }, "the production box's 255 passes");
  assert.equal(precondition("").status, 1, "a systemctl that printed nothing is never a yes");
});

test("A PATH START THAT COULD NEVER REST FAILS (M2): no poke directory, or a poke left once taken, is exit 1 before the lock; the timer's start with the same state is as it was", () => {
  const b = box();
  const NO_DIR = "[site-refresh] trigger: started by the path unit, but SITE_REFRESH_POKE_DIR names no directory here; exit 1, so the start limit fails the path unit instead of a quiet loop";
  // 1. the refresh's drop-in missing, or naming a directory that is not there: the emitters' pokes would start quiet surveys back to back
  for (const env of [{ SITE_REFRESH_POKE_DIR: "" }, { SITE_REFRESH_POKE_DIR: `${posix(b.root)}/no-such-directory` }]) {
    for (const busy of [false, true]) {
      const t = top(b, { env: { ...BY_PATH, ...env }, busy });
      assert.deepEqual([t.status, t.lines], [1, [NO_DIR]], `${JSON.stringify(env)}, lock ${busy ? "held" : "free"}: before the lock, so no stand-down line`);
    }
    const timer = top(b, { env: { ...BY_TIMER, ...env } });
    assert.deepEqual([timer.status, timer.lines], [0, ["[went on to survey]"]], "the timer's start with the same state: exactly as before");
  }
  // 2. a poke that cannot be taken (here a subdirectory, which take_pokes refuses): pokes remain, so the path start fails
  b.poke("pen"); mkdirSync(join(b.dir, "stuck")); b.lastPass(100);
  for (const busy of [false, true]) {
    const t = top(b, { env: BY_PATH, busy });
    assert.equal(t.status, 1, t.err);
    assert.equal(t.wentOn, false);
    assert.deepEqual(t.lines.slice(-1), [`[site-refresh] trigger: started by the path unit, and pokes are still in ${posix(b.dir)} once taken; exit 1, so the start limit fails the path unit instead of a quiet loop`]);
  }
  assert.deepEqual(b.pokes(), ["pen", "stuck"], "nothing was removed from a refused directory");
  const timer = top(b, { env: BY_TIMER });
  assert.deepEqual([timer.status, timer.lines], [0, ["[went on to survey]"]], "the timer's start, a minute after a pass, with the stuck file there: it surveys, as before (the floor is the floor)");
});

test("A START THAT STANDS DOWN BEHIND THE LOCK takes the pokes with it, so the path unit does not start it again for as long as the other run lasts", () => {
  const b = box();
  b.poke("pen"); b.poke("ingest");
  const t = top(b, { env: BY_PATH, busy: true });
  assert.equal(t.status, 0, t.err);
  assert.equal(t.wentOn, false);
  assert.deepEqual(t.lines, [
    "[site-refresh] trigger: the pokes (ingest, pen) are removed and left to the running pass's own re-survey",
    "[site-refresh] a build is already running — this tick stands down (the running pass converges)",
  ]);
  assert.deepEqual(b.pokes(), [], "nothing is left to start it again");
});

test("THE LEVELLING INGEST IS HANDED NO POKE DIRECTORY: the refresh's own ingest cannot poke the refresh", async () => {
  const b = box();
  let version = "0".repeat(40);
  const local = await localOffice({
    "/residents": () => ({ status: 200, headers: { "x-postmark-town-index-as-of": version } }),
    "/__ingest": () => { version = TOWN; return { status: 200, headers: {} }; },
  });
  try {
    const dir = surveyDir(TOWN);
    // the unit's own environment names the poke directory (that is how the script knows it); the ingest must not inherit it
    const r = await runSurvey({ api: local.api, dir, vars: { LEVEL_INDEX: "1", POKE_DIR: posix(b.dir) }, env: { SITE_REFRESH_POKE_DIR: posix(b.dir) } });
    assert.equal(r.status, 0, r.err);
    assert.equal(r.key, keyBefore(TOWN, TOWN), "the ingest ran and levelled the index");
    assert.equal(readFileSync(join(dir, "ingest-saw-poke-dir"), "utf8"), "", "it was handed the setting EMPTY (set, and naming nothing): it does not fall back to the box's env file either");
  } finally { await local.close(); }
});

test("where the stamp is touched, and only with the trigger on: at each pass's start and end, never in the loop or the survey", () => {
  const build = fn("build_once");
  const touches = build.split("\n").filter((l) => l.includes("PASS_STAMP"));
  assert.equal(touches.length, 2, "build_once touches it twice");
  for (const l of touches) assert.match(l, /^\s*\[ -z "\$POKE_DIR" \] \|\| touch "\$PASS_STAMP" 2>\/dev\/null \|\| true/, "only when the trigger is on, and never able to fail the pass");
  assert.ok(build.indexOf("PASS_STAMP") < build.indexOf('git -C "$TOWN" checkout'), "the first is before anything in the pass runs (so a pass that fails is not tried again on every poke)");
  assert.doesNotMatch(fn("survey") + piece(/^while :; do\n[\s\S]*?\n^done\n/m, "the convergence loop"), /PASS_STAMP|POKE_DIR/, "the loop and the survey's reads know nothing of it");
});

// ── WHOLE RUNS BELOW THE LOCK: the survey, the decision after it and the convergence loop, all shipped text; only build_once is a stand-in ──
// The stand-in counts the pass, touches the trigger's stamp with the shipped pass's own two lines, rings the office's /__built (where a test moves the town and
// leaves pokes "during the pass"), and writes state.json with the shipped pass's own line. Everything that decides is the script's.
const DECIDE = () => piece(/^LAST="\$\( \[ -f "\$STATE" \][\s\S]*?(?=\n# ── dependencies, installed only)/m, "the decision after the first survey");
const LOOP = () => piece(/^while :; do\n[\s\S]*?\n^done\n/m, "the convergence loop");
const STATE_WRITE = () => piece(/^  printf '\{\\n "key": "%s"[^\n]*\n[^\n]*> "\$STATE"\n/m, "the state line a pass writes");
const REPORT = () => piece(/^report\(\) \{ # status detail\n[\s\S]*?\n\}\n/m, "report(), the board's writer");
const STAMPS = () => fn("build_once").split("\n").filter((l) => l.includes("PASS_STAMP"));
function stubPass() {
  const [first, last] = STAMPS();
  return ["build_once() {", "  PASSES=$((PASSES + 1))", first, '  local index_seen="$INDEX_AS_OF" rel=x', '  say "pass $PASSES — town $(echo "$TOWN_SHA" | cut -c1-8)"',
    '  curl -fsS --max-time 5 "$API/__built" >/dev/null 2>&1 || true', "  PUBLISHED=x", STATE_WRITE(), last, "}"].join("\n");
}
let onBuilt = () => {};
office.routes["/__built"] = () => { onBuilt(); return { status: 200, headers: {} }; };
const sha = (c) => c.repeat(40);
/** A survey folder whose last build's key is the town `built` (and the index level with TOWN, as the office answers), and whose town is now `now`. */
function builtAt(built, now) {
  const dir = surveyDir(now);
  writeFileSync(join(dir, "state.json"), `{\n "key": "${keyBefore(built, TOWN)}",\n "built_at": "x",\n "town_sha": "${built}",\n "index_as_of": "",\n "site_main": "x",\n "release_tag": "x",\n "release_dir": "x"\n}\n`);
  return dir;
}
const moveTown = (dir, to) => writeFileSync(join(dir, "town-remote"), to);
/** One whole start of the service below the lock: the gap, the survey, the decision, the loop. */
function run(b, dir, { env = BY_PATH, gap = "1800", passes = "2", minutes = "40" } = {}) {
  const d = posix(dir);
  return runSurvey({ api: office.api, dir, env,
    functions: ["key_term", "moved_terms", "take_pokes", "index_as_of", "store_as_of", "events_as_of", "level_index", "survey"],
    vars: { POKE_DIR: posix(b.dir), TRIGGER_MIN_GAP: gap, PASS_STAMP: `${posix(b.root)}/last-pass.stamp`, STATE: `${d}/state.json`, OUT: `${d}/board.json`,
      STARTED: "2026-12-11T00:00:00Z", MAX_PASSES: passes, MAX_MINUTES: minutes, RUN_START: String(Math.floor(Date.now() / 1000) - 60), PASSES: "0", PUBLISHED: "", SITE_MAIN: "", TAG: "" },
    prelude: `${REPORT()}${fn("by_trigger")}${GAP()}${stubPass()}\n`,
    then: `${DECIDE()}\n${LOOP()}\nprintf 'KEYEND=%s\\n' "$KEY"\n` });
}
async function pathUnitRuns(b, dir, opts = {}) {
  const starts = [];
  while (b.pokes().length && starts.length < 6) starts.push(await run(b, dir, opts));
  return starts;
}
const keyEnd = (r) => /^KEYEND=(.*)$/m.exec(r.out)?.[1] ?? null;

test("A POKE DURING THE PASS is taken by the run's own re-survey: what it stood for is built by the same run, and nothing is left to start another", async () => {
  const b = box();
  const dir = builtAt(TOWN, sha("b"));
  b.poke("pen");
  let n = 0;
  onBuilt = () => { if (n++ === 0) { moveTown(dir, sha("c")); b.poke("pen"); } };   // the pen lands a commit while pass 1 builds
  const starts = await pathUnitRuns(b, dir);
  onBuilt = () => {};
  assert.equal(starts.length, 1, "one start: the path unit rests after it");
  const r = starts[0];
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(r.said.filter((l) => /poked by|pass \d|converged|moved during/.test(l)), [
    "[site-refresh] poked by: pen",
    "[site-refresh] pass 1 — town bbbbbbbb",
    "[site-refresh] poked by: pen",
    "[site-refresh] moved during the build: town",
    "[site-refresh] the town moved during the build (bbbbbbbb -> cccccccc) — building once more",
    "[site-refresh] pass 2 — town cccccccc",
    "[site-refresh] converged: nothing moved during the build",
  ]);
  assert.equal(keyEnd(r), keyBefore(sha("c"), TOWN), "the change behind the poke was built by this run");
  assert.deepEqual(b.pokes(), []);
});

test("a poke during the pass with nothing changed: the re-survey takes it, the run converges, and nothing starts again", async () => {
  const b = box();
  const dir = builtAt(TOWN, sha("b"));
  b.poke("ingest");
  let n = 0;
  onBuilt = () => { if (n++ === 0) b.poke("act"); };   // an act that the pass already read, or that moves nothing the key holds
  const starts = await pathUnitRuns(b, dir);
  onBuilt = () => {};
  assert.equal(starts.length, 1);
  assert.deepEqual(starts[0].said.filter((l) => /poked by|pass \d|converged/.test(l)),
    ["[site-refresh] poked by: ingest", "[site-refresh] pass 1 — town bbbbbbbb", "[site-refresh] poked by: act", "[site-refresh] converged: nothing moved during the build"]);
  assert.deepEqual(b.pokes(), []);
});

test("A RUN THAT ENDS UNCONVERGED, at its pass budget or its time budget, leaves no poke: nothing loops, and the next tick takes what moved", async () => {
  for (const [budget, opts, line] of [["passes", { passes: "2" }, /the pass budget is spent — the next tick converges$/], ["time", { minutes: "0" }, /the time budget is spent — the next tick converges$/]]) {
    const b = box();
    const dir = builtAt(TOWN, sha("b"));
    b.poke("pen");
    const next = ["c", "d", "e", "f"];
    onBuilt = () => { moveTown(dir, sha(next.shift())); b.poke("pen"); };   // the town moves, and is poked, during every pass
    const starts = await pathUnitRuns(b, dir, opts);
    onBuilt = () => {};
    assert.equal(starts.length, 1, `${budget}: one start, and the path unit rests (no poke is left by the script, and each the emitters left was taken)`);
    assert.equal(starts[0].status, 0, starts[0].err);
    assert.ok(starts[0].said.some((l) => line.test(l)), `${budget}: ${starts[0].said.join(" | ")}`);
    assert.deepEqual(b.pokes(), []);
    const unbuilt = starts[0].town;
    assert.notEqual(keyEnd(starts[0]), JSON.parse(readFileSync(join(dir, "state.json"), "utf8")).key, `${budget}: the run ended with its key still moved`);
    // the next tick: not held (the gap is the trigger's alone), and it builds what the run left
    const tick = await run(b, dir, { env: BY_TIMER });
    assert.equal(tick.status, 0, tick.err);
    assert.ok(tick.said.some((l) => /converged: nothing moved during the build/.test(l)), tick.said.join(" | "));
    assert.equal(JSON.parse(readFileSync(join(dir, "state.json"), "utf8")).key, keyBefore(readFileSync(join(dir, "town-remote"), "utf8"), TOWN), `${budget}: the tick built the town as it stands (the run had left ${unbuilt?.slice(0, 8)})`);
  }
});

test("A POKE AFTER THE RUN'S LAST RE-SURVEY survives the run and starts one more: held by the gap when a pass has just ended, surveyed at gap 0; either way one start, then rest", async () => {
  for (const [gap, expect] of [["1800", /^\[site-refresh\] trigger: held \(poked by: act\) — the last pass was \d+s ago, inside the 1800s gap/], ["0", /^\[site-refresh\] quiet: /]]) {
    const b = box();
    const dir = builtAt(TOWN, sha("b"));
    b.poke("pen");
    let reads = 0;
    onIndexRead = () => { if (++reads === 2) b.poke("act"); };   // the second survey of the run is its last (converged): the poke lands after its take_pokes
    const starts = await pathUnitRuns(b, dir, { gap });
    onIndexRead = () => {};
    assert.equal(starts.length, 2, `gap ${gap}: the run, then exactly one more start`);
    assert.ok(starts[0].said.some((l) => /converged/.test(l)));
    assert.ok(starts[1].said.some((l) => expect.test(l)), `gap ${gap}: ${starts[1].said.join(" | ")}`);
    assert.deepEqual(b.pokes(), [], `gap ${gap}: and the path unit rests`);
  }
});

test("the proposed units: the path unit starts the timer's own service while the poke directory is not empty, and the drop-in names the same directory", () => {
  const read = unitText;
  const path = read("postmark-site-refresh.path");
  const dropin = read("postmark-site-refresh.service-dropin-trigger.conf");
  const set = unitSet;
  assert.deepEqual(set(path, "Unit"), ["postmark-site-refresh.service"], "the same service the timer starts: one unit never runs twice, so a poke mid-run waits for the run to end");
  const watched = set(path, "DirectoryNotEmpty");
  assert.equal(watched.length, 1, "level-triggered on one directory (not PathChanged=: a poke left during a run must still start one more)");
  assert.deepEqual(set(path, "PathChanged").concat(set(path, "PathModified"), set(path, "PathExists")), []);
  assert.deepEqual(set(dropin, "Environment"), [`SITE_REFRESH_POKE_DIR=${watched[0]}`], "the service is told the directory the path unit watches, and nothing else is set (the gap stays the script's default)");
  // the index timer runs as meepo and cannot read the root-only office env file the ingest falls back to: its own drop-in names the same directory
  const indexDropin = read("postmark-town-index.service-dropin-trigger.conf");
  assert.deepEqual(set(indexDropin, "Environment"), [`SITE_REFRESH_POKE_DIR=${watched[0]}`]);
  assert.match(indexDropin, /NOT INSTALLED/);
  assert.doesNotMatch(read("postmark-town-index.service"), /POKE/, "the index timer's own unit file is untouched");
  assert.ok(watched[0].startsWith("/srv/postmark-office/"), "inside the one path the office's and the ferry's sandboxes can both write (ReadWritePaths=/srv/postmark-office)");
  for (const unit of ["postmark-office.service", "postmark-ferry.service"]) assert.match(read(unit), /^ReadWritePaths=\/srv\/postmark-office$/m, `${unit} can write there`);
  assert.deepEqual(set(path, "MakeDirectory"), ["no"], "systemd never makes the directory: no directory is the trigger switched off");
  for (const text of [path, dropin]) assert.match(text, /NOT INSTALLED/, "each says it is a proposal");
  // and the timer, the floor, is what it was
  assert.deepEqual(set(read("postmark-site-refresh.timer"), "OnCalendar"), ["*:10,40"]);
  assert.doesNotMatch(read("postmark-site-refresh.service"), /POKE|TRIGGER|StartLimit/, "the service's own unit file is untouched: the trigger is a drop-in and a path unit beside it");
});
