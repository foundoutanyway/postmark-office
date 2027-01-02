// pending-claim-moves-with-it.test.mjs — A CLAIM PUT FORWARD MOVES WITH ITS THING (POS-990/a; the
// rest of postmark#3663, kogane's staked case).
//
//   node --test test/pending-claim-moves-with-it.test.mjs
//
// THE RULING (Darko, 2026-11-13 09:11 EST, in the picker): "Moves with it". A
// claim set down somewhere else before its settlement is re-filed at the new
// spot with its stamps, and judged there. The receipt says so, including that
// the new spot can refuse it.
//
// THE CHAIN, as the code runs it (no second policy, no new store):
//   the drop (world-hold.mjs § holdAct) writes the holding act, then, for a
//   thing its own household put forward and canon does not yet hold,
//   `refileSetDownClaim` → `fileAuthorsAmend` files the claim's own record as a
//   put-forward amend at the set-down place (world.mjs § journalLeaveMark,
//   `refiling`); the claims pen retracts the claim at the old place as
//   `replaced` (POS-241 ruling 1); the escrow stays behind the mark; and the
//   clearing judges the new claim on the new ground (step 5.5), where it locks
//   or is refused. The printout (hold-through.mjs) never had a standing row to
//   move, and still prints nothing.
//
// THE RIG for the end-to-end half is kind-door-carried-holder's: a throwaway
// world (positions from its own where-is seam), a real Postgres with the whole
// schema, the real hold door and leave door with prod's pen flags, and the real
// `clearing-job.mjs` run as `clearing_job`. Two invented grounds with OPPOSITE
// verdicts: a parcel (home: a ✦0 claim locks) and the commons (a claim locks
// only with escrow behind it).
//
// THE FLIPS (each run, then restored):
//   the drop's `refileSetDownClaim` call taken out → E1 and E2 red: the claim
//     locks where it was put forward (a moved picture, the old ground judged)
//   `refiling` dropped from journalLeaveMark's verdict → E2 red: the re-file is
//     the author's draft and the claim at the old place locks there
//   `resiting`'s floor dropped from journalLeaveMark's verdict (a set-down draft
//     judged on the walk's minimum) → E4 and E5 red: it publishes on the free
//     ground it was set down on (her own parcel; the town's own mark on the Centre)
//   the unread forecast not carried into the draft's answer → E6 red; the
//     receipt's unread sentence taken out → U4b and E6 red: the receipt no
//     longer says what could not be read

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";

// The office's modules are imported AFTER the rig below names its world (WORLD_CLONE is read at import),
// and no test runs before they are
let refileSetDownClaim, setDownNote, putForwardVerdict, amendmentPublishNote, dropStakeTerms;
let imported;
const ready = new Promise((resolve) => { imported = resolve; });
before(() => ready);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");

// ── THE PURE HALF: what the drop files, and what its receipt says ───────────

const LANTERN = "sbx-cy/a-lantern";
const STOOD = { x: 1010, y: 10 };
const PENDING = { id: LANTERN, by: "sbx-cy", slug: "a-lantern", kind: "sited", at: { x: 500, y: 10 }, extent: { w: 1, h: 1 },
  body: "A lantern for the path.", household: "hh:sbx-cy", stamps: 1, put_forward: true, claim_id: "c-1", claim_status: "pending", seq: 7 };
const KEY = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };

function leaveSpy(answer = { id: LANTERN, seq: 42, put_forward: true, publishing: { note: "it is re-filed here, …" } }) {
  const calls = [];
  return { calls, leave: async (payload, key, opts) => { calls.push({ payload, key, opts }); return answer; } };
}

test("U1 · A PENDING CLAIM SET DOWN ELSEWHERE is re-filed there: its own record, at the set-down place, amend: true, and NO stamps asked again", async () => {
  const spy = leaveSpy();
  const out = await refileSetDownClaim({ thing: LANTERN, stood: STOOD, key: KEY, actor: "sbx-cy", actId: 901, writtenAt: "2026-11-21T20:00:00Z" },
    { mark: null, canonMarks: 12, liveClaim: PENDING, leave: spy.leave });
  assert.equal(spy.calls.length, 1, "one amend");
  const { payload, opts } = spy.calls[0];
  assert.deepEqual(payload, { by: "sbx-cy", slug: "a-lantern", amend: true, at: STOOD, kind: "sited", extent: { w: 1, h: 1 }, body: "A lantern for the path." },
    "the claim's own lines, the set-down place, and nothing that stakes: no stamps, no put_forward word from the caller");
  assert.deepEqual(opts.setDown, { act_id: "901", by: "sbx-cy", at: STOOD, written_at: "2026-11-21T20:00:00Z", moves_claim: "c-1" },
    "the drop act and the claim it moves ride the declaration (only the hold door passes setDown)");
  assert.deepEqual([out.filed, out.put_forward, out.moved_claim, out.stake], [true, true, "c-1", 1]);
  assert.match(out.note, /^it is re-filed here/);
});

test("U1b · A PRIVATE DRAFT set down elsewhere is re-sited there and stays a draft (postmark#3663, office#540)", async () => {
  const spy = leaveSpy({ id: LANTERN, seq: 43, put_forward: false });
  const DRAFT = { ...PENDING, claim_status: "draft", put_forward: undefined, stamps: 0 };
  const base = { thing: LANTERN, stood: STOOD, key: KEY, actor: "sbx-cy", actId: 901, writtenAt: "2026-11-21T20:00:00Z" };
  const out = await refileSetDownClaim(base, { mark: null, canonMarks: 12, liveClaim: DRAFT, leave: spy.leave });
  assert.equal(spy.calls.length, 1, "one amend");
  assert.deepEqual(spy.calls[0].payload, { by: "sbx-cy", slug: "a-lantern", amend: true, at: STOOD, kind: "sited", extent: { w: 1, h: 1 }, body: "A lantern for the path." },
    "the draft's own lines at the set-down place, and nothing that puts it forward");
  assert.deepEqual([out.filed, out.draft, out.put_forward, out.moved_claim], [true, true, false, undefined]);
  // a line the amend cannot carry: refused as before, and the answer still says it is a draft
  const refused = await refileSetDownClaim(base, { mark: null, canonMarks: 12, liveClaim: { ...DRAFT, loot: "x" }, leave: spy.leave });
  assert.deepEqual([refused.filed, refused.draft], [false, true]);
  assert.match(refused.why, /its record carries `loot`/);
  assert.equal(spy.calls.length, 1, "nothing filed for it");
});

test("U2 · CONTROLS: no claim, a published mark and an unread canon file nothing through this path, and say so", async () => {
  const spy = leaveSpy();
  const base = { thing: LANTERN, stood: STOOD, key: KEY, actor: "sbx-cy", actId: 901 };
  // no live claim of the dropper's house
  assert.equal(await refileSetDownClaim(base, { mark: null, canonMarks: 12, liveClaim: null, leave: spy.leave }), null);
  // canon could not be read: a published mark's pending amend would look the same, so nothing is re-filed
  const unread = await refileSetDownClaim(base, { mark: null, canonMarks: 0, liveClaim: PENDING, leave: spy.leave });
  assert.deepEqual([unread.filed, unread.put_forward_unpublished], [false, true]);
  assert.match(unread.why, /canon could not be read here.*nothing was re-filed, and the settlement judges it where it was put forward/);
  assert.equal(spy.calls.length, 0, "the leave door was never called");
  // the leave door refuses: the receipt says the claim is judged where it was
  const refused = await refileSetDownClaim(base, { mark: null, canonMarks: 12, liveClaim: PENDING, leave: async () => ({ error: true, defect: "the walk ledger is unreadable" }) });
  assert.deepEqual([refused.filed, refused.why], [false, "the amend door answered: the walk ledger is unreadable"]);
});

