// parcel-room.mjs — PARCELS FROM 11-01: THE FACTS THE WORLD'S FOLD ASKS FOR (POS-762).
//
// Darko, 2026-10-22 (ruled 20:35–20:42 EDT, "settled by Halloween's end"): a
// household whose declaration is dated on or before 2026-10-31 (town time; the
// cutoff is 2026-11-01 04:00Z) keeps a cap of three parcels, one per resident,
// for good. The fact is the declaration day, never the day it came ashore. A
// household declared after that holds one, and each further parcel costs
// 50 stamps × the parcels it already holds, paid to the town and never
// returned, up to the same cap of three.
//
// THE RULE IS THE WORLD'S, THE FACTS ARE OURS. The world's fold
// (postmark-world tools/marks-fold.mjs § parcels from 11-01) decides a
// household's room from two facts it cannot see itself, handed in as
// `houseFacts`, per household key:
//
//   since    the household's declaration day, as the registry wrote it at its
//            mint (households.since, a town-time date string that nothing
//            rewrites; 019 and ceremony.mjs § joinHousehold)
//   bought   how many parcels it bought: the highest <nth> of its `→ BURN · n ·
//            for: parcel:<nth>/<household>` lines on the town's ledger, less
//            one, read by the town's own classifyEntry (postmark
//            tools/stamp-mint.mjs)
//
// Every declared house gets its facts; the fold keeps three for any house
// declared by 10-31. A solo handle has no house row and gets none, so it keeps
// three as well (every solo handle predates November: since 11-01 every join
// mints a house).
//
// ONE DERIVATION, THREE READERS. The settlement's snapshot and the clearing both
// fold through world-snapshot.mjs § foldHouseholds, which calls `houseFactsAt`
// with the register rows and the town checkout they already read, so the facts
// come from the snapshot's own sources and a --verify reads the same ones. The
// leave-mark door's warning (`houseFactsNow`) reads the store's registry and
// stamp_lines, the same record, now.

