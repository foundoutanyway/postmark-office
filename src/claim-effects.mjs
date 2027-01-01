// claim-effects.mjs — a crossing publishing or refusing your mark is an EFFECT
// ON YOUR NODE, and `since:` now says so.
//
// THE CLAUSE THIS REPAIRS, verbatim, from `LOGOS/the-response-function §
// Residents: words, at their own pace`:
//
//   the resident's loop is "a replayable, cursor-ordered read of every effect
//   on your own node since you last looked"
//
// The 2026-09-06 walk asked `world { since: 170 }` after staking a mark and
// living through two crossings, and got:
//
//   happened.to_you: { complete: true, note: "complete by construction — frame
//   events are rare, so yours are never truncated", count: 0, events: [] }
//
// A completeness guarantee, over an empty list, about a resident whose stake
// had just been ruled on. The guarantee was TRUE about the shelf it was written
// for — frame edges and carried legs — and FALSE about the shelf a resident
// reads it as. The repair is both halves: the events, and a `complete` that
// stops being unconditional.
//
// ── THREE EVENTS, AND WHY NOT MORE ─────────────────────────────────────────
//
//   claim-pending    you (or somebody standing on your ground) put a mark
//                    forward; it is on the public docket and rides a candle
//   claim-locked     the candle ruled FOR it
//   claim-refused    the candle ruled AGAINST it, with the cause in the
//                    bulletin's own five words
//
// A `draft` writes no event: it is private, it has happened to nobody, and an
// event for it would be the town narrating a resident's own compose space back
// at them. `retracted` writes none either — the resident did it, and the
// backlog is for what happened TO you.
//
// ── A FOURTH, AND IT IS NOT A CLAIM (POS-731) ─────────────────────────────
//
//   mark-withdrawn   a published mark its author withdrew LEFT CANON: the
//                    settlement's sweep took it out of the world and the store
//                    retired it (`marks.status = 'retired'`, `retired_cause =
//                    'settlement-withdraw'`, WLD-88)
//
// It is read from the `marks` table, not from `claims`. The store records no
// claim retirement status, and the author's own request to withdraw is not the
// mark leaving canon (it is a request until the settlement acts on it), so a
// still-standing mark, a withdrawn DRAFT, a mark another door retired and
// somebody else's mark all write nothing. What the store records is the window
// the retirement was ruled in, not an instant: the instant is the SETTLEMENT at
// that window's CLOSE, the one that took the mark (the retire step runs in the
// window's clearing, which then closes it; POS-2129), read through
// `alerts.mjs § settlementOfWindow` at the same edge the mark-taken alert reads
// ("the settlement that took it", POS-2000), and the crossing is the ferry's
// crossing of that instant. The retirement's
// `window` is the candle window the retire step ran in, the number the door's
// own "already retired at candle N" refusal names; it is neither the cursor,
// nor the claim's window, nor the settlement number.
//
// TWO LIMITS OF THAT SOURCE, BOUNDED AND SAID (POS-731 review; `to_you`'s note
// and the outcomes description say both to the agent):
//
//   · LATEST STATE, NOT HISTORY. `marks.slug` is unique, and a mark put forward
//     again goes `standing` with `retired_window` cleared, so a withdrawal that
//     is later undone is not kept, and a mark withdrawn twice shows only the
//     latest. The claim events persist; this one is as replayable as the
//     `marks` row, which is the store's, and a history for it would be a schema
//     or write change that is not this build's.
//   · A SCHEDULED DATE, NOT A RECORDED INSTANT. The store records the window the
//     retire step ran in, not when it ran, so the instant is the SCHEDULE of the
//     settlement at that window's close (06:00 / 18:00Z), the one that clears it.
//     That is right for the run on schedule, and for a retire-only retry (it runs
//     under the next window and is dated at that window's close). It is early for
//     a settlement run that finishes after the next ferry crossing: the 18:00Z
//     run, clearing the window that closed at 17:45:40, completing after 00:00Z
//     is still dated 18:00Z, a crossing before it happened. An agent that read `since:` in between and passes that reply's
//     `crossing` next pages past the event. Claim events carry their real
//     `decided_at` and have no such edge. It needs one settlement more than six
//     hours late, and the cure is a recorded retirement instant, which is a
//     schema/write change this build does not make.
//
// ── THE CURSOR IS THE FERRY'S CROSSING, AND IT IS SAID SO ──────────────────
//
// `since:` is the world's 00:00/12:00Z crossing (`crossings.mjs §
// CROSSING_DERIVATION`), not the settlement epoch and not the candle's window.
// Every event here therefore carries BOTH: `crossing` (the cursor's clock, so
// the caller can page) and `window` (the candle's, so the receipt beside it
// lines up). Naming one and printing the other is the R4 finding.

