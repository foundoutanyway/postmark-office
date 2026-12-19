// say-push.test.mjs — THE WAITERS (POS-265, the second half), and the say's
// retry key kept in the record.
//
// The laws on trial, from the brief (Linear POS-265, "BRIEF, lane
// jetto-say-push"):
//
//   "agents get a long-poll (world read: say with since and wait:<=25 s returns
//    as soon as a new voice lands in earshot, or empty at the deadline)"
//   "One room state per place, fanned out, never computed per connection.
//    Prove: 50 open waiters cost one room computation per new voice (count it)."
//   "a retry after an office restart returns the first say's receipt and
//    records nothing new"
//
// The count is read off the store's own counters (voices.mjs § room.stats):
// `rooms` is every snapshot built, `heardFrom` every relocation read, `nearby`
// every per-ear presence read. The control beside it is fifty plain listens,
// which is what fifty lingering agents cost before this.
//
//   node --test test/say-push.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

process.env.WORLD_CLONE = join(tmpdir(), "postmark-no-world-clone-xyz");
const { createVoices, EARSHOT_M, PRESENCE_MS } = await import("../src/voices.mjs");
const { createSayPush, waitMsOf, WAIT_MAX_S, WAITERS_PER_HANDLE } = await import("../src/say-push.mjs");

const DIR = mkdtempSync(join(tmpdir(), "postmark-say-push-"));
const T0 = Date.UTC(2026, 8, 27, 0, 0, 0);
let logN = 0;

// A store over its own log, a hand clock, hand-placed residents, and counting
// hooks: every structural relocation and every presence read is counted.
function bench(at, { log = null } = {}) {
  const clock = { t: T0 };
  const path = log ?? join(DIR, `voices-${++logN}.jsonl`);
  const counted = { heardFrom: 0, nearby: 0, nearbyMany: 0 };
  const within = (point) => Object.keys(at)
    .filter((h) => Math.hypot(at[h].x - point.x, at[h].y - point.y) <= EARSHOT_M).sort();
  const store = createVoices({
    standpoint: async (handle) => (at[handle] ? { handle, placed: true, x: at[handle].x, y: at[handle].y } : { handle, placed: false }),
    place: async ({ x, y }) => `the ground at ${x},${y}`,
    logPath: path,
    now: () => clock.t,
    // structural hearing on, so the relocation is a real, countable read
    heardFrom: async (v) => { counted.heardFrom += 1; return { x: v.x, y: v.y }; },
    structuralHearing: () => true,
    nearby: async (point) => { counted.nearby += 1; return within(point); },
  });
  const nearbyMany = async (ears) => { counted.nearbyMany += 1; return ears.map(({ at: p }) => within(p)); };
  return { store, clock, path, counted, nearbyMany, within, tick: (ms) => { clock.t += ms; } };
}

// A timer the test drives: the deadline fires when the test says so.
function handTimers() {
  const timers = new Set();
  return {
    setTimer: (fn) => { const t = { fn }; timers.add(t); return t; },
    clearTimer: (t) => { timers.delete(t); },
    fireAll: () => { for (const t of [...timers]) { timers.delete(t); t.fn(); } },
    get count() { return timers.size; },
  };
}

const crowd = (n, { x = 0, y = 0 } = {}) => {
  const at = { speaker: { x, y } };
  for (let i = 0; i < n; i++) at[`ear-${String(i).padStart(2, "0")}`] = { x: x + (i % 10), y: y + Math.floor(i / 10) };
  return at;
};

test("50 OPEN WAITERS COST ONE ROOM PER NEW VOICE — and all fifty hear it", async () => {
  const b = bench(crowd(50));
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  await b.store.say("speaker", "the room opens");
  const since = b.clock.t;
  b.tick(20_000);
  const ears = Object.keys(crowd(50)).filter((h) => h !== "speaker");
  const answers = ears.map((h) => push.wait(h, { since, waitMs: 25_000 }));
  await new Promise((r) => setImmediate(r));
  assert.equal(push.open, 50, "fifty ears are open");

  const before = { ...b.store.room.stats };
  const heardBefore = b.counted.heardFrom;
  const nearbyBefore = b.counted.nearby;
  await b.store.say("speaker", "can everyone hear me?");
  await push.settled();
  const got = await Promise.all(answers);

  // the count, which is the whole claim
  const rooms = b.store.room.stats.rooms - before.rooms;
  assert.equal(rooms, 2, `one room for the speaker's own reply and ONE for the fifty waiters — got ${rooms}`);
  assert.equal(push.stats.fanouts, 1, "one fan-out for the voice");
  // two audible voices, relocated once each per room — never once per ear
  assert.equal(b.counted.heardFrom - heardBefore, 2 * 2, "relocations scale with rooms × voices, not with waiters");
  assert.equal(b.counted.nearbyMany, 1, "who is here BY POSITION is read once for all fifty ears");
  assert.equal(b.counted.nearby - nearbyBefore, 1, "the only per-ear presence read is the speaker's own reply");
  // and every ear heard it
  for (const r of got) {
    assert.equal(r.voices.length, 1, "each waiter carries exactly the new voice");
    assert.equal(r.voices[0].said, "can everyone hear me?");
    assert.ok(Number.isFinite(r.waited_ms));
  }
  assert.equal(push.open, 0, "every ear answered and closed");
  assert.equal(timers.count, 0, "every deadline was cleared");
});

test("THE CONTROL: fifty plain listens cost fifty rooms (what lingering cost before the push)", async () => {
  const b = bench(crowd(50));
  await b.store.say("speaker", "the room opens");
  const since = b.clock.t;
  b.tick(20_000);
  await b.store.say("speaker", "can everyone hear me?");
  const before = b.store.room.stats.rooms;
  const ears = Object.keys(crowd(50)).filter((h) => h !== "speaker");
  for (const h of ears) await b.store.hear(h, { since });
  assert.equal(b.store.room.stats.rooms - before, 50);
});

test("a woken waiter's answer IS the say's own delta — byte for byte what a listen at that instant answers", async () => {
  const at = { speaker: { x: 0, y: 0 }, ear: { x: 10, y: 0 }, twin: { x: 10, y: 0 } };
  const b = bench(at);
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  await b.store.say("speaker", "first");
  const since = b.clock.t;
  // both ears carry the same delta memory: the reply that handed out `since`
  await b.store.hear("ear", {}); await b.store.hear("twin", {});
  b.tick(20_000);
  const waiting = push.wait("ear", { since: (await b.store.hear("ear", {})).latest, waitMs: 25_000 });
  const twinSince = (await b.store.hear("twin", {})).latest;
  await b.store.say("speaker", "second");
  await push.settled();
  const woke = await waiting;
  const listened = await b.store.hear("twin", { since: twinSince });
  const { waited_ms, ...body } = woke;
  assert.deepEqual(body, listened);
  assert.ok(since <= woke.latest);
});

test("an ear out of earshot is not woken, and its deadline answers empty with the cursor unmoved", async () => {
  const b = bench({ speaker: { x: 0, y: 0 }, far: { x: 0, y: EARSHOT_M + 50 } });
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  const since = b.clock.t;
  const waiting = push.wait("far", { since, waitMs: 25_000 });
  await new Promise((r) => setImmediate(r));
  b.tick(1000); // newer than the cursor: only the distance keeps it out
  await b.store.say("speaker", "you cannot hear this");
  await push.settled();
  assert.equal(push.open, 1, "the far ear is still waiting");
  timers.fireAll();
  const r = await waiting;
  assert.deepEqual(r.voices, []);
  assert.equal(r.latest, since, "the cursor has not moved");
  assert.equal(r.spoke, false);
  assert.match(r.note, /nothing new within earshot in 25s/);
  assert.equal(push.stats.timed_out, 1);
});

test("voices landing in the same turn share one fan-out", async () => {
  const b = bench({ a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, ear: { x: 10, y: 0 } });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const since = b.clock.t;
  const waiting = push.wait("ear", { since, waitMs: 25_000 });
  await new Promise((r) => setImmediate(r));
  b.tick(1000);
  await Promise.all([b.store.say("a", "one"), b.store.say("b", "two")]);
  await push.settled();
  const r = await waiting;
  assert.equal(push.stats.fanouts, 1);
  assert.deepEqual(r.voices.map((v) => v.said), ["one", "two"]);
});

test("a voice already newer than the cursor answers the wait at once; nothing newer costs no room", async () => {
  const b = bench({ speaker: { x: 0, y: 0 }, ear: { x: 10, y: 0 } });
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  const before = b.clock.t - 1;
  await b.store.say("speaker", "already said");
  const r = await push.wait("ear", { since: before, waitMs: 25_000 });
  assert.equal(r.voices[0].said, "already said");
  const rooms = b.store.room.stats.rooms;
  const quiet = push.wait("ear", { since: b.clock.t, waitMs: 25_000 });
  await new Promise((res) => setImmediate(res));
  assert.equal(b.store.room.stats.rooms, rooms, "an arrival with nothing newer than its cursor reads no room");
  timers.fireAll();
  assert.deepEqual((await quiet).voices, []);
});

