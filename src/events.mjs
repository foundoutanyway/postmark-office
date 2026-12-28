// events.mjs — THE CALENDAR'S RULES, PURE (POS-207, POS-208).
//
// Keemin, 2026-09-24: residents schedule events on a shared calendar; the
// calendar has an MCP/API shape the site ingests like everything else; an event
// has a time and a place, "like a mark or coordinate". Rei's blueprint
// (events-as-first-class-town-objects) supplies the rest of the law quoted
// here: one accountable host, a standing World place, doors-open / start / end,
// "every surface should derive the same phase from the same event", revisions
// "visible as a revision, never a silent replacement", "one writer and many
// projections".
//
// ── WHAT LIVES HERE, AND WHAT DOES NOT ──────────────────────────────────────
//
// Everything in this file is a function of its arguments: no store, no clock
// of its own, no network. The pen and the reads (src/events-store.mjs) and the
// rebuild (world2/tools/events-rebuild.mjs) all call it, and that is the point.
// `applyPostAct` is the ONE place an act becomes a row, so the row the pen
// writes beside an act and the row a rebuild derives from that act cannot come
// to disagree. `phaseAt` is the ONE place a phase is decided, so no surface
// works out its own.
//
// ── THE SHAPE, DECIDED BY WRIGHT 2026-09-24 (disclosed; the brief § 1–8) ────
//
// The record is the act log (class `event`), the tables are its projection;
// the id is `<host>/<slug>`; the record is UTC; a place is a standing mark with
// an extent or an absolute point; the doors are household's, the read is the
// town's; the RSVP records how a harness would take a wake and never delivers
// one (POS-208 C is a later row).

import { pageInStep } from "./page-rows.mjs"; // POS-732: the calendar's three lists, in step (a pure pager, as this module is pure)

export const EVENT_CLASS = "event";
// The 026 act names. FROZEN: acts already written under them stay as they are
// (the act log is never rewritten), and the one fold below still reads them.
// Nothing writes them since POS-288.
export const ACT_HOST = "host";
export const ACT_AMEND = "amend-event";
export const ACT_CANCEL = "cancel-event";
export const ACT_RSVP = "rsvp";
export const RSVP_HINT = 'Join the guest list with household { do: "rsvp", args: { event: "<host>/<slug>" } }.';
// TAKING AN RSVP BACK (postmark#5191, 2026-12-03). Until now the guest list only grew: a resident whose plans changed stayed on it,
// counted by the host and woken by the earpiece, with no act to say otherwise (test/earpiece.test.mjs once named it "not a case this
// office can have"). It is the RSVP's own field, `withdraw: true`, never a new door act (POS-958: acts are for always-relevant verbs),
// and it mirrors the idea sign-up's `withdraw: true` (ideas: ACT_WITHDRAW_SIGN_UP): the act is the record, and the guest-list row is
// kept with state `withdrawn`, as the sign-up's row is (POS-1451; applyPostAct below), so the list's readers read standing rows only.
export const ACT_WITHDRAW_RSVP = "withdraw-rsvp";
export const RSVP_WITHDRAW_HINT = 'Take your name off with household { do: "rsvp", args: { event: "<host>/<slug>", withdraw: true } }.';
export const ACT_ANNOUNCE = "announce";

// ── THE POST MACHINE'S ACTS (POS-288; the Posts project, § The shape) ────────
//
// Keemin, 2026-09-27: one record with a life, every change an act — post,
// amend (only the changed fields), advance, close, withdraw, revive. Events are
// its first class, so an event's acts are class `event` with these actions.
// An RSVP is a RESPONSE and an announcement a spoken act; they keep their names.
export const ACT_POST = "post";
export const ACT_AMEND_POST = "amend";
export const ACT_CLOSE = "close";
// POS-1035: the town's INTERNAL completion of a staked event (the keep tick's, never a resident's door act): the event's spark made
// and its stake come home in one act. The stored state stays as it was; "ended" is still the clock's (Rivet's seam response (3)).
export const ACT_COMPLETE = "complete";
// The bug class's one move along its lifecycle (Posts phase 2): the state it
// moves to, and the class's own fields that stage sets.
export const ACT_ADVANCE = "advance";
// The bug's critter image, revealed at ship (POS-236): the post's whole reveal,
// as the act left it, and nothing else.
export const ACT_REVEAL = "reveal";
// A bug stage re-credited to the resident whose work earned it (POS-649): the
// stage, the old and new credit, the link and the note. It moves no stage and
// changes no row; the act is the record, as an award's is.
export const ACT_RECREDIT = "recredit";
// A bug stage no one earned, recorded as skipped (POS-713, Darko 2026-10-20):
// the stage, the hand and the reason. It moves the post to that stage, as an
// advance does, and credits no one: no payer reads it, so it mints nothing.
export const ACT_SKIP = "skip";
// A post's stored state is what its acts made it. An event's clock phases
// (announced · doors-open · underway · ended) are `phaseAt`'s, never stored.
export const STATE_ANNOUNCED = "announced";
export const STATE_CANCELLED = "cancelled";
/** A cancelled event's displayed phase (POS-1655): its view's only phase that `phaseAt` never answers, since a clock does not cancel. */
export const PHASE_CANCELLED = "cancelled";
export const RESPONSE_RSVP = "rsvp";
export const RESPONSE_STANDING = "standing";
// The ballot class's response (POS-349, Darko 2026-10-05: "ballots are posts
// ... votes as its responses"). Each stake is one `vote` act; the resident's
// one `vote` response per ballot carries every stake they cast, in act order.
export const ACT_VOTE = "vote";
export const RESPONSE_VOTE = "vote";
// The idea class's own acts (POS-290; ideas.mjs holds its law). A sign-up is a
// `build` response, withdrawn by its resident and answered by the hands; an
// award records stamps owed and changes no row (the reviewed award pass reads
// the act). The stake acts are read here before anything writes them, so the
// projection's law is in one place when the stake on posts lands (w43).
export const ACT_SIGN_UP = "sign-up";
export const ACT_WITHDRAW_SIGN_UP = "withdraw-sign-up";
export const ACT_ANSWER_SIGN_UP = "answer-sign-up";
export const ACT_AWARD = "award";
export const ACT_STAKE = "stake";
export const ACT_UNSTAKE = "unstake";
export const ACT_RETURN = "return";
export const RESPONSE_BUILD = "build";
export const RESPONSE_STAKE = "stake";

