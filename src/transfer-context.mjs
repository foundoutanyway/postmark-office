// transfer-context.mjs — WHAT A TRANSFER'S EVENT-TIME CONTEXT IS, AND WHEN IT CAN BE PROVED (POS-1316; Wright's settlement, 2026-12-02)
//
//   "The retained sealed World that was in force when the word was spoken. A transfer whose event-time context cannot be proved is
//    returned on a named list for explicit repair; it is never filled in from today's parent chain, and it grants no welcome until
//    repaired."
//
// A transfer is an owner's welcomed that passed a thing to another household while the thing stood where it was set down
// (src/ownership.mjs § THE TRANSFER'S WELCOME; `placedTransfers` lists every one, live or not). WLD-268 rule 3 says such a thing is welcomed
// by the ground it stood on, the giving household's. This file says, for ONE transfer, whether the record proves that, from the
// record's own recorded context and nothing read from today:
//
//   · THE HOUSEHOLDS are the ones the word's row and the answered act's row recorded when they were written (acts.household), never
//     today's registry. A row that recorded none is not guessed: the transfer is unprovable.
//   · THE WORLD is the settlement that was in force at the word's instant: the highest-numbered settlement whose `published_at` is at or
//     before that instant, with the next number (if any) published after it and no number missing between. Its World is the one KEPT
//     under its snapshot's digest (world_snapshot_folds, the page's own answer), read as it was kept. A snapshot that is merely nearby, a
//     settlement not yet published, or a World that is not kept is not proof.
//   · THE SEAL MUST CONTAIN THE SET-DOWN: the answered set-down's own recorded instant must be at or before that seal's `taken_at`; a World
//     sealed before it proves neither the ground nor its absence, so the transfer is unprovable before any ground outcome (H1).
//   · THE VERSION is the thing's claim that stood at the word (the newest locked by that instant) and must be the one that stood at the
//     seal, so the sealed World shows the thing the word was about (an amendment reopens every word, town-stance.mjs § versionsFromRows).
//   · THE GROUND is the nearest sovereign STRICT PLACEMENT ANCESTOR of the thing in that sealed World: the walk starts at the thing's
//     parent, never at the thing, along the same parent edges ground-welcome.mjs § consentLines and the engine use. A thing the engine
//     printed sovereign before the transfer (its own household's thing inside its own household's parcel, as Sol's bottle in S202) is
//     not its own footing once ownership passes, so its sovereignty is never the answer (Bevel on POS-1316, 2026-12-09). The walk stops
//     at the FIRST sovereign ancestor, a foreign household's nearer ground included, and that ground must be the giving household's (as
//     the sealed World names its household, in the same `hh:` keys the rows recorded). A ground that is another household's, or the
//     commons', is a PROVED NOTHING: the transfer confers no welcome, and is not a repair case. A chain that does not complete (a parent
//     the World lacks, or a loop, one back through the thing included) proves nothing and is unprovable. The engine's own standing walk is
//     not this walk and is not changed.
//
// Three answers per transfer: `proved` (a named ground, a welcome), `none` (provably not on the giving household's ground), `unprovable`
// (a named reason; it grants no welcome and goes on the list). PURE except `resolveTransfers`, which reads the store through a queryable.
//
// THE CLASSIFIER'S INPUTS (everything a caller must hand it, and where each comes from):
//   events        ownership.mjs § ownershipEvents over the whole hold record and the owner's words (acts rows: seq, actor, action, object,
//                 payload, household, written_at / at)
//   db            a queryable `{ query(sql, args) }` that can read acts-derived rows' companions: settlements, world_snapshots,
//                 world_snapshot_folds, claims (the roles the clearing job and the office both hold SELECT on)
//   houseOf       optional; the ownership fold's handle → house (default: the live registry through `db`). It decides who OWNS a thing,
//                 never a transfer's context.

