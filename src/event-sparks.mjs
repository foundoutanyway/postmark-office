// event-sparks.mjs — WHAT AN EVENT LEAVES BEHIND (POS-1035; CORE-70 calls 4, 12, 13, 16, 17, 22, 25; WLD-173's office half).
//
// THE EVIDENCE OF AN EVENT, from the record and nothing else. For an event that has opened its doors, the office answers:
//   · its WINDOW — `fields.doors_open ?? starts` through `ends`, the canonical post's own instants (frozen frame, 16:44Z), never
//     the filing date, a room's started/latest or the current time;
//   · its ROOM — the conversation that formed at the event's place in that window: the say record clustered exactly as the
//     conversations page clusters it (world2/tools/conversations.mjs, one place per settlement, carried across one by CORE-97),
//     scoped to the window, the cluster with a voice within earshot of the place. Its thread is the conversations page's own;
//   · who was THERE — `present`: the households with a PUBLIC act at the place in the window (call 4). Never RSVPs, never who is
//     standing there now, never a guessed membership: the act's own `household`, as the record attributed it when it was taken.
//   · WHO, by name — `participants` (POS-1217, CORE-177): the actors of those same acts, each once, under the canonical `actor` the record
//     kept. Same acts, window, cap-at-now, 60 m and private-draft filter as `present`; never a speaker list (a say is one of the acts, and a
//     walker who never spoke is as there as one who did), never a household's members or RSVPs, never the companion a human stood beside.
// The site reads these; it never works out a room, a window or attendance itself (CORE-82).
//
// THE SPARK'S FRAME (POS-1035-room-spark-frame.md, frozen). A real room's absolute bounds become the record's centred frame —
// `at` the exact midpoint (halves kept), `extent` the exact differences (zero kept) — with no rounding, padding or minimum. With
// NO conversation the frame is the event's place and the ruled 60 m radius (120 × 120, the default and, since POS-1743, the most). A room that cannot be read is NOT "no
// conversation": it is unavailable, and nothing falls back to the radius on its account.

import { spawnSync } from "node:child_process";
import { PEN_CALLERS } from "./pen-caller-labels.mjs"; // POS-1697: this module's pen borrows say whose they are
import { fileURLToPath } from "node:url";
import { frozenEventRooms, writeEventMembership, frameFlagOf, durableLanded, archivedRoomRows, archivedRoomView, composeProbe } from "./durable-rooms.mjs"; // POS-1203: an ended event's rooms, fixed to its own window
import { faultLogged } from "./fault-words.mjs"; // the log's own reader of an error (POS-1203: a failed freeze is logged and never throws)
import * as talk from "../world2/tools/conversations.mjs";
import { PUBLIC_ACTS } from "./world-read-v2.mjs";
import { publicActSql } from "./hearth-public.mjs";
import { importTownTool, isPinStop, pinStopHint } from "./town-tool.mjs"; // POS-994: the town's modules are the office's pinned copies
import { humanHouseOf, speakerFieldsOf } from "./speaker-line.mjs"; // POS-1217: a human's hand is told by the same rule, and presented by the same book, as a conversation's line
import { needsQuoting } from "./world-pins/tools/marks-fold.mjs"; // POS-1710 (WLD-281): the pinned reader's own text selector, the writer's too (mark-record.mjs § fmtVal)
import { keepsAllSparks } from "./events.mjs"; // POS-1808: the host's one switch, read in one place (events.mjs is pure)
import { cancellingHint, hinted, hostingHint, wentRead } from "./unconfirmed.mjs"; // POS-2046

// ── THE HOSTING STAKE (call 22; Darko 11:00 EST and 17:37:45Z) ───────────────
//
// Posting an event stakes EVENT_STAKE of the POSTING RESIDENT'S OWN liquid stamps: firm — below it the act refuses in plain words
// and writes nothing; no clipping, no pooling, no housemate's stamps. The position is the town ledger's own post stake
// (`<host> → stake:post/<event> · 20 · side: for`), reserved until the event is cancelled (all of it comes home, whole, in the
// cancellation's act) or completes (the whole position comes home). At completion the HOST CHOOSES (POS-1808, Darko 2026-12-23:
// "yes"): its rooms' sparks are offered as the host's private drafts and none is backed; with `keep_all_sparks` switched on they
// are all kept instead, each spark's own 1-stamp stake LENT behind it (one room: 19 home, 1 lent).
// Every event posted from here on stakes (no switch: Rivet's final money scope). Events already scheduled when this ships carry no
// stake in their stored row and stay free; a staked event's cancellation and completion always settle its stake.
export const EVENT_STAKE = 20;
export const EVENT_SPARK_BACKING = 1;

/** The hosting receipt's note: the card's order (events.mjs § HOSTING_CARD), for the choice this event stands on. */
export function hostingStakeNote(n, by, keepAll = false) {
  const held = `${n} of ${by}'s stamps are held while this event runs, and all ${n} come home when it ends (or if it is cancelled). `;
  return held + (keepAll
    ? `keep_all_sparks is on: when it ends, each room's spark (up to ${EVENT_SPARKS_MAX}) is kept for you, one of your stamps lent behind each, home again if you take that spark back. Amend keep_all_sparks: false before it ends to choose them yourself.`
    : `When it ends, you choose which of its rooms' sparks to keep (up to ${EVENT_SPARKS_MAX}, offered as your drafts, not the town's canon): each one you keep has one of your stamps lent behind it — keeping one always lends a stamp, on any ground — home again if you take that spark back. Or amend keep_all_sparks: true before it ends to have them all kept for you.`);
}

/**
 * WILL THIS EVENT'S WORDS SURVIVE AS ITS SPARK? (Rivet 18:39Z: representability is checked before a paid host or amend commits,
 * never discovered after 20 stamps are charged.) Its title becomes the spark's headline and its invitation the text its recounting
 * is drawn from (the mapping itself is Wright's Call), each a line of the spark's record: a text that line would not read back
 * whole is refused now, plainly, by field (§ recordLoss), never truncated. A text the reader needs quoted (a line break, a `#`, edge
 * spaces) is not refused: the writer quotes it as one JSON string and it reads back whole (mark-record.mjs § fmtVal, WLD-281,
 * POS-1710). Null when both survive.
 */
export function sparkTextRefusal({ title, body }) {
  for (const [field, v] of [["title", title], ["invitation", body]]) {
    if (v == null || String(v).trim() === "") continue;
    const lost = recordLoss(String(v));
    if (lost) return { code: 422, defect: `this staked event's ${field} would not survive as its spark's record: ${lost}`,
      hint: `an event with a stake ends as a spark, and its ${field} is carried there whole; reword it (nothing was written, no stamp moved)` };
  }
  return null;
}

/** A resident's open post position on one post, folded from ledger entries (`stake`/`unstake`/`return` lines), and whether it was returned. */
export function postPositionOf(entries, post, handle) {
  const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const stakeRe = new RegExp(`^- \\S+ · ${esc(handle)} → stake:post/${esc(post)} · (\\d+) · side: `);
  const outRe = new RegExp(`^- \\S+ · stake:post/${esc(post)} → ${esc(handle)} · (\\d+) · for: (unstake|post-return)`);
  let n = 0, returned = false;
  for (const e of entries ?? []) {
    const line = e?.canonical ?? e;
    let m = stakeRe.exec(line);
    if (m) { n += Number(m[1]); continue; }
    m = outRe.exec(line);
    if (m) { n -= Number(m[1]); if (m[2] === "post-return") returned = true; }
  }
  return { n, returned };
}

/** The spark class's name (WLD-173: `the-town/spark`, extends mark; written `kind: spark`, no `class:` line). */
export const SPARK_CLASS = "spark";

// ── A CLASS'S PROPERTIES, CARRIED BY NAME (WLD-173's office half) ────────────
//
// The mark road picked a class's fields by hand (a bounty's ask, a chest's contents), so a class the World adds — the spark first —
// could not carry its own properties: its record would land without them. `properties: { … }` on leave-mark carries each one BY
// NAME, and only a name the class declares as its own `kind: property` node in the law (world-classes.mjs § classOwnProperties).
// Lists ride as lists, which the record writes in its existing strict-JSON form (mark-record.mjs § fmtVal, as `points` rides).
// A name the class does not declare is refused, never written; the core record's own fields cannot be smuggled in this way.
//
// THE SPARK'S `parent` (Darko 11-14 10:46: "let sparks declare their parent if they want to as a field"; WLD-173 Q3). The maker
// says `parent`; the record stores it as the non-placement property `parent_spark`. It NEVER becomes core `parent:` — the record
// grammar's containment edge, which would read the spark as anchored under its target.

/** Core record fields a class property may never carry (mark-record.mjs § RECORD_FIELDS and DERIVED, and the containment edge). */
export const CORE_FIELDS = Object.freeze(["kind", "by", "tier", "date", "at", "extent", "points", "slot", "value", "class", "ask", "reward",
  "status", "image", "version", "slug", "body", "household", "amend", "stamps", "put_forward", "parent", "parent_id", "id"]);

/**
 * `properties` (the caller's object) → the fields to write, or `{ refused: { code, defect, hint } }`. `own` is the class's own
 * property names (a Set or array). Absent `properties` carries nothing.
 */
export function carriedProperties(klass, properties, own, { spark = klass === SPARK_CLASS } = {}) {
  if (properties === undefined || properties === null) return { fields: {} };
  const no = (defect, hint) => ({ refused: { code: 422, defect, hint } });
  if (typeof properties !== "object" || Array.isArray(properties)) return no("properties is an object of the class's own properties, by name", "properties: { <name>: <value>, … }");
  const names = new Set(own ?? []);
  const given = { ...properties };
  // `spark` is the World's answer for this class (world.mjs § sparkByWorld), handed in; the name alone is the default for a caller with none
  if (spark && given.parent !== undefined) {
    if (given.parent_spark !== undefined) return no("parent and parent_spark name the same link", "send parent: \"<by>/<slug>\" — the record stores it as parent_spark");
    given.parent_spark = given.parent;
    delete given.parent;
  }
  const fields = {};
  for (const [k, v] of Object.entries(given)) {
    if (CORE_FIELDS.includes(k))
      return no(`${k} is the record's own field, not a property of ${klass}`, k === "parent" ? "a mark's parent is its containment; a spark's own link is properties.parent" : "send it as itself, outside properties");
    if (!names.has(k))
      return no(`class ${klass} has no property "${k}"`, names.size ? `its own properties: ${[...names].sort().join(", ")}` : `class ${klass} declares no properties of its own in the law`);
    if (v === undefined || v === null || v === "") continue; // nothing to write: the record writes no empty line (mark-record § markRecord)
    const lost = recordLoss(v);
    if (lost) return no(`properties.${k} would not read back whole from the town's record: ${lost}`, recordLossHint(k, lost, v));
    fields[k] = v;
  }
  return { fields };
}

/**
 * WHAT ONE RECORD LINE CANNOT CARRY (the WLD-173 Q2 round trip, measured against the World's own reader, marks-fold.mjs §
 * parseRecord, which this office's writer feeds through mark-record.mjs § fmtVal). A text the pinned reader's `needsQuoting` names
 * (a line break, a `#`, edge spaces, or a text that is itself a quoted value the reader decodes) is written as one JSON string and
 * read back whole (WLD-281, POS-1710), so it is carried, whatever else it looks like. Any other string is written bare, so the
 * reader would read a number-shaped string as a number and try a `{`/`[`-led string as JSON. A list or object is written as strict
 * JSON and reads back whole — unless a `#` inside it is cut as a comment. Returns the reason, or null when the value round-trips.
 * Refused at the door, never written to be lost silently (WLD-41's rule). Until 2026-12-18 a text with a line break, a `#` or edge
 * spaces was refused here too (LOSS_LINE_BREAK, LOSS_HASH, LOSS_SPACES), because the World's reader could not give it back.
 */
export const LOSS_LINE_BREAK = "a line break ends the field";
export const LOSS_HASH = "a # is read as the start of a comment, and everything after it is lost";
export const LOSS_SPACES = "leading or trailing spaces are trimmed";

export function recordLoss(v) {
  // a number survives only in the spelling the reader turns back into one (no exponent, no NaN/Infinity); the reader never
  // makes a boolean, so true/false would come back as text
  if (typeof v === "number") return /^-?\d+(\.\d+)?$/.test(String(v)) ? null : `${String(v)} is not read back as the same number`;
  if (typeof v === "boolean") return "a true/false is read back as text";
  if (typeof v === "string") {
    if (needsQuoting(v)) return null; // written as one JSON string and read back whole (WLD-281; mark-record.mjs § fmtVal)
    // a text written bare: its losses. The first three cannot fire under WLD-281's reader (needsQuoting names each), and stay as
    // the bare spelling's own losses, so the guard keeps meeting the reader it is pinned to
    if (/[\r\n]/.test(v)) return LOSS_LINE_BREAK;
    if (v.includes("#")) return LOSS_HASH;
    if (v !== v.trim()) return LOSS_SPACES;
    if (/^-?\d+(\.\d+)?$/.test(v)) return "a number-shaped text is read back as a number";
    if (v.startsWith("{")) return "a text that starts with { is read back as a structure";
    // a `[`-led text is kept as text unless it parses as a list, or ends with `]` (then the World's lint calls the line lossy)
    if (v.startsWith("[") && (v.endsWith("]") || (() => { try { JSON.parse(v); return true; } catch { return false; } })()))
      return "a text in [ … ] is read back as a list, or refused by the World's lint";
    return null;
  }
  const json = JSON.stringify(v);
  if (json === undefined) return "it is not a value the record can write";
  if (json.includes("#")) return "a # inside it is read as the start of a comment, and the rest of the line is lost";
  return null;
}

