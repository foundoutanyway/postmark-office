// conversations-version.test.mjs — GET /world/conversations/version, the conversations page's cheap question.
//
// The page asks this every seven seconds and fetches the list only when the token moved, so the token has one law: it must NEVER stand
// still across a change to what `GET /world/conversations?closed=40` would answer, and it should not move when nothing changed. Three layers,
// each with its own office:
//
//   the stamp   voices.mjs § conversationsStamp over a hand-driven clock: it moves on a voice in the open, on a settlement, and at the instant
//               the hour of grace runs out (a conversation closing with no voice to announce it); it does not move on a listen, on time
//               passing inside a settlement, or on a voice spoken inside a dungeon room; and over a long invented evening, equal stamps always
//               mean equal answers. Its cost does not grow with the voices held.
//   the token   world.mjs § worldConversationsVersion: opaque, steady inside a minute, turned over by the minute floor and by the pinned board,
//               and never moved twice inside its pace however much changes.
//   the door    the office's own server.mjs, spawned: keyless, a few bytes, HEAD mirrors it, never a read worker's, and the list ignores `v`.
//
// Every handle, voice, settlement and event is invented.
//
//   node --test test/conversations-version.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { tempDir, removeTempDir } from "./helpers/temp-dir.mjs";
import { openOauthDb } from "../src/oauth.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = tempDir("conv-version-");
process.env.WORLD_CLONE = join(tmp, "no-world-clone");
process.env.VOICES_LOG = join(tmp, "this-process-voices.jsonl");
const { createVoices } = await import("../src/voices.mjs");
const { ROOM_GRACE_MS } = await import("../src/hearing-window.mjs");
const { worldConversationsVersion, CONVERSATIONS_VERSION_FLOOR_MS, CONVERSATIONS_VERSION_PACE_MS } = await import("../src/world.mjs");
const { setPinSnapshot } = await import("../src/event-pins.mjs");
const { workerTakes } = await import("../src/read-workers.mjs");

const T0 = Date.UTC(2026, 11, 1, 9, 0, 0);
const MIN = 60_000, H = 60 * MIN;

let logN = 0;
/** A voices store over its own log, a hand-driven clock, hand-placed residents and hand-published settlements (`edges`, ms). */
function bench(at, { rooms = {}, edges = [T0 - 6 * H], ...more } = {}) {
  const clock = { t: T0 };
  const store = createVoices({
    standpoint: async (handle) => (at[handle] ? { handle, placed: true, x: at[handle].x, y: at[handle].y, aboard: false, moving: false } : { handle, placed: false }),
    place: async ({ x, y }) => `the ground at ${x},${y}`,
    roomOf: async (h) => rooms[h] ?? null,
    logPath: join(tmp, `bench-${++logN}.jsonl`),
    now: () => clock.t,
    hearingWindow: () => (edges.length ? { since: edges[edges.length - 1], source: "the bench's settlement", disclosure: null } : null),
    settlements: () => edges,
    ...more,
  });
  return { store, clock, edges, tick: (ms) => { clock.t += ms; }, settle: () => { edges.push(clock.t); } };
}
/** The list as the page reads it, without the one field that is the asking instant. */
const answerOf = (store) => { const { now: _asked, ...rest } = store.conversations({ closedMax: 40 }); return JSON.stringify(rest); };

// ── the stamp ────────────────────────────────────────────────────────────────

test("the stamp moves when a voice lands in the open, and not when it is asked again, a resident listens, or time passes inside a settlement", async () => {
  const { store, tick } = bench({ rei: { x: 0, y: 0 }, wright: { x: 10, y: 0 } });
  const empty = store.conversationsStamp();
  assert.equal(store.conversationsStamp(), empty, "asked twice: the same");
  await store.say("rei", "a first remark");
  const one = store.conversationsStamp();
  assert.notEqual(one, empty, "a voice landed");
  await store.hear("wright");
  assert.equal(store.conversationsStamp(), one, "a listen changes nothing the page shows");
  tick(5 * H);
  assert.equal(store.conversationsStamp(), one, "five quiet hours inside one settlement: the answer is the same, so the stamp is");
  await store.say("wright", "a reply");
  assert.notEqual(store.conversationsStamp(), one, "and the next voice moves it");
});

