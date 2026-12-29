// hold-through-at-the-clearing.test.mjs — THE SETTLEMENT PRINTS WHERE A THING IS
// (POS-688, Darko 2026-10-18 20:58: a held thing is published but unplaced), in
// the store, in the clearing's own transaction (step 6.2, hold-through.mjs).
//
//   node --test test/hold-through-at-the-clearing.test.mjs
//
// THE RIG is carry-at-the-clearing's: a real Postgres (helpers/embedded-store.mjs)
// with the whole schema, 078 included, and the real `clearing-job.mjs` run as a
// child under the `clearing_job` pen, because only Postgres can say whether the
// trigger lets a hold printout in, and nothing else.
//
// THE FLIPS:
//   078 not applied (the trigger without its third arm)  → 1 and 2 red ("CLEARING FAILED")
//   the arm without its body/data check                   → 3 reds (a printout with new words lands)
//   step 6.2 taken out of the job                         → 1 and 2 red (nothing printed)

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { readVersions } from "../src/town-stance.mjs"; // POS-1615: the production version reader
import { groundWelcomes } from "../src/ground-welcome.mjs"; // POS-1615: the production welcome
import { carryAmendment, earlierVersion, keepLeftOut, placeFromOf, standsForAmend } from "../src/amend-carry.mjs"; // postmark#5732: the door's own Carry; POS-1798: what it keeps of place
import { heldViewFrom } from "../src/held-view.mjs";
import { pgAmendmentBefore } from "../world2/tools/guard-reads.mjs"; // postmark#5732: the door's own read of the earlier version

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const TOWN_SHA = "t".repeat(40);
const LAW_SHA = "l".repeat(40);
const WIN = 260;

const store = await startStore({ db: "hold_through_test" });
after(() => store.stop());
const skip = store.skip ?? false;

const CONE = "berthillon/a-cone";
const CONE_ID = "b0000000-0000-4000-8000-000000000001";
const BAG = "berthillon/a-bag";
const BAG_ID = "b0000000-0000-4000-8000-000000000003";
const ROOM = "berthillon/the-shop";
const ROOM_ID = "b0000000-0000-4000-8000-000000000002";
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;

async function seed({ from = null, acts = [], bagStands = false } = {}) {
  const c = await store.connect("world2_owner");
  try {
    await c.query("TRUNCATE escrow_projection, claims, marks, mark_versions, windows, projection_heads, households, household_pins, acts CASCADE");
    for (const id of [WIN - 1, WIN]) {
      const opens = new Date(Date.UTC(2026, 9, 18, 0) + (id - WIN + 1) * 12 * 3600e3).toISOString();
      await c.query(
        `INSERT INTO windows (id, opens_at, closes_at, status, cleared_at, receipts)
         VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4, $5)`,
        [id, opens, id === WIN ? "open" : "closed", id === WIN ? null : opens,
          id === WIN - 1 && from != null ? JSON.stringify({ hold_through: from }) : null]);
    }
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", [LAW_SHA, TOWN_SHA]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by)
                   VALUES ('berthillon', 0, 'Berthillon', ARRAY['berthillon'], '2026-08-01', 'berthillon'),
                          ('lantern', 1, 'Lantern', ARRAY['sb-ash'], '2026-08-01', 'sb-ash')`);
    await c.query(`INSERT INTO household_pins (handle, login, gh_id, pinned)
                   VALUES ('berthillon', 'berthillon', 301, '2026-08-01'), ('sb-ash', 'sb-ash', 302, '2026-08-01')`);
    const mark = async (id, slug, kind, at, ext) => {
      const geometry = JSON.stringify({ at, extent: ext }), d = JSON.stringify({ tier: "home", date: "2026-08-26" });
      await c.query(
        `INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
         VALUES ($1, $2, $3, 'berthillon', 'hh:berthillon', 'locked', now(), $4, $5, $6::box, 0, $7, $8)`,
        [id, WIN - 1, kind, `${slug}.`, geometry, box(at, ext), d, slug]);
      await c.query(
        `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
         VALUES ($1, $2, $3, 'berthillon', 'hh:berthillon', $4, $5, $6::box, 'standing', $7, $8)`,
        [id, slug, kind, `${slug}.`, geometry, box(at, ext), WIN - 1, d]);
    };
    await mark(ROOM_ID, ROOM, "sited", { x: 221, y: 95.5 }, { w: 15, h: 12 });
    await mark(CONE_ID, CONE, "thing", { x: 221, y: 95.5 }, { w: 1, h: 1 });
    if (bagStands) await mark(BAG_ID, BAG, "thing", { x: 230, y: 90 }, { w: 1, h: 1 });
    for (const a of acts)
      await c.query(
        `INSERT INTO acts (id, at, crossing, actor, action, object, at_anchor, at_dx, at_dy, class, payload)
         OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [a.id, a.at, a.crossing ?? WIN + 0.1, a.actor, a.action, a.object ?? CONE, a.anchor ?? null, a.dx ?? null, a.dy ?? null, a.cls ?? "holding",
          JSON.stringify(a.payload ?? { thing: CONE, holder: a.holder ?? null, policy: a.action === "drop" ? "detach" : "cascade", made_by: "berthillon" })]);
    // an act the clearing writes comes after every seeded one, as ids do on the record
    await c.query("SELECT setval(pg_get_serial_sequence('acts', 'id'), 1000)");
  } finally { await c.end(); }
}
const take = (id, at) => ({ id, at, actor: "sb-ash", action: "take", holder: "sb-ash" });
const drop = (id, at, dx, dy) => ({ id, at, actor: "sb-ash", action: "drop", dx, dy });

function clear(win = WIN) {
  const r = spawnSync(process.execPath, [JOB, "--window", String(win)], {
    cwd: ROOT, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") },
  });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}
async function read(sql, args = []) {
  const c = await store.connect("world2_owner");
  try { return (await c.query(sql, args)).rows; } finally { await c.end(); }
}
/** The settlement after this one: the job opened its window when it closed WIN. Running WIN again is refused before it reads a thing, so it proves nothing. */
async function clearNext() {
  const r = clear(WIN + 1);
  assert.equal(r.code, 0, r.out);
  const [win] = await read("SELECT status, receipts FROM windows WHERE id = $1", [WIN + 1]);
  assert.equal(win.status, "closed", "the next settlement really ran");
  return { ...r, receipts: win.receipts };
}
const coneRow = async () => (await read("SELECT geometry, data, locked_window FROM marks WHERE slug = $1", [CONE]))[0];