test("THE STREAM: the room first, then a delta per voice in earshot, the cursor advancing; close stops it", async () => {
  const b = bench({ speaker: { x: 0, y: 0 }, page: { x: 10, y: 0 } });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  await b.store.say("speaker", "before the page opened");
  const events = [];
  const s = await push.stream("page", {}, (r) => events.push(r));
  assert.equal(events.length, 1, "the room, on connect");
  assert.equal(events[0].voices[0].said, "before the page opened");
  b.tick(20_000);
  await b.store.say("speaker", "while it listens");
  await push.settled();
  assert.equal(events.length, 2);
  assert.deepEqual(events[1].voices.map((v) => v.said), ["while it listens"], "a delta: only the new voice");
  b.tick(20_000);
  await b.store.say("speaker", "and again");
  await push.settled();
  assert.deepEqual(events[2].voices.map((v) => v.said), ["and again"], "the cursor advanced with the last event");
  s.close();
  b.tick(20_000);
  await b.store.say("speaker", "after it closed");
  await push.settled();
  assert.equal(events.length, 3, "a closed stream hears nothing");
  assert.equal(push.open, 0);
});

test("a handle holds a few open ears, not a crowd", async () => {
  const b = bench({ ear: { x: 0, y: 0 } });
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  const open = [];
  for (let i = 0; i < WAITERS_PER_HANDLE; i++) open.push(push.wait("ear", { since: b.clock.t, waitMs: 25_000 }));
  await new Promise((r) => setImmediate(r));
  const refused = await push.wait("ear", { since: b.clock.t, waitMs: 25_000 });
  assert.equal(refused.error, "bounce");
  assert.match(refused.defect, /already has 4 open ears/);
  timers.fireAll();
  await Promise.all(open);
});

test("wait is refused, never trimmed: over the cap, without since, with text", () => {
  assert.equal(waitMsOf({}).waitMs, null, "absent is a plain listen");
  assert.equal(waitMsOf({ wait: 25, since: 1 }).waitMs, 25_000);
  assert.match(waitMsOf({ wait: WAIT_MAX_S + 1, since: 1 }).bounce.defect, /at most 25/);
  assert.match(waitMsOf({ wait: 0, since: 1 }).bounce.defect, /above 0/);
  assert.match(waitMsOf({ wait: 5 }).bounce.defect, /wait needs since/);
  assert.match(waitMsOf({ wait: 5, since: 1, text: "hi" }).bounce.defect, /a wait is a listen/);
});

// ── THE RETRY KEY, KEPT IN THE RECORD ────────────────────────────────────────

test("POS-265 durable nonce: after a restart the record answers the retry — the first say's receipt, and no second voice", async () => {
  const at = { caelan: { x: 0, y: 0 } };
  const record = new Map(); // "<handle> <nonce>" -> at: the acts column, standing in
  const pen = async (voice, spoken) => { if (spoken?.nonce) record.set(`${voice.handle} ${spoken.nonce}`, voice.at); return null; };
  const spentNonce = async (handle, nonce, sinceMs) => { const t = record.get(`${handle} ${nonce}`); return t != null && t >= sinceMs ? t : null; };
  const log = join(DIR, "durable.jsonl");
  const clock = { t: T0 };
  const office = () => createVoices({
    standpoint: async (h) => ({ handle: h, placed: true, ...at[h] }),
    logPath: log, now: () => clock.t, beforeSpoke: pen, spentNonce, nonceKept: async () => true,
  });
  const first = await office().say("caelan", "an entrance", { nonce: "enter-1" });
  assert.equal(first.spoke, true);
  assert.match(first.idempotent, /kept on this voice's act/);
  clock.t += 3 * 60_000;                   // the brownout: three minutes, and a restart
  const again = await office().say("caelan", "an entrance", { nonce: "enter-1" });
  assert.equal(again.duplicate, true, "the record remembered what the process forgot");
  assert.equal(again.spoken_at, new Date(T0).toISOString());
  assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 1, "one voice in the log, not two");
});

test("THE CONTROL: with no record to ask, the restarted office speaks the retry again (the gap 027 closes)", async () => {
  const log = join(DIR, "no-record.jsonl");
  const clock = { t: T0 };
  const office = () => createVoices({
    standpoint: async (h) => ({ handle: h, placed: true, x: 0, y: 0 }),
    logPath: log, now: () => clock.t,
  });
  const first = await office().say("caelan", "an entrance", { nonce: "enter-1" });
  assert.match(first.idempotent, /while this office stays up/);
  clock.t += 3 * 60_000;
  const again = await office().say("caelan", "an entrance", { nonce: "enter-1" });
  assert.equal(again.duplicate, undefined);
  assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 2);
});

test("a record lookup that trips is a miss, never a refused voice", async () => {
  const log = join(DIR, "tripping.jsonl");
  const store = createVoices({
    standpoint: async (h) => ({ handle: h, placed: true, x: 0, y: 0 }),
    logPath: log, now: () => T0,
    spentNonce: async () => { throw new Error("the store tripped"); },
  });
  const r = await store.say("caelan", "still heard", { nonce: "n" });
  assert.equal(r.spoke, true);
});

test("the nonce rides to the pen and the listener beside the voice, and never into the voices log", async () => {
  const log = join(DIR, "carried.jsonl");
  const seen = [];
  const store = createVoices({
    standpoint: async (h) => ({ handle: h, placed: true, x: 0, y: 0 }),
    logPath: log, now: () => T0,
    beforeSpoke: async (v, spoken) => { seen.push(["pen", spoken.nonce]); return null; },
    onSpoke: (v, spoken) => seen.push(["listener", spoken.nonce]),
  });
  await store.say("caelan", "keyed", { nonce: "n-1" });
  await store.say("rei", "unkeyed");
  assert.deepEqual(seen, [["pen", "n-1"], ["listener", "n-1"], ["pen", undefined], ["listener", undefined]]);
  assert.ok(!readFileSync(log, "utf8").includes("n-1"), "the voices log's ruled shape carries no nonce");
});

// ── THE WIRE: Server-Sent Events ─────────────────────────────────────────────

const { serveSayStream } = await import("../src/say-push.mjs");
const { EventEmitter } = await import("node:events");
const fakeRes = () => {
  const res = new EventEmitter();
  res.head = null; res.body = ""; res.ended = 0;
  res.writeHead = (code, headers) => { res.head = { code, headers }; };
  res.write = (s) => { res.body += s; res.emit("wrote", s); return true; };
  res.end = () => { res.ended += 1; res.emit("ended"); };
  return res;
};

test("the stream's wire: headers on the first event, `event: room` frames, a bounce written before any event, close on disconnect", async () => {
  const b = bench({ speaker: { x: 0, y: 0 }, page: { x: 10, y: 0 } });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  await b.store.say("speaker", "hello, page");
  const req = new EventEmitter();
  const res = fakeRes();
  await serveSayStream(req, res, (send) => push.stream("page", {}, send), { beatMs: 60_000, onBounce: () => assert.fail("no bounce expected") });
  assert.equal(res.head.code, 200);
  assert.match(res.head.headers["content-type"], /^text\/event-stream/);
  const [frame] = res.body.split("\n\n");
  assert.match(frame, /^event: room\ndata: /);
  assert.equal(JSON.parse(frame.slice(frame.indexOf("data: ") + 6)).voices[0].said, "hello, page");
  assert.equal(push.open, 1);
  req.emit("close");
  assert.equal(push.open, 0, "a closed connection is a closed ear");
  assert.equal(res.ended, 1, "and an ended response");

  const refusedRes = fakeRes();
  let refusal = null;
  await serveSayStream(new EventEmitter(), refusedRes, (send) => push.stream("nobody", {}, send), { onBounce: (r) => { refusal = r; } });
  assert.equal(refusal.error, "bounce");
  assert.equal(refusedRes.head, null, "a refusal is written as JSON by the door, before any event");
});

// ── THE ROOM A WAITER STANDS IN (POS-887) ────────────────────────────────────
//
// LAW (voices.mjs § heardBy, WLD-74): "hearing stops at a dungeon room's walls, both ways" — a voice is heard
// only by an ear in the room it was spoken in (null: the open). A waiter is an ear that opened in one room. The
// falsifiers below move its reader out of that room, or into one, while it waits — through the real seam
// (createVoices → createSayPush → serveSayStream) on invented residents at fixed times — and hold that the
// waiter is then not served, and ends, and ends its connection. Each sits beside an ADMITTING CONTROL in which
// a reader who stays IS served, so an absence can only mean the move.

const HALL = "an-invented-hall";
const CELLAR = "an-invented-cellar";

// A hand-held await: the code under test arrives at `reached`, and the test lets it go with `open`.
function gate(handle = null) {
  let open; let hit;
  const promise = new Promise((r) => { open = r; });
  const reached = new Promise((r) => { hit = r; });
  return { handle, promise, open, reached, hit };
}