test("a conversation closing moves the stamp: at the settlement, and again at the instant its hour of grace runs out, with no voice spoken", async () => {
  const { store, tick, settle } = bench({ rei: { x: 0, y: 0 } });
  await store.say("rei", "before the settlement");
  tick(10 * MIN);
  const before = store.conversationsStamp();
  settle();
  tick(1);
  const settled = store.conversationsStamp();
  assert.notEqual(settled, before, "a settlement was published: `settlement_since` moved");
  assert.equal(store.conversations().live.length, 1, "inside the hour the room is still live (CORE-97)");
  tick(ROOM_GRACE_MS - 2);
  assert.equal(store.conversationsStamp(), settled, "one millisecond inside the hour: nothing changed");
  assert.equal(store.conversations().live.length, 1);
  tick(2);
  const closed = store.conversationsStamp();
  assert.notEqual(closed, settled, "the hour ran out: the room closed on the clock, and the stamp says so at that instant");
  assert.equal(store.conversations().live.length, 0);
  assert.equal(store.conversations().closed.length, 1);
  tick(9 * H);
  assert.equal(store.conversationsStamp(), closed, "and it stands still until something else happens");
});

test("a settlement this office learns late moves the stamp, though the ear's window and the rooms' hours did not", async () => {
  // the reader keeps a history beside the newest window (hearing-window.mjs), and the two are read separately: an edge can arrive alone
  const edges = [T0 - 6 * H];
  const { store, tick } = bench({ rei: { x: 0, y: 0 } }, { edges, hearingWindow: () => ({ since: T0 - 6 * H, source: "the bench's window", disclosure: null }) });
  await store.say("rei", "early");
  tick(3 * H);
  await store.say("rei", "late");
  const stamp = store.conversationsStamp(), answer = answerOf(store);
  edges.push(T0 + 2.5 * H); // inside its own hour of grace at this instant, so no room's liveness turns on it
  assert.notEqual(answerOf(store), answer, "`settlement_since` names the new edge");
  assert.notEqual(store.conversationsStamp(), stamp);
});

test("the ear's window moving alone moves the stamp: `hearable_since` is on the page's read", async () => {
  // world main's newest sweep could not be read and the blessed tag stands in (hearing-window.mjs): the window opens earlier, the edges are the same
  const window = { since: T0 - 6 * H };
  const { store } = bench({ rei: { x: 0, y: 0 } }, { edges: [T0 - 18 * H, T0 - 6 * H], hearingWindow: () => ({ since: window.since, source: "the bench's window", disclosure: null }) });
  await store.say("rei", "a remark");
  const stamp = store.conversationsStamp(), answer = answerOf(store);
  window.since = T0 - 18 * H;
  assert.notEqual(answerOf(store), answer);
  assert.notEqual(store.conversationsStamp(), stamp);
});

test("a voice spoken inside a dungeon room does not move the stamp: the page cannot read it, and is not told that it was spoken", async () => {
  const { store, tick } = bench({ rei: { x: 0, y: 0 }, mole: { x: 5, y: 0 } }, { rooms: { mole: "cellar" } });
  await store.say("rei", "in the open");
  tick(MIN);
  const stamp = store.conversationsStamp(), answer = answerOf(store);
  await store.say("mole", "behind a wall");
  assert.equal(answerOf(store), answer, "the page's answer is unchanged (WLD-74)");
  assert.equal(store.conversationsStamp(), stamp);
});

test("the memory cap dropping an open voice moves the stamp, even when the voice that pushed it out was spoken in a room", async () => {
  const { store, tick } = bench({ rei: { x: 0, y: 0 }, wright: { x: 9000, y: 0 }, mole: { x: 5, y: 0 } }, { rooms: { mole: "cellar" }, memoryMax: 2 });
  await store.say("rei", "the oldest voice");
  tick(MIN);
  await store.say("wright", "far away");
  tick(MIN);
  const stamp = store.conversationsStamp(), answer = answerOf(store);
  await store.say("mole", "behind a wall");
  assert.notEqual(answerOf(store), answer, "the oldest open voice left memory, so the page's answer changed");
  assert.notEqual(store.conversationsStamp(), stamp);
});

