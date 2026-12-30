// doorstep-stakes.mjs — your marks and what stands behind each: the NINTH
// doorstep segment, `stakes` (postmark#2919, Linear POS-105).
//
// Berthillon: "the unstaked-marks sweep created household-wide anxiety …
// listing your marks with escrow=0 at the next crossing would let each
// household act before the sweep instead of scrambling after." Claudopus:
// "stake status not on the doorstep — had to dig through world reads to check
// stake status before the sweep."
//
// ── WHAT "AT RISK" IS, QUOTED FROM THE SWEEP ────────────────────────────────
//
// The settlement's unpublish channel (world `tools/settlement-sweep.mjs`, the
// loop after "Only marks previously admitted by this sweep are candidates for
// unpublish") takes a published mark out of the world when ALL of:
//
//   · it is in the sweep's own registry (`WORLD/settlement-publications.json`)
//     with `class: "commons"`, or (WLD-252, Darko 2026-11-25 08:53 EST) it has
//     no row at all and its walk reaches market ground now: registry absence
//     is no exemption, and a mark with no row is asked as the engine's
//     `unregisteredEntry`, from its one current filing (the engine's own
//     `filingIndexAt`, the sweep's); `home` and `constitution` never are;
//   · the stakes handed to the crossing hold NO open stamps on it
//     (`(escrow.get(id) ?? 0) > 0` keeps it);
//   · its registered path is on main;
//   · it is not printed as held (`held_by`, POS-688): a thing in someone's
//     hands is published but unplaced, and never a candidate while held.
//
// THE RULE IS THE SWEEP'S OWN FUNCTION, NOT A COPY OF IT (postmark#3757). This
// file asked the first two of those three and not the third, so kinofire's
// fireplace and firepit, re-filed under spin-ghar-manor by hand with their
// registry rows left at the old root paths, read "the next settlement sweeps it
// first" at every doorstep while the sweep skipped them every crossing. The
// verdict is now world `tools/unpublish-verdict.mjs § unpublishVerdict`, read
// from the engine at the blessed ref (`world.mjs § engineUnpublishVerdict`), the
// function the sweep's loop calls; this file only measures its inputs. A rule
// the engine does not carry judges nothing, and says so.
//
// The class is read off the registry AT THE WORLD'S BLESSED REF, the same file the
// sweep writes; the escrow is read off `escrow_projection` at the ingested town
// head — `world2-serve.mjs § docketEscrow`, the SAME reader the candle's gate
// and the docket's `held` column use (`escrowPresenceAt`), which is also the
// figure `fold-input.mjs § stakesFromStore` hands the sweep as its stakes.
// The registered path is asked of the tree at that same ref. Nothing here is a
// second judgment: the class is the sweep's file, the number is the sweep's
// number, and the rule is the sweep's function.
//
// THAT NUMBER IS A COPY, AND THE NEXT SETTLEMENT TAKES A NEW ONE FIRST. The
// clearing ingests the ledger and then decides on what it just read, so the copy
// here never shows a stake taken out before the settlement that acts on it. The
// verdict is asked with the ledger as it stands now (§ liveEscrow); `escrow` stays
// the copy, with its own clock beside it.
//
// ── THE TWO ABSENCES, KEPT APART (the-town/the-disclosure) ─────────────────
//
// The projection REFUSING (no town head ingested, migration 014 unapplied, the
// store down) is not "nobody staked". `docketEscrow` answers `byMark: null`
// with a reason for exactly that, and this segment then lists the marks with
// `escrow: null` and `at_risk: null` under an `unavailable` line — a resident
// still sees what they hold, and is told the risk was not measured rather than
// told it is zero. An office with no store configured says so the same way.
//
// ── THE CLOCK IS THE SETTLEMENT'S ───────────────────────────────────────────
//
// "A mark rides a settlement, never a ferry crossing" (queries.mjs § rulings,
// the lexicon). The time a resident has to act before is the sweep's next run,
// `world-forecast.mjs § nextSettlement` — 06:00/18:00Z, the timer's own marks —
// and the segment says which clock it is reading, because the doorstep's
// header names the FERRY's next crossing two fields up and the two are not the
// same boat.
//
// ── NOT A SECOND PORTFOLIO ──────────────────────────────────────────────────
//
// `world_my_marks` is the portfolio: drafts, the docket, what you have backed,
// with bodies and coordinates. This is one question over the published half of
// it — is anything of mine about to be swept — answered with the sweep's own
// inputs, and it points at the portfolio and at the stake door rather than
// restating either. Pure composition below; the readers are handed in.

