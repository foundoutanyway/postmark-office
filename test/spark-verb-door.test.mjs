// spark-verb-door.test.mjs — world { do: "spark" } through the REAL leave-mark door (POS-1222).
//
// test/spark-verb.test.mjs proves the call the verb builds. This file hands that call to the real door (world.mjs §
// leaveMarkViaOffice) on an embedded store, against the pinned world clone's canon (its spark class, its locked radius), so:
//   D1  a preview writes NOTHING: no act, no draft, no stake — the verb's preview is leave-mark's preview
//   D2  BYTE-IDENTICAL: the verb's answer, less its own `spark` block, is exactly what the equivalent hand-written leave-mark
//       answers, field for field (the clock fields aside, which are each call's own instant)
//   D3  put_forward reaches the door's stake: the door's preview answers the staked placement (it would publish) for put_forward: 1,
//       and the draft placement for none
//   D4  a parent never reaches the door, and a spark the World's own rule refuses is refused by the door in the World's words
// Every house, handle and mark here is invented. The law fixture is the spark class and its own properties, as WLD-173 declares
// them (the pinned clone's mark/spark/*): the office reads them through the law snapshot, as on prod.
//   node --import ./test/helpers/sparse-guard.mjs --test --test-concurrency=1 test/spark-verb-door.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";

// the suite's own clone (CI sets WORLD_CLONE to it too); a run may name another World checkout the same way, the door's own variable (POS-1743 D5)
const CLONE = process.env.WORLD_CLONE ? resolve(process.env.WORLD_CLONE) : join(process.cwd(), "world-clone");
const SKIP = !existsSync(join(CLONE, "tools", "spark.mjs")) && "no pinned world clone with the spark class (World #391) in this tree";
const store = await startStore({ db: "spark_verb_door" });
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
// THE JOURNAL ROAD (prod's flags), as test/mark-footprint-caps.test.mjs runs it: nothing here goes through the git door's exec
Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1" });
const { reloadLawSnapshot, resetLawSnapshot, LAW_REFRESH_SQLS } = await import("../src/law-snapshot.mjs");
after(async () => {
  resetLawSnapshot();
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  await store.stop();
});

// the spark class and its properties, read off the pinned clone's own property marks (WLD-173: mark/spark/spark-*/mark.md: its
// sovereign parts, its makers and its locked radius), so the fixture is the law as the clone holds it, never a copy kept here
const SHA = "e".repeat(40);
const SPARK_DIR = join(CLONE, "WORLD/marks/let-there-be-light/the-town-centre/the-keeping-works/postmark-node/mark/spark");
const classRow = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const propRow = (klass, name, dflt, tier, id) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property", key: `${klass}/${name}`,
  data: { class: klass, parent: null, name, tier, default: dflt, id } });
async function sparkProps() {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { pathToFileURL } = await import("node:url");
  const fold = await import(pathToFileURL(join(CLONE, "tools", "marks-fold.mjs")));
  return readdirSync(SPARK_DIR).filter((d) => d.startsWith("spark-")).map((d) => {
    const rec = fold.parseRecord(readFileSync(join(SPARK_DIR, d, "mark.md"), "utf8"), `${d}/mark.md`);
    return propRow("spark", rec.name, rec.default ?? null, rec.tier, `the-town/${d}`);
  });
}
async function sparkLaw() {
  const props = await sparkProps();
  assert.ok(props.some((p) => p.data.name === "recounting") && props.some((p) => p.data.name === "makers"), "the clone's spark class carries its properties");
  const rows = [classRow("mark"), classRow("spark", { extends: "mark" }), ...props];
  await reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : rows }) });
  const { resetClassRosterCache } = await import("../src/world-classes.mjs");
  resetClassRosterCache();
}

const actsCount = async () => {
  const { default: pg } = await import("pg");
  const c = new pg.Client({ connectionString: store.url("office_api") });
  await c.connect();
  try { return Number((await c.query("SELECT count(*)::int AS n FROM acts")).rows[0].n) + Number((await c.query("SELECT count(*)::int AS n FROM claims")).rows[0].n); }
  finally { await c.end(); }
};
const KEY = { household: "spark-fixture-house", handles: new Set(["spark-fixture"]) };
// far from every published mark, so no ground question changes between two calls
const HERE = { x: 41000, y: 41000 };
let n = 0;
const fields = (extra = {}) => ({ handle: "spark-fixture", recounting: `A walk by the water, the ${++n}th`, experienced_at: "2026-11-20T10:00:00.000Z", at: HERE, ...extra });
/** The verb, with the office's own readers but the slug lookup and leave-mark real. */
const verb = async (f) => {
  const V = await import("../src/spark-verb.mjs");
  return V.sparkAct(f, KEY, {}, V.OFFICE_READERS);
};
const leave = async (payload) => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  return leaveMarkViaOffice(process.env.WORLD_CLONE, payload, KEY);
};
/** An answer with each call's own instants taken out: what is left must agree byte for byte. */
const timeless = (o) => JSON.parse(JSON.stringify(o, (k, v) => (["date", "at_iso", "now", "as_of", "planned_at"].includes(k) ? "<instant>" : v)));