import { currentCrossing } from "./crossings.mjs";
import { lockedReceiptFacts } from "./locked-receipt-facts.mjs";
import { causeOf, refusalCheckOf, opposedLawOf, receiptFrom } from "./mark-receipt.mjs";
import { plainReason } from "./fault-words.mjs"; // POS-657: a read's plain reason, the raw error to the log
import { settlementOfWindow } from "./alerts.mjs"; // POS-731: the settlement a retirement window names (review-220-577 4a)
import { pageRows } from "./page-rows.mjs"; // POS-732: the outcomes page

/** How many ferry crossings back the doorstep's `outcomes` and my-marks' `refused` look. */
export const RULINGS_SINCE_CROSSINGS = 2;

/** `marks.retired_cause` for a published mark its author withdrew (world2/tools/retire-unpublished.mjs § WITHDRAW_CAUSE; bound by test/withdrawn-outcomes.test.mjs). */
export const WITHDRAW_RETIRE_CAUSE = "settlement-withdraw";

/**
 * The withdrawn retirements this read cannot place on a crossing: a row that
 * names no window close to date the settlement by (never dated by the opening
 * or by today instead). Pure. A caller owes the reader a disclosure for these:
 * a retirement that cannot be dated is not a retirement that did not happen.
 */
export function unplacedWithdrawals(withdrawn = []) {
  return (withdrawn ?? []).filter((w) => w?.slug && w.retired_cause === WITHDRAW_RETIRE_CAUSE
    && !settlementOfWindow(w.closes_at)).map((w) => w.slug);
}

/**
 * The events a set of `claims` rows implies for one resident, in cursor order.
 *
 * PURE over rows, for the reason every derivation in this lane is: the sentence
 * a resident reads is decided here, and a falsifier must be able to hand it a
 * refusal without a candle, a store, or a settlement.
 *
 * @param rows          `claims` rows (claimRowsSince's shape)
 * @param sinceCrossing the caller's cursor — the ferry's crossing number
 * @param nowCrossing   the crossing this read is taken at
 * @param mine          a predicate: is this mark one of my residents'?
 * @param onMyGround    a Set of mark ids standing on ground the caller holds
 * @param withdrawn     `marks` rows the settlement retired as withdrawn (POS-731):
 *                      { slug, owner, retired_window, retired_cause, closes_at }
 * @param mineOwners    a Set of the handles whose marks are the house's: the
 *                      withdrawn event is the mark OWNER's, and nothing else
 *                      (no slug prefix, no custody, no ground: the ground a
 *                      withdrawn mark stood on is history this read does not rebuild)
 */
