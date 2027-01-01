// one-ground-rule.test.mjs — LEAVE-MARK'S GROUND IS THE SETTLEMENT'S STANDING WALK (POS-625).
//
//   node --test test/one-ground-rule.test.mjs
//
// Darko, 2026-11-13: "Yes, go with rec … Double check the rec stands since it's old now." The rec (limen, postmark#3528; Wright's
// check the same day): "the door's ground check uses the settlement's own standing walk." And 2026-12-22: "I believe town marks are
// considered constitutional and require no stamps"; "Yes one rule for all please."
//
// The leave door answered "is this your ground?" by scanning the household's parcels (world.mjs § groundMinimumStake), while the
// candle disposes by the standing walk (world2/tools/standing.mjs § markStanding → groundVerdict, laid prospectively by
// prospective-standing.mjs, which its 5.5 escrow gate and the stake door's claimGroundClass both run). They disagreed two ways:
// (i) another household's sovereign ground inside your parcel — the scan said ✦0, the walk says commons; (ii) a mark the ground has
// welcomed — the walk says home, the scan charged ✦1. And the town's own marks, which the walk answers `constitution` (no stake, on any
// ground), the scan charged ✦1 everywhere but POS-952's Town Centre backing.
//
// THE RIG is pending-claim-moves-with-it.test.mjs's: a REAL Postgres (test/helpers/embedded-store.mjs) holding the roll, the windows and
// the standing rows the walk reads, and a synthetic canon the door's guards read. The door is the real one: `leaveMarkViaOffice` (the
// public leave door, preview and act) for residents, `journalLeaveMark` (the writer the town's reviewed roads call: the signpost tool,
// and the repair door through leaveMarkAct) for the town, `dropStakeVerdict` for the hold door's drop. Nothing stubs the walk.
//
//   G1  WELCOMED, FIRST LEAVE: ✦0 on a neighbour's parcel whose consent map welcomes the mark by id goes forward, preview and act,
//       and the filed claim is pending; authored opposition and an unwelcomed mark on the same parcel stay drafts
//   G2  WELCOMED, AMEND: a standing mark there, amended with nothing behind it, goes forward; the sentence says welcome, not ownership
//   G3  A FOREIGN SOVEREIGN GROUND INSIDE YOUR PARCEL is not bypassed by the parcel around it: a description of a neighbour's
//       sovereign shed inside your parcel is commons; controls: your own sited marks there are home (a sited mark inside its own
//       household's parcel is sovereign itself, so the walk and the old scan agree on it)
//   G4  OWN GROUND: a housemate's ✦0 on the household's parcel goes forward (the store's roll, one house of two handles)
//   G5  COMMONS: ✦0 on open ground stays a draft with the walk's words; unstaked, the publish note rides
//   G6  THE TOWN (R1): a town mark needs no stake on the Centre-like ground and on any other town ground, leave and amend; a
//       resident's mark on the town's ground is the commons it always was
//   G7  UNREAD IS NOT COMMONS: with no walk (the candle dark; a store blip) the act takes the safe read and says "could not be read",
//       and markStandsOnOwnGround is null, never false
//   G8  markStandsOnOwnGround follows the walk: own and welcomed true (no stake needed, not ownership), commons false
//   G9  THE DROP is judged as the thing itself: set down on a ground that welcomes it by id it is free; on the commons it asks ✦1
//   G13 THE DROP OF A THING THAT CHANGED HANDS SINCE THE LAST SETTLEMENT is judged for its owner of today, not the one the settlement
//       printed: free on today's owner's parcel, ✦1 on the earlier owner's (POS-1297)
//   G10 ONE WALK: the forecast before filing equals the stake door's claimGroundClass on the claim the act filed
//   G11 THE GROUND NOTE (POS-493) on the walk's commons: 1 m past your parcel's edge it names the parcel and the point inside, and
//       there the walk answers home
//   G12 the note's two new answers, pure: inside your parcel and still commons is said so; an unread walk claims no ground
//
// THE FLIPS (run in a scratch checkout, never here): the parcel scan restored reds G1, G2 and G3; the town's old exception restored (a
// town mark judged commons off the Centre) reds G6; unread read as commons reds G7; the owner left unnamed in dropStakeVerdict reds G13.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";