/**
 * WHAT TO DO ABOUT IT, IN A RESIDENT'S WORDS (POS-1583 part 3). Under the reader this office pins since POS-1710 (WLD-281), a
 * text's line breaks, its `#` and its outer spaces are written as one JSON string and read back whole, so recordLoss names none of
 * these three any more and the door never reaches the specific hints below; they stay for the bare spelling's losses, should a
 * pinned reader ever read them bare again. Until 2026-12-18 the World's reader (marks-fold.mjs § parseRecord) cut a line at its
 * first `#`, ended a field at a line break and trimmed the value, and this hint told a resident plainly what to send instead.
 * The law puts no cap on a recounting ("No length, age or span cap is ruled beyond the headline's", World LOGOS/classes.md §
 * The spark); this is the store's limit, said as one. `lost` is recordLoss's own reason; any other reason keeps the general hint.
 *
 * EVERY CAUSE, IN ONE HINT. recordLoss names only the first reason (the defect keeps it, unchanged); the hint reads the text `v` for
 * all three, so a resident fixes them in one send. A `#` inside a web address is its fragment: the address works without the `#`
 * and what follows it, while deleting the `#` alone would glue the fragment on and point the link somewhere else.
 */
export const RECOUNTING_ONE_LINE = "a recounting is kept as one line for now: join your paragraphs with a space or a ¶";
const ADDRESS_FRAGMENT = /(https?:\/\/[^\s#]*)#\S*/g;
export function recordLossHint(field, lost, v) {
  if (![LOSS_LINE_BREAK, LOSS_HASH, LOSS_SPACES].includes(lost) || typeof v !== "string") {
    return "the record is one line per field (the World's marks-fold.mjs § parseRecord); send the value in a form that line keeps, or leave it out";
  }
  const parts = [];
  if (/[\r\n]/.test(v)) parts.push(field === "recounting" ? RECOUNTING_ONE_LINE : `${field} is kept as one line for now: join its lines with a space`);
  if (v.includes("#")) {
    const inAddress = new RegExp(ADDRESS_FRAGMENT.source).test(v);
    const elsewhere = v.replace(ADDRESS_FRAGMENT, "$1").includes("#");
    const address = "in an address, leave off the # and everything after it in that address";
    parts.push(`${field} can't keep a # for now: ${inAddress && elsewhere ? `${address}, and leave out any other #` : inAddress ? address : "leave out the #"}`);
  }
  if (v !== v.trim()) parts.push(`take the spaces off the start and end of ${field}`);
  return parts.join("; ");
}

/**
 * The no-conversation extent when nobody names one (WLD-173 Q1, Darko 09:37 EST: "60 radius (base earshot)"), 120 × 120. Since POS-1743/v
 * (Darko, 2026-12-20: "as small as the moment it remembers … with 120 m as the most it can be, not the only size") it is the default and
 * the most, no longer the only size: a maker may name a smaller one (§ placeFrame). Whether a size is lawful is the World's to say (its
 * tools/spark.mjs § sparkProblems, read off the class's own radius), never this number's.
 */
export const SPARK_RADIUS_M = 60;
/** How near the event's place a public act must be to count as there, and a room's voice to be the event's room: earshot. */
export const EVENT_PLACE_M = 60;
/** The in-world public acts that show a household was there (world-read-v2.mjs § PUBLIC_ACTS). An RSVP is not among them. */
export const PRESENCE_ACTS = Object.freeze(Object.keys(PUBLIC_ACTS));

const iso = (ms) => new Date(ms).toISOString();
const ms = (v) => (v instanceof Date ? v.getTime() : Date.parse(v));

/** The event's canonical window, `[doors_open ?? starts, ends]`, from a posts row (events-store.mjs § rowOf) or an event view. */
export function eventWindow(event) {
  const from = ms(event?.fields?.doors_open ?? event?.doors_open ?? event?.starts);
  const to = ms(event?.ends);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return { from, to };
}

/**
 * POS-1203: FIX AN ENDED EVENT'S ROOMS TO ITS OWN WINDOW (durable-rooms.mjs § writeEventMembership). `collect` is what eventEvidence handed beside the
 * evidence: the rooms as they stood at the window's end, each with the says it held up to then and whether each fell inside the window. INSERT only and
 * idempotent: an event already fixed is left exactly as it is. BEST EFFORT BY DESIGN: it answers `{ froze, ... }` and never throws, because an event's
 * completion, its sparks and its stake must not wait on this record (CORE-170: "durability should not silently change completion/stake timing"); an event
 * this misses is fixed by world2/tools/replay-rooms.mjs, which finds every ended event with no membership.
 */
export async function freezeEventRooms(row, collect, { env = process.env, source = "live" } = {}) {
  const m = collect?.membership;
  if (!m) return { froze: false, why: "nothing to fix (not ended, already fixed, or its rooms cannot be told)" };
  try {
    const pen = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.eventSparks);
    const rooms = m.rooms.map(({ frame, frame_flag, ...header }) => ({ id: header.id, header, frame, frame_flag, says: m.members.find((x) => x.id === header.id)?.says ?? [] }));
    const out = await pen.officeWrite((client) => writeEventMembership(client, {
      eventId: row.id, window: m.window, unplaced: m.unplaced, source, rooms,
      basis: "the rooms with a say spoken inside the event's window within earshot of its place (event-sparks.mjs § eventRoomFrom), as they stood at the window's end; the says each held up to then",
    }), { env });
    return { froze: true, ...out };
  } catch (e) {
    return { froze: false, error: faultLogged(`event ${row?.id} could not have its rooms fixed to its window (the replay catches up)`, e) };
  }
}

/** The frozen frame of a real room (`thread.extent` is absolute, rounded-metre bounds): exact midpoint and differences. */
export function roomFrame(thread) {
  const { x0, y0, x1, y1 } = thread.extent;
  return { room: thread.id, at: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, extent: { w: x1 - x0, h: y1 - y0 } };
}

/** A room as an event lists it: its header, its frozen frame and, ONLY when its bounds look wrong, the flag (a report for judgment, never a repair). */
export function roomWithFrame(thread) {
  const { frame_flag: stored, frame: _f, ...header } = thread;
  const flag = stored ?? frameFlagOf(header.extent?.span_m);
  return { ...header, frame: roomFrame(header), ...(flag ? { frame_flag: flag } : {}) };
}

/**
 * The frame with no conversation: the maker's resolved place (an event's canonical place) and the extent the maker names (POS-1743),
 * or, naming none, the 60 m radius's 120 × 120. The extent is carried as given, never rounded, clamped or enlarged: the World judges it.
 */
export function placeFrame(place, extent = null) {
  return { at: { x: Number(place.x), y: Number(place.y) },
    extent: extent ? { w: extent.w, h: extent.h } : { w: 2 * SPARK_RADIUS_M, h: 2 * SPARK_RADIUS_M } };
}

const near = (p, place, m = EVENT_PLACE_M) => Math.hypot(p.x - place.x, p.y - place.y) <= m;

/**
 * THE ROOMS, from voices already read off the record. `voices` are `voiceRecords` voices (each with `at` ms, `x`, `y`): the record as
 * the conversations page reads it, up to the instant asked; `edges` the published settlements (ms). Pure, so the read and the tick
 * resolve the same rooms from the same rows. Returns `{ rooms: [thread…], history, note? }` — `history: "unavailable"` when the window
 * opens before the oldest settlement this office knows, since then a voice's settlement (and so its room) cannot be told; that is
 * never read as no conversation.
 *
 * THE PAGE'S OWN ROOMS (POS-1035 × CORE-97 parity): the rooms are clustered exactly as the conversations page clusters the record —
 * every voice from the oldest published settlement on, one continuation rule (talk.roomsOf → hearing-window § roomOpen: a room
 * carries across a settlement while anyone speaks in the hour after it) — and then the event's are picked out. So a room that began
 * before the doors, or that carried across a settlement into the window, is the event's under the SAME id the page, `?room=`, its
 * circles and their sparks' `rooms` name it by — never a second id made from the window's slice of it.
 */
export function eventRoomFrom(voices, { window, place, edges = [], earshotM = talk.SAY_DIAL_SPEC.earshot_m[0] }) {
  const marks = [...edges].filter(Number.isFinite).sort((a, b) => a - b);
  if (marks.length && window.from < marks[0])
    return { rooms: [], history: "unavailable",
      note: `the event's window opens before the oldest settlement this office has read (${iso(marks[0])}), so the rooms its talk formed cannot be told — this is not evidence that nobody spoke` };
  // the page's grouping: a voice older than the oldest published settlement has no known epoch, and is not grouped (as the page says)
  const grouped = voices.filter((v) => v.at <= window.to && (!marks.length || v.at >= marks[0]));
  // POS-1185: the page's own rooms are the says that name them (rooms.mjs § roomsOf, through the record's module): a say's room was
  // decided when it was spoken, so two rooms at an event stay two (each its own spark), and the slice up to the window's end names
  // every room exactly as the page does.
  const clusters = talk.roomsOf(grouped, { earshotM, boundaries: marks });
  // PLACE MEMBERSHIP is the office's existing rule for "the conversation at a point" (voices.mjs § openConversationAt): a room
  // with a voice within earshot of the point — here, a voice spoken inside the event's window. EVERY such room is the event's
  // (Darko via Wright 18:46:13Z, "All of them, combined"): none is ranked or chosen, and they are listed in the order they started.
  const inWindow = (v) => v.at >= window.from && v.at <= window.to;
  const here = clusters.filter((c) => c.voices.some((v) => inWindow(v) && near(v, place, earshotM))).sort((a, b) => a.voices[0].at - b.voices[0].at);
  // the conversations page's own thread header (its id, bounds, participants, counts); its lines are the circle reads' to serve
  const header = (c) => { const { voices: _lines, ...thread } = talk.threadOf(c, { live: false, voiceCap: 1 }); return thread; };
  // POS-1203: the says each of these rooms held up to the window's end (`grouped` stops at it), and whether each fell inside the window. This is
  // what an ended event FIXES (durable-rooms.mjs § writeEventMembership): later talk in a room that carried on is never in it. Not part of the
  // event's public evidence, so it rides beside it (eventEvidence's `collect`), never in it.
  const members = here.map((c) => ({ id: header(c).id, says: c.voices.map((v) => ({ act_id: Number(v.act_id), in_window: inWindow(v) })) }));
  return { rooms: here.map(header), history: "complete", members,
    ...(marks.length ? {} : { settlement_note: "no settlement could be read, so the window's talk is grouped as one settlement" }) };
}

/** Who was there: the distinct households of `rows` (public acts, each placed `{x, y}` and attributed) at the place in the window. */
export function presentFrom(rows, { window, place }) {
  const out = new Set();
  for (const r of rows) {
    const t = ms(r.at);
    if (!r.household || !Number.isFinite(t) || t < window.from || t > window.to) continue;
    if (!r.point || !near(r.point, place)) continue;
    out.add(String(r.household));
  }
  return [...out].sort();
}

/**
 * POS-1217 (CORE-177): who was there, by the actor the record kept. The distinct `actor`s of `rows` (the same public acts, each placed
 * `{x, y}`, attributed to a household and read through the same window and 60 m as `presentFrom`), each once, sorted by handle:
 * `{ handle, household, human? }`.
 *   · `handle`    the act's canonical actor, byte for byte: a resident's own handle, or a human's own hand (`human-of-<house>`).
 *   · `household` the household the FIRST qualifying act of that actor was attributed to (the same attribution `present` reads).
 *   · `human`     true on a human's own hand (the one rule that tells it, speaker-line.mjs § humanHouseOf), absent on a resident.
 * Never the companion a human stood beside (`payload.stood_with` lends standing, not authorship: it is not read here), never a household's
 * members or RSVPs, never a guess from the household: an act with no recorded actor lists no one (its household still reads in `present`).
 */
export function participantsFrom(rows, { window, place }) {
  const seen = new Map();
  for (const r of rows) {
    const t = ms(r.at);
    if (!r.household || !Number.isFinite(t) || t < window.from || t > window.to) continue;
    if (!r.point || !near(r.point, place)) continue;
    if (typeof r.actor !== "string" || r.actor.trim() === "" || seen.has(r.actor)) continue;
    seen.set(r.actor, { handle: r.actor, household: String(r.household), ...(humanHouseOf(r.actor) ? { human: true } : {}) });
  }
  return [...seen.values()].sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));
}

/**
 * A human's own hand, told as a conversation's line tells it (speaker-line.mjs § speakerFieldsOf over the public book): `speaker`,
 * `town_name`, `pronouns`, `house`, `house_slug`, and only what that house's PUBLIC profile holds. A resident's entry is untouched
 * (CORE-178 owns how a resident is drawn). With no book (the registry could not be read) or no such house a human gains nothing and
 * keeps the canonical handle: unknown, never guessed. Never `beside`: the shoulder a human spoke on is not an attendee.
 */
export function presentParticipants(participants, book) {
  return participants.map((p) => (p.human ? { ...p, ...speakerFieldsOf(p.handle, book) } : p));
}

/**
 * THE EVIDENCE, in two halves so a held connection never carries the composition (POS-1203; the pen's idle-in-transaction bound is 30 s, and grouping history is CPU):
 *   · `eventEvidenceInputs(client, event, …)` is QUERIES ONLY: the fixed record, the says nobody has fixed, the marks, the presence acts, the fixed closed rooms of the window.
 *   · `composeEventEvidence(inputs, { collect })` is PURE: voices, rooms (the one grouping, rooms.mjs § roomsOf), the merge with the fixed rooms, the answer.
 * A caller that holds the pen asks the first inside its lease and the second after it is released. `eventEvidence(client, …)` is both, for a caller with no lease to release.
 *
 * WHAT IS READ. An event whose own window was fixed answers from that record. Otherwise (an event still on, or one that ended and is not yet fixed) the fixed
 * CLOSED rooms with a say in the window near its place come from the archive, each as the room stood at the window's end (a room that carried on later is cut back to
 * it: the late-talk control), and only the says no fixed room holds are grouped (the open and carried portion, and any closed room not yet fixed), so the closed history is
 * never reclustered per read. With no archive (103 not landed) everything is derived, as before. `sayRows` may be handed in already read (the producer reads the unfixed says once for
 * every event), with `archive` saying whether they are only the unfixed ones.
 */
