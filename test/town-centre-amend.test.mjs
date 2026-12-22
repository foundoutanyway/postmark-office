// town-centre-amend.test.mjs — the town's own marks, on the Town Centre and on any ground, need no stake (POS-952, then POS-625).
//
// POS-952 (Wright, 2026-11-09): "an amend to a mark on the town's own constitutional ground (the Town Centre) is judged by that
// ground's standing and backing … so POS-606's signpost amend previews publishes: true." Its cut, "Town Centre only … Keep the
// existing judgment everywhere else", was Wright's caution, not a ruling (Wright's correction on POS-625, 2026-12-22 05:53Z), and the
// general reading it left to Darko is now ruled: "I believe town marks are considered constitutional and require no stamps"; "Yes one
// rule for all please" (Darko, 2026-12-22, POS-625). The leave door asks the settlement's own standing walk (world.mjs §
// groundMinimumStake → world2-claims.mjs § candidateGroundClass), which answers `constitution` for every mark by the town's own hand
// (standing.mjs § markStanding, POS-702) on any ground, so the Centre's backing is no special case any more: the town's amend goes
// forward because the walk asks no stake of it, here and everywhere.
//
// THE ORACLE IS THE REAL ONE: POS-606's own tool plan (tools/town-signpost-amend.mjs § amendPlan) handed to the office's own amend,
// `journalLeaveMark`, as a preview, against this tree's pinned world clone (the Town Centre is `sited`, tier constitution, by
// the-town: not a parcel) and the town clone's ledger, with the candle lit so the door can ask the walk (the docket pen files claims
// only then: world2-claims.mjs § claimEligible).
//
//   T1  THE SIGNPOST AMEND still previews put_forward: true, now because the walk asks no stake of a town mark (the Centre's
//       backing is not read), reported truthfully (the mark's own escrow stays 0), and the tool's apply gate passes; nothing is written
//   T2  no bypass, on the same real canon: a resident's mark on the town's constitutional ground never gets the town's answer, and a
//       NEW town mark left with no stamps field is still not put forward (a leave is put forward by its stake, and ✦0 is one)
//   T3  the verdict's controls: no ground's backing carries an amend any more; the mark's own escrow and a stake decide as before
//   T4  the ground verdict on synthetic grounds: a town mark is constitution, minimum 0, on the Centre and under any other id or
//       tier alike, and names no backing; a resident's mark there is never the town's answer
//   T5  TOWN MARKS ANYWHERE (R1): a town mark on another constitutional town ground (the Think Tank) needs no stake either, and a
//       real one amended end to end goes forward with nothing behind it
//
//   node --import ./test/helpers/sparse-guard.mjs --test --test-concurrency=1 test/town-centre-amend.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { amendPlan, applyGate, MARK, OLD_BODY, NEW_BODY } from "../tools/town-signpost-amend.mjs";

const CLONE = join(process.cwd(), "world-clone");
const TOWN = join(process.cwd(), "town-clone");
const CENTRE = "the-town/the-town-centre";
const SKIP = (!existsSync(CLONE) || !existsSync(TOWN)) && "no pinned world and town clones in this tree";
const store = await startStore({ db: "town_centre_amend" });
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD2_CANDLE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  await store.stop();
});
Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD2_CANDLE: "1" });

const actsCount = async () => {
  const { default: pg } = await import("pg");
  const c = new pg.Client({ connectionString: store.url("office_api") });
  await c.connect();
  try { return Number((await c.query("SELECT count(*)::int AS n FROM acts")).rows[0].n); }
  finally { await c.end(); }
};
const TOWN_NEEDS_NOTHING = { standing: "constitution", stake_needed: 0 };

