// transfer-context.test.mjs — WHEN A TRANSFER'S EVENT-TIME CONTEXT CAN BE PROVED (POS-1316; Wright's settlement, 2026-12-02)
//
//   "The retained sealed World that was in force when the word was spoken. A transfer whose event-time context cannot be proved is
//    returned on a named list for explicit repair; it is never filled in from today's parent chain, and it grants no welcome until
//    repaired."   — LAW §Wright's settlement on POS-1316 (the brief's rule 3)
//
// Every case here is invented (residents sol, dom, ana; one bottle; settlements S4 to S6): nothing is read from production. The store is a
// stub that answers the five reads the classifier makes (the settlements, the kept Worlds, the claims) and COUNTS every query it is asked, so
// "today's registry is not read" and "no World is read for a transfer the record alone settles" are assertions, not comments.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/transfer-context.test.mjs

import test from "node:test";
import assert from "node:assert/strict";

import { ownershipEvents } from "../src/ownership.mjs";
import {
  FIRST_REPAIR_CASE, UNPROVABLE, groundIn, inForceAt, reportOf, resolveTransfers,
} from "../src/transfer-context.mjs";

const BOTTLE = "sol/bottle";
const HOUSE = { sol: "hh:sol", dom: "hh:dom", ana: "hh:ana" };
const houseOf = (h) => HOUSE[h] ?? h;

// ── the record ───────────────────────────────────────────────────────────────────────────────────────────
const take = (seq, actor, household = houseOf(actor), at = "2026-11-30T09:00:00Z", object = BOTTLE) =>
  ({ seq, actor, action: "take", object, household, written_at: at, payload: { thing: object, holder: actor, previous_holder: null } });
const drop = (seq, actor, household = houseOf(actor), at = "2026-11-30T09:30:00Z", object = BOTTLE) =>
  ({ seq, actor, action: "drop", object, household, written_at: at, payload: { thing: object, holder: null, previous: actor } });
const word = (id, actor, stance, answers, actId, by, { at = "2026-12-01T10:00:00Z", household = houseOf(actor), object = BOTTLE } = {}) =>
  ({ id, actor, object, at, household, payload: { stance, by: actor, answers, act: { act_id: String(actId), by } } });
const record = (over = {}) => ownershipEvents(
  [take(10, "dom", ...(over.take ?? [])), drop(11, "dom", ...(over.drop ?? []))],
  [over.word ?? word(12, "sol", "welcomed", "set-down", 11, "dom")]);

// ── the store: S4 and S5 published before the word, S6 after it ──────────────────────────────────────────
const sealedWorld = (over = {}) => ({ marks: [
  { id: "sol/plot", kind: "parcel", by: "sol", declared_household: "hh:sol", sovereign: true },
  { id: "sol/tray", kind: "sited", by: "sol", declared_household: "hh:sol", sovereign: true, placementParent: "sol/plot", ...(over.tray ?? {}) },
  { id: "ana/den", kind: "sited", by: "ana", declared_household: "hh:ana", sovereign: true, placementParent: "sol/plot" },
  ...(over.thing === null ? [] : [{ id: BOTTLE, kind: "sited", by: "sol", declared_household: "hh:sol", placementParent: "sol/tray", ...(over.thing ?? {}) }]),
] });
const TIMELINE = [
  { number: 4, snapshot_id: 4, published_at: "2026-11-29T12:00:00Z", digest: "d4", window_id: 40, taken_at: "2026-11-29T11:50:00Z" },
  { number: 5, snapshot_id: 5, published_at: "2026-11-30T12:00:00Z", digest: "d5", window_id: 41, taken_at: "2026-11-30T11:50:00Z" },
  { number: 6, snapshot_id: 6, published_at: "2026-12-02T12:00:00Z", digest: "d6", window_id: 42, taken_at: "2026-12-02T11:50:00Z" },
];
const CLAIMS = [{ slug: BOTTLE, id: "c1", status: "locked", window_id: 30, submitted_at: "2026-10-03T00:00:00Z", decided_at: "2026-10-04T00:00:00Z" }];

