// place-words-cache.test.mjs — PLACE WORDS FOLLOW THE ACTUAL POINT, NOT A NEIGHBOURING CACHE ENTRY (POS-1559).
//
//   node --test test/place-words-cache.test.mjs
//
// THE DEFECT, from Plumb-2's POS-1401 hand-in (Office #1415, section 3): `src/world.mjs` § placeWordsBoth kept its place-word cache
// on a ten-metre cell, `round(x / 10), round(y / 10)`, while the resident investigation's body rows (§ placeMarksAt) resolve the
// actual point. Two points in one cell shared one entry, so the second point asked was answered with the first point's words:
// `presence.last_crossing.here` named "the Second Chair", a mark the point is not in, with no row of it beside the words.
//
// THE FALSIFIER exercises the REAL cache (the exported placeWords over an invented world, world.mjs § __setWorldForTest; the
// engine's own containment chain from the pinned world clone), never the uncached placeWordsFrom alone, which cannot show this bug.
// In each of two ten-metre cells stand two rooms whose words differ, with one invented point in each. The first cell is asked in one
// order and the second in the reverse, so a convenient first entry cannot carry the test. Every answer, cached or fresh, must name
// the room its point is in, agree with the uncached words, and agree with the body rows the investigation sets beside it; and asking
// a point again (the cache's hit) must not change it. The world is set once and the cache is never cleared between asks.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { NO_WORLD, worldModuleUrl } from "./fixture-paths.mjs";
import { installActsPen, uninstallActsPen, withRecordOn } from "./acts-pen-stub.mjs";

const world = NO_WORLD ? null : await import("../src/world.mjs");
const verbs = NO_WORLD ? null : await import(worldModuleUrl("tools/world-verbs.mjs"));

const FRAME = { id: "the-town/let-there-be-light", kind: "sited", by: "the-town", at: { x: 0, y: 0 }, extent: { w: 320000, h: 320000 } };
const room = (id, x, y) => ({ id, kind: "sited", by: id.split("/")[0], household: id.split("/")[0], tier: "market", at: { x, y }, extent: { w: 4, h: 4 },
  body: `the body of ${id}`, date: "2026-09-02T00:00:00Z" });
// cell (0, 0): x from -5 to 5 rounds to 0. The amber room spans x -5 to -1, the birch room x 0.5 to 4.5.
const AMBER = room("ada/the-amber-room", -3, 0), BIRCH = room("bex/the-birch-room", 2.5, 0);
// cell (10, 0): x from 95 to 105 rounds to 10. The cedar room spans x 95 to 99, the dune room x 100 to 104.
const CEDAR = room("cyd/the-cedar-room", 97, 0), DUNE = room("dov/the-dune-room", 102, 0);
const MARKS = [FRAME, AMBER, BIRCH, CEDAR, DUNE];
const P = { amber: { x: -2, y: 0 }, birch: { x: 2, y: 0 }, cedar: { x: 97.5, y: 0 }, dune: { x: 101, y: 0 } };
const NAME = { amber: /Amber Room/, birch: /Birch Room/, cedar: /Cedar Room/, dune: /Dune Room/ };
const OTHER = { amber: /Birch Room/, birch: /Amber Room/, cedar: /Dune Room/, dune: /Cedar Room/ };

test("the fixture: each pair of points shares the old ten-metre cell, and each point is in its own room", { skip: NO_WORLD || false }, () => {
  const cell = ({ x, y }) => `${Math.round(x / 10)},${Math.round(y / 10)}`;
  assert.equal(cell(P.amber), cell(P.birch), "amber and birch share one old cell");
  assert.equal(cell(P.cedar), cell(P.dune), "cedar and dune share another");
  for (const k of Object.keys(P)) assert.match(world.placeWordsFrom(MARKS, P[k], verbs), NAME[k], `${k}: the uncached words name its own room`);
});

