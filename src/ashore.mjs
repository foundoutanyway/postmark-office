// ashore.mjs — the store's record that a handle came ashore (POS-444, 071_ashore.sql).
//
// RULED (Darko, 2026-10-08, A). Until this record, "does this handle stand
// ashore" had one answer, the town index: a COPY of the town repo that the
// ingest refreshes between crossings. A house the declaration door had just
// answered `settled: true` was refused mail as a harbor act until that copy
// caught up. The registry could not answer instead, because a harbor house
// and a settled one have the same rows.
//
// TWO HALVES, ONE TABLE.
//
//   · recordAshore: every road that lands an ADDRESS writes one row, in the
//     same act, AFTER the address's commit has landed (declare-exec.mjs,
//     join-bind.mjs, and the drain's settle, town-bridge.mjs § runTownDrain,
//     for the rows it settled; POS-1430). After,
//     never before: a row ahead of its address would open the harbor gate for
//     a house that is not ashore, and a row that fails to land leaves the
//     handle exactly where it stood without this file, in the copy at the next
//     ingest. So the write never throws and never refuses the act it records.
//
//   · ashoreOf: the readers ask it ONLY when the copy does not know a handle
//     (oauth.mjs § householdFor's harbor stamp, send-at-door.mjs §
//     recipientProbe). A retired pin is not ashore. A store that cannot be
//     asked answers null, and every reader keeps the copy's answer on null: an
//     unreadable record never widens a gate.

import { execFileSync } from "node:child_process";
import { actsQuery } from "./world2-acts.mjs";
import { probeOf } from "./index-probe.mjs";

/** The roads a row may name (071's CHECK). */
export const ASHORE_ROADS = Object.freeze(["declare", "join-bind", "drain", "backfill"]);

/** The committer date of `sha` in `clone`, as ISO. */
const commitTime = (clone, sha) =>
  new Date(execFileSync("git", ["-C", clone, "show", "-s", "--format=%cI", sha], { encoding: "utf8" }).trim()).toISOString();

/**
 * Record that `handle` came ashore by `road` in the landed commit `sha`.
 * Answers `{ recorded: true }`, or `{ recorded: false, why }` and logs the miss.
 * Never throws.
 */
export async function recordAshore({ handle, sha, road, clone, log = console }, env = process.env) {
  let why;
  try {
    const at = commitTime(clone, sha);
    const rows = await actsQuery(
      "INSERT INTO ashore (handle, at, sha, road) VALUES ($1, $2, $3, $4) ON CONFLICT (handle) DO NOTHING RETURNING handle",
      [handle, at, sha, road], env);
    if (rows === null) why = "the office is not pointed at the store";
    else if (rows.length === 1) return { recorded: true };
    else why = "the store already holds this handle ashore";
  } catch (e) { why = String(e?.message ?? e).split("\n")[0].slice(0, 200); }
  log.error?.(`[ashore] ${handle} (${road}, ${String(sha).slice(0, 12)}) was not recorded: ${why}. The town index takes it at its next ingest.`);
  return { recorded: false, why };
}

/**
 * Which of `handles` the store holds ashore (a row, and no pin that retired it
 * or renamed it away: a renamed handle is ashore under its new name, never its
 * old one): a Set, or null when the store cannot be asked.
 */
export async function ashoreOf(handles, env = process.env) {
  const list = [...new Set(handles ?? [])].filter((h) => typeof h === "string" && h);
  if (!list.length) return new Set();
  try {
    const rows = await actsQuery(`${LINEAGE_SQL} SELECT DISTINCT l.asked AS handle FROM ashore a JOIN lineage l ON l.handle = a.handle WHERE ${ASKED_STANDS_SQL}`, [list], env);
    return rows === null ? null : new Set(rows.map((r) => r.handle));
  } catch { return null; }
}

