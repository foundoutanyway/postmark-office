// site-refresh-level-index.test.mjs — POS-1522: the box's site refresh can bring the office's town index level with the town before it makes its key.
//
// THE INSTANCE. The index keeps its own clock (:05, :20, :35, :50), so a survey often finds the town a commit ahead of it. That pass bakes the new town files
// beside the office's old rows, and when the index catches up the key moves again and the same commit is built twice. With SITE_REFRESH_LEVEL_INDEX=1 the survey
// runs the town-index ingest itself first (the file the ferry runs at a crossing), bounded, so the key's `index:` term is the town's sha.
//
// WHAT THIS HOLDS, each on the shipped survey() and level_index() run verbatim under bash (test/helpers/site-refresh-survey.mjs):
//   · switch off: the key is the old key byte for byte, and no ingest is run;
//   · switch on, index behind: the ingest runs once and the key's index term is the town's sha;
//   · switch on, ingest fails, runs past its bound, or is missing: the old key, one line saying so, and the run goes on;
//   · switch on, index already level: no ingest;
//   · an office that states no version: no ingest (nothing could say whether it helped);
//   · the ingest's own output never reaches the refresh's log;
//   · near the end of the run's time budget no ingest is started, and a bound of 0 (no bound at all, to `timeout`) is the default.
// deploy/site-refresh-selftest.sh holds the same cases on the whole script, on a POSIX box.
//
//   node --test test/site-refresh-level-index.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { SCRIPT, fn, keyBefore, localOffice, runSurvey, surveyDir } from "./helpers/site-refresh-survey.mjs";

const TOWN_A = "a".repeat(40);   // the town's main, as the survey fetches it
const TOWN_B = "b".repeat(40);   // a commit that lands after that fetch
const BEHIND = "0".repeat(40);   // where the index stands before any ingest

// the office: its index version, and what one ring of the ingest's doorbell does to it
let version = BEHIND;
let onIngest = () => {};
let indexStatus = 200;
const office = await localOffice({
  "/residents": () => ({ status: indexStatus, headers: version ? { "x-postmark-town-index-as-of": version } : {} }),
  "/__ingest": () => { onIngest(); return { status: 200, headers: {} }; },
});
after(() => office.close());

const ingests = () => office.asked.filter((a) => a.url.startsWith("/__ingest")).length;
const indexSaid = (r) => r.said.filter((l) => l.startsWith("[site-refresh] index:"));
function fresh({ index = BEHIND, status = 200, ingest = () => { version = TOWN_A; } } = {}) {
  office.asked.length = 0;
  version = index; indexStatus = status; onIngest = ingest;
  return surveyDir(TOWN_A);
}

test("SWITCH OFF: the key is the old key byte for byte and no ingest is run, however far behind the index is", async () => {
  const dir = fresh();
  const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "0" } });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.key, keyBefore(TOWN_A, BEHIND), "the five inputs, spelled as they were, the index term the version the office stated");
  assert.equal(ingests(), 0, "the ingest was not run");
  assert.deepEqual(r.said, [], "and the survey said nothing it did not say before");
  // unset is off: the script's own default
  assert.match(SCRIPT, /^LEVEL_INDEX="\$\{SITE_REFRESH_LEVEL_INDEX:-0\}"$/m, "SITE_REFRESH_LEVEL_INDEX unset is off");
  // and anything but 1 is off
  for (const v of ["", "true", "yes", "2"]) {
    const other = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: v } });
    assert.equal(other.key, keyBefore(TOWN_A, BEHIND), `LEVEL_INDEX=${JSON.stringify(v)} is off`);
  }
  assert.equal(ingests(), 0);
});