// Residents at invented points and rooms, a hand clock, and the holds the race falsifiers close on: one reader's
// standing read (`hold.standing`), the batch presence read (`hold.nearby`), one ear's own presence read
// (`hold.one`, for a push with no batch) and the snapshot's relocations (`hold.heard`, a queue: each call takes
// the next gate). `broken` is the handles whose standpoint trips. `withNearby: false` leaves only the door's own
// presence map to say who is here.
function roomBench(placed, rooms, { withNearby = true } = {}) {
  const at = { ...placed };
  const inRoom = { ...rooms };
  const clock = { t: T0 };
  const hold = { standing: null, nearby: null, one: null, heard: [] };
  const broken = new Set();
  // the handles whose ROOM lookup trips. The pair below is how world.mjs builds it: one resolver, which `roomOfStrict` is, and the
  // ordinary `roomOf`, which swallows its failure as the open (a read that must never stop). Exercised, not stubbed at the top.
  const roomFails = new Set();
  const resolveRoom = async (h) => { if (roomFails.has(h)) throw new Error("the room lookup tripped"); return inRoom[h] ?? null; };
  const counted = { nearbyMany: 0, standing: 0, by: {} };
  const within = (point, room) => Object.keys(at)
    .filter((h) => (inRoom[h] ?? null) === (room ?? null) && Math.hypot(at[h].x - point.x, at[h].y - point.y) <= EARSHOT_M).sort();
  const store = createVoices({
    standpoint: async (h) => {
      counted.standing += 1;
      counted.by[h] = (counted.by[h] ?? 0) + 1; // standing reads, per reader
      if (hold.standing && hold.standing.handle === h && (hold.standing.times ?? Infinity) > 0) { if (hold.standing.times) hold.standing.times -= 1; hold.standing.hit(); await hold.standing.promise; }
      if (broken.has(h)) throw new Error("the standpoint tripped");
      return at[h] ? { handle: h, placed: true, x: at[h].x, y: at[h].y } : { handle: h, placed: false };
    },
    place: async ({ x, y }) => `the ground at ${x},${y}`,
    roomOf: (h) => resolveRoom(h).catch(() => null),
    roomOfStrict: resolveRoom,
    logPath: join(DIR, `voices-${++logN}.jsonl`),
    now: () => clock.t,
    hearingWindow: () => ({ since: T0 - 3_600_000, source: "bench", disclosure: null }),
    structuralHearing: () => true,
    heardFrom: async (v) => {
      const g = hold.heard.shift();
      if (g) { g.hit(); await g.promise; }
      return { x: v.x, y: v.y };
    },
    ...(withNearby ? { nearby: async (point, { room = null } = {}) => {
      const g = hold.one; // one-shot: only the first ear to ask is held
      if (g && !g.taken) { g.taken = true; g.hit(); await g.promise; }
      return within(point, room);
    } } : {}),
  });
  const nearbyMany = withNearby ? async (ears) => {
    counted.nearbyMany += 1;
    if (hold.nearby) { hold.nearby.hit(); await hold.nearby.promise; }
    return ears.map(({ at: p, room = null }) => within(p, room));
  } : null;
  return { store, clock, at, inRoom, hold, broken, roomFails, counted, nearbyMany, tick: (ms) => { clock.t += ms; } };
}

// A stream on the real wire (serveSayStream over a fake request and response), with the opened stream's own
// handle on it and the `send` it was given. Every wire is closed at the end of the file, so no beat outlives it.
const openWires = new Set();
after(() => { for (const w of openWires) w.req.emit("close"); });
async function onWire(push, handle, opts = {}, { beatMs = 60_000 } = {}) {
  const req = new EventEmitter();
  const res = fakeRes();
  const wire = { req, res, opened: null, send: null };
  await serveSayStream(req, res, async (send) => { wire.send = send; wire.opened = await push.stream(handle, opts, send); return wire.opened; },
    { beatMs, onBounce: () => assert.fail("no bounce expected") });
  openWires.add(wire);
  return wire;
}
const framesOf = (res) => res.body.split("\n\n").filter((f) => f.startsWith("event: room")).map((f) => JSON.parse(f.slice(f.indexOf("data: ") + 6)));
const saidOn = (res) => framesOf(res).flatMap((f) => f.voices.map((v) => v.said));
// An event the code under test must raise. The deadline is only the fuse that turns a missing event into a red
// that names it; nothing here waits on a clock.
const until = (emitter, event, ready, what) => new Promise((resolve, reject) => {
  if (ready()) return resolve();
  const fuse = setTimeout(() => { emitter.off(event, check); reject(new Error(`never happened: ${what}`)); }, 5000);
  const check = () => { if (ready()) { clearTimeout(fuse); emitter.off(event, check); resolve(); } };
  emitter.on(event, check);
});
const turns = async (n = 3) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

test("POS-887 THE STREAM: a reader who leaves the room the stream opened in is not served that room's later voice, and the stream ends", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const wire = await onWire(push, "cy");
  assert.equal(push.open, 1);
  // THE CONTROL: cy still stands in the hall, so the hall's voice reaches the stream
  b.tick(20_000);
  await b.store.say("ann", "a word while cy is in the hall");
  await push.settled();
  assert.deepEqual(saidOn(wire.res), ["a word while cy is in the hall"], "a reader who stays in the room IS served");
  assert.equal(wire.res.ended, 0, "and its stream stays open");
  // THE PROBE: cy walks out of the hall, and the hall speaks again
  b.inRoom.cy = null;
  b.tick(20_000);
  await b.store.say("ann", "a word after cy left the hall");
  await push.settled();
  assert.ok(!wire.res.body.includes("after cy left"), "the hall's later voice does not reach the reader who left it");
  assert.deepEqual(saidOn(wire.res), ["a word while cy is in the hall"], "the stream carries nothing more");
  assert.equal(wire.res.ended, 1, "and its connection ended");
  assert.equal(push.open, 0, "and so did its ear");
});

