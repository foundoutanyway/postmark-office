// wld5-portals.test.mjs — the office's half of WLD-5: portals and the dungeon.
//
// The passage, the dungeon's rules and what a standpoint sees are the world
// clone's (postmark-world tools/portals.mjs, world-verbs.mjs; tested there).
// What is under test here is the office's own half: the reach at the portal,
// the pen, the landing written as the deposit's zero-length stop, the refusals
// as bounces with their fields, the `into` and `confirm` words on the doors'
// schemas, the whole-dungeon exit and the `via` it is set down by, and the walk
// fence. It leans on the REAL clone's verbs, so a drift between the two repos
// reds here, and it skips (saying why) on a clone that predates WLD-5.
//
// The world is the ruled instance in miniature (Darko 2026-10-13 21:29): the
// Grounds are OPEN, the Spire inside them is the dungeon; the Gilded Doors'
// outside face leads into the vestibule; the inside face is the exit and lands
// at the Approach, in the open Grounds. Exit inside the dungeon follows the
// 21:13 change: offered, confirmed, and it leaves the whole dungeon.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { enterViaOffice, exitViaOffice, dungeonEntryVia, CROSSING_TOOLS } from "../src/world-crossings.mjs";
import { actCaught } from "../src/world-apex.mjs";
import { bounceExtras } from "../src/fault-words.mjs";
import { walkFenceRefusal } from "../src/world-movement.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";

const CLONE = worldClone();
const HAVE = !!CLONE && existsSync(join(CLONE, "tools", "portals.mjs"));
const SKIP = !HAVE && (CLONE ? `the world clone at ${CLONE} predates WLD-5 (no tools/portals.mjs)` : NO_WORLD);
const verbsOf = async () => import(pathToFileURL(join(CLONE, "tools", "world-verbs.mjs")).href);
const grammarOf = async () => import(pathToFileURL(join(CLONE, "tools", "enter-exit.mjs")).href);

// LAW (World tools/door-law.mjs § DOOR_LAW, WLD-253, ruled 2026-11-25): "into, lands_at and requires are door's alone, and door answers
// makers: false for making and for amending: a door is the town's, or one of the 44 the town re-kinded". So every portal here is a door,
// the town's, writing its door fields flat; `entry` keeps only its word. POS-1401: until the suite's World pin crossed WLD-253 (S214),
// these portals were the spire's sited marks carrying into and lands_at inside entry, which that World refuses by name.
const TOWN = "the-town";
const HEIST = "spire/the-gilded-doo-YOULL-NEVER-CATCH-ME";
const SPIRE = "spire/the-spire";
const PORCH = "spire/the-spire-porch";
// `spireInto`: "porch" draws the town's porch door round the Spire (WLD-63's way in, as WLD-253 has it ride a door); "own" has the Spire
// itself write its way in inside its entry, as it could before 2026-11-25 (the refused shape)
function marks({ heist = false, spireInto = null } = {}) {
  const wayIn = { into: "spire/vestibule", lands_at: "spire/doors-inside" };
  return [
    { id: "spire/grounds", kind: "sited", by: "spire", at: { x: 1000, y: 1000 }, extent: { w: 500, h: 400 }, body: "The open Grounds." },
    { id: SPIRE, kind: "sited", by: "spire", class: "dungeon", at: { x: 1000, y: 1000 }, extent: { w: 300, h: 300 }, body: "The Spire.",
      ...(spireInto === "own" ? { entry: wayIn } : {}) },
    // WLD-63: the Starforge Spire's way in, "into: spire/<vestibule> with lands_at: <the Gilded Doors>", on a porch drawn round the whole place
    ...(spireInto === "porch" ? [{ id: PORCH, kind: "door", by: TOWN, at: { x: 1000, y: 1000 }, extent: { w: 302, h: 302 }, body: "The Spire's porch.", ...wayIn }] : []),
    { id: "spire/vestibule", kind: "sited", by: "spire", at: { x: 880, y: 1000 }, extent: { w: 50, h: 50 }, body: "The vestibule." },
    { id: "spire/hall", kind: "sited", by: "spire", at: { x: 1030, y: 1000 }, extent: { w: 200, h: 200 }, body: "The hall." },
    { id: "spire/the-approach", kind: "sited", by: "spire", at: { x: 820, y: 1000 }, extent: { w: 30, h: 30 }, body: "The approach." },
    { id: "spire/doors-outside", kind: "door", by: TOWN, at: { x: 845, y: 1000 }, extent: { w: 4, h: 2 }, body: "The Gilded Doors.",
      entry: { word: "neutral" }, into: "spire/vestibule", lands_at: heist ? HEIST : "spire/doors-inside" },
    { id: "spire/doors-inside", kind: "door", by: TOWN, at: { x: 860, y: 1000 }, extent: { w: 4, h: 2 }, body: "From inside.",
      entry: { word: "neutral" }, into: "spire/the-approach" },
    { id: "spire/hall-door", kind: "door", by: TOWN, at: { x: 900, y: 1000 }, extent: { w: 2, h: 2 }, body: "To the hall.",
      entry: { word: "neutral" }, into: ["spire/hall", "spire/the-approach"] },
    { id: "spire/hall-back", kind: "door", by: TOWN, at: { x: 935, y: 1000 }, extent: { w: 2, h: 2 }, body: "Back.",
      entry: { word: "neutral" }, into: "spire/vestibule", lands_at: "spire/hall-door" },
  ];
}
const key = (...h) => ({ handles: new Set(h) });
const row = (act, mark, at = 299) => `- 2026-10-13T20:00:00.000Z · ann · ${act} ${mark} · ferry ${at}.0000${act === "enters" ? " · word neutral" : ""}`;
/** the enter act the journal holds for a passage into the Spire, as the exec writes it */
const ENTERED_BY_THE_DOORS = { action: "enter", object: "spire/vestibule",
  payload: { via: "spire/doors-outside", lines: [row("enters", SPIRE), row("enters", "spire/vestibule")] } };

