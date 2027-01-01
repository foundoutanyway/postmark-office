// households.mjs — the household block for identity-shaped responses.
//
// Ruling 2026-08-07 (1 human = 1 household): wherever a surface answers "who
// are you" or "stamps associated with you", HOUSEHOLD is the primary column
// over resident. This module is the office's one resolver for that block.
//
// Shape, per handle:
//   { key,                    the house's key: `hh:<slug>`, or `solo:<handle>` for a handle no house holds
//     slug,                   the house's slug, null for a handle no house holds
//     human,                  the house's human-facing name, null if the row names none
//     residents }             the handles the house lists (sorted), or [handle] alone
//
// ── IT READS THE STORE (POS-342, w42 "Everything Reads the Store") ──────────
//
// Darko's ruling, 2026-10-04: git can be written to, the store reads git, the
// store is the record, and every reader reads the store. This module used to
// answer from the TOWN CLONE: the stamp ledger's `currentHouseholds` (the
// economy's key, folded over the sealed `registry:` lines) plus the printed
// `tools/households.json`. Both are copies; the registry's one writer is the
// ceremony (src/ceremony.mjs) into `households`/`household_pins` (019), and the
// files are printed from those rows by tools/registry-drain.mjs. So a housemate
// bound in the store and not yet drained was "not of this household" at the
// hold door, which is the exact gap the inventory named (B1).
//
// The walk is the deriver's (`household-deriver.mjs § resolveHouse`, POS-160),
// over the rows `loadRegistryRows` reads, so this answers "which house NOW" the
// same way every store-side resolver does. "Which key did this handle's mail
// mint under on a date" is a different question with a date in it; it stays
// the sealed ledger's (POS-341), and nothing here answers it.
//
// ONE HOUSE, WHICHEVER SPELLING IT WEARS (the Starling House, 2026-09-30). The
// ledger can spell one house two ways at once (kinofire `hh:house-of-many-doors`,
// the three PR-joined housemates `gh:334016343`); grouped by that spelling, the
// publish note told kinofire the house's own parcel was another household's
// ground. The w41 hotfix grouped the clone's answer by the resolved house and
// carried it as `house` beside the ledger's `key`. Here there is no ledger
// spelling to carry: `key` IS the house (`hh:<slug>`) and `residents` is the
// house's own row, so every housemate answers the same block by construction,
// and `world-hold.mjs § sameHousehold`'s `house ?? key` reads the house.
//
// ── ASYNC AT THE CALLER, SYNC IN THE LADDER ─────────────────────────────────
//
// The store read is async, and several readers ask it inside a synchronous
// ladder (`world-hold.mjs § sameHousehold`, `setDownAnswer`) that falsifiers
// drive with an injected function. So the read is split in two:
// `householdLookup()` reads the rows ONCE and hands back a synchronous
// `(handle) => block` over them; `householdOf(handle)` is the one-shot form.
// A caller that asks many times per request takes the lookup at its own async
// edge and passes it down, exactly as the ladders were already handed one.
//
// ── NULL IS "COULD NOT LOOK" ────────────────────────────────────────────────
//
// `householdLookup()` answers null when the office is not pointed at the record
// (or the read failed): the block is garnish and the ladders already degrade
// on an absent resolver ("handle-only", and they say so). A read that DID look
// and found no house for a handle answers the solo block, which is a fact
// ("this handle is a household of one"), not a guess about a house.
//
// No memo across calls, on purpose: the registry is three small reads, the
// office runs several processes and a ceremony writes in only one of them, so
// a per-process fold would answer with the town from before the ceremony in
// every other process for as long as it lived.

import { loadRegistryRows, registryRowsVia } from "./registry-store.mjs";
import { registryFromRows, pinsFromRows } from "./registry-rows.mjs";
import { isResidentHandle } from "./residency.mjs"; // one definition of what a handle is
import { resolveHouse, keyOfSlug, houseRows } from "./household-deriver.mjs";

/**
 * The synchronous `(handle) => block` over one registry read. PURE.
 *
 * @param registry `{ households: { slug: rec } }`, as `registryFromRows` gives it.
 * @param pins     `{ handle: { login, id, … } }`, as `pinsFromRows` gives it.
 */
