// world-settlement-town-fields.test.mjs — /world/state TAKES THE TOWN'S OWN WORDS ON ITS OWN MARKS FROM THE WORLD
// THAT SAME SETTLEMENT PRINTED (POS-2050, A).
//
//   node --test test/world-settlement-town-fields.test.mjs
//
// THE RIG. test/world-settlement.test.mjs's store and seals (test/helpers/settlement-seed.mjs), with two more settlements, S12
// and S13, each holding two marks of the town's: a notice board (words) and a wheelhouse (a timetable, a field that is not
// text). Every row in the store still says what the town first wrote. Each settlement's tag is a commit of its own, in a shared
// clone of the office's world clone, whose WORLD/world-state.json says what the town has written since: S12's words and four
// stops, S13's words and five. Everything here is invented.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { settlementRig, MARKS, WORLD, LAW_SHA } from "./helpers/settlement-seed.mjs";
import { servedSettlement, resetSettlementCaches, townAuthoredFields } from "../src/world-settlement.mjs";

const store = await startStore({ db: "world_settlement_town_fields_test" });
after(() => store.stop());
const skip = store.skip ?? false;
const { owner, asOffice, seal, seed, speak } = settlementRig(store);

// A shared clone of the world clone (its objects borrowed, nothing written to it), so a test can add printed Worlds of its own.
const REPO = join(tempDir("town-fields-world-"), "world");
execFileSync("git", ["clone", "-q", "--shared", "--no-checkout", WORLD, REPO]);
after(() => rmSync(join(REPO, ".."), { recursive: true, force: true }));
const git = (input, ...a) => execFileSync("git", ["-C", REPO, ...a], { encoding: "utf8", input }).trim();
/** A commit whose WORLD/world-state.json is `state`, on top of the law: the World one settlement printed. */
function printed(state) {
  const blob = git(JSON.stringify(state, null, 2), "hash-object", "-w", "--stdin");
  const world = git(`100644 blob ${blob}\tworld-state.json\n`, "mktree");
  const tree = git(`040000 tree ${world}\tWORLD\n`, "mktree");
  return git("", "-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", tree, "-p", LAW_SHA, "-m", "a printed World");
}

const box = (x, y, w, h) => ({ at: { x, y }, extent: { w, h } });
const BOARD = { slug: "the-town/notice-board", kind: "sited", owner: "the-town", body: "Stamps change hands at every crossing.", geometry: box(200, 200, 4, 4), parent: null, data: { date: "2026-09-04T00:00:00Z", tier: "constitution" } };
const WHEEL = { slug: "the-town/wheelhouse", kind: "sited", owner: "the-town", body: "The ferry's wheelhouse.", geometry: box(220, 200, 4, 4), parent: null,
  data: { date: "2026-09-04T00:00:01Z", tier: "constitution", mechanic: "timetable", timetable: { stops: ["quay", "mill", "ford"], every_min: 60 } } };
const SIGN = { slug: "the-town/plot-sign", kind: "sited", owner: "the-town", body: "Mind the step.", geometry: box(10, 10, 2, 2), parent: null, data: { date: "2026-09-04T00:00:02Z", tier: "market" } };

// What each printout folded from the files: the town's newer fields, and (to show they are NOT taken) a different place,
// standing, stamps and holder, and a resident's bench that says something else again.
const printedBoard = (words, extra = {}) => ({ id: BOARD.slug, kind: "sited", by: "the-town", household: "the-town", tier: "market", date: "2026-12-29T00:00:00Z",
  at: { x: 999, y: 999 }, extent: { w: 1, h: 1 }, stamps: 77, weight: 77, held_by: "rei", body: words, ...extra });
const printedWheel = (stops) => ({ id: WHEEL.slug, kind: "sited", by: "the-town", household: "the-town", tier: "constitution", date: "2026-12-14T00:00:00Z",
  at: { x: 220, y: 200 }, extent: { w: 4, h: 4 }, stamps: 0, weight: 0, body: "The ferry's wheelhouse.", mechanic: "timetable", timetable: { stops, every_min: 60 } });
const printedBench = { id: "cy/bench", kind: "sited", by: "cy", household: "cy", tier: "market", at: { x: 300, y: 300 }, extent: { w: 4, h: 4 }, body: "A bench, painted green." };
const printedSign = { id: SIGN.slug, kind: "sited", by: "the-town", household: "the-town", tier: "market", at: { x: 10, y: 10 }, extent: { w: 2, h: 2 }, body: "Mind the new step." };

// A property of the town's (no place of its own: its parent is the mark it is filed under, which the fold derives and draws its
// edge from). Its printout files it under the wheelhouse and gives it a new default; the store's seal has it under the board.
const LIMIT = { slug: "the-town/board-limit", kind: "property", owner: "the-town", body: "How many notices the board holds.", geometry: null, parent: BOARD.slug,
  data: { date: "2026-09-04T00:00:03Z", tier: "constitution", name: "limit", of: BOARD.slug, default: 5 } };