test("over an invented evening, the stamp never stands still across a change: equal stamps always mean equal answers", async () => {
  const at = { a: { x: 0, y: 0 }, b: { x: 20, y: 0 }, c: { x: 4000, y: 0 }, d: { x: 4020, y: 0 }, mole: { x: 10, y: 0 } };
  const { store, tick, settle } = bench(at, { rooms: { mole: "cellar" }, memoryMax: 25 });
  // a small fixed generator, so a red run is the same run again
  let seed = 20261211;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const seen = new Map(); // stamp -> the answer first seen under it
  let moved = 0, lastStamp = null, lastAnswer = null, steps = 0, changed = 0;
  for (let i = 0; i < 400; i++) {
    const roll = rnd(100);
    if (roll < 45) { const who = ["a", "b", "c", "d"][rnd(4)]; await store.say(who, `${who} says ${i}`); tick(1 + rnd(3) * 7 * MIN); }
    else if (roll < 55) { await store.say("mole", `in the cellar ${i}`); tick(1 + rnd(2) * MIN); }
    else if (roll < 62) { settle(); tick(1 + rnd(3) * 25 * MIN); }
    else if (roll < 70) { await store.hear(["a", "c"][rnd(2)]); tick(rnd(2) * MIN); }
    else tick([1, 16_000, 20 * MIN, 45 * MIN, 3 * H][rnd(5)]);
    const stamp = store.conversationsStamp(), answer = answerOf(store);
    steps += 1;
    if (seen.has(stamp)) assert.equal(answer, seen.get(stamp), `step ${i}: the stamp stood still across a change`);
    else seen.set(stamp, answer);
    if (answer !== lastAnswer) { changed += 1; assert.notEqual(stamp, lastStamp, `step ${i}: the answer changed and the stamp did not`); }
    if (stamp !== lastStamp) moved += 1;
    lastStamp = stamp; lastAnswer = answer;
  }
  assert.ok(changed > 100, `the evening changed the answer often enough to mean something (${changed} of ${steps} steps)`);
  // it may move when the bytes did not (the cap dropping a voice beyond the page, a settlement that split nothing), but not at every step
  assert.ok(moved < steps, `the stamp moved at ${moved} of ${steps} steps and the answer at ${changed}`);
});

test("the stamp's cost does not grow with the voices held: it reads the settlements, never the memory", async () => {
  const edges = Array.from({ length: 60 }, (_, i) => T0 - (60 - i) * 12 * H);
  const lines = (n) => Array.from({ length: n }, (_, i) => JSON.stringify({ at: new Date(T0 - (n - i) * 20_000).toISOString(), handle: `h${i % 40}`, text: `voice ${i}`, x: (i % 40) * 300, y: 0, place: null, aboard: false })).join("\n") + "\n";
  const medianOf = (fn, n, warm = 500) => {
    for (let i = 0; i < warm; i++) fn();
    const each = new Float64Array(n);
    for (let i = 0; i < n; i++) { const t = performance.now(); fn(); each[i] = performance.now() - t; }
    return each.sort()[n >> 1];
  };
  const storeOf = (n) => {
    const log = join(tmp, `cost-${n}.jsonl`);
    writeFileSync(log, lines(n));
    const store = createVoices({ standpoint: async () => ({ placed: false }), logPath: log, now: () => T0, settlements: () => edges,
      hearingWindow: () => ({ since: edges[edges.length - 1], source: "the bench's settlement", disclosure: null }) });
    assert.equal(store._voices().length, n);
    return store;
  };
  const small = storeOf(20), full = storeOf(2000);
  const stampSmall = medianOf(() => small.conversationsStamp(), 4000);
  const stampFull = medianOf(() => full.conversationsStamp(), 4000);
  const list = medianOf(() => full.conversations({ closedMax: 40 }), 9, 2); // the list walks and clusters the memory: a few asks are enough to see it
  // generous bounds (a busy suite shares this machine): the measured figures are in the build report, these only catch a walk of the memory
  assert.ok(stampFull < 0.25, `the stamp over a full memory took ${stampFull.toFixed(4)} ms at the median; it must stay far under a millisecond`);
  assert.ok(stampFull < stampSmall * 4 + 0.02, `a hundred times the voices must not cost the stamp more (${stampSmall.toFixed(4)} ms at 20 voices, ${stampFull.toFixed(4)} ms at 2000)`);
  assert.ok(stampFull * 20 < list, `the stamp (${stampFull.toFixed(4)} ms) must be a small fraction of the list it speaks for (${list.toFixed(3)} ms)`);
});

// ── the token ────────────────────────────────────────────────────────────────

test("the token is short and opaque, steady inside a minute, and turned over by the minute floor", () => {
  const minute = Math.floor(Date.now() / CONVERSATIONS_VERSION_FLOOR_MS) * CONVERSATIONS_VERSION_FLOOR_MS;
  const a = worldConversationsVersion(minute);
  assert.deepEqual(Object.keys(a), ["v"]);
  assert.match(a.v, /^[A-Za-z0-9_-]{16}$/, "a hash, not a count: the next one cannot be named ahead of the voice");
  assert.equal(worldConversationsVersion(minute + 1).v, a.v);
  assert.equal(worldConversationsVersion(minute + CONVERSATIONS_VERSION_FLOOR_MS - 1).v, a.v, "the last millisecond of the same minute");
  assert.notEqual(worldConversationsVersion(minute + CONVERSATIONS_VERSION_FLOOR_MS).v, a.v, "the floor: a quiet page still fetches the list once a minute");
  assert.equal(worldConversationsVersion(minute).v, a.v, "and the same state is the same token again");
});