/** A whole office in a closure: the fixture world, one resident standing where
 *  we put them, an in-memory ledger, a pen that appends, the acts the journal
 *  holds, and a `stop` that records where it was asked to set the body down. */
async function officeWith({ standing, ledger = "", heist = false, spireInto = null, at = 300, acts = [] } = {}) {
  const thresholds = await grammarOf();
  const worldState = { marks: marks({ heist, spireInto }) };
  let text = ledger;
  const written = [], records = [], stops = [], lands = [];
  return {
    written, records, stops, lands,
    deps: {
      world: async () => worldState,
      ledger: async () => text,
      standpointOf: async (who) => ({ ...standing, name: who }),
      acts: async () => acts,
      now: () => at,
      record: async (payload) => {
        records.push(payload);
        written.push(...payload.lines);
        text += payload.lines.join("\n") + "\n";
        const folded = thresholds.parseEnterExitLedger(text).acts;
        return { lines: payload.lines, within: thresholds.occupancyAt(folded, at).get(payload.handle) ?? [], commit: "deadbeef", pushed: false };
      },
      stop: async (who, to, k, opts) => { stops.push({ who, to, from: opts?.from ?? null }); },
      // the land pen (WLD-63 row 68 B): a placement is a landing, never a walk
      land: async (who, to, k, opts = {}) => { lands.push({ who, to, via: opts.via ?? null, why: opts.why ?? null }); },
    },
  };
}
const inTheVestibule = [row("enters", SPIRE), row("enters", "spire/vestibule")].join("\n") + "\n";

test("THROUGH THE GILDED DOORS: one passage, written once, and the body set down at the landing by the deposit's write", { skip: SKIP }, async () => {
  const o = await officeWith({ standing: { x: 845, y: 1000 } });
  const a = await enterViaOffice(CLONE, { mark: "spire/doors-outside" }, key("ann"), o.deps);
  assert.deepEqual(a.entered, [SPIRE, "spire/vestibule"], "the dungeon and the room, never the open Grounds above it");
  assert.deepEqual(a.within, [SPIRE, "spire/vestibule"]);
  assert.equal(o.records.length, 1);
  assert.equal(o.records[0].mark, "spire/vestibule", "the journal row's object is where the passage leads");
  assert.equal(o.records[0].via, "spire/doors-outside", "and `via` names the portal, as the Post Office's stops do");
  // row 68: the set-down is a LANDING through the land pen, never a walk, a 1.5 m step in from the inside face
  assert.deepEqual(o.lands, [{ who: "ann", to: { x: 863.5, y: 1000 }, via: "spire/doors-outside", why: "passage" }], "a landing, not a walk");
  assert.deepEqual(o.stops, [], "and no walk is written at all");
  assert.deepEqual(a.landed, { x: 863.5, y: 1000, mark: "spire/doors-inside", clamped: false, recorded: true, via: "spire/doors-outside" });
  assert.match(a.note, /, and landed at \(863\.5, 1000\)\./);
  assert.deepEqual(a.portals.map((p) => p.id), ["spire/doors-inside", "spire/hall-door"]);
});