test("1. a thing taken is printed unplaced at the clearing: held_by, no geometry, and where it last stood kept unprinted", { skip }, async () => {
  await seed({ acts: [take(101, "2026-10-19T01:00:00Z")] });
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚑ hold: berthillon\/a-cone — held by sb-ash/);
  const row = await coneRow();
  assert.equal(row.geometry, null, "no at, no extent: published but unplaced");
  assert.equal(row.data.held_by, "sb-ash");
  assert.deepEqual(row.data._placed, { at: { x: 221, y: 95.5 }, extent: { w: 1, h: 1 } });
  assert.equal(row.locked_window, WIN);
  const [win] = await read("SELECT receipts FROM windows WHERE id = $1", [WIN]);
  assert.equal(win.receipts.hold_through, 101, "the cutoff the reads place things by");
  assert.equal(win.receipts.hold_printed[0].slug, CONE);
  const [claim] = await read("SELECT status, claimant, supersedes::text, data FROM claims WHERE slug = $1 AND window_id = $2", [CONE, WIN]);
  assert.deepEqual([claim.status, claim.claimant, claim.supersedes], ["locked", "berthillon", CONE_ID], "the maker's mark, superseded in the maker's name: whose it is never moves");
  // and the next clearing prints nothing again
  const again = await clearNext();
  assert.doesNotMatch(again.out, /⚑ hold: berthillon\/a-cone/);
  assert.equal(again.receipts.hold_printed, undefined);
  assert.deepEqual(await coneRow(), row, "the row is the one the first settlement printed");
});

test("2. a drop since the first printout prints a fresh at where the dropper stood, its extent back", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), drop(102, "2026-10-19T02:00:00Z", 196, -352)] });
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚑ hold: berthillon\/a-cone — set down by sb-ash/);
  const row = await coneRow();
  assert.deepEqual(row.geometry, { at: { x: 196, y: -352 }, extent: { w: 1, h: 1 } });
  assert.equal(row.data.held_by, undefined);
});

test("3. 078's arm: clearing_job may insert a hold printout of a standing mark by its owner, and nothing wider", { skip }, async () => {
  await seed();
  const c = await store.connect("clearing_job");
  const insert = (data, { body = `${CONE}.`, claimant = "berthillon", supersedes = CONE_ID, cls = "thing" } = {}) => c.query(
    `INSERT INTO claims (window_id, class, claimant, household, status, decided_at, body, geometry, stake, data, slug, supersedes)
     VALUES ($1, $2, $3, 'hh:berthillon', 'locked', now(), $4, NULL, 0, $5, $6, $7)`,
    [WIN, cls, claimant, body, JSON.stringify(data), CONE, supersedes]);
  const held = { tier: "home", date: "2026-08-26", held_by: "sb-ash", _placed: { at: { x: 221, y: 95.5 } }, _held_through: 101 };
  try {
    await c.query("BEGIN");
    await insert(held);
    await insert({ ...held, owned_by: "sb-ash" });
    await c.query("ROLLBACK");
    const refused = /or a hold printout/;
    await assert.rejects(insert(held, { body: "A cone, eaten." }), refused, "new words are not a printout");
    await assert.rejects(insert({ ...held, tier: "market" }), refused, "nor is any other data line");
    await assert.rejects(insert(held, { claimant: "sb-ash" }), refused, "the claimant is the mark's owner, never its holder");
    await assert.rejects(insert(held, { cls: "parcel" }), refused, "nor another kind");
    await assert.rejects(insert(held, { supersedes: ROOM_ID }), refused, "and it supersedes its own mark");
    const { _held_through, ...unmarked } = held;
    await assert.rejects(insert(unmarked), refused, "a claim naming no cutoff is no printout");
  } finally { await c.end(); }
});

test("4. a thing in the OLD form (kind: sited + class) prints held too: 078 lets a sited row be placeless only when it names its holder", { skip }, async () => {
  await seed({ acts: [take(101, "2026-10-19T01:00:00Z")] });
  const c = await store.connect("world2_owner");
  try {
    await c.query("UPDATE marks SET kind = 'sited', data = data || '{\"class\":\"thing\"}' WHERE slug = $1", [CONE]);
    await assert.rejects(c.query("UPDATE marks SET geometry = NULL, bbox = NULL WHERE slug = $1", [ROOM]),
      /sited_marks_have_a_where/, "a sited mark nobody holds still needs its where");
  } finally { await c.end(); }
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚑ hold: berthillon\/a-cone — held by sb-ash/, r.out.slice(-800));
  const row = await coneRow();
  assert.equal(row.geometry, null);
  assert.equal(row.data.held_by, "sb-ash");
});

// ── POS-688 · THE OWNER'S WORD: OPPOSED BRINGS IT BACK (Darko 2026-10-19 16:39–16:45) ──
//
// The word is a stance answering the take or set-down (`answers`, `act: { act_id,
// by }`), read at every clearing with no window. The return is to the owner's
// hands when their carry has room (the store's law: the resident class's
// capacity), otherwise onto their house's parcel, otherwise it waits.
const word = (id, actId, at, stance = "opposed", { answers = "take", by = "berthillon", setter = "sb-ash" } = {}) => ({ id, at, actor: by, action: "declare-stance-on", cls: "stance",
  payload: { on: CONE, stance, by, answers, act: { act_id: String(actId), by: setter } } });
const give = (id, at, to, actor = "berthillon") => ({ id, at, actor, action: "give", holder: to, payload: { thing: CONE, holder: to, policy: "cascade", made_by: "berthillon" } });
const PARCEL = "berthillon/home-ground";
const PARCEL_ID = "b0000000-0000-4000-8000-000000000003";
const BLESSED_SHA = "c".repeat(40);
const OTHER = "berthillon/a-spoon";
const OTHER_ID = "b0000000-0000-4000-8000-000000000004";

/** The store's law (the resident's carry), a parcel for berthillon's house, and a second thing, as a test needs them. */
async function withLaw({ capacity = 24, parcel = false, spoonHeld = false } = {}) {
  const c = await store.connect("world2_owner");
  try {
    await c.query("TRUNCATE settlements, law_projection CASCADE");
    await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'class', 'WORLD/resident/mark.md', 'resident', $2)",
      [BLESSED_SHA, JSON.stringify({ class: "resident", dials: { capacity } })]);
    await c.query("INSERT INTO settlements (number, tag_sha, published_at, window_id) VALUES (130, $1, now(), $2)", [BLESSED_SHA, WIN - 1]);
    const put = async (id, slug, kind, at, ext) => {
      const geometry = JSON.stringify({ at, extent: ext }), d = JSON.stringify({ tier: "home", date: "2026-08-26" });
      await c.query(
        `INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
         VALUES ($1, $2, $3, 'berthillon', 'hh:berthillon', 'locked', now(), $4, $5, $6::box, 0, $7, $8)`,
        [id, WIN - 1, kind, `${slug}.`, geometry, box(at, ext), d, slug]);
      await c.query(
        `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
         VALUES ($1, $2, $3, 'berthillon', 'hh:berthillon', $4, $5, $6::box, 'standing', $7, $8)`,
        [id, slug, kind, `${slug}.`, geometry, box(at, ext), WIN - 1, d]);
    };
    if (parcel) await put(PARCEL_ID, PARCEL, "parcel", { x: 400, y: 400 }, { w: 25, h: 25 });
    if (spoonHeld) {
      await put(OTHER_ID, OTHER, "thing", { x: 401, y: 401 }, { w: 1, h: 1 });
      await c.query(`INSERT INTO acts (id, at, crossing, actor, action, object, class, payload) OVERRIDING SYSTEM VALUE
                     VALUES (90, '2026-10-18T20:00:00Z', $1, 'berthillon', 'take', $2, 'holding', $3)`,
        [WIN - 0.5, OTHER, JSON.stringify({ thing: OTHER, holder: "berthillon", policy: "cascade", made_by: "berthillon" })]);
    }
  } finally { await c.end(); }
}
const townActs = () => read("SELECT id::int, actor, action, at_anchor, at_dx, at_dy, payload FROM acts WHERE class = 'holding' AND actor = 'the-town' AND object = $1 ORDER BY id", [CONE]);

