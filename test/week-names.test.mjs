// week-names — the two forms of a train's or a release's name, read as one (POS-1574).
//
// LAW (Darko, 2026-12-22, POS-1574's Rulings): "Switch now, as ruled: `train/y1-w31`, with every tool
// reading both forms." And his 13 December definition: "the town's week 1 is the week that holds its
// first letter, Monday 8 June to Sunday 14 June 2026. A week ends on its launch Sunday. So Sunday
// 13 December 2026 closes week 27, the release launching on 20 December is week 28, and 27 December is
// week 29. After 52 weeks it rolls to year 2, week 1."
//
// One table, byte for byte the same in postmark-office and postmark-site (neither imports the other): both
// forms, `.k`, the dev letter, the refusals, the cross-form sort, and the town clock's four dates.

import test from "node:test";
import assert from "node:assert/strict";
import {
  OLD_FORM, NEW_FORM, parseWeekName, compareWeekNames, newestWeekName, townWeekOf, mondayOf, townWeekNumber, townWeekFromNumber,
} from "../tools/week-names.mjs";

const day = (s) => new Date(`${s}T00:00:00Z`);

test("the two patterns are the spec's, exactly", () => {
  assert.equal(OLD_FORM.source, String.raw`^(train|release)\/(\d{4})-w(\d{1,2})(?:\.(\d+))?$`);
  assert.equal(NEW_FORM.source, String.raw`^(train|release)\/y(\d{1,2})-w(\d{1,2})(?:\.(\d+))?$`);
});

test("parseWeekName reads both forms, the .k re-cut, and refs/ prefixes", () => {
  const table = [
    ["train/2026-w54", { kind: "train", form: "iso", year: 2026, week: 54, k: null, suffix: "" }],
    ["train/2026-w9", { kind: "train", form: "iso", year: 2026, week: 9, k: null, suffix: "" }],
    ["release/2026-w52", { kind: "release", form: "iso", year: 2026, week: 52, k: null, suffix: "" }],
    ["release/2026-w52.3", { kind: "release", form: "iso", year: 2026, week: 52, k: 3, suffix: "" }],
    ["train/y1-w31", { kind: "train", form: "town", year: 1, week: 31, k: null, suffix: "" }],
    ["release/y1-w31", { kind: "release", form: "town", year: 1, week: 31, k: null, suffix: "" }],
    ["release/y1-w31.2", { kind: "release", form: "town", year: 1, week: 31, k: 2, suffix: "" }],
    ["release/y12-w52.10", { kind: "release", form: "town", year: 12, week: 52, k: 10, suffix: "" }],
    ["refs/heads/train/y1-w31", { kind: "train", form: "town", year: 1, week: 31, k: null, suffix: "" }],
    ["refs/tags/release/2026-w52.3", { kind: "release", form: "iso", year: 2026, week: 52, k: 3, suffix: "" }],
  ];
  for (const [name, want] of table) assert.deepEqual(parseWeekName(name), want, name);
});

test("parseWeekName refuses what is neither form: a three-digit week, y0, a town week past 52, other shapes", () => {
  for (const name of [
    "train/2026-w100", "release/2026-w123.1", "train/y1-w100",      // three-digit weeks
    "train/y0-w31", "release/y0-w1", "train/y00-w5",                // year 0 is before the town
    "train/y1-w0", "train/y1-w53",                                  // a town year is weeks 1..52
    "train/y100-w1", "train/26-w31", "train/Y1-w31", "train/y1w31",  // not the pattern
    "train/2026-w54-scratch", "hotfix/y1-w31", "release/", "main", "", null, undefined,
  ]) assert.equal(parseWeekName(name), null, String(name));
});

test("the dev letter is read only when asked, in either form, before the .k", () => {
  assert.equal(parseWeekName("train/2026-w35b"), null, "a reader that never took the letter still refuses it");
  assert.deepEqual(parseWeekName("train/2026-w35b", { letter: true }), { kind: "train", form: "iso", year: 2026, week: 35, k: null, suffix: "b" });
  assert.deepEqual(parseWeekName("train/y1-w31c", { letter: true }), { kind: "train", form: "town", year: 1, week: 31, k: null, suffix: "c" });
  assert.deepEqual(parseWeekName("release/2026-w37a.2", { letter: true }), { kind: "release", form: "iso", year: 2026, week: 37, k: 2, suffix: "a" });
  assert.equal(parseWeekName("train/y1-w31bb", { letter: true }), null, "one letter, no more");
  assert.equal(parseWeekName("train/y1-w100b", { letter: true }), null);
});

