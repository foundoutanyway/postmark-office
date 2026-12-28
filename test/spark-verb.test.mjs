// spark-verb.test.mjs — world { do: "spark" } (POS-1222): one verb that makes a spark, a thin layer over leave-mark.
//
// Darko, 2026-11-24 14:24 EST: "we should probaby make a create-spark do: verb first". The law it fills in from is World's
// (LOGOS/classes.md § The spark): "An event's spark takes its doors-open to its end, or a circle's its first say to its last";
// "A room-bound spark takes its room's centre and sides as `at` and `extent`"; "With no room, the maker chooses its `at` and its extent",
// from 1 up to 120 m a side (POS-1743/v; before it, "an extent locked at 60 radius"); "A circle's spark uses its source room"; "a spark is
// never anchored".
//
// WHAT THIS RUNS. The act itself (spark-verb.mjs § sparkAct) with its readers handed in: the event as the calendar answers it, the
// circle as the record answers it, the maker's marks for the slug, and leave-mark as a RECORDER that answers like the door. So
// every assertion is about the exact leave-mark call the verb makes, and that the answer is leave-mark's own. That the real
// leave-mark door takes the call (its preview writing nothing, put_forward reaching its stake) is test/spark-verb-door.test.mjs.
// Every household, event, room and say here is invented.
//   node --import ./test/helpers/sparse-guard.mjs --test --test-concurrency=1 test/spark-verb.test.mjs

import test from "node:test";
import assert from "node:assert/strict";

const V = await import("../src/spark-verb.mjs");
const { roomFrame, placeFrame } = await import("../src/event-sparks.mjs");

const KEY = { household: "pica-house", handles: new Set(["pica"]) };
const DOORS = "2026-11-14T19:30:00.000Z", ENDS = "2026-11-14T22:00:00.000Z";
const ROOM_A = { id: "t1794686460000-pica", extent: { x0: 10, y0: 20, x1: 41, y1: 20, span_m: 31 } };
const ROOM_B = { id: "t1794686520000-seth", extent: { x0: 300, y0: 300, x1: 320, y1: 330, span_m: 36 } };
const withFrame = (r) => ({ ...r, frame: roomFrame(r) });
const eventView = (rooms, extra = {}) => ({ id: "pica/sorbet-opening", place: { x: 100, y: 200 }, doors_open: DOORS, ends: ENDS, cancelled: false,
  evidence: { window: { from: DOORS, to: ENDS }, complete: true, rooms: rooms.map(withFrame), room_history: "complete" }, ...extra });
const CIRCLE = { id: 50101, room: ROOM_A, path: [50090, 50101], first_ms: Date.parse("2026-11-14T20:01:00Z"), last_ms: Date.parse("2026-11-14T20:40:00Z") };
const DOOR_ANSWER = Object.freeze({ id: "pica/x", status: "draft", put_forward: false, publishing: "a draft: world_stake to put it forward", parent: null });

/** The readers, standing in for the office's; leave-mark records each call and answers like the door. */
function readers({ event = null, circle = null, taken = [], standpoint = { x: 7, y: 9 }, answer = DOOR_ANSWER } = {}) {
  const calls = [], asked = [];
  return {
    calls, asked,
    eventOf: async (id) => { asked.push(["event", id]); if (!event) throw Object.assign(new Error("x"), { code: 422, defect: "names no event" }); return event; },
    circleOf: async (id) => { asked.push(["circle", id]); return circle; },
    idTaken: async ({ by, slug }) => { asked.push(["slug", `${by}/${slug}`]); return taken.includes(`${by}/${slug}`); },
    standpointOf: async () => { asked.push(["standpoint"]); return standpoint; },
    leaveMark: async (call, key) => { calls.push({ call, key }); return { ...answer, id: `pica/${call.slug}` }; },
  };
}
const spark = (fields, r, ctx = {}) => V.sparkAct({ handle: "pica", ...fields }, KEY, ctx, r);
const refusedWith = (re) => (e) => e?.code === 422 && re.test(e.defect) && /Nothing was written\./.test(e.hint ?? "");

// ── each tie: the exact leave-mark call ────────────────────────────────────────────────────────────────────────────────────────

test('EVENT, ONE ROOM — LAW: "An event\'s spark takes its doors-open to its end" and "A room-bound spark takes its room\'s centre and sides": the call is the room\'s frame, the window, rooms: [the room]', async () => {
  const r = readers({ event: eventView([ROOM_A]) });
  const out = await spark({ recounting: "Pica opened the counter; the lemon one ran out first.", event: "pica/sorbet-opening" }, r);
  assert.equal(r.calls.length, 1, "leave-mark was called once");
  const f = roomFrame(ROOM_A);
  // the call a resident would have written by hand (set.mjs's shape: kind, slug, body, at, extent, properties)
  assert.deepEqual(r.calls[0].call, { handle: "pica", kind: "spark", slug: "pica-opened-the-counter-the-lemon-one-ran-out-first", body: "Pica opened the counter; the lemon one ran out first.",
    at: f.at, extent: f.extent, properties: { recounting: "Pica opened the counter; the lemon one ran out first.", event: "pica/sorbet-opening",
      experienced_at: DOORS, experienced_until: ENDS, rooms: [ROOM_A.id] } }, "LAW: the event's window and its one room's frozen frame");
  assert.deepEqual(out.spark.filled.rooms, [ROOM_A.id]);
  // until 19 December 2026 this message said naming the room "is what puts it in the gallery"; CONTRACT § POS-1204 says a spark
  // naming the event joins it with or without a room, so `joins` is true for every event-tied spark (Platform, on #1544)
  assert.equal(out.spark.gallery.joins, true, "it is tied to the event, so it joins its gallery once it stands");
  assert.deepEqual(out.spark.leave_mark, { do: "leave-mark", args: r.calls[0].call }, "the answer names the exact call it made");
});