test("U3 · THE VERDICT: a re-filed claim stays put forward whatever the escrow behind it, and the sentence says where it is judged", () => {
  // the old rule, still the rule for every other amend: ✦0 behind a mark on the commons is the author's draft
  assert.equal(putForwardVerdict({ amending: true, escrowBehind: 0, groundMin: 1 }).put_forward, false);
  const moved = putForwardVerdict({ amending: true, escrowBehind: 0, groundMin: 1, refiling: true });
  assert.deepEqual([moved.put_forward, moved.carried_by, moved.staked, moved.escrow_after], [true, "set-down", 0, 0], "nothing staked, nothing added");
  assert.equal(amendmentPublishNote(moved),
    // POS-625: "off your household's own ground" was the parcel scan's word; a ground that welcomes the thing asks no stake either
    "it is re-filed here, in place of the claim put forward where it stood, with no stamps in escrow behind it, and the next settlement judges it on this ground, which can refuse it: where the ground asks a stake, a mark stands only with a stamp behind it.");
  const backed = putForwardVerdict({ amending: true, escrowBehind: 1, groundMin: 1, refiling: true });
  assert.deepEqual([backed.put_forward, backed.carried_by], [true, "standing-escrow"]);
  assert.equal(amendmentPublishNote(backed),
    "it is re-filed here, in place of the claim put forward where it stood, with the ✦1 in escrow behind it, and the next settlement judges it on this ground, which can refuse it.");
  // refiling means nothing outside an amend
  assert.equal(putForwardVerdict({ amending: false, refiling: true, groundMin: 1 }).put_forward, false);
});

test("U4 · THE DROP RECEIPT names the claim's fate: moved and judged here, or left where it was put forward and why", () => {
  const lead = "it stands where you stood when you set it down, and the act carries that place";
  assert.equal(setDownNote({ whose: "your house's", claim: { filed: true, moved_claim: "c-1", note: "it is re-filed here, X." } }),
    `${lead}. Your claim on it moves with it: it is re-filed here, X.`);
  assert.equal(setDownNote({ whose: "your house's", claim: { filed: false, why: "the amend door answered: no" } }),
    `${lead}. Your claim on it was put forward where it stood before and could not be re-filed here (the amend door answered: no), so the next settlement judges it there.`);
  // a published thing's drop is unchanged
  assert.equal(setDownNote({ whose: "your house's" }), `${lead}; the next settlement prints it here.`);
  // a draft's drop promises no settlement: moved, or not moved and why (postmark#3663)
  assert.equal(setDownNote({ whose: "your house's", claim: { filed: true, draft: true, put_forward: false } }),
    `${lead}. It is still your draft, and the draft moved here with it: this is where it publishes once you put it forward.`);
  assert.equal(setDownNote({ whose: "your house's", claim: { filed: false, draft: true, why: "the amend door answered: no" } }),
    `${lead}. It is still your draft, and the draft could not be moved here (the amend door answered: no), so it would publish where you left it. To move it yourself, leave it again with amend: true and this place as its at.`);
});

// POS-625 composed with postmark#5740 (Wright, on POS-1807: "Where the ground cannot be read it is still a draft, and the receipt says so")
test("U4b · A DRAFT RE-SITED WHERE THE WALK COULD NOT BE READ: the receipt says it is still a draft, moved, and names what was not read; a read walk adds nothing", () => {
  const lead = "it stands where you stood when you set it down, and the act carries that place";
  const moved = `${lead}. It is still your draft, and the draft moved here with it: this is where it publishes once you put it forward.`;
  const unread = { standing: "unread", why: "the walk could not be read (the record could not be read just now)", stake_needed: null };
  // one plain sentence (review of #1601, N1): the walk's reason rides `ground_forecast.why`, never nested in the sentence
  assert.equal(setDownNote({ whose: "your house's", claim: { filed: true, draft: true, put_forward: false, ground_forecast: unread } }),
    `${moved} The ground here could not be read just now, so this door cannot yet say whether putting it forward here asks a stake: ask again shortly.`);
  // CONTROL: a walk that answered says nothing of the ground in the receipt, exactly as before
  assert.equal(setDownNote({ whose: "your house's", claim: { filed: true, draft: true, put_forward: false, ground_forecast: { standing: "home", stake_needed: 0 } } }), moved);
});

// ── THE END-TO-END HALF: the real doors, the real store, the real clearing ──

const WORLD = worldClone();
const store = await startStore({ db: "pending_claim_moves" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const WIN = 300;
const TOWN_SHA = "t".repeat(40), LAW_SHA = "l".repeat(40);
const repo = mkdtempSync(join(tmpdir(), "pos990-world-"));
const NO_TOWN = mkdtempSync(join(tmpdir(), "pos990-no-town-"));
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "WORLD2_CANDLE", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
// THE TWO GROUNDS, each resident's own parcel 25×25 at their HOME, and where each stands now:
//   cy stands on her own parcel (home ground: free, and a ✦0 claim locks there)
//   dee stands on the commons, 1 km from her parcel (a claim locks there only with escrow behind it)
const CY_PARCEL = { x: 1010, y: 10 }, DEE_PARCEL = { x: 2000, y: 10 };
const STANDS = { "sbx-cy": { x: 1010, y: 10 }, "sbx-dee": { x: 3000, y: 10 } };
const CY_THING = "sbx-cy/a-lantern", DEE_THING = "sbx-dee/a-bell";
// A SETTLED THING, the control: published in canon and standing in the store, beside cy's parcel on the commons
const STOOL = "sbx-cy/a-stool", STOOL_AT = { x: 1040, y: 10 };
// THE TOWN CENTRE (POS-952's ground, the town's constitutional one), standing in canon and in the store far from every other place
// here: the walk answers `constitution` (no stake) for the town's own marks on it, and the commons for a resident's (POS-625)
const TOWN = "the-town", CENTRE = "the-town/the-town-centre", CENTRE_AT = { x: 3000, y: -2000 }, CENTRE_EXT = { w: 100, h: 100 };
const IN_CENTRE = { x: 3010, y: -1990 };
const CY_FROM = { x: 500, y: 10 };      // the commons: cy's claim was put forward with ✦1 behind it
const DEE_FROM = { x: 2001, y: 11 };    // dee's own parcel: her claim was put forward at ✦0, home ground
const parcelId = (h) => `${h}/home`;
const ids = { cyParcel: "c0000000-0000-4000-8000-000000000001", deeParcel: "c0000000-0000-4000-8000-000000000002",
  cyClaim: "c0000000-0000-4000-8000-000000000011", deeClaim: "c0000000-0000-4000-8000-000000000012", stool: "c0000000-0000-4000-8000-000000000021",
  centre: "c0000000-0000-4000-8000-000000000031" };
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;
const P = { w: 25, h: 25 }, T = { w: 1, h: 1 };

let pool, callHoldTool, writeThingHolding, appendActFlipped, currentCrossing;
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
  const parcels = [["sbx-cy", CY_PARCEL], ["sbx-dee", DEE_PARCEL]].map(([h, at]) => ({ id: parcelId(h), by: h, slug: "home", kind: "parcel", at, extent: P }));
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  for (const p of parcels) put(`WORLD/marks/${p.id}/mark.md`, markRecord(p, `${p.by}'s home ground.`));
  const stool = { id: STOOL, by: "sbx-cy", slug: "a-stool", kind: "sited", at: STOOL_AT, extent: T };
  put(`WORLD/marks/${STOOL}/mark.md`, markRecord(stool, "A stool."));
  const centre = { id: CENTRE, by: TOWN, slug: "the-town-centre", kind: "sited", tier: "constitution", at: CENTRE_AT, extent: CENTRE_EXT };
  put(`WORLD/marks/${CENTRE}/mark.md`, markRecord(centre, "The Town Centre."));
  // canon holds the frame, the two parcels, the stool and the Centre, and NEITHER claimed thing: both are put forward, not yet published
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, ...parcels, stool, centre] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-C", repo, "add", "-A", "WORLD", "tools"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  // prod's flags: the single log (the mark lane's journal pass, the one that rules put_forward) and both pens on Postgres
  Object.assign(process.env, { WORLD_CLONE: repo, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"),
    WORLD2_CANDLE: "1", W2_PEN: "hold,mark", W2_GUARDS: "1", TOWN_CLONE: NO_TOWN });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  (await import("../src/world2-claims.mjs")).__setPoolForTest(pool);
  ({ callHoldTool } = await import("../src/world-hold.mjs"));
  ({ writeThingHolding } = await import("../src/world-units.mjs"));
  ({ appendActFlipped } = await import("../src/world-journal.mjs"));
  ({ currentCrossing } = await import("../src/crossings.mjs"));
}
({ refileSetDownClaim, setDownNote, dropStakeTerms } = await import("../src/world-hold.mjs"));
({ putForwardVerdict, amendmentPublishNote } = await import("../src/world.mjs"));
imported();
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

