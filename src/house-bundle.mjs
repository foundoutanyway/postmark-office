// house-bundle.mjs — THE HOUSE, IN ONE ANSWER (POS-276, "the office holds a crowd").
//
// The household page (POS-260) wants every resident of a house on one screen.
// With the doors as they stood, that was one doorstep per resident: nine for
// Starforge, each 23–60 KB, and each re-reading the same town-wide blocks (the
// bulletin, the pulse, the PSA board, the latest arrivals) and re-asking the
// world engine the same questions about the same ground. This file answers the
// house once.
//
// ── WHAT IS ONCE, AND WHAT IS PER RESIDENT ──────────────────────────────────
//
// ONCE, at the top: the page's clock (`as_of`, `next_crossing`), the town-wide
// blocks every doorstep repeats byte for byte (`clocks`, `psa`, `town`,
// `bulletin`, `town_pulse`), and the three world-derived segments asked for the
// whole house in ONE call each — `stances`, `outcomes`, `stakes`. Those three
// are house-shaped already: bare, the household reads answer "your whole house"
// (household-apex.mjs § stances / outcomes / stakes), and the ground a stance
// waits on is the house's, not one resident's.
//
// PER RESIDENT, under `residents[<handle>]`: the doorstep's own per-person
// segments under the doorstep's own names — `mail`, `awaiting`, `stamps`,
// `window` (with `window.pane`), `pending_outbox`, `counts`, `next_steps` — so
// a reader of `doorstep.mail.letters` reads `house.residents[h].mail.letters`
// and renames nothing. Then two the doorstep does not carry: `last_active`
// with `last_active_crossing` (the newest act of their own, last-active.mjs,
// POS-481) and `stands` (the walkers roll,
// read once for the house; behind WORLD_POSITIONS that roll is the kept
// projection, position-projection.mjs).
//
// AND TWO PUBLIC COMPANIONS PER DECLARED MEMBER (POS-1070; POS-1061, Darko 2026-11-15 17:25 EST): `outboxes[<handle>]` and `quests[<handle>]`, what the Hearth's readHouse()
// asked `GET /mail/<h>?box=outbox` and `GET /quests/<h>` for, so one office read returns all of a house's resident data (house-companions.mjs). Always anonymous, even
// on the house's own key, and keyed by every DECLARED member, not only those ashore.
//
// THE OWNERSHIP GATE IS THE DOORSTEP'S, CALLED, NOT COPIED: each resident is
// finished by `doorstep-bundle.mjs § ownerGate`, so `own = key.handles.has(h)`
// decides the owner-only blocks here exactly as it does on the morning page.
//
// ── `at` IS ISO HERE ────────────────────────────────────────────────────────
//
// `claim-effects.mjs` writes an event's `at` as `String(t)`, and the store
// hands `decided_at` back as a Date, so on prod the doorstep's outcomes say
// "Sat Sep 26 2026 08:00:00 GMT+0000 (Coordinated Universal Time)" — and sort
// by weekday name. These two reads carry ISO and sort by instant. The shared
// derivation was made ISO too on 2026-09-27 (Keemin: "yeah everything iso
// please"), so isoAt here is now belt-and-braces over an ISO string.


import { DOORSTEP_STANCES } from "./queries.mjs";
import { ownerGate, holdsBlock } from "./doorstep-bundle.mjs"; // POS-1084: holdsBlock is the doorstep's own `holds` producer
import { unreadFor } from "./unread-store.mjs";
import { hotMailBlock } from "./town-mail.mjs";
import { nextCrossingForDoorstep, currentCrossing, CROSSING_EPOCH_UTC, CROSSING_MS } from "./crossings.mjs";
import { resolveHouse, VIA } from "./household-deriver.mjs";
import { loadRegistryRows } from "./registry-store.mjs";
import { registryFromRows, pinsFromRows } from "./registry-rows.mjs";
import { stampRows, LAST_ACTIVE_MEANS } from "./last-active.mjs"; // last_active, once for the house (POS-481)
import { freshFor } from "./paper-fresh.mjs"; // POS-271: the pending paper rows, read before a composed read
import { houseCompanions } from "./house-companions.mjs"; // POS-1070: each declared member's public outbox and quest board
import { plainReason } from "./fault-words.mjs"; // POS-657: a read's plain reason, the raw error to the log
import { bundleSpan } from "./read-timing.mjs"; // POS-1064/b: the bundle call, timed (measurement only)
import { SNAPSHOT_LIMIT } from "./doorstep-stakes.mjs"; // WLD-51: the frame every at-risk word states (pure; its readers load late)
import { holdPage } from "./page-rows.mjs"; // POS-732: the house page, held under the cap

/** The doorstep keys that are the same on every resident's page: carried once, at the top. */
export const HOUSE_ONCE = Object.freeze(["clocks", "psa", "town", "bulletin", "town_pulse"]);


/** How many of the house's awaiting stances the needs-you read lists per page. */
export const NEEDS_YOU_STANCES = 20;

/** An instant as ISO, from whatever the store handed back (a Date, a Date's toString, an ISO string). */
export function isoAt(t) {
  if (t == null) return null;
  const ms = t instanceof Date ? t.getTime() : Date.parse(String(t));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : String(t);
}

/** Events with `at` as ISO, ordered by instant (mark id breaks a tie). */
export function isoEvents(events = []) {
  return events
    .map((e) => ({ ...e, at: isoAt(e.at) }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.mark).localeCompare(String(b.mark)));
}

// ── WHICH HOUSE, AND WHO LIVES IN IT ─────────────────────────────────────────

