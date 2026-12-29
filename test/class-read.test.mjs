// class-read.test.mjs — explain climbs the class (POS-659).
//
// One crafted class layer, written in each form the law allows, and the reader
// held to the brief:
//
//   C1  the climb on a deep chain: candy → consumable → thing → mark →
//       postmark-node, every step answered in the same shape, and the pointer
//       names the class and the two above it, never the root
//   C2  a makers-false class (parcel): false on parcel itself, true inherited
//       by candy from thing, the root's false never reaching past a true; and
//       the same answers whether makers is an inline dial or a property node
//   C3  the property rung and the label rung read the same way: one class
//       written three ways (inline dials, today's `kind: predicated` children,
//       part 2's `kind: property` nodes) answers the same name, tier and
//       default; a property's own children ride beneath it; a sovereign one is
//       open to the maker; a subclass standing under its class is no property
//   C4  afforded actions: who, where, the effect quoted from the residue class,
//       and the residue's `requires` as the condition, read by the grant reader
//       so explain's actions are the act cards' for the same class
//   C5  the world door: explain: "<class>" by slug and by full id, a read path
//       still answering first, an unknown name bounced with the nearest classes
//   C6  the pointer on a mark read (markPointer): class field, then kind, then
//       mark; a class node points at itself
//   C6b a failing statement throws to the door (an empty answer would read as
//       "no such class"); putting a catch back in `ask` reds it
//   C10 an act's name explains the act (postmark#5776): by the name it is offered
//       under, never by the name of the class it leaves behind only; an act and
//       class of one name answer as before; a candy that shares an act's name
//       does not answer for it, and still opens by its full id
//   C7  every statement this module registers is its SQL, row for row, over the
//       fixture (the census in world-graph-db.test.mjs holds them over the
//       blessed world too)
//
// The pointer on investigate itself (a resident through the world door) rides
// test/world-read-shape.test.mjs § PR-4, which has the hydrated rig.
//
// Run: node --test test/class-read.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

process.env.WORLD_APEX = "1";
const { withNoWorld, withWorld, writeFixtureDb } = await import("./helpers/world-rows.mjs");
const { graphDb, twinnedStatements } = await import("../src/world-graph-db.mjs");
const cr = await import("../src/class-read.mjs");
const { worldApex, gatherActions } = await import("../src/world-apex.mjs");

const WORKS = "WORLD/marks/let-there-be-light/the-town-centre/the-keeping-works/postmark-node";
let seq = 0;
const node = (id, props, { subkind = "class", tier = "constitution", by = "the-town" } = {}) => ({
  id, kind: "mark", subkind, tier, by, at_x: null, at_y: null, extent_w: null, extent_h: null,
  props: JSON.stringify(props),
});
const klass = (name, { extends: up = null, dials = {}, body = `the ${name} class`, actions = null, requires = null } = {}) =>
  node(`the-town/${name}`, { class: name, extends: up, dials, body, in_works: true, path: `${WORKS}/${name}`,
    ...(actions ? { actions } : {}), ...(requires ? { requires } : {}) });
const describes = (src, dst) => ({ seq: ++seq, src, dst, type: "describes", props: null, born_at: null });
const predicated = (id, slot, value, body, tier = "constitution") => node(id, { slot, value, body, path: `${WORKS}/${id}` }, { subkind: "predicated", tier });
const property = (id, name, dflt, body, tier = "constitution") => node(id, { name, default: dflt, body, path: `${WORKS}/${id}` }, { subkind: "property", tier });

/**
 * The class layer. `form` picks how makers and thing's three properties are
 * written: "label" (inline dials), "predicated" (today's children) or
 * "property" (part 2's nodes).
 */