const owner = async (fn) => { const c = await store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } };
const read = (sql, args = []) => owner(async (c) => (await c.query(sql, args)).rows);

async function seed() {
  await owner(async (c) => {
    await c.query("TRUNCATE acts, stamp_projection, escrow_projection, claims, marks, windows, settlements, projection_heads, households, household_pins CASCADE");
    // the candle tiles time: the open window opened where the one before it closed, and now is inside it
    const opened = Date.now() - 6 * 3600e3;
    for (const id of [WIN - 1, WIN]) {
      const open = id === WIN;
      const opens = new Date(opened - (open ? 0 : 12 * 3600e3)).toISOString();
      await c.query(
        `INSERT INTO windows (id, opens_at, closes_at, status, cleared_at, receipts)
         VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4, $5)`,
        // the window before has printed (POS-688's cutoff), so the printout is live for every drop here
        [id, opens, open ? "open" : "closed", open ? null : new Date(opened).toISOString(), open ? null : JSON.stringify({ hold_through: 0 })]);
    }
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", [LAW_SHA, TOWN_SHA]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by)
                   VALUES ('sbx-cy', 0, 'Cy', ARRAY['sbx-cy'], '2026-08-01', 'sbx-cy'), ('sbx-dee', 1, 'Dee', ARRAY['sbx-dee'], '2026-08-01', 'sbx-dee')`);
    await c.query(`INSERT INTO household_pins (handle, login, gh_id, pinned)
                   VALUES ('sbx-cy', 'sbx-cy', 401, '2026-08-01'), ('sbx-dee', 'sbx-dee', 402, '2026-08-01')`);
    // the two parcels stand in the store as they do in canon (a mark's id is the claim that locked it)
    for (const [h, slug, kind, at, ext, id, body] of [["sbx-cy", parcelId("sbx-cy"), "parcel", CY_PARCEL, P, ids.cyParcel, "sbx-cy's home ground."],
      ["sbx-dee", parcelId("sbx-dee"), "parcel", DEE_PARCEL, P, ids.deeParcel, "sbx-dee's home ground."], ["sbx-cy", STOOL, "sited", STOOL_AT, T, ids.stool, "A stool."],
      [TOWN, CENTRE, "sited", CENTRE_AT, CENTRE_EXT, ids.centre, "The Town Centre."]]) {
      const geometry = JSON.stringify({ slug, at, extent: ext });
      // the town is no house on the roll (materialize.mjs § TOWN_HOUSEHOLD_BY_NAME): its rows stand under its solo key, tier constitution
      const house = h === TOWN ? "solo:the-town" : `hh:${h}`, data = JSON.stringify({ tier: h === TOWN ? "constitution" : "home" });
      await c.query(
        `INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
         VALUES ($1, $2, $3, $4, $5, 'locked', now(), $6, $7, $8::box, 0, '{}', $9)`,
        [id, WIN - 1, kind, h, house, body, geometry, box(at, ext), slug]);
      await c.query(
        `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::box, 'standing', $9, $10)`,
        [id, slug, kind, h, house, body, geometry, box(at, ext), WIN - 1, data]);
    }
    // THE TWO CLAIMS PUT FORWARD in this window, each with its leave act: cy's at ✦1 on the commons (and ✦1 in
    // escrow behind it at the town's sha), dee's at ✦0 on her own parcel
    for (const [h, thing, at, stake, id] of [["sbx-cy", CY_THING, CY_FROM, 1, ids.cyClaim], ["sbx-dee", DEE_THING, DEE_FROM, 0, ids.deeClaim]]) {
      const slug = thing.split("/")[1];
      const { rows: [act] } = await c.query(
        `INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), $1, $2, 'leave', $3, 'mark', $4) RETURNING id`,
        [WIN, h, thing, JSON.stringify({ slug, by: h, kind: "sited", at, extent: T, body: `${h}'s thing.`, stamps: stake, put_forward: true })]);
      await c.query(
        `INSERT INTO claims (id, window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
         VALUES ($1, $2, 'sited', $3, $4, 'pending', $5, $6, $7::box, $8, $9, $10)`,
        [id, WIN, h, `hh:${h}`, `${h}'s thing.`, JSON.stringify({ slug: thing, at, extent: T }), box(at, T), stake,
          JSON.stringify({ by: h, kind: "sited", _act_id: String(act.id) }), thing]);
    }
    await c.query("INSERT INTO stamp_projection (town_sha, handle, household, balance) VALUES ($1, 'sbx-cy', 'hh:sbx-cy', 4), ($1, 'sbx-dee', 'hh:sbx-dee', 4)", [TOWN_SHA]);
    await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k)
                   VALUES ($1, $2, 'sbx-cy', 'hh:sbx-cy', 'hh:sbx-cy', 1, 1)`, [TOWN_SHA, CY_THING]);
  });
}

// THE REAL HOLD ACT for picking a thing up, by the hold lane's own writer (world-units § writeThingHolding)
const carry = (thing, who) => writeThingHolding({
  stamp: async () => ({ at: { anchor: null, dx: null, dy: null, unplaced: true }, witnesses: { source: "presence", list: [] } }),
  crossing: () => currentCrossing(), household: () => who,
  append: (e, opts = {}) => appendActFlipped(null, { ...e, writtenAt: new Date().toISOString() }, opts),
}, { household: who, handles: new Set([who]) }, who, [], { did: "take", thing, holder: who, previous: null, madeBy: thing.split("/")[0] });

function clear() {
  const r = spawnSync(process.execPath, [JOB, "--window", String(WIN)], {
    cwd: ROOT, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") },
  });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}
const claimsOf = (slug) => read("SELECT id::text, status, refusal_check, geometry, stake, data FROM claims WHERE slug = $1 ORDER BY submitted_at, id", [slug]);
const standing = (slug) => read("SELECT geometry FROM marks WHERE slug = $1 AND status = 'standing'", [slug]);
const escrow = () => read("SELECT mark, holder, n FROM escrow_projection ORDER BY mark");

test("E0 · THE OLD GROUND'S OWN VERDICTS, with nothing moved: each claim is judged where it was put forward, and both lock there", { skip }, async () => {
  await seed();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.deepEqual((await claimsOf(CY_THING)).map((c) => c.status), ["locked"], "cy's ✦1 on the commons, backed by its escrow");
  assert.deepEqual((await claimsOf(DEE_THING)).map((c) => c.status), ["locked"], "dee's ✦0 on her own parcel: home ground");
  assert.deepEqual((await standing(CY_THING)).map((m) => m.geometry.at), [CY_FROM]);
  assert.deepEqual((await standing(DEE_THING)).map((m) => m.geometry.at), [DEE_FROM]);
});

test("E1 · MOVES WITH IT: cy's claim, put forward with ✦1 on the commons, set down on her own parcel, is re-filed there with its stamps and locks there, once", { skip }, async () => {
  await seed();
  await carry(CY_THING, "sbx-cy");
  const out = await callHoldTool("world_hold", { thing: CY_THING }, { household: "sbx-cy", handles: new Set(["sbx-cy"]) }, { verb: "drop" });
  assert.equal(out.did, "drop", JSON.stringify(out));
  assert.equal(out.set_down.claim?.filed, true, JSON.stringify(out.set_down));
  assert.equal(out.set_down.claim.moved_claim, ids.cyClaim);
  assert.match(out.stands_note, /Your claim on it moves with it: it is re-filed here, in place of the claim put forward where it stood, .*and the next settlement judges it on this ground, which can refuse it/);
  // ON THE DOCKET: the claim at the old place replaced, one pending claim at the set-down place, nothing staked again
  const filed = await claimsOf(CY_THING);
  assert.deepEqual(filed.map((c) => [c.status, c.geometry.at]), [["retracted", CY_FROM], ["pending", STANDS["sbx-cy"]]]);
  assert.match(filed[0].refusal_check, /^replaced:/);
  assert.equal(filed[1].data._set_down.moves_claim, ids.cyClaim, "the re-file names the claim it moves");
  assert.equal(filed[1].data._set_down.act_id, String(out.seq), "and the drop that moved it");
  assert.deepEqual(await escrow(), [{ mark: CY_THING, holder: "sbx-cy", n: 1 }], "the stamps stay where they were: behind the mark, once");
  // THE SETTLEMENT judges it at the set-down place, and it stands there
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const decided = await claimsOf(CY_THING);
  assert.deepEqual(decided.map((c) => c.status), ["retracted", "locked"], "one claim judged, the re-filed one");
  assert.deepEqual((await standing(CY_THING)).map((m) => m.geometry.at), [STANDS["sbx-cy"]], "it stands where it was set down, and only there");
  const [win] = await read("SELECT receipts FROM windows WHERE id = $1", [WIN]);
  assert.ok(!(win.receipts.hold_printed ?? []).some((p) => p.slug === CY_THING), "no printout moves it a second time");
  assert.deepEqual(await escrow(), [{ mark: CY_THING, holder: "sbx-cy", n: 1 }], "no stamp moved, returned or minted");
});

test("E2 · THE NEW SPOT CAN REFUSE IT: dee's claim, put forward at ✦0 on her own parcel, set down on the commons, is judged there and refused there, not locked at home", { skip }, async () => {
  await seed();
  await carry(DEE_THING, "sbx-dee");
  // the commons asks the drop's own ✦1 (POS-688 D4 step 3), a separate term: accepted, and with no ledger in this rig it bounces
  const out = await callHoldTool("world_hold", { thing: DEE_THING, accept: true }, { household: "sbx-dee", handles: new Set(["sbx-dee"]) }, { verb: "drop" });
  assert.equal(out.did, "drop", JSON.stringify(out));
  assert.ok(out.stake_bounce, "the drop's ✦1 did not land here");
  assert.equal(out.set_down.claim?.filed, true, JSON.stringify(out.set_down));
  assert.match(out.stands_note, /with no stamps in escrow behind it, and the next settlement judges it on this ground, which can refuse it: where the ground asks a stake, a mark stands only with a stamp behind it\.$/);
  const filed = await claimsOf(DEE_THING);
  assert.deepEqual(filed.map((c) => [c.status, c.geometry.at]), [["retracted", DEE_FROM], ["pending", STANDS["sbx-dee"]]],
    "put forward at the set-down place, not left as a private draft beside the claim at home");
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const decided = await claimsOf(DEE_THING);
  assert.deepEqual(decided.map((c) => c.status), ["retracted", "refused"], "judged once, at the set-down place");
  assert.match(decided[1].refusal_check, /escrow/, "refused by the commons' own rule, on the new ground");
  assert.deepEqual(await standing(DEE_THING), [], "and it does not lock at home, where it was put forward");
});

test("E4 · A DRAFT MOVES WITH ITS THING AND STAYS A DRAFT (postmark#3663): drafted on the commons, set down on cy's own parcel, then staked, it publishes where it was set down", { skip }, async () => {
  await seed();
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const { promoteDraftOnStake } = await import("../src/world2-claims.mjs");
  const CUP = "sbx-cy/a-cup", FROM = { x: 520, y: 10 };
  const key = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-cy", slug: "a-cup", at: FROM, extent: T, body: "A cup." }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  await carry(CUP, "sbx-cy");
  const out = await callHoldTool("world_hold", { thing: CUP }, key, { verb: "drop" });
  assert.equal(out.did, "drop", JSON.stringify(out));
  assert.deepEqual([out.set_down.claim?.filed, out.set_down.claim?.draft, out.set_down.claim?.put_forward], [true, true, false], JSON.stringify(out.set_down));
  assert.match(out.stands_note, /It is still your draft, and the draft moved here with it/);
  assert.doesNotMatch(out.stands_note, /the next settlement prints it here/, "nothing prints a draft");
  // her own parcel is free ground, where any other amend goes forward by itself: a set-down never publishes a draft
  const filed = await claimsOf(CUP);
  assert.deepEqual(filed.map((c) => [c.status, c.geometry.at]), [["draft", STANDS["sbx-cy"]]], "the one draft, at the set-down place, still private");
  assert.deepEqual(await read("SELECT id FROM acts WHERE object = $1 AND class = 'mark'", [CUP]), [], "and no public act says it was left or amended");
  // she stakes it: that puts it forward, and it stands where she set it down
  const staked = await promoteDraftOnStake({ actor: "sbx-cy", householdName: "sbx-cy", key, slug: CUP, stamps: 1 });
  assert.equal(staked.promoted, true, JSON.stringify(staked));
  await owner((c) => c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k)
                              VALUES ($1, $2, 'sbx-cy', 'hh:sbx-cy', 'hh:sbx-cy', 1, 1)`, [TOWN_SHA, CUP]));
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.deepEqual((await standing(CUP)).map((m) => m.geometry.at), [STANDS["sbx-cy"]], "where it was set down, never where it was drafted");
});