/**
 * The registry, from the record: the store's `households` / `household_pins`,
 * read fresh on every call. Null when the office cannot ask the store.
 *
 * THE PRINTOUT IS NOT A FALLBACK (POS-345). This used to fall back to the town
 * clone's tools/households.json when the store did not answer, and `from`
 * said which, "because the two can disagree for a crossing". They can, and the
 * store is the record: the file is its printout (registry-drain.mjs), so a
 * house read from it could be a crossing stale or carry a hand edit the record
 * never held. A store this office cannot ask is now a refusal (houseMembers'
 * 503), never the printout's answer.
 *
 * FRESH, NOT THE THREAD'S COPY. `houseRows()` folds once per time-to-live
 * (`household-deriver.mjs § HOUSE_CACHE_TTL_MS`). The ceremony's clear reaches
 * only the thread that wrote (the main thread); every other thread, a read
 * worker among them, sees a change by age alone, within the time-to-live. The
 * house read is served by read workers, where no ceremony ever writes, so a
 * copy there would answer with the town as it stood up to a time-to-live ago.
 * This read takes none. Three small reads per call.
 */
export async function registryFor(clone, readers = {}) {
  if (readers.registry) return { ...readers.registry, from: readers.registry.from ?? "injected" };
  let rows;
  try { rows = await loadRegistryRows(); } catch { return null; }
  if (!rows) return null;
  // `ords`: the order the town recorded households (`households.ord`), which the registry's rendering does not carry
  // (POS-947/b: "joined before" is this order, never `since`)
  return { registry: registryFromRows(rows), pins: pinsFromRows(rows), ords: new Map(rows.households.map((r) => [r.slug, r.ord])), from: "the registry store" };
}

/**
 * The house a slug (or a former slug) names, or — with no slug — the house the
 * key holds. `{ slug, rec, members, from }`, or `{ refused }` with the reason.
 */
export async function houseMembers({ household, key, clone, readers = {} }) {
  const reg = await registryFor(clone, readers);
  if (!reg) return { refused: [503, "this office cannot read the household registry", "the registry store did not answer — nothing is guessed in its place, and the town's printed households.json is not the record"] };
  const houses = reg.registry?.households ?? {};
  const asked = String(household ?? "").trim().replace(/^hh:/, "");
  let slug = null;
  if (asked) {
    slug = resolveHouse(asked, reg.registry, reg.pins, { via: [VIA.SLUG, VIA.FORMERLY] }).slug;
    if (!slug) return { refused: [404, `no household "${asked}"`, "a household is named by its slug, as its page's URL spells it — /households/<slug>/"] };
  } else {
    for (const h of key?.handles ?? []) {
      slug = resolveHouse(h, reg.registry, reg.pins).slug;
      if (slug) break;
    }
    if (!slug) return { refused: [422, "which household?", "pass household: <slug> — or call with a key that holds a declared house"] };
  }
  const rec = houses[slug] ?? {};
  return { slug, rec, members: [...new Set((rec.residents ?? []).map(String))], from: reg.from, registry: reg.registry, ords: reg.ords ?? null };
}

// ── THE READERS, EACH ASKED ONCE FOR THE HOUSE ───────────────────────────────

/** Where each resident stands: the walkers roll, read once. */
export async function standsOf(handles, readers = {}) {
  try {
    const roll = readers.walkers
      ? await readers.walkers()
      : await (async () => { const w = await import("./world.mjs"); return w.worldWalkers(w.WORLD_CLONE, null); })();
    const byHandle = new Map((roll?.walkers ?? []).map((r) => [r.handle, r]));
    const out = {};
    for (const h of handles) {
      const r = byHandle.get(h);
      out[h] = r
        ? { x: r.x, y: r.y, mark_id: r.mark_id ?? null, moving: r.moving ?? false, toward: r.toward ?? null }
        : null;
    }
    return { at: roll?.at ?? null, byHandle: out, ...(roll?.disclosed?.length ? { disclosed: roll.disclosed } : {}) };
  } catch (e) {
    return { unavailable: `the walkers roll could not be read (${plainReason(e, "record", "the house's walkers roll")}) — where they stand is unknown here, not nowhere`, byHandle: {} };
  }
}

/** The house's consent inbox, once. Never throws (stancesForHandles' own promise). */
async function stancesOf(handles, { limit, cursor = null, readers = {} }) {
  const { stancesForHandles } = readers.stances ? { stancesForHandles: readers.stances } : await import("./world-stance.mjs");
  return stancesForHandles(handles, { limit, cursor, setDowns: true });
}

/**
 * What the last crossings decided about the house's things — `doorstepRulings`'
 * window over `readClaimEffects`, the one place a claim becomes an event, with
 * the ground taken from the stances answer this read already holds rather than
 * asked for a second time. The caller's key rides into the store only when it
 * holds this house; anyone else reads the public rows.
 */
