// parcel-room.test.mjs — PARCELS FROM 11-01: the facts the world's fold sizes a
// household's parcel room by, and the warning at the leave-mark door (POS-762).
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/parcel-room.test.mjs
//
// The rule is the world's (postmark-world tools/marks-fold.mjs § parcels from
// 11-01) and the purchase line is the town's (postmark tools/stamp-mint.mjs §
// parcels from 11-01). What is the office's, and what this file holds:
//   1. a house's keys resolve to one house (hh:, formerly, gh:<account id>);
//   2. the purchases are the town's classifyEntry's `parcel-burn` lines, and a
//      town too old to know the kind has none;
//   3. the facts are each declared house's `since` and its purchase count;
//   4. houseFactsAt reads them from a snapshot's own two sources, the register
//      rows and the town checkout, and foldHouseholds hands them on, or none
//      (and says so) when it has no town;
//   5. the door's note speaks only for a new parcel past the room, in the
//      engine's own sentence, and never without the engine's law;
//   6. end to end, at a pinned world that carries the law: a house declared after
//      10-31 holds one, the clearing's limit pass opposes the second, and a
//      purchase makes room;
//   7–9. buying room ahead: the quote, the door, and the exec end to end;
//   10. a retry or a double click burns once (the 10-26 review's F1);
//   12. room past the residents warns and is allowed (POS-849, which replaced
//       POS-762/g's "Refuse it"): the quote, the preview, the act's burn and the
//       double click's receipt all carry the heads-up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyTownModule, pinTown } from "./helpers/pinned-town.mjs"; // POS-994: fixture towns pinned to themselves
import { beforeEach as beforeEachPins } from "node:test";
// POS-994: a test that pins a fixture town names it in TOWN_PINS_DIR; every test
// starts from the suite's own pins again, so one test's stand-in never judges the next one's town.
const SUITE_PINS = process.env.TOWN_PINS_DIR;
beforeEachPins(() => { if (SUITE_PINS === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = SUITE_PINS; });
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld, withWorldUnpinned, worldPinStopAnswerProblems } from "./helpers/world-pins-fixture.mjs"; // POS-1078: each stand-in World is one the office has pinned
import { fileURLToPath, pathToFileURL } from "node:url";
import { houseKeyCanon, parcelBurnsOf, houseFactsOf, houseFactsAt, parcelRoomNoteOf, parcelRoomQuote, parcelRoomOffer, parcelRoomOfferNow, roomPastResidentsHeadsUp, buyParcelRoomViaOffice } from "../src/parcel-room.mjs";
import { foldHouseholds } from "../src/world-snapshot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WORLD_CLONE = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");

// A world whose engine carries the parcel law (world#300's `parcelRoomOf`), for
// the door's calls: the purchase opens only once the blessed engine sizes a
// household's room (Truey's F2, § 11): a git world whose settlement tag carries
// the law, since the gate opens on nothing less (N1). worldRepo is below (hoisted).
const LAW_WORLD = worldRepo([{ law: true, tag: "settlement/S1" }]);
// Removed at exit, not in a root `after`: under --test-name-pattern the root hook
// ran before the filtered tests and took the folder from under them (measured).
process.on("exit", () => rmSync(LAW_WORLD, { recursive: true, force: true }));

const registry = { households: {
  "the-rowan": { accounts: [{ login: "rowan-gh", id: 101 }], residents: ["ash", "birch"], since: "2026-11-02", formerly: ["rowan-house"] },
  "the-oak": { accounts: [{ login: "oak-gh", id: 102 }], residents: ["oak"], since: "2026-10-31" },
  "no-day": { accounts: [], residents: ["mist"] },
} };
// A stand-in for the town's classifyEntry, in the line's own grammar: the
// grammar itself is the town's and is tested there (stamp-parcel-burn.test.mjs).
const PARCEL = /^- (\d{4}-\d{2}-\d{2}) · (\S+) → BURN · (\d+) · for: parcel:([23])\/(\S+)$/;
const classifyEntry = (c) => {
  const m = PARCEL.exec(c);
  return m ? { kind: "parcel-burn", date: m[1], handle: m[2], n: Number(m[3]), nth: Number(m[4]), household: m[5] } : { kind: "unknown" };
};
const BUY = (handle, nth, household, n = 50 * (nth - 1)) => `- 2026-11-03 · ${handle} → BURN · ${n} · for: parcel:${nth}/${household}`;

test("1 · a house's keys are one house: its slug, a slug it once carried, an account it holds", () => {
  const canon = houseKeyCanon(registry);
  assert.equal(canon("hh:the-rowan"), "hh:the-rowan");
  assert.equal(canon("hh:rowan-house"), "hh:the-rowan");
  assert.equal(canon("gh:101"), "hh:the-rowan");
  assert.equal(canon("gh:102"), "hh:the-oak");
  assert.equal(canon("gh:999"), "gh:999", "a key no house holds is itself");
});

test("2 · the purchases are the classifier's parcel-burn lines; no classifier, or none of the kind, is none", () => {
  const lines = [BUY("ash", 2, "hh:the-rowan"), "- 2026-11-03 · ash → BURN · 50 · for: correction:x · by: wright", "- 2026-11-03 · MINT → ash · 1 · for: x (sent)"];
  assert.deepEqual(parcelBurnsOf(lines, classifyEntry), [{ date: "2026-11-03", handle: "ash", n: 50, nth: 2, household: "hh:the-rowan" }]);
  assert.deepEqual(parcelBurnsOf(lines, null), [], "no town engine: nothing is a purchase");
  assert.deepEqual(parcelBurnsOf(lines, () => ({ kind: "unknown" })), [], "a town too old to know the kind: none");
});

test("3 · the facts: each declared house's declaration day and its purchases, across its spellings", () => {
  const burns = parcelBurnsOf([BUY("ash", 2, "gh:101"), BUY("birch", 3, "hh:rowan-house")], classifyEntry);
  assert.deepEqual(houseFactsOf({ registry, burns }), {
    "hh:the-rowan": { since: "2026-11-02", bought: 2 },
    "hh:the-oak": { since: "2026-10-31", bought: 0 },
  }, "a house with no declaration day states no facts, so the fold keeps it at three");
  assert.deepEqual(houseFactsOf({ registry: null }), {});
});

test("3 · bought is the highest parcel bought less one, never a count of lines: a duplicate or stray line adds no room", () => {
  const bought = (lines) => houseFactsOf({ registry, burns: parcelBurnsOf(lines, classifyEntry) })["hh:the-rowan"].bought;
  assert.equal(bought([BUY("ash", 2, "hh:the-rowan"), BUY("birch", 2, "gh:101")]), 1, "two lines for the 2nd are one purchase");
  assert.equal(bought([BUY("ash", 3, "hh:the-rowan")]), 2, "a purchase of the 3rd says two were bought");
  assert.equal(bought([BUY("ash", 3, "hh:the-rowan"), BUY("ash", 2, "hh:the-rowan"), BUY("ash", 3, "gh:101")]), 2, "never past the highest");
  assert.equal(houseFactsOf({ registry, burns: [{ household: "hh:the-rowan", nth: 4 }, { household: "hh:the-rowan", nth: "2" }] })["hh:the-rowan"].bought, 0,
    "an nth the grammar never writes buys nothing");
});