test("5. HANDS: berthillon asks for the cone back from sb-ash: the settlement gives it into berthillon's hands, once, and prints it there", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z")] });
  await withLaw();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚑ hold: berthillon\/a-cone — returned to its owner berthillon \(into their hands\): they asked for it back \(act 101\)/);
  const back = await townActs();
  assert.equal(back.length, 1, "one return act");
  assert.equal(back[0].action, "give");
  assert.equal(back[0].payload.holder, "berthillon");
  assert.deepEqual(back[0].payload.returned, { act: "101", stance_act: "102" });
  const row = await coneRow();
  assert.equal(row.data.held_by, "berthillon", "printed in its owner's hands, in the same clearing");
  const [win] = await read("SELECT receipts FROM windows WHERE id = $1", [WIN]);
  assert.equal(win.receipts.hold_returned[0].slug, CONE);
  assert.deepEqual(win.receipts.hold_returned[0].to, { held_by: "berthillon" });
  // the outing is over: the next clearing returns nothing again
  const again = await clearNext();
  assert.equal((await townActs()).length, 1, "and the next clearing writes no second return");
  assert.equal(again.receipts.hold_returned, undefined);
  assert.doesNotMatch(again.out, /asked for it back/, "nor tries one the store has to refuse");
});

test("5b. PARCEL: berthillon's hands are full (capacity 1, a spoon in them): the settlement sets the cone on berthillon's parcel, free, and prints it there", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z")] });
  await withLaw({ capacity: 1, parcel: true, spoonHeld: true });
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /returned to its owner berthillon \(onto berthillon\/home-ground\)/, r.out.slice(-800));
  const [back] = await townActs();
  assert.deepEqual([back.action, back.at_anchor, back.at_dx, back.at_dy], ["drop", PARCEL, 0, 0], "anchored at the parcel's centre");
  const row = await coneRow();
  assert.deepEqual(row.geometry, { at: { x: 400, y: 400 }, extent: { w: 1, h: 1 } }, "printed on the parcel");
  assert.equal(row.data.held_by, undefined);
});

test("5b2. A THING THAT HAS LEFT THE WORLD FILLS NO SLOT (town #5753): the one slot holds a lamp of sb-ash's that no longer stands, so the cone comes back to berthillon's hands", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z")] });
  await withLaw({ capacity: 1, parcel: true });
  const c = await store.connect("world2_owner");
  try {
    await c.query(`INSERT INTO acts (id, at, crossing, actor, action, object, class, payload) OVERRIDING SYSTEM VALUE
                   VALUES (90, '2026-10-18T20:00:00Z', $1, 'berthillon', 'take', 'sb-ash/a-gone-lamp', 'holding', $2)`,
      [WIN - 0.5, JSON.stringify({ thing: "sb-ash/a-gone-lamp", holder: "berthillon", policy: "cascade", made_by: "sb-ash" })]);
  } finally { await c.end(); }
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /returned to its owner berthillon \(into their hands\)/, r.out.slice(-800));
  assert.equal((await coneRow()).data.held_by, "berthillon");
});

// ── POS-1805 · a holder keeps a thing that leaves the World ────────────────
test("POS-1805 · ITS MAKER'S OWN WITHDRAWN THING FILLS NO SLOT EITHER: berthillon withdrew the spoon in berthillon's own hands, and the cone comes back to them", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z")] });
  await withLaw({ capacity: 1, parcel: true, spoonHeld: true });
  await retire(OTHER, "settlement-withdraw");
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /returned to its owner berthillon \(into their hands\)/, r.out.slice(-800));
});

/** The store retires a mark, by its own writer. */
async function retire(slug, cause) {
  const { retireMarks } = await import("../world2/tools/materialize.mjs");
  const c = await store.connect("world2_owner");
  try { assert.equal((await retireMarks((sql, p) => c.query(sql, p), { slugs: [slug], windowId: WIN - 1, cause })).retired.length, 1); } finally { await c.end(); }
}
/** The cone left the World in sb-ash's hands, sb-ash let it go (`dx`, `dy` as the act names a place, or none), and berthillon's returned draft goes forward on a stake: no act id rides it. */
async function broughtBack({ dx = null, dy = null } = {}) {
  await seed({ from: 100, acts: [take(101, "2026-10-18T20:00:00Z"), drop(103, "2026-10-19T01:00:00Z", dx, dy)] });
  await withLaw();
  await retire(CONE, "settlement-unpublish");
  const c = await store.connect("world2_owner"), at = { x: 222, y: 96 }, extent = { w: 1, h: 1 };
  try {
    await c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
                   VALUES ($1, 'thing', 'berthillon', 'hh:berthillon', 'pending', 'A cone, put forward again.', $2, $3::box, 1, '{"tier":"home"}', $4)`, [WIN, JSON.stringify({ slug: CONE, at, extent }), box(at, extent), CONE]);
    await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'berthillon', 'hh:berthillon', 'hh:berthillon', 1, 0)`, [TOWN_SHA, CONE]);
  } finally { await c.end(); }
  const r = clear();
  assert.equal(r.code, 0, r.out);
  return { r, row: (await read("SELECT status, geometry, data FROM marks WHERE slug = $1", [CONE]))[0] };
}
test("POS-1805 · LET GO, THEN BROUGHT BACK BY ITS MAKER: it stands where its maker's claim puts it, in nobody's hands; the holder's letting-go moves nothing", { skip }, async () => {
  const { row } = await broughtBack();
  assert.equal(row.status, "standing");
  assert.deepEqual([row.geometry.at, row.data.held_by], [{ x: 222, y: 96 }, undefined]);
});
test("POS-1805 · CONTROL: had the letting-go named the place the holder stood (as it did in #5753's fix), the settlement would print it there instead", { skip }, async () => {
  const { row } = await broughtBack({ dx: 500, dy: 500 });
  assert.deepEqual(row.geometry.at, { x: 500, y: 500 }, "which is why the act names none (the-holder-keeps-it.test.mjs, B7)");
});
test("POS-1805 · NOBODY'S HOLD BRINGS IT BACK: the cone was withdrawn in sb-ash's hands; the clearing prints nothing for it, and it stays retired", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z")] });
  await withLaw();
  await retire(CONE, "settlement-withdraw");
  const before = (await read("SELECT count(*)::int AS n FROM claims WHERE slug = $1", [CONE]))[0].n;
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.equal((await read("SELECT status FROM marks WHERE slug = $1", [CONE]))[0].status, "retired");
  assert.equal((await read("SELECT count(*)::int AS n FROM claims WHERE slug = $1", [CONE]))[0].n, before, "and files no claim for it");
});

