// transfer-welcome.test.mjs — A TRANSFER NEVER COSTS A THING ITS FOOTING (POS-1316; WLD-268's Office part).
//
// THE LAW (Darko, 2026-12-01, on WLD-268): "welcoming set-down confers no ownership; welcoming set-down confers sovereignty."
//   3. "Whenever a thing's ownership passes to another household while it stands on the giving household's ground, it is taken as
//      welcomed on that ground, with no second word. It stands there at zero stamps, and the ground's holder can change that word
//      later without undoing the transfer."
//   4. "Gifts already made by welcoming a set-down stay given."
// AND WRIGHT'S SETTLEMENT (2026-12-02, implementation fidelity): "The retained sealed World that was in force when the word was spoken. A
// transfer whose event-time context cannot be proved is returned on a named list for explicit repair; it is never filled in from today's
// parent chain, and it grants no welcome until repaired."
//
// THE BOTTLE'S SEQUENCE, on invented residents: dom takes sol's bottle, sets it down on sol's welcome tray, and sol's house answers
// welcomed (a row the old writer wrote; the new writer refuses it, test/owners-word-at-the-door.test.mjs). The ownership fold passes
// the bottle to dom and names the transfer from the households the rows recorded; src/transfer-context.mjs proves its ground from the
// sealed World in force at the word (its own suite: test/transfer-context.test.mjs); src/ground-welcome.mjs says whether the ground the
// proof names welcomes the thing.
//
// WHAT THIS SUITE DRIVES (the real consumers, no stub of the seam it tests):
//   · the ownership fold (src/ownership.mjs) over the acts' own shapes;
//   · the settlement's fold with words (src/world-settlement.mjs § foldWithWords) over the REAL pinned engine in world-clone/;
//   · the store's standing walk, `recomputeStanding` (world2/tools/materialize.mjs) over a stub store that answers the acts, the
//     households, the settlements, the kept Worlds and the marks, reading the welcome through `readStoreWelcomes` as the clearing does.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/transfer-welcome.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { foldOwners, ownershipEvents, ownershipOf, placedTransfers, transferSeeds } from "../src/ownership.mjs";
import { consentLines, groundWelcomes, welcomeInputsKey, withWelcomes, OWNERSHIP_WRITE, VERSION_CONTENT } from "../src/ground-welcome.mjs";
import { createHash } from "node:crypto";
import { computeStanding } from "../world2/tools/standing.mjs";
import { readStoreWelcomes, recomputeStanding } from "../world2/tools/materialize.mjs";
import { awaitingOf, versionsFromRows } from "../src/town-stance.mjs";
import { foldWithWords, seedWordsOf, vetoKey, welcomeKeyOf } from "../src/world-settlement.mjs";

const BOTTLE = "sol/bottle";
const HOUSE = { sol: "hh:sol", dom: "hh:dom", ana: "hh:ana" };
const houseOf = (h) => HOUSE[h] ?? h;

// ── the record: dom takes sol's bottle and sets it down on sol's tray; sol's house answers ──────────────────
// Every row carries the household it recorded when it was written: that, and nothing in today's registry, names a transfer's households.
const take = (seq, actor, household = houseOf(actor)) => ({ seq, actor, action: "take", object: BOTTLE, household, payload: { thing: BOTTLE, holder: actor, previous_holder: null } });
const drop = (seq, actor, household = houseOf(actor)) => ({ seq, actor, action: "drop", object: BOTTLE, household, payload: { thing: BOTTLE, holder: null, previous: actor } });
/** An owner's word as the record holds it: the row the old writer wrote for a welcomed set-down, or any word answering one act. */
const word = (id, actor, stance, answers, actId, by, at = "2026-12-01T10:00:00Z", household = houseOf(actor)) =>
  ({ id, actor, object: BOTTLE, at, household, payload: { stance, by: actor, answers, act: { act_id: String(actId), by } } });

const SEQUENCE = [take(10, "dom"), drop(11, "dom")];
const OLD_GIFT = word(12, "sol", "welcomed", "set-down", 11, "dom");
const eventsOf = (holding, stances = []) => ownershipEvents(holding, stances);

/** What `resolveTransfers` answers for a transfer its sealed World proves: the named ground, the giving household, the version. */
const proved = (over = {}) => ({ thing: BOTTLE, word: "12", drop: "11", act: "11", from: "sol", to: "dom", at: "2026-12-01T10:00:00Z", live: true,
  giverHouse: "hh:sol", takerHouse: "hh:dom", status: "proved", settlement: 5, digest: "d5", ground: "sol/tray", version: "v1", ...over });
const provedMap = (over) => new Map([[BOTTLE, proved(over)]]);

test("THE FOLD NAMES THE TRANSFER from the households the rows recorded: a welcomed that answered a set-down passes the bottle to dom (old gifts stay given) and leaves a seed naming the giver, the receiver, the set-down and both households", () => {
  const owners = foldOwners(eventsOf(SEQUENCE, [OLD_GIFT]), { houseOf });
  assert.equal(ownershipOf(owners, BOTTLE).owner, "dom", "rule 4: the gift stands in the reader");
  const seed = transferSeeds(owners).get(BOTTLE);
  assert.deepEqual([seed.from, seed.to, seed.word, seed.act, seed.drop], ["sol", "dom", "12", "11", "11"]);
  assert.deepEqual([seed.giverHouse, seed.takerHouse], ["hh:sol", "hh:dom"], "the households the word's row and the answered act's row recorded");
  assert.equal(seed.at, "2026-12-01T10:00:00Z", "the word's own instant: the version that stood then");
});

test("A TRANSFER'S HOUSEHOLDS ARE THE RECORD'S, NEVER TODAY'S REGISTRY: two recorded households that are the same are no transfer even where today's map splits them; none recorded is a transfer named with no household, and ownership passes either way", () => {
  // a registry that today puts sol and dom in different houses cannot make a same-household recorded pair a transfer
  const sameHouse = foldOwners(eventsOf([take(10, "dom", "hh:sol"), drop(11, "dom", "hh:sol")], [OLD_GIFT]), { houseOf });
  assert.equal(transferSeeds(sameHouse).size, 0, "recorded hh:sol on both sides: not across households");
  assert.equal(ownershipOf(sameHouse, BOTTLE).owner, "dom", "old ownership is unchanged: the owner still passes");
  // a row that recorded no household: the transfer is named, its households are null, and today's registry is not asked to fill them in
  const bare = foldOwners(eventsOf([take(10, "dom", null), drop(11, "dom", null)], [word(12, "sol", "welcomed", "set-down", 11, "dom", "2026-12-01T10:00:00Z", null)]), { houseOf });
  const seed = transferSeeds(bare).get(BOTTLE);
  assert.deepEqual([seed.giverHouse, seed.takerHouse], [null, null]);
  assert.equal(ownershipOf(bare, BOTTLE).owner, "dom");
});

test("EVERY PLACED TRANSFER IS LISTED, live or not: one whose thing has since moved is still a transfer whose context a repair may need, and says it is no longer live", () => {
  const whole = placedTransfers(eventsOf(SEQUENCE, [OLD_GIFT]), { houseOf });
  assert.deepEqual(whole.map((t) => [t.thing, t.word, t.live]), [[BOTTLE, "12", true]]);
  const moved = placedTransfers(eventsOf([...SEQUENCE, take(13, "ana")], [OLD_GIFT]), { houseOf });
  assert.deepEqual(moved.map((t) => [t.thing, t.word, t.live]), [[BOTTLE, "12", false]], "listed, not live: the thing moved after the word");
  assert.deepEqual(placedTransfers(eventsOf([take(10, "dom")], [word(11, "sol", "welcomed", "take", 10, "dom")]), { houseOf }), [], "a gift out of hand placed nothing");
});

test("NO SEED WHERE NOTHING STANDS ON GROUND: a welcomed on a take (the thing is in dom's hands), an owner's neutral or opposed, and a welcomed answering an earlier take after a later drop only where the drop placed it", () => {
  const heldGift = foldOwners(eventsOf([take(10, "dom")], [word(11, "sol", "welcomed", "take", 10, "dom")]), { houseOf });
  assert.equal(ownershipOf(heldGift, BOTTLE).owner, "dom", "rule 2: welcomed on a take still gives");
  assert.equal(transferSeeds(heldGift).size, 0, "held: no ground, no welcome for a later drop");
  for (const stance of ["neutral", "opposed"]) {
    const kept = foldOwners(eventsOf(SEQUENCE, [word(12, "sol", stance, "set-down", 11, "dom")]), { houseOf });
    assert.equal(ownershipOf(kept, BOTTLE).owner, "sol", `${stance}: nothing passes`);
    assert.equal(transferSeeds(kept).size, 0);
  }
  // the older take, answered after dom set it down: the thing stands where it was set down, so it IS placed
  const later = foldOwners(eventsOf(SEQUENCE, [word(12, "sol", "welcomed", "take", 10, "dom")]), { houseOf });
  assert.equal(ownershipOf(later, BOTTLE).owner, "dom");
  assert.equal(transferSeeds(later).get(BOTTLE)?.drop, "11");
});

