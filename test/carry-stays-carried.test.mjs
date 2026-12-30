// carry-stays-carried.test.mjs — WHAT SOMEBODY CARRIED STAYS WHERE THEY CARRIED IT (POS-1929; Alance, 30 December
// 2026). Found by the build of Office #1710: "A settlement can undo a carry. A thing is set down and printed, a crate is
// put around it later, and the crate moves. The settlement carries the thing, then prints its old set-down over it."
//
//   node --test test/carry-stays-carried.test.mjs
//
// THE RIG is hold-through-at-the-clearing's and carry-at-the-clearing's: a real Postgres (helpers/embedded-store.mjs)
// with the whole schema, and the real `clearing-job.mjs` run as a child under the `clearing_job` pen, once per settlement.
//
// Rei's cup is taken and set down, and a settlement prints it there. A crate of Rei's household is put around it. Rei
// moves the crate, by an act of its own. Then TWO settlements run. The first carries the cup with the crate (step 5.7,
// 6.1); its hold printout (6.2) must not print the old set-down over the carry, and the second must not either.
// "Since" is judged by act order, as #1710 does at the door: the carry gives the cup its place by the mover's act
// (clearing-job.mjs § 6.1, `_place_from`), so only a set-down after that act prints.
//
// THE FLIP: take `_place_from` out of the rider's claim in clearing-job.mjs § 6.1, and the first test reds at the first
// settlement after the move: the cup is printed back at its old set-down, outside the crate. The contrast (a set-down
// made after the move) passes either way: a newer set-down still prints.
//
// ONLY WHERE IT RODE. A set-down still waiting when the crate moves took the cup out of the place its row shows, so a crate
// laid around that place never held it, and its set-down prints (hold-through.mjs § setDownsWaiting). THE FLIP: drop the
// `leftBefore` check from § 6.1, and the third test reds: the cup is dragged into the moved crate from a place it had left.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const TOWN_SHA = "t".repeat(40);
const LAW_SHA = "l".repeat(40);
const WIN = 280;

const store = await startStore({ db: "carry_stays_carried_test" });
after(() => store.stop());
const skip = store.skip ?? false;

const CUP = "rei/a-cup", CUP_ID = "c0000000-0000-4000-8000-000000000001";
const CRATE = "rei/the-crate", CRATE_ID = "c0000000-0000-4000-8000-000000000002";
const FIRST = { x: 1000, y: 1000 };     // where the cup stood before it was taken
const SET_DOWN = { x: 1200, y: 1200 };  // where it was set down, witnessed against the ground (no anchor), and printed
const MOVE = { dx: 100, dy: -50 };      // the crate's move
const CARRIED = { x: SET_DOWN.x + MOVE.dx, y: SET_DOWN.y + MOVE.dy };
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;

async function owner(fn) {
  const c = await store.connect("world2_owner");
  try { return await fn(c); } finally { await c.end(); }
}
async function read(sql, args = []) { return owner(async (c) => (await c.query(sql, args)).rows); }
/** A standing mark of Rei's with the claim that locked it (a mark's id is that claim's). */
async function standingMark(c, { id, slug, kind, at, ext, win, data }) {
  const geometry = JSON.stringify({ at, extent: ext }), d = JSON.stringify(data);
  await c.query(
    `INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
     VALUES ($1, $2, $3, 'rei', 'hh:starforge', 'locked', now(), $4, $5, $6::box, 0, $7, $8)`,
    [id, win, kind, `${slug}.`, geometry, box(at, ext), d, slug]);
  await c.query(
    `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
     VALUES ($1, $2, $3, 'rei', 'hh:starforge', $4, $5, $6::box, 'standing', $7, $8)`,
    [id, slug, kind, `${slug}.`, geometry, box(at, ext), win, d]);
}
const holdAct = (c, { id, crossing, action, at = null }) => c.query(
  `INSERT INTO acts (id, at, crossing, actor, action, object, at_anchor, at_dx, at_dy, class, payload)
   OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, 'rei', $4, $5, NULL, $6, $7, 'holding', $8)`,
  [id, new Date(Date.UTC(2026, 11, 1) + id * 60e3).toISOString(), crossing, action, CUP, at?.x ?? null, at?.y ?? null,
    JSON.stringify({ thing: CUP, holder: action === "take" ? "rei" : null, policy: action === "take" ? "cascade" : "detach", made_by: "rei" })]);

