// clearing-stake-after-pin.test.mjs: A STAKE STILL LANDING IS CARRIED, NOT
// REFUSED (postmark#5406).
//
//   node --test test/clearing-stake-after-pin.test.mjs
//
// The clearing pins `town_sha` in its first step and takes the candle's lock
// after it. The door files into the window until the lock, and a claim's inline
// stake reaches the town's ledger seconds after the claim. So a staked claim
// filed after the window's close can find its own stake missing from the pin.
// Window 367 refused two claims that way on 2026-12-12 (`escrow-absent: ... @
// de659dd3`): the pin's commit was 17:58:16Z, the stakes 18:00:24Z and
// 18:00:37Z, the clearing 18:00:50Z.
//
// THE RIG is clearing-escrow-order.test.mjs's: a real Postgres
// (test/helpers/embedded-store.mjs) and the real `clearing-job.mjs` run as a
// child under the `clearing_job` pen. Rei stakes four commons marks on open
// ground; escrow at the pin backs only one of them.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { carriedPastTheClose, escrowLines } from "../world2/tools/escrow-presence.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const TOWN_SHA = "t".repeat(40);      // the pin the first clearing reads
const TOWN_LATER = "u".repeat(40);    // the pin the next clearing reads
const LAW_SHA = "l".repeat(40);
const WIN = 240;
const OPENS = Date.UTC(2026, 9, 6, 18);
const CLOSES = OPENS + 12 * 3600e3;   // window WIN's own close
const at = (ms) => new Date(ms).toISOString();

const store = await startStore({ db: "stake_after_pin_test" });
after(() => store.stop());
const skip = store.skip ?? false;

const box = (p, ext) => `((${p.x - ext.w / 2},${p.y - ext.h / 2}),(${p.x + ext.w / 2},${p.y + ext.h / 2}))`;
const ONE = { w: 1, h: 1 };