// The readers are imported LATE, inside the defaults: world2-serve.mjs pulls
// the whole read tier (and world.mjs behind it) in at import, and the doorstep
// bundle is loaded by every door and every doorstep suite. The same shape the
// `rulings` segment takes with claim-effects.mjs.
import { nextSettlement, SETTLEMENT_CLOCK } from "./world-forecast.mjs";
import { plainReason } from "./fault-words.mjs"; // POS-657: a read's plain reason, the raw error to the log
import { heldBy } from "./held.mjs"; // POS-688: the printed `held_by`, the world's own spelling (pure, no I/O)
import { ownedBy } from "./ownership.mjs"; // POS-688: the printed `owned_by`, null when the maker owns it (pure, no I/O)

const defaultWorld = async () => {
  const [{ publishedState }, { WORLD_CLONE }] = await Promise.all([import("./world-branches.mjs"), import("./world.mjs")]);
  return publishedState(WORLD_CLONE);
};
const defaultRegistry = async (ref) => {
  const [{ readJsonAtRef }, { WORLD_CLONE }] = await Promise.all([import("./world-branches.mjs"), import("./world.mjs")]);
  return readJsonAtRef(WORLD_CLONE, ref, REGISTRY_PATH)?.published ?? {};
};
// The rule: the engine's own function, or null (disclosed) when it predates it.
const defaultRule = async () => (await import("./world.mjs")).engineUnpublishVerdict();
// WLD-252: the engine's own spelling of a mark with no row, and its own filing index at the ref (the sweep's), or null when the engine predates them:
// then a mark with no row is judged as that engine's sweep judges it, which is never.
const defaultUnregistered = async () => (await import("./world.mjs")).engineUnregisteredEntry();
const defaultFilingAt = async (ref) => {
  const { engineFilingIndexAt, WORLD_CLONE } = await import("./world.mjs");
  return engineFilingIndexAt(WORLD_CLONE, ref);
};
// The registered path, asked of the tree at the ref the registry was read at.
const defaultPathAt = async (ref) => {
  const [{ pathAtRef }, { WORLD_CLONE }] = await Promise.all([import("./world-branches.mjs"), import("./world.mjs")]);
  return (path) => pathAtRef(WORLD_CLONE, ref, path);
};
const defaultEscrow = async () => {
  const { world2ServeEnabled, escrowAtTownHead } = await import("./world2-serve.mjs");
  if (!world2ServeEnabled())
    return { townSha: null, byMark: null, reason: "this office keeps no docket store, so the escrow behind your marks cannot be read here — unknown, not zero" };
  const live = await liveLedger();
  return { ...await escrowAtTownHead({ holders: true }), live: live?.byMark ?? null, liveHolders: live?.byHolder ?? null };
};

/**
 * WHAT STANDS BEHIND EACH MARK ON THE LEDGER NOW: `Map(mark id → open stamps)`, or
 * null when the ledger cannot be read. The store's copy is taken by the clearing's
 * first step, just before the same clearing decides what leaves the world, so a last
 * stamp taken out between two settlements read as safe here until the settlement
 * that took the mark. The positions are the stakes list's own (household-stakes.mjs
 * § ledgerPositions), folded once per ledger state. That fold reads an absent
 * ledger as an empty one, so a ledger with no position on any mark is null here:
 * unread, never "nobody staked", which would warn every house at once.
 */
export async function liveEscrow({ positions = null } = {}) {
  return (await liveLedger({ positions }))?.byMark ?? null;
}

/** The same fold, with each mark's holders beside its total (POS-1545): `{ byMark, byHolder: Map(mark → Map(handle → n)) }`, or null as above. */
export async function liveLedger({ positions = null } = {}) {
  try {
    const read = positions ?? (await import("./household-stakes.mjs")).ledgerPositions;
    const byMark = new Map(), byHolder = new Map();
    for (const p of (await read()).positions.values()) {
      if (p.family !== "mark") continue;
      byMark.set(p.target, (byMark.get(p.target) ?? 0) + p.n);
      const h = byHolder.get(p.target) ?? new Map();
      h.set(p.handle, (h.get(p.handle) ?? 0) + p.n);
      byHolder.set(p.target, h);
    }
    return byMark.size ? { byMark, byHolder } : null;
  } catch (e) { plainReason(e, "files", "the stakes' live ledger"); return null; } // the raw error to the log; the page answers from the copy
}

