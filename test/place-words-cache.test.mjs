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
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { NO_WORLD, worldModuleUrl } from "./fixture-paths.mjs";
import { installActsPen, uninstallActsPen, withRecordOn } from "./acts-pen-stub.mjs";

const world = NO_WORLD ? null : await import("../src/world.mjs");
const verbs = NO_WORLD ? null : await import(worldModuleUrl("tools/world-verbs.mjs"));
const geom = NO_WORLD ? null : await import(worldModuleUrl("tools/geometry.mjs"));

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
    // a label of two names is told from the fold's world without that read (§ plainPlaceFrom), the declared house included
    serve.resetStoreCounters();
    const garden = [FRAME, ...placeMark("the-town/the-lawn", "sited", { x: 30000, y: 0 }, 600, "The Lawn"), ...placeMark("solange/a-nook", "sited", { x: 30000, y: 0 }, 20, "The Nook"), ...placeMark("brick/a-nook", "sited", { x: 30100, y: 0 }, 20, "The Nook")]
      .map((m) => (m.id === "solange/a-nook" ? { ...m, declared_household: "hh:brick-row" } : m));
    world.__setWorldForTest({ marks: garden });
    const nook = await withRegistry(() => world.withCurrentPlaces({ live: [{ id: "t-nook", live: true, place: "The Nook, The Lawn" }] }, new Map([["t-nook", { x: 30000, y: 0, aboard: false }]])));
    assert.equal(nook.live[0].place, "The Nook, Brick Row, The Lawn");
    assert.equal(serve.storeCounters().by_read.current_place, undefined, "and the place was never looked up");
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