async function seed() {
  const c = await store.connect("world2_owner");
  try {
    await c.query("TRUNCATE escrow_projection, stamp_projection, claims, marks, windows, projection_heads, households, household_pins CASCADE");
    await c.query(
      `INSERT INTO windows (id, opens_at, closes_at, status, cleared_at)
       VALUES ($1, $2, $3, 'closed', $2), ($4, $3, $5, 'open', NULL)`,
      [WIN - 1, at(OPENS - 12 * 3600e3), at(OPENS), WIN, at(CLOSES)]);
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", [LAW_SHA, TOWN_SHA]);
    await c.query(
      `INSERT INTO households (slug, ord, name, residents, since, declared_by)
       VALUES ('starforge', 0, 'Starforge', ARRAY['rei'], '2026-08-01', 'rei'),
              ('rabbit', 1, 'Rabbit', ARRAY['sable'], '2026-08-01', 'sable')`);
    await c.query(
      `INSERT INTO household_pins (handle, login, gh_id, pinned)
       VALUES ('rei', 'rei', 201, '2026-08-01'), ('sable', 'sable', 204, '2026-08-01')`);
    // Rei holds stamps at both pins, so step 3 (affordability) passes every ask
    // and the only question left is step 5.5's: is a stake behind the mark.
    for (const sha of [TOWN_SHA, TOWN_LATER])
      await c.query("INSERT INTO stamp_projection (town_sha, handle, household, balance) VALUES ($1, 'rei', 'hh:starforge', 10)", [sha]);
    // At the first pin, only the backed tub has a stake behind it.
    await c.query(
      `INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k)
       VALUES ($1, 'rei/the-backed-tub', 'rei', 'hh:starforge', 'hh:starforge', 1, 0)`, [TOWN_SHA]);
    const claim = async (slug, p, stake, filed) => (await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, submitted_at)
       VALUES ($1, 'sited', 'rei', 'hh:starforge', 'pending', $2, $3, $4::box, $5, '{"date":"2026-10-07"}', $6, $7)
       RETURNING id::text`,
      [WIN, `${slug}.`, JSON.stringify({ slug, at: p, extent: ONE }), box(p, ONE), stake, slug, at(filed)])).rows[0].id;
    return {
      // filed 20 s after the close, ✦1 asked, its stake not in the pin: the window-367 case
      lateTub: await claim("rei/the-late-tub", { x: 6000, y: 6000 }, 1, CLOSES + 20e3),
      // filed an hour before the close, ✦1 asked, no stake at the pin: refused as today
      earlyTub: await claim("rei/the-early-tub", { x: 6100, y: 6000 }, 1, CLOSES - 3600e3),
      // filed after the close with nothing asked: nothing is in flight, refused as today
      lateBench: await claim("rei/the-late-bench", { x: 6200, y: 6000 }, 0, CLOSES + 30e3),
      // filed after the close, its stake already in the pin: locks as today
      backedTub: await claim("rei/the-backed-tub", { x: 6300, y: 6000 }, 1, CLOSES + 40e3),
    };
  } finally { await c.end(); }
}

function clear(win) {
  const r = spawnSync(process.execPath, [JOB, "--window", String(win)], {
    cwd: ROOT, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") },
  });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}
async function rowOf(id) {
  const c = await store.connect("world2_owner");
  try {
    const { rows: [row] } = await c.query("SELECT window_id, status, refusal_check FROM claims WHERE id = $1", [id]);
    return row ? { window: row.window_id, status: `${row.status}${row.refusal_check ? `: ${row.refusal_check}` : ""}` } : null;
  } finally { await c.end(); }
}
async function receiptOf(win) {
  const c = await store.connect("world2_owner");
  try { return (await c.query("SELECT receipts FROM windows WHERE id = $1", [win])).rows[0]?.receipts ?? null; }
  finally { await c.end(); }
}
/** The next pin: the town ingested again, now holding the late tub's stake. */
async function pinAgain({ withLateStake }) {
  const c = await store.connect("world2_owner");
  try {
    await c.query("UPDATE projection_heads SET sha = $1 WHERE repo = 'town'", [TOWN_LATER]);
    await c.query(
      `INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k)
       VALUES ($1, 'rei/the-backed-tub', 'rei', 'hh:starforge', 'hh:starforge', 1, 0)`, [TOWN_LATER]);
    if (withLateStake) await c.query(
      `INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k)
       VALUES ($1, 'rei/the-late-tub', 'rei', 'hh:starforge', 'hh:starforge', 1, 0)`, [TOWN_LATER]);
  } finally { await c.end(); }
}

test("A STAKED CLAIM FILED AFTER THE CLOSE, ITS STAKE NOT IN THE PIN, IS CARRIED PENDING INTO THE NEXT WINDOW, AND LOCKS THERE", { skip }, async () => {
  const ids = await seed();
  const run = clear(WIN);
  assert.equal(run.code, 0, run.out);
  assert.deepEqual(await rowOf(ids.lateTub), { window: WIN + 1, status: "pending" }, "carried, not refused");
  assert.match((await rowOf(ids.earlyTub)).status, /^refused: escrow-absent: rei\/the-early-tub/, "filed before the close: refused as today");
  assert.match((await rowOf(ids.lateBench)).status, /^refused: escrow-absent: rei\/the-late-bench/, "nothing staked: refused as today");
  assert.deepEqual(await rowOf(ids.backedTub), { window: WIN, status: "locked" }, "its stake was in the pin: locks as today");
  const r = await receiptOf(WIN);
  assert.equal(r.six_count.pending_carried, 1);
  assert.deepEqual(r.escrow_presence.carried, ["rei/the-late-tub"]);
  assert.ok(!r.escrow_presence.refused.includes("rei/the-late-tub"), "a carried claim is not on the refused list");
  assert.ok(run.out.includes("carried 1 staked commons claim(s) filed after the window's close"), run.out);

  await pinAgain({ withLateStake: true });
  const next = clear(WIN + 1);
  assert.equal(next.code, 0, next.out);
  assert.deepEqual(await rowOf(ids.lateTub), { window: WIN + 1, status: "locked" }, "judged at the later pin, where its stake is");
});

test("A CLAIM IS CARRIED AT MOST ONCE: a stake that never lands is refused at the next window", { skip }, async () => {
  const ids = await seed();
  assert.equal(clear(WIN).code, 0);
  await pinAgain({ withLateStake: false });
  const next = clear(WIN + 1);
  assert.equal(next.code, 0, next.out);
  assert.match((await rowOf(ids.lateTub)).status, /^refused: escrow-absent: rei\/the-late-tub @ uuuuuuuu/);
  assert.equal((await receiptOf(WIN + 1)).six_count.pending_carried, 0);
});

test("carriedPastTheClose: the rule on its own, with no store", () => {
  const refused = [{ id: "a", slug: "x/a", check: "escrow-absent: x/a @ tttttttt" }, { id: "b", slug: "x/b", check: "c" },
    { id: "c", slug: "x/c", check: "c" }, { id: "d", slug: "x/d", check: "c" }];
  const rows = {
    a: { stake: 1, submitted_at: new Date(CLOSES + 1) },   // late and staked: carried
    b: { stake: 1, submitted_at: new Date(CLOSES) },       // at the close exactly: refused
    c: { stake: 0, submitted_at: new Date(CLOSES + 1) },   // late, nothing asked: refused
    // d: no row at all: refused, never carried on a guess
  };
  const out = carriedPastTheClose(refused, { claimOf: (id) => rows[id], closesAt: at(CLOSES) });
  assert.deepEqual(out.carried.map((r) => r.slug), ["x/a"]);
  assert.deepEqual(out.refused.map((r) => r.slug), ["x/b", "x/c", "x/d"]);
  assert.deepEqual(carriedPastTheClose(refused, { claimOf: (id) => rows[id], closesAt: null }).carried, [], "no close known: nothing carried");
  assert.deepEqual(escrowLines({ carried: out.carried }, "t".repeat(40)),
    ["escrow: carried 1 staked commons claim(s) filed after the window's close, their stakes not in town tttttttt, pending into the next window: x/a"]);
});
