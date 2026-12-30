// spark-verb.mjs — ONE VERB TO MAKE A SPARK: world { do: "spark" } (POS-1222).
//
// Darko, 2026-11-24 14:24 EST, after asking how residents post sparks today (only through leave-mark with kind: "spark", with no
// guide and no site button): "we should probaby make a create-spark do: verb first". The law (World, LOGOS § The spark, "One act
// makes it"): the resident class grants `spark`, its residue the spark class, so the blurb is the spark class's own body.
//
// WHAT IT IS. A thin layer over leave-mark. A resident gives the recounting and ONE tie (an event, a circle, or neither); this
// module fills in what the class law says the rest is, builds the leave-mark call a resident would otherwise have had to write by
// hand, and hands it to leave-mark. Nothing is written here: the draft, its stake, its preview and every refusal of the mark road
// are leave-mark's own, unchanged (one act, one law, no second mechanism). The answer is leave-mark's answer, whole, plus one
// `spark` block saying what was filled in, the exact leave-mark call it made, the event's gallery and the publish step.
//
// WHAT THE CLASS LAW FILLS IN (World LOGOS/classes.md § The spark, CORE-70 calls 22 and 23; the office's frame rules,
// event-sparks.mjs § roomFrame, placeFrame):
//   · an EVENT: its time is its doors-open to its end; its place is its room's (the room's bounds, frozen when made, `rooms` a list
//     of one), or, with no talk at its place, the event's place in no room. Several rooms: the maker names one (`room`). The
//     maker's own `at` stands the spark outside the rooms (no room), still tied to the event.
//   · a CIRCLE (a say's act number): its time is its first say to its last; its place is its source room's; `circle_path` is the
//     circle's ancestry, top first, as the record resolves it.
//   · NEITHER: the maker states when (`experienced_at`, as the law requires), and its place is where they stand (or their `at`),
//     in no room.
// A SPARK IN NO ROOM IS AS SMALL AS THE MOMENT IT REMEMBERS (POS-1743/v, Darko 2026-12-20: "as small as a 1 by 1 placed mark, with 120 m
// as the most it can be, not the only size"): the maker's `extent`, else 120 × 120 (the 60 m radius, event-sparks.mjs § placeFrame).
// Whether a size is lawful is the World's own check at the leave door. A room's spark takes its room's sides: an extent beside a circle
// or a room, or for an event that resolves to a room, is refused by name, never dropped and never a way out of the room.
// A TIED SPARK'S TIME IS THE LAW'S, NOT THE MAKER'S (POS-1474): an event's doors-open to its end, a circle's first say to its last, filled in
// whatever the maker sent; an explicit experienced_at / experienced_until that says another moment is REFUSED, never silently changed. A spark
// tied to neither keeps the times the maker states. The headline (the mark's body) is `title`, or the
// recounting itself when it fits the 150 on one line. The slug is the house's own slug rule (events.mjs § slugFromTitle) over the
// headline, with the next free -2, -3 when it names a mark of the maker's already; a slug the maker gives is used as given.
//
// A SPARK IS NEVER ANCHORED (WLD-173's mark-lint: "a spark is never anchored: it writes no parent: and files at its id"; POS-1216).
// So `parent` and `parent_id` are refused by name: the maker's own link to another spark is `parent_spark`, which names and never
// places.

import { slugFromTitle } from "./events.mjs";
import { roomFrame, placeFrame } from "./event-sparks.mjs";
import { isUnconfirmed, STAKE_UNCONFIRMED } from "./unconfirmed.mjs"; // POS-2046: a stake whose landing is not known

export const SPARK_ACT = "spark";
export const SPARK_TOOL = "world_spark";
/** The mark's body, the spark's headline (the-town/character-cap, inherited by the spark class). */
export const HEADLINE_MAX = 150;
/** How many slug suffixes are tried before the door asks the maker for a slug. */
const SLUG_TRIES = 50;

