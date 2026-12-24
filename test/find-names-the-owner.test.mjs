// find-names-the-owner.test.mjs — SEARCH SAYS WHOSE A THING IS NOW, not who made it (postmark#5773).
//
//   node --test test/find-names-the-owner.test.mjs
//
// The law (World LOGOS/classes.md § Maker and owner, ruled 2026-10-19): the maker is fixed forever, the owner starts
// as the maker, and ownership passes by the owner's own act. `world { find }` answered the maker under `owner`.
//
// The pure half is world-find.test.mjs's. This is the door: a throwaway world, a real Postgres with the whole schema,
// the hold lane's own writer for the takes and the give, the real hold door for the set-downs, and the real
// `worldFind`. The rig is pending-claim-moves-with-it's, cut to three settled things and two parcels.
//
// THE FLIP (run, then restored): `owners` not handed to findMarks → the first test is red on the given stool.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";

const WORLD = worldClone();
const store = await startStore({ db: "find_names_the_owner" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const WIN = 300;
const repo = mkdtempSync(join(tmpdir(), "find-owner-world-"));
const NO_TOWN = mkdtempSync(join(tmpdir(), "find-owner-no-town-"));
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "WORLD2_CANDLE", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));

// each resident stands on their own parcel, where a set-down asks no stake
const STANDS = { "sbx-cy": { x: 1010, y: 10 }, "sbx-dee": { x: 2000, y: 10 } };
const P = { w: 25, h: 25 }, T = { w: 1, h: 1 };
const GIVEN = "sbx-cy/a-stool-given", LENT = "sbx-cy/a-stool-lent", PRINTED = "sbx-cy/a-stool-long-given";
const AT = { [GIVEN]: { x: 1040, y: 10 }, [LENT]: { x: 1042, y: 10 }, [PRINTED]: { x: 1044, y: 10 } };

let pool, callHoldTool, writeThingHolding, appendActFlipped, currentCrossing, worldFind;
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")))
    copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  put("tools/where-is.mjs", `
export const NOWHERE = Object.freeze({ x: null, y: null, placed: false, source: null, mark_id: null });
export const QUAY_MARK_ID = "the-town/the-quay";
const STANDS = ${JSON.stringify(STANDS)};
export function homeOf(handle) { const h = STANDS[handle]; return h ? { ...h, mark_id: handle + "/home", placed: true, source: "home", parcel: null } : NOWHERE; }
export function whereIs(handle) { const h = homeOf(handle); return h.placed ? { ...h, position: null } : NOWHERE; }
export function publicResidents() { return []; }
export function porchOf() { return null; }
export function householdOf() { return null; }
export function parcelsFor() { return []; }
export function parcelFor() { return null; }
export function sourceLabel() { return "home"; }
`);
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  const parcels = Object.entries(STANDS).map(([h, at]) => ({ id: `${h}/home`, by: h, slug: "home", kind: "parcel", at, extent: P }));
  const things = Object.entries(AT).map(([id, at]) => ({ id, by: "sbx-cy", slug: id.split("/")[1], kind: "sited", at, extent: T,
    ...(id === PRINTED ? { owned_by: "sbx-dee" } : {}) }));
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  for (const m of [...parcels, ...things]) put(`WORLD/marks/${m.id}/mark.md`, markRecord(m, `${m.slug}.`));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, ...parcels, ...things] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-C", repo, "add", "-A", "WORLD", "tools"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  Object.assign(process.env, { WORLD_CLONE: repo, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"),
    WORLD2_CANDLE: "1", W2_PEN: "hold,mark", W2_GUARDS: "1", TOWN_CLONE: NO_TOWN });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  (await import("../src/world2-claims.mjs")).__setPoolForTest(pool);
  ({ callHoldTool } = await import("../src/world-hold.mjs"));
  ({ writeThingHolding } = await import("../src/world-units.mjs"));
  ({ appendActFlipped } = await import("../src/world-journal.mjs"));
  ({ currentCrossing } = await import("../src/crossings.mjs"));
  ({ worldFind } = await import("../src/world.mjs"));
  await seed(parcels, things);
}
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  if (!skip) {
    (await import("../src/world2-pen.mjs")).__setPoolForTest(null);
    (await import("../src/world2-claims.mjs")).__setPoolForTest(null);
  }
  if (pool) await pool.end();
  await store.stop();
  rmSync(repo, { recursive: true, force: true });
  rmSync(NO_TOWN, { recursive: true, force: true });
});