test("T1 · THE SIGNPOST AMEND previews put_forward: true because the walk asks no stake of a town mark, not by the Centre's backing", { skip: SKIP }, async () => {
  const { canonForGuards, journalLeaveMark, amendmentPublishNote } = await import("../src/world.mjs");
  const { guardedLiveMarks } = await import("../src/world2-guards.mjs");
  const { worldStakeRead } = await import("../src/world-stake.mjs");
  const centre = canonForGuards().byId.get(CENTRE);
  assert.deepEqual([centre?.kind, centre?.tier, centre?.by], ["sited", "constitution", "the-town"], "the Centre as served: sited, constitution, the town's; not a parcel");
  assert.equal(Number((await worldStakeRead({ mark: MARK })).escrow) || 0, 0, "the signpost itself has no escrow behind it");

  // POS-1031: World #312 put the approved signpost text into canon, so on a World where it has landed the tool's plan is, truthfully, "already amended" and writes nothing; on a World
  // before it, the plan is clean. The test asserts whichever is TRUE of the canon it reads, and then runs the verdict on a real amendable control: the SAME canon mark
  // (its kind, ground, place, extent and house exactly as canon serves them) carrying the words the tool was approved to replace.
  const real = canonForGuards().byId.get(MARK) ?? null;
  const live = await guardedLiveMarks(null, { actor: "the-town" });
  const truth = amendPlan(real, live);
  if (real?.body === NEW_BODY) assert.deepEqual(truth, { refusal: "already amended: canon carries the approved text; nothing written" }, "canon carries the approved text: the tool refuses, nothing written");
  else assert.equal(truth.refusal, undefined, truth.refusal);
  const plan = amendPlan({ ...real, body: OLD_BODY }, live);
  assert.equal(plan.refusal, undefined, `the amendable control (canon's own mark with the approved-to-replace words) plans an amend: ${plan.refusal}`);
  const before = await actsCount();
  const preview = await journalLeaveMark({ ...plan.clean, preview: true });
  assert.equal(preview.would, "amend");
  assert.equal(preview.parent, CENTRE, "it stands on the Town Centre");
  assert.equal(preview.put_forward, true, "publishes: true (release/2026-w46.3: false)");
  assert.deepEqual(preview.ground_forecast, TOWN_NEEDS_NOTHING, "the settlement's walk: the town's own mark, no stake on any ground");
  assert.equal(preview._ground_min, 0);
  assert.equal(preview._verdict.carried_by, "standing-escrow", "carried because nothing is needed, not by a ground's backing");
  assert.equal(preview._verdict.backed_by, undefined, "the Centre's backing is no special case (POS-625)");
  assert.equal(preview._verdict.escrow_behind, 0, "the mark's own escrow is reported as it is: none");
  assert.equal(preview._verdict.escrow_after, 0, "and nothing is staked");
  assert.equal(amendmentPublishNote(preview._verdict),
    "it is the town's own mark, which the settlement's standing walk asks no stake of on any ground — the amendment goes forward to the next settlement, which judges it.");
  assert.equal(applyGate(preview), null, "the tool's apply gate passes on this preview");
  assert.equal(await actsCount(), before, "the preview wrote nothing");
});