const printedLimit = { id: LIMIT.slug, kind: "property", by: "the-town", household: "the-town", tier: "constitution", parent: WHEEL.slug,
  body: "How many notices the board holds.", name: "limit", of: BOARD.slug, default: 7 };

const S12_WORDS = "Stamps change hands until the noon crossing on 31 December.";
const S13_WORDS = "Residents can't pay each other in stamps after the noon crossing on 31 December.";
const TAG12 = printed({ marks: [printedBoard(S12_WORDS), printedWheel(["quay", "mill", "ford", "weir"]), printedBench, printedSign] });
const TAG13 = printed({ marks: [printedBoard(S13_WORDS, { status: "open" }), printedWheel(["quay", "mill", "ford", "weir", "jetty"]), printedBench, printedSign, printedLimit] });

const base = [MARKS.plot, MARKS.bench];
async function seedTown({ s13Marks = [...base, BOARD, WHEEL] } = {}) {
  await seed({ cutover: "S10" });
  const at = (n) => ({ counted: true, cutover: "S10", settlement_inferred: n, how: "row" });
  return owner(async (c) => {
    for (const id of [502, 503]) {
      const opens = new Date(Date.UTC(2026, 9, 2, 6) + (id - 502) * 12 * 3600e3).toISOString();
      await c.query("INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $2::timestamptz + interval '12 hours', 'closed', $2)", [id, opens]);
    }
    const s12 = await seal(c, { id: 3, window: 502, number: 12, marks: [...base, BOARD, WHEEL], stances: at(12) });
    const s13 = await seal(c, { id: 4, window: 503, number: 13, marks: s13Marks, stances: at(13) });
    await c.query("UPDATE settlements SET tag_sha = $1 WHERE number = 12", [TAG12]);
    await c.query("UPDATE settlements SET tag_sha = $1 WHERE number = 13", [TAG13]);
    resetSettlementCaches();
    return { s12, s13 };
  });
}
const serve = (opts = {}) => asOffice((p) => servedSettlement(p, { worldRepo: REPO, ...opts }));
const markOf = (state, id) => state.marks.find((m) => m.id === id);