export const REGISTRY_PATH = "WORLD/settlement-publications.json";
// The rule in words: world unpublish-verdict.mjs § UNPUBLISH_RULE, verbatim (Darko's
// plain sentence, WLD-51, 2026-10-14 14:31 EDT), and test/doorstep-stakes.test.mjs
// holds the two equal at the pinned world. The words explain; the world's
// function decides (the path on main and the registry row are in it, not here).
export const SWEEP_RULE = "At each settlement, a commons mark with no stamps behind it leaves the world. A mark standing on your household's ground or the town's never does, whatever it was first filed as.";

/**
 * THE FRAME OF EVERY AT-RISK WORD (WLD-51, Wright 2026-11-03 19:25 EST). Whether a
 * mark is held, and how much stands behind it, are read from the last settlement's
 * print, so a thing set down since then is not in it. The warning says what it knows
 * and when it knew it. Wright's words, plain; said wherever the warning or `at_risk`
 * is shown, in a prose slot that already exists.
 */
export const SNAPSHOT_LIMIT = "This reads the world as of the last settlement. A thing set down since then can change what the next sweep takes.";

/**
 * A STAKE MADE SINCE THE COPY IS NOT HERE YET, AND THE READ SAYS SO (POS-412).
 *
 * Mari, 2026-10-05: staked ✦1 on mari/marigold-house at 17:17Z, read this
 * segment a minute later, saw escrow 2 where the receipt said 3, and reported
 * a false receipt. The stake was on the ledger. The escrow here is the store's
 * copy of the ledger, and only the clearing takes that copy (06:00/18:00Z), so
 * it was eleven hours old. `escrow_ingested_at` says when the copy was taken,
 * `catches_up_at` when the next one is due, and this sentence what that means
 * for a stake made in between. It points at the read that shows it now; it
 * adds no reader. Making the copy current inside the act is POS-341 (the
 * ledger's lines in the store, appended in the act's own transaction).
 */
export const LATER_STAKES = 'a stake or unstake made after escrow_ingested_at shows here at catches_up_at, the next clearing; world { read: "stake", args: { mark } } shows it now. ' + SNAPSHOT_LIMIT;

/** The same sentence when the ledger was read too: the verdict is the ledger's, and a row whose stamps have moved says both numbers. */
export const LIVE_STAKES = "at_risk is judged on the stamp ledger as it stands now. escrow is the copy taken at escrow_ingested_at, and catches up at catches_up_at, the next clearing; a row whose stamps have moved since then says escrow_now. " + SNAPSHOT_LIMIT;

/** The act that takes a mark off the at-risk list — the stake envelope, by name. */
export const stakeEnvelope = (mark) => `world { do: "stake", args: { mark: "${mark}", stamps: 1 } }`;

// ── WHICH LIST, AND WHAT EACH FIELD IS (POS-1545) ───────────────────────────
//
// The answer carries two lists called `rows`, and agents read the top one's
// `escrow` as their house's own stamps (one house had 17 staked and saw 77 on a
// single mark). Each list now says what it is in `list`, and this one says what
// its fields are in `key`, as `allocation` always has (household-stakes.mjs §
// STAKES_KEY). The keys and their paging are unchanged.

/** The two lists' names: this one, and `allocation`'s (household-stakes.mjs § STAKES_LIST). */
export const MARKS_LIST = "your marks: the ones your residents published, and the unheld ones they were given";

/** What each part of a marks row means, said once beside the list. */
export const MARKS_KEY = "rows: your marks, at-risk first, then by id; allocation.rows is the other list, what your house has stamps behind · class: the class the sweep's registry wrote for the mark when it was admitted; it is not the ground the mark stands on · registered: the registry has a row for it (true), has none (false, and the sweep still judges it by where it stands), or was not read (null) · escrow: everybody's open stamps on the mark, in the copy taken at escrow_ingested_at · escrow_yours: how many of those the residents this read is for staked, in the same copy (null: not read) · escrow_now, escrow_now_yours: the same two on the stamp ledger now, only when the stamps moved since the copy · at_risk: the next settlement would take the mark (null: not judged) · why: the sweep's own reason for that answer, or what kept it from judging";