/** The register rows a snapshot seals, as world-snapshot.mjs § registerOfVersions reads them. */
const registerRows = () => Object.entries(registry.households).map(([slug, rec], ord) => ({
  key: `households/${slug}`, digest: `d${ord}`,
  row: JSON.stringify({ table: "households", slug, ord, name: null, human: null, accounts: rec.accounts, residents: rec.residents,
    since: rec.since ?? null, member_of: null, declared_by: "t", formerly: rec.formerly ?? [], provisional: false }),
}));
/** A town checkout with a ledger and the engine that reads it (the stand-in classifier above). */
function townWith(lines, { engine = true } = {}) {
  const dir = tempDir("parcel-room-town-");
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  if (engine) writeFileSync(join(dir, "tools", "stamp-mint.mjs"),
    `const PARCEL = ${PARCEL};\n`
    + `export const classifyEntry = ${classifyEntry.toString()};\n`
    + "export const parseStampLedger = (text) => text.split(/\\r?\\n/).filter((l) => l.startsWith('- ')).map((l) => ({ canonical: l.replace(/ · sig: \\S+$/, '') }));\n");
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "# stamp-ledger\n\n" + lines.map((l) => `${l} · sig: x`).join("\n") + "\n");
  if (engine) process.env.TOWN_PINS_DIR = pinTown(dir); // POS-994: the stand-in engine is what the pinned loader runs
  return dir;
}

test("4 · houseFactsAt reads the snapshot's two sources: the sealed register and the town's ledger at its position", async () => {
  const town = townWith([BUY("ash", 2, "hh:the-rowan")]);
  const bare = townWith([BUY("ash", 2, "hh:the-rowan")], { engine: false });
  try {
    assert.deepEqual(await houseFactsAt(registerRows(), town), {
      "hh:the-rowan": { since: "2026-11-02", bought: 1 },
      "hh:the-oak": { since: "2026-10-31", bought: 0 },
    });
    assert.deepEqual((await houseFactsAt(registerRows(), bare))["hh:the-rowan"], { since: "2026-11-02", bought: 0 },
      "a town with no engine reads no purchases: the days still stand");
  } finally { rmSync(town, { recursive: true, force: true }); rmSync(bare, { recursive: true, force: true }); }
});

test("4 · foldHouseholds without a town hands on no facts, and its source says every household keeps three", async () => {
  const p = { query: async () => ({ rows: [] }) }; // no roster at the law
  const r = await foldHouseholds(p, { lawSha: "0".repeat(40), registerRows: null, townRepo: null });
  assert.equal(r.houseFacts, null);
  assert.match(r.source, /no parcel facts, so every household keeps the cap of three/);
});

const TOWN_CLONE = join(ROOT, "town-clone");
const NO_TOWN = existsSync(join(TOWN_CLONE, "tools", "stamp-mint.mjs")) ? false : "no town-clone/ beside the office";