test("each settlement's town marks carry the words and the timetable its own printout wrote, never the newest World's", { skip }, async () => {
  const { s12, s13 } = await seedTown();
  const now = await serve();
  assert.equal(now.meta.as_of.settlement, "S13");
  assert.equal(markOf(now, BOARD.slug).body, S13_WORDS);
  assert.equal(markOf(now, BOARD.slug).status, "open", "a field the store never had is the town's too");
  assert.equal(markOf(now, BOARD.slug).date, "2026-12-29T00:00:00Z");
  assert.deepEqual(markOf(now, WHEEL.slug).timetable.stops, ["quay", "mill", "ford", "weir", "jetty"]);

  const older = await serve({ settlement: "S12" });
  assert.equal(older.meta.as_of.settlement, "S12");
  assert.equal(markOf(older, BOARD.slug).body, S12_WORDS);
  assert.equal(markOf(older, BOARD.slug).status, undefined, "S12 printed no status");
  assert.deepEqual(markOf(older, WHEEL.slug).timetable.stops, ["quay", "mill", "ford", "weir"]);

  // The seal's digest is named as it always was, and meta says it covers the store's fields only.
  assert.equal(now.meta.as_of.digest, s13);
  assert.equal(older.meta.as_of.digest, s12);
  assert.equal(now.meta.as_of.tag_sha, TAG13);
  assert.match(now.meta.town_authored.from, new RegExp(TAG13));
  assert.match(older.meta.town_authored.from, new RegExp(TAG12));
  assert.deepEqual(now.meta.town_authored.taken, [BOARD.slug, WHEEL.slug]);
  assert.match(now.meta.town_authored.digest, /covers the store's fields only/);
});

test("place, standing, stamps and the hands stay the store's; a resident's mark is never touched", { skip }, async () => {
  await seedTown();
  const r = await serve();
  const board = markOf(r, BOARD.slug);
  assert.deepEqual(board.at, BOARD.geometry.at, "the store's place, not the file's");
  assert.deepEqual(board.extent, BOARD.geometry.extent);
  assert.equal(board.tier, "constitution", "the store's derived standing");
  assert.equal(board.stamps, 0);
  assert.equal(board.held_by, undefined, "the store says nobody holds it");
  assert.equal(markOf(r, "cy/bench").body, "A bench.", "another household's words are the store's");
});

test("the kept World, the cached answer and the digest are the seal's: the substituted fields live only in this answer", { skip }, async () => {
  const { s13 } = await seedTown();
  const first = await serve();
  assert.equal(markOf(first, BOARD.slug).body, S13_WORDS);
  const [kept] = await owner(async (c) => (await c.query("SELECT state FROM world_snapshot_folds WHERE digest = $1", [s13])).rows);
  const keptBoard = JSON.parse(kept.state).marks.find((m) => m.id === BOARD.slug);
  assert.equal(keptBoard.body, BOARD.body, "world_snapshot_folds keeps the seal's own fold");
  assert.equal(keptBoard.timetable, undefined);

  // The same settlement from a clone that lacks the tag's commit: the cached SERVED and LABELLED marks answer, and they
  // still say the store's words, so nothing above wrote into them. It is said, never pretended.
  const bare = await asOffice((p) => servedSettlement(p, { worldRepo: WORLD }));
  assert.equal(bare.meta.built, undefined, "served from the cache");
  assert.equal(markOf(bare, BOARD.slug).body, BOARD.body);
  assert.deepEqual(markOf(bare, WHEEL.slug).timetable.stops, ["quay", "mill", "ford"]);
  assert.match(bare.meta.town_authored_unread ?? "", /could not be read, so the town's marks are the store's as sealed/);
  assert.equal(bare.meta.town_authored, undefined);
  assert.equal(bare.meta.as_of.digest, s13);

  // And the printed reading itself is shared by every answer at that commit, never written either.
  const again = await serve();
  assert.equal(markOf(again, BOARD.slug).body, S13_WORDS);
  assert.notEqual(markOf(again, BOARD.slug), markOf(bare, BOARD.slug), "a copy, not the cached mark");
});

test("a property of the town's keeps the store's parent, the mark it is filed under, and takes the default its printout wrote", { skip }, async () => {
  await seedTown({ s13Marks: [...base, BOARD, WHEEL, LIMIT] });
  const r = await serve();
  const limit = markOf(r, LIMIT.slug);
  assert.ok(limit, "the property is served");
  assert.equal(limit.parent, BOARD.slug, "the store's parent, which the sealed edges and placement are drawn from, not the file's");
  assert.equal(limit.default, 7, "the default the town wrote, from the printout");
  assert.equal(limit.name, "limit");
  assert.ok(r.meta.town_authored.taken.includes(LIMIT.slug));
  assert.match(r.meta.town_authored.store_keeps, /parent/);
});

test("an opposed town mark stays away though its printout holds it", { skip }, async () => {
  await seedTown({ s13Marks: [...base, BOARD, WHEEL, SIGN] });
  const before = await serve();
  assert.equal(markOf(before, SIGN.slug)?.body, "Mind the new step.", "standing, it takes the file's words");
  const { TOWN_SPEAKER } = await import("../src/town-stance.mjs");
  await speak({ actor: TOWN_SPEAKER, on: SIGN.slug, stance: "opposed", as: "town" });
  resetSettlementCaches();
  const r = await serve();
  assert.equal(markOf(r, SIGN.slug), undefined, "opposed since the seal: the printed file does not bring it back");
  assert.deepEqual(r.meta.opposed.town, [SIGN.slug]);
  assert.ok(!r.meta.town_authored.taken.includes(SIGN.slug));
});

test("townAuthoredFields copies only the town's changed marks, and a class or an unprinted mark is the store's", { skip }, async () => {
  const tag = printed({ marks: [{ id: "the-town/hall", kind: "class", by: "the-town", household: "the-town", class: "hall", body: "a newer law" }, printedBoard("new")] });
  const marks = Object.freeze([
    Object.freeze({ id: "the-town/hall", kind: "class", by: "the-town", household: "the-town", class: "hall" }),
    Object.freeze({ id: BOARD.slug, kind: "sited", by: "the-town", household: "the-town", tier: "constitution", body: "old", timetable: { stops: [] }, town_stance: "neutral" }),
    Object.freeze({ id: "the-town/elsewhere", kind: "sited", by: "the-town", household: "the-town", body: "kept" }),
    Object.freeze({ id: "cy/bench", kind: "sited", by: "cy", household: "cy", body: "A bench." }),
  ]);
  const r = await townAuthoredFields(marks, { tag_sha: tag }, { worldRepo: REPO });
  assert.equal(r.marks[0], marks[0], "a class is the law's, at law_sha");
  assert.equal(r.marks[3], marks[3]);
  assert.equal(r.marks[2], marks[2]);
  assert.equal(r.marks[1].body, "new");
  assert.equal("timetable" in r.marks[1], false, "a field the town took out of its file is out of the answer");
  assert.equal(r.marks[1].town_stance, "neutral", "this read's own label stays");
  assert.deepEqual(r.meta.town_authored.taken, [BOARD.slug]);
  assert.deepEqual(r.meta.town_authored.not_printed, ["the-town/elsewhere"]);
  assert.deepEqual(await townAuthoredFields([marks[3]], { tag_sha: tag }, { worldRepo: REPO }), {}, "no town mark, nothing said");
  assert.match((await townAuthoredFields(marks, { tag_sha: null }, { worldRepo: REPO })).meta.town_authored_unread, /names no commit/);
});