const PROPERTIES = Object.freeze({
  recounting: { type: "string", description: "REQUIRED: what happened, in your own words. One line (a line break or a # would not read back whole); it is the spark's recounting, and its headline too when it fits 150 characters and you give no title" },
  title: { type: "string", description: "the headline, at most 150 characters: the spark's name in every view (the mark's body). Omit it and the recounting is the headline when it fits" },
  event: { type: "string", description: "tie it to an event, <host>/<slug> as town { read: \"calendar\" } lists it (an ended one is fine). Its time becomes the event's doors-open to its end, and its place the event's room: the one room its talk formed, or with nobody talking there the event's place. Give one tie at most: event or circle" },
  circle: { type: "number", description: "tie it to a circle: a say's act number (the `id` on a say line, or a stub's `circle`). Its time becomes the circle's first say to its last, its place the room the circle was spoken in, and circle_path the circle's ancestry" },
  room: { type: "string", description: "with event only: which of the event's rooms it belongs to, by the room's id (the event lists them: town { read: \"calendar\", args: { event } }). Needed when the event's talk formed more than one room. With a room or without one, a spark tied to the event joins its gallery once it stands at a settlement, unless its rooms can't be told" },
  at: { type: "object", description: "where it happened, grid metres east/south of the Origin. With no tie, the default is where you stand; with an event, it stands the spark at this point instead of in the event's room (still tied to the event, so it still joins its gallery once it stands at a settlement, unless the event was cancelled or its rooms can't be told). Either way it stands in no room: 120 × 120 m about this point, or the extent you give. Not with circle", properties: { x: { type: "number" }, y: { type: "number" } } },
  extent: { type: "object", description: "how big the moment was, { w, h } in metres about the spark's at, for a spark in no room: each side from 1 up to 120 (a 1 × 1 placed mark at the least, 120 × 120 at the most). Omit it and it is 120 × 120. Not with circle or room, whose spark takes its room's own sides; with an event, give at too (or the event must have formed no room)", properties: { w: { type: "number" }, h: { type: "number" } } },
  experienced_at: { type: "string", description: "when it happened, YYYY-MM-DD or a full ISO 8601 time. REQUIRED with no tie; with an event or a circle it is theirs, filled in for you (an event's doors-open, a circle's first say), and one that says another moment is refused" },
  experienced_until: { type: "string", description: "when it ended (optional), in the same form. With no tie it is yours; with an event or a circle it is theirs, filled in for you (an event's end, a circle's last say), and one that says another moment is refused" },
  image: { type: "string", description: "one picture's URL on the town's media host (upload it first: upload_media, or POST /media): the mark's own image, as leave-mark's image takes it" },
  picture: { type: "string", description: "the older name for image, still taken: written as the spark's image when the media host holds it. Given with image, picture is the one shown" },
  image_prompt: { type: "string", description: "the words a picture of it was or could be made from, one line" },
  acts: { type: "array", items: { type: "number" }, description: "the act numbers it remembers" },
  present: { type: "array", items: { type: "string" }, description: "who was there: household identifiers" },
  parent_spark: { type: "string", description: "your spark's own link to another spark, <by>/<slug>. It names it and never places this one: a spark is never anchored, so it takes no parent" },
  slug: { type: "string", description: "the mark's leaf name, kebab-case (optional): made from the headline when omitted, with -2, -3 when that name is already one of your marks" },
  put_forward: { type: "number", description: "put it forward in the same call with this many of your ✦ (leave-mark's stakes: its stamps), so the next settlement takes it to ordinary acceptance. Omit it and it stays your household's draft; the answer says how to put it forward later" },
  preview: { type: "boolean", description: "true = say what the spark WOULD be, filled in, and write nothing (leave-mark's own preview)" },
  handle: { type: "string", description: "which of YOUR residents is sparking it (omit if your key holds one)" },
});

/** The flat tool `world { do: "spark" }` dispatches to: its schema is the act's field list (world-apex.mjs § fieldsFor). */
export const SPARK_TOOL_DEF = Object.freeze({
  name: SPARK_TOOL,
  description: "Spark a moment: a spark is a mark that remembers a moment, when it happened, where, and the recounting. Give the recounting and at most one tie, an event or a circle, or neither; the town fills in the rest by the spark class's own law (the time, the room, the place, the name) and leaves it as your household's draft, as any mark starts. put_forward: <stamps> puts it forward in the same call; preview: true shows what it would be and writes nothing. Underneath it is leave-mark with kind: \"spark\", which keeps working: this is the same act with the machinery filled in. Served through world { do: \"spark\" }; this flat is its schema and is not listed.",
  inputSchema: { type: "object", properties: PROPERTIES, required: ["recounting"], additionalProperties: false },
});