// GONE BEFORE THE FIRST SEAL, like the pistache cone, whose row was corrected by hand: no claim and no seal has its last words, only the row.
// The real clearing locks its maker's new version over that row, and what the holder reads is still the row as it stood (the-holder-keeps-it.test.mjs, E).
test("POS-1805 · THE LOCK KEEPS THE LAST WORDS OF WHAT NO SEAL HAS: the row as it stood is what the last World said, before the clearing, after it, and once that version is withdrawn unprinted", { skip }, async () => {
  const { LAST_WORLD_SQL } = await import("../src/held.mjs"), at = { x: 222, y: 96 }, extent = { w: 1, h: 1 }, LAST = "A cone, eaten at the counter, in words only its row has.";
  await seed({ from: 100, acts: [take(101, "2026-10-18T20:00:00Z")] });
  await withLaw();
  await retire(CONE, "settlement-unpublish");
  const c = await store.connect("world2_owner"), office = await store.connect("office_api");
  const said = async () => (await office.query(LAST_WORLD_SQL, [[CONE]])).rows.map((r) => [r.body, r.left_at?.toISOString()]);
  const kept = async () => (await read("SELECT row::jsonb->>'body' AS body FROM mark_versions WHERE row::jsonb->>'slug' = $1 AND row::jsonb->>'body' = $2", [CONE, LAST])).length;
  try {
    await c.query("UPDATE marks SET body = $2 WHERE slug = $1", [CONE, LAST]);
    assert.equal((await c.query("UPDATE settlements SET published_at = '2026-10-18T23:00:00Z', blessed_at = NULL, window_id = $1", [WIN - 1])).rowCount, 1);
    await (await import("../world2/tools/world-snapshot-seal.mjs")).sealSnapshot((sql, p) => c.query(sql, p), { windowId: WIN - 1 }); // the first seal: the cone is already gone from it
    const was = [[LAST, "2026-10-18T23:00:00.000Z"]];
    assert.deepEqual([await said(), await kept()], [was, 0]);
    await c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
                   VALUES ($1, 'thing', 'berthillon', 'hh:berthillon', 'pending', 'A cone, put forward again.', $2, $3::box, 1, '{"tier":"home"}', $4)`, [WIN, JSON.stringify({ slug: CONE, at, extent }), box(at, extent), CONE]);
    await c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'berthillon', 'hh:berthillon', 'hh:berthillon', 1, 0)", [TOWN_SHA, CONE]);
    const r = clear();
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(await read("SELECT status, body FROM marks WHERE slug = $1", [CONE]), [{ status: "standing", body: "A cone, put forward again." }], "control: the lock wrote over the row");
    assert.deepEqual([await said(), await kept()], [was, 1], "locked, and not printed");
    const { retireMarks } = await import("../world2/tools/materialize.mjs");
    await retireMarks((sql, p) => c.query(sql, p), { slugs: [CONE], windowId: WIN + 1, cause: "settlement-withdraw" });
    assert.deepEqual(await said(), was, "withdrawn, never printed: still what the World last said");
  } finally { await c.end(); await office.end(); }
});

// LET GO, WHENEVER: before the clearing locks its maker's new version, or after it and before the World prints it (Truey's review, 2026-12-28).
// The letting-go names no place; the thing stands where its maker's claim puts it, in nobody's hands. The real clearing job, twice.
for (const holder of ["sb-ash", "berthe", "berthillon"]) for (const when of ["before the lock", "after the lock"])
  test(`POS-1805 · LET GO ${when}, by ${{ "sb-ash": "a stranger", berthe: "a housemate", berthillon: "its maker" }[holder]}: it stands where its maker put it, in nobody's hands`, { skip }, async () => {
    const at = { x: 222, y: 96 }, extent = { w: 1, h: 1 };
    await seed({ from: 100, acts: [{ ...take(101, "2026-10-18T20:00:00Z"), actor: holder, holder }] });
    await withLaw();
    await retire(CONE, "settlement-withdraw");
    const c = await store.connect("world2_owner");
    const letGo = (id, t, crossing) => c.query(`INSERT INTO acts (id, at, crossing, actor, action, object, class, payload) OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, 'drop', $5, 'holding', $6)`,
      [id, t, crossing, holder, CONE, JSON.stringify({ thing: CONE, holder: null, policy: "detach", made_by: "berthillon" })]);
    try {
      await c.query("UPDATE households SET residents = ARRAY['berthillon', 'berthe'] WHERE slug = 'berthillon'");
      await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('berthe', 'berthillon', 301, '2026-08-01')");
      await c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
                     VALUES ($1, 'thing', 'berthillon', 'hh:berthillon', 'pending', 'A cone, put forward again.', $2, $3::box, 1, '{"tier":"home"}', $4)`, [WIN, JSON.stringify({ slug: CONE, at, extent }), box(at, extent), CONE]);
      await c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'berthillon', 'hh:berthillon', 'hh:berthillon', 1, 0)", [TOWN_SHA, CONE]);
      if (when === "before the lock") await letGo(103, "2026-10-18T21:00:00Z", WIN + 0.2);
      const r = clear();
      assert.equal(r.code, 0, r.out);
      if (when === "after the lock") {
        assert.deepEqual([(await coneRow()).geometry, (await coneRow()).data.held_by], [null, holder], "control: locked, and printed in its holder's hands");
        await letGo(1500, "2026-10-19T13:00:00Z", WIN + 1.1);
      }
    } finally { await c.end(); }
    const { receipts, out } = await clearNext();
    const row = await coneRow();
    assert.deepEqual([row.geometry?.at, row.geometry?.extent, row.data.held_by, row.data._placed], [at, extent, undefined, undefined]);
    assert.doesNotMatch(out, /could not be placed/);
    assert.ok(receipts);
  });

// WHAT FILLS A SLOT WHEN THE CLEARING BRINGS A THING HOME: one slot in berthillon's hands, and the spoon in it
for (const [what, home, set] of [
  ["left, and its maker's new version is held for review: it fills none", true, `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug) VALUES (${WIN - 1}, 'thing', 'berthillon', 'hh:berthillon', 'held_review', 'A new spoon.', '{}', 1, '{}', '${OTHER}')`],
  ["is a new one, picked up after the World let the old one go: it fills the slot", false, `UPDATE settlements SET published_at = '2026-10-18T19:00:00Z'`]])
  test(`POS-1805 · the spoon ${what}`, { skip }, async () => {
    await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z")] });
    await withLaw({ capacity: 1, parcel: true, spoonHeld: true });
    await retire(OTHER, "settlement-withdraw");
    const c = await store.connect("world2_owner");
    try { await c.query(set); } finally { await c.end(); }
    const r = clear();
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, home ? /returned to its owner berthillon \(into their hands\)/ : /returned to its owner berthillon \(onto berthillon\/home-ground\)/, r.out.slice(-800));
  });

test("5c. WAITS: hands full and no parcel: nothing is written, the receipt says why, and the next clearing tries again", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z")] });
  await withLaw({ capacity: 1, spoonHeld: true });
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /its owner berthillon asked for it back, and it waits — berthillon's hands are full and berthillon's house holds no parcel to set it on/);
  assert.equal((await townActs()).length, 0);
  assert.equal((await coneRow()).data.held_by, "sb-ash", "still lent, printed in sb-ash's hands");
});

test("5d. the latest word wins: opposed then neutral lends it, and nothing returns; welcomed gives it to keep, and the cone prints owned_by sb-ash", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z"), word(103, 101, "2026-10-19T01:40:00Z", "neutral")] });
  await withLaw();
  let r = clear();
  assert.equal(r.code, 0, r.out);
  assert.equal((await townActs()).length, 0, "neutral is the latest word: lent");
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z", "welcomed")] });
  await withLaw();
  r = clear();
  assert.equal(r.code, 0, r.out);
  assert.equal((await townActs()).length, 0);
  const row = await coneRow();
  assert.equal(row.data.owned_by, "sb-ash", "welcomed: it is sb-ash's now, printed so (D-O1)");
  assert.equal(row.data.held_by, "sb-ash");
});

test("5e. NO WINDOW: a take printed at an earlier clearing is still the owner's to ask back; a word from outside the owner's house reaches nothing", { skip }, async () => {
  await seed({ from: 101, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z", "opposed", { by: "sb-cleo" })] });
  await withLaw();
  let r = clear();
  assert.equal(r.code, 0, r.out);
  assert.equal((await townActs()).length, 0, "sb-cleo is not the owner's house");
  await seed({ from: 101, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z")] });
  await withLaw();
  r = clear();
  assert.equal(r.code, 0, r.out);
  assert.equal((await townActs()).length, 1, "printed before, and it still comes back");
});

test("5f. a SET-DOWN by someone outside the house is answered the same way: opposed brings it back", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), drop(102, "2026-10-19T02:00:00Z", 196, -352), word(103, 102, "2026-10-19T02:30:00Z", "opposed", { answers: "set-down" })] });
  await withLaw();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const [back] = await townActs();
  assert.deepEqual(back.payload.returned, { act: "102", stance_act: "103" });
  assert.equal((await coneRow()).data.held_by, "berthillon");
});

test("5g. THE OWNER'S GIVE passes ownership: berthillon gives the cone to sb-ash, and it prints owned_by sb-ash in sb-ash's hands", { skip }, async () => {
  await seed({ from: 100, acts: [give(101, "2026-10-19T01:00:00Z", "sb-ash")] });
  await withLaw();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚑ hold: berthillon\/a-cone — held by sb-ash; owned by sb-ash/);
  const row = await coneRow();
  assert.equal(row.data.owned_by, "sb-ash");
  const [claim] = await read("SELECT claimant FROM claims WHERE slug = $1 AND window_id = $2", [CONE, WIN]);
  assert.equal(claim.claimant, "berthillon", "the maker is fixed: the printout is filed in the maker's name");
});

test("6. 078's acts arm: clearing_job may insert only the return of a thing its owner asked back (a take or a set-down), once per word", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z"),
    take(103, "2026-10-19T02:00:00Z"), word(104, 103, "2026-10-19T02:30:00Z", "welcomed"),
    drop(105, "2026-10-19T03:00:00Z", 196, -352), word(106, 105, "2026-10-19T03:30:00Z", "opposed", { answers: "set-down" })] });
  const c = await store.connect("clearing_job");
  const ret = (payload, { actor = "the-town", action = "drop", cls = "holding", object = CONE } = {}) => c.query(
    `INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), $1, $2, $3, $4, $5, $6)`,
    [WIN, actor, action, object, cls, JSON.stringify(payload)]);
  const good = { thing: CONE, holder: null, policy: "detach", returned: { act: "101", stance_act: "102" } };
  const refused = /clearing_job may insert only the return of an opposed take/;
  try {
    await c.query("BEGIN");
    await ret(good);
    await assert.rejects(ret(good), refused, "once per word");
    await c.query("ROLLBACK");
    await c.query("BEGIN");
    await ret({ ...good, returned: { act: "105", stance_act: "106" } });
    await c.query("ROLLBACK");
    await assert.rejects(ret({ ...good, returned: { act: "103", stance_act: "104" } }), refused, "a welcomed take is not returned");
    await assert.rejects(ret({ ...good, returned: { act: "101", stance_act: "106" } }), refused, "the word must answer the act it names");
    await assert.rejects(ret(good, { actor: "sb-ash" }), refused, "only the town returns");
    await assert.rejects(ret({ thing: CONE, holder: null, policy: "detach" }), refused, "a drop naming no return is no return");
    await assert.rejects(ret(good, { cls: "voice", action: "say" }), refused, "nor any other act");
  } finally { await c.end(); }
});

test("7. FALSIFIER (Wright's condition 1): clearing_job's INSERT on acts is the trigger's to refuse — every act that is not a return is refused, and with the trigger dropped the same inserts land", { skip }, async () => {
  await seed({ from: 100, acts: [take(101, "2026-10-19T01:00:00Z"), word(102, 101, "2026-10-19T01:30:00Z")] });
  // the shapes a clearing pen could be asked to write that are not the return of an opposed take
  const notReturns = [
    { actor: "the-town", action: "say", object: CONE, cls: "voice", payload: { text: "hello" } },
    { actor: "the-town", action: "leave-mark", object: CONE, cls: "mark", payload: { thing: CONE } },
    { actor: "the-town", action: "take", object: CONE, cls: "holding", payload: { thing: CONE, holder: "the-town", policy: "cascade", returned: { act: "101", stance_act: "102" } } },
    { actor: "the-town", action: "drop", object: ROOM, cls: "holding", payload: { thing: ROOM, holder: null, policy: "detach", returned: { act: "101", stance_act: "102" } } },
    { actor: "the-town", action: "drop", object: CONE, cls: "holding", payload: { thing: CONE, holder: null, policy: "detach", returned: { act: "102", stance_act: "101" } } },
    { actor: "berthillon", action: "drop", object: CONE, cls: "holding", payload: { thing: CONE, holder: null, policy: "detach", returned: { act: "101", stance_act: "102" } } },
  ];
  const insert = (c, a) => c.query(`INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), $1, $2, $3, $4, $5, $6)`,
    [WIN, a.actor, a.action, a.object, a.cls, JSON.stringify(a.payload)]);
  const refused = /clearing_job may insert only the return of an opposed take/;
  const job = await store.connect("clearing_job");
  const owner = await store.connect("world2_owner");
  try {
    for (const a of notReturns) await assert.rejects(insert(job, a), refused, `${a.actor} ${a.action} ${a.object}`);
    // THE FLIP, in the test: without the trigger the grant alone lets every one of them in
    await owner.query("DROP TRIGGER acts_insert_return_only ON acts");
    try {
      await job.query("BEGIN");
      for (const a of notReturns) await insert(job, a);
      await job.query("ROLLBACK");
    } finally {
      await owner.query("CREATE TRIGGER acts_insert_return_only BEFORE INSERT ON acts FOR EACH ROW EXECUTE FUNCTION acts_insert_return_only()");
    }
    await assert.rejects(insert(job, notReturns[0]), refused, "and back on, it refuses again");
  } finally { await job.end(); await owner.end(); }
});

// WLD-138: a FULL holder set down. The cone is in the bag (a give into it, cascade), the bag is set down (a set-down
// act, detach): the settlement prints the cone held by the bag, never onto the ground, and the bag where its draft
// puts it — not from a drop, which it has none of. Invented records; the clearing job runs on the throwaway store.
const intoBag = (id, at) => ({ id, at, actor: "sb-ash", action: "give", holder: BAG, payload: { thing: CONE, holder: BAG, policy: "cascade", made_by: "berthillon" } });
const bagSetDown = (id, at) => ({ id, at, actor: "berthillon", action: "set-down", object: BAG, holder: null,
  payload: { thing: BAG, holder: null, policy: "detach", made_by: "berthillon", set_down: { at: { x: 230, y: 90 }, draft: BAG } } });
const bagRow = async () => (await read("SELECT geometry, data FROM marks WHERE slug = $1", [BAG]))[0];

test("WLD-138 · a FULL holder set down, its draft published: the cone prints held by the bag (no place of its own), the bag stays where its draft put it, nothing is printed loose", { skip }, async () => {
  await seed({ from: 100, bagStands: true, acts: [take(101, "2026-10-19T01:00:00Z"), intoBag(102, "2026-10-19T01:10:00Z"), bagSetDown(103, "2026-10-19T02:00:00Z")] });
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚑ hold: berthillon\/a-cone — held by berthillon\/a-bag/);
  const cone = await coneRow();
  assert.equal(cone.geometry, null, "the cone has no place of its own: it is in the bag");
  assert.equal(cone.data.held_by, BAG);
  const bag = await bagRow();
  assert.deepEqual(bag.geometry, { at: { x: 230, y: 90 }, extent: { w: 1, h: 1 } }, "the bag is where its draft put it, untouched by the clearing");
  assert.equal(bag.data.held_by, undefined);
  const [win] = await read("SELECT receipts FROM windows WHERE id = $1", [WIN]);
  assert.deepEqual(win.receipts.hold_printed.map((p) => p.slug), [CONE], "ONE printout: the contents; the holder is not printed from a drop");
  assert.doesNotMatch(r.out, /could not be placed/);
  assert.doesNotMatch((await clearNext()).out, /⚑ hold:/, "the next clearing prints nothing again");
});

test("WLD-138 · a FULL holder set down, its draft NOT yet published: the contents still print held by the bag, and no bag row is invented", { skip }, async () => {
  await seed({ from: 100, bagStands: false, acts: [take(101, "2026-10-19T01:00:00Z"), intoBag(102, "2026-10-19T01:10:00Z"), bagSetDown(103, "2026-10-19T02:00:00Z")] });
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const cone = await coneRow();
  assert.equal(cone.geometry, null);
  assert.equal(cone.data.held_by, BAG);
  assert.equal((await read("SELECT count(*)::int AS n FROM marks WHERE slug = $1", [BAG]))[0].n, 0, "the holder waits for its own publication");
});

// ── POS-1615 · A SECOND GIFT IN PLACE, BUILT HERE, THROUGH THE REAL WRITE-THROUGH ─────────────────────────────────────────────────────
//
// Darko, 2026-12-14 (POS-1316/the-gifts-own-write-is-not-an-amendment): "A gift's own ownership write is not an amendment." Wright asked
// for a second gift, because "every future gift" was read from the bottle alone. Not the bottle's rows: berthillon's cone, set down by
// sb-ash exactly where it stands in berthillon's shop, and berthillon's (old writer's) welcomed on that set-down, which gives it in place
// (ownership.mjs: the fold still honours one already written). The real clearing job files the gift's own record; the production version
// reader and groundWelcomes then decide. The proved transfer is the resolver's answer, named here, on the version the reader gave before
// the clearing: that is the seam under test, not the proof.
const storeQuery = async (sql, args) => ({ rows: await read(sql, args) });
const coneSeed = (version) => ({ thing: CONE, status: "proved", live: true, ground: ROOM, version, word: "103", drop: "102", act: "102",
  from: "berthillon", to: "sb-ash", giverHouse: "hh:berthillon", takerHouse: "hh:lantern", at: "2026-10-19T02:30:00Z" });
const coneWelcomed = async (version) => {
  const { versions } = await readVersions([CONE], { query: storeQuery });
  const w = groundWelcomes({ transfers: [coneSeed(version)], versions });
  return { seeded: w.seeds.has(CONE), welcomed: w.welcomed(CONE, "hh:berthillon", ROOM), current: versions.get(CONE)?.current?.id };
};
const GIFT_IN_PLACE = [take(101, "2026-10-19T01:00:00Z"), drop(102, "2026-10-19T02:00:00Z", 221, 95.5), word(103, 102, "2026-10-19T02:30:00Z", "welcomed", { answers: "set-down" })];

test("POS-1615 · A SECOND GIFT IN PLACE: the real clearing files the gift's own ownership write as the cone's next version, and the transfer's seed still stands on it", { skip }, async () => {
  await seed({ from: 100, acts: GIFT_IN_PLACE });
  await withLaw();
  const before = await coneWelcomed(CONE_ID);
  assert.equal(before.current, CONE_ID, "the version that stood at the gift is the cone's sealed claim");
  assert.equal(before.seeded, true, "control: on that version the seed stands");
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚑ hold: berthillon\/a-cone — owned by sb-ash/, "the write-through filed an ownership print, and only that");
  assert.doesNotMatch(r.out, /a-cone — (held by|set down)/, "no hold or set-down print: the cone already stood where it was set down");
  const [sealed] = await read("SELECT body, geometry, data FROM claims WHERE id = $1", [CONE_ID]);
  const [gift] = await read("SELECT id::text, body, geometry, data, status FROM claims WHERE slug = $1 AND window_id = $2", [CONE, WIN]);
  assert.equal(gift.status, "locked");
  assert.equal(gift.body, sealed.body, "the gift's write files the same body");
  assert.deepEqual(gift.geometry, sealed.geometry, "and the same geometry");
  assert.equal(gift.data.owned_by, "sb-ash", "it writes the new owner");
  assert.ok(Number.isFinite(Number(gift.data._held_through)), "and the cutoff it was written through");
  const after = await coneWelcomed(CONE_ID);
  assert.equal(after.current, gift.id, "the cone's current version is now the gift's own write");
  assert.equal(after.seeded, true, "the gift's own write is not an amendment: rule 3's seed stands");
  assert.equal(after.welcomed, true, "and berthillon's shop welcomes the cone at zero stamps");
});

test("POS-1615 · THE SAME GIFT, THEN A REAL AMENDMENT: the maker's body change after the gift's write ends the seed", { skip }, async () => {
  await seed({ from: 100, acts: GIFT_IN_PLACE });
  await withLaw();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const [gift] = await read("SELECT id::text, data, geometry, bbox::text FROM claims WHERE slug = $1 AND window_id = $2", [CONE, WIN]);
  const c = await store.connect("world2_owner");
  try {
    await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug, supersedes)
       VALUES ($1, 'thing', 'berthillon', 'hh:berthillon', 'locked', now() + interval '1 minute', 'a cone, amended.', $2, $3::box, 0, $4, $5, $6)`,
      [WIN, JSON.stringify(gift.geometry), gift.bbox, JSON.stringify(gift.data), CONE, gift.id]);
  } finally { await c.end(); }
  const amended = await coneWelcomed(CONE_ID);
  assert.notEqual(amended.current, gift.id, "the amendment is the current version");
  assert.equal(amended.seeded, false, "a body change after the word reopens it, as every amendment does");
});