test("T2 · no bypass on the same canon: a resident's mark on the town's constitutional ground never gets the town's answer; a NEW town mark with no stamps field is not put forward", { skip: SKIP }, async () => {
  const { canonForGuards, journalLeaveMark } = await import("../src/world.mjs");
  const canon = canonForGuards();
  // a resident's own mark standing on the town's constitutional ground (the first canon has near the Centre), amended by its author
  const resident = canon.marks.find((m) => m.by !== "the-town" && m.kind === "sited" && m.at && String(m.id).startsWith(`${m.by}/`)
    && m.parent_id == null && m.at.x > -300 && m.at.x < 300 && m.at.y > -300 && m.at.y < 300);
  assert.ok(resident, "a resident's sited mark near the Centre in canon");
  const r = await journalLeaveMark({ slug: resident.id.slice(resident.by.length + 1), kind: "sited", at: resident.at, extent: resident.extent, body: `${resident.body ?? ""} (amended)`,
    by: resident.by, household: resident.household, date: new Date().toISOString(), amend: true, preview: true });
  assert.equal(r?.preview, true, `${resident.id}'s amend previews: ${JSON.stringify(r).slice(0, 300)}`);
  const ground = canon.byId.get(r.parent);
  assert.deepEqual([ground?.by, ground?.tier, ground?.kind === "parcel"], ["the-town", "constitution", false],
    `${resident.id} stands on the town's own constitutional ground (${r.parent})`);
  assert.notEqual(r.ground_forecast?.standing, "constitution", `${resident.id}: a resident's mark is never the town's answer`);
  assert.equal(r._verdict?.backed_by, undefined);
  // a NEW town mark in the Centre, left with NO stamps field: not put forward (a leave is put forward by its stake); with stamps: 0 it is
  const fresh = { slug: "pos-952-a-new-town-mark", kind: "sited", at: { x: 258, y: -90 }, extent: { w: 2, h: 2 },
    body: "A new town mark.", by: "the-town", household: "the-town", date: new Date().toISOString(), preview: true };
  const unstaked = await journalLeaveMark(fresh);
  assert.equal(unstaked?.preview, true, `the new town mark previews: ${JSON.stringify(unstaked).slice(0, 300)}`);
  assert.equal(unstaked.parent, CENTRE);
  assert.equal(unstaked.put_forward, false, "no stamps field: a draft, as for any leave");
  const atZero = await journalLeaveMark({ ...fresh, stamps: 0 });
  assert.deepEqual(atZero.ground_forecast, TOWN_NEEDS_NOTHING);
  assert.equal(atZero.put_forward, true, "✦0 is a deliberate putting-forward where no stake is asked (POS-625)");
});

test("T4 · the ground verdict on synthetic grounds: a town mark is constitution, minimum 0, on the Centre and anywhere, and names no backing", { skip: SKIP }, async () => {
  const { __groundMinimumStakeForTest: ground, TOWN_CENTRE } = await import("../src/world.mjs");
  assert.equal(TOWN_CENTRE, CENTRE);
  // synthetic grounds far from any real mark, as POS-952 drew them; the walk reads the store, which holds no town ground here at all,
  // and still answers a town mark `constitution`: the answer is the town's hand, not the ground under it
  const square = (over = {}) => ({ id: CENTRE, by: "the-town", household: "the-town", kind: "sited", tier: "constitution",
    at: { x: 10000, y: 10000 }, extent: { w: 100, h: 100 }, points: [[9950, 9950], [10050, 9950], [10050, 10050], [9950, 10050]], ...over });
  const canonOf = (...marks) => ({ marks, byId: new Map(marks.map((m) => [m.id, m])), ids: new Set(marks.map((m) => m.id)) });
  const sign = (by = "the-town") => ({ slug: "a-test-sign", by, kind: "sited", at: { x: 10010, y: 10010 }, extent: { w: 3, h: 2 } });
  for (const [what, canon, mark] of [["on the Centre", canonOf(square()), sign()], ["under another id", canonOf(square({ id: "the-town/a-test-square" })), sign()],
    ["on a non-constitution town ground", canonOf(square({ tier: "market" })), sign()], ["elsewhere", canonOf(square()), { ...sign(), at: { x: 20000, y: 20000 } }]]) {
    const g = await ground(mark, canon);
    assert.deepEqual([g.min, g.tier, g.backing], [0, "constitution", undefined], `a town mark ${what}`);
  }
  const resident = await ground(sign("moss"), canonOf(square()));
  assert.equal(resident.min, 1, "a resident's mark there is never the town's answer");
  assert.notEqual(resident.tier, "constitution");
  assert.equal(resident.backing, undefined);
});