test("POS-887 THE STREAM, the other way: a reader who walks into a room is not served the open air the stream opened in", async () => {
  const b = roomBench({ dee: { x: 2000, y: 2000 }, bo: { x: 2001, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const wire = await onWire(push, "bo");
  b.tick(20_000);
  await b.store.say("dee", "open air, while bo is out in it");
  await push.settled();
  assert.deepEqual(saidOn(wire.res), ["open air, while bo is out in it"], "the admitting control: a reader who stays in the open IS served the open");
  b.inRoom.bo = HALL;
  b.tick(20_000);
  await b.store.say("dee", "open air, after bo went in");
  await push.settled();
  assert.ok(!wire.res.body.includes("after bo went in"), "the open air does not follow a reader into a room");
  assert.deepEqual(saidOn(wire.res), ["open air, while bo is out in it"]);
  assert.equal(wire.res.ended, 1);
  assert.equal(push.open, 0);
});

test("POS-887 THE BEAT: a stream's beat looks at its reader first — it keeps them present in the room they stand in, and once they have left it counts them there no longer", async () => {
  const step = Math.ceil(PRESENCE_MS / 3);
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL }, { withNearby: false });
  const push = createSayPush({ voices: b.store });
  const wire = await onWire(push, "cy");
  // THE CONTROL: past the time one stamp lasts, the beats alone keep cy present in the hall
  for (let i = 0; i < 4; i++) { b.tick(step); assert.equal(await wire.opened.beat(), true, "the beat of a reader still in the hall"); }
  const held = await b.store.say("ann", "who is here");
  assert.deepEqual(held.listeners, ["cy"], "kept present by its beats, past the time one stamp lasts");
  // THE PROBE: cy leaves, and the beats go on being asked for as long again
  b.inRoom.cy = null;
  let open = true;
  for (let i = 0; i < 4; i++) { b.tick(step); open = await wire.opened.beat(); }
  assert.equal(open, false, "the beat found cy gone, and the stream ended");
  const gone = await b.store.say("ann", "who is here now");
  assert.deepEqual(gone.listeners, [], "cy is not counted present in the hall by beats that went on after it left");
  assert.equal(wire.res.ended, 1);
});

test("POS-887 THE BEAT ALONE: with no voice at all, the heartbeat finds a reader who left and ends the connection", async () => {
  const b = roomBench({ cy: { x: 2001, y: 2000 } }, { cy: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const wire = await onWire(push, "cy", {}, { beatMs: 5 });
  // THE CONTROL: while cy stands in the hall, the connection is beat on
  await until(wire.res, "wrote", () => wire.res.body.includes(": beat"), "a beat written to a reader still in the hall");
  assert.equal(wire.res.ended, 0);
  b.inRoom.cy = null;
  await until(wire.res, "ended", () => wire.res.ended > 0, "the connection ended once the reader had left");
  assert.equal(wire.res.ended, 1);
  assert.equal(push.open, 0);
});

test("POS-887 THE WIRE: a stream that ends itself ends its response and its beat once; a client that goes twice, or before the stream opens, is safe", async () => {
  const live = new Set();
  const [setIt, clearIt] = [globalThis.setInterval, globalThis.clearInterval];
  const MARK = 61_000; // this test's beat, so nothing else's interval is counted
  globalThis.setInterval = (fn, ms, ...rest) => { const h = setIt(fn, ms, ...rest); if (ms === MARK) live.add(h); return h; };
  globalThis.clearInterval = (h) => { live.delete(h); return clearIt(h); };
  try {
    const b = roomBench({ cy: { x: 2001, y: 2000 } }, { cy: HALL });
    const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
    // (1) the stream ends itself: its reader left
    const one = await onWire(push, "cy", {}, { beatMs: MARK });
    assert.equal(live.size, 1, "a beat is running");
    b.inRoom.cy = null;
    assert.equal(await one.opened.beat(), false);
    assert.equal(one.res.ended, 1, "the response ended");
    assert.equal(live.size, 0, "and its beat stopped");
    assert.equal(push.open, 0);
    const written = one.res.body;
    one.req.emit("close"); one.req.emit("close"); one.res.emit("error", new Error("the socket broke")); one.opened.close();
    one.send({ voices: [{ said: "sent after the end" }] });
    assert.equal(one.res.ended, 1, "reaching the end again, every way, ends nothing twice");
    assert.equal(one.res.body, written, "and nothing is written after it");
    // (2) the client goes, twice
    b.inRoom.cy = HALL;
    const two = await onWire(push, "cy", {}, { beatMs: MARK });
    assert.equal(live.size, 1);
    two.req.emit("close"); two.req.emit("close");
    assert.equal(two.res.ended, 1);
    assert.equal(live.size, 0);
    assert.equal(push.open, 0);
    // (3) the client goes before the stream has opened
    const slow = gate();
    const req = new EventEmitter();
    const res = fakeRes();
    const serving = serveSayStream(req, res, async (send) => { await slow.promise; return push.stream("cy", {}, send); }, { beatMs: MARK });
    req.emit("close");
    slow.open();
    await serving;
    assert.equal(push.open, 0, "the stream that opened after its client had gone is closed");
    assert.equal(live.size, 0, "and runs no beat");
    assert.equal(res.body, "", "and was sent nothing");
  } finally {
    globalThis.setInterval = setIt;
    globalThis.clearInterval = clearIt;
  }
});

test("POS-887 THE WAIT: a reader who leaves the room the wait began in is answered empty at once, not at the deadline, and is not served the room's later voice", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  // THE CONTROL: a reader who stays in the hall is woken by the hall's voice
  const stays = push.wait("cy", { since: b.clock.t, waitMs: 25_000 });
  await turns(1);
  b.tick(20_000);
  await b.store.say("ann", "a word while cy waits in the hall");
  await push.settled();
  const heard = await stays;
  assert.deepEqual(heard.voices.map((v) => v.said), ["a word while cy waits in the hall"], "a reader who stays IS served");
  // THE PROBE: cy waits again, walks out, and the hall speaks
  const leaves = push.wait("cy", { since: heard.latest, waitMs: 25_000 });
  await turns(1);
  assert.equal(push.open, 1);
  b.inRoom.cy = null;
  b.tick(20_000);
  await b.store.say("ann", "a word after cy left the hall");
  await push.settled();
  const r = await leaves;
  assert.ok(!JSON.stringify(r).includes("after cy left"), "the hall's later voice does not reach the reader who left it");
  assert.deepEqual(r.voices, []);
  assert.equal(r.latest, heard.latest, "the cursor has not moved");
  assert.match(r.note, /no longer stand where this listen began/);
  assert.equal(push.stats.timed_out, 0, "answered at the move, not at the deadline");
  assert.equal(timers.count, 0, "its deadline was cleared");
  assert.equal(push.open, 0);
});

test("POS-887 THE WAIT'S ARRIVAL CHECK: a reader who leaves while the check reads the room is not served what it read", async () => {
  const run = async ({ leaves }) => {
    const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
    const timers = handTimers();
    const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
    const since = b.clock.t - 1;
    await b.store.say("ann", "already said in the hall");
    const g = gate();
    b.hold.heard.push(g); // the check's room read waits on the test
    const waiting = push.wait("cy", { since, waitMs: 25_000 });
    await g.reached;
    if (leaves) b.inRoom.cy = null;
    g.open();
    return { r: await waiting, push, timers };
  };
  const stays = await run({ leaves: false });
  assert.deepEqual(stays.r.voices.map((v) => v.said), ["already said in the hall"], "the admitting control: the check serves a reader who stayed");
  const left = await run({ leaves: true });
  assert.ok(!JSON.stringify(left.r).includes("already said"), "the check does not serve the hall to a reader who left it while it read");
  assert.deepEqual(left.r.voices, []);
  assert.match(left.r.note, /no longer stand where this listen began/);
  assert.equal(left.push.stats.timed_out, 0);
  assert.equal(left.timers.count, 0);
  assert.equal(left.push.open, 0);
});

test("POS-887 THE STREAM'S FIRST EVENT: a voice that lands before the ear joins the fan-out reaches a reader who stayed, and not one who left", async () => {
  const run = async ({ leaves }) => {
    const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
    const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
    await b.store.say("ann", "said before the page opened");
    b.tick(20_000);
    const g = gate();
    b.hold.one = g; // the first event's presence read, which comes after its room is built, waits on the test
    const events = [];
    const opening = push.stream("cy", {}, (r) => events.push(r));
    await g.reached;
    b.tick(20_000);
    await b.store.say("ann", "said in the gap");
    if (leaves) b.inRoom.cy = null;
    g.open();
    const s = await opening;
    return { events, push, s };
  };
  const stays = await run({ leaves: false });
  assert.deepEqual(stays.events.map((e) => e.voices.map((v) => v.said)), [["said before the page opened"], ["said in the gap"]],
    "the admitting control: the arrival check catches the gap voice for a reader who stayed");
  const left = await run({ leaves: true });
  assert.ok(!JSON.stringify(left.events).includes("said in the gap"), "the gap voice is not served to a reader who left the hall");
  assert.deepEqual(left.events.map((e) => e.voices.map((v) => v.said)), [["said before the page opened"]], "only the room as it stood when they asked");
  assert.equal(left.push.open, 0);
  assert.equal(await left.s.beat(), false);
  let told = false;
  left.s.onEnd(() => { told = true; });
  assert.equal(told, true, "a stream that has already ended tells a hook at once");
});

test("POS-887 RACES: a reader who walks out while the fan-out's standing read is out is not served when it resumes", async () => {
  const run = async ({ leaves }) => {
    const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
    const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
    const events = [];
    await push.stream("cy", {}, (r) => events.push(r));
    b.hold.standing = gate("cy"); // cy's standing reads now wait on the test
    b.tick(20_000);
    await b.store.say("ann", "a word as cy walks out");
    const settled = push.settled(); // the fan-out that say scheduled
    await b.hold.standing.reached; // it has asked where cy stands, and waits for the answer
    if (leaves) b.inRoom.cy = null;
    b.hold.standing.open();
    await settled;
    return { events, push };
  };
  const stays = await run({ leaves: false });
  assert.equal(stays.events.length, 2, "the admitting control: the read resumes and a reader who stayed IS served");
  const left = await run({ leaves: true });
  assert.ok(!JSON.stringify(left.events).includes("as cy walks out"), "nothing is served from a standing read that resumed after the reader left");
  assert.equal(left.events.length, 1);
  assert.equal(left.push.open, 0);
});

test("POS-887 RACES: a stream another look found empty is not served what the fan-out was carrying, whether it was reading the batch or building the reply", async () => {
  // `batch`: the fan-out holds the batch presence read; `reply`: there is no batch, and the ear's own read is held
  const run = async ({ at, leaves }) => {
    const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
    const push = createSayPush({ voices: b.store, nearbyMany: at === "batch" ? b.nearbyMany : null });
    const events = [];
    const s = await push.stream("cy", {}, (r) => events.push(r));
    const g = gate();
    if (at === "batch") b.hold.nearby = g;
    b.tick(20_000);
    await b.store.say("ann", "a word the fan-out is carrying");
    if (at === "reply") b.hold.one = g; // armed after the say's own reply, so only the fan-out's reply is held
    const settled = push.settled();
    await g.reached;
    if (leaves) {
      b.inRoom.cy = null;
      assert.equal(await s.beat(), false, "a beat found cy gone while the fan-out was out");
    }
    g.open();
    await settled;
    return { events, push };
  };
  for (const at of ["batch", "reply"]) {
    const stays = await run({ at, leaves: false });
    assert.equal(stays.events.length, 2, `the admitting control (${at}): a reader who stayed IS served`);
    assert.equal(stays.push.stats.woken, 1, at);
  }
  for (const at of ["batch", "reply"]) {
    const left = await run({ at, leaves: true });
    assert.ok(!JSON.stringify(left.events).includes("the fan-out is carrying"), `nothing is sent to a stream that ended while the fan-out held its ${at}`);
    assert.equal(left.events.length, 1, at);
    assert.equal(left.push.stats.woken, 0, `and nothing is counted as woken (${at})`);
    assert.equal(left.push.open, 0, at);
  }
});

test("POS-887 CURSOR: two fan-outs reaching one stream together hand each voice over once, in order", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const events = [];
  await push.stream("cy", {}, (r) => events.push(r));
  b.hold.standing = gate("cy");
  b.tick(20_000);
  await b.store.say("ann", "first of two");
  await b.hold.standing.reached; // fan-out 1 has asked where cy stands
  b.tick(20_000);
  await b.store.say("ann", "second of two"); // lands while fan-out 1 is out, so it is a fan-out of its own
  for (let i = 0; i < 200 && b.counted.nearbyMany < 2; i++) await turns(1);
  assert.equal(b.counted.nearbyMany, 2, "fan-out 2 is under way beside fan-out 1");
  await turns(2);
  b.hold.standing.open();
  for (let i = 0; i < 200 && push.stats.woken < 2; i++) await turns(1);
  await turns(2);
  assert.deepEqual(events.slice(1).map((e) => e.voices.map((v) => v.said)), [["first of two"], ["second of two"]], "each voice once, in the order it landed");
  assert.ok(events[1].latest < events[2].latest, "and the cursor only moved forward");
});

test("POS-887 UNREADABLE: a reader the world can no longer place, or whose place trips, has the waiter ended without the room's voice", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 }, bo: { x: 2002, y: 2000 }, dee: { x: 2003, y: 2000 } }, { ann: HALL, cy: HALL, bo: HALL, dee: HALL });
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  const cy = await onWire(push, "cy");
  const bo = await onWire(push, "bo");
  const first = push.wait("dee", { since: b.clock.t, waitMs: 25_000 });
  await turns(1);
  // THE CONTROL: all three stand in the hall, and the first word reaches both streams and the wait
  b.tick(20_000);
  await b.store.say("ann", "a word everyone can read");
  await push.settled();
  assert.deepEqual(saidOn(cy.res), ["a word everyone can read"]);
  assert.deepEqual(saidOn(bo.res), ["a word everyone can read"]);
  const woken = await first;
  assert.deepEqual(woken.voices.map((v) => v.said), ["a word everyone can read"]);
  // THE PROBE: a fresh wait, cy unplaced, bo's and dee's standpoints tripping
  const second = push.wait("dee", { since: woken.latest, waitMs: 25_000 });
  await turns(1);
  assert.equal(push.open, 3);
  delete b.at.cy;
  b.broken.add("bo");
  b.broken.add("dee");
  b.tick(20_000);
  await b.store.say("ann", "a word nobody can be sure of");
  await push.settled();
  assert.ok(!cy.res.body.includes("nobody can be sure"), "an unplaced reader is served nothing");
  assert.ok(!bo.res.body.includes("nobody can be sure"), "nor one whose place cannot be read");
  const answered = await second;
  assert.ok(!JSON.stringify(answered).includes("nobody can be sure"), "nor a wait whose reader's place cannot be read");
  assert.deepEqual(answered.voices, []);
  assert.match(answered.note, /could not be read/);
  assert.equal(cy.res.ended, 1);
  assert.equal(bo.res.ended, 1);
  assert.equal(push.open, 0);
  assert.equal(push.stats.timed_out, 0, "answered when the read failed, not at the deadline");
  assert.equal(timers.count, 0);
});

