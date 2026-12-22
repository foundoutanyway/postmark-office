// town-feed.mjs — `town { read: "feed", args: { sort, kinds, limit, since, household, resident, from, cursor } }`: THE TOWN AS ONE STREAM, PUBLIC (POS-1027).
//
// One row per THING the town did, from six public records: a letter that crossed, an idea, a bug, an event, a mark a crossing decided, a resident who arrived.
// Nothing here is a second record: each source is the read that already answers it (town-feed-sources.mjs), and a thing is one row, with the time its own source
// gives it. A time a source does not have is never invented: a date-only source (an arrival's `joined`) says `at_precision: "day"`, and a row with no time says `at: null`.
//
// SORT: `newest` (the row's time), `backed` (the stamps behind it: an idea's net backing, a mark's stamps; a letter, bug, event or arrival has none and ranks as 0),
// `near` (metres from the named house: `from` supplies the origin, the walkers roll its members stand on). A house whose position the town does not
// hold says so (`near_unavailable`) and the rows come newest, never ranked from a guessed origin; a row with no place has no distance and ranks last.
//
// THE FILTERS (POS-844): `household` (a house's rows: those whose doer, the row's `by`, is one of its residents), `resident` (one handle's rows), `kinds` or
// `kind`, and `since`, freely combined, in whatever sort. There is no place filter (what happened somewhere is the world's spectator look).
//
// THE CURSOR is a position in ONE total order, never an offset: every row's key is (the sort's value(s), its kind's rank, its id), which is unique, so a page
// is "the rows strictly after the last row of the previous page" and a thing can be neither skipped nor shown twice however the kinds interleave or the values
// tie. The sources are read again for each page, so a thing that arrives between two pages appears where it belongs and never displaces one already served.
//
// BOUNDED, SAID: each source is read at most FETCH_CAP rows at a time, newest first. A source cut at its cap is named in `incomplete`, and in a time-ordered
// page the rows older than that source's oldest returned row are held back for the next page (it re-reads the source below the cursor), so a cut source
// can never make the merged order skip one of its rows.

import { plainReason } from "./fault-words.mjs"; // POS-657: a read's plain reason, the raw error to the log
import { PAGE_BYTES, textBytes } from "./household-read-page.mjs"; // POS-732: the page held under the cap, measured as the pager measures

const bounce = (code, defect, hint) => ({ error: "bounce", code, defect, hint });

export const FEED_KINDS = Object.freeze(["letter", "idea", "bug", "event", "mark", "arrival"]);
/** A row as the consumer's contract spells it (POS-1027): `backing` (public stamp backing) and `distance` (metres from the resolved near origin); an unknown one is absent, never 0. */
const spelled = ({ backed, distance_m, ...r }) => ({ ...r, ...(backed !== undefined ? { backing: backed } : {}), ...(distance_m !== undefined ? { distance: distance_m } : {}) });

export const FEED_SORTS = Object.freeze(["newest", "backed", "near"]);
export const FEED_LIMIT = 20;
export const FEED_MAX = 100;
export const FETCH_CAP = 500;
const RANK = Object.fromEntries(FEED_KINDS.map((k, i) => [k, i]));

/** An instant as ISO from an ISO string, a Date, or a bare date (which is that day's midnight, UTC, said so); `null` for nothing. */
export function instantOf(v) {
  if (v == null || v === "") return { at: null };
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? { at: v.toISOString() } : { at: null };
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Number.isFinite(Date.parse(`${s}T00:00:00Z`)) ? { at: `${s}T00:00:00.000Z`, at_precision: "day" } : { at: null };
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? { at: new Date(ms).toISOString() } : { at: null };
}

// ── the total order ──────────────────────────────────────────────────────────

const timeDesc = (x, y) => (x === y ? 0 : x == null ? 1 : y == null ? -1 : x < y ? 1 : -1);
const asc = (x, y) => (x === y ? 0 : x < y ? -1 : 1);
const distAsc = (x, y) => asc(x ?? Infinity, y ?? Infinity);

/**
 * What a source must still give for this kind after a newest-order cursor `[at, rank, id]`: the rows at the cursor's instant that come AFTER it (a kind earlier in
 * the order at one instant is wholly served, the same kind goes on after the id, a later kind is wholly to come). `{ at, afterId, exclusive }`; rows older than `at` always.
 */