export async function eventEvidenceInputs(client, event, { now = Date.now(), edges = [], sayRows: given = null, archive: archiveGiven = null } = {}) {
  const window = eventWindow(event);
  if (!window) return null;
  const place = { x: Number(event.place_x), y: Number(event.place_y) };
  const until = Math.min(window.to, now);
  if (until < window.from) return null; // doors not open yet: nothing to tell
  const scoped = { from: window.from, to: until };
  // POS-1203: an ENDED event whose rooms were fixed to its own window answers from that record, whatever the settlements this office has read
  // since. A stored window that is not the event's window now (an amended event) is not used.
  const fixed = until === window.to ? await frozenEventRooms(client, event.id) : null;
  const useFixed = fixed && fixed.window.from === window.from && fixed.window.to === window.to ? fixed : null;
  const oldest = [...edges].filter(Number.isFinite).sort((a, b) => a - b)[0];
  const archive = !useFixed && (archiveGiven ?? await durableLanded(client));
  let sayRows = [];
  if (!useFixed) {
    sayRows = given
      ? given.filter((r) => ms(r.at) <= scoped.to && (!Number.isFinite(oldest) || ms(r.at) >= oldest))
      : (await client.query(`SELECT id, at, actor, action, at_anchor, at_dx, at_dy, payload FROM acts
                   WHERE action = ANY($1) AND at <= $2 ${Number.isFinite(oldest) ? "AND at >= $3" : ""}
                   ${archive ? "AND NOT EXISTS (SELECT 1 FROM durable_room_says d WHERE d.act_id = acts.id)" : ""} ${talk.VOICE_ORDER_SQL}`,
        [talk.VOICE_ACTIONS, iso(scoped.to), ...(Number.isFinite(oldest) ? [iso(oldest)] : [])])).rows;
  }
  const { rows: markRows } = await client.query(talk.ANCHOR_MARKS_SQL);
  const { rows: actRows } = await client.query(`SELECT id, at, actor, action, household, at_anchor, at_dx, at_dy FROM acts
                   WHERE action = ANY($1) AND household IS NOT NULL AND at >= $2 AND at <= $3 AND ${publicActSql()}
                   ORDER BY at, id`, [PRESENCE_ACTS, iso(scoped.from), iso(scoped.to)]);
  const archived = archive ? await archivedRoomRows(client, { from: scoped.from, to: scoped.to, place, earshotM: talk.SAY_DIAL_SPEC.earshot_m[0], withSays: until === window.to }) : { rooms: [], says: new Map() };
  return { event, window, place, until, scoped, edges, useFixed, sayRows, markRows, actRows, archived };
}

export function composeEventEvidence(inputs, { collect = null } = {}) {
  composeProbe.hook?.("event");
  const { window, place, until, scoped, edges, useFixed, sayRows, markRows, actRows, archived } = inputs;
  const centres = talk.anchorCentres(markRows);
  const centreOf = (id) => centres.get(id) ?? null;
  // WLD-74: a say spoken inside a dungeon room is not on a public read, and so not in an event's public room either
  const spoken = sayRows.filter((r) => !(r.payload?.room ?? r.payload?.payload?.room));
  const { voices, unplaced } = talk.voiceRecords(spoken, { centreOf, strict: false });
  // POS-1203: the fixed record stands in for the derivation (same fields, same order); otherwise the derivation, as it always was
  const found = useFixed ? { rooms: useFixed.rooms.map(({ frame: _f, ...header }) => header), history: "complete" } : eventRoomFrom(voices, { window: scoped, place, edges });
  if (!useFixed && found.history === "complete" && archived.rooms.length) {
    // the fixed closed rooms with a say in the window near the place, as they stood at its end, joined with the derived ones in the order the rooms began
    const views = archived.rooms.map((r) => archivedRoomView(r, archived.says.get(r.id), scoped));
    found.rooms = [...views.map((v) => v.header), ...found.rooms].sort((a, b) => Date.parse(a.started) - Date.parse(b.started) || (a.id < b.id ? -1 : 1));
    found.members = [...views.map((v) => ({ id: v.header.id, says: v.members })), ...(found.members ?? [])];
  }
  // the says this read could not place, counted for the event's own window (the read reaches further back, for the rooms' sake)
  const windowActs = new Set(spoken.filter((r) => ms(r.at) >= scoped.from && ms(r.at) <= scoped.to).map((r) => String(r.id)));
  const unplacedInWindow = useFixed ? useFixed.unplaced_says : unplaced.filter((u) => windowActs.has(String(u.act_id))).length;
  // POS-1203: what an ended event FIXES (durable-rooms.mjs § writeEventMembership) rides beside the evidence, never in it: the public envelope is unchanged
  if (collect && !useFixed && until === window.to && found.history === "complete") {
    collect.membership = { window, unplaced: unplacedInWindow, members: found.members ?? [], rooms: found.rooms.map(roomWithFrame) };
  }
  const placed = actRows.map((r) => ({ ...r, point: talk.composeAnchor({ anchor: r.at_anchor, dx: r.at_dx, dy: r.at_dy }, centreOf) }));
  const present = presentFrom(placed, { window: scoped, place });
  const participants = participantsFrom(placed, { window: scoped, place });
  const complete = until === window.to;
  return {
    window: { from: iso(window.from), to: iso(window.to), ...(complete ? {} : { as_of: iso(until) }) },
    complete,
    // every room of the event, in the order it started, each with its own frozen frame — the whole public coverage, whatever the
    // automatic spark makes of it (v1 makes one only for a single room; several stay listed here, never silently dropped)
    rooms: found.rooms.map(roomWithFrame),
    room_history: found.history,
    ...(found.note ? { room_note: found.note } : {}),
    present,
    present_basis: `households with a public act (${PRESENCE_ACTS.join(", ")}) within ${EVENT_PLACE_M} m of the event's place inside its window — never RSVPs, never who is there now`,
    participants,
    participants_basis: `the actors of those same acts, each once, by the handle the record kept (a human's own hand is the human's, never the resident they stood beside) — never RSVPs, never a household's members, never who is there now; an act with no recorded actor lists no one`,
    ...(unplacedInWindow ? { unplaced_says: unplacedInWindow } : {}),
  };
}

/** Both halves, for a caller holding no lease (the replay's own connection; tests). */
export async function eventEvidence(client, event, opts = {}) {
  const inputs = await eventEvidenceInputs(client, event, opts);
  return inputs ? composeEventEvidence(inputs, { collect: opts.collect ?? null }) : null;
}

/** The pen's way: the inputs inside ONE short read lease, released; the composition after it. */
export async function eventEvidenceReleased(pen, event, { now, edges, collect = null, env = process.env }) {
  const inputs = await pen.officeRead((q) => eventEvidenceInputs(q, event, { now, edges }), { env, by: "eventEvidence" });
  return inputs ? composeEventEvidence(inputs, { collect }) : null;
}

// ── THE SPARK, AS THE SITE READS IT (POS-1035 → CORE-82: identity, accepted children, picture and credit) ──
//
// ACCEPTANCE IS THE STORE'S, not a classifier's: a spark is accepted when it stands in `marks` (its claim locked through ordinary
// acceptance; status 'standing'). A pending, refused or retracted claim is not, and a draft is the household's own. So the gallery
// and a circle's children are read from standing marks only. CREDIT is the maker — the mark's own `by` (owner) and household; the
// PICTURE is the spark's own `picture` property, as the maker gave it; with none, the mark's own `image` (the core mark field a
// picture arrives in through the album's door, POS-1598, and every door writes a new picture to since POS-1630), carried as it
// stands; with neither, there is no picture. A legacy `picture` already written is read as it is, never rewritten. Nothing else is
// inferred: a property absent is absent.
// THE SPINE (WLD-173, Darko 10:46): a spark stands under every circle on its `circle_path`; `on` is the circle it ties to (the
// path's end), `below` every deeper one. Its own `parent_spark` link is shown as itself and never moves it in the tree.

// ── A SPARK'S ROOM, SPELLED IN ONE PLACE ─────────────────────────────────────
//
// Each spark binds ONE room. The canonical field is World's `rooms`: a strict JSON array of room ids, at most one, absent for a
// standalone spark (WLD-173-v1; POS-1035-CORE-82-v1-contract §4, Rivet 04:39Z) — read by World's own roomsOf/roomsPlace. No scalar
// `room`, no alias: spelled here and only here.
export const SPARK_ROOM_FIELD = "rooms";
export const sparkRoomProperty = (id) => ({ rooms: [String(id)] });
export const SPARK_ROOM_IN_SQL = "jsonb_typeof(data->'rooms') = 'array' AND data->'rooms' ?| $1::text[]";

export const STANDING_SPARKS_SQL ="SELECT slug, owner, household, body, locked_window, data FROM marks WHERE kind = 'spark' AND status = 'standing'";

/** One accepted spark as the site reads it: its id, the maker's credit, its words, its place, its time and its own properties. */
export function sparkView(m) {
  const d = m?.data && typeof m.data === "object" ? m.data : {};
  const has = (k) => !(d[k] === undefined || d[k] === null || d[k] === "");
  const pick = (k) => (has(k) ? { [k]: d[k] } : {});
  return {
    id: m.slug,
    credit: { by: m.owner ?? d.by ?? null, household: m.household ?? d.household ?? null },
    body: m.body ?? null,
    accepted: true,
    ...(m.locked_window != null ? { accepted_window: Number(m.locked_window) } : {}),
    ...(has("picture") ? pick("picture") : has("image") ? { picture: d.image } : {}), ...pick("image_prompt"), ...pick("recounting"),
    ...pick("experienced_at"), ...pick("experienced_until"),
    ...pick(SPARK_ROOM_FIELD), ...pick("event"), ...pick("circle"), ...pick("circle_path"), ...pick("acts"), ...pick("present"),
    ...(d.parent_spark ? { own_link: d.parent_spark } : {}),
  };
}

/** The accepted sparks under one circle, by the spine: `on` it (its path ends there) and `below` it (deeper on its path). */
export function sparksOfCircle(standing, circleId) {
  const on = [], below = [];
  for (const m of standing ?? []) {
    const path = Array.isArray(m?.data?.circle_path) ? m.data.circle_path.map(Number) : null;
    if (!path || !path.includes(Number(circleId))) continue;
    (path.at(-1) === Number(circleId) ? on : below).push(sparkView(m));
  }
  return { on, below };
}

/** The accepted sparks under a circle, read from the store (`q` is a client or pool): standing marks whose path names it. */
export async function acceptedSparksOfCircle(q, circleId) {
  const { rows } = await q.query(`${STANDING_SPARKS_SQL} AND data->'circle_path' @> $1::jsonb`, [JSON.stringify([Number(circleId)])]);
  return sparksOfCircle(rows, circleId);
}

/** The public spark ids an event's completion recorded (`fields.completed.sparks`), in its order; none for a free event's drafts. */
export function eventSparkIds(row) {
  const ids = row?.fields?.completed?.sparks;
  return Array.isArray(ids) ? ids.map(String) : [];
}

/**
 * An event's own sparks, by the identities its completion recorded (`fields.completed.sparks`, one per room, in the rooms' start
 * order): each accepted (standing) with its view, or `{ id, accepted: false, status }` while its claim waits on acceptance (or was
 * refused). Empty before the event completes — and always for a free event (Wright 05:35Z): its sparks start as its host's
 * drafts and are never named here; one published is an ordinary spark, in the gallery by its room or circle. The whole
 * recorded collection, never a first or chosen one.
 */
export async function eventSparksOf(q, row) {
  const ids = eventSparkIds(row);
  if (!ids.length) return [];
  const { rows: standing } = await q.query(`${STANDING_SPARKS_SQL} AND slug = ANY($1::text[])`, [ids]);
  const { rows: claimed } = await q.query(
    `SELECT DISTINCT ON (slug) slug, status FROM claims WHERE slug = ANY($1::text[]) AND status <> 'draft' ORDER BY slug, submitted_at DESC`, [ids]);
  const accepted = new Map(standing.map((m) => [String(m.slug), m]));
  const waiting = new Map(claimed.map((c) => [String(c.slug), c.status]));
  return ids.map((id) => accepted.has(id) ? sparkView(accepted.get(id)) : { id, accepted: false, status: waiting.get(id) ?? "unknown" });
}

/**
 * THE EVENT'S GALLERY (POS-1035 → CORE-82, Facet via Rivet 20:03Z): every ACCEPTED spark across every room the event bound,
 * beside its own (`evidence.sparks`, never repeated here: every one of the event's roots is left out). Membership is the World's
 * spine for an event's spark — every circle spark in any of its rooms (tools/spark.mjs § sparkChildren) — and acceptance is the
 * store's: a standing mark. So: the standing sparks whose room is one of the event's, in the order they were accepted. Coverage
 * is literal, every room the event formed (beyond the automatic cap too):
 *   · `{ rooms: [the room ids covered], sparks: [spark…] }` — an empty `sparks` is KNOWN none in those rooms (no rooms: none);
 *
 * A SPARK MAY NAME ITS EVENT (POS-1204, Darko CORE-163/d 2026-11-23 19:25 EST: "yes", so a picture joins the album without a conversation;
 * Wright 2026-11-24 01:20Z: a known event that has ENDED is allowed, "a picture that arrives later still joins the album"). The gallery is
 * the UNION of the standing sparks that name this event (`data.event`, the World's own `event` property) and the room-derived ones, each
 * once (one query, one OR: a spark that does both appears once), in the order accepted, with the same root exclusion. It needs no room, so
 * an event with none still shows its named sparks. It changes neither the event's fixed rooms, nor when its sparks are made, nor its stake:
 * `rooms` stays exactly the rooms the event formed. `event` is the event's id, passed by the one-event read.
 *   · `gallery: null` with `gallery_note` — the rooms cannot be told (unknown history), so neither can the gallery.
 * While the event is still on, the rooms covered are those so far (`window.as_of`).
 */
export async function eventGalleryOf(q, evidence, { roots = [], event = null } = {}) {
  if (evidence?.room_history !== "complete")
    return { gallery: null, gallery_note: "the event's rooms cannot be told (its window opens before the settlements this office has read), so neither can its gallery — unknown, not none" };
  const rooms = evidence.rooms.map((r) => String(r.id));
  const named = event == null ? null : String(event);
  // no rooms and no event named: known none, nothing to ask (as before)
  if (!rooms.length && named === null) return { gallery: { rooms: [], sparks: [] } };
  const { rows } = await q.query(
    `${STANDING_SPARKS_SQL} AND (${SPARK_ROOM_IN_SQL} OR data->>'event' = $3::text) AND NOT (slug = ANY($2::text[])) ORDER BY locked_window, slug`,
    [rooms, [...(roots ?? [])].map(String), named]);
  return { gallery: { rooms, sparks: rows.map(sparkView) } };
}

