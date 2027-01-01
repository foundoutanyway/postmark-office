#!/usr/bin/env node
// train-week-check.mjs — A TRAIN IS A WEEK'S SHIP, NAMED FOR THE WEEK IT SHIPS IN.
//
// The law (postmark-telemetry docs/SHIPPING.md § 2, founder-ruled
// 2026-08-31): release day is SUNDAY, the first day of the release week —
// `train/2026-w37` is the train that ships Sunday 2026-09-06. Under the old
// names `train/2026-w(NN+1)` opened THAT day, after w(NN) shipped; a train named
// by the town's age opens on a Saturday at 06:00 UTC (THE OPENING HOUR, below).
// Extra work during the week lands on the open train. A prod ship cut off main
// mid-week is a patch tag of the CURRENT release week (`release/2026-w36.15`),
// never the next.
//
// Why this is a check and not a sentence: on 2026-09-03 (a Thursday in release
// week 36) the w37 train was merged to main four days early, `release/2026-w37`
// was cut, and a `train/2026-w38` was proposed for the next lane — the founder:
// "it's bothering me that we're on w38 when it's still w36 … I already said
// this before." A rule in a file is coverage; a rule the work must pass through
// is enforcement. This runs in the release workflows and the hand-carry recipe.
//
//   node tools/train-week-check.mjs <ref>            e.g. train/2026-w37 · release/2026-w36.15 · refs/heads/train/2026-w37
//   node tools/train-week-check.mjs <ref> --on 2026-09-03   (the date to judge against; default today, America/New_York)
//   node tools/train-week-check.mjs <ref> --on 2027-01-02T06:00Z   (the minute to judge against, UTC; its date is New York's, as the default's is)
//   node tools/train-week-check.mjs --self-test        (the check can fail: every rule flipped red once)
//   node tools/train-week-check.mjs --tag-for train/2026-w38   (prints the lawful tag BASE for shipping that train TODAY: release/2026-w37 on a Tuesday of week 37, release/2026-w38 on its Sunday; exit 1 if no lawful tag exists)
//
// Exit 0 = lawful. Exit 1 = refused, with the sentence that names the fix.
// Exit 0 with a WARN line = flexed by the founder's word (the FLEXED table).
//
// THE WEEK ARITHMETIC. A release week starts Sunday. Its number is the ISO week
// of the Monday inside it — so Sunday 2026-09-06 begins release week 37 (ISO
// week of Monday 09-07 = 37), and Thursday 2026-09-03 sits in release week 36.
// `currentWeek(date)` = the release week the date is in; the OPEN train is
// `currentWeek + 1`; a mid-week tag is `currentWeek.N`; on release day (Sunday)
// the train `currentWeek` ships and its tag is `release/2026-w<currentWeek>`.
//
// THE YEAR'S END (POS-1786). The open train is one past the current week, so the
// train that opens in a year's last release week is numbered one past that year's
// ISO weeks (52 or 53): 2026 has 53, so its last train is `train/2026-w54`, and it
// ships on Sunday 2027-01-03, the first day of release week 2027-w1. Through that
// one week it is this week's train, and its tags keep its own year's numbering
// (`release/2026-w54`, `release/2026-w54.N`). See `carriedWeek` below.
//
// THE TOWN'S AGE (POS-1574; Darko, 2026-12-22: "Switch now, as ruled: `train/y1-w31`,
// with every tool reading both forms"). From the train that opens on 27 December 2026
// the names count the town's weeks: `train/y1-w31`, `release/y1-w31[.k]`. Old names
// keep the ISO clock above, exactly; a new name is judged on the town's clock
// (tools/week-names.mjs): town week 1 is Monday 8 June to Sunday 14 June 2026, a week
// runs Monday to Sunday and ENDS on its launch Sunday, and a new-form train is named
// for the town week of the Sunday it launches, with no +1. So `train/y1-w31` launches on
// Sunday 10 January 2027, the end of week 31. On a day in town week T:
//   a train is lawful when it is T (launching this Sunday, or today on the Sunday), T+1
//     (the one after it), T+2 from its opening hour on, or, Monday to Saturday, T-1
//     (launched last Sunday: its patch work rides `release/…-w(T-1).N`);
//   the live release is T on the Sunday and T-1 on the other days, and a tag is lawful
//     when it names the live release (its tag or a patch) or an older one;
//   no new-form name before y1-w31 is lawful: the release live before it keeps its old
//     name, so a patch of it is `release/2026-w54.N`, never `release/y1-w30`.
//
// THE OPENING HOUR (POS-1903; Darko, 2026-12-05: "have train wN open Saturdays at 6 UTC too so
// there's no gap"). The next train opens when the last one closes: Saturday 06:00 UTC, 15 days
// before its own launch Sunday. `train/y1-w32` launches on Sunday 17 January 2027 and opens on
// Saturday 2 January at 06:00 UTC. That hour is an instant, the same all year. Everything else
// here is still judged on the New York date, but for a launch's own tag (next): which train is
// behind, and what a hotfix, a patch or a train merged mid-week is called.
// A bare `--on <date>` is that day from its first minute, so on an opening Saturday it is before
// the hour; name the minute to judge the hour.
//
// THE LAUNCH'S OWN TAG (POS-1919). The launch is on Sunday from 00:00 UTC (SHIPPING.md § 2.1),
// which is still Saturday evening in New York. From that hour the train that launches that day,
// and a tag of its week, are judged as on the Sunday: `train/y1-w31` merged at 00:00 UTC on
// 10 January 2027 is tagged `release/y1-w31`. Before the hour it has no tag of its own, as ever.
// No other name moves. A HOTFIX TAGGED BY HAND IS THE PERSON'S PICK: until the launch's own tag is
// cut, even after 00:00 UTC, it is the week before's next number (`release/2026-w54.N`); once that
// tag is cut, the launch's (`release/y1-w31.N`). The launch decides it, not the hour, and this
// clock can't see the launch, so in those hours it takes both names and won't catch the wrong one.
// (The workflow asks for the launch's `.N` too, when the launching train merges twice.) See `tagDay`.