test("cached and fresh place words name each point's own room and agree with its body rows, in either order of asking", { skip: NO_WORLD || false }, async () => {
  world.__setWorldForTest({ marks: MARKS });
  try {
    // the first cell: amber warms it, then birch is asked; the second cell in the reverse order: dune warms it, then cedar
    for (const k of ["amber", "birch", "dune", "cedar", "amber", "birch", "dune", "cedar"]) {
      const words = await world.placeWords(P[k]);
      assert.match(words, NAME[k], `${k} at ${JSON.stringify(P[k])}: "${words}" names its own room`);
      assert.doesNotMatch(words, OTHER[k], `${k}: not the room of the other point in its old cell`);
      assert.equal(words, world.placeWordsFrom(MARKS, P[k], verbs), `${k}: the cached answer is the fresh one`);
      const rows = await world.placeMarksAt(P[k]);
      const names = (rows.within ?? (rows.near ? [rows.near] : [])).map((r) => r.name);
      assert.ok(names.length && names.some((n) => NAME[k].test(n)), `${k}: the body rows beside the words hold its room (${names})`);
      assert.ok(names.every((n) => !OTHER[k].test(n)), `${k}: and not the other point's room`);
    }
  } finally { world.__setWorldForTest(null); }
});

// ── POS-1839 · say whose CURRENT Hall it is ──────────────────────────────────
//
// Erin Donovan, 23 December 2026: "Say whose hall it is, for example "The Hall, Castle Solange"." The conversations page's ordinary
// read, through the office's own voices store (VOICES_LOG) and its own place provider over an invented world (this file's harness):
// a live thread's held place words are qualified with the household of the mark they name, where that name is not the town's only
// one. Every mark, household and voice is invented; the registry is the acts pen's, installed only for the qualification.
const P1839 = { hallA: { x: 10000, y: 0 }, garden: { x: 10000, y: 50 }, hallB: { x: 11000, y: 0 }, porch: { x: 12000, y: 0 }, fort: { x: 13000, y: 5 },
  stray: { x: 14000, y: 0 }, open: { x: 15000, y: 0 }, deck: { x: 16000, y: 0 } };
const placeMark = (id, kind, { x, y }, size, value) => [
  { id, kind, by: id.split("/")[0], tier: "market", at: { x, y }, extent: { w: size, h: size }, body: id, date: "2026-09-02T00:00:00Z" },
  { id: `${id.split("/")[0]}/name-${id.split("/")[1]}`, kind: "naming", parent: id, value, date: "2026-09-02T00:00:00Z" },
];
const MARKS_1839 = [FRAME,
  ...placeMark("solange/the-hall", "sited", P1839.hallA, 20, "The Hall"),
  ...placeMark("solange/the-garden", "sited", P1839.garden, 20, "The Garden"),
  ...placeMark("brick/the-hall", "sited", P1839.hallB, 20, "The Hall"),
  ...placeMark("brick/the-porch", "sited", P1839.porch, 20, "The Porch"),
  ...placeMark("fortholders/the-fort", "dungeon", P1839.fort, 200, "The Fort"),
  ...placeMark("fortholders/the-great-hall", "sited", P1839.fort, 40, "The Hall"),   // inside the fort: nobody outside may name it
  ...placeMark("stray/the-hall", "sited", P1839.stray, 20, "The Hall"),              // its maker stands in no household the registry holds
];
const HOUSES_1839 = [
  { slug: "castle-solange", ord: 1, name: "Castle Solange", residents: ["solange"] },
  { slug: "brick-row", ord: 2, name: "Brick Row", residents: ["brick"] },
  { slug: "the-fortholders", ord: 3, name: "The Fortholders", residents: ["fortholders"] },
];
const T1839 = Date.now() - 10 * 60_000;

