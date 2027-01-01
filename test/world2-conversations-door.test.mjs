// The conversations door over a store whose record outlived its anchors
// (postmark-office#351, POS-403).
//
// "One say whose anchor mark is not standing fails the whole read": on prod,
// act 2971 is anchored at vermillion/the-track-garage, withdrawn on 2026-09-02
// before the store was seeded, and 187 such says turned
// `GET /world2/conversations` into a 500 for every caller. A say whose
// witnessed line cannot be composed is still never placed at {0,0}; it is left
// out of the clustering and the answer says how many and which.
//
// The pool is dispatched on the SQL text the door sends, and it honours the
// door's own `status` filter, so a door that reads only standing marks sees
// only standing marks.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const env = { pg: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
before(() => {
  process.env.WORLD2_PG = "1";
  process.env.WORLD2_PG_URL = "postgres://conversations-door-test/none";
});
after(() => {
  if (env.pg == null) delete process.env.WORLD2_PG; else process.env.WORLD2_PG = env.pg;
  if (env.url == null) delete process.env.WORLD2_PG_URL; else process.env.WORLD2_PG_URL = env.url;
});

const { world2Serve } = await import("../src/world2-serve.mjs");

const mark = (slug, status, at) => ({ slug, status, geometry: { at, extent: { w: 20, h: 20 } }, data: {} });
const MARKS = [
  mark("the-town/the-quay", "standing", { x: 1390, y: 5665 }),
  mark("kinofire/the-old-shed", "retired", { x: -400, y: 900 }),
  // A say-class dial on a RETIRED mark: the dials are law, and law is what stands.
  { slug: "the-town/earshot_m", status: "retired", geometry: { at: { x: 0, y: 0 } },
    data: { slot: "earshot_m", value: "9999", _parent_is_law: "the-town/say" } },
];

const T0 = Date.parse("2026-09-01T12:00:00Z");
const say = (id, actor, anchor, minutes, text) => ({
  id, at: new Date(T0 + minutes * 60000), actor, action: "say",
  at_anchor: anchor, at_dx: 0, at_dy: 0, payload: { text, place: null },
});
const ACTS = [
  say(1, "wright", "the-town/the-quay", 0, "on the quay"),
  say(2, "kinofire", "kinofire/the-old-shed", 1, "in the shed, before it came down"),
  say(3, "little-m-of-garrison", "vermillion/the-track-garage", 2, "in a garage the store never held"),
];

const poolOf = (acts) => ({
  query: async (sql) => {
    if (/FROM acts/i.test(sql)) return { rows: acts };
    if (/FROM marks/i.test(sql)) {
      const standingOnly = /status\s*=\s*'standing'/i.test(sql);
      return { rows: MARKS.filter((m) => !standingOnly || m.status === "standing") };
    }
    return { rows: [] };
  },
});

const read = (acts = ACTS) =>
  world2Serve("/world2/conversations", new URLSearchParams("at=2026-09-01T13:00:00Z"), { p: poolOf(acts) });
const saidIn = (body) => [...body.live, ...body.closed].flatMap((c) => c.voices.map((v) => v.said ?? v.text));

test("FALSIFIER, #351: a say anchored at a mark the store does not hold never fails the read", async () => {
  const r = await read();
  assert.equal(r.code, 200, `the read answers, not ${r.code}: ${JSON.stringify(r.body).slice(0, 300)}`);
});

test("the unplaceable say is left out of the clustering, never placed at {0,0}, and the answer counts it", async () => {
  const { body } = await read();
  assert.equal(body.voices, 2, "two of the three says compose to a point");
  assert.ok(!saidIn(body).includes("in a garage the store never held"));
  assert.equal(body.unplaced_says.count, 1);
  assert.equal(body.unplaced_says.example.act_id, "3");
  assert.equal(body.unplaced_says.example.anchor, "vermillion/the-track-garage");
  assert.ok(body.disclosed.some((d) => /1 say\b.*could not be placed/.test(d)),
    `the disclosure names the count: ${JSON.stringify(body.disclosed)}`);
});

