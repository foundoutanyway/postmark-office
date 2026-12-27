// train-week-check — the release clock both release workflows run (SHIPPING.md § 2.9).
// Its cases live in its own --self-test, which proves each rule can fail; until POS-1786
// nothing in the suite ran it. This runs it, and drives the CLI the way the workflow does
// on the ship day that crosses the year (Sunday 2027-01-03, train/2026-w54).

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), "..", "tools", "train-week-check.mjs");
const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: "utf8", timeout: 60_000 });

test("--self-test: every case answers as its law says, the year's end included (POS-1786)", () => {
  const r = run("--self-test");
  const lines = r.stdout.split(/\r?\n/);
  assert.deepEqual(lines.filter((l) => l.startsWith("RED")), [], "no case is RED");
  assert.ok(lines.includes("ok  train/2026-w54 on 2027-01-03 → lawful"), "the year's-end cases ran: train/2026-w54 ships on 2027-01-03");
  // The rule is general, not 2026's: a year of 52 ISO weeks and one of 53 each carry their own last train.
  // Without these, deleting those cases (or hard-coding 54 and deleting them) stays green.
  for (const line of [
    "ok  year's end 2028: 2028 has 52 ISO weeks",
    "ok  year's end 2028: --tag-for train/2028-w53 on 2028-12-31 → release/2028-w53",
    "ok  year's end 2032: 2032 has 53 ISO weeks",
    "ok  year's end 2032: --tag-for train/2032-w54 on 2033-01-02 → release/2032-w54",
  ]) assert.ok(lines.includes(line), `the general year-end case ran and passed: ${line}`);
  assert.equal(r.status, 0, r.stderr);
});

test("the workflow's two calls on 2027-01-03: --tag-for train/2026-w54 gives release/2026-w54, and judge passes it (POS-1786)", () => {
  const base = run("--tag-for", "train/2026-w54", "--on", "2027-01-03");
  assert.equal(base.status, 0, base.stderr);
  assert.equal(base.stdout.trim(), "release/2026-w54");
  const judged = run("release/2026-w54", "--on", "2027-01-03");
  assert.equal(judged.status, 0, judged.stderr);
  const patch = run("release/2026-w54.1", "--on", "2027-01-09");
  assert.equal(patch.status, 0, `a patch tag on the Saturday after: ${patch.stderr}`);
});

test("the train after w54 is not invented: train/2026-w55 is refused on 2027-01-03 (POS-1574 names it)", () => {
  const r = run("--tag-for", "train/2026-w55", "--on", "2027-01-03");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /REFUSED · train\/2026-w55: names year 2026/);
});

// POS-1574 (Darko, 2026-12-22): "Switch now, as ruled: `train/y1-w31`, with every tool reading both forms."
// The train that opens on 27 December is train/y1-w31, named for the town week of the Sunday it launches
// (10 January 2027, the end of town week 31), with no +1.

test("--self-test runs the town's clock too: train/y1-w31 and its tag, and the town week arithmetic (POS-1574)", () => {
  const lines = run("--self-test").stdout.split(/\r?\n/);
  for (const line of [
    "ok  train/y1-w31 on 2027-01-10 → lawful",
    "ok  --tag-for train/y1-w31 on 2027-01-10 → release/y1-w31",
    "ok  town week arithmetic: 2027-01-10 → y1-w31",
    "ok  town week arithmetic: 2026-12-20 → y1-w28",
  ]) assert.ok(lines.includes(line), `the town case ran and passed: ${line}`);
});

test("the workflow's two calls on Sunday 2027-01-10: --tag-for train/y1-w31 gives release/y1-w31, and judge passes it (POS-1574)", () => {
  const base = run("--tag-for", "train/y1-w31", "--on", "2027-01-10");
  assert.equal(base.status, 0, base.stderr);
  assert.equal(base.stdout.trim(), "release/y1-w31", "named for the town week of its launch Sunday, no +1");
  const judged = run("release/y1-w31", "--on", "2027-01-10");
  assert.equal(judged.status, 0, judged.stderr);
  const patch = run("release/y1-w31.1", "--on", "2027-01-16");
  assert.equal(patch.status, 0, `a patch tag on the Saturday after: ${patch.stderr}`);
});