/** The page's read as server.mjs serves it: worldConversations, then withCurrentPlaces with the registry the office holds. */
async function pageWithPlaces(query = new URLSearchParams()) {
  const latest = new Map();
  const body = world.worldConversations(query, null, latest);
  return withRegistry(() => world.withCurrentPlaces(body, latest));
}
/** The registry the office reads (household-deriver.mjs § houseRows, through the acts pool), for the length of `fn`. */
async function withRegistry(fn) {
  installActsPen({ households: HOUSES_1839 });
  try { return await withRecordOn(fn); } finally { uninstallActsPen(); }
}
const placeOf = (body, handle) => body.live.find((t) => t.participants.includes(handle))?.place;

async function withConversations(fn) {
  world.__setWorldForTest({ marks: MARKS_1839 });
  const was = process.env.VOICES_LOG;
  const log = join(mkdtempSync(join(tmpdir(), "pos1839-")), "voices.jsonl");
  try {
    // each voice holds the words the office's own provider gave its point when it was spoken: the labels already held, bare
    const words = async (p) => world.placeWords(p);
    const line = async (handle, p, dt, extra = {}) => JSON.stringify({ handle, text: `${handle} speaks`, at: new Date(T1839 + dt).toISOString(), x: p.x, y: p.y,
      place: extra.place ?? await words(p), aboard: Boolean(extra.aboard) });
    const lines = [
      await line("ada", P1839.garden, 0),                              // the conversation STARTS in the garden...
      await line("ada", { x: P1839.hallA.x + 2, y: P1839.hallA.y + 2 }, 60_000),   // ...and is in Castle Solange's hall NOW
      await line("bea", P1839.hallB, 120_000),
      await line("cyd", P1839.porch, 180_000),
      await line("dee", P1839.fort, 240_000),
      await line("eve", P1839.stray, 300_000),
      await line("fay", P1839.open, 360_000, { place: "The Hall" }),  // a label held from a world where a Hall stood: not this point's words
      await line("gus", P1839.deck, 420_000, { place: "The Hall", aboard: true }),
    ];
    writeFileSync(log, lines.join("\n") + "\n");
    process.env.VOICES_LOG = log;
    return await fn();
  } finally {
    if (was === undefined) delete process.env.VOICES_LOG; else process.env.VOICES_LOG = was;
    world.__setWorldForTest(null);
  }
}

test("POS-1839 · two households' Halls read with their own household; a unique name, the fort's outside and an unknown house stay as they were", { skip: NO_WORLD || false }, async () => {
  await withConversations(async () => {
    const bare = world.worldConversations(new URLSearchParams());
    assert.equal(placeOf(bare, "bea"), "The Hall", "the label held is bare: the qualification is the read's, not the voice's");
    const page = await pageWithPlaces();
    assert.equal(placeOf(page, "ada"), "The Hall, Castle Solange", "the conversation that moved into Castle Solange's hall says so");
    assert.equal(placeOf(page, "bea"), "The Hall, Brick Row", "and Brick Row's hall says Brick Row");
    assert.equal(placeOf(page, "cyd"), "The Porch", "a name no other place bears needs no house");
    assert.equal(placeOf(page, "dee"), await world.placeWords(P1839.fort), "inside the fort the public reads the fort, alone: the room's own Hall is neither named nor counted");
    assert.doesNotMatch(placeOf(page, "dee"), /Hall/);
    assert.equal(placeOf(page, "eve"), "The Hall", "a maker the registry does not hold: no household is guessed");
    assert.equal(placeOf(page, "fay"), "The Hall", "a held label that is not this point's words is never given a household");
    assert.equal(placeOf(page, "gus"), "The Hall", "aboard adds nothing");
    for (const t of page.live) assert.deepEqual(t.at, { x: Math.round(t.at.x), y: Math.round(t.at.y) }, "the public point is still the rounded one");
  });
});