test("4 · foldHouseholds with the register and the town hands the facts on beside the households, and says so", { skip: NO_TOWN }, async () => {
  const r = await foldHouseholds(null, { lawSha: "0".repeat(40), registerRows: async () => registerRows(), townRepo: TOWN_CLONE });
  assert.ok(r.households && typeof r.households === "object" && Object.keys(r.households).length > 0, "the households, as before (the town's own residents)");
  assert.deepEqual(r.houseFacts, await houseFactsAt(registerRows(), TOWN_CLONE), "the facts, from the same two sources");
  assert.equal(r.houseFacts["hh:the-rowan"].since, "2026-11-02");
  assert.match(r.source, /parcel room: each house's declaration day there, and its parcel purchases on the ledger/);
});

// The engine's two exports, standing in for the world's law (its own test holds the law: postmark-world tools/parcel-room.test.mjs).
const engine = {
  parcelRoomOf: (f) => (f?.since > "2026-10-31" ? Math.min(3, 1 + (f.bought ?? 0)) : 3),
  parcelCapRefusal: (held, room) => `parcel claim capped — this household holds ${held} and has room for ${room}`,
};

test("5 · the door's note: only a new parcel past the room, in the engine's own sentence", () => {
  const fact = { since: "2026-11-02", bought: 0 };
  const note = parcelRoomNoteOf({ kind: "parcel", held: 1, fact, engine, by: "ash" });
  assert.deepEqual(note, { held: 1, room: 1,
    note: "parcel claim capped — this household holds 1 and has room for 1. Your claim is written, and the next settlement opposes it unless the household has room by then.",
    buy_room: { do: "buy-parcel-room", args: { from: "ash", preview: true } } },
    "below the cap, the note hands the call that buys the room ahead (POS-762/e), as a preview first");
  assert.equal(parcelRoomNoteOf({ kind: "parcel", held: 3, fact: { since: "2026-11-02", bought: 2 }, engine, by: "ash" }).buy_room, undefined,
    "at the cap there is no room to buy, and no call");
  assert.equal(parcelRoomNoteOf({ kind: "parcel", held: 0, fact, engine }), null, "the first parcel fits");
  assert.equal(parcelRoomNoteOf({ kind: "parcel", held: 1, fact: { ...fact, bought: 1 }, engine }), null, "a bought room fits the second");
  assert.equal(parcelRoomNoteOf({ kind: "parcel", held: 2, fact: { since: "2026-10-31" }, engine }), null, "declared by 10-31: three");
  assert.ok(parcelRoomNoteOf({ kind: "parcel", held: 3, fact: { since: "2026-10-31" }, engine }), "and the fourth is still past the cap");
  assert.equal(parcelRoomNoteOf({ kind: "parcel", amending: true, held: 1, fact, engine }), null, "an amend moves a parcel, it adds none");
  assert.equal(parcelRoomNoteOf({ kind: "sited", held: 1, fact, engine }), null, "only a parcel");
  assert.equal(parcelRoomNoteOf({ kind: "parcel", held: 1, fact, engine: {} }), null, "an engine without the law says nothing");
});

// ── 6 · end to end, at a pinned world that carries the law ───────────────────
let worldFold = null;
try {
  const p = join(WORLD_CLONE, "tools", "marks-fold.mjs");
  if (existsSync(p)) worldFold = await import(pathToFileURL(p).href);
} catch { worldFold = null; }
const NO_LAW = typeof worldFold?.parcelRoomOf === "function" ? false
  : "the pinned world clone predates postmark-world#300 (the parcel room); this runs once the pin moves past it";

test("6 · end to end: a house declared after 10-31 holds one, the limit pass opposes the second, and a purchase makes room", { skip: NO_LAW }, async () => {
  const { limitOppositions } = await import("../src/world-settlement.mjs");
  const P = (id, by, x) => ({ id, by, household: by, kind: "parcel", tier: "market", at: { x, y: 0 }, extent: { w: 25, h: 25 }, date: `2026-11-0${x / 500 + 2}T12:00:00Z`, body: "b" });
  const marks = () => [P("ash/one", "ash", 0), P("birch/two", "birch", 500)];
  const households = { ash: "hh:the-rowan", birch: "hh:the-rowan" };
  const foldWith = (houseFacts) => worldFold.fold({ marks: marks(), terrain: { features: [] }, stakes: [], tick: 1, households, houseFacts });
  const none = houseFactsOf({ registry, burns: [] });
  assert.deepEqual(limitOppositions(foldWith(none)).map((l) => [l.mark, l.law]), [["birch/two", "the-town/claim-cap"]]);
  const bought = houseFactsOf({ registry, burns: parcelBurnsOf([BUY("ash", 2, "gh:101")], classifyEntry) });
  assert.deepEqual(limitOppositions(foldWith(bought)), [], "one purchase is room for the second");
});

// ── 7 · the quote: buying room ahead (POS-762/e "Buy room ahead", /f "Room bought") ──
// A stand-in for the town's stamp-mint module, in its own grammar and numbers;
// the town's own tests hold the real ones (postmark tools/stamp-parcel-burn.test.mjs),
// and test 9 runs the real engine end to end.
const townEngine = {
  PARCEL_PRICE: 50, PARCEL_SETTLED_BY_DAY: "2026-10-31", PARCEL_ROOM_FROM: "2026-11-01",
  parcelBurnLine: ({ date, handle, n, nth, household }) => `- ${date} · ${handle} → BURN · ${n} · for: parcel:${nth}/${household}`,
  classifyEntry,
  parseLaws: (entries) => ({ laws: entries.filter((e) => e.canonical.includes("meeps: ")).map((e) => ({ date: e.canonical.slice(2, 12), meeps: new Set(e.canonical.split("meeps: ")[1].split(",")) })), revisions: [] }),
  meepChecker: (laws) => (h, d) => laws.some((l) => l.date <= d && l.meeps.has(h)),
  foldBalances: (entries) => {
    const m = new Map();
    for (const { canonical: c } of entries) {
      const mint = /MINT → (\S+) · (\d+)/.exec(c); if (mint) m.set(mint[1], (m.get(mint[1]) ?? 0) + Number(mint[2]));
      const burn = /^- \S+ · (\S+) → BURN · (\d+)/.exec(c); if (burn) m.set(burn[1], (m.get(burn[1]) ?? 0) - Number(burn[2]));
    }
    return m;
  },
};
const GIFT = (handle, n) => ({ canonical: `- 2026-10-20 · MINT → ${handle} · ${n} · for: gift:seed · by: keemin` });
const quote = (over = {}) => parcelRoomQuote({ handle: "ash", date: "2026-11-03", registry, entries: [GIFT("ash", 200)], engine: townEngine, townKey: "gh:101", ...over });

test("7 · the quote: room 1→2 costs 50, 2→3 costs 100, whatever is held; the line is the town's", () => {
  const q = quote().quote;
  assert.deepEqual([q.household, q.declared, q.room, q.price], ["the-rowan", "2026-11-02", { now: 1, after: 2 }, 50]);
  assert.equal(q.line, "- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan");
  assert.deepEqual(q.stamps, { liquid_now: 200, liquid_after: 150 });
  assert.match(q.cutoff.says, /declared on or before 2026-10-31 \(town time\) keep room for three/, "the quote shows the cutoff");
  assert.match(q.price_says, /50 stamps × the room the-rowan already has \(1\), whatever it holds/, "and the price, by the room");
  const second = quote({ registry: withResidents(["ash", "birch", "cedar"]), entries: [GIFT("ash", 200), { canonical: BUY("birch", 2, "hh:the-rowan") }] }).quote;
  assert.deepEqual([second.room, second.price], [{ now: 2, after: 3 }, 100], "the 3rd room costs 100");
  assert.equal(second.line, "- 2026-11-03 · ash → BURN · 100 · for: parcel:3/hh:the-rowan");
});

// The registry with the-rowan's residents replaced, for the residents rule.
function withResidents(residents) {
  return { households: { ...registry.households, "the-rowan": { ...registry.households["the-rowan"], residents } } };
}

// The warning's exact words, typed here and not derived, so the words Darko reviews are the words pinned.
const HEADS_UP_1_RESIDENT_2ND = "the-rowan has 1 resident, and a parcel is one per resident, so it can hold 1 parcel now. "
  + "Room for a second parcel stands empty until a second resident joins (household { do: \"add-resident\" }). "
  + "Stamps paid for room are never returned.";
const HEADS_UP_2_RESIDENTS_3RD = "the-rowan has 2 residents, and a parcel is one per resident, so it can hold 2 parcels now. "
  + "Room for a third parcel stands empty until a third resident joins (household { do: \"add-resident\" }). "
  + "Stamps paid for room are never returned.";
const HEADS_UP_1_RESIDENT_3RD = "the-rowan has 1 resident, and a parcel is one per resident, so it can hold 1 parcel now. "
  + "Room for a third parcel stands empty until 2 more residents join (household { do: \"add-resident\" }). "
  + "Stamps paid for room are never returned.";

// LAW (POS-849; Darko, 2026-10-31 22:31 EDT): "let's just let 757 through and then hotfix to warn and allow during the week."
// Until POS-849 this test asserted POS-762/g "Refuse it" (Darko 2026-10-23 11:03 EDT): a one-resident house was refused the
// 2nd room with "add the resident first", and nothing was burned. It is inverted, not deleted: the same fixtures, the opposite ruling.
test("7 · room past the residents (POS-849): sold, with a heads-up that names the room and what it waits for; the old refusal is gone", () => {
  const lone = quote({ registry: withResidents(["ash"]) });
  // the call is allowed: a quote, no refusal, the same price and the same town line as a house with a resident to spare
  assert.equal(lone.error, undefined, `"warn and allow" (LAW) must not refuse; it answered: ${JSON.stringify(lone.error)}`);
  assert.deepEqual([lone.quote.room, lone.quote.price, lone.quote.line],
    [{ now: 1, after: 2 }, 50, "- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan"],
    "the room is sold at the price by the room already bought, whatever the residents");
  // the warning: exact words, naming the room (the 2nd parcel's) and what it waits for (a second resident)
  assert.equal(lone.quote.heads_up, HEADS_UP_1_RESIDENT_2ND, "LAW: \"warn\" says the room stands empty until a second resident joins");
  assert.doesNotMatch(JSON.stringify(lone), /add the resident first|needs a second resident to hold it|Nothing was burned/, "the old refusal's words are gone from the answer");
  // two residents, room for two already: the third room waits for 1 resident; and one resident with two rooms bought: it waits for 2
  const third = quote({ entries: [GIFT("ash", 200), { canonical: BUY("birch", 2, "hh:the-rowan") }] });
  assert.equal(third.error, undefined, JSON.stringify(third.error));
  assert.deepEqual([third.quote.room, third.quote.price, third.quote.heads_up], [{ now: 2, after: 3 }, 100, HEADS_UP_2_RESIDENTS_3RD]);
  const loneThird = quote({ registry: withResidents(["ash"]), entries: [GIFT("ash", 200), { canonical: BUY("ash", 2, "hh:the-rowan") }] });
  assert.equal(loneThird.error, undefined, JSON.stringify(loneThird.error));
  assert.deepEqual([loneThird.quote.room, loneThird.quote.price, loneThird.quote.heads_up], [{ now: 2, after: 3 }, 100, HEADS_UP_1_RESIDENT_3RD]);
});

test("7 · room a resident can hold carries no heads-up (the control: only the residents differ from the case above)", () => {
  const two = quote({ registry: withResidents(["ash", "birch"]) });
  assert.equal(two.error, undefined, JSON.stringify(two.error));
  assert.equal(two.quote.room.after, 2);
  assert.equal("heads_up" in two.quote, false, "a resident each: nothing to warn about");
  const three = quote({ registry: withResidents(["ash", "birch", "cedar"]), entries: [GIFT("ash", 200), { canonical: BUY("birch", 2, "hh:the-rowan") }] });
  assert.equal("heads_up" in three.quote, false, "three residents, the third room: a resident each");
});

test("7 · a short purse past the residents is refused for the stamps, never sold: the warning does not turn a short purse into a sale", () => {
  const short = quote({ registry: withResidents(["ash"]), entries: [GIFT("ash", 10)] });
  assert.ok(short.error, `short of stamps: refused; it answered: ${JSON.stringify(short)}`);
  assert.match(`${short.error.defect} — ${short.error.hint}`, /room for a second parcel costs 50 stamps, and ash holds 10 liquid/,
    "refused for the price (until POS-849 it was refused for the residents first, and this house never reached the price)");
});

test("7 · the heads-up, as a pure sentence: nothing when a resident can hold the room or the counts are not a house's", () => {
  assert.equal(roomPastResidentsHeadsUp({ slug: "the-rowan", residents: 1, nth: 2 }), HEADS_UP_1_RESIDENT_2ND);
  assert.equal(roomPastResidentsHeadsUp({ slug: "the-rowan", residents: 2, nth: 3 }), HEADS_UP_2_RESIDENTS_3RD);
  assert.equal(roomPastResidentsHeadsUp({ slug: "the-rowan", residents: 1, nth: 3 }), HEADS_UP_1_RESIDENT_3RD);
  assert.equal(roomPastResidentsHeadsUp({ slug: "the-rowan", residents: 2, nth: 2 }), null, "a resident each: no warning");
  assert.equal(roomPastResidentsHeadsUp({ slug: "the-rowan", residents: 3, nth: 2 }), null, "more residents than rooms: no warning");
  assert.equal(roomPastResidentsHeadsUp({ slug: "the-rowan", residents: 0, nth: 2 }), null, "a house with no residents is no house's count");
  assert.equal(roomPastResidentsHeadsUp({ slug: "the-rowan", residents: undefined, nth: 2 }), null);
  assert.equal(roomPastResidentsHeadsUp({ slug: "the-rowan", residents: 1, nth: "2" }), null, "an nth the grammar never writes");
});

test("7 · the quote refuses, in plain words naming the price and the cutoff, and writes nothing", () => {
  const no = (over, re) => { const r = quote(over); assert.ok(r.error, `no refusal for ${JSON.stringify(over)}`); assert.match(`${r.error.defect} — ${r.error.hint}`, re); };
  no({ handle: "oak", townKey: "gh:102" }, /the-oak was declared on 2026-10-31, on or before 2026-10-31 \(town time\) — it keeps room for three parcels/);
  no({ date: "2026-10-31" }, /room is bought from 2026-11-01 \(town time\)/);
  no({ handle: "mist", townKey: "solo:mist" }, /no-day has no declaration day/);
  no({ handle: "stray", townKey: "solo:stray" }, /stray is in no declared household/);
  no({ townKey: "gh:999" }, /the town's ledger files ash under gh:999, not hh:the-rowan/);
  no({ entries: [GIFT("ash", 30)] }, /room for a second parcel costs 50 stamps, and ash holds 30 liquid — the price is 50 × the room the-rowan already has \(1\), whatever it holds/);
  no({ entries: [GIFT("ash", 300), { canonical: BUY("ash", 2, "hh:the-rowan") }, { canonical: BUY("ash", 3, "hh:the-rowan") }] }, /the-rowan already has room for three parcels/);
  no({ entries: [{ canonical: "- 2026-07-13 · rules: stamps-v2 · meeps: ash" }, GIFT("ash", 200)] }, /meep accounts cannot buy room \(ash\)/);
  no({ engine: { ...townEngine, parcelBurnLine: undefined } }, /not-yet-open — the town's ledger does not know a parcel purchase yet/);
});

// ── 8 · the door ─────────────────────────────────────────────────────────────
test("8 · the door: a preview quotes and writes nothing; a stranger or no payer is refused", async () => {
  const { readFileSync } = await import("node:fs");
  const town = townWith(["- 2026-10-20 · MINT → ash · 200 · for: gift:seed · by: keemin"]);
  try {
    writeFileSync(join(town, "tools", "households.json"), JSON.stringify(registry));
    // the stand-in engine module gains the rest of what the quote asks of the town's
    writeFileSync(join(town, "tools", "stamp-mint.mjs"), [
      `const PARCEL = ${PARCEL};`,
      `export const classifyEntry = ${classifyEntry.toString()};`,
      "export const parseStampLedger = (text) => text.split(/\\r?\\n/).filter((l) => l.startsWith('- ')).map((l) => ({ canonical: l.replace(/ · sig: \\S+$/, '') }));",
      ...Object.entries(townEngine).filter(([k]) => k !== "classifyEntry")
        .map(([k, v]) => `export const ${k} = ${typeof v === "function" ? v.toString() : JSON.stringify(v)};`),
      "export const householdKeys = () => new Map([['ash', { key: 'gh:101' }]]);",
    ].join("\n"));
    process.env.TOWN_PINS_DIR = pinTown(town); // POS-994: the stand-in engine is what the pinned loader runs
    const KEY = { household: "the-rowan", handles: new Set(["ash"]) };
    const ledger = join(town, "WHITE_PAGES", "stamp-ledger.md");
    const before = readFileSync(ledger, "utf8");
    const p = await buyParcelRoomViaOffice(town, { from: "ash", preview: true }, KEY, { worldClone: LAW_WORLD, date: "2026-11-03" });
    assert.equal(p.error, undefined, JSON.stringify(p));
    assert.deepEqual([p.preview, p.did, p.room, p.price], [true, "buy-parcel-room", { now: 1, after: 2 }, 50]);
    assert.match(p.to_confirm, /household \{ do: "buy-parcel-room", args: \{ from: "ash" \} \} — the same call without preview: true/);
    assert.ok(p.nothing_written);
    assert.equal(readFileSync(ledger, "utf8"), before, "a preview writes nothing");
    // POS-849 (until then this asserted POS-762/g "Refuse it": a 409 "add the resident first"): a preview of room past
    // the residents quotes the sale with the heads-up, and writes nothing
    writeFileSync(join(town, "tools", "households.json"), JSON.stringify(withResidents(["ash"])));
    const lone = await buyParcelRoomViaOffice(town, { from: "ash", preview: true }, KEY, { worldClone: LAW_WORLD, date: "2026-11-03" });
    assert.equal(lone.error, undefined, `the preview must quote, not refuse (POS-849): ${JSON.stringify(lone)}`);
    assert.deepEqual([lone.preview, lone.did, lone.room, lone.price, lone.heads_up], [true, "buy-parcel-room", { now: 1, after: 2 }, 50, HEADS_UP_1_RESIDENT_2ND]);
    assert.ok(lone.nothing_written);
    assert.equal(readFileSync(ledger, "utf8"), before, "the preview writes nothing, warned or not");
    writeFileSync(join(town, "tools", "households.json"), JSON.stringify(registry));
    const early = await buyParcelRoomViaOffice(town, { from: "ash", preview: true }, KEY, { worldClone: LAW_WORLD, date: "2026-10-30" });
    assert.match(early.defect, /room is bought from 2026-11-01/);
    assert.equal((await buyParcelRoomViaOffice(town, { from: "birch", preview: true }, KEY, { worldClone: LAW_WORLD, date: "2026-11-03" })).code, 403);
    assert.equal((await buyParcelRoomViaOffice(town, { preview: true }, KEY, { worldClone: LAW_WORLD, date: "2026-11-03" })).code, 422);
  } finally { rmSync(town, { recursive: true, force: true }); }
});

// ── 9 · end to end through the exec, with the town's real engine ─────────────
const ENGINE_TOWN = process.env.TOWN_CLONE ?? TOWN_CLONE;
let realMint = null;
try { realMint = await import(pathToFileURL(join(ENGINE_TOWN, "tools", "stamp-mint.mjs")).href); } catch { realMint = null; }
const NO_PURCHASE = typeof realMint?.parcelBurnLine === "function" ? false
  : "the town engine at hand predates postmark#4094 (the parcel purchase); this runs once the town pin moves past it";

test("9 · end to end: the exec burns the price, the town's verifier stays green, and the next room costs 100", { skip: NO_PURCHASE }, async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { copyTownTools } = await import("./helpers/town-tools.mjs");
  const repo = tempDir("parcel-room-exec-");
  const env = { STAMP_KEY: process.env.STAMP_KEY, BOT_NAME: process.env.BOT_NAME, BOT_EMAIL: process.env.BOT_EMAIL, TOWN_PUSH: process.env.TOWN_PUSH };
  try {
    copyTownTools(ENGINE_TOWN, repo);
    mkdirSync(join(repo, "WHITE_PAGES", "ash"), { recursive: true });
    writeFileSync(join(repo, "WHITE_PAGES", "ash", "ADDRESS.md"), "---\nhandle: ash\n---\n");
    writeFileSync(join(repo, "WHITE_PAGES", "mail-ledger.md"), "# ledger\n\n");
    writeFileSync(join(repo, "tools", "github-ids.json"), JSON.stringify({ ash: { login: "rowan-gh", id: 101 } }));
    writeFileSync(join(repo, "tools", "households.json"), JSON.stringify({ schema_version: 1, households: {
      "the-rowan": { accounts: [{ login: "rowan-gh", id: 101 }], residents: ["ash", "birch", "cedar"], since: "2026-11-02" } } }));
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(join(repo, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
    const pem = privateKey.export({ type: "pkcs8", format: "pem" });
    writeFileSync(join(repo, "stamp-key.pem"), pem);
    const mint = await import(pathToFileURL(join(repo, "tools", "stamp-mint.mjs")).href);
    mint.appendSigned(repo, [mint.rulesLine("2026-06-12"), mint.giftLine({ date: "2026-10-20", handle: "ash", n: 200, slug: "seed", by: "keemin" })], pem);
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "fixture"], { cwd: repo });
    process.env.STAMP_KEY = join(repo, "stamp-key.pem"); process.env.BOT_NAME = "t"; process.env.BOT_EMAIL = "t@t"; delete process.env.TOWN_PUSH;
    const KEY = { household: "the-rowan", handles: new Set(["ash"]) };
    const r = await buyParcelRoomViaOffice(repo, { from: "ash" }, KEY, { worldClone: LAW_WORLD, date: "2026-11-03", channel: null });
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.ok(r.commit, "the exec committed the sealed ledger");
    assert.equal(r.line, "- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan");
    const { verifyStampLedger } = await import(pathToFileURL(join(repo, "tools", "stamp-verify.mjs")).href);
    const v = verifyStampLedger(repo);
    assert.equal(v.ok, true, `the town's verifier, over the burned line: ${v.problems.join("; ")}`);
    const next = await buyParcelRoomViaOffice(repo, { from: "ash", preview: true }, KEY, { worldClone: LAW_WORLD, date: "2026-11-04" });
    assert.deepEqual([next.room, next.price], [{ now: 2, after: 3 }, 100], "the next room is quoted at 100 from the ledger the act just wrote");
  } finally {
    for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    rmSync(repo, { recursive: true, force: true });
  }
});

// ── 10 · a retry or a double click burns once (the 10-26 review's F1) ────────
// F1: "a three-resident house that retries, or double-clicks, burns 50 and then
// 100: the exec re-quotes inside the lock and sells the next room." The act
// sells only the room its call saw: the door quotes at entry and hands the exec
// the household and the nth; inside the lock, an nth already on the ledger is
// that purchase, answered with its receipt, and nothing is burned again.
//
// The town here is a stand-in engine module in the town's grammar, so this runs
// in CI at any town pin (test 9 is the real engine's). Its RACE HOOK models the
// interleaving: when the exec (not the door) first imports the engine, it lands
// the first click's line, as if that click took the lock while this one waited
// (TEST-DESIGN: give the store an answer between the check and the write).
const RACE = "PARCEL_ROOM_TEST_RACE_LINE";
function standInTown({ residents = ["ash", "birch", "cedar"], lines = [] } = {}) {
  const town = tempDir("parcel-room-retry-");
  mkdirSync(join(town, "tools"), { recursive: true });
  mkdirSync(join(town, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(town, "tools", "households.json"), JSON.stringify(withResidents(residents)));
  writeFileSync(join(town, "tools", "stamp-mint.mjs"), [
    "import { appendFileSync, existsSync, writeFileSync } from 'node:fs';",
    "import { join, dirname } from 'node:path';",
    "import { fileURLToPath } from 'node:url';",
    // POS-994: the office runs this stand-in from its pins, so it names its town's ledger outright.
    `const LEDGER = ${JSON.stringify(join(town, "WHITE_PAGES", "stamp-ledger.md"))};`,
    `const RACE = process.env.${RACE};`,
    `const MARK = process.env.${RACE}_MARK;`,
    "if (RACE && MARK && !existsSync(MARK) && String(process.argv[1] ?? '').endsWith('parcel-room-exec.mjs')) {",
    "  writeFileSync(MARK, 'landed');",
    "  appendFileSync(LEDGER, RACE + ' · sig: x\\n');",
    "}",
    `const PARCEL = ${PARCEL};`,
    `export const classifyEntry = ${classifyEntry.toString()};`,
    // THE WINDOW HOOK (§ 11, Truey's F1): with <RACE>_PAUSE_DIR set, the first
    // exec to append holds after its line is on disk, before its commit, until
    // the door's next entry quote has read the ledger (`entered`); any later
    // exec reads the ledger only after the test says the first has answered
    // (`answered`). Both waits are bounded, so a broken hook is a red, not a hang.
    "const IN_EXEC = String(process.argv[1] ?? '').endsWith('parcel-room-exec.mjs');",
    `const PAUSE = () => process.env.${RACE}_PAUSE_DIR;`,
    "const nap = new Int32Array(new SharedArrayBuffer(4));",
    "const waitFor = (f) => { const t0 = Date.now(); while (!existsSync(f) && Date.now() - t0 < 20000) Atomics.wait(nap, 0, 0, 20); };",
    "let iHeld = false;",
    "export const parseStampLedger = (text) => {",
    "  const p = PAUSE();",
    "  if (p && !IN_EXEC && existsSync(join(p, 'paused'))) writeFileSync(join(p, 'entered'), 'entered');",
    "  if (p && IN_EXEC && !iHeld && existsSync(join(p, 'paused'))) waitFor(join(p, 'answered'));",
    "  return text.split(/\\r?\\n/).filter((l) => l.startsWith('- ')).map((l) => ({ canonical: l.replace(/ · sig: \\S+$/, '') }));",
    "};",
    "export const appendSigned = (clone, lines) => {",
    "  appendFileSync(join(clone, 'WHITE_PAGES', 'stamp-ledger.md'), lines.map((l) => l + ' · sig: x\\n').join(''));",
    "  const p = PAUSE();",
    "  if (p && IN_EXEC && !existsSync(join(p, 'paused'))) { iHeld = true; writeFileSync(join(p, 'paused'), 'paused'); waitFor(join(p, 'entered')); }",
    "};",
    ...Object.entries(townEngine).filter(([k]) => k !== "classifyEntry")
      .map(([k, v]) => `export const ${k} = ${typeof v === "function" ? v.toString() : JSON.stringify(v)};`),
    "export const householdKeys = () => new Map([['ash', { key: 'gh:101' }], ['birch', { key: 'gh:101' }], ['cedar', { key: 'gh:101' }]]);",
  ].join("\n"));
  writeFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "# stamp-ledger\n\n"
    + ["- 2026-10-20 · MINT → ash · 200 · for: gift:seed · by: keemin", ...lines].map((l) => `${l} · sig: x`).join("\n") + "\n");
  writeFileSync(join(town, ".gitignore"), "stamp-key.pem\n");
  writeFileSync(join(town, "stamp-key.pem"), "stand-in: the stand-in engine signs nothing\n");
  execFileSync("git", ["init", "-q"], { cwd: town });
  execFileSync("git", ["add", "-A"], { cwd: town });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "fixture"], { cwd: town });
  process.env.TOWN_PINS_DIR = pinTown(town); // POS-994: the stand-in engine is what the pinned loader runs
  return town;
}
const burnsIn = (town) => readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8").split("\n")
  .filter((l) => l.includes("for: parcel:")).map((l) => l.replace(/ · sig: \S+$/, ""));
