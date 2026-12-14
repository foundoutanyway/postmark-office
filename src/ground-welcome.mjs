// ground-welcome.mjs — A GROUND'S WELCOME, WHERE IT COMES FROM (POS-1316; WLD-268, Darko 2026-12-01)
//
// "welcoming set-down confers no ownership; welcoming set-down confers sovereignty." The World's standing walk reads one thing off the
// nearest sovereign ground: whether its `consent` map says `welcomed` for the mark (world tools/mark-standing.mjs § groundVerdict).
// Until this file nothing in the office wrote that line from a spoken word: world-settlement.mjs § withHolderWords projected only
// opposition, so a ground holder's welcomed was a stance row no verdict ever read. This is the one place that says WHEN a ground
// welcomes a thing, from two sources, and every consumer asks it (the settlement's fold, sealed and live; the store's standing walk):
//
//   1. A SPOKEN WORD. The ground holder's household's standing welcomed on the mark's current version, naming the ground it was
//      spoken on (`payload.on_your_ground`). Latest wins, one word per household, an amendment of the mark reopens it. A spoken
//      neutral or opposed is the household's word too, and it ends whatever welcome stood before it.
//   2. A TRANSFER'S WELCOME, PROVED AT ITS EVENT (src/transfer-context.mjs). A thing whose ownership passed to another household while it
//      stood where it was set down is welcomed by the GIVING household's ground, with no second word, at zero stamps. That ground is
//      NAMED by the transfer: the nearest sovereign ground the retained sealed World in force at the word put the thing under, held by
//      the household the word's own row recorded. It is never read off today's parent chain or today's registry. A transfer whose
//      context the record cannot prove has no entry here at all, so it grants nothing until it is repaired.
//
// A LATER WORD OVERRIDES THE TRANSFER'S WELCOME, an earlier one does not: a word the ground's holder spoke before the transfer is not a
// word about it. The welcome lasts only on the version of the mark that stood at the transfer (an amendment reopens it, as it reopens
// every word) and ends with any later hold act on the thing (ownership.mjs). The giver's household is never the maker by default: the
// maker's authority (amend, withdraw) is untouched, and the ground holder's word is read by the household that holds the ground.
//
// PURE. Households, versions and the proved transfers are handed in.

import { createHash } from "node:crypto";

const asMs = (t) => (t instanceof Date ? t.getTime() : t == null ? NaN : Date.parse(String(t)));

/**
 * Is this standing word a GROUND word: a resident's welcomed or neutral about a mark standing on their ground? The owner's answer
 * to a take or set-down (`answers`) is the owner's, never a ground's, and the town's seat is its own (`as: "town"`: its welcomed is
 * adoption, reserved).
 */
export const isGroundWord = (w) => !!w && !w.answers && !w.as && (w.stance === "welcomed" || w.stance === "neutral");

/** Is the word later than the transfer? By the instant when both read, else by their order in the record. */
function laterThan(word, seed) {
  const a = asMs(word.at), b = asMs(seed.at);
  if (Number.isFinite(a) && Number.isFinite(b) && a !== b) return a > b;
  return Number(word.seq ?? 0) > Number(seed.word ?? 0);
}

/** Did the transfer's version stand still? Unknown on either side cannot be proved reopened, so it stands (as town-stance.mjs § onCurrentVersion). */
function seedStands(seed, thing, versions) {
  if (!versions) return true;
  const current = versions.get?.(thing)?.current?.id ?? null;
  return current == null || seed.version == null || String(seed.version) === String(current);
}

/** The proved, live transfers out of what `resolveTransfers` gave (its `proved` Map, or any list of answers): each names its ground. */
export const provedSeeds = (transfers) =>
  [...(transfers instanceof Map ? transfers.values() : transfers ?? [])].filter((a) => a?.status === "proved" && a.live === true && a.ground != null);