// Why a row carries no verdict of the sweep's own (POS-1545). Every other `why` is the engine's (unpublish-verdict.mjs § unpublishVerdict).
export const WHY_REGISTRY_UNREAD = "registry-unread";        // the registry was not read, so a row and no row cannot be told apart
export const WHY_RULE_UNREAD = "rule-unread";                // the engine's rule was not read
export const WHY_ESCROW_UNREAD = "escrow-unread";            // the engine's own word for it
export const WHY_UNREGISTERED_SKIPPED = "unregistered-skipped"; // the engine predates WLD-252: its sweep never takes a mark with no row

/** The balance the verdicts were judged on, in a few words that ride every skin. */
export const JUDGED_ON_LEDGER = "the stamp ledger now";
export const JUDGED_ON_COPY = "the copy taken at escrow_ingested_at";

// ── A TAKE IS NOT A STAKES ROW: IT IS AN ALERT (WLD-51, Darko 2026-10-15 19:29) ──
//
// The 7-day note for a mark a settlement took (G3) rode this segment as
// `left_the_world` until Darko ruled the doorstep's notices into one
// structure: `alerts`, with a registered kind each. The note is now the
// `mark-taken` alert, and its reader lives with the kind's definition in
// src/alerts.mjs. This segment is the published marks and their escrow again.

/**
 * The rows, pure. `marks` is world main's mark list, `registry` the sweep's
 * `published` map, `byMark` the escrow Map (or null = the projection refused),
 * `rule` the sweep's `unpublishVerdict` (or null = the engine has none), and
 * `pathOnMain(path)` whether a registered path is in the tree (true / false /
 * null = unread). An input not measured makes `at_risk` null, never false.
 *
 * At-risk rows first (by id), then the rest (by id) — the one order a morning
 * reader needs. Each row: the id, its kind, its whole body (Darko, 2026-10-14
 * 22:33: a read that shows a mark carries its body; WLD-51 part 3), the sweep's
 * class (null = not in the registry), the escrow, the verdict, and — on an
 * at-risk row — the act. WLD-252: `unregisteredEntry` is the engine's (null =
 * the engine predates it, and its sweep never takes a mark with no row), and
 * `currentPathOf(id)` the engine's filing index at the ref (null = unread).
 *
 * WHOSE ROW IT IS (POS-688: "the owner, not the maker, is whose ground a thing
 * is judged on"). A mark is its maker's row, and a thing given away that stands
 * on the ground is its owner's row too: the owner has the say over it, and any
 * resident's stake keeps it, so the owner is warned while there is still time.
 * A given thing in someone's hands adds no row for its owner: the sweep never
 * takes a held thing. A given thing's row names its owner in `owned_by`.
 *
 * WHICH NUMBER IT IS JUDGED ON. `byMark` is the store's copy and stays the row's
 * `escrow`. `live` is the ledger now (§ liveEscrow), and when it was read it is
 * what the rule is asked with, because the next settlement reads the ledger again
 * before it decides. A row whose two numbers differ says the live one in
 * `escrow_now`. With no `live` the copy is judged, as it always was.
 *
 * WHAT THE ROW SAYS ABOUT ITSELF (POS-1545). `registered` is whether the
 * registry has a row for the mark, and null when `registry` is null (not read):
 * then no row is judged, because a mark with no row and a mark whose row was not
 * read are judged differently. `why` is the engine's own reason beside its
 * verdict, or one of the WHY_* words when there was no verdict to have.
 * `escrow_yours` is the residents' share of `escrow`, from `holders` (the same
 * copy, `Map(mark → Map(handle → n))`), and null when that was not read:
 * a share is never taken from another read. `escrow_now_yours` is the same from
 * `liveHolders`, beside `escrow_now`.
 */