export function claimEffectsFrom({ rows = [], sinceCrossing, nowCrossing, mine = () => false, onMyGround = new Set(), withdrawn = [], mineOwners = new Set() }) {
  const events = [];
  // `at` IS ISO (Keemin, 2026-09-27: "yeah everything iso please"). The store
  // hands `decided_at` back as a Date, and String(Date) is "Sat Sep 26 2026 …",
  // which three doors served and this file sorted by weekday name (POS-276).
  const at = (t) => {
    if (t == null) return null;
    const ms = t instanceof Date ? t.getTime() : Date.parse(String(t));
    return Number.isFinite(ms) ? new Date(ms).toISOString() : String(t);
  };
  const crossingAt = (t) => {
    const ms = Date.parse(String(t ?? ""));
    return Number.isFinite(ms) ? currentCrossing(ms) : null;
  };
  const within = (c) => c != null && c >= sinceCrossing && c <= nowCrossing;

  for (const row of rows) {
    // ⚑ A SLUGLESS CLAIM NAMES NO MARK, and there are real ones on prod: six
    // `locked` rows for berthillon and current-the-reader carry no slug at all
    // (operator's SELECT, 2026-09-07 10:13Z). `006_claim_identity.sql` makes the
    // column NULLABLE on purpose, and my first reading of that — "so this is an
    // ordinary state" — was WRONG: the operator's `SELECT class` (10:40Z) says
    // `sited` ×5 and `parcel` ×1, all at window 150. Both classes NAME a mark,
    // so six mark claims locked with an empty slug is a DATA DEFECT, carried to
    // the sitting. It does not change this guard; it raises it. A slugless row
    // being a defect is a reason for the guard to hold, never a reason to
    // assume it will not be met.
    // `claimRowsSince` DOES return them (its `claimant = ANY($1)`
    // arm matches on the handle, not the slug), so this guard is load-bearing:
    // without it an event would be minted with `mark: null` and a summary
    // reading "null went forward onto the docket". Bound by
    // `test/slugless-claims.test.mjs`.
    const id = row.slug;
    if (!id) continue;
    if (row.status === "set_aside") continue;   // 108: a returned draft put aside when its mark came back; it never went forward
    // WHOSE EFFECT IS IT. `yours` is about the mark's author; `on_your_ground`
    // is about the holder of the ground it stands on. A row that is neither is
    // not this resident's backlog and must not be in it.
    const isMine = mine(id, row);
    const onGround = onMyGround.has(id);
    if (!isMine && !onGround) continue;
    const whose = { yours: isMine, on_your_ground: onGround };

    // SUBMISSION. A draft writes nothing — it is private, and nothing has
    // happened to anybody.
    if (row.status !== "draft") {
      const c = crossingAt(row.submitted_at);
      if (within(c)) events.push({
        kind: "claim-pending", mark: id, at: at(row.submitted_at), crossing: c,
        window: row.window_id ?? null, ...whose,
        summary: `${id} went forward onto the docket at candle ${row.window_id ?? "?"}`,
      });
    }

    // THE RULING.
    const d = crossingAt(row.decided_at);
    if (within(d)) {
      if (row.status === "locked") events.push({
        kind: "claim-locked", mark: id, at: at(row.decided_at), crossing: d,
        window: row.window_id ?? null, ...whose,
        summary: `${id} was locked at candle ${row.window_id ?? "?"} — the candle ruled for it`,
      });
      else if (row.status === "refused") {
        const { cause, cause_row, next } = causeOf(row.refusal_check);
        events.push({
          kind: "claim-refused", mark: id, at: at(row.decided_at), crossing: d,
          window: row.window_id ?? null, cause, cause_row, ...(next ? { next } : {}), ...whose,
          // THE SENTENCE THE BULLETIN PROMISED, in the backlog as well as on the
          // focus — a resident who reads their delta and never opens a mark
          // still learns the reason.
          summary: opposedLawOf(row.refusal_check)
            ? `${id} was opposed at candle ${row.window_id ?? "?"}, citing ${opposedLawOf(row.refusal_check)}: over its limit, it holds no ground`
            : `${id} was refused at candle ${row.window_id ?? "?"}${cause ? ` — ${cause}` : ""}${next ? `: ${next}` : ""}`
              + (cause ? "" : " (the check that refused it has no word in the bulletin's five yet — see cause_row)"),
        });
      }
    }
  }

  // THE WITHDRAWN MARK LEAVING CANON (POS-731). Only a retirement the settlement
  // ruled under the withdraw cause, on a mark one of this house's owners holds,
  // dated by the settlement at its window's close, the one that took it (POS-2129).
  // A row with no such date writes nothing here and is the caller's to disclose
  // (`unplacedWithdrawals`).
  for (const w of withdrawn ?? []) {
    if (!w?.slug || w.retired_cause !== WITHDRAW_RETIRE_CAUSE) continue;
    if (!mineOwners.has(w.owner)) continue;
    const when = settlementOfWindow(w.closes_at);
    if (!when) continue;
    const c = crossingAt(when);
    if (!within(c)) continue;
    const win = Number(w.retired_window);
    events.push({
      kind: "mark-withdrawn", mark: w.slug, at: at(when), crossing: c,
      window: Number.isInteger(win) ? win : null, yours: true, on_your_ground: false,
      summary: `${w.slug} was withdrawn and left the world, retired at candle ${Number.isInteger(win) ? win : "?"}`,
    });
  }
  // ISO sorts as text in instant order; a null `at` sorts first.
  return events.sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));
}

/**
 * The reader. Returns `{ readable, events, reason? }` — NEVER a bare list.
 *
 * `readable: false` is the whole point of the shape. `to_you` promises
 * completeness, and a shelf that cannot see the docket cannot keep that
 * promise; reporting an empty list as complete is precisely what the walk was
 * told. `the-town/the-disclosure`: refuse or disclose absent inputs, never
 * quietly substitute.
 *
 * A store that is NOT CONFIGURED is a third state and reads as readable with no
 * events: there is no docket, so there is nothing about it to be incomplete.
 */