async function seed(parcels, things) {
  const c = await store.connect("world2_owner");
  try {
    await c.query("TRUNCATE acts, stamp_projection, escrow_projection, claims, marks, windows, settlements, projection_heads, households, household_pins CASCADE");
    const opened = Date.now() - 6 * 3600e3;
    for (const id of [WIN - 1, WIN]) {
      const open = id === WIN;
      await c.query(`INSERT INTO windows (id, opens_at, closes_at, status, cleared_at, receipts) VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4, $5)`,
        [id, new Date(opened - (open ? 0 : 12 * 3600e3)).toISOString(), open ? "open" : "closed", open ? null : new Date(opened).toISOString(),
          open ? null : JSON.stringify({ hold_through: 0 })]);
    }
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", ["l".repeat(40), "t".repeat(40)]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by)
                   VALUES ('sbx-cy', 0, 'Cy', ARRAY['sbx-cy'], '2026-08-01', 'sbx-cy'), ('sbx-dee', 1, 'Dee', ARRAY['sbx-dee'], '2026-08-01', 'sbx-dee')`);
    await c.query(`INSERT INTO household_pins (handle, login, gh_id, pinned)
                   VALUES ('sbx-cy', 'sbx-cy', 401, '2026-08-01'), ('sbx-dee', 'sbx-dee', 402, '2026-08-01')`);
    let n = 0;
    for (const m of [...parcels, ...things]) {
      const id = `c0000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
      const geometry = JSON.stringify({ slug: m.id, at: m.at, extent: m.extent });
      const box = `((${m.at.x - m.extent.w / 2},${m.at.y - m.extent.h / 2}),(${m.at.x + m.extent.w / 2},${m.at.y + m.extent.h / 2}))`;
      await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
                     VALUES ($1, $2, $3, $4, $5, 'locked', now(), $6, $7, $8::box, 0, '{}', $9)`,
        [id, WIN - 1, m.kind, m.by, `hh:${m.by}`, m.slug, geometry, box, m.id]);
      await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::box, 'standing', $9, $10)`,
        [id, m.id, m.kind, m.by, `hh:${m.by}`, m.slug, geometry, box, WIN - 1, JSON.stringify({ tier: "home", ...(m.owned_by ? { owned_by: m.owned_by } : {}) })]);
    }
  } finally { await c.end(); }
}

const keyOf = (h) => ({ household: h, handles: new Set([h]) });
// THE REAL HOLD ACT, by the hold lane's own writer (world-units § writeThingHolding)
const hold = (who, act) => writeThingHolding({
  stamp: async () => ({ at: { anchor: null, dx: null, dy: null, unplaced: true }, witnesses: { source: "presence", list: [] } }),
  crossing: () => currentCrossing(), household: () => who,
  append: (e, opts = {}) => appendActFlipped(null, { ...e, writtenAt: new Date().toISOString() }, opts),
}, keyOf(who), who, [], { madeBy: "sbx-cy", ...act });
const setDown = async (who, thing, terms = {}) => {
  const out = await callHoldTool("world_hold", { thing, ...terms }, keyOf(who), { verb: "drop" });
  assert.equal(out.did, "drop", JSON.stringify(out));
};
const found = async (id) => (await worldFind({ q: id }, null)).hits.find((h) => h.id === id) ?? null;

test("F1 · GIVEN AWAY AND SET DOWN, a thing is its new owner's in search, from the act and with no settlement between", { skip }, async () => {
  assert.equal((await found(GIVEN)).owner, "sbx-cy", "RED CONTROL: before the give it is its maker's");
  await hold("sbx-cy", { did: "take", thing: GIVEN, holder: "sbx-cy", previous: null });
  await hold("sbx-cy", { did: "give", thing: GIVEN, holder: "sbx-dee", previous: "sbx-cy" });
  assert.equal(await found(GIVEN), null, "in dee's hands it has no place, so search has nothing to point at, as before");
  await setDown("sbx-dee", GIVEN);
  const hit = await found(GIVEN);
  assert.equal(hit.owner, "sbx-dee");
  assert.deepEqual(hit.at, STANDS["sbx-dee"], "and it is found where dee set it down");
});

test("F2 · BORROWED IS NOT GIVEN: dee takes cy's other stool and sets it down, and it is still cy's in search", { skip }, async () => {
  await hold("sbx-dee", { did: "take", thing: LENT, holder: "sbx-dee", previous: null });
  // off its owner's ground a set-down asks the commons' ✦1: accepted, and with no ledger in this rig the stake alone bounces
  await setDown("sbx-dee", LENT, { accept: true });
  const hit = await found(LENT);
  assert.deepEqual(hit.at, STANDS["sbx-dee"]);
  assert.equal(hit.owner, "sbx-cy", "a take moves the holding, never the ownership");
});

test("F3 · THE PRINTED OWNER ANSWERS where the record holds no act on the thing", { skip }, async () => {
  assert.equal((await found(PRINTED)).owner, "sbx-dee");
});