import { existsSync, readFileSync } from "node:fs";
import { PEN_CALLERS } from "./pen-caller-labels.mjs"; // POS-1697: this module's pen borrows say whose they are
import { join, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { onePerResidentDefect, onePerResidentHint } from "./parcel-law.mjs"; // POS-1355: the sentences the office already has, said at the door as advice
import { importTownTool, importTownToolAtHead, isPinStop, pinStopHint } from "./town-tool.mjs"; // POS-994: the live clone's engine is the office's pinned copy

/**
 * A key → the house's canonical `hh:<slug>`, by the registry: a slug the house
 * once carried (`formerly`) and an account id the house holds (`gh:<id>`) are
 * the same house. Any other key is itself. PURE.
 */
export function houseKeyCanon(registry) {
  const byKey = new Map();
  for (const [slug, rec] of Object.entries(registry?.households ?? {})) {
    const key = `hh:${slug}`;
    byKey.set(key, key);
    for (const f of rec?.formerly ?? []) if (f) byKey.set(`hh:${f}`, key);
    for (const a of rec?.accounts ?? []) if (a?.id != null) byKey.set(`gh:${a.id}`, key);
  }
  return (k) => byKey.get(String(k)) ?? String(k);
}

/**
 * The town's parcel purchases among `canonicals` (ledger lines without their
 * signatures), classified by the town's own `classifyEntry`. A checkout too old
 * to know the kind finds none, which is the truth before the first purchase.
 * PURE. → `[{ date, handle, n, nth, household }]`
 */
export function parcelBurnsOf(canonicals, classifyEntry) {
  if (typeof classifyEntry !== "function") return [];
  const out = [];
  for (const c of canonicals ?? []) {
    if (!String(c).includes("for: parcel:")) continue; // narrows only: the town's grammar decides
    const k = classifyEntry(String(c));
    if (k?.kind === "parcel-burn") out.push({ date: k.date, handle: k.handle, n: k.n, nth: k.nth, household: k.household });
  }
  return out;
}

/**
 * `{ "hh:<slug>": { since, bought } }` for every declared house that states a
 * declaration day. PURE. `registry` is `{ households: { slug: rec } }`
 * (registry-rows.mjs § registryFromRows); `burns` is parcelBurnsOf's answer.
 *
 * `bought` IS THE HIGHEST PARCEL BOUGHT, LESS ONE, never a count of lines
 * (Wright's review): a purchase names the parcel it makes room for (2 or 3), so
 * a house that bought its 3rd has bought two, and a duplicate or stray line can
 * never raise the room past what the highest purchase says.
 */
export const PARCEL_NTHS = Object.freeze([2, 3]);
export function houseFactsOf({ registry, burns = [] }) {
  const canon = houseKeyCanon(registry);
  const bought = new Map();
  for (const b of burns) {
    if (!PARCEL_NTHS.includes(b.nth)) continue;
    const k = canon(b.household);
    bought.set(k, Math.max(bought.get(k) ?? 0, b.nth - 1));
  }
  const facts = {};
  for (const [slug, rec] of Object.entries(registry?.households ?? {})) {
    if (typeof rec?.since !== "string" || !rec.since) continue;
    const key = `hh:${slug}`;
    facts[key] = { since: rec.since.slice(0, 10), bought: bought.get(key) ?? 0 };
  }
  return facts;
}

/**
 * The town's engine NOW, for the live clone: the office's pinned copy, checked
 * against the clone (POS-994), or null when the clone has no engine at all. A
 * town change the office has not pinned throws TownPinMismatch, by name.
 */
async function townEngineNow(clone) {
  if (!existsSync(join(clone, "tools", "stamp-mint.mjs"))) return null;
  return importTownTool(clone, "stamp-mint.mjs");
}

/**
 * The town's engine at a checkout AT A SNAPSHOT'S LEDGER POSITION, or null when
 * it has none. Its own engine loads only inside the office's reviewed history
 * (POS-994, Wright 2026-11-16: town-tool.mjs § importTownToolAt); a checkout
 * past the pin runs the pinned copy, or stops by name where they differ.
 */
async function townEngineAt(townRepo) {
  if (!existsSync(join(townRepo, "tools", "stamp-mint.mjs"))) return null;
  return importTownToolAtHead(townRepo, "stamp-mint.mjs");
}

/**
 * The facts at a snapshot's sources: the register rows at the seal (the houses
 * and their days) and the town checkout at the ledger position (the purchases).
 * The same pair `householdsAt` reads, so nothing about today's store moves it.
 */
export async function houseFactsAt(registerRows, townRepo) {
  const { registerOfVersions } = await import("./world-snapshot.mjs");
  const { registry } = await registerOfVersions(registerRows);
  const engine = await townEngineAt(townRepo);
  const ledger = join(townRepo, "WHITE_PAGES", "stamp-ledger.md");
  const entries = engine && existsSync(ledger) ? engine.parseStampLedger(readFileSync(ledger, "utf8")) : [];
  return houseFactsOf({ registry, burns: parcelBurnsOf(entries.map((e) => e.canonical), engine?.classifyEntry) });
}

// the store's lines that could be parcel purchases, classified afterwards by the town's own engine
const PARCEL_BURNS_SQL = "SELECT canonical FROM stamp_lines WHERE canonical LIKE '% → BURN · % · for: parcel:%' ORDER BY seq";

/**
 * The facts now, from the store: the registry's rows and the stamp_lines rows
 * that could be purchases, classified by the town clone's engine. Null when the
 * store cannot be asked or no town engine is at hand: the door's warning is a
 * courtesy, and it says nothing it cannot read.
 */
export async function houseFactsNow({ env = process.env, townClone = null } = {}) {
  const { loadRegistryRows } = await import("./registry-store.mjs");
  const { registryFromRows } = await import("./registry-rows.mjs");
  const { actsQuery } = await import("./world2-acts.mjs");
  const rows = await loadRegistryRows(env);
  if (rows === null) return null;
  // A clone without an engine is "nothing to say"; a pin stop is not absence (POS-994).
  const engine = townClone ? await townEngineNow(townClone).catch((e) => { if (isPinStop(e)) throw e; return null; }) : null;
  if (!engine) return null;
  const lines = await actsQuery(PARCEL_BURNS_SQL, [], env);
  if (lines === null) return null;
  return houseFactsOf({ registry: registryFromRows(rows), burns: parcelBurnsOf(lines.map((r) => r.canonical), engine.classifyEntry) });
}

/**
 * THE WARNING AT THE DOOR (R11: the office accepts every legal act; the
 * settlement applies the limit). A parcel claim that takes its household past
 * its room is written, and the answer says at once, in the fold's own words,
 * that the crossing will oppose it. PURE.
 *
 * `held` is how many parcels the household already holds or has claimed, this
 * one aside. `engine` is the world's fold module; an engine without the room
 * (before the world's law lands) says nothing. → `{ held, room, note }` or null.
 *
 * ONE PER RESIDENT COMES FIRST (POS-1355; Darko, POS-1349/d, 2026-12-04: "Fix the
 * door's words"). `own` is the parcels THIS claimant already holds or has claimed,
 * this one aside. A resident who holds one is told so in the office's own sentences
 * (parcel-law.mjs: the defect, then the hint naming the held parcel and the amend
 * route), whether or not the household has room, and is never pointed at buying
 * room: room bought is for a housemate, and would not let this claim stand. The
 * claim is still written (R11); this changes the words, not what the door accepts.
 * → `{ held, holds, note }`. A housemate with no parcel of their own falls through
 * to the room note below, whose `buy_room` is a true offer for them.
 */
export function parcelRoomNoteOf({ kind, amending = false, held, fact, engine, by = null, own = [] }) {
  if (kind !== "parcel" || amending) return null;            // an amend moves a parcel, it adds none
  const mine = (Array.isArray(own) ? own : []).filter((s) => typeof s === "string" && s);
  if (mine.length) {
    // The room the housemate clause speaks of: the engine's own law over the facts, only when they were READ
    // (`fact` null is unread, never "three"; an undefined fact is a read house with no row, as the room note below treats it).
    const readable = fact !== null && Number.isInteger(held) && typeof engine?.parcelRoomOf === "function";
    const room = readable ? engine.parcelRoomOf(fact ?? undefined) : null;
    return {
      held: Number.isInteger(held) ? held : mine.length, holds: mine[0],
      note: `${onePerResidentDefect(engine)}: ${onePerResidentHint(mine[0], Number.isInteger(room) ? { held, room } : null)}. Your claim is written, and the next settlement applies that limit to it.`,
    };
  }
  if (fact === null) return null;                            // unread facts: the room note says nothing it cannot read
  if (typeof engine?.parcelRoomOf !== "function" || typeof engine?.parcelCapRefusal !== "function") return null;
  const room = engine.parcelRoomOf(fact ?? undefined);
  if (!Number.isInteger(held) || held < room) return null;   // it fits
  // Room below the cap can be bought ahead (POS-762/e): the call, quoted first.
  const cap = Number.isInteger(engine.PARCEL_CLAIM_CAP) ? engine.PARCEL_CLAIM_CAP : 3;
  return {
    held, room,
    note: `${engine.parcelCapRefusal(held, room)}. Your claim is written, and the next settlement opposes it unless the household has room by then.`,
    ...(room < cap && by ? { buy_room: { do: BUY_ROOM_ACT, args: { from: by, preview: true } } } : {}),
  };
}

/**
 * What the door counts from `rows` (`{ slug, who }`: a standing parcel's owner or an open claim's claimant, the
 * household's residents' only): the household's distinct parcels, this one aside, and the ones `by` holds themselves.
 * Identity is read from the row, never guessed from the count. PURE.
 */
export function parcelsHeldFrom(rows, by, currentId = null) {
  const slugs = new Set(), own = new Set();
  for (const r of rows ?? []) {
    if (!r?.slug || r.slug === currentId) continue;
    slugs.add(r.slug);
    if (by != null && r.who === by) own.add(r.slug);
  }
  return { held: slugs.size, own: [...own] };
}

// ── BUYING ROOM AHEAD (Darko, 2026-10-23 09:51 EDT; POS-762/e and /f) ────────
//
//   /e "Buy room ahead": "a household act burns the stamps and adds one parcel
//      of room for good; a claim then costs nothing, so a claim opposed for
//      overlap never loses stamps; the quote shows price, room and cutoff"
//   /f "Room bought": "50 x room already bought: room 1->2 costs 50, 2->3 costs
//      100, whatever is held; simpler, never cheaper by withdrawing a parcel
//      first"
//
//   /g "Room past residents" (a house buying room for a parcel no resident can
//      hold yet): "Refuse it" (10-23), then "Warn and allow" (10-27), then
//      "let's just let 757 through and then hotfix to warn and allow during the
//      week" (10-31 22:31 EDT; POS-849). The quote carries a `heads_up` and the
//      burn goes through (roomPastResidentsHeadsUp).
//
// The act is `household { do: "buy-parcel-room", args: { from } }`. It writes
// one line, the town's own, by the town's own builder and signer
// (parcel-room-exec.mjs): `<from> → BURN · <price> · for: parcel:<nth>/hh:<slug>`.
// The town's verifier holds the same terms the quote below checks first.
export const BUY_ROOM_ACT = "buy-parcel-room";

/**
 * The town's household key for `handle` at `date`, as the town's verifier
 * reads it (stamp-verify § hh): the ledger's own `registry:` lines first, then
 * the checkout's pins (householdKeys), else the handle alone.
 */
export function townKeyAt(engine, clone, entries, handle, date) {
  let key = null;
  for (const r of engine.parseLaws(entries).revisions) if (r.handle === handle && r.date <= date) key = r.key;
  return key ?? engine.householdKeys(clone).get(handle)?.key ?? `solo:${handle}`;
}

const refuse = (code, defect, hint) => ({ error: { code, defect, hint } });
const ordinal = (n) => ({ 2: "second", 3: "third" })[n] ?? `${n}th`;

/**
 * THE HEADS-UP FOR ROOM NO RESIDENT CAN HOLD YET (POS-849; Darko 2026-10-27
 * "Warn and allow", 2026-10-31 22:31 EDT "hotfix to warn and allow during the
 * week"). A parcel is one per resident, so a house with fewer residents than
 * the parcel it buys room for can hold no parcel in that room until more join.
 * The purchase is allowed and the answer says so, with what the room waits
 * for. PURE. → the sentence, or null when a resident can
 * hold the room (or the counts are not a house's).
 */
export function roomPastResidentsHeadsUp({ slug, residents, nth }) {
  if (!Number.isInteger(residents) || !Number.isInteger(nth) || residents < 1 || nth <= residents) return null;
  const past = nth - residents;
  const until = past === 1 ? `a ${ordinal(nth)} resident joins` : `${past} more residents join`;
  return `${slug} has ${residents} resident${residents === 1 ? "" : "s"}, and a parcel is one per resident, so it can hold ${residents} parcel${residents === 1 ? "" : "s"} now. `
    + `Room for a ${ordinal(nth)} parcel stands empty until ${until} (household { do: "add-resident" }). `
    + "Stamps paid for room are never returned.";
}

// ── THE TWO STAGE RULES, ONE COPY (CORE-114) ─────────────────────────────────
//
// Whether room can be bought at all is two questions, neither of them the
// purse: THE DATE (the house declared after the cutoff, and the day is the
// day room is sold from) and THE ROOM (fewer than three held). The quote
// below refuses by them, and the glance's offer (`parcelRoomOffer`) hides by
// them, so the two cannot disagree about who may buy. Affordability, the
// meep rule and the ledger's filing of the payer are the quote's alone.
export const ROOM_CAP = 3;
const roomDateRefusal = ({ slug, since, date, lastDay, firstDay, cutoff }) => {
  if (!since) return refuse(409, `${slug} has no declaration day in the registry`, `without one it keeps room for three, and there is none to buy; ${cutoff}`);
  if (since <= lastDay)
    return refuse(409, `${slug} was declared on ${since}, on or before ${lastDay} (town time)`, "it keeps room for three parcels, one per resident, for good, and has none to buy");
  if (date < firstDay) return refuse(409, `room is bought from ${firstDay} (town time)`, cutoff);
  return null;
};
const roomExhaustedRefusal = ({ slug, room }) =>
  room >= ROOM_CAP ? refuse(409, `${slug} already has room for three parcels`, "three is the cap, one per resident; there is no more room to buy") : null;

/**
 * THE OFFER'S QUESTION: may this house buy more room, by the date and the
 * room alone. PURE. `bought` is houseFactsOf's count; `engine` the town's
 * stamp-mint module. → `{ open: true, room }`, `{ open: false }` (the day, the
 * room, or a town whose ledger does not know a purchase yet: nothing can be
 * bought, so nothing is offered), or null when the town's law cannot be read
 * (no engine): the glance says so rather than offer or hide.
 */
export function parcelRoomOffer({ slug, since, bought = 0, date, engine }) {
  if (!engine) return null;
  const { PARCEL_PRICE: price1, PARCEL_SETTLED_BY_DAY: lastDay, PARCEL_ROOM_FROM: firstDay } = engine;
  if (typeof engine.parcelBurnLine !== "function" || !price1 || !lastDay || !firstDay) return { open: false };
  if (roomDateRefusal({ slug, since, date, lastDay, firstDay, cutoff: "" })) return { open: false };
  const room = 1 + bought;
  if (roomExhaustedRefusal({ slug, room })) return { open: false };
  return { open: true, room };
}

/**
 * THE OFFER, NOW: `parcelRoomOffer` for the house `slug` in `registry` (the
 * store's, as the glance already holds it). The date decides first, from the
 * registry row alone, so a house declared before the cutoff (most of them)
 * costs no ledger read; only a house the date leaves open reads the ledger's
 * parcel burns (the lines houseFactsNow reads). No town engine at all is the
 * quote's "not-yet-open": nothing to buy on, so nothing offered. → the offer's
 * answer, or null when a read it needed FAILED (said by the caller, never guessed).
 * `engine` and `burnLines` are the two reads, named so a test can hand them in.
 */
export async function parcelRoomOfferNow({ slug, registry, townClone, date, env = process.env, engine: given = null, burnLines = null }) {
  const rec = registry?.households?.[slug];
  const since = typeof rec?.since === "string" && rec.since ? rec.since.slice(0, 10) : null;
  const engine = given ?? (townClone ? await townEngineNow(townClone) : null);
  if (!engine) return { open: false }; // no town engine configured: the quote's own 503 "not-yet-open", so nothing is offered (a read that FAILS is null)
  const byDate = parcelRoomOffer({ slug, since, bought: 0, date, engine });
  if (!byDate?.open) return byDate;
  const { actsQuery } = await import("./world2-acts.mjs");
  const lines = burnLines ? await burnLines() : await actsQuery(PARCEL_BURNS_SQL, [], env);
  if (lines === null) return null;
  const burns = parcelBurnsOf(lines.map((r) => r.canonical), engine.classifyEntry);
  const bought = houseFactsOf({ registry, burns })[`hh:${slug}`]?.bought ?? 0;
  return parcelRoomOffer({ slug, since, bought, date, engine });
}

/**
 * THE QUOTE: what buying one more parcel of room would cost `handle`'s
 * household today, or the refusal, in plain words that name the price and the
 * cutoff. PURE over its inputs: `engine` is the town's stamp-mint module,
 * `registry` its tools/households.json, `entries` its parsed ledger, `townKey`
 * townKeyAt's answer. The act and its preview both ask this, so they cannot
 * disagree. → `{ quote }` or `{ error }`.
 */
export function parcelRoomQuote({ handle, date, registry, entries, engine, townKey }) {
  const { PARCEL_PRICE: price1, PARCEL_SETTLED_BY_DAY: lastDay, PARCEL_ROOM_FROM: firstDay } = engine ?? {};
  if (typeof engine?.parcelBurnLine !== "function" || !price1 || !lastDay || !firstDay)
    return refuse(409, "not-yet-open", "the town's ledger does not know a parcel purchase yet, so no room can be bought");
  const cutoff = `households declared on or before ${lastDay} (town time) keep room for three parcels, one per resident; a household declared later holds one and buys room ahead`;
  if (engine.meepChecker(engine.parseLaws(entries).laws)(handle, date))
    return refuse(403, `meep accounts cannot buy room (${handle})`, "meeps stay outside the currency: a housemate who is not a meep can buy it");
  const houses = registry?.households ?? {};
  const slug = Object.keys(houses).find((s) => (houses[s]?.residents ?? []).includes(handle)) ?? null;
  if (!slug) return refuse(409, `${handle} is in no declared household`, `parcel room belongs to a household; ${cutoff}`);
  const since = typeof houses[slug].since === "string" ? houses[slug].since.slice(0, 10) : null;
  const tooEarly = roomDateRefusal({ slug, since, date, lastDay, firstDay, cutoff });
  if (tooEarly) return tooEarly;
  const house = `hh:${slug}`;
  if (houseKeyCanon(registry)(townKey) !== house)
    return refuse(409, `the town's ledger files ${handle} under ${townKey}, not ${house}`,
      `its verifier would refuse the line, so nothing is burned: a housemate the ledger files under ${house} can buy the room`);
  const bought = houseFactsOf({ registry, burns: parcelBurnsOf(entries.map((e) => e.canonical), engine.classifyEntry) })[house]?.bought ?? 0;
  const room = 1 + bought;
  const spent = roomExhaustedRefusal({ slug, room });
  if (spent) return spent;
  // ROOM PAST THE RESIDENTS WARNS AND IS ALLOWED (POS-762/g; POS-849). Before
  // POS-849 this refused the purchase ("Refuse it", Darko 2026-10-23 11:03
  // EDT, shipped in w45 by office #757). He then ruled "Warn and allow"
  // (2026-10-27 11:00 EDT) and, with #757 let through, "hotfix to warn and
  // allow during the week" (2026-10-31 22:31 EDT). So the room is sold, the
  // answer carries a heads_up (roomPastResidentsHeadsUp), and the house's next
  // resident is what makes the room hold a parcel. The world's law is untouched:
  // its room never counted residents, and the town's verifier checks none.
  const headsUp = roomPastResidentsHeadsUp({ slug, residents: (houses[slug].residents ?? []).length, nth: room + 1 });
  const price = price1 * room;
  const liquid = engine.foldBalances(entries).get(handle) ?? 0;
  if (liquid < price)
    return refuse(409, `room for a ${ordinal(room + 1)} parcel costs ${price} stamps, and ${handle} holds ${liquid} liquid`,
      `the price is ${price1} × the room ${slug} already has (${room}), whatever it holds: room 1 to 2 costs ${price1}, 2 to 3 costs ${price1 * 2}, paid to the town and never returned`);
  return {
    quote: {
      handle, household: slug, declared: since,
      cutoff: { last_day_keeping_three: lastDay, says: cutoff },
      room: { now: room, after: room + 1 }, price,
      price_says: `${price1} stamps × the room ${slug} already has (${room}), whatever it holds; paid to the town, burned and never returned; a claim then costs nothing`,
      stamps: { liquid_now: liquid, liquid_after: liquid - price },
      line: engine.parcelBurnLine({ date, handle, n: price, nth: room + 1, household: house }),
      ...(headsUp ? { heads_up: headsUp } : {}),
    },
  };
}

// ── ONE CALL, ONE ROOM: THE RETRY GUARD (the 10-26 review's F1) ─────────────
//
// F1: "a three-resident house that retries, or double-clicks, burns 50 and then
// 100: the exec re-quotes inside the lock and sells the next room." A call sells
// only the room it saw. The door quotes at entry and hands the exec the
// household and the nth it would buy (`expect`); inside the lock, a purchase of
// that nth already on the ledger IS that purchase (by this click or the one
// before it), so the call answers its receipt and burns nothing. Without a
// nonce the ledger is the whole record. A call made after the first one
// answered sees the new room at entry, and buys the next room: a retry after a
// lost answer is that call, and only the nonce tells it apart (§ THE RETRY KEY).

/**
 * The purchase of `nth` room for `household` (a slug) already on the ledger, by
 * any spelling of the house, or null. PURE. → `{ handle, household, date,
 * room, price, line }`, the first purchase's own facts.
 */
export function parcelRoomBought({ registry, entries, engine, household, nth }) {
  if (!household || !PARCEL_NTHS.includes(nth)) return null;
  const canon = houseKeyCanon(registry);
  const house = `hh:${household}`;
  const b = parcelBurnsOf((entries ?? []).map((e) => e.canonical), engine?.classifyEntry)
    .find((x) => x.nth === nth && canon(x.household) === house);
  if (!b) return null;
  // The click that answers the receipt may be the only answer the agent reads,
  // so the heads-up the purchase carried rides it too (POS-849), counted on the
  // residents the house has now.
  const headsUp = roomPastResidentsHeadsUp({ slug: household, residents: (registry?.households?.[household]?.residents ?? []).length, nth });
  return { handle: b.handle, household, date: b.date, room: { now: nth - 1, after: nth }, price: b.n,
    ...(typeof engine?.parcelBurnLine === "function" ? { line: engine.parcelBurnLine({ date: b.date, handle: b.handle, n: b.n, nth, household: b.household }) } : {}),
    ...(headsUp ? { heads_up: headsUp } : {}) };
}

/**
 * The quote at a town checkout: its engine, its households.json and its ledger,
 * read now. With `expect` (the room the call saw at the door), a purchase of
 * that room already made answers `{ repeat }`, and a room that moved past it
 * any other way is refused: a call never buys a room it did not see.
 *
 * `expect.handle` is set when a nonce names the purchase (§ THE RETRY KEY): the
 * payer is then part of the purchase, so that room bought by another resident
 * is refused rather than answered as this nonce's receipt, and a caller paying
 * as anyone else is refused before anything is written.
 */
export async function quoteAt(clone, handle, date, { expect = null } = {}) {
  let engine;
  try { engine = await townEngineNow(clone); }
  catch (e) { if (isPinStop(e)) return refuse(503, "town-pin-mismatch", pinStopHint(e)); throw e; }
  if (!engine) return refuse(503, "not-yet-open", "the office has no town clone to read the ledger from");
  const registry = JSON.parse(readFileSync(join(clone, "tools", "households.json"), "utf8"));
  const ledger = join(clone, "WHITE_PAGES", "stamp-ledger.md");
  const entries = existsSync(ledger) ? engine.parseStampLedger(readFileSync(ledger, "utf8")) : [];
  const keyed = expect?.handle != null;
  const newNonce = keyed ? ` and buy it with a new nonce: this one names room for parcel ${expect.nth}` : "";
  if (expect) {
    const made = parcelRoomBought({ registry, entries, engine, household: expect.household, nth: expect.nth });
    if (made && (!keyed || made.handle === expect.handle)) return { repeat: made };
    if (made)
      return refuse(409, `${expect.household}'s room for parcel ${expect.nth} was bought by ${made.handle}, not by ${expect.handle}`,
        `this nonce names ${expect.handle}'s purchase of that room, which was never made, so nothing was burned for it. To buy the next room, quote it first${newNonce}`);
    if (keyed && expect.handle !== handle)
      return refuse(409, `this nonce names ${expect.handle}'s purchase of room for ${expect.household}'s parcel ${expect.nth}, not ${handle}'s`,
        `nothing was burned: retry it with from: "${expect.handle}", or buy as ${handle} with a new nonce`);
  }
  const townKey = typeof engine.householdKeys === "function" ? townKeyAt(engine, clone, entries, handle, date) : `solo:${handle}`;
  const q = parcelRoomQuote({ handle, date, registry, entries, engine, townKey });
  if (expect && q.quote && (q.quote.household !== expect.household || q.quote.room.after !== expect.nth))
    return refuse(409, `${expect.household}'s room changed while this call waited for the pen`,
      `this call would have bought room for parcel ${expect.nth}, and the next room is now parcel ${q.quote.room.after}${q.quote.household !== expect.household ? ` of ${q.quote.household}` : ""}. Nothing was burned: quote again with preview: true${newNonce}`);
  return q;
}

/** The answer to a repeat: the first purchase's receipt, and that nothing was burned again. */
function repeatReceipt(made, nonce = null) {
  const next = `household { do: "${BUY_ROOM_ACT}", args: { from, preview: true } }`;
  if (nonce != null) return {
    did: BUY_ROOM_ACT, duplicate: true, nonce, ...made,
    note: `the purchase this nonce names is on the town's ledger: ${made.handle} bought room for ${made.household}'s parcel ${made.room.after} (${made.price} stamps), and this is that purchase's receipt, read back off the ledger. NOTHING WAS BURNED A SECOND TIME. To buy the next room, quote it first and buy it with a new nonce: ${next}`,
  };
  return {
    did: BUY_ROOM_ACT, duplicate: true, ...made,
    note: `this room was already bought: ${made.handle} bought room for ${made.household}'s parcel ${made.room.after} (${made.price} stamps), and this is that purchase's receipt. NOTHING WAS BURNED A SECOND TIME. To buy the next room, quote it first: ${next}`,
  };
}

// ── THE RETRY KEY (POS-939; Wright 2026-11-13 15:2x EST, on Darko's ruling) ──
//
// "buy-parcel-room joins the office's act nonce, so a retry after a lost answer
// can't buy a second room." The world door's grammar (act-nonce.mjs): the field
// is `nonce`, judged by nonceDefect, kept spelled `<door action>:<nonce>`
// (keptNonce), scoped to the paying house, and a repeat answers the first
// purchase's receipt with `duplicate: true` and NOTHING WAS BURNED. What differs
// is where the key is kept. A purchase writes no `acts` row (it is the town's
// signed BURN line, under the town lock), so the key has its own table (096,
// parcel_room_nonces), and it is kept BEFORE the purchase rather than with it.
//
// WHAT THE KEY HOLDS: the purchase the nonce is, `{ household, nth, handle }`,
// the room the call saw and its payer. Never "bought". The door hands it to the
// exec as `expect` (§ ONE CALL, ONE ROOM, which makes it durable), and the
// exec, under the lock, reads the ledger: that payer's line for that room IS the
// receipt; no line is a purchase not yet made, which this call makes, once; a
// line by anyone else is refused. So the key and the paid effect never have to
// land together, and each step a crash can stop at is safe:
//
//   before the key is kept     nothing kept, nothing burned: the retry is a first call
//   key kept, nothing burned   the retry buys the room the key names, once
//   burned, answer lost        the retry reads the line: the first purchase's receipt
//
// A requested nonce is never dropped: a key the store cannot read or keep (096
// not applied, the store unreachable) refuses the purchase, and nothing burns.
// A key, once kept, names its room for good (no UPDATE, no DELETE), so a retry
// can never be pointed at the next room.
export const ROOM_NONCE_IDEMPOTENT = "retry this exact call with the same nonce and you will get this purchase's receipt back rather than a second purchase";

const ROOM_KEY_SQL = "SELECT household, handle, nth FROM parcel_room_nonces "
  + "WHERE household = ANY($1::text[]) AND nonce = $2 ORDER BY kept_at, household LIMIT 1";

/** The purchase a kept key names, among a house's spellings, or null. Throws when the store cannot be asked. */
export async function roomKeyKept(spellings, kept) {
  const { officeRead } = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.parcelRoom);
  return officeRead(async (c) => (await c.query(ROOM_KEY_SQL, [spellings, kept])).rows[0] ?? null, { by: "roomKeyKept" });
}

