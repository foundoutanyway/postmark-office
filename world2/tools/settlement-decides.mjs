// settlement-decides.mjs — THE SETTLEMENT'S LAST TWO DECISIONS, MADE BEFORE ITS SEAL (POS-1025).
//
// RULED (Darko, 2026-11-13). 09:08 EST, POS-365/a "Printout only": git becomes a printout of each
// settlement. 15:1x EST, POS-1025/c "Report only": "What publishes is decided inside the settlement and stays
// fixed." Rivet's build disposition (4, 6): the settlement fixes the publication, unpublish and withdrawal
// decisions before the seal and the printout only renders them; the old retire step's effects stay
// (retired_cause, the return to drafts, the alerts and the carry), made in the settlement's decision stage
// instead of fed back from a printout after the seal.
//
// ── WHAT WAS STILL DECIDED AFTER THE SEAL, AND MOVES HERE ───────────────────
//
// The clearing already makes every other outcome the sweep used to (clearing-job.mjs's header: "the
// clearing's transitions are the sweep's existing outcomes, renamed"; 5.5 escrow presence and 5.6 the parcel
// cap were ported before). Two doors out of canon were left to the sweep and to retire-unpublished.mjs after
// the push, and this file is both of them, in the clearing's transaction, after step 7's recompute:
//
//   THE WITHDRAWAL (WLD-88). A standing mark whose OWNER's latest mark act is a withdraw leaves canon and
//     retires as `settlement-withdraw`, returned to no drafts: the author let it go (fold-delta.mjs § THE
//     THIRD TERM's predicate, the one reader both ever had). A slug locked again this window waits for the
//     next one, as the fold input deferred it: the docket wins its own crossing. EXCEPT A HOLD PRINTOUT
//     (WLD-179; Darko, 2026-11-16: "Withdrawal wins is the correct short-term solution"): a docket row the
//     hold write-through printed (`isHoldPrintout`, the fold input's own scalar discriminator) is nobody's
//     act of the maker's, so the maker's withdrawal wins it here, as it did there. A later re-declaration
//     by the maker still wins, because the owed predicate reads the owner's LATEST mark act.
//
//   THE COMMONS UNPUBLISH (WLD-51). A registered commons mark with no stamps behind it at the window's town
//     sha leaves canon and retires as `settlement-unpublish`, and goes back to its household's drafts in the
//     same transaction (WLD-51 G1). THE RULE IS THE WORLD'S and is imported, never copied: tools/unpublish-
//     verdict.mjs (with mark-kind's `isHeld` and mark-standing's `townOwned`) out of the world checkout at the
//     store's pinned law sha, as parcel-cap.mjs imports the fold's limits. Its inputs, in the store's terms:
//       entry     the registry row as it stands before this window (settlement_publications, 095)
//       escrow    escrow_projection at the window's town sha (escrow-presence.mjs § escrowPresenceAt)
//       standing  the mark's tier as step 7 just walked it (`marks.data.tier`), null when it does not stand
//       pathOnMain  the row is not STALE (095: a seeded row whose path was not the mark's filing); a stale
//                 row is never swept under the world's STALE_ROWS "skip"
//       held      the mark is printed held (`data.held_by`)
//     A town-owned mark is never a candidate (the sweep's own exclusion). An input the store cannot answer
//     (no escrow read at this sha, no world checkout) makes the verdict UNCHECKED: the mark is kept, and the
//     window's receipt names every one. Kept is the safe side: a mark is never taken on a rule not read.
//
// Then THE REGISTRY, kept as the sweep kept the file: each mark this window locked (riders and hold
// write-throughs included) is (re)admitted at the class its tier walks now, except a HAND-OFF (the hold
// fields alone moved: mark-kind.mjs § holdOnlyChange), which is not a publication and changes nothing but a
// drop's class; the town's own marks are never registered. Both doors close their row. A settlement that can't read the rules registers
// nothing, though it still prints what it locked; the next that can catches those marks up, by the commons rule first (POS-2003,
// § printedUnregistered).
//
// A retirement moves ground, so when either door took anything the standing is walked again before the seal:
// the snapshot is the World as the settlement decided it, and the printout renders exactly that.

import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import { filingHolds, normalizeMark } from "../../src/store-writedown.mjs";
import { renderedMark } from "./mark-render.mjs";
import { everReturned, filedOnMainOf, lastPrintedOf, lateReturns, publishedPathReader, savedPlacesOf, turnsOf } from "./settlement-printout.mjs";

import { retireMarks, returnToDrafts, recomputeStanding } from "./materialize.mjs";
import { registerRowsNow, registerOfVersions } from "../../src/world-snapshot.mjs";
import { noteHouseIn } from "../../src/households.mjs";
import { marksBeneathAt } from "../../src/world-journal.mjs";
import { escrowPresenceAt } from "./escrow-presence.mjs";
import { WITHDRAWN_OWED_SELECT, isHoldPrintout } from "./fold-delta.mjs";
import { recordFromRow } from "./mark-render.mjs";

export const UNPUBLISH_CAUSE = "settlement-unpublish";
export const WITHDRAW_CAUSE = "settlement-withdraw";

/**
 * The world's own rules at the pinned law, or the reason they could not be read. Never a default: an
 * unreadable rule makes the unpublish UNCHECKED (kept), exactly as parcel-cap.mjs's unreadable law judges no
 * limit and says so.
 */
