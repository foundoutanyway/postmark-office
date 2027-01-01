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
};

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
  return { settled_window, held_path_collision, left_out, held_from };
}

export function heldFiling(facts, id, window) {
  if (window == null || facts.settled_window == null || !(Number(window) <= facts.settled_window)) return null;
  return facts.held_path_collision?.find((h) => h?.id === id && h.locked_window != null
    && String(h.locked_window) === String(window) && h.crossing_output === "path-held-by-another-id"
    && typeof h.held_by_filing_of === "string" && h.held_by_filing_of.trim() && h.held_by_filing_of !== id) ?? null;
}

/** The newest settlement printed without this mark's change, locked at `window`: it could not place it, and a later one tries again. */
export function leftOut(facts, id, window) {
  if (window == null || facts?.settled_window == null || !(Number(window) <= facts.settled_window)) return null;
  return facts.left_out?.find((m) => m?.id === id && m.locked_window != null && String(m.locked_window) === String(window)) ?? null;
}