test("compareWeekNames: every old name before every new one, numerically within a form, never as text", () => {
  const shuffled = [
    "train/y1-w31", "train/2026-w10", "train/y2-w1", "train/2026-w54", "train/2026-w9",
    "train/y1-w9", "train/2027-w1", "train/2026-w35b", "train/2026-w35", "train/y1-w52",
  ];
  assert.deepEqual([...shuffled].sort(compareWeekNames), [
    "train/2026-w9", "train/2026-w10", "train/2026-w35", "train/2026-w35b", "train/2026-w54", "train/2027-w1",
    "train/y1-w9", "train/y1-w31", "train/y1-w52", "train/y2-w1",
  ]);
  // as text, both of these sort the wrong way, which is the bug this exists to prevent
  assert.ok(["train/y1-w31", "train/2026-w54"].sort()[0] === "train/2026-w54" && compareWeekNames("train/y1-w31", "train/2026-w54") > 0);
  assert.ok(compareWeekNames("release/2026-w10", "release/2026-w9") > 0, "w10 after w9");
  assert.ok(compareWeekNames("release/y1-w31.2", "release/y1-w31.10") < 0, ".2 before .10");
  assert.ok(compareWeekNames("release/y1-w31", "release/y1-w31.1") < 0, "the bare tag before its first re-cut");
  assert.ok(compareWeekNames("release/2027-w1", "release/y1-w1") < 0, "a later ISO year is still before the first town name");
  assert.equal(compareWeekNames("train/y1-w31", "refs/heads/train/y1-w31"), 0);
  assert.throws(() => compareWeekNames("train/y1-w31", "train/notes"), /not a train or release name in either form: train\/notes/);
});

test("newestWeekName passes over what is not a name, and picks the new form over the old", () => {
  assert.equal(newestWeekName(["train/2026-w53", "train/2026-w54", "train/y1-w31", "train/notes", "main"]), "train/y1-w31");
  assert.equal(newestWeekName(["release/2026-w54.3", "release/y1-w31", "release/2026-w54"]), "release/y1-w31");
  assert.equal(newestWeekName(["train/2026-w53", "train/2026-w54"]), "train/2026-w54");
  assert.equal(newestWeekName(["train/notes", "train/y0-w1"]), null);
  assert.equal(newestWeekName([]), null);
});

test("townWeekOf: weeks run Monday to Sunday and end on the launch Sunday, from Monday 8 June 2026", () => {
  const table = [
    ["2026-06-07", null],                           // the day before week 1
    ["2026-06-08", { year: 1, week: 1, n: 1 }],     // Monday, week 1 begins
    ["2026-06-14", { year: 1, week: 1, n: 1 }],     // Sunday, week 1 ends
    ["2026-06-15", { year: 1, week: 2, n: 2 }],
    ["2026-12-13", { year: 1, week: 27, n: 27 }],   // "Sunday 13 December 2026 closes week 27"
    ["2026-12-20", { year: 1, week: 28, n: 28 }],   // the brief's four checks: Sunday 20 December → y1 w28
    ["2026-12-27", { year: 1, week: 29, n: 29 }],   // 27 December → w29
    ["2027-01-03", { year: 1, week: 30, n: 30 }],   // 3 January 2027 → w30
    ["2027-01-10", { year: 1, week: 31, n: 31 }],   // 10 January → w31
    ["2026-12-21", { year: 1, week: 29, n: 29 }],   // the Monday after a launch is the next week
    ["2027-06-06", { year: 1, week: 52, n: 52 }],   // the town's first year ends
    ["2027-06-07", { year: 2, week: 1, n: 53 }],    // "After 52 weeks it rolls to year 2, week 1"
  ];
  for (const [d, want] of table) assert.deepEqual(townWeekOf(day(d)), want, d);
});

test("mondayOf and the week count's two directions agree", () => {
  assert.equal(mondayOf(day("2026-12-27")).toISOString().slice(0, 10), "2026-12-21", "Sunday's Monday is six days before");
  assert.equal(mondayOf(day("2026-12-21")).toISOString().slice(0, 10), "2026-12-21");
  for (const n of [1, 31, 52, 53, 104, 105]) {
    const { year, week } = townWeekFromNumber(n);
    assert.equal(townWeekNumber(year, week), n, `n=${n}`);
  }
  assert.deepEqual(townWeekFromNumber(53), { year: 2, week: 1, n: 53 });
});