test("a say anchored at a RETIRED mark is placed where the store last recorded that mark", async () => {
  const { body } = await read();
  assert.ok(saidIn(body).includes("in the shed, before it came down"));
});

test("the say dials still read only what STANDS: a retired dial mark governs nothing", async () => {
  const { body } = await read();
  assert.notEqual(body.dials.earshot_m.value, 9999);
});

test("silence is the good case: a record whose every say composes carries no unplaced block", async () => {
  const { body } = await read(ACTS.slice(0, 2));
  assert.equal(body.unplaced_says, undefined);
  assert.ok(!body.disclosed.some((d) => /could not be placed/.test(d)));
});

test("an act no era explains still stops the read: only an unplaceable say is answered around", async () => {
  // The register's own sentence (which act, which era) goes to the office's
  // log, not the answer (POS-578): the answer is the office's 500 in its own words.
  const lines = [];
  const was = console.error;
  console.error = (...a) => { lines.push(a.join(" ")); };
  let r;
  try { r = await read([...ACTS, { id: 9, at: new Date(T0), actor: null, action: "say", payload: {} }]); }
  finally { console.error = was; }
  assert.equal(r.code, 500);
  assert.equal(r.body.defect, "a voice act matches no known era");
  assert.match(r.body.hint, /What failed is in the office's log, not in this answer/);
  assert.match(lines.join("\n"), /match no known era/, "the log says which");
});

// ── POS-951: the stored ?before= page carries voices_before and the feed's teaching, with honest source coverage ─────────────────────────────────────
// A closed room of nine lines (the settlement after it published), read from the record with ?voices=3: a thread cut at the cap says where the rest begins (`voices_earlier`),
// ?voices_before pages it back with no line skipped or repeated, and the notes say the page is read from the record, not the office's memory.
test("POS-951: the stored page pages a closed room's voices back (voices_before), whole, and says it is the record", async () => {
  const day = Date.parse("2026-09-01T00:00:00Z");
  const room = Array.from({ length: 9 }, (_, i) => say(100 + i, `g${i}`, "the-town/the-quay", i, `line ${i}`)).map((a, i) => ({ ...a, at: new Date(day + 3600_000 + (i < 4 ? Math.floor(i / 2) : i - 1) * 60000) }));   // lines 0,1 tie; lines 2,3 tie
  const edges = [day, day + 6 * 3600_000];
  const ask = (query) => world2Serve("/world2/conversations", new URLSearchParams(`at=2026-09-01T09:00:00Z&voices=3&closed=50${query}`), { p: poolOf(room), settlements: () => edges, hearingWindow: () => ({ since: edges[1] }) });
  const first = await ask("&before=2026-09-01T09:00:00Z");
  assert.equal(first.code, 200, JSON.stringify(first.body).slice(0, 300));
  assert.equal(first.body.earlier.source, "record");
  assert.match(first.body.place_note, /WANDERS as a room moves/);
  assert.match(first.body.place_note, /On the office's `\/world\/conversations` page, where another place/, "POS-1839: this raw door does not qualify, so the teaching names the page that does");
  assert.match(first.body.voices_note, /a \?before= page of closed threads is read from the record and takes the same \?voices_before=/);
  const thread = (r) => r.body.closed.find((c) => c.voice_count === 9);
  let t = thread(first);
  assert.ok(t, "the nine-line room is on the page");
  assert.ok(t.voices_earlier, "cut at three, it says there is more");
  assert.match(t.voices_earlier.note, /this page is read from the record$/, "record coverage, not memory");
  const seen = t.voices.map((v) => v.said);
  for (let hop = 0; t.voices_earlier && hop < 20; hop++) {
    t = thread(await ask(`&before=2026-09-01T09:00:00Z&voices_before=${t.voices_earlier.before_ms}`));
    seen.unshift(...t.voices.map((v) => v.said));
  }
  assert.deepEqual(seen, room.map((a) => a.payload.text), "every line once, oldest first: nothing skipped at a page boundary (the ties kept whole), nothing repeated");
  // an unreadable cursor is no cursor, and the page before it is untouched
  const junk = await ask("&before=2026-09-01T09:00:00Z&voices_before=nonsense");
  assert.deepEqual(thread(junk).voices.map((v) => v.said), thread(first).voices.map((v) => v.said));
});

// ── POS-1839 · the record's live rooms say whose Hall they are in, as the page does ─────────────────────────────────────
//
// Erin Donovan, 23 December 2026: "Say whose hall it is, for example "The Hall, Castle Solange"." A room found in the record
// (?room=, where the store is engaged) and the record's own page qualify a LIVE room's held place the way the memory feed does:
// each say's point is its anchor's centre in the store, its place words are the say's own, and the household is the office's
// published mark's. The record hands each room's latest voice to world.mjs § withCurrentPlaces (`latestOut`), never in its body.
// Invented marks, says and households.
test("POS-1839 · a live room read from the record, found by ?room= or on the record's page, says whose Hall it is", async (t) => {
  const { NO_WORLD } = await import("./fixture-paths.mjs");
  if (NO_WORLD) return t.skip("no pinned world clone");
  const world = await import("../src/world.mjs");
  const { installActsPen, uninstallActsPen } = await import("./acts-pen-stub.mjs");
  const HALL_A = { x: 10000, y: 0 }, HALL_B = { x: 11000, y: 0 };
  const placed = (id, at, value) => [
    { id, kind: "sited", by: id.split("/")[0], tier: "market", at, extent: { w: 20, h: 20 }, body: id, date: "2026-09-02T00:00:00Z" },
    { id: `${id.split("/")[0]}/name-${id.split("/")[1]}`, kind: "naming", parent: id, value, date: "2026-09-02T00:00:00Z" },
  ];
  const FRAME = { id: "the-town/let-there-be-light", kind: "sited", by: "the-town", at: { x: 0, y: 0 }, extent: { w: 320000, h: 320000 } };
  world.__setWorldForTest({ marks: [FRAME, ...placed("solange/the-hall", HALL_A, "The Hall"), ...placed("brick/the-hall", HALL_B, "The Hall")] });
  const STORE = [mark("solange/the-hall", "standing", HALL_A), mark("brick/the-hall", "standing", HALL_B)];
  const pool = { query: async (sql) => (/FROM acts/i.test(sql) ? { rows: acts } : /FROM marks/i.test(sql) ? { rows: STORE } : { rows: [] }) };
  const hall = (id, actor, anchor, minutes) => ({ ...say(id, actor, anchor, minutes, `${actor} in the hall`), payload: { text: `${actor} in the hall`, place: "The Hall" } });
  const acts = [hall(301, "ada", "solange/the-hall", 0), hall(302, "bea", "brick/the-hall", 1)];
  const ask = async (query) => {
    const latest = new Map();
    const r = await world2Serve("/world2/conversations", new URLSearchParams(`at=2026-09-01T13:00:00Z${query}`), { p: pool, settlements: () => [], latestOut: latest });
    assert.equal(r.code, 200, JSON.stringify(r.body).slice(0, 300));
    const body = world.worldConversations(null, r.body);
    installActsPen({ households: [{ slug: "castle-solange", ord: 1, name: "Castle Solange", residents: ["solange"] }, { slug: "brick-row", ord: 2, name: "Brick Row", residents: ["brick"] }] });
    try { return await world.withCurrentPlaces(body, latest); } finally { uninstallActsPen(); }
  };
  try {
    const page = await ask("");
    const by = (b, who) => b.live.find((c) => c.participants.includes(who));
    assert.equal(by(page, "ada").place, "The Hall, Castle Solange", "the record's page: Castle Solange's hall");
    assert.equal(by(page, "bea").place, "The Hall, Brick Row", "and Brick Row's");
    const found = await ask(`&room=${encodeURIComponent(by(page, "bea").id)}`);
    assert.equal(found.find?.room?.place, "The Hall, Brick Row", "a room found by ?room= in the record says so too");
    assert.equal(found.find.room.live, true);
    assert.equal(JSON.stringify(found).includes("latestOut"), false);
  } finally { world.__setWorldForTest(null); }
});
