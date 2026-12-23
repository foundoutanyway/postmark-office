// week-names.mjs — THE TWO FORMS OF A TRAIN'S OR A RELEASE'S NAME, READ AS ONE (POS-1574).
//
// The ruling (Darko, 2026-12-22, POS-1574's Rulings): "Switch now, as ruled: `train/y1-w31`, with
// every tool reading both forms." Under his 13 December definition, the town's week 1 is Monday
// 8 June to Sunday 14 June 2026, a week ends on its launch Sunday, and after 52 weeks the count
// rolls to year 2, week 1. The train that opens on 27 December 2026 is `train/y1-w31`; trains in
// flight and every past tag keep their old names.
//
//   old form (the ISO clock):   train/2026-w54   release/2026-w52   release/2026-w52.3
//   new form (the town's age):  train/y1-w31     release/y1-w31     release/y1-w31.2
//
// The two are told apart by the pattern alone: a four-digit year is old, `y` and one or two
// digits is new. EVERY OLD NAME SORTS BEFORE EVERY NEW ONE, and within a form the year, the week
// and the `.k` re-cut compare as numbers, never as text (`y1-w31` sorts before `2026-w54` as text,
// and `w9` after `w10`).
//
// The dev office's trains may carry one letter after the week (`train/2026-w35b`); a reader that
// took that letter before this module still takes it, by asking `{ letter: true }`, and no other
// reader does. postmark-office and postmark-site each carry this file, byte for byte the same, with
// the same table test (test/week-names.test.mjs); neither repo imports the other.

/** The old form, exactly as POS-1574's spec gives it. */
export const OLD_FORM = /^(train|release)\/(\d{4})-w(\d{1,2})(?:\.(\d+))?$/;
/** The new form, exactly as POS-1574's spec gives it. */
export const NEW_FORM = /^(train|release)\/y(\d{1,2})-w(\d{1,2})(?:\.(\d+))?$/;

/** The town's week 1 begins on Monday 8 June 2026 (the week holding the town's first letter). */
export const TOWN_EPOCH = Date.UTC(2026, 5, 8);
/** A town year is 52 weeks; week 53 does not exist in the new form. */
export const TOWN_YEAR_WEEKS = 52;

const DAY = 86_400_000;

/**
 * A train or release name, either form, or null when it is neither.
 *
 *   { kind: "train"|"release", form: "iso"|"town", year, week, k, suffix }
 *
 * `k` is the `.k` re-cut (null when absent); `suffix` is the dev letter ("" when absent, and always
 * "" unless `{ letter: true }` is asked). A leading `refs/heads/` or `refs/tags/` is read past. A
 * new-form name with year 0, or a week outside 1..52, is not a name.
 */
export function parseWeekName(ref, { letter = false } = {}) {
  let name = String(ref ?? "").replace(/^refs\/(heads|tags)\//, "");
  let suffix = "";
  if (letter) {
    const l = /^(.*-w\d{1,2})([a-z])((?:\.\d+)?)$/.exec(name);
    if (l) { name = l[1] + l[3]; suffix = l[2]; }
  }
  const old = OLD_FORM.exec(name);
  if (old) {
    return { kind: old[1], form: "iso", year: Number(old[2]), week: Number(old[3]), k: old[4] == null ? null : Number(old[4]), suffix };
  }
  const neu = NEW_FORM.exec(name);
  if (neu) {
    const year = Number(neu[2]), week = Number(neu[3]);
    if (year < 1 || week < 1 || week > TOWN_YEAR_WEEKS) return null;
    return { kind: neu[1], form: "town", year, week, k: neu[4] == null ? null : Number(neu[4]), suffix };
  }
  return null;
}

/** A parsed name, or one read here; throws on a name in neither form (a name that can't be read is never ordered silently). */
function asParsed(x, opts) {
  if (x && typeof x === "object") return x;
  const p = parseWeekName(x, opts);
  if (!p) throw new TypeError(`not a train or release name in either form: ${x}`);
  return p;
}

/**
 * Sort order for two names (strings or parsed names), for Array.prototype.sort: every old-form
 * name before every new-form one; then year, week, the dev letter (none first), the `.k` re-cut
 * (none first), all as numbers; then `release` after `train`, only so the order is total.
 */
export function compareWeekNames(a, b, opts = { letter: true }) {
  const x = asParsed(a, opts), y = asParsed(b, opts);
  const form = (p) => (p.form === "town" ? 1 : 0);
  return form(x) - form(y)
    || x.year - y.year
    || x.week - y.week
    || (x.suffix < y.suffix ? -1 : x.suffix > y.suffix ? 1 : 0)
    || (x.k ?? -1) - (y.k ?? -1)
    || (x.kind === y.kind ? 0 : x.kind === "train" ? -1 : 1);
}

/** The newest of a list of names by compareWeekNames; names in neither form are passed over. null when none is a name. */
export function newestWeekName(names, opts = { letter: true }) {
  let best = null;
  for (const n of names ?? []) {
    if (!parseWeekName(n, opts)) continue;
    if (best === null || compareWeekNames(n, best, opts) > 0) best = n;
  }
  return best;
}

/** The Monday of the Monday-to-Sunday week a date is in (a date is its UTC calendar day). */
export function mondayOf(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d;
}

/**
 * The town week a local date sits in: { year, week, n }, where n counts weeks from the first.
 *
 *   n = floor((mondayOf(date) − 2026-06-08) / 7 days) + 1,  year = floor((n−1)/52) + 1,  week = ((n−1) % 52) + 1
 *
 * A week runs Monday to Sunday and ends on its launch Sunday, so Sunday 20 December 2026 is y1 w28
 * and Monday 21 December is w29. The date is a calendar day (its UTC Y-M-D, as train-week-check's
 * todayLocal hands it, Eastern). null before the town's week 1.
 */
export function townWeekOf(date) {
  const n = Math.floor((mondayOf(date).getTime() - TOWN_EPOCH) / (7 * DAY)) + 1;
  if (!Number.isFinite(n) || n < 1) return null;
  return { year: Math.floor((n - 1) / TOWN_YEAR_WEEKS) + 1, week: ((n - 1) % TOWN_YEAR_WEEKS) + 1, n };
}

/** A new-form year and week as one count from the town's first week (y1-w1 = 1, y2-w1 = 53). */
export const townWeekNumber = (year, week) => (year - 1) * TOWN_YEAR_WEEKS + week;

/** The year and week of a count from the town's first week. */
export function townWeekFromNumber(n) {
  return { year: Math.floor((n - 1) / TOWN_YEAR_WEEKS) + 1, week: ((n - 1) % TOWN_YEAR_WEEKS) + 1, n };
}