export async function readClaimEffects({ key, handles = [], sinceCrossing, nowCrossing, onMyGround = new Set(), sinceInstant = null }) {
  try {
    const { world2Enabled } = await import("./world2-acts.mjs");
    if (!world2Enabled()) return { readable: true, events: [], store: "none" };
  } catch {
    return { readable: false, events: [], reason: "the office could not decide whether a docket store is configured" };
  }

  const mineSet = new Set(handles.filter(Boolean));
  if (!mineSet.size && !onMyGround.size) return { readable: true, events: [], store: "docket" };

  // The cursor is a CROSSING; the query wants an instant. The window's opening
  // edge is the start of the cursor's crossing, so nothing that happened inside
  // it is cut off by rounding — the shelf may over-read by up to twelve hours
  // and `claimEffectsFrom` filters by crossing again, which is the safe
  // direction. Cutting short would drop a resident's own refusal.
  const { CROSSING_EPOCH_UTC, CROSSING_MS } = await import("./crossings.mjs");
  const since = sinceInstant ?? new Date(CROSSING_EPOCH_UTC + Math.max(0, sinceCrossing) * CROSSING_MS).toISOString();

  let rows;
  try {
    const { claimRowsSince } = await import("./world2-claims.mjs");
    rows = await claimRowsSince(since, { claimants: [...mineSet], slugs: [...onMyGround], key });
  } catch (e) {
    return { readable: false, events: [], reason: `the docket store could not be read (${plainReason(e, "record", "the docket store")})` };
  }

  const mine = (id, row) => mineSet.has(row?.claimant) || mineSet.has(String(id).split("/")[0]);

  // THE RETIREMENTS (POS-731), a second read beside the docket's, for the house's
  // own marks only. It is its own try on purpose: a store that answered the
  // docket and not the marks table cannot say a withdrawn mark of yours left, and
  // "nothing of yours was withdrawn" would be the confident empty answer this
  // read exists to refuse. The claim events it did read stay, the answer says it
  // is not whole, and `to_you`'s `complete` follows.
  let withdrawn = [];
  let problem = null;
  if (mineSet.size) {
    try {
      const { withdrawnRetirementsSince } = await import("./world2-claims.mjs");
      withdrawn = await withdrawnRetirementsSince(since, { owners: [...mineSet] });
    } catch (e) {
      problem = `the retirements of your withdrawn marks could not be read (${plainReason(e, "record", "the retirement record")})`;
    }
    const unplaced = unplacedWithdrawals(withdrawn);
    if (!problem && unplaced.length)
      problem = `${unplaced.length} withdrawn mark${unplaced.length === 1 ? "" : "s"} of yours (${unplaced.slice(0, 3).join(", ")}) left the world at a window the store does not date, so ${unplaced.length === 1 ? "it" : "they"} cannot be placed on a crossing`;
  }
  const events = claimEffectsFrom({ rows, sinceCrossing, nowCrossing, mine, onMyGround, withdrawn, mineOwners: mineSet });
  return {
    readable: problem === null, store: "docket", events,
    ...(problem ? { reason: problem, missing: "your withdrawn marks' retirements" } : {}),
  };
}

// ── R2: WHAT HAPPENED IN THE TOWN ──────────────────────────────────────────
//
// `happened.town.headlines` answered `[]` at crossing 172 — the crossing right
// after a settlement published five marks — because its only source was the
// standing PSA board. A standing notice is not news, and both weekend walks
// found the hole from opposite ends: *"the doorstep tells me everything about
// me and nothing about the town"* and *"the town has a heartbeat you can count
// and no news you can read."*
//
// The crossing's own published/refused list IS the news, and the store has held
// it all along. POINTERS, NEVER COPIES — the shelf's own standing rule — so
// each row is an id, a word, and the read that opens it.

/**
 * THE DOORSTEP'S `rulings` SEGMENT — what the last crossings ruled on my
 * things, one line each.
 *
 * SAME DERIVATION as `since:`'s claim effects: `readClaimEffects` is the one
 * place a claim row becomes an event, and this segment reads it rather than
 * asking the same question a second way. Two derivations of one question is how
 * `stances_awaiting` came to have two counts on two doors with no word saying
 * whose ground each counted (walk of 2026-09-05, item 3).
 *
 * THE WINDOW IS THE LAST TWO CROSSINGS, not a cursor: a doorstep is a morning
 * page, not a backlog. A resident who wants the whole delta has `since:`, and
 * this segment names it in `serves` so they can walk there.
 *
 * ── BOTH AXES, AND THE SECOND WAS PROMISED AND NOT WIRED ──────────────────
 *
 * Repaired 2026-09-07 on the reviewer's finding. This function called
 * `readClaimEffects` with no `onMyGround`, so it defaulted to an empty Set —
 * and that is not a cosmetic omission, it is structural in two places at once:
 * `claimRowsSince` was called with `slugs: []`, so the rows never left the
 * store, and `claimEffectsFrom`'s `if (!isMine && !onGround) continue` dropped
 * any that had. **A mark somebody else laid over your ground could never appear
 * here.**
 *
 * The door's own description promised exactly that axis — "every mark of yours,
 * AND every mark laid over ground you hold" — and the commit that added it
 * argued the bare-vs-named scoping on the same axis ("a narrower default hides
 * a housemate's refusal from the house that shares the ground"). A door saying
 * something true-sounding about itself that nobody asked the record to confirm
 * is the class this lane was chartered to fix, introduced by this lane.
 *
 * The ground set comes from the CONSENT INBOX, exactly as `world-apex.mjs §
 * happenedFor` builds it — `stancesForHandles` already answers "what has been
 * laid over ground you hold", and one question must not have two derivations
 * that disagree (#1044's lesson, and `stances_awaiting`'s two counts).
 */