const WORLD = worldClone();
const store = await startStore({ db: "one_ground_rule" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const WIN = 400;
const repo = mkdtempSync(join(tmpdir(), "pos625-world-"));
const NO_TOWN = mkdtempSync(join(tmpdir(), "pos625-no-town-"));
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "WORLD2_CANDLE", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));

// THE HOUSES: oak holds two handles (ash and birch, housemates), elm one (cedar), fir one (dogwood). The town is no house on the roll (materialize.mjs §
// TOWN_HOUSEHOLD_BY_NAME).
const ASH = "sbx-ash", BIRCH = "sbx-birch", CEDAR = "sbx-cedar", DOGWOOD = "sbx-dogwood", TOWN = "the-town";
const OAK = { household: "oak", handles: new Set([ASH]) }, OAK_B = { household: "oak", handles: new Set([BIRCH]) };
// THE GROUND (invented, all inside the synthetic frame):
//   ash's parcel, standing, 25×25 at A; inside it, cedar's shed (standing, sited, 4×4) and cedar's parcel claim, PENDING in the open
//   window, 12×12 around the shed. Standing parcels never overlap (001's parcels_do_not_overlap), so a foreign sovereign ground can lie
//   inside a standing parcel only as a claim on the open window's docket; the walk lays those claims exactly as the stake door does
//   (prospective-standing.mjs), and the shed is sovereign on cedar's ground there.
//   cedar's parcel, standing, 25×25 at C, whose authored consent map welcomes two of ash's marks by id and opposes one.
//   dogwood's parcel, standing, 25×25 at D. A cup ash made and gave to cedar, on open ground: the last settlement printed cedar as its owner.
//   a town ground (constitution, not the Centre's id) at T; open ground at O.
const A = { x: 1000, y: 1000 }, C = { x: 2000, y: 1000 }, T = { x: 3000, y: 1000 }, O = { x: 4000, y: -3000 }, D = { x: -2000, y: 1000 };
const P = { w: 25, h: 25 }, ONE = { w: 1, h: 1 };
const ids = { ashParcel: "c0000000-0000-4000-8000-000000000001", cedarParcel: "c0000000-0000-4000-8000-000000000002",
  shed: "c0000000-0000-4000-8000-000000000003", lamp: "c0000000-0000-4000-8000-000000000004", square: "c0000000-0000-4000-8000-000000000005",
  sign: "c0000000-0000-4000-8000-000000000006", pendingParcel: "c0000000-0000-4000-8000-000000000011",
  dogwoodParcel: "c0000000-0000-4000-8000-000000000007", cup: "c0000000-0000-4000-8000-000000000008" };
const ASH_PARCEL = `${ASH}/the-oak-plot`, CEDAR_PARCEL = `${CEDAR}/the-elm-plot`, SHED = `${CEDAR}/the-shed`, LAMP = `${ASH}/a-welcomed-lamp`;
const DOGWOOD_PARCEL = `${DOGWOOD}/the-fir-plot`, CUP = `${ASH}/a-given-cup`;
const SQUARE = `${TOWN}/a-test-square`, SIGN = `${TOWN}/a-test-sign`;
const CONSENT = { [`${ASH}/a-welcomed-lantern`]: "welcomed", [LAMP]: "welcomed", [`${ASH}/an-opposed-ribbon`]: "opposed", [`${ASH}/a-welcomed-crate`]: "welcomed" };
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;
const STANDING = [
  // [id, slug, kind, owner, household, at, extent, data]
  [ids.ashParcel, ASH_PARCEL, "parcel", ASH, "hh:oak", A, P, { tier: "home" }],
  [ids.cedarParcel, CEDAR_PARCEL, "parcel", CEDAR, "hh:elm", C, P, { tier: "home", consent: CONSENT }],
  [ids.shed, SHED, "sited", CEDAR, "hh:elm", A, { w: 4, h: 4 }, { tier: "market" }],
  [ids.lamp, LAMP, "sited", ASH, "hh:oak", { x: C.x + 5, y: C.y }, ONE, { tier: "home" }],
  [ids.dogwoodParcel, DOGWOOD_PARCEL, "parcel", DOGWOOD, "hh:fir", D, P, { tier: "home" }],
  [ids.cup, CUP, "sited", ASH, "hh:oak", { x: -2000, y: -2000 }, ONE, { tier: "market", owned_by: CEDAR }],
  [ids.square, SQUARE, "sited", TOWN, "solo:the-town", T, { w: 100, h: 100 }, { tier: "constitution" }],
  [ids.sign, SIGN, "sited", TOWN, "solo:the-town", { x: T.x + 10, y: T.y }, { w: 3, h: 2 }, { tier: "constitution" }],
];