test("POS-1839 · the place is the LATEST voice's, not the start's: an older voice page still says whose hall the conversation is in now", { skip: NO_WORLD || false }, async () => {
  await withConversations(async () => {
    const page = await pageWithPlaces(new URLSearchParams(`voices=1&voices_before=${T1839 + 60_000}`));
    const ada = page.live.find((t) => t.participants.includes("ada"));
    assert.deepEqual(ada.voices.map((v) => [v.handle, v.x, v.y]), [["ada", P1839.garden.x, P1839.garden.y]], "this page holds only the garden voice");
    assert.equal(ada.place, "The Hall, Castle Solange", "the thread's place is still where it is now");
  });
});

test("POS-1839 · a closed thread keeps its words, and an unread registry adds nothing", { skip: NO_WORLD || false }, async () => {
  world.__setWorldForTest({ marks: MARKS_1839 });
  try {
    const latest = new Map([["t1-ada", { ...P1839.hallA, aboard: false }], ["t2-bea", { ...P1839.hallB, aboard: false }]]);
    const body = () => ({ live: [{ id: "t2-bea", live: true, place: "The Hall" }], closed: [{ id: "t1-ada", live: false, place: "The Hall" }] });
    const out = await withRegistry(() => world.withCurrentPlaces(body(), latest));
    assert.equal(out.closed[0].place, "The Hall", "history is not relabelled from today's ownership");
    assert.equal(out.live[0].place, "The Hall, Brick Row");
    const unread = await world.withCurrentPlaces(body(), latest);   // no registry to read
    assert.equal(unread.live[0].place, "The Hall", "an unread household is never guessed");
  } finally { world.__setWorldForTest(null); }
});

// The lead's FIX (Rivet, #1631): the store's marks (world-serve.mjs § markRecords) carry their author but not the published
// `declared_household`, so through the real provider selection, with store reads on and a snapshot at the very sha the fold serves,
// a Hall made by Castle Solange's resident and declared for Brick Row must still read Brick Row, never its author's house.
test("POS-1839 · on the store-served road a declared household is never replaced by its author's: the store says it cannot, the fold answers", { skip: NO_WORLD || false }, async () => {
  const serve = await import("../src/world-serve.mjs");
  const { publishWorldGraphForTest, resetWorldGraph } = await import("../src/world-graph-snapshot.mjs");
  const declared = MARKS_1839.map((m) => (m.id === "solange/the-hall" ? { ...m, declared_household: "hh:brick-row" } : m));
  const node = (m) => ({ id: m.id, kind: "mark", subkind: m.kind, tier: m.tier ?? null, by: m.by ?? null,
    at_x: m.at?.x ?? null, at_y: m.at?.y ?? null, extent_w: m.extent?.w ?? null, extent_h: m.extent?.h ?? null,
    props: JSON.stringify({ body: m.body ?? "", slot: null, value: m.value ?? null, points: null, parent_dir_mark: null, explicit_parent: m.parent ?? null, far: null }) });
  const was = process.env.WORLD_STORE_READS;
  world.__setWorldForTest({ marks: declared });
  try {
    publishWorldGraphForTest({ meta: [{ key: "as_of_world", value: serve.servedCanonSha(world.WORLD_CLONE) }, { key: "hydration_status", value: "OK" }],
      nodes: declared.map(node), edges: [], events: [], geometryVersions: [], lintFindings: [] }, { label: "pos-1839 declared household" });
    serve.resetStoreSnapshot();
    process.env.WORLD_STORE_READS = "1";
    serve.resetStoreCounters();
    // a held "The Hall" on open ground passes the shared-name gate, and the store answers it (open ground needs no household)
    const latest = new Map([["t-hall", { ...P1839.hallA, aboard: false }], ["t-open", { ...P1839.open, aboard: false }]]);
    const out = await withRegistry(() => world.withCurrentPlaces({ live: [{ id: "t-hall", live: true, place: "The Hall" }, { id: "t-open", live: true, place: "The Hall" }] }, latest));
    assert.equal(out.live[0].place, "The Hall, Brick Row", "the declared house, as the fold publishes it, not the author's Castle Solange");
    assert.equal(out.live[1].place, "The Hall", "a held label that is not this point's words is never given a household");
    const read = serve.storeCounters().by_read.current_place;
    assert.ok(read && read.store >= 1, `the store really answered on this road (a point it needs no household for): ${JSON.stringify(serve.storeCounters())}`);
    assert.equal(serve.storeCounters().cannot_answer["household-grain-not-in-store"], 1, "and said it could not where a household was needed");
  } finally {
    if (was === undefined) delete process.env.WORLD_STORE_READS; else process.env.WORLD_STORE_READS = was;
    resetWorldGraph();
    serve.resetStoreSnapshot();
    world.__setWorldForTest(null);
  }
});