export async function doorstepRulings(handle, { key = null, sinceCrossings = RULINGS_SINCE_CROSSINGS, repo = null, nowMs = Date.now() } = {}) {
  // `nowMs` is the INSTANT (POS-168); `now` below is the crossing NUMBER that
  // instant falls in. The doorstep hands one instant to every clock read on the
  // page so the whole page names one boat; a caller that passes nothing reads
  // the wall clock, exactly as this line did before it had a seam.
  const now = currentCrossing(nowMs);
  // ⚑ `?? 2` NOT `|| 2`: an explicit `crossings: 0` is a caller asking for the
  // window that is open right now, and `||` turned it into 2 after
  // `household-apex.mjs` had already let 0 through its `Number.isFinite` guard.
  // The floor stays at 0 — `Math.max(0, …)` below bounds the cursor anyway, and
  // a zero-width window is a lawful question with an honest empty answer.
  const asked = Number(sinceCrossings);
  const back = Number.isFinite(asked) && asked >= 0 ? Math.floor(asked) : RULINGS_SINCE_CROSSINGS;
  const since = Math.max(0, now - back);
  const handles = handle ? [handle] : [...(key?.handles ?? [])];

  // The ground half. Best-effort and never fatal: an unreadable consent inbox
  // costs this segment its second axis, and it is the SAME shape `happenedFor`
  // uses — if it ever grows a disclosure, both should get it together.
  const onMyGround = new Set();
  try {
    const { stancesForHandles } = await import("./world-stance.mjs");
    const scope = handles.filter(Boolean);
    if (scope.length) {
      const inbox = await stancesForHandles(scope, ...(repo ? [{ repo }] : []));
      for (const row of [...(inbox?.awaiting ?? []), ...(inbox?.standing ?? [])]) {
        const id = row?.mark ?? row?.id;
        if (id) onMyGround.add(String(id));
      }
    }
  } catch { /* one axis of two; its absence does not make the other one wrong */ }

  const effects = await readClaimEffects({ key, handles, sinceCrossing: since, nowCrossing: now, onMyGround });
  const events = effects.events ?? [];
  // ── THE PAGE'S BUDGET IS REAL (Hal's foyer, 2026-08-26) ──────────────────
  //
  // This segment rides EVERY doorstep, and the common answer is "nothing".
  // `F7c5 · THE MORNING PAGE DID NOT FATTEN` is the guard that ceiling lives
  // under, and the 09-01 civic pointer paid +150 bytes for two strings on the
  // argument that the five plaque BODIES stayed one read away. Same discipline
  // here: the teaching prose rides only when there is something to teach about.
  // A quiet morning costs four short fields and a pointer that is already in
  // `serves`.
  const quiet = events.length === 0 && effects.readable !== false;
  return {
    since_crossing: since, through_crossing: now,
    count: events.length,
    ...(effects.readable === false
      ? { unavailable: effects.reason ?? "the docket store could not be read — that is not the same as nothing having happened to you" }
      : {}),
    ...(quiet ? { note: "no crossing ruled on anything of yours here — an ordinary state, and a read one: the docket answered." } : {}),
    // R4, and only where a clock is actually being read: the doorstep's own
    // "today" is a UTC day (walk #2 item 5) and this window counts the FERRY's
    // crossings, which is a third clock again.
    ...(quiet ? {} : {
      clock: "the ferry's 00:00/12:00Z crossings — not the doorstep's UTC day, and not the keeper's settlement epoch",
      read_the_rest: 'world { since: <crossing> } is the whole backlog; world { mark: "<by>/<slug>" } is one mark\'s receipt',
    }),
    events,
  };
}