function layer(form) {
  seq = 0;
  const dialsFor = (pairs) => (form === "label" ? pairs : {});
  const nodes = [
    klass("postmark-node", { dials: dialsFor({ makers: false }), body: "Every node is a postmark-node." }),
    klass("mark", { extends: "postmark-node", body: "A mark is a signed claim on the world." }),
    klass("thing", { extends: "mark", body: "A thing is made, held or set down.",
      dials: dialsFor({ makers: true, carry_cap: 24, take_requires_welcome: false }) }),
    klass("consumable", { extends: "thing", body: "A consumable is used up when consumed." }),
    klass("candy", { extends: "consumable", body: "Candy is a consumable sweet." }),
    klass("parcel", { extends: "mark", dials: dialsFor({ makers: false, extent_m: 25 }), body: "A parcel is sovereign ground." }),
    klass("entity", { extends: "postmark-node", body: "An entity acts." }),
    // the article goes by the sound: a unit, an hour
    klass("unit", { extends: "mark" }), klass("widget", { extends: "unit" }),
    // a town constitution class standing OUTSIDE the Keeping Works is an instance's spelling, not a class
    node("the-town/stray-class", { class: "stray", body: "not in the works", in_works: false, path: "WORLD/marks/elsewhere/stray" }),
    klass("resident", { extends: "entity", body: "A household's living voice.",
      actions: [{ action: "say", residue: "the-town/say" }, { action: "strike", residue: "the-town/strike" },
        { action: "walk", for: "human", scope: "own-ground", residue: "the-town/depart" }, { action: "wave", residue: "the-town/no-such-residue" }] }),
    klass("say", { body: "Say is the speaking verb." }),
    klass("depart", { body: "A departure is one line written when you set out." }),
    klass("strike", { body: "A strike is a blow in an encounter.", requires: { within_class: "portal-ground", phase: "spent" } }),
    // an instance of candy, a sited plain mark and a parcel instance (kind names the class)
    node("kai/a-gloamcap", { class: "candy", body: "a candy" }, { subkind: "sited", tier: "resident", by: "kai" }),
    node("kai/a-plain-mark", { body: "here" }, { subkind: "sited", tier: "resident", by: "kai" }),
    node("kai/the-parcel", { body: "kai's ground" }, { subkind: "parcel", tier: "resident", by: "kai" }),
  ];
  const edges = [
    // the directory nests a subclass under its class by describes too: never a property
    describes("the-town/thing", "the-town/consumable"),
  ];
  const child = (cls, n) => { nodes.push(n); edges.push(describes(cls, n.id)); };
  if (form === "predicated") {
    child("the-town/postmark-node", predicated("the-town/makers-root", "makers", "false", "Nothing is anyone's to make unless a class says so."));
    child("the-town/thing", predicated("the-town/makers-thing", "makers", "true", "A resident may make a thing."));
    child("the-town/thing", predicated("the-town/carry-cap", "carry_cap", 24, "A resident carries at most 24."));
    child("the-town/thing", predicated("the-town/take-welcome", "take_requires_welcome", "false", "A take needs no welcome."));
    child("the-town/parcel", predicated("the-town/makers-parcel", "makers", "false", "Nothing you control mints."));
  }
  if (form === "property") {
    child("the-town/postmark-node", property("the-town/makers-root", "makers", false, "Nothing is anyone's to make unless a class says so."));
    child("the-town/thing", property("the-town/makers-thing", "makers", true, "A resident may make a thing."));
    child("the-town/thing", property("the-town/carry-cap", "carry_cap", 24, "A resident carries at most 24."));
    child("the-town/thing", property("the-town/take-welcome", "take_requires_welcome", false, "A take needs no welcome."));
    child("the-town/parcel", property("the-town/makers-parcel", "makers", "false", "Nothing you control mints."));
    // a sovereign property with constitution children of its own (classes.md § `holder`)
    child("the-town/thing", property("the-town/capacity", "capacity", 30, "How many it can hold.", "sovereign"));
    child("the-town/capacity", property("the-town/capacity-min", "min", 1, "At least one."));
    child("the-town/capacity", property("the-town/capacity-max", "max", 120, "At most 120."));
  }
  if (form === "label") nodes.push(klass("extent-free", { extends: "mark" })); // a class with nothing to say of its own
  return { meta: [], nodes, edges, events: [], geometryVersions: [], lintFindings: [] };
}

const FORMS = ["label", "predicated", "property"];
const dbOf = (form) => graphDb(layer(form));

test("C1: the climb on a deep chain: each step up is the same move, and the pointer stops above the root", () => {
  const db = dbOf("label");
  const candy = cr.explainClass(db, "candy");
  assert.equal(candy.class, "the-town/candy");
  assert.equal(candy.what, "Candy is a consumable sweet.");
  assert.deepEqual(candy.extends.map((c) => c.class), ["consumable", "thing", "mark", "postmark-node"]);
  assert.deepEqual(candy.extends.map((c) => c.explain), ['explain: "consumable"', 'explain: "thing"', 'explain: "mark"', 'explain: "postmark-node"']);
  assert.match(candy.deeper, /^explain: "consumable"/);
  // every rung answers in the one shape, and each rung's own extends is the rest of the chain
  const keys = Object.keys(candy);
  for (const [i, step] of candy.extends.entries()) {
    const up = cr.explainClass(db, step.class);
    assert.deepEqual(Object.keys(up), keys, `${step.class} answers in candy's shape`);
    assert.deepEqual(up.extends.map((c) => c.class), candy.extends.slice(i + 1).map((c) => c.class), `${step.class} climbs the rest`);
  }
  assert.match(cr.explainClass(db, "postmark-node").deeper, /root/);
  assert.equal(cr.classPointer(db, "candy"), 'kind: candy · a consumable · a thing — explain: "candy"', "the law's own example");
  assert.equal(cr.classPointer(db, "thing"), 'kind: thing · a mark — explain: "thing"');
  assert.equal(cr.classPointer(db, "resident"), 'kind: resident · an entity — explain: "resident"');
  assert.equal(cr.classPointer(db, "no-such-class"), null);
});

test("C1c: a class lists its kinds, the classes under it by name (POS-692: candy's kinds are found here)", () => {
  for (const form of FORMS) {
    const db = dbOf(form);
    assert.deepEqual(cr.explainClass(db, "consumable").kinds, ["candy"], `${form}: candy is a kind of consumable`);
    assert.deepEqual(cr.explainClass(db, "unit").kinds, ["widget"]);
    assert.deepEqual(cr.explainClass(db, "candy").kinds, [], "a class with nothing under it lists none, and still answers the key");
    assert.ok(cr.explainClass(db, "mark").kinds.includes("thing") && !cr.explainClass(db, "mark").kinds.includes("consumable"), "only the classes directly under it");
  }
});

test("C1b: a chain that loops or names an unknown class stops there, and says no more than the record", () => {
  const t = layer("label");
  t.nodes.push(klass("loop-a", { extends: "loop-b" }), klass("loop-b", { extends: "loop-a" }), klass("orphan", { extends: "nothing-declares-me" }));
  const db = graphDb(t);
  assert.deepEqual(cr.explainClass(db, "loop-a").extends.map((c) => c.class), ["loop-b"]);
  assert.deepEqual(cr.explainClass(db, "orphan").extends, []);
});