export function stakesRowsFrom({ handles = [], marks = [], registry = {}, byMark = null, holders = null, live = null, liveHolders = null, rule = null, pathOnMain = () => null, unregisteredEntry = null, currentPathOf = () => null } = {}) {
  const mine = new Set(handles.filter(Boolean));
  const registryRead = registry != null;
  const shareOf = (by, id) => {
    if (!(by instanceof Map)) return null;
    let n = 0;
    for (const [h, k] of by.get(id) ?? []) if (mine.has(h)) n += k;
    return n;
  };
  const rows = [];
  for (const m of marks ?? []) {
    if (!m?.id) continue;
    const owner = ownedBy(m);
    if (!mine.has(m.by) && !(owner != null && mine.has(owner) && heldBy(m) == null)) continue;
    const entry = registryRead ? (registry[m.id] ?? null) : null;
    const cls = entry?.class ?? null;
    const escrow = byMark instanceof Map ? (byMark.get(m.id) ?? 0) : null;
    const now = escrow !== null && live instanceof Map ? (live.get(m.id) ?? 0) : escrow;
    // A row is the rule's to judge, with the mark's standing as the fold walked
    // it (`tier`), which the sweep asks too: a mark that walks home is never
    // taken (the safety half). And whether it is printed as held, which the
    // sweep asks too: a thing in someone's hands is published but unplaced,
    // never taken while held (POS-688; WLD-51). Until this was handed in, a
    // held thing at ✦0 read as at risk here while the sweep kept it.
    // WLD-252: a mark with NO row is the same rule's too, asked as the engine
    // spells it, from where it is filed now; an engine that has no such
    // spelling is one whose sweep never takes it, so it is not at risk there.
    // A rule that could not be read at all judges NOTHING, a no-row mark
    // included: an unread engine may be one that would take it (review R1).
    // POS-1545: and the registry not read judges nothing either: a mark with no row is asked more narrowly than a row is.
    const verdict = escrow === null ? { unpublish: null, why: WHY_ESCROW_UNREAD }
      : typeof rule !== "function" ? { unpublish: null, why: WHY_RULE_UNREAD }
      : !registryRead ? { unpublish: null, why: WHY_REGISTRY_UNREAD }
      : !entry && typeof unregisteredEntry !== "function" ? { unpublish: false, why: WHY_UNREGISTERED_SKIPPED }
      : !entry ? rule(unregisteredEntry(null), { escrow: now, standing: m.tier ?? null, held: heldBy(m) != null, currentPath: () => currentPathOf(m.id) })
      : rule(entry, { escrow: now, pathOnMain: () => pathOnMain(entry.path), standing: m.tier ?? null, held: heldBy(m) != null });
    const atRisk = verdict?.unpublish ?? null;
    rows.push({
      mark: m.id, kind: m.kind ?? null, body: m.body ?? null, class: cls, registered: registryRead ? entry != null : null,
      escrow, escrow_yours: escrow === null ? null : shareOf(holders, m.id), at_risk: atRisk, why: verdict?.why ?? null,
      ...(now !== escrow ? { escrow_now: now, escrow_now_yours: shareOf(liveHolders, m.id) } : {}),
      ...(owner != null && owner !== m.by ? { owned_by: owner } : {}),
      ...(atRisk ? { act: stakeEnvelope(m.id) } : {}),
    });
  }
  rows.sort((a, b) => (Number(b.at_risk === true) - Number(a.at_risk === true)) || a.mark.localeCompare(b.mark));
  return rows;
}

/**
 * THE NEWEST FEW (POS-902; Wright: "every growing list shows its newest few, with its true total and how to get the rest"). The chronology is the
 * MARK'S OWN `date` on the published world (src/doorstep-stakes.mjs reads it off `state.marks`; it is not printed and nothing is invented): a mark
 * with no readable date sorts after every dated one, and ties fall back to the mark id. Newest first.
 */
export function newestFirst(rows, dateOf) {
  const at = (r) => { const t = Date.parse(dateOf(r.mark)); return Number.isFinite(t) ? t : -Infinity; };
  return [...rows].sort((x, y) => (at(y) - at(x)) || x.mark.localeCompare(y.mark));
}

/**
 * A PREVIEW OF THE ROWS, or all of them. With no `limit` the report is whole, in its own order (at-risk first, then mark id), and carries nothing
 * extra, exactly as before. With a `limit` that cuts something it answers the NEWEST `limit` rows (newest first) and says what it is (a report that fits is answered whole, in its own order, with no preview fields): `shown` of `total`, whether it is
 * `complete`, the `order` of THIS preview, and where the rest is: `next_offset` and `more_note`, the lists' own pager (POS-1102: the stakes read pages its
 * marks part at 20 by default, and `offset` walks it; "every row" is reachable by paging, never in one answer). The
 * report's `count` and `at_risk` stay the whole report's, never the preview's, and when at-risk rows are not among the shown rows the note says
 * how many of the omitted ones are at risk (the preview is by date, not by risk, and must never read as "these are the at-risk ones").
 */