// ── postmark#5732 · CARRY, THROUGH THE REAL CLEARING ────────────────────────
//
// Two clearings each. The first prints who holds the cone (and whose it is) onto its standing row, as the town does.
// Then the maker changes the cone the way the door files it: the earlier version is READ OFF THE STORE by the door's
// own read, Carry composes the declaration, and that is the claim the second clearing locks and prints from.
//
// THE FLIP: take SETTLEMENT_PRINTED out of NEVER_CARRIED (amend-carry.mjs) and the first test reds. The carried
// `held_by` tells the settlement the move came before the set-down, and the cone is printed back at sb-ash's spot.
const NEXT = WIN + 1;
const standing = async () => (await read("SELECT body, geometry, data FROM marks WHERE slug = $1 AND status = 'standing'", [CONE]))[0];

/** The first clearing, on a cone that has one word of its maker's own, so there is something for Carry to keep. */
async function printedFirst(acts) {
  await seed({ from: 100, acts });
  await withLaw();
  const c = await store.connect("world2_owner");
  try { await c.query("UPDATE marks SET data = data || $2::jsonb WHERE slug = $1", [CONE, JSON.stringify({ flavour: "pistachio" })]); } finally { await c.end(); }
  const r = clear();
  assert.equal(r.code, 0, r.out);
  return standing();
}