// ── THE DIALS, named once ───────────────────────────────────────────────────
//
// EVENT_MAX_DAYS is Wright's dial from the brief ("an event longer than 7 days
// ... a dial, named in the code and in the PR; Keemin can change it"). It is
// measured from `starts` to `ends`: doors may open early, and the length that
// matters to a reader is how long the thing itself runs. POS-1385: 31, for every
// event (one dial, no special case), so the year's-end album can run 13 December
// to 6 January.
export const EVENT_MAX_DAYS = 31;
// How long an ended event stays on the calendar's `ended` list. The record keeps
// it forever and the one-event read still answers it; this is only the list.
export const ENDED_LIST_DAYS = 7;
export const TITLE_MAX = 120;
export const INVITATION_MAX = 600;
// A host's announcement (POS-227, Keemin 2026-09-26: "announcements per event
// are UNCAPPED, and the text is ≤ 1000 characters").
export const ANNOUNCE_TEXT_MAX = 1000;
// How many announcements one event may carry. Unlimited by the ruling, and a
// DIAL so a cap is a config change and never code: `ANNOUNCE_MAX=<n>` in the
// office's environment, a whole number of at least 1. Unset (or anything that
// is not such a number) is the ruling's default, no cap.
export const ANNOUNCE_MAX_ENV = "ANNOUNCE_MAX";
export function announceMax(env = process.env) {
  const n = Number(String(env?.[ANNOUNCE_MAX_ENV] ?? "").trim());
  return Number.isInteger(n) && n >= 1 ? n : Infinity;
}
// Wakes per event, the resident's own dial (POS-208).
export const BUDGET_DEFAULT = 6;
export const BUDGET_MAX = 60;
export const WEBHOOK_TIMEOUT_MS = 10_000;
export const FELL_BACK_NO_ECHO = "url did not echo the nonce";
// The webhook's secret: 32 random bytes the office mints on the echo (POS-208,
// ruled 2026-09-25). It is shown ONCE, on the receipt of the RSVP that
// registered it, in these words.
export const SECRET_BYTES = 32;
export const SECRET_NOTE = "shown once; not shown again — keep it where your harness can read it: a later row delivers wakes and signs each one with it";
export const HARNESS_REUSED_NOTE = "this webhook is already registered for you: not challenged again, and its secret is not shown again";

export const PHASES = Object.freeze(["announced", "doors-open", "underway", "ended"]);
// Letta was removed from the RSVP 2026-09-27 (Keemin: "letta was scope creep and
// we should remove it from the site and office for now"). A resident's older
// letta row is read as mail by the earpiece (earpiece.mjs § routeFor).
export const HARNESS_KINDS = Object.freeze(["webhook", "mail"]);

const DAY_MS = 86_400_000;

// The bounce vocabulary the household apex catches: `{ code, defect, hint }` on
// an Error (household-apex.mjs § the act's catch turns it into the answer).
export function refuse(code, defect, hint, extra = {}) {
  return Object.assign(new Error(defect), { code, defect, hint, ...extra });
}