test("C2: makers: parcel is false, candy inherits thing's true, and both forms answer the same", () => {
  for (const form of FORMS) {
    const db = dbOf(form);
    assert.deepEqual(cr.explainClass(db, "parcel").makers, { value: false, from: "the-town/parcel" }, `${form}: parcel declares its own false`);
    assert.deepEqual(cr.explainClass(db, "candy").makers, { value: true, from: "the-town/thing", inherited: true }, `${form}: candy inherits thing's true`);
    assert.deepEqual(cr.explainClass(db, "mark").makers, { value: false, from: "the-town/postmark-node", inherited: true }, `${form}: mark inherits the root's false`);
    assert.deepEqual(cr.explainClass(db, "resident").makers, { value: false, from: "the-town/postmark-node", inherited: true }, `${form}: a resident is the town's alone`);
  }
});

test("C2b: a chain that declares no makers says so, and never answers from code", () => {
  const t = layer("label");
  for (const n of t.nodes) { const p = JSON.parse(n.props); if (p.dials) delete p.dials.makers; n.props = JSON.stringify(p); }
  const m = cr.explainClass(graphDb(t), "parcel").makers;
  assert.equal(m.value, null);
  assert.equal(m.from, null);
  assert.match(m.note, /^not declared on this chain yet/, "the settled words (POS-659 gap 3)");
});