// ── WEEK 54'S GROUND (POS-625) COMPOSED WITH THE SET-DOWN (postmark#5740; Wright, on POS-1807: "A draft set down stays a draft
// on any ground, and moves to where it was set down. Only putting it forward, or a stamp already behind it, carries it on. The Town
// Centre special case is not needed. Where the ground cannot be read it is still a draft, and the receipt says so.") ──

test("E5 · ON THE TOWN CENTRE'S GROUND A SET-DOWN DRAFT STAYS A DRAFT: the town's own (no stake asked of it there) and a resident's (the commons)", { skip }, async () => {
  await seed();
  const { journalLeaveMark, leaveMarkViaOffice } = await import("../src/world.mjs");
  const date = new Date().toISOString();
  const town = (clean) => journalLeaveMark({ household: TOWN, date, ...clean });
  // THE TOWN'S OWN DRAFT: left with no stamps field (a leave is put forward by its stake), then moved onto the Centre
  const NOTICE = `${TOWN}/a-notice`, notice = { slug: "a-notice", kind: "sited", by: TOWN, extent: T, body: "A notice." };
  const left = await town({ ...notice, at: { x: 520, y: 10 } });
  assert.equal(left.put_forward, false, JSON.stringify(left).slice(0, 400));
  const onCentre = { ...notice, at: IN_CENTRE, amend: true };
  // CONTROL: any other amend of a town mark there goes forward with nothing behind it, the walk asking no stake (POS-625 R1)
  const plain = await town({ ...onCentre, preview: true });
  assert.equal(plain.parent, CENTRE, "it stands on the Town Centre");
  assert.deepEqual(plain.ground_forecast, { standing: "constitution", stake_needed: 0 }, JSON.stringify(plain).slice(0, 400));
  assert.equal(plain.put_forward, true, "an ordinary amend of the town's own mark: forward");
  // THE SET-DOWN, the same amend with the hold door's `_set_down`: the walk's answer decides nothing, so it stays a draft
  const _set_down = { act_id: "9001", by: TOWN, at: IN_CENTRE, written_at: date };
  const preview = await town({ ...onCentre, _set_down, preview: true });
  assert.deepEqual(preview.ground_forecast, { standing: "constitution", stake_needed: 0 }, "the same ground, the same walk");
  assert.equal(preview.put_forward, false, "setting it down is never asking to publish it");
  assert.equal(preview._verdict.carried_by, null);
  const wrote = await town({ ...onCentre, _set_down });
  assert.equal(wrote.put_forward, false, JSON.stringify(wrote).slice(0, 400));
  assert.deepEqual((await claimsOf(NOTICE)).map((c) => [c.status, c.geometry.at]), [["draft", IN_CENTRE]], "the one draft, on the Centre, still private");
  assert.deepEqual(await read("SELECT id FROM acts WHERE object = $1 AND class = 'mark'", [NOTICE]), [], "and no public act says it was left or amended");
  // A RESIDENT'S DRAFT set down on the Centre through the drop's own refile: the commons, a draft, and nothing of the Centre's carries it
  const KITE = "sbx-cy/a-kite";
  const key = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-cy", slug: "a-kite", at: { x: 530, y: 10 }, extent: T, body: "A kite." }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  const ground = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-cy", slug: "a-kite", at: IN_CENTRE, extent: T, body: "A kite.", amend: true, preview: true }, key);
  assert.deepEqual([ground.parent, ground.ground_forecast?.standing], [CENTRE, "market"], "a resident's mark on the town's ground is the commons");
  const out = await refileSetDownClaim({ thing: KITE, stood: IN_CENTRE, key, actor: "sbx-cy", actId: 9002, writtenAt: new Date().toISOString() });
  assert.deepEqual([out?.filed, out?.draft, out?.put_forward], [true, true, false], JSON.stringify(out));
  assert.deepEqual((await claimsOf(KITE)).map((c) => [c.status, c.geometry.at]), [["draft", IN_CENTRE]], "moved onto the Centre, still a draft");
});