import { parseWeekName, townWeekOf, townWeekNumber, townWeekFromNumber, TOWN_EPOCH } from "./week-names.mjs";

/** The first train named by the town's age (POS-1574, Darko 2026-12-22). No new-form name before it ever named a ship. */
export const FIRST_TOWN_TRAIN = Object.freeze({ year: 1, week: 31 });

const FLEXED = Object.freeze({
  // founder, 2026-09-03, on the early w37 merge + tag: "37 is fine for now."
  "2026-w37": "founder 2026-09-03: '37 is fine for now' — the early w37 merge/tag stands; not a precedent",
});

export function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;            // Mon=1 … Sun=7
  t.setUTCDate(t.getUTCDate() + 4 - day);    // nearest Thursday
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return { year: t.getUTCFullYear(), week: Math.ceil(((t - y0) / 86400000 + 1) / 7) };
}

/** The release week a local date sits in: Sunday-start; numbered by the ISO week of its Monday. */
export function releaseWeek(localDate) {
  const d = new Date(Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth(), localDate.getUTCDate()));
  const dow = d.getUTCDay();                 // Sun=0
  const monday = new Date(d); monday.setUTCDate(d.getUTCDate() + (dow === 0 ? 1 : 1 - dow));
  return isoWeek(monday);
}

/** How many ISO weeks a year has, 52 or 53: 28 December always sits in its year's last ISO week. */
export function isoWeeksInYear(year) {
  return isoWeek(new Date(Date.UTC(year, 11, 28))).week;
}

/**
 * THE YEAR'S LAST TRAIN SHIPS IN THE NEXT YEAR'S FIRST WEEK (POS-1786).
 *
 * During release week (Y+1)-w1, a name in year Y whose week is one past Y's last ISO week
 * (`train/2026-w54` in the week of Sunday 2027-01-03) names the current release week, counted
 * in Y's numbering. Returns that week as { year: Y, week }, or null for any other name or week.
 *
 * Only that one number, and only that one week. A name past it (`train/2026-w55`) or in the new
 * year (`train/2027-*`) gets the rule as it stood: what the train after w54 is called is Darko's
 * to name (POS-1574), not this clock's to guess.
 */
export function carriedWeek(year, week, cur) {
  if (cur.week === 1 && year === cur.year - 1 && week === isoWeeksInYear(year) + 1) return { year, week };
  return null;
}

const townLabel = (n) => { const { year, week } = townWeekFromNumber(n); return `y${year}-w${week}`; };
const FIRST_TOWN_N = townWeekNumber(FIRST_TOWN_TRAIN.year, FIRST_TOWN_TRAIN.week);

const DAY = 86_400_000;
/** The launch Sunday of town week n, the day that ends it (00:00 UTC of that date). */
const launchSunday = (n) => new Date(TOWN_EPOCH + (n * 7 - 1) * DAY);
/** The instant the train of town week n opens: Saturday 06:00 UTC, 15 days before its launch Sunday (THE OPENING HOUR above). */
export const townTrainOpens = (n) => new Date(launchSunday(n).getTime() - 15 * DAY + 6 * 3_600_000);
const ymd = (d) => d.toISOString().slice(0, 10);

/**
 * The town's clock for a new-form name (see THE TOWN'S AGE above). `p` is parseWeekName's answer, `on` the
 * calendar day, and `now` the instant, which only a train's opening hour reads.
 */