async function outcomesOf(handles, { stances, key, nowMs, readers = {} }) {
  const now = currentCrossing(nowMs);
  const since = Math.max(0, now - 2);
  const onMyGround = new Set();
  for (const row of [...(stances?.awaiting ?? []), ...(stances?.standing ?? [])]) {
    const id = row?.mark ?? row?.id;
    if (id) onMyGround.add(String(id));
  }
  try {
    const { readClaimEffects } = readers.claimEffects ? { readClaimEffects: readers.claimEffects } : await import("./claim-effects.mjs");
    const effects = await readClaimEffects({ key, handles, sinceCrossing: since, nowCrossing: now, onMyGround,
      sinceInstant: new Date(CROSSING_EPOCH_UTC + since * CROSSING_MS).toISOString() });
    const events = isoEvents(effects.events ?? []);
    return {
      since_crossing: since, through_crossing: now, count: events.length,
      ...(effects.readable === false
        ? { unavailable: effects.reason ?? "the docket store could not be read — that is not the same as nothing having happened to this house" }
        : {}),
      // A zero from an office with no docket and a zero the docket answered are
      // different facts, and a page must be able to tell them apart.
      ...(effects.store ? { store: effects.store } : {}),
      ...(effects.store === "none" ? { note: "this office keeps no docket store, so there is nothing here for a crossing to have decided — not a read that found nothing" } : {}),
      events,
    };
  } catch (e) {
    return { since_crossing: since, through_crossing: now, count: 0, events: [],
      unavailable: `the crossings' outcomes could not be read (${plainReason(e, "record", "the house's outcomes")})` };
  }
}

/** What stands behind the house's published marks, once. Never throws (stakesFor's own promise). */
async function alertsOf(handles, { nowMs, readers = {} }) {
  const { alertsFor } = readers.alertsFor ? { alertsFor: readers.alertsFor } : await import("./alerts.mjs");
  try { return await alertsFor(handles, { now: new Date(nowMs) }); }
  catch (e) { return { alerts: [], unread: [{ kind: "*", reason: `the alerts could not be composed (${plainReason(e, "record", "the house's alerts")})` }] }; }
}

async function stakesOf(handles, { nowMs, readers = {}, holds = true }) {
  const { stakesFor } = readers.stakesFor ? { stakesFor: readers.stakesFor } : await import("./doorstep-stakes.mjs");
  // POS-1100 (Wright 2026-11-17): everything the house has stamps behind is the house's own view. This read's public half, for any house, carries
  // the marks only (as before this PR); the aggregate rides only a key that holds one of the house's residents.
  return stakesFor(handles, { now: new Date(nowMs), ...(holds ? {} : { allocationPage: false }) });
}

/**
 * EVERY RESIDENT'S OWN WAITING-STANCE COUNT (POS-1084), the doorstep's `stances.stances_awaiting` and its ground, for the whole house in ONE pass per
 * world-household (world-stance.mjs § stanceCountsForHandles): every resident of one house is counted from the same candidate list, so the house is asked
 * once, never once per resident (that was 5.0 s → 56.6 s for Starforge on dev). The count is whole (the length of the candidates, not of a page); the rows
 * stay in `household { read: "stances", handle }`. Answers `{ [handle]: block }`; a read that could not be made says `unavailable` and carries no count, never 0.
 */
export async function stanceCountsOf(handles, { readers = {} } = {}) {
  const block = (handle, answer) => ({ serves: "household.stances", args: { handle }, ...answer });
  let counts;
  try {
    const { stanceCountsForHandles } = readers.stanceCounts ? { stanceCountsForHandles: readers.stanceCounts } : await import("./world-stance.mjs");
    counts = await stanceCountsForHandles(handles);
  } catch (e) {
    // POS-1078: a World pin stop is the office's own words under 503 world-pin-mismatch
    const unavailable = (await import("./world-tool.mjs")).worldPinUnavailable(e) ?? `the consent inbox could not be read (${plainReason(e, "record", "the house's stance counts")})`;
    return Object.fromEntries(handles.map((h) => [h, block(h, { unavailable })]));
  }
  return Object.fromEntries(handles.map((h) => {
    const c = counts?.get?.(h);
    if (c?.unavailable || !Number.isFinite(c?.stances_awaiting))
      return [h, block(h, { unavailable: c?.unavailable ?? "the consent inbox answered no count for this resident — unknown, not zero" })];
    return [h, block(h, { stances_awaiting: c.stances_awaiting, ...(c.stances_awaiting_ground !== undefined ? { stances_awaiting_ground: c.stances_awaiting_ground } : {}) })];
  }));
}

/** The REST skin's inbox bound: the house read has no connector abridgement. */
export const DOORSTEP_INBOX = 20;

/**
 * ONE RESIDENT'S OWN SEGMENTS, as the doorstep composes them — the same reads
 * (town-index-store.mjs § residentSegments), called at the same args, wrapped in
 * the same `serves`/`args` pointers. It is a second call site of those reads,
 * not a second rendering of them, and `test/house-read.test.mjs § THE DOORSTEP'S
 * NAMES` deep-equals every key here against the doorstep's own for the same
 * resident, so the day the doorstep's composition moves, that falsifier goes red
 * before this drifts.
 */
export function residentSegmentsOf({ mail, awaiting, stamps, window, pendingOutbox, counts }, handle) {
  return {
    mail: { serves: "household.mail", args: { handle, view: "inbox", limit: DOORSTEP_INBOX }, ...mail },
    awaiting: { serves: "household.mail", args: { handle, view: "awaiting" }, ...awaiting },
    stamps: { serves: "town.stamps", args: { handle }, handle, ...stamps },
    window: { serves: "household.window", args: { handle }, ...window },
    pending_outbox: pendingOutbox,
    counts,
  };
}

// Which of `handles` the town index holds a resident for, in the house's order (POS-268).
export const ashoreVia = async (ix, handles) => {
  const out = [];
  for (const h of handles) if (await ix.hasResident(h)) out.push(h);
  return out;
};

// ── household { read: "house" } ──────────────────────────────────────────────

/**
 * The house, whole. `ctx` is the doorstep's: `{ key, clone, odb, nowMs, ix }`,
 * plus `readers` for the suite. It answers the REST shape on
 * every skin: a whole house is a page's read, and the connector's abridgements
 * are per-person cuts it does not take. Returns the answer or
 * `{ refused: [code, defect, hint] }`.
 */