test("D1 · A PREVIEW WRITES NOTHING: the verb's preview is leave-mark's, no act, no draft, no stake", { skip: SKIP }, async () => {
  await sparkLaw();
  const before = await actsCount();
  const out = await verb(fields({ preview: true }));
  assert.equal(out.preview, true, `leave-mark's own preview answered: ${JSON.stringify(out).slice(0, 400)}`);
  assert.equal(out.spark.publish.preview, true);
  const staked = await verb(fields({ preview: true, put_forward: 1 }));
  assert.equal(staked.preview, true);
  assert.equal(await actsCount(), before, "no act and no claim was written by either preview");
});

test("D2 · BYTE-IDENTICAL: the verb's answer, less its spark block, is exactly the equivalent hand-written leave-mark's", { skip: SKIP }, async () => {
  await sparkLaw();
  const f = fields({ preview: true, picture: "https://media.postmark.town/spark-fixture/a.jpg", acts: [101, 102] });
  const { spark: block, ...viaVerb } = await verb(f);
  // the leave-mark a resident would have written by hand, from the verb's own answer of what it called
  const hand = { handle: "spark-fixture", kind: "spark", slug: block.leave_mark.args.slug, body: f.recounting, at: HERE, extent: { w: 120, h: 120 },
    properties: { recounting: f.recounting, experienced_at: f.experienced_at, picture: f.picture, acts: [101, 102] }, preview: true };
  assert.deepEqual(block.leave_mark.args, hand, "the call is the hand-written one");
  const direct = await leave(hand);
  assert.deepEqual(timeless(viaVerb), timeless(direct), "the same door, the same call, the same answer");
});

test("D3 · PUT_FORWARD reaches the door's stake: staked, the preview answers the stake it would take; unstaked, the draft", { skip: SKIP }, async () => {
  await sparkLaw();
  const staked = await verb(fields({ preview: true, put_forward: 1 }));
  const draft = await verb(fields({ preview: true }));
  assert.equal(staked.spark.leave_mark.args.stamps, 1);
  assert.equal("stamps" in draft.spark.leave_mark.args, false);
  // the door's own answer: put_forward is whether this act would put the mark on the docket the next settlement plans from
  assert.equal(staked.put_forward, true, `staked, the door would put it forward: ${JSON.stringify(staked).slice(0, 300)}`);
  assert.equal(staked.stamps?.this_act?.requested, 1, "and the stake it asks the ledger for is the put_forward's");
  // the control: the same call without put_forward is the household's draft, and the door says how to put it forward later
  assert.equal(draft.put_forward, false, "unstaked, the door keeps it a draft");
  assert.equal(draft.stamps, undefined, "no stake was asked for");
  assert.equal(draft.publishing?.to_publish?.do, "stake");
});

test("D4 · a parent never reaches the door; a spark the World's rule refuses is refused in the World's words, and nothing is written", { skip: SKIP }, async () => {
  await sparkLaw();
  const before = await actsCount();
  await assert.rejects(verb(fields({ parent_id: "spark-fixture/elsewhere" })), (e) => e?.code === 422 && /a spark takes no parent_id/.test(e.defect));
  // an experienced_until before its experienced_at: the World's sparkProblems, through the door (the verb adds no check of its own)
  await assert.rejects(verb(fields({ experienced_until: "2026-11-19T10:00:00.000Z" })), (e) => e?.code === 422 && /is before experienced_at/.test(e.defect));
  assert.equal(await actsCount(), before, "nothing was written");
});

