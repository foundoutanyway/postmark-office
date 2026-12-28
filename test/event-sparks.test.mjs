// event-sparks.test.mjs — POS-1035: what an event leaves behind, from the record (CORE-70 calls 4, 13, 22, 25; the frozen
// room → spark frame, POS-1035-room-spark-frame.md). The pure frame, room and attendance derivations first; then the calendar's
// one-event evidence and the lasting list, on a disposable store.

import test, { after } from "node:test";
import assert from "node:assert/strict";

const S = await import("../src/event-sparks.mjs");

const T = Date.parse("2026-11-14T20:00:00Z");
const min = (m) => T + m * 60_000;
const PLACE = { x: 100, y: 200 };
const voice = (handle, m, x, y, id = null) => ({ handle, text: `${handle} at ${m}`, at: min(m), x, y, place: null, aboard: false, ...(id ? { id } : {}) });

test("the window is the canonical post's: fields.doors_open ?? starts, through ends — never the filing date or a room's span", () => {
  assert.deepEqual(S.eventWindow({ fields: { doors_open: "2026-11-14T19:30:00Z" }, starts: "2026-11-14T20:00:00Z", ends: "2026-11-14T22:00:00Z" }),
    { from: Date.parse("2026-11-14T19:30:00Z"), to: Date.parse("2026-11-14T22:00:00Z") });
  assert.deepEqual(S.eventWindow({ starts: new Date(min(0)), ends: new Date(min(60)) }), { from: min(0), to: min(60) }, "no doors_open: starts");
  assert.equal(S.eventWindow({ starts: "nope", ends: null }), null);
});

test("the frozen frame: a real room's exact bbox midpoint and differences — halves kept, zero kept, no padding", () => {
  assert.deepEqual(S.roomFrame({ id: "t1-pica", extent: { x0: 10, y0: 20, x1: 41, y1: 20, span_m: 31 } }),
    { room: "t1-pica", at: { x: 25.5, y: 20 }, extent: { w: 31, h: 0 } }, "a line room: a half kept, a zero height kept");
  assert.deepEqual(S.roomFrame({ id: "t2-solo", extent: { x0: 7, y0: 9, x1: 7, y1: 9, span_m: 0 } }),
    { room: "t2-solo", at: { x: 7, y: 9 }, extent: { w: 0, h: 0 } }, "a single-point room is a real room, not 'no conversation'");
  assert.deepEqual(S.placeFrame({ x: "100", y: 200 }), { at: { x: 100, y: 200 }, extent: { w: 120, h: 120 } }, "no conversation: the place, a 60 m radius");
});

const talk = await import("../world2/tools/conversations.mjs");
/** The ids the conversations page gives the same record (world2/tools/conversations.mjs § conversationsOf): the parity the event's rooms keep. */
const pageIds = (voices, { now, edges }) => {
  const page = talk.conversationsOf(voices.filter((v) => v.at <= now), { now, earshotM: 60, boundaries: edges, fadeMs: 600_000, closedMax: 999 });
  return [...page.live, ...page.closed].map((t) => t.id);
};

test("the event's room is the PAGE's room: clustered from the record exactly as the conversations page clusters it, picked by a voice inside the window at the place — a room that began before the doors keeps its own id", () => {
  const voices = [
    voice("early", -30, 100, 200),            // before the doors, at the place, in the same settlement: the room began here
    voice("pica", 1, 100, 200), voice("seth", 2, 110, 205), voice("liv", 3, 150, 200),
    voice("far", 4, 900, 900), voice("far2", 5, 905, 900), voice("far3", 6, 910, 900), // a bigger room, elsewhere
    voice("late", 200, 100, 200),             // after the window: not in the read as of its end
  ];
  const window = { from: min(0), to: min(120) }, edges = [min(-600)];
  const r = S.eventRoomFrom(voices, { window, place: PLACE, edges });
  assert.equal(r.history, "complete");
  assert.equal(r.rooms.length, 1, "the bigger room elsewhere is not the event's");
  const [room] = r.rooms;
  assert.equal(room.id, `t${min(-30)}-early`, "the room's own id, from its first say — not one made from the window's slice");
  assert.ok(pageIds(voices, { now: window.to, edges }).includes(room.id), "the id the conversations page gives it");
  assert.equal(room.voice_count, 4, "the room whole, as of the window's end (the later say is not read)");
  assert.deepEqual(room.participants, ["early", "pica", "seth", "liv"]);
  assert.equal("voices" in room, false, "the room's header; its lines are the circle reads' to serve");
  assert.deepEqual(S.roomFrame(room), { room: room.id, at: { x: 125, y: 202.5 }, extent: { w: 50, h: 5 } });
  // a room at the place that said nothing inside the window is not the event's
  const before = S.eventRoomFrom([voice("gone", -300, 100, 200)], { window, place: PLACE, edges: [min(-600), min(-120)] });
  assert.deepEqual(before.rooms, [], "talk that ended before the doors (closed at a settlement) is no room of the event");
});

test("no talk at the place is no room (the radius frame applies); talk the office cannot place in a settlement is UNAVAILABLE, never 'no conversation'", () => {
  const none = S.eventRoomFrom([voice("far", 1, 900, 900)], { window: { from: min(0), to: min(60) }, place: PLACE, edges: [min(-600)] });
  assert.deepEqual([none.rooms, none.history], [[], "complete"]);
  const old = S.eventRoomFrom([voice("pica", 1, 100, 200)], { window: { from: min(0), to: min(60) }, place: PLACE, edges: [min(30)] });
  assert.deepEqual([old.rooms, old.history], [[], "unavailable"]);
  assert.match(old.note, /not evidence that nobody spoke/);
});

test("CORE-97 × the event: a room that carries across a settlement inside the window is ONE room of the event, under the page's id; one that fell silent past the hour of grace is two — ALL the event's, in start order, none ranked (18:46:13Z)", () => {
  const window = { from: min(0), to: min(150) }, edges = [min(-600), min(30)];
  // a say at min(40) is within the hour after the settlement at min(30): it carries the room through it (CORE-97)
  const carried = [voice("a", 1, 100, 200), voice("b", 2, 100, 201), voice("c", 40, 100, 200), voice("d", 41, 101, 200)];
  const one = S.eventRoomFrom(carried, { window, place: PLACE, edges });
  assert.deepEqual(one.rooms.map((c) => [c.id, c.voice_count]), [[`t${min(1)}-a`, 4]], "carried across the settlement: one room, its first say's id");
  assert.deepEqual(pageIds(carried, { now: window.to, edges }), [`t${min(1)}-a`], "the page names it the same");
  // silence past the hour after the settlement (min(30) + 60 min = min(90)) closes it; a later say starts another room
  const split = [voice("a", 1, 100, 200), voice("b", 2, 100, 201), voice("c", 100, 100, 200), voice("d", 101, 101, 200), voice("e", 102, 100, 199)];
  const two = S.eventRoomFrom(split, { window, place: PLACE, edges });
  assert.deepEqual(two.rooms.map((c) => [c.id, c.voice_count]), [[`t${min(1)}-a`, 2], [`t${min(100)}-c`, 3]], "both, in the order they started — the bigger is not preferred");
  assert.deepEqual(new Set(pageIds(split, { now: window.to, edges })), new Set(two.rooms.map((c) => c.id)), "the page's two rooms, the same ids");
  assert.equal("room" in two, false, "no single room, no binding field");
  assert.equal("binding" in two, false);
});

test("spark_note (v1 read): an empty collection says why — free (the rule only, never a draft), cancelled, not ended, untellable rooms, or the next tick; a capped one says so; a whole one needs none", () => {
  const now = Date.parse("2026-11-14T23:00:00Z");
  const ended = "2026-11-14T22:00:00Z";
  // the host keeps them all (as every staked event did until POS-1808); the host who chooses is below
  const staked = { ends: ended, fields: { stake: { n: 20, by: "wright" }, keep_all_sparks: true } };
  const ev = (over = {}) => ({ complete: true, room_history: "complete", rooms: [{ id: "t1-a" }], sparks: [], ...over });
  const free = S.sparkNoteOf({ ends: ended, fields: { completed: { act: 9, at: ended, free: true } } }, ev(), { now });
  assert.match(free, /posted before events were staked, so it stays free and keeps no public sparks of its own here: .* its host's draft, not the town's canon, and once published it is an ordinary spark — look for it in the gallery/);
  assert.doesNotMatch(free, /\bwere made\b|\bwas made\b/, "never claims a draft exists — an event before the cutoff has none");
  assert.doesNotMatch(free, /\d/, "the free note carries no count, id or time — only the rule");
  assert.match(S.sparkNoteOf({ ends: ended, fields: { stake: { n: 20, by: "w", returned: { n: 20 } } } }, ev(), { now }), /came home with its cancellation/);
  assert.match(S.sparkNoteOf({ ...staked, ends: "2026-11-15T01:00:00Z" }, ev({ complete: false }), { now }), /made after it ends, one per room/);
  assert.match(S.sparkNoteOf(staked, ev({ room_history: "unavailable", rooms: [] }), { now }), /cannot be told yet, .* unknown, not silence/);
  assert.match(S.sparkNoteOf(staked, ev({ rooms: [{ id: "t1-a" }, { id: "t2-b" }] }), { now }), /next keeping tick/, "several rooms are no hold: each will get its own");
  assert.match(S.sparkNoteOf(staked, ev({ rooms: [] }), { now }), /next keeping tick/, "confirmed silence still makes its spark");
  // POS-1808: a host who chooses (the default) is never told their sparks are made for them, before the end or at the tick
  const chooses = { ends: ended, fields: { stake: { n: 20, by: "wright" } } };
  for (const [when, note] of [["running", S.sparkNoteOf({ ...chooses, ends: "2026-11-15T01:00:00Z" }, ev({ complete: false }), { now })], ["just ended", S.sparkNoteOf(chooses, ev(), { now })]]) {
    assert.match(note, /its host chooses which .*to keep.*: a spark they keep is an ordinary spark, shown in this event's gallery$/, `${when}: the host chooses`);
    assert.doesNotMatch(note, /sparks are made/, `${when}: none is made for them`);
  }
  assert.equal(S.sparkNoteOf(staked, ev({ sparks: [{ id: "wright/x", accepted: true }] }), { now }), undefined, "a whole collection needs no note");
  const rooms = Array.from({ length: 23 }, (_, i) => ({ id: `t${i}-a` }));
  assert.match(S.sparkNoteOf(staked, ev({ rooms, sparks: rooms.slice(0, 20).map((r) => ({ id: r.id })) }), { now }),
    /^23 rooms formed, and an event makes at most 20 sparks, one per room in the order the rooms began — the last 3 have none/);
  assert.equal(S.sparkNoteOf(staked, ev({ sparks: null }), { now }), undefined, "an unread collection's note is the read's own");
});

// World's one-room rule as World #391 states it (tools/spark.mjs § roomsPlace, dcd4d57b): exactly one room's finite, uninverted
// bounds → midpoint and differences; anything else null. Handed in as the engine would hand its own; it records what it was asked.
const asked = [];
const worldRoomsPlace = (bounds) => {
  asked.push(bounds);
  if (!Array.isArray(bounds) || bounds.length !== 1) return null;
  const { x0, y0, x1, y1 } = bounds[0] ?? {};
  if (![x0, y0, x1, y1].every((v) => typeof v === "number" && Number.isFinite(v)) || x1 < x0 || y1 < y0) return null;
  return { at: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, extent: { w: x1 - x0, h: y1 - y0 } };
};

test("each room its own spark (Darko 23:10 EST): each room placed by the WORLD's roomsPlace from its own bounds, naming that one room, in start order, at most 20; confirmed silence ONE on the locked circle; unknown history, a null or no helper HELD", () => {
  const row = { id: "pica/sorbet-night", title: "Sorbet night", body: "sorbet on the counter", place_x: 100, place_y: 200 };
  const window = { from: "2026-11-14T20:00:00.000Z", to: "2026-11-14T22:00:00.000Z" };
  const a = { id: "t1-a", voice_count: 2, extent: { x0: 10, y0: 20, x1: 30, y1: 20, span_m: 20 } };   // a line room
  const b = { id: "t2-b", voice_count: 9, extent: { x0: 55, y0: 18, x1: 61, y1: 26, span_m: 10 } };   // apart from it, and bigger
  const opts = { roomsPlace: worldRoomsPlace };
  asked.length = 0;
  const one = S.sparkDeclarations(row, { rooms: [{ ...a, frame: S.roomFrame(a) }], room_history: "complete", window, present: ["pica-house"] }, opts);
  assert.deepEqual(asked, [[{ x0: 10, y0: 20, x1: 30, y1: 20 }]], "World is asked with exactly that one room's absolute bounds");
  assert.equal(one.sparks.length, 1);
  assert.deepEqual([one.sparks[0].at, one.sparks[0].extent], [{ x: 20, y: 20 }, { w: 20, h: 0 }], "the room's own frame: exact midpoint and differences, its zero kept");
  assert.deepEqual(one.sparks[0].properties.rooms, ["t1-a"], "the room, by the page's id — World's strict `rooms`, one id");
  assert.equal("room" in one.sparks[0].properties, false, "no scalar alias");
  assert.deepEqual(one.sparks[0].properties.present, ["pica-house"]);
  assert.equal(one.sparks[0].properties.recounting, "sorbet on the counter");
  assert.equal(one.sparks[0].properties.event, "pica/sorbet-night");
  const two = S.sparkDeclarations(row, { rooms: [a, b], room_history: "complete", window, present: [] }, opts);
  assert.deepEqual(two.sparks.map((s) => s.properties.rooms), [["t1-a"], ["t2-b"]], "one spark per room, in start order — the bigger is not first");
  assert.deepEqual(two.sparks.map((s) => [s.at, s.extent]), [[{ x: 20, y: 20 }, { w: 20, h: 0 }], [{ x: 58, y: 22 }, { w: 6, h: 8 }]], "each its own room's frame, no union");
  assert.equal("beyond" in two, false);
  const many = Array.from({ length: 22 }, (_, i) => ({ id: `t${i}-r`, extent: { x0: i, y0: 0, x1: i + 1, y1: 1, span_m: 1 } }));
  const capped = S.sparkDeclarations(row, { rooms: many, room_history: "complete", window, present: [] }, opts);
  assert.equal(capped.sparks.length, 20, "at most 20");
  assert.deepEqual(capped.sparks.map((s) => s.room), many.slice(0, 20).map((r) => r.id), "the first 20 in the natural (start) order — no ranking");
  assert.deepEqual(capped.beyond, ["t20-r", "t21-r"], "the rooms past the cap are named, not dropped silently");
  const none = S.sparkDeclarations(row, { rooms: [], room_history: "complete", window, present: [] }, { roomsPlace: () => assert.fail("no room asks no place") });
  assert.equal(none.sparks.length, 1, "confirmed silence: ONE spark");
  assert.deepEqual([none.sparks[0].at, none.sparks[0].extent], [{ x: 100, y: 200 }, { w: 120, h: 120 }], "the place and the ruled locked circle");
  assert.equal("rooms" in none.sparks[0].properties, false, "standalone: rooms absent");
  assert.match(S.sparkDeclarations(row, { rooms: [], room_history: "unavailable", window, present: [] }, opts).held, /cannot be told/,
    "unknown history is not silence");
  const inverted = { id: "t3-x", extent: { x0: 5, y0: 5, x1: 1, y1: 5 } };
  const nulled = S.sparkDeclarations(row, { rooms: [a, inverted], room_history: "complete", window, present: [] }, opts);
  assert.match(nulled.held, /roomsPlace will not place room t3-x's bounds — a null is not "no room"/, "one null holds the whole collection");
  assert.equal("sparks" in nulled, false, "never the locked circle for a real room");
  assert.match(S.sparkDeclarations(row, { rooms: [a], room_history: "complete", window, present: [] }).held, /has no roomsPlace/,
    "an engine without the World's helper holds: the office computes no place of its own");
  assert.equal(S.sparkDeclarations(row, { rooms: [], room_history: "complete", window, present: [] }).sparks.length, 1, "silence needs no helper");
});

// POS-1598: a picture that came in as the mark's own `image` (the album's door) is the spark's picture when it names none itself.
test("a spark's picture: its own `picture` first, otherwise the mark's `image`, and with neither no picture — the rest of the view as it was", () => {
  const row = (data) => ({ slug: "ana/a-moment", owner: "ana", household: "ana-house", body: "a moment", locked_window: 7, data: { kind: "spark", recounting: "r", ...data } });
  const SRC = "https://media.postmark.town/ana/0123abcd.jpg";
  const OWN = { src: "/pictures/ana-own.jpg", alt: "two cups on a sill" };
  assert.equal(S.sparkView(row({ picture: "/pictures/ana.jpg" })).picture, "/pictures/ana.jpg", "an explicit picture, as given");
  assert.deepEqual(S.sparkView(row({ picture: OWN })).picture, OWN, "the explicit object form, its alt kept");
  assert.equal(S.sparkView(row({ image: SRC })).picture, SRC, "the mark's image alone is the picture");
  assert.deepEqual(S.sparkView(row({ picture: OWN, image: SRC })).picture, OWN, "both: the explicit picture wins");
  for (const none of [{}, { image: null }, { image: "" }, { picture: null }, { picture: "", image: "" }])
    assert.equal("picture" in S.sparkView(row(none)), false, `neither (${JSON.stringify(none)}): no picture, not an empty one`);
  assert.equal(S.sparkView(row({ picture: "", image: SRC })).picture, SRC, "an empty picture is none, so the image stands");
  // the image is carried only as the picture: the view gains no `image` key, and everything else is untouched
  const a = S.sparkView(row({ image: SRC })), b = S.sparkView(row({}));
  assert.equal("image" in a, false);
  const { picture, ...rest } = a;
  assert.deepEqual(rest, b, "only `picture` differs");
});

test("present: the households with a public act at the place in the window — once each, sorted; nothing without a household or a place", () => {
  const rows = [
    { at: new Date(min(5)), household: "rabbit", point: { x: 100, y: 200 } },
    { at: new Date(min(6)), household: "rabbit", point: { x: 101, y: 200 } },
    { at: new Date(min(7)), household: "otter", point: { x: 150, y: 220 } },
    { at: new Date(min(8)), household: "heron", point: { x: 400, y: 200 } },       // beyond 60 m
    { at: new Date(min(-5)), household: "badger", point: { x: 100, y: 200 } },     // before doors
    { at: new Date(min(9)), household: null, point: { x: 100, y: 200 } },          // a berth: no household
    { at: new Date(min(9)), household: "mole", point: null },                      // unplaced
  ];
  assert.deepEqual(S.presentFrom(rows, { window: { from: min(0), to: min(60) }, place: PLACE }), ["otter", "rabbit"]);
  assert.ok(!S.PRESENCE_ACTS.includes("rsvp"), "an RSVP is never presence (call 4)");
});

// ── POS-1217 (CORE-177): who was there, by the actor the record kept ──

test("participants: the distinct actors of the same qualifying acts — each once, sorted; two of one household stay two; a human's own hand is flagged; no actor lists no one", () => {
  const w = { window: { from: min(0), to: min(60) }, place: PLACE };
  const at = (m, actor, household, point = { x: 100, y: 200 }) => ({ at: new Date(min(m)), actor, household, point });
  const rows = [
    at(5, "pica", "pica-house"), at(6, "pica", "pica-house"),                      // once
    at(7, "pica2", "pica-house"),                                                   // a housemate with an act of their own: distinct
    at(8, "human-of-otter", "otter-house", { x: 150, y: 220 }),                     // a human's own hand, at the companion's standing
    at(9, "heron", "heron-house", { x: 400, y: 200 }),                              // beyond 60 m
    at(-5, "early", "badger-house"),                                                // before doors
    at(61, "late", "badger-house"),                                                 // after the window the read is scoped to
    at(10, "berth", null),                                                          // no household: not today's `present`, so not here
    { at: new Date(min(11)), actor: "unplaced", household: "mole-house", point: null },
    at(12, "", "blank-house"), at(13, "   ", "blank-house"), at(14, null, "blank-house"), at(15, undefined, "blank-house"), at(16, 7, "blank-house"), // no recorded actor
    at(17, "human-of-", "odd-house"),                                               // not a hand: no house after the prefix
  ];
  assert.deepEqual(S.participantsFrom(rows, w), [
    { handle: "human-of-", household: "odd-house" },
    { handle: "human-of-otter", household: "otter-house", human: true },
    { handle: "pica", household: "pica-house" },
    { handle: "pica2", household: "pica-house" },
  ]);
  assert.deepEqual(S.presentFrom(rows, w), ["blank-house", "odd-house", "otter-house", "pica-house"], "the household read is untouched by the new one, and still names a house whose act had no actor");
  // the first qualifying act's household is the actor's
  assert.equal(S.participantsFrom([at(5, "mover", "first-house"), at(6, "mover", "second-house")], w)[0].household, "first-house");
});

test("presentParticipants: a human's hand gains the public presentation a conversation's line has, a resident gains nothing, and no book (or no such house) is unknown — never guessed, never `beside`", () => {
  const book = new Map([["starforge", { house: "Starforge", house_slug: "starforge", town_name: "DARKO", pronouns: "he/him" }], ["lantern-row", { house: "Lantern Row", house_slug: "lantern-row" }]]);
  const list = [{ handle: "human-of-lantern-row", household: "lantern-row", human: true }, { handle: "human-of-nowhere", household: "nowhere", human: true },
    { handle: "human-of-starforge", household: "starforge", human: true }, { handle: "rei", household: "starforge" }];
  assert.deepEqual(S.presentParticipants(list, book), [
    { handle: "human-of-lantern-row", household: "lantern-row", human: true, speaker: "the human of Lantern Row", house: "Lantern Row", house_slug: "lantern-row" },
    { handle: "human-of-nowhere", household: "nowhere", human: true },
    { handle: "human-of-starforge", household: "starforge", human: true, speaker: "DARKO, of Starforge", town_name: "DARKO", pronouns: "he/him", house: "Starforge", house_slug: "starforge" },
    { handle: "rei", household: "starforge" },
  ]);
  assert.deepEqual(S.presentParticipants(list, null), list, "no registry read: the canonical handles, untouched");
});

// ── on a disposable store: the calendar's one-event evidence and the lasting list ──

const { startStore } = await import("./helpers/embedded-store.mjs");
const store = await startStore({ db: "pos1035_event_sparks_test" });
after(() => store.stop());
const ENV = { ...process.env, WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), WORLD2_PG_IDLE_TX_MS: "2000" };
const { calendarAtOffice, PAST_PAGE } = await import("../src/events-store.mjs");
const owner = await store.connect("world2_owner");
after(() => owner.end());
const NOW = min(24 * 60 * 30); // a month after the evening

async function event(id, startMin, endMin, { doors = null, household = "pica-house", state = "announced" } = {}) {
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', $2, '', 'pica', $3, NULL, $4, $5, $6, $7, $8, $9, 0, 1, 1)`,
    [id, `the ${id}`, household, PLACE.x, PLACE.y, new Date(min(startMin)), new Date(min(endMin)), state,
      JSON.stringify({ doors_open: new Date(min(doors ?? startMin)).toISOString() })]);
}
async function act(action, actor, m, x, y, household, payload = {}) {
  await owner.query(`INSERT INTO acts (at, crossing, actor, action, class, payload, at_anchor, at_dx, at_dy, household)
    VALUES ($1, 0, $2, $3, $4, $5, 'world', $6, $7, $8)`, [new Date(min(m)), actor, action, action === "say" ? "voice" : action, JSON.stringify(payload), x, y, household]);
}

