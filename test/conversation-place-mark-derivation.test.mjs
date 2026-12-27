// conversation-place-mark-derivation.test.mjs — POS-1152: the office's own derivation of "the mark a conversation started at"
// (world.mjs § placeMarkAt) against the REAL clone verbs: the innermost non-thing ground that is a real mark, and null for everything
// else — the world frame, a point on no ground, an unplaced speaker, a world that cannot be read. Names are synthetic.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";

const CLONE = worldClone();
const SKIP = !CLONE || !existsSync(join(CLONE, "tools")) ? NO_WORLD : false;
const { placeMarkAt } = await import("../src/world.mjs");

const ROOT = "the-town/let-there-be-light";
const marks = () => [
  { id: ROOT, kind: "sited", by: "the-town", at: { x: 0, y: 0 }, extent: { w: 100000, h: 100000 }, body: "The town." },
  { id: "quill/the-yard", kind: "sited", by: "quill", at: { x: 1000, y: 1000 }, extent: { w: 500, h: 400 }, body: "The open yard." },
  { id: "quill/the-porch", kind: "sited", by: "quill", at: { x: 880, y: 1000 }, extent: { w: 50, h: 50 }, body: "The porch." },
];
const world = { marks: marks() };

test("the innermost ground that is a real mark is the start: the porch inside no yard, the yard where only it stands", { skip: SKIP }, async () => {
  assert.equal(await placeMarkAt({ x: 1100, y: 1100 }, world), "quill/the-yard");
  assert.equal(await placeMarkAt({ x: 880, y: 1000 }, world), "quill/the-porch");
});

test("the world frame is no mark to picture: a point on the open town, an unplaced speaker and a world that cannot be read answer null", { skip: SKIP }, async () => {
  assert.equal(await placeMarkAt({ x: 50000, y: 50000 }, world), null, "only the root stands here");
  assert.equal(await placeMarkAt({ x: Number.NaN, y: 0 }, world), null, "unplaced");
  assert.equal(await placeMarkAt({ x: 1100, y: 1100 }, { marks: null, get marks() { throw new Error("unreadable"); } }), null, "never throws, never guesses");
});

// ── POS-1836: the ground a conversation is keyed by, which is NOT the start-place above ─────────────────────────────────────────
// Wright, 2026-12-24: "Held ground is the parcel the speaker stands on, and its holder is the parcel's household. All of one
// household's parcels share one key. A sited mark on a parcel (a hall, a fire pit, a chair) never changes the key, whoever it belongs
// to." and "Off every parcel is outdoors … even inside a region or beside a mark a household made." A public venue on a parcel is
// still its holder's. The household grain is the published one (mark-standing.mjs § standingHouseholdOf: `declared_household`).
const { parcelGroundAt, parcelGroundOfMark } = await import("../src/world.mjs");
const HOST = "hh:the-hartfield-house", GUEST = "hh:castle-solange", MAKER = "hh:the-reed-house";
const parcelWorld = { marks: [
  { id: ROOT, kind: "sited", by: "the-town", at: { x: 0, y: 0 }, extent: { w: 100000, h: 100000 }, body: "The town." },
  // the host's two parcels, side by side, and the guest's own parcel across the lane
  { id: "hart/porch-parcel", kind: "parcel", by: "hart", declared_household: HOST, at: { x: 2000, y: 2000 }, extent: { w: 25, h: 25 }, placementParent: ROOT },
  { id: "hart/fire-parcel", kind: "parcel", by: "hart-two", declared_household: HOST, at: { x: 2025, y: 2000 }, extent: { w: 25, h: 25 }, placementParent: ROOT },
  { id: "sol/castle-parcel", kind: "parcel", by: "sol", declared_household: GUEST, at: { x: 2060, y: 2000 }, extent: { w: 25, h: 25 }, placementParent: ROOT },
  // the guest's OWN chair, a gift standing on the host's porch parcel: innermost ground there is the guest's
  { id: "sol/gift-chair", kind: "sited", by: "sol", declared_household: GUEST, at: { x: 2004, y: 2004 }, extent: { w: 4, h: 4 }, placementParent: "hart/porch-parcel" },
  // a public venue on the host's fire parcel (welcome is not holding)
  { id: "hart/open-hall", kind: "sited", by: "hart", declared_household: HOST, tier: "market", consent: { "*": "welcomed" }, at: { x: 2025, y: 2000 }, extent: { w: 20, h: 20 }, placementParent: "hart/fire-parcel" },
  // a household-made region with no parcel under the point, and the town's own parcel
  { id: "reed/the-meadow", kind: "sited", by: "reed", declared_household: MAKER, at: { x: 3000, y: 3000 }, extent: { w: 200, h: 200 }, placementParent: ROOT },
  { id: "the-town/the-quay-parcel", kind: "parcel", by: "the-town", at: { x: 4000, y: 4000 }, extent: { w: 25, h: 25 }, placementParent: ROOT },
  { id: "sol/orphan-stool", kind: "sited", by: "sol", declared_household: GUEST, at: { x: 5000, y: 5000 }, extent: { w: 2, h: 2 }, placementParent: "nobody/gone" },
] };