// ── POS-1743 · THE OFFICE/WORLD BOUNDARY, through the real door ──────────────────────────────────────────────────────────────────────
// The door pre-checks a spark with the World's own tools/spark.mjs § sparkProblems at the engine's blessing (world.mjs § sparkWorld), with the
// class's radius read off the canon; nothing here stubs it. So what a maker's smaller extent does depends on the World the office reads:
//   · a World WITHOUT POS-1743 (the lock, "extent locked at 60 radius") refuses anything but 120 × 120 in its own words, and nothing is written;
//   · a World WITH it (tools/spark.mjs exports SPARK_MIN_SIDE_M) takes 1 × 1, an unequal pair and 120 × 120, and refuses below 1 and above 120.
// The suite's pinned clone (test/clone-pins.json) holds the first until the pin moves past World's merge; the second runs with WORLD_CLONE naming a
// World that carries it (the lane's record names the run). Either way the omitted extent is 120 × 120, the same call as before.
test("POS-1743 D5 · THE BOUNDARY: the verb's sizes meet the World's own check at the real door; the lock refuses them in its words, the new law takes 1 to 120", { skip: SKIP }, async () => {
  await sparkLaw();
  const { pathToFileURL } = await import("node:url");
  const { engineDirAt } = await import("../src/world-branches.mjs");
  const engine = await import(pathToFileURL(join(engineDirAt(CLONE), "tools", "spark.mjs")).href);
  const sized = typeof engine.SPARK_MIN_SIDE_M === "number";
  const before = await actsCount();
  const at = (extent) => verb(fields({ preview: true, ...(extent ? { extent } : {}) }));
  // the default: no extent is 120 × 120 at either World, and the door takes it
  const dflt = await at(null);
  assert.equal(dflt.preview, true, `the default spark is taken: ${JSON.stringify(dflt).slice(0, 300)}`);
  assert.deepEqual(dflt.spark.leave_mark.args.extent, { w: 120, h: 120 });
  // the most, named: taken at either World
  const most = await at({ w: 120, h: 120 });
  assert.equal(most.preview, true, "120 × 120 named is taken");
  const SMALL = [{ w: 1, h: 1 }, { w: 7.5, h: 40 }, { w: 1, h: 120 }];
  const OUTSIDE = [{ w: 0.5, h: 1 }, { w: 121, h: 120 }, { w: 60, h: 0 }];
  if (sized) {
    for (const extent of SMALL) {
      const out = await at(extent);
      assert.equal(out.preview, true, `${JSON.stringify(extent)} is taken by the World's check: ${JSON.stringify(out).slice(0, 300)}`);
      assert.deepEqual(out.spark.leave_mark.args.extent, extent, "as given");
    }
    for (const extent of OUTSIDE)
      await assert.rejects(at(extent), (e) => e?.code === 422 && /a spark with no room is from 1 × 1 m up to 120 × 120 m about its at/.test(e.defect), `${JSON.stringify(extent)} refused in the World's words`);
  } else {
    // THE LOCK: the same calls refused by the old World in its own words; the office never writes a size the World it reads would refuse
    for (const extent of [...SMALL, ...OUTSIDE])
      await assert.rejects(at(extent), (e) => e?.code === 422 && /a spark with no room stands in the locked circle: extent \{w: 120, h: 120\}/.test(e.defect), `${JSON.stringify(extent)} refused by the lock`);
  }
  assert.equal(await actsCount(), before, "previews and refusals: nothing was written");
});

// ── THE FLAT ENTRY IS LEAVE-MARK (POS-1474; Jetto's authenticated condition on POS-1474, 9 December) ───────────────────────────────────
// Before POS-1475's word, residents can already make a spark by hand with leave-mark (kind spark), under leave-mark's own law. The flat world_spark
// is acceptable only as that same act with the machinery filled in: same key, same holder, same ground, same footing, same draft/publication law.
// These drive the ACTUAL flat entry (callWorldTool("world_spark"), what the MCP door dispatches) against the actual leave-mark entry
// (callWorldTool("world_leave_mark")) on the real store, and compare what each answers or refuses, and what each wrote.
const toolCall = async (name, args) => {
  const { callWorldTool } = await import("../src/world.mjs");
  try { return { ok: await callWorldTool(name, args, KEY) }; } catch (e) { return { refused: { code: e?.code, defect: String(e?.defect ?? e?.message ?? e) } }; }
};
const hand = (f, slug, extra = {}) => ({ handle: f.handle, kind: "spark", slug, body: f.recounting, at: f.at, extent: { w: 120, h: 120 },
  properties: { recounting: f.recounting, experienced_at: f.experienced_at }, ...extra });