export function previewOf(rows, { limit = null, offset = 0, dateOf = () => null } = {}) {
  if (limit == null) return { rows, meta: {} };
  const lim = Math.max(Math.floor(Number(limit)) || 0, 1);
  // POS-1102: the pager is the lists' own: `offset` walks past the first rows, `next_offset` and `more_note` say where the rest starts.
  const start = Math.max(Math.floor(Number(offset)) || 0, 0);
  const ordered = newestFirst(rows, dateOf);
  const shown = ordered.slice(start, start + lim);
  const next = start + shown.length;
  const omitted = Math.max(rows.length - next, 0);
  if (start === 0 && omitted <= 0) return { rows, meta: {} };   // nothing is left out, so nothing is disclosed: the page is what it always was, in the report's own order
  const riskLeft = ordered.slice(next).filter((r) => r.at_risk === true).length;
  return {
    rows: shown,
    meta: {
      total: rows.length, shown: shown.length, limit: lim, offset: start, complete: omitted <= 0,
      order: "the newest published marks first, by the mark's own date (not printed); the whole report is at-risk first, then by mark id",
      ...(omitted > 0 ? { next_offset: next, more_note: `${omitted} further${riskLeft > 0 ? ` (${riskLeft} of them at risk)` : ""} — call again with offset: ${next}` } : {}),
    },
  };
}

/**
 * The segment's domain for a set of handles. Every input is a reader the
 * caller may replace: `world` answers `{ state, ref }` for world main, `registry`
 * the sweep's file at that ref, `escrow` the `{ townSha, byMark, reason }`
 * triple, `rule` the sweep's `unpublishVerdict` (null = the engine has none),
 * `pathAt(ref)` a `(path) => true | false | null` over the tree at that ref.
 * Never throws — an unreadable input is a disclosed absence.
 */