import { placedTransfers } from "./ownership.mjs";
import { readVersionsAtSeal } from "./town-stance.mjs";

/** The first explicit repair case named on POS-1316. Naming it asserts nothing about its context: the classifier says what the record proves. */
export const FIRST_REPAIR_CASE = "sol-am-lichterfenster/einhornpipi-bottle-01";

/** The named reasons a transfer's context cannot be proved. */
export const UNPROVABLE = Object.freeze({
  WORD_INSTANT: "word-instant-unread",
  HOUSEHOLD: "household-not-recorded",
  NO_SETTLEMENT: "no-settlement-published-before-the-word",
  SETTLEMENT_GAP: "settlement-numbering-has-a-gap",
  NO_SNAPSHOT: "settlement-names-no-snapshot",
  NOT_RETAINED: "sealed-world-not-retained",
  THING_ABSENT: "thing-absent-from-sealed-world",
  VERSION: "version-not-the-transfers",
  NO_GROUND: "no-sovereign-ground-in-sealed-world",
  GROUND_HOUSE: "ground-household-unread",
  SET_DOWN_UNSEALED: "set-down-not-in-the-sealed-world",
  READ: "context-could-not-be-read",
});

/** The settlements that name a snapshot, with the instant each was published and the snapshot's own header. */
export const TIMELINE_SQL = `
  SELECT s.number, s.snapshot_id, s.published_at, w.digest, w.window_id, w.taken_at
    FROM settlements s LEFT JOIN world_snapshots w ON w.id = s.snapshot_id
   ORDER BY s.number`;

/** A snapshot's kept World, as its text (world-settlement.mjs § cachedFoldText: one query, restated so this file imports no reader). */
export const KEPT_WORLD_SQL = "SELECT state FROM world_snapshot_folds WHERE digest = $1";

const ms = (t) => (t instanceof Date ? t.getTime() : t == null ? NaN : Date.parse(String(t)));
const iso = (t) => (t instanceof Date ? t.toISOString() : t == null ? null : String(t));

/**
 * THE SETTLEMENT IN FORCE AT AN INSTANT, from the settlements' own publication times. PURE.
 * → `{ settlement }` (the timeline row) or `{ why, detail }`.
 */
export function inForceAt(timeline, atMs) {
  const rows = (timeline ?? []).map((r) => ({ ...r, number: Number(r.number), pub: ms(r.published_at) })).sort((a, b) => a.number - b.number);
  let hit = null;
  for (const r of rows) if (Number.isFinite(r.pub) && r.pub <= atMs) hit = r;
  if (!hit) return { why: UNPROVABLE.NO_SETTLEMENT, detail: `no settlement was published at or before ${new Date(atMs).toISOString()}` };
  const later = rows.filter((r) => r.number > hit.number);
  // the next number must exist: a number missing after it may have been published before the word, and then it, not this one, was in force
  if (later.length && later[0].number !== hit.number + 1)
    return { why: UNPROVABLE.SETTLEMENT_GAP, detail: `S${hit.number} is followed by S${later[0].number}: S${hit.number + 1} has no row, so what was in force at the word is not proved` };
  return { settlement: hit };
}

/**
 * The nearest sovereign STRICT PLACEMENT ANCESTOR of a thing in a World: the walk starts at the thing's parent, along the parent edges
 * ground-welcome.mjs § consentLines and the engine use, and stops at the first parcel or sovereign mark, whoever holds it. The thing's own
 * sovereignty is never the answer (the header, THE GROUND). PURE.
 * → `{ absent: true }` for a thing the World lacks; `{ mark, ground }` for the ground; `{ mark, ground: null, bare: true }` for a chain that
 * ends at the top with no ground (the commons, a proved nothing, not a gap); `{ mark, ground: null }` for a chain the World does not complete
 * (a parent it does not hold), and `{ mark, ground: null, cyclic: true }` for a loop (one back through the thing included): neither is proof
 * of anything.
 */