export function judgeTown(p, name, on, now = on) {
  const t = townWeekOf(on);
  if (!t) return { ok: false, defect: `${name}: the date is before the town's week 1 (Monday 2026-06-08)`, hint: "judge it on a date in the town's life", current: "town week (none yet)" };
  const T = t.n, n = townWeekNumber(p.year, p.week);
  const isLaunchDay = on.getUTCDay() === 0;
  const live = isLaunchDay ? T : T - 1; // the town week whose launch Sunday put the live release out
  const refuse = (why, fix) => ({ ok: false, defect: `${name}: ${why}`, hint: fix, current: `town week y${t.year}-w${t.week}` });
  if (n < FIRST_TOWN_N) return refuse(`names town week ${townLabel(n)}, before y1-w31, the first train named by the town's age (POS-1574)`,
    "a release before y1-w31 keeps its old name: a patch of it is release/<year>-w<week>.N in the ISO form");
  if (p.kind === "train") {
    if (n === T && isLaunchDay) return { ok: true, note: `${name} launches today (the end of town week ${townLabel(T)})` };
    if (n === T) return { ok: true, note: `${name} launches this Sunday, the end of town week ${townLabel(T)}` };
    if (n > T) {
      const open = now >= townTrainOpens(T + 2) ? T + 2 : T + 1; // the newest train that has opened
      const launches = `launches Sunday ${ymd(launchSunday(n))}`;
      if (n === open) return { ok: true, note: `${name} is the open train (${launches})` };
      if (n < open) return { ok: true, note: `${name} closed to new Projects when train/${townLabel(open)} opened; its fixes still ride it (${launches})` };
      return refuse(`is ${n - open} week(s) AHEAD of the open train (today is in town week ${townLabel(T)}; the open train is ${townLabel(open)})`,
        `put this work on train/${townLabel(open)}. ${name} opens on Saturday ${ymd(townTrainOpens(n))} at 06:00 UTC, when the train before it closes (SHIPPING.md § 2.9)`);
    }
    if (n === T - 1 && !isLaunchDay) return { ok: true, note: `${name} launched last Sunday — patch work rides release/${townLabel(n)}.N` };
    return refuse(`is ${T - n} week(s) behind (today is in town week ${townLabel(T)})`, "an old train does not reopen — cut a patch tag of the live release, or start the open train");
  }
  // release/* tags
  if (n === live) return { ok: true, note: `${name} is a ${p.k != null ? "patch" : "release"} tag of the live release (launched on the Sunday ending town week ${townLabel(live)})` };
  if (n > live) return refuse(`names town week ${townLabel(n)}, whose launch Sunday has not come (the live release is ${townLabel(live)})`,
    `a ship cut mid-week is a patch of the LIVE release — release/${townLabel(live)}.N; the ${townLabel(n)} tag is cut on its launch Sunday`);
  return { ok: true, note: `${name}: an older release tag (re-deploy lane)` };
}

/**
 * The day a train's or a tag's name is judged on when the question is a tag: New York's date (`on`), except that
 * the week launching on this UTC Sunday is judged on that Sunday from 00:00 UTC (THE LAUNCH'S OWN TAG above).
 */
function tagDay(p, on, now) {
  const day = dayIn(now, "UTC");
  if (day.getUTCDay() !== 0) return on;
  if (p.form === "town") return launchSunday(townWeekNumber(p.year, p.week)).getTime() === day.getTime() ? day : on;
  const cur = releaseWeek(day), at = carriedWeek(p.year, p.week, cur) ?? cur;
  return p.year === at.year && p.week === at.week ? day : on;
}