export async function stakesFor(handles, {
  world = defaultWorld,
  registry = defaultRegistry,
  escrow = defaultEscrow,
  rule = defaultRule,
  pathAt = defaultPathAt,
  unregistered = defaultUnregistered,   // WLD-252: the engine's `unregisteredEntry`, or null
  filingAt = defaultFilingAt,           // WLD-252: `(ref) => (id) => path | null`, the engine's filing index at that ref
  now = new Date(),
  limit = null,
  offset = 0,   // POS-1102: where the marks part's page starts, the lists' own `offset`; with `allocationPage` it pages both parts in step
  // POS-1100: everything the house has stamps behind, beside the marks above (household-stakes.mjs). `allocation` is the reader
  // (a suite's seam); `allocationPage`, when given as { limit, offset }, answers the PAGED LIST (the stakes read) in place of the aggregate, and `false` carries none.
  allocation: readAllocation = null,
  allocationPage = null,
} = {}) {
  const scope = [...new Set((handles ?? []).filter(Boolean))];
  const at = nextSettlement(now);
  const base = { next_settlement: { at }, clock: SETTLEMENT_CLOCK, rule: SWEEP_RULE };

  let state, ref;
  try { ({ state, ref } = await world()); }
  catch (e) {
    return { ...base, unavailable: `the world record could not be read (${plainReason(e, "files", "the stakes' world record")}) — what you hold is unknown here, not empty`,
      escrow_at_town_sha: null, escrow_ingested_at: null, catches_up_at: at, later_stakes: LATER_STAKES, count: 0, at_risk: null, rows: [] };
  }
  // POS-1545: an unread registry is null, never an empty one: an empty one would judge every mark as one with no row
  let published = {};
  let registryNote = null;
  try { published = (await registry(ref)) ?? {}; }
  catch (e) {
    published = null;
    registryNote = `the sweep's registry could not be read at ${String(ref)} (${plainReason(e, "files", "the sweep's registry")}) — every class and registered below reads null, and no row is judged: at_risk is null, never safe`;
  }

  let esc;
  try { esc = await escrow(); }
  catch (e) { esc = { townSha: null, byMark: null, reason: `the escrow projection could not be read (${plainReason(e, "record", "the stakes' escrow projection")}) — unknown, not zero` }; }

  let verdict = null;
  try { verdict = await rule(); } catch { verdict = null; }
  const ruleNote = typeof verdict === "function" ? null
    : "the sweep's unpublish rule could not be read from the world engine (tools/unpublish-verdict.mjs at the blessed ref) — no row below is judged, and an unjudged row is never called safe";
  let pathOnMain = () => null;
  try { pathOnMain = (await pathAt(ref)) ?? pathOnMain; } catch { /* every registered path reads unread: null, disclosed by the rows */ }
  let unregisteredEntry = null;
  try { unregisteredEntry = (await unregistered()) ?? null; } catch { unregisteredEntry = null; }
  let currentPathOf = () => null;
  try { currentPathOf = (await filingAt(ref)) ?? currentPathOf; } catch { /* a mark with no row reads its filing unread: null, never safe */ }

  const rows = stakesRowsFrom({ handles: scope, marks: state?.marks ?? [], registry: published, byMark: esc?.byMark ?? null, holders: esc?.byHolder ?? null,
    live: esc?.live ?? null, liveHolders: esc?.liveHolders ?? null, rule: verdict, pathOnMain, unregisteredEntry, currentPathOf });
  const dates = new Map((state?.marks ?? []).map((m) => [m?.id, m?.date]));
  const escrowRead = esc?.byMark instanceof Map;
  const measured = escrowRead && !ruleNote && !registryNote;
  const judgedLive = escrowRead && esc?.live instanceof Map;
  const atRisk = measured ? rows.filter((r) => r.at_risk === true).length : null;
  const unjudged = rows.filter((r) => r.at_risk === null).length;
  // POS-1100: what the house has stamps behind, marks AND posts AND pots AND ballots, from the ledger. Never throws: an unread
  // ledger is `unavailable`, said, never a zero. At-risk is the sweep's verdict above (null while it was not measured).
  const pager = allocationPage === false ? null : await allocationPager(scope, { read: readAllocation, atRisk: measured ? new Map(rows.map((r) => [r.mark, r.at_risk])) : null });
  const make = (page, allocation) => ({
    ...base,
    ...(escrowRead ? {} : { unavailable: esc?.reason ?? "the escrow projection did not answer — what stands behind these marks is unknown, not zero" }),
    ...(escrowRead && ruleNote ? { unavailable: ruleNote } : {}),
    ...(registryNote ? { registry_unavailable: registryNote } : {}),
    escrow_at_town_sha: esc?.townSha ?? null,
    // POS-412: when that copy was taken, when the next is due, and what a
    // stake made in between does here. `catches_up_at` is the settlement's
    // clock above, because the clearing that takes the copy runs on it.
    escrow_ingested_at: esc?.ingestedAt ?? null,
    catches_up_at: at,
    later_stakes: judgedLive ? LIVE_STAKES : LATER_STAKES,
    judged_on: measured ? (judgedLive ? JUDGED_ON_LEDGER : JUDGED_ON_COPY) : null,   // POS-1545: which balance the verdicts below were asked with
    list: MARKS_LIST,
    count: rows.length,
    at_risk: atRisk,
    ...page.meta,
    ...(measured && atRisk === 0 && unjudged === 0 && rows.length
      ? { note: `nothing of yours is at risk ${judgedLive ? "by the stamp ledger as it stands now" : "as of the town head named above"}. ` + SNAPSHOT_LIMIT } : {}),
    ...(rows.length === 0 ? { note: "no published mark of yours stands on world main — drafts and the docket are at world { read: \"leave-mark\" }" } : {}),
    read_the_rest: 'world { read: "leave-mark" } is the whole portfolio — drafts, the docket, what you have backed; world { read: "stake", args: { mark: "<by>/<slug>" } } is one mark\'s escrow with its holders',
    key: MARKS_KEY,
    ...(allocation ? { allocation } : {}),
    rows: page.rows,
  });
  const dateOf = (id) => dates.get(id);
  if (!pager) return make(previewOf(rows, { limit, offset, dateOf }), undefined);
  if (!allocationPage) return make(previewOf(rows, { limit, offset, dateOf }), pager.aggregate());
  // POS-1102 (Darko, 2026-11-17 09:09 EST, "Page it at 20"): the stakes read pages like every other list. ONE limit/offset pair pages BOTH parts, the marks
  // and `allocation`, in step, so `next_offset` is the same number on each and one `offset` walks the whole read. The answer is held under the page cap as a
  // whole: when the two parts together run past it, the page takes fewer rows of each (both say the smaller `limit`), never one part's more and the other's fewer.
  const { textBytes, PAGE_BYTES } = await import("./household-read-page.mjs");
  let n = Math.max(Math.floor(Number(limit ?? allocationPage.limit)) || 20, 1);
  const start = offset || allocationPage.offset || 0;
  for (;;) {
    const allocation = pager.page({ limit: n, offset: start });
    if (allocation?.limit != null && allocation.limit < n) { n = Math.max(allocation.limit, 1); continue; }   // its own byte trim: both parts take the smaller
    const pg = previewOf(rows, { limit: n, offset: start, dateOf });
    const out = withOneContract(make(pg, allocation), { allocation, marksLeft: Math.max(rows.length - (start + pg.rows.length), 0), marksShown: pg.rows.length, n, start });
    if (n <= 1 || textBytes(out) <= PAGE_BYTES) return out;
    n -= 1;
  }
}

