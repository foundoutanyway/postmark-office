// parcel-second-claim-warning.test.mjs — the door's words when a resident who holds a parcel claims another (POS-1355).
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --test --test-concurrency=1 test/parcel-second-claim-warning.test.mjs
//
// Darko, POS-1349/d, 2026-12-04: "Fix the door's words." A resident who already
// held a parcel claimed a second, and the door answered with the household's room
// note and a pointer to buying room, which would not have let her keep it (the
// settlement refuses a second parcel for one resident, the-town/one-per-resident).
// The answer now says one-per-resident first, in the sentences the office already
// has (parcel-law.mjs), names the held parcel and the amend route, and offers
// buying room only to a claimant for whom it helps. The claim is still written
// (R11): this changes the words, not what the door accepts. Invented residents.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parcelRoomNoteOf, parcelsHeldFrom } from "../src/parcel-room.mjs";
import { onePerResidentDefect, onePerResidentHint, ONE_PER_RESIDENT_SENTENCE } from "../src/parcel-law.mjs";

// The world's two exports, as parcel-room.test.mjs stands them in: a house declared after 10-31 holds one and buys more.
const engine = {
  PARCEL_CLAIM_CAP: 3,
  parcelRoomOf: (f) => (f?.since > "2026-10-31" ? Math.min(3, 1 + (f.bought ?? 0)) : 3),
  parcelCapRefusal: (held, room) => `parcel claim capped — this household holds ${held} and has room for ${room}`,
};
const TIGHT = { since: "2026-11-02", bought: 0 };   // room for one
const SPARE = { since: "2026-11-02", bought: 1 };   // room for two
const OLD = { since: "2026-10-31" };                // three, for good

// the household's parcels as the door's query returns them: { slug, who }
const rows = [{ slug: "ash/the-roost", who: "ash" }, { slug: "birch/the-nook", who: "birch" }];
const ask = (over) => {
  const { held, own } = parcelsHeldFrom(over.rows ?? rows, over.by, over.id ?? "ash/a-second");
  return parcelRoomNoteOf({ kind: "parcel", held, fact: over.fact, engine, by: over.by, own, ...(over.amending ? { amending: true } : {}) });
};

