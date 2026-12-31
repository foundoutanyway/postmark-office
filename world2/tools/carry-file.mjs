// carry-file.mjs: THE CARRY'S STORE HALF, one copy for the two writers that lock a move (POS-441).
//
// `carry.mjs § carryPlan` decides, purely, which of a mover's household's marks ride with it. This file is what the store does
// about that plan, and it is shared by the two lawful writers of a locked move: the candle (`clearing-job.mjs` steps 5.7 and 6.1)
// and a mind's ruling (`review-rule.mjs`), whose header asks that "a mark that arrives by a ruling and a mark that arrives by the
// candle are the same row by construction". Before this file the ruling filed the granted move alone, and the marks on moved land
// stayed where they were.
//
// Three questions, each asked the same way by both writers:
//   · WHAT PINS A RIDER (`carryWaiting`): the slugs with a claim waiting in the window. In the candle a household's adoption
//     (`_adopted`) pins nothing (POS-1941); in a ruling it pins like any other (POS-2144): see the function.
//   · WHY A RIDER CANNOT MOVE (`riderStuck`): its owner is not on the town's roll, or, carried, a parcel would land on another
//     parcel standing or locking now. A rider with its own claim waiting is the plan's own `stuck`, from `carryWaiting`.
//   · HOW A RIDER IS FILED (`fileRiders`): its own locked claim superseding its standing mark, under its owner's house, with
//     `_carried_by` the mover's claim and `_place_from` the mover's act unless a set-down is waiting for it (POS-1929).
//
// What each writer does when a rider cannot move stays its own: the candle refuses the move and the rest of the window locks
// (Darko, 2026-10-08, one move one unit); a ruling refuses the RUN and writes nothing (review-rule.mjs § its header).

import { materializeClaims, ownerHouseholdFor, houseOrRefusal, unfileableCheckOf, slugOf } from "./materialize.mjs";
import { boxOf } from "./seed-import.mjs";
import { PLACE_FROM, placeActOf } from "../../src/held.mjs";

/**
 * The slugs a carry may not move, because a claim of their own waits in the window. PURE.
 *
 * AN ADOPTION PINS NOTHING IN THE CANDLE, AND EVERYTHING IN A RULING (POS-1941, POS-2144). A household's adoption (`_adopted`)
 * copies a mark at its old place. In the candle that copy files at step 6 and the riders at 6.1, so the carry writes last and stands:
 * the copy moves nothing and must not refuse the move. A ruling runs BETWEEN settlements, so a carry it writes now is followed by the
 * next candle locking the copy, which puts the rider back where it was. So a ruling passes `adoptionsPin: true`, the adoption pins the
 * rider like any other waiting claim, the run is refused, and the mind rules again once the next settlement has filed the copy.
 */
export const carryWaiting = (pending, { adoptionsPin = false } = {}) =>
  new Set(pending.filter((c) => adoptionsPin || !c.data?._adopted).map((c) => slugOf(c)).filter(Boolean));

/**
 * The plan's riders that cannot move, beyond the plan's own `stuck`. `windowId` is the window whose pending parcel claims a carried
 * parcel must not land on; `except` the claim ids that are not locking in it (the mover's own, and any already decided otherwise);
 * `moving` every slug that moves with it, which the candle gives for ALL of the window's moves and a ruling for its one.
 */
export async function riderStuck(q, plan, { windowId, except = [], moving = new Set([plan.slug, ...plan.riders.map((r) => r.slug)]) }) {
  const stuck = [];
  for (const r of plan.riders) {
    try { await ownerHouseholdFor(q, r.owner); }
    catch { stuck.push({ slug: r.slug, why: `its owner ${r.owner} is not on the town's roll` }); }
    if (r.row.kind !== "parcel" || !r.geometry.extent) continue;
    const box = boxOf(r.geometry.at, r.geometry.extent);
    const { rows: onStanding } = await q(
      `SELECT slug FROM marks WHERE kind = 'parcel' AND status = 'standing' AND bbox && $1::box AND NOT (slug = ANY($2)) LIMIT 1`,
      [box, [...moving]]);
    const { rows: onClaim } = await q(
      `SELECT slug FROM claims WHERE window_id = $1 AND status = 'pending' AND class = 'parcel' AND bbox && $2::box
         AND NOT (id::text = ANY($3)) LIMIT 1`,
      [windowId, box, except.map(String)]);
    const hit = onStanding[0]?.slug ?? onClaim[0]?.slug;
    if (hit) stuck.push({ slug: r.slug, why: `carried, it would overlap the parcel "${hit}"` });
  }
  return stuck;
}

/**
 * File the plan's riders of `mover`, already filed, in the caller's transaction: their claim rows, then their materialization.
 * `leftBefore` is the set of slugs with a set-down waiting (hold-through.mjs § setDownsWaiting). With `fail(x, check)`, a rider that
 * cannot be filed is reported there and the filing stops (the candle rolls its savepoint back); without it, the first one THROWS.
 */
export async function fileRiders(q, { mover, plan, windowId, leftBefore = new Set(), fail = null, label }) {
  const stop = fail ?? ((x, check) => { throw new Error(`the move of ${plan.slug} couldn't carry ${slugOf(x)}: ${check}`); });
  const riderClaims = [], riderAmends = new Map();
  const carryAct = placeActOf(mover.data);
  for (const r of plan.riders) {
    const { _fileAt, _origin, ...data } = r.row.data ?? {};
    // The rider's house, resolved BEFORE the insert's try: a NO_SUCH_HOUSE carries no SQLSTATE, so inside the try it would rethrow
    // and refuse the whole window. A rider the roll does not name refuses its move, alone (Darko, 2026-10-08).
    const house = await houseOrRefusal(q, r.row.owner);
    if (house.check) { stop({ slug: r.slug }, house.check); return { filed: false }; }
    try {
      const { rows: [rc] } = await q(
        `INSERT INTO claims (window_id, slug, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, parent, supersedes)
         VALUES ($1, $2, $3, $4, $5, 'locked', now(), $6, $7, $8, 0, $9, $10, $11)
         RETURNING *`,
        [windowId, r.slug, r.row.kind, r.row.owner, house.household, r.row.body ?? null, JSON.stringify(r.geometry),
          r.geometry.extent ? boxOf(r.geometry.at, r.geometry.extent) : null,
          JSON.stringify({ ...data, _carried_by: String(mover.id), ...(carryAct == null || leftBefore.has(r.slug) ? {} : { [PLACE_FROM]: { act: String(carryAct) } }) }),
          r.row.parent ?? null, r.row.id]);
      riderClaims.push(rc);
      riderAmends.set(String(rc.id), { id: r.row.id });
    } catch (err) {
      const check = unfileableCheckOf(err, { slug: r.slug });
      if (!check) throw err;
      stop({ slug: r.slug }, check);
      return { filed: false };
    }
  }
  let failed = false;
  if (riderClaims.length)
    await materializeClaims(q, { claims: riderClaims, amends: riderAmends, windowId, label, refuseEach: fail ? (x, check) => { failed = true; fail(x, check); } : null });
  return { filed: !failed, count: riderClaims.length };
}