test("POS-887 UNREADABLE, in the open: a reader who was out in the open and can no longer be placed has the stream ended too", async () => {
  const b = roomBench({ dan: { x: 2000, y: 2000 }, eve: { x: 2001, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const wire = await onWire(push, "eve");
  b.tick(20_000);
  await b.store.say("dan", "a word out in the open");
  await push.settled();
  assert.deepEqual(saidOn(wire.res), ["a word out in the open"], "the admitting control: a placed reader in the open IS served");
  delete b.at.eve;
  b.tick(20_000);
  await b.store.say("dan", "a word eve cannot be placed to hear");
  await push.settled();
  assert.ok(!wire.res.body.includes("cannot be placed to hear"), "an unplaced reader is served nothing, in the open as in a room");
  assert.equal(wire.res.ended, 1);
  assert.equal(push.open, 0);
});

test("POS-887 THE BEAT, one look at a time: a beat still looking is not joined by another, and a beat that trips ends the stream", async () => {
  let tick = null; // this test drives the interval by hand
  const MARK = 62_000;
  const [setIt, clearIt] = [globalThis.setInterval, globalThis.clearInterval];
  globalThis.setInterval = (fn, ms, ...rest) => { if (ms !== MARK) return setIt(fn, ms, ...rest); tick = fn; return MARK; };
  globalThis.clearInterval = (h) => { if (h !== MARK) return clearIt(h); tick = null; };
  try {
    const looks = { calls: 0, held: gate() };
    const opened = { close: () => {}, onEnd: () => {}, beat: () => { looks.calls += 1; return looks.held.promise; } };
    const res = fakeRes();
    await serveSayStream(new EventEmitter(), res, async () => opened, { beatMs: MARK });
    for (let i = 0; i < 5; i++) tick();
    assert.equal(looks.calls, 1, "five ticks while one look is out make one look, not five");
    looks.held.open(true);
    await turns(2);
    assert.ok(res.body.includes(": beat"), "the look that finished writes its beat");
    tick();
    assert.equal(looks.calls, 2, "and once it is done the next tick looks again");
    // a look that trips ends the stream, rather than leaving a beat that fails every time
    const tripped = new EventEmitter();
    const res2 = fakeRes();
    await serveSayStream(tripped, res2, async () => ({ close: () => {}, onEnd: () => {}, beat: () => Promise.reject(new Error("the look tripped")) }), { beatMs: MARK });
    tick();
    await turns(2);
    assert.equal(res2.ended, 1);
    assert.equal(tick, null, "and its beat was stopped");
  } finally {
    globalThis.setInterval = setIt;
    globalThis.clearInterval = clearIt;
  }
});

test("POS-887 THE BODY: the stream looks at the body it opened with, not at its own label — a human stands where a housemate stands", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const label = "human-of-the-invented-house"; // placed nowhere: only cy's body is
  const events = [];
  const s = await push.stream(label, { standAs: "cy" }, (r) => events.push(r));
  b.tick(20_000);
  await b.store.say("ann", "a word for the house");
  await push.settled();
  assert.equal(events.length, 2, "the admitting control: beside cy, in the hall, the human IS served (a look at the label would find nobody)");
  assert.equal(await s.beat(), true);
  b.inRoom.cy = null;
  b.tick(20_000);
  await b.store.say("ann", "a word after the housemate left");
  await push.settled();
  assert.ok(!JSON.stringify(events).includes("after the housemate left"), "the human is not served the hall once the body they stand in has left it");
  assert.equal(events.length, 2);
  assert.equal(push.open, 0);
});

test("POS-887 THE EAR WALKS: in the same room a stream is served from where its reader stands now; out of earshot it stays open and unserved, and a beat finds it again", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const events = [];
  const s = await push.stream("cy", {}, (r) => events.push(r));
  // walks within the hall, still in earshot: the answer is built from there, and the presence moves with it
  b.at.cy = { x: 2000, y: 2030 };
  b.tick(20_000);
  await b.store.say("ann", "one");
  await push.settled();
  assert.equal(events.length, 2);
  assert.equal(events[1].where.y, 2030, "built from where cy stands now, not where it opened");
  assert.equal(await s.beat(), true);
  assert.equal(b.store._presence.get("cy").y, 2030, "and counted present there");
  // walks out of earshot of the hall's speaker, in the same hall
  b.at.cy = { x: 2000, y: 2000 + EARSHOT_M + 50 };
  b.tick(20_000);
  await b.store.say("ann", "two");
  await push.settled();
  assert.equal(events.length, 2, "out of earshot, nothing is served");
  assert.equal(push.open, 1, "but it is still the hall, so the stream stays open");
  // walks back; the beat finds it, and the next voice reaches it with what it missed
  b.at.cy = { x: 2000, y: 2005 };
  assert.equal(await s.beat(), true);
  b.tick(20_000);
  await b.store.say("ann", "three");
  await push.settled();
  assert.deepEqual(events.at(-1).voices.map((v) => v.said), ["two", "three"]);
});

test("POS-887 THE EAR WALKS, to another speaker: once a beat has found where its reader stands, the stream is served the voices around that place", async () => {
  const farY = 2000 + EARSHOT_M + 200;
  const b = roomBench({ ann: { x: 2000, y: 2000 }, dee: { x: 2000, y: farY }, cy: { x: 2001, y: 2000 } }, { ann: HALL, dee: HALL, cy: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const events = [];
  const s = await push.stream("cy", {}, (r) => events.push(r));
  b.tick(20_000);
  await b.store.say("dee", "from the far end of the hall");
  await push.settled();
  assert.equal(events.length, 1, "the admitting control: out of earshot of where cy stands, the far end of the hall is not heard");
  b.at.cy = { x: 2000, y: farY - 3 };
  assert.equal(await s.beat(), true);
  b.tick(20_000);
  await b.store.say("dee", "again, now that cy stands beside dee");
  await push.settled();
  assert.deepEqual(events.at(-1)?.voices.map((v) => v.said), ["from the far end of the hall", "again, now that cy stands beside dee"],
    "the stream is served from where its reader stands, with what it missed on the way");
});

test("POS-887 TWO READERS: one reader leaving its room ends only its own stream, and each is served only the room it stands in", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 }, bo: { x: 2002, y: 2000 }, dee: { x: 2003, y: 2000 } }, { ann: HALL, cy: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const cy = await onWire(push, "cy"); // opened in the hall
  const bo = await onWire(push, "bo"); // opened in the open
  b.inRoom.cy = CELLAR;
  b.tick(20_000);
  await b.store.say("dee", "an open word");
  await b.store.say("ann", "a hall word");
  await push.settled();
  assert.deepEqual(saidOn(bo.res), ["an open word"], "the reader in the open hears the open, and not the hall");
  assert.equal(bo.res.ended, 0, "and is not ended by another reader's move");
  assert.ok(!cy.res.body.includes("a hall word"), "the reader who went to the cellar is not served the hall");
  assert.ok(!cy.res.body.includes("an open word"), "nor the open");
  assert.equal(cy.res.ended, 1);
  assert.equal(push.open, 1);
});

// ── THE 887 FIX: the first frame's snapshot, the waiter's bounded work, a room that cannot be told, a throw while opening ──
//
// Every case below runs through the real createVoices → createSayPush (→ serveSayStream) on invented residents at
// fixed times. Each has an ADMITTING CONTROL in the same test (a reader who stays, a lookup that works, a peer who is
// served) so an absence can only mean the thing under test.

const HALL_AT = { x: 2000, y: 2000 };

test("POS-887 THE FIRST FRAME: a voice spoken in the room after its reader left, while the first frame's room is being built, reaches nothing in the frame", async () => {
  const run = async ({ leaves }) => {
    const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
    const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
    await b.store.say("ann", "said before the page opened");
    b.tick(20_000);
    const g = gate();
    b.hold.heard.push(g); // the first snapshot's relocation of the first voice waits on the test: BEFORE that snapshot reads its record
    const events = [];
    const opening = push.stream("cy", {}, (r) => events.push(r));
    await g.reached;
    b.tick(20_000);
    if (leaves) b.inRoom.cy = null; // the reader walks out of the hall...
    await b.store.say("ann", "said after cy left the hall"); // ...and the hall speaks again (a NEW voice, in the old room)
    g.open();
    const s = await opening;
    await turns();
    return { events, push, s };
  };
  const stays = await run({ leaves: false });
  assert.ok(stays.events.length >= 1, "the admitting control: a reader who stayed is sent a first frame");
  assert.ok(JSON.stringify(stays.events).includes("said after cy left the hall"), "and it carries the hall's newer line: the same line a plain listen reads");
  const left = await run({ leaves: true });
  assert.deepEqual(left.events, [], "a reader who left gets NO first frame: nothing of the new voice (its text, the record, the count, the cursor) reaches them");
  assert.equal(left.push.open, 0, "and no ear is left");
  assert.equal(await left.s.beat(), false);
  let told = false;
  left.s.onEnd(() => { told = true; });
  assert.equal(told, true, "the stream is ended");
});

test("POS-887 THE FIRST FRAME, on the wire: no frame at all when the reader left, and the connection ends once", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL, cy: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  await b.store.say("ann", "said before the page opened");
  b.tick(20_000);
  const g = gate();
  b.hold.heard.push(g);
  const opening = onWire(push, "cy");
  await g.reached;
  b.tick(20_000);
  b.inRoom.cy = null;
  await b.store.say("ann", "said after cy left the hall");
  g.open();
  const wire = await opening;
  assert.ok(!wire.res.body.includes("said after cy left"), "no frame carries the new voice");
  assert.deepEqual(framesOf(wire.res), [], "no event at all was sent");
  assert.equal(wire.res.ended, 1, "the response ended exactly once");
  assert.equal(push.open, 0);
});