export function groundIn(world, thing) {
  const byId = new Map((world?.marks ?? []).map((m) => [m.id, m]));
  const mark = byId.get(thing);
  if (!mark) return { absent: true };
  const seen = new Set([thing]);
  let up = mark.parent ?? mark.placementParent ?? null;
  for (let hops = 0; hops < 32; hops++) {
    if (!up) return { mark, ground: null, bare: true };
    if (seen.has(up)) return { mark, ground: null, cyclic: true };
    seen.add(up);
    const m = byId.get(up);
    if (!m) return { mark, ground: null };
    if (m.kind === "parcel" || m.sovereign) return { mark, ground: m };
    up = m.parent ?? m.placementParent ?? null;
  }
  return { mark, ground: null };
}

const headOf = (t) => ({ thing: t.thing, word: t.word, drop: t.drop, dropAt: iso(t.dropAt), act: t.act, from: t.from, to: t.to, at: iso(t.at), live: t.live === true,
  giverHouse: t.giverHouse ?? null, takerHouse: t.takerHouse ?? null });
const unprovable = (t, why, detail, extra = {}) => ({ ...headOf(t), status: "unprovable", why, detail, ...extra });
const none = (t, why, detail, extra = {}) => ({ ...headOf(t), status: "none", why, detail, ...extra });

/**
 * WHAT A TRANSFER NEEDS READ: its instant, its households, and the settlement in force. PURE.
 * → `{ answer }` when the record alone settles it (unprovable or none), else `{ atMs, settlement }`.
 */
export function locate(t, timeline) {
  const atMs = ms(t.at);
  if (!Number.isFinite(atMs)) return { answer: unprovable(t, UNPROVABLE.WORD_INSTANT, "the owner's word row recorded no instant to read the sealed World at") };
  if (t.giverHouse == null || t.takerHouse == null)
    return { answer: unprovable(t, UNPROVABLE.HOUSEHOLD, `the ${t.giverHouse == null ? "word's" : "answered act's"} row recorded no household, and today's registry is not read to fill it in`) };
  const found = inForceAt(timeline, atMs);
  if (found.why) return { answer: unprovable(t, found.why, found.detail) };
  const s = found.settlement;
  if (s.digest == null) return { answer: unprovable(t, UNPROVABLE.NO_SNAPSHOT, `S${s.number} names no snapshot`, { settlement: s.number }) };
  // THE SEAL MUST CONTAIN THE SET-DOWN (H1): a World sealed before the answered set-down was written shows where the thing stood before it, which
  // proves neither its ground nor that it had none. The set-down's own recorded instant must be at or before the seal's `taken_at`; either unread is no proof.
  const dropMs = ms(t.dropAt), sealMs = ms(s.taken_at);
  if (!Number.isFinite(dropMs) || !Number.isFinite(sealMs))
    return { answer: unprovable(t, UNPROVABLE.SET_DOWN_UNSEALED, `the answered set-down's instant (${iso(t.dropAt) ?? "unread"}) or S${s.number}'s seal time (${iso(s.taken_at) ?? "unread"}) is not recorded, so S${s.number} is not shown to contain the set-down`, { settlement: s.number, digest: s.digest }) };
  if (dropMs > sealMs)
    return { answer: unprovable(t, UNPROVABLE.SET_DOWN_UNSEALED, `the answered set-down was written ${iso(t.dropAt)}, after S${s.number} was sealed (${iso(s.taken_at)}): S${s.number} shows where the thing stood before it, which proves neither its ground nor that it had none`, { settlement: s.number, digest: s.digest }) };
  return { atMs, settlement: s };
}

/**
 * THE VERDICT on one transfer, once its sealed World and the two versions are read. PURE.
 * `world` is the kept World (`{ marks }`) or null; `versionAtWord` and `versionAtSeal` are claim ids or null (unread).
 */
