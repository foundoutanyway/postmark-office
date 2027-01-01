#!/usr/bin/env node
// settlement-printout.mjs — THE SETTLEMENT PRINTS ITSELF (POS-1025, the office half of POS-365).
//
//   node world2/tools/settlement-printout.mjs print  --world <clone at main> --window <W> [--since-window <W0>] [--town-repo <town clone>] [--dry-run]
//   node world2/tools/settlement-printout.mjs tag    --world <clone> --window <W> --commit <sha> [--dry-run]
//   node world2/tools/settlement-printout.mjs record --window <W> --commit <sha>
//
//   env: WORLD2_CLEARING_URL = postgres://clearing_job:… (reads the seal; `record` calls record_printout)
//        TOWN_CLONE = the town clone S's cleared fold reads, when S has ground welcomes (POS-1629; --town-repo wins, default the
//        office's town-clone/, as settlement-auto.sh's)
//
// EXIT CODES: 0 done (or already done, the same) · 1 REFUSED, with the reason as a JSON body on stdout
//             · 2 a bad argument or a missing credential.
//
// ── THE RULINGS ─────────────────────────────────────────────────────────────
//
// Darko, 2026-11-13 09:08 EST, POS-365/a "Printout only": git becomes a printout of each settlement; the
// settlement cuts its own tag. 15:1x EST, POS-1025/a "Every settlement": every seal gets a number, a retry
// keeps it, a settlement never printed leaves a gap, the tag is cut only once the printout succeeds, and old
// tags are never rewritten. POS-1025/c "Report only": what publishes is decided inside the settlement and
// stays fixed; after the seal the checks only raise alarms.
//
// ── WHAT IT PRINTS: THE SEALED SNAPSHOT, AS A DELTA ON THE LAST PRINTOUT ────
//
// The clearing decided everything before its seal (clearing-job.mjs, step 7.5 the last of it). So this
// judges nothing. It reads two sealed snapshots, the one being printed (S) and the last one printed (P),
// and applies their difference to world main, which is P's printout:
//
//   a mark whose sealed version differs (or is new)  rendered from S's version row by the write-down's own
//                                                    planner (store-writedown.mjs § planStoreWriteDown:
//                                                    Gate A filing, the one framer, `markRecord`), FILED
//                                                    under the house S's sealed register names for its
//                                                    owner, never today's `marks` row (§ sealedHouseOf)
//   a mark in P and not in S                        its file removed, and every seat left holding no
//                                                    standing mark with it (the sweep's husk rule)
//   every other standing mark                        re-framed only when its frame changed, by the world's
//                                                    own verb (tools/reparent-keep-world.mjs §
//                                                    keepWorldAcross), so a structural edit moves nothing
//   WORLD/settlement-publications.json               the registry AS SEALED at S's window (095), written
//                                                    over the last printout's file: kept rows keep their
//                                                    bytes and place, removed rows go, printed rows are set
//   WORLD/ground-welcomes.json                       the complete effective welcome relation of the printed tree
//                                                    (POS-1629, World POS-1628): `{ thing, ground }` pairs and
//                                                    nothing else, the printed records' authored welcomes after
//                                                    the office's own merge of S's lines (ground-welcome.mjs §
//                                                    consentLines over S's cleared fold, with S's words; §
//                                                    withWelcomes), encoded by the World's pinned encoder BEFORE
//                                                    the fold; every printout writes it, `[]` when the tree has
//                                                    no welcome (§ writeSealedGroundWelcomes)
//   the derived files                                the world's own fold (tools/marks-fold.mjs --stakes
//                                                    --printout-frame), over the store's stakes at S's town sha,
//                                                    bound to this working tree as its own frame
//
// A delta and not a whole-tree render, on purpose (Rivet's disposition 4): a mark no settlement touches
// keeps the bytes it has, authored town files and non-mark files (README, SCHEMA, CREDITS) included, and a
// whole render would rewrite hundreds of files by field order alone. The town's own (non-law) marks print
// like any other when their sealed version changes (the operator repair, POS-1025/b); a change that only
// moves the hands prints over the town's own bytes (store-writedown.mjs § handOffPrint). Class and law marks
// are not in `marks` at all: law-ingest stays their writer.
//
// ONE MARK IT CANNOT PLACE never stops the rest: it is left out, as it stands on main, and named (§ ONE MARK NEVER STOPS THE TOWN).
//
// WHAT IT REFUSES WHOLE, rather than decide after the seal:
//   · a settlement older than one already printed: a stale replay never moves canon backwards.
//   · a seal before 095 (no number), or no last printout to measure from (the cutover names one).
//   · the seal's ground welcomes, when they cannot be read off S (ground-welcomes-unread), or when one names a mark the printed
//     tree does not hold and nothing on record says why (ground-welcomes-unbound). One whose mark is held back by name is left out alone.
//
// It commits on the clone (`settlement: S<n> printout …`, the subject return-past-takes and POS-614 read)
// and never pushes: the crossing pushes, then `tag`, then `record`.
//
// ── THE TAG AND THE RECORD ──────────────────────────────────────────────────
//
// `tag` cuts the annotated `settlement/S<n>` at the printout commit, naming the number, the window, the
// snapshot and its digest (and `Town <sha>`, the line snapshot-backfill reads). Idempotent: a tag already on
// that commit with that digest is done; one anywhere else is REFUSED, never moved (old tags are never
// rewritten). `record` hands the printout's sha to the store (095 § record_printout), which keeps it once
// and moves the `world-marks` head only for the highest printed settlement.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { filingOccupantId, planStoreWriteDown, normalizeMark, handOffPrint, sketchbookNameFor, wallRegistryAt, FoldInputRefusal } from "../../src/store-writedown.mjs";
import { isNestedFiling, marksBeneathAt } from "../../src/world-journal.mjs";
import { noteHouseIn } from "../../src/households.mjs";
import { fileFramer } from "../../src/world-drain.mjs";
import { renderedMark } from "./mark-render.mjs";
import { DERIVED as RECORD_DERIVED, fmtVal, plain } from "../../src/mark-record.mjs";
import { snapshotHeader, snapshotRows, snapshotRegisterRows, registerOfVersions, firstClaimedBySlug, canonicalJson } from "../../src/world-snapshot.mjs";
import { keyOfSlug, resolveHouse } from "../../src/household-deriver.mjs";
import { TOWN_CLAIMANT, TOWN_HOUSEHOLD_BY_NAME } from "./materialize.mjs";
import { stakesFromStore } from "./fold-input.mjs";
import { withWelcomes } from "../../src/ground-welcome.mjs";

export const REGISTRY_REL = "WORLD/settlement-publications.json";
export const MARKS_REL = "WORLD/marks";
/** What the world's fold writes beside the marks (the sweep's own list). */
export const STATE_REL = "WORLD/world-state.json";
export const DERIVED = Object.freeze([STATE_REL, "WORLD/INDEX.md", "WORLD/region-outsiders.json", "WORLD/region-outsiders.md", "WORLD/containment.json"]);
export const TAG_PREFIX = "settlement/S";
const TOWN = "the-town";
const isTheTown = (household, by) => by === TOWN || String(household ?? "") === TOWN || String(household ?? "").endsWith(`:${TOWN}`);

const git = (repo, args, opts = {}) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "pipe"], ...opts });

export class PrintoutRefusal extends Error {
  constructor(reason, detail, fields = {}) { super(`${reason}: ${detail}`); this.reason = reason; this.detail = detail; Object.assign(this, fields); }
}

// ── the store half ──────────────────────────────────────────────────────────

/** S, the snapshot this window sealed, and P, the last one printed before it (or the cutover's named base). */
export async function printoutPair(q, { window, sinceWindow = null, dryRun = false }) {
  // A DRY crossing pays nothing, so it seals nothing (settlement-seal.mjs): it rehearses over the header the window's decision saved
  // (095 § 4), which is exactly what the seal will copy. A real printout prints only a seal.
  const S = await snapshotHeader({ query: q }, { window }) ?? (dryRun ? await savedHeaderOf(q, window) : null);
  if (!S) throw new PrintoutRefusal("no-seal", `window ${window} has no sealed snapshot`);
  if (S.sealed_settlement == null)
    throw new PrintoutRefusal("sealed-before-095", `window ${window} was sealed with no settlement number (before 095): the settlement does not print it`);
  const { rows: [newer] } = await q(
    "SELECT sealed_settlement, window_id, printout_sha FROM world_snapshots WHERE printout_sha IS NOT NULL AND sealed_settlement > $1 ORDER BY sealed_settlement DESC LIMIT 1",
    [S.sealed_settlement]);
  if (newer)
    throw new PrintoutRefusal("stale-replay",
      `S${S.sealed_settlement} (window ${window}) is older than S${newer.sealed_settlement}, already printed at ${String(newer.printout_sha).slice(0, 12)}: a stale replay never moves canon backwards, so S${S.sealed_settlement} stays unprinted (the ruled gap)`);
  let P = null;
  if (sinceWindow != null) {
    // THE CUTOVER'S BASE IS NAMED ONCE. Left in a unit's environment past the first printout, it would quietly
    // measure every later settlement from the cutover; refused by name instead, so the alarm says to remove it.
    const { rows: [printed] } = await q(
      "SELECT sealed_settlement, window_id FROM world_snapshots WHERE printout_sha IS NOT NULL ORDER BY sealed_settlement DESC LIMIT 1");
    if (printed)
      throw new PrintoutRefusal("since-window-after-cutover",
        `--since-window ${sinceWindow} names the cutover's base, and S${printed.sealed_settlement} (window ${printed.window_id}) is already printed: every printout since measures from the last one. Remove SETTLEMENT_SINCE_WINDOW from the unit's environment; nothing was printed`);
    P = await snapshotHeader({ query: q }, { window: sinceWindow });
    if (!P) throw new PrintoutRefusal("no-base", `--since-window ${sinceWindow} has no sealed snapshot`);
  } else {
    const { rows: [p] } = await q(
      "SELECT * FROM world_snapshots WHERE printout_sha IS NOT NULL AND sealed_settlement < $1 ORDER BY sealed_settlement DESC LIMIT 1", [S.sealed_settlement]);
    P = p ?? null;
    if (!P) throw new PrintoutRefusal("no-base",
      `nothing has been printed before S${S.sealed_settlement}: the first printout measures from the snapshot the last sweep crossed (the cutover names it, --since-window)`);
  }
  return { S, P };
}

/** A window's saved decision (095 § 4) in a header's shape, `saved: true` and no id: what its seal will say, for a dry rehearsal. */
async function savedHeaderOf(q, window) {
  const { rows: [d] } = await q("SELECT window_id, settlement, header, decided_at FROM settlement_decisions WHERE window_id = $1", [window]);
  return d ? savedHeader(d) : null;
}

/** A saved decision row (window_id, settlement, header, decided_at) as the header the dry printout rehearses and its seal will copy. PURE. Also the settlement preflight's frozen header (POS-1292). */
export function savedHeader(d) {
  const h = typeof d.header === "string" ? JSON.parse(d.header) : d.header;
  return { ...h, id: null, window_id: Number(d.window_id), sealed_settlement: Number(d.settlement), taken_at: d.decided_at,
    stance_through: h.stance_through == null ? null : String(h.stance_through), printout_sha: null, saved: true };
}

/** The registry AS SEALED at window W (095): every row holding at W, by slug. */
export async function registryAt(q, window) {
  const { rows } = await q(
    `SELECT slug, class, stale, ord, from_window FROM settlement_publications
      WHERE from_window <= $1 AND (to_window IS NULL OR to_window > $1) ORDER BY ord`, [window]);
  return new Map(rows.map((r) => [r.slug, { class: r.class, stale: r.stale, ord: Number(r.ord), from_window: Number(r.from_window) }]));
}

/** The seal's held list (095 `held`) as a set of slugs: the standing marks that settlement decided not to publish. PURE. */
export function heldSlugsOf(header) {
  const v = typeof header?.held === "string" ? JSON.parse(header.held) : header?.held;
  return new Set(Array.isArray(v) ? v.map((e) => String(e.slug)) : []);
}

/**
 * WHAT THIS PRINTOUT WRITES AND REMOVES, given the two seals' held lists (095; POS-1025). PURE. The sealed delta (§ deltaOf), less
 * every mark S holds (it is not written: the seal decided it does not publish), plus every mark P held that S does not (P's printout
 * never wrote it, so P's sealed version is not what main holds: it is printed now, changed or not). A removal is the sealed one,
 * whatever either held: a mark that leaves the World leaves main too, where main has it.
 */
export function printedDelta(pRows, sRows, { sHeld = new Set(), pHeld = new Set() } = {}) {
  const { changed, removed } = deltaOf(pRows, sRows);
  const inS = new Set(sRows.map((r) => r.slug));
  const released = [...pHeld].filter((slug) => inS.has(slug) && !sHeld.has(slug));
  return { changed: [...new Set([...changed, ...released])].filter((slug) => !sHeld.has(slug)).sort(), removed };
}

/** The delta between two sealed lists: `changed` (new or a different version) and `removed`, by slug, sorted. PURE. */
export function deltaOf(pRows, sRows) {
  const before = new Map(pRows.map((r) => [r.slug, r.digest]));
  const after = new Map(sRows.map((r) => [r.slug, r.digest]));
  const changed = [...after].filter(([slug, d]) => before.get(slug) !== d).map(([slug]) => slug).sort();
  const removed = [...before.keys()].filter((slug) => !after.has(slug)).sort();
  return { changed, removed };
}

/**
 * WHERE A MARK IS FILED, FROM THE SEAL (the review of #1022, Rivet's fix 2). The household names the printed path
 * and the registry's `household`, so it is read where the seal keeps it, never from today's `marks` rows: a print
 * delayed past a household change must render the tree its seal did. A mark's household is materialize.mjs §
 * ownerHouseholdFor's answer for its owner (`hh:<slug>`, the town's `solo:the-town` by name), and both of its
 * inputs are sealed: the owner in the version row (054), the register in the snapshot's register (064). So the
 * same deriver runs over the sealed register. A seal with no register, or an owner it names no house for, refuses
 * by name; nothing falls back to the live table.
 *
 * THE ONE PLACE THIS CAN DIFFER FROM THE LIVE COLUMN AT THE SEAL: `marks.household` is computed when a mark is
 * materialized, so a mark changed in an earlier, unprinted window whose owner then moved house before this seal
 * stands in the live column under its old house and is filed here under the house the seal names. The seal does not
 * keep `marks.household` itself; this is the sealed answer, and the receipt says so (`filed_from`).
 */