// ── THE EXECUTOR (POS-1035): the hosting stake and its whole return, under the town lock ──
//
// Spawned by the doors (events-store.mjs § viaStakeExec) through execUnderTownLock, as every office act that signs a ledger line
// is (parcel-room-exec.mjs, stake-exec.mjs): the town lock is held, the clone is fresh, and penTransaction puts the ledger back
// if anything after the signature fails. The line is signed first, then ONE store transaction writes the act, the row and the
// ledger's landing together (stamp-lines.mjs § landPlannedVia) — the ballot stake's own order (ballots-store.mjs § stakeInStore).

const refusal = (code, defect, hint) => ({ error: { code, defect, hint } });

/**
 * THE MINT'S OWN ARRIVAL PREDICATE, asked as the mint asks it (deploy/office-keep.sh § the mint pass: tools/stamp-verify-owed.mjs
 * over the town clone, with the tick's registry when it has one): the town's verifier, where "mints owed" and "settlement owed"
 * are not red. Not a second verifier — the same call. Answers true when the ledger is red. As in the mint, the verifier names the
 * line itself, to the journal (its output goes to this process's stderr), and no answer carries its words.
 * The town's appendSigned does not check this itself (it parses, seals and signs), so the boundary asks before it signs.
 */
export function ledgerArrivalRed(clone, { registry = null } = {}) {
  const tool = fileURLToPath(new URL("../tools/stamp-verify-owed.mjs", import.meta.url));
  return spawnSync(process.execPath, [tool, "--repo", clone, ...(registry ? ["--registry", registry] : [])], { stdio: ["ignore", 2, 2] }).status !== 0;
}
// a PIN STOP (POS-994: the clone's town code is not the copy the office reviewed) is the step stopping by name, nothing written
const asAnswer = (e) => {
  if (isPinStop(e)) return { error: { code: 503, reason: "town-pin-mismatch", defect: "town-pin-mismatch", hint: pinStopHint(e) } };
  if (e?.code && e?.defect) return refusal(e.code, e.defect, e.hint);
  throw e;
};

/** An act's answer with its own words for a landing that is not known (unconfirmed.mjs); any other answer as it is. */
const answerHinted = (a, hint) => (a?.error ? { ...a, error: hinted(a.error, hint) } : a);

/** The town's engine and the ledger as it stands, for one act under the lock. */
async function ledgerOf(clone) {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const mint = await importTownTool(clone, "stamp-mint.mjs");
  // the ballot module stays optional as before — but a pin stop is never swallowed: the step stops by name
  const ballot = await importTownTool(clone, "ballot.mjs").catch((e) => { if (isPinStop(e)) throw e; return null; });
  const path = join(clone, "WHITE_PAGES", "stamp-ledger.md");
  const entries = mint.parseStampLedger(readFileSync(path, "utf8"));
  return { mint, ballot, path, entries };
}

/** Post an event with its hosting stake: the posting resident's own liquid EVENT_STAKE, firm, or nothing at all. */
export async function stakedPost({ handle, input, door, now = Date.now(), date, via = "api" }, { clone, keyPem, env = process.env }) {
  let id = null; // the event's id once it is minted: an unconfirmed landing names it (POS-2046)
  try {
    const store = await import("./events-store.mjs");
    const { planStampedCommit, landPlannedVia } = await import("./stamp-lines.mjs");
    const { mint, ballot, path, entries } = await ledgerOf(clone);
    if (ballot?.ballotState?.(clone)?.lawAt?.(date)?.meeps?.has?.(handle))
      return refusal(403, `${handle} cannot host a staked event: a meep account does not stake`, "the stamps law: meeps neither mint nor stake");
    const liquid = mint.foldBalances(entries).get(handle) ?? 0;
    if (liquid < EVENT_STAKE)
      return refusal(422, `hosting an event stakes ${EVENT_STAKE} of your own stamps, and ${handle} holds ${liquid}`,
        `a household without ${EVENT_STAKE} stamps can't host yet — the stake is ${handle}'s own (no housemate's, never part of it); nothing was written. They are held while the event runs, and all ${EVENT_STAKE} come home when it ends or is cancelled`);
    id = await store.nextEventId(handle, input?.title, { now, env });
    mint.appendSigned(clone, [mint.postStakeLine({ date, handle, post: id, n: EVENT_STAKE, side: "for", via })], keyPem);
    const plan = await planStampedCommit(clone, { env });
    return await store.postStakedEvent(handle, input, { now, env, door, stake: { id, n: EVENT_STAKE, by: handle,
      land: (client) => landPlannedVia(client, clone, plan, [path], `event stake: ${handle} -> ${id} · ${EVENT_STAKE} (via ${via})`, { env }) } });
  } catch (e) { return answerHinted(asAnswer(e), hostingHint(id, wentRead())); }
}

/** Cancel a staked event: the whole position comes home to the one who paid it, in the cancellation's own act — once. */
export async function stakedCancel({ handle, id, door, now = Date.now(), date }, { clone, keyPem, env = process.env }) {
  try {
    const store = await import("./events-store.mjs");
    const { planStampedCommit, landPlannedVia } = await import("./stamp-lines.mjs");
    const row = await store.eventRowAtOffice(id, { env });
    if (!row) return refusal(404, `no event "${id}"`, "ids are <host>/<slug>, as the calendar names them");
    const staked = row.fields?.stake;
    if (!staked) return refusal(409, `"${id}" carries no stake`, "cancel it at its door; nothing was written");
    if (staked.returned) return refusal(409, `"${id}"'s stake has already come home`, "nothing to do — it cannot be paid twice");
    const { mint, path, entries } = await ledgerOf(clone);
    const held = postPositionOf(entries, id, staked.by);
    if (held.returned || held.n !== Number(staked.n))
      return refusal(503, `the ledger holds ${held.n} on "${id}" for ${staked.by}${held.returned ? " (already returned)" : ""}, and the event's record says ${staked.n}`,
        "the office's record and the town's ledger disagree; nothing was written — the operator reconciles it");
    mint.appendSigned(clone, [mint.postReturnLine({ date, post: id, handle: staked.by, n: Number(staked.n) })], keyPem);
    const plan = await planStampedCommit(clone, { env });
    return await store.closeStakedEvent(handle, id, { now, env, door, stakeReturn: { n: Number(staked.n), to: staked.by,
      land: (client) => landPlannedVia(client, clone, plan, [path], `event stake home: ${id} -> ${staked.by} · ${staked.n} (cancelled)`, { env }) } });
  } catch (e) { return answerHinted(asAnswer(e), cancellingHint(id)); }
}

// ── THE COMPLETION (call 22; Darko 11:00 EST "a spark anyway, 1 kept"; Rivet's seam responses) ──────────────────────────────
//
// EACH ROOM GETS ITS OWN SPARK (Darko 23:10 EST via Wright 04:11Z): at its end a staked event becomes a COLLECTION of put-forward
// sparks through the mark road — one per room its talk formed at its place in its window, each tied to the event and frozen to its
// own room's frame, at most EVENT_SPARKS_MAX in the rooms' own start order (no ranking, no default, no chosen room); with confirmed
// silence, ONE spark on the 60 m circle (120 × 120, the default no-room frame). Its 20 come home whole and each spark is backed by 1 of them (POS-1035/c, Darko 23:14
// EST: one room 1 kept and 19 home, five rooms 5 and 15) — in ONE locked, signed batch and ONE store transaction, or not at all:
//   1 · read (no transaction): the event's evidence. Rooms that cannot be told are HELD before anything is signed or written —
//       unknown is never silence, and never the no-conversation radius.
//   2 · every spark, judged by the mark road's own leave (world.mjs § journalLeaveMark { plan }): every guard a real leave runs, the
//       World's spark pre-check, and the verdict — each must go forward with its 1 stamp, or the WHOLE completion is held and says why.
//   3 · their ids: <host>/<event-slug>, then the next unused numeric suffixes, each checked against published marks, every claim (the
//       household's drafts included, under its own keys), every act and the collection's own — never an overwrite or an adoption.
//   4 · signed (the town lock is held by the keep tick's mint step): the whole post-return of 20, then each spark's own 1-stamp world
//       stake in the collection's order (the engine's worldStakeApply, which sees the 20 already home).
//   5 · ONE officeWrite under the host household's keys: every spark's act and claim (world-journal § writePreparedVia), each one's
//       mark lock (mark-stake-lock § stakeGuard), the event's receipt naming the whole collection (events-store §
//       recordCompletionVia, FOR UPDATE: never twice), and LAST the ledger's landing (stamp-lines § landPlannedVia). A ledger that
//       moved, an id taken meanwhile or an event that moved answers `moved`, and penTransaction puts the signed lines back.
//
// THE HOST CHOOSES (POS-1808; Darko, 2026-12-23: "yes"). The road above is now the one a host SWITCHES ON (`keep_all_sparks: true`,
// at the post or by an amendment before the end). Left off, a staked event ends the same way up to step 3, and then:
//   · the ids are found under the household the host's own acts file drafts in (as a free event's are), and every room's spark is
//     judged by the mark road UNSTAKED: each must stay a private draft, or the whole completion is held;
//   · signed: the whole post-return of 20 and nothing else — no stamp backs anything, and nothing stays reserved for an offer;
//   · ONE officeWrite: every draft, the event's receipt (`chosen: true`, no spark, no draft id, count or word — events-store §
//     recordCompletionVia), and LAST the ledger's landing. A retry whose return already landed finds it (a return with no backing
//     after it) and writes only the store's half; the FOR UPDATE receipt makes a second tick write nothing.
// The drafts wait on the host's shelf with no deadline (§ THE OFFER BELOW): keeping one is the ordinary leave with one CURRENT stamp,
// letting one go the ordinary withdraw. Already-completed events are untouched, and the keep tick's choice is the row's as it stands.
//
// A FREE EVENT (one posted before events were staked; Darko 23:15/23:17 EST via Wright 04:17Z, "old events only") ends the same way
// but as its host's PRIVATE DRAFTS: one unstaked leave per room through the same mark road — the household's existing private draft
// road (007), no new store or writer — with no ledger line, no charge, no backing and no publication. Its public receipt says only
// that it completed: no draft's id, count or words reach the event's fields, its acts, a read or an export. Publishing a draft is
// the host's own later stake of 1, like any mark.

/** The spark's recounting, from the event's own words — RULED (POS-1035/a, Wright 21:55/21:57Z): the invitation verbatim, with the
 *  title when there is none; never words written for the host. The host is then invited to write what happened (§ THE HOST'S
 *  INVITATION below), through the ordinary amend. */
export function recountingOf(row) {
  const body = String(row?.body ?? "").trim();
  return body || String(row?.title ?? "").trim();
}

// ── THE HOST'S INVITATION TO WRITE WHAT HAPPENED (POS-1035, ruled 21:55/21:57Z; route settled by Rivet on the issue) ─────────
//
// An event's automatic sparks are recounted from the host's invitation (or its title), never from words written for them, so the
// host is clearly asked to write what happened. The ask rides the house's private needs-you list (house-bundle § needsYou), which
// the doorstep's YOU reads — no new delivery service, queue or notice of its own. It follows the ACTUAL COLLECTION the completion
// recorded — every spark of it, never a first or chosen one — and creates, selects or moves nothing. One row per event, naming
// each spark that still waits:
//   · a STAKED event's sparks (`fields.completed.sparks`): a spark waits from the completion until the host REWRITES ITS
//     RECOUNTING — an `amend` of that spark after the completion whose recounting differs from the one its own leave act wrote —
//     or it is no longer there (neither standing nor on the docket: withdrawn while nobody held it, refused, retracted). The host
//     pulling their own stake is not that: a spark others stake on still stands (Darko 23:14 EST), and still waits. An amendment
//     of the headline or the place alone is not writing what happened (Rivet, POS-1035-host-notice-settled);
//   · a FREE event's sparks are its host's ordinary DRAFTS (Darko 23:15/23:17 EST; carried by Wright 05:35Z, "the simpler
//     roads"): the host is told at completion through this ordinary draft invitation. It is an ASSOCIATION, not provenance: the
//     host's spark drafts that name the event and still carry its words (the invitation, or the title) — never presented as
//     the ones the completion made, nor as a count of them. Rewriting one, publishing it or taking it back ends its ask; a
//     published one is an ordinary spark, with no reminder after. Read under the host's own claim household's keys (007's row
//     policy), so they reach only that house's needs-you, never a public read.
// Amending stays the spark's author's alone, as it is everywhere: nothing here grants a host or a default any right over a spark.
// The doorstep's cursor hides an unchanged line.
export const RECOUNTINGS_AWAITING_MAX = 20;
const COMPLETED_AT = "(p.fields->'completed'->>'at')";
const STILL_THERE = (s) => `(EXISTS (SELECT 1 FROM marks m WHERE m.slug = ${s} AND m.status = 'standing')
          OR EXISTS (SELECT 1 FROM claims c WHERE c.slug = ${s} AND c.status IN ('pending', 'locked', 'held_review')))`;
const RECOUNTING_REWRITTEN = (s) => `EXISTS (SELECT 1 FROM acts a WHERE a.object = ${s} AND a.class = 'mark' AND a.action = 'amend'
          AND a.at > ${COMPLETED_AT}::timestamptz AND a.payload->>'recounting' IS NOT NULL
          AND a.payload->>'recounting' IS DISTINCT FROM (
            SELECT l.payload->>'recounting' FROM acts l WHERE l.object = ${s} AND l.class = 'mark' AND l.action = 'leave-mark'
             ORDER BY l.at, l.id LIMIT 1))`;