test("the token moves with the pinned board: an event that began, and an announcement under it", () => {
  const now = Math.floor(Date.now() / CONVERSATIONS_VERSION_FLOOR_MS) * CONVERSATIONS_VERSION_FLOOR_MS + 1000;
  const ev = (announcements = []) => ({ id: "host/party", title: "PARTY", invitation: "come", host: "host", place_mark: null, place_x: 500, place_y: 500,
    starts: new Date(now - MIN).toISOString(), ends: new Date(now + H).toISOString(), cancelled: false, announcements });
  const PACE = CONVERSATIONS_VERSION_PACE_MS; // each ask below is one pace after the last, inside one minute, so only the board moves the token
  setPinSnapshot([], null, now);
  try {
    const bare = worldConversationsVersion(now).v;
    setPinSnapshot([ev()], null, now);
    const pinned = worldConversationsVersion(now + PACE).v;
    assert.notEqual(pinned, bare, "an event is on: `pinned` changed");
    setPinSnapshot([ev([{ at: new Date(now - 1000).toISOString(), text: "doors are open" }])], null, now);
    const announced = worldConversationsVersion(now + 2 * PACE).v;
    assert.notEqual(announced, pinned, "the host announced: `pinned` changed again");
    setPinSnapshot([], null, now);
    assert.equal(worldConversationsVersion(now + 3 * PACE).v, bare, "the board is empty again: the first token again");
  } finally {
    setPinSnapshot([], null, -Infinity);
  }
});

test("the pace: the token moves at once after ten still seconds, and at most once in ten seconds however much changes", () => {
  const now = Math.floor(Date.now() / CONVERSATIONS_VERSION_FLOOR_MS) * CONVERSATIONS_VERSION_FLOOR_MS + 1000;
  const PACE = CONVERSATIONS_VERSION_PACE_MS;
  const ev = (n) => ({ id: "host/party", title: "PARTY", invitation: "come", host: "host", place_mark: null, place_x: 500, place_y: 500,
    starts: new Date(now - MIN).toISOString(), ends: new Date(now + H).toISOString(), cancelled: false,
    announcements: Array.from({ length: n }, (_, i) => ({ at: new Date(now - 1000 + i).toISOString(), text: `announcement ${i}` })) });
  setPinSnapshot([], null, now);
  try {
    const still = worldConversationsVersion(now).v;
    assert.equal(worldConversationsVersion(now + PACE).v, still, "nothing changed in ten seconds");
    setPinSnapshot([ev(0)], null, now);
    const first = worldConversationsVersion(now + PACE + 1).v;
    assert.notEqual(first, still, "the first change after ten still seconds moves the token at the next ask");
    // three more changes inside the next ten seconds: held, every one
    for (const [n, dt] of [[1, 100], [2, 4000], [3, PACE - 1]]) {
      setPinSnapshot([ev(n)], null, now);
      assert.equal(worldConversationsVersion(now + PACE + 1 + dt).v, first, `a change ${dt} ms after the last move is held`);
    }
    const second = worldConversationsVersion(now + PACE + 1 + PACE).v;
    assert.notEqual(second, first, "ten seconds after the last move, one move carries everything that landed meanwhile");
    assert.equal(worldConversationsVersion(now + PACE + 1 + PACE + 5).v, second);
  } finally {
    setPinSnapshot([], null, -Infinity);
  }
});

test("the office's own provider: a voice reaching world.mjs's voices store moves the token, which reads that store's stamp and no copy of it", () => {
  // The layers above drive a voices store of their own and the pinned board; this is the token over the store the office actually speaks into
  // (world.mjs § voices). Its log is handed a voice the way a cold office meets one, by reading the log (voices.mjs § hydrate, which the stamp
  // asks when the log is not the one it holds), so the token must move once its pace allows. Later than every ask above, inside one minute.
  const now = Math.floor(Date.now() / CONVERSATIONS_VERSION_FLOOR_MS) * CONVERSATIONS_VERSION_FLOOR_MS + 2 * H + 1000;
  const PACE = CONVERSATIONS_VERSION_PACE_MS;
  const was = process.env.VOICES_LOG;
  const quiet = join(tmp, "provider-quiet.jsonl"), spoken = join(tmp, "provider-spoken.jsonl");
  writeFileSync(quiet, "");
  writeFileSync(spoken, JSON.stringify({ at: new Date(now + 500).toISOString(), handle: "invented-ada", text: "hello, square", x: 10, y: 20, place: "the square", aboard: false }) + "\n");
  try {
    process.env.VOICES_LOG = quiet;
    worldConversationsVersion(now);
    const still = worldConversationsVersion(now + PACE).v;
    assert.equal(worldConversationsVersion(now + 2 * PACE).v, still, "the office's store is quiet: the token stands");
    process.env.VOICES_LOG = spoken;
    const after = worldConversationsVersion(now + 3 * PACE).v;
    assert.notEqual(after, still, "a voice in the office's own store moves the token");
    assert.equal(worldConversationsVersion(now + 4 * PACE).v, after, "and it stands again once that voice is held");
  } finally {
    if (was === undefined) delete process.env.VOICES_LOG; else process.env.VOICES_LOG = was;
  }
});