/**
 * Keep the key for a purchase not yet made, and answer the purchase the key
 * names: this one, or the one a racing twin kept first (the primary key keeps
 * one). Committed before it returns. Throws when the key cannot be kept.
 */
export async function keepRoomKey({ household, spellings = [household], kept, handle, nth }) {
  const { officeWrite } = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.parcelRoom);
  return officeWrite(async (c) => {
    await c.query("INSERT INTO parcel_room_nonces (household, nonce, handle, nth) VALUES ($1, $2, $3, $4) ON CONFLICT (household, nonce) DO NOTHING",
      [household, kept, handle, nth]);
    const { rows: [row] } = await c.query(ROOM_KEY_SQL, [spellings, kept]);
    if (!row) throw new Error("the retry key was written and could not be read back");
    return row;
  });
}

/** The house `handle` lives in at a checkout, with every spelling it has carried, or null. */
function houseAt(clone, handle) {
  const houses = JSON.parse(readFileSync(join(clone, "tools", "households.json"), "utf8"))?.households ?? {};
  const slug = Object.keys(houses).find((s) => (houses[s]?.residents ?? []).includes(handle)) ?? null;
  return slug ? { slug, spellings: [slug, ...(houses[slug]?.formerly ?? []).filter(Boolean)] } : null;
}

