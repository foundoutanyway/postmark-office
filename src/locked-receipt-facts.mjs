import { actsQuery } from "./world2-acts.mjs";
import { settlementsFrom } from "./settlements.mjs";

async function queryRows(p, sql, params = []) {
  return p ? (await p.query(sql, params)).rows : actsQuery(sql, params);
}

const isoZ = (t) => (t == null ? null : new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z"));

/** The store's settlements, in 1.0's own shape, plus the newest window one closed. */
export async function storeSettlements(p) {
  const rows = await queryRows(p,
    `SELECT number, tag_sha, published_at, window_id, blessed_at
       FROM settlements ORDER BY number DESC`);
  if (!rows) return null;
  const lines = rows.map((r) => ({ tag: `settlement/S${r.number}`, sha: r.tag_sha, date: isoZ(r.published_at) }));
  const settledWindow = rows.reduce((w, r) => (r.window_id == null ? w : Math.max(w, Number(r.window_id))), -Infinity);
  return { rows, ...settlementsFrom(lines), settledWindow };
}

// The printout statuses that put this settlement's own commit on main
// (world2/tools/settlement-printout.mjs § printSettlement; deploy/settlement-auto.sh
// § THE PRINTOUT). Only these carry the planner's hold list as this run decided it:
// `dry` is the rehearsal; `refused` prints nothing though it says `ran: true`; and
// `already-printed` / `already-on-main` are retries that print nothing and carry no
// hold list, so they must never stand in front of the receipt that printed.
const PRINTED = new Set(["printed", "quiet"]);

// The crossing statuses a successful printout is reported under: `published`
// when it wrote marks, `quiet` when it changed nothing on main (an empty printout
// commit, pushed, tagged and recorded all the same; settlement-auto.sh § THE OUTCOME).
const CROSSED = ["published", "quiet"];

// Where the hold list was read from, named on the held answer's `cause_row`.
export const HELD_FROM = {
  printout: "crossing_receipts.receipt.printout.held_path_collision",
  store: "crossing_receipts.receipt.store.held_path_collision",
  seal: "world_snapshots.held",
};

/**
 * WHY A MARK WAITS FOR ITS FILE (POS-2025): the writer's own words for it (src/store-writedown.mjs § filingHolds, world2/tools/settlement-decides.mjs
 * § sealedFilingHeld). A mark held for any of them stands in the store, is in no printed World, and is asked again at every settlement.
 */
export const WAITS_FOR_ITS_FILE = new Set(["path-held-by-another-id", "parent-held", "parent-unresolved", "no-maker", "no-sealed-household", "household-unresolved",
  "maker-folder-is-a-record", "title-is-a-maker-folder", "parent-filed-elsewhere", "saved-place-unread", "saved-place-unframed"]);

/**
 * What a settlement's SEAL held for want of a filing (WLD-230, POS-1212, 095's `held`), in the shape of the printout's list. A mark
 * held at the seal never reaches the printout's planner, so without this its maker read, until the next settlement, that it had left.
 * `sealed`: the settlement named the mark itself, whichever window it locked at. The seal calls a taken place `filing-collision`, and a mark
 * that hangs on a held one the same with `held_under`. A hold of another kind (a limit, a town return) is not in it.
 */
export function sealHeldOf(held) {
  const list = typeof held === "string" ? JSON.parse(held) : held;
  return (Array.isArray(list) ? list : []).map((h) => ({ h, why: h?.held === "filing-collision" ? (h.held_under ? "parent-held" : "path-held-by-another-id") : h?.held }))
    .filter(({ why }) => WAITS_FOR_ITS_FILE.has(why))
    .map(({ h, why }) => ({ id: h.slug, path: h.path ?? null, held_by_filing_of: h.held_by_filing_of ?? null, crossing_output: why, sealed: true, held_from: HELD_FROM.seal }));
}

// What one receipt says about its settlement's holds, and where it says it; null
// when the receipt decided nothing (a rehearsal, a refusal, a retry). Since the
// printout cutover (POS-365) the receipt writes the list under `printout`
// (deploy/settlement-receipt.mjs); an older receipt kept it under `store`, which is
// still read for that receipt under its old test.
export function heldEvidenceOf(receipt) {
  const printout = receipt?.printout;
  if (printout?.ran === true && PRINTED.has(printout.status))
    return { held_path_collision: Array.isArray(printout.held_path_collision) ? printout.held_path_collision : [],
      ...(Array.isArray(printout.left_out) ? { left_out: printout.left_out } : {}), held_from: HELD_FROM.printout };
  const store = receipt?.store;
  if (store?.ran === true && store.rehearsal === false)
    return { held_path_collision: Array.isArray(store.held_path_collision) ? store.held_path_collision : [], held_from: HELD_FROM.store };
  return null;
}

// Read only the write-down for the newest blessed world. An earlier hold
// cannot establish what happened when a later settlement tried the filing.
// Of that world's crossings (published or quiet, the newest first), the newest
// receipt that printed answers; a retry recorded after it never hides it.
export async function lockedReceiptFacts(p = null, settled = undefined, publishedSha = null) {
  if (settled === undefined) {
    try { settled = await storeSettlements(p); } catch { settled = null; }
  }
  const settled_window = Number.isFinite(settled?.settledWindow) ? settled.settledWindow : null;
  const sha = settled?.rows[0]?.tag_sha;
  let held_path_collision = [], left_out = [], held_from = null;
  if (settled_window != null && sha && (!publishedSha || sha.startsWith(publishedSha))) {
    try {
      const rows = await queryRows(p,
        `SELECT receipt FROM crossing_receipts WHERE status = ANY($2::text[]) AND world_to = $1 ORDER BY id DESC`, [sha, CROSSED]);
      for (const row of rows ?? []) {
        const evidence = heldEvidenceOf(JSON.parse(row.receipt));
        if (evidence) { ({ held_path_collision, left_out = [], held_from } = evidence); break; }
      }
    } catch { held_path_collision = []; left_out = []; held_from = null; /* The window is independently recorded, even without a readable write-down. */ }
  }
  if (settled_window != null && sha && (!publishedSha || sha.startsWith(publishedSha))) {
    try {
      const [seal] = await queryRows(p, "SELECT held FROM world_snapshots WHERE window_id = $1", [settled_window]) ?? [];
      const sealed = sealHeldOf(seal?.held);
      // each with the window its mark locked at, for a list that names a mark no recent claim does (claim-effects.mjs § myMarksLocked)
      const at = sealed.length ? new Map((await queryRows(p, "SELECT slug, locked_window FROM marks WHERE status = 'standing' AND slug = ANY($1::text[])", [sealed.map((h) => h.id)]) ?? []).map((r) => [r.slug, r.locked_window])) : new Map();
      held_path_collision = [...held_path_collision, ...sealed.map((h) => ({ ...h, locked_window: at.get(h.id) ?? null }))];
    } catch { /* a store with no seal to read says what its receipts say */ }
  }
  return { settled_window, held_path_collision, left_out, held_from };
}

/** The hold the newest settlement put on this mark for want of a filing, or null: the one answer every door asks for (POS-2025). */
export function heldFiling(facts, id, window) {
  if (window == null || facts.settled_window == null || !(Number(window) <= facts.settled_window)) return null;
  return facts.held_path_collision?.find((h) => h?.id === id && (h.sealed || (h.locked_window != null
    && String(h.locked_window) === String(window))) && WAITS_FOR_ITS_FILE.has(h.crossing_output) && (h.crossing_output !== "path-held-by-another-id"
    || (typeof h.held_by_filing_of === "string" && h.held_by_filing_of.trim() && h.held_by_filing_of !== id))) ?? null;
}

/** The newest settlement printed without this mark's change, locked at `window`: it could not place it, and a later one tries again. */
export function leftOut(facts, id, window) {
  if (window == null || facts?.settled_window == null || !(Number(window) <= facts.settled_window)) return null;
  return facts.left_out?.find((m) => m?.id === id && m.locked_window != null && String(m.locked_window) === String(window)) ?? null;
}