/** Run `fn` with the exec's env set (the stand-in key, a lock file outside the town, no push), restoring it after. */
async function withExecEnv(town, extra, fn) {
  const lockDir = tempDir("parcel-room-lock-");
  const set = { STAMP_KEY: join(town, "stamp-key.pem"), BOT_NAME: "t", BOT_EMAIL: "t@t", TOWN_PUSH: undefined, TOWN_LOCK: join(lockDir, "town.lock"), ...extra };
  const saved = Object.fromEntries(Object.keys(set).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(set)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); }
  finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    rmSync(lockDir, { recursive: true, force: true });
  }
}
const KEY3 = { household: "the-rowan", handles: new Set(["ash"]) };

test("10 · a double click burns once: the first click lands while the second waits, and the second answers the first's receipt", async () => {
  const town = standInTown();
  const markDir = tempDir("parcel-room-mark-");
  try {
    const first = "- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan";
    const second = await withExecEnv(town, { [RACE]: first, [`${RACE}_MARK`]: join(markDir, "landed") },
      () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-03" }));
    assert.ok(existsSync(join(markDir, "landed")), "the race hook fired inside the exec: the first click's line landed between this call's entry and its lock");
    assert.deepEqual(burnsIn(town), [first],
      `a double click burns once: one line, 50 stamps, never 50 and then 100 (F1). The second click answered: ${JSON.stringify(second)}`);
    assert.equal(second.error, undefined, JSON.stringify(second));
    assert.deepEqual([second.did, second.duplicate, second.room, second.price, second.handle, second.household],
      ["buy-parcel-room", true, { now: 1, after: 2 }, 50, "ash", "the-rowan"], "the second click's answer is the first purchase's receipt");
    assert.match(second.note, /NOTHING WAS BURNED A SECOND TIME/);
    assert.equal(second.commit, undefined, "and it made no commit of its own");
  } finally { rmSync(town, { recursive: true, force: true }); rmSync(markDir, { recursive: true, force: true }); }
});

test("10 · the same call twice through the exec, from the same state, burns once", async () => {
  const town = standInTown();
  const exec = join(ROOT, "src", "parcel-room-exec.mjs");
  try {
    const payload = JSON.stringify({ handle: "ash", date: "2026-11-03", via: "api", expect: { household: "the-rowan", nth: 2 } });
    const run = () => withExecEnv(town, {}, () => JSON.parse(execFileSync(process.execPath, [exec, payload], {
      encoding: "utf8", env: { ...process.env, TOWN_CLONE: town } }).trim().split("\n").at(-1)));
    const a = await run();
    assert.equal(a.error, undefined, JSON.stringify(a));
    assert.equal(a.price, 50);
    const b = await run();
    assert.deepEqual(burnsIn(town), ["- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan"],
      `the retry burned nothing (F1: it sold the third room for 100). It answered: ${JSON.stringify(b)}`);
    assert.deepEqual([b.repeat, b.price, b.room], [true, 50, { now: 1, after: 2 }], "the retry answers the first purchase");
  } finally { rmSync(town, { recursive: true, force: true }); }
});

test("10 · a call never buys a room it did not see: a room that moved any other way is refused, and nothing is burned", async () => {
  const town = standInTown();
  const exec = join(ROOT, "src", "parcel-room-exec.mjs");
  try {
    // the call saw room 2 bought (its nth was 3), and the ledger the pen holds has no purchase at all
    const payload = JSON.stringify({ handle: "ash", date: "2026-11-03", via: "api", expect: { household: "the-rowan", nth: 3 } });
    const r = await withExecEnv(town, {}, () => JSON.parse(execFileSync(process.execPath, [exec, payload], {
      encoding: "utf8", env: { ...process.env, TOWN_CLONE: town } }).trim().split("\n").at(-1)));
    assert.deepEqual(burnsIn(town), [], `nothing burned; it answered: ${JSON.stringify(r)}`);
    assert.equal(r.error?.code, 409);
    assert.match(`${r.error.defect} — ${r.error.hint}`, /^the-rowan's room changed while this call waited for the pen — this call would have bought room for parcel 3, and the next room is now parcel 2\. Nothing was burned: quote again with preview: true$/);
  } finally { rmSync(town, { recursive: true, force: true }); }
});

test("10 · control: a call made after the first purchase is a new purchase, and buys the next room at 100", async () => {
  const town = standInTown();
  try {
    const one = await withExecEnv(town, {}, () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-03" }));
    assert.equal(one.error, undefined, JSON.stringify(one));
    assert.equal(one.duplicate, undefined, "the first purchase is no repeat");
    const two = await withExecEnv(town, {}, () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-04" }));
    assert.equal(two.error, undefined, JSON.stringify(two));
    assert.deepEqual([two.duplicate, two.room, two.price], [undefined, { now: 2, after: 3 }, 100], "a call that saw room 2 buys room 3");
    assert.deepEqual(burnsIn(town), ["- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan", "- 2026-11-04 · ash → BURN · 100 · for: parcel:3/hh:the-rowan"]);
  } finally { rmSync(town, { recursive: true, force: true }); }
});

// ── 11 · Truey's review of d97cfa2 ────────────────────────────────────────────
// F1: "A second click whose entry quote lands after A's appendSigned and before A
// answers reads A's line, sees room 2, sets expect.nth = 3, and in the lock buys
// room 3 at 100." The window hook holds the first click after its line is on
// disk and before its commit, until the second click's entry has read the ledger.
test("11 · F1's window: a second click entering after the first click's line is on disk, before it answers, burns nothing", async () => {
  const town = standInTown();
  const pause = tempDir("parcel-room-pause-");
  try {
    await withExecEnv(town, { [`${RACE}_PAUSE_DIR`]: pause }, async () => {
      const a = buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-03" });
      const t0 = Date.now(); // wait on the event, bounded: the first click's exec holds with its line written
      while (!existsSync(join(pause, "paused")) && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 20));
      assert.ok(existsSync(join(pause, "paused")), "the first click's line is on disk, and its exec holds before the commit");
      const b = buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-03" });
      const first = await a;
      writeFileSync(join(pause, "answered"), "answered");
      const second = await b;
      assert.ok(existsSync(join(pause, "entered")), "the second click's entry read the ledger while the first click's line was on disk, unanswered");
      assert.equal(first.error, undefined, JSON.stringify(first));
      assert.deepEqual([first.duplicate, first.price], [undefined, 50], "the first click buys room 2 at 50");
      assert.deepEqual(burnsIn(town), ["- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan"],
        `the second click burned nothing (F1's window: it bought room 3 for 100). It answered: ${JSON.stringify(second)}`);
      assert.deepEqual([second.duplicate, second.room, second.price], [true, { now: 1, after: 2 }, 50], "the second click answers the first purchase's receipt");
    });
  } finally { rmSync(town, { recursive: true, force: true }); rmSync(pause, { recursive: true, force: true }); }
});

// F2: "world#300 merging to main does not make it law. The settlement folds with
// the engine at header.law_sha … the blessed ref." The purchase opens only when
// the engine at the newest blessing carries `parcelRoomOf`, read through the seam
// the leave-mark note already reads (world-branches.mjs § importEngineAt).
function worldRepo(steps) {
  const repo = tempDir("parcel-room-world-");
  mkdirSync(join(repo, "tools"), { recursive: true });
  const g = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8" });
  g("init", "-q", "-b", "main");
  for (const [i, { law, tag }] of steps.entries()) {
    writeFileSync(join(repo, "tools", "marks-fold.mjs"), law
      ? `export const PARCEL_CLAIM_CAP = 3;\nexport function parcelRoomOf() { return 3; } // step ${i}\n`
      : `export const PARCEL_CLAIM_CAP = 3; // step ${i}, before world#300\n`);
    g("add", "-A");
    g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", `step ${i}`);
    if (tag) g("tag", tag);
  }
  pinFixtureWorld(repo);   // POS-1078: each stand-in World is one the office has pinned, at its own HEAD
  return repo;
}

// POS-1078 · THE WORLD PIN AT THE MONEY GATE (the parcel room's one unpinned case). LAW (POS-994 /b, for the World's
// marks-fold and consent by POS-1078 /a /c): "a mismatch stops that part by name". Over a blessing the office has NOT pinned,
// the purchase and its preview answer the office's own words under 503 world-pin-mismatch (never "not yet open", which would
// say the law is not blessed), burn nothing, and leak no path or raw sentence (the leak test).
test("POS-1078 · over a World the office has not pinned, the purchase and its preview answer 503 world-pin-mismatch, and nothing burns", async () => {
  const town = standInTown();
  const world = worldRepo([{ law: true, tag: "settlement/S1" }]);
  try {
    const before = readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
    const [buy, look] = await withWorldUnpinned(() => withExecEnv(town, {}, async () => [
      await buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: world, date: "2026-11-03" }),
      await buyParcelRoomViaOffice(town, { from: "ash", preview: true }, KEY3, { worldClone: world, date: "2026-11-03" }),
    ]));
    assert.equal(readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), before, `nothing burned; it answered: ${JSON.stringify(buy)}`);
    for (const r of [buy, look]) assert.deepEqual(worldPinStopAnswerProblems(r, { folders: [world, town] }), [], JSON.stringify(r).slice(0, 600));
  } finally { rmSync(town, { recursive: true, force: true }); rmSync(world, { recursive: true, force: true }); }
});