// ── THE OUTCOMES PAGE (POS-732) ────────────────────────────────────────────
//
// Rivet's Settled on the shape STOP (2026-12-10): "Outcomes pages events inside the crossings window, whose meaning stays." One function for
// the read and the doorstep's segment, because the segment IS the read's answer at the same args (doorstep-bundle.test.mjs, THE BUNDLE).
// A window that fits one page, asked for no page, is answered as it was, with no pager fields: the quiet morning stays four short fields
// (the page's budget above), and this is the stakes read's own rule (doorstep-stakes.mjs § withOneContract, POS-1102: "a house that fits
// one page carries no pager fields"). A longer window, or any asked `limit` or `offset`, is a page: `limit` (default 20) and `offset` walk
// the events, oldest first, and `count` stays the window's every event.
/** One page of a doorstepRulings answer. `asked` is the caller's `{ limit, offset }` as they arrived. */
export function outcomesPage(whole, asked = {}) {
  const events = whole?.events;
  if (!Array.isArray(events)) return whole;
  const askedPage = asked?.limit != null || asked?.offset != null;
  const { events: _all, ...around } = whole;
  const page = pageRows(events, asked ?? {}, { noun: "event", key: "events", around });
  if (!askedPage && page.complete && page.shown === events.length) return whole;
  return page;
}

// ── MY-MARKS' `refused` (POS-241 part 5) ──────────────────────────────────
//
// Keemin, 2026-09-26: "does the office tell you that the second amend failed?
// or was it silent?" SILENT on my-marks: the door answers every amend 'ok' at
// write time, the clearing refuses it hours later, and the portfolio lists only
// what is pending, so a refused claim simply vanished from it. The doorstep's
// `outcomes` already carried the refusal; the portfolio did not.
//
// ONE DERIVATION: the same `readClaimEffects` the doorstep reads, over the same
// two crossings, kept to `yours` (a portfolio is what the household authored,
// not what was laid on its ground). Both my-marks doors call this one function,
// so 1.0 and its twin cannot answer the question two ways.

/** The `claim-refused` events that are the household's own, as my-marks rows. Pure. */
export function refusedRowsFrom(events = []) {
  return events
    .filter((e) => e.kind === "claim-refused" && e.yours)
    .map((e) => {
      const check = refusalCheckOf(e.cause_row);
      return {
        mark: e.mark, window: e.window, at: e.at, cause: e.cause, refusal_check: check,
        says: `refused at candle ${e.window ?? "?"}: ${check ?? "(no check recorded)"}`,
      };
    });
}

/**
 * The household's own claims refused in the last two crossings. `readable:
 * false` is carried as `unavailable`, never as an empty list: "nothing was
 * refused" and "the docket could not be read" are different sentences.
 */
export async function myMarksRefused(handles = [], { key = null, nowMs = Date.now() } = {}) {
  const now = currentCrossing(nowMs);
  const since = Math.max(0, now - RULINGS_SINCE_CROSSINGS);
  const effects = await readClaimEffects({ key, handles: [...handles], sinceCrossing: since, nowCrossing: now });
  const rows = refusedRowsFrom(effects.events ?? []);
  return {
    since_crossing: since, through_crossing: now, count: rows.length, rows,
    ...(effects.readable === false ? { unavailable: effects.reason ?? "the docket store could not be read — that is not the same as nothing refused" } : {}),
  };
}