export async function worldRulesAt(worldRepo, lawSha) {
  if (!worldRepo) return { rules: null, reason: "no --world-repo: the clearing holds no world checkout to read the unpublish rule from" };
  if (!lawSha) return { rules: null, reason: "the store pins no world-law sha" };
  try {
    const { materializeAtRef } = await import("../../src/world-branches.mjs");
    const dir = join(materializeAtRef(worldRepo, lawSha, "tools"), "tools");
    const [verdict, kind, standing] = await Promise.all([
      import(pathToFileURL(join(dir, "unpublish-verdict.mjs")).href),
      import(pathToFileURL(join(dir, "mark-kind.mjs")).href),
      import(pathToFileURL(join(dir, "mark-standing.mjs")).href),
    ]);
    if (typeof verdict.unpublishVerdict !== "function" || typeof kind.isHeld !== "function"
      || typeof kind.holdOnlyChange !== "function" || typeof standing.townOwned !== "function")
      return { rules: null, reason: `the law at ${lawSha.slice(0, 12)} lacks the unpublish rule (unpublish-verdict, mark-kind or mark-standing)` };
    return { rules: { unpublishVerdict: verdict.unpublishVerdict, rowClassOf: verdict.rowClassOf ?? ((c) => (c === "market" ? "commons" : c)),
      // WLD-51 G2: a commons AND a home row are candidates and the walk decides; the rule's own list, read at the pinned law
      isCandidateRow: verdict.isCandidateRow ?? ((e) => e?.class === "commons" || e?.class === "home"),
      isHeld: kind.isHeld, holdOnlyChange: kind.holdOnlyChange, townOwned: standing.townOwned }, reason: null };
  } catch (e) {
    return { rules: null, reason: `the unpublish rule at the pinned law ${lawSha.slice(0, 12)} could not be read from ${worldRepo}: ${String(e?.message ?? e).slice(0, 160)}` };
  }
}

/**
 * THE FILING HOLD, BEFORE THE SEAL (WLD-230; Wright, 2026-11-22 00:13Z: "decide the hold before the seal … the collision check
 * belongs to settlement-decides. The held mark is never admitted as sealed-published; it's named in the seal's held list, with
 * whose filing it met, and stays undelivered in the store for the layout fix. The printout then never meets it.").
 *
 * The write-down planner's own question (store-writedown.mjs § filingHolds), asked of the marks this window would admit, against
 * the main the printout will print onto: the last PRINTED settlement's commit (world_snapshots.printout_sha), read in the clearing's
 * world checkout by the printout's own path reader. Nothing new is judged: a mark whose planned filing is another id's published
 * file, or whose filing was planned under one, is held, exactly as the planner would hold it after the seal.
 *
 * `{ held: Map(slug → hold), against, unchecked }`. When main cannot be read here (no checkout, nothing printed yet, the commit not in
 * the checkout) nothing is held and `unchecked` says why: the mark is admitted as before, and a sealed-published row the printout
 * then cannot file still refuses by name (settlement-printout.mjs § registryRowRefusal), so a blind decision is never a silent one.
 *
 * A MARK A LATE STAMP BROUGHT BACK (`back`; `restored`, those of this very window) is asked at the place it was last saved (POS-1776; settlement-printout.mjs § savedPlacesOf), as the
 * printout will file it. That place is in the World's past, and the clearing's checkout holds one commit, so it is read in `worldHistory`,
 * the whole-history checkout the law is read from (deploy/world2-clearing.sh). A window with no such mark never opens that checkout. A
 * mark whose place can't be read is held by name ("saved-place-unread"); the others are checked as ever. So is a returning mark when the
 * last printout is in neither checkout: something may stand at its place, and admitted blind it would stop the whole printout there.
 */
export async function filingHoldsBeforeSeal(q, { worldRepo, worldHistory = null, windowId = null, restored = [], back = new Set(), again = new Set(), rows }) {
  const none = (why) => ({ held: new Map(), against: null, unchecked: why });
  if (!rows.length) return { held: new Map(), against: null, unchecked: null };
  if (!worldRepo) return none("no --world-repo: main's filings could not be read, so no filing was checked before the seal");
  const { rows: [last] } = await q("SELECT sealed_settlement, printout_sha FROM world_snapshots WHERE printout_sha IS NOT NULL ORDER BY sealed_settlement DESC LIMIT 1");
  if (!last) return none("no settlement has been printed yet, so there is no printout's main to check filings against");
  const head = String(last.printout_sha);
  const has = (repo) => { try { execFileSync("git", ["-C", repo, "cat-file", "-e", `${head}^{commit}`], { stdio: "ignore", timeout: 5000 }); return true; } catch { return false; } };
  if (!has(worldRepo)) {
    if (!back.size || !worldHistory || !has(worldHistory)) return { ...none(`the last printout ${head.slice(0, 12)} (S${last.sealed_settlement}) is not in ${worldRepo}, so its filings could not be read`),
      held: new Map(rows.filter((r) => back.has(r.slug)).map((r) => [r.slug, { id: r.slug, path: null, held_by_filing_of: null, crossing_output: "saved-place-unread" }])) };
    worldRepo = worldHistory;
  }
  const savedPlaces = windowId == null ? null
    : await savedPlacesOf(q, { window: windowId, slugs: rows.map((r) => r.slug), restored, repos: [worldHistory, worldRepo], main: { repo: worldRepo, sha: head } });
  const canonBytesAt = (path) => {
    try { return execFileSync("git", ["-C", worldRepo, "show", `${head}:${path}`], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }); }
    catch { return null; }
  };
  const marks = rows.map((row) => normalizeMark({ slug: row.slug, kind: row.kind, by: row.owner, household: row.household ?? row.owner,
    ...renderedMark({ ...row, first_claimed: null, first_claim_submitted_at: null }) }));
  // POS-1874: a note's folder over the register this decision saves (the one S seals and the printout reads back), never a live
  // `marks.household` or today's standing rows; and main's marks beneath a plain note's folder (the reverse maker-folder case)
  const { registry, pins } = await registerOfVersions(await registerRowsNow({ query: q }));
  // A WAITING MARK WHOSE OWNER IS ON NO HOUSEHOLD'S LIST ANY MORE (POS-2025) has nowhere to be filed until the owner is on one again; what
  // hangs on it waits with it. (A new mark never gets here so: the clearing asks for its house first.)
  const houseOf = noteHouseIn(registry, pins), held = new Map(), homeless = new Set();
  const onNoList = (by) => !houseOf(by) || houseOf(by) === `solo:${by}`;
  for (const m of marks) if (again.has(m.id) && onNoList(m.by)) { homeless.add(m.id); held.set(m.id, { id: m.id, path: null, held_by_filing_of: null, crossing_output: "no-sealed-household" }); }
  for (let grew = homeless.size > 0; grew;) {
    grew = false;
    for (const m of marks) {
      const under = m.fileRec?.parent_id ?? null;
      if (!homeless.has(under) || homeless.has(m.id) || !["naming", "predicated", "predicate"].includes(m.fileRec?.kind)) continue;
      homeless.add(m.id); grew = true;
      held.set(m.id, { id: m.id, path: null, held_by_filing_of: null, crossing_output: "parent-held", held_under: under });
    }
  }
  const { holds } = filingHolds(marks, { publishedPathOf: publishedPathReader(worldRepo, head), canonBytesAt, houseOf, marksBeneathOnMain: marksBeneathAt(worldRepo, head),
    savedPlaces, noPlace: homeless, turn: await turnsOf(q, { window: windowId, slugs: rows.map((r) => r.slug) }) });
  for (const [slug, h] of holds) if (!held.has(slug)) held.set(slug, h);
  return { held, against: { settlement: Number(last.sealed_settlement), printout_sha: head }, unchecked: null };
}