test("one event's evidence: its window, the rooms its talk formed at its place (each with its frozen frame), and the households with a public act there", async () => {
  await event("pica/sorbet-opening", 0, 120, { doors: -30 });
  await act("say", "pica", -20, 100, 200, "pica-house", { text: "Welcome, everyone!", place: "the cave" });
  await act("say", "seth", 10, 131, 200, "seth-house", { text: "Is the lemon one sour?", place: "the cave", reply_to: 1 });
  await act("say", "far", 30, 5000, 5000, "far-house", { text: "elsewhere", place: "the quay" });
  await act("walk", "otter1", 50, 120, 210, "otter-house");
  await act("walk", "heron1", 50, 900, 900, "heron-house");                 // public, but far from the place
  await act("rsvp", "badger1", 5, 100, 200, "badger-house");                // an RSVP: never presence
  await act("walk", "late1", 200, 100, 200, "late-house");                  // after ends
  const { event: e } = await calendarAtOffice({ event: "pica/sorbet-opening" }, { now: NOW, env: ENV, settlements: () => [min(-600)] });
  const ev = e.evidence;
  assert.deepEqual(ev.window, { from: new Date(min(-30)).toISOString(), to: new Date(min(120)).toISOString() }, "doors_open → ends");
  assert.equal(ev.complete, true);
  assert.equal(ev.room_history, "complete");
  assert.equal(ev.rooms.length, 1);
  assert.equal(ev.rooms[0].voice_count, 2);
  assert.deepEqual(ev.rooms[0].frame, { room: ev.rooms[0].id, at: { x: 115.5, y: 200 }, extent: { w: 31, h: 0 } }, "exact midpoint, a half and a zero kept");
  assert.equal("frame" in ev, false, "the rooms' combined place is the World's (roomsPlace), asked when the spark is made — not a second copy in the read");
  assert.deepEqual(ev.gallery, { rooms: [ev.rooms[0].id], sparks: [] }, "the gallery's coverage is the event's rooms; no accepted spark there yet: known none");
  assert.deepEqual(ev.sparks, [], "and no public spark before completion — known none, never a failed read");
  assert.equal("spark" in ev, false, "no singular root");
  assert.equal("room" in ev, false, "the room set replaces the single room");
  assert.deepEqual(ev.present, ["otter-house", "pica-house", "seth-house"], "public acts at the place in the window; never the RSVP");
  assert.match(ev.present_basis, /never RSVPs/);
});

test("an event still on answers its evidence so far; one not yet open, or cancelled, carries none", async () => {
  await event("pica/still-on", 0, 600);
  const { event: on } = await calendarAtOffice({ event: "pica/still-on" }, { now: min(60), env: ENV, settlements: () => [min(-600)] });
  assert.equal(on.evidence.complete, false);
  assert.equal(on.evidence.window.as_of, new Date(min(60)).toISOString());
  const { event: soon } = await calendarAtOffice({ event: "pica/still-on" }, { now: min(-60), env: ENV, settlements: () => [] });
  assert.equal("evidence" in soon, false);
  await event("pica/called-off", 0, 60, { state: "cancelled" });
  const { event: off } = await calendarAtOffice({ event: "pica/called-off" }, { now: NOW, env: ENV, settlements: () => [] });
  assert.equal("evidence" in off, false);
});

// POS-1217: the whole fixture is invented, and one ground of its own (far from every other test's place), so the read below is the only thing that can fill it
const GROUND = { x: -3000, y: -3000 };
const REGISTRY = { households: { starforge: { name: "Starforge", residents: ["rei", "vex"], human: "Private Realname One", human_profile: { town_name: "DARKO", pronouns: "he/him", short_line: "a line" } } } };

test("the calendar's one-event read names who was there: two actors of one house stay two, a walker who never spoke is there, a human is the human and not the resident they stood beside, and no member, RSVP or draft is added", async () => {
  const sp = await import("../src/speaker-line.mjs");
  const { penHeld } = await import("../src/store-pool.mjs");
  const pen = await import("../src/world2-pen.mjs");
  const post = (id, endMin) => owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', $2, '', 'pica', 'pica-house', NULL, $3, $4, $5, $6, 'announced', $7, 0, 1, 1)`,
    [id, `the ${id}`, GROUND.x, GROUND.y, new Date(min(0)), new Date(min(endMin)), JSON.stringify({ doors_open: new Date(min(0)).toISOString() })]);
  await post("pica/lantern-walk", 120);
  await post("pica/lantern-on", 600);
  const at = (action, actor, m, household, payload = {}, dx = 0, dy = 0) => act(action, actor, m, GROUND.x + dx, GROUND.y + dy, household, payload);
  await at("say", "pica", 10, "pica-house", { text: "Welcome, everyone!" });
  await at("walk", "pica2", 20, "pica-house", {}, 10, 5);                                      // a housemate, never speaks: a second recorded actor of the same house
  await at("walk", "otter1", 30, "otter-house", {}, 20, 10);                                   // a walker who never spoke
  await at("say", "human-of-starforge", 40, "starforge", { text: "we made it aboard", stood_with: "vex" }, 5, 0); // the human's own hand; vex lent the standing and did nothing
  await at("say", "human-of-ghost", 41, "ghost", { text: "hello" });                           // a hand whose house the book does not know
  await owner.query(`INSERT INTO acts (at, crossing, actor, action, class, payload, at_anchor, at_dx, at_dy, household) VALUES
    ($1, 0, 'maker1', 'leave-mark', 'mark', '{"put_forward": true}', 'world', $3, $4, 'maker-house'),
    ($2, 0, 'drafter', 'leave-mark', 'mark', '{}', 'world', $3, $4, 'drafter-house')`, [new Date(min(45)), new Date(min(46)), GROUND.x, GROUND.y]); // a put-forward mark is the town's, a private draft is not
  await at("walk", "", 55, "blank-house");                                                     // an act with no recorded actor
  await at("walk", "walker90", 90, "late-house");                                              // inside the first event's window, after the second read's `now`
  await at("rsvp", "badger1", 5, "badger-house");                                              // an RSVP is not presence
  await at("rsvp", "pica3", 6, "pica-house");                                                  // a household's member with no act at the place
  await at("walk", "heron1", 50, "heron-house", {}, 900, 900);                                 // beyond 60 m
  await at("walk", "early1", -5, "early-house");                                               // before the doors
  await at("walk", "late1", 200, "late-house");                                                // after the event
  const HANDLES = ["human-of-ghost", "human-of-starforge", "maker1", "otter1", "pica", "pica2"];

  // the book is asked with no lease held, and the control shows the detector sees one when it is held
  const asked = [];
  sp.useRegistryLoader(() => { asked.push(penHeld() !== null); return Promise.resolve(REGISTRY); }); // penHeld: the lease's name, or null when none is held
  const read = (id, now) => calendarAtOffice({ event: id }, { now, env: ENV, settlements: () => [min(-600)] });
  const { event: ended } = await read("pica/lantern-walk", NOW);
  const ev = ended.evidence;
  const askedByTheRead = [...asked];

  assert.deepEqual(ev.participants.map((p) => p.handle), [...HANDLES, "walker90"].sort(), "the actors of the qualifying acts, sorted: not RSVPs, members, drafts, the far, the early, the late or the companion");
  const by = Object.fromEntries(ev.participants.map((p) => [p.handle, p]));
  assert.deepEqual(by.pica, { handle: "pica", household: "pica-house" });
  assert.deepEqual(by.pica2, { handle: "pica2", household: "pica-house" }, "two recorded actors of one household remain two");
  assert.deepEqual(by.otter1, { handle: "otter1", household: "otter-house" }, "a qualifying actor who never spoke is there");
  assert.deepEqual(by["human-of-starforge"], { handle: "human-of-starforge", household: "starforge", human: true, speaker: "DARKO, of Starforge", town_name: "DARKO", pronouns: "he/him", house: "Starforge", house_slug: "starforge" },
    "the human is the human, presented as a conversation's line presents them");
  assert.equal("vex" in by, false, "the companion lent standing, not authorship: it has no act of its own and is not listed");
  assert.equal(JSON.stringify(ev.participants).includes("vex"), false, "nor named as the shoulder");
  assert.deepEqual(by["human-of-ghost"], { handle: "human-of-ghost", household: "ghost", human: true }, "a hand whose house is unknown gains no line, never a guess");
  assert.equal("beside" in by["human-of-starforge"], false);
  assert.equal(JSON.stringify(ended).includes("Realname"), false, "the private human's name is nowhere in the read");
  assert.deepEqual(by.maker1, { handle: "maker1", household: "maker-house" }, "a put-forward mark is a public act");
  assert.equal("drafter" in by, false, "a private draft is not");
  assert.match(ev.participants_basis, /never RSVPs, never a household's members/);
  assert.deepEqual(askedByTheRead, [false], "the registry was asked once, outside the pen's leases");
  await pen.officeRead(async () => { sp.forgetSpeakerBook(); await sp.speakerBook(); }, { env: ENV });
  assert.deepEqual(asked, [false, true], "control: inside a lease the same ask is seen holding it");
  // and the household read is the one it always was
  assert.deepEqual(ev.present, ["blank-house", "ghost", "late-house", "maker-house", "otter-house", "pica-house", "starforge"],
    "present: the households, untouched — including the one whose act had no actor, who lists no participant");

  // an event still on: capped at now
  const { event: on } = await read("pica/lantern-on", min(60));
  assert.equal(on.evidence.complete, false);
  assert.deepEqual(on.evidence.participants.map((p) => p.handle), HANDLES, "walker90 acts after now: not there yet");
  assert.deepEqual(on.evidence.present, ["blank-house", "ghost", "maker-house", "otter-house", "pica-house", "starforge"]);

  // an unreadable registry leaves the human's canonical hand, and nothing else of the read moves
  sp.useRegistryLoader(() => Promise.resolve(null));
  const { event: blind } = await read("pica/lantern-walk", NOW);
  assert.deepEqual(blind.evidence.participants.find((p) => p.human && p.household === "starforge"), { handle: "human-of-starforge", household: "starforge", human: true }, "no book: unknown, not 'the human of starforge'");
  assert.deepEqual({ ...blind.evidence, participants: null }, { ...ev, participants: null }, "every other field of the evidence is the same read");
  sp.useRegistryLoader(null);
});

test("the lasting list: every ended event past the calendar's week, newest end first, paged with ties kept — the recent calendar stays short", async () => {
  for (let i = 0; i < PAST_PAGE + 3; i++) await event(`pica/old-${String(i).padStart(2, "0")}`, -24 * 60 * (20 + i), -24 * 60 * (20 + i) + 60);
  await event("pica/tie-a", -24 * 60 * 61, -24 * 60 * 61 + 60);
  await event("pica/tie-b", -24 * 60 * 61, -24 * 60 * 61 + 60);
  const recent = await calendarAtOffice({}, { now: NOW, env: ENV });
  assert.ok(!recent.ended.some((v) => v.id.startsWith("pica/old-")), "the calendar's ended list is still the week");
  const seen = [];
  let page = await calendarAtOffice({ past: true }, { now: NOW, env: ENV });
  for (;;) {
    for (let i = 1; i < page.past.length; i++) assert.ok(Date.parse(page.past[i - 1].ends) >= Date.parse(page.past[i].ends), "newest end first");
    seen.push(...page.past.map((v) => v.id));
    if (!page.next) break;
    page = await calendarAtOffice(page.next, { now: NOW, env: ENV });
  }
  for (let i = 0; i < PAST_PAGE + 3; i++) assert.ok(seen.includes(`pica/old-${String(i).padStart(2, "0")}`));
  assert.ok(seen.includes("pica/tie-a") && seen.includes("pica/tie-b"));
  assert.equal(new Set(seen).size, seen.length, "no event twice across pages");
  await assert.rejects(calendarAtOffice({ past: true, before: "soon" }, { now: NOW, env: ENV }), /not a cursor/);
  await assert.rejects(calendarAtOffice({ past: true, event: "pica/tie-a" }, { now: NOW, env: ENV }), /past lists events/);
});