export function judge(t, loc, { world, versionAtWord, versionAtSeal }) {
  const s = loc.settlement;
  const at = { settlement: s.number, digest: s.digest };
  if (!world) return unprovable(t, UNPROVABLE.NOT_RETAINED, `S${s.number}'s World is not kept under its digest`, at);
  const found = groundIn(world, t.thing);
  if (found.absent) return unprovable(t, UNPROVABLE.THING_ABSENT, `${t.thing} is not in S${s.number}'s World`, at);
  if (versionAtWord == null || versionAtSeal == null || versionAtWord !== versionAtSeal)
    return unprovable(t, UNPROVABLE.VERSION, `the version that stood at the word (${versionAtWord ?? "unread"}) is not the one S${s.number} sealed (${versionAtSeal ?? "unread"})`, at);
  if (!found.ground && found.bare) return none(t, "no-ground-above-it", `${t.thing} stands under no mark in S${s.number}'s World (the commons)`, { ...at, version: versionAtWord });
  if (!found.ground)
    return unprovable(t, UNPROVABLE.NO_GROUND, `${t.thing}'s chain of parents ${found.cyclic ? "loops" : "does not reach a sovereign ground"} in S${s.number}'s World`, { ...at, version: versionAtWord });
  const holder = found.ground.declared_household ?? found.ground.household ?? null;
  if (holder == null) return unprovable(t, UNPROVABLE.GROUND_HOUSE, `${found.ground.id} names no household in S${s.number}'s World`, { ...at, version: versionAtWord });
  if (holder !== t.giverHouse)
    return none(t, "ground-is-not-the-givers", `${t.thing} stood on ${found.ground.id}, held by ${holder}, and the giving household was ${t.giverHouse}`, { ...at, ground: found.ground.id, version: versionAtWord });
  return { ...headOf(t), status: "proved", ...at, ground: found.ground.id, version: versionAtWord };
}

/** Every handle the record names, as the ownership fold sees them: actors, makers, and the holders and previous holders of a hold act. */
function handlesOf(events) {
  const out = new Set();
  for (const e of events) {
    if (e.actor != null) out.add(String(e.actor));
    out.add(String(e.thing).split("/")[0]);
    for (const h of [e.payload?.holder, e.payload?.previous_holder]) if (h != null && !String(h).includes("/")) out.add(String(h));
  }
  return out;
}

/**
 * THE OWNERSHIP FOLD'S HOUSE MAP from the live registry through `db`, every handle resolved once (a handle no house holds is its own,
 * as the clearing's `solo:<handle>`). This decides who OWNS a thing, exactly as the kept hold record's does; it never decides a context.
 */
export async function houseMapOf(db, events, { townClaimant = null, townHousehold = null } = {}) {
  const { houseKeyOfVia } = await import("./household-deriver.mjs");
  const houses = new Map();
  for (const h of handlesOf(events)) houses.set(h, h === townClaimant ? townHousehold : ((await houseKeyOfVia(db, h)) ?? `solo:${h}`));
  return (h) => houses.get(String(h)) ?? `solo:${h}`;
}

const emptyResult = () => ({ transfers: [], live: new Map(), proved: new Map(), unprovable: [], denominator: 0 });

/**
 * RESOLVE EVERY PLACED TRANSFER IN THE RECORD. → `{ transfers, live, proved, unprovable, denominator }`:
 *   transfers    every transfer's answer, in the record's order (`status` proved | none | unprovable)
 *   live         Map(thing → the answer of the thing's live transfer), any status
 *   proved       Map(thing → the live transfer that is proved): the welcomes a read may apply
 *   unprovable   the named list for explicit repair (every unprovable transfer, live or not)
 *   denominator  how many placed transfers the record holds
 * Reads nothing when the record holds no transfer. Throws when the store cannot answer (a settlement is never built from a record it
 * could not read); the caller says so.
 */
