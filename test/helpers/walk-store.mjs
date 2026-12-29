// walk-store.mjs — A REAL STORE FOR THE LEAVE DOOR'S GROUND WALK, HOLDING A SUITE'S OWN GROUND (POS-625).
//
// The leave door's minimum stake is the settlement's standing walk over the store (src/world.mjs § groundMinimumStake →
// src/world2-claims.mjs § candidateGroundClass, the walk the candle's 5.5 and the stake door ask). A suite whose pen is in memory
// (acts-pen-stub.mjs, the guard store) or whose store holds no roll cannot be walked, so the door reads its ground as UNREAD and takes
// the safe read. A suite whose subject is something else (a claim's form, a drop, a holder, the signpost tool) and whose premise is
// "this is the household's own ground" hands its canon and its houses to this helper: a real Postgres (embedded-store.mjs) holding the
// roll and every placed mark of that canon as a standing row, and the walk pointed at it (`__setWalkPoolForTest`). The walk then runs
// for real over the same ground the suite's canon describes; nothing stubs a verdict.
//
//   const walk = await walkStore({ db: "my_suite_walk", houses: { "oak": ["ash", "birch"] }, marks: canonMarks });
//   after(() => walk.stop());
//
// `houses` is slug → residents, the roll the walk resolves each claimant by (materialize.mjs § ownerHouseholdFor); the town is no
// house on the roll and needs no entry. `marks` are canon records ({ id, by, kind, at, extent, points?, consent?, tier? }); marks
// with no place are left out (the walk reaches a description through the mark it continues). Parcels must not overlap, as the store's
// own exclusion constraint says.

import { randomUUID } from "node:crypto";
import { startStore } from "./embedded-store.mjs";

const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;

/**
 * Stand these canon marks in a store as rows locked in `window` (a closed one), which is what the walk reads as ground. `c` is an owner
 * connection, `keyOf` a maker's house key. For a suite whose own store already holds the roll and its windows.
 */
export async function standMarks(c, marks, { window, keyOf }) {
  for (const m of marks) {
    if (!m?.at || !m?.id || !m?.by) continue;
    const extent = m.extent ?? { w: 1, h: 1 };
    const id = randomUUID(), house = keyOf(m.by);
    const geometry = JSON.stringify({ slug: m.id, at: m.at, extent, ...(Array.isArray(m.points) ? { points: m.points } : {}) });
    const data = JSON.stringify({ ...(m.tier ? { tier: m.tier } : {}), ...(m.consent ? { consent: m.consent } : {}) });
    try {
      await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
                     VALUES ($1, $2, $3, $4, $5, 'locked', now(), $6, $7, $8::box, 0, $9, $10)`,
        [id, window, m.kind ?? "sited", m.by, house, `${m.id}.`, geometry, box(m.at, extent), data, m.id]);
      await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::box, 'standing', $9, $10)`,
        [id, m.id, m.kind ?? "sited", m.by, house, `${m.id}.`, geometry, box(m.at, extent), window, data]);
    } catch (e) {
      throw new Error(`walk-store: ${m.id} could not stand in the store (${e.message})`);
    }
  }
}

export async function walkStore({ db, houses = {}, marks = [], window = 2 } = {}) {
  const store = await startStore({ db });
  if (store.skip) return { skip: store.skip, stop: () => store.stop() };
  const keyOf = (handle) => {
    if (handle === "the-town") return "solo:the-town";
    const slug = Object.keys(houses).find((h) => houses[h].includes(handle));
    return slug ? `hh:${slug}` : `solo:${handle}`;
  };
  const c = await store.connect("world2_owner");
  try {
    // the standing rows locked in the window before the open one, as a clearing leaves them
    await c.query(`INSERT INTO windows (id, opens_at, closes_at, status, cleared_at)
                   VALUES ($1, now() - interval '13 hours', now() - interval '1 hour', 'closed', now() - interval '1 hour'),
                          ($2, now() - interval '1 hour', now() + interval '11 hours', 'open', NULL)`, [window - 1, window]);
    let ord = 0, gh = 7000;
    for (const [slug, residents] of Object.entries(houses)) {
      await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ($1, $2, $1, $3, '2026-08-01', $4)`,
        [slug, ord++, residents, residents[0]]);
      for (const h of residents)
        await c.query(`INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ($1, $1, $2, '2026-08-01')`, [h, gh++]);
    }
    await standMarks(c, marks, { window: window - 1, keyOf });
  } finally { await c.end(); }
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: store.url("office_api") });
  const claims = await import("../../src/world2-claims.mjs");
  claims.__setWalkPoolForTest(pool);
  return {
    pool,
    stop: async () => { claims.__setWalkPoolForTest(null); await pool.end(); await store.stop(); },
  };
}