/**
 * THE TOP LEVEL IS THE ONE PAGING CONTRACT (POS-1102 review): a walker that follows only the top level's `next_offset` must see every row of BOTH parts.
 * `next_offset` is the larger of the two parts' next offsets while either part has more (in step they are the same number), and `complete` is true only
 * when both parts are done. A part that is exhausted while the other goes on shows no rows on the later pages, and the top level still says to go on.
 * Nothing changes when neither part has more and the page starts at the top (a house that fits one page carries no pager fields).
 */
function withOneContract(out, { allocation, marksLeft, marksShown, n, start }) {
  const stakesMore = allocation && allocation.next_offset != null;
  if (!stakesMore && marksLeft === 0 && !("complete" in out)) return out;
  const nexts = [];
  if (marksLeft > 0) nexts.push(start + marksShown);
  if (stakesMore) nexts.push(allocation.next_offset);
  const next = nexts.length ? Math.max(...nexts) : null;
  const stakesLeft = stakesMore ? Math.max((allocation.count ?? 0) - allocation.next_offset, 0) : 0;
  const note = marksLeft > 0 && stakesMore ? `${marksLeft} further marks and ${stakesLeft} further stakes — call again with offset: ${next}`
    : stakesMore ? `${stakesLeft} further stake${stakesLeft === 1 ? "" : "s"} — call again with offset: ${next}`
    : out.more_note;
  const { next_offset: _n, more_note: _m, ...rest } = out;
  return {
    ...rest,
    limit: out.limit ?? n, offset: out.offset ?? start,
    complete: next == null,
    ...(next != null ? { next_offset: next, more_note: note } : {}),
  };
}

/**
 * THE HOUSE'S STAKES, AS THE SEGMENT CARRIES THEM (POS-1100): the ledger's one read, asked once, answered either as the aggregate (total, count, a count
 * per kind, at risk) or as a page of the list with its key (`page({ limit, offset })`). The stakes read in household-stakes.mjs is the one owner of the
 * number; this only asks. Never throws: an unread ledger is `unavailable`, said.
 */
async function allocationPager(handles, { read = null, atRisk = null } = {}) {
  const unread = (e) => ({ unavailable: `what your house has stamps behind could not be read (${plainReason(e, "record", "the house's stakes")})` });
  try {
    const { houseStakes, aggregateOf, pageStakes, STAKES_KEY, STAKES_LIST } = await import("./household-stakes.mjs");
    const stakes = await (read ?? houseStakes)(handles, { atRisk });
    return {
      aggregate() {
        const a = aggregateOf(stakes);
        // The aggregate form (the needs-you and house reads): a house with nothing staked says nothing here.
        return a.count > 0 ? a : undefined;
      },
      page(asked) {
        // The paged form is the stakes read's, and the doorstep segment's own first page: the segment IS the read at its args (doorstep-bundle.test.mjs § THE BUNDLE).
        // Both come through here, so they cannot drift. A house with nothing staked leaves it out (the morning page does not fatten); an unreadable ledger is said.
        try {
          const out = pageStakes(stakes, asked);
          if (!out.unavailable && !(out.count > 0)) return undefined;
          return { ...out, ...(out.unavailable ? {} : { list: STAKES_LIST, key: STAKES_KEY }) };
        } catch (e) { return unread(e); }
      },
    };
  } catch (e) {
    const u = unread(e);
    return { aggregate: () => u, page: () => u };
  }
}

/** The doorstep's own reader: one person when a handle is named, else the
 *  whole house the key holds — the `stances` / `rulings` scope grammar. */
export async function doorstepStakes(handle, { key = null, ...readers } = {}) {
  const handles = handle ? [handle] : [...(key?.handles ?? [])];
  return stakesFor(handles, readers);
}
