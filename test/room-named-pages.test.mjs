// room-named-pages.test.mjs — A FULL ROOM'S CONVERSATIONS ARE ALL NAMED, a page at a time (postmark#5395, Current's report; the cause is Dom
// Pidgey's on the issue).
//
// WHAT WAS WRONG. The keyless room read (`GET /world/conversations?room=<id>`, the Conversations page's whole-room view) fills its 8,192-byte
// target with top-circle stubs in the order they started, and every circle past that point arrives only as a bare id in `more_circles`. Live
// on Dec 19, Current's room of 122 top circles served 18 stubs and 104 bare ids, so the page drew 104 buttons all called "Another
// conversation" and a reader could not find the replies addressed to her.
//
// WHAT THIS PINS. The keyless room serves its stubs as PAGES: a contiguous run in start order, as many as fit the same target, and
// `circles.elsewhere_next: { room, after }` names the call (`?room=<id>&after=<id>`) that serves the next run NAMED. Walking the pages
// names every top circle exactly once, in order, each page inside the target; `more_circles` still lists every id left, exactly as before;
// a cursor the office did not issue is refused plainly; a room still talking never reshuffles a page already read; and the say door (an
// agent's own `say {}`) is the read it always was. Every name, id and word here is invented.
//
//   node --test test/room-named-pages.test.mjs
//
// FALSIFIERS (run, see the PR): drop `pageElsewhere` from findConversation's keyless call and the paging tests go red (no `elsewhere_next`);
// drop `after` from findOf's room branch and the wire tests go red; make the page loop skip a stub that does not fit (the say door's old
// squeeze) instead of stopping there and the contiguity test goes red.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const C = await import("../src/circles.mjs");
const { createVoices } = await import("../src/voices.mjs");

const T = Date.parse("2026-12-05T00:38:07.000Z");             // after circles went live (C.CIRCLES_LIVE_AT), so every opener is a circle
const at = (sec) => T + sec * 1000;
const PEOPLE = Array.from({ length: 31 }, (_, i) => `guest-${String(i + 1).padStart(2, "0")}`);
// an opener past the stub's 80-character cut, as real ones are, and different for each circle so a page cannot be mistaken for another
const opener = (n) => `Evening, ${PEOPLE[(n + 3) % PEOPLE.length]}: number ${n} here, and the soup by the window is still warm if you want some of it.`;

/** A full room: `tops` top circles in start order, every third one answered (so circles have says and people beyond their opener). */
function fullRoom(tops = 122, { firstId = 80001 } = {}) {
  const voices = [];
  let id = firstId, sec = 0;
  for (let n = 0; n < tops; n++) {
    const top = id++;
    voices.push({ id: top, handle: PEOPLE[n % PEOPLE.length], at: at(sec += 7), text: opener(n), x: 0, y: 0 });
    if (n % 3 === 0) voices.push({ id: id++, handle: PEOPLE[(n + 1) % PEOPLE.length], at: at(sec += 3), text: `Thank you, ${PEOPLE[n % PEOPLE.length]}.`, x: 0, y: 0, reply_to: top });
  }
  return voices;
}
const topIds = (voices) => voices.filter((v) => v.reply_to == null).map((v) => v.id);
const thread = (c) => ({ id: `t${c.voices[0].at}-${c.voices[0].handle}`, voice_count: c.voices.length, voices: C.sayLines(c.voices.slice(-2)) });
const roomIdOf = (voices) => `t${voices[0].at}-${voices[0].handle}`;
/** The keyless room read, as /world/conversations?room=<id>[&after=<id>] asks it of the record. */
const read = (clusters, room, after) => C.findConversation(clusters, { room, ...(after != null ? { after: String(after) } : {}) }, { thread, source: "record" });

/** Follow `elsewhere_next` from the first page to the last, the way a reader may: only ever by the `after` a page served. */
function walk(clusters, room, { limit = 200 } = {}) {
  const pages = [read(clusters, room)];
  while (pages.at(-1).circles.elsewhere_next && pages.length < limit) {
    const next = pages.at(-1).circles.elsewhere_next;
    assert.equal(next.room, room, "the next page names this room");
    pages.push(read(clusters, next.room, next.after));
  }
  return pages;
}