const fail = (code, defect, hint) => Object.assign(new Error(defect), { code, defect, hint });
const NOTHING = "Nothing was written.";
const has = (v) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");
const iso = (v) => new Date(typeof v === "number" ? v : Date.parse(v)).toISOString();
// A POINT IS TWO FINITE NUMBERS AS WRITTEN (World LOGOS § The spark; tools/spark.mjs: "never coerced"): null, false, "" and "5" are not coordinates, and
// Number() would have made the first three zero before leave-mark could see the mistake. A legitimate 0 stays 0.
const num = (v) => typeof v === "number" && Number.isFinite(v);
const point = (at) => at && typeof at === "object" && !Array.isArray(at) && num(at.x) && num(at.y) ? { x: at.x, y: at.y } : null;
// AN EXTENT IS TWO FINITE NUMBERS AS WRITTEN (POS-1743), the same rule as a point: never coerced, and whether the size is lawful (1 to 120 m a
// side with no room) is the World's own check at the leave door (tools/spark.mjs § sparkProblems), never a second bound kept here.
const size = (e) => e && typeof e === "object" && !Array.isArray(e) && num(e.w) && num(e.h) ? { w: e.w, h: e.h } : null;
/** A say's act number from a number or a string of digits, or null. */
const actNumber = (v) => {
  const n = typeof v === "number" ? v : /^\d{1,15}$/.test(String(v ?? "").trim()) ? Number(String(v).trim()) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

// ── the fill-in, pure: the leave-mark call a resident would write by hand ───────────────────────────────────────────────────

/**
 * The tie's part of the spark, from what the door read: `{ at, extent, properties, filled }`, or throws a refusal. Pure: the
 * event's view (`calendarAtOffice`'s `event`, its `evidence` beside it) and the circle (`circleOfRecord`) are handed in.
 */
/**
 * A TIED SPARK'S INTERVAL IS THE LAW'S (POS-1474; LOGOS § The spark, call 22): an event's doors-open to its end, a circle's first say to
 * its last. It is filled in whatever the maker sent; an explicit experienced_at / experienced_until that is not that same instant is
 * refused by name rather than silently changed. A circle with one say has no later end to fill, so an explicit end there is lawful only at that same
 * instant (World refuses only an end before the start); a different end is refused.
 */
function fillInterval(fields, props, filled, { from, to }, whose) {
  const want = { experienced_at: iso(from), ...(to != null ? { experienced_until: iso(to) } : {}) };
  // a one-say circle has no later end to fill, but World's rule refuses only an end BEFORE the start, so an explicit end at that same instant is lawful
  const sameEnd = to == null ? want.experienced_at : null;
  for (const k of ["experienced_at", "experienced_until"]) {
    if (!has(fields[k])) continue;
    const allowed = want[k] ?? (k === "experienced_until" ? sameEnd : undefined);
    if (!(allowed && Date.parse(fields[k]) === Date.parse(allowed)))
      throw fail(422, `${k} says another moment than ${whose}'s own`,
        `a spark tied to ${whose} takes its time from it (${allowed ? `${k} ${allowed}` : `no ${k}`}); leave ${k} off and it is filled in, or untie the spark to state your own times. ${NOTHING}`);
  }
  Object.assign(props, want); Object.assign(filled, want);
  // the same-instant end the maker gave is kept, in the normalized spelling, as the maker's own account of a moment that has no later end
  if (sameEnd && has(fields.experienced_until)) props.experienced_until = sameEnd;
}

export function tiePart(fields, { event = null, circle = null, standpoint = null } = {}) {
  const filled = {};
  const props = {};
  const own = (k) => has(fields[k]);
  // the maker's own extent (POS-1743), for a spark in no room only; judgeTies has refused it beside a circle or a named room
  const ownSize = fields.extent !== undefined ? size(fields.extent) : null;
  if (fields.extent !== undefined && !ownSize)
    throw fail(422, "extent: is { w, h }, two numbers", `metres about the spark's at (got ${JSON.stringify(fields.extent)}). ${NOTHING}`);
  if (circle) {
    if (fields.extent !== undefined) throw fail(422, "a circle's spark takes the sides of the room the circle was spoken in", `leave extent: off. ${NOTHING}`);
    const frame = roomFrame(circle.room);
    Object.assign(props, { rooms: [String(circle.room.id)], circle: circle.id, circle_path: circle.path });
    Object.assign(filled, { at: frame.at, extent: frame.extent, rooms: props.rooms, circle_path: circle.path });
    fillInterval(fields, props, filled, { from: circle.first_ms, to: circle.last_ms > circle.first_ms ? circle.last_ms : null }, "its circle");
    return { at: frame.at, extent: frame.extent, properties: props, filled };
  }
  if (event) {
    props.event = event.id;
    const window = event.evidence?.window ?? { from: event.doors_open, to: event.ends };
    fillInterval(fields, props, filled, window, "its event");
    const mine = point(fields.at);
    if (mine) {
      // the maker's own point: the spark stands there in none of the event's rooms, tied to the event, at the maker's extent or 120 × 120
      const f = placeFrame(mine, ownSize);
      if (!ownSize) filled.extent = f.extent;
      return { at: f.at, extent: f.extent, properties: props, filled };
    }
    const ev = event.evidence;
    const sayWhy = (why) => fail(422, `the event ${event.id} ${why}, so the spark's place can't be filled in from it`,
      `pass at: { x, y } to stand it at a point of your own (tied to the event, in none of its rooms). ${NOTHING}`);
    if (!ev) throw sayWhy(event.cancelled ? "was cancelled and keeps no rooms" : "has not opened its doors yet, so its talk has formed no room");
    const rooms = ev.rooms ?? [];
    if (has(fields.room)) {
      const named = rooms.find((r) => String(r.id) === String(fields.room).trim());
      if (!named) throw fail(422, `room ${JSON.stringify(String(fields.room).slice(0, 80))} is not one of the event's rooms`,
        `${event.id}'s rooms: ${rooms.map((r) => r.id).join(", ") || "(none)"}. ${NOTHING}`);
      return roomPart(named, props, filled);
    }
    if (ev.room_history !== "complete")
      throw sayWhy("can't tell the rooms its talk formed (" + (ev.room_note ?? "its record of talk is unavailable") + "); that is not the same as nobody talking");
    // an extent never sizes a room's spark: an event whose talk formed a room gives the spark that room's sides, so the maker's extent is refused
    // by name rather than dropped, or the spark taken out of its room
    if (ownSize && rooms.length)
      throw fail(422, `the event ${event.id} formed ${rooms.length === 1 ? "a room" : `${rooms.length} rooms`}, and a room's spark takes its room's own sides`,
        `leave extent: off to place it in ${rooms.length === 1 ? "its room" : "one of them (room:)"}, or pass at: { x, y } to stand it at your own point with this extent, tied to the event and in none of its rooms. ${NOTHING}`);
    if (rooms.length === 1) return roomPart(rooms[0], props, filled);
    if (rooms.length > 1)
      throw fail(422, `the event ${event.id} formed ${rooms.length} rooms, and a spark binds one at most`,
        `name one with room: ${rooms.map((r) => `"${r.id}"`).join(", ")} (each room's spark is its own), or pass at: to stand it outside them. ${NOTHING}`);
    // nobody talked at its place in its window: the event's place, in no room, at the maker's extent or 120 × 120 (event-sparks.mjs § placeFrame)
    const f = placeFrame(event.place, ownSize);
    Object.assign(filled, ownSize ? { at: f.at } : { at: f.at, extent: f.extent });
    return { at: f.at, extent: f.extent, properties: props, filled };
  }
  // neither: the maker states when, and stands it where they are (or at their own point)
  if (!own("experienced_at"))
    throw fail(422, "a spark tied to nothing needs experienced_at: when it happened",
      `give experienced_at (YYYY-MM-DD or an ISO time), or tie it to an event or a circle, whose time is filled in. ${NOTHING}`);
  const mine = point(fields.at);
  const where = mine ?? point(standpoint);
  if (!where) throw fail(422, "the office could not tell where you stand", `pass at: { x, y } for where it happened. ${NOTHING}`);
  const f = placeFrame(where, ownSize);
  Object.assign(filled, { ...(mine ? {} : { at: f.at }), ...(ownSize ? {} : { extent: f.extent }) });
  return { at: f.at, extent: f.extent, properties: props, filled };
}

function roomPart(room, props, filled) {
  const frame = room.frame ?? roomFrame(room);
  props.rooms = [String(room.id)];
  Object.assign(filled, { at: frame.at, extent: frame.extent, rooms: props.rooms });
  return { at: frame.at, extent: frame.extent, properties: props, filled };
}

/** The ties, judged before anything is read: one at most, and the fields that belong to only one of them. */
export function judgeTies(fields) {
  for (const k of ["parent", "parent_id"])
    if (fields[k] !== undefined)
      throw fail(422, `a spark takes no ${k}: a spark is never anchored`,
        `it files at its own id and writes no parent (World's spark class). To link it to another spark, name that spark as parent_spark: "<by>/<slug>"; it names it and never places this one. ${NOTHING}`);
  if (!has(fields.recounting) || typeof fields.recounting !== "string")
    throw fail(422, "a spark needs its recounting", `recounting: what happened, in your own words (call 5: "a time and a place and a recounting"). ${NOTHING}`);
  const tiedEvent = has(fields.event), tiedCircle = fields.circle !== undefined && fields.circle !== null;
  if (tiedEvent && tiedCircle)
    throw fail(422, "one tie at most: event or circle", `a spark here ties to an event or to a circle, or to neither. ${NOTHING}`);
  if (tiedCircle && actNumber(fields.circle) == null)
    throw fail(422, "circle: is a say's act number", `the \`id\` on a say line, or a stub's \`circle\` (got ${JSON.stringify(fields.circle)}). ${NOTHING}`);
  if (has(fields.room) && !tiedEvent)
    throw fail(422, "room: names one of an event's rooms", `pass it beside event: "<host>/<slug>". A circle's room is the room it was spoken in. ${NOTHING}`);
  if (tiedCircle && fields.at !== undefined)
    throw fail(422, "a circle's spark stands in the room the circle was spoken in", `leave at: off (the room's place is filled in), or drop circle: to stand it at your own point. ${NOTHING}`);
  if (has(fields.room) && fields.at !== undefined)
    throw fail(422, "room: and at: say two places", `room: puts it in one of the event's rooms; at: stands it at your own point outside them. Give one. ${NOTHING}`);
  if (fields.at !== undefined && !point(fields.at))
    throw fail(422, "at: is { x, y }, two numbers", `grid metres east/south of the Origin (got ${JSON.stringify(fields.at)}). ${NOTHING}`);
  // A MAKER'S EXTENT (POS-1743) sizes a spark in no room. A room's spark takes its room's own sides, so an extent never detaches it from its room
  // and is never laid over the room's frame: with a circle or a named room it is refused by name, before anything is read.
  if (fields.extent !== undefined) {
    if (tiedCircle)
      throw fail(422, "a circle's spark takes the sides of the room the circle was spoken in", `leave extent: off (the room's place is filled in), or drop circle: to stand it at your own point with this extent. ${NOTHING}`);
    if (has(fields.room))
      throw fail(422, "room: and extent: say two frames", `room: puts it in one of the event's rooms, with that room's own sides; extent: sizes a spark in no room. Give one (with extent, pass at: to stand it at your own point). ${NOTHING}`);
    if (!size(fields.extent))
      throw fail(422, "extent: is { w, h }, two numbers", `metres about the spark's at, each side from 1 up to 120 for a spark in no room (got ${JSON.stringify(fields.extent)}). ${NOTHING}`);
  }
  return { event: tiedEvent ? String(fields.event).trim() : null, circle: tiedCircle ? actNumber(fields.circle) : null };
}

/** The headline: the title, or the recounting when it fits the mark's 150 on one line. */
export function headlineOf(fields) {
  if (has(fields.title)) return { body: String(fields.title).trim(), from: "title" };
  const r = String(fields.recounting).trim();
  if ([...r].length <= HEADLINE_MAX && !/[\r\n]/.test(r)) return { body: r, from: "recounting" };
  throw fail(422, `the recounting is ${[...r].length} characters, too long to be the headline too`,
    `give it a title: at most ${HEADLINE_MAX} characters, its name in every view (the recounting stays whole). ${NOTHING}`);
}

/** The spark's own optional parts, passed through as the class's properties by name (leave-mark § properties). */
const PASSED = ["recounting", "experienced_at", "experienced_until", "picture", "image_prompt", "acts", "present", "parent_spark"];

/**
 * THE LEAVE-MARK CALL, assembled: what a resident would have written by hand. `slug` is resolved by the caller (it may read the
 * store); everything else here is pure.
 */
export function leaveMarkCall(fields, { slug, body, tie }) {
  const properties = {};
  for (const k of PASSED) if (fields[k] !== undefined && fields[k] !== null) properties[k] = fields[k];
  Object.assign(properties, tie.properties);
  // a tied spark's times are the filled ones (tie.properties above replaced anything sent); a spark tied to neither keeps the maker's, passed above
  return {
    ...(has(fields.handle) ? { handle: String(fields.handle).trim() } : {}),
    kind: "spark", slug, body, at: tie.at, extent: tie.extent, properties,
    // the picture's main field is the mark's own image (POS-1630); an older `picture` rides properties, and the door writes it as the image
    ...(fields.image !== undefined && fields.image !== null ? { image: fields.image } : {}),
    ...(fields.put_forward !== undefined && fields.put_forward !== null ? { stamps: fields.put_forward } : {}),
    ...(fields.preview === true ? { preview: true } : {}),
  };
}

// ── the readers, each a door's own read, handed in so a test can stand in for them ──────────────────────────────────────────

/** One event, as the calendar answers it (events-store.mjs § calendarAtOffice): the view, its evidence beside it. */
async function eventOfOffice(id) {
  const { calendarAtOffice } = await import("./events-store.mjs");
  try { return (await calendarAtOffice({ event: id })).event; }
  catch (e) {
    if (e?.code === 404) throw fail(422, `event ${JSON.stringify(String(id).slice(0, 80))} names no event`,
      `an event's id is <host>/<slug>, as town { read: "calendar" } lists it (an ended one is fine). ${NOTHING}`);
    if (e?.code && e?.defect) throw fail(e.code, e.defect, `${e.hint ?? ""} ${NOTHING}`.trim());
    throw fail(503, "the event could not be read just now", `the calendar lives in the office's record, which did not answer; ask again shortly. ${NOTHING}`);
  }
}

/**
 * Every say of one circle, from the town's record of conversations (world2-serve § /world2/conversations, ?circle=), page by page, until
 * the producer says the subtree has ended (no `next.after`). The law rules no length, age or span cap on a circle, so there is no page
 * cap here either: a prefix is never read as the whole interval (POS-1474). `pageOf(params)` is the page reader, handed in so a test can
 * stand a long circle's real pagination control flow in front of it; the office's own is world2Serve's. A cursor that does not advance
 * would loop for ever, so it is refused as an unreadable record, which is not a cap on how long a circle may be.
 */
export async function circleOfRecordWith(id, pageOf) {
  let after = null, room = null, path = null, first = Infinity, last = -Infinity;
  const seen = new Set();
  do {
    const r = await pageOf(new URLSearchParams({ circle: String(id), ...(after != null ? { after: String(after) } : {}) }));
    if (r?.code !== 200) throw fail(r?.code === 422 ? 422 : 503, r?.body?.defect ?? "the record of conversations did not answer", `${r?.body?.hint ?? "ask again shortly"}. ${NOTHING}`);
    const f = r.body?.find;
    if (f?.refused) throw fail(422, f.refused.defect ?? String(f.refused), `${f.refused.hint ?? ""} ${NOTHING}`.trim());
    const page = f?.circle_read;
    if (!f || f.history === "unavailable" || !page || page.broken || !Array.isArray(page.path))
      throw fail(422, `circle ${id} can't be found whole in the town's record`,
        `${f?.note ?? "no conversation in the record holds it"}. A circle's spark needs its room and its way up to the top circle. ${NOTHING}`);
    room ??= f.room;
    path ??= page.path;
    for (const l of page.lines ?? []) { const t = Number(l.at_ms); if (Number.isFinite(t)) { first = Math.min(first, t); last = Math.max(last, t); } }
    after = page.next?.after ?? null;
    if (after != null) {
      if (seen.has(String(after))) throw fail(503, `circle ${id}'s record did not move on from page ${JSON.stringify(after)}`, `its continuation points back at itself, so the last say can't be reached; ask again shortly. ${NOTHING}`);
      seen.add(String(after));
    }
  } while (after != null);
  if (!room?.extent || !Number.isFinite(first)) throw fail(422, `circle ${id}'s room has no place in the record`, `its says carry no point to take a place from. ${NOTHING}`);
  return { id, room, path, first_ms: first, last_ms: last };
}

async function circleOfRecord(id) {
  const { world2Serve, world2ServeEnabled } = await import("./world2-serve.mjs");
  if (!world2ServeEnabled())
    throw fail(503, "the town's record of conversations is not read by this office", `so a circle's room and time can't be filled in here. ${NOTHING}`);
  return circleOfRecordWith(id, (params) => world2Serve("/world2/conversations", params));
}

/** Is <by>/<slug> already one of the maker's marks, published or a draft? The same two reads leave-mark's own check asks. */
async function idTakenOffice({ by, slug, household }) {
  const id = `${by}/${slug}`;
  const [{ canonForGuards }, { guardedLiveMarks }] = await Promise.all([import("./world.mjs"), import("./world2-guards.mjs")]);
  if (canonForGuards().byId.get(id)) return true;
  return (await guardedLiveMarks(null, { household, actor: by })).some((m) => m.id === id);
}

async function standpointOf(fields, key) {
  const { worldOrient } = await import("./world.mjs");
  const o = await worldOrient({ ...(has(fields.handle) ? { handle: fields.handle } : {}) }, key, { note: false });
  return o?.error ? null : point(o?.standpoint);
}

async function leaveMarkOffice(call, key) {
  const { leaveMarkViaOffice, WORLD_CLONE } = await import("./world.mjs");
  return leaveMarkViaOffice(WORLD_CLONE, call, key);
}

export const OFFICE_READERS = Object.freeze({ eventOf: eventOfOffice, circleOf: circleOfRecord, idTaken: idTakenOffice, standpointOf, leaveMark: leaveMarkOffice });

/** Who is sparking it: the top-level handle, else the key's one resident (leave-mark asks the same, and answers the refusal). */
const makerOf = (fields, key) => {
  if (has(fields.handle)) return String(fields.handle).trim();
  const held = [...(key?.handles ?? [])];
  return held.length === 1 ? held[0] : null;
};

/** The name: the maker's, or the headline's next free one among the maker's own marks. */
async function slugFor(fields, body, key, readers) {
  if (has(fields.slug)) return { slug: String(fields.slug).trim(), from: "given" };
  const base = slugFromTitle(body);
  if (!base) throw fail(422, "the headline makes no slug", `a slug is lowercase letters, digits and hyphens; give one: slug: "…". ${NOTHING}`);
  const by = makerOf(fields, key);
  // with no one maker to ask about, leave-mark refuses by its own words; the base is handed on untouched
  if (!by) return { slug: base, from: "headline" };
  const household = String(key?.household ?? "").trim() || null;
  for (let i = 1; i <= SLUG_TRIES; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    let taken;
    try { taken = await readers.idTaken({ by, slug, household }); }
    catch { throw fail(503, "the office could not read your marks, so it can't tell which names are free", `give a slug of your own, or ask again shortly. ${NOTHING}`); }
    if (!taken) return { slug, from: i === 1 ? "headline" : "headline, the next free" };
  }
  throw fail(422, `${base} and its next ${SLUG_TRIES - 1} numbers are all your marks' names`, `give a slug of your own. ${NOTHING}`);
}

/**
 * The publish step, in plain words, for the answer. It is DERIVED FROM LEAVE-MARK'S OWN ANSWER, never from what was asked (POS-1474;
 * world.mjs § townPostVisible's rule: the sentence cannot outrun the act): `put_forward` is the door's verdict on whether this act put
 * the mark forward, `stake_bounce` a stake that did not land. A stake of ✦0 on the commons, or one that bounced before the write, leaves
 * a draft whatever was asked; with no verdict at all (a lane that rules none) nothing is claimed.
 */
function publishStep(id, call, result) {
  if (call.preview) return { preview: true, says: `nothing was written. Call it again without preview to leave it as your household's draft${call.stamps != null ? `, with ✦${call.stamps} asked to put it forward (the preview's own \`put_forward\` says whether that would)` : ""}.` };
  const asked = call.stamps != null ? { asked: call.stamps } : {};
  const stakeCall = `world { do: "stake", args: { mark: "${id}", stamps: 1 } }`;
  const pf = result?.put_forward;
  const bounced = result?.stake_bounce != null;
  if (pf === true && !bounced)
    return { put_forward: true, ...asked, says: "leave-mark put it forward: the next settlement takes it to ordinary acceptance, and leave-mark's own `publishing` above says where it stands." };
  if (pf === true && isUnconfirmed(result.stake_bounce)) // POS-2046
    return { put_forward: true, stake_bounce: true, ...asked, says: `The spark itself went through: leave-mark put it forward. ${STAKE_UNCONFIRMED}` };
  if (pf === true)
    return { put_forward: true, stake_bounce: true, ...asked, says: `leave-mark put it forward, but its stake did not land (stake_bounce says why), so what stands behind it is only what \`publishing\` above says. To back it: ${stakeCall}.` };
  if (pf === false) {
    const why = bounced ? " (its stake did not land: stake_bounce says why)" : call.stamps != null ? ` (leave-mark's \`publishing\` above says why the ✦${call.stamps} asked did not put it forward)` : "";
    return { put_forward: false, draft: true, ...(bounced ? { stake_bounce: true } : {}), ...asked,
      says: `your household's draft: this act did not put it forward${why}. To put it forward: ${stakeCall}${call.stamps == null ? ", or next time spark it with put_forward: 1" : ""}.` };
  }
  return { put_forward: null, ...asked, says: "leave-mark gave no verdict on publication for this act, so nothing is claimed here: its own answer above (`publishing`, `stake_bounce`) says where the spark stands." };
}

// The gallery is the accepted sparks across the event's rooms AND the standing sparks that name the event (CONTRACT § POS-1204), and
// every event-tied spark names it (tiePart: props.event), so it joins either way once it stands. So `joins` is: tied to the event and will
// join once it stands (Platform, 19 December 2026, on #1544). Whether a room was named is `spark.filled.rooms`, unchanged.
// Two events show no gallery, so `joins` is false there (the independent review on #1544): a CANCELLED one keeps no evidence and so no
// gallery (events-store.mjs § calendarAtOffice), and one whose rooms can't be told has `gallery: null`, named sparks included (CONTRACT
// § POS-1204). An event not yet open has no evidence and is not cancelled: its gallery comes when its doors open, so it stays shown.
function galleryOf(event, call) {
  if (!event) return null;
  const shown = !event.cancelled && (event.evidence == null || event.evidence.room_history === "complete");
  const joins = call.properties.event === event.id && shown;
  const inRoom = Array.isArray(call.properties.rooms) && call.properties.rooms.length === 1;
  return { event: event.id, joins, read: `town { read: "calendar", args: { event: "${event.id}" } }`,
    says: !shown ? (event.cancelled
        ? "it names the event, but a cancelled event keeps no rooms and shows no gallery, so no gallery will show it"
        : "it names the event, but the event's rooms can't be told, so its gallery is unknown (null), this spark included")
      : inRoom ? "it names the event and one of its rooms, so the event's gallery shows it once it stands at a settlement (a gallery is accepted sparks only)"
      : "it names the event but none of its rooms, so the event's gallery still shows it once it stands at a settlement (a gallery is accepted sparks only)" };
}

/**
 * THE ACT. `fields` are the act's own (the apex's envelope, flattened, with the standpoint `handle`); `ctx` is the apex's
 * (`standpoint` when it has one). Throws the door's refusals, as every flat write verb does; the apex catches them.
 */
export async function sparkAct(fields = {}, key = null, ctx = {}, readers = OFFICE_READERS) {
  const ties = judgeTies(fields);
  const { body, from: headlineFrom } = headlineOf(fields);
  const event = ties.event ? await readers.eventOf(ties.event) : null;
  const circle = ties.circle != null ? await readers.circleOf(ties.circle) : null;
  const standpoint = !ties.event && ties.circle == null && !point(fields.at) ? (point(ctx?.standpoint) ?? await readers.standpointOf(fields, key)) : null;
  const tie = tiePart(fields, { event, circle, standpoint });
  const named = await slugFor(fields, body, key, readers);
  const call = leaveMarkCall(fields, { slug: named.slug, body, tie });
  const result = await readers.leaveMark(call, key);
  const by = makerOf(fields, key);
  const id = by ? `${by}/${named.slug}` : named.slug;
  return {
    ...result,
    spark: {
      id,
      filled: { ...(headlineFrom === "recounting" ? { body } : {}), ...(named.from !== "given" ? { slug: named.slug } : {}), ...tie.filled },
      leave_mark: { do: "leave-mark", args: call },
      ...(event ? { gallery: galleryOf(event, call) } : {}),
      publish: publishStep(id, call, result),
      note: "a spark is leave-mark with kind: \"spark\": `leave_mark` is the exact call this made, and the answer above is leave-mark's own",
    },
  };
}