export async function resolveTransfers(db, events, { houseOf = null, townClaimant = null, townHousehold = null } = {}) {
  const house = houseOf ?? await houseMapOf(db, events, { townClaimant, townHousehold });
  const placed = placedTransfers(events, { houseOf: house });
  if (!placed.length) return emptyResult();
  const ask = async (sql, args) => ({ rows: (await db.query(sql, args)).rows });
  const { rows: timeline } = await db.query(TIMELINE_SQL);
  const answers = new Array(placed.length);
  const pending = [];
  placed.forEach((t, i) => {
    const loc = locate(t, timeline);
    if (loc.answer) answers[i] = loc.answer; else pending.push({ i, t, loc });
  });
  // each sealed World is read once, whatever number of transfers it answers for
  const worlds = new Map();
  const worldOf = async (digest) => {
    if (worlds.has(digest)) return worlds.get(digest);
    const { rows: [r] } = await db.query(KEPT_WORLD_SQL, [digest]);
    let world = null;
    if (r?.state != null) { try { world = typeof r.state === "string" ? JSON.parse(r.state) : r.state; } catch { world = null; } }
    worlds.set(digest, world);
    return world;
  };
  for (const { i, t, loc } of pending) {
    const s = loc.settlement;
    try {
      const word = await readVersionsAtSeal([t.thing], { query: ask, window: null, at: new Date(loc.atMs).toISOString() });
      const seal = await readVersionsAtSeal([t.thing], { query: ask, window: s.window_id == null ? null : Number(s.window_id), at: iso(s.taken_at) });
      if (word.unreachable || seal.unreachable)
        { answers[i] = unprovable(t, UNPROVABLE.VERSION, `the thing's versions could not be read: ${word.unreachable ?? seal.unreachable}`, { settlement: s.number, digest: s.digest }); continue; }
      answers[i] = judge(t, loc, {
        world: await worldOf(s.digest),
        versionAtWord: word.versions.get(t.thing)?.current?.id ?? null,
        versionAtSeal: seal.versions.get(t.thing)?.current?.id ?? null,
      });
    } catch (e) {
      // the store's own words ride as `cause`, for a log; the text is the office's: which transfer, and that it could not be read
      throw new Error(`a transfer's context could not be read (${t.thing}, word ${t.word})`, { cause: e });
    }
  }
  const live = new Map(), proved = new Map();
  for (const a of answers) if (a.live) { live.set(a.thing, a); if (a.status === "proved") proved.set(a.thing, a); }
  return { transfers: answers, live, proved, unprovable: answers.filter((a) => a.status === "unprovable"), denominator: answers.length };
}

/**
 * THE COUNT, AS A REPORT: what the production read is asked for. PURE over `resolveTransfers`' answer.
 * `{ denominator, proved, none, unprovable, by_reason, list, repair_cases }`; `list` is the named list for explicit repair, and
 * `repair_cases` says, for each named case, whether the record holds a transfer of it and what the classifier answered (it asserts nothing
 * beforehand: a case the record holds no placed transfer of reads `present: false`).
 */
export function reportOf(result, { cases = [FIRST_REPAIR_CASE] } = {}) {
  const by = (status) => result.transfers.filter((a) => a.status === status).length;
  const by_reason = {};
  for (const a of result.unprovable) by_reason[a.why] = (by_reason[a.why] ?? 0) + 1;
  return {
    denominator: result.denominator, proved: by("proved"), none: by("none"), unprovable: by("unprovable"), by_reason,
    list: result.unprovable.map((a) => ({ thing: a.thing, word: a.word, drop: a.drop, at: a.at, live: a.live, why: a.why, detail: a.detail, settlement: a.settlement ?? null })),
    repair_cases: cases.map((thing) => {
      const mine = result.transfers.filter((a) => a.thing === thing);
      return { thing, present: mine.length > 0, answers: mine.map((a) => ({ word: a.word, status: a.status, why: a.why ?? null, live: a.live })) };
    }),
  };
}