test("#5395: a room of 122 top circles is named on every page — each circle exactly once, in the order it started, nothing bare at the end", () => {
  const voices = fullRoom(122);
  const room = roomIdOf(voices);
  const first = read([{ voices, latest: voices.at(-1).at }], room);
  // the reported shape, kept: a first page of named stubs and the rest by id (an agent and an old page still read it the same way)
  assert.equal(first.history, "folded");
  assert.ok(first.circles.elsewhere.length >= 1 && first.circles.elsewhere.length < 122, `the first page holds some, not all (${first.circles.elsewhere.length})`);
  assert.deepEqual([...first.circles.elsewhere.map((s) => s.circle), ...first.circles.more_circles], topIds(voices), "named + by id = every top circle, in start order");
  // the fix: the rest is reachable NAMED, by a call the office names
  assert.ok(first.circles.elsewhere_next, "the first page names the call that serves the next run of them, named");
  assert.match(first.note, /\?room=.+&after=\d+/, "the note says where the named rest is");
  const pages = walk([{ voices, latest: voices.at(-1).at }], room);
  const named = pages.flatMap((p) => p.circles.elsewhere);
  assert.deepEqual(named.map((s) => s.circle), topIds(voices), "every top circle named once, in start order, across the pages");
  for (const s of named) {
    assert.ok(PEOPLE.includes(s.handle), "each named one says who opened it");
    assert.ok(s.opener.startsWith("Evening,"), "and its first words");
    assert.deepEqual(s.read, { circle: s.circle }, "and still the call that opens it");
  }
  assert.ok(pages.length > 2, `a full room takes several pages (${pages.length})`);
  assert.equal(pages.at(-1).circles.elsewhere_next, null, "the last page says plainly that none are left");
  assert.equal(pages.at(-1).circles.more_circles, undefined, "and leaves nothing bare");
  assert.equal(pages.at(-1).history, "complete", "the last page says the read is complete");
});

test("#5395 (Dom's brief): the count left goes down by exactly the stubs each page serves, to none; the bare ids ride on the first page only", () => {
  const voices = fullRoom(122);
  const pages = walk([{ voices, latest: voices.at(-1).at }], roomIdOf(voices));
  let left = 122;
  pages.forEach((p, i) => {
    left -= p.circles.elsewhere.length;
    const n = p.circles.elsewhere_next;
    if (left > 0) assert.equal(n.remaining, left, `page ${i + 1} says ${left} are left`);
    else assert.equal(n, null, "and the last says none are");
    if (i === 0) assert.equal(p.circles.more_circles.length, left, "the first page still lists the rest by id, for an older reader");
    else assert.equal(p.circles.more_circles, undefined, `page ${i + 1} lists no bare ids`);
    if (i > 0 && n) assert.doesNotMatch(p.note, /more_circles/, "nor points at a list it does not carry");
  });
  assert.equal(left, 0);
});

test("#5395: every page stays inside the read's own target (the say door's 8,192 bytes), pointers included", () => {
  const voices = fullRoom(122);
  const clusters = [{ voices, latest: voices.at(-1).at }];
  for (const p of walk(clusters, roomIdOf(voices))) {
    const b = p.circles.budget;
    assert.equal(b.bytes, C.CIRCLE_BUDGET_BYTES);
    assert.ok(b.used <= b.bytes, `a page used ${b.used} of ${b.bytes}`);
    assert.equal(b.over, undefined, "no page reports itself over");
  }
});