test("SWITCH ON, INDEX BEHIND: the ingest runs once, and the key's index term is the town's sha", async () => {
  const dir = fresh();
  const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" } });
  assert.equal(r.status, 0, r.err);
  assert.equal(ingests(), 1, "one ingest, not one per look");
  assert.equal(r.key, keyBefore(TOWN_A, TOWN_A), "the key carries the town's sha as the index's version: it moves when the town does, and only then");
  assert.equal(r.index, TOWN_A, "and the version the pass hands the stamp is the one it read after the ingest");
  assert.deepEqual(indexSaid(r), [`[site-refresh] index: brought level with the town (${BEHIND.slice(0, 8)} -> ${TOWN_A.slice(0, 8)})`], "one line says so");
});

test("SWITCH ON, THE INGEST FAILS: the old key, one line, and the run goes on", async () => {
  const dir = fresh({ ingest: () => {} });   // it ran and refused: the index did not move
  const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" }, env: { STUB_EXIT: "1" } });
  assert.equal(r.status, 0, `a failed ingest must never fail the run: ${r.err}`);
  assert.equal(r.key, keyBefore(TOWN_A, BEHIND), "the key is what it would have been with the switch off");
  assert.equal(indexSaid(r).length, 1, "one line");
  assert.match(indexSaid(r)[0], /not brought level: the ingest exited 1 .* surveying with the index as it stands$/);
  // exit 2 is the ingest's "could not run" (no password in this unit, its lock held 300 s): the same road
  const two = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" }, env: { STUB_EXIT: "2" } });
  assert.deepEqual([two.status, two.key], [0, keyBefore(TOWN_A, BEHIND)]);
  assert.match(indexSaid(two)[0], /the ingest exited 2 /);
});

