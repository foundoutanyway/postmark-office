// town-signpost-amend-store.test.mjs — the signpost's one amend, end to end on a real store (POS-606).
//
//   node --import ./test/helpers/sparse-guard.mjs --test --test-concurrency=1 test/town-signpost-amend-store.test.mjs
//
// THE RIG. A real Postgres (test/helpers/embedded-store.mjs) with the whole schema, the office pointed at it the
// way the pen tests point it (kind-door-on-the-pen.test.mjs), and canon read from this tree's world clone, where
// `the-town/how-ideas-enter` stands as it has since S51. The tool's own plan is handed to the office's own amend,
// `journalLeaveMark`: the dry run's preview writes nothing, the gate reads its verdict, and the write is ONE act, as
// the town, carrying the approved words.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { amendPlan, applyGate, MARK, OLD_BODY, NEW_BODY } from "../tools/town-signpost-amend.mjs";

const CLONE = join(process.cwd(), "world-clone");
const store = await startStore({ db: "town_signpost_amend" });
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
// POS-625: the leave door's ground is the settlement's standing walk; it reads a store of its own here, so this record files exactly
// what it filed before (the candle stays dark: the act, no claim)
const walk = await (await import("./helpers/walk-store.mjs")).walkStore({ db: "town_signpost_amend_walk" });
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  await store.stop();
  await walk.stop();
});
Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE });

const actsFor = async () => {
  const { default: pg } = await import("pg");
  const c = new pg.Client({ connectionString: store.url("office_api") });
  await c.connect();
  try { return (await c.query("SELECT actor, household, action, object, payload FROM acts WHERE object = $1 ORDER BY id", [MARK])).rows; }
  finally { await c.end(); }
};

test("dry run, the gate, and the write: nothing on the preview, one act as the town", { skip: !existsSync(CLONE) && "no world clone in this tree" }, async () => {
  const { canonForGuards, journalLeaveMark } = await import("../src/world.mjs");
  const { guardedLiveMarks } = await import("../src/world2-guards.mjs");
  const live = () => guardedLiveMarks(null, { actor: "the-town" });

  // POS-1031: once World #312's approved text is in canon, the tool's plan against the real record is "already amended" (nothing written); before it, clean. Assert whichever is true of
  // the canon read, then drive the office's own amend through a real amendable control: the SAME canon mark carrying the words the tool was approved to replace.
  const real = canonForGuards().byId.get(MARK) ?? null;
  const truth = amendPlan(real, await live());
  if (real?.body === NEW_BODY) assert.deepEqual(truth, { refusal: "already amended: canon carries the approved text; nothing written" }, "canon carries the approved text: the tool refuses, nothing written");
  else assert.equal(truth.refusal, undefined, truth.refusal);
  assert.deepEqual(await actsFor(), [], "and either way the plan wrote nothing");
  const plan = amendPlan({ ...real, body: OLD_BODY }, await live());
  assert.equal(plan.refusal, undefined, `the amendable control plans an amend: ${plan.refusal}`);

  const preview = await journalLeaveMark({ ...plan.clean, preview: true });
  assert.equal(preview.preview, true);
  assert.equal(preview.would, "amend");
  assert.equal(preview.parent, "the-town/the-town-centre", "declared sited, it nests where the record's placementParent already does");
  assert.equal(preview.dir, "the-town/how-ideas-enter", "at the same path");
  assert.deepEqual(await actsFor(), [], "the dry run wrote nothing");
  // POS-625 (Darko 2026-12-22: "town marks are considered constitutional and require no stamps"; "Yes one rule for all please"): the
  // door asks the settlement's standing walk, which answers the town's own mark `constitution`, no stake on any ground, so the preview
  // publishes and the tool's gate passes with nothing behind it. Under POS-952 (Wright 2026-11-09) it was carried by the Town Centre's
  // backing; before that, `put_forward: false` and the gate's refusal (Jetto's prod dry run, 11-08). test/town-centre-amend.test.mjs is
  // the regression in full. The walk reads a store of its own here (test/helpers/walk-store.mjs): the town needs no ground in it.
  assert.equal(preview.put_forward, true);
  assert.deepEqual(preview.ground_forecast, { standing: "constitution", stake_needed: 0 });
  assert.equal(preview._verdict.backed_by, undefined, "no ground's backing: the Centre's is no special case");
  assert.equal(applyGate(preview), null);

  // the office's write itself, as the tool's apply makes it once the gate passes: one act, as the town
  await journalLeaveMark(plan.clean);
  const acts = await actsFor();
  assert.equal(acts.length, 1, "the apply wrote one act");
  assert.equal(acts[0].actor, "the-town");
  assert.equal(acts[0].household, "solo:the-town", "the record's own declared_household (world-state: solo:the-town)");
  assert.equal(acts[0].payload.body, NEW_BODY);

  // A second --apply refusing on the waiting amend (amendPlan's live check) is pinned in town-signpost-amend.test.mjs.
  // This store files the act but no claim for an unregistered town, so its live layer stays empty; on the box, a
  // second --dry-run after the apply must read REFUSED (the apply's runbook line on POS-606).
});