// until 19 December 2026 this title ended "and NOT in the gallery"; CONTRACT § POS-1204 puts a spark naming the event in its gallery
// once it stands, room or none
test("EVENT, NOBODY TALKING — the event's place, 120 × 120 when no extent is named, no room, and still in the gallery once it stands", async () => {
  const r = readers({ event: eventView([]) });
  const out = await spark({ recounting: "A quiet table.", event: "pica/sorbet-opening" }, r);
  const call = r.calls[0].call;
  assert.deepEqual([call.at, call.extent], [placeFrame({ x: 100, y: 200 }).at, { w: 120, h: 120 }], "LAW: \"an extent locked at 60 radius\"");
  assert.equal("rooms" in call.properties, false, "no room is written");
  // until 19 December 2026 this asserted joins:false for a room-less event spark; CONTRACT § POS-1204: "a named Spark joins after it
  // stands at a settlement, and it appears with zero rooms", and this spark names the event, so the answer says it joins (Platform, on #1544)
  assert.equal(call.properties.event, "pica/sorbet-opening", "it names the event");
  assert.equal(out.spark.gallery.joins, true, "CONTRACT POS-1204: \"a named Spark joins after it stands at a settlement, and it appears with zero rooms\"");
  assert.equal("rooms" in out.spark.filled, false, "and the answer still says no room was taken");
});