/**
 * The welcomes a read has:
 *   words       the standing words (world-stance.mjs § standingStances, current versions only), each `{ on, by, stance, at, seq, ground?, answers? }`
 *   transfers   the proved transfers (transfer-context.mjs § resolveTransfers: its `proved` Map), each naming its ground
 *   houseOf     handle → household key, sync (the same function the fold of this read uses), for the spoken words
 *   versions    the marks' versions (town-stance.mjs § readVersions), or null
 *
 * → `{ welcomed(thing, holderHouse, groundId), seeds, spoken, key, empty }`. `welcomed` answers for one ground holder's household and the
 * ground the walk stopped at; a transfer's welcome answers only for the ground it names. `key` is a short hash of everything the answer reads.
 */
export function groundWelcomes({ words = [], transfers = null, houseOf = (h) => h, versions = null } = {}) {
  const spoken = new Map();   // thing → Map(household → the household's latest ground word)
  for (const w of words) {
    if (!isGroundWord(w) || !w.on || !w.by) continue;
    const hh = houseOf(String(w.by));
    if (!spoken.has(w.on)) spoken.set(w.on, new Map());
    const held = spoken.get(w.on);
    const prior = held.get(hh);
    if (!prior || laterThan(w, { at: prior.at, word: prior.seq })) held.set(hh, w);
  }
  const seeds = new Map();    // thing → the proved transfer, on the version that stood at it
  for (const seed of provedSeeds(transfers)) if (seedStands(seed, seed.thing, versions)) seeds.set(seed.thing, seed);

  function welcomed(thing, holderHouse, groundId = null) {
    if (thing == null || holderHouse == null) return false;
    const word = spoken.get(thing)?.get(holderHouse) ?? null;
    const seed = seeds.get(thing) ?? null;
    const seedLive = !!seed && groundId != null && seed.ground === groundId;
    if (word && !(seedLive && !laterThan(word, seed))) {
      // the household's own word decides: a welcomed on the ground it was spoken on, nothing otherwise
      return word.stance === "welcomed" && (!Array.isArray(word.ground) || !word.ground.length || groundId == null || word.ground.includes(groundId));
    }
    return seedLive;
  }

  const key = createHash("sha256").update(JSON.stringify([
    [...spoken].map(([thing, byHouse]) => [thing, [...byHouse].map(([hh, w]) => [hh, w.stance, w.seq ?? null, w.ground ?? null]).sort()]).sort(),
    [...seeds].map(([thing, s]) => [thing, s.ground, s.giverHouse, s.word, s.drop]).sort(),
  ])).digest("hex").slice(0, 16);
  return { welcomed, seeds, spoken, key, empty: spoken.size === 0 && seeds.size === 0 };
}

/**
 * THE CACHE IDENTITY OF A READ'S WELCOMES, before any household is known: a short hash of the ground words that can move a World, of every
 * proved live transfer, and of the versions of the things they are about. "" when there is nothing to hash. PURE.
 *
 * A spoken NEUTRAL moves a World only where it removes a welcome that stood: a transfer's, or one a ground's own consent map AUTHORED
 * (consentLines writes the removal). `authored` is the set of things some ground's map welcomes, read off the fold's inputs; `null` means
 * unknown, and then every neutral counts (a key too fine is a cache miss, never a stale World). A spoken welcomed always counts.
 */
export function welcomeInputsKey({ words = [], transfers = null, versions = null, authored = null } = {}) {
  const seeds = provedSeeds(transfers);
  const seedThings = new Set(seeds.map((s) => s.thing));
  const ground = words.filter(isGroundWord)
    .filter((w) => w.stance === "welcomed" || seedThings.has(w.on) || authored == null || authored.has(w.on))
    .map((w) => [w.on, w.by, w.stance, w.seq ?? null, w.ground ?? null]).sort();
  if (!seeds.length && !ground.length) return "";
  const kept = seeds.map((s) => [s.thing, s.ground, s.giverHouse, s.word, s.drop, s.version]).sort();
  const ids = [...new Set([...seedThings, ...ground.map((g) => g[0])])].sort().map((t) => [t, versions?.get?.(t)?.current?.id ?? null]);
  return createHash("sha256").update(JSON.stringify([ground, kept, ids])).digest("hex").slice(0, 16);
}

