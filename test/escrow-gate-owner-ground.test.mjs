// escrow-gate-owner-ground.test.mjs — THE ESCROW GATE JUDGES A GIVEN THING ON ITS OWNER'S GROUND, as step 7 does
// (POS-1297).
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/escrow-gate-owner-ground.test.mjs
//
// LAW, World tools/marks-fold.mjs at the pin (POS-1293's port, standing.mjs § computeStanding): `mk._cred =
// credHh(ownedBy(mk) ?? mk.household)`, "its ground is judged by whoever has the say". The maker stays the maker:
// authorship and the amend's authority are untouched; only the standing reads the owner.
//
// WHY (Truey F1 on Office #1284, at 45ed3e09): "So within one clearing, a thing owned across households is judged
// maker-relative at the gate and owner-relative at step 7." Step 5.5 walked `prospective-standing.mjs §
// prospectiveTiers` → `computeStanding` with no owner resolver; step 7's `recomputeStanding` passes one.
//
// THE RIG is w2-thing-at-the-clearing.test.mjs's: a real Postgres (test/helpers/embedded-store.mjs, every
// migration), and the real `clearing-job.mjs` run as a child under the `clearing_job` pen. Invented households:
// sable makes things in rabbit's house; ono, of the otter house, owns some of them. Every claim is staked ✦0 and
// nobody has stamps on any of these marks, so the gate decides each by its walked standing alone.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { withRecordedOwner } from "../world2/tools/prospective-standing.mjs";
import { reCheckGrant } from "../world2/tools/review-rule.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const TOWN_SHA = "t".repeat(40);
const LAW_SHA = "c".repeat(40);
const WIN = 240;

const store = await startStore({ db: "escrow_owner_ground_test" });
after(() => store.stop());
const skip = store.skip ?? false;