test("EVENT, SEVERAL ROOMS — refused until the maker names one (\"a spark binds one room at most\"); named, that room's frame; an unknown room refused", async () => {
  const r = readers({ event: eventView([ROOM_A, ROOM_B]) });
  await assert.rejects(spark({ recounting: "x", event: "pica/sorbet-opening" }, r), refusedWith(/formed 2 rooms, and a spark binds one at most/));
  assert.equal(r.calls.length, 0, "nothing reached leave-mark");
  await spark({ recounting: "x", event: "pica/sorbet-opening", room: ROOM_B.id }, r);
  assert.deepEqual([r.calls[0].call.at, r.calls[0].call.properties.rooms], [roomFrame(ROOM_B).at, [ROOM_B.id]]);
  await assert.rejects(spark({ recounting: "x", event: "pica/sorbet-opening", room: "t1-nobody" }, r), refusedWith(/is not one of the event's rooms/));
});

test("EVENT, THE MAKER'S OWN POINT — at: stands it there, 120 × 120 when no extent is named, still tied to the event, in no room; the time is still the event's", async () => {
  const r = readers({ event: eventView([ROOM_A]) });
  const out = await spark({ recounting: "On the way home.", event: "pica/sorbet-opening", at: { x: 500, y: 600 } }, r);
  const call = r.calls[0].call;
  assert.deepEqual([call.at, call.extent], [{ x: 500, y: 600 }, { w: 120, h: 120 }]);
  assert.equal(call.properties.event, "pica/sorbet-opening");
  assert.equal("rooms" in call.properties, false);
  assert.equal(call.properties.experienced_at, DOORS, "the doors-open: a tied spark's time is the law's");
  assert.equal(call.properties.experienced_until, ENDS);
  assert.equal(out.spark.filled.experienced_at, DOORS);
  assert.equal(out.spark.gallery.joins, true, "CONTRACT POS-1204: standing at its own point, in no room, it still names the event and joins its gallery once it stands");
});

// The independent review on #1544 (finding 1): two events show no gallery, so a spark that names them joins none. A CANCELLED event keeps no
// evidence and so no gallery (events-store.mjs § calendarAtOffice computes evidence only when the row is not cancelled), and CONTRACT § POS-1204:
// "A gallery whose rooms genuinely cannot be told is still `null` (unknown, not none), named Sparks included". At c790a814 these answered joins:true.
const CANCELLED = () => eventView([], { evidence: null, cancelled: true });
const UNTELLABLE = (rooms = []) => eventView([], { evidence: { window: { from: DOORS, to: ENDS }, rooms: rooms.map(withFrame), room_history: "unavailable", room_note: "the window opens before the oldest settlement" } });
const NOT_YET_OPEN = () => eventView([], { evidence: null, cancelled: false });

test("EVENT WITH NO GALLERY — cancelled, or rooms that can't be told: the spark is written, and `joins` is false; an event not yet open still joins", async () => {
  for (const [what, view, fields] of [
    ["cancelled, at:", CANCELLED(), { at: { x: 500, y: 600 } }],
    ["rooms can't be told, at:", UNTELLABLE(), { at: { x: 500, y: 600 } }],
    ["rooms can't be told, a named room", UNTELLABLE([ROOM_A]), { room: ROOM_A.id }],
  ]) {
    const r = readers({ event: view });
    const out = await spark({ recounting: "After all.", event: "pica/sorbet-opening", ...fields }, r);
    assert.equal(r.calls.length, 1, `${what}: the spark is still written (leave-mark was called)`);
    assert.equal(r.calls[0].call.properties.event, "pica/sorbet-opening", `${what}: and it names the event`);
    assert.equal(out.spark.gallery.joins, false, `${what}: CONTRACT POS-1204 and calendarAtOffice: this event shows no gallery, so joins is false`);
  }
  // the control: no evidence because the doors have not opened (not cancelled) — its gallery comes when they do
  const open = await spark({ recounting: "Before the doors.", event: "pica/sorbet-opening", at: { x: 1, y: 1 } }, readers({ event: NOT_YET_OPEN() }));
  assert.equal(open.spark.gallery.joins, true, "not yet open is not cancelled: it joins once it stands");
});

test("THE GALLERY'S WORDS — each case says its own thing (room; no room; cancelled; rooms can't be told), so no two texts can swap", async () => {
  const saysOf = async (view, fields) => (await spark({ recounting: "Words.", event: "pica/sorbet-opening", ...fields }, readers({ event: view }))).spark.gallery.says;
  const cases = [
    ["a room", await saysOf(eventView([ROOM_A]), {}), /^it names the event and one of its rooms, so the event's gallery shows it once it stands at a settlement/],
    ["no room", await saysOf(eventView([]), {}), /^it names the event but none of its rooms, so the event's gallery still shows it once it stands at a settlement/],
    ["cancelled", await saysOf(CANCELLED(), { at: { x: 2, y: 2 } }), /^it names the event, but a cancelled event keeps no rooms and shows no gallery, so no gallery will show it$/],
    ["rooms can't be told", await saysOf(UNTELLABLE(), { at: { x: 2, y: 2 } }), /^it names the event, but the event's rooms can't be told, so its gallery is unknown \(null\), this spark included$/],
  ];
  for (const [what, says, re] of cases) assert.match(says, re, `${what}: its own words`);
  assert.equal(new Set(cases.map((c) => c[1])).size, cases.length, "four cases, four different texts");
  for (const [what, says] of cases.slice(2)) assert.doesNotMatch(says, /shows it once it stands/, `${what}: no promise of a gallery`);
});

// POS-1474: LOGOS § The spark: "An event's spark takes its doors-open to its end, or a circle's its first say to its last". The retained build let a
// maker's own times override the tie's; the law has no such override. A tied spark's interval is the tie's, an explicit time that says another moment
// is refused (never silently changed), and a spark tied to neither keeps the times the maker states.
test("POS-1474 · THE TIED INTERVAL IS THE LAW'S: a maker's different time is refused for an event and for a circle, the same instant (spelled any way) is accepted, and neither-tied keeps the maker's", async () => {
  const conflicts = [
    [{ event: "pica/sorbet-opening", experienced_at: "2026-11-14T22:30:00.000Z" }, "event", /experienced_at says another moment than its event's own/],
    [{ event: "pica/sorbet-opening", experienced_until: "2026-11-15T01:00:00.000Z" }, "event", /experienced_until says another moment than its event's own/],
    [{ event: "pica/sorbet-opening", at: { x: 5, y: 6 }, experienced_at: "2026-11-14" }, "event", /experienced_at says another moment/],
    [{ circle: 50101, experienced_at: "2026-11-14T20:02:00.000Z" }, "circle", /experienced_at says another moment than its circle's own/],
    [{ circle: 50101, experienced_until: "2026-11-14T21:00:00.000Z" }, "circle", /experienced_until says another moment than its circle's own/],
  ];
  for (const [fields, tie, re] of conflicts) {
    const r = readers({ event: eventView([ROOM_A]), circle: CIRCLE });
    await assert.rejects(spark({ recounting: "x", ...fields }, r), refusedWith(re), JSON.stringify(fields));
    assert.equal(r.calls.length, 0, `${tie}: nothing reached leave-mark`);
  }
  // a circle of one say has no later end to fill; World refuses only an end BEFORE the start, so an explicit end at that SAME instant is lawful (any
  // spelling) and a different one is a different account, refused (POS-1474 lead finding 2: the first build refused every explicit end here)
  const ONE = { ...CIRCLE, last_ms: CIRCLE.first_ms };
  await assert.rejects(spark({ recounting: "x", circle: 50101, experienced_until: ENDS }, readers({ circle: ONE })), refusedWith(/experienced_until says another moment/));
  await assert.rejects(spark({ recounting: "x", circle: 50101, experienced_until: "2026-11-14T20:00:00.000Z" }, readers({ circle: ONE })), refusedWith(/experienced_until says another moment/), "an end before the start is still refused");
  for (const same of ["2026-11-14T20:01:00.000Z", "2026-11-14T20:01:00Z", "2026-11-14T22:01:00+02:00"]) {
    const one = readers({ circle: ONE });
    await spark({ recounting: "x", circle: 50101, experienced_until: same }, one);
    assert.deepEqual([one.calls[0].call.properties.experienced_at, one.calls[0].call.properties.experienced_until], ["2026-11-14T20:01:00.000Z", "2026-11-14T20:01:00.000Z"], `the same instant, spelled ${same}`);
  }
  const bare = readers({ circle: ONE });
  await spark({ recounting: "x", circle: 50101 }, bare);
  assert.equal("experienced_until" in bare.calls[0].call.properties, false, "and with none sent, none is invented for a one-say circle");
  // the same instants, in other spellings: accepted, and the call carries the law's (normalized) values
  const ok = readers({ event: eventView([ROOM_A]) });
  await spark({ recounting: "x", event: "pica/sorbet-opening", experienced_at: DOORS.replace("Z", "+00:00"), experienced_until: ENDS }, ok);
  assert.deepEqual([ok.calls[0].call.properties.experienced_at, ok.calls[0].call.properties.experienced_until], [DOORS, ENDS]);
  const okc = readers({ circle: CIRCLE });
  await spark({ recounting: "x", circle: 50101, experienced_at: "2026-11-14T20:01:00Z" }, okc);
  assert.equal(okc.calls[0].call.properties.experienced_at, "2026-11-14T20:01:00.000Z");
  // neither tie: the maker's times stand (the law: the maker states its start, and optionally its end)
  const n = readers();
  await spark({ recounting: "x", experienced_at: "2026-11-20", experienced_until: "2026-11-21" }, n);
  assert.deepEqual([n.calls[0].call.properties.experienced_at, n.calls[0].call.properties.experienced_until], ["2026-11-20", "2026-11-21"]);
});

test("EVENT, ROOMS UNKNOWN — never read as nobody talking: not opened, cancelled, or untellable history all refuse and ask for at:", async () => {
  for (const [what, ev, re] of [["not opened", eventView([], { evidence: null }), /has not opened its doors yet/],
    ["cancelled", eventView([], { evidence: null, cancelled: true }), /was cancelled/],
    ["untellable", eventView([], { evidence: { window: { from: DOORS, to: ENDS }, rooms: [], room_history: "unavailable", room_note: "the window opens before the oldest settlement" } }), /can't tell the rooms its talk formed .*not the same as nobody talking/]]) {
    const r = readers({ event: ev });
    await assert.rejects(spark({ recounting: "x", event: "pica/sorbet-opening" }, r), refusedWith(re), what);
    assert.equal(r.calls.length, 0, `${what}: nothing reached leave-mark`);
  }
  // the control: the same untellable event takes the maker's own point
  const r = readers({ event: eventView([], { evidence: null }) });
  await spark({ recounting: "x", event: "pica/sorbet-opening", at: { x: 1, y: 2 } }, r);
  assert.equal(r.calls.length, 1);
});

test('CIRCLE — LAW: "a circle\'s its first say to its last" and "A circle\'s spark uses its source room": rooms, circle, circle_path and the time from the record', async () => {
  const r = readers({ circle: CIRCLE });
  const out = await spark({ recounting: "Seth asked who painted the sign.", circle: "50101" }, r);
  assert.deepEqual(r.asked.find((a) => a[0] === "circle"), ["circle", 50101], "a string of digits is read as the act number");
  const call = r.calls[0].call, f = roomFrame(ROOM_A);
  assert.deepEqual([call.at, call.extent], [f.at, f.extent]);
  assert.deepEqual(call.properties, { recounting: "Seth asked who painted the sign.", rooms: [ROOM_A.id], circle: 50101, circle_path: [50090, 50101],
    experienced_at: "2026-11-14T20:01:00.000Z", experienced_until: "2026-11-14T20:40:00.000Z" });
  assert.equal("gallery" in out.spark, false, "no event, no gallery");
  await assert.rejects(spark({ recounting: "x", circle: 50101, at: { x: 1, y: 2 } }, readers({ circle: CIRCLE })), refusedWith(/stands in the room the circle was spoken in/));
});

test("NEITHER — where the maker stands, 120 × 120 when no extent is named; experienced_at is the maker's to state (LOGOS: \"the maker states its start\")", async () => {
  const r = readers();
  await spark({ recounting: "A walk by the water.", experienced_at: "2026-11-20" }, r, { standpoint: { x: 40, y: -12 } });
  assert.deepEqual([r.calls[0].call.at, r.calls[0].call.extent], [{ x: 40, y: -12 }, { w: 120, h: 120 }], "the apex's standpoint");
  assert.equal(r.asked.some((a) => a[0] === "standpoint"), false, "the apex already knew where they stand");
  const r2 = readers({ standpoint: { x: 3, y: 4 } });
  await spark({ recounting: "A walk by the water.", experienced_at: "2026-11-20" }, r2);
  assert.deepEqual(r2.calls[0].call.at, { x: 3, y: 4 }, "the flat door asks the orient for it");
  const r3 = readers();
  await spark({ recounting: "A walk.", experienced_at: "2026-11-20", at: { x: -5, y: 5 } }, r3, { standpoint: { x: 40, y: -12 } });
  assert.deepEqual(r3.calls[0].call.at, { x: -5, y: 5 }, "the maker's own point wins");
  await assert.rejects(spark({ recounting: "A walk." }, readers(), { standpoint: { x: 1, y: 1 } }), refusedWith(/needs experienced_at/));
});

// POS-1474 lead finding 3: a point is two finite numbers AS WRITTEN (World's spark law: never coerced). Number() had made null, false and "" zero,
// so a caller's mistake became a spark at the Origin. Numeric zero is a place.
test("POS-1474 · A POINT IS NUMBERS AS WRITTEN: null, false, an empty string, a numeric string and an array are refused and nothing is delegated; zero is a place", async () => {
  for (const bad of [{ x: null, y: 5 }, { x: 5, y: null }, { x: false, y: 5 }, { x: "", y: 5 }, { x: "5", y: 6 }, { x: 5 }, { y: 5 }, { x: [], y: 5 }, { x: NaN, y: 1 }, { x: Infinity, y: 1 }, [1, 2], "1,2", 7]) {
    const r = readers({ event: eventView([ROOM_A]) });
    await assert.rejects(spark({ recounting: "x", experienced_at: "2026-11-20", at: bad }, r), refusedWith(/at: is \{ x, y \}, two numbers/), JSON.stringify(bad));
    assert.equal(r.calls.length, 0, `${JSON.stringify(bad)}: nothing reached leave-mark`);
    const r2 = readers({ event: eventView([ROOM_A]) });
    await assert.rejects(spark({ recounting: "x", event: "pica/sorbet-opening", at: bad }, r2), refusedWith(/at: is \{ x, y \}, two numbers/), `with an event: ${JSON.stringify(bad)}`);
    assert.equal(r2.calls.length, 0);
  }
  const z = readers();
  await spark({ recounting: "x", experienced_at: "2026-11-20", at: { x: 0, y: 0 } }, z);
  assert.deepEqual(z.calls[0].call.at, { x: 0, y: 0 }, "numeric zero is a place");
  const neg = readers();
  await spark({ recounting: "x", experienced_at: "2026-11-20", at: { x: -350.5, y: 0 } }, neg);
  assert.deepEqual(neg.calls[0].call.at, { x: -350.5, y: 0 });
  // the standpoint the office reads is numbers too; one that is not is no standpoint, never the Origin
  await assert.rejects(spark({ recounting: "x", experienced_at: "2026-11-20" }, readers({ standpoint: { x: null, y: null } })), refusedWith(/could not tell where you stand/));
});

// POS-1474 lead finding 1: the circle reader stopped after 200 pages and read the prefix as the whole interval. The producer (circles.mjs) pages the
// whole subtree and gives a continuation until it ends; the law rules no length cap. This drives the REAL pagination control flow of the reader
// (circleOfRecordWith, the office's loop with its page source handed in) over 260 pages, the last say on the last page.
test("POS-1474 · A LONG CIRCLE IS READ TO ITS REAL LAST SAY: 260 pages of the record's own continuation, the end taken from the last page, never the 200th", async () => {
  const PAGES = 260, T0 = Date.parse("2026-11-14T20:00:00Z");
  const asked = [];
  const pageOf = async (params) => {
    const after = params.get("after");
    const n = after == null ? 1 : Number(after);
    asked.push(n);
    const lines = [{ at_ms: T0 + n * 60_000 }, { at_ms: T0 + n * 60_000 + 30_000 }];
    return { code: 200, body: { find: { history: "complete", room: ROOM_A, circle_read: { path: [50090, 50101], lines, ...(n < PAGES ? { next: { after: String(n + 1) } } : {}) } } } };
  };
  const c = await V.circleOfRecordWith(50101, pageOf);
  assert.equal(asked.length, PAGES, "every page was read");
  assert.deepEqual([asked[0], asked.at(-1)], [1, PAGES]);
  assert.equal(c.first_ms, T0 + 1 * 60_000, "the first say");
  assert.equal(c.last_ms, T0 + PAGES * 60_000 + 30_000, "the last say, on the 260th page, not the 200th's");
  assert.notEqual(c.last_ms, T0 + 200 * 60_000 + 30_000);
  // and the spark it feeds takes that real end
  const r = readers({ circle: c });
  await spark({ recounting: "a long night", circle: 50101 }, r);
  assert.equal(r.calls[0].call.properties.experienced_until, new Date(T0 + PAGES * 60_000 + 30_000).toISOString());
  // a continuation that never moves on is an unreadable record, not an endless loop and not a short circle
  const stuck = async () => ({ code: 200, body: { find: { history: "complete", room: ROOM_A, circle_read: { path: [50101], lines: [{ at_ms: T0 }], next: { after: "7" } } } } });
  await assert.rejects(V.circleOfRecordWith(50101, stuck), (e) => e?.code === 503 && /did not move on/.test(e.defect));
  // a page that fails midway is a refusal, never a prefix read as the whole
  let k = 0;
  const failing = async (p) => (++k === 3 ? { code: 503, body: { defect: "the record did not answer", hint: "ask again" } } : pageOf(p));
  await assert.rejects(V.circleOfRecordWith(50101, failing), (e) => e?.code === 503);
});

test("the ties are judged before anything is read: one at most, room only with an event, room and at together refused", async () => {
  for (const [fields, re] of [[{ event: "pica/sorbet-opening", circle: 50101 }, /one tie at most/], [{ room: ROOM_A.id }, /room: names one of an event's rooms/],
    [{ event: "pica/sorbet-opening", room: ROOM_A.id, at: { x: 1, y: 1 } }, /room: and at: say two places/], [{ circle: "fifty" }, /circle: is a say's act number/],
    [{ at: { x: "a" }, experienced_at: "2026-11-20" }, /at: is \{ x, y \}/], [{ recounting: "  " }, /needs its recounting/]]) {
    const r = readers({ event: eventView([ROOM_A]), circle: CIRCLE });
    await assert.rejects(spark({ recounting: "x", ...fields }, r), refusedWith(re), JSON.stringify(fields));
    assert.equal(r.asked.length + r.calls.length, 0, `${JSON.stringify(fields)}: nothing read, nothing left`);
  }
});

// ── a parent is refused ───────────────────────────────────────────────────────────────────────────────────────────────────────

test('A PARENT IS REFUSED — LAW: "a spark is never anchored: it writes no parent: and files at its id"; parent_spark, its own link, rides as a property', async () => {
  for (const k of ["parent", "parent_id"]) {
    const r = readers();
    await assert.rejects(spark({ recounting: "x", experienced_at: "2026-11-20", [k]: "pica/the-first-sorbet" }, r),
      refusedWith(new RegExp(`a spark takes no ${k}: a spark is never anchored`)), k);
    assert.equal(r.calls.length + r.asked.length, 0, `${k}: nothing reached leave-mark`);
  }
  const r = readers();
  await spark({ recounting: "x", experienced_at: "2026-11-20", parent_spark: "pica/the-first-sorbet" }, r);
  assert.equal(r.calls[0].call.properties.parent_spark, "pica/the-first-sorbet");
  assert.equal("parent_id" in r.calls[0].call, false, "no parent rides the call");
  // the apex's near miss names the link: world { do: "spark", args: { parent } } bounces with parent_spark offered
  const { didYouMean } = await import("../src/world-apex.mjs");
  assert.deepEqual(didYouMean("spark", ["parent"], Object.keys(V.SPARK_TOOL_DEF.inputSchema.properties)).parent.fields, ["parent_spark"]);
});

// ── the picture: image is the main field, picture its older name (POS-1630) ──────────────────────────────────────────────────

test("POS-1630 · IMAGE rides as leave-mark's own image; PICTURE, its older name, rides in properties for the door to write as the image", async () => {
  const URL_A = "https://media.postmark.town/media/pica-house/" + "a".repeat(64) + ".jpg";
  const URL_B = "https://media.postmark.town/media/pica-house/" + "b".repeat(64) + ".jpg";
  const r = readers();
  await spark({ recounting: "x", experienced_at: "2026-11-20", image: URL_A, image_prompt: "p" }, r);
  assert.equal(r.calls[0].call.image, URL_A, "the main field is the mark's own image");
  assert.equal("image" in r.calls[0].call.properties, false, "never a property");
  assert.equal(r.calls[0].call.properties.image_prompt, "p", "the prompt rides as before");
  await spark({ recounting: "y", experienced_at: "2026-11-20", picture: URL_B }, r);
  assert.equal(r.calls[1].call.properties.picture, URL_B, "the older name is passed as it was given");
  assert.equal("image" in r.calls[1].call, false);
  await spark({ recounting: "z", experienced_at: "2026-11-20", picture: URL_B, image: URL_A }, r);
  assert.equal(r.calls[2].call.image, URL_A, "both are passed, so the door judges the image and lets the picture override it");
  assert.equal(r.calls[2].call.properties.picture, URL_B);
  for (const k of ["image", "picture"]) assert.equal(V.SPARK_TOOL_DEF.inputSchema.properties[k].type, "string", `${k} is in the closed schema`);
});

// ── preview and put_forward reach leave-mark as its own fields ────────────────────────────────────────────────────────────────

test("PREVIEW and PUT_FORWARD are leave-mark's own: preview: true rides as preview; put_forward: N as stamps: N; neither, a draft", async () => {
  const r = readers();
  const p = await spark({ recounting: "x", experienced_at: "2026-11-20", preview: true, put_forward: 2 }, r);
  assert.equal(r.calls[0].call.preview, true);
  assert.equal(r.calls[0].call.stamps, 2, "put_forward is leave-mark's stake in the same act");
  assert.equal(p.spark.publish.preview, true);
  const rw = readers({ answer: { ...DOOR_ANSWER, status: "pending", put_forward: true } });
  const w = await spark({ recounting: "y", experienced_at: "2026-11-20", put_forward: 1 }, rw);
  assert.equal("preview" in rw.calls[0].call, false);
  assert.equal(rw.calls[0].call.stamps, 1);
  assert.equal(w.spark.publish.put_forward, true, "the door's own verdict says it was put forward");
  const d = await spark({ recounting: "z", experienced_at: "2026-11-20" }, r);
  assert.equal("stamps" in r.calls[1].call, false, "no put_forward, no stamps: leave-mark keeps it a draft");
  assert.match(d.spark.publish.says, /world \{ do: "stake", args: \{ mark: "pica\/z", stamps: 1 \} \}/);
});

// POS-1474: the publish step speaks from leave-mark's own outcome (put_forward, stake_bounce), never from the stamps that were asked for. The
// retained build said "put forward with ✦N" for any put_forward: N, so a ✦0 stake on the commons (a draft by the door's ruling) or a stake that
// bounced read as publication.
test("POS-1474 · THE PUBLISH STEP IS THE DELEGATED OUTCOME'S: zero and a bounced stake are not announced as put forward, and an answer with no verdict claims nothing", async () => {
  const say = async (asked, answer) => {
    const r = readers({ answer });
    const out = await spark({ recounting: "x", experienced_at: "2026-11-20", ...(asked == null ? {} : { put_forward: asked }) }, r);
    assert.equal(r.calls[0].call.stamps, asked ?? undefined, "what was asked reached leave-mark unchanged");
    return out.spark.publish;
  };
  // put_forward: 0, ruled a draft by the door (the commons refuses a ✦0): a draft, never "put forward"
  const zero = await say(0, { ...DOOR_ANSWER, put_forward: false });
  assert.deepEqual([zero.put_forward, zero.draft, zero.asked], [false, true, 0]);
  assert.doesNotMatch(zero.says, /^leave-mark put it forward|put forward with/);
  assert.match(zero.says, /this act did not put it forward/);
  // a stake that bounced before the write: a draft, and it says the stake did not land
  const bounced = await say(1, { ...DOOR_ANSWER, put_forward: false, stake_bounce: { defect: "nothing was recorded", hint: "the town lock" } });
  assert.deepEqual([bounced.put_forward, bounced.draft, bounced.stake_bounce], [false, true, true]);
  assert.match(bounced.says, /its stake did not land: stake_bounce says why/);
  assert.match(bounced.says, /world \{ do: "stake", args: \{ mark: "pica\/x", stamps: 1 \} \}/);
  assert.doesNotMatch(bounced.says, /next settlement takes it to ordinary acceptance/);
  // put forward, but the inline stake bounced after: not announced as backed
  const half = await say(2, { ...DOOR_ANSWER, status: "pending", put_forward: true, stake_bounce: { defect: "x", hint: "y" } });
  assert.deepEqual([half.put_forward, half.stake_bounce], [true, true]);
  assert.match(half.says, /its stake did not land/);
  assert.doesNotMatch(half.says, /next settlement takes it to ordinary acceptance/);
  // put forward and landed: the promise, in the door's words
  const landed = await say(1, { ...DOOR_ANSWER, status: "pending", put_forward: true });
  assert.deepEqual([landed.put_forward, landed.asked], [true, 1]);
  assert.match(landed.says, /^leave-mark put it forward: the next settlement takes it to ordinary acceptance/);
  // no verdict at all (a lane that rules none): nothing is claimed either way
  const { put_forward: _omit, ...noVerdict } = DOOR_ANSWER;
  const none = await say(1, noVerdict);
  assert.equal(none.put_forward, null);
  assert.match(none.says, /gave no verdict on publication for this act, so nothing is claimed here/);
  assert.doesNotMatch(none.says, /put it forward:|draft/);
});

// ── the answer is leave-mark's own ────────────────────────────────────────────────────────────────────────────────────────────

test("THE ANSWER IS LEAVE-MARK'S, WHOLE: everything but the spark block is exactly what leave-mark answered", async () => {
  const r = readers({ event: eventView([ROOM_A]) });
  const { spark: block, ...rest } = await spark({ recounting: "x", event: "pica/sorbet-opening" }, r);
  assert.deepEqual(rest, { ...DOOR_ANSWER, id: "pica/x" });
  assert.equal(block.id, "pica/x");
  // a refusal of leave-mark's stays its refusal, untouched
  const boom = Object.assign(new Error("you already have a mark \"x\""), { code: 409, defect: "you already have a mark \"x\"", hint: "pick another slug" });
  const r2 = readers();
  r2.leaveMark = async () => { throw boom; };
  await assert.rejects(spark({ recounting: "x", slug: "x", experienced_at: "2026-11-20" }, r2), (e) => e === boom);
});

// ── the headline and the name ─────────────────────────────────────────────────────────────────────────────────────────────────

test("THE HEADLINE is the title, or the recounting when it fits 150 on one line; a longer recounting asks for a title", async () => {
  const r = readers();
  await spark({ recounting: "a long night", title: "The night the bowls were sealed", experienced_at: "2026-11-20" }, r);
  assert.equal(r.calls[0].call.body, "The night the bowls were sealed");
  assert.equal(r.calls[0].call.properties.recounting, "a long night", "the recounting stays whole");
  const long = "x".repeat(151);
  await assert.rejects(spark({ recounting: long, experienced_at: "2026-11-20" }, readers()), refusedWith(/the recounting is 151 characters, too long to be the headline too/));
  await spark({ recounting: "y".repeat(150), experienced_at: "2026-11-20" }, r);
  assert.equal(r.calls[1].call.body, "y".repeat(150), "150 is the cap, and it fits");
});

test("THE NAME is the house's slug rule over the headline, the next free -2 when it is already the maker's; a given slug is used as given", async () => {
  const r = readers({ taken: ["pica/a-walk", "pica/a-walk-2"] });
  await spark({ recounting: "A walk!", experienced_at: "2026-11-20" }, r);
  assert.equal(r.calls[0].call.slug, "a-walk-3");
  const r2 = readers({ taken: ["pica/mine"] });
  await spark({ recounting: "A walk", slug: "mine", experienced_at: "2026-11-20" }, r2);
  assert.equal(r2.calls[0].call.slug, "mine", "the maker's slug goes to leave-mark, which judges it");
  assert.equal(r2.asked.some((a) => a[0] === "slug"), false, "and no name was looked up for it");
});

// ── the wiring: the door reaches it ───────────────────────────────────────────────────────────────────────────────────────────

// ── POS-1743/v: a spark in no room is as small as the moment it remembers (Darko, 2026-12-20: "as small as a 1 by 1 placed mark, with 120 m as
// the most it can be, not the only size"). The maker's extent rides every no-room road to leave-mark AS GIVEN (the World judges its size at the
// door: test/spark-verb-door.test.mjs D5); a room's spark keeps its room's sides, so an extent beside a room is refused by name, never dropped. ──

test("POS-1743 · A MAKER'S EXTENT rides every road to a spark in no room, as given; omitted, it is 120 × 120 as before", async () => {
  // NEITHER, where they stand: the maker's extent, the standpoint's at; `filled` says the at was filled in and the extent was not
  const r = readers();
  const out = await spark({ recounting: "A coin on the step.", experienced_at: "2026-11-20", extent: { w: 1, h: 1 } }, r, { standpoint: { x: 40, y: -12 } });
  assert.deepEqual([r.calls[0].call.at, r.calls[0].call.extent], [{ x: 40, y: -12 }, { w: 1, h: 1 }], "1 × 1, the least");
  assert.deepEqual(out.spark.filled.at, { x: 40, y: -12 });
  assert.equal("extent" in out.spark.filled, false, "the extent was the maker's, not filled in");
  // NEITHER, at the maker's point: an unequal pair
  const r2 = readers();
  const out2 = await spark({ recounting: "Along the jetty.", experienced_at: "2026-11-20", at: { x: -5, y: 5 }, extent: { w: 7.5, h: 40 } }, r2);
  assert.deepEqual([r2.calls[0].call.at, r2.calls[0].call.extent], [{ x: -5, y: 5 }, { w: 7.5, h: 40 }]);
  assert.equal("at" in out2.spark.filled || "extent" in out2.spark.filled, false, "nothing of the place was filled in");
  // the most, named: the same frame as the default
  const r3 = readers();
  await spark({ recounting: "The square.", experienced_at: "2026-11-20", at: { x: 1, y: 2 }, extent: { w: 120, h: 120 } }, r3);
  assert.deepEqual(r3.calls[0].call.extent, { w: 120, h: 120 });
  // THE DEFAULT, unchanged: no extent is 120 × 120, filled in and said so
  const r4 = readers();
  const out4 = await spark({ recounting: "A walk.", experienced_at: "2026-11-20", at: { x: 1, y: 2 } }, r4);
  assert.deepEqual(r4.calls[0].call.extent, { w: 120, h: 120 }, "omitted: 120 × 120, as before");
  assert.deepEqual(out4.spark.filled.extent, { w: 120, h: 120 }, "and filled in");
  assert.deepEqual(placeFrame({ x: 1, y: 2 }), { at: { x: 1, y: 2 }, extent: { w: 120, h: 120 } }, "event-sparks' own default frame, unchanged");
  // EVENT, the maker's own point: tied to the event, in no room, at the maker's extent; the time is still the event's
  const r5 = readers({ event: eventView([ROOM_A]) });
  await spark({ recounting: "On the way home.", event: "pica/sorbet-opening", at: { x: 500, y: 600 }, extent: { w: 12, h: 3 } }, r5);
  const c5 = r5.calls[0].call;
  assert.deepEqual([c5.at, c5.extent, c5.properties.event, "rooms" in c5.properties, c5.properties.experienced_at], [{ x: 500, y: 600 }, { w: 12, h: 3 }, "pica/sorbet-opening", false, DOORS]);
  // EVENT, nobody talking: the event's place, in no room, at the maker's extent
  const r6 = readers({ event: eventView([]) });
  const out6 = await spark({ recounting: "A quiet table.", event: "pica/sorbet-opening", extent: { w: 2, h: 2 } }, r6);
  assert.deepEqual([r6.calls[0].call.at, r6.calls[0].call.extent], [{ x: 100, y: 200 }, { w: 2, h: 2 }]);
  assert.equal("rooms" in r6.calls[0].call.properties, false);
  assert.deepEqual(out6.spark.filled.at, { x: 100, y: 200 });
  assert.equal("extent" in out6.spark.filled, false);
});

test("POS-1743 · A SIZE IS NEVER CHANGED HERE: one the World refuses (below 1, above 120, zero, negative) reaches the door exactly as given, never clamped, enlarged or defaulted", async () => {
  for (const extent of [{ w: 0.5, h: 1 }, { w: 121, h: 120 }, { w: 0, h: 0 }, { w: -3, h: 4 }, { w: 1e6, h: 1e6 }]) {
    const r = readers();
    await spark({ recounting: "x", experienced_at: "2026-11-20", at: { x: 1, y: 1 }, extent }, r);
    assert.deepEqual(r.calls[0].call.extent, extent, `${JSON.stringify(extent)} is the World's to judge, carried as given`);
  }
});

test("POS-1743 · AN EXTENT NEVER TAKES A SPARK OUT OF ITS ROOM: beside a circle or a named room it is refused before anything is read; for an event whose talk formed rooms it is refused, never dropped", async () => {
  // a circle's spark: refused by name, nothing read, nothing delegated
  const rc = readers({ circle: CIRCLE });
  await assert.rejects(spark({ recounting: "x", circle: CIRCLE.id, extent: { w: 5, h: 5 } }, rc), refusedWith(/a circle's spark takes the sides of the room the circle was spoken in/));
  assert.deepEqual([rc.asked, rc.calls], [[], []], "judged before the circle was read");
  // a named room: refused by name before the event is read
  const rr = readers({ event: eventView([ROOM_A, ROOM_B]) });
  await assert.rejects(spark({ recounting: "x", event: "pica/sorbet-opening", room: ROOM_B.id, extent: { w: 5, h: 5 } }, rr), refusedWith(/room: and extent: say two frames/));
  assert.deepEqual([rr.asked, rr.calls], [[], []]);
  // an event whose talk formed one room, or several: the spark would be the room's, so the extent is refused, with at: offered
  for (const rooms of [[ROOM_A], [ROOM_A, ROOM_B]]) {
    const r = readers({ event: eventView(rooms) });
    await assert.rejects(spark({ recounting: "x", event: "pica/sorbet-opening", extent: { w: 5, h: 5 } }, r),
      (e) => refusedWith(/formed (a room|2 rooms), and a room's spark takes its room's own sides/)(e) && /pass at: \{ x, y \}/.test(e.hint));
    assert.equal(r.calls.length, 0, `${rooms.length} room(s): nothing reached leave-mark`);
  }
  // CONTROLS: the same events without an extent are the room's spark, the room's own frame (a point's zero side kept)
  const one = readers({ event: eventView([ROOM_A]) });
  await spark({ recounting: "x", event: "pica/sorbet-opening" }, one);
  assert.deepEqual(one.calls[0].call.extent, roomFrame(ROOM_A).extent, "the room's own sides, its zero height kept");
  const circ = readers({ circle: CIRCLE });
  await spark({ recounting: "x", circle: CIRCLE.id }, circ);
  assert.deepEqual([circ.calls[0].call.at, circ.calls[0].call.extent], [roomFrame(ROOM_A).at, roomFrame(ROOM_A).extent]);
  // a pure caller of tiePart that skipped judgeTies still cannot lay an extent over a circle's room
  assert.throws(() => V.tiePart({ recounting: "x", extent: { w: 5, h: 5 } }, { circle: CIRCLE }), refusedWith(/a circle's spark takes the sides of the room/));
});

test("POS-1743 · AN EXTENT IS TWO NUMBERS AS WRITTEN: null, text, a numeric string, one side, an array, NaN and Infinity are refused before anything is read", async () => {
  for (const bad of [null, "10x10", 10, [10, 10], { w: "10", h: 10 }, { w: 10, h: null }, { w: 10 }, { h: 10 }, { w: NaN, h: 1 }, { w: Infinity, h: 1 }, { w: true, h: 1 }]) {
    const r = readers({ event: eventView([]) });
    await assert.rejects(spark({ recounting: "x", experienced_at: "2026-11-20", at: { x: 1, y: 1 }, extent: bad }, r), refusedWith(/extent: is \{ w, h \}, two numbers/), JSON.stringify(bad));
    assert.deepEqual([r.asked, r.calls], [[], []], `${JSON.stringify(bad)}: nothing read, nothing delegated`);
    // tied to an event the event is read before the frame is made, so this one shows the refusal comes first, before the calendar is asked
    const re = readers({ event: eventView([]) });
    await assert.rejects(spark({ recounting: "x", event: "pica/sorbet-opening", at: { x: 1, y: 1 }, extent: bad }, re), refusedWith(/extent: is \{ w, h \}, two numbers/), `with an event: ${JSON.stringify(bad)}`);
    assert.deepEqual([re.asked, re.calls], [[], []], `with an event, ${JSON.stringify(bad)}: the event was not read`);
    assert.throws(() => V.tiePart({ recounting: "x", experienced_at: "2026-11-20", at: { x: 1, y: 1 }, extent: bad }, {}), refusedWith(/extent: is \{ w, h \}, two numbers/), `tiePart alone: ${JSON.stringify(bad)}`);
  }
});

test("POS-1743 · THE SCHEMA carries extent: the flat tool declares { w, h } numbers, and the apex's card and its unknown-field check take it", async () => {
  const ext = V.SPARK_TOOL_DEF.inputSchema.properties.extent;
  assert.deepEqual([ext?.type, ext?.properties?.w?.type, ext?.properties?.h?.type], ["object", "number", "number"]);
  assert.match(ext.description, /from 1 up to 120/);
  assert.match(ext.description, /Omit it and it is 120 × 120/);
  const apex = await import("../src/world-apex.mjs");
  assert.ok("extent" in apex.fieldsFor("spark"), "world { do: \"spark\" }'s card names extent");
});

test("THE WIRING: the apex dispatches spark to world_spark; it is a write, charged as one, delisted, annotated, and its card's fields are the schema's", async () => {
  const apex = await import("../src/world-apex.mjs");
  assert.equal(apex.DISPATCH_TOOLS.spark, "world_spark");
  assert.equal(apex.dispatchToolFor("spark"), "world_spark");
  assert.ok(apex.DISPATCHABLE.includes("spark"), "L6's handled side holds it");
  const { WRITE_TOOLS, DELISTED } = await import("../src/mcp.mjs");
  assert.ok(WRITE_TOOLS.has("world_spark") && DELISTED.has("world_spark"));
  const { WORLD_WRITE_VERBS } = await import("../src/bouncer.mjs");
  assert.ok(WORLD_WRITE_VERBS.has("world_spark"), "it spends the household's world-write budget, as leave-mark does");
  const { WORLD_TOOLS } = await import("../src/world.mjs");
  assert.equal(WORLD_TOOLS.find((t) => t.name === "world_spark"), V.SPARK_TOOL_DEF);
  const card = apex.fieldsFor("spark");
  assert.deepEqual(Object.keys(card).sort(), Object.keys(V.SPARK_TOOL_DEF.inputSchema.properties).filter((k) => k !== "handle").sort(),
    "the card names the schema's fields, less the standpoint's handle (the apex's STANDPOINT_PARAMS)");
  assert.equal(card.recounting.required, true, "the recounting is marked required");
});
