// named-making.test.mjs — POS-766 part 1 of 2 (ruled by Darko 2026-10-22 21:55
// and 2026-10-23 00:15): leave-mark { slug, body, kind?, to } makes ONE named
// thing straight into your hands or a holder you're at, held, free and live.
//
// Driven through the kind door (world-kinds.mjs § callKinds) over an in-memory
// act log whose hold rows are derived by the store's own reader
// (guard-reads § attachmentRowOf), and whose marks are read through the one
// overlay every resident read asks (held.mjs § unplaceHeld): so the record a
// make writes is the record every reader sees. The raffle is the case that
// asked for it (Little Bird and 5.5, 2026-10-22): a bag of numbered tickets,
// drawn pot luck.

import { test } from "node:test";
import assert from "node:assert/strict";
import { callKinds } from "../src/world-kinds.mjs";
import { classViewOf } from "../src/world-units.mjs";
import { foldUnits, UNIT_ACTION } from "../src/world-stacks.mjs";
import { lawSnapshotFromRows } from "../src/law-classes.mjs";
import { attachmentRowOf, ATTACHMENT_ACTIONS } from "../world2/tools/guard-reads.mjs";
import { viewOf, unplaceHeld, heldMadeMarks, HELD_BY } from "../src/held.mjs";
import { foldOwners, ownershipEvents, takeOwns } from "../src/ownership.mjs";
import { holdRecordKeeper } from "../src/hold-record.mjs";
import {
  isNamedForm, namedFormRefusal, madeRecordOf, foldMade, madeIdTaken, MAKE_FACE, CONSUME_FACE, SET_DOWN_FACE,
  setDownNotByMaker, setDownCandy, setDownDraftOf, setDownWords, SET_DOWN_EXTENT,
} from "../src/named-making.mjs";