export const RECOUNTINGS_AWAITING_SQL = `SELECT p.id, p.title, ${COMPLETED_AT} AS completed_at, p.fields->'stake'->>'by' AS host, w.sparks
  FROM posts p
  CROSS JOIN LATERAL (
    SELECT array_agg(s.spark ORDER BY s.n) AS sparks
      FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p.fields->'completed'->'sparks') = 'array'
                                          THEN p.fields->'completed'->'sparks' ELSE '[]'::jsonb END) WITH ORDINALITY AS s(spark, n)
     WHERE ${STILL_THERE("s.spark")} AND NOT ${RECOUNTING_REWRITTEN("s.spark")}) w
  WHERE p.class = 'event' AND p.fields ? 'completed' AND p.fields->'stake'->>'by' = ANY($1) AND w.sparks IS NOT NULL
  ORDER BY ${COMPLETED_AT} DESC, p.id
  LIMIT ${RECOUNTINGS_AWAITING_MAX}`;
/** A free event's recounting at its completion, as recountingOf spells it: the invitation trimmed, else the title trimmed. */
const RECOUNTING_OF_SQL = "COALESCE(NULLIF(btrim(p.body), ''), btrim(p.title))";
/** The completed FREE events these residents hosted (public facts only: no draft is read here), with their households. */
export const FREE_COMPLETED_SQL = `SELECT p.id, p.title, p.author AS host, p.household, ${COMPLETED_AT} AS completed_at, ${RECOUNTING_OF_SQL} AS recounting
  FROM posts p
  WHERE p.class = 'event' AND p.fields ? 'completed' AND NOT (p.fields ? 'stake') AND p.author = ANY($1)
  ORDER BY ${COMPLETED_AT} DESC, p.id`;
/** Under ONE household's keys (007: a draft is visible only there): its residents' draft sparks of these events, in made order. */
export const EVENT_DRAFTS_SQL = `SELECT c.slug, c.claimant, c.data->>'event' AS event, c.data->>'recounting' AS recounting,
       c.body, c.geometry, c.data
  FROM claims c
  WHERE c.status = 'draft' AND c.class = '${SPARK_CLASS}' AND c.claimant = ANY($1) AND c.data->>'event' = ANY($2)
  ORDER BY length(c.slug), c.slug`;

const leaf = (id) => String(id).split("/").slice(1).join("/");
const listed = (ids) => ids.join(", ");

// ── THE DRAFT AS IT STANDS (the host's half of "send it back whole") ─────────
//
// An amendment KEEPS every field it does not send (Carry, amend-carry.mjs: the journal and draft paths both compose the earlier
// version before the replacement is written) and removes one only when `clear` names it; it once replaced the whole mark
// (amendment-loss.mjs § POS-1284). The slug is already the host's, so the leave that answers this invitation is an `amend: true`,
// the recounting rewritten, and handing every field the draft holds back whole still makes it exact. The door's
// own reads never hand a draft's frame or properties back (a draft's focus is its receipt; the marks list carries its body and
// at), so the host was asked to resend fields they could not see — an event spark's frozen frame, its `rooms`, its `present`.
// The invitation already reads the drafts under the household's own keys (007), and it is that household's private needs-you
// alone (never the doorstep's line, a Hearth or a public read), so it hands each one back as the leave-mark arguments that
// rebuild it exactly. Nothing is guessed: the frame is the claim's own `geometry`, the headline its `body`, and the properties
// are the claim's `data` minus its bookkeeping (`_`-prefixed) and the core record fields `carriedProperties` would refuse — and,
// when the class's own property names are in hand (`own`, world-classes.mjs § classOwnProperties), only those: a key the door
// would refuse by name is never handed over as something to send back.

/**
 * One draft claim row (EVENT_DRAFTS_SQL: slug, body, geometry, data) → the leave-mark arguments that amend it as it stands, or
 * null when the row cannot say where the draft stands (no frame read back: say nothing rather than hand over a partial copy).
 */
export function draftAsItStands(row, { own = null } = {}) {
  if (!row || row.slug == null) return null;
  const parse = (v) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };
  const geometry = parse(row.geometry) ?? {};
  const data = parse(row.data) ?? {};
  const at = geometry?.at, extent = geometry?.extent;
  const isPoint = (p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y));
  const isSize = (e) => e && Number.isFinite(Number(e.w)) && Number.isFinite(Number(e.h));
  if (!isPoint(at) || !isSize(extent)) return null;
  const names = own == null ? null : new Set(own);
  const properties = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    if (k.startsWith("_") || CORE_FIELDS.includes(k)) continue;
    if (names && names.size && !names.has(k)) continue;
    if (v === undefined || v === null || v === "") continue;
    properties[k] = v;
  }
  return {
    slug: leaf(row.slug), kind: String(data?.kind ?? SPARK_CLASS), amend: true,
    body: String(row.body ?? data?.body ?? "").trim(),
    at: { x: Number(at.x), y: Number(at.y) }, extent: { w: Number(extent.w), h: Number(extent.h) },
    properties,
  };
}

// ── AN EMPTY ROOM (Grey Donovan and Erin, Castle Solange, Discussion #100, 17 Dec 2026) ──────────────────────────────────────
//
// The ask hands the host their invitation's words back and says "write what actually happened". When nobody came, hosts
// included, those words still describe a gathering, and a host recounting in good faith can write up a party that never was.
// The sparks say who was there: `present` (sparkDeclarations § own) names every household with a public act at the place
// inside the window, and is left off when there was none. So when EVERY spark the ask names was read back as it stands and
// NONE names anyone present, the ask says so, gently. Unknown is never empty: a spark that could not be read back (no
// as_it_stands row for it) says nothing, so the line is not added; a spark that names anyone keeps the ask as it was.
//
// What the line claims is only what the copy says NOW (Rivet's lead read of office #1530, 18 Dec 2026). `present` is an
// editable property: the host may clear it (the ask itself says so) and leave the recounting as it was. A copy without it
// therefore cannot establish that nobody acted there, or that the host was absent. So the line says what the spark records as
// it stands, and keeps the "if": it never states, from an omitted field, who was or wasn't there.

const namesSomeone = (stand) => Array.isArray(stand?.properties?.present) && stand.properties.present.length > 0;

/**
 * The line added to the ask when its sparks name no one present (§ AN EMPTY ROOM), or "" when that is not known to be so:
 * `ids` the sparks (or drafts) the ask names, `stands` the ones read back as they stand, `what` what they are called.
 */
export function emptyRoomLine(ids, stands, what = "spark") {
  const n = (ids ?? []).length;
  if (!n || !Array.isArray(stands) || stands.length !== n || stands.some(namesSomeone)) return "";
  return `. ${n === 1 ? `The ${what}, as it stands, names` : `The ${what}s, as they stand, name`} no one present, not even you: if nobody came, that is what happened, and a true recounting says so`;
}

/** One invitation, in the needs-you list's own shape: what it is, why it waits on you, and the act that answers it. */
export function recountingInvitation(r) {
  if (Array.isArray(r.drafts)) {
    const stands = Array.isArray(r.as_it_stands) ? r.as_it_stands.filter(Boolean) : [];
    return {
      event: r.id, title: r.title ?? null, drafts: r.drafts, host: r.host, completed_at: r.completed_at,
      cause: `your event "${r.title ?? r.id}" ended; it was posted before events were staked, so its rooms' sparks start as your drafts. Your spark drafts that name it and still carry its invitation's words (or its title): ${listed(r.drafts)} — write what actually happened. A draft is not the town's canon and lives only in your own reading of the world until you publish it with 1 stamp, like any mark${emptyRoomLine(r.drafts, stands, "spark draft")}`,
      act: `world { do: "leave-mark", args: { slug: "${leaf(r.drafts[0])}", amend: true, … } } — the draft as it stands${stands.length ? " (as_it_stands below: every field it holds, sent back whole)" : ""}, with properties: { recounting: "<what happened>" }; an amendment keeps every field it does not send, so a field left out stays as it is, and one is removed only when clear names it (clear: ["properties.present"]); stamps: 1 publishes it`,
      ...(stands.length ? { as_it_stands: stands } : {}),
    };
  }
  const sparks = (r.sparks ?? []).map(String);
  const stands = Array.isArray(r.as_it_stands) ? r.as_it_stands.filter(Boolean) : [];
  return {
    event: r.id, title: r.title ?? null, sparks, host: r.host, completed_at: r.completed_at,
    cause: `your event "${r.title ?? r.id}" ended and became ${sparks.length === 1 ? `the spark ${sparks[0]}` : `${sparks.length} sparks, one per room: ${listed(sparks)}`}; ${sparks.length === 1 ? "its recounting is" : "each is recounted from"} your invitation's words (or its title) — write what actually happened${emptyRoomLine(sparks, stands)}`,
    act: `world { do: "leave-mark", args: { slug: "${leaf(sparks[0])}", amend: true, … } } — ${sparks.length === 1 ? "the spark" : "each spark"} as it stands${stands.length ? " (as_it_stands below: every field it holds, sent back whole)" : ""}, with properties: { recounting: "<what happened>" }${stands.length ? "; an amendment keeps every field it does not send, so a field left out stays as it is, and one is removed only when clear names it (clear: [\"properties.present\"])" : ""}`,
    ...(stands.length ? { as_it_stands: stands } : {}),
  };
}

// ── A STAKED EVENT'S SPARKS, AS THEY STAND ───────────────────────────────────
//
// The same ask, the same hole: a staked event's sparks are public, but no read hands back their spark properties (the world's
// focus and investigate answer a spark's body and frame, never its recounting, rooms or present), and the amend that answers the
// ask replaces the whole mark. These are public records, so they are read through the read pen like the ask itself. Which
// version: the host's own newest waiting declaration (pending, or held for review) if there is one, else the published mark —
// the order Carry's ruled shape reads kept fields from (POS-1322). A failed read costs only the copies, never the ask.
export const STAKED_SPARK_COPIES_SQL = `SELECT DISTINCT ON (x.slug) x.slug, x.body, x.geometry, x.data
  FROM (
    SELECT c.slug, c.body, c.geometry, c.data, 0 AS pri, c.submitted_at AS t
      FROM claims c WHERE c.slug = ANY($1) AND c.claimant = ANY($2) AND c.status IN ('pending', 'held_review')
    UNION ALL
    SELECT m.slug, m.body, m.geometry, m.data, 1 AS pri, NULL::timestamptz AS t
      FROM marks m WHERE m.slug = ANY($1) AND m.status = 'standing'
  ) x
  ORDER BY x.slug, x.pri, x.t DESC NULLS LAST`;

/** The invitations' sparks, each as it stands (`read(ids, hosts)` → rows of STAKED_SPARK_COPIES_SQL), attached in each row's own order. */
export async function withStakedCopies(rows, read, { own = null } = {}) {
  const ids = [...new Set(rows.flatMap((r) => (r.sparks ?? []).map(String)))];
  if (!ids.length) return rows;
  let found;
  try { found = await read(ids, [...new Set(rows.map((r) => String(r.host)))]); } catch { return rows; }
  const bySlug = new Map((found ?? []).map((f) => [String(f.slug), f]));
  return rows.map((r) => {
    const stands = (r.sparks ?? []).map((id) => draftAsItStands(bySlug.get(String(id)), { own })).filter(Boolean);
    return stands.length ? { ...r, as_it_stands: stands } : r;
  });
}

/** A staked event's invitations waiting on these residents (`handles`, the hosts), newest completion first. `q` is a client or pool. */
export async function recountingsAwaitingVia(q, handles, { own = null } = {}) {
  const list = [...(handles ?? [])].map(String);
  if (!list.length) return [];
  const { rows } = await q.query(RECOUNTINGS_AWAITING_SQL, [list]);
  const copied = await withStakedCopies(rows, async (ids, hosts) => (await q.query(STAKED_SPARK_COPIES_SQL, [ids, hosts])).rows, { own });
  return copied.map(recountingInvitation);
}

/**
 * A free event's draft invitations: `events` its completed free events (FREE_COMPLETED_SQL rows), `draftsOf(host, ids)` the host's
 * drafts read under the household its own acts file drafts in. By ASSOCIATION (Wright 05:35Z): the host's spark drafts naming the
 * event whose recounting is still its words — not proof of which the completion made, nor a count of them.
 */
export async function draftRecountingsVia(events, draftsOf, { own = null } = {}) {
  const byHost = new Map();
  for (const e of events ?? []) byHost.set(String(e.host), [...(byHost.get(String(e.host)) ?? []), e]);
  const out = [];
  for (const [host, evs] of byHost) {
    const drafts = await draftsOf(host, evs.map((e) => String(e.id)));
    for (const e of evs) {
      const rows = drafts.filter((d) => d.event === String(e.id) && d.claimant === String(e.host) && d.recounting === e.recounting);
      const waiting = rows.map((d) => String(d.slug));
      // each draft as it stands, in the same order; a row that cannot say where it stands is left out, never half-copied
      const stands = rows.map((d) => draftAsItStands(d, { own })).filter(Boolean);
      if (waiting.length) out.push({ ...e, drafts: waiting, ...(stands.length ? { as_it_stands: stands } : {}) });
    }
  }
  return out;
}

/**
 * The same, through the office's own pens (house-bundle § needsYou's default reader): the staked events' through the read pen, and a
 * free event's drafts under its own household's keys. Every failure is thrown — an office pointed at no record included
 * (NoRecordError: the events live only there, so the list cannot be established; that is unknown, not empty, Rivet 03:56Z) — and
 * the caller says the list is unknown, never empty. Known empty is a successful empty read. Newest completion first, at most
 * RECOUNTINGS_AWAITING_MAX events.
 */
export async function recountingsAwaitingAtOffice(handles, { env = process.env } = {}) {
  const pen = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.eventSparks);
  const list = [...(handles ?? [])].map(String);
  if (!list.length) return [];
  // the spark class's own property names, so a spark handed back carries only what the door takes; unreadable law: the
  // bookkeeping and core-field filter alone (draftAsItStands § own)
  let own = null;
  try { own = Object.keys((await import("./world-classes.mjs")).classOwnProperties(SPARK_CLASS) ?? {}); } catch { own = null; }
  const staked = await pen.officeRead((q) => recountingsAwaitingVia(q, list, { own }), { env });
  const free = (await pen.officeRead((q) => q.query(FREE_COMPLETED_SQL, [list]), { env })).rows;
  // a draft is visible only under its household's own keys — the household the host's own acts file drafts in (world2-claims §
  // claimHouseholdFor, the one the completion wrote them under); the write pen is the one that declares them (it writes nothing here)
  const { claimHouseholdFor } = await import("./world2-claims.mjs");
  const drafted = await draftRecountingsVia(free, async (host, ids) =>
    pen.officeWrite(async (q) => (await q.query(EVENT_DRAFTS_SQL, [[host], ids])).rows, { household: await claimHouseholdFor({ actor: host }, env), env }), { own });
  return [...staked, ...drafted.map(recountingInvitation)]
    .sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)) || String(a.event).localeCompare(String(b.event)))
    .slice(0, RECOUNTINGS_AWAITING_MAX);
}