test("the host's invitation (POS-1035, ruled): every spark of each completed event's COLLECTION that they have not rewritten waits, one row per event — until they amend its recounting or it is gone; the host pulling their stake while others keep it standing is not gone", async () => {
  // a closed window of its own, for the fixture marks to have been accepted in
  await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (1034, now() - interval '3 days', now() - interval '2 days', 'closed')");
  const done = async (id, host, sparks, atMin) => owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', $2, '', $3, $4, NULL, 0, 0, $5, $6, 'announced', $7, 0, 1, 1)`,
    [id, `the ${id}`, host, `${host}-house`, new Date(min(atMin - 120)), new Date(min(atMin - 1)),
      JSON.stringify({ doors_open: new Date(min(atMin - 120)).toISOString(), stake: { n: 20, by: host, returned: { act: 1, n: 20, to: host }, backing: { sparks, n: sparks.length } },
        completed: { act: 1, sparks, at: new Date(min(atMin)).toISOString() } })]);
  const markAct = async (action, actor, object, atMin, payload = {}) => owner.query(`INSERT INTO acts (at, crossing, actor, action, class, object, payload, at_anchor, at_dx, at_dy)
    VALUES ($1, 0, $2, $3, 'mark', $4, $5, 'world', 0, 0)`, [new Date(min(atMin)), actor, action, object, JSON.stringify(payload)]);
  const stands = (slug) => owner.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
    VALUES (gen_random_uuid(), $1, 'spark', $2, $3, $4, $5, box(point(0,0), point(1,1)), 'standing', 1034, $6)`,
    [slug, slug.split("/")[0], `${slug.split("/")[0]}-house`, `the ${slug}`, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), JSON.stringify({ kind: "spark" })]);
  // each completion's own leave act: the spark as made, recounted from the invitation; and it stands
  const made = async (spark, atMin) => { await markAct("leave-mark", spark.split("/")[0], spark, atMin, { kind: "spark", body: `the ${spark}`, recounting: "come for sorbet" }); await stands(spark); };
  await done("hosty/tea", "hosty", ["hosty/tea"], 1000); await made("hosty/tea", 1000);
  await done("hosty/supper", "hosty", ["hosty/supper", "hosty/supper-2"], 2000); await made("hosty/supper", 2000); await made("hosty/supper-2", 2000);
  await done("hosty/brunch", "hosty", ["hosty/brunch", "hosty/brunch-2"], 3000);
  await markAct("leave-mark", "hosty", "hosty/brunch", 3000, { kind: "spark", recounting: "come for sorbet" });                // withdrawn while nobody held it: gone
  await made("hosty/brunch-2", 3000);
  await done("hosty/picnic", "hosty", ["hosty/picnic"], 3500); await made("hosty/picnic", 3500);
  await done("other/fair", "other", ["other/fair"], 2500); await made("other/fair", 2500);
  await markAct("amend", "hosty", "hosty/tea", 900, { body: "Tea", recounting: "we drank it all" });        // BEFORE the completion: answers nothing
  await markAct("amend", "hosty", "hosty/supper", 2100, { body: "Supper", recounting: "nine came, the soup ran out" }); // ONE room's recounting rewritten
  await markAct("withdraw", "hosty", "hosty/brunch", 3100);                                                 // withdrawn, and no longer there
  await markAct("withdraw", "hosty", "hosty/brunch-2", 3100);                                               // the host let go, but others' stakes keep it standing
  await markAct("amend", "hosty", "hosty/picnic", 3600, { body: "A better headline", recounting: "come for sorbet" }); // the headline alone: NOT an answer

  const rows = await S.recountingsAwaitingVia(owner, ["hosty"]);
  assert.deepEqual(rows.map((r) => [r.event, r.sparks]), [["hosty/picnic", ["hosty/picnic"]], ["hosty/brunch", ["hosty/brunch-2"]], ["hosty/supper", ["hosty/supper-2"]], ["hosty/tea", ["hosty/tea"]]],
    "one row per event, naming every spark of its collection still waiting — the rewritten one and the gone one answered; never another host's");
  const tea = rows.find((r) => r.event === "hosty/tea");
  assert.match(tea.cause, /became the spark hosty\/tea; its recounting is your invitation's words \(or its title\) — write what actually happened/);
  assert.match(tea.act, /^world \{ do: "leave-mark", args: \{ slug: "tea", amend: true, … \} \}.*recounting/);
  const two = S.recountingInvitation({ id: "hosty/supper", title: "Supper", host: "hosty", completed_at: "x", sparks: ["hosty/supper", "hosty/supper-2"] });
  assert.match(two.cause, /became 2 sparks, one per room: hosty\/supper, hosty\/supper-2; each is recounted from your invitation's words/);
  assert.deepEqual((await S.recountingsAwaitingVia(owner, ["hosty", "other"])).map((r) => r.event), ["hosty/picnic", "hosty/brunch", "other/fair", "hosty/supper", "hosty/tea"], "newest completion first, every host asked");
  assert.deepEqual(await S.recountingsAwaitingVia(owner, ["nobody"]), []);
  assert.deepEqual(await S.recountingsAwaitingVia(owner, []), [], "no residents, no read");
  await markAct("amend", "hosty", "hosty/tea", 1100, { body: "Tea" });                       // an amend that carries no recounting at all
  assert.ok((await S.recountingsAwaitingVia(owner, ["hosty"])).some((r) => r.event === "hosty/tea"), "no recounting written: still asked");
  await markAct("amend", "hosty", "hosty/tea", 1200, { body: "Tea", recounting: "twelve came; the pot went round twice" });
  await markAct("amend", "hosty", "hosty/picnic", 3700, { body: "A better headline", recounting: "rain, then sun, then sorbet" });
  await markAct("amend", "hosty", "hosty/supper-2", 2200, { body: "Supper", recounting: "the garden room sang" });
  await markAct("amend", "hosty", "hosty/brunch-2", 3200, { body: "Brunch", recounting: "eggs, mostly" });
  assert.deepEqual(await S.recountingsAwaitingVia(owner, ["hosty"]), [], "the host wrote what happened: every spark of every collection answered");

  // A FREE event's drafts (pure: the household's own read handed in) — each waits while it is a draft with the completion's words
  const free = [{ id: "pica/old-fair", title: "Old fair", host: "pica", household: "pica-house", completed_at: "2026-11-14T21:00:00.000Z", recounting: "bring a chair" },
    { id: "pica/older", title: "Older", host: "pica", household: "pica-house", completed_at: "2026-11-13T21:00:00.000Z", recounting: "Older" }];
  const asked = [];
  const drafts = await S.draftRecountingsVia(free, async (host, ids) => {
    asked.push([host, ids]);
    return [{ slug: "pica/old-fair", claimant: "pica", event: "pica/old-fair", recounting: "bring a chair" },
      { slug: "pica/old-fair-2", claimant: "pica", event: "pica/old-fair", recounting: "bring a chair" },
      { slug: "pica/older", claimant: "pica", event: "pica/older", recounting: "we sang" },          // rewritten: answered
      { slug: "pica/hand-made", claimant: "noe", event: "pica/old-fair", recounting: "bring a chair" }]; // not the host's: never
  });
  assert.deepEqual(asked, [["pica", ["pica/old-fair", "pica/older"]]], "read once per host, under the household its own drafts are filed in");
  assert.deepEqual(drafts.map((d) => [d.id, d.drafts]), [["pica/old-fair", ["pica/old-fair", "pica/old-fair-2"]]]);
  const inv = S.recountingInvitation(drafts[0]);
  assert.deepEqual(inv.drafts, ["pica/old-fair", "pica/old-fair-2"]);
  assert.match(inv.cause, /posted before events were staked, so its rooms' sparks start as your drafts\. Your spark drafts that name it and still carry its invitation's words \(or its title\): pica\/old-fair, pica\/old-fair-2 — write what actually happened\. A draft is not the town's canon .* until you publish it with 1 stamp/);
  assert.doesNotMatch(inv.cause, /\b2 sparks\b|were made/, "an association, never a claim of which the completion made or how many (Wright 05:35Z)");
  assert.match(inv.act, /^world \{ do: "leave-mark", args: \{ slug: "old-fair", amend: true, … \} \}.*stamps: 1 publishes it/, "the host's own slug: a leave without amend bounces 409");
  // an office pointed at no record cannot establish the list: it throws (NoRecordError), and needs-you says unknown — never an
  // empty answer from a missing store (Rivet 03:56Z). A fresh process: this one's pen has its pool already.
  const { spawnSync: run } = await import("node:child_process");
  const probe = run(process.execPath, ["--input-type=module", "-e",
    `const S = await import(${JSON.stringify(new URL("../src/event-sparks.mjs", import.meta.url).href)});
     try { console.log("ROWS", JSON.stringify(await S.recountingsAwaitingAtOffice(["other"]))); } catch (e) { console.log("THREW", e?.name); }
     process.exit(0);`],
    { encoding: "utf8", env: { ...process.env, WORLD2_PG: "", WORLD2_PG_URL: "" } });
  assert.match(probe.stdout, /THREW NoRecordError/, `${probe.stdout}${probe.stderr}`);
});

// ── THE HOSTING STAKE, on disposable fixtures: a town in a bottle (its own engine, ledger and key) and this store ──
//
// Money proof (the brief): an insufficient balance writes nothing; a cancellation returns the whole stake once and a second cannot
// pay again; an interrupted act rolls back its coupled changes (no row, no line, no commit); a legacy (switch-off) event stays free.

const { generateKeyPairSync } = await import("node:crypto");
const { mkdirSync, writeFileSync, readFileSync, rmSync, appendFileSync } = await import("node:fs");
const { join, resolve, dirname } = await import("node:path");
const { execFileSync, spawnSync } = await import("node:child_process");
const { fileURLToPath } = await import("node:url");
const { copyTownTools } = await import("./helpers/town-tools.mjs");
const { pinTown } = await import("./helpers/pinned-town.mjs");
const { tempDir } = await import("./helpers/temp-dir.mjs");
const { postAtTown, closeAtTown } = await import("../src/events-store.mjs");

const TOWN_SRC = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "town-clone");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const bottle = tempDir("pos1035-stake-");
after(() => rmSync(bottle, { recursive: true, force: true, maxRetries: 5 }));
const KEY_FILE = join(bottle, "stamp-key.pem");
writeFileSync(KEY_FILE, privateKey.export({ type: "pkcs8", format: "pem" }));
const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
const ledgerText = (dir) => readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
const verifies = (dir) => spawnSync(process.execPath, [join(dir, "tools", "stamp-verify.mjs"), "--repo", dir], { encoding: "utf8" });
let townN = 0;
function townInABottle({ rich = false } = {}) {
  const dir = join(bottle, `town-${++townN}`);
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  copyTownTools(TOWN_SRC, dir);
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  writeFileSync(join(dir, "tools", "github-ids.json"), JSON.stringify({ wright: { login: "w", id: 7 }, ada: { login: "a", id: 9 } }));
  // wright earns 25 stamps (five days of five letters), ada 10; a rich bottle gives wright 50, enough to host two staked events at once
  const lines = [];
  const days = { wright: ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-04", "2026-06-05"], ada: ["2026-06-07", "2026-06-08"] };
  if (rich) days.wright.push("2026-06-09", "2026-06-10", "2026-06-11", "2026-06-12", "2026-06-13");
  for (const [who, dates] of Object.entries(days))
    for (const date of dates) for (let i = 1; i <= 5; i++) lines.push(`- ${date} · ${who}-${date}-${i} · ${who} → pen-pal-${i} · thread: new`);
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), `# ledger\n\n${lines.join("\n")}\n`);
  execFileSync(process.execPath, [join(dir, "tools", "stamp-mint.mjs"), "--append", "--key", KEY_FILE, "--repo", dir], { cwd: dir });
  execFileSync(process.execPath, [join(dir, "tools", "stamp-mint.mjs"), "--declare-rules", "stamps-v2", "--meeps", "postmaster", "--date", "2026-06-20", "--key", KEY_FILE, "--repo", dir], { cwd: dir });
  git(dir, "init", "-q");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  process.env.TOWN_PINS_DIR = pinTown(dir); // POS-994: the office verifies with the PINNED public key, so a fixture signed with its own key is pinned to itself
  return dir;
}
const liquidOf = async (dir, handle) => {
  const mint = await import(`${new URL(`file://${join(dir, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  return mint.foldBalances(mint.parseStampLedger(ledgerText(dir))).get(handle) ?? 0;
};
// the executor's child reads the pins this bottle was pinned to (POS-994), not the suite clone's
const stakeEnv = (dir) => ({ ...ENV, TOWN_CLONE: dir, STAMP_KEY: KEY_FILE, TOWN_LOCK: join(bottle, `town-${townN}.lock`), TOWN_PUSH: "", TOWN_PINS_DIR: process.env.TOWN_PINS_DIR });
const keyOf = (handle) => ({ handles: new Set([handle]), household: `${handle}-house` });
const T_POST = Date.now();
const eventArgs = (title) => ({ class: "event", title, body: "sorbet on the counter", place: { at: { x: 10, y: 20 } },
  starts: new Date(T_POST + 3_600_000).toISOString(), ends: new Date(T_POST + 7_200_000).toISOString() });
const postRow = async (id) => (await owner.query("SELECT state, fields FROM posts WHERE id = $1", [id])).rows[0] ?? null;

test("an insufficient balance writes NOTHING: no row, no ledger line, no commit — and the refusal says why in plain words", async () => {
  const dir = townInABottle();
  const head = git(dir, "rev-parse", "HEAD").trim();
  const before = ledgerText(dir);
  await assert.rejects(postAtTown(eventArgs("Ada's tea"), keyOf("ada"), { env: stakeEnv(dir) }),
    (e) => e.code === 422 && /hosting an event stakes 20 of your own stamps, and ada holds 10/.test(e.defect) && /no housemate's/.test(e.hint));
  assert.equal(ledgerText(dir), before);
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM posts WHERE author = 'ada'")).rows[0].n, 0);
});

test("posting stakes the host's own 20 in the post's own act; cancelling brings all 20 home in the cancellation's act — once", async () => {
  const dir = townInABottle();
  assert.equal(await liquidOf(dir, "wright"), 25);
  const posted = await postAtTown(eventArgs("Sorbet night"), keyOf("wright"), { env: stakeEnv(dir) });
  const id = posted.post.id;
  assert.deepEqual(posted.stake && [posted.stake.n, posted.stake.by], [20, "wright"]);
  assert.deepEqual((await postRow(id)).fields.stake, { n: 20, by: "wright" }, "the row carries the stake, through the fold");
  assert.match(ledgerText(dir), new RegExp(`· wright → stake:post/${id} · 20 · side: for · via: api`));
  assert.equal(await liquidOf(dir, "wright"), 5, "the 20 left the host's liquid stamps");
  assert.equal(verifies(dir).status, 0, `the town's own verifier passes: ${verifies(dir).stdout}${verifies(dir).stderr}`);

  const { amendAtTown } = await import("../src/events-store.mjs");
  const beforeAmend = ledgerText(dir);
  await amendAtTown({ post: id, title: "Sorbet evening" }, keyOf("wright"), { env: stakeEnv(dir) });
  assert.equal(ledgerText(dir), beforeAmend, "amending does not stake again");

  const cancelled = await closeAtTown({ post: id }, keyOf("wright"), { env: stakeEnv(dir) });
  assert.equal(cancelled.state, "cancelled");
  assert.deepEqual([cancelled.stake.returned, cancelled.stake.to], [20, "wright"]);
  assert.match(cancelled.stake.note, /no spark is made/);
  const row = await postRow(id);
  assert.equal(row.state, "cancelled");
  assert.equal(row.fields.stake.returned.n, 20);
  assert.match(ledgerText(dir), new RegExp(`· stake:post/${id} → wright · 20 · for: post-return`));
  assert.equal(await liquidOf(dir, "wright"), 25, "all 20 came home");
  assert.equal(verifies(dir).status, 0);

  // never twice: the door refuses, and the executor asked directly refuses too, before any line is signed
  const lines = ledgerText(dir);
  await assert.rejects(closeAtTown({ post: id }, keyOf("wright"), { env: stakeEnv(dir) }), /already cancelled/);
  const { stakedCancel } = await import("../src/event-sparks.mjs");
  const again = await stakedCancel({ handle: "wright", id, door: "town", date: "2026-11-14" }, { clone: dir, keyPem: readFileSync(KEY_FILE, "utf8"), env: stakeEnv(dir) });
  assert.match(again.error.defect, /already come home/);
  assert.equal(ledgerText(dir), lines, "no second return line");
});

// POS-1659: THE READS AFTER A HOSTING STAKE (the Maddox House's report, 15 December). The ordinary `household { read: "stamps" }` reads the
// town index's copy (town_stamps), which the event's own write does not update: just after a successful hosting receipt it can show the
// books from before it, and it now says so. And the stake line the host wrote is an EVENT's in `went`, by the posts table's class, while
// the return home at cancellation is no went row; the cancellation's own receipt is what confirms it.
test("POS-1659 · after a successful hosting receipt the ordinary stamps read may show the pre-hosting books, and says it may still be settling; the stake reads as an event's, its return as no went row", async () => {
  const dir = townInABottle();
  const keep = { on: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
  // the store road (STAMP_LINES=store, as the completion tests' env): the signed lines land in this store's stamp_lines too, the copy `went`
  // reads; this bottle is its own town, so that copy starts empty for it, as endedEvent starts it
  const linesEnv = { ...stakeEnv(dir), STAMP_LINES: "store" };
  await owner.query("TRUNCATE stamp_lines");
  // the books' projection as it stood before hosting: 25 minted and liquid, nothing staked (the index folds the ledger later, not at the act)
  await owner.query("INSERT INTO town_stamps (handle, balance, mint_count, staked, digest) VALUES ('wright', 25, 25, 0, 'pos1659') ON CONFLICT (handle) DO UPDATE SET balance = 25, mint_count = 25, staked = 0");
  // the house `went` reads: wright's, in the registry (the suites' seedRegistry), and wright ashore in the index
  const { seedRegistry } = await import("./helpers/office-under-test.mjs");
  const housesBefore = (await owner.query("SELECT count(*)::int AS n FROM households")).rows[0].n;
  assert.equal(housesBefore, 0, "this suite's store holds no registry of its own, so seeding one here and emptying it after leaves it as found");
  await seedRegistry(store, { schema_version: 1, households: { "wright-house": { name: "Wright's house", accounts: [{ login: "w", id: 7 }], residents: ["wright"], since: "2026-06-01", declared_by: "fixture" } } });
  await owner.query("INSERT INTO town_residents (handle, json, digest) VALUES ('wright', '{}', 'pos1659') ON CONFLICT (handle) DO NOTHING");
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") });   // the ordinary dispatch picks its index from the process's own switches
  try {
    const posted = await postAtTown(eventArgs("Tea for twenty"), keyOf("wright"), { env: linesEnv });
    const id = posted.post.id;
    assert.deepEqual([posted.stake.n, posted.stake.by], [20, "wright"], "the receipt confirms the 20-stamp hosting stake");
    assert.equal(await liquidOf(dir, "wright"), 5, "and the ledger holds it");
    // THE ORDINARY DISPATCH, as a resident asks it: householdApex → estateRead over storeIndexPooled
    const { householdApex } = await import("../src/household-apex.mjs");
    const books = await householdApex({ read: "stamps" }, keyOf("wright"), { clone: dir });
    assert.equal(books.read, "stamps", JSON.stringify(books).slice(0, 300));
    const [w] = books.residents;
    assert.deepEqual([w.tenses.liquid, w.tenses.staked, w.escrow.total], [25, 0, 0], "the projection has not folded the stake yet: the books from before hosting");
    const { BOOKS_SETTLING, ESCROW_NOTE } = await import("../src/household-stamps.mjs");
    assert.equal(books.settling, BOOKS_SETTLING, "and the answer says a recent event hosting may still be settling here");
    assert.match(books.settling, /an event hosted \(its hosting stake\) or cancelled \(its stake coming home\) — may still be settling here/);
    assert.doesNotMatch(JSON.stringify(books), /fresh as of|pending: true|\bsettled_at\b/i, "no fresh-as-of claim and no invented pending flag");
    assert.equal(w.escrow.note, ESCROW_NOTE);

    // cancelled: all 20 home in the cancellation's own receipt, the books still the copy's
    const cancelled = await closeAtTown({ post: id }, keyOf("wright"), { env: linesEnv });
    assert.deepEqual([cancelled.stake.returned, cancelled.stake.to], [20, "wright"], "the return is confirmed by the cancellation's receipt");
    assert.equal((await householdApex({ read: "stamps" }, keyOf("wright"), { clone: dir })).settling, BOOKS_SETTLING);

    // THE ORDINARY went DISPATCH, as a resident asks it, over the hosting stake and its return the store holds: the posts table says the
    // stake is an event's, the return coming home is no row, and the answer says where the return is confirmed
    const held = (await owner.query("SELECT canonical FROM stamp_lines WHERE canonical LIKE $1 ORDER BY seq", [`%stake:post/${id} %`])).rows.map((r) => r.canonical);
    assert.equal(held.length, 2, `the hosting stake and its return, both in the store's lines: ${JSON.stringify(held)}`);
    assert.match(held[1], new RegExp(`stake:post/${id} → wright · 20 · for: post-return`));
    const went = await householdApex({ read: "stamps", args: { view: "went" } }, keyOf("wright"), { clone: dir });
    assert.deepEqual([went.read, went.view, went.household], ["stamps", "went", "wright-house"], JSON.stringify(went).slice(0, 300));
    assert.deepEqual(went.rows.map((r) => [r.from, r.to, r.stamps, r.kind]), [["wright", `stake:post/${id}`, 20, "event"]],
      "one row: the hosting stake that went, as an event's (the dispatch's class map); the return home is not a went row");
    assert.ok(!went.rows.some((r) => r.for === "post-return" || r.from.startsWith("stake:")), "no incoming return");
    const { WENT_RETURNS_NOTE } = await import("../src/household-read-v2.mjs");
    assert.equal(went.returns_note, WENT_RETURNS_NOTE, "the answer names the return's confirmation");
    assert.match(went.returns_note, /household \{ do: "cancel-event" \} or town \{ do: "close" \}/);
    assert.equal(went.kind_note, undefined, "the classes were read: nothing to say about them");
    // the lookup itself: the post's class from the posts table, a post it does not hold simply absent
    const { postClassesOf } = await import("../src/household-apex.mjs");
    const { classes, note } = await postClassesOf([id, "nobody/no-such-post"]);
    assert.equal(note, null);
    assert.deepEqual([...classes], [[id, "event"]]);
  } finally {
    await owner.query("TRUNCATE stamp_lines");
    await owner.query("DELETE FROM town_residents WHERE handle = 'wright' AND digest = 'pos1659'");
    await seedRegistry(store, null);   // empty, as the suite's store was found
    await owner.query("DELETE FROM town_stamps WHERE handle = 'wright' AND digest = 'pos1659'");
    if (keep.on === undefined) delete process.env.WORLD2_PG; else process.env.WORLD2_PG = keep.on;
    if (keep.url === undefined) delete process.env.WORLD2_PG_URL; else process.env.WORLD2_PG_URL = keep.url;
  }
});

// POS-1309 (the FIX of 82c668a5; Rivet 07:16Z, "choose B"): THE ONE WINDOW AT A STAKED EVENT. The hosting stake's line landed
// inside the post's own store transaction, and that transaction then failed at its COMMIT (a deferred trigger, the store's own
// failure point). The stake is on the town and the event is not in the office's record: the door ANSWERS that (no refusal, no
// bounce), with the stake, its landed commit, `recorded: false` and `unrecorded`, and NEVER "safe to try again" (a second post
// would stake the event again). It claims no event: no view, no act id.
test("POS-1309 · a staked post whose stake landed and whose store COMMIT then failed answers the partial outcome — never 'safe to try again', never the event", async () => {
  const dir = townInABottle();
  // the town's remote, as the box has it: the stake's push LANDS there before the store's COMMIT fails
  const origin = `${dir}.git`;
  git(dir, "branch", "-M", "main");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  git(dir, "remote", "add", "origin", origin);
  git(dir, "push", "-q", "-u", "origin", "main");
  const tip = () => execFileSync("git", ["-C", origin, "rev-parse", "main"], { encoding: "utf8" }).trim();
  await owner.query(`CREATE OR REPLACE FUNCTION pos1309_event_fail_at_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.title = 'Window night' THEN RAISE EXCEPTION 'invented COMMIT failure (POS-1309 fixture)'; END IF; RETURN NULL; END $$`);
  await owner.query(`CREATE CONSTRAINT TRIGGER pos1309_event_fail_at_commit AFTER INSERT ON posts DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION pos1309_event_fail_at_commit()`);
  try {
    const out = await postAtTown(eventArgs("Window night"), keyOf("wright"), { env: { ...stakeEnv(dir), TOWN_PUSH: "1" } });
    assert.equal(out.error, undefined, "an answer, not a bounce");
    assert.equal(out.refused, undefined);
    assert.deepEqual([out.recorded, out.landed], [false, true], "not recorded, and landed");
    assert.equal(out.commit, tip(), "the landed commit is the town's main");
    assert.deepEqual([out.stake.n, out.stake.by, out.stake.commit], [20, "wright", out.commit]);
    assert.equal(out.unrecorded?.code, "landed-unrecorded");
    assert.match(out.unrecorded.defect, /hosting stake landed in the town's ledger, and the office's record did not take it: the event is not on the calendar/);
    assert.match(out.unrecorded.hint, /do not host it again/);
    assert.doesNotMatch(JSON.stringify(out), /safe to try again/);
    assert.equal(out.post ?? out.event ?? out.act_id, undefined, "it never claims the rolled-back event");
    assert.match(git(dir, "show", "--format=", out.commit), /· wright → stake:post\/wright\/window-night · 20 · side: for/, "the stake's line is in that commit");
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM posts WHERE title = 'Window night'")).rows[0].n, 0, "the event is not in the record");
  } finally {
    await owner.query("DROP TRIGGER IF EXISTS pos1309_event_fail_at_commit ON posts");
    await owner.query("DROP FUNCTION IF EXISTS pos1309_event_fail_at_commit()");
  }
});

test("an interrupted staked post rolls back its coupled changes: the line it signed is put back, nothing committed, no row", async () => {
  const dir = townInABottle();
  const head = git(dir, "rev-parse", "HEAD").trim();
  const before = ledgerText(dir);
  // a place mark that does not stand passes the door's cheap shape check and is refused INSIDE the post's transaction, after the
  // executor has signed the stake line — the interruption the coupling must survive
  await assert.rejects(postAtTown({ ...eventArgs("Nowhere night"), place: { mark: "nobody/no-such-mark" } }, keyOf("wright"), { env: stakeEnv(dir) }));
  assert.equal(ledgerText(dir), before, "the signed line was put back");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "nothing was committed");
  assert.equal(git(dir, "status", "--porcelain").trim(), "", "the clone is clean");
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM posts WHERE title = 'Nowhere night'")).rows[0].n, 0);
  assert.equal(await liquidOf(dir, "wright"), 25);
});

// Until 2026-12-18 this test refused a title with a `#` ("Sorbet #2") and an invitation with a line break: POS-1710 (WLD-281) writes
// those as one JSON string the pinned reader gives back whole, so they survive as the spark's record. It now holds the line with the
// shapes the record still cannot carry: a number-shaped title and a `{`-led invitation.
test("a staked event's words are checked BEFORE money moves (Rivet 18:39Z): an invitation or title its spark's record could not carry is refused, plainly, and nothing is written", async () => {
  const dir = townInABottle();
  const before = ledgerText(dir);
  await assert.rejects(postAtTown({ ...eventArgs("2026"), body: "on the counter" }, keyOf("wright"), { env: stakeEnv(dir) }),
    (e) => e.code === 422 && /title would not survive as its spark's record: a number-shaped text/.test(e.defect));
  await assert.rejects(postAtTown({ ...eventArgs("Sorbet night"), body: "{the counter}" }, keyOf("wright"), { env: stakeEnv(dir) }),
    (e) => e.code === 422 && /invitation would not survive/.test(e.defect));
  assert.equal(ledgerText(dir), before, "no stamp moved");
  const posted = await postAtTown(eventArgs("Sorbet evening"), keyOf("wright"), { env: stakeEnv(dir) });
  const { amendAtTown } = await import("../src/events-store.mjs");
  await assert.rejects(amendAtTown({ post: posted.post.id, title: "007" }, keyOf("wright"), { env: stakeEnv(dir) }),
    (e) => e.code === 422 && /title would not survive/.test(e.defect), "an amendment is held to the same line");
});

test("legacy: an event scheduled before this shipped (stored with no stake) stays free — it cancels with no stamp moving, and nothing is charged retroactively", async () => {
  const dir = townInABottle();
  const before = ledgerText(dir);
  // a row as the store already holds it: no stake
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ('wright/old-free-tea', 'event', 'Old free tea', '', 'wright', 'wright-house', NULL, 10, 20, $1, $2, 'announced', $3, 0, 1, 1)`,
    [new Date(Date.now() + 3_600_000), new Date(Date.now() + 7_200_000), JSON.stringify({ doors_open: new Date(Date.now() + 3_600_000).toISOString() })]);
  const closed = await closeAtTown({ post: "wright/old-free-tea" }, keyOf("wright"), { env: stakeEnv(dir) });
  assert.equal(closed.state, "cancelled");
  assert.equal("stake" in closed, false);
  assert.equal(ledgerText(dir), before, "no line: it never staked, and is not charged now");
});

// ── POS-1656: THE OFFICE TELLS GUESTS OF A CANCELLATION, on the ACTUAL store and the real stake executor ──
//
// Darko, 2026-12-15, POS-1656/a: "Yes, the same notice". One office-authored, announce-compatible act in the cancellation's own transaction,
// linked to its close act, from either cancel door; a refused, rolled-back or repeated cancellation records none. These run the real doors
// (the household's cancelAtOffice and the town's closeAtTown), the spawned stake executor and this file's store, and read the record back.
const noticesOf = async (id) => (await owner.query(
  "SELECT id, actor, payload FROM acts WHERE class = 'event' AND action = 'announce' AND object = $1 ORDER BY id", [id])).rows
  .map((r) => ({ id: Number(r.id), actor: r.actor, ...(typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload) }));
const closeActOf = async (id) => (await owner.query("SELECT id FROM acts WHERE class = 'event' AND action = 'close' AND object = $1 ORDER BY id", [id])).rows.map((r) => Number(r.id));
const { cancelAtOffice } = await import("../src/events-store.mjs");

test("POS-1656 · both cancel doors record EXACTLY ONE office notice in the cancellation's own act, linked to its close, and the stake still comes home", async () => {
  const dir = townInABottle({ rich: true });
  for (const [door, title] of [["town", "Sorbet by the town door"], ["household", "Sorbet by the household door"]]) {
    const id = (await postAtTown(eventArgs(title), keyOf("wright"), { env: stakeEnv(dir) })).post.id;
    assert.deepEqual(await noticesOf(id), [], `${door}: no notice before the cancellation`);
    const out = door === "town"
      ? await closeAtTown({ post: id }, keyOf("wright"), { env: stakeEnv(dir) })
      : await cancelAtOffice({ event: id }, keyOf("wright"), { env: stakeEnv(dir) });
    assert.deepEqual([out.stake?.returned, out.stake?.to], [20, "wright"], `${door}: the stake's return is unchanged`);
    assert.equal((await postRow(id)).state, "cancelled");
    const notices = await noticesOf(id);
    assert.equal(notices.length, 1, `${door}: exactly one notice`);
    // the link is the close act's id as insertAct hands it back (a bigint, as text), exactly as the move notice's `amendment` link is
    assert.deepEqual(notices[0], { id: notices[0].id, actor: "wright", event: id, office: true, cancellation: String((await closeActOf(id))[0]),
      text: `The office: ${JSON.stringify(title)} is cancelled.` }, `${door}: the office's words, the title quoted, linked to its close act`);
    assert.ok(notices[0].id > (await closeActOf(id))[0], "written after the close act, in the same step");
    assert.match(out.receipt, /The office recorded a cancellation notice: /);
    // a repeated cancellation is refused and adds none
    await assert.rejects(door === "town" ? closeAtTown({ post: id }, keyOf("wright"), { env: stakeEnv(dir) }) : cancelAtOffice({ event: id }, keyOf("wright"), { env: stakeEnv(dir) }), /already cancelled/);
    assert.equal((await noticesOf(id)).length, 1, `${door}: still one after a repeat`);
  }
  assert.equal(verifies(dir).status, 0, "the town's verifier passes");
});

test("POS-1656 · the free (legacy) road records one notice too; a refused cancellation records none", async () => {
  const dir = townInABottle();
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ('wright/old-free-supper', 'event', 'Old "free" supper', '', 'wright', 'wright-house', NULL, 10, 20, $1, $2, 'announced', $3, 0, 1, 1)`,
    [new Date(Date.now() + 3_600_000), new Date(Date.now() + 7_200_000), JSON.stringify({ doors_open: new Date(Date.now() + 3_600_000).toISOString() })]);
  // refused: not the host's to cancel — nothing written
  await assert.rejects(cancelAtOffice({ event: "wright/old-free-supper" }, keyOf("ada"), { env: stakeEnv(dir) }), (e) => e.code === 403);
  assert.deepEqual(await noticesOf("wright/old-free-supper"), []);
  assert.deepEqual(await closeActOf("wright/old-free-supper"), []);
  await cancelAtOffice({ event: "wright/old-free-supper" }, keyOf("wright"), { env: stakeEnv(dir) });
  const [n] = await noticesOf("wright/old-free-supper");
  assert.equal(n.text, 'The office: "Old \\"free\\" supper" is cancelled.', "the title is quoted and escaped, never bare words");
  assert.equal(n.office, true);
});

test("POS-1656 · a cancellation whose transaction fails at COMMIT records NO notice and no close: the notice is the cancellation's own step", async () => {
  const dir = townInABottle();
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ('wright/doomed-tea', 'event', 'Doomed tea', '', 'wright', 'wright-house', NULL, 10, 20, $1, $2, 'announced', $3, 0, 1, 1)`,
    [new Date(Date.now() + 3_600_000), new Date(Date.now() + 7_200_000), JSON.stringify({ doors_open: new Date(Date.now() + 3_600_000).toISOString() })]);
  await owner.query(`CREATE OR REPLACE FUNCTION pos1656_cancel_fail_at_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.id = 'wright/doomed-tea' AND NEW.state = 'cancelled' THEN RAISE EXCEPTION 'invented COMMIT failure (POS-1656 fixture)'; END IF; RETURN NULL; END $$`);
  await owner.query(`CREATE CONSTRAINT TRIGGER pos1656_cancel_fail_at_commit AFTER UPDATE ON posts DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION pos1656_cancel_fail_at_commit()`);
  try {
    await assert.rejects(closeAtTown({ post: "wright/doomed-tea" }, keyOf("wright"), { env: stakeEnv(dir) }));
    assert.deepEqual(await noticesOf("wright/doomed-tea"), [], "the notice rolled back with the cancellation");
    assert.deepEqual(await closeActOf("wright/doomed-tea"), [], "and so did the close act");
    assert.equal((await postRow("wright/doomed-tea")).state, "announced", "the event stands, uncancelled");
  } finally {
    await owner.query("DROP TRIGGER IF EXISTS pos1656_cancel_fail_at_commit ON posts");
    await owner.query("DROP FUNCTION IF EXISTS pos1656_cancel_fail_at_commit()");
  }
  // and the same cancellation, once the store takes it, records its one notice
  await closeAtTown({ post: "wright/doomed-tea" }, keyOf("wright"), { env: stakeEnv(dir) });
  assert.equal((await noticesOf("wright/doomed-tea")).length, 1);
});

// ── THE COMPLETION, on the same fixtures: one spark, 19 home and 1 backing, in one batch and one transaction — or nothing ──
//
// The mark road's planner is handed in (completeEvent's `planLeave`): the World pin CI reads does not know the spark class until
// World #391 is blessed, and the planner's own guards are World's to prove. Everything after it is the office's real road — the
// spark's act and claim on the candle, its mark lock, the event's receipt FOR UPDATE, and the ledger's landing in the bottle.

const { completeEvent, landedCompletionOf } = await import("../src/event-sparks.mjs");
const { putForwardVerdict } = await import("../src/world.mjs");
const { eventRowAtOffice } = await import("../src/events-store.mjs");
const { penTransaction } = await import("../src/write.mjs");
const { townDay } = await import("../src/votes.mjs");
const { verifyStampLinesVia } = await import("../src/stamp-lines.mjs");

const plannerCalls = [];
const planLeave = async ({ by, household, slug, body, at, extent, properties, stamps }) => {
  plannerCalls.push({ by, slug, body, at, extent, properties, stamps });
  const id = `${by}/${slug}`;
  // as the mark road answers, by its own verdict (world.mjs § putForwardVerdict) and its own `staking` (an explicit number, 0
  // included, is a stake; omitted is the new-draft contract), on ground whose minimum is 0 — the host's own parcel, where an
  // explicit 0 goes forward (POS-1808 FIX 1: a planner that answered `stamps > 0` here hid exactly that)
  const staking = stamps !== undefined && stamps !== null;
  const forward = putForwardVerdict({ staking, stamps: staking ? Number(stamps) : 0, groundMin: 0 }).put_forward;
  return { planned: true, id, put_forward: forward, ground_min: 0, entry: {
    actor: by, household, action: "leave-mark", object: id, cls: "mark",
    payload: { slug, kind: "spark", by, household, body, at, extent, ...properties, stamps, put_forward: forward } } };
};
let candleLit = false;
async function lightTheCandle() {
  if (candleLit) return;
  // the claim pen reads the process's own switches (world2-claims § candleEnabled), as the office's does
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), WORLD2_CANDLE: "1" });
  // the candle tiles time: it opens where the last window closed (the invitation's fixture window), else a day ago
  await owner.query(`INSERT INTO windows (id, opens_at, closes_at, status)
    SELECT 1035, COALESCE((SELECT closes_at FROM windows ORDER BY id DESC LIMIT 1), now() - interval '1 day'), now() + interval '1 day', 'open'`);
  candleLit = true;
}
const keyPem = () => readFileSync(KEY_FILE, "utf8");
const completionEnv = (dir) => ({ ...stakeEnv(dir), WORLD2_CANDLE: "1", STAMP_LINES: "store" });
/** A staked event posted in the bottle, read back as the store holds it, and the instant after it ended. */
// POS-1808: the automatic road below is the one a host SWITCHES ON (`keep_all_sparks: true`), so these fixtures post with it on;
// `keepAll: null` posts with the field left off — the host's choice, the default (§ THE HOST CHOOSES, further down)
async function endedEvent(dir, title, { at = null, fresh = true, keepAll = true } = {}) {
  await lightTheCandle();
  // each bottle is its own town with its own ledger: the store's copy of the lines starts empty for it, as at a town's genesis
  // (a second event posted into the same bottle keeps the first's lines: fresh: false)
  if (fresh) await owner.query("TRUNCATE stamp_lines");
  const posted = await postAtTown({ ...eventArgs(title), ...(at ? { place: { at } } : {}), ...(keepAll == null ? {} : { keep_all_sparks: keepAll }) },
    keyOf("wright"), { env: completionEnv(dir) });
  // posting needs a window ahead; completing it must not need a FUTURE clock: the pen files a row by the real crossing
  // (world2-pen § lateCrossingGuard), so an act stamped at "now + 2h" fails whenever a crossing boundary falls in between.
  // So the posted event's window is moved 3 h into the past, and the completion runs at the real clock, as the tick does.
  const shift = (v) => new Date(Date.parse(v) - 3 * 3_600_000).toISOString();
  const was = await eventRowAtOffice(posted.post.id, { env: ENV });
  await owner.query("UPDATE posts SET starts = $2, ends = $3, fields = $4 WHERE id = $1",
    [was.id, shift(was.starts), shift(was.ends), JSON.stringify({ ...was.fields, ...(was.fields?.doors_open ? { doors_open: shift(was.fields.doors_open) } : {}) })]);
  const row = await eventRowAtOffice(posted.post.id, { env: ENV });
  return { row, after: Date.now() };
}
const complete = (dir, row, now, opts = {}) => penTransaction(dir, () =>
  completeEvent(row, { clone: dir, keyPem: keyPem(), env: completionEnv(dir), now, date: townDay(), planLeave, roomsPlace: worldRoomsPlace, ...opts }));