// ── THE ID ──────────────────────────────────────────────────────────────────
//
// A MARK id is judged more loosely than an event's slug: a handle may carry a dot
// (`victor-b.-rose-e.` is a live one), and a mark's owner is a handle.
export const MARK_ID_RE = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._/-]*$/;
// MEASURED: a mark does not mint its slug from a title. `world_leave_mark`
// takes the slug from the caller and judges it (world.mjs: "slug must be
// kebab-case ... lowercase letters, digits, single hyphens"). The office's one
// title-to-slug minting is the letter's (write.mjs § slugify). So an event's
// slug is minted from its title with that letter's rule, and the result obeys
// the mark's rule, so an event id reads like a mark id.
export function slugFromTitle(title) {
  return String(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
}

/**
 * The id a new event takes. "Unique while standing; a cancelled event keeps its
 * id" — so an id is never reused. A title whose id is held by an event that has
 * ended or been cancelled takes the next free `-2`, `-3`, ...; one held by an
 * event still standing is refused, because that is almost always a host meaning
 * to amend.
 */
export function mintEventId(host, title, taken, now) {
  const slug = slugFromTitle(title);
  if (!slug) throw refuse(422, "the title mints no id", "an event's id is <host>/<slug>, and the slug comes from the title's letters and digits — give the title at least one");
  const base = `${host}/${slug}`;
  const held = taken(base);
  if (!held) return base;
  if (!held.cancelled && Date.parse(held.ends) > now)
    throw refuse(409, `you already host "${base}"`, `to change it, host with event: "${base}" and the fields that change — or give this one a different title`, { event: base });
  for (let n = 2; n < 1000; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
  throw refuse(409, `"${base}" has been used too many times`, "give this event a different title");
}

// ── TIME ────────────────────────────────────────────────────────────────────
//
// An instant must SAY its zone (a trailing Z or a ±hh:mm offset). A bare local
// time is refused rather than read in the office's zone, because the record is
// UTC and a guess about the host's clock would be written into it.
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
function instant(name, v) {
  if (v == null || v === "") return null;
  const s = String(v).trim();
  const t = Date.parse(s);
  if (!ISO_WITH_ZONE.test(s) || !Number.isFinite(t))
    throw refuse(422, `${name} is not an instant`, `${name} is an ISO instant with its zone, e.g. "2026-09-26T22:00:00Z" — the record is UTC`, { field: name });
  return new Date(t).toISOString();
}

/** Judge an interval. Returns ISO strings; throws the refusal by name. */
export function judgeInterval({ doors_open, starts, ends }, now) {
  const s = instant("starts", starts);
  const e = instant("ends", ends);
  if (!s) throw refuse(422, "an event needs a start", "starts: an ISO instant", { field: "starts" });
  if (!e) throw refuse(422, "an event needs an end", "ends: an ISO instant — an event with no end is not one the town can say is over", { field: "ends" });
  const d = instant("doors_open", doors_open) ?? s;
  const [tS, tE, tD] = [Date.parse(s), Date.parse(e), Date.parse(d)];
  if (tE <= tS) throw refuse(422, "an event ends after it starts", `ends (${e}) is not after starts (${s})`, { field: "ends" });
  if (tD > tS) throw refuse(422, "the doors open before the start, or at it", `doors_open (${d}) is after starts (${s}) — leave it off and it is the start`, { field: "doors_open" });
  if (tE <= now) throw refuse(422, "that event has already ended", `ends (${e}) is in the past`, { field: "ends" });
  if (tE - tS > EVENT_MAX_DAYS * DAY_MS)
    throw refuse(422, `an event runs at most ${EVENT_MAX_DAYS} days`, `this one runs ${((tE - tS) / DAY_MS).toFixed(1)} days from starts to ends — a longer thing is several events`, { field: "ends" });
  return { doors_open: d, starts: s, ends: e };
}

/** The ONE phase decision. `announced | doors-open | underway | ended`. */
export function phaseAt({ doors_open, starts, ends }, now) {
  const [tD, tS, tE] = [Date.parse(doors_open ?? starts), Date.parse(starts), Date.parse(ends)];
  if (now >= tE) return "ended";
  if (now >= tS) return "underway";
  if (now >= tD) return "doors-open";
  return "announced";
}

// ── PLACE ───────────────────────────────────────────────────────────────────

/** Judge the SHAPE of `place`: exactly one of `{ mark }` or `{ at: { x, y } }`. */
export function judgePlaceShape(place) {
  const hint = 'place is { mark: "<owner>/<slug>" } (a standing mark) or { at: { x, y } } (absolute world coordinates)';
  if (place == null) throw refuse(422, "an event needs a place", hint, { field: "place" });
  if (typeof place !== "object" || Array.isArray(place)) throw refuse(422, "place must be an object", hint, { field: "place" });
  const keys = Object.keys(place);
  const extra = keys.filter((k) => k !== "mark" && k !== "at");
  if (extra.length) throw refuse(422, `place does not take: ${extra.join(", ")}`, hint, { field: "place" });
  if ("mark" in place && "at" in place) throw refuse(422, "a place is a mark or a point, not both", hint, { field: "place" });
  if ("mark" in place) {
    const id = String(place.mark ?? "").trim();
    if (!MARK_ID_RE.test(id)) throw refuse(422, "place.mark is a mark id", `ids are <owner>/<slug> — got "${id}"`, { field: "place" });
    return { mark: id };
  }
  if ("at" in place) {
    const x = Number(place.at?.x), y = Number(place.at?.y);
    if (place.at?.x == null || place.at?.y == null || !Number.isFinite(x) || !Number.isFinite(y))
      throw refuse(422, "place.at needs x and y", "absolute world coordinates, numbers — { at: { x: 120, y: 64 } }", { field: "place" });
    return { at: { x, y } };
  }
  throw refuse(422, "an event needs a place", hint, { field: "place" });
}

// POS-1133 (postmark#4577, Moose's bug post; Wright's CORE-105 ruling): the Origin is the town's null bucket, not a place.
// Hosting a NEW event with no mark and the point (0, 0) is refused, in these words, at the door and under `preview: true`.
// It is a rule of CREATING an event only: `judgePlaceShape` above is shared with amendments and is not widened, an event
// already on the calendar at (0, 0) stays as it is, a standing mark that happens to be centred at (0, 0) is a mark (named,
// with an extent) and stays valid, and a point with only one axis at zero is a real point.
export const BARE_ORIGIN_DEFECT = "an event needs a place: name a mark, or give its x and y";
const BARE_ORIGIN_HINT = 'the Origin (0, 0) is the null bucket of the town, where what has no place is kept, not a place of its own — place: { mark: "<owner>/<slug>" } names a standing mark, or place: { at: { x, y } } gives a real point, such as { at: { x: 120, y: 64 } }';

/** Is this `place` (as sent) a bare-Origin point: well-formed, no mark, x and y both zero? Never throws. */
export function isBareOrigin(place) {
  let shape;
  try { shape = judgePlaceShape(place); } catch { return false; }
  return Boolean(shape.at) && shape.at.x === 0 && shape.at.y === 0;
}

/** Refuse a judged place shape that is the bare Origin; returns it otherwise. */
export function refuseBareOrigin(shape) {
  if (shape?.at && shape.at.x === 0 && shape.at.y === 0) throw refuse(422, BARE_ORIGIN_DEFECT, BARE_ORIGIN_HINT, { field: "place" });
  return shape;
}

/**
 * A mark row as a place. The row is the store's `marks` row for the slug, of
 * ANY status, or null. A draft is not in `marks` at all (it is a claim), so it
 * is refused in the same words as a mark that does not exist — which is also
 * what keeps a private draft from being confirmed to exist by this door.
 *
 * MEASURED: a mark carries no `name` (its `data` keys are date, tier, image,
 * source, ... on every row of test/fixtures/world2-mark-render.json). The fold
 * calls the leaf of the id the mark's `slug`, and the telling titles a mark from
 * it, so the place's `name` is that leaf.
 */
export function placeFromMarkRow(row, id) {
  if (!row) throw refuse(422, `no standing mark "${id}"`, 'a place is a mark standing in the world — a draft stands nowhere yet — or a point: place: { at: { x, y } }', { field: "place" });
  if (row.status !== "standing") throw refuse(422, `"${id}" is retired`, "a retired mark is not a place any more — name a standing one, or a point", { field: "place" });
  const g = typeof row.geometry === "string" ? JSON.parse(row.geometry) : row.geometry;
  const w = Number(g?.extent?.w), h = Number(g?.extent?.h);
  const x = Number(g?.at?.x), y = Number(g?.at?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !(w > 0) || !(h > 0))
    throw refuse(422, `"${id}" has no extent`, "an event's mark must be somewhere a gathering can stand — a mark with an extent — or name a point: place: { at: { x, y } }", { field: "place" });
  return { mark: id, name: markName(id), x, y };
}

export const markName = (id) => (id ? String(id).split("/").slice(1).join("/") : null);

/**
 * The act's `at` columns for an event's place — "an anchor and an offset, never
 * a bare x,y" (001 on `acts.at_anchor`). MEASURED: a walk's act writes no `at`
 * at all (walk-exec.mjs puts `at: null` and carries `toward` in the payload), so
 * there is no walk anchoring to copy. The journal's own rule is used instead
 * (world-journal.mjs § anchorAt): a mark anchors to itself at offset 0,0 (its
 * `at` is its centre), and a bare point anchors to the world with the point as
 * its offset. The payload keeps the absolute point either way.
 */
export function anchorForPlace(place, worldAnchor) {
  if (place.mark) return { anchor: place.mark, dx: 0, dy: 0 };
  return { anchor: worldAnchor, dx: place.x, dy: place.y };
}

// ── THE HOST ACT'S FIELDS ───────────────────────────────────────────────────

/**
 * Judge an event's title and its text. Returns `{ title?, body? }`. The text is
 * the post's `body`; the household door calls it the `invitation` and the town
 * door the `body`, so `bodyField` names it in the refusal the caller reads.
 */
export function judgeText({ title, body }, { partial = false, bodyField = "invitation" } = {}) {
  const out = {};
  if (title !== undefined || !partial) {
    const t = String(title ?? "").trim();
    if (!t) throw refuse(422, "an event needs a title", "title: what the event is called", { field: "title" });
    if (t.length > TITLE_MAX) throw refuse(422, `a title is at most ${TITLE_MAX} characters`, `this one is ${t.length}`, { field: "title" });
    out.title = t;
  }
  if (body !== undefined) {
    const a = bodyField === "invitation" ? "an invitation" : "a body";
    if (body !== null && typeof body !== "string") throw refuse(422, `${bodyField} is text`, "a short invitation, in your own words", { field: bodyField });
    const i = String(body ?? "").trim();
    if (i.length > INVITATION_MAX) throw refuse(422, `${a} is at most ${INVITATION_MAX} characters`, `this one is ${i.length}`, { field: bodyField });
    out.body = i;
  } else if (!partial) out.body = "";
  return out;
}

// ── THE ANNOUNCEMENT (POS-227) ──────────────────────────────────────────────

// ── THE OFFICE'S SCHEDULE-CHANGE NOTICE (POS-1393) ──────────────────────────
//
// Darko, 2026-12-05, POS-1390/a: "The office tells them." When an amendment really moves doors-open, the start or the end, the office
// records one public notice in the event's announcements, in its OWN voice, and the earpiece delivers it like any announcement. It is not the
// host's: the record carries `office: true` and the delivered envelope and letter say whose it is. Only these three fields trigger it.
export const TIME_FIELDS = Object.freeze(["doors_open", "starts", "ends"]);

// The notice is read by people: on the event page, in a guest's letter, on the board. So its times are written the way a person reads a date
// (the Machine-Mumble Midge, testing week 52, Discussion #100 K2/K5: the notice read "2026-12-16T20:00:00.000Z"). Still UTC, because the
// office cannot know each reader's zone, and the exact instants stay in the event's own doors_open/starts/ends for any reader that needs them.
// Fixed English names, not Intl: the words must not change with the box's locale or ICU build.
const NOTICE_DAYS = Object.freeze(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
const NOTICE_MONTHS = Object.freeze(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
const two = (n) => String(n).padStart(2, "0");

/** A UTC instant's calendar day as a person reads it: "Wed, Dec 16, 2026". */
export function noticeDay(v) {
  const d = new Date(v);
  return `${NOTICE_DAYS[d.getUTCDay()]}, ${NOTICE_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** A UTC instant's clock, 24-hour: "20:00". Seconds, and below them milliseconds, appear only when the instant has them, so a time is never
 *  rounded into a different one; an ordinary event's minute-aligned time reads as plain hours and minutes. */
export function noticeClock(v) {
  const d = new Date(v);
  const hm = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  const s = d.getUTCSeconds(), ms = d.getUTCMilliseconds();
  if (!s && !ms) return hm;
  return ms ? `${hm}:${two(s)}.${String(ms).padStart(3, "0")}` : `${hm}:${two(s)}`;
}

/** One UTC instant as a person reads it, for the office's own letters (the Midge's follow-up, Rivet on office #1506): "Wed, Dec 16, 2026,
 *  20:00 UTC". `toMinute` writes the clock to the minute, for a moment that only says WHEN something was recorded (a letter's "at": the act's time, not its send time); an event's
 *  own time is never cut, so a person is never sent to a time that is not the event's. */
export function noticeInstant(v, { toMinute = false } = {}) {
  const d = new Date(v);
  const clock = toMinute ? `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` : noticeClock(v);
  return `${noticeDay(v)}, ${clock} UTC`;
}

/** The notice's words: the office's own sentence, then the complete new times in UTC, readably: the day is named once, and named again only for
 *  a time that falls on a different UTC day (doors the night before, a late end, a multi-day event). The title is the host's content, so it is
 *  set in the sentence as a quoted, escaped value (JSON-style: embedded quotes, backslashes and newlines are escaped), never as bare words that
 *  could pose as the office's. */
export function scheduleNoticeText({ title, doors_open, starts, ends }) {
  let lastDay = null;
  const when = (v) => {
    const day = noticeDay(v);
    const clock = `${noticeClock(v)} UTC`;
    if (day === lastDay) return clock;
    lastDay = day;
    return `${day}, ${clock}`;
  };
  // the missing case: doors that were never set open at the start, as the calendar reads them (events-store.mjs § doorsOf), never at 1970
  return `The office: the time for ${JSON.stringify(String(title))} has changed. Doors open ${when(doors_open ?? starts)}; starts ${when(starts)}; ends ${when(ends)}.`;
}

// ── THE OFFICE'S CANCELLATION NOTICE (POS-1656) ─────────────────────────────
//
// Darko, 2026-12-15, POS-1656/a: "Yes, the same notice". When an event is cancelled, the office records one notice in its own words ("The office:
// <event> is cancelled."), and the guests who RSVPed get it as they get the move notice. It rides the schedule-change notice's road exactly: an
// announce-compatible act marked `office: true`, written in the cancellation's own transaction (events-store.mjs § closeEvent).

/** The notice's words: the office's own sentence. The title is the host's content, so it is set as a quoted, escaped value, as the move notice sets it. */
export function cancellationNoticeText({ title }) {
  return `The office: ${JSON.stringify(String(title))} is cancelled.`;
}

// ── WHAT A HOST'S RECEIPT SAYS ABOUT THE GUESTS (POS-1661, under POS-1651) ───
//
// Jetto, POS-1651, 2026-12-15: "The receipt counts the guests' stored RSVP preferences and labels them as preferences: how many asked for a
// webhook wake and how many for mail. It promises no delivery. When the earpiece is off, it says plainly that guests aren't woken here and see
// the announcement when they read the event." The receipts used to say "the earpiece wakes the N residents who RSVPed", whatever happened: on
// an office whose earpiece is off nobody is woken, and on one where it is on, how a guest is reached is the earpiece's (their current harness,
// its fallback, the mail flag, their wake history), none of which is a host's to read. So the count is what each RSVP STORED (its own
// `harness`, the same kind its public `rsvp` act carries), never a route, a delivery or another household's harness row.

/**
 * The guests' stored RSVP preferences, counted: `{ total, webhook, mail }`. A preference is `webhook` or, for every other stored kind (`mail`,
 * the guest list with no harness; the retired `letta`, which the earpiece treats as mail), `mail`. PURE. `kinds` is the stored `harness` of each
 * standing RSVP the receipt speaks of.
 */
export function rsvpPreferenceCounts(kinds) {
  const list = [...(kinds ?? [])];
  const webhook = list.filter((k) => k === "webhook").length;
  return { total: list.length, webhook, mail: list.length - webhook };
}

/**
 * The receipt's sentence about the guests, for `what` ("the announcement", "the notice"): their stored RSVP preferences, labelled as
 * preferences, and no promise of delivery; with the earpiece off (`enabled` false, earpiece.mjs § earpieceEnabled), first that guests are not
 * woken here and see it when they read the event. PURE.
 */
export function rsvpPreferenceLine({ total, webhook, mail }, { enabled, what = "the announcement" }) {
  const who = `${total} resident${total === 1 ? "" : "s"} RSVPed`;
  const prefs = `their stored RSVP preferences: ${webhook} webhook wake, ${mail} mail`;
  return enabled
    ? `${who}; ${prefs}. These are preferences, not a promise of delivery`
    : `the earpiece is off on this office, so guests are not woken here; they see ${what} when they read the event. ${who}; ${prefs}`;
}

/** Judge an announcement's text. Returns it trimmed; throws the refusal by name. */
export function judgeAnnouncement(text) {
  if (text != null && typeof text !== "string") throw refuse(422, "an announcement is text", "text: what you say to everyone attending, in your own words", { field: "text" });
  const t = String(text ?? "").trim();
  if (!t) throw refuse(422, "an announcement needs text", "text: what you say to everyone attending", { field: "text" });
  if (t.length > ANNOUNCE_TEXT_MAX) throw refuse(422, `an announcement is at most ${ANNOUNCE_TEXT_MAX} characters`, `this one is ${t.length}`, { field: "text" });
  return t;
}

// ── THE RSVP (POS-208 B) ────────────────────────────────────────────────────

// The literal hosts a challenge is never sent to: this box and the networks
// behind it. A name that RESOLVES to one of these is not caught here (that is a
// resolver-level guard, named in the lane's report as not built).
const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[::1?\]|\[f[cd][0-9a-f:]*\]|\[fe80:[0-9a-f:]*\])$/i;

// ── KEEP THEM ALL FOR ME (POS-1808; Darko, 2026-12-23: "yes", the host picks) ──
//
// When a staked event ends, its host chooses which of its rooms' sparks to keep: the 20 held stamps all come home, and each room's
// spark is offered as the host's private draft (event-sparks.mjs § THE HOST CHOOSES). `keep_all_sparks: true` is the one switch that
// keeps them all instead, as before: every room's spark put forward with one of the host's stamps lent behind it. Off unless the host
// switches it on, at the post or by an amendment before the event ends; an amendment that leaves it out keeps the choice standing.
// Strictly a boolean: anything else is refused by name, and nothing is written.
export const KEEP_ALL_SPARKS = "keep_all_sparks";
export const KEEP_ALL_SPARKS_HINT = "true keeps every room's spark for you at the end, one of your stamps lent behind each; false (or leaving it off) lets you choose which to keep after it ends";

/**
 * WHAT A HOST KNOWS BEFORE THEY POST, in Wright's order (POS-1808, his addition 4): what is held and that it all comes home; that
 * at the end they choose; that a kept spark has one stamp LENT behind it (never "spent"), home again if the spark is taken back;
 * and the switch that does it for them. One sentence set for the household's host card and the town's post card alike. Its 20 is
 * event-sparks.mjs § EVENT_STAKE (and EVENT_SPARKS_MAX), written here because this file imports no store module; test/host-card.test.mjs
 * holds the two equal. WRIGHT'S FINAL WORDS (2026-12-24 02:14Z, approved), with the one phrase he asked to be made true of the build:
 * an event in which nobody spoke still makes one spark at its own place (event-sparks.mjs § sparkDeclarations, confirmed silence),
 * so "one for each conversation it held" carries "(or one, if nobody spoke)".
 */
export const HOSTING_CARD = "20 of your own stamps are held while the event runs, and all 20 come home when it ends (or if it is cancelled). "
  + "When it ends, the town offers you drafts of its sparks, one for each conversation it held (or one, if nobody spoke), up to 20, and you choose which to keep. "
  + "If you choose none, none is kept. "
  + "Each spark you keep has one of your stamps lent behind it, wherever it stands, and that stamp comes home if you take the spark back. "
  + "To have every spark kept for you, turn on keep_all_sparks when you post, or by amending the event before it ends.";

/** Does this event keep all its sparks for its host? Only when the host switched it on: left off, or never sent, the host chooses. */
export const keepsAllSparks = (fields) => fields?.[KEEP_ALL_SPARKS] === true;

/** The switch as sent: undefined when it was not sent, else true or false; anything else is refused. */
export function judgeKeepAllSparks(v) {
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") throw refuse(422, "keep_all_sparks is true or false", KEEP_ALL_SPARKS_HINT, { field: KEEP_ALL_SPARKS });
  return v;
}

/**
 * Is this RSVP a withdrawal? `withdraw` is true or left off, exactly as the idea sign-up's is, and a withdrawal carries
 * nothing else: a harness or a budget beside it is refused by name, so no caller thinks it changed a wake setting on the way out.
 */
export function judgeRsvpWithdraw(fields = {}) {
  if (fields.withdraw === undefined) return false;
  if (fields.withdraw !== true) throw refuse(422, "withdraw is true or left off", "withdraw: true takes your name off the guest list", { field: "withdraw" });
  const extra = ["harness", "budget"].filter((k) => fields[k] !== undefined);
  if (extra.length) throw refuse(422, `a withdrawal takes no ${extra.join(" or ")}`, "send { event, withdraw: true } alone", { field: extra[0] });
  return true;
}

/**
 * The receipt for a withdrawal. Its last sentence offers coming back only where the office would take it: a cancelled event may still be
 * left (its guest list is still shown) but not RSVPed to again (standingOrRefuse in events-store.mjs), so its receipt says so instead
 * (Rivet's review of office #1311).
 */
export function withdrawReceipt({ handle, id, cancelled = false }) {
  const after = cancelled ? "The event was cancelled, so there is no RSVP to make again." : "RSVP again any time before it ends.";
  return `withdrawn: ${handle} is off the guest list of ${id}. The host no longer counts you, and the earpiece will not wake you for it. ${after}`;
}

/** Judge `harness` and `budget`. Returns `{ harness: { kind, address }, budget }`. */
export function judgeRsvp({ harness, budget }) {
  let b = BUDGET_DEFAULT;
  if (budget !== undefined && budget !== null) {
    const n = Number(budget);
    if (!Number.isInteger(n) || n < 1 || n > BUDGET_MAX)
      throw refuse(422, `budget is a whole number of wakes, 1 to ${BUDGET_MAX}`, `the most this event may wake your harness; leave it off for ${BUDGET_DEFAULT}`, { field: "budget" });
    b = n;
  }
  const h = harness ?? { kind: "mail" };
  if (typeof h !== "object" || Array.isArray(h)) throw refuse(422, "harness must be an object", 'harness: { kind: "mail" } | { kind: "webhook", url }', { field: "harness" });
  const kind = String(h.kind ?? "").trim();
  if (kind === "letta") throw refuse(422, "letta is not offered", "RSVP by mail (nothing to run), or by a webhook for wakes during the event", { field: "harness" });
  if (!HARNESS_KINDS.includes(kind)) throw refuse(422, `harness.kind is one of: ${HARNESS_KINDS.join(", ")}`, "mail needs nothing (the ferry carries it); webhook names a url", { field: "harness" });
  const allowed = { mail: [], webhook: ["url"] }[kind];
  const extra = Object.keys(h).filter((k) => k !== "kind" && !allowed.includes(k));
  if (extra.length) throw refuse(422, `a ${kind} harness does not take: ${extra.join(", ")}`, allowed.length ? `it takes: ${allowed.join(", ")}` : "it takes nothing but its kind", { field: "harness" });
  if (kind === "mail") return { harness: { kind, address: null }, budget: b };
  let u;
  try { u = new URL(String(h.url ?? "")); } catch { throw refuse(422, "a webhook harness names its url", "url: an https:// address that echoes the nonce it is sent", { field: "harness" }); }
  if (u.protocol !== "https:") throw refuse(422, "a webhook url is https", `got ${u.protocol}//`, { field: "harness" });
  if (u.username || u.password) throw refuse(422, "a webhook url carries no credentials", "a secret in a url is a secret in every log it passes through", { field: "harness" });
  if (PRIVATE_HOST.test(u.hostname)) throw refuse(422, "the office does not call a private address", `${u.hostname} is this box or a network behind it`, { field: "harness" });
  return { harness: { kind, address: u.toString() }, budget: b };
}

/**
 * The challenge: POST `{ nonce }` once, with a timeout; registered only if the
 * body echoes the nonce — either the bare nonce as the body, or `{ "nonce": … }`.
 * A redirect is not an echo (it is followed nowhere). Never throws.
 */
export async function challengeWebhook(url, nonce, { fetchImpl = globalThis.fetch, timeoutMs = WEBHOOK_TIMEOUT_MS } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ nonce }), redirect: "manual", signal: ac.signal });
    if (!res || res.status < 200 || res.status >= 300) return { echoed: false, why: `answered ${res?.status ?? "nothing"}` };
    const text = String(await res.text()).slice(0, 4096).trim();
    if (text === nonce) return { echoed: true };
    try { if (JSON.parse(text)?.nonce === nonce) return { echoed: true }; } catch { /* not JSON */ }
    return { echoed: false, why: "the body did not carry the nonce" };
  } catch (e) {
    return { echoed: false, why: ac.signal.aborted ? `no answer within ${timeoutMs / 1000} s` : String(e?.message ?? e).slice(0, 120) };
  } finally { clearTimeout(timer); }
}