// ── NOT BEFORE THE LAW IS BLESSED (Truey's review of d97cfa2, F2) ───────────
//
// "world#300 merging to main does not make it law. The settlement folds with
// the engine at header.law_sha … the blessed ref." Room bought while the
// blessed engine has no parcel room buys nothing: every house keeps three. So
// the purchase, and its preview, open only when the engine at the newest
// blessing carries `parcelRoomOf`. Darko, 2026-10-31 22:56 EDT: "build the fix
// for this overnight (so land world 300 it seems like)".
//
// IT FAILS CLOSED (Truey's re-review of 62a707c, N1). The read seam's two
// fallbacks are right for reads and wrong for a money gate: `blessed()` answers
// main when the clone has no settlement tag (world-branches.mjs § blessedUncached),
// and `engineDirAt` answers the working tree when the blessing can't be
// materialised. With the law on main, either would sell room before the bless.
// So the gate asks for a settlement tag by name and materialises it directly
// (`materializeAtRef`, which throws rather than falling back), and anything
// else — no tag, no git, a failed read — refuses.

/** Does the engine at the newest blessing size a household's parcel room? → `{ live, at }`. */
export async function parcelLawBlessed(worldClone) {
  const { blessedHeld, materializeAtRef } = await import("./world-branches.mjs");
  const { isWorldPinStop: pinStop } = await import("./world-tool.mjs");
  let b;
  try { b = blessedHeld(worldClone); }   // POS-1078 (Truey's R1): the blessing's sha is its own ref's commit with replacements off
  catch (e) {
    if (pinStop(e)) return { live: false, at: "the newest blessing", stopped: e };   // the door answers 503 world-pin-mismatch
    return { live: false, at: "the newest blessing (the world clone could not be read)" };
  }
  if (b?.source !== "settlement" || !b.tag) return { live: false, at: `${b?.ref ?? "main"} (no settlement tag)` };
  try {
    const dir = materializeAtRef(worldClone, b.ref, "tools");
    // POS-1078 /a /c: the blessing's marks-fold under the World pins' at rule (src/world-tool.mjs); a copy that differs is
    // no "engine that could not be read": it answers `stopped`, and the door answers 503 world-pin-mismatch (no room sold).
    const { importWorldToolAt } = await import("./world-tool.mjs");
    const fold = await importWorldToolAt(dir, b.sha, "marks-fold.mjs", { gitRepo: worldClone });
    return { live: typeof fold.parcelRoomOf === "function", at: b.tag };
  } catch (e) {
    const { isWorldPinStop } = await import("./world-tool.mjs");
    if (isWorldPinStop(e)) return { live: false, at: b.tag, stopped: e };
    return { live: false, at: `${b.tag} (its engine could not be read)` };
  }
}