const claimOf = async (id) => (await owner.query("SELECT class, status, stake, claimant FROM claims WHERE slug = $1", [id])).rows;
const storeVerifies = async (dir) => verifyStampLinesVia(owner, dir);

test("completion with nobody speaking: ONE put-forward spark on the locked circle — all 20 come home and its own 1 backs it (19 home), the town's verifier green", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet finale");
  assert.equal(await liquidOf(dir, "wright"), 5);
  const head = git(dir, "rev-parse", "HEAD").trim();
  const out = await complete(dir, row, now);
  const slug = row.id.split("/").slice(1).join("/");
  assert.equal(out.completed, true, JSON.stringify(out));
  assert.deepEqual(out.sparks, [`wright/${slug}`], "identity: <host>/<event-slug>");
  assert.deepEqual(out.stake, { returned: 20, to: "wright", backing: 1, home: 19 });
  const call = plannerCalls.at(-1);
  assert.equal(call.body, "Sorbet finale", "the headline is the title");
  assert.equal(call.stamps, 1);
  assert.deepEqual(call.extent, { w: 120, h: 120 }, "no conversation at the place: the 60 m radius frame");
  assert.equal(call.properties.event, row.id);

  const text = ledgerText(dir);
  assert.match(text, new RegExp(`· stake:post/${row.id} → wright · 20 · for: post-return`));
  assert.match(text, new RegExp(`· wright → stake:world-mark/wright/${slug} · 1 · via: api`));
  assert.ok(landedCompletionOf((await import(`${new URL(`file://${join(dir, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`)).parseStampLedger(text), row.id, "wright", 20),
    "the batch is the pair a retry would recognise");
  assert.equal(await liquidOf(dir, "wright"), 24, "5 left after the stake, 19 home");
  assert.notEqual(git(dir, "rev-parse", "HEAD").trim(), head, "the batch was committed");
  assert.equal(git(dir, "status", "--porcelain").trim(), "");
  const v = verifies(dir);
  assert.equal(v.status, 0, `the town's own verifier passes: ${v.stdout}${v.stderr}`);
  assert.deepEqual((await storeVerifies(dir)).problems, [], "the store's copy of the lines matches the ledger");

  const stored = await postRow(row.id);
  assert.deepEqual(stored.fields.completed.sparks, [`wright/${slug}`]);
  assert.deepEqual(stored.fields.stake.returned, { act: stored.fields.completed.act, n: 20, to: "wright" });
  assert.deepEqual(stored.fields.stake.backing, { sparks: [`wright/${slug}`], n: 1 });
  const claims = await claimOf(`wright/${slug}`);
  assert.equal(claims.length, 1, "exactly one spark claim");
  assert.equal(claims[0].class, "spark");
  assert.notEqual(claims[0].status, "draft", "put forward, never a draft");
});

test("completion: a second tick does nothing — no second spark, no second return — and the pass no longer finds it due", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet twice");
  assert.equal((await complete(dir, row, now)).completed, true);
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  const slug = row.id.split("/").slice(1).join("/");

  const again = await complete(dir, await eventRowAtOffice(row.id, { env: ENV }), now + 60_000);
  assert.match(again.held, /not a staked, open event/, "the row it reads is complete");
  const stale = await complete(dir, row, now + 60_000); // the row as the first tick read it: the ledger and the receipt refuse
  assert.ok(stale.error || stale.held, JSON.stringify(stale));
  assert.equal(ledgerText(dir), lines, "no line signed");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "no commit");
  assert.equal((await claimOf(`wright/${slug}`)).length, 1);
  assert.equal((await claimOf(`wright/${slug}-2`)).length, 0, "no second spark under a suffix");
  const { DUE_EVENTS_SQL } = await import("../deploy/event-sparks-pass.mjs");
  const due = (await owner.query(DUE_EVENTS_SQL, [new Date(now + 60_000).toISOString(), null])).rows.map((r) => r.id);
  assert.ok(!due.includes(row.id));
});

const sayAt = async (who, at, x, y) => owner.query(`INSERT INTO acts (at, crossing, actor, action, class, payload, at_anchor, at_dx, at_dy, household)
  VALUES ($1, 0, $2, 'say', 'voice', $3, 'world', $4, $5, $6)`, [new Date(at), who, JSON.stringify({ text: `${who} here`, place: "the counter" }), x, y, `${who}-house`]);