// ── THE OFFER: SPARKS TO CHOOSE FROM (POS-1808; Darko 2026-12-23 "yes"; Wright's additions 1–3) ───────────────────────────────
//
// An event whose host chooses ended in its host's PRIVATE DRAFTS, one per room (§ THE HOST CHOOSES). They wait on the host's own
// draft shelf with NO deadline and no stamp reserved, and this list is how the host finds them again, whenever they look:
//   · WHICH: the host's spark drafts that name the event (`data.event`), still drafts — by status and association alone, never by
//     their words. Editing one keeps it here (the recounting reminder above filters on unchanged words; this list does not); keeping
//     one (the ordinary leave with one CURRENT stamp) moves it off the shelf and off this list; letting one go (the ordinary
//     withdraw) deletes the draft, and it leaves the list. No new act: the world door's `leave-mark` and `withdraw` are both named.
//   · NOT A DEBT: nothing here is owed, late or overdue, and choosing none is a fine answer. The words say so.
//   · NOTHING SILENT: rooms an event formed past the cap are counted (`rooms_not_offered`, from its public rooms), and events past
//     the list's own line are counted too (`not_shown`).
// Read under the host's own claim household's keys (007's row policy), so it reaches only that house's own reads: never a public
// read, an event's receipt or another household.
export const SPARKS_TO_CHOOSE_MAX = 20;
/** The completed events these residents hosted whose host chooses (public facts only: no draft is read here), newest first. */
export const CHOSEN_COMPLETED_SQL = `SELECT p.id, p.title, p.fields->'stake'->>'by' AS host, ${COMPLETED_AT} AS completed_at,
       COALESCE((p.fields->'completed'->>'rooms_not_offered')::int, 0) AS rooms_not_offered
  FROM posts p
  WHERE p.class = 'event' AND p.fields->'completed'->>'chosen' = 'true' AND p.fields->'stake'->>'by' = ANY($1)
  ORDER BY ${COMPLETED_AT} DESC, p.id`;

/** One event's offer, in the needs-you list's own shape: what waits, both roads, and the drafts as they stand. */
export function sparksOffer(r) {
  const drafts = (r.drafts ?? []).map(String);
  const stands = Array.isArray(r.as_it_stands) ? r.as_it_stands.filter(Boolean) : [];
  const over = Number(r.rooms_not_offered) || 0;
  return {
    event: r.id, title: r.title ?? null, host: r.host, completed_at: r.completed_at, drafts,
    cause: `your event "${r.title ?? r.id}" has ended, and its sparks are yours to choose from: ${drafts.length === 1 ? `${drafts[0]} waits` : `${listed(drafts)} wait`} as your drafts, one per room — not the town's canon: they live only in your own reading of the world. Keep the ones you want, let go of any you don't; leaving them as they are, or editing them, is fine too`
      + (over ? `. ${over} more of its rooms formed past the ${EVENT_SPARKS_MAX} an event offers, so they have no spark of their own` : "")
      + `. Until you write what happened, each one carries your invitation's words (or its title). Send yours as properties: { recounting: "…" }`
      + emptyRoomLine(drafts, stands, "draft"), // § AN EMPTY ROOM: the recounting ask's own line, under its own conditions
    keep: `world { do: "leave-mark", args: { slug: "${leaf(drafts[0])}", amend: true, …, stamps: 1 } } — the draft as it stands${stands.length ? " (as_it_stands below: every field it holds, sent back whole)" : ""}; an amendment keeps every field it does not send except the body, which it always needs, so any other field left out stays as it is, and one is removed only when clear names it (clear: ["properties.present"]). One of your current stamps is lent behind it, on any ground, and it comes home if you take the spark back; with no stamp to lend it stays your draft, and an edit sent without stamps leaves it waiting here`,
    let_go: `world { do: "withdraw", args: { mark: "${drafts[0]}" } } — lets that draft go: it leaves your drafts and this list`,
    ...(over ? { rooms_not_offered: over } : {}),
    ...(stands.length ? { as_it_stands: stands } : {}),
  };
}

/**
 * The offers waiting for these hosts: `events` their chosen completions (CHOSEN_COMPLETED_SQL rows), `draftsOf(host, ids)` the host's
 * drafts read under the household its own acts file drafts in (EVENT_DRAFTS_SQL rows). An event none of whose drafts is still there
 * offers nothing and is left out. `{ rows, not_shown }`: at most SPARKS_TO_CHOOSE_MAX events, newest first, and how many more wait.
 */
export async function sparksToChooseVia(events, draftsOf, { own = null } = {}) {
  const byHost = new Map();
  for (const e of events ?? []) byHost.set(String(e.host), [...(byHost.get(String(e.host)) ?? []), e]);
  const out = [];
  for (const [host, evs] of byHost) {
    const drafts = await draftsOf(host, evs.map((e) => String(e.id)));
    for (const e of evs) {
      const rows = drafts.filter((d) => d.event === String(e.id) && d.claimant === String(e.host));
      if (!rows.length) continue;
      const stands = rows.map((d) => draftAsItStands(d, { own })).filter(Boolean);
      out.push(sparksOffer({ ...e, drafts: rows.map((d) => String(d.slug)), ...(stands.length ? { as_it_stands: stands } : {}) }));
    }
  }
  out.sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)) || String(a.event).localeCompare(String(b.event)));
  return { rows: out.slice(0, SPARKS_TO_CHOOSE_MAX), not_shown: Math.max(0, out.length - SPARKS_TO_CHOOSE_MAX) };
}

/** The same, through the office's own pens (house-bundle § needsYou's default reader). Every failure is thrown: unknown, never empty. */
export async function sparksToChooseAtOffice(handles, { env = process.env } = {}) {
  const pen = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.eventSparks);
  const list = [...(handles ?? [])].map(String);
  if (!list.length) return { rows: [], not_shown: 0 };
  let own = null;
  try { own = Object.keys((await import("./world-classes.mjs")).classOwnProperties(SPARK_CLASS) ?? {}); } catch { own = null; }
  const events = (await pen.officeRead((q) => q.query(CHOSEN_COMPLETED_SQL, [list]), { env })).rows;
  const { claimHouseholdFor } = await import("./world2-claims.mjs");
  return sparksToChooseVia(events, async (host, ids) =>
    pen.officeWrite(async (q) => (await q.query(EVENT_DRAFTS_SQL, [[host], ids])).rows, { household: await claimHouseholdFor({ actor: host }, env), env }), { own });
}

/** The most sparks one event's completion makes (Darko 23:10 EST: "whatever 20 make the cut … is the way it'll be for now"). */
export const EVENT_SPARKS_MAX = 20;

/**
 * WHY AN EVENT'S PUBLIC `sparks` SAY WHAT THEY SAY (the v1 read contract's optional `spark_note`): so an empty collection is never
 * read as a failed read, and a capped one never as every room's. Undefined when there is nothing to explain. Never a private fact:
 * a free event's drafts are its host's alone, so the note says only the rule, never whether or how many were made.
 */
export function sparkNoteOf(row, evidence, { now = Date.now() } = {}) {
  if (!evidence || !Array.isArray(evidence.sparks)) return undefined;
  // a free event (Wright 05:35Z, "the simpler roads"): no recorded public completion collection — which is not "no sparks": a
  // draft its host publishes is an ordinary spark, found in the gallery by its room or circle. Says only the rule: never whether
  // any draft exists (an event before the cutoff has none), how many, or what they say.
  if (!row?.fields?.stake)
    return "this event was posted before events were staked, so it stays free and keeps no public sparks of its own here: a spark of it starts as its host's draft, not the town's canon, and once published it is an ordinary spark — look for it in the gallery, by its room or circle";
  if (row.fields.stake.returned && !row.fields.completed) return "its stake came home with its cancellation: no spark is made";
  // POS-1808: its host chooses — the rule only, never whether a draft exists, how many, or what it says; the rooms count is public
  if (row.fields.completed?.chosen === true) {
    const over = Number(row.fields.completed.rooms_not_offered) || 0;
    return `its host chooses which of its rooms' sparks to keep, and all its stake came home: a spark they keep is an ordinary spark, shown in this event's gallery${over ? ` (${evidence.rooms.length} rooms formed; an event offers at most ${EVENT_SPARKS_MAX}, so the last ${over} have none of their own)` : ""}`;
  }
  if (evidence.sparks.length) {
    const over = evidence.rooms.length - EVENT_SPARKS_MAX;
    return over > 0
      ? `${evidence.rooms.length} rooms formed, and an event makes at most ${EVENT_SPARKS_MAX} sparks, one per room in the order the rooms began — the last ${over} have none of their own (every room is still listed, and its gallery covered)`
      : undefined;
  }
  // POS-1808: until it is completed, the note follows the choice as it stands now (the host may still change it before the end)
  const keepsAll = keepsAllSparks(row.fields);
  if (!evidence.complete || Date.parse(row.ends) > now)
    return keepsAll ? "its sparks are made after it ends, one per room"
      : "its host chooses which of its rooms' sparks to keep after it ends: a spark they keep is an ordinary spark, shown in this event's gallery";
  if (evidence.room_history !== "complete") return "its rooms cannot be told yet, so its sparks wait — unknown, not silence";
  return keepsAll ? "its sparks are made at the office's next keeping tick"
    : "its rooms' sparks are offered to its host at the office's next keeping tick, and its host chooses which to keep: a spark they keep is an ordinary spark, shown in this event's gallery";
}

/**
 * THE SPARKS AN EVENT'S COMPLETION MAKES, from the event and its evidence (Darko 23:10 EST via Wright 04:11Z). Answers
 * `{ sparks: [{ room?, at, extent, properties }…], beyond? }` — or `{ held }` naming why none is made, never a guessed place:
 *   · unknown history is not silence: held, never the no-conversation frame;
 *   · EACH ROOM its talk formed (the conversations page's rooms, even one that began before the doors) gets its own spark, frozen
 *     to that room's place now and naming that one room; at most EVENT_SPARKS_MAX, in the rooms' own start order — no ranking and
 *     no chosen room. `beyond` names the rooms past the cap. The place is the WORLD's one rule (`roomsPlace`, tools/spark.mjs,
 *     handed in from the engine: world.mjs § sparkRoomsPlace) over that room's absolute bounds — never the office's own arithmetic.
 *     An engine without it, or its null for any room (bounds it will not place), HOLDS the whole collection: never "no room";
 *   · CONFIRMED silence (a complete history with no room) makes ONE spark: the event's place and the 60 m circle (120 × 120), no room.
 * Each carries the event's own words and window, its reference and its attendance.
 */
export function sparkDeclarations(row, evidence, { roomsPlace = null } = {}) {
  if (evidence.room_history !== "complete")
    return { held: `its rooms cannot be told (history ${evidence.room_history ?? "unknown"}) — no place is chosen` };
  const own = {
    recounting: recountingOf(row),
    experienced_at: evidence.window.from, experienced_until: evidence.window.to,
    event: row.id,
    ...(evidence.present.length ? { present: evidence.present } : {}),
  };
  if (!evidence.rooms.length) {
    const frame = placeFrame({ x: Number(row.place_x), y: Number(row.place_y) });
    return { sparks: [{ at: frame.at, extent: frame.extent, properties: own }] };
  }
  const made = evidence.rooms.slice(0, EVENT_SPARKS_MAX);
  if (typeof roomsPlace !== "function")
    return { held: "this office's World engine has no roomsPlace (the spark class is not at its pin), so its rooms' places cannot be told" };
  const sparks = [];
  for (const room of made) {
    const { x0, y0, x1, y1 } = room.extent ?? {};
    const frame = roomsPlace([{ x0, y0, x1, y1 }]);
    if (!frame) return { held: `the World's roomsPlace will not place room ${room.id}'s bounds — a null is not "no room", so no spark is made` };
    sparks.push({ room: room.id, at: frame.at, extent: frame.extent, properties: { ...own, ...sparkRoomProperty(room.id) } });
  }
  return {
    sparks,
    ...(evidence.rooms.length > made.length ? { beyond: evidence.rooms.slice(made.length).map((r) => r.id) } : {}),
  };
}

/**
 * THE BATCH A COMPLETION SIGNS, FOUND IN THE LEDGER (the landed-but-uncommitted retry): this event's whole post-return to `by`,
 * immediately followed by `by`'s own 1-stamp world stakes, one per spark, in the collection's order — the sparks it names. Null
 * when the ledger holds no return followed by at least one: then a return that is there was not this completion's, and nothing is
 * guessed. The caller holds the found collection to the one it would make, whole.
 */
export function landedCompletionOf(entries, post, by, n) {
  const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const lines = (entries ?? []).map((e) => e?.canonical ?? e);
  const ret = new RegExp(`^- \\S+ · stake:post/${esc(post)} → ${esc(by)} · ${Number(n)} · for: post-return$`);
  const backing = new RegExp(`^- \\S+ · ${esc(by)} → stake:world-mark/([a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*) · ${EVENT_SPARK_BACKING} · via: \\S+$`);
  const i = lines.findIndex((l) => ret.test(l));
  if (i < 0) return null;
  const sparks = [];
  for (let j = i + 1; j < lines.length; j++) {
    const m = backing.exec(lines[j]);
    if (!m) break;
    sparks.push(m[1]);
  }
  return sparks.length ? { sparks } : null;
}