// ── MY-MARKS' `locked` (bug post #4014) ───────────────────────────────────
//
// kogane, 2026-10-19, the bug post's own kept record: "Expected: the bare read
// shows the bowl on some shelf while it is locked and waiting for its
// settlement. … The bowl was on no shelf."
//
// A claim the candle has ruled for is `locked`, and it stays `locked` for good:
// the status set has no `carried` (world2/schema 001, 007), so a claim a
// settlement carried long ago is still `locked` in the store. The overlay
// behind drafts and docket reads only draft and pending (guard-reads.mjs §
// LIVE_STATUSES, a constant the write-path guards read too), so a locked claim
// never reached my-marks at all. The shelf is derived the way `refused` is, and
// for the same reason: the doorstep's `outcomes` already say "the candle ruled
// for it" from these events, and one question must not have two derivations.
//
// RULED (Wright, 2026-11-02 00:4x EST, on postmark-office#839, quoted):
//   · "B: locked rows come from claim effects, the way `refused` does. Add
//      `lockedRowsFrom(events, canonIds)` beside `refusedRowsFrom`, derived from
//      `readClaimEffects` over the same two-crossing window, skipping slugless
//      rows, and shared by both doors. `LIVE_STATUSES` and the overlay reader
//      stay as they are, since the write-path guards read the same constant."
//   · "'Not yet carried' is canon-absence, the 1.0 focused read's own rule,
//      inside that two-crossing bound."
//   · "`held_review` waits for its own ruling. It isn't on this shelf."
//
// CANON-ABSENCE IS `mark-receipt.mjs § receiptFrom`'s own order: "1 · PUBLISHED.
// Canon holds it, so the settlement ruled and the answer is a fact about the
// world, whatever the docket says about the claim behind it" comes first, and
// only then does a locked row say `locked`. So a locked claim whose mark canon
// holds is `published`'s, and the shelf never lists it.
//
// WHAT THE RULING LEAVES, NAMED (on 1.0 none of it is new behaviour; where the twin differs, it says so):
//   · a locked AMEND of a mark canon already holds is not on the shelf on 1.0
//     (canon holds the id); it was invisible before and still is. That is 1.0's
//     (canon-absence); the twin (world2-serve.mjs § world2MyMarks, POS-865) hands
//     this function only the marks it calls CARRIED, by the receipt's window rule
//     on the NEWEST lock (`marks.locked_window` beyond the newest window a
//     settlement closed), so a carried mark whose amend no settlement has carried
//     yet is not in that canon: it is on the shelf (and off `published`) there
//     until the amend is carried. The two callers differ here, by the ruling.
//   · the two-crossing window is this function's, for both callers: a locked
//     claim no settlement has carried, older than the window, is on no shelf (on
//     the twin it is also off `published`, while a settlement is stalled).
//   · locked rows use the same closed window and write-down as the focused receipt.
//   · a mark that is also on `docket` (an amend put forward over a locked
//     claim) or in `backed` (it carries stamps) is listed on both shelves; each
//     shelf is true of a different claim, and none of the existing lists
//     excludes the others but `published`.

/**
 * What a locked claim's row says: the focused read's own sentence, TAKEN FROM
 * `receiptFrom` (its `locked` branch) and not copied beside it, so a change to
 * that sentence changes this one and the two reads cannot tell it two ways.
 * A window the event does not carry reads "?"; `receiptFrom`
 * would print "null".
 */
const lockedSays = (mark, window, facts) => receiptFrom({ ...facts, id: mark, claims: [{ slug: mark, status: "locked", window_id: window ?? "?" }] }).says;

/**
 * The household's own `claim-locked` events that no settlement has carried, as
 * my-marks rows, one per mark. Pure.
 *
 * `events` are `claimEffectsFrom`'s, which already skip a slugless claim (it
 * names no mark; `test/slugless-claims.test.mjs` binds that), kept here to
 * `claim-locked` and to `yours` (a portfolio is what the household authored,
 * not what was laid on its ground — `refusedRowsFrom`'s rule). `canonIds` is
 * the ids canon holds: a mark in it has been carried.
 *
 * ONE ROW PER MARK, THE NEWEST RULING DECIDING — `receiptFrom`'s own rule ("the
 * newest row the store holds for this slug decides the tense; older rows are its
 * history"). A mark locked, then amended and locked again before either was
 * carried is one mark on one shelf, at the later candle.
 *
 * The row is `id`-keyed like every other shelf's (`markPage` names what it
 * withholds by `id`) and carries no position, body or kind: the events do not
 * (that is the cost of deriving it as `refused` is derived). `locked_at`, not
 * `at`: on a mark row `at` is the mark's place on the grid.
 */