function stubDb({ timeline = TIMELINE, worlds = { d4: sealedWorld(), d5: sealedWorld(), d6: sealedWorld() }, claims = CLAIMS, fail = null } = {}) {
  const asked = [];
  const query = async (sql, args = []) => {
    const flat = sql.replace(/\s+/g, " ").trim();
    asked.push(flat);
    if (fail && fail.test(flat)) throw new Error("the store did not answer");
    if (/FROM settlements s/.test(flat)) return { rows: timeline };
    if (/FROM world_snapshot_folds/.test(flat)) return { rows: worlds[args[0]] ? [{ state: JSON.stringify(worlds[args[0]]) }] : [] };
    if (/FROM claims/.test(flat)) return { rows: claims.filter((c) => args[0].includes(c.slug) && args[1].includes(c.status) && Date.parse(c.submitted_at) <= Date.parse(args[2])) };
    throw new Error(`the classifier asked a question it must not: ${flat.slice(0, 120)}`);   // a registry read, a marks read: today's world
  };
  return { db: { query }, asked };
}
const resolve = (events, store = stubDb(), opts = {}) => resolveTransfers(store.db, events, { houseOf, ...opts });
const only = async (events, store, opts) => (await resolve(events, store, opts)).transfers[0];

test("PROVED: sol's bottle, set down by dom and given by sol's welcomed, stood on sol's tray in S5, the settlement in force at the word; the proof names that tray, the giving household, the version and the settlement", async () => {
  const r = await only(record());
  assert.deepEqual([r.status, r.ground, r.giverHouse, r.takerHouse, r.settlement, r.version, r.live], ["proved", "sol/tray", "hh:sol", "hh:dom", 5, "c1", true]);
  assert.equal(r.digest, "d5");
  const all = await resolve(record());
  assert.deepEqual([...all.proved.keys()], [BOTTLE]);
  assert.deepEqual(all.unprovable, []);
});

// THE SOVEREIGN BOTTLE (the census of 9 December; Bevel on POS-1316, 2026-12-09): in S202's published World Sol's bottle is itself
// `sovereign: true` (its own household's thing inside its own household's parcel), a `thing` placed on the welcome tray, which is sovereign
// and names the household. "The rule-3 walk should start above the transferred thing": the nearest sovereign STRICT placement ancestor.
const SOVEREIGN_BOTTLE = { kind: "thing", sovereign: true };

test("THE SOVEREIGN BOTTLE: a thing the sealed World prints sovereign in its own right is judged on its nearest sovereign strict placement ancestor, the tray, never on itself; proved, named on the tray, a welcome to apply", async () => {
  const all = await resolve(record(), stubDb({ worlds: { d5: sealedWorld({ thing: SOVEREIGN_BOTTLE }) } }));
  const r = all.transfers[0];
  assert.deepEqual([r.status, r.ground, r.giverHouse, r.settlement, r.version], ["proved", "sol/tray", "hh:sol", 5, "c1"], `${r.why ?? ""} ${r.detail ?? ""}`);
  assert.deepEqual([...all.proved.keys()], [BOTTLE], "the welcome the projection applies");
  assert.deepEqual(all.unprovable, []);
  // the seal, version and digest checks still stand in front of it
  const late = await only(record({ drop: [undefined, "2026-11-30T12:30:00Z"] }), stubDb({ worlds: { d5: sealedWorld({ thing: SOVEREIGN_BOTTLE }) } }));
  assert.deepEqual([late.status, late.why], ["unprovable", UNPROVABLE.SET_DOWN_UNSEALED]);
  const notKept = await only(record(), stubDb({ worlds: {} }));
  assert.deepEqual([notKept.status, notKept.why], ["unprovable", UNPROVABLE.NOT_RETAINED]);
});

test("THE NEAREST ANCESTOR, EVEN A FOREIGN ONE: a sovereign bottle on ana's stall, which stands on sol's tray, stood on ana's ground; the walk stops there and never skips up to the giver's tray", async () => {
  const world = sealedWorld({ thing: { ...SOVEREIGN_BOTTLE, placementParent: "ana/stall" } });
  world.marks.push({ id: "ana/stall", kind: "sited", by: "ana", declared_household: "hh:ana", sovereign: true, placementParent: "sol/tray" });
  const all = await resolve(record(), stubDb({ worlds: { d5: world } }));
  assert.deepEqual([all.transfers[0].status, all.transfers[0].why, all.transfers[0].ground], ["none", "ground-is-not-the-givers", "ana/stall"]);
  assert.equal(all.proved.size, 0, "no welcome");
  // a sovereign bottle under no mark at all is the commons, a proved nothing: not itself as its ground
  const bare = await only(record(), stubDb({ worlds: { d5: sealedWorld({ thing: { ...SOVEREIGN_BOTTLE, placementParent: null } }) } }));
  assert.deepEqual([bare.status, bare.why], ["none", "no-ground-above-it"]);
});