/**
 * THE SEAL'S FILING HOLDS, as the decision seals them (clearing-job.mjs). PURE. A hold is one of two kinds, and each is sealed as what it is (POS-1212):
 * a COLLISION (the planned filing is another id's published file, or was planned under one: WLD-230) keeps its path and whose file it met; a mark with NO FILING
 * (a declared parent the planner cannot find, or no maker) is sealed with its cause (`held: "parent-unresolved" | "no-maker"`) and the parent it declared, never as
 * a collision with null words. A slug already held for another reason (`takenSlugs`) is not sealed twice.
 */
// The holds with NO FILING, each sealed with its own cause. POS-1874 adds two from the maker-folder rule (world-journal.mjs § makerFolderRule): a note on
// another household's mark whose house or parent's house cannot be told, and one whose `<parent dir>/<maker>/` folder is itself a record.
export const NO_FILING_HOLDS = new Set(["parent-unresolved", "no-maker", "household-unresolved", "maker-folder-is-a-record", "title-is-a-maker-folder",
  "no-sealed-household",   // POS-2025: a waiting mark whose owner is on no household's list
  "saved-place-unread", "parent-filed-elsewhere", "saved-place-unframed"]);   // POS-1776: a mark a late stamp brought back: where it was last saved could not be read, is under its parent no longer, or can't be written there
export function sealedFilingHeld(filingHeld, takenSlugs = new Set()) {
  return (filingHeld ?? []).filter((h) => !takenSlugs.has(h.slug)).map((h) => (h.crossing_output === "parent-held" && !h.held_by_filing_of
    ? { slug: h.slug, held: "parent-held", path: null, held_under: h.held_under }   // under a mark that has no filing: nobody's file is met
    : NO_FILING_HOLDS.has(h.crossing_output)
    ? { slug: h.slug, held: h.crossing_output, path: h.crossing_output === "parent-filed-elsewhere" ? h.path : null, ...(h.declared_parent ? { declared_parent: h.declared_parent } : {}) }
    : { slug: h.slug, held: "filing-collision", path: h.path, held_by_filing_of: h.held_by_filing_of, ...(h.held_under ? { held_under: h.held_under } : {}) }));
}

/** A sealed filing hold as the planner says it: the shape before § sealedFilingHeld. Null for a hold of another kind (a limit, a town return). PURE. */
export function plannedHoldOf(h) {
  if (h?.held === "filing-collision") return { path: h.path ?? null, held_by_filing_of: h.held_by_filing_of ?? null, crossing_output: h.held_under ? "parent-held" : "path-held-by-another-id", ...(h.held_under ? { held_under: h.held_under } : {}) };
  if (h?.held !== "parent-held" && !NO_FILING_HOLDS.has(h?.held)) return null;
  return { path: h.path ?? null, held_by_filing_of: null, crossing_output: h.held, ...(h.declared_parent ? { declared_parent: h.declared_parent } : {}), ...(h.held_under ? { held_under: h.held_under } : {}) };
}

/** The printout line for one sealed filing hold: truthful about which kind it is. `returned`: the marks a late stamp brings back to their places in this same settlement; `parentDir`: the folder a returning note's parent is filed in now (POS-1776); `sameBatch`: the place goes to another mark of this same settlement (POS-2025). PURE. */
export function filingHeldWords(h, returned = new Set(), parentDir = null, sameBatch = false) {
  if (h.held === "parent-filed-elsewhere")
    return `  ⚑ held: ${h.slug} — a late stamp brought it back to ${h.path}, and the mark it continues, ${h.declared_parent}, is filed in ${parentDir ?? "another folder"} now, so that place is under it no longer (POS-1776); sealed not published, its store row kept`;
  if (h.held === "parent-unresolved")
    return `  ⚑ held: ${h.slug} — it declares parent ${h.declared_parent ?? "(unnamed)"}, which cannot be found, so it has no filing (POS-1212); sealed not published, its store row kept`;
  if (h.held === "no-sealed-household") return `  ⚑ held: ${h.slug} — its owner is on no household's list, so it has nowhere to be filed (POS-2025); sealed not published, its store row kept`;
  if (h.held === "parent-held") return `  ⚑ held: ${h.slug} — the mark it hangs on, ${h.held_under}, waits too (POS-2025); sealed not published, its store row kept`;
  if (h.held === "no-maker") return `  ⚑ held: ${h.slug} — it has no maker, so it has no filing (POS-1212); sealed not published, its store row kept`;
  if (h.held === "household-unresolved")
    return `  ⚑ held: ${h.slug} — a note on ${h.declared_parent ?? "(unnamed)"} whose maker's or parent's household cannot be told, so it is not filed under the maker's name on a guess (POS-1874); sealed not published, its store row kept`;
  if (h.held === "maker-folder-is-a-record")
    return `  ⚑ held: ${h.slug} — its maker's folder under ${h.declared_parent ?? "(unnamed)"} is itself a mark, and filing there would change its parent (POS-1874); sealed not published, its store row kept`;
  if (h.held === "title-is-a-maker-folder")
    return `  ⚑ held: ${h.slug} — its title names a maker's folder under ${h.declared_parent ?? "(unnamed)"} that already holds notes, and filing there would change their parent (POS-1874); sealed not published, its store row kept`;
  if (h.held === "saved-place-unread")
    return `  ⚑ held: ${h.slug} — a late stamp brought it back, and where it was last saved could not be read, so it is not filed on a guess (POS-1776); sealed not published, its store row kept`;
  if (h.held === "saved-place-unframed")
    return `  ⚑ held: ${h.slug} — a late stamp brought it back, and it can't be written where it was last saved (POS-1776); sealed not published, its store row kept`;
  if (returned.has(h.held_by_filing_of))
    return `  ⚑ held: ${h.slug} — its filing ${h.path} is ${h.held_by_filing_of}'s, which a late stamp brings back to it in this same settlement (POS-1776); sealed not published, its store row kept`;
  if (sameBatch)
    return `  ⚑ held: ${h.slug} — its filing ${h.path} goes to ${h.held_by_filing_of} in this same settlement, whose turn came first (POS-2025); sealed not published, its store row kept`;
  return `  ⚑ held: ${h.slug} — its filing ${h.path} is ${h.held_by_filing_of}'s on main (WLD-230); sealed not published, its store row kept`;
}