test("E6 · WHERE THE WALK CANNOT BE READ a set-down draft stays a draft, moves, and its receipt names what was not read", { skip }, async () => {
  await seed();
  const claims = await import("../src/world2-claims.mjs");
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const JUG = "sbx-cy/a-jug";
  const key = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-cy", slug: "a-jug", at: { x: 540, y: 10 }, extent: T, body: "A jug." }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  await carry(JUG, "sbx-cy");
  // The drop asks the walk twice: first for its own stake (POS-688 D4; unread there asks ✦1 and writes nothing, POS-625), then for
  // the amend it files. The first answers (her own parcel: free) and the store blips before the second, so the amend's ground is unread.
  let walks = 0;
  const blip = () => { throw Object.assign(new Error("Connection terminated unexpectedly (synthetic blip, postmark#5740)"), { code: "57P01" }); };
  claims.__setWalkPoolForTest({ query: (...a) => pool.query(...a), connect: async () => (++walks === 1 ? pool.connect() : blip()) });
  let out;
  try { out = await callHoldTool("world_hold", { thing: JUG }, key, { verb: "drop" }); }
  finally { claims.__setWalkPoolForTest(null); }
  assert.equal(walks, 2, "two walks asked: the drop's stake, answered, and the amend's, which failed");
  assert.equal(out.did, "drop", JSON.stringify(out));
  const claim = out.set_down.claim;
  assert.deepEqual([claim?.filed, claim?.draft, claim?.put_forward], [true, true, false], JSON.stringify(out.set_down));
  assert.equal(claim.ground_forecast?.standing, "unread", JSON.stringify(claim));
  assert.match(claim.ground_forecast.why, /could not be read/);
  assert.match(out.stands_note, /It is still your draft, and the draft moved here with it: this is where it publishes once you put it forward\. The ground here could not be read just now, so this door cannot yet say whether putting it forward here asks a stake: ask again shortly\.$/);
  assert.doesNotMatch(out.stands_note, /the next settlement prints it here|not your household's/, "no promise, and no ground called anyone's");
  assert.deepEqual((await claimsOf(JUG)).map((c) => [c.status, c.geometry.at]), [["draft", STANDS["sbx-cy"]]], "the one draft, moved to the set-down place");
  assert.deepEqual(await read("SELECT id FROM acts WHERE object = $1 AND class = 'mark'", [JUG]), [], "and no public act says it was left or amended");
});

test("E3 · CONTROLS: a published thing's drop files no claim (the printout's), and another household's pending claim is never re-filed by a stranger", { skip }, async () => {
  await seed();
  // dee holds cy's pending claim's thing and sets it down: not her house's claim, so nothing is re-filed
  await carry(CY_THING, "sbx-dee");
  const out = await callHoldTool("world_hold", { thing: CY_THING, accept: true }, { household: "sbx-dee", handles: new Set(["sbx-dee"]) }, { verb: "drop" });
  assert.equal(out.did, "drop", JSON.stringify(out));
  // until 2026-12-28 this was a set-down like any other; the thing is in the World only once a settlement prints it, so a stranger lets it go (POS-1805)
  assert.equal(out.not_in_the_world, true);
  assert.equal(out.set_down, undefined, "a stranger's letting-go moves no claim");
  assert.deepEqual((await claimsOf(CY_THING)).map((c) => [c.status, c.geometry.at]), [["pending", CY_FROM]], "cy's claim is untouched");
  // cy sets down her PUBLISHED stool: no claim is filed at the door, and the settlement's printout places it (POS-688), as before
  await carry(STOOL, "sbx-cy");
  const settled = await callHoldTool("world_hold", { thing: STOOL }, { household: "sbx-cy", handles: new Set(["sbx-cy"]) }, { verb: "drop" });
  assert.equal(settled.did, "drop", JSON.stringify(settled));
  assert.equal(settled.set_down.claim, undefined, "a published thing has no claim to move");
  assert.equal(settled.stands_note, "it stands where you stood when you set it down, and the act carries that place; the next settlement prints it here.");
  assert.deepEqual((await claimsOf(STOOL)).map((c) => c.status), ["locked"], "nothing filed at the door");
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const [win] = await read("SELECT receipts FROM windows WHERE id = $1", [WIN]);
  assert.ok((win.receipts.hold_printed ?? []).some((p) => p.slug === STOOL), `the printout places it: ${JSON.stringify(win.receipts)}`);
  assert.deepEqual((await standing(STOOL)).map((m) => m.geometry.at), [STANDS["sbx-cy"]]);
});

// ── WHERE THE DROP ASKS A STAMP, A DRAFT IS TOLD WHAT IT DOES (Wright, settled on POS-1807, 2026-12-25: "Where the drop asks for a
// stamp, accepting it puts the draft forward, and both the drop's terms and the sentence in CONTRACT.md say so before the author
// chooses." "The free way: set it down on your own ground, and it stays a draft with no stamp." "Where the ground couldn't be read
// just then: say so, and say to try again shortly.") ──
//
// THE FLIPS (each run, then restored): the hold door's `draftOf` not passed to the terms → E7 and E8 red (the terms read as a
// published thing's); the draft branch of `dropWords` taken out → E5b and E7 red; the wait for an unread ground taken out → E8 red; a
// re-sited draft never going forward, even with a stamp behind it (`resiting`'s floor at Infinity: review of #1601, flip G) → E9
// red, alone. With the old words, U4b, E5b, E6 and E7 are red; E9 guards an arm that was already there, so it is green on both.

test("E7 · A DRAFT SET DOWN ON THE COMMONS: the real door's terms say accepting puts it forward and give the free way; accepted, the stake puts it forward and it is re-filed where it was set down", { skip }, async () => {
  await seed();
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const FLAG = "sbx-dee/a-flag", FROM = { x: 2500, y: 10 };
  const key = { household: "sbx-dee", handles: new Set(["sbx-dee"]) };
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-dee", slug: "a-flag", at: FROM, extent: T, body: "A flag." }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  assert.deepEqual((await claimsOf(FLAG)).map((c) => c.status), ["draft"], "her draft, on the commons, with no stamp");
  await carry(FLAG, "sbx-dee");
  // THE TERMS, through the hold door: dee stands on the commons, 1 km from her parcel
  const terms = await callHoldTool("world_hold", { thing: FLAG }, key, { verb: "drop" });
  assert.deepEqual([terms.recorded, terms.stake], [false, 1], JSON.stringify(terms));
  assert.equal(terms.terms, "setting sbx-dee/a-flag down here stakes ✦1 from you onto it, and that puts your draft forward: it goes to the next settlement as a claim, no longer a draft. This is not sbx-dee's ground, and it has not welcomed sbx-dee/a-flag, so the thing would stand on the commons, where a mark stands only with a stamp behind it. The stamp stays yours, in escrow behind it. To keep it a draft, set it down on sbx-dee's ground instead, where it is free and stays your draft.",
    "LAW: \"accepting it puts the draft forward, and … the drop's terms … say so before the author chooses\"");
  assert.doesNotMatch(terms.terms, /leaves the world/, "no settlement prints a draft");
  assert.deepEqual((await claimsOf(FLAG)).map((c) => [c.status, c.geometry.at]), [["draft", FROM]], "nothing was recorded");
  // ACCEPTED: the stake door puts the draft forward (promoteDraftOnStake) before the set-down re-files it; this rig has no
  // stamp ledger, so the stamp itself bounces after the promotion, as E2's does
  const out = await callHoldTool("world_hold", { thing: FLAG, accept: true }, key, { verb: "drop" });
  assert.equal(out.did, "drop", JSON.stringify(out));
  assert.ok(out.stake_bounce, "the ✦1 did not land in this rig");
  assert.equal(out.set_down.claim?.draft, undefined, `put forward, so no longer a draft: ${JSON.stringify(out.set_down)}`);
  assert.equal(out.set_down.claim?.filed, true, JSON.stringify(out.set_down));
  assert.match(out.stands_note, /Your claim on it moves with it: it is re-filed here/);
  assert.deepEqual((await claimsOf(FLAG)).map((c) => [c.status, c.geometry.at]), [["retracted", FROM], ["pending", STANDS["sbx-dee"]]],
    "accepting the stamp put the draft forward, and the claim moved to where it was set down");
});

test("E5b · ON THE TOWN CENTRE: a resident's draft is asked the stamp and told it puts the draft forward; the town's own draft is asked nothing", { skip }, async () => {
  await seed();
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const KITE = "sbx-cy/a-kite";
  const key = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-cy", slug: "a-kite", at: { x: 530, y: 10 }, extent: T, body: "A kite." }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  // the drop's own terms, with its real verdict (the settlement's walk over this store): a resident's mark on the town's ground is the commons
  const asked = await dropStakeTerms({ thing: KITE, actor: "sbx-cy", stood: IN_CENTRE, owner: "sbx-cy" }, { draftOf: async () => true, extentOf: async () => T });
  assert.equal(asked?.terms?.stake, 1, JSON.stringify(asked));
  assert.match(asked.terms.terms, /^setting sbx-cy\/a-kite down here stakes ✦1 from you onto it, and that puts your draft forward: it goes to the next settlement as a claim, no longer a draft\. This is not sbx-cy's ground/);
  assert.match(asked.terms.terms, /To keep it a draft, set it down on sbx-cy's ground instead, where it is free and stays your draft\.$/);
  // CONTROL: the town's own draft on its Centre: `constitution`, no stake asked, so no terms at all
  const town = await dropStakeTerms({ thing: `${TOWN}/a-banner`, actor: TOWN, stood: IN_CENTRE, owner: TOWN }, { draftOf: async () => true, extentOf: async () => T });
  assert.equal(town, null, "the walk asks no stake of a town mark anywhere");
});

test("E8 · WHERE THE DROP'S OWN WALK CANNOT BE READ: the real door waits, on her own ground and on the commons, with accept and without; nothing is placed, no stamp is taken", { skip }, async () => {
  await seed();
  const claims = await import("../src/world2-claims.mjs");
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const PAIL = "sbx-cy/a-pail";
  const key = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-cy", slug: "a-pail", at: { x: 550, y: 10 }, extent: T, body: "A pail." }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  await carry(PAIL, "sbx-cy");
  const FLAG = "sbx-dee/a-flag", FROM = { x: 2500, y: 10 }, dee = { household: "sbx-dee", handles: new Set(["sbx-dee"]) };
  const flag = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-dee", slug: "a-flag", at: FROM, extent: T, body: "A flag." }, dee);
  assert.equal(flag.error, undefined, JSON.stringify(flag));
  await carry(FLAG, "sbx-dee");
  // cy stands on her own parcel (free when the walk answers) and dee on the commons, and the store blips on the drop's walk
  let walks = 0;
  const blip = () => { throw Object.assign(new Error("Connection terminated unexpectedly (synthetic blip, POS-1807)"), { code: "57P01" }); };
  claims.__setWalkPoolForTest({ query: (...a) => pool.query(...a), connect: async () => { walks += 1; return blip(); } });
  const acts = async () => (await pool.query("SELECT count(*)::int AS n FROM acts")).rows[0].n;
  const written = await acts();
  try {
    for (const [where, thing, who] of [["her own ground", PAIL, key], ["the commons", FLAG, dee]]) {
      for (const accept of [undefined, true]) {
        const asked = walks;
        await assert.rejects(callHoldTool("world_hold", { thing, ...(accept ? { accept } : {}) }, who, { verb: "drop" }), (e) => {
          assert.deepEqual([e.code, e.defect, e.hint], [503, "whose ground this is could not be read",
            `the town's record did not answer, so nothing was placed and no stamp was taken. ${thing} is still in your hands; try again shortly.`], where);
          return true;
        });
        assert.ok(walks > asked, "the drop asked the walk");
      }
    }
  } finally { claims.__setWalkPoolForTest(null); }
  assert.equal(await acts(), written, "no set-down and no stake was written");
  assert.deepEqual((await claimsOf(FLAG)).map((c) => [c.status, c.geometry.at]), [["draft", FROM]], "nor put forward");
  assert.deepEqual((await claimsOf(PAIL)).map((c) => [c.status, c.geometry.at]), [["draft", { x: 550, y: 10 }]], "nothing was recorded");
  // read again with the store back: her own parcel, free, and it stays her draft
  const free = await callHoldTool("world_hold", { thing: PAIL }, key, { verb: "drop" });
  assert.equal(free.did, "drop", JSON.stringify(free));
  assert.deepEqual((await claimsOf(PAIL)).map((c) => [c.status, c.geometry.at]), [["draft", STANDS["sbx-cy"]]], "free, moved, and still a draft");
});

test("E9 · A STAMP ALREADY BEHIND A DRAFT CARRIES IT FORWARD when it is set down (review of #1601, N2); with none behind it, it stays a draft", { skip }, async () => {
  await seed();
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const { pinTown } = await import("./helpers/pinned-town.mjs");
  const BOWL = "sbx-cy/a-bowl", BARE = "sbx-cy/a-plate", ON_COMMONS = { x: 600, y: 10 };
  const key = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
  for (const [slug, x] of [["a-bowl", 560], ["a-plate", 570]]) {
    const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-cy", slug, at: { x, y: 10 }, extent: T, body: `A ${slug.slice(2)}.` }, key);
    assert.equal(made.error, undefined, JSON.stringify(made));
  }
  // THE LEDGER'S ANSWER, ✦1 behind the bowl and nothing behind the plate: a stake engine stub in this rig's town, pinned as the
  // office pins its town (test/helpers/pinned-town.mjs § pinTown), read by the escrow reader the amend's verdict asks
  mkdirSync(join(NO_TOWN, "tools"), { recursive: true });
  writeFileSync(join(NO_TOWN, "tools", "world-stake.mjs"), [
    `const BEHIND = new Map([[${JSON.stringify(BOWL)}, 1]]);`,
    "export function worldStakeState() { return { positions: new Map([...BEHIND].map(([m, n]) => [m + '|sbx-cy', n])) }; }",
    "export function deriveWorldMarkWeights() { return { k: null, marks: [] }; }",
    "export function markEscrow(_clone, mark) { return BEHIND.get(mark) ?? 0; }",
    "export function retirementBlocked() { return null; }",
    "",
  ].join("\n"));
  const pins = pinTown(NO_TOWN);
  const before = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pins;
  let bowl, plate;
  try {
    const at = (thing) => refileSetDownClaim({ thing, stood: ON_COMMONS, key, actor: "sbx-cy", actId: 9100, writtenAt: new Date().toISOString() });
    bowl = await at(BOWL);
    plate = await at(BARE);
  } finally { if (before == null) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = before; }
  assert.deepEqual([bowl?.filed, bowl?.put_forward], [true, true], `Wright on POS-1807: "Only putting it forward, or a stamp already behind it, carries it on": ${JSON.stringify(bowl)}`);
  assert.deepEqual((await claimsOf(BOWL)).map((c) => [c.status, c.geometry.at]).at(-1), ["pending", ON_COMMONS], "put forward where it was set down");
  // CONTROL, the same set-down with nothing behind it: still a draft
  assert.deepEqual([plate?.filed, plate?.draft, plate?.put_forward], [true, true, false], JSON.stringify(plate));
  assert.deepEqual((await claimsOf(BARE)).map((c) => [c.status, c.geometry.at]), [["draft", ON_COMMONS]]);
});

// FLIP (run, then restored): `draftOf` reading through `ownLiveClaim` again (the house's every live claim, bodies and all) →
// E10 red on the unrelated rows, and the words unchanged.
test("E10 · THE TERMS READ ONE THING'S STATUS: a house's other live claims, large bodies and all, are not loaded to choose the words (review of #1601)", { skip }, async () => {
  await seed();
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const { useGuardReader } = await import("../src/world2-guards.mjs");
  const { officeRead } = await import("../src/world2-pen.mjs");
  const FLAG = "sbx-dee/a-flag", FROM = { x: 2500, y: 10 };
  const key = { household: "sbx-dee", handles: new Set(["sbx-dee"]) };
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-dee", slug: "a-flag", at: FROM, extent: T, body: "A flag." }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  // THREE UNRELATED LIVE CLAIMS of the same house, under the flag's own household spelling: two drafts and a pending claim,
  // each with a body of about 300 KB
  const [{ household }] = await read("SELECT household FROM claims WHERE slug = $1", [FLAG]);
  const BIG = "an unrelated body. ".repeat(16000);
  const OTHERS = ["sbx-dee/big-one", "sbx-dee/big-two", "sbx-dee/big-three"];
  await owner(async (c) => {
    for (const [i, slug] of OTHERS.entries()) {
      const at = { x: 2700 + 10 * i, y: 40 };
      await c.query(
        `INSERT INTO claims (id, window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
         VALUES ($1, $2, 'sited', 'sbx-dee', $3, $4, $5, $6, $7::box, 0, $8, $9)`,
        [`c0000000-0000-4000-8000-0000000001a${i}`, WIN, household, i === 2 ? "pending" : "draft", BIG,
          JSON.stringify({ slug, at, extent: T }), box(at, T), JSON.stringify({ by: "sbx-dee", kind: "sited" }), slug]);
    }
  });
  await carry(FLAG, "sbx-dee");
  // EVERY ROW THE GUARD READS HAND BACK while the terms are chosen, through the guards' own reader seam
  const loaded = [];
  const recording = (client) => new Proxy(client, { get: (t, p) => p === "query"
    ? async (...a) => { const r = await t.query(...a); loaded.push(...(r?.rows ?? [])); return r; }
    : typeof t[p] === "function" ? t[p].bind(t) : t[p] });
  const undo = useGuardReader((fn) => officeRead((client) => fn(recording(client))));
  let terms;
  try { terms = await callHoldTool("world_hold", { thing: FLAG }, key, { verb: "drop" }); } finally { undo(); }
  assert.deepEqual([terms.recorded, terms.stake], [false, 1], JSON.stringify(terms));
  assert.match(terms.terms, /^setting sbx-dee\/a-flag down here stakes ✦1 from you onto it, and that puts your draft forward/, "still told it is her draft");
  assert.ok(loaded.some((r) => r?.slug === FLAG && r?.status === "draft"), "the words were chosen from the flag's own claim");
  assert.deepEqual(loaded.filter((r) => OTHERS.includes(r?.slug)).map((r) => r.slug), [], "no other claim of the house was loaded");
  assert.equal(loaded.filter((r) => String(r?.body ?? "").includes("an unrelated body.")).length, 0, "and none of their bodies");
  assert.equal(loaded.filter((r) => r?.slug === FLAG && "body" in r).length, 0, "the flag's own claim is read for its status, not its body");
});

// A DRAFT AND A PENDING CLAIM, BOTH LIVE FOR ONE THING (review of #1601, Rivet at 10e07b17): the status read must hand the
// draft back first by its own rule, so the terms say "puts your draft forward" whichever row the store holds first.
//
// WHAT THE REAL DATABASE SHOWS HERE, AND WHAT IT DOESN'T. The pending claim is written before the draft, so it sits first in
// the table's physical order (asserted below by `ctid`, in this rig's store). Ties under an `ORDER BY slug` come back in the
// order the scan meets them: here the planner reads `claims_slug_idx` (an EXPLAIN in this rig, not kept in the test), whose
// equal keys are kept in heap order, and a scan of the table itself would meet them in the same order. So in this rig the old
// `ORDER BY slug` alone reads pending first and gives the published thing's words, and that is shown by the database, not
// assumed. What the database does not show is that every plan, on every store,
// breaks the tie that way: that is why the order is the read's own rule (`(status = 'draft') DESC`), and the read's rows are
// asserted below in the order the rule gives them.
// FLIP (run, then restored): `pgLiveClaimStatuses` back to `ORDER BY slug` alone → E11 red, the rows pending first and the
// published thing's words.
test("E11 · A DRAFT AND A PENDING CLAIM OF ONE AUTHOR ON ONE THING: the draft is read first, so the terms say it puts her draft forward (review of #1601)", { skip }, async () => {
  await seed();
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const { useGuardReader } = await import("../src/world2-guards.mjs");
  const { officeRead } = await import("../src/world2-pen.mjs");
  const KITE = "sbx-dee/a-kite", PUT_AT = { x: 2600, y: 10 }, DRAFT_AT = { x: 2610, y: 10 };
  const key = { household: "sbx-dee", handles: new Set(["sbx-dee"]) };
  // HER PENDING CLAIM FIRST, put forward on the commons with ✦1 behind it and its leave act, as seed() writes the others
  await owner(async (c) => {
    const { rows: [act] } = await c.query(
      `INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), $1, 'sbx-dee', 'leave', $2, 'mark', $3) RETURNING id`,
      [WIN, KITE, JSON.stringify({ slug: "a-kite", by: "sbx-dee", kind: "sited", at: PUT_AT, extent: T, body: "A kite.", stamps: 1, put_forward: true })]);
    await c.query(
      `INSERT INTO claims (id, window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
       VALUES ($1, $2, 'sited', 'sbx-dee', 'hh:sbx-dee', 'pending', 'A kite.', $3, $4::box, 1, $5, $6)`,
      ["c0000000-0000-4000-8000-0000000001b0", WIN, JSON.stringify({ slug: KITE, at: PUT_AT, extent: T }), box(PUT_AT, T),
        JSON.stringify({ by: "sbx-dee", kind: "sited", _act_id: String(act.id) }), KITE]);
  });
  // THEN HER DRAFT AMEND of the same thing, through the real door: a private draft replaces nothing (world2-claims.mjs
  // § retractReplaced's caller), so both claims stay live
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-dee", slug: "a-kite", at: DRAFT_AT, extent: T, body: "A kite, again.", amend: true }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  assert.deepEqual((await read("SELECT status FROM claims WHERE slug = $1 ORDER BY ctid", [KITE])).map((r) => r.status), ["pending", "draft"],
    "the store holds the pending claim first, so an order that left the tie to the scan would read it first");
  await carry(KITE, "sbx-dee");
  // THE ROWS THE STATUS READ HANDS BACK, in order, through the guards' own reader seam
  const loaded = [];
  const recording = (client) => new Proxy(client, { get: (t, p) => p === "query"
    ? async (...a) => { const r = await t.query(...a); loaded.push(...(r?.rows ?? [])); return r; }
    : typeof t[p] === "function" ? t[p].bind(t) : t[p] });
  const undo = useGuardReader((fn) => officeRead((client) => fn(recording(client))));
  let terms;
  try { terms = await callHoldTool("world_hold", { thing: KITE }, key, { verb: "drop" }); } finally { undo(); }
  assert.deepEqual([terms.recorded, terms.stake], [false, 1], JSON.stringify(terms));
  assert.match(terms.terms, /^setting sbx-dee\/a-kite down here stakes ✦1 from you onto it, and that puts your draft forward/,
    `told it is her draft, not the published thing's words: ${terms.terms}`);
  assert.deepEqual(loaded.filter((r) => r?.slug === KITE).map((r) => r.status), ["draft", "pending"], "the read puts the draft first, by its own rule");
});

test("E12 · A PRIVATE CHANGE BESIDE A POSTED CLAIM keeps its words when the thing is set down", { skip }, async () => {
  await seed();
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const KITE = "sbx-cy/a-kite", PUT_AT = { x: 2600, y: 10 }, DRAFT_AT = { x: 2610, y: 10 };
  const key = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
  // her posted claim first, written as seed() writes the others, so a read that leaves the tie to the scan meets it first
  await owner(async (c) => {
    const { rows: [act] } = await c.query(
      `INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), $1, 'sbx-cy', 'leave', $2, 'mark', $3) RETURNING id`,
      [WIN, KITE, JSON.stringify({ slug: "a-kite", by: "sbx-cy", kind: "sited", at: PUT_AT, extent: T, body: "A kite.", stamps: 1, put_forward: true })]);
    await c.query(
      `INSERT INTO claims (id, window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
       VALUES ($1, $2, 'sited', 'sbx-cy', 'hh:sbx-cy', 'pending', 'A kite.', $3, $4::box, 1, $5, $6)`,
      ["c0000000-0000-4000-8000-0000000001b0", WIN, JSON.stringify({ slug: KITE, at: PUT_AT, extent: T }), box(PUT_AT, T),
        JSON.stringify({ by: "sbx-cy", kind: "sited", _act_id: String(act.id) }), KITE]);
  });
  // then her private change, through the real door: new words, a new place, no stamp
  const made = await leaveMarkViaOffice(repo, { kind: "sited", by: "sbx-cy", slug: "a-kite", at: DRAFT_AT, extent: T, body: "A kite, again.", amend: true }, key);
  assert.equal(made.error, undefined, JSON.stringify(made));
  const words = async () => (await read("SELECT status, body FROM claims WHERE slug = $1 ORDER BY status", [KITE])).map((r) => [r.status, r.body]);
  assert.deepEqual(await words(), [["draft", "A kite, again."], ["pending", "A kite."]], "both stand before the set-down");
  await carry(KITE, "sbx-cy");
  const out = await callHoldTool("world_hold", { thing: KITE }, key, { verb: "drop" });
  assert.equal(out.did, "drop", JSON.stringify(out));
  assert.deepEqual(await words(), [["draft", "A kite, again."], ["pending", "A kite."]], "her private words are still hers, and the posted claim still stands");
});