test("a portal is entered from within its extent: from outside it, refused with the walk, nothing written", { skip: SKIP }, async () => {
  const o = await officeWith({ standing: { x: 780, y: 1000 } });
  await assert.rejects(() => enterViaOffice(CLONE, { mark: "spire/doors-outside" }, key("ann"), o.deps),
    (e) => e.code === 409 && /not at that portal/.test(e.defect) && e.walk?.mark === "spire/doors-outside");
  assert.equal(o.written.length, 0);
  assert.equal(o.stops.length, 0);
});

test("THE DOOR BUG: a landing that names no mark is refused by quoting the field, standing at the portal, nothing written", { skip: SKIP }, async () => {
  const o = await officeWith({ standing: { x: 845, y: 1000 }, heist: true });
  await assert.rejects(() => enterViaOffice(CLONE, { mark: "spire/doors-outside" }, key("ann"), o.deps),
    (e) => e.code === 409 && e.defect.includes(`lands_at: "${HEIST}" names no mark`) && e.stranded_at === "spire/doors-outside" && e.broken?.field === "lands_at");
  assert.equal(o.written.length, 0);
  assert.equal(o.stops.length, 0, "nobody is moved");
});

test("a portal that leads more than one way answers with its ways, and `into` picks one (the door's schema admits it)", { skip: SKIP }, async () => {
  const o = await officeWith({ standing: { x: 900, y: 1000 }, ledger: inTheVestibule });
  const asked = await enterViaOffice(CLONE, { mark: "spire/hall-door" }, key("ann"), o.deps);
  assert.deepEqual(asked.choose.map((c) => c.id), ["spire/hall", "spire/the-approach"]);
  assert.equal(o.written.length, 0);
  const went = await enterViaOffice(CLONE, { mark: "spire/hall-door", into: "spire/hall" }, key("ann"), o.deps);
  assert.deepEqual(went.exited, ["spire/vestibule"]);
  assert.deepEqual(went.entered, ["spire/hall"]);
  assert.ok(CROSSING_TOOLS.find((t) => t.name === "world_enter").inputSchema.properties.into, "world_enter takes into");
});

// ROW 68 A1 (Darko 2026-10-16 19:15, superseding WLD-5 10-13 23:54 point 2):
// a portal whose room you have ENTERED is passed from anywhere in that room.
test("A1: entered in the vestibule, its door to the hall is passed from across the room, with no walk", { skip: SKIP }, async () => {
  // the hall door stands at (900, 1000); ann stands 20 m off, at the vestibule's west side
  const o = await officeWith({ standing: { x: 880, y: 1015 }, ledger: inTheVestibule });
  const a = await enterViaOffice(CLONE, { mark: "spire/hall-door", into: "spire/hall" }, key("ann"), o.deps);
  assert.deepEqual(a.entered, ["spire/hall"]);
  assert.equal(o.lands.length, 1, "set down by a landing");
  assert.equal(o.lands[0].why, "passage");
});

test("A1 keys on entering, never on standing: on ground you have not entered, a portal is still entered only at it", { skip: SKIP }, async () => {
  // ann has entered nothing; the Gilded Doors' outside face is 35 m off
  const o = await officeWith({ standing: { x: 810, y: 1000 } });
  await assert.rejects(() => enterViaOffice(CLONE, { mark: "spire/doors-outside" }, key("ann"), o.deps),
    (e) => e.code === 409 && /or from anywhere in a mark you have entered that holds it/.test(e.hint) && e.walk?.mark === "spire/doors-outside");
  assert.equal(o.written.length, 0);
  assert.equal(o.lands.length, 0);
});