// The lead's FIX on #1633 (8024536407), then Wright's hold (24 December 2026): the town-wide preparation (public marks, ground,
// names and their counts) is made once per published world object, for as long as it is that world, never once per thread or per
// read; a new world is prepared afresh, and nothing point-specific or household-named is kept.
test("POS-1839 · a world is prepared once, however many live threads and reads it serves; a new world is prepared afresh", { skip: NO_WORLD || false }, async () => {
  let asked = 0;
  const counted = (marks) => ({ get marks() { asked++; return marks; } });   // every preparation reads the world's marks
  const live = (ids) => ({ live: ids.map((id) => ({ id, live: true, place: "The Hall" })) });
  const at = new Map([["t-a", { ...P1839.hallA, aboard: false }], ["t-b", { ...P1839.hallB, aboard: false }], ["t-c", { ...P1839.hallA, x: P1839.hallA.x + 3, aboard: false }]]);
  try {
    world.__setWorldForTest(counted(MARKS_1839));
    const one = await withRegistry(() => world.withCurrentPlaces(live(["t-a"]), at));
    const perWorld = asked;
    assert.ok(perWorld > 0, "the read prepared its world");
    assert.equal(one.live[0].place, "The Hall, Castle Solange");
    world.__setWorldForTest(counted(MARKS_1839));   // another world object: prepared afresh, by a read of three threads
    asked = 0;
    const three = await withRegistry(() => world.withCurrentPlaces(live(["t-a", "t-b", "t-c"]), at));
    assert.equal(asked, perWorld, `three live threads cost one preparation, as one did (${asked} reads of the marks, against ${perWorld})`);
    assert.deepEqual(three.live.map((t) => t.place), ["The Hall, Castle Solange", "The Hall, Brick Row", "The Hall, Castle Solange"], "each at its own latest point");
    asked = 0;
    const again = await withRegistry(() => world.withCurrentPlaces(live(["t-b"]), at));
    assert.equal(asked, 0, "the next read of the same world uses its preparation");
    assert.equal(again.live[0].place, "The Hall, Brick Row");
    // a new publish: with Castle Solange's and the stray Halls gone, Brick Row's is the only Hall
    world.__setWorldForTest(counted(MARKS_1839.filter((m) => !["solange/the-hall", "stray/the-hall"].includes(m.id))));
    asked = 0;
    const after = await withRegistry(() => world.withCurrentPlaces(live(["t-b"]), at));
    assert.ok(asked > 0, "a new world is prepared afresh: nothing is kept from the world before");
    assert.equal(after.live[0].place, "The Hall", "a name now the town's only one needs no house");
  } finally { world.__setWorldForTest(null); }
});