let pool;
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")))
    copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  const root = { id: "the-town/let-there-be-light", by: TOWN, slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  // canon holds what stands: the guards and the nesting read it, the walk reads the store
  const canon = STANDING.map(([, slug, kind, owner, , at, extent, data]) => ({ id: slug, by: owner, slug: slug.split("/")[1], kind, at, extent,
    ...(data.consent ? { consent: data.consent } : {}), ...(owner === TOWN ? { tier: "constitution" } : {}) }));
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  for (const m of canon) put(`WORLD/marks/${m.id}/mark.md`, markRecord(m, `${m.id}.`));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, ...canon] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-C", repo, "add", "-A", "WORLD", "tools"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  // prod's flags: the single log, the mark lane on the pen, the candle lit (the docket pen files a claim only then: claimEligible)
  Object.assign(process.env, { WORLD_CLONE: repo, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"),
    WORLD2_CANDLE: "1", W2_PEN: "mark", W2_GUARDS: "1", TOWN_CLONE: NO_TOWN });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  (await import("../src/world2-claims.mjs")).__setPoolForTest(pool);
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

const owner = async (fn) => { const c = await store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } };
const read = (sql, args = []) => owner(async (c) => (await c.query(sql, args)).rows);

before(async () => {
  if (skip) return;
  await owner(async (c) => {
    await c.query("TRUNCATE acts, escrow_projection, claims, marks, windows, projection_heads, households, household_pins CASCADE");
    const opened = Date.now() - 6 * 3600e3;
    for (const id of [WIN - 1, WIN]) {
      const open = id === WIN;
      await c.query(`INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4)`,
        [id, new Date(opened - (open ? 0 : 12 * 3600e3)).toISOString(), open ? "open" : "closed", open ? null : new Date(opened).toISOString()]);
    }
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by)
                   VALUES ('oak', 0, 'Oak', ARRAY[$1, $2], '2026-08-01', $1), ('elm', 1, 'Elm', ARRAY[$3], '2026-08-01', $3),
                          ('fir', 2, 'Fir', ARRAY[$4], '2026-08-01', $4)`, [ASH, BIRCH, CEDAR, DOGWOOD]);
    await c.query(`INSERT INTO household_pins (handle, login, gh_id, pinned)
                   VALUES ($1, $1, 501, '2026-08-01'), ($2, $2, 502, '2026-08-01'), ($3, $3, 503, '2026-08-01'), ($4, $4, 504, '2026-08-01')`, [ASH, BIRCH, CEDAR, DOGWOOD]);
    for (const [id, slug, kind, who, house, at, ext, data] of STANDING) {
      const geometry = JSON.stringify({ slug, at, extent: ext });
      await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
                     VALUES ($1, $2, $3, $4, $5, 'locked', now(), $6, $7, $8::box, 0, $9, $10)`,
        [id, WIN - 1, kind, who, house, `${slug}.`, geometry, box(at, ext), JSON.stringify(data), slug]);
      await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::box, 'standing', $9, $10)`,
        [id, slug, kind, who, house, `${slug}.`, geometry, box(at, ext), WIN - 1, JSON.stringify(data)]);
    }
    // cedar's parcel claim, PENDING in the open window, 12×12 around the shed inside ash's parcel
    const pendingParcel = `${CEDAR}/the-elm-annex`;
    await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
                   VALUES ($1, $2, 'parcel', $3, 'hh:elm', 'pending', 'an annex.', $4, $5::box, 0, $6, $7)`,
      [ids.pendingParcel, WIN, CEDAR, JSON.stringify({ slug: pendingParcel, at: A, extent: { w: 12, h: 12 } }), box(A, { w: 12, h: 12 }),
        JSON.stringify({ by: CEDAR, kind: "parcel" }), pendingParcel]);
  });
});