test("POS-1474 · FLAT PARITY · WRONG HOLDER: a handle the key does not hold is refused by the flat entry exactly as leave-mark refuses it, and nothing is written", { skip: SKIP }, async () => {
  await sparkLaw();
  const before = await actsCount();
  const f = fields({ handle: "someone-else" });
  const viaFlat = await toolCall("world_spark", f);
  const viaHand = await toolCall("world_leave_mark", hand(f, "wrong-holder"));
  assert.ok(viaHand.refused, `leave-mark refuses it: ${JSON.stringify(viaHand).slice(0, 200)}`);
  assert.deepEqual(viaFlat, viaHand, "the same code and the same words");
  assert.equal(viaFlat.refused.code, 403);
  assert.equal(await actsCount(), before, "neither wrote anything");
});

test("POS-1474 · FLAT PARITY · A PARENT: a parent named at the flat entry never reaches the writer, as leave-mark refuses a spark's parent; parent_spark is lawful and stays the maker's own link", { skip: SKIP }, async () => {
  await sparkLaw();
  const before = await actsCount();
  // A PARENT. leave-mark refuses a spark's parent_id where it travels as a PROPERTY (422 "parent_id is the record's own field, not a property of spark"); the
  // flat entry refuses a parent_id (and a parent) by name before the writer, so none can reach it. Both refuse, with the same code, and nothing is written.
  {
    const f = fields({ parent_id: "spark-fixture/elsewhere" });
    const viaFlat = await toolCall("world_spark", f);
    const viaHand = await toolCall("world_leave_mark", hand(f, "parent-id", { properties: { recounting: f.recounting, experienced_at: f.experienced_at, parent_id: "spark-fixture/elsewhere" } }));
    assert.ok(viaHand.refused, `leave-mark refuses a spark's parent_id property: ${JSON.stringify(viaHand).slice(0, 200)}`);
    assert.ok(viaFlat.refused, "the flat entry refuses it too");
    assert.equal(viaFlat.refused.code, viaHand.refused.code, "the same code");
    assert.match(viaFlat.refused.defect, /parent_id/);
    assert.match(viaHand.refused.defect, /parent_id/);
  }
  assert.equal(await actsCount(), before, "nothing was written either way");
  // DISCLOSED, not mirrored: this leave-mark takes a spark whose TOP-LEVEL parent_id / parent rides beside the properties, and files it (the spark's own record
  // then carries that parent_id); the flat entry refuses both by name ("a spark is never anchored"). The flat entry is the stricter of the two: it lets through
  // nothing that leave-mark refuses.
  for (const k of ["parent_id", "parent"]) {
    const stricter = await toolCall("world_spark", fields({ [k]: "spark-fixture/elsewhere" }));
    assert.ok(stricter.refused && stricter.refused.code === 422 && new RegExp(k).test(stricter.refused.defect), `${k}: refused by the flat entry`);
  }
  assert.equal(await actsCount(), before, "and nothing was written by those either");
  // parent_spark is the maker's own link to another spark: it passes through as a property, and is not the containment parent
  const g = fields({ preview: true, parent_spark: "spark-fixture/the-first" });
  const { spark: block, ...flatAnswer } = (await toolCall("world_spark", g)).ok;
  assert.equal(block.leave_mark.args.properties.parent_spark, "spark-fixture/the-first");
  assert.equal("parent" in block.leave_mark.args, false, "no parent: field is sent");
  const direct = (await toolCall("world_leave_mark", hand(g, block.leave_mark.args.slug, { preview: true, properties: { ...block.leave_mark.args.properties } }))).ok;
  assert.deepEqual(timeless(flatAnswer), timeless(direct), "the same door, the same answer");
  assert.notEqual(flatAnswer.parent, "spark-fixture/the-first", "the answer's own parent is the ground it stands in, never the spark link");
});