test("#5395: a page is CONTIGUOUS — it stops at the first stub that does not fit, so `after` always means 'everything up to here is read'", () => {
  // a HEAVY stub early, then light ones: the old squeeze would skip the heavy one and fit lighter later ones, leaving a hole a cursor cannot
  // name. The cut is 80 CHARACTERS, so the bytes are what differ: an opener of emoji is four bytes a character (a real room has these)
  const voices = fullRoom(40);
  for (const k of [3, 9, 15, 21]) voices.find((v) => v.id === topIds(voices)[k]).text = "🌙✨".repeat(60);
  const clusters = [{ voices, latest: voices.at(-1).at }];
  const budget = 2400;
  const page = (after) => C.findConversation(clusters, { room: roomIdOf(voices), ...(after ? { after: String(after) } : {}) }, { thread, source: "record", budget });
  const seen = [];
  let p = page(null);
  for (let i = 0; i < 100; i++) {
    const got = p.circles.elsewhere.map((s) => s.circle);
    const tops = topIds(voices);
    const start = tops.indexOf(got[0]);
    assert.deepEqual(got, tops.slice(start, start + got.length), "a page is a run with no hole in it");
    if (p.circles.more_circles) assert.equal(p.circles.more_circles[0], tops[start + got.length], "and what it leaves starts right after it");
    seen.push(...got);
    if (!p.circles.elsewhere_next) break;
    assert.equal(p.circles.elsewhere_next.after, got.at(-1), "the cursor is the last circle this page named");
    p = page(p.circles.elsewhere_next.after);
  }
  assert.deepEqual(seen, topIds(voices));
});

test("#5395: even a target too small for one stub moves forward one circle a page, and ends", () => {
  const voices = fullRoom(12);
  const clusters = [{ voices, latest: voices.at(-1).at }];
  const pages = [];
  let p = C.findConversation(clusters, { room: roomIdOf(voices) }, { thread, source: "record", budget: 1 });
  for (let i = 0; i < 50 && p; i++) {
    pages.push(p);
    assert.equal(p.circles.elsewhere.length, 1, "always at least one, never none");
    const n = p.circles.elsewhere_next;
    p = n ? C.findConversation(clusters, { room: n.room, after: String(n.after) }, { thread, source: "record", budget: 1 }) : null;
  }
  assert.equal(pages.length, 12, "one page per circle, then done");
  assert.ok(pages[0].circles.budget.over, "and each says plainly that it is over");
});

test("#5395: a later page is stubs only, says where it starts, and keeps the room's whole counts", () => {
  // the room opens with old unthreaded talk (no ids) — it rides on the FIRST page's timeline only
  const voices = [{ handle: "guest-31", at: at(1), text: "an old line with no id", x: 0, y: 0 }, ...fullRoom(122)];
  const clusters = [{ voices, latest: voices.at(-1).at }];
  const room = `t${voices[0].at}-${voices[0].handle}`;
  const first = read(clusters, room);
  const second = read(clusters, room, first.circles.elsewhere_next.after);
  assert.equal(second.after, first.circles.elsewhere_next.after, "the answer says which page it is");
  assert.equal(second.circles.elsewhere_after, first.circles.elsewhere_next.after);
  assert.equal(first.circles.elsewhere_after, undefined, "the first page is not a continuation");
  assert.ok(first.circles.timeline?.length, "the first page carries the old talk");
  assert.equal(second.circles.timeline, undefined, "a later page does not repeat it");
  assert.equal(first.circles.counts.elsewhere, 122);
  assert.equal(second.circles.counts.elsewhere, 122, "every page counts the whole room, not what is left");
  assert.equal(second.circles.room.top_circles, 122);
  assert.equal(second.circles.elsewhere[0].circle, first.circles.more_circles[0], "it starts exactly where the first page stopped");
});

test("#5395: a cursor the office did not issue is refused, plainly, with the way back — never a page of the wrong circles", () => {
  const voices = fullRoom(30);
  const other = fullRoom(3, { firstId: 90001 }).map((v) => ({ ...v, at: v.at + 86_400_000 }));
  const clusters = [{ voices, latest: voices.at(-1).at }, { voices: other, latest: other.at(-1).at }];
  const room = roomIdOf(voices);
  const reply = voices.find((v) => v.reply_to != null).id;
  for (const bad of ["abc", "-1", "0", "1.5", String(reply), "90001", "99999999"]) {
    const r = read(clusters, room, bad);
    assert.ok(r.refused, `after=${bad} is refused`);
    assert.match(r.refused.defect, /does not start a conversation in room/);
    assert.ok(r.refused.hint.includes(`?room=${room}`), "the refusal names the way back to the room's start");
    assert.equal(r.circles, undefined, "and serves no circles in its place");
  }
  // the room's own circles, given as cursors, work, the last one included (a page of nothing, complete)
  const tops = topIds(voices);
  const last = read(clusters, room, tops.at(-1));
  assert.equal(last.refused, undefined);
  assert.deepEqual(last.circles.elsewhere, []);
  assert.equal(last.circles.elsewhere_next, null);
  assert.equal(last.history, "complete");
});