// WLD-63: ENTERING A DUNGEON GOES THROUGH AN `into` (the WLD-5 ruling, as
// built), a door's since WLD-253 (2026-11-25: "into, lands_at and requires are
// door's alone"). The town's porch drawn round the Spire is entered from
// anywhere in its extent, straight through to the vestibule, and set down
// inside the doors. POS-1401: until the suite's World pin crossed WLD-253
// (S214), this asserted the Spire ITSELF, writing into and lands_at in its own
// entry, was the way in; that World refuses the Spire's own way in by name,
// which the next test holds through the office.
const SPIRE_HAS_INTO = "the world clone predates WLD-63 (a dungeon's own into)";
const verbsHaveWld63 = HAVE && readFileSync(join(CLONE, "tools", "portals.mjs"), "utf8").includes("passageTargetOf");
const verbsHaveDoorLaw = HAVE && existsSync(join(CLONE, "tools", "door-law.mjs"));
const NO_DOOR_LAW = "the world clone predates WLD-253 (no tools/door-law.mjs)";
test("WLD-63: the Spire's porch is a way in: entered from the Spire's far corner, through to the vestibule, set down inside the doors", { skip: SKIP || (!verbsHaveWld63 && SPIRE_HAS_INTO) || (!verbsHaveDoorLaw && NO_DOOR_LAW) }, async () => {
  const o = await officeWith({ standing: { x: 1140, y: 1140 }, spireInto: "porch" });
  const a = await enterViaOffice(CLONE, { mark: PORCH }, key("ann"), o.deps);
  assert.equal(a.via, PORCH);
  assert.deepEqual(a.entered, [SPIRE, "spire/vestibule"]);
  assert.equal(o.records[0].via, PORCH, "the journal names the porch as the way in");
  assert.deepEqual(a.landed, { x: 863.5, y: 1000, mark: "spire/doors-inside", clamped: false, recorded: true, via: PORCH });
  assert.deepEqual(o.lands, [{ who: "ann", to: { x: 863.5, y: 1000 }, via: PORCH, why: "passage" }], "no walk to a door: landed, a step in");
  assert.deepEqual(o.stops, []);
  // from outside its extent: the reach refusal, with the walk, nothing written
  const far = await officeWith({ standing: { x: 800, y: 1180 }, spireInto: "porch" });
  await assert.rejects(() => enterViaOffice(CLONE, { mark: PORCH }, key("ann"), far.deps),
    (e) => e.code === 409 && /not at that portal/.test(e.defect) && e.walk?.mark === PORCH);
  assert.equal(far.written.length, 0);
});

test("WLD-253: a dungeon that writes its own way in is refused by the door law's own words, from its far corner, and nothing is written", { skip: SKIP || (!verbsHaveDoorLaw && NO_DOOR_LAW) }, async () => {
  const o = await officeWith({ standing: { x: 1140, y: 1140 }, spireInto: "own" });
  const e = await enterViaOffice(CLONE, { mark: SPIRE }, key("ann"), o.deps).catch((x) => x);
  assert.ok(e instanceof Error, "the Spire's own way in is not a passage");
  assert.equal(e.code, 422);
  assert.match(e.defect, /^spire\/the-spire writes entry\.into and entry\.lands_at, and it is a dungeon, not a door — into, lands_at and requires are door's alone/,
    'LAW: "into, lands_at and requires are door\'s alone" (tools/door-law.mjs, WLD-253)');
  assert.equal(o.written.length, 0);
  assert.deepEqual(o.lands, []);
  assert.deepEqual(o.stops, []);
});

test("WLD-63: the act door's rebuilt bounce carries a wrong pick's ways and a dungeon's ways in (they were dropped)", { skip: SKIP }, async () => {
  const o = await officeWith({ standing: { x: 900, y: 1000 }, ledger: inTheVestibule });
  const wrong = await enterViaOffice(CLONE, { mark: "spire/hall-door", into: "spire/chapel" }, key("ann"), o.deps).catch((e) => e);
  assert.equal(wrong.code, 422);
  const body = actCaught(wrong, { did: "enter" });
  assert.deepEqual(body.choose.map((c) => c.id), ["spire/hall", "spire/the-approach"], "the picker can redraw from the bounce");
  assert.equal(o.written.length, 0);
  const shut = await officeWith({ standing: { x: 1000, y: 1000 } });
  const refused = await enterViaOffice(CLONE, { mark: SPIRE }, key("ann"), shut.deps).catch((e) => e);
  assert.equal(refused.code, 403);
  const told = actCaught(refused, {});
  assert.equal(told.dungeon, SPIRE);
  assert.deepEqual(told.portals, ["spire/doors-outside"]);
  assert.deepEqual(bounceExtras(refused), { dungeon: SPIRE, portals: ["spire/doors-outside"], law: "the-town/dungeon (WLD-5)" },
    "the MCP door's rebuild reads the same list");
});