test("LOST OR CYCLIC ANCESTRY OF A SOVEREIGN THING GRANTS NOTHING: a parent the sealed World lacks, or a loop back through the thing, is unprovable, named and listed, never the thing's own ground", async () => {
  const lost = sealedWorld({ thing: { ...SOVEREIGN_BOTTLE, placementParent: "ghost/room" } });
  const loop = sealedWorld({ thing: { ...SOVEREIGN_BOTTLE, placementParent: "sol/cup" } });
  loop.marks.push({ id: "sol/cup", kind: "sited", by: "sol", declared_household: "hh:sol", placementParent: BOTTLE });
  for (const [name, world, detail] of [["a lost parent", lost, /does not reach a sovereign ground/], ["a loop through the thing", loop, /loops/]]) {
    const all = await resolve(record(), stubDb({ worlds: { d5: world } }));
    assert.deepEqual([all.transfers[0].status, all.transfers[0].why], ["unprovable", UNPROVABLE.NO_GROUND], name);
    assert.match(all.transfers[0].detail, detail, name);
    assert.equal(all.proved.size, 0, `${name}: no welcome`);
    assert.deepEqual(all.unprovable.map((a) => a.thing), [BOTTLE], `${name}: on the named list`);
  }
});

test("H1 · THE SEAL MUST CONTAIN THE ANSWERED SET-DOWN: a set-down written after the World in force was sealed is unprovable, before either ground outcome (giver's old ground, third household's old ground), with no welcome and on the named list", async () => {
  // LAW §Rivet's FIX on #1296 (H1): "the retained seal must contain the answered set-down, else named unprovable before either ground outcome"
  const late = { drop: [undefined, "2026-11-30T12:30:00Z"] };   // S5 was sealed 11:50; the set-down came 40 minutes later
  for (const [name, world] of [["the giver's old ground", sealedWorld()], ["a third household's old ground", sealedWorld({ thing: { placementParent: "ana/den" } })]]) {
    const all = await resolve(record(late), stubDb({ worlds: { d5: world } }));
    assert.deepEqual([all.transfers[0].status, all.transfers[0].why], ["unprovable", UNPROVABLE.SET_DOWN_UNSEALED], name);
    assert.match(all.transfers[0].detail, /after S5 was sealed/, name);
    assert.equal(all.proved.size, 0, `${name}: no derived welcome`);
    assert.deepEqual(all.unprovable.map((a) => a.thing), [BOTTLE], `${name}: on the named list`);
  }
  const noWorldRead = stubDb();
  await resolve(record(late), noWorldRead);
  assert.ok(!noWorldRead.asked.some((q) => /world_snapshot_folds|FROM claims/.test(q)), "answered from the record alone: no World and no claim is read for it");
  // the boundary and the unread case
  assert.equal((await only(record({ drop: [undefined, "2026-11-30T11:50:00Z"] }))).status, "proved", "written at the seal's own instant: contained");
  const noInstant = await only(record({ drop: [undefined, null] }));
  assert.deepEqual([noInstant.status, noInstant.why], ["unprovable", UNPROVABLE.SET_DOWN_UNSEALED], "an unread set-down instant is not proof either");
});

test("THE SETTLEMENT IN FORCE IS THE LAST PUBLISHED AT OR BEFORE THE WORD: before S5's publication it is S4, at its publication it is S5, and a snapshot that is merely nearby or unpublished is never the answer", async () => {
  const at = (iso) => inForceAt(TIMELINE, Date.parse(iso)).settlement?.number;
  assert.equal(at("2026-11-30T11:59:59Z"), 4);
  assert.equal(at("2026-11-30T12:00:00Z"), 5, "the instant it was published");
  assert.equal(at("2026-12-02T11:59:59Z"), 5, "S6 was sealed at 11:50 but published at 12:00: a sealed snapshot is not a World in force");
  assert.equal(at("2026-12-02T12:00:00Z"), 6);
  // a settlement row with no publication time is not published, whatever its snapshot says
  const unpublished = [...TIMELINE, { number: 7, snapshot_id: 7, published_at: null, digest: "d7", window_id: 43, taken_at: "2026-12-01T09:00:00Z" }];
  assert.equal(inForceAt(unpublished, Date.parse("2026-12-01T10:00:00Z")).settlement.number, 5, "S7 was sealed before the word and never published: not in force");
  // the answer the classifier reads follows it: the word at 10:00 on 12-01 reads S5's World, not S4's and not the sealed-but-unpublished
  const store = stubDb({ worlds: { d4: sealedWorld({ thing: { placementParent: "ana/den" } }), d5: sealedWorld(), d6: sealedWorld({ thing: { placementParent: "ana/den" } }) } });
  assert.equal((await only(record(), store)).ground, "sol/tray");
  assert.deepEqual(store.asked.filter((q) => /world_snapshot_folds/.test(q)).length, 1, "only the World in force was read");
});