/** The maker's change, composed by Carry from the version the store holds, filed as the docket pen files it. */
async function carried({ body, at, act, from = null }) {
  const c = await store.connect("world2_owner");
  try {
    const earlier = earlierVersion(await pgAmendmentBefore(c, CONE, { keys: ["hh:berthillon"] }), { hadSettled: true });
    const sent = { kind: "thing", by: "berthillon", slug: "a-cone", date: "2026-10-19", body, at, extent: { w: 1, h: 1 } };
    const { declaration, kept, refusal } = carryAmendment({ sent, earlier });
    assert.equal(refusal, undefined);
    const { slug: _s, at: place, extent, body: words, ...rest } = declaration;
    const [{ id }] = (await c.query("SELECT id::text FROM marks WHERE slug = $1 AND status = 'standing'", [CONE])).rows;
    await c.query(
      `INSERT INTO acts (id, at, crossing, actor, action, object, class, payload) OVERRIDING SYSTEM VALUE
       VALUES ($1, '2026-10-19T14:00:00Z', $2, 'berthillon', 'amend', $3, 'mark', $4)`,
      [act, NEXT + 0.2, CONE, JSON.stringify(declaration)]);
    await c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'berthillon', 'hh:berthillon', 'hh:berthillon', 1, 1)", [TOWN_SHA, CONE]);
    await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
       VALUES ($1, 'thing', 'berthillon', 'hh:berthillon', 'pending', $2, $3, $4::box, 0, $5, $6, $7)`,
      [NEXT, words, JSON.stringify({ slug: CONE, at: place, extent }), box(place, extent), JSON.stringify({ ...rest, _act_id: String(act), ...(from ? { _place_from: from } : {}) }), CONE, id]);
    return { earlier, kept, filed: rest };
  } finally { await c.end(); }
}

test("#5732 · THE MOVE STANDS: sb-ash sets the cone down, berthillon then moves it, and the clearing leaves it where berthillon put it", { skip }, async () => {
  const held = await printedFirst([take(101, "2026-10-19T01:00:00Z")]);
  assert.equal(held.data.held_by, "sb-ash", "the standing row names its holder: the version Carry reads");
  const c = await store.connect("world2_owner");
  try {
    await c.query(
      `INSERT INTO acts (id, at, crossing, actor, action, object, at_dx, at_dy, class, payload) OVERRIDING SYSTEM VALUE
       VALUES (1101, '2026-10-19T13:00:00Z', $1, 'sb-ash', 'drop', $2, 196, -352, 'holding', $3)`,
      [NEXT + 0.1, CONE, JSON.stringify({ thing: CONE, holder: null, policy: "detach", made_by: "berthillon" })]);
  } finally { await c.end(); }
  const { earlier, kept } = await carried({ body: "a cone, moved.", at: { x: 223, y: 96 }, act: 1102 });
  assert.equal(earlier.held_by, "sb-ash", "control: the earlier version does say who held it");
  assert.ok(kept.includes("flavour"), "Carry keeps the maker's own word");
  const r = clear(NEXT);
  assert.equal(r.code, 0, r.out);
  const row = await standing();
  assert.equal(row.body, "a cone, moved.", "the change was locked");
  assert.deepEqual([row.geometry?.at, row.geometry?.extent], [{ x: 223, y: 96 }, { w: 1, h: 1 }], "where berthillon put it, not where sb-ash set it down");
  assert.equal(row.data.held_by, undefined, "and nobody is holding it");
  assert.equal(row.data.flavour, "pistachio");
});

test("#5732 · THE TOWN STILL PRINTS BOTH: berthillon changes the words of a cone given to sb-ash, and the clearing writes held_by and owned_by again", { skip }, async () => {
  const given = await printedFirst([give(101, "2026-10-19T01:00:00Z", "sb-ash")]);
  assert.deepEqual([given.data.held_by, given.data.owned_by], ["sb-ash", "sb-ash"], "the first clearing printed both");
  const { kept, filed } = await carried({ body: "a cone, mended.", at: { x: 221, y: 95.5 }, act: 1102 });
  assert.ok(kept.includes("flavour"));
  assert.deepEqual([filed.held_by, filed.owned_by], [undefined, undefined], "the maker's change says neither");
  const r = clear(NEXT);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚑ hold: berthillon\/a-cone — held by sb-ash; owned by sb-ash/);
  const row = await standing();
  assert.equal(row.body, "a cone, mended.");
  assert.equal(row.geometry, null, "held, so it stands nowhere");
  assert.deepEqual([row.data.held_by, row.data.owned_by], ["sb-ash", "sb-ash"], "the town's own print, both");
  assert.equal(row.data.flavour, "pistachio", "and the maker's word is kept beside it");
});

// ── postmark#5732 · THE MAKER CHANGES A HELD THING'S WORDS ──────────────────
//
// The door files such an amend with where the thing last stood and without `held_by` or `owned_by` (world.mjs § A HELD
// THING'S MAKER IS NOT ASKED WHERE IT STANDS). This is the other half: the clearing that locks it prints the thing in the
// same hands again, unplaced, with the new words, and a later drop still has its extent.
const mended = async (at) => {
  const c = await store.connect("world2_owner");
  try {
    const [{ id }] = (await c.query("SELECT id::text FROM marks WHERE slug = $1 AND status = 'standing'", [CONE])).rows;
    await c.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'berthillon', 'hh:berthillon', 'hh:berthillon', 1, 1)", [TOWN_SHA, CONE]);
    await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
       VALUES ($1, 'thing', 'berthillon', 'hh:berthillon', 'pending', 'a cone, mended.', $2, $3::box, 0, $4, $5, $6)`,
      [WIN, JSON.stringify({ slug: CONE, at, extent: { w: 1, h: 1 } }), box(at, { w: 1, h: 1 }), JSON.stringify({ by: "berthillon", kind: "thing", date: "2026-10-19", _act_id: 150 }), CONE, id]);
  } finally { await c.end(); }
};