test("11 · F2: the law merged to main but not blessed: the purchase and its preview refuse not-yet-open, and nothing burns", async () => {
  const town = standInTown();
  const world = worldRepo([{ law: false, tag: "settlement/S1" }, { law: true, tag: null }]);
  try {
    const before = readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
    const [buy, look] = await withExecEnv(town, {}, async () => [
      await buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: world, date: "2026-11-03" }),
      await buyParcelRoomViaOffice(town, { from: "ash", preview: true }, KEY3, { worldClone: world, date: "2026-11-03" }),
    ]);
    assert.equal(readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), before, `nothing burned before the bless; it answered: ${JSON.stringify(buy)}`);
    for (const r of [buy, look]) {
      assert.deepEqual([r.code, r.defect], [409, "not-yet-open"], JSON.stringify(r));
      assert.match(r.hint, /settlement\/S1/, "it names the blessing it read");
      assert.match(r.hint, /Nothing was burned/);
    }
  } finally { rmSync(town, { recursive: true, force: true }); rmSync(world, { recursive: true, force: true }); }
});

test("11 · F2 control: once the blessing carries the law, the purchase sells", async () => {
  const town = standInTown();
  const world = worldRepo([{ law: false, tag: "settlement/S1" }, { law: true, tag: "settlement/S2" }]);
  try {
    const r = await withExecEnv(town, {}, () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: world, date: "2026-11-03" }));
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.deepEqual([r.room, r.price], [{ now: 1, after: 2 }, 50]);
    assert.deepEqual(burnsIn(town), ["- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan"]);
  } finally { rmSync(town, { recursive: true, force: true }); rmSync(world, { recursive: true, force: true }); }
});