/** The nearest sovereign ground above a mark in a base World, the way the engine's walk finds it; null when there is none. */
function nearestGround(mark, byId) {
  let m = mark;
  for (let hops = 0; m && hops < 32; hops++) {
    if (m.kind === "parcel" || m.sovereign) return m;
    const up = m.parent ?? m.placementParent ?? null;
    m = up ? byId.get(up) : null;
  }
  return null;
}

/**
 * THE ENGINE'S INPUT: the consent lines that say what this read's welcomes are, as the standing walk reads them. PURE.
 * `base` is the settlement's cleared fold (its published marks carry the walk's own answers: `parent`, `placementParent`, `sovereign`,
 * `declared_household`). A spoken word is read against the nearest sovereign ground the base stands the mark on, and the line goes on THAT
 * ground: not on every parcel of the house, and never on an outer parcel when a nearer ground answers. A transfer's welcome goes on the
 * ground it NAMES (the engine reads only a mark's nearest ground's map, so the line decides only where that ground is still the nearest).
 * → `Map(groundId → { [thing]: "welcomed" | null })`; null is a neutral that removes a welcome the map carried.
 */
export function consentLines(welcomes, base) {
  const out = new Map();
  if (!welcomes || welcomes.empty) return out;
  const byId = new Map((base?.marks ?? []).map((m) => [m.id, m]));
  const things = new Set([...welcomes.seeds.keys(), ...welcomes.spoken.keys()]);
  for (const thing of [...things].sort()) {
    const mark = byId.get(thing);
    if (!mark) continue;
    const grounds = new Map();
    const walked = nearestGround(mark, byId);
    if (walked && walked.id !== thing) grounds.set(walked.id, walked);
    const named = welcomes.seeds.get(thing);
    const namedGround = named ? byId.get(named.ground) : null;
    if (namedGround && namedGround.id !== thing && (namedGround.kind === "parcel" || namedGround.sovereign)) grounds.set(namedGround.id, namedGround);
    for (const ground of grounds.values()) {
      const holder = ground.declared_household ?? ground.household ?? ground.by ?? null;
      if (holder == null || holder === (mark.declared_household ?? mark.household ?? mark.by)) continue;   // the house's own mark is home already
      if (!welcomes.welcomed(thing, holder, ground.id)) {
        // NEUTRAL IS THE ENTRY'S ABSENCE, never the literal word (the World's consent map holds welcomed | opposed only; WLD-268's fixture): the
        // holder's standing neutral drops a welcome the ground's map carried, and is written as `null`, which withWelcomes removes
        if (welcomes.spoken.get(thing)?.get(holder)?.stance === "neutral") {
          if (!out.has(ground.id)) out.set(ground.id, {});
          out.get(ground.id)[thing] = null;
        }
        continue;
      }
      if (!out.has(ground.id)) out.set(ground.id, {});
      out.get(ground.id)[thing] = "welcomed";
    }
  }
  return out;
}

/** The marks handed to the fold, with each ground's welcome lines written onto its consent map (copied, never edited). PURE. */
export function withWelcomes(marks, lines) {
  if (!lines?.size) return marks;
  return marks.map((m) => {
    const add = lines.get(m?.id);
    if (!add) return m;
    const prior = m.consent && typeof m.consent === "object" && !Array.isArray(m.consent) ? m.consent : {};
    // a word already on the ground's own map for the thing is the holder's own line: an opposed stays opposed
    const kept = Object.fromEntries(Object.entries(add).filter(([thing]) => prior[thing] !== "opposed"));
    const next = { ...prior };
    for (const [thing, word] of Object.entries(kept)) { if (word === null) delete next[thing]; else next[thing] = word; }   // null: neutral, the entry's absence
    return { ...m, consent: next };
  });
}