export function householdLookupOf(registry, pins = {}) {
  const houses = registry?.households ?? {};
  const memo = new Map();
  return (handle) => {
    if (handle == null || handle === "") return null;
    const h = String(handle);
    if (memo.has(h)) return memo.get(h);
    const { slug } = resolveHouse(h, registry, pins);
    const rec = slug ? houses[slug] ?? {} : null;
    // NO `human` (POS-394: a household block is printed on resident cards and
    // pages, which show the display name, never the private human name). Not
    // even a null: the key itself is gone. Nothing in the office read it.
    const block = slug
      ? { key: keyOfSlug(slug), slug, residents: [...(rec.residents ?? [])].map(String).sort() }
      : { key: `solo:${h}`, slug: null, residents: [h] };
    memo.set(h, block);
    return block;
  };
}

/**
 * THE HOUSE A NOTE'S FOLDER IS DECIDED BY (POS-1874; world-journal.mjs § makerFolderRule): handle → house key, over ONE register.
 * `householdLookupOf`'s answer (`hh:<slug>`, or `solo:<handle>` for a handle no house holds), with the town by name as
 * materialize.mjs § ownerHouseholdFor names it (`solo:the-town`; maker-title-notes.test.mjs holds the two spellings equal).
 * Every road asks it of its own register and nothing else: the seal of the register it saves (world-snapshot.mjs §
 * registerRowsNow), the printout and the snapshot's filing forecast of S's sealed register, the door and the drafts view of
 * the registry they read. So a house that changes after the seal moves no folder the seal decided. PURE.
 */
const NOTE_TOWN_HANDLE = "the-town";
export function noteHouseIn(registry, pins = {}) {
  const lookup = householdLookupOf(registry, pins);
  return (handle) => {
    const h = String(handle ?? "").trim();
    if (!h) return null;
    return h === NOTE_TOWN_HANDLE ? `solo:${NOTE_TOWN_HANDLE}` : (lookup(h)?.key ?? null);
  };
}

/** `noteHouseIn` over the registry this process reads (`householdLookup`'s rows), or null when it cannot be read: the door's and drafts' answer. */
export async function noteHouseLookup(env = process.env) {
  let rows;
  try { rows = await loadRegistryRows(env); } catch (e) { warnOnce(e); return null; }
  if (rows === null) return null;
  return noteHouseIn(registryFromRows(rows), pinsFromRows(rows));
}

// ── WHO GAVE: A GIFT SHOWS ITS HOUSEHOLD (POS-550, Darko 2026-10-09) ────────
//
// Gifts are household-scoped (POS-317), but the ledger files each one under the
// household's first resident (`pot-receipt · … · from: keith`), so a read that
// printed `from:` named one resident for the whole house's money. DISPLAY ONLY:
// the ledger line, the close and the holo mint still read the handle, and holo
// still lands on that resident (household-held stamps are POS-326).
//
// The name is the registry row's own `name`, else its slug: the one office rule
// for a household's name (fund-holder.mjs § holderOf, the fund page's "for"
// row). A handle no house holds has no house name (`household: null`), and a
// payer that is not a resident handle (`outside:stripe`) is an outside gift.
export const OUTSIDE_GIFT = "an outside gift";

/**
 * The synchronous `(payer) => giver` over one registry read (registryRowsVia's or
 * loadRegistryRows' rows). PURE. A giver is `{ household, household_key, handle }`,
 * or `{ outside: true, says }` for a payer no resident is.
 */
export function giversOf(rows) {
  const registry = registryFromRows(rows);
  const lookup = householdLookupOf(registry, pinsFromRows(rows));
  return (payer) => {
    const p = String(payer ?? "");
    if (!isResidentHandle(p)) return { outside: true, says: OUTSIDE_GIFT };
    const hh = lookup(p);
    const rec = hh.slug ? registry.households?.[hh.slug] : null;
    return { household: hh.slug ? rec?.name ?? hh.slug : null, household_key: hh.key, handle: p };
  };
}

/** One registry read -> giversOf's `(payer) => giver`, or null when the store could not be asked. */
export async function giverLookup(env = process.env) {
  let rows;
  try { rows = await loadRegistryRows(env); } catch (e) { warnOnce(e); return null; }
  return rows === null ? null : giversOf(rows);
}