test("A NUMBER MISSING AFTER THE SETTLEMENT IN FORCE IS NOT PROOF: S5 followed by S7 (no S6 row) may hide a settlement published before the word, so the transfer is unprovable, named", async () => {
  const gap = TIMELINE.filter((s) => s.number !== 6).concat([{ number: 7, snapshot_id: 7, published_at: "2026-12-03T12:00:00Z", digest: "d7", window_id: 43, taken_at: "2026-12-03T11:50:00Z" }]);
  const r = await only(record(), stubDb({ timeline: gap, worlds: { d5: sealedWorld() } }));
  assert.deepEqual([r.status, r.why], ["unprovable", UNPROVABLE.SETTLEMENT_GAP]);
  assert.match(r.detail, /S6 has no row/);
});

test("NO GRANT FROM TODAY'S WORLD: the classifier asks only the settlements, the kept World in force and the claims; a transfer is proved on the tray S5 held even where nothing else is asked, and a store that holds only a different World cannot change the answer", async () => {
  const store = stubDb();
  await resolve(record(), store);
  assert.ok(store.asked.every((q) => /FROM settlements s|FROM world_snapshot_folds|FROM claims/.test(q)), `asked: ${store.asked.join(" | ")}`);
  assert.ok(!store.asked.some((q) => /registry|households|marks|parent/i.test(q.replace(/world_snapshot|settlements s LEFT JOIN world_snapshots/g, ""))), "today's registry and today's marks are never read");
  // today's parent chain (S6's World, after the word) moved the bottle under ana's den: the answer is still the tray it stood on at the word
  const moved = stubDb({ worlds: { d4: sealedWorld(), d5: sealedWorld(), d6: sealedWorld({ thing: { placementParent: "ana/den" } }) } });
  assert.equal((await only(record(), moved)).ground, "sol/tray", "a container that moved after the word moves nothing here");
});

test("THE GIVING HOUSEHOLD IS THE ROW'S, NOT TODAY'S: sol's house recorded hh:sol on the word, and a registry that today files sol elsewhere cannot unprove it or give the tray to another house", async () => {
  const today = (h) => ({ sol: "hh:elsewhere", dom: "hh:dom" })[h] ?? h;
  const r = (await resolveTransfers(stubDb().db, record(), { houseOf: today })).transfers[0];
  assert.deepEqual([r.status, r.giverHouse, r.ground], ["proved", "hh:sol", "sol/tray"]);
});

test("NONE IS NOT UNPROVABLE: a bottle that stood on a third household's ground, or under no mark (the commons), proves it conferred nothing and is not a repair case", async () => {
  const onAna = await only(record(), stubDb({ worlds: { d5: sealedWorld({ thing: { placementParent: "ana/den" } }) } }));
  assert.deepEqual([onAna.status, onAna.why, onAna.ground], ["none", "ground-is-not-the-givers", "ana/den"]);
  const bare = await only(record(), stubDb({ worlds: { d5: sealedWorld({ thing: { placementParent: null } }) } }));
  assert.deepEqual([bare.status, bare.why], ["none", "no-ground-above-it"]);
  const all = await resolve(record(), stubDb({ worlds: { d5: sealedWorld({ thing: { placementParent: "ana/den" } }) } }));
  assert.deepEqual(all.unprovable, [], "not on the list");
  assert.equal(all.proved.size, 0, "and no welcome");
});