// THE EXIT, AS DARKO CHANGED IT AT 21:13. Until then this block asserted a 403
// ("a dungeon offers no exit"); it is flipped, not deleted, into the confirm
// step and the whole-dungeon exit, so the old promise is visibly what changed.
test("EXIT INSIDE A DUNGEON ASKS FIRST: nothing written, and the answer names the whole dungeon and where you will stand", { skip: SKIP }, async () => {
  const o = await officeWith({ standing: { x: 880, y: 1000 }, ledger: inTheVestibule, acts: [ENTERED_BY_THE_DOORS] });
  const a = await exitViaOffice(CLONE, {}, key("ann"), o.deps);
  assert.equal(a.awaiting.effect, "confirm");
  assert.equal(a.dungeon, SPIRE);
  assert.deepEqual(a.leaving, [SPIRE, "spire/vestibule"]);
  assert.deepEqual(a.set_down_at, { x: 845, y: 1000, via: "spire/doors-outside", chosen: false });
  // WLD-5 A (Darko 2026-10-19 09:21): the note is his accept sentence, and the instruction is `how`.
  // Until then it read "… leaves the whole of spire/the-spire, a dungeon, and sets you down outside,
  // at spire/doors-outside (845, 1000)".
  assert.match(a.note, /^Leave the Spire from here\? You can't come back in until the next settlement \((06|18):00Z\)\. Walking out through a door doesn't count\. You'll be set down outside, at Doors Outside\.$/);
  assert.match(a.how, /leaves the whole of spire\/the-spire\. Call again with confirm: true to go; nothing was recorded\.$/);
  assert.equal(o.written.length, 0);
  assert.equal(o.stops.length, 0);
});

test("CONFIRMED: one row leaves the WHOLE dungeon, and the body is set down at the portal you entered by", { skip: SKIP }, async () => {
  const hall = [row("enters", SPIRE), row("enters", "spire/hall")].join("\n") + "\n";
  const acts = [ENTERED_BY_THE_DOORS,
    { action: "enter", object: "spire/hall", payload: { via: "spire/hall-door", lines: [row("exits", "spire/vestibule"), row("enters", "spire/hall")] } }];
  const o = await officeWith({ standing: { x: 1030, y: 1000 }, ledger: hall, acts });
  const a = await exitViaOffice(CLONE, { mark: "spire/hall", confirm: true }, key("ann"), o.deps);
  assert.equal(o.records.length, 1);
  assert.equal(o.records[0].mark, SPIRE, "the dungeon is the mark exited, whichever room was named");
  assert.equal(o.records[0].set_down_at, "spire/doors-outside");
  assert.match(o.written[0], / · ann · exits spire\/the-spire · ferry 300\.0000$/);
  assert.deepEqual(a.within, []);
  assert.deepEqual(o.lands, [{ who: "ann", to: { x: 845, y: 1000 }, via: "spire/doors-outside", why: "dungeon-exit" }], "the deposit's own write, a landing at the portal entered by");
  assert.deepEqual(o.stops, []);
  assert.deepEqual(a.set_down, { at: "spire/doors-outside", x: 845, y: 1000, chosen: false, recorded: true });
});

test("the portal you entered by is read from the journal: the act that ENTERED the dungeon, not the last room-to-room passage, and none once you left", () => {
  const roomToRoom = { action: "enter", object: "spire/hall", payload: { via: "spire/hall-door", lines: [row("exits", "spire/vestibule"), row("enters", "spire/hall")] } };
  assert.equal(dungeonEntryVia([ENTERED_BY_THE_DOORS, roomToRoom], SPIRE), "spire/doors-outside");
  const left = { action: "exit", object: SPIRE, payload: { lines: [row("exits", SPIRE)] } };
  assert.equal(dungeonEntryVia([ENTERED_BY_THE_DOORS, left], SPIRE), null);
  assert.equal(dungeonEntryVia([], SPIRE), null);
});

test("the exit card is not withheld any more, and world_exit takes confirm", async () => {
  const exit = CROSSING_TOOLS.find((t) => t.name === "world_exit");
  assert.ok(exit.inputSchema.properties.confirm, "world_exit takes confirm");
  const apex = readFileSync(new URL("../src/world-apex.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(apex, /e\.action !== "exit"/, "no card is subtracted inside a dungeon");
});

test("a dungeon is entered by its portals, and a hidden room is no mark at all", { skip: SKIP }, async () => {
  const o = await officeWith({ standing: { x: 1000, y: 1000 } });
  await assert.rejects(() => enterViaOffice(CLONE, { mark: SPIRE }, key("ann"), o.deps),
    (e) => e.code === 403 && e.dungeon === SPIRE && e.portals.join(",") === "spire/doors-outside");
  await assert.rejects(() => enterViaOffice(CLONE, { mark: "spire/hall" }, key("ann"), o.deps),
    (e) => e.code === 422 && e.defect === "no mark 'spire/hall' to enter");
});

test("G4 · inside a dungeon the walk is fenced to the room entered, and the refusal names its portals", { skip: SKIP }, async () => {
  const verbs = await verbsOf();
  const all = marks();
  const inHall = [SPIRE, "spire/hall"];
  assert.equal(walkFenceRefusal({ stack: inHall, toward: { x: 950, y: 1050 }, marks: all, verbs }), null, "anywhere inside the hall");
  const r = walkFenceRefusal({ stack: inHall, toward: { x: 880, y: 1000 }, marks: all, verbs });
  assert.match(r.defect, /fenced to the room you entered, spire\/hall/);
  assert.deepEqual(r.fields.portals, ["spire/hall-back"]);
  assert.equal(walkFenceRefusal({ stack: ["spire/grounds"], toward: { x: 0, y: 0 }, marks: all, verbs }), null, "the open Grounds fence nobody");
  assert.equal(walkFenceRefusal({ stack: inHall, toward: { x: 0, y: 0 }, marks: all, verbs: {} }), null, "a clone without the fence fences nothing");
});

test("G11 · the resident reads see what the world tools' one function says: the dungeon alone from outside, the room from inside, a household's own always", { skip: SKIP }, async () => {
  const { sightedWorld } = await import("../src/world.mjs");
  const verbs = await verbsOf();
  const w = { marks: marks() };
  const ids = (x) => x.marks.map((m) => m.id);
  const outside = sightedWorld(w, { verbs, handle: "ann", stack: [], key: key("ann") });
  assert.ok(ids(outside).includes(SPIRE) && ids(outside).includes("spire/grounds"));
  assert.ok(!ids(outside).includes("spire/hall") && !ids(outside).includes("spire/doors-inside"), "nothing inside, at any depth");
  const inHall = sightedWorld(w, { verbs, handle: "ann", stack: [SPIRE, "spire/hall"], key: key("ann") });
  assert.ok(ids(inHall).includes("spire/hall-back"));
  assert.ok(!ids(inHall).includes("spire/vestibule"), "not the hall's neighbours");
  const builder = sightedWorld(w, { verbs, handle: "spire", stack: [], key: key("spire") });
  assert.ok(ids(builder).includes("spire/hall"), "the household that made it reads its own marks");
  const plain = { marks: marks().filter((m) => m.class !== "dungeon") };
  assert.equal(sightedWorld(plain, { verbs, handle: "ann", stack: [] }), plain, "no dungeon: the same world back");
});

test("[pin] the four resident reads ask sightFor before they read a mark (the wiring sightedWorld's test cannot see)", async () => {
  const src = readFileSync(new URL("../src/world.mjs", import.meta.url), "utf8");
  for (const fn of ["worldOrient", "worldEyes", "worldInvestigate", "worldFind"]) {
    const start = src.indexOf(`export async function ${fn}(`);
    assert.ok(start >= 0, `${fn} exists`);
    assert.match(src.slice(start, start + 900), /const w = await sightFor\(await world\(\),/, `${fn} reads the world through sightFor`);
  }
});