// ── WHOSE PLACE IT IS, BY ITS PUBLIC NAME (POS-1839) ────────────────────────
//
// Erin Donovan, 23 December 2026: "Say whose hall it is, for example "The Hall, Castle Solange"." A place mark's household is the
// town's one rule for it (household-activity.mjs § houseKeyOf): its own `declared_household` (the fold's key, `hh:<slug>`) where the
// registry holds that house, else its author's (`by`) house in the registry. Its name is the registry row's own `name`, else its
// slug (the one office rule for a household's name, § giversOf). Never a parsed id prefix, a speaker, or a private human name; a
// house the registry does not hold has no name here, and is never guessed.

/** The synchronous `(mark) => household name | null` over one registry read. PURE. */
export function placeHouseholdNameOf(registry, pins = {}) {
  const houses = registry?.households ?? {};
  const lookup = householdLookupOf(registry, pins);
  const nameOf = (slug) => (slug && Object.hasOwn(houses, slug) ? String(houses[slug]?.name ?? slug) : null);
  return (mark) => {
    if (!mark) return null;
    const declared = mark.declared_household == null ? null : String(mark.declared_household);
    const declaredSlug = declared && declared.startsWith("hh:") ? declared.slice(3) : null;
    if (declaredSlug && keyOfSlug(declaredSlug) === declared && Object.hasOwn(houses, declaredSlug)) return nameOf(declaredSlug);
    const owner = mark.by ?? mark.household ?? null;
    return owner == null || owner === "" ? null : nameOf(lookup(String(owner))?.slug ?? null);
  };
}

/** The registry the office already holds (household-deriver.mjs § houseRows, read once per time-to-live) → `placeHouseholdNameOf`, or null when it cannot be read. */
export async function placeHouseholdNames(env = process.env) {
  let rows;
  try { rows = await houseRows(env); } catch (e) { warnOnce(e); return null; }
  return rows ? placeHouseholdNameOf(rows.registry, rows.pins) : null;
}

/** One registry read -> the synchronous lookup, or null when the store could not be asked. */
export async function householdLookup(env = process.env) {
  let rows;
  try { rows = await loadRegistryRows(env); } catch (e) { warnOnce(e); return null; }
  if (rows === null) return null;
  return householdLookupOf(registryFromRows(rows), pinsFromRows(rows));
}

/**
 * POS-1094: a key's handles in their household's own order, first joined first (the registry row's `residents`
 * array, as the register keeps it; it names no primary handle). A handle the house does not list goes after
 * those it does, in the order it came; null when the registry could not be read, so the caller keeps its own order.
 */
export async function residentOrder(handles = [], env = process.env) {
  let rows;
  try { rows = await loadRegistryRows(env); } catch (e) { warnOnce(e); return null; }
  if (rows === null) return null;
  return residentOrderOf(registryFromRows(rows), pinsFromRows(rows), handles);
}

/** PURE: the order `residentOrder` gives, over one registry read. */
export function residentOrderOf(registry, pins, handles = []) {
  const list = [...(handles ?? [])].map(String);
  const slug = list.map((h) => resolveHouse(h, registry, pins).slug).find(Boolean);
  const order = slug ? (registry?.households?.[slug]?.residents ?? []).map(String) : [];
  const at = (h) => { const i = order.indexOf(h); return i < 0 ? Infinity : i; };
  return list.map((h, i) => ({ h, i })).sort((x, y) => at(x.h) - at(y.h) || x.i - y.i).map(({ h }) => h);
}

/**
 * The block for one handle, from the store the caller is ALREADY HOLDING (a client inside a transaction): the same registry, pins and lookup as `householdOf`, read on
 * that client (registry-store.mjs § registryRowsVia) instead of on the module's acts pool. A reader inside the pen's transaction must use this and not `householdOf`:
 * waiting on a second pool while its own connection sits idle in a transaction is how the server's idle-transaction timeout ended one (POS-963).
 */
export async function householdOfVia(q, handle) {
  const rows = await registryRowsVia(q);
  return householdLookupOf(registryFromRows(rows), pinsFromRows(rows))(handle);
}

/** The block for one handle, from the store; null when the store could not be asked. */
export async function householdOf(handle, env = process.env) {
  const lookup = await householdLookup(env);
  return lookup ? lookup(handle) : null;
}

/**
 * The resident card's `household`, added at the door (the card's composer is
 * synchronous and shared with the store's twin). Garnish-shaped: a store that
 * cannot be asked leaves the card as it was, and never 500s a read.
 */