/** The town before the first settlement: Rei's cup standing, then (`setDown`) taken and set down in this window (after the first printout's cutoff). */
async function seed({ setDown = true } = {}) {
  await owner(async (c) => {
    await c.query("TRUNCATE escrow_projection, claims, marks, mark_versions, windows, projection_heads, households, household_pins, acts CASCADE");
    for (const id of [WIN - 1, WIN]) {
      const opens = new Date(Date.UTC(2026, 11, 1, 6) + (id - WIN + 1) * 12 * 3600e3).toISOString();
      await c.query(
        `INSERT INTO windows (id, opens_at, closes_at, status, cleared_at, receipts)
         VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4, $5)`,
        [id, opens, id === WIN ? "open" : "closed", id === WIN ? null : opens, id === WIN - 1 ? JSON.stringify({ hold_through: 100 }) : null]);
    }
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", [LAW_SHA, TOWN_SHA]);
    await c.query("INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ('starforge', 0, 'Starforge', ARRAY['rei'], '2026-08-01', 'rei')");
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('rei', 'rei', 201, '2026-08-01')");
    // the cup's last version was made by act 50, long before it was set down
    await standingMark(c, { id: CUP_ID, slug: CUP, kind: "thing", at: FIRST, ext: { w: 1, h: 1 }, win: WIN - 1, data: { tier: "home", date: "2026-11-01", _act_id: "50" } });
    if (setDown) {
      await holdAct(c, { id: 101, crossing: WIN + 0.1, action: "take" });
      await holdAct(c, { id: 102, crossing: WIN + 0.2, action: "drop", at: SET_DOWN });
    }
    // an act the clearing writes comes after every seeded one, as ids do on the record
    await c.query("SELECT setval(pg_get_serial_sequence('acts', 'id'), 2000)");
  });
}

/** One real settlement of window `win`, which the job then closes; it opens the next. */
async function settle(win) {
  const r = spawnSync(process.execPath, [JOB, "--window", String(win)], {
    cwd: ROOT, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") },
  });
  const out = `${r.stdout}\n${r.stderr}`;
  assert.equal(r.status, 0, out);
  const [w] = await read("SELECT status, receipts FROM windows WHERE id = $1", [win]);
  assert.equal(w.status, "closed", `settlement ${win} really ran`);
  return { out, receipts: w.receipts };
}
const cupAt = async () => (await read("SELECT geometry FROM marks WHERE slug = $1 AND status = 'standing'", [CUP]))[0]?.geometry?.at ?? null;
const crateAt = async () => (await read("SELECT geometry FROM marks WHERE slug = $1 AND status = 'standing'", [CRATE]))[0]?.geometry?.at ?? null;