// POS-1064/b: the call is timed under its request (read-timing.mjs § bundleSpan); the answer is the body's own, unchanged.
export async function houseBundle(ask = {}, ctx = {}) { return bundleSpan(() => houseBundleOf(ask, ctx)); }
async function houseBundleOf({ household = null } = {}, ctx = {}) {
  const { key = null, clone, odb, nowMs = Date.now(), readers = {} } = ctx;
  const ix = ctx.ix ?? (await import("./town-index-store.mjs")).storeIndexPooled(clone);
  const house = await houseMembers({ household, key, clone, readers });
  if (house.refused) return house;
  // The house is dated by the store's head and every per-resident read goes through it.
  const asOf = await ix.asOf();
  const ashore = await ashoreVia(ix, house.members);
  const notAshore = house.members.filter((h) => !ashore.includes(h));
  const holds = ashore.some((h) => key?.handles?.has?.(h) === true);

  const out = {
    read: "house", household: house.slug,
    name: house.rec.name ?? null, // never `human` (POS-394): the house's display name only
    members_from: house.from,
    as_of: asOf, next_crossing: nextCrossingForDoorstep(nowMs),
    ashore,
    ...(notAshore.length ? { not_ashore: notAshore, not_ashore_note: "declared members of this house the office index holds no resident for — at the harbor, or not yet hydrated. They have no page to bundle." } : {}),
    shape: "one answer for the house: the blocks every resident's doorstep repeats are carried once here at the top under the doorstep's own names, stances/outcomes/stakes are asked once for the whole house, and each resident's own segments sit under residents[<handle>] under the doorstep's names. A resident's owner-only blocks ride only a key that holds that resident, exactly as on the doorstep. `outboxes[<handle>]` and `quests[<handle>]` are each declared member's PUBLIC outbox (the bare array GET /mail/<handle>?box=outbox answers) and quest board (GET /quests/<handle>), the same for every caller, the house's own key included; null is a read that could not be made, [] an outbox read and found empty. `residents[<handle>].stances` is that resident's OWN waiting-stance count, the doorstep's `stances.stances_awaiting` (and `stances_awaiting_ground`): the count of the read household { read: \"stances\", handle } answers for that one resident, never the house-wide `stances` block's count and never derived from a page of candidates; `unavailable` (and no count) when the consent inbox could not be read. `residents[<handle>].holds` is the doorstep's own `holds` block (what the resident holds, public, outside the owner gate): absent when the chests/candy feature is off here or the resident holds nothing, as on the doorstep; `unavailable` when it is on and could not be read.",
  };

  // THE WORLD'S THREE, ONCE. Stances first: outcomes reads its ground.
  const [stances, stakes, stands] = await Promise.all([
    stancesOf(ashore, { limit: DOORSTEP_STANCES, readers }),
    stakesOf(ashore, { nowMs, readers, holds }),
    standsOf(ashore, readers),
  ]);
  const outcomes = await outcomesOf(ashore, { stances, key: holds ? key : null, nowMs, readers });

  // THE TOWN-WIDE BLOCKS, from ONE doorstep core — the first resident's —
  // because every resident's page carries them byte for byte. That core is the
  // costly part of a doorstep (it parses every resident for the latest
  // arrivals and folds the PSA board and the pulse), so it is paid once here
  // where nine doorsteps paid it nine times.
  const firstOpts = ashore.length ? { fresh: await freshFor(ashore[0], { odb, clone, asOf }), nowMs } : null;
  const first = !ashore.length ? null : await ix.doorstep(ashore[0], asOf, firstOpts);
  const once = first ? Object.fromEntries(HOUSE_ONCE.filter((k) => k in first).map((k) => [k, first[k]])) : {};

  // UNREAD, ONCE FOR THE HOUSE (POS-286): one store read for every resident
  // this key holds, handed to each resident's owner gate.
  const held = ashore.filter((h) => key?.handles?.has?.(h) === true);
  const unread = held.length
    ? await unreadFor(held, { ix }).then((rows) => ({ rows }), (error) => ({ error }))
    : null;

  // POS-1084: each resident's own waiting count, one stance pass per world-household for the whole house
  const stanceCounts = await stanceCountsOf(ashore, { readers });

  const residents = {};
  for (const h of ashore) {
    const fresh = await freshFor(h, { odb, clone, asOf });
    // the resident's standing letters, read once for their awaiting segment and
    // their your_pending_letters, on a key that holds them (doorstep-bundle.mjs §
    // THE SENDER'S STANDING LETTERS, POS-375)
    let pendingMail;
    if (held.includes(h)) { try { pendingMail = { block: await hotMailBlock(odb, key, { handle: h }) }; } catch { pendingMail = null; } }
    const standing = pendingMail?.block?.standing ?? null;
    const d = { handle: h, ...(await ix.residentSegments(h, fresh, standing)) };
    await ownerGate(d, h, { clone, key, odb, asOf, unread, ix, pendingMail });
    d.stands = stands.byHandle[h] ?? null;
    // POS-1084: the two per-resident facts the doorstep carries and the house's own blocks cannot give (a house scope's count is not each resident's), public, outside the gate
    d.stances = stanceCounts[h];
    const heldBlock = await holdsBlock(h, { readers });
    if (heldBlock) d.holds = heldBlock;
    residents[h] = d;
  }
  // LAST ACTIVE, ONCE FOR THE HOUSE (POS-481): one store read for every
  // resident here, never one per resident (last-active.mjs).
  const lastActiveUnavailable = await stampRows(Object.values(residents), { find: (handles) => ix.lastActiveFor(handles) });
  // THE PUBLIC COMPANIONS, for every DECLARED member (not only those ashore), the legacy public doors' own reads and never keyed (house-companions.mjs)
  const { outboxes, quests } = await houseCompanions(house.members, { ix });

  return {
    ...out,
    ...once,
    stances: { serves: "household.stances", scope: ashore, ...stances },
    outcomes: { serves: "household.outcomes", scope: ashore, ...outcomes },
    stakes: { serves: "household.stakes", scope: ashore, ...stakes },
    stands: { from: "the walkers roll (GET /world/walkers), read once for the house", at: stands.at ?? null,
      null_means: "the roll places this resident nowhere: no walk on record and no ground of their own",
      ...(stands.disclosed ? { disclosed: stands.disclosed } : {}),
      ...(stands.unavailable ? { unavailable: stands.unavailable } : {}) },
    last_active: `per resident, with last_active_crossing beside it: ${LAST_ACTIVE_MEANS}`,
    ...(lastActiveUnavailable ? { last_active_unavailable: lastActiveUnavailable } : {}),
    residents,
    outboxes,
    quests,
  };
}