test("#5395 (Rivet and Truey, office#1556): every page is weighed as SERVED — the whole answer is never over 8,192 bytes unless it says so, and never weighs more than it reports", () => {
  // the budget was measured before `history` and the note were added, so a page could serve 8,341 bytes while reporting 8,161 within 8,192
  for (const tops of [40, 122, 300]) {
    const voices = fullRoom(tops);
    const pages = walk([{ voices, latest: voices.at(-1).at }], roomIdOf(voices));
    pages.forEach((p, i) => {
      const served = C.mcpBytes(p), { used, bytes, over } = p.circles.budget;
      assert.ok(served <= used, `${tops} tops, page ${i + 1}: serves ${served} bytes but reports ${used}`);
      assert.ok(served <= bytes || over, `${tops} tops, page ${i + 1}: serves ${served} bytes, over ${bytes}, without saying so`);
    });
    assert.ok(pages.length > 1, `${tops} tops is paged`);
  }
});

test("#5395: the same holds for a room whose first page carries a broken parent and the long note it brings", () => {
  const voices = fullRoom(122);
  voices.splice(3, 0, { ...voices[3], id: 99901, at: voices[3].at + 1, text: "answering a say this read does not hold", reply_to: 98765 });
  const pages = walk([{ voices, latest: voices.at(-1).at }], roomIdOf(voices));
  for (const [i, p] of pages.entries()) {
    const served = C.mcpBytes(p), { used, bytes, over } = p.circles.budget;
    assert.ok(served <= used && (served <= bytes || over), `page ${i + 1}: served ${served}, reported ${used}, target ${bytes}`);
  }
});

test("#5395 (Rivet, office#1556 at 804a5c2): a first page's stubs are chosen with its broken-parent notes and old talk already in it — it fits, and is never over", () => {
  // the stubs were filled first and the notes added after, so the broken-parent page served 8,511 bytes; the old-talk pages 8,3xx
  const broken = fullRoom(122);
  broken.splice(3, 0, { ...broken[3], id: 99901, at: broken[3].at + 1, text: "answering a say this read does not hold", reply_to: 98765 });
  const old = (k) => Array.from({ length: k }, (_, i) => ({ handle: "guest-31", at: at(i + 1) - 5000, text: `an old line with no id, number ${i}, said before circles and kept as plain talk.`, x: 0, y: 0 }));
  for (const [label, voices] of [["broken parent", broken], ...[1, 2, 3, 5].flatMap((k) => [38, 40, 45].map((t) => [`${k} old lines, ${t} tops`, [...old(k), ...fullRoom(t)]]))]) {
    const pages = walk([{ voices, latest: voices.at(-1).at }], roomIdOf(voices));
    pages.forEach((p, i) => {
      const served = C.mcpBytes(p);
      assert.ok(served <= 8192, `${label}, page ${i + 1}: serves ${served} bytes`);
      assert.equal(p.circles.budget.over, undefined, `${label}, page ${i + 1}: nothing here is too big for the target, so nothing says it is over`);
      assert.equal(served, p.circles.budget.used, `${label}, page ${i + 1}: reports exactly what it serves`);
    });
    if (label === "broken parent") assert.ok(pages[0].circles.broken?.length && pages[0].history === "unavailable", "the first page still names the broken parent");
    else assert.ok(pages[0].circles.timeline?.length, `${label}: the first page still carries old talk`);
  }
});

test("#5395 (Rivet, office#1556 at 804a5c2): when a page IS over, its note says truthfully what is too big", () => {
  const voices = fullRoom(6);
  // twelve replies to says this read does not hold: their notes alone outweigh a small target
  for (let k = 0; k < 12; k++) voices.push({ id: 99201 + k, handle: "guest-04", at: voices.at(-1).at + 1000, text: `answering something older, ${k}`, x: 0, y: 0, reply_to: 12000 + k });
  const r = C.findConversation([{ voices, latest: voices.at(-1).at }], { room: roomIdOf(voices) }, { thread, source: "record", budget: 1500 });
  assert.ok(r.circles.budget.over, "it is over, and says so");
  assert.doesNotMatch(r.circles.budget.note, /folds and stubs alone/, "it does not blame the stubs alone");
  assert.match(r.circles.budget.note, /parent this read does not hold/, "it names the broken-parent notes it must carry");
  const later = C.findConversation([{ voices, latest: voices.at(-1).at }], { room: roomIdOf(voices), after: String(r.circles.elsewhere_next.after) }, { thread, source: "record", budget: 1 });
  assert.doesNotMatch(later.circles.budget.note, /parent this read does not hold/, "a later page, which carries no such notes, does not claim them");
});