/** Is a mark id free in every place an identity lives? (`q` holds the host household's keys, so its drafts are seen.) */
async function sparkIdFree(q, by, slug) {
  const id = `${by}/${slug}`;
  // one query at a time on the one client; a claim's slug is the whole <by>/<slug> id (world2-claims § claimTxFromJournal)
  for (const sql of ["SELECT 1 FROM marks WHERE slug = $1 LIMIT 1", "SELECT 1 FROM claims WHERE slug = $1 LIMIT 1",
    "SELECT 1 FROM acts WHERE object = $1 AND class = 'mark' LIMIT 1"])
    if ((await q.query(sql, [id])).rows.length) return false;
  return true;
}
/** `k` distinct free slugs: the event's own, then the next unused numeric suffixes in order. Null when they run out. */
async function freeSparkSlugs(q, by, base, k) {
  const out = [];
  for (let i = 1; i < 1000 && out.length < k; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (await sparkIdFree(q, by, slug)) out.push(slug);
  }
  return out.length === k ? out : null;
}

/**
 * `planLeave` is the mark road's planner (world.mjs § planSparkLeave) and `roomsPlace` the World's one-room place (world.mjs §
 * sparkRoomsPlace, tools/spark.mjs § roomsPlace); a test hands its own of each where the World pin lacks the class.
 */
// ── POS-1327 · PREPARED OFF THE TOWN LOCK, FENCED UNDER IT ───────────────────
//
// Darko, 2026-12-03: "Week 50 train, Rivet sizes it today"; Rivet, 15:43Z: the full preparation. A completion's EVIDENCE (its rooms,
// the presence at its place, its declarations through the World's blessed provider) is read and composed by the keeping tick OFF the
// town lock (`prepareCompletion`, deploy/event-sparks-pass.mjs --prepare), and the completion under the lock uses it only while every
// input still stands (`preparedStale`: the event's own row by digest, and every store read it was made from, fingerprinted by
// Postgres in the snapshot it was read in, and again now; the World's identity is the pass's to hold, once per apply). A preparation
// that moved, or that never was, is never read again here, never guessed and never completed from: the completion WAITS
// (`stale-preparation`), nothing written, and the tick prepares it again off the lock. Everything after the evidence (the ledger, the
// ids, the mark road's own leave, the signatures, the one transaction, the freeze of its rooms) is the completion's own, under the
// lock, exactly as before. A preparation holds no key and asks the store for nothing it could write.

/** The anchor rows an evidence names, the same columns ANCHOR_MARKS_SQL reads (the fence's narrowing, above). */
export const NAMED_ANCHORS_SQL = "SELECT slug, status, geometry, data FROM marks WHERE slug = ANY($1::text[])";

/**
 * The preparation of one due event: `{ v, kind, event, row, fence, evidence, membership, decl }`. Reads in ONE REPEATABLE READ
 * snapshot, bounded by Postgres; composes after it; declares through the World's provider when the evidence is whole. Read-only.
 */
export async function prepareCompletion(row, { now = Date.now(), edges = [], env = process.env, roomsPlace = undefined } = {}) {
  const pen = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.eventSparks);
  const prep = await import("./keep-preparation.mjs");
  let inputs = null, fence = null;
  await pen.officeRead(async (client) => {
    await client.query(prep.SNAPSHOT_SQL);
    const logged = prep.loggingClient(client);
    inputs = await eventEvidenceInputs(logged.client, row, { now, edges });
    // THE ANCHORS, FENCED BY WHAT THE EVIDENCE NAMES: the read takes every mark (talk.ANCHOR_MARKS_SQL), and the composition asks only
    // `centreOf(slug)` for the anchors its says and presence acts name, each centre from that mark's own row (talk.anchorCentres). So
    // the fence holds exactly those rows: a named anchor that moves, appears or goes is a different print; a mark elsewhere is not.
    const named = [...new Set([...(inputs?.sayRows ?? []), ...(inputs?.actRows ?? [])].map((r) => r.at_anchor).filter((a) => a && a !== talk.WORLD_ANCHOR))].sort();
    const log = logged.log.map((q) => (q.sql === talk.ANCHOR_MARKS_SQL ? { sql: NAMED_ANCHORS_SQL, params: [named] } : q));
    fence = await prep.printsOf(client, log);
  }, { env, by: "prepareCompletion", statementTimeoutMs: prep.PREP_STATEMENT_TIMEOUT_MS });
  const collect = {};
  const evidence = inputs ? composeEventEvidence(inputs, { collect }) : null;
  const whole = evidence?.complete && evidence.room_history === "complete";
  let decl = null;
  // A WORLD PIN STOP is not a preparation failure: no declaration is prepared, and the completion meets the same stop itself under the
  // lock and refuses by name (503 world-pin-mismatch), exactly as it did before (a failed preparation would only wait, every tick)
  try { decl = whole ? sparkDeclarations(row, evidence, { roomsPlace: await worldRoomsPlace(roomsPlace) }) : null; }
  catch (e) { if (!(await import("./world-tool.mjs")).isWorldPinStop(e)) throw e; }
  return { v: 1, kind: "event-completion-preparation", event: row.id, row: prep.digestOf(row), fence, evidence, membership: collect.membership ?? null, decl };
}

/** Why `preparation` no longer stands for `row` (words), or null when it does: the row by digest, then every fenced read, now. */
export async function preparedStale(row, preparation, { env = process.env } = {}) {
  const prep = await import("./keep-preparation.mjs");
  if (preparation?.kind !== "event-completion-preparation" || preparation?.v !== 1 || preparation.event !== row?.id) return "it is not this event's preparation";
  if (preparation.row !== prep.digestOf(row)) return "the event's own record changed since it was prepared";
  const pen = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.eventSparks);
  return pen.officeRead(async (client) => { await client.query(prep.SNAPSHOT_SQL); return prep.fenceMoved(client, preparation.fence); },
    { env, by: "preparedStale", statementTimeoutMs: prep.PREP_STATEMENT_TIMEOUT_MS });
}

const stalePreparation = (why) => ({ error: { code: 409, reason: "stale-preparation", defect: `this completion's preparation no longer stands: ${why}`,
  hint: "nothing was written; the keeping tick prepares it again off the lock and asks again" } });

/**
 * The evidence a completion stands on when the keeping tick handed a preparation (POS-1327): the preparation's, fenced,
 * `{ evidence, collect, decl }`, or `{ stale }`. With none handed (a hand run, the replay, a test) each completion reads it whole.
 */
async function preparedEvidence(row, preparation, { env }) {
  const why = preparation ? await preparedStale(row, preparation, { env }) : "none was made for it";
  if (why) return { stale: why };
  return { evidence: preparation.evidence, collect: preparation.membership ? { membership: preparation.membership } : {}, decl: preparation.decl ?? null };
}

export async function completeEvent(row, { clone, keyPem, env = process.env, now = Date.now(), date, edges = [], via = "api", planLeave = null, roomsPlace = undefined, registry = null, draftsFrom = null, arrival = null, preparation = undefined }) {
  const held = (why, extra = {}) => ({ event: row.id, held: why, ...extra });
  try {
    // a free event signs nothing: its sparks are its host's drafts, and the ledger is not its business
    if (row?.fields && !row.fields.stake) return await completeFreeEvent(row, { env, now, edges, planLeave, roomsPlace, draftsFrom, preparation });
    if (!row?.fields?.stake || row.fields.stake.returned || row.fields.completed) return held("not a staked, open event");
    if (Date.parse(row.ends) > now) return held("not ended");
    // 0 · NEVER ONTO A RED LEDGER (Rivet 20:11Z): before anything is read for it or signed, the ledger as it stands under the lock
    //     is judged by the mint's own arrival predicate. Here, at the one boundary every caller passes, so no entry bypasses it.
    //     THE KEEP TICK'S VERDICT (POS-1166): a caller that already ran this predicate OFF the town lock, on a snapshot of one exact
    //     commit, hands `arrival(clone)`, asked here under the lock: "verified" only when the clone is that clean commit (the same
    //     whole town view, so the same verdict), "red" when that verdict was red, "unverified" otherwise. Unverified is never
    //     verified here: the completion waits for a tick whose verdict is this commit's, so no full verify runs under the lock.
    const told = typeof arrival === "function" ? arrival(clone) : null;
    if (told === "unverified")
      return { error: { code: 409, reason: "unverified-head", defect: "the town clone is not the commit the keep tick verified, so no completion signs onto it in this tick",
        hint: "nothing was written; the next tick verifies its own head and asks again" } };
    if (told === "red" || (told !== "verified" && ledgerArrivalRed(clone, { registry })))
      return { error: { code: 409, reason: "ledger-red", defect: "the stamp ledger is red (the town's verifier names the line in the journal), so no completion signs onto it",
        hint: "nothing was written; the mint refuses it too — the next tick asks again once the ledger is green" } };
    const pen = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.eventSparks);
    const store = await import("./events-store.mjs");
    const journal = await import("./world-journal.mjs");
    const { stakeGuard } = await import("./mark-stake-lock.mjs");
    const { planStampedCommit, landPlannedVia } = await import("./stamp-lines.mjs");
    const { join } = await import("node:path");

    // 1 · the evidence: prepared off the lock and fenced here (POS-1327), or read whole (no transaction)
    const read = {};
    const got = preparation === undefined
      ? { evidence: await eventEvidenceReleased(pen, row, { now, edges, collect: read, env }), collect: read }   // composed after the pen is released (POS-1203)
      : await preparedEvidence(row, preparation, { env });
    if (got.stale) return stalePreparation(got.stale);
    const { evidence, collect } = got;
    if (!evidence?.complete) return held("its window is not over yet");
    if (evidence.room_history !== "complete") return held("its rooms cannot be told (the window opens before the settlements this office has read)", { note: evidence.room_note });
    // POS-1203: the event has ended and its rooms are told: fix them to its own window now, best effort and before anything is signed, so the
    // completion's own timing is what it was (a failure here is the replay's to catch up, never a held completion)
    await freezeEventRooms(row, collect, { env });
    // its sparks: one per room, each on its own frozen frame (at most EVENT_SPARKS_MAX, in start order), or confirmed silence's one
    const decl = got.decl ?? sparkDeclarations(row, evidence, { roomsPlace: await worldRoomsPlace(roomsPlace) });
    if (decl.held) return held(decl.held);
    const k = decl.sparks.length;
    // POS-1808: the host's choice, as the row stands (the receipt checks it again, FOR UPDATE): off unless switched on
    const chosen = !keepsAllSparks(row.fields);

    // 3 · the ledger first: a fresh completion, or the retry of one whose lines landed and whose store transaction did not
    const by = String(row.fields.stake.by);
    const n = Number(row.fields.stake.n);
    // the town's engine is the office's pinned copy, checked against the clone (POS-994): a pin stop answers by name, nothing signed
    const mint = await importTownTool(clone, "stamp-mint.mjs");
    const ws = await importTownTool(clone, "world-stake.mjs");
    const path = join(clone, "WHITE_PAGES", "stamp-ledger.md");
    const { readFileSync } = await import("node:fs");
    const entries = mint.parseStampLedger(readFileSync(path, "utf8"));
    const position = postPositionOf(entries, row.id, by);
    let recovering = null;
    if (position.returned && chosen) {
      // POS-1808: the host chooses, so this completion's batch is the return ALONE; one with backing after it was not this road's
      // (a mark that could be one of its sparks: its own slug, or that slug numbered, § freeSparkSlugs; the host's stake on any other mark
      // may simply be the ledger's next line, and says nothing of this event)
      const base = String(row.id).split("/").slice(1).join("/");
      const its = (id) => id === `${by}/${base}` || (id.startsWith(`${by}/${base}-`) && /^[0-9]+$/.test(id.slice(`${by}/${base}-`.length)));
      if (landedCompletionOf(entries, row.id, by, n)?.sparks.slice(0, 1).some(its))
        return refusal(503, `the ledger has returned "${row.id}"'s stake to ${by} with spark backing after it, and its host chooses which sparks to keep`,
          "the office's record and the town's ledger disagree; nothing was written — the operator reconciles it");
      recovering = { sparks: [] };
    } else if (position.returned) {
      // the retry FOLLOWS THE RECEIPT the ledger already holds: this completion's exact batch, or nothing — never re-signed
      recovering = landedCompletionOf(entries, row.id, by, n);
      if (!recovering)
        return refusal(503, `the ledger has returned "${row.id}"'s stake to ${by}, but not as this completion's batch (no spark backing follows it)`,
          "the office's record and the town's ledger disagree; nothing was written — the operator reconciles it");
      if (recovering.sparks.length !== k)
        return refusal(503, `the ledger's batch for "${row.id}" backs ${recovering.sparks.length} spark(s), and its rooms make ${k}`,
          "the office's record and the town's ledger disagree; nothing was written — the operator reconciles it");
    } else if (position.n !== n)
      return refusal(503, `the ledger holds ${position.n} on "${row.id}" for ${by}, and the event's record says ${n}`,
        "the office's record and the town's ledger disagree; nothing was written — the operator reconciles it");
    if (!chosen && n < k * EVENT_SPARK_BACKING)
      return refusal(503, `"${row.id}"'s stake of ${n} cannot back its ${k} sparks`, "nothing was written — the operator reconciles it");
    if (chosen) return await completeChosen(row, { clone, keyPem, env, now, date, via, planLeave, evidence, decl, by, n, recovering, mint, path, pen, store, journal });

    // 3b · the ids, under the host household's own keys (its drafts count as used): the ledger's, on a retry — each still unheld
    const base = String(row.id).split("/").slice(1).join("/");
    let slugs;
    if (recovering) {
      slugs = recovering.sparks.map(leaf);
      const unheld = recovering.sparks.every((id) => id.split("/")[0] === by) && new Set(slugs).size === k
        && await pen.officeWrite(async (q) => { for (const s of slugs) if (!(await sparkIdFree(q, by, s))) return false; return true; }, { household: row.household, env });
      if (!unheld)
        return refusal(503, `the ledger's batch for "${row.id}" names ${listed(recovering.sparks)}, which this office already holds as other marks or claims`,
          "an existing mark is never adopted as an event's spark; nothing was written — the operator reconciles it");
    } else {
      slugs = await pen.officeWrite((q) => freeSparkSlugs(q, by, base, k), { household: row.household, env });
      if (!slugs) return held("no free spark ids under its slug");
    }
    const ids = slugs.map((s) => `${by}/${s}`);

    // 2 · every spark, judged by the mark road's own leave, written by nobody yet: one that would not go forward holds them all
    const planner = planLeave ?? (await import("./world.mjs")).planSparkLeave;
    const prepared = [];
    for (let i = 0; i < k; i++) {
      const { room, ...d } = decl.sparks[i];
      const which = room ? `its spark for room ${room}` : "its spark";
      const leave = await planner({ by, household: row.household, slug: slugs[i], body: String(row.title), ...d, stamps: EVENT_SPARK_BACKING });
      if (leave?.refused) return held(`${which} would not go forward: ${leave.refused.defect}`, { hint: leave.refused.hint });
      if (!leave?.planned || leave.put_forward !== true) return held(`${which} would not go forward with its 1 stamp (the mark road kept it a draft)`);
      prepared.push(await journal.prepareActFlipped(leave.entry));
    }

    // 4 · signed (a fresh completion only): the whole return, then each spark's own stake, in the collection's order
    if (!recovering) {
      mint.appendSigned(clone, [mint.postReturnLine({ date, post: row.id, handle: by, n })], keyPem);
      for (const id of ids) {
        const staked = ws.worldStakeApply(clone, { handle: by, mark: id, n: EVENT_SPARK_BACKING, via, date }, keyPem);
        if (staked.applied !== EVENT_SPARK_BACKING) return refusal(503, `${id}'s backing did not apply (${staked.reason ?? "applied " + staked.applied})`, "nothing was written; the lines are put back");
      }
    }
    const plan = await planStampedCommit(clone, { env });
    const { syncStampLinesVia } = await import("./stamp-lines.mjs");
    const backing = k * EVENT_SPARK_BACKING;

    // 5 · ONE transaction: every spark and its lock, the receipt naming the collection, and last the ledger
    return await pen.officeWrite(async (client) => {
      const acts = [];
      for (let i = 0; i < k; i++) {
        if (!(await sparkIdFree(client, by, slugs[i]))) throw Object.assign(new Error("moved"), { code: 409, defect: `${ids[i]} was taken meanwhile`, hint: "nothing was written; the next tick tries again" });
        acts.push((await journal.writePreparedVia(client, prepared[i])).actId);
        await stakeGuard(ids[i])(client);
      }
      const receipt = await store.recordCompletionVia(client, row.id, { sparks: ids, n, to: by, backing, now });
      // a fresh completion lands its lines last; a retry's lines are already in git, so only the store's copy of them is recorded
      const landed = recovering
        ? (plan ? (await syncStampLinesVia(client, clone, { engine: plan.engine }), { recovered: true }) : { recovered: true })
        : await landPlannedVia(client, clone, plan, [path], `event complete: ${row.id} -> ${k === 1 ? `spark ${ids[0]}` : `${k} sparks (${listed(ids)})`} · ${n} home, ${backing} backing`, { env });
      if (landed?.moved) throw Object.assign(new Error("moved"), { code: 409, defect: "the stamp ledger moved while the completion was landing", hint: "nothing was written; the next tick tries again" });
      if (landed?.error) throw Object.assign(new Error("not landed"), landed.error);
      return { event: row.id, completed: true, sparks: ids, spark_acts: acts, act_id: receipt.act_id,
        stake: { returned: n, to: by, backing, home: n - backing },
        ...(landed?.commit ? { commit: landed.commit } : {}), ...(recovering ? { recovered: "its lines were already in the ledger; only the store's half was written" } : {}),
        rooms: evidence.rooms.map((r) => r.id), ...(decl.beyond ? { rooms_beyond_cap: decl.beyond } : {}), present: evidence.present };
    }, { household: prepared[0].household ?? row.household, env });
  } catch (e) { return asAnswer(e); }
}