test("THE SEED ENDS WHEN THE THING MOVES: any later hold act on it (a take, a set-down) leaves no welcome behind", () => {
  for (const next of [take(13, "ana"), drop(13, "dom")]) {
    const owners = foldOwners(eventsOf([...SEQUENCE, next], [OLD_GIFT]), { houseOf });
    assert.equal(ownershipOf(owners, BOTTLE).owner, "dom", "ownership is not undone");
    assert.equal(transferSeeds(owners).size, 0, `${next.action} by ${next.actor}`);
  }
});

test("THE KEPT BASE KEEPS THE SEED: a fold resumed from its own state (a kept base, then a window) gives the seed a whole read gives", () => {
  const whole = foldOwners(eventsOf(SEQUENCE, [OLD_GIFT]), { houseOf });
  const base = foldOwners(eventsOf(SEQUENCE.slice(0, 1)), { houseOf });
  const baseThenWindow = foldOwners(eventsOf(SEQUENCE.slice(1), [OLD_GIFT]), { houseOf, state: base });
  assert.deepEqual(transferSeeds(baseThenWindow), transferSeeds(whole), "the taker's household rides in the outing's acts across the base");
  // and the window above a base that already holds the seed does not lose it to an unrelated thing's act
  const other = { seq: 13, actor: "ana", action: "take", object: "ana/pebble", payload: { thing: "ana/pebble", holder: "ana", previous_holder: null } };
  assert.deepEqual(transferSeeds(foldOwners(eventsOf([other]), { houseOf, state: whole })).get(BOTTLE), transferSeeds(whole).get(BOTTLE));
  assert.ok(foldOwners(eventsOf([other]), { houseOf, state: whole }) !== whole && transferSeeds(whole).size === 1, "the base was copied, never edited");
});

// ── the ground: one rule, asked of the walk's answer ────────────────────────────────────────────────────────
/** The published marks a cleared fold gives: sol's tray (sovereign, sol's house) holds the bottle (owned by dom's house). */
const published = (over = {}) => ({
  marks: [
    { id: "sol/plot", kind: "parcel", by: "sol", declared_household: "hh:sol", sovereign: true },
    { id: "sol/tray", kind: "sited", by: "sol", declared_household: "hh:sol", sovereign: true, placementParent: "sol/plot" },
    { id: BOTTLE, kind: "sited", by: "sol", declared_household: "hh:dom", sovereign: false, placementParent: "sol/tray", ...over },
  ],
});
const welcomesOf = (transfers, extra = {}) => groundWelcomes({ transfers, houseOf, ...extra });

test("THE BOTTLE: dom's bottle, proved on sol's tray at the transfer, is welcomed by THAT ground — the line goes on the tray, not on the parcel and not on the bottle", () => {
  const lines = consentLines(welcomesOf(provedMap()), published());
  assert.deepEqual([...lines], [["sol/tray", { [BOTTLE]: "welcomed" }]]);
  const marks = [{ id: "sol/plot", kind: "parcel" }, { id: "sol/tray", kind: "sited" }, { id: BOTTLE, kind: "sited" }];
  const out = withWelcomes(marks, lines);
  assert.deepEqual(out.find((m) => m.id === "sol/tray").consent, { [BOTTLE]: "welcomed" });
  assert.equal(out.find((m) => m.id === "sol/plot").consent, undefined);
  assert.equal(marks[1].consent, undefined, "copied, never edited");
});

test("THE PROVED GROUND IS THE EVENT'S, NOT TODAY'S WALK: a ground that changed hands or a container that moved since the word moves the welcome with the named ground, never to wherever the thing stands now", () => {
  // the tray moved under the outer parcel's other child: the bottle now stands on ana's den, but the welcome was proved on sol's tray
  const moved = { marks: [
    { id: "sol/plot", kind: "parcel", by: "sol", declared_household: "hh:sol", sovereign: true },
    { id: "sol/tray", kind: "sited", by: "sol", declared_household: "hh:sol", sovereign: true, placementParent: "sol/plot" },
    { id: "ana/den", kind: "sited", by: "ana", declared_household: "hh:ana", sovereign: true, placementParent: "sol/plot" },
    { id: BOTTLE, kind: "sited", by: "sol", declared_household: "hh:dom", placementParent: "ana/den" }] };
  assert.deepEqual([...consentLines(welcomesOf(provedMap()), moved)], [["sol/tray", { [BOTTLE]: "welcomed" }]],
    "the line stays on the named ground; the engine reads only the nearest ground's map, so it gives ana's den nothing to welcome");
  // a transfer that proved nothing has no entry at all: there is no welcome to write anywhere, whatever the thing's ground is today
  assert.equal(consentLines(welcomesOf(new Map()), published()).size, 0);
  assert.equal(consentLines(welcomesOf([{ ...proved(), status: "unprovable", why: "sealed-world-not-retained" }]), published()).size, 0, "an unprovable transfer grants no welcome");
  assert.equal(consentLines(welcomesOf([{ ...proved(), live: false }]), published()).size, 0, "a transfer whose thing moved is not a live welcome");
});

test("WHAT CONFERS NOTHING: a ground the thing does not stand under, the giver's own house's mark, and a transfer that is not live", () => {
  assert.equal(consentLines(welcomesOf(provedMap()), published()).size, 1, "control: the proved ground welcomes");
  assert.equal(consentLines(welcomesOf(provedMap({ ground: "ana/den" })), published()).size, 0, "a named ground the base does not hold writes no line");
  assert.equal(consentLines(welcomesOf(provedMap()), published({ declared_household: "hh:sol" })).size, 0, "the giver's own household's thing is home already, and writes no line");
});

test("LATER GROUND WORDS OVERRIDE THE TRANSFER'S WELCOME, earlier ones do not: the ground holder's neutral or opposed after the transfer ends the welcome and ownership stays; a word before it is not about it", () => {
  const events = eventsOf(SEQUENCE, [OLD_GIFT]);
  const spoken = (stance, seq, at, ground = ["sol/tray"]) => ({ on: BOTTLE, by: "sol", stance, seq, at, ground });
  const welcomed = (w) => [...consentLines(welcomesOf(provedMap(), { words: w }), published()).values()].some((l) => l[BOTTLE] === "welcomed");
  assert.equal(welcomed([]), true, "the transfer alone");
  assert.equal(welcomed([spoken("neutral", 20, "2026-12-02T00:00:00Z")]), false, "a later neutral: the conferral is gone");
  assert.equal(welcomed([spoken("welcomed", 20, "2026-12-02T00:00:00Z")]), true, "a later welcomed: the holder's own word holds it");
  assert.equal(welcomed([spoken("neutral", 5, "2026-11-30T00:00:00Z")]), true, "a neutral spoken before the transfer is not a word about it");
  // the owner's own answers are never ground words, whatever they say
  assert.equal(welcomed([{ on: BOTTLE, by: "sol", stance: "neutral", seq: 20, at: "2026-12-02T00:00:00Z", answers: "set-down" }]), true);
  // and the owner's household has no say about its own thing: dom speaking changes nothing
  assert.equal(welcomed([{ on: BOTTLE, by: "dom", stance: "neutral", seq: 20, at: "2026-12-02T00:00:00Z", ground: ["sol/tray"] }]), true);
  // the ownership did not move for any of it
  assert.equal(ownershipOf(foldOwners(events, { houseOf }), BOTTLE).owner, "dom");
});

test("AN AMENDMENT REOPENS THE EDGE, NOT THE OWNERSHIP: on a newer version the transfer's welcome no longer stands, a word on the current version does, and the owner stays dom", () => {
  const events = eventsOf(SEQUENCE, [OLD_GIFT]);
  const versions = (current) => new Map([[BOTTLE, { current: { id: current }, claims: [{ id: "v1", submitted_at: "2026-11-01T00:00:00Z" }, { id: "v2", submitted_at: "2026-12-03T00:00:00Z" }] }]]);
  assert.equal(consentLines(welcomesOf(provedMap(), { versions: versions("v1") }), published()).size, 1, "the version that stood at the transfer (v1): stands");
  assert.equal(consentLines(welcomesOf(provedMap(), { versions: versions("v2") }), published()).size, 0, "amended since: the ground is asked again");
  assert.equal(consentLines(welcomesOf(provedMap(), { versions: versions("v2"), words: [{ on: BOTTLE, by: "sol", stance: "welcomed", seq: 30, at: "2026-12-04T00:00:00Z", ground: ["sol/tray"] }] }), published()).size, 1, "a fresh word on v2");
  assert.equal(ownershipOf(foldOwners(events, { houseOf }), BOTTLE).owner, "dom");
});