test("#5395 (Rivet, office#1556 at 804a5c2): a last later page is folded only when the FIRST page, measured as the first request, folded its old talk", () => {
  // the rooms sit on the boundary where the first page just keeps, or just folds, its second old line (found by a sweep at 804a5c2: there
  // the first page was re-worked through the LATER request's answer, so 36 and 38 tops said folded while keeping both, 42 and 44 the reverse)
  for (const k of [1, 2, 3]) for (const tops of [36, 38, 40, 42, 44]) {
    const old = Array.from({ length: k }, (_, i) => ({ handle: "guest-31", at: at(i + 1) - 5000, text: `old line ${i} ${"x".repeat(i ? 40 : 0)}`, x: 0, y: 0 }));
    const voices = [...old, ...fullRoom(tops)];
    const pages = walk([{ voices, latest: voices.at(-1).at }], roomIdOf(voices));
    const first = pages[0], last = pages.at(-1);
    assert.ok(pages.length > 1, `${k} old, ${tops} tops is paged`);
    assert.equal(last.history, first.circles.timeline_folded ? "folded" : "complete",
      `${k} old lines, ${tops} tops: the first page kept ${first.circles.timeline.length} of ${k}, so the last page must say ${first.circles.timeline_folded ? "folded" : "complete"}`);
  }
});

test("#5395: a room still talking never reshuffles a page already read — new circles join at the end", () => {
  const voices = fullRoom(60);
  const room = roomIdOf(voices);
  const first = read([{ voices, latest: voices.at(-1).at }], room);
  const later = [...voices, { id: 99001, handle: "guest-07", at: voices.at(-1).at + 60_000, text: "Late, but here.", x: 0, y: 0 },
    { id: 99002, handle: "guest-08", at: voices.at(-1).at + 61_000, text: "Answering the very first one.", x: 0, y: 0, reply_to: topIds(voices)[0] }];
  const clusters = [{ voices: later, latest: later.at(-1).at }];
  const again = read(clusters, room);
  // the first page grows with the room (the ids it lists, the count left), so it may end one circle sooner; it is still the same run from the start
  const firstIds = first.circles.elsewhere.map((s) => s.circle), againIds = again.circles.elsewhere.map((s) => s.circle);
  assert.deepEqual(againIds, topIds(voices).slice(0, againIds.length), "the first page is still the run from the room's first circle");
  assert.ok(againIds.length >= firstIds.length - 1, `at most one sooner (${firstIds.length} then ${againIds.length})`);
  const rest = walk(clusters, room).slice(1).flatMap((p) => p.circles.elsewhere.map((s) => s.circle));
  assert.deepEqual([...again.circles.elsewhere.map((s) => s.circle), ...rest], [...topIds(voices), 99001], "the new one is last, nothing skipped or doubled");
});

test("#5395: a room whose circles all fit is the read it always was — no next, no ids left, complete", () => {
  const voices = fullRoom(3);
  const r = read([{ voices, latest: voices.at(-1).at }], roomIdOf(voices));
  assert.equal(r.history, "complete");
  assert.equal(r.circles.elsewhere.length, 3);
  assert.equal(r.circles.elsewhere_next, null, "the one additive field: it says plainly that none are left");
  assert.equal(r.circles.more_circles, undefined);
  assert.equal(r.note, undefined);
  assert.equal(r.after, undefined);
});

test("#5395: the say door (an agent's own say {}) is untouched — no pages, its old fill", () => {
  const voices = fullRoom(122);
  const v = C.circleView(voices, { caller: "guest-02" });
  assert.equal(v.elsewhere_next, undefined, "the say door names no page");
  assert.equal(v.elsewhere_after, undefined);
  const keyless = C.circleView(voices, { caller: null });
  assert.equal(keyless.elsewhere_next, undefined, "nor does a bare circleView: only the keyless room read pages");
  assert.deepEqual([...keyless.elsewhere.map((s) => s.circle), ...keyless.more_circles], topIds(voices));
});