test("a resident who holds a parcel is told one-per-resident first, naming it and the amend route, with no buying pointer: household without room", () => {
  const note = ask({ by: "ash", fact: TIGHT, rows: [{ slug: "ash/the-roost", who: "ash" }] });
  assert.equal(note.holds, "ash/the-roost");
  assert.ok(note.note.startsWith(onePerResidentDefect(engine)), "the office's own sentence, first");
  assert.ok(note.note.includes(onePerResidentHint("ash/the-roost", { held: 1, room: 1 })), "then the hint naming the held parcel and the same-slug amend");
  assert.match(note.note, /you hold ash\/the-roost — to move your ground, amend that parcel \(amend: true, same slug\)/);
  assert.equal(note.buy_room, undefined, "room bought is for a housemate: no pointer on this claim");
  assert.doesNotMatch(JSON.stringify(note), /buy[-_]room|buy-parcel-room|capped|within the household's three/, "no buying pointer, no stale three in the office's hint (the World's own sentence above it is unchanged)");
  assert.match(note.note, /A housemate may claim their own when the household has room: it has no room now \(it holds 1 and has room for 1\)\./, "and the room it speaks of is the household's own, read");
  assert.match(note.note, /Your claim is written/, "R11: it is still accepted");
});

test("the same claimant in a household WITH spare room hears the same, and no buying pointer", () => {
  for (const fact of [SPARE, OLD, undefined]) {
    const note = ask({ by: "ash", fact });
    assert.equal(note.holds, "ash/the-roost", JSON.stringify(fact));
    assert.ok(note.note.startsWith(ONE_PER_RESIDENT_SENTENCE));
    assert.equal(note.buy_room, undefined, JSON.stringify(fact));
  }
});

// The housemate clause says what is true for THIS household (Wright, POS-1355: "that a housemate may claim their own when the
// household has room, and whether it has room now"), from the engine's own parcelRoomOf over the facts the door read.
const HOUSEMATE = (tail) => `A housemate may claim their own when the household has room: ${tail}. Your claim is written`;
test("the housemate clause is conditional on the household's room, and says whether it has room now: full, spare, legacy, unread", () => {
  const full = ask({ by: "ash", fact: TIGHT, rows: [{ slug: "ash/the-roost", who: "ash" }] }).note;
  assert.ok(full.includes(HOUSEMATE("it has no room now (it holds 1 and has room for 1)")), full);
  const spare = ask({ by: "ash", fact: SPARE, rows: [{ slug: "ash/the-roost", who: "ash" }] }).note;
  assert.ok(spare.includes(HOUSEMATE("it has room now (it holds 1 and has room for 2)")), spare);
  const legacy = ask({ by: "ash", fact: OLD, rows: [{ slug: "ash/the-roost", who: "ash" }] }).note;
  assert.ok(legacy.includes(HOUSEMATE("it has room now (it holds 1 and has room for 3)")), legacy);
  const unread = ask({ by: "ash", fact: null }).note;
  assert.ok(unread.includes(HOUSEMATE("whether it has room now could not be read here")), unread);
  const clause = unread.slice(unread.indexOf("A housemate may claim"));   // the World's own sentence above it says "up to three", unchanged
  assert.doesNotMatch(clause, /has room for \d|it holds \d|three|has room now \(/, "unread room is never guessed as three, or as any number");
  const noEngine = parcelRoomNoteOf({ kind: "parcel", held: 1, fact: TIGHT, engine: {}, by: "ash", own: ["ash/the-roost"] }).note;
  assert.ok(noEngine.includes(HOUSEMATE("whether it has room now could not be read here")), "no engine law: unread, not a guess");
  for (const n of [full, spare, legacy, unread, noEngine]) {
    assert.doesNotMatch(n, /within the household's three/, "the stale clause is gone");
    assert.ok(n.includes("you hold ash/the-roost — to move your ground, amend that parcel (amend: true, same slug)"), "the held parcel and the amend route stay");
    assert.ok(n.startsWith(ONE_PER_RESIDENT_SENTENCE), "the World's sentence, unchanged, first");
  }
});

test("a housemate's room note is not said from unread facts (nothing it cannot read)", () => {
  assert.equal(ask({ by: "cedar", fact: null }), null);
});

test("the claimant's own open claim counts as holding (a draft, pending or held-review claim is a parcel claimed)", () => {
  const note = ask({ by: "ash", fact: TIGHT, rows: [{ slug: "ash/first-claim", who: "ash" }] });
  assert.equal(note.holds, "ash/first-claim");
});

test("a housemate with no parcel of their own, at household capacity, still gets the room note and the genuine offer", () => {
  const note = ask({ by: "cedar", fact: TIGHT });                 // ash and birch hold two; cedar holds none, room is one
  assert.equal(note.holds, undefined);
  assert.deepEqual(note.buy_room, { do: "buy-parcel-room", args: { from: "cedar", preview: true } });
  assert.match(note.note, /^parcel claim capped — this household holds 2 and has room for 1\. Your claim is written/);
  assert.doesNotMatch(note.note, /one per resident|you hold/);
  assert.equal(ask({ by: "cedar", fact: SPARE }).buy_room.args.from, "cedar", "two held, room for two: the next room is still for sale");
  assert.equal(ask({ by: "cedar", fact: { since: "2026-11-02", bought: 2 } }), null, "room for three: it fits, nothing to say, as before");
});

test("a first claim says nothing, and the claim being written never counts against itself", () => {
  assert.equal(ask({ by: "ash", fact: TIGHT, rows: [] }), null, "the first parcel fits");
  // ash is re-claiming her own slug: that row is this claim, not a held parcel
  const same = ask({ by: "ash", fact: SPARE, rows: [{ slug: "ash/a-second", who: "ash" }], id: "ash/a-second" });
  assert.equal(same, null, "current id excluded: she holds nothing else");
  assert.deepEqual(parcelsHeldFrom([{ slug: "ash/a-second", who: "ash" }, { slug: "ash/a-second", who: "ash" }], "ash", "ash/a-second"), { held: 0, own: [] });
  // a housemate's parcel is never hers
  assert.deepEqual(parcelsHeldFrom(rows, "cedar", "x/y"), { held: 2, own: [] });
  assert.deepEqual(parcelsHeldFrom(rows, "ash", "x/y"), { held: 2, own: ["ash/the-roost"] });
  assert.deepEqual(parcelsHeldFrom([{ slug: "ash/the-roost", who: "ash" }, { slug: "ash/the-roost", who: "ash" }], "ash"), { held: 1, own: ["ash/the-roost"] }, "a parcel both standing and claimed is one");
});

test("an amend is the control: it moves a parcel and adds none, so there is no warning", () => {
  assert.equal(ask({ by: "ash", fact: TIGHT, amending: true }), null);
  assert.equal(parcelRoomNoteOf({ kind: "sited", held: 1, fact: TIGHT, engine, by: "ash", own: ["ash/the-roost"] }), null, "only a parcel");
});

test("the advice needs no engine law: without the room it still names the held parcel, from the office's own copy", () => {
  const note = parcelRoomNoteOf({ kind: "parcel", held: 1, fact: undefined, engine: {}, by: "ash", own: ["ash/the-roost"] });
  assert.ok(note.note.startsWith(ONE_PER_RESIDENT_SENTENCE));
  assert.equal(parcelRoomNoteOf({ kind: "parcel", held: 1, fact: TIGHT, engine: {}, by: "cedar", own: [] }), null, "the room note still says nothing without the law");
});

test("[pin] R11: the courtesy never rejects the write, and a preview and a write share it", () => {
  const world = readFileSync(new URL("../src/world.mjs", import.meta.url), "utf8");
  const body = world.slice(world.indexOf("async function discloseParcelRoom("), world.indexOf("// The I/O half: a courtesy that must never fail the write it rides on."));
  assert.ok(body.length > 200, "found the courtesy");
  assert.match(body, /catch \(e\) \{\s*console\.error\(`\[world\] the parcel-room note tripped[^`]*the claim stands`\);/, "an error is logged, the claim stands");
  assert.doesNotMatch(body, /\bthrow\b|bounce\(/, "it never refuses");
  assert.doesNotMatch(body, /preview/, "one function, no preview branch: both answers carry the same words");
  assert.equal(world.split("discloseParcelRoom(result, by, clean)").length, 2, "called once, after the preview and the write have both made their result");
});