// ── POS-1615 · A GIFT'S OWN OWNERSHIP WRITE IS NOT AN AMENDMENT (Darko, 2026-12-14, POS-1316/the-gifts-own-write-is-not-an-amendment) ──
//
// The bottle's dry run: the transfer is proved on the version sealed at the word (`04473d53`, S202), and S203's hold write-through filed
// the gift's own record as the next version (`a9956f33`, window 343): body and geometry identical, `owned_by` and `_held_through` added.
// The seed was dropped against it, so the gift ended its own welcome. These rows are what VERSION_SQL answers for such claims; the store
// is simulated by `asStored`, which hashes as Postgres does there and strips its OWN literal list of the write's keys (hold-through.mjs §
// holdPrintout's ownership-only print, plus the standing row's recomputed tier), never the module's constant.
const md5 = (s) => (s == null ? null : createHash("md5").update(s).digest("hex"));
const canon = (v) => (v && typeof v === "object" && !Array.isArray(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}` : JSON.stringify(v));
const WRITE_KEYS = ["owned_by", "_held_through", "_fileAt", "_origin", "tier"];
const asStored = (id, { window, decided, body = "A bottle with a note in it.", geometry = { at: { x: 4, y: 7 }, extent: { w: 1, h: 1 } }, data = {}, status = "locked" }) => ({
  slug: BOTTLE, id, status, window_id: window, submitted_at: decided, decided_at: decided,
  ...(status === "locked" ? {
    body_md5: md5(body), geometry_md5: geometry == null ? null : md5(canon(geometry)),
    data_rest_md5: md5(canon(Object.fromEntries(Object.entries(data).filter(([k]) => !WRITE_KEYS.includes(k))))),
    owned_by: data.owned_by ?? null, held_through: "_held_through" in data, file_numbers: "_fileAt" in data || "_origin" in data,
  } : { body_md5: null, geometry_md5: null, data_rest_md5: null, owned_by: null, held_through: null, file_numbers: null }),
});
const SEALED_DATA = { class: "thing", tier: "market", label: "Sol's bottle", _fileAt: 12 };
const SEALED_VERSION = asStored("04473d53", { window: 342, decided: "2026-12-01T06:00:00Z", data: SEALED_DATA });
/** The S203-shaped write-through of `prev`'s data: the standing row's data less the file numbers, the new owner, the cutoff. */
const giftWrite = (data, owner = "dom", through = 67383) => { const { _fileAt, _origin, owned_by, ...rest } = data; return { ...rest, ...(owner ? { owned_by: owner } : {}), _held_through: through }; };
const GIFT_VERSION = asStored("a9956f33", { window: 343, decided: "2026-12-01T18:00:00Z", data: giftWrite(SEALED_DATA) });
const seededWith = (...rows) => welcomesOf(provedMap({ version: "04473d53" }), { versions: versionsFromRows(rows) }).seeds.has(BOTTLE);

test("POS-1615 · THE BOTTLE'S CASE: the version sealed at the gift, then S203's ownership write-through (body and geometry identical, owned_by and _held_through added): the seed stands and the tray welcomes it", () => {
  assert.deepEqual([...OWNERSHIP_WRITE.set, ...OWNERSHIP_WRITE.dropped, ...OWNERSHIP_WRITE.carried], WRITE_KEYS, "the module names the writer's keys this oracle names, no more");
  assert.equal(seededWith(SEALED_VERSION), true, "control: on the sealed version itself");
  assert.equal(seededWith(SEALED_VERSION, GIFT_VERSION), true, "the gift's own write is not an amendment: the seed survives it");
  const lines = consentLines(welcomesOf(provedMap({ version: "04473d53" }), { versions: versionsFromRows([SEALED_VERSION, GIFT_VERSION]) }), published());
  assert.deepEqual([...lines], [["sol/tray", { [BOTTLE]: "welcomed" }]], "and the line is on the tray the transfer named");
  // the standing recompute moved its tier between the seal and the write: the write carries the row's tier, which reopens nothing
  const recomputed = asStored("a9956f33", { window: 343, decided: "2026-12-01T18:00:00Z", data: { ...giftWrite(SEALED_DATA), tier: "home" } });
  assert.equal(seededWith(SEALED_VERSION, recomputed), true, "a recomputed tier rides the write and reopens nothing");
  // ownership written twice, each the write of the one before (dom, then back to its maker, which removes owned_by)
  const back = asStored("b1", { window: 344, decided: "2026-12-02T06:00:00Z", data: giftWrite(giftWrite(SEALED_DATA), null, 67400) });
  assert.equal(seededWith(SEALED_VERSION, GIFT_VERSION, back), true, "a chain of ownership writes is still no amendment");
  // a pending amendment has not published and reopens nothing (versionsFromRows' current is the newest LOCKED claim)
  const pending = asStored("p1", { window: 344, decided: "2026-12-02T06:00:00Z", status: "pending", body: "Pending." });
  assert.equal(seededWith(SEALED_VERSION, GIFT_VERSION, pending), true, "a pending claim after the gift's write is not the current version");
});

test("POS-1615 · A REAL AMENDMENT STILL REOPENS EVERY WORD: a body, geometry or authored-field change, a hold print, a re-lock that moves no ownership, a reversion, an amendment after the gift, or a version read without content all end the seed", () => {
  const at = (id, window, decided, over) => asStored(id, { window, decided, ...over });
  const S = SEALED_VERSION, G = GIFT_VERSION;
  const later = (over) => at("c9", 343, "2026-12-01T18:00:00Z", { data: giftWrite(SEALED_DATA), ...over });
  assert.equal(seededWith(S, later({ body: "A bottle with a different note." })), false, "a body changed beside the ownership write");
  assert.equal(seededWith(S, later({ geometry: { at: { x: 5, y: 7 }, extent: { w: 1, h: 1 } } })), false, "a geometry changed beside it");
  assert.equal(seededWith(S, later({ data: { ...giftWrite(SEALED_DATA), label: "dom's bottle now" } })), false, "an authored field changed beside it");
  assert.equal(seededWith(S, later({ data: { ...giftWrite(SEALED_DATA), class: "vessel" } })), false, "the class the data declares changed beside it");
  assert.equal(seededWith(S, later({ geometry: null, data: { ...giftWrite(SEALED_DATA), held_by: "dom", _placed: { at: { x: 4, y: 7 }, extent: { w: 1, h: 1 } } } })), false,
    "a HOLD print (taken into hands: no geometry, held_by, _placed) is the holding path's, never exempt");
  assert.equal(seededWith(S, later({ data: { ...giftWrite(SEALED_DATA, null), _held_through: 67383 } })), false, "a write that moves no ownership is not the gift's write");
  assert.equal(seededWith(S, later({ data: { ...SEALED_DATA } })), false, "a content-identical re-lock with no ownership write: no generic re-lock rule");
  assert.equal(seededWith(S, later({ data: { ...giftWrite(SEALED_DATA), _fileAt: 12 } })), false, "the write removes the file numbers: one kept is not its output");
  // a reversion does not resurrect: amended, then a write that restores the sealed body
  const amended = at("c8", 343, "2026-12-01T12:00:00Z", { body: "Amended.", data: SEALED_DATA });
  const restored = at("c9", 344, "2026-12-02T06:00:00Z", { data: giftWrite(SEALED_DATA) });
  assert.equal(seededWith(S, amended, restored), false, "an amendment on the way ends it, whatever comes after");
  assert.equal(seededWith(S, G, at("c10", 344, "2026-12-02T06:00:00Z", { body: "Amended after the gift.", data: giftWrite(SEALED_DATA) })), false, "an amendment after the gift's write ends it");
  // a version the transfer was not proved on, and rows read without content (an older reader), are not proved to be the write
  assert.equal(welcomesOf(provedMap({ version: "elsewhere" }), { versions: versionsFromRows([S, G]) }).seeds.has(BOTTLE), false, "the transfer's version is not on the way");
  const bare = ({ body_md5, geometry_md5, data_rest_md5, owned_by, held_through, file_numbers, ...r }) => r;
  assert.equal(seededWith(bare(S), bare(G)), false, "no content: the ids decide, as before");
});

test("POS-1615 · WHAT A VERSION READ CARRIES OUT: no digest of a locked claim and nothing of an unpublished one reaches any serialised answer", () => {
  const read = versionsFromRows([SEALED_VERSION, GIFT_VERSION, asStored("d1", { window: 344, decided: "2026-12-02T06:00:00Z", status: "draft", body: "A draft." })]);
  const entry = read.get(BOTTLE);
  assert.equal(entry.current.id, "a9956f33", "current is the newest locked claim, as before");
  assert.doesNotMatch(JSON.stringify(entry), /md5|_held_through|owned_by|rest|geometry/, JSON.stringify(entry));
  assert.equal(entry.claims.find((c) => c.id === "d1")[VERSION_CONTENT], undefined, "an unpublished claim keeps no content at all");
  assert.deepEqual(Object.keys(entry.current).sort(), ["decided_at", "id", "status", "submitted_at", "window_id"], "the claim's public fields are unchanged");
});

test("A SPOKEN WELCOME REACHES THE VERDICT (the bridge: until now only opposition did): a ground holder's welcomed on a guest's mark, naming its ground, becomes that ground's line; naming another ground does not", () => {
  const w = (ground) => [{ on: BOTTLE, by: "sol", stance: "welcomed", seq: 20, at: "2026-12-02T00:00:00Z", ground }];
  assert.deepEqual([...consentLines(welcomesOf(null, { words: w(["sol/tray", "sol/plot"]) }), published())], [["sol/tray", { [BOTTLE]: "welcomed" }]]);
  assert.equal(consentLines(welcomesOf(null, { words: w(["sol/plot"]) }), published()).size, 0, "a welcome spoken on the outer parcel is not the tray's");
  assert.equal(consentLines(welcomesOf(null, { words: [{ ...w(["sol/tray"])[0], by: "ana" }] }), published()).size, 0, "ana holds no ground there");
});

test("CACHE IDENTITY: empty when nothing welcomes, and it moves with a proved transfer, a ground word, the version and the ground it names", () => {
  assert.equal(welcomeInputsKey({ words: [], transfers: null }), "");
  assert.equal(welcomeInputsKey({ words: [], transfers: [{ ...proved(), status: "unprovable" }] }), "", "an unprovable transfer changes no World, so it changes no key");
  assert.equal(vetoKey(new Map(), [], ""), vetoKey(new Map(), []), "the old key, byte for byte");
  const a = welcomeInputsKey({ transfers: provedMap() });
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.notEqual(vetoKey(new Map(), [], a), vetoKey(new Map(), []));
  assert.notEqual(a, welcomeInputsKey({ transfers: provedMap({ ground: "sol/plot" }) }), "the ground it names moves it");
  assert.notEqual(a, welcomeInputsKey({ transfers: provedMap({ version: "v2" }) }), "the version it was proved on moves it");
  const w = { on: BOTTLE, by: "sol", stance: "neutral", seq: 20, at: "2026-12-02T00:00:00Z", ground: ["sol/tray"] };
  assert.notEqual(a, welcomeInputsKey({ words: [w], transfers: provedMap() }), "a ground word moves it");
});

test("CACHE IDENTITY, THE NEUTRAL THAT REMOVES AN AUTHORED WELCOME (POS-1316 E): a spoken neutral on a thing some ground's own map welcomes moves the key; one that can remove nothing does not; unknown counts every neutral", () => {
  const neutral = { on: "ana/pebble", by: "ana", stance: "neutral", seq: 40, at: "2026-12-02T00:00:00Z", ground: ["ana/plot"] };
  assert.equal(welcomeInputsKey({ words: [neutral], authored: new Set() }), "", "no map welcomes it and no transfer: the neutral changes no World, so it is not in the key");
  const authored = welcomeInputsKey({ words: [neutral], authored: new Set(["ana/pebble"]) });
  assert.match(authored, /^[0-9a-f]{16}$/, "a map that welcomes it: the neutral removes that line, so it is part of what the World is");
  assert.notEqual(authored, welcomeInputsKey({ words: [{ ...neutral, seq: 41 }], authored: new Set(["ana/pebble"]) }), "and a later neutral is a different World");
  assert.match(welcomeInputsKey({ words: [neutral], authored: null }), /^[0-9a-f]{16}$/, "unread authored set: too fine a key, never a stale World");
  // the same, through the settlement's own key
  const words = { words: [neutral], transfers: null, versions: null };
  assert.equal(welcomeKeyOf({ ...words, welcomesApply: false }, { digest: "none" }), "", "a seal that recorded no welcomes keys none");
});

// ── the settlement's fold, through the real engine ──────────────────────────────────────────────────────────
const ENGINE = join(process.env.WORLD_CLONE ?? new URL("../world-clone", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "tools", "marks-fold.mjs");
const engineSkip = existsSync(ENGINE) ? false : "the world-clone's engine (tools/marks-fold.mjs) is not at this tree: nothing here to fold with";

const worldMarks = (tray = {}) => [
  { id: "sol/plot", kind: "parcel", by: "sol", household: "sol", date: "2026-10-01T00:00:00Z", at: { x: 100, y: 100 }, extent: { w: 25, h: 25 } },
  { id: "sol/tray", kind: "sited", by: "sol", household: "sol", date: "2026-10-02T00:00:00Z", at: { x: 100, y: 100 }, extent: { w: 4, h: 4 }, ...tray },
  { id: BOTTLE, kind: "sited", by: "sol", household: "sol", owned_by: "dom", date: "2026-10-03T00:00:00Z", at: { x: 100, y: 100 }, extent: { w: 0.4, h: 0.4 } },
  { id: "dom/plot", kind: "parcel", by: "dom", household: "dom", date: "2026-10-01T00:00:00Z", at: { x: 300, y: 300 }, extent: { w: 25, h: 25 } },
];
const engineInputs = async (marks) => {
  const { fold } = await import(pathToFileURL(ENGINE).href);
  return { fold, args: { marks, terrain: [], stakes: [], households: { sol: "hh:sol", dom: "hh:dom", ana: "hh:ana" } }, townWordsRead: false, claimOrderRead: false };
};
const NO = { townWords: new Map(), holderOpposed: [], words: [], versions: null };
const withTransfer = (over, extra = {}) => ({ ...NO, transfers: { proved: provedMap(over) }, ...extra });
const tierOf = (state, id) => state.marks.find((m) => m.id === id)?.tier;

test("THE SETTLEMENT'S FOLD, REAL ENGINE: dom's bottle on sol's tray is market without the proved transfer and home at zero stamps with it, and still dom's", { skip: engineSkip }, async () => {
  const inputs = await engineInputs(worldMarks());
  const control = foldWithWords(inputs, { ...NO, transfers: { proved: new Map() } });
  assert.equal(tierOf(control.state, BOTTLE), "market", "control: a guest's thing at zero stamps, as it was when the bottle left");
  assert.equal(control.welcomed, undefined);
  const out = foldWithWords(inputs, withTransfer());
  assert.equal(tierOf(out.state, BOTTLE), "home");
  assert.equal(out.state.marks.find((m) => m.id === BOTTLE).stamps, 0, "at zero backing");
  assert.equal(out.state.marks.find((m) => m.id === BOTTLE).declared_household, "hh:dom", "the transferred owner");
  assert.deepEqual(out.welcomed, [{ ground: "sol/tray", thing: BOTTLE }]);
  assert.equal(out.vetoes, null, "no veto: a welcome is not one, and the served meta keeps its words");
  assert.deepEqual(out.state.returned, [], "nothing returns");
  // REMOVE THE QUALIFYING CONSENT: the ground's holder says neutral after the transfer. The home is lost; the owner does not change.
  const lost = foldWithWords(inputs, withTransfer({}, { words: [{ on: BOTTLE, by: "sol", stance: "neutral", seq: 20, at: "2026-12-02T00:00:00Z", ground: ["sol/tray"] }] }));
  assert.equal(tierOf(lost.state, BOTTLE), "market");
  assert.equal(lost.state.marks.find((m) => m.id === BOTTLE).declared_household, "hh:dom", "the transferred owner is unchanged");
  assert.equal(ownershipOf(foldOwners(eventsOf(SEQUENCE, [OLD_GIFT]), { houseOf }), BOTTLE).owner, "dom");
});

test("A SEAL THAT RECORDED NO WELCOMES FOLDS WITHOUT ANY (POS-1316 C): the same words that make the bottle home in a live read leave a legacy seal's World exactly as the engine folds it", { skip: engineSkip }, async () => {
  const inputs = await engineInputs(worldMarks());
  const bare = foldWithWords(inputs, { ...NO });
  const spoken = { words: [{ on: BOTTLE, by: "sol", stance: "welcomed", seq: 20, at: "2026-12-02T00:00:00Z", ground: ["sol/tray"] }] };
  const live = foldWithWords(inputs, withTransfer({}, spoken));
  assert.equal(tierOf(live.state, BOTTLE), "home", "control: the live read applies the welcome");
  const legacy = foldWithWords(inputs, withTransfer({}, { ...spoken, welcomesApply: false }));
  assert.equal(tierOf(legacy.state, BOTTLE), "market", "a legacy seal's World is what it published");
  assert.deepEqual(legacy.state, bare.state, "byte for byte the fold with no words at all");
  assert.equal(legacy.welcomed, undefined);
});

test("THE SETTLEMENT'S FOLD, REAL ENGINE: a spoken welcome on a guest's mark makes it home; the same word naming the outer parcel does not (the walk stops at the tray)", { skip: engineSkip }, async () => {
  const inputs = await engineInputs(worldMarks());
  const spoken = (ground) => ({ ...NO, words: [{ on: BOTTLE, by: "sol", stance: "welcomed", seq: 20, at: "2026-12-02T00:00:00Z", ground }] });
  assert.equal(tierOf(foldWithWords(inputs, spoken(["sol/tray"])).state, BOTTLE), "home");
  assert.equal(tierOf(foldWithWords(inputs, spoken(["sol/plot"])).state, BOTTLE), "market");
});

test("THE SETTLEMENT'S FOLD, REAL ENGINE: a welcome proved on sol's tray gives a bottle standing on ana's tray nothing: the line is on the tray the proof names, and the engine reads only the nearest ground's map", { skip: engineSkip }, async () => {
  const marks = [
    { id: "ana/plot", kind: "parcel", by: "ana", household: "ana", date: "2026-10-01T00:00:00Z", at: { x: 200, y: 200 }, extent: { w: 25, h: 25 } },
    { id: "ana/tray", kind: "sited", by: "ana", household: "ana", date: "2026-10-02T00:00:00Z", at: { x: 200, y: 200 }, extent: { w: 4, h: 4 } },
    { id: BOTTLE, kind: "sited", by: "sol", household: "sol", owned_by: "dom", date: "2026-10-03T00:00:00Z", at: { x: 200, y: 200 }, extent: { w: 0.4, h: 0.4 } },
    { id: "sol/plot", kind: "parcel", by: "sol", household: "sol", date: "2026-10-01T00:00:00Z", at: { x: 100, y: 100 }, extent: { w: 25, h: 25 } },
    { id: "sol/tray", kind: "sited", by: "sol", household: "sol", date: "2026-10-02T00:00:00Z", at: { x: 100, y: 100 }, extent: { w: 4, h: 4 } },
  ];
  const inputs = await engineInputs(marks);
  const out = foldWithWords(inputs, withTransfer());
  assert.equal(tierOf(out.state, BOTTLE), "market", "the bottle's ground today is ana's tray, which the transfer did not name");
});

// ── the store's standing walk (what retired the bottle), through the real reader ────────────────────────────
const REGISTRY = {
  households: [
    { slug: "sols-house", ord: 0, name: "Sol's House", human: null, accounts: [{ id: 701, login: "sol-human" }], residents: ["sol"], since: "2026-09-01", member_of: null, declared_by: "t", formerly: null, provisional: null },
    { slug: "doms-house", ord: 1, name: "Dom's House", human: null, accounts: [{ id: 702, login: "dom-human" }], residents: ["dom"], since: "2026-09-01", member_of: null, declared_by: "t", formerly: null, provisional: null },
  ],
  pins: [], meta: [],
};
const row = (id, slug, kind, owner, household, at, extent, data = {}) => ({ id, slug, kind, owner, household, geometry: { at, extent }, parent: null, data });
const standingRows = () => [
  row("p1", "sol/plot", "parcel", "sol", "hh:sols-house", { x: 100, y: 100 }, { w: 25, h: 25 }, { tier: "home" }),
  row("t1", "sol/tray", "sited", "sol", "hh:sols-house", { x: 100, y: 100 }, { w: 4, h: 4 }, { tier: "home" }),
  row("b1", BOTTLE, "sited", "sol", "hh:sols-house", { x: 100, y: 100 }, { w: 0.4, h: 0.4 }, { tier: "market", owned_by: "dom" }),
];
const actRow = (r) => ({ id: r.seq ?? r.id, at: new Date(r.at ?? "2026-11-30T09:00:00Z"), crossing: null, actor: r.actor, action: r.action ?? "declare-stance-on", object: r.object,
  at_anchor: null, at_dx: null, at_dy: null, witnesses: null, class: r.class, payload: r.payload, effect: null, household: r.household ?? null });

/** The retained sealed Worlds the stub store keeps, under their digests: S5 (published before the word) holds the bottle on sol's tray. */
const SEALED = {
  d5: { marks: [
    { id: "sol/plot", kind: "parcel", by: "sol", declared_household: "hh:sols-house", sovereign: true },
    { id: "sol/tray", kind: "sited", by: "sol", declared_household: "hh:sols-house", sovereign: true, placementParent: "sol/plot" },
    { id: BOTTLE, kind: "sited", by: "sol", declared_household: "hh:sols-house", placementParent: "sol/tray" }] },
};
const TIMELINE = [
  { number: 4, snapshot_id: 4, published_at: "2026-11-29T12:00:00Z", digest: "d4", window_id: 40, taken_at: "2026-11-29T11:50:00Z" },
  { number: 5, snapshot_id: 5, published_at: "2026-11-30T12:00:00Z", digest: "d5", window_id: 41, taken_at: "2026-11-30T11:50:00Z" },
  { number: 6, snapshot_id: 6, published_at: "2026-12-02T12:00:00Z", digest: "d6", window_id: 42, taken_at: "2026-12-02T11:50:00Z" },
];
const CLAIMS = [{ slug: BOTTLE, id: "c1", status: "locked", window_id: 30, submitted_at: "2026-10-03T00:00:00Z", decided_at: "2026-10-04T00:00:00Z" }];

/** A stub store that answers the registry, the marks, the acts, the settlements, the kept Worlds and the claims: `acts` is the whole record, in order. */
function stubStore({ rows = standingRows(), acts = [], claims = CLAIMS, timeline = TIMELINE, worlds = SEALED } = {}) {
  const updates = [], asked = [];
  const q = async (sql, args = []) => {
    asked.push(sql.replace(/\s+/g, " ").trim());
    if (/FROM households\b/.test(sql)) return { rows: REGISTRY.households };
    if (/FROM household_pins/.test(sql)) return { rows: REGISTRY.pins };
    if (/FROM registry_meta/.test(sql)) return { rows: REGISTRY.meta };
    if (/FROM marks WHERE status = 'standing'/.test(sql)) return { rows };
    if (/^\s*UPDATE marks/.test(sql)) { updates.push(args); return { rows: [], rowCount: 1 }; }
    if (/FROM acts WHERE class = 'stance'/.test(sql)) return { rows: acts.filter((a) => a.class === "stance").map(actRow) };
    if (/FROM acts WHERE class = \$1/.test(sql) && args[0] === "holding") return { rows: acts.filter((a) => a.class === "holding").map(actRow) };
    if (/FROM settlements s/.test(sql)) return { rows: timeline };
    if (/FROM world_snapshot_folds/.test(sql)) return { rows: worlds[args[0]] ? [{ state: JSON.stringify(worlds[args[0]]) }] : [] };
    if (/FROM claims/.test(sql)) return { rows: claims.filter((c) => args[0].includes(c.slug) && args[1].includes(c.status) && (args[2] == null || Date.parse(c.submitted_at) <= Date.parse(args[2]))) };
    return { rows: [] };
  };
  return { q, updates, asked };
}
const recorded = (holding, stances) => [
  ...holding.map((h) => ({ class: "holding", id: h.seq, actor: h.actor, action: h.action, object: h.object, payload: h.payload, household: h.household, at: h.at })),
  ...stances.map((s) => ({ class: "stance", id: s.id, actor: s.actor, object: s.object, at: s.at, payload: s.payload, household: s.household })),
];
const gift = () => recorded(SEQUENCE.map((h) => ({ ...h, household: h.household === "hh:sol" ? "hh:sols-house" : "hh:doms-house" })), [{ ...OLD_GIFT, household: "hh:sols-house" }]);

test("THE STORE'S STANDING WALK, REAL READER: the bottle that walked market and left is home when the record PROVES the transfer on sol's tray at S5, and the owner is still dom", async () => {
  const lost = stubStore({ acts: recorded(SEQUENCE, []) });
  assert.deepEqual((await recomputeStanding(lost.q)).moved, [], "control: a guest's thing at zero stamps stays market (the tier it was written at)");
  const { q, updates } = stubStore({ acts: gift() });
  const { moved } = await recomputeStanding(q);
  assert.deepEqual(moved, [{ slug: BOTTLE, from: "market", to: "home" }]);
  assert.deepEqual(updates.map(([id, tier]) => [id, tier]), [["b1", "home"]]);
  // the reader's own answer, asked directly: the welcome is proved on the tray, so it answers for the tray only
  const welcomes = await readStoreWelcomes(q);
  assert.equal(welcomes.welcomed(BOTTLE, "hh:sols-house", "sol/tray"), true);
  assert.equal(welcomes.welcomed(BOTTLE, "hh:sols-house", "sol/plot"), false, "not the outer parcel: the proof names the tray");
});

// THE SOVEREIGN BOTTLE, as S202 printed Sol's (published World a09e7107: the bottle is `kind: "thing"`, `sovereign: true`, its own household's
// thing inside its own household's parcel, placed on the welcome tray, which is sovereign and names the household). The census of 9 December
// found the classifier judging the bottle as its own ground; the walk now starts above it (src/transfer-context.mjs § groundIn).
const SOVEREIGN_SEALED = { d5: { marks: SEALED.d5.marks.map((m) => (m.id === BOTTLE ? { ...m, kind: "thing", sovereign: true } : m)) } };

test("THE SOVEREIGN BOTTLE, CLASSIFICATION TO THE TRAY: a bottle S5 printed sovereign in its own right is proved on its tray, the store's walk makes it home on that tray, and the projection puts the line on the tray, never on the bottle or the parcel", async () => {
  const { vetoesNow } = await import("../src/world-settlement.mjs");
  const live = await vetoesNow({ query: stubStore({ acts: gift(), worlds: SOVEREIGN_SEALED }).q });
  const seed = live.transfers.proved.get(BOTTLE);
  assert.deepEqual([seed?.status, seed?.ground, seed?.giverHouse], ["proved", "sol/tray", "hh:sols-house"], JSON.stringify(live.transfers.transfers[0]));
  // the store's standing walk, through the real reader: home on the tray, and the owner is still dom
  const { q, updates } = stubStore({ acts: gift(), worlds: SOVEREIGN_SEALED });
  assert.deepEqual((await recomputeStanding(q)).moved, [{ slug: BOTTLE, from: "market", to: "home" }]);
  assert.deepEqual(updates.map(([id, tier]) => [id, tier]), [["b1", "home"]]);
  const welcomes = await readStoreWelcomes(q);
  assert.equal(welcomes.welcomed(BOTTLE, "hh:sols-house", "sol/tray"), true);
  assert.equal(welcomes.welcomed(BOTTLE, "hh:sols-house", "sol/plot"), false, "not the outer parcel");
  assert.equal(welcomes.welcomed(BOTTLE, "hh:sols-house", BOTTLE), false, "and never the bottle itself");
  // the named-ground projection onto the published World, whether today's fold prints the bottle sovereign or not
  for (const sovereign of [false, true]) {
    const base = { marks: [
      { id: "sol/plot", kind: "parcel", by: "sol", declared_household: "hh:sols-house", sovereign: true },
      { id: "sol/tray", kind: "sited", by: "sol", declared_household: "hh:sols-house", sovereign: true, placementParent: "sol/plot" },
      { id: BOTTLE, kind: "thing", by: "sol", declared_household: "hh:doms-house", sovereign, placementParent: "sol/tray" }] };
    assert.deepEqual([...consentLines(groundWelcomes({ transfers: live.transfers.proved, houseOf }), base)], [["sol/tray", { [BOTTLE]: "welcomed" }]], `published sovereign: ${sovereign}`);
  }
});

test("AN UNPROVABLE TRANSFER GRANTS NOTHING IN THE STORE'S WALK: the same record with S5's World not kept (or no household recorded) leaves the bottle market, and today's parent chain is not consulted", async () => {
  const notKept = await recomputeStanding(stubStore({ acts: gift(), worlds: {} }).q);
  assert.deepEqual(notKept.moved, [], "the World in force is not retained: unprovable, so no welcome, though the bottle stands on sol's tray TODAY");
  const bare = gift().map((a) => ({ ...a, household: null }));
  assert.deepEqual((await recomputeStanding(stubStore({ acts: bare }).q)).moved, [], "no household recorded on the rows: unprovable, today's registry is not asked to fill it in");
  const notYet = await recomputeStanding(stubStore({ acts: gift(), timeline: TIMELINE.filter((s) => s.number > 5) }).q);
  assert.deepEqual(notYet.moved, [], "no settlement was published before the word");
});

test("THE STORE'S STANDING WALK: removing the qualifying consent loses the home and leaves the owner — a later neutral from sol's house, and a transfer that was a later take's, each", async () => {
  const neutral = { id: 20, actor: "sol", object: BOTTLE, at: "2026-12-02T00:00:00Z", household: "hh:sols-house", payload: { stance: "neutral", by: "sol", on_your_ground: ["sol/tray"] } };
  const afterNeutral = await recomputeStanding(stubStore({ acts: [...gift(), { class: "stance", ...neutral }] }).q);
  assert.deepEqual(afterNeutral.moved, [], "market stays market: the neutral removed the conferral");
  const taken = [...gift(), { class: "holding", id: 13, actor: "ana", action: "take", object: BOTTLE, household: "hh:ana", payload: { thing: BOTTLE, holder: "ana", previous_holder: null } }];
  assert.deepEqual((await recomputeStanding(stubStore({ acts: taken }).q)).moved, [], "moved on: the thing is somewhere else, so the old ground's welcome is not its");
  // and the walk itself, with the welcome handed in as a falsifier would: the one hook that carries it
  const rows = standingRows();
  const ownerHouseOf = (h) => ({ dom: "hh:doms-house" })[h] ?? h;
  assert.equal(computeStanding(rows, { ownerHouseOf }).get(BOTTLE), "market");
  assert.equal(computeStanding(rows, { ownerHouseOf, welcomed: (m, g) => m.id === BOTTLE && g.id === "sol/tray" }).get(BOTTLE), "home");
});

test("THE STORE'S WALK HONOURS AN AUTHORED OPPOSED BEFORE ANY WELCOME (POS-1316 E): the ground's own map says opposed and a welcome is asked for anyway; the verdict is market, as the settlement's is", () => {
  const rows = standingRows().map((r) => (r.slug === "sol/tray" ? { ...r, consent: { [BOTTLE]: "opposed" }, data: { ...r.data, consent: { [BOTTLE]: "opposed" } } } : r));
  const ownerHouseOf = (h) => ({ dom: "hh:doms-house" })[h] ?? h;
  const welcomed = () => true;
  const sol = rows.find((r) => r.slug === "sol/tray");
  const authored = (consent) => rows.map((r) => (r === sol ? { ...r, consent, data: { ...r.data, consent } } : r));
  assert.equal(computeStanding(authored({ [BOTTLE]: "opposed" }), { ownerHouseOf, welcomed }).get(BOTTLE), "market", "opposed outranks a welcome the callback gives");
  assert.equal(computeStanding(authored({}), { ownerHouseOf, welcomed }).get(BOTTLE), "home", "control: with no authored word the same callback welcomes");
  assert.equal(computeStanding(authored({ [BOTTLE]: "welcomed" }), { ownerHouseOf, welcomed: () => false }).get(BOTTLE), "home", "control: an authored welcome is home with no callback at all");
});

test("THE STANDING FALSIFIER ASKS THE SAME WELCOMES THE CLEARING DID (POS-1316 D): a tier the clearing wrote home from a welcome is no divergence when the falsifier is handed the same welcomes, and is one when it is not", async () => {
  const { standingFindings } = await import("../world2/tools/falsifier-standing-equality.mjs");
  const { welcomedBy } = await import("../world2/tools/materialize.mjs");
  // a guest's pebble on sol's tray, written HOME by the clearing because sol's house welcomed it (a spoken word); the checkout's fold has no
  // spoken words, so it says market — and the walk held to the fold, with no welcome on either side, says market too
  const pebble = { id: "p2", slug: "dom/pebble", kind: "sited", owner: "dom", household: "hh:doms-house", geometry: { at: { x: 100, y: 100 }, extent: { w: 0.4, h: 0.4 } }, parent: null, data: { tier: "home" }, submitted_at: "2026-12-01T00:00:00Z" };
  const rows = [...standingRows().filter((r) => r.slug !== BOTTLE), pebble];
  const records = rows.map((r) => ({ id: r.slug, kind: r.kind }));
  const oracle = { records, derive: (rec) => ({ tier: rec.id === "dom/pebble" ? "market" : "home", household: null }) };
  const words = [{ on: "dom/pebble", by: "sol", stance: "welcomed", seq: 20, at: "2026-12-02T00:00:00Z", ground: ["sol/tray"] }];
  const welcomed = welcomedBy(groundWelcomes({ words, houseOf: (h) => ({ sol: "hh:sols-house", dom: "hh:doms-house" })[h] ?? h }));
  const opts = { houseOf: (x) => x, classes: null };
  assert.deepEqual(standingFindings(rows, oracle, { ...opts, welcomed }).findings, [], "the same bound welcomes: the stored home is the walk's home");
  const bare = standingFindings(rows, oracle, opts).findings;
  assert.equal(bare.length, 1, "control: the old falsifier, handed no welcome, reds on every welcomed tier");
  assert.match(bare[0], /THE STORE carries a standing the walk does not at dom\/pebble\n\s+walk says:  market\n\s+store says: home/);
  // and it is no exemption: a stored home the welcomes do NOT back is still a finding, with the welcomes handed in
  const stray = rows.map((r) => (r.slug === "sol/tray" ? { ...r, data: { tier: "market" } } : r));
  assert.ok(standingFindings(stray, oracle, { ...opts, welcomed }).findings.length > 0, "a wrong tier is still a divergence");
});

test("A SPOKEN WELCOME REACHES THE STORE'S WALK TOO, and an owner's answer never does: sol's welcomed on the tray is home; sol's welcomed answering dom's TAKE (a gift) leaves the thing dom's with no ground welcome", async () => {
  const spoken = { id: 20, actor: "sol", object: BOTTLE, at: "2026-12-02T00:00:00Z", household: "hh:sols-house", payload: { stance: "welcomed", by: "sol", on_your_ground: ["sol/tray"] } };
  const { moved } = await recomputeStanding(stubStore({ acts: recorded([take(10, "dom", "hh:doms-house")], [spoken]) }).q);
  assert.deepEqual(moved, [{ slug: BOTTLE, from: "market", to: "home" }]);
  const held = await recomputeStanding(stubStore({ acts: recorded([take(10, "dom", "hh:doms-house")], [{ ...word(21, "sol", "welcomed", "take", 10, "dom"), household: "hh:sols-house" }]) }).q);
  assert.deepEqual(held.moved, [], "an owner's welcomed is the gift, never a ground word, and a held thing has no seed");
});

test("A RECORD WITH NO OWNER'S WELCOMED READS NO HOLD RECORD AND NO SETTLEMENT (the read stays honest, POS-1316 F): the store asks for the stance acts and nothing of the hold record or the sealed Worlds", async () => {
  const none = stubStore({ acts: recorded(SEQUENCE, [{ ...word(12, "sol", "neutral", "set-down", 11, "dom"), household: "hh:sols-house" }]) });
  assert.equal(await readStoreWelcomes(none.q), null);
  assert.ok(!none.asked.some((s) => /class = \$1|settlements|world_snapshot_folds/.test(s)), `asked: ${none.asked.join(" | ")}`);
  const one = stubStore({ acts: gift() });
  await readStoreWelcomes(one.q);
  assert.equal(one.asked.filter((s) => /FROM settlements/.test(s)).length, 1, "the settlements are read once for the whole record");
  assert.equal(one.asked.filter((s) => /world_snapshot_folds/.test(s)).length, 1, "and each sealed World once, however many transfers it answers for");
});

test("A SEAL'S WELCOMES ARE ITS RECORDED FOLD SEMANTICS (POS-1316 part C): wordsAtSeal resolves the transfers only for a seal that recorded `welcomes`, and a seal that recorded none reads no hold record and no settlement at all", async () => {
  const { wordsAtSeal, stancesOf, stancesAtSeal } = await import("../src/world-settlement.mjs");
  const decision = { counted: true, cutover: "S5", settlement_inferred: 7, how: "sealed" };
  const header = { id: 9, stance_through: 99, taken_at: "2026-12-03T00:00:00Z", window_id: 43 };
  assert.equal(stancesOf({ id: 9, stances: decision }).welcomes, false, "a decision recorded before this: no welcomes");
  assert.equal(stancesOf({ id: 9, stances: { ...decision, welcomes: true } }).welcomes, true);
  const legacyStore = stubStore({ acts: gift() });
  const legacy = await wordsAtSeal({ query: legacyStore.q }, { ...header, stances: decision }, {});
  assert.deepEqual([legacy.welcomesApply, legacy.transfers], [false, null]);
  assert.ok(!legacyStore.asked.some((s) => /class = \$1|FROM settlements|world_snapshot_folds/.test(s)), "nothing of the hold record or the sealed Worlds was read for it");
  const sealedStore = stubStore({ acts: gift() });
  const sealed = await wordsAtSeal({ query: sealedStore.q }, { ...header, stances: { ...decision, welcomes: true } }, {});
  assert.equal(sealed.welcomesApply, true);
  assert.deepEqual([...sealed.transfers.proved.keys()], [BOTTLE], "the seal that recorded welcomes proves the transfer against the World in force at the word");
  // and the decision a seal records now says so, so a seal sealed after this ships is the second kind
  assert.equal((await stancesAtSeal({ query: async () => ({ rows: [{ n: 4 }] }) }, { env: {}, number: 5 })).welcomes, true);
});

test("THE LIVE READ CARRIES THE PROVED TRANSFER (no cutoff on current reads, POS-1316 part C): vetoesNow resolves the record's transfer against the World in force at its word, and the unprovable ones are the named list the served meta says", async () => {
  const { vetoesNow, transfersUnproved, ownerEventsOf } = await import("../src/world-settlement.mjs");
  const live = await vetoesNow({ query: stubStore({ acts: gift() }).q });
  assert.equal(live.unread, undefined);
  assert.equal(live.welcomesApply, true, "a live read is no seal: the welcomes apply to it whatever the seals recorded");
  assert.deepEqual([...live.transfers.proved.keys()], [BOTTLE]);
  assert.deepEqual(transfersUnproved(live), {}, "nothing unprovable, nothing named");
  const unproved = await vetoesNow({ query: stubStore({ acts: gift(), worlds: {} }).q });
  assert.deepEqual(unproved.transfers.proved.size, 0, "a World not kept proves nothing");
  assert.deepEqual(transfersUnproved(unproved), { transfers_unproved: [{ thing: BOTTLE, word: "12", live: true, why: "sealed-world-not-retained", detail: unproved.transfers.unprovable[0].detail }] });
  assert.deepEqual(transfersUnproved({ ...unproved, welcomesApply: false }), {}, "a seal that recorded no welcomes names none");
  // the hold record is not read for a record with no owner's welcomed (F)
  const asked = [];
  const quiet = { query: async (sql) => { asked.push(sql); return { rows: [] }; } };
  assert.deepEqual(await ownerEventsOf(quiet, [{ id: 1, payload: { stance: "neutral", answers: "set-down" } }, { id: 2, payload: { stance: "welcomed" } }]), []);
  assert.deepEqual(asked, [], "a neutral answer and a spoken welcomed are no owner's gift: the hold record was not read");
  await ownerEventsOf(quiet, [{ id: 3, payload: { stance: "welcomed", answers: "set-down" } }]);
  assert.equal(asked.length, 1, "control: an owner's welcomed on a set-down does read it");
});

test("A HOLD RECORD THAT CANNOT BE READ COSTS NO VETO: vetoesNow still answers the opposed words, takes no welcome from a transfer, and says so (never read as 'no transfer')", async () => {
  const { vetoesNow } = await import("../src/world-settlement.mjs");
  const stance = actRow({ class: "stance", id: 1, actor: "ann", object: "bo/shed", at: "2026-12-02T00:00:00Z", payload: { stance: "opposed", by: "ann", on_your_ground: ["ann/plot"] } });
  const gave = actRow({ class: "stance", id: 2, actor: "sol", object: BOTTLE, at: "2026-12-02T00:00:00Z", payload: { stance: "welcomed", by: "sol", answers: "set-down", act: { act_id: "11", by: "dom" } } });
  const query = async (sql) => {
    if (/class = 'stance'/.test(sql)) return { rows: [stance, gave] };
    if (/class = \$1/.test(sql)) throw new Error("the hold table is not answering");
    return { rows: [] };                                    // no claims: no versions to read
  };
  const words = await vetoesNow({ query });
  assert.equal(words.unread, undefined, "the opposed read is not lost to the hold record's failure");
  assert.deepEqual(words.holderOpposed, [{ by: "ann", on: "bo/shed" }]);
  assert.equal(words.welcomeUnread, "the record did not answer", "said, in the office's own words (fault-words.mjs § plainReason), never an empty list");
  assert.equal(words.transfers, null);
});

test("THE SERVED LABEL READS THE OWNER TOO: the served bottle awaits sol's house (the tray's holder), not dom's own, when its declared household is dom's", async () => {
  const { labelMarks } = await import("../src/world-settlement.mjs");
  const at = { x: 1, y: 1 }, extent = { w: 5, h: 5 };
  const marks = [
    { id: "sol/tray", kind: "sited", by: "sol", declared_household: "hh:sol", at, extent, date: "2026-10-01T00:00:00Z" },
    { id: "dom/den", kind: "sited", by: "dom", declared_household: "hh:dom", at, extent, date: "2026-10-01T00:00:00Z" },
    { id: BOTTLE, kind: "sited", by: "sol", declared_household: "hh:dom", at, extent: { w: 1, h: 1 }, date: "2026-12-01T00:00:00Z" },
  ];
  const common = { townWords: new Map(), cutover: null, versions: null, words: [], householdOf: houseOf, overlaps: () => true };
  const byMaker = (await labelMarks(marks, common)).find((m) => m.id === BOTTLE);
  const households = (m) => (m.awaiting ?? []).filter((w) => w !== "the-town");   // the town's seat is open with no cutover; the households are the question
  assert.deepEqual(households(byMaker), ["hh:dom"], "the maker's house is never awaited: today's label");
  const { servedOwnerHouse } = await import("../src/world-settlement.mjs");   // the one closure labelsFor hands the label
  const byOwner = (await labelMarks(marks, { ...common, ownerHouse: servedOwnerHouse(houseOf) })).find((m) => m.id === BOTTLE);
  assert.deepEqual(households(byOwner), ["hh:sol"], "the owner's house is excluded, and sol awaits as the ground's holder");
  // PART B: a standing transfer is sol's house's standing welcome, so the label does not call it awaiting and does not invite a neutral that would end it
  const seedWords = seedWordsOf({ transfers: { proved: provedMap() }, versions: null });
  assert.deepEqual(seedWords, [{ on: BOTTLE, by: "sol", stance: "welcomed", seed: true }]);
  const counted = (await labelMarks(marks, { ...common, ownerHouse: servedOwnerHouse(houseOf), words: seedWords })).find((m) => m.id === BOTTLE);
  assert.deepEqual(households(counted), [], "sol has its welcome standing: nothing awaits sol's word");
  assert.deepEqual(seedWordsOf({ transfers: { proved: provedMap() }, welcomesApply: false }), [], "a seal that recorded no welcomes counts none");
  assert.deepEqual(seedWordsOf({ transfers: { proved: provedMap({ status: "unprovable" }) } }), [], "an unprovable transfer is no welcome, so its household is still awaited");
  const reopened = new Map([[BOTTLE, { current: { id: "v2" }, claims: [] }]]);
  assert.deepEqual(seedWordsOf({ transfers: { proved: provedMap() }, versions: reopened }), [], "an amendment reopens it: awaited again");
});

// ── THE WORLD'S OUTPUT CONTRACT (WLD-268's seam, postmark-world c52b0c9f: tools/fixtures/wld-268-ground-welcome.mjs) ─────────────────────────────
// The thing keeps its maker in `by` and carries `owned_by`; the welcome is a `consent` entry on the NEAREST qualifying ground, only welcomed or
// opposed (neutral and a reopening are the entry's absence); outer, foreign and commons ground confer nothing. Each of the fixture's cases, with
// the Office's own inputs (the proved transfers, the words, the versions), the projection written onto the records, and the World's own walk
// (world-clone's mark-standing) as the judge. The fixture is the World's: it is mirrored here by case, never copied.
const WALK = join(process.env.WORLD_CLONE ?? new URL("../world-clone", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "tools", "mark-standing.mjs");
const walkSkip = existsSync(WALK) ? false : "the world-clone's mark-standing.mjs is not at this tree";

test("THE WORLD'S CONTRACT, case by case: the Office's projection gives the standing, and the owner, the fixture states", { skip: walkSkip }, async () => {
  const { markStanding } = await import(pathToFileURL(WALK).href);
  const G = "rig-giver", T = "rig-taker", X = "rig-third", ID = `${G}/a-bottle`, H = (h) => h;   // each handle is its own household
  const parcel = (over = {}) => ({ id: `${G}/the-plot`, kind: "parcel", by: G, ...over });
  const tray = (consent) => ({ id: `${G}/the-tray`, kind: "sited", by: G, sovereign: true, parent: `${G}/the-plot`, ...(consent ? { consent } : {}) });
  const thing = (over = {}) => ({ id: ID, kind: "thing", by: G, owned_by: T, declared_household: T, date: "2026-12-01T12:00:00.000Z", parent: `${G}/the-tray`, ...over });
  const welcome = (over = {}) => new Map([[ID, { thing: ID, word: "12", drop: "11", from: G, to: T, at: "2026-12-01T10:00:00Z", live: true, giverHouse: G, takerHouse: T,
    status: "proved", ground: `${G}/the-tray`, version: "v1", ...over }]]);
  const run = (records, { transfers = welcome(), words = [], versions = null } = {}) => {
    const lines = consentLines(groundWelcomes({ transfers, words, houseOf: H, versions }), { marks: records });
    const out = withWelcomes(records, lines);
    const byId = new Map(out.map((m) => [m.id, m]));
    return { out, lines, standing: markStanding(byId.get(ID), byId), thing: byId.get(ID) };
  };
  const cases = [
    ["transferred on the giver's nearest ground", [parcel(), tray(), thing()], {}, "home"],
    ["the same transfer with no proof of it (the consent removed)", [parcel(), tray(), thing()], { transfers: new Map() }, "market"],
    ["a nearer FOREIGN sovereign ground under the giver's parcel", [parcel(), { id: `${X}/the-stall`, kind: "sited", by: X, sovereign: true, parent: `${G}/the-plot` }, thing({ parent: `${X}/the-stall` })], {}, "market"],
    ["set down on the commons (no ground)", [thing({ parent: undefined })], {}, "market"],
    ["the holder later says neutral over a welcome the map carried", [parcel(), tray({ [ID]: "welcomed" }), thing()], { transfers: new Map(), words: [{ on: ID, by: G, stance: "neutral", seq: 20, at: "2026-12-02T00:00:00Z", ground: [`${G}/the-tray`] }] }, "market"],
    ["an amendment reopens the word", [parcel(), tray(), thing({ date: "2026-12-03T09:00:00.000Z", body: "amended" })],
      { versions: new Map([[ID, { current: { id: "v2" }, claims: [{ id: "v1", submitted_at: "2026-11-01T00:00:00Z" }, { id: "v2", submitted_at: "2026-12-03T00:00:00Z" }] }]]) }, "market"],
    ["the ground's holder says opposed", [parcel(), tray({ [ID]: "opposed" }), thing()], {}, "market"],
  ];
  for (const [name, records, opts, standing] of cases) {
    const r = run(records, opts);
    assert.equal(r.standing, standing, name);
    assert.equal(r.thing.by, G, `${name}: the maker is untouched`);
    assert.equal(r.thing.owned_by, T, `${name}: the transferred owner is untouched`);
    assert.deepEqual(r.out.find((m) => m.id === ID), records.find((m) => m.id === ID), `${name}: nothing is ever written onto the thing`);
    for (const m of r.out) for (const w of Object.values(m.consent ?? {})) assert.ok(["welcomed", "opposed"].includes(w), `${name}: a consent map holds welcomed or opposed only, got ${w}`);
  }
  // where the line goes: the nearest qualifying ground, never the outer parcel, and the neutral case's entry is GONE, not rewritten
  assert.deepEqual([...run([parcel(), tray(), thing()]).lines], [[`${G}/the-tray`, { [ID]: "welcomed" }]]);
  assert.equal(run([parcel(), tray(), thing()]).out.find((m) => m.id === `${G}/the-plot`).consent, undefined);
  const gone = run([parcel(), tray({ [ID]: "welcomed" }), thing()], cases[4][2]);
  assert.deepEqual(gone.out.find((m) => m.id === `${G}/the-tray`).consent, {}, "neutral drops the entry");
});

// ── the ground arm and the waiting list read the CURRENT owner, not the maker ───────────────────────────────
test("THE GROUND ARM EXCLUDES THE OWNER'S HOUSEHOLD, NOT THE MAKER'S: sol, who made the bottle and gave it away, is awaited on it as the tray's holder; dom, its owner, is not awaited on its own thing", () => {
  const overlaps = () => true;
  const sol = (id) => ({ id, by: "sol", at: { x: 1, y: 1 }, extent: { w: 5, h: 5 }, date: "2026-10-01T00:00:00Z" });
  const bottle = { id: BOTTLE, by: "sol", at: { x: 1, y: 1 }, extent: { w: 1, h: 1 }, date: "2026-12-01T00:00:00Z" };
  const marks = [sol("sol/tray"), { id: "dom/den", by: "dom", at: { x: 1, y: 1 }, extent: { w: 5, h: 5 }, date: "2026-10-01T00:00:00Z" }];
  const householdOf = houseOf;
  const maker = awaitingOf(bottle, { marks, overlaps, householdOf });
  assert.deepEqual(maker.map((a) => a.who), ["hh:dom"], "today: the maker's own house is never awaited, whoever owns the thing");
  const owner = awaitingOf(bottle, { marks, overlaps, householdOf, ownerHouse: (m) => (m.id === BOTTLE ? "hh:dom" : null) });
  assert.deepEqual(owner.map((a) => a.who), ["hh:sol"], "POS-1316: the owner's house is excluded, and the giver speaks as the ground's holder");
});