test("C3: the property rung and the label rung read the same way", () => {
  const strip = (ps) => ps.filter((p) => p.name !== "capacity").map(({ name, tier, default: d }) => ({ name, tier, default: String(d) }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const thing = Object.fromEntries(FORMS.map((f) => [f, cr.explainClass(dbOf(f), "thing")]));
  assert.deepEqual(strip(thing.label.properties), [
    { name: "carry_cap", tier: "constitution", default: "24" },
    { name: "makers", tier: "constitution", default: "true" },
    { name: "take_requires_welcome", tier: "constitution", default: "false" },
  ]);
  assert.deepEqual(strip(thing.predicated.properties), strip(thing.label.properties), "today's predicated children read as the dials do");
  assert.deepEqual(strip(thing.property.properties), strip(thing.label.properties), "part 2's property nodes read as the dials do");
  assert.ok(thing.label.properties.every((p) => p.form === "label"));
  assert.ok(thing.property.properties.every((p) => p.form === "property"));
  assert.ok(thing.property.properties.find((p) => p.name === "carry_cap").body.length > 0, "the property rung carries its body");
  // a property's own children, and the slot it leaves to the maker
  const cap = thing.property.properties.find((p) => p.name === "capacity");
  assert.deepEqual({ tier: cap.tier, default: cap.default }, { tier: "sovereign", default: 30 });
  assert.deepEqual(cap.children.map((c) => [c.name, c.tier, c.default]), [["min", "constitution", 1], ["max", "constitution", 120]]);
  assert.deepEqual(thing.property.open, ["capacity"]);
  assert.deepEqual(thing.label.open, []);
  // the subclass standing under thing by describes is no property of it
  for (const f of FORMS) assert.ok(!thing[f].properties.some((p) => p.id === "the-town/consumable"), `${f}: consumable is a subclass, not a property`);
});

test("C3b: where one name stands in both forms, the property rung wins", () => {
  const t = layer("property");
  const thing = t.nodes.find((n) => n.id === "the-town/thing");
  thing.props = JSON.stringify({ ...JSON.parse(thing.props), dials: { carry_cap: 99, extra_dial: 3 } });
  const ps = cr.explainClass(graphDb(t), "thing").properties;
  assert.deepEqual(ps.filter((p) => p.name === "carry_cap").map((p) => [p.default, p.form]), [[24, "property"]]);
  assert.deepEqual(ps.filter((p) => p.name === "extra_dial").map((p) => [p.default, p.form]), [[3, "label"]]);
});

test("C4: afforded actions: who, where, the effect quoted from the residue, and its conditions", () => {
  const acts = cr.explainClass(dbOf("label"), "resident").actions;
  assert.deepEqual(acts.map((a) => a.action), ["say", "strike", "walk", "wave"]);
  const [say, strike, walk, wave] = acts;
  assert.deepEqual(say, { action: "say", who: "resident", where: "unscoped", effect: "Say is the speaking verb.", effect_from: "the-town/say", conditions: null });
  assert.equal(strike.conditions, "within a portal-ground, while it is spent");
  assert.deepEqual(strike.requires, { within_class: "portal-ground", phase: "spent" });
  assert.deepEqual([walk.who, walk.where], ["human", "own-ground"]);
  assert.deepEqual([wave.effect, wave.residue_unresolved], ["", "the-town/no-such-residue"], "a residue nothing declares is said, never papered over");
  assert.deepEqual(cr.explainClass(dbOf("label"), "candy").actions, [], "a class declaring none answers none");
});

test("C4b: explain's actions are the act cards' for the same class: the same verbs, the same quote, the same residue", () => {
  for (const form of FORMS) {
    const db = dbOf(form);
    const cards = gatherActions(db, { spineIds: ["the-town/resident"] }).entries.filter((e) => e.from === "the-town/resident");
    const explained = cr.explainClass(db, "resident").actions;
    assert.ok(cards.length >= 4, `${form}: the act cards read the class (${cards.length})`);
    assert.deepEqual(explained.map((a) => [a.action, a.effect, a.effect_from ?? null, a.residue_unresolved ?? null]),
      cards.map((c) => [c.action, c.blurb, c.blurb_from ?? null, c.residue_unresolved ?? null]), `${form}: one class, one reading`);
  }
});

// LAW (LOGOS/classes.md § Property and predicate, ruled 2026-10-16): the meta-class "gives class-nodes and properties their
// bodies, uncapped, so the 150-character cap stays on residents' marks and never binds law text". The leave-mark class has
// had two paragraphs since WLD-196, and its card ended "any standing.\n\nIts fo".
test("C4c: a card quotes a class's first paragraph whole, and never ends inside a word", () => {
  const quoted = (body) => {
    const t = layer("label");
    const say = t.nodes.find((n) => n.id === "the-town/say");
    say.props = JSON.stringify({ ...JSON.parse(say.props), body });
    const db = graphDb(t);
    const card = gatherActions(db, { spineIds: ["the-town/resident"] }).entries.find((e) => e.action === "say").blurb;
    assert.equal(cr.explainClass(db, "resident").actions.find((a) => a.action === "say").effect, card, "explain: and the card quote the same words");
    return card;
  };
  const first = "Leave-mark is the claiming verb — its leaving is a mark: a positioned claim that stands where you stood, judged at the save like any standing.";
  assert.equal(quoted(`${first}\n\nIts footprint holds to the same limit as every mark.`), first);
  assert.equal(quoted(`${first}\r\n\r\nIts footprint holds to the same limit as every mark.`), first, "a CRLF body reads the same");
  assert.equal(quoted("Say is the speaking verb."), "Say is the speaking verb.", "a short body is quoted as it stands");
  assert.equal(quoted("x".repeat(150)), "x".repeat(150), "150 characters still fit");
  const long = "A mark is one claim on the world, signed by the hand that left it — geometry decides where it nests, Settlement decides whether it stands. No size cap is set on a resident's common-ground mark for now.";
  assert.equal(quoted(long), "A mark is one claim on the world, signed by the hand that left it — geometry decides where it nests, Settlement decides whether it stands. No size…");
  assert.equal(quoted("y".repeat(400)), "…", "when no whole word fits, the quote is the ellipsis alone");
  assert.equal(quoted(`${"y".repeat(200)} and a tail`), "…", "a first word past the limit is not cut either");
  assert.equal(quoted(`${"x".repeat(149)} tail`), `${"x".repeat(149)}…`, "a 149-character first word with more after it fits whole");
  const words = `${"abcd ".repeat(29)}wxyz`; // 149 characters, the last word ending at the cut
  assert.equal(words.length, 149);
  assert.equal(quoted(`${words} more`), `${words}…`, "a last word that ends exactly at the cut is kept");
});

test("C5: the world door: explain: a class by slug and by full id; a read path answers first; an unknown name bounces with the nearest", async () => {
  await withWorld(layer("label"), async () => {
    const candy = await worldApex({ explain: "candy" }, null, {});
    assert.equal(candy.class, "the-town/candy");
    assert.deepEqual(await worldApex({ explain: "the-town/candy" }, null, {}), candy, "the full id means the class");
    assert.equal((await worldApex({ explain: "who" }, null, {})).explains, "who", "a read path answers first");
    const typo = await worldApex({ explain: "cand" }, null, {});
    assert.equal(typo.code, 422);
    assert.match(typo.defect, /no class is either/);
    assert.deepEqual(typo.nearest_classes, ["candy"]);
    assert.ok(typo.explainable.includes("who"), "the grammar's list still rides");
    assert.match(typo.hint, /class_pointer/);
    assert.ok(!("nearest_classes" in await worldApex({ explain: "zzzzzzzzzz" }, null, {})), "no near name, no list");
    assert.equal((await worldApex({ explain: "candy", do: "say" }, null, {})).code, 422, "one call does one thing");
    assert.equal((await worldApex({ explain: "kai/a-gloamcap" }, null, {})).code, 422, "an instance is not a class: investigate it");
  });
});

test("C5b: a class answers by its id exactly when it answers by its name, and an article goes by the sound", () => {
  const db = dbOf("label");
  assert.equal(cr.explainClass(db, "stray"), null, "outside the Works, not a class by name");
  assert.equal(cr.explainClass(db, "the-town/stray-class"), null, "nor by its id");
  assert.equal(cr.explainClass(db, "the-town/thing").class, "the-town/thing");
  assert.equal(cr.classPointer(db, "widget"), 'kind: widget · a unit · a mark — explain: "widget"');
});

test("C5c: with no world store loaded, a class explain is an outage (503), and a path still answers", async () => {
  await withNoWorld(async () => {
    const out = await worldApex({ explain: "candy" }, null, {});
    assert.equal(out.code, 503, JSON.stringify(out).slice(0, 200));
    assert.match(out.defect, /class layer cannot be read/);
    assert.equal((await worldApex({ explain: "who" }, null, {})).explains, "who");
  });
});

test("C6: the pointer on a mark read: its class, else its kind, else mark; a class node points at itself", async () => {
  await withWorld(layer("label"), async () => {
    assert.equal(cr.markPointer("kai/a-gloamcap"), 'kind: candy · a consumable · a thing — explain: "candy"');
    assert.equal(cr.markPointer("kai/the-parcel"), 'kind: parcel · a mark — explain: "parcel"', "kind names the class");
    assert.equal(cr.markPointer("kai/a-plain-mark"), 'kind: mark — explain: "mark"', "a standing no class carries yet falls to mark");
    assert.equal(cr.markPointer("the-town/thing"), 'kind: class — explain: "thing"');
    assert.equal(cr.markPointer("nobody/never-was"), null);
    assert.equal(cr.namedPointer("resident"), 'kind: resident · an entity — explain: "resident"');
    assert.deepEqual(cr.withPointer({ id: "x" }, "p"), { id: "x", class_pointer: "p" });
    assert.deepEqual(cr.withPointer({ error: "bounce" }, "p"), { error: "bounce" }, "a bounce carries no pointer");
    assert.deepEqual(cr.withPointer({ id: "x" }, null), { id: "x" });
  });
});

test("C6b: a statement that fails throws to the door, never answering as if no class were there (review-602)", () => {
  const broken = { prepare() { throw new Error("the store would not answer"); } };
  assert.throws(() => cr.explainClass(broken, "candy"), /the store would not answer/, "explain: the throw reaches the caller");
  assert.throws(() => cr.classPointer(broken, "candy"), /the store would not answer/, "the pointer: the same");
  assert.throws(() => cr.nearestClasses(broken, "cand"), /the store would not answer/, "the nearest names: the same");
});

const dir = mkdtempSync(join(tmpdir(), "class-read-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("C7: every statement class-read registers is its SQL, row for row, over each form", () => {
  const mine = cr.CLASS_READ_STATEMENTS;
  const census = new Set(twinnedStatements());
  for (const sql of mine) assert.ok(census.has(sql.replace(/\s+/g, " ").trim()), `a twin is registered for ${sql.slice(0, 60)}`);
  const plain = (rows) => JSON.stringify(rows.map((r) => ({ ...r })));
  for (const form of FORMS) {
    const tables = layer(form);
    const file = join(dir, `${form}.db`);
    writeFixtureDb(tables, file);
    const sqlite = new DatabaseSync(file, { readOnly: true });
    const store = graphDb(tables);
    try {
      const ids = [...tables.nodes.map((n) => n.id), "no/such-node"];
      const names = ["candy", "thing", "parcel", "no-such-class"];
      for (const sql of mine) {
        const marks = (sql.match(/\?/g) ?? []).length;
        const argSets = marks === 0 ? [[]] : /'\$\.(class|extends)'\) = \?/.test(sql) ? names.map((n) => [n]) : ids.map((id) => [id]);
        for (const args of argSets)
          assert.equal(plain(store.prepare(sql).all(...args)), plain(sqlite.prepare(sql).all(...args)), `${form}: ${sql.slice(0, 70)} ${JSON.stringify(args)}`);
      }
    } finally { sqlite.close(); }
  }
});

// ── C8 · THE OPEN SLOTS: everything left to the maker (Darko 2026-10-20 11:22, WLD-83) ──
// `properties` are what a class adds; `open` is every sovereign property it has,
// its own and every one it inherits, by path; `open_from` names the class each
// inherited one comes from. Until 10-20 open was the own sovereign names only.
function openLayer() {
  const t = layer("property");
  const child = (cls, n) => { t.nodes.push(n); t.edges.push(describes(cls, n.id)); };
  // mark's body and sited's at and extent are the maker's, as in the law
  t.nodes.push(klass("sited", { extends: "mark", body: "A sited mark stands somewhere." }), klass("lamp", { extends: "sited", body: "A lamp is a sited thing." }));
  child("the-town/mark", property("the-town/mark-body", "body", null, "A mark's one claim.", "sovereign"));
  child("the-town/sited", property("the-town/sited-at", "at", null, "Where it stands.", "sovereign"));
  child("the-town/sited", property("the-town/sited-extent", "extent", null, "How big it is.", "sovereign"));
  child("the-town/lamp", property("the-town/lamp-portable", "portable", false, "Whether it can be carried.", "sovereign"));
  // entity's default predicate slots: appearance, and the five under it
  child("the-town/entity", property("the-town/entity-appearance", "appearance", null, "The glance.", "sovereign"));
  for (const n of ["form", "wears", "sign", "voice", "manner"])
    child("the-town/entity-appearance", property(`the-town/entity-appearance-${n}`, n, null, `the ${n}`, "sovereign"));
  // candy says its own capacity, shadowing thing's by the same path
  child("the-town/candy", property("the-town/candy-capacity", "capacity", 50, "A candy dish holds fifty.", "sovereign"));
  // thing's holder is the maker's; the candy bowl LOCKS it at constitution (as halloween-candy-bowl does in the law)
  child("the-town/thing", property("the-town/thing-holder", "holder", null, "Who may hold it.", "sovereign"));
  t.nodes.push(klass("candy-bowl", { extends: "thing", body: "A bowl the town sets out." }));
  child("the-town/candy-bowl", property("the-town/candy-bowl-holder", "holder", "the-town", "The town holds the bowl."));
  // a label-rung dial locks a path the same way: the fixed lamp says portable: false inline
  t.nodes.push(klass("fixed-lamp", { extends: "lamp", dials: { portable: false }, body: "A lamp bolted down." }),
    klass("desk-lamp", { extends: "fixed-lamp", body: "A lamp on a desk." }));
  return graphDb(t);
}
const FIVE = ["appearance.form", "appearance.wears", "appearance.sign", "appearance.voice", "appearance.manner"];

test("C8a: explain resident lists appearance and its five as open, each from entity; its properties stay its own", () => {
  const r = cr.explainClass(openLayer(), "resident");
  assert.deepEqual(r.open, ["appearance", ...FIVE]);
  for (const p of r.open) assert.equal(r.open_from[p], "entity", `${p} comes from entity`);
  assert.equal(r.properties.some((p) => p.name === "appearance"), false, "properties are what resident adds");
});

test("C8b: explain entity lists them as its own: open, with no open_from for any", () => {
  const e = cr.explainClass(openLayer(), "entity");
  assert.deepEqual(e.open, ["appearance", ...FIVE]);
  assert.deepEqual(e.open_from, {});
  assert.match(e.deeper, /its properties are what it adds, and open is everything left to the maker/);
});

test("C8c: a sited class gains body from mark and at and extent from sited, beside its own portable", () => {
  const l = cr.explainClass(openLayer(), "lamp");
  assert.deepEqual(l.open, ["portable", "at", "extent", "body"]);
  assert.deepEqual(l.open_from, { at: "sited", extent: "sited", body: "mark" });
});

test("C8d: an own property that shadows an inherited one by the same path shows once, as own", () => {
  const c = cr.explainClass(openLayer(), "candy");
  assert.equal(c.open.filter((p) => p === "capacity").length, 1);
  assert.equal("capacity" in c.open_from, false, "candy's own capacity answers, not thing's");
  assert.equal(c.open_from.body, "mark");
});

test("C8e: a nearer class that re-declares an inherited sovereign path at constitution locks it: not open, at any depth below", () => {
  const db = openLayer();
  const bowl = cr.explainClass(db, "candy-bowl");
  assert.equal(bowl.open.includes("holder"), false, "the bowl's constitution holder answers, not thing's sovereign one");
  assert.equal("holder" in bowl.open_from, false);
  assert.deepEqual(bowl.open, ["capacity", "body"], "thing's capacity and mark's body stay open");
  assert.equal(cr.explainClass(db, "thing").open.includes("holder"), true, "on thing itself holder is open");
  assert.equal(cr.explainClass(db, "candy").open_from.holder, "thing", "a class that does not lock it inherits it open");
  // the label rung locks too, from an ancestor as well as from the class itself
  const fixed = cr.explainClass(db, "fixed-lamp");
  assert.equal(fixed.open.includes("portable"), false, "fixed-lamp's inline dial locks lamp's sovereign portable");
  assert.deepEqual(fixed.open_from, { at: "sited", extent: "sited", body: "mark" });
  assert.equal(cr.explainClass(db, "desk-lamp").open.includes("portable"), false, "an ancestor's inline dial locks it below too");
});

test("POS-672 W3: a creature's afforded actions are explained on its class, and never granted at a standpoint", () => {
  const shape = layer("label");
  shape.nodes.push(
    klass("creature", { extends: "entity", body: "A creature comes out of the Mists.",
      actions: [{ action: "watch", who: "anyone", from: "sight", effect: "you watch it; its reaction is your reply", residue: "the-town/creature" }] }),
    klass("bat", { extends: "creature", body: "A bat of the Mists.",
      actions: [{ action: "whisper", who: "anyone", from: "ring", effect: "you whisper to it; its reaction is your reply", residue: "the-town/bat" }] }));
  const db = graphDb(shape);
  // explain climbs the class: the bat's own action, and the creature's above it
  assert.deepEqual(cr.explainClass(db, "bat").actions.map((a) => a.action), ["whisper"]);
  assert.deepEqual(cr.explainClass(db, "creature").actions.map((a) => a.action), ["watch"]);
  // read as declared, with the exact call an agent makes (the words `can` teaches)
  assert.deepEqual(cr.explainClass(db, "bat").actions[0], { action: "whisper", who: "anyone", where: "ring",
    effect: "you whisper to it; its reaction is your reply", conditions: null,
    call: 'world { do: "whisper", args: { creature: "<its id>", words: "<optional: only it hears them, and they stay on the public record>" } }',
    words: "Only the bat hears your words in the world; like everything a resident says, they are kept on the town's public record." });
  // a de-sited class with no `ambient` grants nothing to a caller anywhere: not in empty space, not in the works
  for (const spineIds of [[], ["the-town/resident"], ["the-town/thing"]]) {
    const acts = gatherActions(db, { spineIds }).entries.map((e) => e.action);
    assert.ok(!acts.includes("watch") && !acts.includes("whisper"), `no grant at ${JSON.stringify(spineIds)}: ${acts.join(", ")}`);
  }
});

// ── C10 · AN ACT, ASKED BY THE NAME IT IS OFFERED UNDER (postmark#5776) ─────
// The law's own shapes: the resident's acts beside the class each leaves behind,
// a candy named as an act is, and two creatures that share an act.
function actLayer() {
  const t = layer("property");
  const resident = t.nodes.find((n) => n.id === "the-town/resident");
  const pairs = { say: "say", walk: "depart", enter: "enter", exit: "enter", stake: "stake", unstake: "stake", give: "attach", take: "attach", drop: "attach",
    consume: "attach", "note-to-self": "make-note", describe: "predicate" };
  resident.props = JSON.stringify({ ...JSON.parse(resident.props), actions: Object.entries(pairs).map(([action, r]) => ({ action, residue: `the-town/${r}` })) });
  const creatureActs = (name, acts) => klass(name, { extends: name === "creature" ? "entity" : "creature", body: `the ${name} class`,
    actions: acts.map(([action, effect]) => ({ action, effect, who: "anyone", from: "the ring", residue: `the-town/${name}` })) });
  t.nodes.unshift(klass("berth", { extends: "entity", actions: [{ action: "walk", for: "berth", residue: "the-town/depart" }] })); // before the resident, in the record's order
  t.nodes.push(
    klass("enter", { body: "An entry is one passage written." }), klass("stake", { body: "A stake is held in escrow behind a mark." }),
    klass("attach", { body: "An attachment says what becomes of it." }), klass("make-note", { body: "Make-note is the private writing verb. Nobody else reads it." }),
    klass("predicate", { body: "A predicate describes the node it stands under. It has no place of its own." }),
    klass("note-to-self", { extends: "candy", body: "Note to Self: a wafer of mint." }),
    creatureActs("creature", [["watch", "It is watched."]]), creatureActs("raven", [["call", "It tilts its head."]]), creatureActs("wolf", [["call", "It may howl."], ["persuade", "It listens. Or not."]]),
    klass("odd-ground", { extends: "mark", actions: [{ action: "hum", residue: "the-town/no-such-residue" }] }),
    // a class outside the Works grants nothing
    node("the-town/stray-granter", { class: "stray-granter", actions: [{ action: "juggle", residue: "the-town/say" }], in_works: false, path: "WORLD/marks/elsewhere/s" }),
  );
  child(t, "the-town/resident", property("the-town/resident-pace", "pace_km_per_crossing", 48, "The stride."));
  return t;
}
const child = (t, cls, n) => { t.nodes.push(n); t.edges.push(describes(cls, n.id)); };

test("C10: every act the World offers a resident is explained by the name it is offered under (postmark#5776)", async () => {
  await withWorld(actLayer(), async () => {
    const offered = cr.explainClass(graphDb(actLayer()), "resident").actions.map((a) => a.action);
    assert.equal(offered.length, 12);
    for (const act of offered) {
      const r = await worldApex({ explain: act }, null, {});
      assert.ok(!r.error, `${act}: ${r.defect ?? ""}`);
      assert.equal(r.explains, act, `${act} answers for itself, never for another name`);
      assert.ok(r.what.length > 0, `${act} says what it does`);
      if (!r.act) continue;
      // the remedy it names is followed, not only read: the class it leaves behind opens
      const named = /explain: "([^"]+)" is the class it leaves behind/.exec(r.deeper)[1];
      assert.equal((await worldApex({ explain: named }, null, {})).class, r.law.class, `${act}: explain: "${named}" opens the class its law quotes`);
      assert.match(r.deeper, new RegExp(`read: "${act}"`), "and it names its card");
    }
    const walk = await worldApex({ explain: "walk" }, null, {});
    assert.equal(walk.what, "Walk to a mark or a point, at about 4 km an hour.", "the approved line, at the resident class's own pace");
    assert.deepEqual(walk.law, { class: "the-town/depart", text: "A departure is one line written when you set out." });
    assert.deepEqual(walk.granted_by.map((g) => [g.class, g.who]), [["resident", "resident"], ["berth", "berth"]], "the resident's grant leads, wherever the record holds it");
    assert.equal((await worldApex({ explain: " walk " }, null, {})).explains, "walk", "spaces around the name are not part of it");
  });
});