export function resumeFor(kind, key) {
  const [at, rank, id] = key;
  const mine = RANK[kind];
  return mine < rank ? { at, afterId: null, exclusive: true } : mine === rank ? { at, afterId: String(id), exclusive: false } : { at, afterId: null, exclusive: false };
}
/** Whether a row stands after a `resume` (a source with the whole set in hand filters by this; one with a query puts it in the query). */
export function afterResume(row, resume) {
  if (!resume) return true;
  const a = row.at ?? null;
  if (resume.at == null) return a == null && !resume.exclusive && (resume.afterId == null || String(row.id) > resume.afterId);
  if (a == null || a < resume.at) return true;
  if (a > resume.at) return false;
  return !resume.exclusive && (resume.afterId == null || String(row.id) > resume.afterId);
}

/** A row's key for a sort: the values that order it, ending with the kind's rank and the id (so two rows never share a key). */
export function keyOf(row, sort) {
  const tail = [RANK[row.kind], String(row.id)];
  if (sort === "backed") return [row.backed ?? 0, row.at ?? null, ...tail];
  if (sort === "near") return [row.distance_m ?? null, row.at ?? null, ...tail];
  return [row.at ?? null, ...tail];
}
const COMPARE = {
  newest: [timeDesc, asc, asc],
  backed: [(x, y) => asc(y, x), timeDesc, asc, asc],
  near: [distAsc, timeDesc, asc, asc],
};
/** Negative when key `a` comes before key `b` in `sort`'s order. */
export function compareKeys(a, b, sort) {
  const cmps = COMPARE[sort];
  for (let i = 0; i < cmps.length; i++) { const c = cmps[i](a[i], b[i]); if (c) return c; }
  return 0;
}

const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
export const encodeFeedCursor = (sort, key) => `f1.${b64(JSON.stringify([sort, key]))}`;
export function decodeFeedCursor(s) {
  const m = /^f1\.([A-Za-z0-9_-]+)$/.exec(String(s ?? ""));
  if (!m) return null;
  try {
    const [sort, key] = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8"));
    if (!FEED_SORTS.includes(sort) || !Array.isArray(key) || key.length !== COMPARE[sort].length) return null;
    return { sort, key };
  } catch { return null; }
}

// ── the read ─────────────────────────────────────────────────────────────────

const wholeIn = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) && n >= lo ? Math.min(Math.floor(n), hi) : fallback; };

/** The kinds asked for: an array or a comma list, each one of FEED_KINDS; absent is all six. `{ kinds }` or `{ refused }`. */
export function judgeKinds(raw) {
  if (raw === undefined || raw === null || raw === "") return { kinds: [...FEED_KINDS] };
  const list = (Array.isArray(raw) ? raw : String(raw).split(",")).map((s) => String(s).trim()).filter(Boolean);
  const bad = list.find((k) => !FEED_KINDS.includes(k));
  if (bad !== undefined || !list.length) return { refused: [422, `kinds: ${JSON.stringify(bad ?? raw)} is not a kind of feed row`, `kinds: any of ${FEED_KINDS.join(", ")}, as a list or comma-separated`] };
  return { kinds: FEED_KINDS.filter((k) => list.includes(k)) };
}

/**
 * The read. `sources` is { letter, idea, bug, event, mark, arrival, origin, asOf } (town-feed-sources.mjs builds the real ones; a suite passes its own):
 *   sources[kind]({ since, before, cap }) → { rows, cut }   rows: { id, kind, at, at_precision?, href, title, by?, backed?, place?, state? }, newest first
 *   sources.origin(household)             → { x, y, from } | { unavailable }
 *   sources.asOf()                        → the record's own date
 * A source that throws is named in `unavailable` and its kind is left out of this answer, never read as empty; TownIndexUnreachable is the door's 503.
 */