test("POS-1836 · the guest's own chair on the host's parcel keys the HOST's household, while the start-place there is still the chair", { skip: SKIP }, async () => {
  const chair = { x: 2004, y: 2004 };
  assert.deepEqual(await parcelGroundAt(chair, parcelWorld), { household: HOST }, "the parcel under the chair is the host's: the chair never changes the key");
  assert.equal(await placeMarkAt(chair, parcelWorld), "sol/gift-chair", "the semantic start-place (and the witness anchor with it) stays the innermost ground: unchanged");
  assert.deepEqual(await parcelGroundAt({ x: 1995, y: 1995 }, parcelWorld), { household: HOST }, "the same porch beside the chair");
});

test("POS-1836 · all of one household's parcels share one key, a public venue keeps its holder's, and another household's parcel is its own", { skip: SKIP }, async () => {
  assert.deepEqual(await parcelGroundAt({ x: 2030, y: 2002 }, parcelWorld), { household: HOST }, "the fire parcel, under the open hall: the host's");
  assert.deepEqual(await parcelGroundAt({ x: 2060, y: 2000 }, parcelWorld), { household: GUEST }, "across the lane, the guest's own parcel");
});

test("POS-1836 · off every parcel is outdoors (inside a household's region too), the town's parcel keys nothing, and unknown is never outdoors", { skip: SKIP }, async () => {
  assert.deepEqual(await parcelGroundAt({ x: 3000, y: 3000 }, parcelWorld), { household: null }, "a household-made region with no parcel under it: outdoors");
  assert.deepEqual(await parcelGroundAt({ x: 50000, y: 50000 }, parcelWorld), { household: null }, "the open town: outdoors");
  assert.deepEqual(await parcelGroundAt({ x: 4000, y: 4000 }, parcelWorld), { household: null }, "the town's own parcel has no household key");
  assert.equal(await parcelGroundAt({ x: Number.NaN, y: 0 }, parcelWorld), null, "an unplaced point is unknown");
  assert.equal(await parcelGroundAt({ x: 2004, y: 2004 }, { get marks() { throw new Error("unreadable"); } }), null, "an unreadable world is unknown, not outdoors");
});

test("POS-1836 · at the say door, through the real parcel read: a guest standing on their own chair on the host's parcel joins the HOST's room", { skip: SKIP }, async () => {
  const { createVoices } = await import("../src/voices.mjs");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const T0 = Date.parse("2026-12-24T20:00:00Z");
  const clock = { t: T0 };
  const where = { host: { x: 1995, y: 1995 }, guest: { x: 2004, y: 2004 } }; // the guest stands on sol/gift-chair, on hart/porch-parcel
  const store = createVoices({
    standpoint: async (h) => ({ handle: h, placed: true, ...where[h], aboard: false, moving: false }),
    place: async () => "the porch", logPath: join(mkdtempSync(join(tmpdir(), "pos1836-")), "voices.jsonl"), now: () => clock.t,
    hearingWindow: () => ({ since: T0 - 3600_000, source: "the bench", disclosure: null }), settlements: () => [T0 - 3600_000],
    parcelGround: (p) => parcelGroundAt(p, parcelWorld), markGround: (id) => parcelGroundOfMark(id, parcelWorld),
  });
  await store.say("host", "welcome to the porch");
  clock.t += 20_000;
  await store.say("guest", "lovely chair, it's mine");
  assert.deepEqual(store.conversations().live.map((c) => c.voices.map((v) => v.said)), [["welcome to the porch", "lovely chair, it's mine"]],
    "one room: the chair is the guest's, but the parcel under it is the host's, and the parcel is the key");
});

test("POS-1836 · a recorded start-place mark is walked to its parcel by its placement: the chair to the host, the region outdoors, a lost parent unknown", { skip: SKIP }, async () => {
  assert.deepEqual(await parcelGroundOfMark("sol/gift-chair", parcelWorld), { household: HOST });
  assert.deepEqual(await parcelGroundOfMark("hart/fire-parcel", parcelWorld), { household: HOST }, "a parcel is its own");
  assert.deepEqual(await parcelGroundOfMark("reed/the-meadow", parcelWorld), { household: null }, "a region under no parcel: outdoors");
  assert.equal(await parcelGroundOfMark("sol/orphan-stool", parcelWorld), null, "a placement parent this world does not hold: unknown");
  assert.equal(await parcelGroundOfMark("nobody/here", parcelWorld), null, "a mark this world does not hold: unknown");
});