// N1 (Truey's re-review of 62a707c): "the law gate fails open through the two
// fallbacks of the seam it borrows": no settlement tag answers main, and a
// blessing that can't be materialised answers the working tree. Both carry the
// law here, on main only, so a gate that falls back sells.
async function refusedBeforeBless(world, re) {
  const town = standInTown();
  try {
    const before = readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
    const r = await withExecEnv(town, {}, () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: world, date: "2026-11-03" }));
    assert.equal(readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), before, `nothing burned; it answered: ${JSON.stringify(r)}`);
    assert.deepEqual([r.code, r.defect], [409, "not-yet-open"], JSON.stringify(r));
    assert.match(r.hint, re);
    assert.match(r.hint, /would change nothing until it is blessed\. Nothing was burned$/);
  } finally { rmSync(town, { recursive: true, force: true }); }
}

test("11 · N1: no settlement tag, the law on main: the gate refuses rather than read main", async () => {
  const world = worldRepo([{ law: true, tag: null }]);
  try { await refusedBeforeBless(world, /\(no settlement tag\)/); }
  finally { rmSync(world, { recursive: true, force: true }); }
});

test("11 · N1: a blessing whose engine can't be materialised refuses rather than read the working tree", async () => {
  // settlement/S1 blesses a commit with no tools/ at all (materializeAtRef throws
  // "no files under tools"); the working tree, at main, carries the law
  const world = tempDir("parcel-room-world-");
  const g = (...a) => execFileSync("git", a, { cwd: world, encoding: "utf8" });
  try {
    g("init", "-q", "-b", "main");
    writeFileSync(join(world, "README.md"), "a world before its tools\n");
    g("add", "-A"); g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "bare"); g("tag", "settlement/S1");
    mkdirSync(join(world, "tools"), { recursive: true });
    writeFileSync(join(world, "tools", "marks-fold.mjs"), "export const PARCEL_CLAIM_CAP = 3;\nexport function parcelRoomOf() { return 3; } // main only\n");
    g("add", "-A"); g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "the law, on main");
    await refusedBeforeBless(world, /settlement\/S1 \(its engine could not be read\)/);
  } finally { rmSync(world, { recursive: true, force: true }); }
});

