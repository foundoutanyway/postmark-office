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
import { NO_WORLD, worldModuleUrl } from "./fixture-paths.mjs";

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