test("POS-1839 · once the office listens, the world is prepared in the background, and the first live page reads that preparation", { skip: NO_WORLD || false }, async () => {
  let asked = 0;
  const counted = (marks) => ({ get marks() { asked++; return marks; } });
  try {
    world.__setWorldForTest(counted(MARKS_1839));
    world.startCurrentPlacesWarmer({ intervalMs: 60_000 });   // the server calls this once it listens
    for (let i = 0; i < 50 && asked === 0; i++) await new Promise((ok) => setTimeout(ok, 10));
    assert.ok(asked > 0, "prepared without any read asking");
    const before = asked;
    const at = new Map([["t-b", { ...P1839.hallB, aboard: false }]]);
    const page = await withRegistry(() => world.withCurrentPlaces({ live: [{ id: "t-b", live: true, place: "The Hall" }] }, at));
    assert.equal(page.live[0].place, "The Hall, Brick Row");
    assert.equal(asked, before, "the read used the preparation made ahead, and prepared nothing itself");
  } finally { world.__setWorldForTest(null); }
});

test("POS-1839 · the shared-name gate turns away only words that end with no shared name", () => {
  const shared = new Set(["The Hall", "Porch Bowl", "Odd, Comma House"]);
  for (const w of ["The Hall", "near The Hall", "the Annex, The Hall", "Back Room, the Annex, Porch Bowl", "Odd, Comma House", "Nook, Odd, Comma House"])
    assert.equal(world.mayNameShared(w, shared), true, w);
  for (const w of ["The Porch", "The Hall Annex", "The Hall, the Garden", "open ground", "near the Garden", ""])
    assert.equal(world.mayNameShared(w, shared), false, w);
  assert.equal(world.mayNameShared("The Hall", new Set()), false, "no shared name, nothing to qualify");
});

test("POS-1839 · a preparation is used only for the world it was made from; currentPlaceFrom stays pure for any list", { skip: NO_WORLD || false }, () => {
  const nameOf = (m) => ({ solange: "Castle Solange", brick: "Brick Row" })[m.by] ?? null;
  const w = { marks: MARKS_1839 };
  const prep = world.currentPlacePrep(w, verbs);
  for (const p of Object.values(P1839)) assert.deepEqual(world.currentPlaceFrom(w, p, verbs, nameOf, prep), world.currentPlaceFrom(w, p, verbs, nameOf), `the same answer prepared or not at ${JSON.stringify(p)}`);
  const lone = { marks: MARKS_1839.filter((m) => m.id !== "solange/the-hall" && m.id !== "stray/the-hall") };
  assert.equal(world.currentPlaceFrom(lone, P1839.hallB, verbs, nameOf, prep).qualified, null, "another world's preparation is not borrowed: Brick Row's Hall is alone here");
});

test("POS-1839 · the words, the mark and the household are one derivation: currentPlaceFrom over the public marks", { skip: NO_WORLD || false }, () => {
  const nameOf = (m) => ({ solange: "Castle Solange", brick: "Brick Row", fortholders: "The Fortholders" })[m.by] ?? null;
  const w = { marks: MARKS_1839 };
  assert.deepEqual(world.currentPlaceFrom(w, P1839.hallA, verbs, nameOf), { words: "The Hall", qualified: "The Hall, Castle Solange" });
  assert.deepEqual(world.currentPlaceFrom(w, P1839.porch, verbs, nameOf), { words: "The Porch", qualified: null });
  assert.equal(world.currentPlaceFrom(w, P1839.open, verbs, nameOf).qualified, null, "open ground names no mark");
  assert.equal(world.currentPlaceFrom(w, P1839.hallA, verbs, () => "The Hall").qualified, null, "words that already say the house are not said twice");
  // the household is asked of the PUBLISHED mark, whose `declared_household` the containment chain's projection does not carry
  const declared = { marks: MARKS_1839.map((m) => (m.id === "solange/the-hall" ? { ...m, declared_household: "hh:brick-row" } : m)) };
  const byDeclared = (m) => (m.declared_household === "hh:brick-row" ? "Brick Row" : nameOf(m));
  assert.equal(world.currentPlaceFrom(declared, P1839.hallA, verbs, byDeclared).qualified, "The Hall, Brick Row", "a declared house, never its author's");
});