test("SWITCH ON, THE INGEST RUNS PAST ITS BOUND: it is stopped, the key is the old key, and the line names the bound", async () => {
  const dir = fresh({ ingest: () => {} });
  const t0 = Date.now();
  const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1", LEVEL_INDEX_SECS: "1" }, env: { STUB_SLEEP: "60" } });
  assert.equal(r.status, 0, r.err);
  assert.ok(Date.now() - t0 < 30_000, "the survey did not wait the ingest out");
  assert.equal(r.key, keyBefore(TOWN_A, BEHIND));
  assert.equal(ingests(), 0, "the stand-in was stopped before it rang");
  assert.match(indexSaid(r)[0], /the ingest exited (124|137) \(124 or 137 is the 1s bound/);
  assert.match(SCRIPT, /^LEVEL_INDEX_SECS="\$\{SITE_REFRESH_LEVEL_INDEX_SECS:-120\}"$/m, "the shipped bound is 120 s");
});

test("SWITCH ON, NO INGEST AT THAT PATH: the old key and one line naming the path", async () => {
  const dir = fresh();
  rmSync(join(dir, "stub-ingest.sh"));
  const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" } });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.key, keyBefore(TOWN_A, BEHIND));
  assert.equal(indexSaid(r).length, 1);
  assert.match(indexSaid(r)[0], /not brought level: no ingest at .*stub-ingest\.sh, or no timeout on PATH/);
  assert.match(SCRIPT, /^INDEX_INGEST="\$\{SITE_REFRESH_INDEX_INGEST:-\$SELF_DIR\/town-index-ingest\.sh\}"$/m, "the shipped path is the office tree's own ingest, beside the script");
});

test("SWITCH ON, INDEX ALREADY LEVEL: no ingest, no line, the same key", async () => {
  const dir = fresh({ index: TOWN_A });
  const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" } });
  assert.equal(r.status, 0, r.err);
  assert.equal(ingests(), 0);
  assert.deepEqual(r.said, []);
  assert.equal(r.key, keyBefore(TOWN_A, TOWN_A));
});

test("SWITCH ON, THE OFFICE STATES NO VERSION: no ingest, and the key keeps the version it last carried (the old rule)", async () => {
  for (const [what, opts] of [["a 503", { status: 503 }], ["no header", { index: "" }]]) {
    const dir = fresh(opts);
    const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1", INDEX_KEYED: "kept" } });
    assert.equal(r.status, 0, r.err);
    assert.equal(ingests(), 0, `${what}: nothing could say whether an ingest helped, so none is run`);
    assert.equal(r.key, keyBefore(TOWN_A, "kept"), `${what}: unknown keeps the last version, as before`);
    assert.equal(r.index, "", `${what}: and the stamp's sample stays unknown`);
  }
  // an office that has never stated one: the four-input key, byte for byte
  const dir = fresh({ index: "" });
  const never = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" } });
  assert.equal(never.key, keyBefore(TOWN_A, ""));
});

test("ONE STEP PAST: a commit that lands between the survey's fetch and the ingest's is taken too, so town and index are level", async () => {
  const dir = fresh({ ingest: () => { version = TOWN_B; } });   // the ingest fetched for itself and found B
  const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" }, env: { STUB_TOWN_MOVES_TO: TOWN_B } });
  assert.equal(r.status, 0, r.err);
  assert.equal(ingests(), 1);
  assert.equal(r.town, TOWN_B, "the town was fetched once more");
  assert.equal(r.key, keyBefore(TOWN_B, TOWN_B), "and the key names one town, twice");
  assert.equal(readFileSync(join(dir, "town-fetched"), "utf8"), TOWN_B);
});

test("THE INGEST RAN AND THE OFFICE THEN STATES NOTHING: the version read before it stands, and the line says so", async () => {
  const dir = fresh({ ingest: () => { indexStatus = 503; } });
  const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" } });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.key, keyBefore(TOWN_A, BEHIND));
  assert.match(indexSaid(r)[0], /the ingest ran, and the office did not state a version after it/);
});

test("THE INGEST'S OWN OUTPUT NEVER REACHES THE REFRESH'S LOG, on any road", async () => {
  for (const env of [{}, { STUB_EXIT: "1" }]) {
    const dir = fresh();
    const r = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1" }, env });
    assert.ok(existsSync(join(dir, "stub-ingest.sh")));
    assert.doesNotMatch(r.out + r.err, /THE-INGEST-SAID-THIS/, "neither its stdout nor its stderr (a tool's stderr can carry a connection's words)");
  }
});

test("NEAR THE END OF THE RUN'S TIME BUDGET: no ingest is started, one line says so, and the key is the old key", async () => {
  // The survey after the last pass is all that stands before the unit's kill. With less of the budget left than the bound and the
  // ten seconds to stop it, an ingest begun now could be the thing the unit kills the run inside.
  // a run that began long enough ago to have `left` seconds of a 40-minute budget now (asked at each call: a slow machine must not eat the margin)
  const withLeft = (left) => String(Math.floor(Date.now() / 1000) - (40 * 60 - left));
  const dir = fresh();
  const late = await runSurvey({ api: office.api, dir, vars: { LEVEL_INDEX: "1", MAX_MINUTES: "40", RUN_START: withLeft(100) } });   // 100 s left; the bound needs 130
  assert.equal(late.status, 0, late.err);
  assert.equal(ingests(), 0, "no ingest was started");
  assert.equal(late.key, keyBefore(TOWN_A, BEHIND), "the key is what it would have been with the switch off");
  assert.equal(indexSaid(late).length, 1, "one line");
  assert.match(indexSaid(late)[0], /not brought level: \d+s of this run's 40-minute budget are left, less than the ingest's bound \(120s, and 10 to stop it\) .* the next tick levels it$/);
  // a run already past its budget (the survey after an overlong pass): the same road, never a negative wait
  const over = await runSurvey({ api: office.api, dir: fresh(), vars: { LEVEL_INDEX: "1", RUN_START: withLeft(-60) } });
  assert.deepEqual([over.status, ingests(), over.key], [0, 0, keyBefore(TOWN_A, BEHIND)]);
  assert.match(indexSaid(over)[0], /not brought level: 0s of this run's 40-minute budget are left/, "a run past its budget has none left: the line never prints a negative number of seconds");
  // THE TEN SECONDS ARE PART OF THE BOUND: with the bound itself left, and not the ten more it takes to stop a hung ingest, none is started
  const margin = await runSurvey({ api: office.api, dir: fresh(), vars: { LEVEL_INDEX: "1", RUN_START: withLeft(129) } });   // 120 < 129 < 130
  assert.deepEqual([margin.status, ingests(), margin.key], [0, 0, keyBefore(TOWN_A, BEHIND)], "the bound alone is not room enough");
  assert.match(indexSaid(margin)[0], /not brought level: 1[0-2]\ds of this run's 40-minute budget are left/);
  // the control: with room for it (130 s or more left), the ingest runs
  const room = await runSurvey({ api: office.api, dir: fresh(), vars: { LEVEL_INDEX: "1", RUN_START: withLeft(600) } });
  assert.deepEqual([room.status, ingests(), room.key], [0, 1, keyBefore(TOWN_A, TOWN_A)], "ten minutes left: levelled as usual");
  // a shorter bound needs less room: the 100 s that was too little for 120 s is plenty for a 10 s bound (which needs 20)
  const short = await runSurvey({ api: office.api, dir: fresh(), vars: { LEVEL_INDEX: "1", LEVEL_INDEX_SECS: "10", RUN_START: withLeft(100) } });
  assert.deepEqual([short.status, ingests()], [0, 1]);
});

test("THE BOUND IS ALWAYS A BOUND: 0, an empty value and anything that is not a whole number are the default 120 s", () => {
  const lines = SCRIPT.match(/^LEVEL_INDEX_SECS="\$\{SITE_REFRESH_LEVEL_INDEX_SECS:-120\}"\n(?:[^\n]*LEVEL_INDEX_SECS[^\n]*\n)+/m);
  assert.ok(lines, "deploy/site-refresh.sh no longer sets LEVEL_INDEX_SECS the way this test reads it");
  const bound = (value) => {
    const env = { ...process.env };
    if (value === undefined) delete env.SITE_REFRESH_LEVEL_INDEX_SECS; else env.SITE_REFRESH_LEVEL_INDEX_SECS = value;
    const r = spawnSync("bash", ["-c", `set -Eeuo pipefail\n${lines[0]}printf '%s' "$LEVEL_INDEX_SECS"`], { encoding: "utf8", env });
    assert.equal(r.status, 0, `${JSON.stringify(value)}: ${r.stderr}`);
    return r.stdout;
  };
  assert.equal(bound(undefined), "120", "unset");
  assert.equal(bound("0"), "120", "`timeout 0` means no bound at all, so 0 is never handed to it");
  assert.equal(bound("000"), "120");
  assert.equal(bound(""), "120");
  for (const junk of ["soon", "12s", "-5", "1.5", "1 2", "$(id)"]) assert.equal(bound(junk), "120", JSON.stringify(junk));
  assert.equal(bound("90"), "90", "a whole number of seconds is taken");
  assert.equal(bound("090"), "90", "and read as decimal, never as octal (which would stop the run at 08 or 09)");
  assert.equal(bound("600"), "600");
});

test("where it sits: behind the switch, after the version is read and before the key is made; and it reaches nothing but the ingest and the town's fetch", () => {
  const survey = fn("survey");
  const read = survey.indexOf('INDEX_AS_OF="$(index_as_of)"');
  const call = survey.indexOf('[ "$LEVEL_INDEX" != 1 ] || level_index');
  const keyed = survey.indexOf('[ -z "$INDEX_AS_OF" ] || INDEX_KEYED="$INDEX_AS_OF"');
  assert.ok(read > 0 && call > read && keyed > call && survey.indexOf('KEY="town:') > keyed, "read, level (only when switched on), keep, key: in that order");
  assert.equal(survey.split("|| level_index").length - 1, 1, "survey() calls it in one place");
  const level = fn("level_index");
  assert.match(level, /timeout -k 10 "\$LEVEL_INDEX_SECS" bash "\$INDEX_INGEST" >\/dev\/null 2>&1 \|\| rc=\$\?/, "the ingest is bounded, its output is dropped, and its failure is a value, never the run's");
  assert.doesNotMatch(level, /\bdie\b|\bexit\b|town\.lock|flock/, "it never ends the run and never takes a lock of its own");
});