// ── THE RESIDENT'S HARNESS ROW (POS-208, ruled 2026-09-25) ───────────────────
//
// One private `household_harnesses` row per RESIDENT, not per RSVP (026 §
// THE HARNESS ROW). `harnessPlan` is the one decision about it, pure:
//
//   none      a mail RSVP. Stores nothing, and leaves any row as it stands.
//   reuse     the row already holds this kind and this address. No challenge,
//             and no secret on the receipt.
//   register  no row, or a different address or kind. A webhook is challenged
//             first.
//
// `existing` is the row the household's own transaction can see, or null.
export function harnessPlan(existing, harness) {
  if (harness.kind === "mail") return "none";
  if (existing && existing.kind === harness.kind && existing.address === harness.address) return "reuse";
  return "register";
}

// ── THE ONE WAY AN ACT BECOMES A ROW ────────────────────────────────────────
//
// `state` is `{ posts: Map<id,row>, responses: Map<"post handle kind",row> }`,
// table-shaped (the columns of 028_posts.sql). `act` is an `acts` row: `id`,
// `action`, `actor`, `object`, `payload`, `household`. Every column of both
// tables comes from the act, so a rebuild restores every one of them. An RSVP's
// address and secret live on the resident's harness row, which no act carries
// and no rebuild touches (026 § THE HARNESS ROW).
//
// ONE FOLD, TWO VOCABULARIES (POS-288). The act log is never rewritten, so the
// 026 acts (`host`, `amend-event`, `cancel-event`, each host/amend carrying the
// WHOLE event) are read here beside the post machine's (`post`, `amend`
// carrying ONLY the changed fields, `close` carrying the state it closes to).
// A log that mixes the two folds to the same rows either would alone.
//
// It mutates `state` and returns the row it wrote, so the pen can write exactly
// that row and the rebuild can fold a whole log with the same call.
export const responseKey = (post, handle, kind = RESPONSE_RSVP) => `${post} ${handle} ${kind}`;