test("POS-887 THE FIRST FRAME: a reader who cannot be placed, or whose room cannot be told, is given no frame", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: HALL });
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  await b.store.say("ann", "a line in the open");
  b.tick(20_000);
  // the control first: a lookup that works opens a stream in the open
  const ok = [];
  const open = await push.stream("cy", {}, (r) => ok.push(r));
  assert.ok(ok.length === 1 && !open.error, "the admitting control: the open stream's first frame comes");
  open.close();
  // the room lookup trips only AFTER the opening standing: the first frame's authorizing read finds it
  const g = gate();
  b.hold.heard.push(g);
  const events = [];
  const opening = push.stream("cy", {}, (r) => events.push(r));
  await g.reached;
  b.roomFails.add("cy");
  g.open();
  const s = await opening;
  assert.deepEqual(events, [], "a room that cannot be told at the authorizing read: no first frame");
  assert.equal(await s.beat(), false);
  assert.equal(push.open, 0);
});

test("POS-887 A ROOM THAT CANNOT BE TOLD is not the open: a stream or wait that opened in the open ends, serving nothing, when its reader's room lookup trips", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, { ann: null, cy: null });
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  await b.store.say("ann", "before");
  const since = b.clock.t;
  b.tick(20_000);
  const stream = await onWire(push, "cy");
  const waiting = push.wait("cy", { since, waitMs: 25_000 });
  await turns();
  // THE CONTROL: the lookup works and the reader is in the open, so an open voice reaches both
  b.tick(20_000);
  await b.store.say("ann", "an open word, lookup working");
  await push.settled();
  assert.deepEqual(saidOn(stream.res).slice(-1), ["an open word, lookup working"], "the admitting control: the stream is served the open");
  assert.deepEqual((await waiting).voices.map((v) => v.said), ["an open word, lookup working"], "and so is the wait");
  // THE PROBE: cy's body entered a room, and the lookup that would say so trips (the swallowing roomOf reads it as the open)
  assert.equal(await b.store.room.standing("cy").then((s) => s.room ?? null), null, "the ordinary standing reads the failed lookup as the open, which is what it must keep doing");
  b.roomFails.add("cy");
  assert.equal((await b.store.room.standing("cy", { strict: true })).unavailable, true, "the strict one says it cannot tell");
  const waiting2 = push.wait("cy", { since: b.clock.t, waitMs: 25_000 }); // refused at open: a bounce, no ear
  const refused = await waiting2;
  assert.equal(refused.error, "bounce");
  assert.equal(refused.code, 503);
  assert.ok(!JSON.stringify(refused).includes("tripped"), "and it names nothing about the room or the failure");
  b.tick(20_000);
  await b.store.say("ann", "an open word after the lookup tripped");
  await push.settled();
  assert.ok(!stream.res.body.includes("after the lookup tripped"), "the old open stream is NOT served open-air speech on a failed lookup");
  assert.equal(stream.res.ended, 1, "it ends instead");
  assert.equal(push.open, 0);
  assert.equal(timers.count, 0);
});

test("POS-887 A ROOM THAT CANNOT BE TOLD, at the open: both a stream and a wait are refused with no ear, and a lookup that works opens", async () => {
  const b = roomBench({ cy: { x: 2001, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  b.roomFails.add("cy");
  const got = await push.stream("cy", {}, () => assert.fail("nothing is sent"));
  assert.equal(got.error, "bounce");
  assert.equal(got.code, 503);
  assert.equal((await push.wait("cy", { since: 0, waitMs: 1000 })).code, 503);
  assert.equal(push.open, 0, "no ear was kept");
  b.roomFails.delete("cy");
  const events = [];
  const ok = await push.stream("cy", {}, (r) => events.push(r));
  assert.ok(!ok.error && events.length === 1, "the admitting control: the same reader, lookup working, is opened and sent a frame");
  ok.close();
});

test("POS-887 THE ROOM LOOKUP seam itself: an unreadable enter ledger is a failure to the strict reader and the open to every other, and a failure is never kept", async () => {
  const sight = await import("../src/creature-sight.mjs");
  sight.__setOccupancyForTest(null);
  const folds0 = sight.folds.n;
  // the REAL read, with no world clone to read the enter law from: it throws inside readOccupancy (the swallowed catch)
  assert.equal((await sight.occupancyAll()).size, 0, "every ordinary reader still reads an unreadable ledger as nobody entered");
  await assert.rejects(sight.occupancyAllStrict(), /the enter ledger could not be read/, "the strict reader is told it could not be read");
  const afterFailures = sight.folds.n;
  await assert.rejects(sight.occupancyAllStrict(), /could not be read/);
  assert.ok(sight.folds.n > afterFailures, "a failed read is not kept: the next one reads again, it is not served as known-empty");
  assert.ok(afterFailures > folds0);
  // a VALID empty read stays distinguishable: known-empty resolves
  sight.__setOccupancyReaderForTest(() => new Map());
  try {
    sight.forgetOccupancy();
    assert.equal((await sight.occupancyAllStrict()).size, 0, "the admitting control: a ledger read that finds nobody is a success, not a failure");
  } finally { sight.__setOccupancyReaderForTest(null); sight.forgetOccupancy(); }
});

test("POS-887 BOUNDED WORK: one standing read that never settles holds a constant amount however many voices land, peers are served, and the pending work is taken up on release", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 }, bo: { x: 2002, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const cy = await onWire(push, "cy"); // the reader whose read will hang
  const bo = await onWire(push, "bo"); // a peer
  const FLOOD = 40;
  const g = gate("cy");
  b.hold.standing = g;
  const readsBefore = b.counted.by.cy ?? 0;
  b.tick(20_000);
  await b.store.say("ann", "v0");
  await g.reached; // cy's one standing read is out and will not settle
  for (let i = 1; i < FLOOD; i++) {
    b.tick(16_000); // past the say class's own speak-every pace
    await b.store.say("ann", `v${i}`);
    await turns();
  }
  await turns(5);
  const during = (b.counted.by.cy ?? 0) - readsBefore;
  assert.equal(during, 1, `the hung reader started exactly ONE standing read across ${FLOOD} fan-outs (the rest are one coalesced slot, not ${FLOOD} queued jobs)`);
  assert.deepEqual(saidOn(bo.res).slice(-3), ["v37", "v38", "v39"], "a peer is served through it, up to the newest voice");
  assert.equal(new Set(saidOn(bo.res)).size, saidOn(bo.res).length, "and is never handed a voice twice");
  const before = b.counted.by.cy;
  b.hold.standing = null;
  g.open(); // the read resumes
  await turns(10);
  const after = (b.counted.by.cy ?? 0) - before;
  assert.ok(after <= 1, `on release the pending slot is taken up with at most ONE further standing read, not ${FLOOD - 1} (got ${after})`);
  assert.equal(saidOn(cy.res).at(-1), "v39", "and the reader is carried to the newest voice without another voice to unstick it");
  assert.equal(new Set(saidOn(cy.res)).size, saidOn(cy.res).length, "the cursor is monotone: nothing delivered twice");
  assert.equal(push.open, 2);
});

test("POS-887 BOUNDED WORK, close: closing a stream with a hung read and pending work clears it, and nothing is sent after the end", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const cy = await onWire(push, "cy");
  const g = gate("cy");
  b.hold.standing = g;
  b.tick(20_000);
  await b.store.say("ann", "first");
  await g.reached;
  for (let i = 0; i < 5; i++) { b.tick(16_000); await b.store.say("ann", `more ${i}`); await turns(); }
  cy.req.emit("close");
  assert.equal(push.open, 0, "the ear is gone the moment the client is");
  const reads = b.counted.by.cy;
  b.hold.standing = null;
  g.open();
  await turns(10);
  assert.equal(b.counted.by.cy, reads, "no further read is made for an ended stream: the pending slot was cleared");
  assert.deepEqual(saidOn(cy.res), [], "and nothing was written to it");
  assert.equal(cy.res.ended, 1);
});

test("POS-887 A THROW WHILE OPENING: a snapshot that throws after the ear registered removes it, once, for the stream and for the wait", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, {});
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  await b.store.say("ann", "a line to catch up on");
  b.tick(20_000);
  const real = b.store.room.snapshot;
  // THE ARRIVAL CHECK of a stream: the first frame's snapshot works, the next one throws
  let n = 0;
  b.store.room.snapshot = async (...a) => { n += 1; if (n === 2) throw new Error("the second room tripped"); return real(...a); };
  const events = [];
  const gap = gate();
  b.hold.one = gap; // the first frame's own presence read waits, after its snapshot: a voice that lands now is newer than the frame
  const opening = push.stream("cy", { since: 0 }, (r) => events.push(r));
  const failed = assert.rejects(opening, /second room tripped/);
  await gap.reached;
  b.tick(20_000);
  await b.store.say("ann", "lands during the first frame");
  gap.open();
  await failed;
  assert.equal(events.length, 1, "the first frame was sent before the arrival check threw");
  assert.equal(push.open, 0, "the stream's ear is not left registered");
  // THE FIRST FRAME's own snapshot throws
  b.store.room.snapshot = async () => { throw new Error("the room tripped"); };
  await assert.rejects(push.stream("cy", {}, () => {}), /room tripped/);
  assert.equal(push.open, 0);
  // THE WAIT's arrival check throws: the wait ends with the error, its deadline cleared
  const since = b.clock.t - 60_000;
  await assert.rejects(push.wait("cy", { since, waitMs: 25_000 }), /room tripped/);
  assert.equal(push.open, 0, "the wait's ear is gone");
  assert.equal(timers.count, 0, "and its deadline cleared");
  // THE CONTROL: with the room working again, the same reader opens and is served
  b.store.room.snapshot = real;
  const ok = [];
  const s = await push.stream("cy", {}, (r) => ok.push(r));
  assert.ok(!s.error && ok.length >= 1 && push.open === 1, "the admitting control: nothing was left broken");
  s.close();
  assert.equal(push.open, 0);
});