export async function withHouseholdBlock(card, handle, env = process.env) {
  if (!card) return card;
  try {
    const rows = await loadRegistryRows(env);
    if (rows === null) return card;
    const registry = registryFromRows(rows);
    const hh = householdLookupOf(registry, pinsFromRows(rows))(handle);
    if (!hh) return card;
    // THE LIKENESS ANSWER (WLD-83), on the card only: "given" or "not given",
    // the house's human's yes or its absence (likeness.mjs § likenessOfHouse).
    // A maker reads it here before using the resident's picture in made media.
    const { likenessOfHouse } = await import("./likeness.mjs");
    card.household = hh.slug ? { ...hh, likeness: likenessOfHouse(registry.households?.[hh.slug]) } : hh;
  } catch { /* garnish only */ }
  return card;
}

/** `{ handle: block }` for every handle, or null when no block could be read (the `/me` and `whoami` garnish). */
export async function householdsFor(handles = [], env = process.env) {
  const list = [...(handles ?? [])];
  if (!list.length) return null;
  const lookup = await householdLookup(env);
  if (!lookup) return null;
  return Object.fromEntries(list.map((h) => [h, lookup(h)]));
}

/**
 * The household's HUMAN, as the town's record names them.
 *
 * ONE DERIVATION, TWO CALLERS. `worldSayHuman` has owned this label since
 * 2026-08-08 — `human-of-<household slug>`, the town's declared slug when the
 * registry has one and the first handle otherwise, "NEVER the GitHub login
 * (the office does not name people)". The apex now needs the SAME name, because
 * an embodied act has to be handed the hand it is recorded under, and a second
 * derivation there would be a second answer to a settled question — the drift
 * the quote law exists to kill. So the derivation moved here, where household
 * identity already lives, and both doors read it.
 *
 * The prefix is reserved town-wide on purpose: `residency.mjs` and
 * `declare.mjs` each refuse a resident handle wearing it, precisely so this
 * label can never collide with somebody's own voice.
 *
 * Null when there is no handle to name a household after — never a guessed
 * default, for the same reason `humanTokenUrl` returns null rather than
 * somebody else's face.
 *
 * `lookup` is the caller's own `householdLookup()` when it already holds one;
 * otherwise this reads the store once.
 */
export async function humanHandFor(handles = [], lookup = undefined) {
  const list = [...handles].filter(Boolean).map(String);
  if (!list.length) return null;
  const of = lookup === undefined ? await householdLookup() : lookup;
  let slug = null;
  for (const h of list) {
    try { const hh = of?.(h); if (hh?.slug) { slug = hh.slug; break; } } catch { /* garnish only */ }
  }
  return `human-of-${slug ?? list[0]}`;
}

/**
 * `humanHandFor` read backwards: the slug or handle a `human-of-<x>` hand was
 * named after, or null for any other actor. The prefix is reserved town-wide
 * (see above), so a hand wearing it can only have been minted there, and
 * `<x>` is handed to the deriver like any other spelling, never trusted as a
 * house on its own (POS-457: the store files a human's act under the house).
 */
export const humanHandHouse = (actor) => {
  const s = String(actor ?? "");
  return s.startsWith("human-of-") ? s.slice("human-of-".length) || null : null;
};

/**
 * The household a resident's OWN key would carry, from the store's pins.
 *
 * POS-233: a placer places a resident's first parcel as the resident's own act,
 * so the act must land under the household the resident's key names — and a
 * signed-in key names it by the GitHub login (`oauth.mjs § householdFor`, whose
 * pins are authoritative: "Pinned immutable IDs win"). This reads the same pin
 * that function matches, in the other direction, from the same record
 * (`household_pins`, POS-343).
 *
 * Null for a handle with no pin, AND when the store could not be asked: the
 * office then cannot say which household the act belongs under, and the caller
 * refuses rather than guessing.
 */
export async function pinnedLoginOf(handle, env = process.env) {
  try {
    const rows = await loadRegistryRows(env);
    if (rows === null) return null;
    const login = pinsFromRows(rows)?.[handle]?.login;
    return login ? String(login) : null;
  } catch { return null; }
}

let warned = false;
function warnOnce(e) {
  if (!warned) { warned = true; console.warn("households: the store's registry could not be read:", e?.message); }
}