test("POS-1839 · the shared-name gate turns away only words that neither begin nor end with a shared name", () => {
  const shared = new Set(["The Hall", "Porch Bowl", "Odd, Comma House"]);
  for (const w of ["The Hall", "near The Hall", "the Annex, The Hall", "Back Room, the Annex, Porch Bowl", "Odd, Comma House", "Nook, Odd, Comma House",
    "The Hall, the Garden", "Odd, Comma House, the Garden", "Porch Bowl, the Annex, Back Room"])   // the inner name shared, before the outer one
    assert.equal(world.mayNameShared(w, shared), true, w);
  for (const w of ["The Porch", "The Hall Annex", "The Hall Annex, the Garden", "Odd, the Garden", "open ground", "near the Garden", ""])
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

// Emily and Kogane (Shard House), 29 December 2026, walking week 54 on the Testing site: a conversation on the Porch read "the Porch, the Town Centre", though
// six places are called the Porch. The words are "inner, outer", and it is the INNER name that is shared. Invented marks, on one stretch of the town's own ground.
const S1839 = { ground: { x: 20000, y: 0 }, porchG: { x: 19900, y: 0 }, porchB: { x: 20000, y: 0 }, porchLost: { x: 20100, y: 0 }, bench: { x: 20200, y: 0 },
  keep: { x: 21000, y: 0 }, keepPorch: { x: 21000, y: 0 }, wingOne: { x: 22000, y: 0 }, wingTwo: { x: 23000, y: 0 } };
const MARKS_INNER = [FRAME,
  ...placeMark("the-town/the-square", "sited", S1839.ground, 600, "the Square"),
  ...placeMark("gael/the-porch", "sited", S1839.porchG, 20, "the Porch"),
  ...placeMark("brick/the-porch", "sited", S1839.porchB, 20, "the Porch"),
  ...placeMark("stray/the-porch", "sited", S1839.porchLost, 20, "the Porch"),    // its maker stands in no household the registry holds
  ...placeMark("brick/the-bench", "sited", S1839.bench, 20, "the Bench"),
  ...placeMark("solange/castle-solange", "sited", S1839.keep, 200, "Castle Solange's Keep"),
  ...placeMark("solange-jr/the-porch", "sited", S1839.keepPorch, 20, "the Porch"), // in the keep, by a housemate of its maker
  ...placeMark("brick/the-wing", "sited", S1839.wingOne, 200, "the Wing"),
  ...placeMark("gael/another-porch", "sited", S1839.wingOne, 20, "the Porch"),
  ...placeMark("solange/the-wing", "sited", S1839.wingTwo, 200, "the Wing"),
  ...placeMark("solange/the-porch", "sited", S1839.wingTwo, 20, "the Porch"),
];
const HOUSE_INNER = { gael: "Gael (Mama / the Lighthouse)", brick: "Brick Row", solange: "Castle Solange", "solange-jr": "Castle Solange" };
const atInner = (p, nameOf = (m) => HOUSE_INNER[m.by] ?? null, marks = MARKS_INNER) => world.currentPlaceFrom({ marks }, p, verbs, nameOf);

test("POS-1839 · a shared inner name says whose it is, before the outer one", { skip: NO_WORLD || false }, () => {
  assert.deepEqual(atInner(S1839.porchG), { words: "the Porch, the Square", qualified: "the Porch, Gael (Mama / the Lighthouse), the Square" });
  assert.deepEqual(atInner(S1839.porchB), { words: "the Porch, the Square", qualified: "the Porch, Brick Row, the Square" });
  // the household is the published mark's, a declared one included, never its author's
  const declared = MARKS_INNER.map((m) => (m.id === "gael/the-porch" ? { ...m, declared_household: "hh:brick-row" } : m));
  assert.equal(atInner(S1839.porchG, (m) => (m.declared_household ? "Brick Row" : HOUSE_INNER[m.by] ?? null), declared).qualified, "the Porch, Brick Row, the Square");
});

test("POS-1839 · where both names are shared each says whose it is, and one household is said once", { skip: NO_WORLD || false }, () => {
  assert.deepEqual(atInner(S1839.wingOne), { words: "the Porch, the Wing", qualified: "the Porch, Gael (Mama / the Lighthouse), the Wing, Brick Row" });
  assert.deepEqual(atInner(S1839.wingTwo), { words: "the Porch, the Wing", qualified: "the Porch, the Wing, Castle Solange" }, "both are Castle Solange's: said once, at the end, as it was");
});

test("POS-1839 · what already says whose it is, or can't be told, stays as it was", { skip: NO_WORLD || false }, () => {
  assert.deepEqual(atInner(S1839.keepPorch), { words: "the Porch, Castle Solange's Keep", qualified: null }, "the outer place is the same household's");
  assert.deepEqual(atInner(S1839.bench), { words: "the Bench, the Square", qualified: null }, "a unique inner name on shared ground");
  assert.deepEqual(atInner(S1839.porchLost), { words: "the Porch, the Square", qualified: null }, "a house the registry doesn't hold is never guessed");
  assert.equal(atInner(S1839.porchG, () => "the Square").qualified, null, "words that already say the house are not said twice");
  // no household is asked of the registry (or, on the store's road, of the fold) for words with no shared name
  let asked = 0; atInner(S1839.bench, () => { asked++; return "x"; });
  assert.equal(asked, 0, "a unique place asks for no household");
});

test("POS-1839 · on the conversations page a live thread on a shared Porch says whose; a closed one keeps its words", { skip: NO_WORLD || false }, async () => {
  world.__setWorldForTest({ marks: MARKS_INNER });
  installActsPen({ households: [{ slug: "gael-mama-the-lighthouse", ord: 1, name: "Gael (Mama / the Lighthouse)", residents: ["gael"] }, { slug: "brick-row", ord: 2, name: "Brick Row", residents: ["brick"] }] });
  try {
    await withRecordOn(async () => {
      const latest = new Map([["t-g", { ...S1839.porchG, aboard: false }], ["t-b", { ...S1839.porchB, aboard: false }], ["t-n", { ...S1839.bench, aboard: false }], ["t-a", { ...S1839.porchG, aboard: true }], ["t-c", { ...S1839.porchG, aboard: false }]]);
      const thread = (id, place, live = true) => ({ id, live, place }), held = await world.placeWords(S1839.porchG);
      assert.equal(held, "the Porch, the Square", "the label a voice holds is bare");
      const out = await world.withCurrentPlaces({ live: [thread("t-g", held), thread("t-b", held), thread("t-n", "the Bench, the Square"), thread("t-a", held)], closed: [thread("t-c", held, false)], find: { room: thread("t-g", held) } }, latest);
      assert.deepEqual(out.live.map((t) => t.place), ["the Porch, Gael (Mama / the Lighthouse), the Square", "the Porch, Brick Row, the Square", "the Bench, the Square", held]);
      assert.equal(out.closed[0].place, held);
      assert.equal(out.find.room.place, "the Porch, Gael (Mama / the Lighthouse), the Square", "a found room's header too");
      const closed = await world.withCurrentPlaces({ live: [thread("t-b", held)], closed: [], find: { room: thread("t-c", held, false) } }, latest);
      assert.equal(closed.find.room.place, held, "a closed room found by name keeps the words it was recorded with");
      assert.equal(closed.live[0].place, "the Porch, Brick Row, the Square", "beside a live one, which says whose");
      // a fault in the answer without the chain costs the page nothing: the lookup answers
      const [nameOf, prepared] = await world.currentPlacesReady(), broken = { ...prepared, prep: { ...prepared.prep, get byName() { throw new Error("a fault"); } } };
      const still = await world.withCurrentPlaces({ live: [thread("t-g", held)] }, latest, Promise.resolve([nameOf, broken]));
      assert.equal(still.live[0].place, "the Porch, Gael (Mama / the Lighthouse), the Square");
      // nor does an engine whose exact test can't be had
      for (const geom of [null, {}]) {
        const without = await world.withCurrentPlaces({ live: [thread("t-g", held)] }, latest, Promise.resolve([nameOf, { ...prepared, geom }]));
        assert.equal(without.live[0].place, "the Porch, Gael (Mama / the Lighthouse), the Square");
      }
    });
  } finally { uninstallActsPen(); world.__setWorldForTest(null); }
});

test("POS-1839 with POS-2084 · one answer both labels its place and covers a word in its line, from the memory and from the record; neither changes the other", { skip: NO_WORLD || false }, async (t) => {
  const line = "Olé 🎉 Quillonia, sit down", word = "Quillonia", shown = "Olé 🎉 [a name], sit down", at = Date.now() - 60_000, dir = mkdtempSync(join(tmpdir(), "place-and-cover-")), list = join(dir, "list.json"), log = join(dir, "voices.jsonl");
  const { __forgetCoveredWords, PART_NOTE } = await import("../src/covered-words.mjs"), { createVoices } = await import("../src/voices.mjs"), talk = await import("../world2/tools/conversations.mjs");
  const bare = await (async () => { world.__setWorldForTest({ marks: MARKS_INNER }); return world.placeWords(S1839.porchG); })(), whole = "the Porch, Gael (Mama / the Lighthouse), the Square";
  writeFileSync(list, JSON.stringify([{ act: "900700", start: Array.from(line.slice(0, line.indexOf(word))).length, length: word.length, instead: "[a name]", sha256: createHash("sha256").update(word).digest("hex") }]));
  writeFileSync(log, JSON.stringify({ at: new Date(at).toISOString(), handle: "gael", text: line, ...S1839.porchG, place: bare, aboard: false, id: 900700 }) + "\n");
  installActsPen({ households: [{ slug: "gael-mama-the-lighthouse", ord: 1, name: "Gael (Mama / the Lighthouse)", residents: ["gael"] }, { slug: "brick-row", ord: 2, name: "Brick Row", residents: ["brick"] }] });
  t.after(() => { uninstallActsPen(); world.__setWorldForTest(null); delete process.env.COVERED_WORDS_FILE; __forgetCoveredWords(); });
  const memory = () => { const latest = new Map(), body = createVoices({ standpoint: async () => ({ placed: false }), logPath: log }).conversations({ latestOut: latest }); return [body, latest]; };
  const record = () => {
    const { voices } = talk.voiceRecords([{ id: 900700, action: "say", actor: "gael", at: new Date(at), at_anchor: talk.WORLD_ANCHOR, at_dx: S1839.porchG.x, at_dy: S1839.porchG.y, payload: { text: line, place: bare, aboard: false } }]);
    const room = talk.roomsOf(voices)[0], thread = talk.threadOf(room, { live: true, voiceCap: 80 });
    return [{ live: [thread] }, new Map([[thread.id, { x: voices[0].x, y: voices[0].y, aboard: false }]])];
  };
  await withRecordOn(async () => {
    for (const [road, read] of [["memory", memory], ["record", record]]) for (const covered of [true, false]) {
      if (covered) process.env.COVERED_WORDS_FILE = list; else delete process.env.COVERED_WORDS_FILE; __forgetCoveredWords();
      const [thread] = (await world.withCurrentPlaces(...read())).live;
      assert.equal(thread.place, whole, `${road}: whose Porch it is, covered or not`);
      assert.deepEqual(thread.voices.map((v) => [v.said, v.words_note]), [covered ? [shown, PART_NOTE] : [line, undefined]], `${road}: the line, ${covered ? "covered" : "as spoken"}`);
      assert.equal(JSON.stringify(thread).includes(word), !covered);
    }
  });
});

// The answer without the chain (world.mjs § plainPlaceFrom) repeats a rule of the World's engine, "innermost (smallest) first" (tools/world-verbs.mjs §
// containmentChain). These hold the two together: it gives the chain's own answer, or says it can't tell. It never asks the chain about more than one mark.
const alone = NO_WORLD ? null : { ...verbs, containmentChain: (p, list) => { assert.equal(list.length, 1, "the chain was asked to nest"); return verbs.containmentChain(p, list); } };

test("POS-1839 · without the chain: a shared inner name says whose it is, and what can't be told is left to the chain", { skip: NO_WORLD || false }, () => {
  const prep = world.currentPlacePrep({ marks: MARKS_INNER }, verbs), nameOf = (m) => HOUSE_INNER[m.by] ?? null, plain = (label, p, pr = prep) => world.plainPlaceFrom(pr, label, p, alone, nameOf, geom);
  assert.equal(plain("the Porch, the Square", S1839.porchG), "the Porch, Gael (Mama / the Lighthouse), the Square");
  assert.equal(plain("the Porch, Castle Solange's Keep", S1839.keepPorch), null, "the outer place is the same household's");
  assert.equal(plain("the Porch, the Square", S1839.porchLost), null, "a house the registry doesn't hold");
  assert.equal(plain("the Porch, the Square", S1839.bench), null, "a held label that is not this point's words");
  assert.equal(plain("the Porch, the Wing", S1839.wingOne), undefined, "a shared outer name is the chain's");
  assert.equal(plain("the Porch, the Square", S1839.keepPorch), undefined, "an outer place that doesn't hold the point");
  assert.equal(plain("near the Porch", S1839.porchG), undefined, "one name");
  // a bigger place that holds the point, however it lies, and a smaller one that sticks out of the square
  const with1 = (id, at, size) => world.currentPlacePrep({ marks: [...MARKS_INNER, ...placeMark(id, "sited", at, size, id)] }, verbs);
  assert.equal(plain("the Porch, the Square", S1839.porchG, with1("sea/around", S1839.ground, 700)), undefined, "a larger place around the outer one");
  assert.equal(plain("the Porch, the Square", S1839.porchG, with1("sea/beside", { x: 19500, y: 0 }, 1000)), undefined, "a larger place that only overlaps it");
  assert.equal(plain("the Porch, the Square", S1839.porchG, with1("sea/across", { x: 19700, y: 0 }, 420)), undefined, "a smaller place that sticks out of it");
  const kite = placeMark("sea/kite", "sited", S1839.porchG, 40, "sea/kite"); kite[0].points = [{ x: 19880, y: -20 }, { x: 19920, y: -20 }, { x: 19900, y: 400 }];
  assert.equal(plain("the Porch, the Square", S1839.porchG, world.currentPlacePrep({ marks: [...MARKS_INNER, ...kite] }, verbs)), undefined, "a smaller place whose outline sticks out of it, though its extent doesn't");
});

test("POS-1839 · without the chain: a smaller place that sticks out of a drawn outline between its corners is left to the chain, whose words there name one place", { skip: NO_WORLD || false }, () => {
  // recorded in the review of #1766 (seed 77, world 2153, cut down): all nine points of the inner box are inside the outline, too few of its cells are, and the old label got a household
  const ring = [[401, -238], [346, -12], [124, 64], [-24, 268], [-202, 71], [-511, 139], [-431, -153], [-435, -324], [-511, -615], [-267, -717], [-14, -822], [94, -497], [303, -442]].map(([x, y]) => ({ x, y }));
  const sited = (id, at, extent, more = {}) => ({ id, by: id.split("/")[0], kind: "sited", tier: "public", at, extent, ...more }), named = (parent, value) => ({ id: `${parent}-n`, by: parent.split("/")[0], kind: "naming", parent, value });
  const marks = [FRAME, sited("o0/outer", { x: -55, y: -277 }, { w: 912, h: 1090 }, { points: ring }), named("o0/outer", "Outer 0"), sited("i1/in", { x: -261, y: 65 }, { w: 187, h: 26 }), named("i1/in", "Inner 1"),
    sited("i5/in", { x: -220, y: -364 }, { w: 182, h: 182 }), named("i5/in", "Inner 1")];   // elsewhere: it makes "Inner 1" a shared name
  const w = { marks }, prep = world.currentPlacePrep(w, verbs), at = { x: -261, y: 65 }, nameOf = (m) => `House ${m.by}`;
  assert.equal(world.currentPlaceFrom(w, at, verbs, nameOf, prep).words, "Inner 1", "the engine's words");
  assert.equal(world.plainPlaceFrom(prep, "Inner 1, Outer 0", at, alone, nameOf, geom), undefined);
});

test("POS-1839 · without the chain, over the pinned World: the engine's own answer at every shared name's place, at its edges and where places overlap", { skip: NO_WORLD || false }, () => {
  const w = JSON.parse(readFileSync(new URL("../WORLD/world-state.json", worldModuleUrl("tools/world-verbs.mjs")), "utf8")), prep = world.currentPlacePrep(w, verbs), nameOf = (m) => m.declared_household ?? m.by;
  const asked = new Map(), chain = (p) => { const k = p.x + "," + p.y; return asked.get(k) ?? asked.set(k, world.currentPlaceFrom(w, p, verbs, nameOf, prep)).get(k); };
  const opens = (l) => l.includes(", ") && world.mayNameShared(l, prep.shared), box = ({ at, extent: e }) => [at.x - (e?.w ?? 0) / 2, at.x + (e?.w ?? 0) / 2, at.y - (e?.h ?? 0) / 2, at.y + (e?.h ?? 0) / 2];
  const places = prep.ground.filter((m) => m.at && m.id !== FRAME.id), told = { centre: [0, 0], edge: [0, 0], overlap: [0, 0] };
  const hold = (kind, p, label) => { for (const l of new Set([label, chain(p).words])) { if (!opens(l)) continue;
    const got = world.plainPlaceFrom(prep, l, p, alone, nameOf, geom), here = chain(p); told[kind][1]++; if (got === undefined) continue; told[kind][0]++;
    assert.equal(got, here.words === l ? here.qualified : null, `${kind} · "${l}" at ${JSON.stringify(p)}, where the chain says "${here.words}"`); } };
  for (const m of places) { const label = chain({ x: m.at.x, y: m.at.y }).words; if (!opens(label)) continue;
    const [a, b, c, d] = box(m), { x, y } = m.at; hold("centre", { x, y }, label);
    for (const e of [-0.05, 0.05]) for (const [px, py] of [[a - e, y], [b + e, y], [x, c - e], [x, d + e], [a - e, c - e], [b + e, d + e], [a - e, d + e], [b + e, c - e]]) hold("edge", { x: px, y: py }, label);
    for (const n of places) { const [e, f, g, h] = box(n), x0 = Math.max(a, e), x1 = Math.min(b, f), y0 = Math.max(c, g), y1 = Math.min(d, h); if (n === m || x0 >= x1 || y0 >= y1 || (e <= a && f >= b && g <= c && h >= d)) continue;
      for (const [px, py] of [[(x0 + x1) / 2, (y0 + y1) / 2], [x0 + 0.05, y0 + 0.05], [x1 - 0.05, y1 - 0.05]]) hold("overlap", { x: px, y: py }, label); } }
  assert.ok(told.centre[1] > 50 && told.edge[1] > 1000 && told.overlap[1] > 100, `the pinned World has places to compare: ${JSON.stringify(told)}`);
  assert.ok(told.centre[0] >= 0.6 * told.centre[1], `and most are told without the chain: ${JSON.stringify(told)}`);
});