const SHA = "e".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier, parent = null) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property",
  key: parent ? `${klass}/${parent}/${name}` : `${klass}/${name}`, data: { class: klass, parent, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const SNAP = lawSnapshotFromRows([
  cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("note", { extends: "sited" }),
  cls("thing", { extends: "sited" }), cls("consumable", { extends: "thing" }), cls("candy", { extends: "consumable" }),
  cls("pocket-comet", { extends: "candy" }), cls("halloween-candy-bag", { extends: "thing" }), cls("vehicle", { extends: "sited" }),
  cls("entity", { extends: "postmark-node" }), cls("resident", { extends: "entity" }),
  prop("postmark-node", "makers", false, "constitution"), prop("sited", "makers", true, "constitution"), prop("thing", "makers", true, "constitution"), prop("vehicle", "makers", false, "constitution"),
  prop("resident", "holder", true, "constitution"), prop("resident", "capacity", 24, "constitution", "holder"),
  prop("thing", "holder", false, "sovereign"), prop("thing", "capacity", 30, "sovereign", "holder"),
  prop("thing", "min", 1, "constitution", "capacity"), prop("thing", "max", 120, "constitution", "capacity"),
  prop("thing", "open", true, "sovereign", "holder"), prop("thing", "portable", true, "sovereign"),
  prop("halloween-candy-bag", "holder", true, "constitution"),
]);
const VIEW = classViewOf(SNAP);
const LB = "little-bird", FIVE = "five-five";

/** An office in memory: the act log, its hold rows by the store's own reader, its marks by the one overlay. */
function office({ canon = [] } = {}) {
  const acts = [];
  let clock = Date.parse("2026-10-23T05:00:00Z");
  const holdRows = () => acts.filter((a) => ATTACHMENT_ACTIONS.includes(a.action)).map((a) => attachmentRowOf(a)).filter((r) => !r.refused).map((r) => r.row);
  const holding = () => acts.filter((a) => a.class === "holding").map((a) => ({ seq: a.id, actor: a.actor, action: a.action, object: a.object, payload: a.payload }));
  const made = () => foldMade(holding());
  const world = () => unplaceHeld({ marks: canon }, viewOf({ record: { attachments: holdRows(), made: made() } }));
  const deps = {
    classes: () => VIEW,
    readRows: async () => ({ units: acts.filter((a) => String(a.action).startsWith("units:")), attachments: holdRows() }),
    markById: async (id) => world().marks.find((m) => m.id === id) ?? null,
    nameOf: async (id) => id,
    reachTake: async () => ({ stands: true }), reachGive: async () => ({ stands: true }),
    standpoint: async () => ({ x: 5, y: 6 }),
    holderPlace: async (id) => {
      const r = holdRows().filter((x) => x.target === id).at(-1);
      return r?.policy === "cascade" ? { holder: String(r.entity), at: null, moved: false } : { holder: null, at: null, moved: false };
    },
    householdOf: (h) => ({ key: `hh:${h}` }),
    append: async (entry, { also = [] } = {}) => {
      const first = acts.length + 100;
      for (const e of [entry, ...also]) { clock += 1; acts.push({ id: acts.length + 100, class: e.cls, action: e.action, object: e.object, actor: e.actor, at: new Date(clock).toISOString(), payload: e.payload, effect: e.effect }); }
      return { actId: first };
    },
    stamp: async (actor) => ({ at: `2026-10-23T05:00:00Z@${actor}#${acts.length}`, witnesses: [] }),
    crossing: () => 262,
    household: () => "hh:test",
    dropsOut: async () => 0,
    made: async () => made(),
  };
  return { acts, deps, world, holdRows, made };
}
const KEY = (h) => ({ handles: new Set([h]), household: `hh:${h}` });
const thing = (by, slug, body, extra = {}) => ({ made: madeRecordOf({ by, slug, kind: extra.kind ?? "thing", body, holderFields: extra.holder ?? null }) });
const make = (o, actor, to, slug, body, extra = {}) => callKinds("make", { to, ...thing(actor, slug, body, extra), ...(extra.preview ? { preview: true } : {}) }, KEY(actor), actor, o.deps);

// ── THE FORM ────────────────────────────────────────────────────────────────

test("the form: anything of its own with to: is the named form; a place, or a count beside its own, is refused by name", () => {
  assert.equal(isNamedForm({ to: LB, kind: "candy", count: 3 }), false, "kind + count is the batch form");
  assert.equal(isNamedForm({ to: LB, slug: "ticket-1", body: "No. 1" }), true);
  assert.equal(isNamedForm({ to: LB, holder: true }), true, "a holder field is the thing's own");
  assert.equal(namedFormRefusal({ to: LB, slug: "a", body: "b" }), null);
  assert.match(namedFormRefusal({ to: LB, kind: "candy", count: 2, at: { x: 1, y: 1 } }).defect, /has no place: at is for a mark on the ground/);
  assert.match(namedFormRefusal({ to: LB, slug: "a", body: "b", extent: { w: 1, h: 1 }, points: [] }).defect, /has no place: points is for a mark on the ground/, "POS-1155: a size is taken; the place (at, points) is not");
  assert.match(namedFormRefusal({ to: LB, slug: "a", body: "b", at: { x: 1, y: 1 }, points: [] }).defect, /at, points are for a mark on the ground/);
  const both = namedFormRefusal({ to: LB, kind: "candy", count: 2, slug: "a", body: "b" });
  assert.match(both.defect, /count makes that many alike, with nothing of their own, and slug, body are one thing's own/);
  assert.match(both.hint, /leave-mark \{ kind, count, to \}.*leave-mark \{ slug, body, kind\?, to \}/);
  assert.match(namedFormRefusal({ to: LB, slug: "a", body: "b", parent_id: "x/y" }).hint, /its own predicated mark/);
  assert.match(namedFormRefusal({ to: LB, slug: "a", body: "b", amend: true }).defect, /carries no amend/);
  assert.match(namedFormRefusal({ to: LB, slug: "a", body: "b", stamps: 1 }).defect, /costs nothing, so there is nothing to stake/);
  assert.equal(namedFormRefusal({ to: LB, slug: "a", body: "b", stamps: 0 }), null, "stamps: 0 says nothing to refuse");
});

// ── MAKING ONE ──────────────────────────────────────────────────────────────

test("make into your own hands: ONE `make` act carrying the mark whole, held from that act, live and free", async () => {
  const o = office();
  const r = await make(o, LB, LB, "lucky-pebble", "A smooth grey pebble with a white ring around it.");
  assert.deepEqual([r.did, r.made, r.kind, r.to, r.live, r.stamps], ["make", `${LB}/lucky-pebble`, "thing", LB, true, 0]);
  assert.match(r.live_note, /made into your hands, live and free/);
  assert.equal(o.acts.length, 1);
  assert.deepEqual([o.acts[0].action, o.acts[0].object, o.acts[0].class], [MAKE_FACE, `${LB}/lucky-pebble`, "holding"]);
  assert.deepEqual(o.acts[0].payload.made, { id: `${LB}/lucky-pebble`, by: LB, slug: "lucky-pebble", kind: "thing", body: "A smooth grey pebble with a white ring around it." });
  assert.equal(o.acts[0].payload.policy, "cascade");
  assert.equal(o.acts[0].payload.previous_holder, null);
  // every reader: the hold row, and the one world the overlay lays it into, held and unplaced
  assert.deepEqual(o.holdRows().map((x) => [x.entity, x.target, x.policy]), [[LB, `${LB}/lucky-pebble`, "cascade"]]);
  const m = o.world().marks.find((x) => x.id === `${LB}/lucky-pebble`);
  assert.equal(m[HELD_BY], LB);
  assert.equal(m.at, undefined, "a held thing has no place");
  assert.equal(r.holds.count, 1);
});

test("a preview writes nothing and says what the make would be", async () => {
  const o = office();
  const r = await make(o, LB, LB, "maybe", "Not yet.", { preview: true });
  assert.equal(r.preview, true);
  assert.deepEqual([r.would.did, r.would.made, r.would.live], ["make", `${LB}/maybe`, true]);
  assert.equal(o.acts.length, 0);
});

test("THE RAFFLE: a named bag into your hands, numbered tickets into the bag, and the holder's draw from it lands on one ticket by name", async () => {
  const o = office();
  const bag = `${LB}/raffle-bag`;
  await make(o, LB, LB, "raffle-bag", "A paper bag of numbered raffle tickets.", { holder: { holder: true, capacity: 10 } });
  for (const n of [1, 2, 3]) {
    const r = await make(o, LB, bag, `ticket-${n}`, `Raffle ticket No. ${n}.`);
    assert.equal(r.to, bag);
    assert.match(r.live_note, /a holder confers its state on what it holds/);
  }
  assert.equal(o.world().marks.find((x) => x.id === `${LB}/ticket-2`)[HELD_BY], bag);
  // another resident does not take out of a holder someone carries (the standing law): the holder draws
  await assert.rejects(callKinds("take", { from: bag, count: 1 }, KEY(FIVE), FIVE, o.deps), (e) => /is in little-bird's hands/.test(e.defect));
  const r = await callKinds("take", { from: bag, count: 1 }, KEY(LB), LB, o.deps);
  assert.equal(r.whole.length, 1);
  const drawn = r.whole[0].thing;
  assert.match(drawn, new RegExp(`^${LB}/ticket-[123]$`), "the draw names the ticket");
  assert.equal(o.world().marks.find((x) => x.id === drawn)[HELD_BY], LB, "the drawn ticket is in the drawer's hands");
  assert.equal(o.holdRows().filter((x) => x.target !== bag && x.policy === "cascade").length, 4, "three makes into the bag, one take out");
});

test("G2 · a name is never reused: a second make of the same slug is refused, and so is one after the first is eaten", async () => {
  const o = office();
  await make(o, LB, LB, "comet", "A pocket comet of my own.", { kind: "pocket-comet" });
  await assert.rejects(make(o, LB, LB, "comet", "Again."), (e) => e.code === 409 && /made in hand, and its name is taken for good/.test(e.defect));
  await callKinds("consume", { thing: `${LB}/comet` }, KEY(LB), LB, o.deps);
  await assert.rejects(make(o, LB, LB, "comet", "Again, after eating."), (e) => e.code === 409);
  // a published thing once held carries its name too
  const p = office({ canon: [{ id: `${LB}/lamp`, by: LB, kind: "thing", at: { x: 1, y: 1 } }] });
  await p.deps.append({ cls: "holding", action: "take", object: `${LB}/lamp`, actor: LB, payload: { thing: `${LB}/lamp`, holder: LB, policy: "cascade" } });
  await assert.rejects(make(p, LB, LB, "lamp", "A second lamp."), (e) => e.code === 409);
});

test("the kind: a kind of thing its makers allow, a holder kind included; a non-thing or a town-only kind is refused, nothing made", async () => {
  const o = office();
  await assert.rejects(make(o, LB, LB, "a-note", "x", { kind: "note" }), (e) => /a note is not a thing/.test(e.defect) && /with to: off/.test(e.hint));
  await assert.rejects(make(o, LB, LB, "a-cart", "x", { kind: "vehicle" }), (e) => /the town's to make/.test(e.defect));
  assert.equal(o.acts.length, 0);
  const r = await make(o, LB, LB, "candy-bag", "My trick-or-treat bag.", { kind: "halloween-candy-bag" });
  assert.equal(r.kind, "halloween-candy-bag", "a holder kind is made named, so what it holds has somewhere to be");
});

test("G8 · hands hold 24: a named thing counts 1, and the 25th is refused whole", async () => {
  const o = office();
  await o.deps.append({ cls: "holding", action: UNIT_ACTION.make, object: LB, actor: LB, payload: { units: true, kinds: true, moves: [{ from: null, to: LB, kind: "pocket-comet", n: 23 }] } });
  await make(o, LB, LB, "the-24th", "The last one that fits.");
  await assert.rejects(make(o, LB, LB, "the-25th", "One too many."), (e) => e.code === 409);
  assert.equal(o.acts.filter((a) => a.action === MAKE_FACE).length, 1);
});

test("the holder: another resident is handed things by a give, and a holder in another's hands is not made into", async () => {
  const o = office();
  await assert.rejects(make(o, LB, FIVE, "gift", "For you."), (e) => /make it into yourself, then give/.test(e.defect));
  await make(o, FIVE, FIVE, "their-bag", "Five's bag.", { holder: { holder: true } });
  await assert.rejects(make(o, LB, `${FIVE}/their-bag`, "slip", "A slip of paper."), (e) => /in five-five's hands: make into yourself, then give/.test(e.defect));
  await assert.rejects(make(o, LB, `${LB}/nowhere`, "x", "y"), (e) => e.code === 404);
});

// ── EATING ONE (POS-766/f) ──────────────────────────────────────────────────

test("consume { thing } eats that one: its holding ends with no place, the overlay drops it, and it cannot be eaten twice", async () => {
  const o = office();
  await make(o, LB, LB, "ghost-drop", "A ghost-shaped sweet that tastes of mint.", { kind: "pocket-comet" });
  const r = await callKinds("consume", { thing: `${LB}/ghost-drop` }, KEY(LB), LB, o.deps);
  assert.deepEqual([r.did, r.thing, r.kind], ["consume", `${LB}/ghost-drop`, "pocket-comet"]);
  const eat = o.acts.at(-1);
  assert.deepEqual([eat.action, eat.payload.policy, eat.payload.consumed, eat.payload.holder], [CONSUME_FACE, "detach", true, null]);
  assert.equal(o.world().marks.some((x) => x.id === `${LB}/ghost-drop`), false, "eaten: gone from the world");
  await assert.rejects(callKinds("consume", { thing: `${LB}/ghost-drop` }, KEY(LB), LB, o.deps), (e) => /is gone: it was eaten/.test(e.defect));
});

test("consume { thing } refuses what was not made in hand, what is not a consumable, and what is not in your hands", async () => {
  const o = office();
  await make(o, LB, LB, "pebble", "Just a pebble.");
  await assert.rejects(callKinds("consume", { thing: `${LB}/pebble` }, KEY(LB), LB, o.deps), (e) => /a thing is not a consumable/.test(e.defect));
  await assert.rejects(callKinds("consume", { thing: `${LB}/not-made` }, KEY(LB), LB, o.deps), (e) => /was not made in hand/.test(e.defect));
  await make(o, LB, LB, "sweet", "A sweet.", { kind: "pocket-comet" });
  await assert.rejects(callKinds("consume", { thing: `${LB}/sweet` }, KEY(FIVE), FIVE, o.deps), (e) => /you are not holding .* little-bird is/.test(e.defect));
  assert.equal(o.acts.filter((a) => a.action === CONSUME_FACE).length, 0);
});

// A KIND EATS A COUNTED ONE, NEVER A NAMED THING BY CHANCE. Before this change consume { kind } drew pot luck over the
// counted and the named alike (POS-766/f), so eating a nameless unit could use up a named thing being kept, for good
// (postmark#5495: Berthillon's named cone; Hartfield's prize bottle). A counted mark has no other handle than its kind;
// a named one has its name. So a kind now eats counted ones, and a named one only by its name.
const countIn = (o, kind, n) => o.deps.append({ cls: "holding", action: UNIT_ACTION.make, object: LB, actor: LB,
  payload: { units: true, kinds: true, moves: [{ from: null, to: LB, kind, n }] } });
const stillHeld = (o, id) => o.world().marks.some((m) => m.id === id && m[HELD_BY] === LB);

test("consume { kind } with counted and named of the kind in hand eats the counted ones and never a named one", async () => {
  const o = office();
  await make(o, LB, LB, "comet-a", "Mine, A.", { kind: "pocket-comet" });
  await make(o, LB, LB, "comet-b", "Mine, B.", { kind: "pocket-comet" });
  await countIn(o, "pocket-comet", 3);
  const before = o.acts.length;
  for (let i = 0; i < 3; i++) {
    const r = await callKinds("consume", { kind: "pocket-comet" }, KEY(LB), LB, o.deps);
    assert.equal(r.thing, undefined, `eat ${i + 1}: a counted one, no named thing`);
    assert.equal(r.draw, undefined, "no draw is made");
  }
  const eats = o.acts.slice(before);
  assert.deepEqual(eats.map((a) => a.action), [UNIT_ACTION.consume, UNIT_ACTION.consume, UNIT_ACTION.consume]);
  assert.equal(eats.some((a) => a.action === CONSUME_FACE), false, "no named thing was eaten");
  assert.ok(stillHeld(o, `${LB}/comet-a`) && stillHeld(o, `${LB}/comet-b`), "both named ones are still in hand");
});

test("consume { kind } with only named ones of the kind in hand is refused, naming them, and nothing is eaten", async () => {
  const o = office();
  await make(o, LB, LB, "comet-b", "Mine, B.", { kind: "pocket-comet" });
  await make(o, LB, LB, "comet-a", "Mine, A.", { kind: "pocket-comet" });
  const before = o.acts.length;
  await assert.rejects(callKinds("consume", { kind: "pocket-comet" }, KEY(LB), LB, o.deps), (e) =>
    e.code === 409 && /eat which pocket-comet\? the 2 in your hands have names/.test(e.defect)
    && /never a named thing by chance/.test(e.hint) && /consume \{ thing: "little-bird\/comet-a" \}/.test(e.hint)
    && /Nothing was changed/.test(e.hint) && JSON.stringify(e.things) === JSON.stringify([`${LB}/comet-a`, `${LB}/comet-b`]));
  assert.equal(o.acts.length, before, "nothing was written");
  // by its name, it is eaten as before
  const r = await callKinds("consume", { thing: `${LB}/comet-a` }, KEY(LB), LB, o.deps);
  assert.equal(r.thing, `${LB}/comet-a`);
  assert.ok(stillHeld(o, `${LB}/comet-b`));
});

test("one named one alone is not eaten by kind either: the refusal says it has a name", async () => {
  const o = office();
  await make(o, LB, LB, "prize-bottle", "A prize bottle, kept on purpose.", { kind: "consumable" });
  await assert.rejects(callKinds("consume", { kind: "consumable" }, KEY(LB), LB, o.deps), (e) =>
    e.code === 409 && /the one in your hands has a name/.test(e.defect) && /consume \{ thing: "little-bird\/prize-bottle" \}/.test(e.hint));
  assert.ok(stillHeld(o, `${LB}/prize-bottle`));
});

test("the prize bottle: one nameless unit and one named bottle, eaten by kind (and with no kind named), never the bottle", async () => {
  // run the same shape across many draws' worth of ordinals: before, about half of them ate the bottle
  for (const omit of [false, true]) for (const blankFirst of [false, true]) {
    for (let round = 0; round < 12; round++) {
      const o = office();
      for (let pad = 0; pad < round; pad++) await countIn(o, "thing", 1); // moves the draw's ordinal (its seed), not what is edible
      if (blankFirst) await countIn(o, "consumable", 1); // both orders: the blank made before the bottle, and after it
      await make(o, LB, LB, "prize-bottle", "A prize bottle, kept on purpose.", { kind: "consumable" });
      if (!blankFirst) await countIn(o, "consumable", 1);
      const r = await callKinds("consume", omit ? {} : { kind: "consumable" }, KEY(LB), LB, o.deps);
      assert.equal(r.thing, undefined, `round ${round}${omit ? ", no kind named" : ""}: the nameless one is eaten`);
      assert.equal(r.kind, "consumable");
      assert.ok(stillHeld(o, `${LB}/prize-bottle`), `round ${round}: the bottle is kept`);
      await assert.rejects(callKinds("consume", omit ? {} : { kind: "consumable" }, KEY(LB), LB, o.deps), (e) => e.code === 409 && /has a name/.test(e.defect));
      assert.ok(stillHeld(o, `${LB}/prize-bottle`));
    }
  }
});

test("a kind of candy beside a named thing of another kind: the kind named is eaten, and the named one is untouched", async () => {
  const o = office();
  await make(o, LB, LB, "prize-bottle", "A prize bottle, kept on purpose.", { kind: "consumable" });
  await countIn(o, "pocket-comet", 1);
  const r = await callKinds("consume", { kind: "pocket-comet" }, KEY(LB), LB, o.deps);
  assert.deepEqual([r.kind, r.thing], ["pocket-comet", undefined]);
  // with two kinds in hand and none named, the door still asks which kind, as it did
  await countIn(o, "pocket-comet", 1);
  await assert.rejects(callKinds("consume", {}, KEY(LB), LB, o.deps), (e) => e.code === 409 && /consume which kind\?/.test(e.defect));
  assert.ok(stillHeld(o, `${LB}/prize-bottle`));
});

// ── THE RECORD THE READERS SHARE ────────────────────────────────────────────

test("the store's reader: a make is a hold row (held), a consume ends it (detach); the frozen faces are unchanged", () => {
  // WLD-138 B (Wright 2026-11-04T16:00:21Z): `put-back`, the one restoration face; POS-992 (Wright 2026-11-11 14:47Z): `withdraw`, its maker's end of a thing made in hand
  assert.deepEqual(ATTACHMENT_ACTIONS, ["legacy:attachment", "give", "drop", "take", "make", "consume", "set-down", "put-back", "withdraw"]);
  const at = "2026-10-23T05:00:00.000Z";
  const m = attachmentRowOf({ id: 7, at, actor: LB, action: "make", payload: { thing: `${LB}/t`, holder: `${LB}/bag`, policy: "cascade", made: { id: `${LB}/t` } } });
  assert.deepEqual([m.era, m.row.entity, m.row.target, m.row.policy], ["live", `${LB}/bag`, `${LB}/t`, "cascade"]);
  const c = attachmentRowOf({ id: 8, at, actor: LB, action: "consume", payload: { thing: `${LB}/t`, holder: null, policy: "detach", consumed: true } });
  assert.deepEqual([c.row.entity, c.row.policy], [LB, "detach"]);
  assert.equal(attachmentRowOf({ id: 9, at, actor: LB, action: "make", payload: {} }).refused, true, "a make naming no thing is refused, as a give is");
});

test("the overlay: a held made mark is laid in with held_by and no place; an eaten one, or one canon holds, is not", () => {
  const made = new Map([[`${LB}/a`, { id: `${LB}/a`, by: LB, kind: "thing", body: "a" }], [`${LB}/b`, { id: `${LB}/b`, by: LB, kind: "thing", body: "b" }],
    [`${LB}/c`, { id: `${LB}/c`, by: LB, kind: "thing", body: "c" }]]);
  const attachments = [
    { entity: LB, target: `${LB}/a`, policy: "cascade", born_at: "2026-10-23T05:00:00Z" },
    { entity: LB, target: `${LB}/b`, policy: "cascade", born_at: "2026-10-23T05:00:01Z" },
    { entity: LB, target: `${LB}/b`, policy: "detach", born_at: "2026-10-23T05:00:02Z" },
    { entity: LB, target: `${LB}/c`, policy: "cascade", born_at: "2026-10-23T05:00:03Z" },
  ];
  const view = viewOf({ record: { attachments, made } });
  const canon = [{ id: `${LB}/c`, by: LB, kind: "thing", at: { x: 1, y: 1 } }];
  assert.deepEqual(heldMadeMarks(view, canon).map((m) => [m.id, m[HELD_BY]]), [[`${LB}/a`, LB]]);
  const w = unplaceHeld({ marks: canon }, view);
  assert.deepEqual(w.marks.map((m) => m.id).sort(), [`${LB}/a`, `${LB}/c`]);
  assert.equal(unplaceHeld({ marks: [] }, viewOf({ record: { attachments: [] } })).marks.length, 0, "no made record: nothing laid in");
});

test("a thing made in hand names its maker's handle for its household, never the account the key is signed in with", () => {
  const made = madeRecordOf({ by: LB, slug: "a", kind: "thing", body: "a", household: "an-account-name" });
  const attachments = [{ entity: LB, target: made.id, policy: "cascade", born_at: "2026-10-23T05:00:00Z" }];
  const [held] = unplaceHeld({ marks: [] }, viewOf({ record: { attachments, made: new Map([[made.id, made]]) } })).marks;
  assert.equal(held.household, LB);
  assert.equal(made.household, "an-account-name", "the record is as it was written");
});

test("the fold keeps every make, eaten or not, and only a make whose record names its own id", () => {
  const rows = [
    { seq: 1, action: "make", object: `${LB}/a`, payload: { thing: `${LB}/a`, made: { id: `${LB}/a`, kind: "thing" } } },
    { seq: 2, action: "consume", object: `${LB}/a`, payload: { thing: `${LB}/a`, consumed: true } },
    { seq: 3, action: "make", object: `${LB}/b`, payload: { thing: `${LB}/b`, made: { id: `${LB}/other`, kind: "thing" } } },
    { seq: 4, action: "give", object: `${LB}/c`, payload: { thing: `${LB}/c`, made: { id: `${LB}/c` } } },
  ];
  assert.deepEqual([...foldMade(rows).keys()], [`${LB}/a`]);
  const base = foldMade(rows.slice(0, 1));
  assert.deepEqual([...foldMade([{ seq: 5, action: "make", object: `${LB}/d`, payload: { made: { id: `${LB}/d` } } }], base).keys()], [`${LB}/a`, `${LB}/d`]);
  assert.equal(base.size, 1, "the base is copied, never mutated");
});

test("the kept hold record carries the made record through its base and its window", async () => {
  const holding = [];
  let top = 0;
  const keeper = holdRecordKeeper({ readTop: async () => top, readHolding: async ({ afterId = null } = {}) => holding.filter((r) => afterId == null || r.seq > afterId),
    readAttachments: async () => [], width: 1 });
  const add = (slug) => { top += 1; holding.push({ seq: top, action: "make", object: `${LB}/${slug}`, payload: { thing: `${LB}/${slug}`, made: { id: `${LB}/${slug}` } } }); };
  add("a"); add("b");
  assert.deepEqual([...(await keeper.now()).made.keys()].sort(), [`${LB}/a`, `${LB}/b`]);
  add("c"); add("d"); add("e");
  assert.deepEqual([...(await keeper.now()).made.keys()].sort(), ["a", "b", "c", "d", "e"].map((s) => `${LB}/${s}`), "the window moved into the base and nothing was lost");
});

test("ownership: a make into an open holder is its maker's put-in, so a draw from it passes ownership (the candy bowl's rule)", () => {
  const bag = `${LB}/raffle-bag`, t = `${LB}/ticket-1`;
  const events = ownershipEvents([
    { seq: 1, actor: LB, action: "make", object: t, payload: { thing: t, holder: bag, policy: "cascade" } },
  ]);
  const owners = foldOwners(events, { houseOf: (h) => `hh:${h}` });
  assert.deepEqual(owners.get(t).putIn, { holder: bag, by: LB });
  assert.equal(takeOwns(owners.get(t), { from: bag, actor: FIVE, open: true, houseOf: (h) => `hh:${h}` }), true);
});

test("the words: a taken name says it is taken for good, and the record is the made mark whole", () => {
  assert.match(madeIdTaken(`${LB}/x`).hint, /keeps its name forever, eaten or not/);
  assert.deepEqual(madeRecordOf({ by: LB, slug: "bag", kind: "thing", body: " A bag. ", holderFields: { holder: true, capacity: 10 } }),
    { id: `${LB}/bag`, by: LB, slug: "bag", kind: "thing", body: "A bag.", holder: true, capacity: 10 });
});

test("the can-matrix teaches only what works: its maker is offered a set-down of a thing made in hand (never of a candy, never to another), and a consumable one offers consume", async () => {
  const { usablePairs } = await import("../src/usable-verbs.mjs");
  const id = `${LB}/sweet`, plain = `${LB}/pebble`;
  const made = new Map([[id, { id, by: LB, kind: "pocket-comet", body: "a sweet" }], [plain, { id: plain, by: LB, kind: "thing", body: "a pebble" }]]);
  const attachments = [{ entity: LB, target: id, policy: "cascade", born_at: "2026-10-23T05:00:00Z" }, { entity: LB, target: plain, policy: "cascade", born_at: "2026-10-23T05:00:01Z" }];
  const marks = [...made.values()].map((m) => ({ ...m, [HELD_BY]: LB }));
  const verbs = (over = {}) => usablePairs({ actor: LB, here: { x: 0, y: 0 }, marks, fold: foldUnits([]), attachments, view: VIEW, made, ...over }).map((p) => p.verb);
  assert.equal(verbs().includes("drop"), true, "the maker's own pebble is set down (part 2)");
  const sweetOnly = { made: new Map([[id, made.get(id)]]), attachments: attachments.slice(0, 1), marks: marks.slice(0, 1) };
  assert.equal(verbs(sweetOnly).includes("drop"), false, "a candy made in hand is never set down");
  const another = new Map([[plain, { ...made.get(plain), by: FIVE }]]);
  assert.equal(verbs({ made: another, attachments: attachments.slice(1), marks: marks.slice(1) }).includes("drop"), false, "another's thing in your hands is its maker's house's to set down");
  assert.equal(verbs().includes("consume"), true, "the made sweet is eaten by consume");
  assert.equal(verbs({ made: new Map([[plain, made.get(plain)]]), attachments: attachments.slice(1), marks: marks.slice(1) }).includes("consume"), false, "a made pebble is not eaten");
  assert.equal(verbs({ made: null }).includes("drop"), true, "without the made record, a held thing offers its set-down as before");
});

// ── PART 2 OF 2: SETTING ONE DOWN (POS-766/e; P2-a..e) ──────────────────────

test("part 2 · the made record lets a set-down thing go: from its set-down act it is its maker's draft, not a thing made in hand", () => {
  const rows = [
    { seq: 1, action: MAKE_FACE, object: `${LB}/a`, payload: { thing: `${LB}/a`, made: { id: `${LB}/a`, kind: "thing" } } },
    { seq: 2, action: MAKE_FACE, object: `${LB}/b`, payload: { thing: `${LB}/b`, made: { id: `${LB}/b`, kind: "thing" } } },
    { seq: 3, action: SET_DOWN_FACE, object: `${LB}/a`, payload: { thing: `${LB}/a`, policy: "detach" } },
  ];
  assert.deepEqual([...foldMade(rows).keys()], [`${LB}/b`]);
  assert.deepEqual([...foldMade(rows.slice(2), foldMade(rows.slice(0, 2))).keys()], [`${LB}/b`], "a set-down in the window lets go of a make in the base");
  assert.deepEqual(ATTACHMENT_ACTIONS.slice(-3), [SET_DOWN_FACE, "put-back", "withdraw"], "the set-down, its one restoration (WLD-138 B), and its maker's withdrawal (POS-992)");
  // a withdrawal, unlike a set-down, does not let the name go: the make stays in the made record for good (POS-992)
  assert.deepEqual([...foldMade([...rows.slice(1, 2), { seq: 4, action: "withdraw", object: `${LB}/b`, payload: { thing: `${LB}/b`, policy: "detach" } }]).keys()], [`${LB}/b`]);
  const at = "2026-10-23T06:00:00.000Z";
  const row = attachmentRowOf({ id: 9, at, actor: LB, action: SET_DOWN_FACE, payload: { thing: `${LB}/a`, holder: null, policy: "detach" } });
  assert.deepEqual([row.row.entity, row.row.policy], [LB, "detach"], "the holding ends, with no place on the hold row");
});

test("part 2 · the leave door's narrow read asks for set-downs too, so a set-down name is its draft's, and the draft rules apply", async () => {
  const { madeNamesRead, madeNamesParams } = await import("../src/named-making.mjs");
  assert.deepEqual(madeNamesParams(["a/b"])[1], [MAKE_FACE, SET_DOWN_FACE, "put-back"], "and put-backs (WLD-138 B), which take a set-down name back");
  const rows = [{ id: 1, action: MAKE_FACE, object: "a/b", payload: { thing: "a/b", made: { id: "a/b", kind: "thing" } } }, { id: 2, action: SET_DOWN_FACE, object: "a/b", payload: { thing: "a/b" } }];
  const r = await madeNamesRead({ ids: ["a/b"], edgeOn: () => true, query: async (sql, params) => rows.filter((x) => params[1].includes(x.action)) });
  assert.equal(r.made.has("a/b"), false);
});

test("part 2 · the draft a set-down files: the made mark whole, by its maker, where the dropper stands, 1×1; put forward free on the maker's ground, left for the stake on the commons", () => {
  const made = madeRecordOf({ by: LB, slug: "lantern", kind: "thing", body: "A paper lantern.", holderFields: { holder: true, capacity: 4 }, household: "hh:lb", date: "2026-10-23" });
  const free = setDownDraftOf(made, { at: { x: 12, y: -3, extra: 1 }, free: true });
  assert.deepEqual(free, { slug: "lantern", kind: "thing", body: "A paper lantern.", holder: true, capacity: 4, by: LB, at: { x: 12, y: -3 }, extent: { w: 1, h: 1 }, stamps: 0 });
  const commons = setDownDraftOf(made, { at: { x: 12, y: -3 }, free: false });
  assert.equal("stamps" in commons, false, "on the commons it is left a draft, and the dropper's stamp is staked behind it after");
  assert.deepEqual(SET_DOWN_EXTENT, { w: 1, h: 1 });
  assert.match(setDownWords({ id: `${LB}/lantern`, maker: LB, stake: "staked" }), /with your stamp behind it: it publishes at the next settlement/);
  assert.match(setDownWords({ id: `${LB}/lantern`, maker: LB, stake: "free" }), /on its own ground, free/);
  assert.match(setDownWords({ id: `${LB}/lantern`, maker: LB, stake: "bounced" }), /but the stamp did not land/);
});

test("part 2 · the refusals say what can be done instead", () => {
  const a = setDownNotByMaker(`${LB}/x`, LB);
  assert.equal(a.code, 403);
  assert.match(a.hint, /Give it back to its maker's house to set down, or keep, give or eat it/);
  assert.ok(setDownCandy(`${LB}/c`, "pocket-comet").hint.includes(`eat it (consume { thing: "${LB}/c" }), give it, or give it into a bowl`));
});

test("#759 review C · a holder's room: making a named thing past its capacity is refused whole, nothing made", async () => {
  const o = office();
  const bag = `${LB}/small-bag`;
  await make(o, LB, LB, "small-bag", "A bag with room for two.", { holder: { holder: true, capacity: 2 } });
  await make(o, LB, bag, "slip-1", "Slip one.");
  await make(o, LB, bag, "slip-2", "Slip two.");
  const before = o.acts.length;
  await assert.rejects(make(o, LB, bag, "slip-3", "Slip three."), (e) => e.code === 409 && /has room for 0, not 1/.test(e.defect));
  assert.equal(o.acts.length, before, "nothing made");
  assert.equal(o.holdRows().filter((x) => x.entity === bag).length, 2);
});

test("#759 review A · the made names fail closed: an unread record is a refusal, never 'no such name'; where no hold record is kept, nothing was made", async () => {
  const { madeNamesRead, madeNamesUnread, MADE_NAMES_SQL, madeNamesParams } = await import("../src/named-making.mjs");
  const never = async () => { throw new Error("never asked"); };
  assert.deepEqual(await madeNamesRead({ ids: ["a/b"], edgeOn: () => false, query: never }), { made: new Map() });
  assert.deepEqual(await madeNamesRead({ ids: [], edgeOn: () => true, query: never }), { made: new Map() }, "no name, no read");
  let asked = null;
  const r = await madeNamesRead({ ids: ["a/b", "a/b", null], edgeOn: () => true, query: async (sql, params) => { asked = [sql, params];
    return [{ id: 7, action: "make", object: "a/b", payload: { thing: "a/b", made: { id: "a/b", kind: "thing" } } }]; } });
  assert.deepEqual([...r.made.keys()], ["a/b"]);
  assert.deepEqual(asked, [MADE_NAMES_SQL, madeNamesParams(["a/b"])]);
  assert.match((await madeNamesRead({ ids: ["a/b"], edgeOn: () => true, query: async () => { throw new Error("connection refused"); } })).unread, /the record did not answer/);
  assert.equal((await madeNamesRead({ ids: ["a/b"], edgeOn: () => true, query: async () => { throw new Error("x"); }, reasonOf: () => "said by the caller" })).unread, "said by the caller");
  assert.match((await madeNamesRead({ ids: ["a/b"], edgeOn: () => true, query: async () => null })).unread, /not pointed at the record/);
  const u = madeNamesUnread("the record could not be reached");
  assert.equal(u.code, 503);
  assert.match(u.hint, /nothing was written/);
});

test("#760 review 2 · a strand (set-down failed AND its draft not withdrawn) is said twice: one ESCALATION line, and the strands file the ops door reads", async () => {
  const { recordStrand, readStrands } = await import("../src/set-down-strands.mjs");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const file = join(mkdtempSync(join(tmpdir(), "strands-")), "set-down-strands.json");
  const lines = [];
  assert.deepEqual(readStrands({ file }), { strands: [], last_strand_at: null });
  recordStrand({ thing: `${LB}/a`, maker: LB, actor: LB, why: "the record did not answer", undo: "the withdraw door refused" }, { file, now: new Date("2026-10-23T07:00:00Z"), log: (l) => lines.push(l) });
  recordStrand({ thing: `${LB}/b`, maker: LB, actor: LB, why: "x", undo: "y" }, { file, now: new Date("2026-10-23T07:05:00Z"), log: (l) => lines.push(l) });
  const r = readStrands({ file });
  assert.deepEqual(r.strands.map((s) => s.thing), [`${LB}/b`, `${LB}/a`], "newest first");
  assert.equal(r.last_strand_at, "2026-10-23T07:05:00.000Z");
  assert.match(lines[0], /^\[office\] ESCALATION set-down stranded: little-bird\/a .* both in hand and a draft/);
  assert.match(lines[0], /Recorded in /);
});