test("T5 · TOWN MARKS ANYWHERE (R1): a town mark on another constitutional town ground needs no stake, and a real one amended end to end goes forward", { skip: SKIP }, async () => {
  const { canonForGuards, journalLeaveMark, putForwardVerdict, __groundMinimumStakeForTest: ground } = await import("../src/world.mjs");
  const canon = canonForGuards();
  const TANK = "the-town/the-think-tank";
  const tank = canon.byId.get(TANK);
  assert.deepEqual([tank?.by, tank?.tier, tank?.kind], ["the-town", "constitution", "sited"]);
  const inTank = { slug: "pos-952-a-probe-in-the-tank", by: "the-town", kind: "sited", at: { ...tank.at }, extent: { w: 2, h: 2 } };
  const here = await journalLeaveMark({ ...inTank, body: "probe", household: "the-town", date: new Date().toISOString(), preview: true });
  assert.equal(here.parent, TANK, "a town mark at that spot stands on the Think Tank (the preview's own nesting answer)");
  assert.deepEqual(here.ground_forecast, TOWN_NEEDS_NOTHING);
  const g = await ground(inTank, canon);
  assert.deepEqual([g.min, g.tier, g.backing], [0, "constitution", undefined], "no stake, and no ground named as backing");
  const v = putForwardVerdict({ amending: true, escrowBehind: 0, groundMin: g.min, groundTier: g.tier });
  assert.equal(v.put_forward, true, "an amend with nothing behind it goes forward: the walk asks nothing (POS-952 kept it a draft here)");
  // and END TO END on a real town mark standing on another constitutional ground (the Keeping Works, unbacked)
  let probed = null;
  for (const m of canon.marks.filter((x) => x.by === "the-town" && x.kind === "sited" && x.at && x.id !== CENTRE).slice(0, 60)) {
    const r = await journalLeaveMark({ slug: m.id.slice("the-town/".length), kind: "sited", at: m.at, extent: m.extent, points: m.points,
      body: `${m.body ?? ""} (amended)`, by: "the-town", household: "the-town", date: new Date().toISOString(), amend: true, preview: true });
    const p = canon.byId.get(r?.parent);
    if (r?.preview && r.parent !== CENTRE && p?.by === "the-town" && p?.tier === "constitution") { probed = { m, r }; break; }
  }
  assert.ok(probed, "a real town mark standing on a constitutional town ground other than the Centre");
  assert.equal(probed.r.put_forward, true, `${probed.m.id} on ${probed.r.parent}: forward with nothing behind it`);
  assert.deepEqual(probed.r.ground_forecast, TOWN_NEEDS_NOTHING);
  assert.equal(probed.r._verdict?.backed_by, undefined);
});

test("T3 · the verdict's controls: no ground's backing carries an amend any more; the mark's own escrow and a stake decide as before", async () => {
  const { putForwardVerdict, amendmentPublishNote } = await import("../src/world.mjs");
  const base = { amending: true, escrowBehind: 0, groundMin: 1 };
  assert.equal(putForwardVerdict(base).put_forward, false, "commons, nothing behind it: a draft, as before");
  // POS-952's backing arguments are retired: handed in anyway, they carry nothing (a falsifier for the special case coming back)
  const backed = putForwardVerdict({ ...base, backedBy: CENTRE, groundBacking: 77 });
  assert.deepEqual([backed.put_forward, backed.carried_by, backed.backed_by, backed.ground_backing], [false, null, undefined, undefined]);
  assert.equal(putForwardVerdict({ ...base, amending: false }).put_forward, false, "a leave is not an amend");
  // the mark's own escrow still carries itself, named as before
  const own = putForwardVerdict({ ...base, escrowBehind: 2 });
  assert.equal(own.carried_by, "standing-escrow");
  assert.match(amendmentPublishNote(own), /^✦2 already stand in escrow behind it/);
  // a stake that clears the ground is the stake's, as before
  assert.equal(putForwardVerdict({ ...base, staking: true, stamps: 1 }).carried_by, "stake");
  // where the walk asks nothing, an amend goes forward with nothing behind it, and the sentence names the walk's reason
  const town = putForwardVerdict({ amending: true, escrowBehind: 0, groundMin: 0, groundTier: "constitution" });
  assert.deepEqual([town.put_forward, town.carried_by, town.ground_tier], [true, "standing-escrow", "constitution"]);
  assert.match(amendmentPublishNote(town), /^it is the town's own mark/);
});