async function sealedHouseOf(q, S, { needed = true } = {}) {
  let sealed = null;
  try { sealed = await sealedRegisterOf(q, S); } catch (e) { if (needed) throw e; }   // a printout with nothing to file never asks it
  const { registry, pins } = sealed ?? { registry: null, pins: {} };
  return (owner) => {
    const handle = String(owner ?? "").trim();
    if (handle === TOWN_CLAIMANT) return TOWN_HOUSEHOLD_BY_NAME;
    const key = keyOfSlug(resolveHouse(handle, registry, pins).slug);
    if (!key)
      throw new PrintoutRefusal("no-sealed-household",
        `the register sealed with S${S.sealed_settlement} names no house for ${JSON.stringify(handle)}, so its mark has nowhere the seal files it: it was not printed`);
    return key;
  };
}

/** S's sealed register (064) as `{ registry, pins }`, or a refusal by name: the one read sealedHouseOf and the note-folder rule share. */
async function sealedRegisterOf(q, S) {
  if (!S.register_digest)
    throw new PrintoutRefusal("sealed-without-register",
      `S${S.sealed_settlement} (window ${S.window_id}) carries no sealed register (064), so where its marks are filed cannot be read from the seal; nothing was printed`);
  const rows = await snapshotRegisterRows({ query: q }, S.register_digest);
  const lost = rows.filter((r) => r.row == null).map((r) => r.key);
  if (!rows.length || lost.length)
    throw new PrintoutRefusal("sealed-register-unreadable",
      `S${S.sealed_settlement}'s sealed register ${rows.length ? `is missing ${lost.length} version(s) (first: ${lost.slice(0, 3).join(", ")})` : "holds no rows"}; nothing was printed`);
  const register = await registerOfVersions(rows), { registry, pins } = register;
  // a register that knows none of its own residents answers for nobody: that is the whole's, never each mark's
  const residents = Object.values(registry.households ?? {}).flatMap((h) => h?.residents ?? []);
  if (!residents.some((r) => keyOfSlug(resolveHouse(String(r), registry, pins).slug)))
    throw new PrintoutRefusal("sealed-register-unreadable", `S${S.sealed_settlement}'s sealed register names no house for any of its own ${residents.length} resident(s); nothing was printed`);
  return register;
}

/** The window whose seal first carried each changed version: when it was locked, as the seals record it. */
async function firstSealedWindows(q, S, versions) {
  if (!versions.length) return new Map();
  const { rows } = await q(
    `SELECT l.slug, min(s.window_id) AS window_id
       FROM world_snapshots s JOIN world_snapshot_marks l ON l.marks_digest = s.marks_digest
      WHERE s.window_id <= $1 AND (l.slug, l.digest) IN (SELECT * FROM unnest($2::text[], $3::text[]))
      GROUP BY l.slug`,
    [S.window_id, versions.map((v) => v.slug), versions.map((v) => v.digest)]);
  return new Map(rows.map((r) => [r.slug, Number(r.window_id)]));
}

/**
 * THE MARKS WHOSE PLACE HANDS GAVE THEM (POS-2044), of `slugs`: those whose last change of place, as the locked claims up to S's window record
 * it, is one the clearing wrote from a hold act (hold-through.mjs: `_held_through`). A later amendment of the words keeps the place, and one
 * that says a place of its own takes it back: then the place is its author's word again. A mark carried along when the mark around it moved
 * (`_carried_by`, clearing-job.mjs § 6.1) got its new numbers from that move, which is nobody's word about it: such a claim is never the last
 * change of place, and the ones after it are still compared with where it left the mark. The clearing writes the carry and then the hands in
 * one transaction, at one `submitted_at`: the hands are the later, and name the later hold act (a carried mark keeps the one its place came
 * from). A locked claim is never rewritten, so this reads S's past, not today.
 */
async function setDownByHand(q, S, slugs) {
  if (!slugs.length) return new Set();
  const { rows } = await q(
    `WITH said AS (
       SELECT slug, window_id, submitted_at, geometry->'at' AS at, data->'_held_through' AS through, data ? '_held_through' AS by_hand,
              data ? '_carried_by' AND NOT data ? '_held_through' AS carried,
              lag(geometry->'at') OVER (PARTITION BY slug ORDER BY window_id, submitted_at, data->'_held_through' NULLS FIRST) AS was
         FROM claims WHERE status = 'locked' AND window_id <= $1 AND slug = ANY($2::text[])),
     placed AS (SELECT DISTINCT ON (slug) slug, at, by_hand FROM said WHERE at IS DISTINCT FROM was AND NOT carried
                 ORDER BY slug, window_id DESC, submitted_at DESC, through DESC NULLS LAST)
     SELECT slug FROM placed WHERE by_hand AND at IS NOT NULL`, [S.window_id, slugs]);
  return new Set(rows.map((r) => r.slug));
}

/**
 * A TOWN MARK'S OWN FILE IS THE TOWN'S WORD WHERE NO ACT HAS SPOKEN SINCE (POS-2050, B). PURE.
 *
 * The town writes its own marks in the World's repository, and nothing carries that edit into the store (the marks ingest was retired
 * at the paired cutover, DEPLOY.md). So when such a mark is printed again for another reason (a carry, a change of standing, a partial
 * amendment the door filled in from the store's older words, a repair), rendering it whole from S's row put the older words back over
 * the file's, and nothing said so. The boundary is the one this printout already stands on: P, the last printed settlement. A field
 * whose value in S's row is the same as in P's was changed by no act since, so the file's value stands; a field an act changed since P
 * is the act's, and prints as it always did. Never a date.
 *
 * Only the authored fields and the words are weighed. What the store keeps is S's whatever the file says: the kind and the maker, the
 * standing (`tier`), the place (`at`, `extent`, `points`, `coords`), the hands (`held_by`, `owned_by`), what the store derives
 * (mark-record.mjs § DERIVED) and the parser's own `_` keys. So the write-down still renders, frames and files the row as before.
 *
 * `{ row, fields }`, S's row with the file's values in it and the fields that took them, or null when nothing differs, when P held no
 * row for it, or when the file is not one the World's reader reads whole (it names what it would lose: then the row prints as before).
 */
const TOWN_EDIT_STORE_KEYS = new Set(["kind", "by", "owner", "tier", "household", "at", "extent", "points", "coords", "held_by", "owned_by", "claimed_at", "footprints"]);
const RECORD_DERIVED_SET = new Set(RECORD_DERIVED);
export function townEditKept(sRow, pRow, canonText, { parseRecord, lossyValues, file = "mark.md" }) {
  if (!sRow || !pRow || canonText == null) return null;
  if (lossyValues(canonText).length) return null;
  let fm;
  try { fm = parseRecord(canonText, file); } catch { return null; }
  const { body: fileBody, ...fileFields } = fm;
  const same = (a, b) => canonicalJson(a ?? null) === canonicalJson(b ?? null);
  const s = sRow.data ?? {}, p = pRow.data ?? {};
  const authored = (k) => !k.startsWith("_") && !TOWN_EDIT_STORE_KEYS.has(k) && !RECORD_DERIVED_SET.has(k);
  const data = { ...s }, fields = [];
  for (const k of new Set([...Object.keys(s), ...Object.keys(p), ...Object.keys(fileFields)])) {
    if (!authored(k) || !same(s[k], p[k]) || same(s[k], fileFields[k])) continue;   // the store's, an act's since P, or already the file's
    if (fileFields[k] === undefined) delete data[k]; else data[k] = fileFields[k];
    fields.push(k);
  }
  let body = sRow.body;
  if ((sRow.body ?? "") === (pRow.body ?? "") && String(sRow.body ?? "").trim() !== fileBody) { body = fileBody; fields.push("body"); }
  return fields.length ? { row: { ...sRow, data, body }, fields: fields.sort() } : null;
}

/** The write-down's mark entries for the changed slugs, rendered and FILED from S alone (never the live table). */
async function entriesOf(q, S, sRows, changed, { houseOf, mayWait, townFile = null }) {
  const noHouse = [];
  if (!changed.length) return { entries: [], noHouse };
  const want = new Set(changed);
  const versions = sRows.filter((r) => want.has(r.slug)).map((r) => ({ slug: r.slug, digest: r.digest, row: JSON.parse(r.row) }));
  const sealedIn = await firstSealedWindows(q, S, versions);
  const first = await firstClaimedBySlug({ query: q }, versions.filter((v) => v.row.kind === "parcel").map((v) => v.slug));
  const setDown = await setDownByHand(q, S, versions.map((v) => v.slug));
  // a refusal here is that one mark's, and every one is named at once (§ ONE MARK NEVER STOPS THE TOWN)
  const entries = eachMark(versions, ({ slug }) => slug, ({ slug, row: sealed }) => {
    let household, row = sealed;
    try { household = houseOf(row.owner); }
    catch (e) {   // POS-1776: a returning mark whose owner is on no household's list any more waits, and what hangs on it; any other is left out
      if (e?.reason !== "no-sealed-household" || !mayWait(slug)) throw e;
      noHouse.push({ id: slug, by: row.owner, slug: slug.slice(slug.indexOf("/") + 1), household: null, locked_window: sealedIn.get(slug) ?? null, path: null, held_by_filing_of: null, crossing_output: "no-sealed-household" });
      return null;
    }
    // POS-2050: a town mark keeps the fields its file says where no act has spoken since the last printout (§ townEditKept)
    if (townFile && isTheTown(household, row.owner)) row = townFile(slug, row) ?? row;
    return { slug, set_down: setDown.has(slug), kind: row.kind, by: row.owner, household,
      locked_window: sealedIn.get(slug) ?? null,
      founder_commit: row.data?.founder_commit ?? null,
      ...renderedMark({ ...row, first_claimed: first.get(slug) ?? null, first_claim_submitted_at: null }) };
  }, ({ row }) => row.owner).filter(Boolean);
  return { entries, noHouse };
}

// ── ONE MARK NEVER STOPS THE TOWN ───────────────────────────────────────────
//
// A settlement that is sealed prints. When one mark cannot be placed, that mark is left out, as it stands on main, and the rest is printed.
// A refusal that one mark causes names it (`each`: its slug, its reason, its cause); printSettlement adds it to those left out and composes the
// printout again, from a clean tree. A refusal with no `each` is about the whole (no seal, no base, a stale replay, the World's own fold), and still stops it. So does
// any error that is no refusal, in the steps done mark by mark too: if a fault of ours left every mark out, nobody would notice.
//
// A CEILING, BY CAUSES (Wright, 2027-01-01). One cause can hold many marks: a household's name, a mark whose place everything filed in it was
// measured by. Many causes at once are no longer about marks: with more than MAX_CAUSES new ones the whole stops and says so. What already waited
// from an earlier settlement doesn't count, or old cases would stop the town one day. Each step names all its refusals at once, so a printout is
// composed again once for a step, not once for a mark.
//
// WHAT WAS LEFT OUT IS NOT LOST, and neither is a mark the write-down held back (`plan.held`). The printout's commit names it (`Left-out: <slug>`), and every later printout asks for it again until one
// carries it and says so (`Back-in: <slug>`). The record is on main, beside the file that did not change; the seal stays as it was sealed.

/** Runs `fn` for one mark: a refusal in it is that mark's. Any other error is nobody's word about a mark, but a fault of ours, and stops the whole. */
function oneMarks(slug, fn, from = slug) {
  try { return fn(); } catch (e) {
    if (!(e instanceof PrintoutRefusal || e instanceof FoldInputRefusal)) throw e;
    throw leaveOut([{ id: slug, reason: e.reason, detail: e.detail, cause: `${e.reason}: ${e.from ?? from}` }]);
  }
}

/** The refusal of these marks, each with its reason and its cause. */
const leaveOut = (each) => new PrintoutRefusal(each[0].reason, each[0].detail, { each });

/** `fn` for each of them, and every refusal among them at once. */
function eachMark(list, idOf, fn, fromOf = idOf) {
  const done = [], refused = [];
  for (const x of list) try { done.push(oneMarks(idOf(x), () => fn(x), fromOf(x))); } catch (e) { if (!e.each) throw e; refused.push(...e.each); }
  if (refused.length) throw leaveOut(refused);
  return done;
}

export const MAX_CAUSES = 10;

/** The marks an earlier printout on main left out and no later one carried. Newest word wins. PURE over the log's text. */
export function leftOutOf(log) {
  const said = new Map();
  for (const body of String(log ?? "").split("\0")) {
    if (!/^\s*settlement: S\d+ printout /.test(body)) continue;
    for (const m of body.matchAll(/^(Left-out|Back-in): (\S+)$/gm)) if (!said.has(m[2])) said.set(m[2], m[1] === "Left-out");
  }
  return [...said].filter(([, out]) => out).map(([slug]) => slug).sort();
}
const printoutLog = (world) => git(world, ["log", "-n", "2000", "--format=%B%x00", "HEAD"]);
const leftOutOnMain = (world) => leftOutOf(printoutLog(world));

/** For how many printouts in a row, up to the newest, each mark has waited. PURE over the log's text. */
export function waitedOf(log) {
  const waited = new Map();
  let still = null;
  for (const body of String(log ?? "").split("\0")) {
    if (!/^\s*settlement: S\d+ printout /.test(body)) continue;
    const here = new Set([...body.matchAll(/^Left-out: (\S+)$/gm)].map((m) => m[1]));
    still = still === null ? here : new Set([...still].filter((id) => here.has(id)));
    if (!still.size) break;
    for (const id of still) waited.set(id, (waited.get(id) ?? 0) + 1);
  }
  return waited;
}

/** The marks left out, for the receipt: each with the window its change was locked at (null for one that was leaving), which its maker's receipt reads. */
async function leftOutRows(q, S, sRows, leftOut) {
  const lockedAt = await firstSealedWindows(q, S, sRows.filter((r) => leftOut.has(r.slug)).map((r) => ({ slug: r.slug, digest: r.digest })));
  return [...leftOut.values()].map(({ cause: _cause, ...m }) => ({ ...m, locked_window: lockedAt.get(m.id) ?? null }));
}