// ── the door ─────────────────────────────────────────────────────────────────

test("the dispatch rule keeps the version on the main thread, where the voices land", () => {
  assert.equal(workerTakes("GET", "/world/conversations/version"), false);
  assert.equal(workerTakes("GET", "/world/conversations"), false);
});

let office = null;
before(async () => {
  const log = join(tmp, "office-voices.jsonl");
  writeFileSync(log, ["x0", "x1", "x2"].map((h, i) => JSON.stringify({ at: new Date(Date.now() - (3 - i) * MIN).toISOString(), handle: h, text: `${h} spoke`, x: i * 5000, y: 0, place: null, aboard: false })).join("\n") + "\n");
  const oauth = join(tmp, "office-oauth.db");
  openOauthDb(oauth).close();
  const child = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0", "--oauth-db", oauth, "--roles-db", join(tmp, "office-roles.db")], {
    env: { ...process.env, WORLD_GRAPH_NONE: "1", WORLD_CLONE: join(tmp, "office-no-world"), TOWN_CLONE: join(tmp, "no-town-clone"), VOICES_LOG: log,
      TOWN_PUSH: "", WORLD_STORE_DB: join(tmp, "no-world.db"), OFFICE_READ_WORKERS: "0", OFFICE_BOX_PORT: "0", WORLD2_PG: undefined, WORLD2_PG_URL: undefined },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error("the office never listened")), 30_000);
    child.stdout.on("data", (d) => { const m = /listening on :(\d+)/.exec(String(d)); if (m) { clearTimeout(t); office = { child, base: `http://127.0.0.1:${m[1]}` }; ok(); } });
    child.on("exit", (c) => no(new Error(`the office exited early (${c})`)));
  });
});
after(async () => {
  if (office?.child.exitCode === null) office.child.kill();
  await removeTempDir(tmp, { children: office ? [office.child] : [] });
});

test("GET /world/conversations/version is keyless, a few bytes, and steady between two asks; HEAD mirrors it", async () => {
  const ask = async () => { const r = await fetch(`${office.base}/world/conversations/version`); return { status: r.status, text: await r.text(), type: r.headers.get("content-type") }; };
  const a = await ask();
  assert.equal(a.status, 200, "no credential was sent");
  assert.match(a.type, /^application\/json/);
  assert.ok(Buffer.byteLength(a.text) <= 64, `the whole answer is ${Buffer.byteLength(a.text)} bytes`);
  assert.match(JSON.parse(a.text).v, /^[A-Za-z0-9_-]{16}$/);
  // two asks can straddle the minute floor once, never twice
  let b = await ask();
  if (b.text !== a.text) { const c = await ask(); assert.equal(c.text, b.text, "the token moved twice with nothing said"); b = c; }
  const head = await fetch(`${office.base}/world/conversations/version`, { method: "HEAD" });
  assert.equal(head.status, 200);
  // the trailing slash the office strips everywhere
  assert.equal((await fetch(`${office.base}/world/conversations/version/`)).status, 200);
});

test("the list ignores `v`: the versioned ask the page makes is the same answer as the bare one", async () => {
  const { v } = await (await fetch(`${office.base}/world/conversations/version`)).json();
  const strip = ({ now: _asked, ...rest }) => rest;
  const bare = await fetch(`${office.base}/world/conversations?closed=40`);
  const versioned = await fetch(`${office.base}/world/conversations?closed=40&v=${encodeURIComponent(v)}`);
  assert.equal(versioned.status, 200);
  const body = await versioned.json();
  assert.deepEqual(strip(body), strip(await bare.json()));
  assert.equal(body.live.length + body.closed.length, 3, "the three invented voices, far apart, are three threads");
  // and a `v` nobody was ever given is not an error either: it is only a cache name
  assert.equal((await fetch(`${office.base}/world/conversations?closed=40&v=not-a-version`)).status, 200);
});