test("#5732 · the maker's new words on a held, given thing: the clearing prints them, still unplaced, still in the same hands, still its owner's", { skip }, async () => {
  await seed({ from: 100, acts: [give(101, "2026-10-19T01:00:00Z", "sb-ash")] });
  await withLaw();
  await mended({ x: 221, y: 95.5 });
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const [row] = await read("SELECT body, geometry, data FROM marks WHERE slug = $1 AND status = 'standing'", [CONE]);
  assert.equal(row.body, "a cone, mended.", "the maker's words land");
  assert.equal(row.geometry, null, "and it stands nowhere, as before");
  assert.equal(row.data.held_by, "sb-ash", "nobody sent the holder, and the settlement wrote it");
  assert.equal(row.data.owned_by, "sb-ash", "nor the owner");
  assert.deepEqual([row.data._placed.at, row.data._placed.extent], [{ x: 221, y: 95.5 }, { w: 1, h: 1 }], "where it last stood is kept, so a drop has its extent");
});

// ── POS-1798 · NEW WORDS KEEP A SET-DOWN WHERE IT IS ─────────────────────────
//
// A words-only change files a copy of the mark's place, and says which act gave it. An amend filed after a set-down stands over it only when it
// sent a place ("the author's word stands"), so the copy says nothing and the set-down prints.
//
// THE FLIP: make held.mjs § placeActOf answer the row's own act always, and this reds: the cone is printed back at its old ground.
test("POS-1798 · the maker's new words, sent with no place after sb-ash moved the cone, leave it where sb-ash set it down", { skip }, async () => {
  const placed = await printedFirst([take(101, "2026-10-19T01:00:00Z"), drop(102, "2026-10-19T02:00:00Z", 223, 96)]);
  assert.deepEqual(placed.geometry?.at, { x: 223, y: 96 }, "the first clearing printed it on the ground");
  const c = await store.connect("world2_owner");
  let fill, from;
  try {
    for (const [id, action, holder, at] of [[1100, "take", "sb-ash", null], [1101, "drop", null, { x: 196, y: -352 }]])
      await c.query(
        `INSERT INTO acts (id, at, crossing, actor, action, object, at_dx, at_dy, class, payload) OVERRIDING SYSTEM VALUE
         VALUES ($1, $2, $3, 'sb-ash', $4, $5, $6, $7, 'holding', $8)`,
        [id, `2026-10-19T13:0${id - 1100}:00Z`, NEXT + 0.1, action, CONE, at?.x ?? null, at?.y ?? null, JSON.stringify({ thing: CONE, holder, policy: holder ? "cascade" : "detach", made_by: "berthillon" })]);
    // the door's own reads and its own rule, over the store as it stands
    const read = await pgAmendmentBefore(c, CONE, { keys: ["hh:berthillon"] });
    const earlier = earlierVersion(read, { hadSettled: true });
    const stands = standsForAmend(CONE, await heldViewFrom(c), earlier);
    from = placeFromOf(earlier);
    ({ fill } = keepLeftOut({ sent: { slug: "a-cone", amend: true, body: "a cone, chipped." }, earlier, stands }));
    assert.deepEqual(earlier.at, { x: 223, y: 96 }, "control: the standing row still says the old ground");
  } finally { await c.end(); }
  assert.deepEqual(fill, { kind: "thing", at: { x: 223, y: 96 }, extent: { w: 1, h: 1 } }, "the row's own place, as a copy");
  await carried({ body: "a cone, chipped.", at: fill.at, act: 1102, from });
  const r = clear(NEXT);
  assert.equal(r.code, 0, r.out);
  const row = await standing();
  assert.equal(row.body, "a cone, chipped.");
  assert.deepEqual([row.geometry?.at, row.geometry?.extent], [{ x: 196, y: -352 }, { w: 1, h: 1 }], "where sb-ash set it down, with the maker's new words");
});