test("C10b: an act and class of one name answer exactly as they did; a candy that only shares an act's name does not answer for it", async () => {
  const db = graphDb(actLayer());
  for (const name of ["say", "enter", "stake"]) assert.equal(cr.explainAct(db, name), null, `${name}: its own class explains it`);
  await withWorld(actLayer(), async () => {
    assert.deepEqual(await worldApex({ explain: "say" }, null, {}), cr.explainClass(db, "say"));
    const note = await worldApex({ explain: "note-to-self" }, null, {});
    assert.equal(note.act, true);
    assert.equal(note.what, "Write a private note only your household can read.");
    assert.equal(note.law.class, "the-town/make-note");
    assert.deepEqual(note.also_a_class, { class: "the-town/note-to-self", explain: 'explain: "the-town/note-to-self"' });
    assert.equal((await worldApex({ explain: "the-town/note-to-self" }, null, {})).what, "Note to Self: a wafer of mint.", "the candy still opens, by the call the answer names");
    assert.ok(!("also_a_class" in await worldApex({ explain: "walk" }, null, {})));
  });
});

test("C10d: a class that shares an act's name is pointed to by its full id, so what a thing says of itself still opens that thing", async () => {
  const layered = () => {
    const t = actLayer();
    t.nodes.push(klass("minted-note", { extends: "note-to-self", body: "A kind of the candy." }), klass("other-candy", { extends: "candy", body: "Another." }),
      node("kai/a-note", { class: "note-to-self", body: "a wafer" }, { subkind: "sited", tier: "resident", by: "kai" }));
    return t;
  };
  await withWorld(layered(), async () => {
    const opened = async (words) => worldApex({ explain: /explain: "([^"]+)"/.exec(words)[1] }, null, {});
    const candy = "Note to Self: a wafer of mint.";
    assert.equal(cr.markPointer("kai/a-note"), 'kind: note-to-self · a candy · a consumable — explain: "the-town/note-to-self"');
    assert.equal((await opened(cr.markPointer("kai/a-note"))).what, candy, "the candy's own label, followed");
    assert.equal((await opened(cr.markPointer("the-town/note-to-self"))).what, candy, "the class's own label, followed");
    const kind = await worldApex({ explain: "minted-note" }, null, {});
    assert.equal((await opened(kind.extends[0].explain)).what, candy, "a step of the climb, followed");
    assert.equal((await opened(kind.deeper)).what, candy, "and the climb's next move");
    assert.equal(cr.classPointer(graphDb(layered()), "say"), 'kind: say — explain: "say"', "an act and class of one name keep the plain name");
  });
});