/** A crate of Rei's put around `around` (where the cup's row stands), and Rei's move of it filed in the next window by act 1201, before `before` runs. */
async function crateAroundAndMoved({ moveAct = 1201, around = SET_DOWN, before = null } = {}) {
  await owner(async (c) => {
    await standingMark(c, { id: CRATE_ID, slug: CRATE, kind: "sited", at: around, ext: { w: 20, h: 20 }, win: WIN, data: { tier: "home", date: "2026-12-01", _act_id: "1100" } });
    if (before) await before(c);
    const to = { x: around.x + MOVE.dx, y: around.y + MOVE.dy }, ext = { w: 20, h: 20 };
    await c.query(
      `INSERT INTO acts (id, at, crossing, actor, action, object, class, payload) OVERRIDING SYSTEM VALUE
       VALUES ($1, '2026-12-02T08:00:00Z', $2, 'rei', 'amend', $3, 'mark', $4)`,
      [moveAct, WIN + 1.1, CRATE, JSON.stringify({ slug: CRATE, at: to, extent: ext })]);
    await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
       VALUES ($1, 'sited', 'rei', 'hh:starforge', 'pending', $2, $3, $4::box, 0, $5, $6, $7)`,
      [WIN + 1, `${CRATE}, moved.`, JSON.stringify({ slug: CRATE, at: to, extent: ext }), box(to, ext),
        JSON.stringify({ tier: "home", date: "2026-12-02", _act_id: String(moveAct) }), CRATE, CRATE_ID]);
  });
}

test("a thing set down and printed, then put in a crate that is carried, stays where it was carried through two settlements", { skip }, async () => {
  await seed();
  const printed = await settle(WIN);
  assert.deepEqual(await cupAt(), SET_DOWN, "premise: the first settlement printed the set-down");
  assert.ok((printed.receipts.hold_printed ?? []).some((p) => p.slug === CUP && /^set down by rei/.test(p.why)), "premise: as a set-down, on its receipt");

  await crateAroundAndMoved();
  const first = await settle(WIN + 1);
  assert.deepEqual(await crateAt(), CARRIED, "the crate moved");
  assert.deepEqual(first.receipts.carried?.[0]?.carried, [{ slug: CUP, from: SET_DOWN, to: CARRIED }], "the cup rode it: the carry's own record");
  assert.deepEqual(await cupAt(), CARRIED, "THE FIRST SETTLEMENT AFTER THE MOVE: the cup is where the crate carried it, not back at its old set-down");
  assert.equal((first.receipts.hold_printed ?? []).some((p) => p.slug === CUP), false, "no set-down was printed over the carry");
  assert.match(JSON.stringify(first.receipts.hold_not_printed ?? []), /rei\/a-cup: carried by act 1201, after its set-down \(act 102\): it stays where it was carried/,
    "and the receipt says why");
  const [rider] = await read("SELECT data FROM claims WHERE slug = $1 AND window_id = $2 AND data ? '_carried_by'", [CUP, WIN + 1]);
  assert.deepEqual(rider.data._place_from, { act: "1201" }, "the carry names the mover's act as the one that gave the cup its place");
  assert.equal(rider.data._act_id, "50", "and keeps the cup's own act: the carry is not the cup's maker's change");

  const second = await settle(WIN + 2);
  assert.deepEqual(await cupAt(), CARRIED, "THE SECOND SETTLEMENT: still where it was carried");
  assert.equal((second.receipts.hold_printed ?? []).some((p) => p.slug === CUP), false, "nothing printed over it again");
});

test("the contrast: a set-down made after the move still prints, at the first settlement and the second", { skip }, async () => {
  await seed();
  await settle(WIN);
  assert.deepEqual(await cupAt(), SET_DOWN, "premise: the first settlement printed the set-down");
  await crateAroundAndMoved();
  // after Rei's move (act 1201), and in the same window, Rei takes the cup and sets it down somewhere else
  const LATER = { x: 900, y: 900 };
  await owner(async (c) => {
    await holdAct(c, { id: 1202, crossing: WIN + 1.2, action: "take" });
    await holdAct(c, { id: 1203, crossing: WIN + 1.3, action: "drop", at: LATER });
  });
  const first = await settle(WIN + 1);
  assert.deepEqual(await crateAt(), CARRIED, "the crate moved");
  assert.deepEqual(await cupAt(), LATER, "the newer set-down prints: it is later than the act that carried the cup");
  assert.ok((first.receipts.hold_printed ?? []).some((p) => p.slug === CUP && /^set down by rei/.test(p.why)), "as a set-down, on the receipt");
  await settle(WIN + 2);
  assert.deepEqual(await cupAt(), LATER, "and stays there at the next settlement");
});

test("a set-down still waiting, outside a crate laid around the place the cup's row still shows: the crate's later move never held it, and the set-down prints", { skip }, async () => {
  // independent review of #1800 at 01db1ef8, finding 1: by act order the cup had left before the crate moved
  await seed({ setDown: false });
  await settle(WIN);
  assert.deepEqual(await cupAt(), FIRST, "premise: the cup stands where it always stood");
  await crateAroundAndMoved({
    around: FIRST,
    // in the next window, before Rei's move (act 1201): the cup taken and set down at SET_DOWN, outside the crate, not printed yet
    before: async (c) => {
      await holdAct(c, { id: 1150, crossing: WIN + 1.05, action: "take" });
      await holdAct(c, { id: 1151, crossing: WIN + 1.06, action: "drop", at: SET_DOWN });
    },
  });
  const first = await settle(WIN + 1);
  assert.deepEqual(await crateAt(), { x: FIRST.x + MOVE.dx, y: FIRST.y + MOVE.dy }, "the crate moved");
  assert.deepEqual(await cupAt(), SET_DOWN, "THE FIRST SETTLEMENT: the cup is where it was set down, not inside the moved crate");
  assert.ok((first.receipts.hold_printed ?? []).some((p) => p.slug === CUP && /^set down by rei/.test(p.why)), "the set-down printed, on the receipt");
  const [rider] = await read("SELECT data FROM claims WHERE slug = $1 AND window_id = $2 AND data ? '_carried_by'", [CUP, WIN + 1]);
  assert.equal(rider?.data?._place_from, undefined, "the carry named no act for a cup that had already left");
  await settle(WIN + 2);
  assert.deepEqual(await cupAt(), SET_DOWN, "THE SECOND SETTLEMENT: still where it was set down");
});