const CLASSES = [["postmark-node", null], ["mark", "postmark-node"], ["sited", "mark"], ["parcel", "sited"]];
const EXT = { w: 1, h: 1 };
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;
const at = (x) => ({ x, y: 9000 });
let n = 0;
const uuid = () => `9b000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

// Rabbit's parcel spans x 9187.5..9212.5; otter's 9987.5..10012.5. [slug, owner, household, x, data, tier]
const STANDING = [
  ["sable/rabbit-parcel", "sable", "hh:rabbit", 9200, {}, "home", "parcel", { w: 25, h: 25 }],
  ["ono/otter-parcel", "ono", "hh:otter", 10000, {}, "home", "parcel", { w: 25, h: 25 }],
  ["sable/the-kettle", "sable", "hh:rabbit", 9195, {}, "home"],                          // sable's own, on sable's parcel
  ["sable/the-gift", "sable", "hh:rabbit", 10000, { owned_by: "ono" }, "home"],           // given to ono, on ono's parcel
  ["sable/the-misplaced", "sable", "hh:rabbit", 9205, { owned_by: "ono" }, "market"],     // given to ono, on the MAKER's parcel
  ["sable/the-teapot", "sable", "hh:rabbit", 9190, {}, "home"],                          // control: never given
  ["sable/the-loan", "sable", "hh:rabbit", 10200, { owned_by: "ono" }, "market"],         // given, on open ground
  ["ono/the-stone", "ono", "hh:otter", 12000, {}, "market"],                             // the stamps the escrow read finds
];

async function seed(claims) {
  const c = await store.connect("world2_owner");
  try {
    await c.query("TRUNCATE escrow_projection, claims, marks, windows, projection_heads, households, household_pins, law_projection, settlements CASCADE");
    for (const id of [WIN - 1, WIN]) {
      const opens = new Date(Date.UTC(2026, 11, 6, 18) + (id - WIN + 1) * 12 * 3600e3).toISOString();
      await c.query(
        `INSERT INTO windows (id, opens_at, closes_at, status, cleared_at)
         VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4)`,
        [id, opens, id === WIN ? "open" : "closed", id === WIN ? null : opens]);
    }
    await c.query(
      "INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('world-marks', $1, now()), ('town', $2, now())",
      [LAW_SHA, TOWN_SHA]);
    await c.query("INSERT INTO settlements (number, tag_sha, published_at) VALUES (1, $1, now())", [LAW_SHA]);
    for (const [key, ext] of CLASSES)
      await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'class', $2, $3, $4)",
        [LAW_SHA, `WORLD/marks/the-town/the-keeping-works/${key}/mark.md`, key, JSON.stringify(ext ? { class: key, extends: ext } : { class: key })]);
    await c.query(
      `INSERT INTO households (slug, ord, name, residents, since, declared_by)
       VALUES ('rabbit', 0, 'Rabbit', ARRAY['sable'], '2026-08-01', 'sable'),
              ('otter', 1, 'Otter', ARRAY['ono'], '2026-08-01', 'ono')`);
    await c.query(
      `INSERT INTO household_pins (handle, login, gh_id, pinned)
       VALUES ('sable', 'sable', 401, '2026-08-01'), ('ono', 'ono', 402, '2026-08-01')`);
    const ids = {};
    for (const [slug, owner, household, x, data, tier, kind = "sited", ext = EXT] of STANDING) {
      const id = uuid(), geometry = JSON.stringify({ at: at(x), extent: ext }), d = JSON.stringify({ tier, ...data });
      ids[slug] = id;
      await c.query(
        `INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
         VALUES ($1, $2, $3, $4, $5, 'locked', now(), $6, $7, $8::box, 0, $9, $10)`,
        [id, WIN - 1, kind, owner, household, `${slug}.`, geometry, box(at(x), ext), d, slug]);
      await c.query(
        `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::box, 'standing', $9, $10)`,
        [id, slug, kind, owner, household, `${slug}.`, geometry, box(at(x), ext), WIN - 1, d]);
    }
    await c.query(
      `INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k)
       VALUES ($1, 'ono/the-stone', 'sable', 'hh:rabbit', 'hh:otter', 1, 0)`, [TOWN_SHA]);
    // each claim is the maker's refile of a standing thing (an amend: it supersedes the row), staked ✦0
    const claimIds = {};
    for (const { slug, x, data = {} } of claims)
      claimIds[slug] = (await c.query(
        `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
         VALUES ($1, 'sited', 'sable', 'hh:rabbit', 'pending', $2, $3, $4::box, 0, $5, $6, $7)
         RETURNING id::text`,
        [WIN, `${slug}, as it stands now.`, JSON.stringify({ slug, at: at(x), extent: EXT }), box(at(x), EXT),
          JSON.stringify({ date: "2026-12-10", ...data }), slug, ids[slug]])).rows[0].id;
    return claimIds;
  } finally { await c.end(); }
}

function clear() {
  const r = spawnSync(process.execPath, [JOB, "--window", String(WIN)], {
    cwd: ROOT, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") },
  });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}
async function read(sql, args = []) {
  const c = await store.connect("world2_owner");
  try { return (await c.query(sql, args)).rows; } finally { await c.end(); }
}
const statusOf = async (id) => (await read("SELECT status, refusal_check FROM claims WHERE id = $1", [id]))[0];
const markOf = async (slug) => (await read(
  "SELECT owner, household, data->>'tier' AS tier, data->>'owned_by' AS owned_by FROM marks WHERE slug = $1 AND status = 'standing'", [slug]))[0];

test("THE GIVE ACROSS HOUSEHOLDS: a thing given to ono and set on ono's parcel at ✦0 locks; the maker stays the maker", { skip }, async () => {
  // Truey F1's "true hand-off": the claim names its new owner. Before POS-1297 the gate walked sable's ground and
  // refused it `escrow-absent: sable/the-kettle`, and it stayed on sable's parcel.
  const ids = await seed([{ slug: "sable/the-kettle", x: 10005, data: { owned_by: "ono" } }]);
  const run = clear();
  assert.equal(run.code, 0, run.out);
  const s = await statusOf(ids["sable/the-kettle"]);
  assert.equal(s.status, "locked", `on its owner's own ground at ✦0: home, ✦0 is enough, and NOT refused (${s.refusal_check})`);
  const m = await markOf("sable/the-kettle");
  assert.deepEqual([m.owner, m.household, m.owned_by, m.tier], ["sable", "hh:rabbit", "ono", "home"],
    "authorship and the maker's household are untouched; step 7 writes home on the owner's ground, as the gate judged");
});