// ── THE PURCHASES IN FLIGHT (Truey's review of d97cfa2, F1) ─────────────────
//
// "A second click whose entry quote lands after A's appendSigned and before A
// answers reads A's line, sees room 2, sets expect.nth = 3, and in the lock buys
// room 3 at 100." Taking the entry quote under the lock would not close it: a
// click that waits for the lock sees the room AFTER the first purchase, and buys
// the next one. So the room a call saw excludes purchases still in flight: while
// one is, a new call expects the lowest room in flight, and inside the lock that
// room already on the ledger is answered with its receipt (§ ONE CALL, ONE ROOM).
// In flight means from the entry quote to the answer, in this process: the
// office's one writer (src/server.mjs; its read workers take only GET reads and
// the MCP's bare world reads, read-workers.mjs § workerTakes, § mcpWorkerTakes).
const roomInFlight = new Map(); // household slug -> Map(token -> nth)

/**
 * THE DOOR: `household { do: "buy-parcel-room", args: { from, preview, nonce } }`.
 * Preview quotes and writes nothing; the act runs the exec under the town lock,
 * which asks the same quote inside the lock and appends the town's line. With a
 * nonce, the key is read first and kept before the exec runs (§ THE RETRY KEY).
 * `worldClone` (a test names one) is the world whose blessing says the law is live.
 */