/**
 * WHOSE CHANGE MOVED THE FRAME under a kept mark the World cannot write again (reparent-keep-world.mjs § ReframeRefusal): the mark it was
 * measured from, when this settlement takes its place away; else the mark it would be measured from now. PURE. `[]` when neither changed here.
 */
export function framesToLeaveOut(refused, changes) {
  return [...new Set((refused ?? []).map((r) => [r.id, r.frame_from, r.frame_to].find((id) => id && changes.has(id))).filter(Boolean))];
}

/**
 * THE FRAMES BEHIND A REFUSAL OF THE WORLD'S VERB, whatever it says: of the marks it names, by their id where it names no frame; and where that leads
 * to nothing, of every kept mark that isn't where it stood. So a mark that leaves can always be left out, and none stops the whole.
 */
export function framesBehind(rows, before, now, changes) {
  const framed = (id) => ({ id, frame_from: before.get(id)?.frame ?? null, frame_to: now.get(id)?.frame ?? null });
  const named = framesToLeaveOut(rows.map((r) => (r.frame_from || r.frame_to ? r : framed(r.id))), changes);
  if (named.length) return named;
  const xy = (p) => (Array.isArray(p) ? p : [p?.x, p?.y]), close = (a, b) => Math.hypot(xy(a)[0] - xy(b)[0], xy(a)[1] - xy(b)[1]) < CLOSE;
  const moved = [...before.values()].filter((w) => { const is = now.get(w.id); return w.at && !(close(is?.at, w.at) && (w.points ?? []).length === (is?.points ?? []).length && (w.points ?? []).every((p, i) => close(p, is.points[i]))); });
  return framesToLeaveOut(moved.map((w) => framed(w.id)), changes);
}

/**
 * THE KEPT MARKS THE WORLD'S VERB CANNOT WRITE IN THEIR NEW FRAME, asked one by one. The numbers are the verb's own (reparentKeepWorld, exact or
 * refused); what it may lack is a spelling: it writes no number as small as `1e-12`, and finds no `at:` line written by hand in another form. Such a
 * mark is written here with the same numbers in plain digits (mark-record.mjs § plain), and the verb's own proof reads it back. `stuck`: those it
 * can't write either, whose frame then waits. One with no exact number in the new frame is none of them: § keepPlacesAcrossFrames writes it as near
 * as a number can. → `{ fixed, stuck }`, each `[{ id, file, frame_from, frame_to }]`.
 */
export function respell(keep, marksDir, before, { skip = new Set() } = {}) {
  const norm = (p) => String(p).replace(/\\/g, "/"), skipped = new Set([...skip].map(norm));
  const now = keep.snapshotWorld(marksDir), fixed = [], stuck = [];
  const lineOf = (text, key, value) => { if (!new RegExp(`^${key}:.*$`, "m").test(text)) throw new keep.ReframeRefusal(`no ${key}: line`); return text.replace(new RegExp(`^${key}:.*$`, "m"), () => `${key}: ${value}`); };
  for (const [id, is] of now) {
    const was = before.get(id);
    if (!was?.at || !is.fileAt || skipped.has(norm(is.file)) || (was.frame ?? null) === (is.frame ?? null)) continue;
    if (is.at?.x === was.at.x && is.at?.y === was.at.y && JSON.stringify(is.points) === JSON.stringify(was.points)) continue;
    const text = readFileSync(is.file, "utf8"), row = { id, file: is.file, frame_from: was.frame ?? null, frame_to: is.frame ?? null };
    let numbers;
    try { numbers = keep.reparentKeepWorld(was, now.get(is.frame)?.at ?? null); } catch (e) { if (!(e instanceof keep.ReframeRefusal)) throw e; continue; }
    try {
      try { keep.rewriteNumbers(text, numbers, id); continue; } catch (e) { if (!(e instanceof keep.ReframeRefusal)) throw e; /* the verb has no spelling for it */ }
      const [, open, head, rest] = /^(---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$)[\s\S]*)$/.exec(text) ?? [];
      if (head === undefined) throw new keep.ReframeRefusal("no frontmatter");
      let next = lineOf(head, "at", fmtVal({ x: numbers.at.x, y: numbers.at.y }));
      if (numbers.points) next = lineOf(next, "points", numbers.points.map((p) => (Array.isArray(p) ? p : [p.x, p.y]).map(plain).join(",")).join(" "));
      writeFileSync(is.file, open + next + rest);
      fixed.push(row);
    } catch (e) { if (!(e instanceof keep.ReframeRefusal)) throw e; stuck.push({ ...row, reason: e.message }); }
  }
  return { fixed, stuck };
}

/** The sealed house of `slug`'s owner, or null when the seal names none. */
const houseOrNull = (houseOf, sRows, slug) => { try { return houseOf(JSON.parse(sRows.find((r) => r.slug === slug).row).owner); } catch { return null; } };

// ── the git half ────────────────────────────────────────────────────────────

/**
 * The commit on the clone's HEAD that is settlement `n`'s printout, by its subject, or null. A settlement
 * prints once (POS-1025/a), so its subject names one commit; the search is bounded to the last 500 commits,
 * far past the two settlements a day and every write between them.
 */
export function printoutOnMain(world, n) {
  const want = `settlement: S${n} printout `;
  for (const line of git(world, ["log", "-n", "500", "--format=%H %s", "HEAD"]).split("\n")) {
    if (line.slice(41).startsWith(want)) return line.slice(0, 40);
  }
  return null;
}

/** Does any mark.md stand anywhere beneath `dir`? (the sweep's seat-keeping test) */
function holdsAStandingMark(dir) {
  if (!existsSync(dir)) return false;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name === "mark.md") return true;
    if (entry.isDirectory() && holdsAStandingMark(join(dir, entry.name))) return true;
  }
  return false;
}

/** Where main files each `<by>/<name>`: a reader over one `ls-tree`, the write-down's own rule (by-line match). Exported for the
 * settlement's pre-seal filing hold (settlement-decides.mjs § filingHoldsBeforeSeal), which asks the same question of the same main. */
export function publishedPathReader(world, head) {
  let paths = null;
  return (id) => {
    paths ??= git(world, ["ls-tree", "-r", "--name-only", head, "--", MARKS_REL]).split("\n").map((l) => l.trim()).filter((l) => l.endsWith("/mark.md"));
    const by = String(id).split("/")[0], name = String(id).split("/").slice(1).join("/");
    for (const p of paths) {
      if (!p.endsWith(`/${name}/mark.md`)) continue;
      try { if (git(world, ["show", `${head}:${p}`]).match(/^by:\s*(.+)$/m)?.[1]?.trim() === by) return p; } catch { /* not a match */ }
    }
    return null;
  };
}

/**
 * WHOSE TURN IT IS (POS-2025): of `slugs`, the order in which each first locked, as the locked claims up to `window` record it. Two marks that
 * want one place are answered by it, at the seal and at the printout alike. A locked claim is never rewritten, so a rerun gives the same order.
 * A mark taken back and left again under its old name counts from when it was left again: that claim, unlike an amendment, supersedes nothing.
 */
export async function turnsOf(q, { window, slugs }) {
  if (window == null || slugs.length < 2) return new Map();
  const { rows } = await q(
    `SELECT slug FROM claims WHERE status = 'locked' AND window_id <= $1 AND slug = ANY($2::text[]) GROUP BY slug
      ORDER BY coalesce(max(window_id) FILTER (WHERE supersedes IS NULL), min(window_id)),
               coalesce(max(submitted_at) FILTER (WHERE supersedes IS NULL), min(submitted_at)), slug`, [window, slugs]);
  return new Map(rows.map((r, i) => [r.slug, i]));
}