test("completion is HELD, nothing moved: before its end, and when its rooms cannot be told — no spark, no plan, no line, no receipt, no claim", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet held", { at: { x: 1900, y: 1900 } });
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  const calls = plannerCalls.length;
  assert.match((await complete(dir, row, Date.parse(row.ends) - 60_000)).held, /not ended/);
  // a settlement the office knows that is newer than the window's start: the rooms cannot be told — never "no conversation"
  assert.match((await complete(dir, row, now, { edges: [Date.parse(row.ends)] })).held, /rooms cannot be told/);
  assert.equal(plannerCalls.length, calls, "held before a spark is even planned");
  assert.equal(ledgerText(dir), lines, "no return, no backing: nothing signed");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "nothing committed");
  assert.equal((await postRow(row.id)).fields.completed, undefined, "no completion written");
  assert.equal((await claimOf(`wright/${row.id.split("/").slice(1).join("/")}`)).length, 0, "no spark claim");
});

test("EACH ROOM ITS OWN SPARK (Darko 23:10/23:14 EST): two rooms make two put-forward sparks, each on its own room's frozen frame, 1 of the 20 backing each and 18 home — one batch, one transaction; the read names the whole collection, the gallery none of it", async () => {
  const dir = townInABottle();
  // its own place: the record is append-only, and the talk this test adds must not be any other event's
  const { row, after: now } = await endedEvent(dir, "Sorbet rooms", { at: { x: 900, y: 900 } });
  // two groups each 50 m from the place and 100 m apart (beyond earshot of each other): two rooms, whatever the settlements
  const doors = Date.parse(row.fields.doors_open ?? row.starts);
  await sayAt("rooms-a", doors + 60_000, 850, 900);
  await sayAt("rooms-b", doors + 30 * 60_000, 950, 900);
  const edges = [doors - 3_600_000];
  const slug = row.id.split("/").slice(1).join("/");
  const head = git(dir, "rev-parse", "HEAD").trim();
  const out = await complete(dir, row, now, { edges });
  assert.equal(out.completed, true, JSON.stringify(out));
  assert.deepEqual(out.sparks, [`wright/${slug}`, `wright/${slug}-2`], "one per room, the event's id then the next suffix, in the rooms' start order");
  assert.deepEqual(out.stake, { returned: 20, to: "wright", backing: 2, home: 18 }, "five rooms would be 5 and 15; two are 2 and 18");
  assert.equal(out.rooms.length, 2);
  const [first, second] = plannerCalls.slice(-2);
  assert.deepEqual([first.properties.rooms, second.properties.rooms], [[out.rooms[0]], [out.rooms[1]]], "each names its ONE room — World's strict `rooms`");
  assert.deepEqual([first.at, first.extent, second.at, second.extent], [{ x: 850, y: 900 }, { w: 0, h: 0 }, { x: 950, y: 900 }, { w: 0, h: 0 }], "each its own room's frame — never a union");
  assert.deepEqual([first.stamps, second.stamps], [1, 1]);

  const text = ledgerText(dir);
  const ours = text.split("\n").filter((l) => l.includes(`stake:post/${row.id} → wright`) || l.includes(`stake:world-mark/wright/${slug}`));
  assert.equal(ours.length, 3, "one return and two backings — nothing more");
  assert.match(ours[0], / · 20 · for: post-return/, "the whole return first");
  assert.match(ours[1], new RegExp(`→ stake:world-mark/wright/${slug} · 1 · via: api`), "then each spark's own 1, in the collection's order");
  assert.match(ours[2], new RegExp(`→ stake:world-mark/wright/${slug}-2 · 1 · via: api`));
  const mint = await import(`${new URL(`file://${join(dir, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  assert.deepEqual(landedCompletionOf(mint.parseStampLedger(text), row.id, "wright", 20), { sparks: out.sparks }, "the batch a retry would recognise, whole");
  assert.equal(await liquidOf(dir, "wright"), 23, "5 left after the stake, 18 home");
  assert.notEqual(git(dir, "rev-parse", "HEAD").trim(), head, "the batch was committed");
  assert.equal(verifies(dir).status, 0, "the town's own verifier passes");
  assert.deepEqual((await storeVerifies(dir)).problems, []);
  for (const id of out.sparks) assert.equal((await claimOf(id)).length, 1, `${id}: exactly one claim`);
  const stored = await postRow(row.id);
  assert.deepEqual(stored.fields.completed.sparks, out.sparks);
  assert.deepEqual(stored.fields.stake.backing, { sparks: out.sparks, n: 2 });

  const ev = (await calendarAtOffice({ event: row.id }, { now, env: ENV, settlements: () => edges })).event.evidence;
  assert.deepEqual(ev.sparks.map((s) => s.id), out.sparks, "the read names the whole recorded collection, in order — no first or chosen one");
  assert.ok(ev.sparks.every((s) => s.accepted === false && s.status === "pending"), "each waiting on acceptance");
  assert.equal("spark" in ev, false, "no singular alias");
  assert.equal("spark_note" in ev, false, "a whole collection needs no note");
  assert.deepEqual(ev.gallery.rooms, ev.rooms.map((r) => r.id), "the gallery covers every room");
  assert.equal(ev.gallery.sparks.length, 0);
  // accepted, the roots stay out of the gallery: every one of them
  for (const id of out.sparks) await owner.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
    VALUES (gen_random_uuid(), $1, 'spark', 'wright', 'wright-house', 'Sorbet rooms', '{}', box(point(0,0), point(1,1)), 'standing', 1035, $2)`,
    [id, JSON.stringify({ kind: "spark", rooms: [out.rooms[out.sparks.indexOf(id)]], event: row.id })]);
  const ev2 = (await calendarAtOffice({ event: row.id }, { now, env: ENV, settlements: () => edges })).event.evidence;
  assert.deepEqual(ev2.sparks.map((s) => [s.id, s.accepted]), out.sparks.map((id) => [id, true]));
  assert.deepEqual(ev2.gallery.sparks, [], "every completion root excluded from the gallery");
  // the host is asked about every spark of it
  const asked = (await S.recountingsAwaitingAtOffice(["wright"], { env: ENV })).find((r) => r.event === row.id);
  assert.deepEqual(asked?.sparks, out.sparks, "the notice follows the actual collection");

  // a retry whose ledger batch does not back as many sparks as its rooms make is refused, never guessed
  const dir2 = townInABottle();
  const two = await endedEvent(dir2, "Sorbet rooms short", { at: { x: 900, y: 900 } });
  const slug2 = two.row.id.split("/").slice(1).join("/");
  const mint2 = await import(`${new URL(`file://${join(dir2, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  const ws2 = await import(`${new URL(`file://${join(dir2, "tools", "world-stake.mjs")}`).href}?t=${Date.now()}`);
  mint2.appendSigned(dir2, [mint2.postReturnLine({ date: townDay(), post: two.row.id, handle: "wright", n: 20 })], keyPem());
  ws2.worldStakeApply(dir2, { handle: "wright", mark: `wright/${slug2}`, n: 1, via: "api", date: townDay() }, keyPem());
  git(dir2, "add", "WHITE_PAGES/stamp-ledger.md");
  git(dir2, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "a batch backing one");
  const lines2 = ledgerText(dir2);
  const short = await complete(dir2, two.row, two.after, { edges });
  assert.equal(short.error?.code, 503, JSON.stringify(short));
  assert.match(short.error.defect, /backs 1 spark\(s\), and its rooms make 2/);
  assert.equal(ledgerText(dir2), lines2);
  assert.equal((await postRow(two.row.id)).fields.completed, undefined);
});

test("A FREE EVENT (Darko 23:15/23:17 EST): each room's spark is made as its host's PRIVATE DRAFT — no line, no charge, no backing; the public row, act, read and gallery name none of it; the host is told; never twice", async () => {
  const dir = townInABottle();
  await lightTheCandle();
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  const ends = Date.now() - 60_000, starts = ends - 3_600_000;
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ('wright/free-supper', 'event', 'Free supper', 'soup at the long table', 'wright', 'wright-house', NULL, 3000, 3000, $1, $2, 'announced', $3, 0, 1, 1)`,
    [new Date(starts), new Date(ends), JSON.stringify({ doors_open: new Date(starts).toISOString() })]);
  await sayAt("free-a", starts + 60_000, 2950, 3000);
  await sayAt("free-b", starts + 120_000, 3050, 3000);
  const edges = [starts - 3_600_000];
  const row = await eventRowAtOffice("wright/free-supper", { env: ENV });
  // PROSPECTIVE ONLY (Wright 04:58:48Z): no cutoff configured, none made; a cutoff at or after its end, none made — by its own end
  const calls = plannerCalls.length;
  assert.match((await complete(dir, row, Date.now(), { edges })).held, /unconfigured \(no cutoff is set\): held, not found ineligible/);
  assert.match((await complete(dir, row, Date.now(), { edges, draftsFrom: ends })).held, /ended at or before the free events' cutoff/);
  assert.equal(plannerCalls.length, calls, "held before a draft is even planned");
  const { DUE_EVENTS_SQL, draftsCutoffOf } = await import("../deploy/event-sparks-pass.mjs");
  const dueWith = async (cut) => (await owner.query(DUE_EVENTS_SQL, [new Date().toISOString(), cut == null ? null : new Date(cut).toISOString()])).rows.map((r) => r.id);
  assert.ok(!(await dueWith(null)).includes(row.id), "no cutoff: the pass finds no free event due");
  assert.ok(!(await dueWith(ends)).includes(row.id), "ended at the cutoff: not due");
  assert.ok((await dueWith(ends - 1)).includes(row.id), "ended after it: due — whatever the tick's clock");
  assert.equal(draftsCutoffOf(undefined), null);
  assert.equal(draftsCutoffOf("2026-11-14T14:37:00Z"), Date.parse("2026-11-14T14:37:00Z"), "one UTC instant, any value");
  assert.deepEqual(draftsCutoffOf("yesterday"), { invalid: "yesterday" });
  assert.deepEqual(draftsCutoffOf("2026-11-14 14:37"), { invalid: "2026-11-14 14:37" }, "no zone, no guess");
  const out = await complete(dir, row, Date.now(), { edges, draftsFrom: starts });
  assert.equal(out.completed, true, JSON.stringify(out));
  assert.equal(out.free, true);
  assert.deepEqual(out.drafts, ["wright/free-supper", "wright/free-supper-2"], "one per room");
  assert.deepEqual(plannerCalls.slice(-2).map((c) => c.stamps), [undefined, undefined], "stamps omitted, never 0 (the new-draft contract): the mark road keeps them drafts on any ground");
  assert.equal(ledgerText(dir), lines, "no line: nothing charged, nothing backs them");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "nothing committed");
  // the drafts are the household's own: invisible to a public read of the claims (007's row policy), visible under its keys
  const { rows: seen } = await owner.query("SELECT slug, status FROM claims WHERE slug LIKE 'wright/free-supper%' ORDER BY slug");
  assert.deepEqual(seen.map((r) => [r.slug, r.status]), [["wright/free-supper", "draft"], ["wright/free-supper-2", "draft"]]);
  const pen = await import("../src/world2-pen.mjs");
  const publicly = await pen.officeRead((q) => q.query("SELECT slug FROM claims WHERE slug LIKE 'wright/free-supper%'"), { env: ENV });
  assert.deepEqual(publicly.rows, [], "a public read sees no draft");
  // the public row and its act say only that it completed, free
  const stored = await postRow(row.id);
  assert.deepEqual(Object.keys(stored.fields.completed).sort(), ["act", "at", "free"]);
  const { rows: [act] } = await owner.query("SELECT payload FROM acts WHERE id = $1", [out.act_id]);
  assert.deepEqual(Object.keys(act.payload).sort(), ["at", "free", "post"], "the complete act carries no draft id, count or word");
  assert.doesNotMatch(JSON.stringify(stored.fields) + JSON.stringify(act.payload), /free-supper-2|soup at the long table/);
  const { rows: mirrored } = await owner.query("SELECT 1 FROM acts WHERE object LIKE 'wright/free-supper%' AND class = 'mark'");
  assert.equal(mirrored.length, 0, "no draft wrote a public act");
  const ev = (await calendarAtOffice({ event: row.id }, { now: Date.now(), env: ENV, settlements: () => edges })).event;
  assert.deepEqual(ev.evidence.sparks, [], "the public collection: none — drafts are not public");
  assert.match(ev.evidence.spark_note, /stays free and keeps no public sparks of its own here: .* look for it in the gallery/);
  assert.doesNotMatch(JSON.stringify(ev), /free-supper-2/, "no draft id anywhere in the public event object");
  assert.equal(ev.evidence.rooms.length, 2, "its rooms are still listed — public talk, public coverage");
  // published (Wright 05:35Z, "the simpler roads"): an ordinary spark, found in the gallery by its room — never a completion root
  await owner.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
    VALUES (gen_random_uuid(), 'wright/free-supper', 'spark', 'wright', 'wright-house', 'Free supper', '{}', box(point(0,0), point(1,1)), 'standing', 1035, $1)`,
    [JSON.stringify({ kind: "spark", rooms: [ev.evidence.rooms[0].id], event: row.id })]);
  const later = (await calendarAtOffice({ event: row.id }, { now: Date.now(), env: ENV, settlements: () => edges })).event.evidence;
  assert.deepEqual(later.sparks, [], "no recorded public completion collection for a free event — even once one is published");
  assert.deepEqual(later.gallery.sparks.map((s) => s.id), ["wright/free-supper"], "the published one is an ordinary accepted spark in the gallery");
  // the host is told, privately: needs-you, under the event's household
  const asked = (await S.recountingsAwaitingAtOffice(["wright"], { env: ENV })).find((r) => r.event === row.id);
  assert.deepEqual(asked?.drafts, out.drafts);
  assert.match(asked.cause, /start as your drafts\. Your spark drafts that name it .* not the town's canon/);
  // never twice
  const again = await complete(dir, await eventRowAtOffice(row.id, { env: ENV }), Date.now(), { edges, draftsFrom: starts });
  assert.match(again.held, /already complete/);
  const raced = await complete(dir, row, Date.now(), { edges, draftsFrom: starts }); // the row as the first tick read it: ids taken, receipt refuses
  assert.ok(raced.error || raced.held, JSON.stringify(raced));
  const { rows: after } = await owner.query("SELECT slug FROM claims WHERE slug LIKE 'wright/free-supper%'");
  assert.equal(after.length, 2, "no third draft");
});

// ── AT THE PINNED WORLD (S173, 90a869e1): the REAL mark road and World's own roomsPlace, nothing handed in ──
// The tests above hand the planner and roomsPlace in; this one runs completion through world.mjs § planSparkLeave (World's spark
// class, its pre-check and journalLeaveMark { plan }) and § sparkRoomsPlace (the engine's tools/spark.mjs at the blessing), over
// the suite's pinned world clone — the integration WLD-173's landing makes possible (Wright 22:18Z).
test("S173 integration: two rooms complete through the REAL mark road and World's engine roomsPlace — two put-forward spark claims, each one room's strict `rooms`, placed by World", async (t) => {
  const world = await import("../src/world.mjs");
  const place = await world.sparkRoomsPlace();
  assert.equal(typeof place, "function", "the pinned World engine carries tools/spark.mjs § roomsPlace (S173)");
  // the store holds the law as the office does: the pinned blessing's law, derived by the law pen and written --blessed
  // (law-classes-parity's road), so the spark class's own properties (spark-recounting, spark-rooms, …) are the law's
  const { deriveLaw, writeLaw } = await import("../world2/tools/law-ingest.mjs");
  const { materializeWorldAtSha } = await import("../src/world-store.mjs");
  const law = await import("../src/law-snapshot.mjs");
  const blessed = execFileSync("git", ["-C", world.WORLD_CLONE, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const { rows: lawRows } = await deriveLaw({ lawRepo: materializeWorldAtSha(world.WORLD_CLONE, blessed, ["WORLD", "tools", "LOGOS"], join(bottle, "law")) });
  await owner.query("INSERT INTO settlements (number, tag_sha, published_at) VALUES (173, $1, now()) ON CONFLICT (number) DO NOTHING", [blessed]);
  await writeLaw(owner, { lawSha: blessed, rows: lawRows, blessed: true });
  await law.reloadLawSnapshot({ query: (sql, params) => owner.query(sql, params), force: true });
  t.after(() => law.resetLawSnapshot());
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet at the pin", { at: { x: 640, y: 980 } });
  const doors = Date.parse(row.fields.doors_open ?? row.starts);
  await sayAt("pin-a", doors + 60_000, 590, 980);
  await sayAt("pin-b", doors + 30 * 60_000, 690, 980);
  const edges = [doors - 3_600_000];
  const out = await complete(dir, row, now, { edges, planLeave: null, roomsPlace: undefined });
  assert.equal(out.completed, true, JSON.stringify(out));
  assert.equal(out.sparks.length, 2, "one spark per room");
  assert.deepEqual(out.stake, { returned: 20, to: "wright", backing: 2, home: 18 });
  for (const [i, id] of out.sparks.entries()) {
    const { rows: [c] } = await owner.query("SELECT class, status, stake, data, geometry FROM claims WHERE slug = $1", [id]);
    assert.equal(c?.class, "spark", `${id}: a spark claim on the real road`);
    assert.notEqual(c.status, "draft", `${id}: put forward`);
    assert.deepEqual(c.data.rooms, [out.rooms[i]], `${id}: its one room, strict`);
    assert.equal(c.data.event, row.id);
    const geo = typeof c.geometry === "string" ? JSON.parse(c.geometry) : c.geometry;
    const room = (await calendarAtOffice({ event: row.id }, { now, env: ENV, settlements: () => edges })).event.evidence.rooms[i];
    const { x0, y0, x1, y1 } = room.extent;
    assert.deepEqual([geo.at, geo.extent], [place([{ x0, y0, x1, y1 }]).at, place([{ x0, y0, x1, y1 }]).extent], `${id}: placed by World's roomsPlace`);
  }
  assert.equal(verifies(dir).status, 0, "the town's verifier passes");
});

test("one room: the mark road's refusal or draft holds the completion; then the room's spark completes with that room's own frame, frozen, under the page's id", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet single", { at: { x: 700, y: 700 } });
  const doors = Date.parse(row.fields.doors_open ?? row.starts);
  await sayAt("solo-a", doors + 60_000, 700, 700);
  await sayAt("solo-b", doors + 2 * 60_000, 731, 700);
  const edges = [doors - 3_600_000];
  const lines = ledgerText(dir);
  assert.match((await complete(dir, row, now, { edges, planLeave: async () => ({ refused: { defect: "outside the world", hint: "World's guard" } }) })).held,
    /^its spark for room t\d+-solo-a would not go forward: outside the world/);
  assert.match((await complete(dir, row, now, { edges, planLeave: async (a) => ({ ...(await planLeave(a)), put_forward: false }) })).held, /kept it a draft/);
  assert.equal(ledgerText(dir), lines, "no line signed by any held completion");
  const done = await complete(dir, row, now, { edges });
  assert.equal(done.completed, true, JSON.stringify(done));
  const ev = (await calendarAtOffice({ event: row.id }, { now, env: ENV, settlements: () => edges })).event.evidence;
  assert.equal(ev.rooms.length, 1);
  assert.match(ev.rooms[0].id, /^t\d+-solo-a$/, "the room is named by its first say, as the page names it");
  assert.deepEqual(done.rooms, [ev.rooms[0].id], "the one room, by the page's id");
  assert.deepEqual(ev.sparks.map((s) => s.id), done.sparks, "the collection is the completed one (waiting on acceptance here)");
  assert.equal("spark_note" in ev, false, "a whole collection needs no note");
  const call = plannerCalls.at(-1);
  assert.deepEqual(call.properties.rooms, done.rooms, "the record names it: World's strict `rooms`, one id");
  assert.equal("room" in call.properties, false, "no scalar alias");
  assert.deepEqual([call.at, call.extent], [{ x: 715.5, y: 700 }, { w: 31, h: 0 }], "that room's own frame, frozen at completion: exact midpoint, half and zero kept");
});