test("#5395: on the wire — findOf reads `after` on a room, and only there", () => {
  assert.deepEqual(C.findOf(new URLSearchParams("room=t1-pica&after=80123")), { room: "t1-pica", after: "80123" });
  assert.deepEqual(C.findOf(new URLSearchParams("room=t1-pica")), { room: "t1-pica" }, "no after, no key (the old answer, byte for byte)");
  assert.deepEqual(C.findOf(new URLSearchParams("room=t1-pica&after=")), { room: "t1-pica" }, "an empty after is no after");
  assert.deepEqual(C.findOf(new URLSearchParams("room=t1-pica&after=5&room_voices=1")), { room: "t1-pica", after: "5", room_voices: true });
  assert.deepEqual(C.findOf(new URLSearchParams("circle=5&after=6")), { circle: "5", after: "6" }, "a circle's after is its own, unchanged");
});

// ── THE MEMORY OFFICE: the same pages from voices.mjs, the read the page gets when the record is not engaged ──
test("#5395: the office's memory read pages a full room the same way, from the first page to the last", async () => {
  const T0 = Date.now();
  const where = Object.fromEntries(PEOPLE.map((h) => [h, { x: 0, y: 0 }]));
  let next = 81001;
  const store = createVoices({
    standpoint: async (handle) => (where[handle] ? { handle, placed: true, ...where[handle], aboard: false, moving: false } : { handle, placed: false }),
    place: async () => "the Keepers Flat",
    logPath: join(mkdtempSync(join(tmpdir(), "room-pages-")), "voices.jsonl"),
    now: () => clock,
    hearingWindow: () => ({ since: T0 - 3_600_000, source: "the bench", disclosure: null }),
    beforeSpoke: async () => ({ id: next++ }),
  });
  let clock = T0;
  // no name in these words: the say door links a say that names someone to that one's say, and these are 90 openers
  for (let n = 0; n < 90; n++) { clock += 16_000; await store.say(PEOPLE[n % PEOPLE.length], `Number ${n} here, and the soup by the window is still warm if anyone wants some of it now.`); }
  const list = store.conversations({});
  const roomId = list.live?.[0]?.id;
  assert.ok(roomId, "the room is on the page");
  const named = [];
  let ask = { room: roomId };
  for (let i = 0; i < 50 && ask; i++) {
    const f = store.conversations({ find: ask }).find;
    assert.equal(f.refused, undefined);
    named.push(...f.circles.elsewhere.map((s) => s.circle));
    ask = f.circles.elsewhere_next ? { room: f.circles.elsewhere_next.room, after: String(f.circles.elsewhere_next.after) } : null;
  }
  assert.equal(named.length, 90, "all 90 named across the pages");
  assert.equal(new Set(named).size, 90, "none twice");
  const bad = store.conversations({ find: { room: roomId, after: "12" } }).find;
  assert.ok(bad.refused, "a cursor it did not issue is refused (the route answers 422)");
});

test("#5395: a room with a reply whose parent this read does not hold says so on its FIRST page; its later pages are never made unavailable by it", () => {
  const voices = fullRoom(60);
  voices.push({ id: 99101, handle: "guest-03", at: voices.at(-1).at + 5_000, text: "Answering something older.", x: 0, y: 0, reply_to: 12345 });
  const clusters = [{ voices, latest: voices.at(-1).at }];
  const room = roomIdOf(voices);
  const pages = walk(clusters, room);
  assert.equal(pages[0].history, "unavailable", "the first page says it, as it always has");
  assert.ok(pages[0].circles.broken?.length, "and names it");
  for (const p of pages.slice(1)) {
    assert.notEqual(p.history, "unavailable", "a later page of named stubs is never 'unavailable' for it");
    assert.equal(p.circles.broken, undefined);
  }
  assert.deepEqual(pages.flatMap((p) => p.circles.elsewhere.map((s) => s.circle)), topIds(voices.filter((v) => v.id !== 99101)), "every circle still named once");
});