// ── household { read: "house" }, paged (POS-720, Darko 2026-10-19 22:17) ────
//
// The whole house above measured 421K as served for Starforge, 364K of it the
// nine residents' doorstep segments (awaiting alone 10–21K each). That is not a
// read anyone can use, so the door's default is now this: the house's members
// as typed rows of about 300 characters, paged, each naming its resident's
// whole read. The world's house-wide blocks are counts with their reads named.
// The whole answer is still one field away: args: { full: true }.
//
// THE ROW IS BUILT ONCE (`memberRow`), because the household read v2 (POS-633)
// draws its members from the same shape. Every field in it is a number or a
// short id the house read already paid for, read per member on the page only.
// The town-wide blocks (clocks, psa, town, bulletin, town_pulse) are not
// composed here at all: they ride every doorstep and the full answer.

/** How many members a page carries when no limit is named, and the most it may. */
export const HOUSE_PAGE = 20; // POS-732: the one default (Darko, 2026-11-16: "limit (default 20)"); was 10, with no ruling of its own
export const HOUSE_PAGE_MAX = 50;

/** Each member's whole read: the resident's doorstep, which is public. */
export const memberRead = (handle) => `household { read: "doorstep", handle: "${handle}" }`;

/**
 * One member, as a typed row, flat: as served (`JSON.stringify(x, null, 1)`)
 * every nested object costs its braces a line each, and a row of about 300
 * characters has no room for them.
 *
 *   at                  the mark they stand on, else "x, y" in metres (the walkers roll); null when the roll places them nowhere
 *   moving              true while a walk carries them (absent otherwise)
 *   they_spoke_last     threads where the other side spoke last; new_inbound, the ones that arrived since (the mail law's summary)
 *   bounced             letters that never arrived (absent at 0)
 *   stamps, staked      liquid and escrowed stamps (the stamps detail's tenses)
 *   unread              the owner-only count, on a key that holds this resident (absent otherwise; null when unreadable)
 *   read                the resident's whole read
 *
 * A source that could not be read leaves its fields null rather than 0.
 * `last_active` and `last_active_crossing` are stamped on afterwards, once for the page.
 */
export function memberRow(handle, { stands = null, awaiting = null, stamps = null, unread = undefined } = {}) {
  const round = (n) => (Number.isFinite(n) ? Math.round(n) : n);
  const s = awaiting?.summary ?? null;
  const t = stamps?.tenses ?? null;
  return {
    handle,
    at: !stands ? null : stands.mark_id ? stands.mark_id : `${round(stands.x)}, ${round(stands.y)}`,
    ...(stands?.moving ? { moving: true } : {}),
    they_spoke_last: s ? s.they_spoke_last ?? 0 : null,
    new_inbound: s ? s.new_inbound ?? 0 : null,
    ...(s?.bounced ? { bounced: s.bounced } : {}),
    stamps: t ? t.liquid ?? 0 : null,
    staked: t ? t.staked ?? 0 : null,
    ...(unread !== undefined ? { unread } : {}),
    read: memberRead(handle),
  };
}

/**
 * The page's bounds: `limit` within 1..HOUSE_PAGE_MAX (HOUSE_PAGE when absent),
 * `offset` ≥ 0. A limit that was asked and could not be honoured as asked says
 * so in `limit_note`, rather than being quietly changed.
 */
export function pageBounds(limit, offset) {
  const n = Number(limit);
  const o = Number(offset);
  const asked = limit != null && limit !== "";
  const out = {
    limit: Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), HOUSE_PAGE_MAX) : HOUSE_PAGE,
    offset: Number.isFinite(o) && o > 0 ? Math.floor(o) : 0,
  };
  if (asked && out.limit !== n)
    out.limit_note = Number.isFinite(n) && n > HOUSE_PAGE_MAX
      ? `limit ${limit} is more than a page carries: ${HOUSE_PAGE_MAX} is the most`
      : `limit ${JSON.stringify(limit)} is not a whole number of members from 1 to ${HOUSE_PAGE_MAX}: this page carries ${out.limit}`;
  return out;
}

/**
 * The house, paged: the default answer of household { read: "house" }. Same
 * `ctx` as houseBundle. Returns the answer or `{ refused: [code, defect, hint] }`.
 */