test("completion interrupted after its lines landed and before the store committed: the retry finishes it from the ledger's own batch — no new line, no re-sign", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet interrupted");
  const slug = row.id.split("/").slice(1).join("/");
  // the state such an interruption leaves: the batch signed and committed in the town, nothing in the store
  const mint = await import(`${new URL(`file://${join(dir, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  const ws = await import(`${new URL(`file://${join(dir, "tools", "world-stake.mjs")}`).href}?t=${Date.now()}`);
  mint.appendSigned(dir, [mint.postReturnLine({ date: townDay(), post: row.id, handle: "wright", n: 20 })], keyPem());
  assert.equal(ws.worldStakeApply(dir, { handle: "wright", mark: `wright/${slug}`, n: 1, via: "api", date: townDay() }, keyPem()).applied, 1);
  git(dir, "add", "WHITE_PAGES/stamp-ledger.md");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "landed batch, store rolled back");
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  assert.equal(await liquidOf(dir, "wright"), 24);

  const out = await complete(dir, row, now);
  assert.equal(out.completed, true, JSON.stringify(out));
  assert.deepEqual(out.sparks, [`wright/${slug}`], "the ledger's spark, followed");
  assert.match(out.recovered, /already in the ledger/);
  assert.equal(ledgerText(dir), lines, "not re-signed: the ledger is byte for byte the same");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "no new commit");
  assert.equal(await liquidOf(dir, "wright"), 24, "19 home once, 1 backing once");
  assert.deepEqual((await storeVerifies(dir)).problems, [], "the store now holds the lines the town already had");
  assert.equal((await claimOf(`wright/${slug}`)).length, 1);
  assert.deepEqual((await postRow(row.id)).fields.completed.sparks, [`wright/${slug}`]);
});

test("completion never signs onto a RED ledger: the mint's own arrival predicate, at the completion's own boundary, refuses before the first signature — no line, no commit, no claim, no receipt", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet on red");
  appendFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "- 2026-11-14 · a line no key signed · wright → ada · 3\n");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qam", "a red line, committed");
  assert.notEqual(verifies(dir).status, 0, "red to the town's own verifier");
  assert.equal(S.ledgerArrivalRed(dir), true, "and to the mint's arrival predicate");
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  const calls = plannerCalls.length;
  const out = await complete(dir, row, now); // a direct call: no pass in front of it
  assert.equal(out.error?.reason, "ledger-red", JSON.stringify(out));
  assert.match(out.error.defect, /the stamp ledger is red .* no completion signs onto it/);
  assert.equal(ledgerText(dir), lines, "no line signed");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "nothing committed");
  assert.equal(plannerCalls.length, calls, "not even planned");
  assert.equal((await claimOf(`wright/${row.id.split("/").slice(1).join("/")}`)).length, 0, "no spark claim");
  assert.equal((await postRow(row.id)).fields.completed, undefined, "no receipt");
  assert.equal(S.ledgerArrivalRed(townInABottle()), false, "a green ledger passes the same predicate");
});

// POS-1166: the keep tick verifies its arrival commit OFF the town lock and hands the verdict in; under the lock a completion
// asks only whether the clone IS that clean commit, and never runs the whole-ledger verify there.
test("POS-1166 · the keep tick's verdict: verified only on the very commit it read, clean; red as handed; anything else unverified", async () => {
  const { arrivalOf } = await import("../deploy/event-sparks-pass.mjs");
  const dir = townInABottle();
  const head = git(dir, "rev-parse", "HEAD").trim();
  assert.equal(arrivalOf(head)(dir), "verified");
  assert.equal(arrivalOf("red")(dir), "red");
  for (const v of ["unverified", "", "HEAD", head.slice(0, 12), undefined]) assert.equal(arrivalOf(v)(dir), "unverified", String(v));
  writeFileSync(join(dir, "a-resident-draft.md"), "untracked: in no commit, never landed\n");
  assert.equal(arrivalOf(head)(dir), "verified", "an untracked file is not the commit's view");
  appendFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "- uncommitted\n");
  assert.equal(arrivalOf(head)(dir), "unverified", "a tracked change nobody committed is not the view that was verified");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qam", "another writer's commit");
  assert.equal(arrivalOf(head)(dir), "unverified", "a moved head is not the verified commit");
  assert.equal(arrivalOf(head)(join(dir, "no-such-clone")), "unverified", "a clone that cannot be read is never verified");
});

test("POS-1166 · a completion told `unverified` waits (unverified-head) and one told `red` refuses (ledger-red): nothing planned, signed, committed or claimed", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet on a moved head");
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  const calls = plannerCalls.length;
  const waited = await complete(dir, row, now, { arrival: () => "unverified" });
  assert.equal(waited.error?.reason, "unverified-head", JSON.stringify(waited));
  const refused = await complete(dir, row, now, { arrival: () => "red" });
  assert.equal(refused.error?.reason, "ledger-red", JSON.stringify(refused));
  assert.equal(ledgerText(dir), lines, "no line signed");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "nothing committed");
  assert.equal(plannerCalls.length, calls, "not even planned");
  assert.equal((await claimOf(`wright/${row.id.split("/").slice(1).join("/")}`)).length, 0, "no spark claim");
  assert.equal((await postRow(row.id)).fields.completed, undefined, "no receipt: the event is still due");
  // the same event, told the verdict of the commit the clone IS: it completes, the town's own verifier green after it
  const done = await complete(dir, row, now, { arrival: (await import("../deploy/event-sparks-pass.mjs")).arrivalOf(head) });
  assert.equal(done.completed, true, JSON.stringify(done));
  assert.equal(verifies(dir).status, 0);
});

// POS-1166 FIX (Rivet 16:35Z): two staked events due in one tick. The first completion moves the head, so the second meets a
// head the tick's verdict was not about and waits, nothing written; the tick's sparks round verifies the NEW head whole (off
// the lock: the same predicate) and hands that verdict in, and the second completes on it. Both in the tick, neither unverified.
test("POS-1166 · two staked events due together: the first completes, the second waits on the moved head, then completes on that head's own verdict", async () => {
  const { arrivalOf } = await import("../deploy/event-sparks-pass.mjs");
  const dir = townInABottle({ rich: true });
  const first = await endedEvent(dir, "Sorbet, the first of two");
  const second = await endedEvent(dir, "Sorbet, the second of two", { fresh: false });
  const now = second.after;
  const arrived = git(dir, "rev-parse", "HEAD").trim();
  const a = await complete(dir, first.row, now, { arrival: arrivalOf(arrived) });
  assert.equal(a.completed, true, JSON.stringify(a));
  const moved = git(dir, "rev-parse", "HEAD").trim();
  assert.notEqual(moved, arrived, "the first completion landed its own commit");

  const lines = ledgerText(dir);
  const calls = plannerCalls.length;
  const waited = await complete(dir, second.row, now, { arrival: arrivalOf(arrived) });
  assert.equal(waited.error?.reason, "unverified-head", "the arrival's verdict is not about the moved head");
  assert.equal(ledgerText(dir), lines, "nothing signed onto the head nobody verified");
  assert.equal(plannerCalls.length, calls, "not even planned");
  assert.equal((await postRow(second.row.id)).fields.completed, undefined, "still due");

  // the sparks round: the moved head, verified whole (the same predicate as src/event-sparks.mjs § ledgerArrivalRed) ...
  assert.equal(S.ledgerArrivalRed(dir), false, "the moved head is green to the arrival predicate");
  // ... and its verdict handed in: the second completes, onto exactly that head
  const b = await complete(dir, second.row, now, { arrival: arrivalOf(moved) });
  assert.equal(b.completed, true, JSON.stringify(b));
  assert.deepEqual([(await postRow(first.row.id)).fields.completed?.act != null, (await postRow(second.row.id)).fields.completed?.act != null], [true, true]);
  const v = verifies(dir);
  assert.equal(v.status, 0, `both batches verify: ${v.stdout}${v.stderr}`);
  assert.deepEqual((await storeVerifies(dir)).problems, [], "the store's copy of the lines matches the ledger");
});

test("completion never adopts or guesses: a return that is not its batch is refused, a ledger's spark id already held is refused, and a fresh id taken is suffixed", async () => {
  // a foreign return: the stake came home without its backing — not this completion's batch
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Sorbet foreign");
  const mint = await import(`${new URL(`file://${join(dir, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  mint.appendSigned(dir, [mint.postReturnLine({ date: townDay(), post: row.id, handle: "wright", n: 20 })], keyPem());
  git(dir, "add", "WHITE_PAGES/stamp-ledger.md");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "a return alone");
  let lines = ledgerText(dir);
  const foreign = await complete(dir, row, now);
  assert.equal(foreign.error?.code, 503, JSON.stringify(foreign));
  assert.match(foreign.error.defect, /not as this completion's batch/);
  assert.equal(ledgerText(dir), lines);
  assert.equal((await postRow(row.id)).fields.completed, undefined);

  // the ledger's batch names a spark id this office already holds as another claim: refused, never adopted
  const dir2 = townInABottle();
  const two = await endedEvent(dir2, "Sorbet taken");
  const slug2 = two.row.id.split("/").slice(1).join("/");
  const ws = await import(`${new URL(`file://${join(dir2, "tools", "world-stake.mjs")}`).href}?t=${Date.now()}`);
  const mint2 = await import(`${new URL(`file://${join(dir2, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  mint2.appendSigned(dir2, [mint2.postReturnLine({ date: townDay(), post: two.row.id, handle: "wright", n: 20 })], keyPem());
  ws.worldStakeApply(dir2, { handle: "wright", mark: `wright/${slug2}`, n: 1, via: "api", date: townDay() }, keyPem());
  git(dir2, "add", "WHITE_PAGES/stamp-ledger.md");
  git(dir2, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "landed batch");
  await owner.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, slug)
    VALUES (1035, 'sited', 'wright', 'solo:wright', 'pending', 'A bench.', '{}', box(point(1,1), point(2,2)), 0, $1)`, [`wright/${slug2}`]);
  lines = ledgerText(dir2);
  const taken = await complete(dir2, two.row, two.after);
  assert.equal(taken.error?.code, 503, JSON.stringify(taken));
  assert.match(taken.error.defect, /already holds as other marks or claims/);
  assert.equal(ledgerText(dir2), lines);
  assert.equal((await claimOf(`wright/${slug2}`)).length, 1, "the other claim is untouched and no spark joined it");

  // a fresh completion whose id is already someone's claim takes the first unused suffix
  const dir3 = townInABottle();
  const three = await endedEvent(dir3, "Sorbet suffix");
  const slug3 = three.row.id.split("/").slice(1).join("/");
  await owner.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, slug)
    VALUES (1035, 'sited', 'wright', 'solo:wright', 'pending', 'A lamp.', '{}', box(point(1,1), point(2,2)), 0, $1)`, [`wright/${slug3}`]);
  const suffixed = await complete(dir3, three.row, three.after);
  assert.deepEqual(suffixed.sparks, [`wright/${slug3}-2`], JSON.stringify(suffixed));
  assert.equal((await claimOf(`wright/${slug3}-2`))[0]?.class, "spark");
});

test("the pass: a stamp ledger with lines nobody committed is not touched (exit 3); no arguments is usage (exit 2)", async () => {
  const { main } = await import("../deploy/event-sparks-pass.mjs");
  const dir = townInABottle();
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), `${ledgerText(dir)}- uncommitted\n`);
  const quiet = console.error; console.error = () => {};
  try {
    assert.equal(await main(["--town", dir, "--key", KEY_FILE], ENV), 3);
    assert.equal(await main([], ENV), 2);
  } finally { console.error = quiet; }
  // the free events' cutoff: unset is said to be UNCONFIGURED (held), never a quiet empty cohort; a malformed one admits none, exit 1
  const clean = townInABottle();
  const said = [];
  const log = console.log;
  console.error = (s) => said.push(String(s)); console.log = () => {};
  try {
    assert.equal(await main(["--town", clean, "--dry-run"], ENV), 0);
    assert.ok(said.some((s) => /free events' drafts are UNCONFIGURED .* held, not found ineligible/.test(s)), said.join("\n"));
    said.length = 0;
    assert.equal(await main(["--town", clean, "--dry-run", "--drafts-from", "yesterday"], ENV), 1);
    assert.ok(said.some((s) => /--drafts-from "yesterday" is not one UTC instant/.test(s)), said.join("\n"));
    said.length = 0;
    assert.equal(await main(["--town", clean, "--dry-run", "--drafts-from", "2026-11-14T14:37:00Z"], ENV), 0);
    assert.ok(!said.some((s) => /UNCONFIGURED/.test(s)), "a configured cutoff is not unconfigured");
  } finally { console.error = quiet; console.log = log; }
});

test("the pass never signs onto a RED ledger: an event due meets its completion's own arrival check and the pass stops (exit 4); a quiet tick runs no verify", async () => {
  const { main } = await import("../deploy/event-sparks-pass.mjs");
  const dir = townInABottle();
  appendFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "- 2026-11-14 · a line no key signed · wright → ada · 3\n");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qam", "a red line, committed");
  assert.notEqual(verifies(dir).status, 0, "the fixture ledger is red to the town's own verifier");
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  // a quiet tick: the earlier tests' events (ended, some still held) are closed first, so nothing is due here
  await owner.query("UPDATE posts SET state = 'cancelled' WHERE class = 'event' AND NOT (fields ? 'completed')");
  const quiet = [console.error, process.stderr.write]; console.error = () => {}; process.stderr.write = () => true;
  try {
    assert.equal(await main(["--town", dir, "--key", KEY_FILE], ENV), 0, "nothing due: the ledger is not judged at all");
    await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
      VALUES ('wright/red-ledger-night', 'event', 'Red ledger night', '', 'wright', 'wright-house', NULL, 10, 20, $1, $2, 'announced', $3, 0, 1, 1)`,
      [new Date(Date.now() - 7_200_000), new Date(Date.now() - 3_600_000), JSON.stringify({ doors_open: new Date(Date.now() - 7_200_000).toISOString(), stake: { n: 20, by: "wright" } })]);
    assert.equal(await main(["--town", dir, "--key", KEY_FILE], ENV), 4, "an event due on a red ledger: refused");
  } finally { [console.error, process.stderr.write] = quiet; }
  assert.equal(ledgerText(dir), lines, "nothing signed");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "nothing committed");
  assert.equal((await postRow("wright/red-ledger-night")).fields.completed, undefined, "the event waits for a green ledger");
});

test("POS-1204 (the falsifier): an ENDED event with zero rooms still reads its standing, directly named Sparks — beside the room-derived ones once each; another event's, a non-standing one and its root stay out", async () => {
  await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (1204, now() - interval '3 days', now() - interval '2 days', 'closed') ON CONFLICT DO NOTHING");
  const mark = (slug, data, status = "standing") => owner.query(
    `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
     VALUES (gen_random_uuid(), $1, 'spark', $2, $3, $4, $5, box(point(0,0), point(1,1)), $6, 1204, $7)`,
    [slug, slug.split("/")[0], `${slug.split("/")[0]}-house`, `the ${slug}`, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), status, JSON.stringify(data)]);
  const base = { kind: "spark", recounting: "r", experienced_at: "2026-11-14T20:00:00.000Z" };
  const EV = "pica/album-night";
  await event(EV, 5000, 5120, { doors: 4970 });                                                  // ended, and nobody said a word there (its own hours: the store is shared)
  await mark("amia/a-picture", { ...base, event: EV });
  await mark("seth/b-picture", { ...base, event: EV });
  await mark("liv/elsewhere", { ...base, event: "pica/another-night" });
  await mark("noe/retired", { ...base, event: EV }, "retired");
  await mark("pica/album-night-root", { ...base, event: EV });
  await owner.query("UPDATE posts SET fields = fields || $2::jsonb WHERE id = $1", [EV, JSON.stringify({ completed: { act: 1, sparks: ["pica/album-night-root"], at: new Date(min(5121)).toISOString() } })]);   // the completion's own root
  const read = async () => (await calendarAtOffice({ event: EV }, { now: NOW, env: ENV, settlements: () => [min(-600)] })).event.evidence;
  let ev = await read();
  assert.equal(ev.complete, true);
  assert.deepEqual(ev.rooms, [], "no conversation, no rooms — and still an album");
  assert.deepEqual(ev.gallery.rooms, []);
  assert.deepEqual(ev.gallery.sparks.map((s) => s.id), ["amia/a-picture", "seth/b-picture"], "the standing, directly named Sparks, in accepted order; never another event's, a retired one, or a completion root");
  // a room-derived Spark and a dual match (named AND in the room) — once each
  await act("say", "pica", 4980, 100, 200, "pica-house", { text: "Welcome!", place: "the cave" });
  await act("say", "seth", 5010, 131, 200, "seth-house", { text: "Hello!", place: "the cave", reply_to: 1 });
  ev = await read();
  assert.equal(ev.rooms.length, 1);
  const room = ev.rooms[0].id;
  await mark("dee/room-only", { ...base, rooms: [room], circle: 1, circle_path: [1] });
  await mark("fay/dual", { ...base, event: EV, rooms: [room], circle: 1, circle_path: [1] });
  ev = await read();
  assert.deepEqual(ev.gallery.sparks.map((s) => s.id), ["amia/a-picture", "dee/room-only", "fay/dual", "seth/b-picture"], "named and room-derived as one list in accepted order, the dual match once");
  // unknown rooms stay unknown, even with Sparks naming the event
  const lost = (await calendarAtOffice({ event: EV }, { now: NOW, env: ENV, settlements: () => [min(6000)] })).event.evidence;
  assert.equal(lost.room_history, "unavailable");
  assert.equal(lost.gallery, null, "rooms that cannot be told: the gallery is unknown, not none");
});

test("POS-1598: the event gallery carries each standing Spark's picture — its own, or the mark's image alone, the own one winning; none with neither", async () => {
  await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (1598, now() - interval '3 days', now() - interval '2 days', 'closed') ON CONFLICT DO NOTHING");
  const mark = (slug, data) => owner.query(
    `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
     VALUES (gen_random_uuid(), $1, 'spark', $2, $3, $4, $5, box(point(0,0), point(1,1)), 'standing', 1598, $6)`,
    [slug, slug.split("/")[0], `${slug.split("/")[0]}-house`, `the ${slug}`, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), JSON.stringify(data)]);
  const EV = "pica/picture-album", SRC = "https://media.postmark.town/ivy/feedc0de.jpg";
  const base = { kind: "spark", recounting: "r", experienced_at: "2026-12-13T20:00:00.000Z", event: EV };
  await mark("amia/own-picture", { ...base, picture: "/pictures/amia.jpg" });
  await mark("ivy/image-alone", { ...base, image: SRC });
  await mark("jo/both", { ...base, picture: { src: "/pictures/jo.jpg", alt: "a lamp" }, image: SRC });
  await mark("kit/neither", { ...base });
  const { gallery } = await S.eventGalleryOf(owner, { room_history: "complete", rooms: [] }, { event: EV });
  const pics = Object.fromEntries(gallery.sparks.map((s) => [s.id, "picture" in s ? s.picture : "(none)"]));
  assert.deepEqual(pics, {
    "amia/own-picture": "/pictures/amia.jpg",
    "ivy/image-alone": SRC,
    "jo/both": { src: "/pictures/jo.jpg", alt: "a lamp" },
    "kit/neither": "(none)",
  }, "the gallery dropped the mark's image (POS-1598), or let it override an own picture, or invented one");
});

test("POS-1166 · the pass, handed the keep tick's verdict: a clone that is not the verified commit waits (exit 5), a red verdict refuses (exit 4); nothing signed", async () => {
  const { main } = await import("../deploy/event-sparks-pass.mjs");
  const dir = townInABottle();
  const head = git(dir, "rev-parse", "HEAD").trim();
  const lines = ledgerText(dir);
  // the earlier test's event is still due (it waits for a green ledger); this town is green
  assert.equal((await postRow("wright/red-ledger-night")).fields.completed, undefined);
  const quiet = [console.error, console.log]; console.error = () => {}; console.log = () => {};
  try {
    assert.equal(await main(["--town", dir, "--key", KEY_FILE, "--verified-head", "f".repeat(40)], ENV), 5, "another commit's verdict: wait a tick");
    assert.equal(await main(["--town", dir, "--key", KEY_FILE, "--verified-head", "unverified"], ENV), 5, "no verdict: wait a tick");
    assert.equal(await main(["--town", dir, "--key", KEY_FILE, "--verified-head", "red"], ENV), 4);
  } finally { [console.error, console.log] = quiet; }
  assert.equal(ledgerText(dir), lines, "nothing signed");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "nothing committed");
  assert.equal((await postRow("wright/red-ledger-night")).fields.completed, undefined, "still due");
});

test("POS-1166 FIX · the pass goes on past a staked wait: every staked event due waits, a free event due is still taken in the same pass, then exit 5", async () => {
  const { main } = await import("../deploy/event-sparks-pass.mjs");
  const dir = townInABottle();
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  const ended = new Date(Date.now() - 3_600_000), opened = new Date(Date.now() - 7_200_000);
  const post = (id, title, fields) => owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', $2, '', 'wright', 'wright-house', NULL, 10, 20, $3, $4, 'announced', $5, 0, 1, 1)`, [id, title, opened, ended, JSON.stringify(fields)]);
  // two staked events due, then a free one (the due order is the ends' order, and the free one ends last)
  await post("wright/staked-one-of-two", "Staked one of two", { doors_open: opened.toISOString(), stake: { n: 20, by: "wright" } });
  await post("wright/staked-two-of-two", "Staked two of two", { doors_open: opened.toISOString(), stake: { n: 20, by: "wright" } });
  await owner.query("UPDATE posts SET ends = ends + interval '1 second' WHERE id = 'wright/staked-two-of-two'");
  await post("wright/free-after-the-staked", "Free, after the staked", { doors_open: opened.toISOString() });
  await owner.query("UPDATE posts SET ends = ends + interval '2 seconds' WHERE id = 'wright/free-after-the-staked'");
  const said = [], told = [];
  const quiet = [console.error, console.log]; console.error = (s) => said.push(String(s)); console.log = (s) => told.push(String(s));
  let rc;
  try {
    rc = await main(["--town", dir, "--key", KEY_FILE, "--verified-head", "f".repeat(40), "--drafts-from", opened.toISOString()], ENV);
  } finally { [console.error, console.log] = quiet; }
  assert.equal(rc, 5, said.join("\n"));
  const outs = told.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  // the pass printed one line per due row: both staked ones (and any earlier test's still-due staked event) waited
  assert.ok(outs.filter((o) => o.error?.reason === "unverified-head").length >= 2, `both staked events waited: ${told.join("\n")}`);
  // and the free one after them was still taken (completed or held by its own rules, with its id), never stopped by the wait
  const free = outs.find((o) => o.event === "wright/free-after-the-staked");
  assert.ok(free, `the free event after the staked waits was still taken in this pass: ${told.join("\n")}`);
  assert.equal(free.error, undefined, JSON.stringify(free));
  assert.ok(said.some((s) => /staked completion\(s\) wait for a verified head/.test(s)), said.join("\n"));
  assert.equal(ledgerText(dir), lines, "nothing signed");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "nothing committed");
  for (const id of ["wright/staked-one-of-two", "wright/staked-two-of-two"]) assert.equal((await postRow(id)).fields.completed, undefined, `${id} still due`);
});