test("EACH UNPROVABLE CASE IS NAMED, grants no welcome, and lands on the list: the reason is the one the record gives", async () => {
  const cases = [
    ["no instant on the word", record({ word: word(12, "sol", "welcomed", "set-down", 11, "dom", { at: null }) }), stubDb(), UNPROVABLE.WORD_INSTANT],
    ["the word's row recorded no household", record({ word: word(12, "sol", "welcomed", "set-down", 11, "dom", { household: null }) }), stubDb(), UNPROVABLE.HOUSEHOLD],
    ["the answered act's row recorded no household", record({ drop: [null] }), stubDb(), UNPROVABLE.HOUSEHOLD],
    ["no settlement was published before the word", record(), stubDb({ timeline: TIMELINE.filter((s) => s.number > 5) }), UNPROVABLE.NO_SETTLEMENT],
    ["the settlement in force names no snapshot", record(), stubDb({ timeline: TIMELINE.map((s) => (s.number === 5 ? { ...s, snapshot_id: null, digest: null, window_id: null, taken_at: null } : s)) }), UNPROVABLE.NO_SNAPSHOT],
    ["the sealed World is not kept", record(), stubDb({ worlds: {} }), UNPROVABLE.NOT_RETAINED],
    ["the thing is not in the sealed World", record(), stubDb({ worlds: { d5: sealedWorld({ thing: null }) } }), UNPROVABLE.THING_ABSENT],
    ["the chain of parents does not reach a ground", record(), stubDb({ worlds: { d5: sealedWorld({ thing: { placementParent: "ghost/room" } }) } }), UNPROVABLE.NO_GROUND],
    ["the ground names no household", record(), stubDb({ worlds: { d5: sealedWorld({ tray: { declared_household: undefined } }) } }), UNPROVABLE.GROUND_HOUSE],
  ];
  for (const [name, events, store, why] of cases) {
    const all = await resolve(events, store);
    assert.deepEqual([all.transfers[0].status, all.transfers[0].why], ["unprovable", why], name);
    assert.equal(all.proved.size, 0, `${name}: grants no welcome`);
    assert.deepEqual(all.unprovable.map((a) => a.why), [why], `${name}: on the named list`);
    assert.ok(all.unprovable[0].detail, `${name}: with its detail`);
  }
});

test("THE VERSION MUST BE THE ONE THE SEAL SHOWS: a claim locked between S5's seal and the word means the sealed World shows another version of the thing, so the transfer is unprovable; locked before the seal it is proved", async () => {
  const amended = [...CLAIMS, { slug: BOTTLE, id: "c2", status: "locked", window_id: 41, submitted_at: "2026-11-30T20:00:00Z", decided_at: "2026-11-30T21:00:00Z" }];
  const r = await only(record(), stubDb({ claims: amended }));
  assert.deepEqual([r.status, r.why], ["unprovable", UNPROVABLE.VERSION]);
  assert.match(r.detail, /c2.*c1/s);
  const before = [...CLAIMS, { slug: BOTTLE, id: "c2", status: "locked", window_id: 40, submitted_at: "2026-11-30T09:00:00Z", decided_at: "2026-11-30T10:00:00Z" }];
  const ok = await only(record(), stubDb({ claims: before }));
  assert.deepEqual([ok.status, ok.version], ["proved", "c2"], "control: an amendment sealed before S5 is the version both sides read");
  const none = await only(record(), stubDb({ claims: [] }));
  assert.deepEqual([none.status, none.why], ["unprovable", UNPROVABLE.VERSION], "a thing with no claim at all has no version to prove");
});

test("EVERY PLACED TRANSFER IS CLASSIFIED, live or not: a transfer whose thing has since been taken is still listed (a repair may need it), says it is not live, and grants nothing", async () => {
  const later = ownershipEvents([take(10, "dom"), drop(11, "dom"), take(13, "ana", "hh:ana", "2026-12-01T12:00:00Z")], [word(12, "sol", "welcomed", "set-down", 11, "dom")]);
  const all = await resolve(later, stubDb({ worlds: {} }));
  assert.deepEqual(all.transfers.map((a) => [a.thing, a.live, a.status, a.why]), [[BOTTLE, false, "unprovable", UNPROVABLE.NOT_RETAINED]]);
  assert.equal(all.denominator, 1);
  assert.equal(all.live.size, 0);
  assert.equal(all.unprovable.length, 1, "on the list though not live");
});

test("NOTHING IS READ FOR A RECORD WITH NO TRANSFER: a welcomed on a take, or no owner's word at all, asks the store nothing", async () => {
  const none = stubDb();
  const held = ownershipEvents([take(10, "dom")], [word(11, "sol", "welcomed", "take", 10, "dom")]);
  assert.deepEqual((await resolve(held, none)).transfers, []);
  assert.deepEqual((await resolve([], none)).transfers, []);
  assert.deepEqual(none.asked, [], "not one query");
});