test("C10e: a class's list of kinds, and the nearest names to a miss, still lead to the class; the bare kind is still the name it is made by", async () => {
  await withWorld(actLayer(), async () => {
    const opened = async (name) => worldApex({ explain: name }, null, {});
    const candy = await opened("candy");
    assert.deepEqual(candy.kinds, ["note-to-self"], "leave-mark { kind } takes this name, so it stays bare");
    assert.deepEqual(candy.kinds_by_id, [{ kind: "note-to-self", explain: 'explain: "the-town/note-to-self"' }]);
    // every kind of every class, followed by the call the answer gives for it, is a class under the one that listed it
    let followed = 0;
    for (const klass of ["postmark-node", "mark", "consumable", "candy", "entity", "creature"]) {
      const r = await opened(klass);
      for (const kind of r.kinds) {
        const call = r.kinds_by_id?.find((k) => k.kind === kind);
        const k = await opened(call ? /"([^"]+)"/.exec(call.explain)[1] : kind);
        assert.ok(!k.act && k.explains === kind && k.extends[0].class === klass, `${klass} lists ${kind}, and it opens as a ${klass}`);
        followed += 1;
      }
    }
    assert.ok(followed >= 6);
    assert.ok(!("kinds_by_id" in await opened("mark")), "nothing to say, no key");
    const miss = await opened("note-to-sel");
    assert.deepEqual([miss.code, miss.nearest_acts, miss.nearest_classes], [422, ["note-to-self"], ["the-town/note-to-self"]]);
    assert.equal((await opened(miss.nearest_acts[0])).act, true);
    assert.equal((await opened(miss.nearest_classes[0])).what, "Note to Self: a wafer of mint.");
    assert.match(miss.hint, /An act is explained by the name it is offered under, like explain: "walk"/);
    for (const act of ["walk", "note-to-self", "call", "happened"]) assert.ok(miss.explainable.includes(act), `${act} is on the list of what explain: answers`);
    for (const name of miss.explainable) assert.ok(!(await opened(name)).error, `and "${name}", on that list, is answered`);
  });
});