/** `on` is the calendar day and `now` the instant. Given neither, both are the clock's; given a day alone, `now` is its first minute (UTC). */
export function judge(ref, { on, now = on ?? new Date(), flexed = FLEXED } = {}) {
  on ??= dayIn(now);
  const name = String(ref).replace(/^refs\/(heads|tags)\//, "");
  const p = parseWeekName(name, { letter: true });
  if (!p) return { ok: true, note: `${name}: not a train/* or release/* name — nothing to judge` };
  if (p.kind === "release") on = tagDay(p, on, now);
  if (p.form === "town") return judgeTown(p, name, on, now); // a dev letter is read past, as the ISO form below always has
  const { kind } = p;
  const year = String(p.year), patch = p.k == null ? undefined : String(p.k);
  const week = p.week;
  const cur = releaseWeek(on);
  const isReleaseDay = on.getUTCDay() === 0;
  const key = `${year}-w${week}`;
  const flex = flexed[key] ? `FLEXED (${flexed[key]})` : null;
  const refuse = (why, fix) => ({ ok: false, defect: `${name}: ${why}`, hint: fix, current: `${cur.year}-w${cur.week}`, flexed: flex });
  const carried = carriedWeek(Number(year), week, cur);
  const at = carried ?? cur; // the current release week, in the name's own year's numbering
  if (!carried && Number(year) !== cur.year && !(week === 1 || cur.week >= 52)) return flex ? { ok: true, warn: flex } : refuse(`names year ${year}; today is in ${cur.year}-w${cur.week}`, "name the train for the release week it ships in");
  if (kind === "train") {
    const open = at.week + 1;
    if (week === open) return { ok: true, note: `${name} is the open train (ships Sunday, release week ${open})` };
    if (week === at.week && isReleaseDay) return { ok: true, note: `${name} ships today` };
    if (week === at.week) return { ok: true, note: `${name} is this week's train, shipped or shipping — patch work rides release/${year}-w${week}.N` };
    if (flex) return { ok: true, warn: `${name}: ${flex}` };
    if (week > open) return refuse(`is ${week - open} week(s) AHEAD of the open train (today is release week ${at.week}; the open train is w${open})`,
      `put this work on train/${year}-w${open} — "train/2026-w(NN+1) opens the same day" as w(NN) ships (SHIPPING.md § 2). A new train is named by the town's age, train/yN-wNN, and opens on a Saturday at 06:00 UTC, when the one before it closes (§ 2.9)`);
    return refuse(`is ${at.week - week} week(s) behind (release week ${at.week})`, "an old train does not reopen — cut a patch tag of the current week, or start the open train");
  }
  // release/* tags
  if (week === at.week) return { ok: true, note: `${name} is a ${patch ? "patch" : "release"} tag of the current release week` };
  if (week === at.week + 1 && isReleaseDay) return { ok: true, note: `${name}: release day — the train ships` };
  if (flex) return { ok: true, warn: `${name}: ${flex}` };
  if (week > at.week) return refuse(`names release week ${week} on a day in release week ${at.week}`,
    `a ship cut mid-week is a patch of the CURRENT week — release/${year}-w${at.week}.N; the w${week} tag is cut on its release day (Sunday)`);
  return { ok: true, note: `${name}: an older release tag (re-deploy lane)` };
}

/** The calendar day an instant falls on in a timezone, as that date at 00:00 UTC. */
export function dayIn(at, tz = "America/New_York") {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
}

export function todayLocal(tz = "America/New_York") {
  return dayIn(new Date(), tz);
}

/** `--on`'s value as { on, now }: a date, a UTC minute, or neither (null, never a guess). */
function readOn(s) {
  const m = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(?::\d{2})?Z)?$/.exec(s ?? "");
  const now = m && new Date(m[2] ? s : `${m[1]}T00:00:00Z`);
  if (!now || Number.isNaN(now.getTime())) return null;
  return { on: m[2] ? dayIn(now) : now, now };
}

/**
 * THE TAG IS NAMED FOR THE WEEK IT SHIPS IN, NOT FOR THE TRAIN IT CAME FROM.
 *
 * The release workflows used to name the tag from the merge subject's train
 * (`train/2026-w38` → `release/2026-w38`) and then ask `judge` — which refused
 * it on every mid-week ship, because the OPEN train is always named for NEXT
 * week (the 2026-09-08 class: the w37 continuation ship merged from
 * `train/2026-w38` on a Tuesday of release week 37; the workflow failed, and the
 * tags w37.5 and w37.6 were cut by hand). The subject names where the work came
 * FROM; the clock names what the ship IS. So the workflow asks this for the
 * base, and `judge` stays as the confirmation on the tag it then cuts.
 *
 *   train w(cur)   → release/w(cur)      (this week's train: its ship, or a patch of it)
 *   train w(cur+1) → release/w(cur)      (the open train merged mid-week: a patch of the CURRENT week;
 *                                         on Sunday cur has already rolled, so it is release/w(cur) too, and for the
 *                                         train launching that day it rolls at 00:00 UTC: THE LAUNCH'S OWN TAG above)
 *   anything else  → no lawful tag (ok: false) — an old train does not reopen; two weeks ahead is the 09-03 class
 *
 * Returns { ok, base?, note?, defect?, hint? }. The `.N` suffix is the workflow's (it counts existing tags).
 *
 * A new-form train (`train/y1-w31`) is named for the town week of the Sunday it launches, with no
 * +1 (POS-1574), so on that Sunday its tag is its own name: train/y1-w31 → release/y1-w31 on
 * Sunday 2027-01-10. See tagBaseForTown.
 */