test("THE OWNER'S OWN GROUND, AN ORDINARY REFILE: an already-given thing moved within ono's parcel at ✦0 locks, though the claim names no owner", { skip }, async () => {
  // A real amend carries no `owned_by` (world-hold.mjs § AMEND_CARRIES), so the gate reads the owner the row it
  // continues records (prospective-standing.mjs § withRecordedOwner).
  const ids = await seed([{ slug: "sable/the-gift", x: 10003 }]);
  const run = clear();
  assert.equal(run.code, 0, run.out);
  const s = await statusOf(ids["sable/the-gift"]);
  assert.equal(s.status, "locked", `the recorded owner's ground: home, NOT refused (${s.refusal_check})`);
  // Not asserted here: step 7's tier for this row. An amend materializes the claim's data whole, so the row's
  // `owned_by` is re-printed by step 6.2 from the ownership fold over the give acts, and this rig seeds the owner
  // on the row with no act behind it ("no hold act on record"), so 6.2 has nothing to fold.
});

test("OFF THE OWNER'S GROUND, ON THE MAKER'S: a given thing refiled on sable's parcel at ✦0 is refused escrow-absent", { skip }, async () => {
  // The stricter direction. Walked on the maker's ground the gate called this home and LOCKED it at ✦0; step 7
  // then wrote it market (its owner's view), and the settlement's commons rule takes an unbacked market mark.
  const ids = await seed([{ slug: "sable/the-misplaced", x: 9203 }]);
  const run = clear();
  assert.equal(run.code, 0, run.out);
  const s = await statusOf(ids["sable/the-misplaced"]);
  assert.equal(s.status, "refused", "the maker's ground is not the owner's: market, and ✦0 is not enough");
  assert.match(s.refusal_check, /escrow-absent: sable\/the-misplaced/);
});

test("CONTROLS: a thing never given still stands on its maker's ground at ✦0; a given thing on open ground is refused either way", { skip }, async () => {
  const ids = await seed([{ slug: "sable/the-teapot", x: 9192 }, { slug: "sable/the-loan", x: 10202 }]);
  const run = clear();
  assert.equal(run.code, 0, run.out);
  assert.equal((await statusOf(ids["sable/the-teapot"])).status, "locked", "no owner recorded: the maker's own ground, home");
  const loan = await statusOf(ids["sable/the-loan"]);
  assert.equal(loan.status, "refused", "off every parcel: market on any reading");
  assert.match(loan.refusal_check, /escrow-absent/);
});

test("THE REVIEW RULING'S OWN ESCROW CHECK reads the same owner: no blocker on the owner's ground, a blocker on the maker's", { skip }, async () => {
  // review-rule.mjs § reCheckGrant re-runs the candle's escrow rule at ruling time, "so the two doors cannot
  // disagree about what `commons` means". Before POS-1297 it walked the maker's ground, as the gate did.
  const ids = await seed([{ slug: "sable/the-gift", x: 10003 }, { slug: "sable/the-misplaced", x: 9203 }]);
  const c = await store.connect("world2_owner");
  try {
    const q = (text, args) => c.query(text, args);
    const blockersOf = async (id) => {
      const { rows: [winner] } = await q(
        "SELECT id::text, class, claimant, household, geometry, parent::text, data, supersedes::text, slug, bbox FROM claims WHERE id = $1", [id]);
      const { blockers } = await reCheckGrant(q, winner, { townSha: TOWN_SHA });
      return blockers.filter((b) => /COMMONS mark with nothing staked/.test(b));
    };
    assert.deepEqual(await blockersOf(ids["sable/the-gift"]), [], "on its recorded owner's ground: home, no escrow blocker");
    assert.equal((await blockersOf(ids["sable/the-misplaced"])).length, 1, "on the maker's ground, not the owner's: commons with nothing staked");
  } finally { await c.end(); }
});

test("withRecordedOwner: the claim's own owner wins; else the continued row's; else nothing is added", () => {
  const row = { slug: "a/b", data: { owned_by: "ono", tier: "home" } };
  assert.equal(withRecordedOwner({ slug: "a/b", data: { owned_by: "rei" } }, row).data.owned_by, "rei", "the claim names its owner");
  assert.equal(withRecordedOwner({ slug: "a/b", data: { date: "d" } }, row).data.owned_by, "ono", "an amend inherits the recorded owner");
  const bare = { slug: "a/b", data: { date: "d" } };
  assert.equal(withRecordedOwner(bare, { slug: "a/b", data: {} }), bare, "no owner anywhere: the same object, untouched");
  assert.equal(withRecordedOwner(bare, undefined), bare, "no row continued: untouched");
  assert.equal("owned_by" in bare.data, false, "and the claim's own data is never written");
});