/** Every mark file at `head` by its id, with who holds it by that file (`held_by`, or null): one search of the tree, read off each file's header. */
function handsOnMain(world, head) {
  const out = new Map();
  let found = "";
  try { found = git(world, ["grep", "-nE", "^(---|by:.*|held_by:.*)$", head, "--", MARKS_REL]); } catch (e) { if (e.status !== 1) throw e; }   // 1: no mark file there at all
  for (const line of found.split("\n")) {
    const m = /^[^:]+:(.+)\/([^/]+)\/mark\.md:\d+:(.*)$/.exec(line.replace(/\r$/, ""));
    if (!m) continue;
    const at = `${m[1]}/${m[2]}`, f = out.get(at) ?? { leaf: m[2], fences: 0, by: null, held_by: null };
    if (m[3] === "---") f.fences += 1;
    else if (f.fences === 1) { const [, k, v] = /^(by|held_by):\s*(.*)$/.exec(m[3]); f[k] ??= v.trim().replace(/^(["'])(.*)\1$/, "$2"); }
    out.set(at, f);
  }
  return new Map([...out.values()].filter((f) => f.by).map((f) => [`${f.by}/${f.leaf}`, f.held_by]));
}

/**
 * THE THINGS WHOSE FILE NAMES ANOTHER HOLDER THAN THE STORE DOES (POS-2025; Bevel, 2026-12-29: held updates count too), of S's rows, by slug. A change
 * of hands that no printout was ever handed as a change (it was older than the first of them) is in no delta, and would never be printed. Only a
 * thing whose file says the same in everything but its hands (store-writedown § handOffPrint): where the words differ too, somebody edited the file
 * in the World's repository, and the store's older words are never printed over it. Nor does a line somebody took out of the file come back: what is
 * printed is the file's own bytes with the hands changed, whoever made the thing.
 */
function otherHands(world, head, sRows, { pathOf, canonOf, left }) {
  const onMain = handsOnMain(world, head), out = [];
  for (const { slug, row: text } of sRows) {
    if (!onMain.has(slug) || (onMain.get(slug) === null && !text.includes('"held_by"'))) continue;
    const row = JSON.parse(text);
    if ((row.data?.held_by ?? null) === onMain.get(slug)) continue;
    const canon = canonOf(slug);
    try {
      const bytes = canon === null ? null : renderedMark({ ...row, first_claimed: null, first_claim_submitted_at: null }).bytes, print = bytes && handOffPrint(canon, bytes);
      if (!print) continue;
      // set down again in a folder, it can't be printed over its file's own bytes (its numbers are framed first): then a line the file no longer has would come back
      if (print.ignored.some((k) => k !== "tier") && !handOffPrint(canon, bytes, { nested: isNestedFiling(pathOf(slug)) })) continue;
      out.push(slug);
    }
    catch (e) { left.set(slug, e?.reason ?? "unreadable"); }   // its row can't be written as a file at all: left as its file is
  }
  return out;
}

/** How long the whole reading of saved places may take, in ms. It is a tenth of a second or two; past this it is unread, never waited for. */
export const SAVED_PLACES_WITHIN_MS = 20_000;

/**
 * Where `ref` files each of `slugs`, by the writer's own rule (§ publishedPathReader: the folder's name, and the file's `by:`), in two git
 * calls whatever the number: `{ at: Map(slug → path), paths }`. STRICT: anything git can't answer throws, because here "not filed" and
 * "not read" lead to different places. For a checkout another job may be writing at that moment: it reads objects by commit, never the
 * files or the index, takes no lock, writes nothing, never reaches for the network, and stops at `until`.
 */
function filedAt(repo, ref, slugs, until) {
  const read = (args, input = "") => {
    const left = until - Date.now();
    if (left <= 0) throw new Error("reading it took too long");
    return execFileSync("git", ["-C", repo, ...args], { input, timeout: left, killSignal: "SIGKILL", maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" } });
  };
  const files = read(["ls-tree", "-r", "-z", `${ref}^{commit}`, "--", MARKS_REL]).toString("utf8").split("\0")
    .map((l) => /^\d+ blob ([0-9a-f]+)\t(.+\/([^/]+)\/mark\.md)$/.exec(l)).filter(Boolean).map(([, oid, path, leaf]) => ({ oid, path, leaf }));
  const nameOf = (slug) => slug.slice(slug.indexOf("/") + 1), names = new Set(slugs.map(nameOf));
  const same = files.filter((f) => names.has(f.leaf));
  if (same.length) {
    const out = read(["cat-file", "--batch"], `${same.map((f) => f.oid).join("\n")}\n`);
    let i = 0;
    for (const f of same) {
      const nl = out.indexOf(10, i), [, type, size] = out.subarray(i, nl).toString("utf8").split(" ");
      if (type !== "blob") throw new Error(`${f.path} could not be read`);
      f.by = out.subarray(nl + 1, nl + 1 + Number(size)).toString("utf8").match(/^by:\s*(.+)$/m)?.[1]?.trim() ?? null;
      i = nl + 1 + Number(size) + 1;
    }
  }
  const at = new Map();
  for (const slug of slugs) { const f = same.find((x) => x.leaf === nameOf(slug) && x.by === slug.split("/")[0]); if (f) at.set(slug, f.path); }
  return { at, paths: files.map((f) => f.path) };
}

/**
 * WHAT THE LAST PRINTOUT LEFT ON MAIN, of `slugs`: `{ filed, listed }`, those with a file, and those its registry file lists (POS-1776); or
 * null when its commit is in none of `repos`, or can't be read whole.
 */
export async function lastPrintedOf(q, { repos, slugs }) {
  const { rows: [last] } = await q("SELECT printout_sha FROM world_snapshots WHERE printout_sha IS NOT NULL ORDER BY sealed_settlement DESC LIMIT 1");
  for (const repo of last ? repos.filter(Boolean) : []) {
    try {
      const published = JSON.parse(git(repo, ["show", `${last.printout_sha}:${REGISTRY_REL}`], { timeout: SAVED_PLACES_WITHIN_MS })).published ?? {};
      const { at } = filedAt(repo, last.printout_sha, slugs, Date.now() + SAVED_PLACES_WITHIN_MS);
      return { filed: new Set(at.keys()), listed: new Set(slugs.filter((slug) => Object.hasOwn(published, slug))) };
    } catch { /* the next checkout, if there is one */ }
  }
  return null;
}

/**
 * WHAT MAIN FILES NOW, of `slugs` (POS-2003): `{ head, filed }` at the checkout's HEAD, the main the clearing is deciding against (refreshed to main's
 * tip before every run, world2-clearing.sh) and the one the next printout will find a file on; by the writer's own rule (§ filedAt). Null when
 * that HEAD or its tree can't be read whole: then nobody knows, which is not "not filed".
 */
export function filedOnMainOf(repo, slugs) {
  if (!repo) return null;
  try {
    const head = git(repo, ["rev-parse", "--verify", "HEAD^{commit}"], { timeout: SAVED_PLACES_WITHIN_MS }).trim();
    return { head, filed: new Set(filedAt(repo, head, slugs, Date.now() + SAVED_PLACES_WITHIN_MS).at.keys()) };
  } catch { return null; }
}

/**
 * Every mark a clearing registered by `window` because a settlement had printed it while it couldn't read the World's rules, by slug, as the
 * clearings' receipts name them (POS-2003, settlement-decides.mjs § printedUnregistered). Its file is on main already.
 */
export async function everCaughtUp(q, { window }) {
  const { rows } = await q("SELECT DISTINCT r->>'slug' AS slug FROM windows w CROSS JOIN LATERAL jsonb_array_elements(w.receipts->'settlement'->'registry'->'caught_up') r WHERE w.id <= $1 AND jsonb_typeof(w.receipts->'settlement'->'registry'->'caught_up') = 'array' ORDER BY 1", [window]);
  return rows.map((r) => r.slug);
}

/** Every mark a late stamp has brought back by `window`, by slug, as the clearings' receipts name them (POS-1776). */
export async function everReturned(q, { window }) {
  const { rows } = await q("SELECT DISTINCT r->>'slug' AS slug FROM windows w CROSS JOIN LATERAL jsonb_array_elements(w.receipts->'late_stamp'->'restored') r WHERE w.id <= $1 ORDER BY 1", [window]);
  return rows.map((r) => r.slug);
}

/**
 * OF `slugs`, THE MARKS A LATE STAMP BROUGHT BACK THAT ARE STILL THOSE MARKS (POS-1776): `Map(slug → [ref, …])`, the World commits that last
 * kept its file, the latest return's first. The window that took the mark is on the restoring window's receipt; the first printout at or
 * after it took the file away, so the commit before that one kept it. Where no such printout is on record, it is the last printout before.
 *
 * STILL THAT MARK: it has stood in every settlement since it came back (the seals' own lists say, 095's saved decisions included). One its
 * owner has since taken down is not, and a mark left under its name after that is a new mark. A mark that came back, was held, left again
 * and came back again is the same one throughout: its file was last kept before the first time, so the earlier commits follow.
 *
 * `restored` are marks `window`'s own clearing is bringing back (`{ slug, left_window }`), whose receipt isn't written yet.
 */
export async function lateReturns(q, { window, slugs, restored = [] }) {
  const out = new Map();
  if (!slugs.length) return out;
  const { rows } = await q(
    `WITH back AS (
       SELECT slug, left_window, at, lead(left_window) OVER (PARTITION BY slug ORDER BY at) AS left_again FROM (
         SELECT r->>'slug' AS slug, (r->>'left_window')::int AS left_window, w.id AS at
           FROM windows w CROSS JOIN LATERAL jsonb_array_elements(w.receipts->'late_stamp'->'restored') r WHERE w.id <= $1
         UNION ALL SELECT r->>'slug', (r->>'left_window')::int, $1 FROM jsonb_array_elements($3::jsonb) r) b
        WHERE slug = ANY($2::text[])),
     decided AS (
       SELECT window_id, marks_digest FROM world_snapshots WHERE window_id IS NOT NULL
       UNION ALL
       SELECT d.window_id, d.header->>'marks_digest' FROM settlement_decisions d
        WHERE NOT EXISTS (SELECT 1 FROM world_snapshots s WHERE s.window_id = d.window_id))
     SELECT b.slug, COALESCE(
         (SELECT s.printout_sha || '^' FROM world_snapshots s WHERE s.printout_sha IS NOT NULL AND s.window_id >= b.left_window ORDER BY s.window_id LIMIT 1),
         (SELECT s.printout_sha FROM world_snapshots s WHERE s.printout_sha IS NOT NULL AND s.window_id < b.left_window ORDER BY s.window_id DESC LIMIT 1)) AS ref,
       NOT EXISTS (SELECT 1 FROM decided d WHERE d.window_id >= b.at AND d.window_id < COALESCE(b.left_again, $1)
         AND NOT EXISTS (SELECT 1 FROM world_snapshot_marks m WHERE m.marks_digest = d.marks_digest AND m.slug = b.slug)) AS stood
       FROM back b ORDER BY b.slug, b.at DESC`, [window, slugs, JSON.stringify(restored)]);
  const ended = new Set();
  for (const { slug, ref, stood } of rows) {
    if (!stood) ended.add(slug);
    if (ended.has(slug)) continue;
    if (!out.has(slug)) out.set(slug, []);
    if (ref) out.get(slug).push(ref);
  }
  return out;
}

/**
 * WHERE THE MARKS A LATE STAMP BRINGS BACK WERE LAST SAVED (POS-1776; Bevel, World lead, 2026-12-29: "keep a restored note's previous saved
 * location … Its temporary absence does not undo that earlier filing"). Of `slugs`, those still that mark (§ lateReturns):
 * `Map(slug → { path, filedBeneath })`, for store-writedown.mjs § filingHolds.
 *
 * READ FROM THE WORLD'S OWN HISTORY, never from a claim or a caller: the tree of the last commit that kept the file says where. A mark
 * still on main is left out (Gate A answers it), and so is one that never had a file: the filing rule decides as for any mark.
 *
 * NOT READ IS ITS OWN ANSWER: `{ unread, detail }` when no repo of `repos` holds the commit whole, or git can't say within `within` ms. The
 * place is never guessed and nothing is thrown for it: the clearing lets such a mark wait, and the planner holds it. `unread` can go on a
 * receipt; `detail` names the checkouts, for the log.
 *
 * `main` is the World they are filed onto, or null to ask only where they were. `filedBeneath`: `main` files something directly in that
 * folder that wasn't there when the mark was (its own children were, and are still its). That is a maker's folder its name happens to match
 * (POS-1874 § makerFolderRule's reverse case), and the mark would become their parent.
 */
export async function savedPlacesOf(q, { window, slugs, restored = [], repos, main = null, within = SAVED_PLACES_WITHIN_MS }) {
  const out = new Map();
  let open = [...await lateReturns(q, { window, slugs, restored })].filter(([, refs]) => refs.length);
  if (!open.length) return out;
  const until = Date.now() + within;
  const said = (e) => String(e?.stderr || e?.message || e).trim().split("\n")[0].slice(0, 200);
  let now = null;
  if (main) {
    try { now = filedAt(main.repo, main.sha, open.map(([slug]) => slug), until); }
    catch (e) { for (const [slug] of open) out.set(slug, { unread: "the World's files could not be read", detail: said(e) }); return out; }
    open = open.filter(([slug]) => !now.at.has(slug));
  }
  const directlyIn = (paths, dir) => paths.filter((p) => p.startsWith(`${dir}/`) && p.slice(dir.length + 1).split("/").length === 2);
  while (open.length) {
    const ref = open[0][1][0], asked = open.filter(([, refs]) => refs[0] === ref);
    open = open.filter(([, refs]) => refs[0] !== ref);
    let then = null;
    const why = [];
    for (const repo of repos.filter(Boolean)) {
      try { then = filedAt(repo, ref, asked.map(([slug]) => slug), until); break; } catch (e) { why.push(`${repo}: ${said(e)}`); }
    }
    for (const [slug, [, ...earlier]] of asked) {
      if (!then) { out.set(slug, { unread: `the World's commit that last kept its file (${ref.slice(0, 12)}${ref.endsWith("^") ? "^" : ""}) could not be read`, detail: why.join("; ") || "no World checkout was given" }); continue; }
      const path = then.at.get(slug);
      if (!path) { if (earlier.length) open.push([slug, earlier]); continue; }
      const dir = dirname(path), before = new Set(directlyIn(then.paths, dir));
      out.set(slug, { path, filedBeneath: now ? directlyIn(now.paths, dir).some((p) => !before.has(p)) : false });
    }
  }
  return out;
}

/** The mark a version row continues, by slug, or null for one that stands on its own (its file is not in another's folder for that). */
const continuedBy = (row) => (["naming", "predicated", "predicate"].includes(row?.kind) ? row.data?.parent_id ?? row.data?._parentMarkId ?? null : null);

/**
 * THE RETURNING MARKS IN PLAY AT THIS PRINTOUT (POS-1776; Bevel, 2026-12-29: "Retry their outstanding printing at each settlement while they
 * remain eligible"): `{ waiting, back, owed, hangsOn }`.
 *
 *   waiting   the marks a late stamp brought back that S lists and no printout has carried yet: main doesn't file them, and the World's
 *             registry file never took them in. Something stood at their place, or it couldn't be read or written.
 *   back      every mark a late stamp ever brought back that S lists.
 *   owed      what this printout looks for besides its delta (they stood in P too, so they are in none): the waiting ones S doesn't hold, and
 *             the marks S registered that hang on a returned one and were left out with it.
 *   hangsOn   `(slug, set)`: is it in the set, or does it continue, however far up, a mark that is?
 *
 * A mark printed once is no longer looked for: if its file goes from main after that, it is gone like any mark's. Eligible is S's to say: a
 * mark that left, by its owner's word or for want of stamps, isn't in S. A World that can't be read here leaves every return waiting.
 */
async function returnsInPlay(q, { window, world, head, sRows, sHeld, listed, registered }) {
  const rowOf = new Map(sRows.map((r) => [r.slug, r]));
  const back = new Set((await everReturned(q, { window })).filter((slug) => rowOf.has(slug)));
  if (!back.size) return { waiting: back, back, owed: [], hangsOn: () => false };
  const parentOf = (slug) => { const r = rowOf.get(slug); return r ? continuedBy(JSON.parse(r.row)) : null; };
  const hangsOn = (slug, set) => { for (let s = slug, seen = new Set(); s && !seen.has(s); s = parentOf(s)) { if (set.has(s)) return true; seen.add(s); } return false; };
  let waiting = new Set((await lateReturns(q, { window, slugs: [...back].filter((slug) => !listed.has(slug)) })).keys());
  let left = [...registered].filter((slug) => rowOf.has(slug) && !listed.has(slug) && !waiting.has(slug) && hangsOn(slug, back));
  if (!waiting.size && !left.length) return { waiting, back, owed: [], hangsOn };
  try {
    const { at } = filedAt(world, head, [...waiting, ...left], Date.now() + SAVED_PLACES_WITHIN_MS);
    waiting = new Set([...waiting].filter((slug) => !at.has(slug)));
    left = left.filter((slug) => !at.has(slug));
  } catch (e) {
    console.error(`[settlement-printout] which returning marks still wait to be printed could not be read, so none is looked for this time: ${String(e?.message ?? e).slice(0, 200)}`);
    return { waiting, back, owed: [], hangsOn };
  }
  return { waiting, back, owed: [...waiting, ...left].filter((slug) => !sHeld.has(slug)), hangsOn };
}

/**
 * THE PRINTOUT. Renders S over main (P's printout) in the clone's working tree and commits it there.
 * Answers the receipt; throws PrintoutRefusal with the tree left for the caller to discard.
 */
/**
 * THE WORLD'S OWN VERBS FOR THE PRINTOUT, UNDER THE WORLD PINS (POS-1078 /c, Darko 2026-11-30: "Pin it, and the World waits";
 * Truey's F3 on #1281). `tools/reparent-keep-world.mjs` stays the World's (Bevel's seam), but it imports the World's
 * `./marks-fold.mjs`, and this printout writes onto world main with it. So before it loads, marks-fold's closure in `world` is
 * put under the at rule at the clone's HEAD (src/world-tool.mjs § worldToolAtHead): inside the pins' history the commit's own
 * bytes (held to git's blobs), after it byte-equal to the pins, or a stop by name that stops the printout before any write.
 * Either way the marks-fold reparent-keep-world imports is reviewed bytes. This printout's later fold child (the World's
 * marks-fold CLI over this same clone, POS-1078 4a) runs only after this check has passed on the same tools/.
 */
export async function worldVerbsForPrintout(world) {
  const { worldToolAtHeadSaid } = await import("../../src/world-tool.mjs");
  worldToolAtHeadSaid(world, "marks-fold.mjs");
  const verbs = await import(pathToFileURL(join(world, "tools", "reparent-keep-world.mjs")).href);
  // POS-2044: the loader itself beside its verbs, so § keepPlacesAcrossFrames reads which mark frames a file, and where, in its own words
  // POS-2050: and its reader of one file, so a town mark's own file is read as the World reads it (§ townEditKept)
  const { loadMarks, parseRecord, lossyValues } = await import(pathToFileURL(join(world, "tools", "marks-fold.mjs")).href);
  return { ...verbs, loadMarks, parseRecord, lossyValues };
}

/**
 * EVERY MARK STANDS WHERE THIS PRINTOUT MEANS IT TO, IN THE FRAME THE WORLD READS IT IN (POS-2044).
 *
 * The World lead's rule, on the issue: "the other household's mark keeps its absolute World place in the printout too … don't relocate
 * the mark to fit the moving folder." A file's numbers are measured from the mark that frames it, and the World's loader says which:
 * the nearest placed mark above it whose standing is at least its own (marks-fold § frameOriginOf; `_frameId`, `_origin`). So read back
 * off the tree just written, every file is meant to stand somewhere, and only the numbers of one that doesn't are written again:
 *   - a file THIS PRINTOUT decided (`intended`: its id → the world place it was given), framed by the write-down on the nearest mark above
 *     it, which the loader passes over when that mark ranks below it (a mark of the town's own filed in a resident's folder is read from
 *     the World's centre): it stands at that place, in the frame the loader uses;
 *   - a file it did not decide stands where it stood (`before`). Its frame left or was re-filed (the World's re-framing, § keepWorldAcross,
 *     whose rule this is), or its frame is the same mark and moved: the store carries only the mover's own household's marks
 *     (world2/tools/carry.mjs), so this is another household's mark, and it keeps the place it stood.
 * ONE ORDER FOR ALL OF THEM (the reviews of #1780): a file is written only once the mark that frames it is FINAL, meaning it stands where
 * it is meant to, or, meaning nowhere of its own, the mark that frames IT is final. A frame waiting for its own re-framing is not final, so
 * nothing two deep is placed against where it stands for the moment. § keepWorldAcross still runs after this, over the same tree: with every
 * file where it is meant to be it has nothing left to write, and its own proof is the World's word that no frame's leaving moved anything.
 * Only the `at:` and `points:` lines change (the World's own `rewriteNumbers`); the words are never rendered afresh. A place more than
 * CLOSE metres from where it is meant to be is the World's own `ReframeRefusal`, as a re-framing already is. Rounds until nothing is off;
 * one still off then, whose frame never came to rest, is refused by name rather than printed displaced.
 * A PLACE IS WRITTEN AS NEARLY AS A NUMBER CAN (POS-2212), one its maker just gave and one a neighbour's mark keeps. 12.3 measured from a mark at
 * -54 has no exact double, and a settlement is no place to refuse it: the nearest number is written, and the mark stands there. Across the whole
 * World that is off by less than a ten-billionth of a metre.
 * `near` is given the files of the kept marks that stand so because no number is exact: the World's own pass, which comes after this
 * and asks for the exact place wherever another mark frames a file now, has nothing to put right in them. So a mark that leaves, or comes back,
 * never has to wait because a neighbour's place has no exact number.
 * → the files written, each `{ id, file, frame, at_from, at_to, ring }`.
 */
const CLOSE = 1e-6;   // metres: nearer than this is a number's own roughness, farther is a fault
export function keepPlacesAcrossFrames({ loadMarks, reparentKeepWorld, rewriteNumbers, ReframeRefusal }, marksDir, before, { intended = new Map(), decided = new Set(), near = new Set(), maxRounds = 16 } = {}) {
  const fileOf = (rec) => join(rec._dir, "mark.md").replace(/\\/g, "/");
  const decidedFiles = new Set([...decided].map((p) => String(p).replace(/\\/g, "/")));
  const same = (a, b) => a?.x === b?.x && a?.y === b?.y;
  const ringOf = (r) => JSON.stringify(Array.isArray(r) ? r.map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p?.x, p?.y])) : null);
  const kept = new Map();
  for (let round = 1; ; round++) {
    const recs = loadMarks(marksDir).filter((m) => !m._error);
    const byId = new Map();
    for (const rec of recs) if (!byId.has(rec.id)) byId.set(rec.id, rec);
    const meant = (rec) => {
      const file = fileOf(rec);
      if (decidedFiles.has(file)) return intended.get(rec.id) ?? null;
      const was = before.get(rec.id);
      if (!was?.at || String(was.file).replace(/\\/g, "/") !== file) return null;
      return { at: was.at, points: was.points ?? null };
    };
    const isOff = (rec, want) => !same(rec.at, want.at) || (want.points != null && ringOf(rec.points) !== ringOf(want.points));
    // the nearest a place can stand in this frame: its file's numbers, and where the World's loader puts them (POS-2212)
    const shifted = (want, o, sign) => { const by = (p) => (Array.isArray(p) ? [p[0] + sign * o.x, p[1] + sign * o.y] : { ...p, x: p.x + sign * o.x, y: p.y + sign * o.y }); return { at: by(want.at), points: want.points ? want.points.map(by) : null }; };
    // a mark on the line of the one around it is 0 from it: a remainder like 3.6e-15 is no distance, and no file can say it
    const plain = (n) => (Math.abs(n) < CLOSE ? 0 : n), plainly = (p) => (Array.isArray(p) ? p.map(plain) : { ...p, x: plain(p.x), y: plain(p.y) });
    const nearest = (rec, want) => { const n = shifted(want, rec._origin ?? { x: 0, y: 0 }, -1); return { at: plainly(n.at), points: n.points ? n.points.map(plainly) : null }; };
    const standsAt = (rec, want) => shifted(nearest(rec, want), rec._origin ?? { x: 0, y: 0 }, 1);
    const xy = (p) => (Array.isArray(p) ? p : [p.x, p.y]);
    const close = (a, b) => [[a.at, b.at], ...(a.points ?? []).map((p, i) => [p, b.points[i]])].every(([p, q]) => Math.hypot(xy(p)[0] - xy(q)[0], xy(p)[1] - xy(q)[1]) < CLOSE);
    const off = (rec, want) => isOff(rec, want) && (isOff(rec, standsAt(rec, want)) || !close(standsAt(rec, want), want));
    // FINAL: where it stands now is where it ends up. A mark meant somewhere is final there; one meant nowhere of its own (new to the tree, or
    // decided with its file's own numbers) rides the mark that frames it, so it is final when that one is. The World's centre is final.
    const final = (m, seen = new Set()) => {
      if (!m || seen.has(m)) return true;
      seen.add(m);
      const want = meant(m);
      if (want?.at) return !off(m, want);
      return final(m._frameId ? byId.get(m._frameId) : null, seen);
    };
    const settled = (rec) => final(rec._frameId ? byId.get(rec._frameId) : null);
    const plan = [], waiting = [];
    for (const rec of recs) {
      if (!rec._fileAt || !rec.at) continue;
      const want = meant(rec);
      if (!want?.at || !off(rec, want)) continue;
      (settled(rec) ? plan : waiting).push({ rec, want });
    }
    if (!plan.length && waiting.length)
      throw new ReframeRefusal(`${waiting.length} standing mark(s) are framed on a mark that never came to rest: ${waiting.map((w) => w.rec.id).join(", ")}`,
        waiting.map((w) => ({ id: w.rec.id, file: fileOf(w.rec), frame_from: w.rec._frameId ?? null, frame_to: w.rec._frameId ?? null, reason: "its frame never came to rest" })));
    if (!plan.length) {
      const sayable = (rec, want) => { try { reparentKeepWorld({ id: rec.id, at: want.at, points: want.points ?? null }, rec._origin); return true; } catch (e) { if (!(e instanceof ReframeRefusal) && e?.name !== "ReframeRefusal") throw e; return false; } };
      near.clear();
      for (const rec of recs) { const want = rec._fileAt && rec.at ? meant(rec) : null; if (want?.at && isOff(rec, want) && !sayable(rec, want)) near.add(fileOf(rec)); }
      break;
    }
    if (round > maxRounds)
      throw new ReframeRefusal(`the places did not settle in ${maxRounds} rounds — ${plan.map((p) => p.rec.id).join(", ")} still move`, plan.map((p) => ({ id: p.rec.id, file: fileOf(p.rec) })));
    const refused = [], writes = [];
    for (const { rec, want } of plan) {
      try {
        const exact = reparentKeepWorld({ id: rec.id, at: want.at, points: want.points ?? null }, rec._origin);
        const unsayable = [exact.at, ...(exact.points ?? [])].some((p) => xy(p).some((n) => n !== 0 && Math.abs(n) < CLOSE));
        writes.push({ rec, numbers: unsayable ? nearest(rec, want) : exact });
      }
      catch (e) {
        if (!(e instanceof ReframeRefusal) && e?.name !== "ReframeRefusal") throw e;
        if (close(standsAt(rec, want), want)) { writes.push({ rec, numbers: nearest(rec, want) }); continue; }
        refused.push({ id: rec.id, file: fileOf(rec), frame_from: rec._frameId ?? null, frame_to: rec._frameId ?? null, reason: e.message });
      }
    }
    if (refused.length) throw new ReframeRefusal(`${refused.length} standing mark(s) cannot keep their place exactly in the frame the World reads them in: ${refused.map((r) => r.id).join(", ")}`, refused);
    for (const { rec, numbers } of writes) {
      const file = fileOf(rec);
      writeFileSync(file, rewriteNumbers(readFileSync(file, "utf8"), numbers, rec.id));
      kept.set(rec.id, { id: rec.id, file, frame: rec._frameId ?? null, at_from: rec._fileAt ? { x: rec._fileAt.x, y: rec._fileAt.y } : null, at_to: numbers.at,
        ring: numbers.points ? numbers.points.length : 0 });
    }
  }
  return [...kept.values()];
}

// ── THE GROUND WELCOMES S SEALED, CARRIED INTO THE WORLD'S FOLD (POS-1629; World POS-1628) ───────────────────────────────────
//
// S232 printed market where the settlement held home: the office's settlement folds a ground holder's spoken welcome and rule 3's seed
// (POS-1316) onto the fold's input, and the printed World's fold never had them. The World's answer (POS-1628) is a carrier,
// WORLD/ground-welcomes.json, that its fold reads beside the marks. This writes it, and decides nothing: the LINES are the office's own
// (ground-welcome.mjs § groundWelcomes → § consentLines), read exactly as the settlement's own fold reads them (world-settlement.mjs §
// settlementTakesAway: the seal's words when its recorded decision counts them, § wordsAtSeal, else none; a seal that recorded no welcomes
// carries none; the cleared fold of S's own sources as the base), merged onto the printed records by the settlement's own merge
// (§ withWelcomes).
//
// ONLY THE THING AND THE GROUND (Darko, POS-1629/b, 2026-12-15): the file is `[{ thing, ground }]` and nothing else, no household, word,
// seed-or-spoken, seal or id. It is the COMPLETE EFFECTIVE RELATION of the printed tree (the contract agreed on POS-1629): every pair the
// tree's records welcome after the merge, the authored welcomes no word touched included, and a welcome S resolved neutral absent. So
// `[]` says the tree has no welcome, and is written; a missing file is the World's legacy authored reading, which a fresh printout never
// leaves (its fold, --printout-frame, refuses a tree without one). Opposition is never a pair: withWelcomes keeps an authored `opposed`.
// Whether S's word and seed stood (cutoff, version, proved transfer, retry) is decided above, privately, and never written down.
//
// THE WORLD CODE IS THE PINNED COPY (POS-1078 /c, "Pin it, and the World waits"): the encoder and the tree loader are read from
// src/world-pins/ (the reviewed closure, tools/world-pins.mjs), never from the clone's tools/, which until the World merges does not hold
// the encoder at all, and after it may hold something unreviewed.

/** The pinned World modules the carrier needs: the encoder and the tree loader, from src/world-pins/ (§ above). */
async function pinnedWelcomeCarrier() {
  const { WORLD_PIN_ROOT } = await import("../../src/world-tool.mjs");
  const at = (name) => pathToFileURL(join(WORLD_PIN_ROOT, "tools", name)).href;
  const [gw, mf] = await Promise.all([import(at("ground-welcomes.mjs")), import(at("marks-fold.mjs"))]);
  return { ...gw, loadMarks: mf.loadMarks };
}

/**
 * S's ground-welcome lines, as its settlement folded them: `{ lines, welcomes, versions, applies }`. The words are the seal's (§ wordsAtSeal)
 * only when its recorded stance decision counts them; a seal that recorded no welcomes (`welcomesApply: false`) has no lines, and nothing is
 * folded for it. With words, the base is S's CLEARED fold (its sources, no word), which § consentLines reads, exactly as the settlement's.
 */
export async function sealedWelcomeLines(q, S, { world, townRepo = null }) {
  const ws = await import("../../src/world-settlement.mjs");
  const { groundWelcomes } = await import("../../src/ground-welcome.mjs");
  const p = { query: q };
  const words = ws.stancesOf(S).counts ? await ws.wordsAtSeal(p, S, { worldRepo: world }) : ws.NO_WORDS;
  const versions = words.versions ?? null;
  if (words.welcomesApply === false) return { lines: new Map(), welcomes: null, versions, applies: false };
  const read = (houseOf) => groundWelcomes({ words: words.words ?? [], transfers: words.transfers?.proved ?? null, houseOf, versions });
  // nothing spoken and nothing proved has no line, whatever the households: answered without folding the World
  if (read((h) => h).empty) return { lines: new Map(), welcomes: null, versions, applies: true };
  if (S.register_digest && !(townRepo && existsSync(townRepo)))
    throw new PrintoutRefusal("ground-welcomes-unread", `S${S.sealed_settlement}'s ground welcomes are read against its cleared fold, whose households and stakes come from the town at ${String(S.town_sha).slice(0, 12)}, and no town checkout was given (--town-repo, or TOWN_CLONE): nothing was printed`);
  const base = ws.foldOver(await ws.settlementFoldInputs(p, S, { worldRepo: world, townRepo }));
  const hh = base.households ?? {};
  const welcomes = read((h) => hh[h] ?? h);
  const { consentLines } = await import("../../src/ground-welcome.mjs");
  return { lines: consentLines(welcomes, base), welcomes, versions, applies: true };
}

/**
 * THE ABSENCES ALREADY DECIDED (Bevel, POS-1628: omit them, resurrect nothing, decide nothing again; keep the unexplained as errors). A line
 * is read off S's cleared fold, and a mark can stand there and not be printed for two reasons already on record, each kept as its own:
 *
 *   the seal        S took or returned it (a town return, a limit, any entry of S's held list, 095): `{ id, source: "seal", held }`, the
 *                   entry's own `held`
 *   the write-down  THIS printout's write-down plan held it (store-writedown.mjs § planStoreWriteDown's `plan.held`: a filing that is
 *                   another id's, no filing, a held parent, a town record with no canon to hand off to): `{ id, source: "write-down",
 *                   held }`, the plan's own `crossing_output`. That is the planner's hold, not S's decision, and it is named as such.
 *
 * Such a line is left out and named, and nothing is decided about it here: no record comes back, no hold is widened or overwritten. A line
 * with any absent id that NEITHER explains (alone, or beside an explained one) is `unbound`, which the printout refuses by name (the
 * World's encoder checks only the pairs' shape, so the producer's check is this one). PURE. `printed` is the printed tree's ids; `held` is
 * S's held list, slug → entry; `planHeld` is the write-down plan's holds, id → entry. → `{ lines, omitted, unbound }`.
 */
export function welcomeLinesForPrint(lines, { printed, held, planHeld = new Map() }) {
  const kept = new Map();
  const omitted = [], unbound = [];
  const why = (id) => (held.has(id) ? { id, source: "seal", held: held.get(id)?.held ?? null }
    : planHeld.has(id) ? { id, source: "write-down", held: planHeld.get(id)?.crossing_output ?? null } : null);
  for (const [ground, words] of lines ?? []) {
    for (const [thing, word] of Object.entries(words ?? {})) {
      const absent = [ground, thing].filter((id) => !printed.has(id));
      const unexplained = absent.filter((id) => !why(id));
      if (absent.length && !unexplained.length) {
        omitted.push({ ground, thing, word, absent: absent.map(why) });
        continue;
      }
      if (absent.length) { unbound.push({ ground, thing, word, absent, unexplained }); continue; }
      if (!kept.has(ground)) kept.set(ground, {});
      kept.get(ground)[thing] = word;
    }
  }
  return { lines: kept, omitted, unbound };
}

/**
 * THE COMPLETE EFFECTIVE RELATION of a printed tree: its loader records' authored consent maps with S's lines merged on by the settlement's
 * own merge (ground-welcome.mjs § withWelcomes: a line's welcome added, its null, a neutral, removing the authored welcome, an authored
 * `opposed` kept), and every `welcomed` entry of the result whose thing and ground the tree holds, as `{ thing, ground }`. The authored
 * welcomes no line touched are pairs too: the relation is complete, not an overlay. No record is changed. PURE.
 */
export function effectiveWelcomePairs(marks, lines) {
  const records = (marks ?? []).filter((m) => m?.id && !m._error);
  const ids = new Set(records.map((m) => m.id));
  const pairs = [];
  for (const m of withWelcomes(records, lines)) {
    const map = m.consent && typeof m.consent === "object" && !Array.isArray(m.consent) ? m.consent : {};
    for (const [thing, word] of Object.entries(map)) {
      // a thing the tree does not print is outside the frame (the World reads that welcome as authored); a ground welcoming itself is no pair
      if (word === "welcomed" && thing !== m.id && ids.has(thing)) pairs.push({ thing, ground: m.id });
    }
  }
  return pairs;
}

/**
 * WRITES THE PRINTED TREE'S RELATION, before the fold: every printout writes it, `[]` when the tree has no welcome, so a prior settlement's
 * file is never left standing. The records are the PRINTED tree's loader records (the fold's own input and frame), never a fold's published
 * marks, which drop authored fields. → `{ path, pairs, lines, omitted, applies }` for the receipt (`lines`: S's lines carried; `omitted`:
 * each left out because S's held list or this printout's write-down plan held a record it names, with which and why).
 */
export async function writeSealedGroundWelcomes(world, S, { lines, applies, held, planHeld = [] }) {
  const gw = await pinnedWelcomeCarrier();
  const marks = gw.loadMarks(join(world, MARKS_REL));
  const printed = new Set(marks.filter((m) => m?.id && !m._error).map((m) => m.id));
  const kept = welcomeLinesForPrint(lines, { printed, held, planHeld: new Map((planHeld ?? []).filter((h) => h?.id).map((h) => [h.id, h])) });
  if (kept.unbound.length) {
    const u = kept.unbound[0];
    throw new PrintoutRefusal("ground-welcomes-unbound", `S${S.sealed_settlement} resolved ${u.thing} on ${u.ground}, and the printed tree holds no ${u.unexplained.join(" or ")}, which neither S's held list nor this printout's write-down plan accounts for${kept.unbound.length > 1 ? ` (and ${kept.unbound.length - 1} more)` : ""}: nothing was printed`);
  }
  const pairs = gw.encodeGroundWelcomes(effectiveWelcomePairs(marks, kept.lines));
  writeFileSync(join(world, gw.GROUND_WELCOMES_REL), gw.serializeGroundWelcomes(pairs));
  const carried = [...kept.lines.values()].reduce((n, words) => n + Object.keys(words).length, 0);
  return { path: gw.GROUND_WELCOMES_REL, pairs: pairs.length, lines: carried, omitted: kept.omitted, applies };
}

/** The seal's held list (095) as slug → entry. PURE. */
const heldEntriesOf = (header) => {
  const v = typeof header?.held === "string" ? JSON.parse(header.held) : header?.held;
  return new Map((Array.isArray(v) ? v : []).map((e) => [String(e.slug), e]));
};

/** Which of the things `inIt` (`{ slug, path }`) a refusal leaves as their files are, each with its word: those it names, or a file beneath; all, when it names none. PURE. */
export function leftBy(e, inIt) {
  const said = new Set(String(e?.detail ?? e?.message ?? "").split(/[\s,;:()"'`]+/)), files = (e?.refused ?? []).map((r) => String(r.file ?? "").replace(/\\/g, "/"));
  const named = inIt.filter((h) => said.has(h.slug) || files.some((f) => f.includes(`${dirname(h.path)}/`)));
  return new Map((named.length ? named : inIt).map((h) => [h.slug, e?.reason ?? "printout-tripped"]));
}

/**
 * THE PRINTOUT OF ONE SETTLEMENT (§ printOnce), AND WHAT IT MAY LEAVE. After a refusal the clone is put back as it was, what the refusal names is
 * taken out, and the rest is printed.
 *   · POS-2025: a thing whose file only names the wrong holder (§ otherHands) is printed as a kindness to its file. One that can't be written, for
 *     whatever reason, is left as its file is and named in the holds with the refusal's word; where no mark is named at all, all of them are. They
 *     are looked for again at the next settlement.
 *   · POS-2199: any other mark a refusal names is left out (§ ONE MARK NEVER STOPS THE TOWN).
 * A refusal that is about neither is answered as it always was.
 */
export async function printSettlement(q, { world, ...options }) {
  world = resolve(world);
  const hands = { head: null, inIt: [], left: new Map() }, leftOut = new Map();
  for (;;) {
    hands.inIt = [];
    try { return await printOnce(q, { world, ...options }, hands, leftOut); }
    catch (e) {
      const each = e instanceof PrintoutRefusal ? (e.each ?? []).filter((m) => !leftOut.has(m.id)) : [];
      const kindly = new Set(hands.inIt.map((h) => h.slug)), more = each.filter((m) => !kindly.has(m.id));
      if ((!each.length && !hands.inIt.length) || (hands.inIt.length && git(world, ["rev-parse", "HEAD"]).trim() !== hands.head)) throw e;
      if (each.length) { for (const m of each) if (kindly.has(m.id)) hands.left.set(m.id, m.reason); }
      else for (const [slug, why] of leftBy(e, hands.inIt)) hands.left.set(slug, why);
      for (const m of more) leftOut.set(m.id, m);
      // WORLD/ was clean when this began (§ printOnce asks first), so all that goes is what this very printout wrote
      git(world, ["reset", "--quiet", "HEAD", "--", "WORLD"]);
      git(world, ["checkout", "--quiet", "HEAD", "--", "WORLD"]);
      git(world, ["clean", "-fdq", "--", "WORLD"]);
      const waiting = new Set(leftOutOnMain(world)), fresh = [...leftOut.values()].filter((m) => !waiting.has(m.id));
      const causes = new Map(fresh.map((m) => [m.cause, m]));
      if (causes.size > MAX_CAUSES)
        throw new PrintoutRefusal("too-many-left-out", `this settlement would leave out ${fresh.length} mark(s) for ${causes.size} different causes, more than ${MAX_CAUSES}: that is no longer about single marks, so nothing was printed. The first: ${[...causes.values()].slice(0, 3).map((m) => `${m.id} (${m.reason}: ${String(m.detail).slice(0, 160)})`).join("; ")}`);
    }
  }
}

async function printOnce(q, { world, window, sinceWindow = null, dryRun = false, stakes = null, townRepo = null }, hands, leftOut) {
  const head = git(world, ["rev-parse", "HEAD"]).trim();
  if (git(world, ["status", "--porcelain", "--", "WORLD"]).trim())
    throw new PrintoutRefusal("dirty-world", "the clone's WORLD/ is not clean at HEAD: a printout writes over main and nothing else");
  // A RETRY OF A RECORDED PRINTOUT is the same printout (POS-1025/a: a retry keeps its number): answered before anything is measured.
  const sealed = await snapshotHeader({ query: q }, { window });
  if (sealed?.printout_sha)
    return { status: "already-printed", settlement: sealed.sealed_settlement, window, commit: sealed.printout_sha, snapshot: { id: sealed.id, digest: sealed.digest } };
  // AND A RETRY OF A PRINTOUT THAT LANDED BUT WAS NOT RECORDED (its tag or record refused after the push):
  // its commit already stands on main, so it is THE printout, and printing again would make a second,
  // empty one for the same number that its own tag then disagrees with. Answered with that commit.
  const onMain = sealed?.sealed_settlement != null ? printoutOnMain(world, sealed.sealed_settlement) : null;
  if (onMain)
    return { status: "already-on-main", settlement: sealed.sealed_settlement, window, commit: onMain, snapshot: { id: sealed.id, digest: sealed.digest } };
  const { S, P } = await printoutPair(q, { window, sinceWindow, dryRun });

  const [sRows, pRows] = await Promise.all([snapshotRows({ query: q }, S.marks_digest), snapshotRows({ query: q }, P.marks_digest)]);
  const publishedPathOf = publishedPathReader(world, head);
  const log = printoutLog(world), leftBefore = leftOutOf(log), waitedFor = waitedOf(log);
  const sHeld = heldSlugsOf(S), inS = new Set(sRows.map((r) => r.slug));
  // A welcomed mark that stands in S and has no file on main was held back by an earlier write-down: it is asked again, so that this one says why
  // (Bevel, 2027-01-01: that one welcome may wait, and an absence nobody has classified still stops the whole, below).
  const welcome = await sealedWelcomeLines(q, S, { world, townRepo });
  const delta = printedDelta(pRows, sRows, { sHeld, pHeld: new Set([...heldSlugsOf(P), ...leftBefore]) });
  const known = new Set([...delta.changed, ...sHeld, ...leftOut.keys()]);
  const askedAgain = [...new Set([...welcome.lines.values()].flatMap((words) => Object.keys(words)))].filter((id) => inS.has(id) && !known.has(id) && !publishedPathOf(id));
  // a mark left out as it was leaving stands on main still: it leaves now
  const removed = [...new Set([...delta.removed, ...leftBefore.filter((slug) => !inS.has(slug))])].filter((slug) => !leftOut.has(slug)).sort();

  // the write-down's readers of main, and the world's framer over the same clone
  const canonCache = new Map();
  const canonBytesAt = (path) => {
    if (canonCache.has(path)) return canonCache.get(path);
    let b = null;
    try { b = git(world, ["show", `${head}:${path}`]); } catch { b = null; }
    canonCache.set(path, b);
    return b;
  };
  // the registry, as sealed at S's window, over the last printout's file
  const sealedRegistry = await registryAt(q, window);
  const prevText = canonBytesAt(REGISTRY_REL);
  const prev = prevText ? JSON.parse(prevText) : { version: 1, published: {} };
  // POS-1776: the returning marks still to be printed, beside the delta
  const { waiting, back, owed, hangsOn } = await returnsInPlay(q, { window, world, head, sRows, sHeld,
    listed: new Set(Object.keys(prev.published ?? {})), registered: sealedRegistry.keys() });
  // POS-2025: a mark that waited for its file and is admitted is printed now, whether or not its words changed since. It stood in the last
  // printout too, which had no file for it; so it isn't new, and if it can't be filed after all it waits on, and the rest is printed. One admitted
  // before that printout is looked for only if no settlement ever carried it (049): else its file was taken away by hand, and nothing brings it back.
  const stoodAtP = new Set(pRows.map((r) => r.slug)), listedThen = prev.published ?? {};
  const unfiled = [...sealedRegistry].filter(([slug]) => stoodAtP.has(slug) && !Object.hasOwn(listedThen, slug) && !sHeld.has(slug) && !publishedPathOf(slug));
  const carried = new Set(unfiled.length ? (await q("SELECT mark FROM mark_carried WHERE mark = ANY($1::text[])", [unfiled.map(([slug]) => slug)])).rows.map((r) => r.mark) : []);
  const waited = new Set(unfiled.filter(([slug, r]) => r.from_window > P.window_id || !carried.has(slug)).map(([slug]) => slug));
  const inHands = new Set(otherHands(world, head, sRows.filter((r) => !sHeld.has(r.slug)), { left: hands.left, pathOf: publishedPathOf,
    canonOf: (slug) => { const p = publishedPathOf(slug); return p ? canonBytesAt(p) : null; } }));
  hands.head = head;
  hands.inIt = [...inHands].filter((slug) => !hands.left.has(slug)).map((slug) => ({ slug, path: publishedPathOf(slug) }));
  const changed = [...new Set([...delta.changed, ...askedAgain, ...owed, ...waited, ...inHands])].filter((slug) => !hands.left.has(slug) && !leftOut.has(slug)).sort();
  const houseOf = await sealedHouseOf(q, S, { needed: changed.length > 0 });
  // the world's own verbs, from this clone (Bevel's seam: they stay in the World), under the World pins (POS-1078 /c)
  const keep = await worldVerbsForPrintout(world);
  // POS-2050: a town mark's own file, against P's row of it (§ townEditKept)
  const pRowOf = new Map(pRows.map((r) => [r.slug, r]));
  const townFile = (slug, row) => {
    const prior = pRowOf.get(slug);
    if (!prior || typeof keep.parseRecord !== "function" || typeof keep.lossyValues !== "function") return null;
    for (const p of [publishedPathOf(slug), `${MARKS_REL}/${slug}/mark.md`]) {
      const canon = p ? canonBytesAt(p) : null;
      if (canon === null) continue;
      return townEditKept(row, JSON.parse(prior.row), canon, { parseRecord: keep.parseRecord, lossyValues: keep.lossyValues, file: p })?.row ?? null;
    }
    return null;
  };
  const { entries, noHouse } = await entriesOf(q, S, sRows, changed, { houseOf, townFile, mayWait: (slug) => hangsOn(slug, waiting) || waited.has(slug) || inHands.has(slug) });
  // A town mark whose only change is the hands prints over the town's own bytes (store-writedown § handOffPrint), and so does any thing whose file names the wrong holder.
  const marks = eachMark(entries, (m) => m.slug, (m) => {
    if (!isTheTown(m.household, m.by) && !inHands.has(m.slug)) return m;
    for (const p of [publishedPathOf(m.slug), `${MARKS_REL}/${m.slug}/mark.md`]) {
      const canon = p ? canonBytesAt(p) : null;
      if (canon === null) continue;
      const print = handOffPrint(canon, m.bytes, { nested: isNestedFiling(p) });
      if (print) return { ...m, bytes: print.bytes, fileRec: null, body: null, at_frame: "file", path: p };
      break;
    }
    return m;
  });

  // POS-1776: a mark a late stamp brought back goes where it was last saved, and this clone's own history says where
  const savedPlaces = await savedPlacesOf(q, { window, slugs: changed, repos: [world], main: { repo: world, sha: head } });

  const marksDir = join(world, MARKS_REL);
  const worldBefore = keep.snapshotWorld(marksDir);

  // POS-2044: a file's numbers are written from the marks this printout leaves standing above it, so the framer is given the tree: main as the
  // World's own loader reads it, and the files that are about to go
  const tree = { files: new Map([...worldBefore.values()].map((w) => [relative(world, w.file).replace(/\\/g, "/"), { id: w.id, at: w.at }])),
    leaving: new Set(removed.map((slug) => publishedPathOf(slug)).filter(Boolean)) };

  // POS-1874: a note's folder is decided over S's sealed register (the register the seal's decision saved and asked; never today's `marks` rows or
  // roll), for its maker and its parent's maker alike, and over main's marks beneath a plain note's folder
  const { registry, pins } = await sealedRegisterOf(q, S);
  // the write-down's own normalization (the id, the name, the household, the bytes re-derived from the record), then its planner, which names the
  // first mark it can't file: it is asked again without that one until it has named them all
  const toPlan = eachMark(marks, (m) => m.slug, normalizeMark), toFileFrame = await fileFramer(world), unplanned = [];
  const planned = { publishedPathOf, canonBytesAt, toFileFrame, houseOf: noteHouseIn(registry, pins), marksBeneathOnMain: marksBeneathAt(world, head), savedPlaces, tree, turn: await turnsOf(q, { window, slugs: changed }) };
  let plan;
  while (!plan) try {
    plan = planStoreWriteDown(toPlan.filter((m) => !unplanned.some((u) => u.id === m.id)), planned);
  } catch (e) {
    if (!(e instanceof FoldInputRefusal)) throw e;
    if (!e.mark || unplanned.some((u) => u.id === e.mark)) throw new PrintoutRefusal(e.reason ?? "render-refused", e.detail ?? e.message);
    unplanned.push({ id: e.mark, reason: e.reason, detail: e.detail, cause: `${e.reason}: ${e.from ?? e.mark}` });
  }
  if (unplanned.length) throw leaveOut(unplanned);
  plan.held.push(...noHouse, ...[...hands.left].map(([slug, why]) => ({ id: slug, by: slug.split("/")[0], slug: slug.slice(slug.indexOf("/") + 1), household: null,
    locked_window: null, path: publishedPathOf(slug), held_by_filing_of: null, crossing_output: why, as_filed: true })));
  const sameBatch = new Set(plan.held.filter((h) => h.same_batch).map((h) => h.id));
  const upserts = plan.households.flatMap((h) => h.upserts);
  const planHeld = new Set(plan.held.map((h) => h.id));
  // …unless it can be written now and main never had its file: then it was only waiting, and it is printed. A file main once had is lost, and nobody said so.
  const writes = new Map(upserts.map((u) => [u.id, u.path]));
  const onceOnMain = (id) => git(world, ["log", "--format=%H", "HEAD", "--", writes.get(id)]).split("\n").filter(Boolean).some((sha) => {
    try { return filingOccupantId(writes.get(id), git(world, ["show", `${sha}:${writes.get(id)}`])) === id; } catch { return false; /* the commit that took it away */ }
  });
  const lost = askedAgain.filter((id) => !leftOut.has(id) && !planHeld.has(id) && !(writes.has(id) && !onceOnMain(id)));
  if (lost.length) throw new PrintoutRefusal("ground-welcomes-unbound", `S${S.sealed_settlement} holds a ground's welcome of ${lost.join(", ")}, which stands in S and is not on main, and nothing on record says why: nothing was printed`);
  const backIn = leftBefore.filter((slug) => !leftOut.has(slug) && !sHeld.has(slug) && !planHeld.has(slug));   // one the plan holds is not on main yet
  const printedPath = new Map([...upserts.map((u) => [u.id, u.path]), ...plan.unchanged.map((u) => [u.id, u.path])]);

  for (const u of upserts) {
    const full = join(world, u.path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, u.bytes);
  }
  const gone = [];
  const seats = [];
  for (const slug of removed) {
    const p = publishedPathOf(slug);
    if (!p) { gone.push({ slug, path: null, note: "not on main: nothing to remove" }); continue; }
    rmSync(join(world, p), { force: true });
    seats.push(join(world, dirname(p)));
    gone.push({ slug, path: p });
  }
  for (let seat of seats) {
    while (seat !== marksDir && seat.startsWith(marksDir) && existsSync(seat) && !holdsAStandingMark(seat)) {
      rmSync(seat, { recursive: true, force: true });
      seat = dirname(seat);
    }
  }
  let reframed;
  const decided = new Set([...upserts, ...plan.unchanged].map((u) => join(world, u.path))), near = new Set(), respelled = [];
  let rounds = 1;
  for (let round = 1; !reframed; round++) try {
    rounds = round;
    // POS-2044: what this printout decided stands where it was given, in the frame the World reads it in, and another household's mark
    // stands where it stood when the mark around it moves (§ keepPlacesAcrossFrames); then the frames that changed (§ keepWorldAcross)
    const kept = keepPlacesAcrossFrames(keep, marksDir, worldBefore, { intended: new Map((plan.framed ?? []).map((f) => [f.id, f.from])), decided, near });
    // and the World's own pass, as before (it skips what this printout decided, and what stands as near as a number can): nothing is left for it to write, and its proof reads
    // every other file back, the ones just put back among them
    reframed = [...respelled, ...kept, ...keep.keepWorldAcross(marksDir, worldBefore, { skip: new Set([...decided, ...near]) })];
  } catch (e) {
    if (!(e instanceof keep.ReframeRefusal || e?.name === "ReframeRefusal")) throw e;
    const { fixed, stuck } = respell(keep, marksDir, worldBefore, { skip: decided });
    respelled.push(...fixed);
    if (!fixed.length || round > 16)
      {
      const detail = `a mark nested in a frame this settlement changed cannot keep its world position exactly (${[e.message, ...[...(e.refused ?? []), ...stuck].filter((r) => r.reason).map((r) => `${r.id}: ${r.reason}`)].join("; ")}). The sweep would have kept or held the frame back, which is a decision after the seal; the change that moved the frame was not printed, and a later settlement tries it again`;
      const frames = framesBehind([...(e.refused ?? []), ...stuck, ...fixed], worldBefore, keep.snapshotWorld(marksDir), new Set([...changed, ...removed]));
      if (!frames.length) throw new PrintoutRefusal("reframe-refused", detail, { refused: e.refused ?? [] });
      throw leaveOut(frames.map((id) => ({ id, reason: "reframe-refused", detail, cause: `reframe-refused: ${id}` })));
    }
  }

  // A round that was refused may have written some first, and the next finds those right and names them no more: the tree says which they are, each once
  if (rounds > 1) {
    const norm = (p) => String(p).replace(/\\/g, "/"), ours = new Set([...decided].map(norm)), now = keep.snapshotWorld(marksDir);
    reframed = [...new Map([...[...now].filter(([id, is]) => { const was = worldBefore.get(id); return was && norm(was.file) === norm(is.file) && !ours.has(norm(is.file)) && (was.fileAt?.x !== is.fileAt?.x || was.fileAt?.y !== is.fileAt?.y); })
      .map(([id, is]) => ({ id, file: is.file, frame_from: worldBefore.get(id).frame ?? null, frame_to: is.frame ?? null })), ...reframed].map((r) => [norm(r.file), r])).values()];
  }

  const wall = wallRegistryAt(world, head);
  const householdOf = new Map(entries.map((m) => [m.slug, m.household]));
  const registryChange = { added: [], removed: [], set: [], reclassed: [] };
  const published = {}, unlisted = [];
  const named = (slug, key = householdOf.get(slug)) => { try { return oneMarks(slug, () => sketchbookNameFor(key, wall), key); } catch (e) { if (!e.each) throw e; unlisted.push(...e.each); return null; } };
  for (const [slug, row] of Object.entries(prev.published ?? {})) {
    if (leftOut.has(slug)) { published[slug] = row; continue; }   // its file did not change, so neither does its row
    const sealed = sealedRegistry.get(slug);
    if (!sealed) { registryChange.removed.push(slug); continue; }
    if (printedPath.has(slug) && changed.includes(slug)) {
      const next = { household: named(slug), path: printedPath.get(slug), class: sealed.class };
      if (JSON.stringify(next) !== JSON.stringify(row)) registryChange.set.push(slug);
      published[slug] = next;
    } else if (row.class !== sealed.class) {
      published[slug] = { ...row, class: sealed.class };
      registryChange.reclassed.push(slug);
    } else published[slug] = row;
  }
  const stillOut = new Set([...waiting].filter((slug) => !printedPath.has(slug)));
  const missing = [...sealedRegistry].filter(([slug]) => !Object.hasOwn(prev.published ?? {}, slug)).sort((a, b) => a[1].ord - b[1].ord);
  // POS-2003: any other mark a settlement printed and couldn't register, which a later clearing registered (its receipt names it)
  const caughtUp = missing.length ? new Set(await everCaughtUp(q, { window })) : new Set();
  for (const [slug, sealed] of missing) {
    if (leftOut.has(slug)) continue;
    const path = printedPath.get(slug) ?? publishedPathOf(slug);
    // a return that a settlement printed and couldn't register (it couldn't read the World's rules, POS-1875) is registered here, its file already
    // on main and nothing of it changed, so its house is read from the seal as any entry's is. So is any mark caught up that way (POS-2003), while
    // main still files it: one whose file was taken off main after its clearing is no late entry, and goes the road any admitted mark does with
    // no file (POS-2025 files it again; else the named refusal below), never skipped unlisted
    const late = back.has(slug) || (caughtUp.has(slug) && !!path);
    const key = householdOf.get(slug) ?? (path && late ? houseOrNull(houseOf, sRows, slug) : null);
    const household = key ? named(slug, key) : null;
    if (unlisted.some((u) => u.id === slug)) continue;
    if (!household && late) continue;   // no house is on record for its owner any more: it waits for its row, and stops nobody
    // A RETURNING MARK THAT CAN'T BE FILED HERE WAITS, AND SO DOES WHAT HANGS ON IT (POS-1776): held after its seal, or by it, each is left
    // out of the file, named in the holds, and looked for again at the next printout (§ returnsInPlay). The rest is printed.
    if (!path && (hangsOn(slug, stillOut) || waited.has(slug) || sameBatch.has(slug))) continue;
    if (inHands.has(slug) && !printedPath.has(slug)) continue;   // left as its file is (POS-2025)
    const refusal = registryRowRefusal({ slug, path, household, held: plan.held, returning: savedPlaces });
    if (refusal) { unlisted.push({ id: slug, ...refusal, cause: `${refusal.reason}: ${slug}` }); continue; }
    published[slug] = { household, path, class: sealed.class };
    registryChange.added.push(slug);
  }
  if (unlisted.length) throw leaveOut(unlisted);
  const registryText = `${JSON.stringify({ ...prev, published }, null, 2)}\n`;
  if (registryText !== prevText) writeFileSync(join(world, REGISTRY_REL), registryText);

  // the printed tree's welcome relation, beside the printed marks and BEFORE the fold that reads them (POS-1629, § writeSealedGroundWelcomes)
  const groundWelcomes = await writeSealedGroundWelcomes(world, S, { ...welcome, held: heldEntriesOf(S), planHeld: [...plan.held, ...[...leftOut.keys()].map((id) => ({ id, crossing_output: "left-out" }))] });

  // the derived files: the world's own fold, over the store's stakes at S's town sha. THE FRESH FRAME (Wright, POS-1628, 2026-12-15: "The
  // fresh printout passes its frame explicitly"): this fold runs before the printout's commit exists, so `--printout-frame` (a flag, no
  // value) tells the World to bind the relation to this working tree as printed, and a tree without its relation refuses rather than
  // fall back to an older printout's. A World CLI from before POS-1628 reads its arguments by name and ignores it.
  const stakeRows = stakes ?? await stakesFromStore({ query: q }, { townSha: S.town_sha });
  const scratch = join(world, ".git", "printout-stakes.json");
  writeFileSync(scratch, `${JSON.stringify(stakeRows, null, 1)}\n`);
  const fold = spawnSync(process.execPath, [join(world, "tools", "marks-fold.mjs"), "--stakes", scratch, "--printout-frame"], { cwd: world, encoding: "utf8", maxBuffer: 1 << 28 });
  if (fold.status !== 0)
    throw new PrintoutRefusal("fold-refused", `the world's fold could not write the derived files: ${String(fold.stderr || fold.stdout).trim().slice(0, 400)}`);
  // WLD-224: a parcel this printout published that newly took in an older foreign mark, for the keeper. A note, never an outcome.
  const parcelCaptureReport = await parcelCapturesAfterFold(world, { publishedIds: upserts.map((u) => u.id), beforeText: canonBytesAt(STATE_REL) });

  const summary = { written: upserts.length, unchanged: plan.unchanged.length, removed: gone.filter((g) => g.path).length, reframed: reframed.length };
  const receipt = {
    settlement: S.sealed_settlement, window, snapshot: { id: S.id, digest: S.digest, town_sha: S.town_sha },
    base: { settlement: P.sealed_settlement ?? null, window: P.window_id, printout_sha: P.printout_sha ?? null, world: head },
    changed: changed.length, written: upserts.map((u) => ({ id: u.id, path: u.path })), unchanged: plan.unchanged.map((u) => u.id),
    removed: gone, reframed: reframed.map((r) => ({ id: r.id ?? null, file: r.file ? relative(world, r.file).replace(/\\/g, "/") : null })),
    framed: plan.framed, registry: registryChange,
    // WLD-230: marks the write-down planner held because their filing is another id's published file (and their dependents): not written
    held_path_collision: plan.held, held_path_collision_count: plan.held.length,
    // the marks this printout could not place, each with why, as they stood on main; and those an earlier one left out that this one carried
    ...(leftOut.size ? { left_out: await leftOutRows(q, S, sRows, leftOut) } : {}),
    // for how many settlements in a row, this one counted, each mark has waited, left out here or held by the write-down
    ...(leftOut.size || planHeld.size ? { waits: Object.fromEntries([...new Set([...leftOut.keys(), ...planHeld])].sort().map((id) => [id, (waitedFor.get(id) ?? 0) + 1])) } : {}),
    ...(backIn.length ? { back_in: backIn } : {}),
    // THE SEAL'S HELD LIST (095): what the settlement decided before its seal not to publish, each with why; never written here
    sealed_held: (typeof S.held === "string" ? JSON.parse(S.held) : S.held) ?? [],
    // POS-1629: the printed tree's welcome relation (WORLD/ground-welcomes.json): how many pairs, how many of S's lines it merged, and each
    // line left out because S's held list or this printout's write-down plan held a record it names (each absent id with its source and cause)
    ground_welcomes: groundWelcomes,
    // WLD-224: the World's own report of a parcel this printout published taking in an older foreign mark (§ parcelCapturesAfterFold);
    // absent when the World predates the check
    ...(parcelCaptureReport ? { parcel_captures: parcelCaptureReport } : {}),
    // where each mark was filed from: the seal, never the live table (sealedHouseOf, firstSealedWindows)
    filed_from: { household: "the register sealed with this settlement", locked_window: "the first seal that carried the version", register_digest: S.register_digest ?? null },
  };
  // DRY writes the files and commits nothing; `quiet` says whether the printout would change anything on main
  // (the carrier is in the printout's own paths: the tree's welcomes are part of what it prints, POS-1629)
  const printedPaths = [MARKS_REL, REGISTRY_REL, groundWelcomes.path, ...DERIVED.filter((p) => existsSync(join(world, p)))];
  // QUIET IS ABOUT THE MARKS (settlement-auto.sh § THE OUTCOME: `quiet` answers --recurring's question no): a printout that moves only the
  // relation (the first after POS-1629, or a welcome spoken or ended with no mark moving) is quiet, its commit carrying the relation alone
  const markPaths = printedPaths.filter((p) => p !== groundWelcomes.path);
  if (dryRun) return { status: "dry", quiet: !git(world, ["status", "--porcelain", "--", ...markPaths]).trim(), ...receipt, summary };

  git(world, ["add", "-A", "--", ...printedPaths]);
  const stagedPaths = git(world, ["diff", "--cached", "--name-only"]).split("\n").filter(Boolean);
  const staged = stagedPaths.length > 0;
  const marksMoved = stagedPaths.some((p) => p !== groundWelcomes.path);
  // EVERY SETTLEMENT IS PRINTED (POS-1025/a), a quiet one too: a settlement that changed nothing on main
  // is an EMPTY printout commit, so each settlement has its own commit, dated when it printed, for its tag
  // to stand on. A tag on an older commit would date the settlement by that commit (settlements-backfill
  // reads the window and published_at off the tagged commit's date) and stand two numbers on one commit.
  const message = printoutMessage({ settlement: S.sealed_settlement, window, snapshotId: S.id, digest: S.digest, townSha: S.town_sha,
    written: summary.written, removed: summary.removed, reframed: summary.reframed, from: P, quiet: !marksMoved, carrierOnly: staged && !marksMoved, leftOut: [...leftOut.keys(), ...new Set(plan.held.filter((h) => !h.as_filed && !leftOut.has(h.id)).map((h) => h.id))], backIn });
  git(world, ["commit", "--quiet", ...(staged ? [] : ["--allow-empty"]), "-F", "-"], { input: message });
  return { status: marksMoved ? "printed" : "quiet", ...receipt, summary, commit: git(world, ["rev-parse", "HEAD"]).trim() };
}

/**
 * THE KEEPER'S NOTE (WLD-224; Darko, 2026-11-20 15:48 EST: "isn't it just admit normally? and it gets flagged to the worldkeeper for
 * coordination"). The World's own question, asked as its sweep asked it, of the fold this printout just wrote: World
 * tools/parcel-captures.mjs § parcelCaptures, from the clone being printed, over the ids this printout published, with main's folded
 * `placementParent` BEFORE the printout (its world-state.json at HEAD) as the prior parent, so a pair that already filed there is not
 * new. It decides nothing: admission, containment and publication are the seal's and the fold's.
 *
 * ABSENT IS NOT EMPTY: null when the World predates the check (no such tool: nothing to say, as before), the World's report when it
 * looked (`{ checked: true, parcels_checked, events }`), and `{ checked: false, why }` when the look could not be made, so a blind
 * printout is never read as a quiet one. Never throws.
 */
export async function parcelCapturesAfterFold(world, { publishedIds, beforeText }) {
  const tool = join(world, "tools", "parcel-captures.mjs");
  if (!existsSync(tool)) return null;
  try {
    const { parcelCaptures } = await import(pathToFileURL(tool).href);
    if (typeof parcelCaptures !== "function") return null;
    let before;
    try { before = beforeText ? JSON.parse(beforeText) : null; } catch { before = null; }
    if (!Array.isArray(before?.marks))
      return { checked: false, why: "main's folded world before this printout could not be read, so a new pair could not be told from one that already filed under its parcel" };
    const prior = new Map(before.marks.map((m) => [m.id, m.placementParent ?? null]));
    return parcelCaptures({
      state: JSON.parse(readFileSync(join(world, STATE_REL), "utf8")),
      publishedIds,
      priorParentOf: (id) => prior.get(id) ?? null,
    });
  } catch (e) {
    return { checked: false, why: `the folded world could not be read for parcel captures: ${String(e?.message ?? e).slice(0, 200)}` };
  }
}

/**
 * WHY A SEALED REGISTRY ROW CANNOT BE FILED, or null when it can. A row the printout neither wrote nor main files is "unprintable"; when
 * the reason is that the write-down planner HELD the mark (WLD-230: its planned filing is another id's published file, or it files
 * under a held mark) the refusal says so by name, with whose filing, instead of the generic words. The refusal is the same refusal (a
 * refused printout publishes nothing and alarms): this does not decide whether a sealed-published mark whose file would overwrite
 * another's should print around the hold. PURE.
 */
export function registryRowRefusal({ slug, path, household, held = [], returning = new Map() }) {
  if (path && household) return null;
  const h = (held ?? []).find((x) => x.id === slug);
  // POS-1212: a mark the planner held for want of a filing (a declared parent it cannot find; no maker) is no collision: say what it is, and still print nothing
  if (h && (h.crossing_output === "parent-unresolved" || h.crossing_output === "no-maker")) return { reason: "filing-held-unfileable",
    detail: `the sealed registry holds ${slug}, and the write-down held it (${h.crossing_output}): ${h.crossing_output === "parent-unresolved"
      ? `it declares parent ${h.declared_parent ?? "(unnamed)"}, which could not be found, so it has no filing` : "it has no maker, so it has no filing"}. Printing it would file it where nobody said it belongs, so it was not printed (POS-1212: a named hold, never a guess)` };
  if (h) return { reason: "filing-held-by-another-id",
    detail: `the sealed registry holds ${slug}, and the write-down held it (${h.crossing_output}): its filing ${h.path ?? "(none)"} is ${h.held_by_filing_of}'s ${returning.has(h.held_by_filing_of) ? "own, going back to it in this same settlement" : "published file"}${h.depends_on ? `, and it files under ${h.depends_on}` : ""}. Printing it would overwrite that file or hang it under another's mark, so it was not printed (WLD-230; the filing layout that keeps both is the class fix)` };
  return { reason: "registry-unprintable", detail: `the sealed registry holds ${slug} and neither this printout nor main files it: a row the file cannot say where it stands` };
}

/**
 * THE PRINTOUT COMMIT'S MESSAGE. It ends in a `Window: <id>` trailer: the window the sealed snapshot closed, which settlements-backfill
 * prefers to naming a window by the clock (POS-940; POS-354 fix c, Darko 2026-10-10: "settlement-auto.sh writes a `Window: <id>`
 * trailer, and the backfill prefers it"). A clearing 12 h or more late would otherwise leave the backfill naming the SUCCESSOR window,
 * with no snapshot, permanently. The retired script's `name_window` amended the sweep's commit; the printout is the commit the tag
 * now blesses, so it says its window itself.
 *
 * ITS FIRST LINE IS A SHARED SHAPE (Wright, POS-1628, 2026-12-15): `settlement: S<n> printout — <written> written, <removed> removed,
 * <reframed> re-framed`, em dash, matched whole by the World to locate P, the latest printout, for every committed read of the welcome
 * relation (World tools/ground-welcomes.mjs § PRINTOUT_SUBJECT). Change it on both sides together: each side's test pins it. PURE.
 */
export function printoutMessage({ settlement, window, snapshotId, digest, townSha, written, removed, reframed, from, quiet, carrierOnly = false, leftOut = [], backIn = [] }) {
  return `settlement: S${settlement} printout — ${written} written, ${removed} removed, ${reframed} re-framed`
    + `\n\nThe settlement's printout of its sealed snapshot (POS-1025): window ${window}, snapshot ${snapshotId} ${digest}, town ${townSha ?? "-"}.`
    + `\nMeasured from S${from?.sealed_settlement ?? "?"} (window ${from?.window_id}). Nothing here was decided after the seal.`
    + (quiet && carrierOnly ? "\nThe settlement changed no mark on main: its printout carries only its ground welcomes (WORLD/ground-welcomes.json, POS-1629), so it is printed and tagged like every other."
      : quiet ? "\nThe settlement changed nothing on main: an empty printout, so it is printed and tagged like every other." : "")
    + `\n\n${[...leftOut.map((slug) => `Left-out: ${slug}`), ...backIn.map((slug) => `Back-in: ${slug}`), `Window: ${window}`].join("\n")}`;
}

/** The annotated tag's message: the pair the notary certifies, and the town line snapshot-backfill reads. PURE. */
export function tagMessage({ settlement, window, snapshotId, digest, townSha }) {
  return `S${settlement} · window ${window} · snapshot ${snapshotId}\n\n`
    + `The settlement's own printout of its sealed snapshot (POS-1025; Darko 2026-11-13, "Every settlement").\n`
    + `settlement: ${settlement}\nwindow: ${window}\nsnapshot: ${snapshotId}\ndigest: ${digest}\nTown ${townSha ?? "-"}\n`;
}

/** The digest a settlement tag's message names, or null. PURE. */
export const digestOfTagMessage = (text) => /^digest: ([0-9a-f]{64})$/m.exec(String(text ?? ""))?.[1] ?? null;

/**
 * THE TAG, idempotent and never moved: `settlement/S<n>` at `commit`. An existing tag on the same commit
 * naming the same digest is done; any other existing tag is REFUSED (old tags are never rewritten).
 */
export async function tagSettlement(q, { world, window, commit, dryRun = false }) {
  const S = await snapshotHeader({ query: q }, { window }) ?? (dryRun ? await savedHeaderOf(q, window) : null);
  if (!S || S.sealed_settlement == null) throw new PrintoutRefusal("no-seal", `window ${window} has no numbered seal`);
  const tag = `${TAG_PREFIX}${S.sealed_settlement}`;
  const full = git(world, ["rev-parse", `${commit}^{commit}`]).trim();
  let existing = null;
  try { existing = git(world, ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`]).trim(); } catch { existing = null; }
  if (existing) {
    const msg = (() => { try { return git(world, ["for-each-ref", `refs/tags/${tag}`, "--format=%(contents)"]); } catch { return ""; } })();
    if (existing === full && digestOfTagMessage(msg) === S.digest) return { status: "already-tagged", tag, commit: full, digest: S.digest };
    throw new PrintoutRefusal("tag-conflict",
      `${tag} already stands at ${existing.slice(0, 12)}${digestOfTagMessage(msg) ? ` naming digest ${digestOfTagMessage(msg).slice(0, 12)}` : " with no digest"}; this printout is ${full.slice(0, 12)} for digest ${S.digest.slice(0, 12)}. A settlement tag is never moved or rewritten`,
      { tag, existing, commit: full });
  }
  const message = tagMessage({ settlement: S.sealed_settlement, window, snapshotId: S.id, digest: S.digest, townSha: S.town_sha });
  if (dryRun) return { status: "would-tag", tag, commit: full, message };
  git(world, ["tag", "-a", tag, full, "-F", "-"], { input: message });
  return { status: "tagged", tag, commit: full, digest: S.digest };
}

/** THE RECORD (095 § record_printout): the store keeps the printout's sha once; the world-marks head moves for the highest. */
export async function recordPrintout(q, { window, commit }) {
  const { rows: [r] } = await q("SELECT * FROM record_printout($1, $2)", [window, commit]);
  return { status: "recorded", settlement: r.settlement, commit: r.printout_sha, head_advanced: r.advanced };
}

// ── the CLI ─────────────────────────────────────────────────────────────────

const argOf = (n) => { const i = process.argv.indexOf(n); return i === -1 ? null : process.argv[i + 1]; };

async function main() {
  const mode = process.argv[2];
  const window = Number(argOf("--window"));
  const world = argOf("--world");
  const commit = argOf("--commit");
  const dryRun = process.argv.includes("--dry-run");
  const usage = "usage: settlement-printout.mjs print --world <clone> --window <W> [--since-window <W0>] [--town-repo <town clone>] [--dry-run] | tag --world <clone> --window <W> --commit <sha> [--dry-run] | record --window <W> --commit <sha>";
  if (!["print", "tag", "record"].includes(mode) || !Number.isInteger(window)
    || (mode !== "record" && (!world || !existsSync(world))) || (mode !== "print" && !/^[0-9a-f]{40}$/.test(commit ?? ""))) {
    console.error(usage); process.exit(2);
  }
  if (!process.env.WORLD2_CLEARING_URL) { console.error("WORLD2_CLEARING_URL missing (role clearing_job)"); process.exit(2); }
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: process.env.WORLD2_CLEARING_URL });
  await client.connect();
  const q = (text, args) => client.query(text, args);
  let out;
  try {
    if (mode === "print") {
      const since = argOf("--since-window");
      const townRepo = argOf("--town-repo") ?? process.env.TOWN_CLONE ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "town-clone");
      out = await printSettlement(q, { world, window, sinceWindow: since == null ? null : Number(since), dryRun, townRepo });
    } else if (mode === "tag") out = await tagSettlement(q, { world, window, commit, dryRun });
    else out = await recordPrintout(q, { window, commit });
  } catch (e) {
    out = e instanceof PrintoutRefusal
      ? { status: "refused", refused: e.reason, detail: e.detail, ...(e.refused ? { reframe: e.refused } : {}) }
      : { status: "refused", refused: "printout-tripped", detail: String(e?.message ?? e).slice(0, 600) };
  } finally {
    await client.end().catch(() => {});
  }
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.status === "refused" ? 1 : 0);
}

const invokedDirectly = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (invokedDirectly) await main();