/**
 * THE MARKS STILL HELD FROM THE PRINTED WORLD, found afresh (POS-2025): they stood in the settlement before this one, stand still, no settlement
 * has published them, and the last printout has no file for them. `skip`: those another rule of this window already asks. The town's own marks and the
 * law's are not looked for: their files change by hand in the World's repository, so one without a file may have been taken out on purpose. Nor is
 * a mark some settlement once carried (049), unless the last seal names it as held: it had a file, and somebody took it away.
 *
 * `{ rows, leftOut, named, read }`: `rows`, each `{ slug, tier }`; `leftOut`, those of them a settlement did admit and its printout couldn't
 * file (their registry row is closed first, so they are admitted anew); `named`, Map(slug → hold), what the last settlement's seal said it held
 * for want of a filing and is standing yet; `read`, false when the last printout can't be read: then `rows` is empty because nobody looked, and
 * `named` is what stays.
 */
async function stillHeld(q, { windowId, before, repos, skip }) {
  const { rows: [prev] } = await q(
    `SELECT window_id, marks_digest, held FROM (
       SELECT window_id, marks_digest, held FROM world_snapshots WHERE window_id IS NOT NULL
       UNION ALL SELECT d.window_id, d.header->>'marks_digest', NULLIF(d.header->'held', 'null'::jsonb) FROM settlement_decisions d
        WHERE NOT EXISTS (SELECT 1 FROM world_snapshots s WHERE s.window_id = d.window_id)) p WHERE window_id < $1 ORDER BY window_id DESC LIMIT 1`, [windowId]);
  if (!prev) return { rows: [], leftOut: [], named: new Map(), read: true };
  const { rows: standing } = await q(
    `SELECT m.slug, m.data->>'tier' AS tier, c.mark IS NOT NULL AS carried FROM marks m JOIN world_snapshot_marks l ON l.marks_digest = $1 AND l.slug = m.slug
       LEFT JOIN mark_carried c ON c.mark = m.slug LEFT JOIN settlement_publications r ON r.slug = m.slug AND r.to_window IS NULL
      WHERE m.status = 'standing' AND m.kind <> 'class' AND m.owner <> 'the-town' AND COALESCE(m.household, '') NOT LIKE '%:the-town'
        AND (r.slug IS NULL OR c.mark IS NULL)
      ORDER BY m.slug`, [prev.marks_digest]);
  const mine = standing.filter((m) => !skip.has(m.slug)), known = new Set(mine.map((m) => m.slug));
  const named = new Map((Array.isArray(prev.held) ? prev.held : []).filter((h) => known.has(h.slug)).map((h) => [h.slug, plannedHoldOf(h)]).filter(([, h]) => h));
  const last = mine.length ? await lastPrintedOf(q, { repos, slugs: mine.map((m) => m.slug) }) : null;
  const rows = last ? mine.filter((m) => !last.filed.has(m.slug) && !last.listed.has(m.slug) && (!m.carried || named.has(m.slug))) : [];
  return { rows: rows.map(({ slug, tier }) => ({ slug, tier })), leftOut: rows.filter((m) => before.has(m.slug)).map((m) => m.slug), named, read: Boolean(last) || !mine.length };
}

/**
 * THE MARKS A SETTLEMENT PRINTED WITHOUT REGISTERING THEM (POS-2003; Bevel, 2026-12-30: catch up at the next settlement that can read the
 * pinned World rules, rather than stop the settlement). A settlement that can't read the rules leaves the registry as it was (`registry.unchecked`
 * on its receipt), yet its claims lock and its printout files them; with no row, no later settlement would ever ask the commons rule of them, and
 * they would stand for good, whatever stood behind them. A late return is found again by its own receipt (§ settlementDecides); this finds the rest
 * the same way, from the clearings' own evidence and nothing new: each window whose receipt says its registry was unchecked, the slugs it locked,
 * standing now with no live row. Never the town's, never a class.
 *
 * ONLY WHAT WAS PUBLISHED, AND IS STILL: the last printout files it or lists it, and main as this clearing sees it (its `--world-repo`, refreshed to
 * main's tip before the run) still files it (settlement-printout.mjs § filedOnMainOf). A mark the seal held has no file and is § stillHeld's to ask;
 * one whose file was taken off main, by a printout or by anyone since, isn't caught up either, so the next printout is never handed a row it has
 * no file to list for. And only a publication: a lock that moved only the hold fields (mark-kind.mjs § holdOnlyChange), asked of the version that
 * window sealed against the one sealed before it, is a hand-off, which no settlement registers (so founding estate stays out). One later lock that
 * published is enough.
 *
 * `{ rows: [{ slug, tier, locked_window }], read, why }`, `locked_window` the first window that published it unregistered. `read` is false, with
 * `why`, when the last printout or main now can't be read: then nobody knows, and they wait for the next settlement that can.
 */