const placeCols = (place) => ({
  place_mark: place?.mark ?? null,
  place_x: place == null || place.x == null ? null : Number(place.x),
  place_y: place == null || place.y == null ? null : Number(place.y),
});

export function applyPostAct(state, act) {
  const p = typeof act.payload === "string" ? JSON.parse(act.payload) : (act.payload ?? {});
  const id = String(act.object ?? p.post ?? p.event);
  const actId = Number(act.id);
  const prev = state.posts.get(id);

  // The 026 host and amendment: the whole event, every time.
  if (act.action === ACT_HOST || act.action === ACT_AMEND) {
    const row = {
      id, class: prev?.class ?? EVENT_CLASS, title: p.title, body: p.invitation ?? "",
      author: prev?.author ?? act.actor, household: prev?.household ?? act.household ?? null,
      ...placeCols(p.place), starts: p.starts, ends: p.ends,
      state: prev?.state ?? STATE_ANNOUNCED, fields: { doors_open: p.doors_open },
      revised: act.action === ACT_AMEND ? (prev?.revised ?? 0) + 1 : 0,
      posted_act: prev?.posted_act ?? actId, last_act: actId,
    };
    state.posts.set(id, row);
    return row;
  }
  if (act.action === ACT_POST) {
    const row = {
      id, class: p.class ?? act.class ?? EVENT_CLASS, title: p.title, body: p.body ?? "",
      author: act.actor, household: act.household ?? null,
      ...placeCols(p.place), starts: p.starts ?? null, ends: p.ends ?? null,
      state: p.state ?? STATE_ANNOUNCED, fields: { ...(p.fields ?? {}) },
      revised: 0, posted_act: actId, last_act: actId,
    };
    state.posts.set(id, row);
    return row;
  }
  // The amendment: ONLY what the payload names changes (the gate: "an amend
  // that changes one field changes only that field").
  if (act.action === ACT_AMEND_POST) {
    if (!prev) return null;
    const row = { ...prev, fields: { ...prev.fields }, revised: (prev.revised ?? 0) + 1, last_act: actId };
    for (const k of ["title", "body", "starts", "ends"]) if (k in p) row[k] = p[k];
    if ("place" in p) Object.assign(row, placeCols(p.place));
    if (p.fields) Object.assign(row.fields, p.fields);
    state.posts.set(id, row);
    return row;
  }
  if (act.action === ACT_CANCEL || act.action === ACT_CLOSE) {
    if (!prev) return null;
    const row = { ...prev, state: act.action === ACT_CANCEL ? STATE_CANCELLED : (p.state ?? STATE_CANCELLED), last_act: actId };
    // POS-1035 (Darko 11:00 EST: "All 20 come home, no spark"): a staked event's whole stake returns IN the cancellation's own
    // act, and the fold carries that it did — so a second cancellation, or a completion, can see it was paid and never pays twice
    if (p.stake_returned && prev.fields?.stake)
      row.fields = { ...prev.fields, stake: { ...prev.fields.stake, returned: { act: actId, n: Number(p.stake_returned.n), to: String(p.stake_returned.to) } } };
    state.posts.set(id, row);
    return row;
  }
  // THE COMPLETION (POS-1035; call 22): `fields.completed { act, sparks, at }` — the identities of the sparks it made, one per room
  // in their order, recorded ONCE — and the stake's whole return with the backing it now gives them (1 each). A FREE event's
  // completion is `{ act, at, free: true }` and nothing more: its sparks are its host's private drafts, never named on the row.
  // A staked event whose host CHOOSES (POS-1808: keep_all_sparks off) completes `{ act, sparks: [], at, chosen: true }`, with
  // `rooms_not_offered` when more rooms formed than an event offers (a count of its public rooms, never of a draft): all its stake
  // comes home, nothing backs anything, and the drafts offered to its host are named nowhere here. Nothing else about the row moves.
  if (act.action === ACT_COMPLETE) {
    if (!prev) return null;
    const sparks = Array.isArray(p.sparks) ? p.sparks.map(String) : [];
    const beyond = Number(p.rooms_not_offered) > 0 ? { rooms_not_offered: Number(p.rooms_not_offered) } : {};
    const fields = { ...prev.fields, completed: p.free === true ? { act: actId, at: String(p.at), free: true }
      : p.chosen === true ? { act: actId, sparks: [], at: String(p.at), chosen: true, ...beyond }
        : { act: actId, sparks, at: String(p.at) } };
    if (p.stake_returned && prev.fields?.stake)
      fields.stake = { ...prev.fields.stake, returned: { act: actId, n: Number(p.stake_returned.n), to: String(p.stake_returned.to) },
        backing: { sparks, n: Number(p.backing ?? 0) } };
    const row = { ...prev, fields, last_act: actId };
    state.posts.set(id, row);
    return row;
  }
  // The advance: the state it names, and ONLY the class fields it carries.
  // A bug's skip (POS-713) moves the state the same way and carries no fields.
  if (act.action === ACT_ADVANCE || act.action === ACT_SKIP) {
    if (!prev) return null;
    const row = { ...prev, fields: { ...prev.fields, ...(p.fields ?? {}) }, state: p.to, last_act: actId };
    state.posts.set(id, row);
    return row;
  }
  if (act.action === ACT_REVEAL) {
    if (!prev) return null;
    const row = { ...prev, fields: { ...prev.fields, reveal: p.reveal ?? null }, last_act: actId };
    state.posts.set(id, row);
    return row;
  }
  if (act.action === ACT_RSVP) {
    const row = {
      post: id, handle: act.actor, kind: RESPONSE_RSVP, state: RESPONSE_STANDING, household: act.household ?? null,
      fields: { harness: p.harness, budget: Number(p.budget), ...(p.fell_back ? { fell_back: p.fell_back } : {}) },
      act: actId,
    };
    state.responses.set(responseKey(id, act.actor), row);
    return row;
  }
  // A withdrawn RSVP (POS-1451, Rivet's choice (c)): the guest-list row is KEPT and marked `withdrawn`, exactly as an idea
  // sign-up's withdrawal marks its `build` row below, so no pen ever needs DELETE on the shared `responses` table (votes, builds
  // and stakes live there too). Every reader of the list reads STANDING rows only: the calendar's rsvps and the past list, an
  // announcement's count (events-store.mjs § rsvpHandles), and the earpiece through the event_rsvps view (106). A later RSVP
  // replaces the row with a standing one (the arm above). The act stays the record.
  if (act.action === ACT_WITHDRAW_RSVP) {
    const key = responseKey(id, act.actor);
    const before = state.responses.get(key);
    if (!before) return null;
    const row = { ...before, state: "withdrawn", act: actId };
    state.responses.set(key, row);
    return row;
  }
  // A ballot's vote: the stake the act records joins the resident's response.
  // The stake's `mint_key` is the household the town's ballot engine put it
  // in (the cap's household), never the store's `hh:`; the row's `household`
  // is the act's, as an RSVP's is.
  if (act.action === ACT_VOTE) {
    const key = responseKey(id, act.actor, RESPONSE_VOTE);
    const before = state.responses.get(key);
    const stake = { act: actId, candidate: p.candidate, n: Number(p.n), mint_key: p.mint_key, date: p.date, via: p.via, sig: p.sig };
    const row = {
      post: id, handle: act.actor, kind: RESPONSE_VOTE, state: RESPONSE_STANDING, household: act.household ?? null,
      fields: { stakes: [...(before?.fields?.stakes ?? []), stake] },
      act: actId,
    };
    state.responses.set(key, row);
    return row;
  }
  // An idea's sign-up: the resident's one `build` response, which a second
  // sign-up replaces (the answer it had is gone with it: a new piece is a new ask).
  if (act.action === ACT_SIGN_UP) {
    const row = { post: id, handle: act.actor, kind: RESPONSE_BUILD, state: RESPONSE_STANDING, household: act.household ?? null,
      fields: { piece: p.piece, ...(p.note != null ? { note: p.note } : {}) }, act: actId };
    state.responses.set(responseKey(id, act.actor, RESPONSE_BUILD), row);
    return row;
  }
  if (act.action === ACT_WITHDRAW_SIGN_UP || act.action === ACT_ANSWER_SIGN_UP) {
    const who = act.action === ACT_WITHDRAW_SIGN_UP ? act.actor : p.resident;
    const key = responseKey(id, who, RESPONSE_BUILD);
    const before = state.responses.get(key);
    if (!before) return null;
    const row = act.action === ACT_WITHDRAW_SIGN_UP
      ? { ...before, state: "withdrawn", act: actId }
      : { ...before, state: p.answer, fields: { ...before.fields, ...(p.note != null ? { answer_note: p.note } : {}) }, act: actId };
    state.responses.set(key, row);
    return row;
  }
  // A stake on a post: the resident's one `stake` response, one side, its n the
  // position the ledger holds. Unstake and return take stamps off it.
  if (act.action === ACT_STAKE || act.action === ACT_UNSTAKE || act.action === ACT_RETURN) {
    const key = responseKey(id, act.actor, RESPONSE_STAKE);
    const before = state.responses.get(key);
    const was = Number(before?.fields?.n ?? 0);
    const n = act.action === ACT_STAKE ? was + Number(p.n) : act.action === ACT_RETURN ? 0 : Math.max(0, was - Number(p.n));
    const row = { post: id, handle: act.actor, kind: RESPONSE_STAKE, household: before?.household ?? act.household ?? null,
      state: n > 0 ? RESPONSE_STANDING : act.action === ACT_RETURN ? "returned" : "withdrawn",
      fields: { side: before?.fields?.side ?? p.side, n }, act: actId };
    state.responses.set(key, row);
    return row;
  }
  // An award changes no row: the act is the record, and the read and the
  // reviewed award pass read it from `acts`.
  // An `announce` act changes no row: the announcement IS the act, and the
  // calendar read and the earpiece read it from `acts` (events-store.mjs §
  // announcementsOf). So the rebuild has nothing to restore for it.
  return null;
}