export async function buyParcelRoomViaOffice(clone, { from, preview, nonce } = {}, key, { channel, date = null, worldClone = null } = {}) {
  const bounce = (code, defect, hint) => ({ error: "bounce", code, defect, hint });
  if (!from) return bounce(422, "which resident pays?", `required: from, one of your residents — household { do: "${BUY_ROOM_ACT}", args: { from: "…" } }`);
  if (!key?.handles?.has(from))
    return bounce(403, `"${from}" is not one of your residents`, `this key acts for: ${[...(key?.handles ?? [])].join(", ") || "nobody"}`);
  const keyed = nonce != null;
  const { keptNonce, nonceDefect } = keyed ? await import("./act-nonce.mjs") : {};
  if (keyed) {
    const bad = nonceDefect(nonce);
    if (bad) return bounce(422, bad.defect, bad.hint);
  }
  const law = await parcelLawBlessed(worldClone ?? (await import("./world.mjs")).WORLD_CLONE);
  if (law.stopped) {   // POS-1078: the World pin stopped the gate: the office's own words, what differs in the log
    const { worldPinStopAnswer } = await import("./world-tool.mjs");
    const a = worldPinStopAnswer(law.stopped);
    return bounce(a.code, a.defect, a.hint);
  }
  if (!law.live)
    return bounce(409, "not-yet-open", `room is sold once the world's parcel law is blessed: the engine at ${law.at} does not size a household's parcel room yet, so room bought now would change nothing until it is blessed. Nothing was burned`);
  const { townDay } = await import("./votes.mjs");
  const today = date ?? townDay(); // the town day; a caller (a test) may name one
  const { toConfirm, NOTHING_MOVED } = await import("./stamps-preview.mjs");
  const { faultLogged } = await import("./fault-words.mjs");
  const call = `household { do: "${BUY_ROOM_ACT}", args: { from: "${from}" } }`;
  const unread = (e) => bounce(503, "not-yet-open", `the office could not read the town's ledger, so the room could not be quoted; ${faultLogged("the parcel room quote could not read the town", e)}`);
  // THE KEY, READ BEFORE THE ENTRY QUOTE (§ THE RETRY KEY): a nonce that already
  // names a purchase goes to the exec with that purchase, so a room since bought,
  // a purse since spent or a cap since reached cannot refuse its own receipt.
  const kept = keyed ? keptNonce(BUY_ROOM_ACT, nonce) : null;
  let house = null;
  let named = null;
  if (keyed && preview !== true) {
    try { house = houseAt(clone, from); } catch (e) { return unread(e); }
    if (house) {
      try { named = await roomKeyKept(house.spellings, kept); }
      catch (e) {
        return bounce(503, "the office could not read its retry keys",
          `so it cannot tell a retry from a second purchase, and it bought nothing: nothing was burned. Retry with the same nonce shortly. ${faultLogged("the parcel room retry key could not be read", e)}`);
      }
    }
  }
  // The quote at entry, for the preview AND the act: the act's is the room its
  // call saw, which the exec sells and no other (§ ONE CALL, ONE ROOM).
  let q = null;
  if (!named) {
    try { q = await quoteAt(clone, from, today); }
    catch (e) { return unread(e); }
    if (q.error) return bounce(q.error.code, q.error.defect, q.error.hint);
    if (preview === true)
      return { preview: true, did: BUY_ROOM_ACT, ...q.quote, to_confirm: toConfirm(call), nothing_written: NOTHING_MOVED };
  }
  // The room this call saw, less any purchase still in flight (§ THE PURCHASES
  // IN FLIGHT), registered before the next await so a later call sees it.
  // A kept key's room is the one it names.
  const slug = named ? house.slug : q.quote.household;
  const flying = roomInFlight.get(slug) ?? new Map();
  roomInFlight.set(slug, flying);
  const expect = named ? { household: slug, nth: Number(named.nth), handle: named.handle }
    : { household: slug, nth: Math.min(q.quote.room.after, ...flying.values()) };
  const token = Symbol(from);
  flying.set(token, expect.nth);
  try {
    // THE KEY IS KEPT BEFORE ANY STAMP BURNS, or nothing burns (§ THE RETRY KEY).
    if (keyed && !named) {
      let held;
      try { held = await keepRoomKey({ household: slug, spellings: house?.spellings ?? [slug], kept, handle: from, nth: expect.nth }); }
      catch (e) {
        return bounce(503, "the office could not keep this nonce",
          `a nonce it cannot keep would let a retry after a lost answer buy a second room, so it bought nothing: nothing was burned. Retry with the same nonce shortly. ${faultLogged("the parcel room retry key could not be kept", e)}`);
      }
      Object.assign(expect, { nth: Number(held.nth), handle: held.handle });
      flying.set(token, expect.nth);
    }
    const { execUnderTownLock, lockTimedOut, LOCK_BUSY } = await import("./town-lock.mjs");
    const { viaFor } = await import("./channel.mjs");
    const exec = join(dirname(fileURLToPath(import.meta.url)), "parcel-room-exec.mjs");
    let out;
    try {
      out = await execUnderTownLock(exec, JSON.stringify({ handle: from, date: today, via: viaFor(channel), expect }), { ...process.env, TOWN_CLONE: clone });
    } catch (e) {
      if (lockTimedOut(e)) return bounce(LOCK_BUSY.code, LOCK_BUSY.defect, LOCK_BUSY.hint);
      return bounce(500, "the parcel room purchase tripped", faultLogged("the parcel room purchase tripped", e));
    }
    const result = JSON.parse(out.trim().split("\n").at(-1));
    if (result.error) return bounce(result.error.code ?? 500, result.error.defect, result.error.hint);
    if (result.repeat) { const { repeat: _r, ...made } = result; return repeatReceipt(made, keyed ? nonce : null); }
    return { did: BUY_ROOM_ACT, ...result, ...(keyed ? { nonce, idempotent: ROOM_NONCE_IDEMPOTENT } : {}) };
  } finally {
    flying.delete(token);
    if (!flying.size && roomInFlight.get(slug) === flying) roomInFlight.delete(slug);
  }
}
