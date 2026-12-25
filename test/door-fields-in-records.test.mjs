// door-fields-in-records.test.mjs — a door's into, lands_at and requires ride the
// records a reader is handed (POS-1525).
//
// The pad door on the Launching Pad (the-town/pad-to-the-moon) holds `into` and
// `requires` on World main, and the fold publishes them (WLD-253). Two record
// shapes dropped them: the v1 read's lean record (src/world-read-shape.mjs §
// KEEP) and the store's published record (world2/tools/apex-reads.mjs §
// PUBLISHED_KEYS). A reader of either took a working door for an unfinished one.
// These pin that both carry the three fields as written, that a `requires`
// written `shown: false` keeps only its line (the refusal's rule, as in World
// 586's close look), and that nothing else changes.
//   node --test test/door-fields-in-records.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { leanRecord } from "../src/world-read-shape.mjs";
import * as apex from "../world2/tools/apex-reads.mjs";

// The pad door's own fields, as World main holds them (WORLD/marks/the-town/pad-to-the-moon/mark.md).
const PAD_REQUIRES = Object.freeze({ in: "vermillion/lunar-launch-lock", holds: ["vermillion/lunar-launch-key"],
  says: "The Moon door opens when the launch key is in Vermillion's launch lock.", shown: true });
const PAD = Object.freeze({ id: "the-town/pad-to-the-moon", by: "the-town", kind: "door", tier: "constitution",
  at: { x: -95579.8, y: -96832.9 }, extent: { w: 4, h: 4 }, into: "vermillion/moon-landing-flats", requires: PAD_REQUIRES,
  body: "The pad door: a square of rock at the centre of the ring.", weight: 0 });
const HIDDEN = Object.freeze({ in: "the-town/riddle-box", holds: ["the-town/brass-key"], says: "A key, somewhere.", shown: false });

// ── the v1 read's lean record ───────────────────────────────────────────────

test("POS-1525 v1: the pad door's lean record says where it leads and what it asks for, as written", () => {
  const r = leanRecord(PAD);
  assert.equal(r.into, "vermillion/moon-landing-flats");
  assert.deepEqual(r.requires, PAD_REQUIRES);
  assert.equal("lands_at" in r, false, "a field the door does not write is not invented");
  assert.equal(r.body, PAD.body);
});

test("POS-1525 v1: a door's lands_at rides, and a shown: false requires keeps only its line", () => {
  const r = leanRecord({ ...PAD, lands_at: "vermillion/landing-pad-inside", requires: HIDDEN });
  assert.equal(r.lands_at, "vermillion/landing-pad-inside");
  assert.deepEqual(r.requires, { says: "A key, somewhere.", shown: false }, "nothing it asks for, and nowhere it looks");
  assert.deepEqual(leanRecord({ ...PAD, requires: { ...HIDDEN, shown: "false" } }).requires, { says: "A key, somewhere.", shown: false },
    "the string spelling the door law accepts is read the same way");
});

test("POS-1525 v1: a record with no door field is unchanged", () => {
  const plain = { id: "a/house", by: "a", kind: "sited", tier: "market", at: { x: 1, y: 2 }, extent: { w: 3, h: 3 }, body: "a house", weight: 4, stamps: 9 };
  assert.deepEqual(Object.keys(leanRecord(plain)).sort(), ["at", "body", "by", "extent", "id", "kind", "tier", "weight"]);
});

// ── the store's published record ────────────────────────────────────────────

const doorRow = (data) => ({
  slug: "the-town/pad-to-the-moon", kind: "door", owner: "the-town", household: "hh:starforge",
  body: PAD.body, geometry: { at: PAD.at, extent: PAD.extent }, data: { tier: "constitution", ...data }, status: "standing", parent: null,
});

test("POS-1525 store: the published record carries a door's fields, in the fold's order", () => {
  const pub = apex.publishedRecordOf(apex.markRecordOf(doorRow({ into: PAD.into, requires: PAD_REQUIRES, entry: { word: "neutral" } })));
  assert.equal(pub.into, "vermillion/moon-landing-flats");
  assert.deepEqual(pub.requires, PAD_REQUIRES);
  assert.equal("lands_at" in pub, false);
  const keys = Object.keys(pub);
  assert.ok(keys.indexOf("entry") < keys.indexOf("into") && keys.indexOf("into") < keys.indexOf("requires"), "entry, then into, then requires");
  const k = apex.PUBLISHED_KEYS;
  assert.deepEqual(k.slice(k.indexOf("entry"), k.indexOf("entry") + 5), ["entry", "into", "lands_at", "requires", "class"],
    "the fold's own order (marks-fold.mjs § the published mark)");
});

test("POS-1525 store: a shown: false requires keeps only its line", () => {
  const pub = apex.publishedRecordOf(apex.markRecordOf(doorRow({ into: PAD.into, requires: HIDDEN })));
  assert.deepEqual(pub.requires, { says: "A key, somewhere.", shown: false });
});

test("POS-1525 store: a class or property carries no door field, as the fold publishes none on one", () => {
  for (const kind of ["class", "property"]) {
    const pub = apex.publishedRecordOf({ id: `the-town/an-edge-${kind}`, kind, by: "the-town", tier: "constitution", requires: PAD_REQUIRES, into: "x/y" });
    assert.equal("requires" in pub, false, kind);
    assert.equal("into" in pub, false, kind);
  }
});