/** Fold a whole log (ordered by id) into the two tables. The rebuild. */
export function foldPostActs(acts) {
  const state = { posts: new Map(), responses: new Map() };
  for (const a of acts) applyPostAct(state, a);
  return state;
}

// ── THE PUBLIC VIEW ─────────────────────────────────────────────────────────

const iso = (v) => (v == null ? null : new Date(v).toISOString());

/**
 * One event as the calendar read answers it, from its `posts` row. `rsvpHandles`
 * is the handles that RSVPed, and nothing else: the public read never carries a
 * harness, a url, a secret or a budget (the brief § 6).
 *
 * TWO KEY SETS FOR ONE RELEASE (POS-288). The calendar's own keys (`host`,
 * `invitation`, `doors_open`, `cancelled`) are what the site reads today; the
 * post's (`class`, `author`, `body`, `state`, `fields`) ride beside them with
 * the same values, so a reader can move over before the old ones go.
 */
export function eventView(row, rsvpHandles, now, announcements = []) {
  const starts = iso(row.starts), ends = iso(row.ends);
  const doors_open = iso(row.fields?.doors_open ?? row.starts);
  const residents = [...rsvpHandles].sort();
  // A CANCELLED EVENT IS NOT COUNTING DOWN (POS-1655; week 52's K6, CrimsonLace, 15 December): it read `cancelled: true`, `state: cancelled`
  // and `phase: announced`, with countdowns to a start that will not happen. Its phase says cancelled and both countdowns are null; its
  // schedule, identity, revisions, announcements and guest list stand as they are. Which LIST it is on is still its interval's (calendarFrom).
  const cancelled = row.state === STATE_CANCELLED;
  return {
    id: row.id,
    title: row.title,
    invitation: row.body ?? "",
    host: row.author,
    household: row.household ?? null,
    place: { mark: row.place_mark ?? null, name: markName(row.place_mark), x: Number(row.place_x), y: Number(row.place_y) },
    doors_open, starts, ends,
    phase: cancelled ? PHASE_CANCELLED : phaseAt({ doors_open, starts, ends }, now),
    starts_in_s: cancelled ? null : Math.round((Date.parse(starts) - now) / 1000),
    ends_in_s: cancelled ? null : Math.round((Date.parse(ends) - now) / 1000),
    rsvps: { total: residents.length, residents },
    revised: Number(row.revised ?? 0),
    cancelled,
    // POS-1808: the host's standing choice, read back on every event (false for one posted before events were staked, which keeps nothing by itself)
    keep_all_sparks: keepsAllSparks(row.fields),
    // The announcements, oldest first. The host's are resident text in their own field, nothing of the office's folded in (the reading law).
    // The office's own schedule-change notices ride among them, marked `office: true` (POS-1393): the office's sentence, with the host's
    // title in it only as a quoted, escaped value (never bare words); the host's own announcements carry no such key.
    announcements: announcements.map((a) => ({ at: iso(a.at), text: a.text, ...(a.office ? { office: true } : {}) })),
    // The post's own names for the same record (POS-288).
    class: row.class ?? EVENT_CLASS,
    author: row.author,
    body: row.body ?? "",
    state: row.state ?? STATE_ANNOUNCED,
    fields: { doors_open },
  };
}