// A RENAMED RESIDENT IS ASHORE UNDER THEIR NEW NAME (POS-1908). The row is the record of the act that brought them ashore, and it keeps
// the name they came ashore under, for life; the rename writes no second row. So each handle asked is read with its LINEAGE, the old
// handles whose pins were renamed to it (followed back through a chain), and a row under any of them stands for it. The asked handle's
// own pin decides whether it stands: an old name still never answers ashore. Only the rename relationship (`renamed_to`) joins
// handles here, never a shared account or household.
const LINEAGE_SQL = `WITH RECURSIVE lineage(handle, asked) AS (
    SELECT h, h FROM unnest($1::text[]) AS h
    UNION
    SELECT p.handle, l.asked FROM household_pins p JOIN lineage l ON p.renamed_to = l.handle AND p.handle <> l.handle
  )`;

/** The one predicate for "this row still stands": no pin retired the asked handle or renamed it away. */
const ASKED_STANDS_SQL = `NOT EXISTS (SELECT 1 FROM household_pins p
                           WHERE p.handle = l.asked AND (p.retired IS NOT NULL OR p.renamed_to IS NOT NULL))`;

/**
 * THE RESIDENT READ'S PROOF OF ADMISSION (POS-1409). `GET /api/residents/<handle>` answers from the town index, a copy that trails the
 * record by minutes, so a resident admitted a moment ago read as unknown ("The town doesn't know a resident or household by this address").
 * The record that they came ashore is written in the act that lands their address (recordAshore above), so it is what says "admission is
 * complete": a berth, a parked request or a household's registry row has no such row and is not admitted.
 *
 * Answers `{ at, road }` (`at` is ISO, or null for a backfilled row whose commit the copy did not hold), `false` when the store was asked
 * and holds no standing row for the handle, and `null` when the office is not pointed at a store (nothing was asked; callers read it as "not admitted", and on the public resident route such an
 * office is already refused 503 at the town-index guard, before this runs, so null is no 404 choice there). Unlike `ashoreOf`,
 * a store that cannot be read THROWS: the door must answer 5xx there, never "never admitted".
 */
export async function admittedRecord(handle, env = process.env) {
  if (typeof handle !== "string" || !handle) return false;
  // the earliest row of the lineage: the day this resident came ashore, under whichever name they did (POS-1908)
  const rows = await actsQuery(`${LINEAGE_SQL} SELECT a.at, a.road FROM ashore a JOIN lineage l ON l.handle = a.handle WHERE ${ASKED_STANDS_SQL} ORDER BY a.at NULLS LAST LIMIT 1`, [[handle]], env);
  if (rows === null) return null;
  if (!rows.length) return false;
  return { at: rows[0].at ? new Date(rows[0].at).toISOString() : null, road: rows[0].road };
}

// ── THE RECIPIENT CHECK'S PROBE, FOR THE DOOR AND THE DRAIN ALIKE ────────────
//
// validateLetter's `no resident "x"` asks the index, a copy that trails the
// record. The send door wraps the probe so a recipient the copy lacks and the
// store holds ashore reads as a resident (POS-444). The DRAIN replays that same
// letter through that same check at the crossing, with a probe it loaded itself,
// so it must take the same wrap: a door that accepted a letter the crossing then
// bounces has lost a letter the sender was told was accepted (the 10-08 review).
// One function, so the two cannot disagree about who lives here.

/**
 * `db` (a probe, or null for the store's held one) for the
 * letters to `tos`: itself when the copy knows every recipient or the store
 * holds none of the missing ones ashore, else a probe whose `hasResident` also
 * answers yes for those. A copy that cannot be asked is left to throw in the
 * check's own order.
 */
export async function recipientsProbe(db, tos, { env = process.env } = {}) {
  const ix = probeOf(db);
  const missing = [];
  for (const to of new Set(tos ?? [])) {
    if (typeof to !== "string" || !to) continue;
    try { if (!ix.hasResident(to)) missing.push(to); }
    catch { return db; }
  }
  if (!missing.length) return db;
  const ashore = await ashoreOf(missing, env);   // null (could not look): the copy's answer stands
  if (!ashore?.size) return db;
  return Object.freeze({ ...ix, hasResident: (h) => ashore.has(h) || ix.hasResident(h) });
}