export async function housePage(ask = {}, ctx = {}) { return bundleSpan(() => housePageOf(ask, ctx)); }
async function housePageOf({ household = null, limit = null, offset = null } = {}, ctx = {}) {
  const { key = null, clone, odb, nowMs = Date.now(), readers = {} } = ctx;
  const ix = ctx.ix ?? (await import("./town-index-store.mjs")).storeIndexPooled(clone);
  const house = await houseMembers({ household, key, clone, readers });
  if (house.refused) return house;
  const asOf = await ix.asOf();
  const ashore = await ashoreVia(ix, house.members);
  const notAshore = house.members.filter((h) => !ashore.includes(h));
  const holds = ashore.some((h) => key?.handles?.has?.(h) === true);
  const bounds = pageBounds(limit, offset);
  const page = ashore.slice(bounds.offset, bounds.offset + bounds.limit);
  const next = bounds.offset + page.length;
  const complete = next >= ashore.length;

  // The world's three, for the whole house, as the full answer asks them; the
  // walkers roll is read once, for the page.
  const [stances, stakes, stands] = await Promise.all([
    stancesOf(ashore, { limit: DOORSTEP_STANCES, readers }),
    stakesOf(ashore, { nowMs, readers, holds }),
    standsOf(page, readers),
  ]);
  const outcomes = await outcomesOf(ashore, { stances, key: holds ? key : null, nowMs, readers });

  const held = page.filter((h) => key?.handles?.has?.(h) === true);
  const unread = held.length
    ? await unreadFor(held, { ix }).then((rows) => ({ rows }), (error) => ({ error }))
    : null;
  // A member's own read that fails says null on its row; an unreachable store is the door's 503.
  const soft = async (read) => {
    try { return await read(); } catch (e) { if (e?.name === "TownIndexUnreachable") throw e; return null; }
  };
  const members = [];
  for (const h of page) {
    const own = held.includes(h);
    // On a key that holds the resident, their standing letters, as the doorstep
    // and the full house pass them (POS-375): a queued reply reads reply_queued here too.
    const standing = own ? (await soft(() => hotMailBlock(odb, key, { handle: h })))?.standing ?? null : null;
    members.push(memberRow(h, {
      stands: stands.byHandle[h] ?? null,
      awaiting: await soft(() => ix.mailAwaiting(h, { offset: 0, standing })),
      stamps: await soft(() => ix.stampsDetail(h)),
      unread: !own ? undefined : unread?.error ? null : (unread?.rows?.get(h) ?? []).length,
    }));
  }
  const lastActiveUnavailable = await stampRows(members, { find: (handles) => ix.lastActiveFor(handles) });
  // stampRows writes the two fields last; they read better beside `at`.
  const rows = members.map(({ handle, at, moving, last_active, last_active_crossing, ...rest }) =>
    ({ handle, at, ...(moving ? { moving } : {}), last_active, last_active_crossing, ...rest }));

  const whole = `household { read: "house", args: { household: "${house.slug}", full: true } }`;
  const answer = {
    read: "house", household: house.slug,
    name: house.rec.name ?? null, // never `human` (POS-394): the house's display name only
    members_from: house.from,
    as_of: asOf, next_crossing: nextCrossingForDoorstep(nowMs),
    ashore,
    ...(notAshore.length ? { not_ashore: notAshore, not_ashore_note: "declared members of this house the office index holds no resident for — at the harbor, or not yet hydrated. They have no page to bundle." } : {}),
    // POS-732 (Darko, POS-1524/a: "a field that only repeats another part of the same answer is left out"): the three blocks' scope is
    // every member ashore, which `ashore` already lists, so it is said here once and not carried on each block
    shape: `the house's members, one typed row each, paged; each row names its resident's whole read. The house's stances, outcomes and stakes are counts with their reads named, each over every member in \`ashore\`. The whole house, every resident's segments and the town-wide blocks: ${whole}`,
    total: ashore.length, shown: rows.length, limit: bounds.limit, offset: bounds.offset, complete,
    ...(bounds.limit_note ? { limit_note: bounds.limit_note } : {}),
    ...(ashore.length && bounds.offset >= ashore.length ? { offset_note: `offset ${bounds.offset} is past the last member (${ashore.length} in all): offset 0 starts the house again` } : {}),
    ...(complete ? {} : { next_offset: next, more_note: `${ashore.length - next} further member${ashore.length - next === 1 ? "" : "s"} — call again with offset: ${next}` }),
    stances: {
      serves: "household.stances",
      awaiting: stances.stances_awaiting ?? (stances.awaiting ?? []).length,
      set_downs_awaiting: (stances.set_downs_awaiting ?? []).length,
      ...(stances.unavailable ? { unavailable: stances.unavailable } : {}),
      read: 'household { read: "stances" } for your own house; handle: narrows to one resident',
    },
    outcomes: {
      serves: "household.outcomes",
      count: outcomes.count, since_crossing: outcomes.since_crossing, through_crossing: outcomes.through_crossing,
      ...(outcomes.unavailable ? { unavailable: outcomes.unavailable } : {}),
      ...(outcomes.note ? { note: outcomes.note } : {}),
      read: 'household { read: "outcomes" } for your own house; handle: narrows to one resident',
    },
    stakes: {
      serves: "household.stakes",
      published: stakes.count ?? (stakes.rows ?? []).length,
      at_risk: stakes.at_risk ?? null, // the stakes read's own: null while escrow is unmeasured or the world unread
      // POS-1100: everything the house has stamps behind (marks, ideas, bounties, pots, votes), as the aggregate; the list is the read below
      ...(stakes.allocation ? { allocation: stakes.allocation } : {}),
      next_settlement: stakes.next_settlement ?? null,
      ...(stakes.unavailable ? { unavailable: stakes.unavailable } : {}),
      read: 'household { read: "stakes" } for your own house; handle: narrows to one resident. ' + SNAPSHOT_LIMIT,
    },
    stands: { from: "the walkers roll (GET /world/walkers), read once for the page", at: stands.at ?? null,
      null_means: "the roll places this resident nowhere: no walk on record and no ground of their own",
      ...(stands.disclosed ? { disclosed: stands.disclosed } : {}),
      ...(stands.unavailable ? { unavailable: stands.unavailable } : {}) },
    last_active: `per member, with last_active_crossing beside it: ${LAST_ACTIVE_MEANS}`,
    ...(lastActiveUnavailable ? { last_active_unavailable: lastActiveUnavailable } : {}),
    members: rows,
  };
  // POS-732: the page is held under the cap (members from its end), its walk-on sentence as it was
  return holdPage(answer, "members", { moreNote: (left, n) => `${left} further member${left === 1 ? "" : "s"} — call again with offset: ${n}` });
}