test("the clock takes train/y1-w31 in its weeks and refuses it outside them (POS-1574)", () => {
  const verdict = (d) => run("train/y1-w31", "--on", d).status;
  // Until POS-1903 this refused it on Sunday 2026-12-27, the day it opened: the clock took a train only from the Monday.
  for (const d of ["2026-12-27", "2026-12-28", "2027-01-01", "2027-01-03", "2027-01-05", "2027-01-10", "2027-01-16"]) assert.equal(verdict(d), 0, `lawful on ${d}`);
  for (const d of ["2026-12-20", "2026-12-26", "2027-01-17", "2027-02-01"]) assert.equal(verdict(d), 1, `refused on ${d}`);
  const ahead = run("train/y1-w31", "--on", "2026-12-26");
  assert.match(ahead.stderr, /REFUSED · train\/y1-w31: is 1 week\(s\) AHEAD of the open train \(today is in town week y1-w29/);
  assert.match(ahead.stderr, /today is town week y1-w29/);
});

test("w54's week keeps the old form: no new-form tag base before y1-w31 launches, and no release/y1-w30 (POS-1574)", () => {
  const early = run("--tag-for", "train/y1-w31", "--on", "2027-01-05");
  assert.equal(early.status, 1);
  assert.match(early.stderr, /REFUSED · train\/y1-w31: shipped on a day the live release is town week y1-w30, before y1-w31, so its tag keeps the old form/);
  assert.equal(run("release/y1-w30", "--on", "2027-01-05").status, 1);
  // and the old form's own week-54 ship, the same week, is untouched
  assert.equal(run("--tag-for", "train/2026-w54", "--on", "2027-01-03").stdout.trim(), "release/2026-w54");
});

// POS-1903. LAW SHIPPING.md § 2.9: "The next train opens when the last one closes, Saturday 06:00 UTC, 'so there's
// no gap' (Darko, 2026-12-05)." The Saturdays below are read off a calendar, not off the tool: a train launches on
// the Sunday ending its town week, and opens on the Saturday 15 days before, when the train ahead of it closes.

const OPENINGS = [
  // [train, the minute before, the hour, its launch Sunday]
  ["train/y1-w31", "2026-12-26T05:59Z", "2026-12-26T06:00Z", "2027-01-10"],
  ["train/y1-w32", "2027-01-02T05:59Z", "2027-01-02T06:00Z", "2027-01-17"], // the week the year turns
  ["train/y1-w33", "2027-01-09T05:59Z", "2027-01-09T06:00Z", "2027-01-24"],
  ["train/y2-w1", "2027-05-29T05:59Z", "2027-05-29T06:00Z", "2027-06-13"],  // the turn of the town's year
  ["train/y2-w8", "2027-07-17T05:59Z", "2027-07-17T06:00Z", "2027-08-01"],  // New York is on summer time: still 06:00 UTC
];

test("a train is taken from Saturday 06:00 UTC, when the last one closes, and refused the minute before (POS-1903)", () => {
  for (const [train, before, hour, launch] of OPENINGS) {
    const early = run(train, "--on", before);
    assert.equal(early.status, 1, `${train} refused at ${before}`);
    assert.match(early.stderr, /AHEAD of the open train/);
    assert.ok(early.stderr.includes(`${train} opens on Saturday ${hour.slice(0, 10)} at 06:00 UTC`), `the refusal says when it opens: ${early.stderr}`);
    const open = run(train, "--on", hour);
    assert.equal(open.status, 0, `${train} lawful at ${hour}: ${open.stderr}`);
    assert.ok(open.stdout.includes(`${train} is the open train`) && open.stdout.includes(`launches Sunday ${launch}`), open.stdout);
  }
});

test("only that one train opens: the one after it is refused at the same hour, and the last one still takes its fixes (POS-1903)", () => {
  const after = run("train/y1-w33", "--on", "2027-01-02T06:00Z");
  assert.equal(after.status, 1);
  assert.match(after.stderr, /train\/y1-w33: is 1 week\(s\) AHEAD of the open train \(today is in town week y1-w30; the open train is y1-w32\)/);
  assert.match(after.stderr, /put this work on train\/y1-w32/);
  const closed = run("train/y1-w31", "--on", "2027-01-02T06:00Z");
  assert.equal(closed.status, 0, closed.stderr);
  assert.match(closed.stdout, /closed to new Projects when train\/y1-w32 opened/);
});

test("a bare --on date is still that whole day, so an opening Saturday without its hour is refused, and the Sunday is not (POS-1903)", () => {
  assert.equal(run("train/y1-w32", "--on", "2027-01-02").status, 1);
  assert.equal(run("train/y1-w32", "--on", "2027-01-03").status, 0);
});

test("--on takes a date or a UTC minute and nothing else: a clock it can't read is not judged (POS-1903)", () => {
  for (const bad of ["2027-01-02T06:00", "2027-01-02T01:00-05:00", "tomorrow", undefined]) {
    for (const head of [["train/y1-w32"], ["--tag-for", "train/y1-w31"]]) {
      const r = run(...head, "--on", ...(bad ? [bad] : []));
      assert.equal(r.status, 2, `--on ${bad}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /usage: .*--on/);
    }
  }
});

test("run as the workflows run it, with no --on, it reads the clock's own hour in UTC (POS-1903)", () => {
  const at = (iso, ...args) => {
    const freeze = `const D = Date; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [${Date.parse(iso)}])); } static now() { return ${Date.parse(iso)}; } };`;
    return spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(freeze)}`, TOOL, ...args],
      { encoding: "utf8", timeout: 60_000, env: { ...process.env, TZ: "America/New_York" } });
  };
  assert.equal(at("2027-01-02T05:59:59Z", "train/y1-w32").status, 1);
  assert.equal(at("2027-01-02T06:00:00Z", "train/y1-w32").status, 0);
  // the frozen clock is really what it read: a year on, the same train is behind
  assert.match(at("2028-01-02T06:00:00Z", "train/y1-w32").stderr, /week\(s\) behind/);
});

test("a tag's rules don't move with the opening: its day is still New York's, and no tag comes before its launch Sunday (POS-1903)", () => {
  // the Saturday w33 opens, w31's launch is a day away: no tag for it, nor for the train that just opened
  for (const tag of ["release/y1-w31", "release/y1-w32", "release/y1-w33"]) assert.equal(run(tag, "--on", "2027-01-09T06:00Z").status, 1, tag);
  // a week on, the opening Saturday's tag base is the live release's, and the new train has none
  assert.equal(run("--tag-for", "train/y1-w32", "--on", "2027-01-16T06:00Z").stdout.trim(), "release/y1-w31");
  assert.equal(run("--tag-for", "train/y1-w34", "--on", "2027-01-16T06:00Z").status, 1);
  // the tag's day turns at New York's midnight (05:00 UTC in winter), as it did before
  assert.equal(run("release/y1-w32", "--on", "2027-01-17T04:59Z").status, 1);
  assert.equal(run("release/y1-w32", "--on", "2027-01-17T05:00Z").status, 0);
});