test("A STORE THAT CANNOT ANSWER IS SAID, NEVER READ AS 'NOT PROVED': the classifier throws, naming the transfer, so no settlement is built from a record it could not read", async () => {
  await assert.rejects(resolve(record(), stubDb({ fail: /FROM claims/ })), /a transfer's context could not be read \(sol\/bottle, word 12\)/);
  await assert.rejects(resolve(record(), stubDb({ fail: /FROM settlements s/ })), /the store did not answer/);
});

test("THE COUNT'S REPORT: the denominator, the three answers, the reasons and the named list; the first repair case is named and asserted nothing about — the record answers whether it holds a transfer and what the classifier made of it", async () => {
  assert.equal(FIRST_REPAIR_CASE, "sol-am-lichterfenster/einhornpipi-bottle-01");
  const REPAIR = FIRST_REPAIR_CASE;
  const rows = ownershipEvents([
    take(10, "dom"), drop(11, "dom"),
    take(20, "dom", undefined, "2026-11-30T09:00:00Z", REPAIR), drop(21, "dom", undefined, "2026-11-30T09:30:00Z", REPAIR),
  ], [word(12, "sol", "welcomed", "set-down", 11, "dom"), word(22, "sol-am-lichterfenster", "welcomed", "set-down", 21, "dom", { object: REPAIR, household: "hh:sol" })]);   // that thing's maker, and so its owner, is `sol-am-lichterfenster`
  const world = sealedWorld();
  world.marks.push({ id: REPAIR, kind: "sited", by: "sol", declared_household: "hh:sol", placementParent: "sol/tray" });
  // the bottle is kept in S5; the repair case's thing has no claim at all, so its version cannot be proved
  const result = await resolve(rows, stubDb({ worlds: { d5: world } }));
  const report = reportOf(result);
  assert.equal(report.denominator, 2);
  assert.deepEqual([report.proved, report.none, report.unprovable], [1, 0, 1]);
  assert.deepEqual(report.by_reason, { [UNPROVABLE.VERSION]: 1 });
  assert.deepEqual(report.list.map((e) => [e.thing, e.why]), [[REPAIR, UNPROVABLE.VERSION]]);
  assert.deepEqual(report.repair_cases, [{ thing: REPAIR, present: true, answers: [{ word: "22", status: "unprovable", why: UNPROVABLE.VERSION, live: true }] }]);
  // a record that holds no transfer of the case does not pretend to: present is false, and nothing is listed for it
  const absent = reportOf(await resolve(record(), stubDb()));
  assert.deepEqual(absent.repair_cases, [{ thing: REPAIR, present: false, answers: [] }]);
  assert.equal(absent.denominator, 1);
});

test("THE WALK: the nearest sovereign ground above a thing, a commons thing, a thing the World lacks and a chain it does not complete are four different answers", () => {
  const w = sealedWorld();
  assert.equal(groundIn(w, BOTTLE).ground.id, "sol/tray");
  assert.equal(groundIn(w, "ghost/x").absent, true);
  assert.deepEqual([groundIn({ marks: [{ id: "a/b", kind: "sited" }] }, "a/b").ground, groundIn({ marks: [{ id: "a/b", kind: "sited" }] }, "a/b").bare], [null, true]);
  assert.deepEqual([groundIn({ marks: [{ id: "a/b", kind: "sited", parent: "gone" }] }, "a/b").ground, groundIn({ marks: [{ id: "a/b", kind: "sited", parent: "gone" }] }, "a/b").bare], [null, undefined]);
  const loop = { marks: [{ id: "a/b", kind: "sited", parent: "a/c" }, { id: "a/c", kind: "sited", parent: "a/b" }] };
  assert.deepEqual([groundIn(loop, "a/b").ground, groundIn(loop, "a/b").bare, groundIn(loop, "a/b").cyclic], [null, undefined, true], "a loop completes nothing");
  // STRICT: the walk starts above the thing, so a sovereign thing (or a parcel) is never its own ground
  assert.equal(groundIn(sealedWorld({ thing: SOVEREIGN_BOTTLE }), BOTTLE).ground.id, "sol/tray");
  assert.equal(groundIn(w, "sol/tray").ground.id, "sol/plot", "a sovereign tray's ground is the parcel above it");
  assert.deepEqual([groundIn(w, "sol/plot").ground, groundIn(w, "sol/plot").bare], [null, true], "a parcel with nothing above it is the commons, not its own ground");
  const selfLoop = { marks: [{ id: "a/b", kind: "sited", sovereign: true, parent: "a/b" }] };
  assert.deepEqual([groundIn(selfLoop, "a/b").ground, groundIn(selfLoop, "a/b").cyclic], [null, true], "a mark that is its own parent is a loop, not a ground");
});