export function tagBaseFor(trainRef, { on, now = on ?? new Date() } = {}) {
  on ??= dayIn(now);
  const name = String(trainRef).replace(/^refs\/heads\//, "");
  const p = /^refs\/tags\//.test(name) ? null : parseWeekName(name);
  if (!p || p.kind !== "train" || p.k != null) return { ok: false, defect: `${name}: not a train/YYYY-wNN or train/yN-wNN name — no tag base to derive` };
  on = tagDay(p, on, now);
  if (p.form === "town") return tagBaseForTown(p, name, on);
  const year = String(p.year);
  const week = p.week;
  const cur = releaseWeek(on);
  const carried = carriedWeek(Number(year), week, cur);
  const at = carried ?? cur; // the current release week, in the name's own year's numbering
  if (!carried && Number(year) !== cur.year && !(week === 1 || cur.week >= 52)) return { ok: false, defect: `${name}: names year ${year}; today is in ${cur.year}-w${cur.week}` };
  if (week === at.week) return { ok: true, base: `release/${year}-w${at.week}`, note: `${name} is this week's train — its tag is release/${year}-w${at.week}[.N]` };
  if (week === at.week + 1) return { ok: true, base: `release/${year}-w${at.week}`, note: `${name} is the open train shipped mid-week — a patch of the CURRENT week, release/${year}-w${at.week}.N (its own tag is cut on its Sunday)` };
  if (week > at.week + 1) return { ok: false, defect: `${name}: is ${week - at.week - 1} week(s) AHEAD of the open train (today is release week ${at.week}; the open train is w${at.week + 1})`, hint: `put this work on train/${year}-w${at.week + 1}` };
  return { ok: false, defect: `${name}: is ${at.week - week} week(s) behind (release week ${at.week})`, hint: "an old train does not reopen — cut a patch tag of the current week from the open train" };
}

/**
 * The tag base for a new-form train, on the town's clock. The live release is the town week whose
 * launch Sunday came last: T on a Sunday, T-1 on the other days.
 *
 *   train w(live)     → release/w(live)    (its launch, a late launch in the week after, or a patch of it)
 *   train w(live+1)   → release/w(live)    (the next train merged before its Sunday: a patch of the LIVE release)
 *   anything else     → no lawful tag
 *
 * And no new-form base before y1-w31: in the week before it launches the live release is
 * release/2026-w54, whose patches keep that name, so the base is refused and cut by hand.
 */
export function tagBaseForTown(p, name, on = todayLocal()) {
  const t = townWeekOf(on);
  if (!t) return { ok: false, defect: `${name}: the date is before the town's week 1 (Monday 2026-06-08)` };
  const live = on.getUTCDay() === 0 ? t.n : t.n - 1;
  const n = townWeekNumber(p.year, p.week);
  if (n > live + 1) return { ok: false, defect: `${name}: is ${n - live - 1} week(s) AHEAD of the next launch (the live release is ${townLabel(live)}; the next to launch is ${townLabel(live + 1)})`, hint: `a train ships on the Sunday ending its own town week: ${name} ships on the Sunday ending week ${townLabel(n)}` };
  if (n < live) return { ok: false, defect: `${name}: is ${live - n} week(s) behind the live release (${townLabel(live)})`, hint: "an old train does not reopen — cut a patch tag of the live release from the train that carries it" };
  if (live < FIRST_TOWN_N) return { ok: false, defect: `${name}: shipped on a day the live release is town week ${townLabel(live)}, before y1-w31, so its tag keeps the old form`, hint: "a patch of the live release keeps its old name (release/2026-w54.N): cut it by hand" };
  const base = `release/${townLabel(live)}`;
  if (n === live) return { ok: true, base, note: `${name} launched on the Sunday ending town week ${townLabel(live)} — its tag is ${base}[.N]` };
  return { ok: true, base, note: `${name} merged before its launch Sunday — a patch of the LIVE release, ${base}.N (its own tag is cut on its Sunday)` };
}

function selfTest() {
  const on = (s) => readOn(s).on;
  const cases = [
    ["train/2026-w37", "2026-09-03", true],     // the open train on a Thursday of week 36
    ["train/2026-w38", "2026-09-03", false],    // the 09-03 mistake — two weeks ahead
    ["train/2026-w38", "2026-09-06", true],     // release day: w37 ships, w38 opens
    ["train/2026-w37", "2026-09-06", true],     // release day: w37 ships today
    ["release/2026-w36.15", "2026-09-03", true],
    ["release/2026-w38", "2026-09-03", false],  // a tag two weeks ahead
    ["release/2026-w37", "2026-09-06", true],   // release day
    ["release/2026-w37", "2026-09-03", true],   // flexed by the founder's word (WARN)
    ["wright/some-feature", "2026-09-03", true],
    // POS-1786, the year's end: 2026 has 53 ISO weeks, so its last train is w54, shipping Sunday 2027-01-03
    ["train/2026-w53", "2026-12-27", true],     // w53's Sunday: w53 ships
    ["train/2026-w54", "2026-12-27", true],     // ... and w54 is the open train
    ["train/2026-w54", "2027-01-02", true],     // the Saturday before: w54 still the open train
    ["release/2026-w54", "2027-01-02", false],  // ... and its tag not yet
    ["train/2026-w54", "2027-01-03", true],     // its Sunday, release week 2027-w1: w54 ships across the year
    ["release/2026-w54", "2027-01-03", true],   // ... under its own year's tag
    ["train/2026-w54", "2027-01-09", true],     // the Saturday after: still w54's week
    ["release/2026-w54.2", "2027-01-09", true], // ... and its patch tags too
    ["train/2026-w54", "2027-01-10", false],    // a week on: an old train does not reopen
    ["train/2026-w55", "2026-12-27", false],    // not invented: two weeks ahead, as before
    ["train/2026-w55", "2027-01-03", false],    // not invented: the next train's name is POS-1574's, refused as before
    // POS-1574, the town's age: train/y1-w31 launches Sunday 2027-01-10 (the end of town week 31)
    ["train/y1-w31", "2026-12-25", false],      // Friday, town week 29: not open yet
    ["train/y1-w31", "2026-12-26", false],      // the Saturday it opens, before the hour (a bare date is its first minute)
    ["train/y1-w31", "2026-12-26T06:00Z", true], // ... and at the hour
    ["train/y1-w31", "2026-12-27", true],       // the Sunday it really opened, refused until POS-1903
    ["train/y1-w31", "2026-12-28", true],       // Monday, town week 30: the open train
    ["train/y1-w31", "2027-01-03", true],       // w54's launch Sunday (the end of town week 30): the next train
    ["train/y1-w31", "2027-01-10", true],       // its launch Sunday
    ["train/y1-w31", "2027-01-16", true],       // the Saturday after: launched last Sunday, patch work rides release/y1-w31.N
    ["train/y1-w31", "2027-01-17", false],      // a week on: an old train does not reopen
    // POS-1903, the opening hour: train/y1-w32 opens Saturday 2027-01-02 at 06:00 UTC, across the turn of the year
    ["train/y1-w32", "2026-12-31", false],
    ["train/y1-w32", "2027-01-02T05:59Z", false], // the minute before
    ["train/y1-w32", "2027-01-02T06:00Z", true],  // the hour: y1-w31 closes and w32 opens
    ["train/y1-w31", "2027-01-02T06:00Z", true],  // ... y1-w31 still takes its fixes
    ["train/y1-w33", "2027-01-02T06:00Z", false], // ... and the one after w32 is still ahead
    ["train/y1-w32", "2027-01-03", true],       // the Sunday after
    ["train/y1-w33", "2027-01-03", false],      // two weeks ahead
    ["train/y2-w8", "2027-07-17T05:59Z", false], // summer time in New York: the hour is still 06:00 UTC
    ["train/y2-w8", "2027-07-17T06:00Z", true],
    ["release/y1-w31", "2027-01-09T06:00Z", false], // an opening hour moves no tag
    ["release/y1-w31", "2027-01-09", false],    // the Saturday before its launch
    ["release/y1-w31", "2027-01-10", true],     // its launch Sunday
    ["release/y1-w31.2", "2027-01-16", true],   // a patch, that week
    // POS-1919, the launch's own tag: from 00:00 UTC on its launch Sunday, 7 PM on Saturday in New York
    ["release/y1-w31", "2027-01-09T23:59Z", false],
    ["release/y1-w31", "2027-01-10T00:00Z", true],
    ["release/2026-w54.3", "2027-01-10T00:00Z", true], // ... and a hotfix of the week before still has its name
    ["release/y1-w32", "2027-01-10T04:59Z", false], // ... and no week whose launch hasn't come
    ["release/2026-w38", "2026-09-12T23:59Z", false], // the old names, in summer: 8 PM in New York
    ["release/2026-w38", "2026-09-13T00:00Z", true],
    ["release/y1-w32", "2027-01-16", false],    // a week whose launch Sunday has not come
    ["release/y1-w31", "2027-02-01", true],     // an older tag: the re-deploy lane
    ["release/y1-w30", "2027-01-05", false],    // never a name: the release live before y1-w31 is release/2026-w54
    ["train/y1-w52", "2027-06-06", true],       // the year's last town week launches
    ["train/y2-w1", "2027-06-01", true],        // ... and the train after it is year 2, week 1
    ["release/y2-w1", "2027-06-13", true],      // ... which launches on the Sunday ending town week 53 = y2-w1
  ];
  let bad = 0;
  for (const [ref, day, want] of cases) {
    const r = judge(ref, readOn(day));
    const got = r.ok;
    console.log(`${got === want ? "ok " : "RED"} ${ref} on ${day} → ${got ? "lawful" : "refused"}${r.warn ? " (" + r.warn + ")" : ""}${r.defect ? " — " + r.defect : ""}`);
    if (got !== want) bad++;
  }
  // --tag-for: the tag is named for the week it ships in, never for the train
  const tagCases = [
    ["train/2026-w38", "2026-09-08", "release/2026-w37"],  // the 09-08 class: the open train shipped on a Tuesday of week 37
    ["train/2026-w37", "2026-09-08", "release/2026-w37"],  // this week's train, patched mid-week
    ["train/2026-w38", "2026-09-13", "release/2026-w38"],  // its own Sunday: cur has rolled to 38
    ["train/2026-w39", "2026-09-08", null],                 // two weeks ahead — no lawful tag
    ["train/2026-w36", "2026-09-08", null],                 // an old train does not reopen
    ["release/2026-w37", "2026-09-08", null],               // not a train name
    // POS-1786, the year's end
    ["train/2026-w53", "2026-12-27", "release/2026-w53"],  // w53 ships on its Sunday
    ["train/2026-w54", "2026-12-29", "release/2026-w53"],  // the open w54 merged mid-week: a patch of w53
    ["train/2026-w54", "2027-01-02", "release/2026-w53"],  // ... through the Saturday
    ["train/2026-w54", "2027-01-03", "release/2026-w54"],  // its Sunday, release week 2027-w1: its own tag
    ["train/2026-w54", "2027-01-09", "release/2026-w54"],  // patched all that week (the workflow adds .N)
    ["train/2026-w54", "2027-01-10", null],                 // a week on: an old train does not reopen
    ["train/2026-w55", "2027-01-03", null],                 // not invented (POS-1574 names the next train)
    // POS-1574, the town's age: a new-form train is named for the town week of the Sunday it launches, no +1
    ["train/y1-w31", "2027-01-10", "release/y1-w31"],      // its launch Sunday, the end of town week 31
    ["train/y1-w31", "2027-01-12", "release/y1-w31"],      // launched late, or patched, that week (the workflow adds .N)
    ["train/y1-w32", "2027-01-12", "release/y1-w31"],      // the next train merged before its Sunday: a patch of the live release
    ["train/y1-w31", "2027-01-03", null],                   // w54's Sunday: the live release is release/2026-w54, an old name
    ["train/y1-w31", "2027-01-05", null],                   // ... all that week
    ["train/y1-w33", "2027-01-12", null],                   // two weeks ahead of the next launch
    ["train/y1-w31", "2027-01-17", null],                   // a week on: an old train does not reopen
    // POS-1919, the launch's own tag, from 00:00 UTC on its launch Sunday
    ["train/2026-w54", "2027-01-02T23:59Z", "release/2026-w53"],
    ["train/2026-w54", "2027-01-03T00:00Z", "release/2026-w54"],
    ["train/y1-w31", "2027-01-09T23:59Z", null],
    ["train/y1-w31", "2027-01-10T00:00Z", "release/y1-w31"],
    ["train/y1-w31", "2027-01-17T04:59Z", "release/y1-w31"], // ... while last week's train keeps its patches
    ["train/y1-w33", "2027-01-17T04:59Z", null],               // ... and the next one is still two ahead
    ["train/y2-w1", "2027-06-13", "release/y2-w1"],        // across the town's year
    ["train/y2-w1", "2027-06-08", "release/y1-w52"],       // ... and before it, a patch of y1-w52
  ];
  for (const [ref, day, want] of tagCases) {
    const r = tagBaseFor(ref, readOn(day));
    const got = r.ok ? r.base : null;
    console.log(`${got === want ? "ok " : "RED"} --tag-for ${ref} on ${day} → ${got ?? "refused"}${r.defect ? " — " + r.defect : ""}`);
    if (got !== want) bad++;
  }
  // and every base --tag-for hands out must pass judge on the same day — the two halves agree
  for (const [ref, day, want] of tagCases) {
    if (!want) continue;
    const j = judge(want, readOn(day));
    console.log(`${j.ok ? "ok " : "RED"} judge(${want}) on ${day} → ${j.ok ? "lawful" : "refused"}`);
    if (!j.ok) bad++;
  }
  // and with the flex table emptied, the flexed case must refuse — the check can fail
  const r = judge("release/2026-w37", { on: on("2026-09-03"), flexed: {} });
  console.log(`${r.ok ? "RED" : "ok "} release/2026-w37 on 2026-09-03 with no flex → ${r.ok ? "lawful (the check cannot fail)" : "refused"}`);
  if (r.ok) bad++;
  const rw = releaseWeek(on("2026-09-06")); const rw2 = releaseWeek(on("2026-09-05"));
  console.log(`${rw.week === 37 && rw2.week === 36 ? "ok " : "RED"} release week arithmetic: Sat 09-05 → w${rw2.week}, Sun 09-06 → w${rw.week}`);
  if (!(rw.week === 37 && rw2.week === 36)) bad++;
  const ry = releaseWeek(on("2027-01-03")); const ry2 = releaseWeek(on("2027-01-02"));
  const ryOk = ry.year === 2027 && ry.week === 1 && ry2.year === 2026 && ry2.week === 53;
  console.log(`${ryOk ? "ok " : "RED"} release week arithmetic across the year: Sat 2027-01-02 → ${ry2.year}-w${ry2.week}, Sun 2027-01-03 → ${ry.year}-w${ry.week}`);
  if (!ryOk) bad++;
  // POS-1574: the town's weeks end on their launch Sundays (Darko's 13 December definition)
  for (const [d, want] of [["2026-06-08", "y1-w1"], ["2026-12-20", "y1-w28"], ["2026-12-21", "y1-w29"], ["2026-12-27", "y1-w29"], ["2027-01-03", "y1-w30"], ["2027-01-10", "y1-w31"]]) {
    const tw = townWeekOf(on(d));
    const got = tw ? `y${tw.year}-w${tw.week}` : null;
    console.log(`${got === want ? "ok " : "RED"} town week arithmetic: ${d} → ${got}`);
    if (got !== want) bad++;
  }
  // POS-1786, the rule and not the one year: one year of 52 ISO weeks and one of 53. The train one past the
  // year's last week is the open train through that week, ships on the Sunday before the next year's ISO week 1,
  // tags in its own year's numbering through that week, and no further; the number after it is never carried.
  const day = (d) => d.toISOString().slice(0, 10);
  for (const [year, weeks] of [[2028, 52], [2032, 53]]) {
    const last = isoWeeksInYear(year);
    const jan4 = new Date(Date.UTC(year + 1, 0, 4));                          // always in ISO week 1
    const monday = new Date(jan4); monday.setUTCDate(4 - ((jan4.getUTCDay() || 7) - 1));
    const at = (n) => { const d = new Date(monday); d.setUTCDate(monday.getUTCDate() + n); return d; };
    const sun = at(-1), sat = at(5), satBefore = at(-2), sunAfter = at(6);
    const train = `train/${year}-w${last + 1}`, tag = `release/${year}-w${last + 1}`;
    const checks = [
      [`${year} has ${weeks} ISO weeks`, last === weeks],
      [`${day(sun)} begins release week ${year + 1}-w1`, (({ year: y, week: w }) => y === year + 1 && w === 1)(releaseWeek(sun))],
      [`--tag-for ${train} on ${day(satBefore)} → release/${year}-w${last} (the open train, a patch)`, tagBaseFor(train, { on: satBefore }).base === `release/${year}-w${last}`],
      [`--tag-for ${train} on ${day(sun)} → ${tag}`, tagBaseFor(train, { on: sun }).base === tag],
      [`--tag-for ${train} on ${day(sat)} → ${tag}`, tagBaseFor(train, { on: sat }).base === tag],
      [`judge ${tag}.1 on ${day(sat)} → lawful`, judge(`${tag}.1`, { on: sat }).ok === true],
      [`--tag-for ${train} on ${day(sunAfter)} → refused`, tagBaseFor(train, { on: sunAfter }).ok === false],
      [`--tag-for train/${year}-w${last + 2} on ${day(sun)} → refused`, tagBaseFor(`train/${year}-w${last + 2}`, { on: sun }).ok === false],
    ];
    for (const [what, pass] of checks) { console.log(`${pass ? "ok " : "RED"} year's end ${year}: ${what}`); if (!pass) bad++; }
  }
  process.exit(bad ? 1 : 0);
}

if (import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, "/")}`).href || process.argv[1]?.endsWith("train-week-check.mjs")) {
  const args = process.argv.slice(2);
  const onIdx = args.indexOf("--on");
  const now = new Date();
  const clock = onIdx < 0 ? { on: dayIn(now), now } : readOn(args[onIdx + 1]);
  if (!clock) { console.error(`usage: node tools/train-week-check.mjs <ref> --on YYYY-MM-DD | --on YYYY-MM-DDTHH:MMZ (UTC); it can't read ${args[onIdx + 1] ?? "an empty --on"}`); process.exit(2); }
  const { on } = clock;
  if (args.includes("--self-test")) selfTest();
  else if (args.includes("--tag-for")) {
    const ref = args[args.indexOf("--tag-for") + 1];
    if (!ref || ref.startsWith("--")) { console.error("usage: node tools/train-week-check.mjs --tag-for train/YYYY-wNN|train/yN-wNN [--on YYYY-MM-DD]"); process.exit(2); }
    const r = tagBaseFor(ref, clock);
    if (r.ok) { console.error(`OK · ${r.note}`); console.log(r.base); process.exit(0); }
    const cur = releaseWeek(on), tw = townWeekOf(on);
    console.error(`REFUSED · ${r.defect}${r.hint ? "\n  " + r.hint : ""}\n  (today is release week ${cur.year}-w${cur.week}${tw ? `, town week y${tw.year}-w${tw.week}` : ""}; a train is a week's ship — postmark-telemetry docs/SHIPPING.md § 2)`);
    process.exit(1);
  }
  else {
    const ref = args.find((a) => !a.startsWith("--"));
    if (!ref) { console.error("usage: node tools/train-week-check.mjs <ref> [--on YYYY-MM-DD] | --self-test"); process.exit(2); }
    const r = judge(ref, clock);
    if (r.ok) { if (r.warn) console.log(`WARN · ${r.warn}`); else console.log(`OK · ${r.note}`); process.exit(0); }
    console.error(`REFUSED · ${r.defect}\n  ${r.hint}\n  (today is ${String(r.current).startsWith("town week") ? r.current : `release week ${r.current}`}; a train is a week's ship — postmark-telemetry docs/SHIPPING.md § 2)`);
    process.exit(1);
  }
}