async function printedUnregistered(q, { windowId, repos, main, skip, rules }) {
  const { rows } = await q(
    `SELECT c.slug, m.data->>'tier' AS tier, array_agg(DISTINCT c.window_id ORDER BY c.window_id) AS windows
       FROM windows w JOIN claims c ON c.window_id = w.id AND c.status = 'locked' AND c.slug IS NOT NULL
       JOIN marks m ON m.slug = c.slug AND m.status = 'standing'
       LEFT JOIN settlement_publications r ON r.slug = c.slug AND r.to_window IS NULL
      WHERE w.id < $1 AND w.receipts->'settlement'->'registry'->>'unchecked' IS NOT NULL AND r.slug IS NULL
        AND m.kind <> 'class' AND m.owner <> 'the-town' AND COALESCE(m.household, '') NOT LIKE '%:the-town'
      GROUP BY c.slug, m.data->>'tier' ORDER BY c.slug`, [windowId]);
  const mine = rows.filter((r) => !skip.has(r.slug));
  if (!mine.length) return { rows: [], read: true };
  const last = await lastPrintedOf(q, { repos, slugs: mine.map((r) => r.slug) });
  if (!last) return { rows: [], read: false, why: "the last printout could not be read, so the marks printed unregistered were not looked for; they wait" };
  const once = mine.filter((r) => last.filed.has(r.slug) || last.listed.has(r.slug));
  // and main still files it now: a file taken off main since that printout is left as it is, never registered with nothing to list
  const tip = once.length ? filedOnMainOf(main, once.map((r) => r.slug)) : { filed: new Set() };
  if (!tip) return { rows: [], read: false, why: "main as this clearing sees it could not be read, so whether the marks printed unregistered are still filed was not known; they wait" };
  const printed = once.filter((r) => tip.filed.has(r.slug));
  // each window's sealed version of each slug, and the one sealed before it: asked once per window
  const byWindow = new Map();
  for (const r of printed) for (const w of r.windows.map(Number)) byWindow.set(w, [...(byWindow.get(w) ?? []), r.slug]);
  const sealedAt = new Map();
  for (const [w, slugs] of byWindow) sealedAt.set(w, { before: await previousVersions(q, w, slugs), then: await previousVersions(q, w + 1, slugs) });
  const out = [];
  for (const r of printed) {
    const first = r.windows.map(Number).find((w) => {
      const { before, then } = sealedAt.get(w);
      const now = then.get(r.slug), prior = before.get(r.slug);
      return now && (!prior || !rules.holdOnlyChange(recordOf(prior), recordOf(now)));
    });
    if (first !== undefined) out.push({ slug: r.slug, tier: r.tier, locked_window: first });
  }
  return { rows: out, read: true };
}

/** The registry as it stands now (its live rows), by slug. */
async function liveRegistry(q) {
  const { rows } = await q("SELECT slug, class, stale, ord, from_window FROM settlement_publications WHERE to_window IS NULL");
  return new Map(rows.map((r) => [r.slug, { ...r, ord: Number(r.ord), from_window: Number(r.from_window) }]));
}

/** A version row (054) or a marks row, as the record the world's hand-off rule compares. */
const recordOf = (row) => (row ? { ...recordFromRow({ ...row, first_claimed: null, first_claim_submitted_at: null }), held_by: row.data?.held_by ?? undefined } : null);

/**
 * Each slug's version in the window's previous settlement, as its row (054's canonical jsonb), or nothing. The previous settlement
 * is the newest window before this one that was sealed OR decided and saved, not sealed yet (095 § 4; Wright 2026-11-22 03:26Z:
 * "previous-state reads include the saved decisions"): a decision's lists are in the store from its clearing on, and its seal will
 * name exactly them.
 */
export const PREVIOUS_LIST_SQL = `
  WITH decided AS (
    SELECT window_id, marks_digest FROM world_snapshots WHERE window_id IS NOT NULL
    UNION ALL
    SELECT d.window_id, d.header->>'marks_digest' FROM settlement_decisions d
     WHERE NOT EXISTS (SELECT 1 FROM world_snapshots s WHERE s.window_id = d.window_id))
  SELECT sm.slug, v.row
    FROM decided p
    JOIN world_snapshot_marks sm ON sm.marks_digest = p.marks_digest
    JOIN mark_versions v ON v.digest = sm.digest
   WHERE p.window_id = (SELECT max(window_id) FROM decided WHERE window_id < $1)
     AND sm.slug = ANY($2::text[])`;
async function previousVersions(q, windowId, slugs) {
  if (!slugs.length) return new Map();
  const { rows } = await q(PREVIOUS_LIST_SQL, [windowId, slugs]);
  return new Map(rows.map((r) => [r.slug, typeof r.row === "string" ? JSON.parse(r.row) : r.row]));
}

/**
 * THE EXISTING TAKEAWAYS, AS THE SEAL'S HELD LIST (POS-1025 port 5; Rivet 2026-11-22 01:11Z, "carry existing town/R11 removal
 * outcomes before seal; no new eligibility"). On w48 the crossing folded the sealed settlement with its words and limits
 * (world-settlement.mjs § settlementTakesAway) and withheld what that fold took away from git; the store rows stood. Before the
 * seal, the same fold over the World about to be sealed names the same marks, and each standing one is held: never written by the
 * printout, never admitted to the registry, its store row kept. `t` is that fold's answer (`decide: true`: every town return is
 * part of the decided removal, its targets saved for the settlement crossing to pay), or null with `unread` when it could not run,
 * when w48's fallback holds (fold-input-cli.mjs § FORECAST_STANDING_SQL): the clearings' over-limit forecasts still standing, with
 * their own ground. → `{ held: Map(slug → entry), townReturns: [{ mark, leaving }], account }`.
 */
export async function takeawaysBeforeSeal(q, t, { unread = null } = {}) {
  const held = new Map();
  const standing = async (slugs) => {
    if (!slugs.length) return new Set();
    const { rows } = await q("SELECT slug FROM marks WHERE status = 'standing' AND slug = ANY($1::text[])", [slugs]);
    return new Set(rows.map((r) => r.slug));
  };
  if (!t) {
    const { FORECAST_STANDING_SQL, STANDING_GROUND_SQL } = await import("./fold-input-cli.mjs");
    const { ownGroundOf } = await import("../../src/world-settlement.mjs");
    const { rows } = await q(FORECAST_STANDING_SQL);
    const forecast = [...new Set(rows.map((r) => String(r.slug)))].sort();
    const { rows: ground } = await q(STANDING_GROUND_SQL);
    const away = new Set(forecast);
    for (const sl of ownGroundOf(forecast, ground.map((r) => ({ slug: r.slug, household: r.household, at: r.geometry?.at, extent: r.geometry?.extent, parent: r.parent_slug })))) away.add(sl);
    for (const sl of [...away].sort()) held.set(sl, { slug: sl, held: "limit-forecast" });
    return { held, townReturns: [], account: { unread, withheld_by_forecast: forecast } };
  }
  const townReturns = (t.town_targets ?? []).map((r) => ({ mark: String(r.mark), leaving: [...r.leaving].map(String).sort() }));
  const townOf = new Map();
  for (const r of townReturns) for (const s of r.leaving) if (!townOf.has(s)) townOf.set(s, r.mark);
  const limits = new Set([...(t.limit_parcels ?? []), ...(t.vetoes?.limits_unread ?? []).map((l) => String(l.mark))]);
  const slugs = [...new Set([...t.slugs].map(String))].sort();
  const live = await standing(slugs);
  for (const sl of slugs) {
    if (!live.has(sl)) continue;
    held.set(sl, townOf.has(sl) ? { slug: sl, held: "town-return", mark: townOf.get(sl) }
      : limits.has(sl) ? { slug: sl, held: "limit" } : { slug: sl, held: "taken-away" });
  }
  return {
    held, townReturns,
    account: {
      ...(t.stances ? { stances: t.stances } : {}),
      ...(t.stances_not_counted ? { stances_not_counted: t.stances_not_counted } : {}),
      ...(t.stance_returns_whole ? { stance_returns_whole: t.stance_returns_whole } : {}),
      limits: t.vetoes?.limits ?? [],
      ...(t.vetoes?.limits_unread ? { limits_unread: t.vetoes.limits_unread } : {}),
    },
  };
}