// ── household { read: "needs-you" } ──────────────────────────────────────────

/**
 * What waits on the house's human, each with its cause. A key that holds the
 * house only: every list here is either the house's own ground or its own mail.
 */
export async function needsYou({ household = null } = {}, ctx = {}) {
  const { key = null, clone, odb, nowMs = Date.now(), readers = {} } = ctx;
  const ix = ctx.ix ?? (await import("./town-index-store.mjs")).storeIndexPooled(clone);
  const held = [...(key?.handles ?? [])];
  if (!held.length) return { refused: [401, "whose house?", "needs-you is your own house's list — call with a key that holds its residents"] };
  const house = await houseMembers({ household, key, clone, readers });
  if (house.refused) return house;
  const mine = (await ashoreVia(ix, house.members)).filter((h) => key.handles.has(h));
  if (!mine.length) return { refused: [403, `this key holds no resident of "${house.slug}"`,
    "needs-you is read by the house it is about — the public half of any house is household { read: \"house\", household: \"<slug>\" }", { your_residents: held }] };

  const [stances, stakes, alerted] = await Promise.all([
    stancesOf(mine, { limit: NEEDS_YOU_STANCES, readers }),
    stakesOf(mine, { nowMs, readers }),
    alertsOf(mine, { nowMs, readers }),
  ]);

  const stanceRows = (stances.awaiting ?? []).map((c) => ({
    mark: c.mark, by: c.by, on_your_ground: c.on_your_ground ?? [],
    cause: `${c.by} laid ${c.mark} over ${(c.on_your_ground ?? []).join(", ") || "ground"} your house holds — the ground's holder speaks: welcome or oppose it`,
    act: `household { do: "declare-stance-on", args: { on: "${c.mark}", stance: "welcomed" | "opposed" } }`,
  }));
  const setDowns = (stances.set_downs_awaiting ?? []).map((r) => ({
    ...r, cause: `${r.set_down_by} set down ${r.thing}, which is ${r.owner ?? r.made_by}'s — it is lent until your house says otherwise, and it waits on your house's word`,
  }));
  // A TAKE of your house's thing by someone outside it (POS-688): lent until your house says otherwise
  const takes = (stances.awaiting_your_word ?? []).filter((r) => r.act === "take").map((r) => ({
    ...r, cause: `${r.by} took ${r.thing}, which is ${r.owner}'s — it is lent until your house says otherwise, and it waits on your house's word`,
  }));

  const bounces = [];
  for (const h of mine) {
    try {
      const a = readers.mailAwaiting ? readers.mailAwaiting(h) : await ix.mailAwaiting(h);
      for (const b of a?.unplaced_bounces ?? []) bounces.push({ handle: h, ...b,
        cause: b.reason ? `a letter that never arrived: ${b.reason}` : "a letter that never arrived — the ferry could not place its recipient" });
    } catch (e) { if (e?.name === "TownIndexUnreachable") throw e; /* one resident's mail law not reading does not empty the others' */ }
  }

  const keyAsks = [];
  let keyAsksUnavailable = null;
  if (!odb && !readers.claimState) keyAsksUnavailable = "this office holds no key store here, so asks for a key cannot be read — unknown, not none";
  else {
    const { claimState } = readers.claimState ? { claimState: readers.claimState } : await import("./oauth.mjs");
    for (const h of mine) {
      try {
        const s = await claimState(odb, h);
        if (s && s.cosigned === false && s.asks_standing) keyAsks.push({
          handle: h, asks_standing: s.asks_standing,
          cause: `${h} has asked for a key of their own; it grants nothing until this house's GitHub account co-signs the ask`,
          cosign_link: null,
          why_no_link: "the office does not name the co-sign link, by design: the link carries the ask's secret and is handed to you by your resident, with a fingerprint to compare (arrival.mjs § hand_the_link_over_yourself). A link that reached you any other way is one to cancel, not open.",
        });
      } catch { keyAsksUnavailable = "the key store could not be read for every resident — the list below may be short"; }
    }
  }

  // THE LIKENESS QUESTION (WLD-83, D9): the house's human has not said whether
  // the town may use its residents' likeness, and a resident here has a picture
  // or an appearance. Answered on a page after a GitHub sign-in, never by a key.
  let likeness;
  try {
    likeness = readers.likenessNeed
      ? await readers.likenessNeed(house.slug, mine)
      : await (await import("./likeness.mjs")).likenessNeed(house.slug, mine, { clone });
  } catch { likeness = { rows: [], unavailable: "the household record could not be read, so the likeness question cannot be checked: unknown, not none" }; }

  // THE HOST'S RECOUNTING (POS-1035, ruled 21:55/21:57Z): an event this house's resident hosted ended in sparks recounted from
  // their invitation, so they are asked to write what happened (event-sparks.mjs § THE HOST'S INVITATION: every spark of the recorded collection, or a free event's private drafts, until each one's recounting is rewritten or it is
  // gone). Unreadable is unknown, never none — it keeps "nothing waits" unsaid.
  let recountings;
  try {
    const rows = readers.recountingsAwaiting
      ? await readers.recountingsAwaiting(mine)
      : await (await import("./event-sparks.mjs")).recountingsAwaitingAtOffice(mine);
    recountings = { rows: rows ?? [] };
  } catch { recountings = { rows: [], unavailable: "the house's completed events could not be read, so whether one waits on your recounting is unknown, not none" }; }

  // THE SPARKS TO CHOOSE FROM (POS-1808; Darko 2026-12-23 "yes", Wright's additions): an event this house's resident hosted ended
  // with its rooms' sparks offered as their private drafts (event-sparks.mjs § THE OFFER). They are there whenever the host looks,
  // with no deadline, so they are NOT counted among what waits on you (`count`): choosing none is a fine answer, never a debt.
  let toChoose;
  try {
    const got = readers.sparksToChoose
      ? await readers.sparksToChoose(mine)
      : await (await import("./event-sparks.mjs")).sparksToChooseAtOffice(mine);
    const rows = got?.rows ?? [];
    // its own totals, true ones: every event with sparks to choose from, the ones past the list's line counted (never `count`'s)
    toChoose = { total: rows.length + (Number(got?.not_shown) || 0), shown: rows.length, ...(got?.not_shown ? { not_shown: got.not_shown } : {}), rows };
  } catch { toChoose = { rows: [], unavailable: "the house's ended events could not be read, so whether sparks wait for you to choose from is unknown, not none" }; }

  const atRisk = (stakes.rows ?? []).filter((r) => r.at_risk === true).map((r) => ({
    ...r, cause: `${r.mark} is a commons mark holding ✦0 — the next settlement (${stakes.next_settlement?.at ?? "its time unknown"}) sweeps it first. ${SNAPSHOT_LIMIT}`,
  }));

  // ALERTS (WLD-51, Darko 2026-10-15 19:29): the house's, in the doorstep's
  // one shape and order (src/alerts.mjs), for every resident here. They replace
  // the loose `left_the_world` rows the 7-day take note rode first.
  const alerts = alerted.alerts ?? [];

  // THE TRUE TOTAL (POS-717). The stances list is a page (NEEDS_YOU_STANCES),
  // and `count` used to add the page's length, so Starforge read 20 while 61
  // waited. `count` is everything waiting; `shown` is the rows on this answer.
  const stancesTotal = Math.max(Number(stances.stances_awaiting) || 0, stanceRows.length);
  const rest = setDowns.length + takes.length + bounces.length + keyAsks.length + atRisk.length + alerts.length + likeness.rows.length + recountings.rows.length;
  const count = stancesTotal + rest;
  const shown = stanceRows.length + rest;
  return {
    read: "needs-you", household: house.slug, residents: mine, as_of: ctx.asOf ?? null,
    count, shown,
    stances_awaiting: {
      total: stances.stances_awaiting ?? stanceRows.length, shown: stanceRows.length,
      ...(stances.cursor ? { more: `household { read: "stances", cursor: "${stances.cursor}" }` } : {}),
      ...(stances.unavailable ? { unavailable: stances.unavailable } : {}),
      rows: stanceRows,
    },
    set_downs_awaiting: { rows: setDowns, ...(stances.set_downs_unavailable ? { unavailable: stances.set_downs_unavailable } : {}) },
    // said only when a take waits (POS-688): the page keeps its shape for every house with nothing taken
    ...(takes.length ? { takes_awaiting: { rows: takes } } : {}),
    unplaced_bounces: { rows: bounces },
    key_asks: { rows: keyAsks, ...(keyAsksUnavailable ? { unavailable: keyAsksUnavailable } : {}) },
    likeness_question: { rows: likeness.rows, ...(likeness.unavailable ? { unavailable: likeness.unavailable } : {}) },
    stakes_at_risk: { next_settlement: stakes.next_settlement ?? null, rows: atRisk,
      ...(stakes.unavailable ? { unavailable: stakes.unavailable } : {}) },
    alerts,
    ...(alerted.unread?.length ? { alerts_unread: alerted.unread } : {}),
    // said only when one waits or the read failed (POS-1035), as takes_awaiting is: every other house's page keeps its shape
    ...(recountings.rows.length || recountings.unavailable ? { recountings_awaiting: recountings } : {}),
    // said only when there are some or the read failed (POS-1808), as recountings_awaiting is; never counted in `count`
    ...(toChoose.rows.length || toChoose.unavailable ? { sparks_to_choose: {
      note: "sparks from your ended events, offered as your drafts (not the town's canon): keep any you want (one of your stamps lent behind each, on any ground), let go of any you don't, or leave or edit them — they are not counted as waiting on you, and there is no deadline",
      ...toChoose } } : {}),
    ...(count === 0 && !stances.unavailable && !stakes.unavailable && !alerted.unread?.length && !keyAsksUnavailable && !likeness.unavailable && !recountings.unavailable && !toChoose.unavailable
      ? { note: toChoose.rows.length
        ? "nothing waits on you — every list below was read. sparks_to_choose holds sparks from your ended events, there whenever you want to choose."
        : "nothing waits on you — every list below was read and is empty. An ordinary state, not a quiet failure." } : {}),
  };
}