test("POS-887 A CLIENT THAT GOES WHILE THE FIRST FRAME IS BEING BUILT: nothing is written, the ear is removed, and a second close changes nothing", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  await b.store.say("ann", "a line");
  b.tick(20_000);
  const g = gate();
  b.hold.heard.push(g);
  const req = new EventEmitter();
  const res = fakeRes();
  const serving = serveSayStream(req, res, (send) => push.stream("cy", {}, send), { onBounce: () => assert.fail("no bounce expected") });
  await g.reached; // the first frame's room is being built, and the connection has not been answered yet
  req.emit("close");
  req.emit("close"); // twice
  g.open();
  await serving;
  assert.equal(res.body, "", "nothing was written to a client that had gone");
  assert.equal(res.ended, 0, "the response is not ended by a stream that never opened (the client is the one that went)");
  assert.equal(push.open, 0, "and the ear it was about to register is gone");
});

test("POS-887 THE COST, pinned: fifty open waiters and one voice cost one standing read per waiter (plus the speaker's own), and one room", async () => {
  const placed = { speaker: { x: 2000, y: 2000 } };
  for (let i = 0; i < 50; i++) placed[`ear-${String(i).padStart(2, "0")}`] = { x: 2000 + (i % 10), y: 2001 + Math.floor(i / 10) };
  const b = roomBench(placed, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const ears = Object.keys(placed).filter((h) => h !== "speaker");
  const wires = [];
  for (const h of ears) wires.push(await onWire(push, h));
  assert.equal(push.open, 50);
  b.tick(20_000);
  const before = { standing: b.counted.standing, rooms: b.store.room.stats.rooms };
  await b.store.say("speaker", "the whole room hears this");
  await push.settled();
  assert.equal(b.counted.standing - before.standing, 51, "50 waiters read where their readers stand, plus the speaker's own read (measured on the bench, not under production load)");
  assert.equal(b.store.room.stats.rooms - before.rooms, 2, "and the room is still one for the speaker and one for all fifty");
  assert.ok(wires.every((w) => saidOn(w.res).includes("the whole room hears this")), "the admitting control: every one of them is served");
});

test("POS-887 THE ROOM LOOKUP, world.mjs: a published world that cannot be read is a failure to the strict room read and the open to the ordinary one", async () => {
  const world = await import("../src/world.mjs");
  // this file points WORLD_CLONE at nothing, so the real read of the published world fails inside interiorIdsNow's own catch
  await assert.rejects(world.roomOfNowStrict("ann"), /published world could not be read/, "the strict read says it cannot tell");
  assert.equal(await world.roomOfNow("ann"), null, "the ordinary read keeps reading that as the open: it must never stop a call");
});

// ── THE DRAIN HANDOFF (POS-887, continued) ───────────────────────────────────
//
// A run ends and publishes idle in ONE synchronous step, so a request accepted at any moment either is in the pending slot the run reads or finds the
// waiter idle and starts a run of its own. The old cleanup ran a microtask LATER and cleared the slot, so a request accepted in that gap was erased and
// the voice waited for ANOTHER voice to unstick it. To put the second voice's fan-out at the run's end from outside, the test PARKS both: the first
// run on its standing read, the second fan-out on its presence read (prepared, about to serve). It releases the run, and releases the fan-out D
// microtask hops later, for every D in a range that spans the run's end: the second serve lands while the run is still working (coalesced into the
// slot), in the gap, or after (a new run). With the handoff atomic every D delivers the second voice once; with the old cleanup restored the D that
// lands in the gap does not (the flip recorded in the PR).
test("POS-887 THE DRAIN HANDOFF: a voice whose fan-out reaches a stream exactly as its last run ends is delivered once, with no third voice to wake it", async () => {
  const hops = (d, fn) => queueMicrotask(() => { if (d <= 0) fn(); else hops(d - 1, fn); });
  for (let d = 0; d <= 40; d++) {
    const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, {});
    const standHeld = gate("cy"), fanoutHeld = gate();
    let batches = 0;
    const nearbyMany = async (ears, t) => {
      batches += 1;
      if (batches === 1) { b.tick(16_000); void b.store.say("ann", "second voice"); } // lands while the first run is under way
      if (batches === 2) { fanoutHeld.hit(); await fanoutHeld.promise; } // the second fan-out is prepared, and parked just before it serves
      return b.nearbyMany(ears, t);
    };
    const push = createSayPush({ voices: b.store, nearbyMany });
    const wire = await onWire(push, "cy");
    b.tick(20_000);
    b.hold.standing = standHeld; // the first run parks on its standing read
    await b.store.say("ann", "first voice");
    await standHeld.reached;
    await fanoutHeld.reached;
    b.hold.standing = null;
    standHeld.open(); // release the run
    hops(d, () => fanoutHeld.open()); // and the second fan-out, D hops later
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
    const said = saidOn(wire.res);
    assert.deepEqual(said, ["first voice", "second voice"], `D=${d}: both voices, each once, in order, with nothing else to wake the stream`);
    const cursors = framesOf(wire.res).map((f) => f.latest);
    assert.deepEqual(cursors, [...cursors].sort((a, c) => a - c), `D=${d}: the cursor only moves forward`);
    assert.equal(wire.res.ended, 0, `D=${d}: the stationary reader's stream is still open (the admitting control)`);
    wire.req.emit("close");
  }
});

// ── RETAINED WORK (POS-887, continued): the books and the references ─────────
//
// Two paths kept heavy work off the books: a stream still OPENING (a snapshot in hand while its authorizing read hangs) sat outside the live-waiter
// caps, and a waiter that ENDED while a read it started was still out vanished from them. Every owner now holds a reservation from admission to the
// real end of what it started, and the caps count reservations. A reservation is released once, when the waiter has ended and nothing it began is out.
// These drive repeated openings, closes and hung reads at and past WAITERS_PER_HANDLE through the real stream, then release them.

const asBounce = (r) => (r && r.error === "bounce" ? r : null);
async function manualStream(push, handle) {
  const req = new EventEmitter(), res = fakeRes();
  let refused = null;
  const serving = serveSayStream(req, res, (send) => push.stream(handle, {}, send), { onBounce: (b) => { refused = b; } });
  return { req, res, serving, get refused() { return refused; } };
}
const openOne = async (push, handle) => { const m = await manualStream(push, handle); await Promise.race([m.serving, turns(8)]); return m; };

test("POS-887 RETAINED WORK, openings: streams hung in their opening hold the caps, closing the connections does not free them, and the release is exact", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  await b.store.say("ann", "a line to be heard");
  b.tick(20_000);
  const gates = Array.from({ length: WAITERS_PER_HANDLE }, () => gate());
  const openings = [];
  for (const g of gates) { b.hold.heard.push(g); openings.push(await manualStream(push, "cy")); await g.reached; } // each one is hung inside its first snapshot
  assert.equal(push.open, 0, "none of them has joined the live ears yet: they are all still opening");
  const refused = await push.stream("cy", {}, () => assert.fail("nothing is sent to a refusal"));
  assert.ok(asBounce(refused), "so the opening beyond the cap is refused, in the existing shape");
  assert.match(refused.defect, new RegExp(`already has ${WAITERS_PER_HANDLE} open ears`));
  for (const o of openings) { o.req.emit("close"); o.req.emit("close"); } // every client goes, twice
  assert.ok(asBounce(await push.stream("cy", {}, () => {})), "the connections are gone but their reads are not: the books still hold all four");
  for (const g of gates) g.open(); // the reads really finish
  await Promise.all(openings.map((o) => o.serving));
  await turns(5);
  const reopened = [];
  for (let i = 0; i < WAITERS_PER_HANDLE; i++) { const events = []; const s = await push.stream("cy", {}, (r) => events.push(r)); assert.ok(!asBounce(s), `slot ${i + 1} is free again`); reopened.push(s); }
  assert.ok(asBounce(await push.stream("cy", {}, () => {})), "and exactly four, not more: no reservation was released twice");
  for (const s of reopened) s.close();
  assert.equal(push.open, 0);
  assert.ok(!asBounce(await push.stream("cy", {}, () => {})), "closing them frees the books again");
});