export async function feedRead(args = {}, { sources } = {}) {
  const sort = args.sort === undefined || args.sort === null || args.sort === "" ? "newest" : String(args.sort);
  if (!FEED_SORTS.includes(sort)) return bounce(422, `sort: ${JSON.stringify(args.sort)} is not a feed sort`, `sort: ${FEED_SORTS.join(" | ")}`);
  const k = judgeKinds(args.kinds === undefined || args.kinds === null || args.kinds === "" ? args.kind : args.kinds);   // `kind` is `kinds` spelled the way a filter reads
  if (k.refused) return bounce(...k.refused);
  const limit = wholeIn(args.limit, 1, FEED_MAX, FEED_LIMIT);
  const limitNote = args.limit != null && args.limit !== "" && limit !== Number(args.limit) ? { limit_note: `limit ${JSON.stringify(args.limit)} is not a whole number from 1 to ${FEED_MAX}: this page carries ${limit}` } : {};
  let sinceAt = null;
  if (args.since !== undefined && args.since !== null && args.since !== "") {
    sinceAt = instantOf(args.since).at;
    if (!sinceAt) return bounce(422, `since: ${JSON.stringify(args.since)} is not a time`, "since: an ISO instant (2026-11-13T00:00:00Z) or a date (2026-11-13): only rows from then on");
  }
  let cursor = null;
  if (args.cursor !== undefined && args.cursor !== null && args.cursor !== "") {
    cursor = decodeFeedCursor(args.cursor);
    if (!cursor) return bounce(422, "cursor: that is not a feed cursor", "pass the `cursor` a feed page handed you, unchanged");
    if (cursor.sort !== sort) return bounce(422, `cursor: that cursor is for sort "${cursor.sort}", this call asks "${sort}"`, "a cursor continues the sort it came from");
  }
  // THE FILTERS (POS-844, Darko 2026-11-16 22:57): `household`, `resident` and the kinds (`kinds`, or `kind`), with `since`, freely combined; the feed sorts and
  // pages as it always did (a cursor, never an offset: Wright's fit). `from` is the house `sort: near` ranks from; `household` used to be that, so while the
  // old spelling is still read (one train) a `household` with `sort: near` and no `from` is the origin, said, and is not also a filter.
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  const asked = { household: text(args.household), from: text(args.from), resident: text(args.resident).toLowerCase() };
  const legacyOrigin = sort === "near" && !asked.from && asked.household !== "";
  const household = legacyOrigin ? "" : asked.household;   // the filter
  const from = asked.from || (legacyOrigin ? asked.household : "");   // the near origin
  const originNote = legacyOrigin ? { from_note: 'household: as the house `sort: near` ranks from is now called from: (household: is the filter, a house\'s own rows). It is still read as the origin when you give sort: near and no from:, for one train.' } : {};
  // the doers a household's rows are: its residents' handles, from the one house resolver (sources.members); a house the town does not know is refused, never read as empty
  let doers = null;
  if (household) {
    const m = typeof sources.members === "function" ? await sources.members(household) : { unavailable: "this office has no house resolver for the feed" };
    if (!Array.isArray(m?.members)) return bounce(422, `household: ${JSON.stringify(household)} is not a house the town knows`, m?.unavailable ?? 'household: a house\'s slug, as /households/<slug>/ spells it');
    doers = new Set(m.members);
  }
  const resident = asked.resident;

  // the near origin: said, never guessed
  let origin = null, nearUnavailable = null;
  if (sort === "near") {
    if (!from) nearUnavailable = 'near ranks from a house: pass from: "<slug>" (its own position is the origin)';
    else {
      const o = await sources.origin(from);
      if (o?.x != null && o?.y != null) origin = o; else nearUnavailable = o?.unavailable ?? `the town holds no position for ${from}'s residents, so near cannot be ranked from it`;
    }
  }
  const effective = nearUnavailable ? "newest" : sort;   // an unranked near is newest, said
  if (cursor && nearUnavailable && cursor.sort === "near") cursor = null;   // a near cursor cannot continue an unranked page

  // each source, once per page, from the cursor's POSITION when the order is by time (so a cut source is read on down, never skipped): `before` is its time,
  // inclusive, and `resume` says which rows at that very instant are still to come FOR THIS KIND (resumeFor): a source cut in the middle of a run of equal times
  // goes on from the exact row, not from the instant, so 501 letters at one instant are five pages and not 500 of them
  const before = cursor && effective === "newest" ? cursor.key[0] : null;
  const unavailable = [], incomplete = [];
  const gathered = [];
  const horizons = [];   // for a cut source, the key of the last row it returned: nothing after it, in the order, is known to be complete
  for (const kind of k.kinds) {
    try {
      const r = await sources[kind]({ since: sinceAt, before, resume: cursor && effective === "newest" ? resumeFor(kind, cursor.key) : null, cap: FETCH_CAP });
      for (const row of r.rows ?? []) gathered.push(row);
      if (r.cut) {
        incomplete.push(kind);
        const reach = (r.rows ?? []).map((x) => keyOf(x, "newest")).sort((a, b) => compareKeys(b, a, "newest"))[0];   // the farthest into the order it read
        if (reach && reach[0] != null) horizons.push(reach);
      }
    } catch (e) {
      if (e?.name === "TownIndexUnreachable") throw e;
      unavailable.push({ kind, reason: `the ${kind} source could not be read (${plainReason(e, "record", `the ${kind} source`)}): its rows are missing here, not absent from the town` });
    }
  }
  // the rows that exist: no duplicate thing (a kind's id is unique), a time before `since` is out, the distance and backing are the row's own
  const seen = new Set();
  let rows = [];
  for (const r of gathered) {
    const id = `${r.kind}\0${r.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (sinceAt && (r.at == null || r.at < sinceAt)) continue;
    if (doers && !doers.has(r.by)) continue;   // a thing is a house's when its doer is one of the house's residents; a row with no doer is nobody's
    if (resident && r.by !== resident) continue;
    const out = { ...r };
    if (origin && r.place && Number.isFinite(r.place.x) && Number.isFinite(r.place.y)) out.distance_m = Math.round(Math.hypot(r.place.x - origin.x, r.place.y - origin.y));
    rows.push(out);
  }
  rows.sort((x, y) => compareKeys(keyOf(x, effective), keyOf(y, effective), effective));
  if (cursor) rows = rows.filter((r) => compareKeys(keyOf(r, effective), cursor.key, effective) > 0);

  // a time-ordered page holds back the rows after the nearest reach of a cut source, in the order itself (not by time alone: a source cut inside a run of equal
  // times may have more of that run): that source may have more there
  let heldBack = false, horizon = null;
  if (effective === "newest" && horizons.length) {
    horizon = horizons.sort((a, b) => compareKeys(a, b, "newest"))[0];
    const kept = rows.filter((r) => compareKeys(keyOf(r, "newest"), horizon, "newest") <= 0);
    heldBack = kept.length < rows.length;
    rows = kept;
  }
  // where the next page begins: below the last row served, or (a page that held everything back) at the horizon the cut source reached
  // and a page that served everything a cut source returned is not the end: the source has more, so the page says where it goes on
  const cutBelow = effective === "newest" && horizons.length > 0;
  const asOf = await sources.asOf();
  // POS-732 (Rivet's Settled, 2026-12-10, the older reads: the byte hold): the page's answer, for the page it serves; a page over the cap
  // serves fewer rows, and its cursor continues below the last row it served, so the walk misses none
  const answerOf = (page, shownLimit) => {
    const last = page.at(-1);
    // a FILTERED page can be empty while a cut source still holds older rows that may match: it goes on from the source's horizon, never ends there
    const nextKey = page.length && (rows.length > page.length || heldBack || cutBelow) ? keyOf(last, effective)
      : !page.length && (heldBack || (cutBelow && (doers || resident))) ? horizon : null;
    const more = nextKey !== null;
    return {
      read: "feed", sort: effective, ...(effective !== sort ? { sort_asked: sort } : {}), kinds: k.kinds,
      ...(sinceAt ? { since: sinceAt } : {}), ...(household ? { household } : {}), ...(resident ? { resident } : {}), limit: shownLimit, ...limitNote,
      ...(nearUnavailable ? { near_unavailable: nearUnavailable } : origin ? { near_from: origin.from ?? `${from}'s position` } : {}),
      ...originNote,
      shown: page.length, rows: page.map(spelled),
      complete: !more && !unavailable.length && !(incomplete.length && effective !== "newest"),
      ...(more ? { cursor: encodeFeedCursor(effective, nextKey), more_note: 'pass cursor back, with the same filters: town { read: "feed", args: { cursor, sort, from, kinds, household, resident, since, limit } } continues below the last row' } : {}),
      ...(incomplete.length ? { incomplete: incomplete.map((kind) => ({ kind, cap: FETCH_CAP, note: effective === "newest" ? `the ${kind} source holds more than ${FETCH_CAP} rows at once; older ones come on later pages` : `the ${kind} source holds more than ${FETCH_CAP} rows; this ranking is over its newest ${FETCH_CAP}` })) } : {}),
      ...(unavailable.length ? { unavailable } : {}),
      as_of: asOf,
    };
  };
  let page = rows.slice(0, limit);
  let out = answerOf(page, limit);
  if (page.length > 1 && textBytes(out) > PAGE_BYTES) {
    let lo = 1, hi = page.length - 1;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (textBytes(answerOf(page.slice(0, mid), mid)) <= PAGE_BYTES) lo = mid; else hi = mid - 1; }
    page = page.slice(0, lo);
    out = answerOf(page, lo);
  }
  return out;
}