// PUBLICATION ON RESOLVED GROUND (Jetto's ground row; the writer's own judgment, world.mjs § groundMinimumStake / putForwardVerdict). The ground rows below measure
// DRAFT PLACEMENT only: leave-mark accepts a spark's draft anywhere. What the ground can decline is PUBLICATION: commons ground (anyone else's, or none) has a minimum
// stake of ✦1, so a ✦0 put-forward there is not a putting-forward and the accepted mark stays a draft. That is a refused publication (an answer with
// put_forward: false and the stake call to make), not a thrown refusal; the same ground judged at the minimum puts it forward. This pins the flat entry's
// flat put_forward against leave-mark's own stamps on the same key and call, in preview, so nothing is written. It is the law's, already in force: no
// restriction is added here, and no settlement or production reach is measured.
test("POS-1474 · FLAT PARITY · PUBLICATION ON RESOLVED GROUND: a ✦0 put-forward on commons ground leaves a draft by the writer's own judgment, the same from the flat entry and leave-mark; at the ground's minimum both put it forward", { skip: SKIP }, async () => {
  await sparkLaw();
  const { __groundMinimumStakeForTest, canonForGuards } = await import("../src/world.mjs");
  // THE GROUND, as the writer's own function resolves it for this key's maker and this point (not a labelled coordinate alone): it finds none of this
  // household's own ground there (`own: []`; no household ground of any other holder is resolved in this fixture either, `ground: null`), so it is COMMONS for
  // it, with the commons minimum of ✦1. This measures the writer's verdict at this point, not a settlement or production reach.
  const AT = HERE;
  const ground = await __groundMinimumStakeForTest({ by: "spark-fixture", kind: "spark", at: AT, extent: { w: 120, h: 120 }, household: KEY.household }, canonForGuards());
  assert.deepEqual(ground.own, [], "none of this household's own ground");
  assert.ok(ground.min >= 1, `it is commons for this household, minimum ${ground.min}: a ✦0 put-forward does not clear it`);
  const before = await actsCount();
  const answers = {};
  for (const stake of [0, ground.min]) {
    const f = fields({ preview: true, put_forward: stake, at: AT });
    const viaFlat = await toolCall("world_spark", f);
    assert.ok(viaFlat.ok, `a declined publication is an answer, not a thrown refusal: ${JSON.stringify(viaFlat).slice(0, 200)}`);
    const { spark: block, ...flatAnswer } = viaFlat.ok;
    const viaHand = await toolCall("world_leave_mark", hand(f, block.leave_mark.args.slug, { preview: true, stamps: stake }));
    assert.ok(viaHand.ok, "leave-mark answers the same way (no thrown refusal)");
    assert.deepEqual(timeless(flatAnswer), timeless(viaHand.ok), `stake ${stake}: the same answer from both entries, less the verb's own block`);
    answers[stake] = flatAnswer;
  }
  // the declined publication: accepted as a draft, put_forward false, the stake that would put it forward named, nothing asked of the ledger
  assert.equal(answers[0].put_forward, false, "✦0 on commons ground does not put it forward");
  assert.equal(answers[0].publishing?.to_publish?.do, "stake");
  assert.equal(answers[0].publishing?.to_publish?.args?.stamps, ground.min, "and it names the ground's own minimum");
  assert.equal(answers[0].stamps, undefined, "no stake was asked of the ledger");
  // the same ground at its minimum: put forward, with the stake it asks for
  assert.equal(answers[ground.min].put_forward, true, "the ground's minimum puts it forward");
  assert.equal(answers[ground.min].stamps?.this_act?.requested, ground.min);
  assert.equal(await actsCount(), before, "previews: neither entry wrote anything");
});

// THE GROUND CASE, AS IT ACTUALLY STANDS. leave-mark's own law has NO ground refusal for a spark at a point of the maker's own (a spark is neither sited
// nor anchored; the party's parcel answers its holder's welcomed/neutral/opposed later, not at the door), so there is no refusal to mirror for "out-of-reach
// ground". The parity that holds, and is pinned here, is that the flat entry judges ground exactly as leave-mark does: a point on another household's parcel,
// one far outside the town and one in the far Mists region get the very same answer from both entries.
test("POS-1474 · FLAT PARITY · GROUND: another household's parcel, a point far outside the town and one far in the Mists are judged by the flat entry exactly as by leave-mark (no refusal exists for either to give)", { skip: SKIP }, async () => {
  await sparkLaw();
  for (const [label, at] of [["a foreign parcel", { x: 1450, y: 1080 }], ["far outside", { x: 1e9, y: 0 }], ["the far Mists", { x: -95575, y: -96832 }]]) {
    const f = fields({ at, preview: true });
    const flatRes = await toolCall("world_spark", f);
    assert.ok(flatRes.ok, `${label}: ${JSON.stringify(flatRes).slice(0, 200)}`);
    const { spark: block, ...flatAnswer } = flatRes.ok;
    const viaHand = await toolCall("world_leave_mark", hand(f, block.leave_mark.args.slug, { preview: true }));
    assert.deepEqual({ ok: timeless(flatAnswer) }, { ok: timeless(viaHand.ok) }, `${label}: the same answer from both entries`);
  }
});