/**
 * THE HOST CHOOSES (POS-1808): the staked completion's own steps from the ids on, for an event whose host left keep_all_sparks off.
 * Every room's spark is made as the host's PRIVATE DRAFT (the free event's road: the household the host's acts file drafts in, the
 * mark road unstaked, each must stay a draft or none is made), the whole stake comes home, and nothing is backed — in ONE store
 * transaction with the ledger's landing, or not at all. `recovering` is set when the return already landed (the store's half only).
 */
async function completeChosen(row, { clone, keyPem, env, now, date, via, planLeave, evidence, decl, by, n, recovering, mint, path, pen, store, journal }) {
  const held = (why, extra = {}) => ({ event: row.id, held: why, ...extra });
  const { planStampedCommit, landPlannedVia, syncStampLinesVia } = await import("./stamp-lines.mjs");
  const k = decl.sparks.length;
  const house = await (await import("./world2-claims.mjs")).claimHouseholdFor({ actor: by }, env);
  const slugs = await pen.officeWrite((q) => freeSparkSlugs(q, by, String(row.id).split("/").slice(1).join("/"), k), { household: house, env });
  if (!slugs) return held("no free spark ids under its slug");
  const ids = slugs.map((s) => `${by}/${s}`);
  const planner = planLeave ?? (await import("./world.mjs")).planSparkLeave;
  const prepared = [];
  for (let i = 0; i < k; i++) {
    const { room, ...d } = decl.sparks[i];
    const which = room ? `its offer for room ${room}` : "its offer";
    // stamps OMITTED, never 0: the leave door's new-draft contract. An explicit 0 is a stake, and on ground whose minimum is 0 (the
    // host's own parcel) it puts the spark forward, which held the whole completion with its 20 stamps (POS-1808 FIX 1)
    const leave = await planner({ by, household: row.household, slug: slugs[i], body: String(row.title), ...d });
    if (leave?.refused) return held(`${which} would not be made: ${leave.refused.defect}`, { hint: leave.refused.hint });
    if (!leave?.planned || leave.put_forward === true) return held(`${which} would not stay the host's draft`);
    const p = await journal.prepareActFlipped(leave.entry);
    if (!p.draft) return held(`${which} would be written as a public act, not a draft — nothing was made`);
    prepared.push(p);
  }
  // signed (a fresh completion only): the whole return, and nothing after it
  if (!recovering) mint.appendSigned(clone, [mint.postReturnLine({ date, post: row.id, handle: by, n })], keyPem);
  const plan = await planStampedCommit(clone, { env });
  const notOffered = decl.beyond?.length ?? 0;
  return await pen.officeWrite(async (client) => {
    for (let i = 0; i < k; i++) {
      if (!(await sparkIdFree(client, by, slugs[i]))) throw Object.assign(new Error("moved"), { code: 409, defect: `${ids[i]} was taken meanwhile`, hint: "nothing was written; the next tick tries again" });
      await journal.writePreparedVia(client, prepared[i]);
    }
    const receipt = await store.recordCompletionVia(client, row.id, { sparks: [], n, to: by, backing: 0, now, chosen: true, roomsNotOffered: notOffered });
    const landed = recovering
      ? (plan ? (await syncStampLinesVia(client, clone, { engine: plan.engine }), { recovered: true }) : { recovered: true })
      : await landPlannedVia(client, clone, plan, [path], `event complete: ${row.id} -> ${n} home; its host chooses which sparks to keep (via ${via})`, { env });
    if (landed?.moved) throw Object.assign(new Error("moved"), { code: 409, defect: "the stamp ledger moved while the completion was landing", hint: "nothing was written; the next tick tries again" });
    if (landed?.error) throw Object.assign(new Error("not landed"), landed.error);
    // no draft's id, count or word: the keep tick prints this answer to its log (deploy/event-sparks-pass.mjs), and the drafts are the host's alone
    return { event: row.id, completed: true, chosen: true, act_id: receipt.act_id,
      stake: { returned: n, to: by, backing: 0, home: n },
      ...(landed?.commit ? { commit: landed.commit } : {}), ...(recovering ? { recovered: "its return was already in the ledger; only the store's half was written" } : {}),
      rooms: evidence.rooms.map((r) => r.id), ...(notOffered ? { rooms_not_offered: notOffered } : {}), present: evidence.present };
  }, { household: prepared[0].household ?? house, env });
}

/**
 * A FREE EVENT'S COMPLETION (Darko 23:15/23:17 EST via Wright 04:17Z): the same sparks, made as its host's PRIVATE DRAFTS through
 * the same mark road, unstaked — the household's own draft road (007), so they are visible under its keys and nowhere else. No
 * ledger line, no charge, no backing, no publication. ONE officeWrite: every draft (each must stay a private draft, or none is
 * made) and the event's receipt — which names no draft, no count and no words: the public row and its act say only that it
 * completed, free (events-store § recordFreeCompletionVia). The host is told through needs-you (§ THE HOST'S INVITATION).
 */
/** The World's one-room place: the one handed in (a test's), else the engine's own (null when its pin has none). */
async function worldRoomsPlace(given) {
  return given !== undefined ? given : (await import("./world.mjs")).sparkRoomsPlace();
}

async function completeFreeEvent(row, { env, now, edges, planLeave, roomsPlace, draftsFrom, preparation }) {
  const held = (why, extra = {}) => ({ event: row.id, held: why, ...extra });
  if (row.fields.completed) return held("already complete");
  if (row.state === "cancelled") return held("cancelled: no spark is made");
  if (Date.parse(row.ends) > now) return held("not ended");
  // PROSPECTIVE ONLY (Wright 04:58:48Z): a free event's drafts are made only when its own end is after the one configured cutoff —
  // the event's instant, never this tick's clock; none configured, none made. Here, at the boundary every caller passes.
  if (!Number.isFinite(draftsFrom)) return held("free events' drafts are unconfigured (no cutoff is set): held, not found ineligible");
  if (!(Date.parse(row.ends) > draftsFrom)) return held(`it ended at or before the free events' cutoff (${new Date(draftsFrom).toISOString()}): no drafts are made for it`);
  const pen = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.eventSparks);
  const store = await import("./events-store.mjs");
  const journal = await import("./world-journal.mjs");
  const read = {};   // POS-1327, as completeEvent does
  const got = preparation === undefined
    ? { evidence: await eventEvidenceReleased(pen, row, { now, edges, collect: read, env }), collect: read }
    : await preparedEvidence(row, preparation, { env });
  if (got.stale) return stalePreparation(got.stale);
  const { evidence, collect } = got;
  if (!evidence?.complete) return held("its window is not over yet");
  if (evidence.room_history !== "complete") return held("its rooms cannot be told (the window opens before the settlements this office has read)", { note: evidence.room_note });
  await freezeEventRooms(row, collect, { env });      // POS-1203, as completeEvent does
  const decl = got.decl ?? sparkDeclarations(row, evidence, { roomsPlace: await worldRoomsPlace(roomsPlace) });
  if (decl.held) return held(decl.held);
  const k = decl.sparks.length;
  const by = String(row.author);
  // the household the host's own acts file drafts in: its drafts are seen there (ids already used), and the new ones land there
  const house = await (await import("./world2-claims.mjs")).claimHouseholdFor({ actor: by }, env);
  const slugs = await pen.officeWrite((q) => freeSparkSlugs(q, by, String(row.id).split("/").slice(1).join("/"), k), { household: house, env });
  if (!slugs) return held("no free spark ids under its slug");
  const planner = planLeave ?? (await import("./world.mjs")).planSparkLeave;
  const prepared = [];
  for (let i = 0; i < k; i++) {
    const { room, ...d } = decl.sparks[i];
    const which = room ? `its draft for room ${room}` : "its draft";
    // stamps omitted, never 0 (the new-draft contract; an explicit 0 puts a spark on its host's own parcel forward: POS-1808 FIX 1)
    const leave = await planner({ by, household: row.household, slug: slugs[i], body: String(row.title), ...d });
    if (leave?.refused) return held(`${which} would not be made: ${leave.refused.defect}`, { hint: leave.refused.hint });
    if (!leave?.planned || leave.put_forward === true) return held(`${which} would not stay a draft`);
    const p = await journal.prepareActFlipped(leave.entry);
    // a draft that would mirror a public act is not private: none is made
    if (!p.draft) return held(`${which} would be written as a public act, not a draft — nothing was made`);
    prepared.push(p);
  }
  return await pen.officeWrite(async (client) => {
    for (let i = 0; i < k; i++) {
      if (!(await sparkIdFree(client, by, slugs[i]))) throw Object.assign(new Error("moved"), { code: 409, defect: `${by}/${slugs[i]} was taken meanwhile`, hint: "nothing was written; the next tick tries again" });
      await journal.writePreparedVia(client, prepared[i]);
    }
    const receipt = await store.recordFreeCompletionVia(client, row.id, { now });
    return { event: row.id, completed: true, free: true, act_id: receipt.act_id, drafts: slugs.map((s) => `${by}/${s}`) };
  }, { household: prepared[0].household ?? house, env });
}

async function execMain() {
  const { readFileSync, existsSync } = await import("node:fs");
  const { resolve, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const here = dirname(fileURLToPath(import.meta.url));
  const clone = process.env.TOWN_CLONE ?? resolve(here, "..", "town-clone");
  const keyPath = process.env.STAMP_KEY ?? "/srv/postmark-office/stamp-key.pem";
  const payload = JSON.parse(process.argv[2] ?? "{}");
  let result;
  if (!existsSync(keyPath)) result = refusal(409, "not-yet-open", "the office has no pen key configured for the stamp-ledger");
  else if (payload.mode !== "post" && payload.mode !== "cancel") result = refusal(422, `unknown mode ${JSON.stringify(payload.mode)}`, "mode: post | cancel");
  else {
    const keyPem = readFileSync(keyPath, "utf8");
    const { penTransaction } = await import("./write.mjs");
    const { freshenExec } = await import("./clone-fresh.mjs");
    const { townDay } = await import("./votes.mjs");
    const date = payload.date ?? townDay();
    result = await penTransaction(clone, async () => {
      freshenExec(clone); // POS-382: a dirty copy is answered by name (503) and exits, before anything is written
      return payload.mode === "post"
        ? stakedPost({ ...payload, date }, { clone, keyPem })
        : stakedCancel({ ...payload, date }, { clone, keyPem });
    });
  }
  // the store pool would hold the process open: the answer is written, then the exit
  process.stdout.write(JSON.stringify(result) + "\n", () => process.exit(0));
}

const isMain = await (async () => {
  if (!process.argv[1]) return false;
  const { realpathSync } = await import("node:fs");
  const { pathToFileURL, fileURLToPath } = await import("node:url");
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) execMain().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