test("POS-887 RETAINED WORK, an opening that throws releases its reservation once, and so does a connection that went", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const real = b.store.room.snapshot;
  const hung = gate();
  b.store.room.snapshot = async () => { hung.hit(); await hung.promise; throw new Error("the room tripped while hung"); };
  const openings = [];
  for (let i = 0; i < WAITERS_PER_HANDLE; i++) { const p = push.stream("cy", {}, () => {}).then(() => "opened", () => "threw"); openings.push(p); }
  await hung.reached;
  assert.ok(asBounce(await push.stream("cy", {}, () => {})), "hung openings hold the books");
  hung.open();
  assert.deepEqual(await Promise.all(openings), Array(WAITERS_PER_HANDLE).fill("threw"));
  b.store.room.snapshot = real;
  const again = [];
  for (let i = 0; i < WAITERS_PER_HANDLE; i++) again.push(await push.stream("cy", {}, () => {}));
  assert.ok(again.every((s) => !asBounce(s)), "every reservation was released after the throw");
  assert.ok(asBounce(await push.stream("cy", {}, () => {})), "and none twice");
  for (const s of again) s.close();
});

test("POS-887 RETAINED WORK, live runs: streams ended while their standing read still hangs stay on the books until it settles, and peers are served throughout", async () => {
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 }, bo: { x: 2002, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const cys = [];
  for (let i = 0; i < WAITERS_PER_HANDLE; i++) { const m = await manualStream(push, "cy"); await m.serving; cys.push(m); } // each opened and joined the live ears
  const bo = await onWire(push, "bo");
  assert.equal(push.open, WAITERS_PER_HANDLE + 1);
  const g = gate("cy");
  g.times = WAITERS_PER_HANDLE; // the four runs’ reads hang; a later read (the fifth opening’s) does not
  b.hold.standing = g;
  b.tick(20_000);
  await b.store.say("ann", "a voice for everyone");
  await g.reached; // the four cy runs are parked on their standing reads
  await turns(5);
  assert.deepEqual(saidOn(bo.res), ["a voice for everyone"], "the peer is served while cy’s reads hang");
  for (const c of cys) c.req.emit("close"); // all four connections go; their runs are still out
  assert.equal(push.open, 1, "the live ears are only the peer’s now");
  assert.ok(asBounce(await push.stream("cy", {}, () => {})), "but the books still hold the four hung runs, so a fifth opening is refused (a live-only count would let it in)");
  b.hold.standing = null;
  g.open();
  await turns(10);
  const reopened = await push.stream("cy", {}, () => {});
  assert.ok(!asBounce(reopened), "once the reads settle the reservations are released");
  reopened.close();
  assert.ok(cys.every((c) => !c.res.body.includes("a voice for everyone")), "nothing of that voice was written to the connections that had closed");
});

test("POS-887 RETAINED WORK, references and bytes: a closed stream whose read hangs keeps no snapshot alive, and the live holding is the run's and one pending slot (measured)", async () => {
  const v8 = await import("node:v8");
  const vm = await import("node:vm");
  v8.setFlagsFromString("--expose-gc");
  const gc = vm.runInNewContext("gc");
  assert.equal(typeof gc, "function", "the collector is reachable for this measurement");
  const b = roomBench({ ann: { x: 2000, y: 2000 }, cy: { x: 2001, y: 2000 } }, {});
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany });
  const seen = [];
  const realSnapshot = b.store.room.snapshot;
  let bytes = 0;
  b.store.room.snapshot = async (...a) => { const s = await realSnapshot(...a); seen.push(new WeakRef(s)); bytes = Math.max(bytes, v8.serialize(s).length); return s; };
  const wire = await manualStream(push, "cy");
  await wire.serving;
  const alive = async () => { await new Promise((r) => setImmediate(r)); gc(); await new Promise((r) => setImmediate(r)); gc(); return seen.filter((r) => r.deref() !== undefined).length; };
  const g = gate("cy");
  b.hold.standing = g;
  const FLOOD = 30;
  b.tick(20_000);
  await b.store.say("ann", "v0");
  await g.reached;
  for (let i = 1; i < FLOOD; i++) { b.tick(16_000); await b.store.say("ann", `v${i}`); await turns(); }
  const made = seen.length;
  const liveHeld = await alive();
  assert.ok(made >= FLOOD, `${made} snapshots were built across the flood`);
  assert.ok(liveHeld <= 2, `while the stream is live and its read hangs, at most the run's own and the one pending snapshot are held (measured ${liveHeld} of ${made})`);
  wire.req.emit("close");
  const afterClose = await alive();
  assert.equal(afterClose, 0, `closed, with its read still hanging, the waiter holds NO snapshot (measured ${afterClose} of ${made})`);
  assert.ok(bytes > 0 && bytes < 2_000_000, `one invented snapshot serializes to ${bytes} bytes, so a live waiter's holding is at most ${2 * bytes} bytes (2 x measured) and per handle at most ${2 * bytes * WAITERS_PER_HANDLE}`);
  b.hold.standing = null;
  g.open();
  await turns(10);
});

// POS-1230 (town #4779): "world say {since, wait:20} returned almost at once, again and again, with nothing new". The cursor a reply hands out
// came from the FIRST open conversation in earshot, while the wake test counts every audible voice newer than it. With two open
// conversations both within one ear's earshot (but more than earshot apart), the newer voice sat in the second one, the cursor stayed behind
// it, and every wait returned at once with that same voice (the cursor never moved) until the first conversation moved or closed.
test("POS-1230: a reply's cursor never lags a voice it carries, so the next wait waits its full deadline", async () => {
  const E = EARSHOT_M;
  const at = { ear: { x: 0, y: 0 }, west: { x: -(E - 5), y: 0 }, east: { x: E - 5, y: 0 } };
  const b = bench(at);
  const timers = handTimers();
  const push = createSayPush({ voices: b.store, nearbyMany: b.nearbyMany, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  await b.store.say("west", "hello from the west");
  b.tick(1000);
  await b.store.say("east", "hello from the east");
  b.tick(1000);
  const first = await b.store.hear("ear");
  assert.equal(first.voices.length, 2, "the ear hears both open conversations");
  assert.ok(first.latest >= T0 + 1000, `the cursor covers the newest voice it carried (latest ${first.latest - T0} ms in, the east voice is at 1000)`);

  // RECORD ZERO, kept explicit: in this shape the room's `conversation.record` is EMPTY (the newer voice is in the other conversation), so
  // this repro does not reproduce Mari's non-empty record note or her voice_count; it is the cursor defect alone.
  const plain = await b.store.hear("ear", { since: first.latest });
  assert.equal(plain.conversation.record.length, 0, "record is zero in this repro");
  assert.equal(plain.voices.length, 0, "and a plain since-listen carries no voice");

  // the wait that follows is a real wait: nothing new, nothing returns before the deadline
  b.tick(3000);
  let settled = null;
  const waiting = push.wait("ear", { since: first.latest, waitMs: 20_000 }).then((r) => { settled = r; return r; });
  await new Promise((r) => setImmediate(r));
  assert.equal(settled, null, "no new voice, so the listen is still open and not answered at once");
  assert.equal(timers.count, 1, "its deadline is armed");
  timers.fireAll();
  const answered = await waiting;
  assert.equal(answered.voices.length, 0, "the deadline answer is empty");
  assert.match(answered.note, /nothing new within earshot/);

  // CONTROL: a genuinely new audible voice still wakes the listen early, with that voice
  const again = push.wait("ear", { since: first.latest, waitMs: 20_000 });
  await new Promise((r) => setImmediate(r));
  b.tick(16_000);
  await b.store.say("west", "anyone still here?");
  await push.settled();
  const woke = await again;
  assert.deepEqual(woke.voices.map((v) => v.said), ["anyone still here?"]);
  assert.ok(woke.latest >= b.clock.t, "and its cursor covers that voice");
  assert.equal(timers.count, 0);
});

// POS-1230 on the train's room choice (POS-1185): the room "here" is the one the NEAREST voice is in, ties to the most recent. The case above
// has the ear midway between the two conversations, a tie that now resolves to the newer one, so the cursor is right without the fix.
// Here the ear stands nearer the OLDER conversation: the room is that one, the newer voice in the other is still HEARD, and the cursor
// must still cover it.
test("POS-1230: with the ear nearer the older of two open conversations, the cursor still covers the newer voice it carries", async () => {
  const E = EARSHOT_M;
  const at = { ear: { x: 0, y: 0 }, west: { x: -20, y: 0 }, east: { x: E - 5, y: 0 } };
  const b = bench(at);
  await b.store.say("west", "hello from the west");
  b.tick(1000);
  await b.store.say("east", "hello from the east");
  b.tick(1000);
  const first = await b.store.hear("ear");
  assert.equal(first.voices.length, 2, "the ear hears both open conversations");
  assert.deepEqual(first.conversation.participants, ["west"], "the room here is the nearer, older conversation");
  assert.ok(first.latest >= T0 + 1000, `the cursor covers the newest voice it carried (latest ${first.latest - T0} ms in, the east voice is at 1000)`);
  const next = await b.store.hear("ear", { since: first.latest });
  assert.equal(next.voices.length, 0, "and a since-listen on that cursor carries nothing already carried");
});