const leave = async (payload, key) => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  try { return { ok: true, ...(await leaveMarkViaOffice(repo, payload, key)) }; }
  catch (e) { return { ok: false, code: e?.code, defect: e?.defect ?? e?.message, hint: e?.hint }; }
};
const sited = (by, slug, at, extra = {}) => ({ slug, kind: "sited", by, at, extent: ONE, body: `${slug}.`, ...extra });
const claimOf = async (slug) => (await read("SELECT status, stake FROM claims WHERE slug = $1 AND status IN ('draft', 'pending') ORDER BY submitted_at DESC LIMIT 1", [slug]))[0] ?? null;
const town = async (clean) => (await import("../src/world.mjs")).journalLeaveMark({ household: TOWN, date: new Date().toISOString(), ...clean });
// what each act was told, by the claim it filed (G10 asks the stake door's judge of the same claims; the tests run in file order)
const told = new Map();

test("G1 · WELCOMED, FIRST LEAVE: ✦0 on ground whose consent map welcomes the mark goes forward, preview and act; opposed and unwelcomed stay drafts", { skip }, async () => {
  const at = { x: C.x - 5, y: C.y };
  const call = sited(ASH, "a-welcomed-lantern", at, { stamps: 0 });
  const preview = await leave({ ...call, preview: true }, OAK);
  assert.equal(preview.ok, true, JSON.stringify(preview));
  assert.deepEqual(preview.ground_forecast, { standing: "home", stake_needed: 0 }, "the walk reads the welcoming ground as home");
  assert.equal(preview.put_forward, true, "✦0 puts it forward (the parcel scan charged ✦1 here)");
  assert.equal(await claimOf(`${ASH}/a-welcomed-lantern`), null, "the preview filed nothing");
  const act = await leave(call, OAK);
  assert.equal(act.ok, true, JSON.stringify(act));
  told.set([ASH, `${ASH}/a-welcomed-lantern`], act.ground_forecast);
  assert.equal(act.put_forward, true);
  assert.equal(act.refused_the_stake, undefined);
  assert.equal(act.on_your_ground, undefined, "a welcome is not ownership: the answer names no ground of yours");
  assert.equal((await claimOf(`${ASH}/a-welcomed-lantern`))?.status, "pending", "on the docket");
  // CONTROLS on the same parcel: the holder's authored opposition, and a mark the map does not name
  for (const slug of ["an-opposed-ribbon", "a-plain-bell"]) {
    const out = await leave(sited(ASH, slug, { x: C.x - 5, y: C.y + 5 }, { stamps: 0, preview: true }), OAK);
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.deepEqual(out.ground_forecast, { standing: "market", stake_needed: 1 }, `${slug}: the commons`);
    assert.equal(out.put_forward, false, `${slug}: ✦0 leaves it a draft`);
  }
  // and written: the author's draft, with the stake refusal in the walk's words
  const opposed = await leave(sited(ASH, "an-opposed-ribbon", { x: C.x - 5, y: C.y + 5 }, { stamps: 0 }), OAK);
  assert.equal(opposed.put_forward, false);
  assert.equal(opposed.refused_the_stake, true);
  assert.match(opposed.to_publish, /not your household's and has not welcomed it/);
  assert.equal((await claimOf(`${ASH}/an-opposed-ribbon`))?.status, "draft");
});

test("G2 · WELCOMED, AMEND: a standing mark on welcoming ground, amended with nothing behind it, goes forward, and the sentence says welcome, not ownership", { skip }, async () => {
  const { journalLeaveMark, amendmentPublishNote } = await import("../src/world.mjs");
  const r = await journalLeaveMark({ slug: "a-welcomed-lamp", kind: "sited", by: ASH, household: "oak", at: { x: C.x + 5, y: C.y }, extent: ONE,
    body: "the lamp, relit", date: new Date().toISOString(), amend: true, preview: true });
  assert.equal(r.would, "amend", JSON.stringify(r).slice(0, 300));
  assert.equal(r.put_forward, true, "nothing behind it and none needed (the parcel scan: ✦1 needed, a draft)");
  assert.equal(r._verdict.carried_by, "standing-escrow");
  assert.equal(r._verdict.ground_tier, "home");
  assert.equal(r._ground_min, 0);
  const note = amendmentPublishNote(r._verdict);
  assert.match(note, /reads its ground as home \(your household's own ground, or a ground that welcomes this mark\)/);
  assert.match(note, /goes forward to the next settlement, which judges it\.$/, "a forecast, not the clearing's result");
});

test("G3 · A FOREIGN SOVEREIGN GROUND INSIDE YOUR PARCEL is not bypassed by the parcel around it; your own sited marks there are home", { skip }, async () => {
  // a description of cedar's shed: the walk climbs to the shed, sovereign on cedar's (pending) parcel, and stops there
  const desc = await leave({ slug: "the-shed-colour", kind: "predicated", by: ASH, parent_id: SHED, slot: "colour", value: "green", body: "the shed is green", stamps: 0, preview: true }, OAK);
  assert.equal(desc.ok, true, JSON.stringify(desc));
  assert.deepEqual(desc.ground_forecast, { standing: "market", stake_needed: 1 }, "cedar's ground, not ash's parcel around it");
  assert.equal(desc.put_forward, false, "✦0 is a draft (the parcel scan read the shed's footprint inside ash's parcel and said ✦0)");
  // CONTROLS: ash's own sited marks in the same parcel. Inside its own household's parcel a sited mark is sovereign itself, so the
  // walk answers home at its first hop, beside the shed or on it, exactly as the scan did.
  for (const [slug, at] of [["a-corner-bench", { x: A.x + 10, y: A.y + 10 }], ["a-bench-by-the-shed", { x: A.x, y: A.y }]]) {
    const own = await leave(sited(ASH, slug, at, { stamps: 0, preview: true }), OAK);
    assert.deepEqual(own.ground_forecast, { standing: "home", stake_needed: 0 }, slug);
    assert.equal(own.put_forward, true, slug);
  }
});

test("G4 · OWN GROUND, BY THE STORE'S ROLL: a housemate's ✦0 on the household's parcel goes forward", { skip }, async () => {
  const out = await leave(sited(BIRCH, "a-housemates-chair", { x: A.x - 10, y: A.y - 10 }, { stamps: 0 }), OAK_B);
  assert.equal(out.ok, true, JSON.stringify(out));
  told.set([BIRCH, `${BIRCH}/a-housemates-chair`], out.ground_forecast);
  assert.deepEqual(out.ground_forecast, { standing: "home", stake_needed: 0 });
  assert.equal(out.put_forward, true);
  assert.equal((await claimOf(`${BIRCH}/a-housemates-chair`))?.status, "pending");
});

test("G5 · COMMONS: ✦0 on open ground stays a draft in the walk's words; unstaked, the publish note rides", { skip }, async () => {
  const zero = await leave(sited(ASH, "a-bench-on-open-ground", O, { stamps: 0 }), OAK);
  assert.equal(zero.ok, true, JSON.stringify(zero));
  told.set([ASH, `${ASH}/a-bench-on-open-ground`], zero.ground_forecast);
  assert.deepEqual(zero.ground_forecast, { standing: "market", stake_needed: 1 });
  assert.equal(zero.put_forward, false);
  assert.equal(zero.refused_the_stake, true);
  assert.equal((await claimOf(`${ASH}/a-bench-on-open-ground`))?.status, "draft", "the author's draft, never refused");
  const quiet = await leave(sited(ASH, "a-stone-on-open-ground", { x: O.x + 5, y: O.y }), OAK);
  assert.match(quiet.publishing?.heads_up ?? "", /PUBLISHES ONLY WITH ESCROW/);
  assert.equal(quiet.publishing?.to_publish?.args?.stamps, 1);
});

test("G6 · THE TOWN (R1): a town mark needs no stake on any town ground, leave and amend; a resident on the town's ground is the commons", { skip }, async () => {
  const { amendmentPublishNote } = await import("../src/world.mjs");
  // a NEW town mark, ✦0: on the town's constitutional ground, and on open ground with no town ground under it at all
  for (const [slug, at] of [["a-new-sign-on-the-square", { x: T.x - 20, y: T.y }], ["a-new-sign-in-the-open", { x: O.x, y: O.y + 40 }]]) {
    const r = await town({ slug, kind: "sited", by: TOWN, at, extent: { w: 2, h: 2 }, body: "A new town sign.", stamps: 0, preview: true });
    assert.equal(r.preview, true, JSON.stringify(r).slice(0, 300));
    assert.deepEqual(r.ground_forecast, { standing: "constitution", stake_needed: 0 }, slug);
    assert.equal(r.put_forward, true, `${slug}: the town's own mark needs no stamps`);
  }
  // AN AMEND of a standing town mark that is not on the Town Centre, nothing behind it: forward (POS-952 judged it "as before", a draft)
  const amend = await town({ slug: "a-test-sign", kind: "sited", by: TOWN, at: { x: T.x + 10, y: T.y }, extent: { w: 3, h: 2 }, body: "the sign, repainted", amend: true, preview: true });
  assert.equal(amend.would, "amend");
  assert.equal(amend.put_forward, true);
  assert.equal(amend._verdict.carried_by, "standing-escrow");
  assert.equal(amend._verdict.backed_by, undefined, "no ground's backing: the Centre's is no special case");
  assert.match(amendmentPublishNote(amend._verdict), /^it is the town's own mark, which the settlement's standing walk asks no stake of on any ground/);
  // CONTROL: a resident's mark on the town's ground gets the resident's answer, never a town pass
  const resident = await leave(sited(ASH, "a-bench-on-the-square", { x: T.x - 30, y: T.y }, { stamps: 0, preview: true }), OAK);
  assert.deepEqual(resident.ground_forecast, { standing: "market", stake_needed: 1 });
  assert.equal(resident.put_forward, false);
});

test("G7 · UNREAD IS NOT COMMONS: with no walk the act takes the safe read, says it could not read the ground, and markStandsOnOwnGround is null", { skip }, async () => {
  const { markStandsOnOwnGround } = await import("../src/world.mjs");
  const claims = await import("../src/world2-claims.mjs");
  const onOwn = { by: ASH, kind: "sited", slug: "a-lamp-at-home", at: { x: A.x + 10, y: A.y - 10 }, extent: ONE };
  // THE CANDLE DARK: no store to walk
  delete process.env.WORLD2_CANDLE;
  try {
    const out = await leave(sited(ASH, "a-lamp-at-home", onOwn.at, { stamps: 0, preview: true }), OAK);
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.equal(out.ground_forecast.standing, "unread");
    assert.match(out.ground_forecast.why, /candle is dark/);
    assert.equal(out.put_forward, false, "the safe read: never published on a guess");
    const wrote = await leave(sited(ASH, "a-lamp-at-home", onOwn.at, { stamps: 0 }), OAK);
    assert.equal(wrote.ok, true, JSON.stringify(wrote));
    assert.equal(wrote.put_forward, false);
    assert.match(wrote.to_publish, /could not be read just now/);
    assert.doesNotMatch(wrote.to_publish, /not your household's/, "an unread ground is never called someone else's");
    const quiet = await leave(sited(ASH, "a-lamp-in-the-dark", onOwn.at, { preview: true }), OAK);
    assert.match(quiet.publishing?.heads_up ?? "", /could not be read just now/);
    assert.equal(await markStandsOnOwnGround(onOwn), null);
  } finally { process.env.WORLD2_CANDLE = "1"; }
  // A STORE BLIP: the walk's read throws
  const blip = () => { throw Object.assign(new Error("Connection terminated unexpectedly (synthetic blip, POS-625)"), { code: "57P01" }); };
  claims.__setPoolForTest({ query: async () => blip(), connect: async () => blip() });
  try {
    assert.equal(await markStandsOnOwnGround(onOwn), null, "could not tell");
    const { __groundMinimumStakeForTest } = await import("../src/world.mjs");
    const { canonForGuards } = await import("../src/world.mjs");
    const g = await __groundMinimumStakeForTest(onOwn, canonForGuards());
    assert.equal(g.min, 1);
    assert.match(g.unread, /could not be read/);
  } finally { claims.__setPoolForTest(pool); }
  assert.equal(await markStandsOnOwnGround(onOwn), true, "and the walk's answer is back");
});

test("G8 · markStandsOnOwnGround follows the walk: own and welcomed need no stake (true, not ownership), the commons false", { skip }, async () => {
  const { markStandsOnOwnGround } = await import("../src/world.mjs");
  assert.equal(await markStandsOnOwnGround({ by: ASH, kind: "sited", slug: "q-own", at: { x: A.x + 10, y: A.y + 5 }, extent: ONE }), true);
  assert.equal(await markStandsOnOwnGround({ by: ASH, kind: "sited", slug: "a-welcomed-lantern", at: { x: C.x - 5, y: C.y }, extent: ONE }), true);
  assert.equal(await markStandsOnOwnGround({ by: ASH, kind: "sited", slug: "q-open", at: O, extent: ONE }), false);
});

test("G9 · THE DROP is judged as the thing itself: on a ground that welcomes it by id it is free; on the commons it asks ✦1", { skip }, async () => {
  const { dropStakeVerdict } = await import("../src/world.mjs");
  const welcomed = await dropStakeVerdict({ thing: `${ASH}/a-welcomed-crate`, by: ASH, at: { x: C.x + 8, y: C.y - 8 } });
  assert.equal(welcomed.need, 0, JSON.stringify(welcomed));
  const open = await dropStakeVerdict({ thing: `${ASH}/a-welcomed-crate`, by: ASH, at: { x: O.x - 20, y: O.y } });
  assert.equal(open.need, 1, JSON.stringify(open));
  const home = await dropStakeVerdict({ thing: `${ASH}/a-welcomed-crate`, by: ASH, at: { x: A.x + 8, y: A.y + 8 } });
  assert.equal(home.need, 0, "the owner's own ground");
});

// LAW (POS-1297; World marks-fold.mjs): "its ground is judged by whoever has the say". The settlement prints a thing's owner of the day
// before it walks the ground (hold-through.mjs § WHOSE IT IS, then step 7), so the door answers for the owner of the day too.
test("G13 · THE DROP OF A THING THAT CHANGED HANDS SINCE THE LAST SETTLEMENT: free on the parcel of its owner of today, ✦1 on the earlier owner's", { skip }, async () => {
  const { dropStakeVerdict } = await import("../src/world.mjs");
  const [row] = await read("SELECT owner, data->>'owned_by' AS owned_by FROM marks WHERE slug = $1 AND status = 'standing'", [CUP]);
  assert.deepEqual(row, { owner: ASH, owned_by: CEDAR }, "control: ash made it, and the last settlement printed cedar as its owner");
  const need = async (by, at) => { const v = await dropStakeVerdict({ thing: CUP, by, at }); assert.equal(v.unread, undefined, JSON.stringify(v)); return v.need; };
  const on = { ash: { x: A.x + 8, y: A.y + 8 }, cedar: { x: C.x + 8, y: C.y + 4 }, dogwood: { x: D.x + 8, y: D.y + 8 } };
  assert.equal(await need(DOGWOOD, on.dogwood), 0, "cedar gave it on to dogwood: dogwood's own parcel is free");
  assert.equal(await need(DOGWOOD, on.cedar), 1, "and cedar's parcel is the commons for it, whatever the last settlement printed");
  assert.equal(await need(ASH, on.ash), 0, "or cedar gave it back to ash, who made it: ash's own parcel is free");
  assert.equal(await need(ASH, on.cedar), 1, "and cedar's is not");
  // control: nothing changed hands, so the printed owner is the owner of today
  assert.equal(await need(CEDAR, on.cedar), 0, "control: still cedar's: cedar's parcel is free");
  assert.equal(await need(CEDAR, on.dogwood), 1, "control: and dogwood's is not");
});

test("G11 · THE GROUND NOTE (POS-493) rides the walk's commons: 1 m past your parcel's edge it names the parcel and the point inside, preview and act", { skip }, async () => {
  for (const preview of [true, false]) {
    const slug = preview ? "a-bench-past-the-edge-preview" : "a-bench-past-the-edge";
    const out = await leave(sited(ASH, slug, { x: A.x, y: A.y + 13 }, preview ? { preview: true } : {}), OAK);
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.deepEqual(out.ground_forecast, { standing: "market", stake_needed: 1 }, "past the edge: the commons");
    assert.deepEqual(out.your_ground, [{ parcel: ASH_PARCEL, x: "987.5..1012.5", y: "987.5..1012.5" }]);
    assert.match(out.off_your_ground?.note ?? "", /reaches 1 m outside your parcel sbx-ash\/the-oak-plot/);
    assert.deepEqual(out.off_your_ground.corrected_at, { x: A.x, y: A.y + 12 });
    // and at the corrected point the walk answers home: the note's offer is the walk's own answer there
    const there = await leave(sited(ASH, `${slug}-moved`, out.off_your_ground.corrected_at, { preview: true }), OAK);
    assert.deepEqual(there.ground_forecast, { standing: "home", stake_needed: 0 });
    assert.equal(there.off_your_ground, undefined);
  }
});

test("G12 · THE NOTE'S TWO NEW ANSWERS (pure): a footprint inside your parcel the walk calls commons is said so, and an unread walk claims no ground", async () => {
  const { groundNoteOf } = await import("../src/world.mjs");
  const parcel = { id: "x/the-plot", kind: "parcel", at: { x: 0, y: 0 }, extent: { w: 25, h: 25 } };
  const inside = groundNoteOf({ kind: "sited", at: { x: 1, y: 1 }, extent: ONE, own: [parcel], onOwnGround: false, nearM: 25 });
  assert.match(inside.off_your_ground.note, /lies inside your parcel x\/the-plot .* finds it on ground nearer than your parcel that is not your household's/);
  assert.equal(inside.off_your_ground.corrected_at, undefined, "no nearer point inside to offer");
  const unread = groundNoteOf({ kind: "sited", at: { x: 0, y: 13 }, extent: ONE, own: [parcel], onOwnGround: null, nearM: 25 });
  assert.deepEqual(unread, { your_ground: [{ parcel: "x/the-plot", x: "-12.5..12.5", y: "-12.5..12.5" }] }, "the ranges, and no claim about the ground");
});

test("G10 · ONE WALK: the forecast before filing is the stake door's claimGroundClass on the claim the act filed", { skip }, async () => {
  const { claimGroundClass } = await import("../src/world2-claims.mjs");
  assert.equal(told.size, 3, "G1, G4 and G5 each filed a claim");
  for (const [[by, slug], forecast] of told) {
    const filed = await claimGroundClass({ actor: by, householdName: by, slug });
    assert.equal(filed.known, true, `${slug}: ${JSON.stringify(filed)}`);
    assert.equal(forecast.standing, filed.tier, `${slug}: the door's forecast before filing is the stake door's walk of the filed claim`);
    assert.equal(forecast.stake_needed, filed.ground === "commons" ? 1 : 0);
  }
});