/**
 * THE STEP (clearing-job.mjs § 7.5). Runs inside the clearing's transaction, after step 7. Writes the two
 * doors' retirements, the drafts, and the registry; walks the standing again if anything left.
 *
 * `takeAway`: the clearing's question of what the settlement's words and limits take away (port 5, § takeawaysBeforeSeal), asked
 * after the retirements and before the registry, over the World about to be sealed; its held marks are never admitted.
 *
 * `restored`: the marks a late stamp brought back this window (POS-1776, clearing-job.mjs § 6.15). Their registry row closed when they
 * left, so each is a publication again and is admitted like a locked one. They are not on the docket, so they defer no withdrawal.
 * Each is `{ slug, left_window }`, as the receipt names it.
 *
 * AND THE ONES STILL WAITING FOR THEIR PLACE (Bevel, 2026-12-29: "Retry their outstanding printing at each settlement while they remain
 * eligible"): brought back at an earlier window, standing since, and not printed: in no registry row, because the seal held them, or in one
 * the World's file never took in, because the printout did. Each is asked again here at every settlement, with every note that hangs on it
 * and waits with it, so they are admitted at the first that finds the place free. And it is asked first whether it still stands by
 * the commons rule, like any mark: with no row the rule never saw it, and a mark whose stamps went home while it waited isn't owed a place.
 *
 * AND EVERY OTHER MARK STILL HELD FROM THE PRINTED WORLD (POS-2025; Bevel, 2026-12-29: "A hold is deferral, not rejection; clearing its
 * obstruction must not require resubmission"). No list of them is kept, so none can fall off one: each settlement finds them afresh (§ stillHeld),
 * judges each by the commons rule like any mark, and asks its filing again. What still waits is in this seal's held list, with its reason.
 *
 * AND THE MARKS A SETTLEMENT PRINTED WHILE IT COULDN'T READ THE RULES (POS-2003; Bevel, 2026-12-30: catch up when the pinned rules can be read,
 * never stop the settlement): locked and printed there, never registered (§ printedUnregistered). With the rules read, each is asked the commons
 * rule like any mark, and one still standing is admitted here, at this window and at the end of the order, named in `registry.caught_up` with
 * the window that locked it. Its file is on main already, so nothing is planned for it.
 *
 * @returns `log` (the clearing takes it off), and the window receipt's `settlement` account: `{ withdrawn, unpublished, drafts, deferred,
 *   unchecked, rules, registry: { admitted, reclassed, closed, unchanged }, restanding, taken_away?, town_returns? }`
 */