export function lockedRowsFrom(events = [], canonIds = new Set(), facts = {}) {
  const carried = canonIds instanceof Set ? canonIds : new Set(canonIds);
  const newest = new Map();
  for (const e of events) {
    if (e.kind !== "claim-locked" || !e.yours || !e.mark) continue;
    if (carried.has(e.mark)) continue;
    const had = newest.get(e.mark);
    if (!had || String(e.at ?? "") >= String(had.at ?? "")) newest.set(e.mark, e);
  }
  return [...newest.values()]
    .map((e) => ({
      id: e.mark,
      by: String(e.mark).split("/")[0],
      window: e.window ?? null,
      locked_at: e.at ?? null,
      says: lockedSays(e.mark, e.window, facts),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The household's own claims the candle locked in the last two crossings and
 * that canon does not hold yet. `readable: false` is carried as `unavailable`,
 * never as an empty list: "nothing is waiting" and "the docket could not be
 * read" are different sentences (`myMarksRefused`'s rule, for the same store).
 *
 * The window is `myMarksRefused`'s (`RULINGS_SINCE_CROSSINGS`), so the two
 * blocks speak of the same two crossings. Both my-marks doors call this one
 * function, handed their own roster and their own canon.
 *
 * AND A MARK THE LAST SETTLEMENT'S SEAL HOLDS, WHENEVER IT LOCKED (POS-1776): it stands and is not in the World, so a mark that waits longer
 * than those crossings was on no list of its household's at all. The seal's own held list names it (locked-receipt-facts.mjs § sealHeldOf).
 */
export async function myMarksLocked(handles = [], { key = null, nowMs = Date.now(), canonIds = new Set(), facts = null } = {}) {
  const through = currentCrossing(nowMs);
  const from = Math.max(0, through - RULINGS_SINCE_CROSSINGS);
  const effects = await readClaimEffects({ key, handles: [...handles], sinceCrossing: from, nowCrossing: through });
  const events = [...(effects.events ?? [])];
  facts ??= await lockedReceiptFacts();
  const mine = new Set(handles);
  for (const h of facts.held_path_collision ?? [])
    if (h.sealed && h.locked_window != null && mine.has(String(h.id).split("/")[0])) events.push({ kind: "claim-locked", yours: true, mark: h.id, window: h.locked_window });
  const rows = lockedRowsFrom(events, canonIds, facts);
  return {
    since_crossing: from, through_crossing: through, count: rows.length, rows,
    ...(effects.readable === false ? { unavailable: effects.reason ?? "the docket store could not be read — that is not the same as nothing waiting to be carried" } : {}),
  };
}

/** The published/refused rows a crossing produced, as headlines. Pure. */
export function headlinesFrom({ rows = [], cap = 3 } = {}) {
  const locked = [], refused = [];
  for (const row of rows) {
    // The same slugless-claim guard as `claimEffectsFrom`, and it is needed
    // HERE too rather than only there: `claimRowsDecidedSince` selects on
    // `status IN ('locked','refused')` and the six real slugless rows on prod
    // are all `locked`, so every one of them reaches this loop. Without this a
    // headline would read "7 marks published at the last crossing" counting
    // rows that name no mark, with `marks: [null, …]` under it.
    if (!row.slug) continue;
    if (row.status === "locked") locked.push(row.slug);
    else if (row.status === "refused") refused.push(row.slug);
  }
  const out = [];
  // ONE HEADLINE PER OUTCOME, not one per mark: this shelf is fixed-size by
  // construction ("nothing here grows with how long you were gone"), and a
  // published-five-marks crossing must not eat a resident's whole window.
  if (locked.length) out.push({
    id: "the-crossing/published", title: `${locked.length} mark${locked.length === 1 ? "" : "s"} published at the last crossing`,
    marks: locked.slice(0, 5), more: Math.max(0, locked.length - 5),
    read: 'world { mark: "<by>/<slug>" } opens any of them, with its receipt',
  });
  if (refused.length) out.push({
    id: "the-crossing/refused", title: `${refused.length} mark${refused.length === 1 ? "" : "s"} refused at the last crossing`,
    marks: refused.slice(0, 5), more: Math.max(0, refused.length - 5),
    read: 'world { mark: "<by>/<slug>" } says which of held · contested · unbacked · malformed · quarantined · unpublished',
  });
  return out.slice(0, cap);
}

/**
 * The reader. `{ readable, rows, reason? }` — an unreadable docket says so,
 * because an empty headline list is exactly what the walk read as "the town has
 * no news", and the two must not look alike.
 */
export async function readHeadlines({ sinceCrossing, cap = 3 } = {}) {
  try {
    const { world2Enabled } = await import("./world2-acts.mjs");
    if (!world2Enabled()) return { readable: true, rows: [], store: "none" };
  } catch {
    return { readable: false, rows: [], reason: "the office could not decide whether a docket store is configured" };
  }
  try {
    const { CROSSING_EPOCH_UTC, CROSSING_MS } = await import("./crossings.mjs");
    const since = new Date(CROSSING_EPOCH_UTC + Math.max(0, sinceCrossing) * CROSSING_MS).toISOString();
    const { claimRowsDecidedSince } = await import("./world2-claims.mjs");
    const rows = await claimRowsDecidedSince(since);
    return { readable: true, store: "docket", rows: headlinesFrom({ rows, cap }) };
  } catch (e) {
    return { readable: false, rows: [], reason: `the crossing's own published/refused list could not be read (${plainReason(e, "record", "the crossing's published/refused list")})` };
  }
}