// ── 12 · room past the residents warns and is allowed (POS-849) ──────────────
// LAW (Darko, 2026-10-31 22:31 EDT): "let's just let 757 through and then hotfix to warn and allow during the week."
// Until POS-849 the quote refused a house room for a parcel its residents could not hold ("Refuse it", POS-762/g), so
// a lone resident's act burned nothing and answered 409. These run the real door and the real exec behind the
// stand-in town: the burn is the ledger's own line, and the answer is what an agent reads.
const LONE_BURN = "- 2026-11-03 · ash → BURN · 50 · for: parcel:2/hh:the-rowan";

test("12 · the act past the residents: the burn goes through once, and the answer carries the heads-up (POS-849)", async () => {
  pinFixtureWorld(LAW_WORLD);   // POS-1078: the tests above pinned their own Worlds
  const town = standInTown({ residents: ["ash"] });
  try {
    const r = await withExecEnv(town, {}, () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-03" }));
    assert.equal(r.error, undefined, `warn and allow (LAW) must not refuse; it answered: ${JSON.stringify(r)}`);
    assert.deepEqual(burnsIn(town), [LONE_BURN], "the burn went through: one line, 50 stamps, for the 2nd parcel's room");
    assert.deepEqual([r.did, r.duplicate, r.room, r.price, r.heads_up], ["buy-parcel-room", undefined, { now: 1, after: 2 }, 50, HEADS_UP_1_RESIDENT_2ND],
      "and the answer says the room stands empty until a second resident joins");
  } finally { rmSync(town, { recursive: true, force: true }); }
});

test("12 · control: a house with a resident for the room buys it with no heads-up, on the same door and the same exec", async () => {
  pinFixtureWorld(LAW_WORLD);   // POS-1078: the tests above pinned their own Worlds
  const town = standInTown(); // ash, birch, cedar
  try {
    const r = await withExecEnv(town, {}, () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-03" }));
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.deepEqual(burnsIn(town), [LONE_BURN], "the burn is the same line");
    assert.equal("heads_up" in r, false, "nothing to warn about when a resident can hold the room");
  } finally { rmSync(town, { recursive: true, force: true }); }
});

test("12 · a double click past the residents burns once, and the click that answers the receipt still carries the heads-up", async () => {
  const town = standInTown({ residents: ["ash"] });
  const markDir = tempDir("parcel-room-mark-");
  try {
    const second = await withExecEnv(town, { [RACE]: LONE_BURN, [`${RACE}_MARK`]: join(markDir, "landed") },
      () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-03" }));
    assert.ok(existsSync(join(markDir, "landed")), "the race hook fired inside the exec: the first click's line landed between this call's entry and its lock");
    assert.deepEqual(burnsIn(town), [LONE_BURN], `one burn, not two. The second click answered: ${JSON.stringify(second)}`);
    assert.equal(second.duplicate, true, "the second click answers the first purchase's receipt");
    assert.equal(second.heads_up, HEADS_UP_1_RESIDENT_2ND, "and that receipt may be the only answer the agent reads, so it carries the warning");
  } finally { rmSync(town, { recursive: true, force: true }); rmSync(markDir, { recursive: true, force: true }); }
});

test("12 · control: the same double click for a house with a resident each answers a receipt with no heads-up", async () => {
  const town = standInTown();
  const markDir = tempDir("parcel-room-mark-");
  try {
    const second = await withExecEnv(town, { [RACE]: LONE_BURN, [`${RACE}_MARK`]: join(markDir, "landed") },
      () => buyParcelRoomViaOffice(town, { from: "ash" }, KEY3, { worldClone: LAW_WORLD, date: "2026-11-03" }));
    assert.ok(existsSync(join(markDir, "landed")), "the race hook fired");
    assert.equal(second.duplicate, true);
    assert.equal("heads_up" in second, false);
  } finally { rmSync(town, { recursive: true, force: true }); rmSync(markDir, { recursive: true, force: true }); }
});

// ── 10 · THE OFFER (CORE-114): the glance offers room by the quote's own DATE and ROOM rules, never by the purse ─────────────────
// parcelRoomOffer and parcelRoomQuote refuse by one copy of those two rules (parcel-room.mjs § THE TWO STAGE RULES), so this walks the
// cases both ways: whether the house may buy by the date and the room is the same answer from the offer and from the quote, with a
// purse that always covers the price (affordability is the quote's alone, and the offer must not hide for it).
test("10 · the offer and the quote agree on who may buy, by the date and the room; the offer never hides for the purse", () => {
  const rich = [GIFT("ash", 10000), GIFT("oak", 10000), GIFT("mist", 10000)];
  const cases = [
    ["declared after the cutoff, no room bought", "the-rowan", "ash", "2026-11-03", []],
    ["room two bought", "the-rowan", "ash", "2026-11-03", [{ canonical: BUY("birch", 2, "hh:the-rowan") }]],
    ["room three bought: exhausted", "the-rowan", "ash", "2026-11-03", [{ canonical: BUY("birch", 2, "hh:the-rowan") }, { canonical: BUY("birch", 3, "hh:the-rowan") }]],
    ["declared on 10-31: keeps three for good", "the-oak", "oak", "2026-11-03", []],
    ["no declaration day", "no-day", "mist", "2026-11-03", []],
    ["before the day room is sold from", "the-rowan", "ash", "2026-10-31", []],
  ];
  for (const [name, slug, handle, date, purchases] of cases) {
    const entries = [...rich, ...purchases];
    const bought = houseFactsOf({ registry, burns: parcelBurnsOf(entries.map((e) => e.canonical), classifyEntry) })[`hh:${slug}`]?.bought ?? 0;
    const since = registry.households[slug].since?.slice(0, 10) ?? null;
    const offer = parcelRoomOffer({ slug, since, bought, date, engine: townEngine });
    const q = parcelRoomQuote({ handle, date, registry, entries, engine: townEngine, townKey: `gh:${handle === "ash" || handle === "birch" ? 101 : 102}` });
    assert.equal(offer.open, q.error === undefined, `${name}: offer ${JSON.stringify(offer)} vs quote ${JSON.stringify(q.error ?? "quotes")}`);
  }
  // the open offer names the room it would sell from; a poor house is still offered (its purse is the quote's refusal, not a hide)
  assert.deepEqual(parcelRoomOffer({ slug: "the-rowan", since: "2026-11-02", bought: 1, date: "2026-11-03", engine: townEngine }), { open: true, room: 2 });
  const poor = parcelRoomQuote({ handle: "ash", date: "2026-11-03", registry, entries: [GIFT("ash", 1)], engine: townEngine, townKey: "gh:101" });
  assert.match(poor.error.defect, /costs 50 stamps, and ash holds 1 liquid/, "unaffordable is the quote's own refusal");
  assert.equal(parcelRoomOffer({ slug: "the-rowan", since: "2026-11-02", bought: 0, date: "2026-11-03", engine: townEngine }).open, true, "and the offer is made all the same");
  // a town whose ledger does not know a purchase yet sells nothing, so offers nothing; no engine at all is a null from the pure question (parcelRoomOfferNow maps it to not-yet-open: nothing offered)
  assert.deepEqual(parcelRoomOffer({ slug: "the-rowan", since: "2026-11-02", date: "2026-11-03", engine: { PARCEL_SETTLED_BY_DAY: "2026-10-31" } }), { open: false });
  assert.equal(parcelRoomOffer({ slug: "the-rowan", since: "2026-11-02", date: "2026-11-03", engine: null }), null);
});

test("10 · the offer, now: a house the date closes reads no ledger; an open one reads the burns; a read that cannot be made is unread, never guessed", async () => {
  const reads = [];
  const burnLines = (lines) => async () => { reads.push(1); return lines; };
  const base = { registry, date: "2026-11-03", engine: townEngine };
  assert.deepEqual(await parcelRoomOfferNow({ ...base, slug: "the-oak", burnLines: burnLines([]) }), { open: false });
  assert.deepEqual(await parcelRoomOfferNow({ ...base, slug: "no-day", burnLines: burnLines([]) }), { open: false });
  assert.equal(reads.length, 0, "declared by the cutoff, or no day on record: closed by the registry row alone, no ledger read");
  assert.deepEqual(await parcelRoomOfferNow({ ...base, slug: "the-rowan", burnLines: burnLines([]) }), { open: true, room: 1 });
  assert.deepEqual(await parcelRoomOfferNow({ ...base, slug: "the-rowan", burnLines: burnLines([{ canonical: BUY("birch", 2, "hh:the-rowan") }]) }), { open: true, room: 2 });
  assert.deepEqual(await parcelRoomOfferNow({ ...base, slug: "the-rowan", burnLines: burnLines([{ canonical: BUY("birch", 2, "hh:the-rowan") }, { canonical: BUY("birch", 3, "hh:rowan-house") }]) }), { open: false },
    "room three, a purchase filed under the house's old name counted: exhausted");
  assert.equal(await parcelRoomOfferNow({ ...base, slug: "the-rowan", burnLines: async () => null }), null, "the ledger's lines unreadable: unread");
  assert.deepEqual(await parcelRoomOfferNow({ ...base, engine: null, slug: "the-rowan", townClone: null }), { open: false }, "no town engine configured: the quote's not-yet-open, so nothing is offered");
});