test("C10f: the World page's own question, a kind by its bare name, still learns that the kind is a thing", async () => {
  await withWorld(actLayer(), async () => {
    const asked = await worldApex({ explain: "note-to-self" }, null, {});
    const itself = await worldApex({ explain: "the-town/note-to-self" }, null, {});
    assert.equal(asked.act, true);
    assert.deepEqual(asked.extends, itself.extends, "the climb of the class that shares the name, spelled as the class answers it");
    assert.ok(asked.extends.some((c) => c.class === "thing"));
    assert.ok(!("extends" in await worldApex({ explain: "walk" }, null, {})), "no class of that name, no climb");
  });
});

test("C10g: an act's own pointers use the full id where a class they name shares an act's name; a card only some ground grants says where", async () => {
  const t = actLayer();
  const resident = t.nodes.find((n) => n.id === "the-town/resident"), p = JSON.parse(resident.props);
  resident.props = JSON.stringify({ ...p, actions: [...p.actions, { action: "make-note", residue: "the-town/attach" }, { action: "raven", residue: "the-town/attach" }] });
  await withWorld(t, async () => {
    const note = await worldApex({ explain: "note-to-self" }, null, {});
    assert.match(note.deeper, /explain: "the-town\/make-note" is the class it leaves behind$/);
    assert.equal((await worldApex({ explain: "the-town/make-note" }, null, {})).class, note.law.class);
    assert.match((await worldApex({ explain: "call" }, null, {})).deeper, /^explain: "the-town\/raven", the class that takes it/);
    assert.match((await worldApex({ explain: "hum" }, null, {})).deeper, /is its card, every field it takes, where an odd-ground that grants it is in reach$/);
    assert.doesNotMatch((await worldApex({ explain: "walk" }, null, {})).deeper, /in reach/, "the resident's own acts read anywhere");
  });
});

test("C10c: a creature's act names every class that takes it, with each one's effect; a missing residue is said; no act is still the bounce", async () => {
  await withWorld(actLayer(), async () => {
    const call = await worldApex({ explain: "call" }, null, {});
    assert.deepEqual(call.granted_by.map((g) => [g.class, g.effect]), [["raven", "It tilts its head."], ["wolf", "It may howl."]]);
    assert.ok(!("law" in call), "it leaves no class behind");
    assert.equal((await worldApex({ explain: "persuade" }, null, {})).what, "It listens.", "no approved line: the effect it declares, never its class's body");
    assert.match(call.deeper, /explain: "raven"/);
    assert.equal((await worldApex({ explain: "hum" }, null, {})).residue_unresolved, "the-town/no-such-residue");
    for (const name of ["juggle", "actions", "zzzzzzzzzz"]) {
      const r = await worldApex({ explain: name }, null, {});
      assert.equal(r.code, 422, `${name} is no act the law grants`);
    }
  });
});