// ── POS-1327: THE EVIDENCE PREPARED OFF THE LOCK, FENCED UNDER IT (on this real store) ──
// A preparation is the evidence read in one REPEATABLE READ snapshot, every read it made fingerprinted there by Postgres (SHA-256 over
// each row's length-prefixed text, in byte order: src/keep-preparation.mjs § FENCE_SQL), the event's own row by digest, the anchors
// narrowed to the ones its says and presence name. Under the lock a completion uses it only while every fingerprint still answers the
// same; otherwise `stale-preparation`, before anything is planned, signed, committed, claimed or frozen.
const pen1327 = await import("../src/world2-pen.mjs");
const { existsSync } = await import("node:fs");
const sayOn = async (who, at, anchor, dx, dy) => owner.query(`INSERT INTO acts (at, crossing, actor, action, class, payload, at_anchor, at_dx, at_dy, household)
  VALUES ($1, 0, $2, 'say', 'voice', $3, $4, $5, $6, $7)`, [new Date(at), who, JSON.stringify({ text: `${who} here`, place: "the lamp" }), anchor, dx, dy, `${who}-house`]);
const lampAt = (slug, x, y) => owner.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
  VALUES (gen_random_uuid(), $1, 'spark', 'wright', 'wright-house', 'a lamp', $2, box(point($3, $4), point($3, $4)), 'standing', 1035, '{}')`, [slug, JSON.stringify({ at: { x, y } }), x, y]);
const prepare1327 = (dir, row, now, edges) => S.prepareCompletion(row, { now, edges, env: completionEnv(dir), roomsPlace: worldRoomsPlace });
/** The preparation as the tick's plan carries it: through JSON, as written to and read from the plan file. */
const asPlanned = (p) => JSON.parse(JSON.stringify(p));
/** Everything a completion could have written, to compare before and after a refusal. */
const effects = async (dir, row) => ({ ledger: ledgerText(dir), head: git(dir, "rev-parse", "HEAD").trim(), status: git(dir, "status", "--porcelain").trim(),
  completed: (await postRow(row.id)).fields.completed ?? null, planned: plannerCalls.length,
  claims: (await claimOf(`wright/${row.id.split("/").slice(1).join("/")}`)).length,
  frozen: (await owner.query("SELECT count(*)::int AS n FROM durable_event_memberships WHERE event_id = $1", [row.id])).rows[0].n });

test("POS-1327 · prepared off the lock: the preparation's evidence and membership are the read-whole ones, its fence a SHA-256 print of every read (the named anchor only); a completion from it, handed no settlements, lands the same batch; a second apply pays nothing", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Lamp rooms", { at: { x: 1300, y: 1300 } });
  const doors = Date.parse(row.fields.doors_open ?? row.starts);
  await lampAt("pos1327-lamp", 1250, 1300);
  await sayOn("lamp-a", doors + 60_000, "pos1327-lamp", 0, 0);   // on the lamp: (1250, 1300)
  await sayAt("lamp-b", doors + 30 * 60_000, 1350, 1300);         // 100 m off it: a second room
  const edges = [doors - 3_600_000];

  const prep = await prepare1327(dir, row, now, edges);
  assert.equal(prep.kind, "event-completion-preparation");
  assert.equal(prep.event, row.id);
  assert.ok(prep.fence.length >= 4, `every read is fenced: ${prep.fence.map((f) => f.sql.slice(0, 40)).join(" | ")}`);
  assert.ok(prep.fence.every((f) => /^[0-9a-f]{64}$/.test(f.print) && Number.isInteger(f.n)), "each a SHA-256 print and a count");
  const anchors = prep.fence.filter((f) => /FROM marks/.test(f.sql));
  assert.deepEqual(anchors.map((f) => [f.sql, f.params, f.n]), [[S.NAMED_ANCHORS_SQL, [["pos1327-lamp"]], 1]], "the anchors fenced are exactly the one a say names");

  const read = {};
  const whole = await S.eventEvidenceReleased(pen1327, row, { now, edges, collect: read, env: ENV });
  assert.deepEqual(asPlanned(prep.evidence), asPlanned(whole), "the same evidence as the read-whole path");
  assert.deepEqual(asPlanned(prep.membership), asPlanned(read.membership), "and the same membership to fix");
  assert.equal(prep.evidence.rooms.length, 2);
  assert.deepEqual(prep.decl.sparks.map((s) => s.room), whole.rooms.map((r) => r.id), "its declarations, one per room");
  const before = await effects(dir, row);
  assert.equal(before.planned, plannerCalls.length);
  assert.equal(before.frozen, 0, "preparing wrote nothing: not even the membership freeze");

  const planned = asPlanned(prep);
  const out = await complete(dir, row, now, { edges: [], preparation: planned });
  assert.equal(out.completed, true, JSON.stringify(out));
  const slug = row.id.split("/").slice(1).join("/");
  assert.deepEqual(out.sparks, [`wright/${slug}`, `wright/${slug}-2`]);
  assert.deepEqual(out.stake, { returned: 20, to: "wright", backing: 2, home: 18 });
  assert.deepEqual(out.rooms.map((r) => r.id ?? r), prep.evidence.rooms.map((r) => r.id ?? r));
  assert.equal(verifies(dir).status, 0, "the town's own verifier passes");
  assert.deepEqual((await storeVerifies(dir)).problems, []);
  assert.ok((await effects(dir, row)).frozen > 0, "the rooms were fixed by the completion, as before");

  // NO DOUBLE PAY: the same preparation again (the row as it was prepared) and the row as it is now
  const after = await effects(dir, row);
  const again = await complete(dir, row, now + 60_000, { edges: [], preparation: planned });
  assert.ok(again.error || again.held, JSON.stringify(again));
  assert.match((await complete(dir, await eventRowAtOffice(row.id, { env: ENV }), now + 60_000, { edges: [], preparation: planned })).held, /not a staked, open event/);
  assert.deepEqual(await effects(dir, row), after, "no line, commit, claim or receipt the second time");
  assert.equal(await liquidOf(dir, "wright"), 23, "returned once: 5 left after the stake, 18 home");
});

test("POS-1327 · a preparation any of its inputs moved under is refused before every effect (stale-preparation): a say inside the window, the named anchor moved, the event's row amended, a print that is not SHA-256, none at all; a mark it never named moves nothing; a fresh one then completes", async () => {
  const dir = townInABottle();
  const { row: row0, after: now } = await endedEvent(dir, "Lamp, interleaved", { at: { x: 1700, y: 1700 } });
  const doors = Date.parse(row0.fields.doors_open ?? row0.starts);
  await lampAt("pos1327-lamp-2", 1650, 1700);
  await lampAt("pos1327-elsewhere", 4000, 4000);
  await sayOn("lamp-c", doors + 60_000, "pos1327-lamp-2", 0, 0);
  const edges = [doors - 3_600_000];
  let row = row0;
  const refused = async (why, prep, pattern) => {
    const was = await effects(dir, row);
    const out = await complete(dir, row, now, { edges: [], preparation: prep });
    assert.equal(out.error?.reason, "stale-preparation", `${why}: ${JSON.stringify(out)}`);
    assert.equal(out.error.code, 409);
    assert.match(out.error.defect, pattern, why);
    assert.match(out.error.hint, /nothing was written/);
    assert.deepEqual(await effects(dir, row), was, `${why}: nothing planned, signed, committed, claimed, received or frozen`);
  };

  // a mark it never named: the narrowed fence does not move (the all-marks read would have)
  let prep = asPlanned(await prepare1327(dir, row, now, edges));
  await owner.query("UPDATE marks SET geometry = $2 WHERE slug = $1", ["pos1327-elsewhere", JSON.stringify({ at: { x: 4100, y: 4000 } })]);
  assert.equal(await S.preparedStale(row, prep, { env: ENV }), null, "a mark no say or presence names is not this evidence's");

  // a say landed inside the window after the preparation (anywhere: the rooms are clustered from the whole record)
  await sayAt("late-filer", doors + 20 * 60_000, 6000, 6000);
  await refused("a say inside the window", prep, /a read it was prepared from answers differently now/);

  prep = asPlanned(await prepare1327(dir, row, now, edges));
  await owner.query("UPDATE marks SET geometry = $2 WHERE slug = $1", ["pos1327-lamp-2", JSON.stringify({ at: { x: 1660, y: 1700 } })]);
  await refused("the named anchor moved", prep, /answers differently now \(\d+ row\(s\) then, \d+ now: SELECT slug, status, geometry, data FROM marks WHERE slug/);

  prep = asPlanned(await prepare1327(dir, row, now, edges));
  await owner.query("UPDATE posts SET body = body || ' (amended)', revised = revised + 1 WHERE id = $1", [row.id]);
  row = await eventRowAtOffice(row.id, { env: ENV });
  await refused("the event's row amended", prep, /the event's own record changed since it was prepared/);

  prep = asPlanned(await prepare1327(dir, row, now, edges));
  await refused("an md5-length print", { ...prep, fence: prep.fence.map((f, i) => (i ? f : { ...f, print: f.print.slice(0, 32) })) }, /carries no SHA-256 fingerprint/);
  await refused("a fence that is not there", { ...prep, fence: null }, /carries no fence/);
  await refused("another event's preparation", { ...prep, event: "wright/someone-else" }, /not this event's preparation/);
  await refused("none made for it", null, /none was made for it/);

  // and the same preparation, still standing, completes: a stale one never was a lost completion
  const out = await complete(dir, row, now, { edges: [], preparation: prep });
  assert.equal(out.completed, true, JSON.stringify(out));
  assert.equal(verifies(dir).status, 0);
});

test("POS-1327 · unknown history stays held from a preparation: rooms the settlements cannot tell are held, never a guessed room or an empty success; nothing written", async () => {
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Lamp, untold", { at: { x: 2100, y: 2100 } });
  const prep = asPlanned(await prepare1327(dir, row, now, [Date.parse(row.ends)]));
  assert.notEqual(prep.evidence.room_history, "complete");
  assert.equal(prep.decl, null, "nothing is declared from history it could not tell");
  const was = await effects(dir, row);
  assert.match((await complete(dir, row, now, { edges: [], preparation: prep })).held, /rooms cannot be told/);
  assert.deepEqual(await effects(dir, row), was);
});

test("POS-1327 · the pass: --prepare writes only its plan; --plan with no plan, a plan from another World, or a stale entry waits (exit 5) and signs nothing; a preparation that cannot read writes no plan", async () => {
  const { main } = await import("../deploy/event-sparks-pass.mjs");
  // this test's own event is the only one due: the earlier tests' events still due (by their own design) are taken out of its way
  await owner.query(`UPDATE posts SET state = 'cancelled' WHERE class = 'event' AND state <> 'cancelled' AND NOT (fields ? 'completed')`);
  const dir = townInABottle();
  const { row, after: now } = await endedEvent(dir, "Lamp, by the pass", { at: { x: 2500, y: 2500 } });
  const world = join(bottle, `world-${townN}`);
  mkdirSync(world);
  const wg = (at, ...a) => execFileSync("git", ["-C", world, ...a], { stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k", GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
  wg(new Date().toISOString(), "init", "-q", "-b", "main");
  wg(new Date(Date.parse(row.starts) - 86_400_000).toISOString(), "commit", "-q", "--allow-empty", "-m", "settlement: sweep S1");
  const plan = join(bottle, `sparks-plan-${townN}.json`);
  const progress = join(bottle, `sparks-progress-${townN}`);
  const env = completionEnv(dir);
  const head = git(dir, "rev-parse", "HEAD").trim();
  const said = [], told = [];
  const pass = async (argv, e = env) => {
    const quiet = [console.error, console.log]; console.error = (s) => said.push(String(s)); console.log = (s) => told.push(String(s));
    try { return await main(argv, e); } finally { [console.error, console.log] = quiet; }
  };
  const apply = () => pass(["--town", dir, "--key", KEY_FILE, "--world", world, "--verified-head", head, "--plan", plan, "--progress", progress]);
  const was = await effects(dir, row);

  assert.equal(await apply(), 5, `no plan yet: ${said.join("\n")}`);
  assert.equal(readFileSync(progress, "utf8").trim(), "0");
  assert.ok(said.some((s) => /wait for a preparation that stands/.test(s)), said.join("\n"));

  assert.equal(await pass(["--prepare", plan, "--world", world]), 0, said.join("\n"));
  assert.deepEqual(JSON.parse(told.at(-1)), { prepared: 1, kept: 0, failed: 0, due: 1 });
  const p = JSON.parse(readFileSync(plan, "utf8"));
  assert.deepEqual([p.kind, p.v, Object.keys(p.entries)], ["event-sparks-plan", 1, [row.id]]);
  assert.match(p.world, /^sha256:[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(p).includes("PRIVATE KEY"), false, "no key in a plan");
  assert.deepEqual(await effects(dir, row), was, "preparing wrote nothing but its plan");
  assert.equal(await pass(["--prepare", plan, "--world", world]), 0);
  assert.deepEqual(JSON.parse(told.at(-1)), { prepared: 0, kept: 1, failed: 0, due: 1 }, "a preparation that still stands is kept, not read again");

  // the World moves (a new settlement): every due event waits for a plan read from it
  wg(new Date().toISOString(), "commit", "-q", "--allow-empty", "-m", "settlement: sweep S2");
  said.length = 0;
  assert.equal(await apply(), 5);
  assert.ok(said.some((s) => /settlements or blessed provider moved since the plan was prepared/.test(s)), said.join("\n"));
  assert.deepEqual(await effects(dir, row), was);

  // a stale entry: the event's row amended after the plan was read
  assert.equal(await pass(["--prepare", plan, "--world", world]), 0);
  await owner.query("UPDATE posts SET body = body || ' (amended)', revised = revised + 1 WHERE id = $1", [row.id]);
  told.length = 0;
  assert.equal(await apply(), 5);
  const outs = told.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  assert.deepEqual(outs.map((o) => o.error?.reason), ["stale-preparation"], `its one due event, stale: ${told.join("\n")}`);
  assert.deepEqual(await effects(dir, row), was);

  // a preparation that cannot read its inputs (here the World's refs: no clone there) throws, and leaves no plan to be applied
  const none = join(bottle, `sparks-plan-none-${townN}.json`);
  await assert.rejects(pass(["--prepare", none, "--world", join(bottle, "no-world-here")]));
  assert.equal(existsSync(none), false);
  assert.deepEqual(await effects(dir, row), was);
});

// ── POS-1808 · THE HOST CHOOSES; KEEP-ALL IS OPT-IN (Darko, 2026-12-23: "yes"; Wright's four additions) ──
// A staked event whose host left keep_all_sparks off ends with all 20 home and its rooms' sparks offered as the host's unstaked
// drafts (not the town's canon; read only under the host's own keys), on the same real store and bottle as the completions above. THE FALSIFIER: put the automatic road back for an
// omitted field, and the first test below fails.

const { amendAtTown } = await import("../src/events-store.mjs");
const { townPostEvent } = await import("../src/town-post.mjs");
const pen1808 = await import("../src/world2-pen.mjs");
/** A chosen event (keep_all_sparks left off) with two rooms of talk at its own ground, ended. */
async function chosenEvent(dir, title, ground) {
  const { row, after } = await endedEvent(dir, title, { at: ground, keepAll: null });
  const starts = Date.parse(row.starts);
  await sayAt(`${ground.x}-a`, starts + 60_000, ground.x - 50, ground.y);
  await sayAt(`${ground.x}-b`, starts + 120_000, ground.x + 50, ground.y);
  return { row, after, edges: [starts - 3_600_000] };
}
const draftsOf = async (id) => (await owner.query("SELECT slug, status, class, claimant FROM claims WHERE slug LIKE $1 ORDER BY length(slug), slug", [`${id}%`])).rows;
const offerFor = async (handle, id) => (await S.sparksToChooseAtOffice([handle], { env: ENV })).rows.find((r) => r.event === id) ?? null;

test("POS-1808 · THE DEFAULT (keep_all_sparks left off): all 20 come home, no spark is made or backed, each room's spark waits as the host's DRAFT — and no public receipt or read names one", async () => {
  const dir = townInABottle();
  const { row, after: now, edges } = await chosenEvent(dir, "Sorbet, chosen", { x: 2700, y: 2700 });
  assert.equal(row.fields.keep_all_sparks, undefined, "posted with the field left off");
  assert.equal((await calendarAtOffice({ event: row.id }, { now, env: ENV, settlements: () => edges })).event.keep_all_sparks, false, "read back: off");
  assert.equal(await liquidOf(dir, "wright"), 5);
  const head = git(dir, "rev-parse", "HEAD").trim();
  const out = await complete(dir, row, now, { edges });
  assert.equal(out.completed, true, JSON.stringify(out));
  assert.equal(out.chosen, true);
  assert.deepEqual(out.stake, { returned: 20, to: "wright", backing: 0, home: 20 });
  assert.equal("drafts" in out || "sparks" in out, false, "the keep tick prints this answer: it names no draft");
  assert.doesNotMatch(JSON.stringify(out), new RegExp(`${row.id}-2`), "no draft id anywhere in the tick's answer");
  assert.deepEqual(plannerCalls.slice(-2).map((c) => c.stamps), [undefined, undefined], "stamps omitted, never 0 (POS-1808 FIX 1): the mark road keeps each one a draft on any ground");

  // the money: the whole return, nothing backing, the verifier green, all 20 home
  const slug = row.id.split("/").slice(1).join("/");
  const text = ledgerText(dir);
  assert.match(text, new RegExp(`· stake:post/${row.id} → wright · 20 · for: post-return`));
  assert.doesNotMatch(text, new RegExp(`stake:world-mark/wright/${slug}`), "no stamp backs anything");
  assert.equal(await liquidOf(dir, "wright"), 25, "all 20 home: 5 + 20");
  assert.notEqual(git(dir, "rev-parse", "HEAD").trim(), head, "the return was committed");
  assert.equal(verifies(dir).status, 0, `${verifies(dir).stdout}${verifies(dir).stderr}`);
  assert.deepEqual((await storeVerifies(dir)).problems, []);

  // the offers: one draft per room, under the host's own household
  const drafts = await draftsOf(row.id);
  assert.deepEqual(drafts.map((d) => [d.slug, d.status, d.class, d.claimant]),
    [[row.id, "draft", "spark", "wright"], [`${row.id}-2`, "draft", "spark", "wright"]]);
  const publicly = await pen1808.officeRead((q) => q.query("SELECT slug FROM claims WHERE slug LIKE $1", [`${row.id}%`]), { env: ENV });
  assert.deepEqual(publicly.rows, [], "a public read sees no draft");
  const { rows: mirrored } = await owner.query("SELECT 1 FROM acts WHERE object LIKE $1 AND class = 'mark'", [`${row.id}%`]);
  assert.equal(mirrored.length, 0, "no draft wrote a public act");

  // the public receipt: completed, chosen, all home — no draft id, count or word
  const stored = await postRow(row.id);
  assert.deepEqual(stored.fields.completed.sparks, []);
  assert.equal(stored.fields.completed.chosen, true);
  assert.deepEqual(Object.keys(stored.fields.completed).sort(), ["act", "at", "chosen", "sparks"]);
  assert.deepEqual(stored.fields.stake.returned, { act: stored.fields.completed.act, n: 20, to: "wright" });
  assert.deepEqual(stored.fields.stake.backing, { sparks: [], n: 0 });
  const { rows: [act] } = await owner.query("SELECT payload FROM acts WHERE id = $1", [out.act_id]);
  assert.deepEqual(Object.keys(act.payload).sort(), ["at", "backing", "chosen", "post", "sparks", "stake_returned"]);
  assert.doesNotMatch(JSON.stringify(stored.fields) + JSON.stringify(act.payload), new RegExp(`${row.id}-2`));
  const ev = (await calendarAtOffice({ event: row.id }, { now: Date.now(), env: ENV, settlements: () => edges })).event;
  assert.deepEqual(ev.evidence.sparks, [], "the public collection: none");
  assert.match(ev.evidence.spark_note, /^its host chooses which of its rooms' sparks to keep, and all its stake came home/);
  assert.doesNotMatch(JSON.stringify(ev), new RegExp(`${row.id}-2`), "no draft id anywhere in the public event object");
  assert.equal(ev.evidence.rooms.length, 2, "its rooms are still listed — public talk");

  // the host's own list: both drafts as they stand, both roads named, nothing owed; another house sees none of it
  const offer = await offerFor("wright", row.id);
  assert.deepEqual(offer?.drafts, [row.id, `${row.id}-2`]);
  assert.match(offer.cause, /has ended, and its sparks are yours to choose from: .* wait as your drafts, one per room — not the town's canon/);
  assert.match(offer.cause, /leaving them as they are, or editing them, is fine too\. Until you write what happened, each one carries your invitation's words \(or its title\)\. Send yours as properties: \{ recounting: "…" \}/);
  assert.match(offer.keep, /^world \{ do: "leave-mark", args: \{ slug: .* stamps: 1 .*an amendment keeps every field it does not send except the body, which it always needs.*clear names it.* lent behind it, on any ground, and it comes home if you take the spark back; with no stamp to lend it stays your draft, and an edit sent without stamps leaves it waiting here/);
  // POS-1808 FIX 3: the withdraw door takes the mark's full id (world.mjs § withdrawMarkViaOffice reads args.mark alone)
  assert.equal(offer.let_go, `world { do: "withdraw", args: { mark: "${row.id}" } } — lets that draft go: it leaves your drafts and this list`);
  assert.equal(offer.as_it_stands.length, 2, "each draft handed back as it stands, to send back whole");
  assert.doesNotMatch(JSON.stringify(offer), /\bowed\b|\blate\b|\boverdue\b/i, "told, not nagged");
  assert.equal(await offerFor("ada", row.id), null, "another household's list holds none of it");
  const asAda = await pen1808.officeWrite(async (q) => (await q.query(S.EVENT_DRAFTS_SQL, [["wright"], [row.id]])).rows, { household: "ada-house", env: ENV });
  assert.deepEqual(asAda, [], "and under another household's keys the drafts cannot be read at all");
  assert.equal((await S.recountingsAwaitingAtOffice(["wright"], { env: ENV })).some((r) => r.event === row.id), false,
    "never also asked to 'write what happened' as a kept collection or a free event's drafts");

  // never twice: no second return, backing or draft
  const lines = ledgerText(dir), committed = git(dir, "rev-parse", "HEAD").trim();
  assert.match((await complete(dir, await eventRowAtOffice(row.id, { env: ENV }), Date.now(), { edges })).held, /not a staked, open event/);
  const raced = await complete(dir, row, Date.now(), { edges });   // the row as the first tick read it
  assert.ok(raced.error || raced.held, JSON.stringify(raced));
  assert.equal(ledgerText(dir), lines, "no second line");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), committed, "no second commit");
  assert.equal((await draftsOf(row.id)).length, 2, "no third draft");
});

test("POS-1808 · the offer lasts: an EDITED draft still waits, a kept one (put forward) leaves the list, a withdrawn one leaves it — and an event with none left offers nothing", async () => {
  const dir = townInABottle();
  const { row, after: now, edges } = await chosenEvent(dir, "Sorbet, lasting", { x: 3300, y: 3300 });
  assert.equal((await complete(dir, row, now, { edges })).completed, true);
  const [first, second] = [row.id, `${row.id}-2`];
  // edited: the recounting rewritten (an unstaked amend keeps it a draft) — the recounting reminder would forget it, this list does not
  await owner.query(`UPDATE claims SET data = data || '{"recounting":"we stayed until the lamps went out"}' WHERE slug = $1`, [first]);
  assert.deepEqual((await offerFor("wright", row.id))?.drafts, [first, second], "an edited draft is still offered");
  // kept: the leave with a current stamp puts the draft forward (the store's promotion: no longer a draft) — off the list
  await owner.query("UPDATE claims SET status = 'pending' WHERE slug = $1", [second]);
  assert.deepEqual((await offerFor("wright", row.id))?.drafts, [first], "a kept spark is no longer an offer");
  // let go: the withdraw deletes the draft (world2-claims § the one deletion this town performs) — off the list
  await owner.query("DELETE FROM claims WHERE slug = $1", [first]);
  assert.equal(await offerFor("wright", row.id), null, "with none left, the event offers nothing");
  // and the stamps were all home from the end: a keep lends a CURRENT one, none was held back for an offer
  assert.equal(await liquidOf(dir, "wright"), 25);
});

test("POS-1808 · a completion interrupted after its return landed: the retry writes only the store's half — the drafts once, no second return; a return with backing after it is not this road's", async () => {
  const dir = townInABottle();
  const { row, after: now, edges } = await chosenEvent(dir, "Sorbet, interrupted", { x: 3900, y: 3900 });
  const mint = await import(`${new URL(`file://${join(dir, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  mint.appendSigned(dir, [mint.postReturnLine({ date: townDay(), post: row.id, handle: "wright", n: 20 })], keyPem());
  git(dir, "add", "WHITE_PAGES/stamp-ledger.md");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "landed return, store rolled back");
  const lines = ledgerText(dir), head = git(dir, "rev-parse", "HEAD").trim();
  assert.equal(await liquidOf(dir, "wright"), 25);
  const out = await complete(dir, row, now, { edges });
  assert.equal(out.completed, true, JSON.stringify(out));
  assert.match(out.recovered, /already in the ledger/);
  assert.equal(ledgerText(dir), lines, "not re-signed");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "no new commit");
  assert.equal(await liquidOf(dir, "wright"), 25, "20 home, once");
  assert.equal((await draftsOf(row.id)).length, 2, "the drafts, once");
  assert.deepEqual((await storeVerifies(dir)).problems, []);

  // a return FOLLOWED by backing is a keep-all batch: a chosen completion refuses it, and writes nothing
  const dir2 = townInABottle();
  const two = await chosenEvent(dir2, "Sorbet, not its batch", { x: 4500, y: 4500 });
  const mint2 = await import(`${new URL(`file://${join(dir2, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  const ws2 = await import(`${new URL(`file://${join(dir2, "tools", "world-stake.mjs")}`).href}?t=${Date.now()}`);
  mint2.appendSigned(dir2, [mint2.postReturnLine({ date: townDay(), post: two.row.id, handle: "wright", n: 20 })], keyPem());
  assert.equal(ws2.worldStakeApply(dir2, { handle: "wright", mark: two.row.id, n: 1, via: "api", date: townDay() }, keyPem()).applied, 1);
  git(dir2, "add", "WHITE_PAGES/stamp-ledger.md");
  git(dir2, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "a keep-all batch");
  const refused = await complete(dir2, two.row, two.after, { edges: two.edges });
  assert.match(refused.error?.defect ?? "", /with spark backing after it, and its host chooses/);
  assert.equal((await draftsOf(two.row.id)).length, 0, "no draft");
  assert.equal((await postRow(two.row.id)).fields.completed, undefined, "no receipt");

  // the same landed return, then the host's own 1-stamp stake on ANOTHER mark: the ledger's next line, and nothing to do with this event
  const dir3 = townInABottle();
  const three = await chosenEvent(dir3, "Sorbet, then a fountain", { x: 5100, y: 5100 });
  const mint3 = await import(`${new URL(`file://${join(dir3, "tools", "stamp-mint.mjs")}`).href}?t=${Date.now()}`);
  const ws3 = await import(`${new URL(`file://${join(dir3, "tools", "world-stake.mjs")}`).href}?t=${Date.now()}`);
  mint3.appendSigned(dir3, [mint3.postReturnLine({ date: townDay(), post: three.row.id, handle: "wright", n: 20 })], keyPem());
  assert.equal(ws3.worldStakeApply(dir3, { handle: "wright", mark: "rei/a-fountain", n: 1, via: "api", date: townDay() }, keyPem()).applied, 1);
  git(dir3, "add", "WHITE_PAGES/stamp-ledger.md");
  git(dir3, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "landed return, then a stake elsewhere");
  const after3 = ledgerText(dir3);
  const third = await complete(dir3, three.row, three.after, { edges: three.edges });
  assert.equal(third.completed, true, `the retry finishes: ${JSON.stringify(third)}`);
  assert.equal(ledgerText(dir3), after3, "nothing signed again");
  assert.equal((await draftsOf(three.row.id)).length, 2, "the drafts, once");
});

test("POS-1808 · the switch: on at the post, kept by an amendment that leaves it out, off and on again before the end; refused with no write when not a boolean, not yours, too late, on a free event, or on another class", async () => {
  const dir = townInABottle({ rich: true });
  const env = stakeEnv(dir);
  const posted = await postAtTown({ ...eventArgs("Choice night"), keep_all_sparks: true }, keyOf("wright"), { env });
  const id = posted.post.id;
  assert.equal(posted.post.keep_all_sparks, true, "read back on the post's own receipt");
  assert.equal((await postRow(id)).fields.keep_all_sparks, true);
  assert.match(posted.stake.note, /keep_all_sparks is on: when it ends, each room's spark .* lent behind each/);
  assert.doesNotMatch(posted.stake.note, /\bspent\b/);
  const choice = async () => (await postRow(id)).fields.keep_all_sparks;
  const revised = async () => (await owner.query("SELECT revised FROM posts WHERE id = $1", [id])).rows[0].revised;

  await amendAtTown({ post: id, title: "Choice evening" }, keyOf("wright"), { env });
  assert.equal(await choice(), true, "an amendment that leaves it out keeps the choice standing");
  const off = await amendAtTown({ post: id, keep_all_sparks: false }, keyOf("wright"), { env });
  assert.deepEqual(off.amended, ["keep_all_sparks"]);
  assert.equal(off.post.keep_all_sparks, false);
  assert.equal(await choice(), false, "switched off before the end");
  await assert.rejects(amendAtTown({ post: id, keep_all_sparks: false }, keyOf("wright"), { env }), (e) => e.code === 422 && /nothing to amend/.test(e.defect));
  const on = await amendAtTown({ post: id, keep_all_sparks: true, title: "Choice, all kept" }, keyOf("wright"), { env });
  assert.deepEqual(on.amended, ["title", "keep_all_sparks"]);
  assert.equal(await choice(), true, "and on again");

  const was = { choice: await choice(), revised: await revised(), lines: ledgerText(dir) };
  const unchanged = async (why) => assert.deepEqual({ choice: await choice(), revised: await revised(), lines: ledgerText(dir) }, was, why);
  for (const v of ["yes", 1, null])
    await assert.rejects(amendAtTown({ post: id, keep_all_sparks: v }, keyOf("wright"), { env }), (e) => e.code === 422 && e.field === "keep_all_sparks", `${JSON.stringify(v)} is not a boolean`);
  await unchanged("a non-boolean amendment writes nothing");
  await assert.rejects(postAtTown({ ...eventArgs("Choice, maybe"), keep_all_sparks: "true" }, keyOf("wright"), { env }), (e) => e.code === 422 && e.field === "keep_all_sparks");
  await unchanged("a non-boolean post stakes nothing and writes nothing");
  await assert.rejects(amendAtTown({ post: id, keep_all_sparks: false }, keyOf("ada"), { env }), (e) => e.code === 403);
  await unchanged("another household's amendment writes nothing");
  // too late: once it has ended, the choice is the one it ended with
  await owner.query("UPDATE posts SET starts = now() - interval '3 hours', ends = now() - interval '1 hour', fields = fields || jsonb_build_object('doors_open', (now() - interval '3 hours')::text) WHERE id = $1", [id]);
  await assert.rejects(amendAtTown({ post: id, keep_all_sparks: false }, keyOf("wright"), { env }), (e) => e.code === 409 && /has ended/.test(e.defect));
  assert.equal(await choice(), true, "an ended event's choice does not move");
  // a free event (no stake) keeps nothing by itself: the switch is refused there
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ('wright/free-choice', 'event', 'Free choice', '', 'wright', 'wright-house', NULL, 10, 20, now() + interval '1 hour', now() + interval '2 hours', 'announced',
      jsonb_build_object('doors_open', (now() + interval '1 hour')::text), 0, 1, 1)`);
  await assert.rejects(amendAtTown({ post: "wright/free-choice", keep_all_sparks: true }, keyOf("wright"), { env }), (e) => e.code === 422 && /holds no stake/.test(e.defect));
  assert.equal((await postRow("wright/free-choice")).fields.keep_all_sparks, undefined);
  // another class does not take it, by name
  await assert.rejects(postAtTown({ class: "bug", title: "a door sticks", body: "the door sticks", keep_all_sparks: true }, keyOf("wright"), { env }),
    (e) => e.code === 422 && /class "bug" does not take keep_all_sparks/.test(e.defect));
  const stray = await townPostEvent({ class: "bug", title: "a door sticks", body: "the door sticks", keep_all_sparks: true }, keyOf("wright"));
  assert.equal(stray.field, "keep_all_sparks", "the town door's bug lane refuses it by name");
  const ideaStray = await townPostEvent({ class: "idea", slug: "an-idea", body: "an idea", keep_all_sparks: true }, keyOf("wright"));
  assert.ok(ideaStray === null || ideaStray.field === "keep_all_sparks", JSON.stringify(ideaStray));
});

test("POS-1808 · the choice the event ends with is the one that stands: an amendment after a preparation makes it stale, and a completion that read the other choice writes nothing", async () => {
  const dir = townInABottle();
  const { row, after: now, edges } = await chosenEvent(dir, "Lamp, decided late", { x: 5100, y: 5100 });
  const prep = asPlanned(await S.prepareCompletion(row, { now, edges, env: completionEnv(dir), roomsPlace: worldRoomsPlace }));
  // switched on after the preparation (the store's own amend act, as the door writes it while the event is on)
  await owner.query(`UPDATE posts SET fields = fields || '{"keep_all_sparks": true}', revised = revised + 1 WHERE id = $1`, [row.id]);
  const before = { lines: ledgerText(dir), head: git(dir, "rev-parse", "HEAD").trim() };
  // the tick reads its due rows fresh each pass, so the row it hands in is the amended one: the preparation no longer stands for it
  const stale = await complete(dir, await eventRowAtOffice(row.id, { env: ENV }), now, { edges, preparation: prep });
  assert.equal(stale.error?.reason, "stale-preparation", JSON.stringify(stale));
  // a completion handed the row as it was (choice off) meets the receipt's FOR UPDATE check: the other road, nothing written
  const moved = await complete(dir, row, now, { edges });
  assert.match(moved.error?.defect ?? "", /keep_all_sparks is true/, JSON.stringify(moved));
  assert.deepEqual({ lines: ledgerText(dir), head: git(dir, "rev-parse", "HEAD").trim() }, before, "no line, no commit");
  assert.equal((await draftsOf(row.id)).length, 0, "no draft");
  // read as it stands, it completes on the keep-all road: every room kept, one lent behind each, the rest home
  const kept = await complete(dir, await eventRowAtOffice(row.id, { env: ENV }), now, { edges });
  assert.equal(kept.completed, true, JSON.stringify(kept));
  assert.equal(kept.sparks.length, 2);
  assert.deepEqual(kept.stake, { returned: 20, to: "wright", backing: 2, home: 18 });
});

test("POS-1808 · nothing silent: rooms past the cap are counted on the offer and the public note, and events past the list's line are counted too", async () => {
  const offer = S.sparksOffer({ id: "wright/big-night", title: "Big night", host: "wright", completed_at: "2026-12-23T20:00:00Z",
    drafts: ["wright/big-night", "wright/big-night-2"], rooms_not_offered: 3 });
  assert.equal(offer.rooms_not_offered, 3);
  assert.match(offer.cause, /3 more of its rooms formed past the 20 an event offers, so they have no spark of their own/);
  const note = S.sparkNoteOf({ fields: { stake: { n: 20, by: "wright", returned: { n: 20 } }, completed: { chosen: true, sparks: [], rooms_not_offered: 3 } }, ends: "2026-12-23T19:00:00Z" },
    { sparks: [], rooms: Array.from({ length: 23 }, (_, i) => ({ id: `r${i}` })), complete: true, room_history: "complete" });
  assert.match(note, /23 rooms formed; an event offers at most 20, so the last 3 have none of their own/);
  assert.doesNotMatch(note, /draft/, "the public note says the rule, never a draft");
  const events = Array.from({ length: 22 }, (_, i) => ({ id: `wright/night-${i}`, title: `Night ${i}`, host: "wright", completed_at: new Date(Date.UTC(2026, 11, 1 + i)).toISOString(), rooms_not_offered: 0 }));
  const listed = await S.sparksToChooseVia(events, async (_host, ids) => ids.map((id) => ({ slug: id, claimant: "wright", event: id, body: "x", geometry: null, data: {} })));
  assert.equal(listed.rows.length, 20, "the list's own line");
  assert.equal(listed.not_shown, 2, "and the two below it are counted, never dropped");
  assert.equal(listed.rows[0].event, "wright/night-21", "newest first");
});
