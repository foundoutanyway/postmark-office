// uat-live-attachments.mjs — UAT'S LIVE-ATTACHMENT OVERLAY, THE READ SIDE (POS-1330).
//
// Darko, 2026-12-03 (CORE-210/a): "Un-join testers the present way and accept the red record on the test site this
// week". The option he chose ends: "Rivet builds a detach the check does not trip, on the week 50 train."
//
// A tester who has joined on UAT is a member there and no longer gets the newcomer's path, so retesting the join needs
// an un-join. The present one negates the tester's pins, and the pins are the stamp ledger's identity too: old welcome
// lines then read as a stranger's and UAT's tick goes red. This overlay is the un-join that leaves the pins alone. A
// row of `uat_live_attachments` (world2/schema/104) says "on UAT, this account no longer signs in as these residents of
// this house", and `householdFor` (oauth.mjs) asks this file which (account, handle) attachments to drop.
//
// ── WHAT IT DROPS, AND WHAT IT NEVER TOUCHES ────────────────────────────────
//
//   · a PINNED handle whose pin names the account, when a row for that account lists the handle;
//   · an UNPINNED handle the login fallback would give the account (its ADDRESS `github:` line), when a row for that
//     account, or for that login, lists the handle.
//
// Every pinned handle stays in sign-in's exclusion set (oauth.mjs § loginIndex): dropping a pinned attachment never
// opens the login road to it. Nothing here reads or changes a pin, a household, a resident or the printed registry, and
// the town's verifier never sees this table. A handle the account pins LATER (it joins again) is in no row, so it is
// reachable the moment its pin lands, as every pin always was.
//
// ── ON UAT ONLY, AND THERE IT FAILS CLOSED ──────────────────────────────────
//
// The overlay is asked for when the box carries the UAT marker (deploy/uat/lib.sh § UAT_MARKER, root's file, written by
// provision.sh only after it has refused prod's box) or when OFFICE_UAT_LIVE_ATTACHMENTS=1 asks for it (the suite's
// switch; nothing sets it on a box). No switch turns it OFF where the marker stands. Prod's box has no marker, so prod's
// sign-in reads nothing here and answers exactly as before.
//
// Asked for and unreadable (the table missing, a refused grant, the office not pointed at the store) is a THROW, never
// an empty overlay: an empty answer would let every detached tester sign straight back in as their old residents.
// oauth.mjs turns it into the same 503 an unreadable pin table gets.
//
// ── READ FRESH, LIKE THE PINS ────────────────────────────────────────────────
//
// `householdFor` reads the pins on every lookup so a binding takes effect the moment its row lands (POS-343). The
// overlay is read the same way, one small SELECT per lookup, on UAT only, so a detach takes effect at its COMMIT with no
// office restart, and an already-issued bearer is judged by the overlay at its next request.
//
// THIS FILE ONLY READS. The one writer is tools/uat-detach-household.mjs, which the office never imports: the running
// office holds no detach.

import { existsSync } from "node:fs";
import { actsQuery } from "./world2-acts.mjs";

/** The marker deploy/uat/provision.sh writes on the UAT box, and only there (deploy/uat/lib.sh § UAT_MARKER). */
export const UAT_MARKER = "/etc/postmark-uat/marker";

/** The suite's switch: "1" asks for the overlay off the UAT box. Nothing on a box sets it, and nothing turns it off. */
export const OVERLAY_ENV = "OFFICE_UAT_LIVE_ATTACHMENTS";

let markerStands = null; // the marker is root's and outlives the process: looked for once

/** Does sign-in read the overlay here? True on the UAT box (its marker), or when the suite's switch asks. */
export function overlayAsked(env = process.env, { marker = null } = {}) {
  if (env?.[OVERLAY_ENV] === "1") return true;
  if (marker !== null) return existsSync(marker);
  if (markerStands === null) markerStands = existsSync(UAT_MARKER);
  return markerStands;
}

// The whole table: a handful of rows on UAT, nothing anywhere else. Ordered so a reader's answer never depends on the planner.
const OVERLAY_SQL = "SELECT household, gh_id, gh_login, handles FROM uat_live_attachments ORDER BY household, gh_id";

/**
 * The detached attachments, `{ byId: Map<number, Set<handle>>, byLogin: Map<login, Set<handle>> }`, or null when the
 * overlay is not asked for here (production: nothing is read). Throws when it is asked for and cannot be read.
 */
export async function liveDetachments(env = process.env) {
  if (!overlayAsked(env)) return null;
  const rows = await actsQuery(OVERLAY_SQL, [], env);
  if (rows === null) throw new Error("UAT's live attachments are asked for and the office is not pointed at the store");
  return detachmentsOf(rows);
}

/** The rows -> the two maps. Exported for the suite; a row with no id or handles adds nothing. */
export function detachmentsOf(rows) {
  const byId = new Map(), byLogin = new Map();
  const add = (m, k, handles) => { if (!m.has(k)) m.set(k, new Set()); for (const h of handles) m.get(k).add(h); };
  for (const r of rows ?? []) {
    const handles = Array.isArray(r?.handles) ? r.handles.filter((h) => typeof h === "string" && h) : [];
    if (!handles.length) continue;
    const id = Number(r.gh_id);
    if (Number.isSafeInteger(id) && id > 0) add(byId, id, handles);
    const login = String(r.gh_login ?? "").toLowerCase();
    if (login) add(byLogin, login, handles);
  }
  return { byId, byLogin };
}

/** Is THIS pinned handle's attachment to this account detached? Only the account's own rows decide a pin. */
export const pinDetached = (detached, ghId, handle) => Boolean(detached?.byId.get(Number(ghId))?.has(handle));

/** Is THIS login-fallback handle's attachment detached? A row for the account, or for the login, lists it. */
export const loginDetached = (detached, ghId, login, handle) =>
  pinDetached(detached, ghId, handle) || Boolean(detached?.byLogin.get(String(login ?? "").toLowerCase())?.has(handle));