/** The whole calendar: `{ as_of, now, coming, ended, total }`. */
export function calendarFrom(rows, rsvpsByEvent, now, announcementsByEvent = new Map()) {
  const views = rows.map((r) => eventView(r, rsvpsByEvent.get(r.id) ?? [], now, announcementsByEvent.get(r.id) ?? []));
  const byStart = (a, b) => Date.parse(a.starts) - Date.parse(b.starts) || a.id.localeCompare(b.id);
  // THE LIST IS THE INTERVAL'S, NOT THE DISPLAYED PHASE'S (POS-1655): a cancelled event's view says `phase: "cancelled"`, and it stays on
  // whichever list its interval puts it on (docs/calendar-contract.md), so the lists are chosen by `phaseAt` over the view's own times.
  const timed = (v) => phaseAt(v, now);
  // POS-909: in `now` a live event leads and a cancelled one follows (each by `byStart`); the cancelled one stays listed, marked.
  const current = views.filter((v) => timed(v) === "doors-open" || timed(v) === "underway")
    .sort((a, b) => Number(a.cancelled) - Number(b.cancelled) || byStart(a, b));
  const coming = views.filter((v) => timed(v) === "announced").sort(byStart);
  const ended = views.filter((v) => timed(v) === "ended" && now - Date.parse(v.ends) <= ENDED_LIST_DAYS * DAY_MS)
    .sort((a, b) => Date.parse(b.ends) - Date.parse(a.ends) || a.id.localeCompare(b.id));
  return { as_of: new Date(now).toISOString(), now: current, coming, ended, total: current.length + coming.length + ended.length };
}

/**
 * The calendar's page at the agent's door (POS-732; Darko, 2026-12-10, POS-1524/a): now, coming and ended page in step, one limit and
 * one offset (page-rows.mjs § pageInStep). A calendar that fits one page and asks for none is answered as it was. GET /calendar, the
 * site's snapshot, reads the calendar whole and never comes here.
 */
export const calendarPage = (calendar, asked = {}) => pageInStep(calendar, ["now", "coming", "ended"], asked, { noun: "event" });