export async function settlementDecides(q, { windowId, townSha, lawSha, worldRepo, worldHistory = null, recompute = recomputeStanding, takeAway = null, restored = [] }) {
  const { rules, reason } = await worldRulesAt(worldRepo, lawSha);
  const { rows: lockedRows } = await q(
    "SELECT DISTINCT slug FROM claims WHERE window_id = $1 AND status = 'locked' AND slug IS NOT NULL", [windowId]);
  const locked = new Set(lockedRows.map((r) => r.slug));
  const before = await liveRegistry(q);

  // ── the withdrawal: the owner let it go ──
  const { rows: owed } = await q(WITHDRAWN_OWED_SELECT);
  // WLD-179: the docket rows a hold printout wrote (the window's own marks rows, as the fold input read them:
  // `marks.locked_window` is this window), which a maker's withdrawal wins
  const docketOwed = owed.filter((r) => locked.has(r.slug)).map((r) => r.slug);
  const holdPrinted = new Set();
  if (docketOwed.length) {
    const { rows: docketRows } = await q(
      "SELECT slug, data FROM marks WHERE status = 'standing' AND locked_window = $1 AND slug = ANY($2::text[])", [windowId, docketOwed]);
    for (const r of docketRows) if (isHoldPrintout(r)) holdPrinted.add(r.slug);
  }
  const deferred = docketOwed.filter((s) => !holdPrinted.has(s));
  const overHold = docketOwed.filter((s) => holdPrinted.has(s));
  const withdrawSlugs = owed.filter((r) => !locked.has(r.slug) || holdPrinted.has(r.slug)).map((r) => r.slug);
  const withdrawn = await retireMarks(q, { slugs: withdrawSlugs, windowId, cause: WITHDRAW_CAUSE });
  const gone = new Set(withdrawn.retired.map((r) => r.slug));

  // ── the returns still waiting for their place (POS-1776) ──
  const now = new Set(restored.map((r) => r.slug));
  const free = (slug) => !now.has(slug) && !locked.has(slug) && !gone.has(slug);
  const ever = (await everReturned(q, { window: windowId })).filter(free);
  const onMain = ever.length || now.size ? await lastPrintedOf(q, { repos: [worldRepo, worldHistory], slugs: ever }) : null;
  const still = [...(await lateReturns(q, { window: windowId, slugs: ever.filter((slug) => !before.has(slug) || (onMain && !onMain.listed.has(slug) && !onMain.filed.has(slug))) })).keys()];
  // a note hangs on a mark by its own word (`parent_id`) or, from the old filing, by the row it continues; only one with no file of its own waits
  const hanging = still.length || now.size ? (await q(
    `WITH RECURSIVE hang AS (
       SELECT id, slug FROM marks WHERE status = 'standing' AND slug = ANY($1::text[])
       UNION SELECT m.id, m.slug FROM marks m JOIN hang h ON m.parent = h.id OR m.data->>'parent_id' = h.slug
        WHERE m.status = 'standing' AND m.kind IN ('naming', 'predicated', 'predicate'))
     SELECT slug FROM hang WHERE NOT slug = ANY($1::text[]) ORDER BY slug`, [[...still, ...now]])).rows.map((r) => r.slug).filter(free) : [];
  const theirs = hanging.length ? await lastPrintedOf(q, { repos: [worldRepo, worldHistory], slugs: hanging }) : null;
  const unprinted = [...still, ...(theirs ? hanging.filter((slug) => !theirs.filed.has(slug) && !theirs.listed.has(slug)) : [])];
  const waiting = unprinted.length ? (await q("SELECT slug, data->>'tier' AS tier FROM marks WHERE status = 'standing' AND slug = ANY($1::text[]) ORDER BY slug", [unprinted])).rows : [];

  // ── every other mark still held from the printed World (POS-2025) ──
  const heldYet = await stillHeld(q, { windowId, before, repos: [worldRepo, worldHistory], skip: new Set([...locked, ...gone, ...now, ...waiting.map((w) => w.slug)]) });
  for (const slug of heldYet.leftOut) { await q("UPDATE settlement_publications SET to_window = $2 WHERE slug = $1 AND to_window IS NULL", [slug, windowId]); before.delete(slug); }

  // ── the marks a settlement printed while it couldn't read the rules, and never registered (POS-2003) ──
  // Asked only with the rules read: they are judged by the commons rule first, like every mark here, and admitted only if they still stand.
  const caughtUp = rules ? await printedUnregistered(q, { windowId, repos: [worldRepo, worldHistory], main: worldRepo, rules,
    skip: new Set([...locked, ...gone, ...now, ...waiting.map((w) => w.slug), ...heldYet.rows.map((w) => w.slug)]) }) : { rows: [], read: true };

  // ── the commons unpublish: the world's rule, at the pinned law ──
  const unchecked = [];
  const unpublishSlugs = [];
  // POS-1293: the World's own candidate list (commons and home, WLD-51 G2), so a home row now walking market is asked the walk too;
  // its standing, held state, backing and path still decide. Unread rules keep the commons-only list the receipt always named.
  const isCandidate = rules?.isCandidateRow ?? ((e) => e.class === "commons");
  const candidates = [...before.values(), ...[...waiting, ...heldYet.rows, ...caughtUp.rows].filter((w) => !before.has(w.slug)).map((w) => ({ slug: w.slug, class: rules ? rules.rowClassOf(w.tier) : "commons", stale: false }))].filter((e) => isCandidate(e) && !gone.has(e.slug)).sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const escrow = candidates.length ? await escrowPresenceAt(q, { townSha }) : new Map();
  if (candidates.length) {
    const { rows: standingRows } = await q(
      "SELECT slug, owner, household, data FROM marks WHERE status = 'standing' AND slug = ANY($1::text[])", [candidates.map((e) => e.slug)]);
    const markOf = new Map(standingRows.map((r) => [r.slug, r]));
    for (const entry of candidates) {
      const m = markOf.get(entry.slug) ?? null;
      if (!rules) { unchecked.push({ slug: entry.slug, why: reason }); continue; }
      if (m && rules.townOwned({ by: m.owner, household: m.household })) continue;
      const v = rules.unpublishVerdict({ class: entry.class, path: entry.slug }, {
        escrow: escrow === null ? null : (escrow.get(entry.slug) ?? 0),
        pathOnMain: !entry.stale,
        standing: m ? (m.data?.tier ?? null) : null,
        held: () => rules.isHeld({ held_by: m?.data?.held_by ?? null }),
      });
      if (v.unpublish === null) unchecked.push({ slug: entry.slug, why: v.why });
      else if (v.unpublish === true && m) unpublishSlugs.push(entry.slug);
    }
  }
  const unpublished = await retireMarks(q, { slugs: unpublishSlugs, windowId, cause: UNPUBLISH_CAUSE });
  const drafts = await returnToDrafts(q, { slugs: unpublished.retired.map((r) => r.slug), windowId, cause: UNPUBLISH_CAUSE });
  for (const r of unpublished.retired) gone.add(r.slug);

  // ── the standing again, when ground left ──
  let restanding = null;
  if (gone.size) {
    const again = await recompute(q);
    restanding = { recomputed: again.standing.length, moved: again.moved.length, moves: again.moved.slice(0, 25), ...(again.notes?.length ? { notes: again.notes } : {}) };
  }

  // ── what the settlement's words and limits take away (port 5): held, never admitted, its store row kept ──
  const taken = takeAway ? await takeAway() : { held: new Map(), townReturns: [], account: null };

  // ── the registry, kept as the sweep kept the file ──
  const registry = { admitted: [], reclassed: [], closed: [], unchanged: 0, hand_offs: [], unchecked: rules ? null : reason,
    // POS-2003: the marks admitted here that a settlement printed while it couldn't read the rules, each with the window that locked it
    ...(caughtUp.rows.length ? { caught_up: [] } : {}),
    ...(caughtUp.read ? {} : { caught_up_unchecked: caughtUp.why }) };
  let filing = { held: new Map(), against: null, unchecked: null };
  const closeRow = async (slug) => {
    const { rowCount } = await q("UPDATE settlement_publications SET to_window = $2 WHERE slug = $1 AND to_window IS NULL", [slug, windowId]);
    return rowCount > 0;
  };
  for (const slug of [...gone].sort()) if (await closeRow(slug)) registry.closed.push(slug);
  const back = new Set([...now, ...waiting.map((w) => w.slug)].filter((slug) => !gone.has(slug)));
  const again = new Set(heldYet.rows.map((w) => w.slug).filter((slug) => !gone.has(slug)));
  const caught = new Map(caughtUp.rows.filter((w) => !gone.has(w.slug)).map((w) => [w.slug, w]));
  const published = new Set([...locked, ...back, ...again, ...caught.keys()]);
  if (rules && published.size) {
    const slugs = [...published].filter((s) => !gone.has(s) && !taken.held.has(s)).sort();
    const { rows: nowRows } = await q(
      "SELECT slug, kind, owner, household, body, geometry, data FROM marks WHERE status = 'standing' AND slug = ANY($1::text[])", [slugs]);
    const prev = await previousVersions(q, windowId, slugs);
    // WLD-230, before the seal: the window's marks planned as one batch (a dependent files under its batch parent), against the
    // printout's main; a held mark is never admitted as sealed-published (§ filingHoldsBeforeSeal). A mark caught up (POS-2003) is on main
    // already, filed where the printout put it: nothing is planned for it
    filing = await filingHoldsBeforeSeal(q, { worldRepo, worldHistory, windowId, restored, back, again, rows: nowRows.filter((r) => !caught.has(r.slug)) });
    const { rows: [{ top }] } = await q("SELECT coalesce(max(ord), -1) AS top FROM settlement_publications");
    let nextOrd = Number(top) + 1;
    for (const row of nowRows.sort((a, b) => (a.slug < b.slug ? -1 : 1))) {
      if (rules.townOwned({ by: row.owner, household: row.household })) continue;   // the town's own marks are never registered
      if (filing.held.has(row.slug)) continue;                                        // held: not published, its store row kept
      const cls = rules.rowClassOf(row.data?.tier ?? null);
      if (!cls) continue;
      const was = before.get(row.slug) ?? null;
      const prior = prev.get(row.slug) ?? null;
      // a mark caught up was judged a publication at the window that locked it (§ printedUnregistered), not against the last seal
      const handOff = prior && !caught.has(row.slug) ? rules.holdOnlyChange(recordOf(prior), recordOf(row)) : false;
      if (handOff) {
        // A HAND-OFF IS NOT A PUBLICATION (POS-688): the row stays what it was, and founding estate stays out
        // of it. A DROP onto ground takes the class its new place walks (D4 step 3). A drop is a hand-off that ends unheld: from
        // hands, or (POS-1293) between two unheld snapshots, where the take and the set-down both fell between them and what the
        // rule saw is the owner that changed (holdOnlyChange asks it of two unheld records). A take alone ends held: not a drop.
        const dropped = !rules.isHeld({ held_by: row.data?.held_by ?? null });
        registry.hand_offs.push(row.slug);
        if (!was || !dropped || was.class === cls) continue;
      } else if (was && was.class === cls && !was.stale) { registry.unchanged += 1; continue; }
      if (was) {
        await closeRow(row.slug);
        await q("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, $2, false, $3, $4)",
          [row.slug, cls, was.ord, windowId]);
        registry.reclassed.push({ slug: row.slug, from: was.class, to: cls, ...(was.stale ? { was_stale: true } : {}) });
      } else {
        // admitted at THIS window, at the end of the order: the registry says when it took the mark in, never when the mark printed
        await q("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, $2, false, $3, $4)",
          [row.slug, cls, nextOrd++, windowId]);
        registry.admitted.push({ slug: row.slug, class: cls });
        if (caught.has(row.slug)) registry.caught_up.push({ slug: row.slug, class: cls, locked_window: caught.get(row.slug).locked_window });
      }
    }
  }
  // NOT READ IS NOT "NOTHING WAITS" (POS-2025): with the printed World or its rules unread, nothing was asked, so what the last settlement held is
  // held still, for the reason it gave. Whatever no list named is found by the next settlement that can read.
  if (!rules || !heldYet.read || (again.size && !filing.against)) for (const [slug, h] of heldYet.named)
    if (!gone.has(slug) && !taken.held.has(slug) && !filing.held.has(slug)) filing.held.set(slug, { id: slug, ...h });

  return {
    // for the clearing's log, never its receipt: the marks going back to their places, and where a returning note's parent is filed now
    log: { returning: new Set([...now, ...still]), parentDirs: new Map([...filing.held].filter(([, h]) => h.parent_dir).map(([slug, h]) => [slug, h.parent_dir])),
      sameBatch: new Set([...filing.held].filter(([, h]) => h.same_batch).map(([slug]) => slug)) },
    withdrawn: withdrawn.retired.map((r) => r.slug),
    unpublished: unpublished.retired.map((r) => r.slug),
    drafts,
    ...(deferred.length ? { deferred } : {}),
    // WLD-179: the hold printouts a maker's withdrawal won, each also in `withdrawn` when it retired
    ...(overHold.length ? { over_hold_printout: overHold.filter((s) => gone.has(s)) } : {}),
    ...(unchecked.length ? { unchecked } : {}),
    rules: rules ? "read" : reason,
    escrow: escrow === null ? "unread" : "read",
    registry,
    // WLD-230: THE SEAL'S HELD LIST, each mark not admitted with the filing it met; `filing_check` says what main it was checked
    // against, or why it could not be (then nothing was held, and the printout's named refusal stays the backstop)
    ...(filing.held.size ? { filing_held: [...filing.held.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([slug, h]) => ({ slug, path: h.path ?? null,
      held_by_filing_of: h.held_by_filing_of ?? null, crossing_output: h.crossing_output ?? null, ...(h.declared_parent ? { declared_parent: h.declared_parent } : {}), ...(h.held_under ? { held_under: h.held_under } : {}) })) } : {}),
    // POS-2025: the marks still held from the printed World that were asked again here, or that nobody could look for them
    ...(heldYet.rows.length ? { asked_again: heldYet.rows.map((w) => w.slug) } : {}),
    ...(heldYet.read ? {} : { not_asked_again: "the last printed World could not be read, so the marks still held from it were not looked for; the last settlement's holds stand" }),
    ...(filing.against || filing.unchecked ? { filing_check: filing.against ? { against: filing.against } : { unchecked: filing.unchecked } } : {}),
    // PORT 5: the marks the settlement's words and limits take away, held by the seal, and the town returns its removal pays
    ...(taken.held.size ? { taken_away: [...taken.held.values()].sort((a, b) => (a.slug < b.slug ? -1 : 1)) } : {}),
    ...(taken.townReturns.length ? { town_returns: taken.townReturns } : {}),
    ...(taken.account ? { takeaway: taken.account } : {}),
    ...(restanding ? { restanding } : {}),
  };
}
