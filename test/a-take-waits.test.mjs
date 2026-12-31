// a-take-waits.test.mjs — A TAKE WAITS WHEN THE OFFICE CAN'T READ WHO OWNS THE THING (POS-1977).
//
// Through the real hold door (callHoldTool), the real hold record and a real store, over a small published world. While one of the reads
// the owner rests on does not answer, a take or a set-down that turns on whose a thing is refuses and says to try again, writing nothing,
// and the next one is judged on the record; every ordinary read of the World still answers. Every household and thing is invented; everyone stands at
// the Origin unless HOMES puts them elsewhere.
//
//   node --test test/a-take-waits.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { walkStore } from "./helpers/walk-store.mjs";
import { markRecord } from "../src/mark-record.mjs";

const WORLD = worldClone();
const store = await startStore({ db: "a_take_waits" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const repo = tempDir("a-take-waits-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "WORLD2_STANCE_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));

const SHA = "e".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier, parent = null) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property",
  key: klass + "/" + name, data: { class: klass, parent, name, tier, default: dflt, id: "the-town/" + klass + "-" + name } });
const LAW = [
  cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("thing", { extends: "sited" }),
  cls("entity", { extends: "postmark-node" }), cls("resident", { extends: "entity" }),
  prop("postmark-node", "makers", false, "constitution"), prop("thing", "makers", true, "constitution"),
  prop("resident", "holder", true, "constitution"), prop("resident", "capacity", 24, "constitution", "holder"),
  prop("thing", "holder", false, "sovereign"), prop("thing", "capacity", 30, "sovereign", "holder"), prop("thing", "open", true, "sovereign", "holder"),
];
// gus made two cabinets that are shut and a dish that is open; eve made the lamps and stools
const at = (x) => ({ at: { x, y: 0 }, extent: { w: 1, h: 1 } });
const thing = (id, more) => ({ id, by: id.split("/")[0], slug: id.split("/")[1], kind: "sited", class: "thing", ...more });
const CABINET = "sbx-gus/a-cabinet", CABINET2 = "sbx-gus/a-second-cabinet", DISH = "sbx-gus/an-open-dish", LAMP = "sbx-eve/a-lamp", LAMP2 = "sbx-eve/a-second-lamp", LAMP3 = "sbx-eve/a-third-lamp", LAMP4 = "sbx-eve/a-fourth-lamp", STOOL = "sbx-eve/a-stool", STOOL2 = "sbx-eve/a-second-stool", STOOL3 = "sbx-eve/a-third-stool", LAMP5 = "sbx-eve/a-fifth-lamp", LAMP6 = "sbx-eve/a-sixth-lamp", CABINET3 = "sbx-gus/a-third-cabinet", YARD = "sbx-ivy/the-yard";
const HOMES = globalThis.__sbxHomes = {}, YARD_AT = { x: 1000, y: 1000 }, TABLE_AT = { x: 3000, y: 3000 };
// a table away from everything else: four open plates of gus's, and a lamp on the ground beside them
const PLATES = [1, 2, 3, 4].map((i) => "sbx-gus/a-plate-" + i), LAMP7 = "sbx-eve/a-seventh-lamp", byTheTable = (dx) => ({ at: { x: TABLE_AT.x + dx, y: TABLE_AT.y }, extent: { w: 1, h: 1 } });
const MARKS = [thing(CABINET, { holder: true, open: false, ...at(2) }), thing(CABINET2, { holder: true, open: false, ...at(3) }), thing(DISH, { holder: true, ...at(4) }),
  thing(LAMP, at(5)), thing(LAMP2, at(6)), thing(LAMP3, at(7)), thing(LAMP4, at(8)), thing(STOOL, at(9)), thing(STOOL2, at(10)), thing(STOOL3, at(11)), thing(LAMP5, at(12)), thing(LAMP6, at(13)), thing(CABINET3, { holder: true, open: false, ...at(14) }),
  ...PLATES.map((id, i) => thing(id, { holder: true, ...byTheTable(i + 1) })), thing(LAMP7, byTheTable(5)),
  { id: YARD, by: "sbx-ivy", slug: "the-yard", kind: "parcel", at: YARD_AT, extent: { w: 60, h: 60 } }].map((m) => ({ date: "2026-09-01T00:00:00.000Z", ...m }));
const HOUSES = { "sbx-eve-house": ["sbx-eve", "sbx-eve-jr"], "sbx-gus-house": ["sbx-gus"], "sbx-ivy-house": ["sbx-ivy", "sbx-ivy-jr"], "sbx-hal-house": ["sbx-hal"] };

let pool, owner, acts, callHoldTool, resetLawSnapshot, OWNER_WORDS_SQL;
// a set-down's ground is the settlement's own walk over the store (POS-625): it walks these marks, and ivy's yard is her household's
const walk = skip ? null : await walkStore({ db: "a_take_waits_walk", houses: HOUSES, marks: MARKS });
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))) copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  // the world's own where-is, with the few residents in HOMES stood where a test puts them
  copyFileSync(join(WORLD, "tools", "where-is.mjs"), join(repo, "tools", "where-is-pinned.mjs"));
  put("tools/where-is.mjs", ['import * as pinned from "./where-is-pinned.mjs";', 'export * from "./where-is-pinned.mjs";', "export function whereIs(handle, opts) {",
    "  const at = (globalThis.__sbxHomes ?? {})[handle];", '  return at ? { ...at, placed: true, source: "home", mark_id: null } : pinned.whereIs(handle, opts);', "}", ""].join("\n"));
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, ...MARKS] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-C", repo, "-c", "core.autocrlf=false", "add", "-A", "WORLD", "tools"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);
  owner = await store.connect("world2_owner");
  let ord = 0, gh = 9000;
  for (const [slug, residents] of Object.entries(HOUSES)) {
    await owner.query("INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ($1, $2, $1, $3, '2026-08-01', $4)", [slug, ord++, residents, residents[0]]);
    for (const h of residents) await owner.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ($1, $1, $2, '2026-08-01')", [h, gh++]);
  }
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  Object.assign(process.env, { TOWN_CLONE: join(repo, "no-town-clone"), WORLD_CLONE: repo, WORLD_SINGLE_LOG: "", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "hold", W2_GUARDS: "1" });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  acts = await import("../src/world2-acts.mjs");
  const snap = await import("../src/law-snapshot.mjs");
  resetLawSnapshot = snap.resetLawSnapshot;
  await snap.reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === snap.LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  ({ callHoldTool } = await import("../src/world-hold.mjs"));
  ({ OWNER_WORDS_SQL } = await import("../src/hold-record.mjs"));
}
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  resetLawSnapshot?.();
  if (!skip) { (await import("../src/world2-pen.mjs")).__setPoolForTest(null); acts.__setPoolForTest(null); }
  await walk?.stop();
  if (owner) await owner.end(); if (pool) await pool.end(); await store.stop();
});

const as = (h) => ({ household: h, handles: new Set([h]) });
const hold = (who, args, verb = args.to ? "give" : "take") => callHoldTool("world_hold", args, as(who), { verb });
const setDown = (who, id) => hold(who, { thing: id, accept: true }, "drop");
const make = async (who, slug) => { await (await import("../src/world.mjs")).leaveMarkViaOffice(repo, { slug, body: "A " + slug + ".", to: who }, as(who)); return who + "/" + slug; };
const count = async () => (await owner.query("SELECT count(*)::int AS n FROM acts")).rows[0].n;
const lastOn = async (id) => (await owner.query("SELECT id::int AS id, action, actor, payload FROM acts WHERE object = $1 ORDER BY id DESC LIMIT 1", [id])).rows[0];
/** The owner's word on the latest take of a thing, "keep it": the row the word door writes (world-stance.mjs § answerWord). */
const keepIt = async (giver, id) => { const t = await lastOn(id);
  await owner.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload, household) VALUES (now(), 300, $1, 'declare-stance-on', $2, 'stance', $3, $4)",
    [giver, id, JSON.stringify({ stance: "welcomed", answers: "take", act: { act_id: String(t.id), by: t.actor } }), "hh:" + giver + "-house"]); };
/** While a read that "whose is it" rests on does not answer: "words", the words spoken on a thing; "households", the town's household map; "empty", the map with no house in it. Every other read answers. */
const HOUSES_SQL = (sql) => /FROM households\b/i.test(sql);
const READS = { words: (sql) => sql === OWNER_WORDS_SQL, households: HOUSES_SQL, empty: HOUSES_SQL };
const unread = async (which, fn) => {
  let met = 0;
  acts.__setPoolForTest({ query: (sql, params) => { if (!READS[which](String(sql?.text ?? sql))) return pool.query(sql, params);
    met++; return which === "empty" ? Promise.resolve({ rows: [] }) : Promise.reject(new Error("no answer (test)")); } });
  let r; try { r = await fn(); } finally { acts.__setPoolForTest(pool); }
  assert.ok(met > 0, "the read was asked"); return r;
};
let n = 0;
/** Any act at all: the record has moved, so the next reader reads it again. */
const something = () => make("sbx-passer-" + ++n, "a-pebble");
/** ivy takes a thing and its owner tells her to keep it: it is hers. */
const madeIvys = async (id) => { await hold("sbx-ivy", { thing: id }); await keepIt(id.split("/")[0], id); };
const waits = (id) => (e) => { assert.equal(e.code, 503, e.defect + " · " + e.hint); assert.equal(e.defect, "whose " + id + " is could not be read"); assert.match(e.hint, /did not answer\. Nothing was changed; try again shortly\.$/); return true; };
/** The act waits: a 503 that says so, and nothing written. */
const actWaits = async (p, id, note) => { const before = await count(); await assert.rejects(p(), waits(id), note); assert.equal(await count(), before, note + ": nothing written"); };

test("an ordinary read of the World still answers, with every held thing in its holder's hands; and it sets the record right by itself", { skip }, async () => {
  const { worldMarkById, worldFind } = await import("../src/world.mjs");
  const { usableAt, holdRecordNow, investigateMark, kindsHeldBy } = await import("../src/world-kinds.mjs");
  const { heldView, withCarrying } = await import("../src/held-view.mjs");
  // the household map is read once, with the whole record: so its turn is first, before this file has read any
  for (const which of ["empty", "words"]) {
    let shell;
    await unread(which, async () => {
      if (which === "empty") await hold("sbx-eve", { thing: CABINET2 }); // gus's, lent to eve
      shell = await make("sbx-eve", "a-shell-" + which); await hold("sbx-eve", { thing: shell, to: "sbx-hal" });
      await something();
      const rec = await holdRecordNow(); assert.equal(rec.owners, null, which + ": unread, and said so");
      const m = (await worldMarkById(CABINET2)).mark;
      assert.deepEqual([m?.held_by, m?.at], ["sbx-eve", undefined], which + ": in eve's hands, with no place of its own");
      assert.equal((await worldMarkById(shell)).mark?.held_by, "sbx-hal");
      assert.ok(await heldView(), which + ": the hold view");
      assert.ok((await withCarrying({ residents: [{ handle: "sbx-eve" }] })).residents[0].carrying >= 1);
      assert.ok((await kindsHeldBy("sbx-hal")).hands.slots.used >= 1);
      const found = await worldFind({ q: CABINET }, null); // on the ground: find lists what has a place
      assert.deepEqual([found.hits[0]?.id, found.hits[0]?.owner], [CABINET, "sbx-gus"], which + ": find answers, with the last printed owner, else the maker");
      assert.ok(Array.isArray(await usableAt({ actor: "sbx-hal", here: { x: 0, y: 0 }, markIds: [CABINET, DISH] })));
      assert.equal((await investigateMark(DISH)).mark, DISH);
    });
    await holdRecordNow(); // one ordinary read, once it answers again, and no act and no door in between
    for (let i = 0; i < 100 && !(await holdRecordNow()).owners; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal((await holdRecordNow()).owners?.get(shell)?.owner, "sbx-hal", which + ": right again");
  }
});

test("a shut box waits, for everybody and every act, while whose it is can't be read; then it opens to its owner's household alone", { skip }, async () => {
  const coin = await make("sbx-ivy", "a-coin"), hands = { "sbx-ivy-jr": await make("sbx-ivy-jr", "a-spoon"), "sbx-gus": await make("sbx-gus", "a-spoon"), "sbx-hal": await make("sbx-hal", "a-spoon") };
  await madeIvys(CABINET); await hold("sbx-ivy", { thing: coin, to: CABINET }); await setDown("sbx-ivy", CABINET);
  await unread("words", async () => {
    await something();
    for (const [who, spoon] of Object.entries(hands)) for (const args of [{ thing: coin, from: CABINET }, { thing: coin }, { from: CABINET }, { thing: spoon, to: CABINET }])
      await actWaits(() => hold(who, args), CABINET, who + " " + JSON.stringify(args));
  });
  for (const who of ["sbx-gus", "sbx-hal"]) await assert.rejects(hold(who, { thing: hands[who], to: CABINET }), (e) => e.code === 403 && /only its owner's household \(sbx-ivy's\)/.test(e.hint), who);
  assert.equal((await hold("sbx-ivy-jr", { thing: hands["sbx-ivy-jr"], to: CABINET })).did, "give");
  assert.equal((await hold("sbx-ivy", { thing: coin, from: CABINET })).did, "take");
});

test("a take of a thing out of an open box waits while whose it is can't be read, by name or in a draw; then it lands, and the thing is the taker's", { skip }, async () => {
  for (const [which, lamp, args] of [["words", LAMP, { thing: LAMP }], ["words", LAMP2, { from: DISH }], ["households", LAMP3, { thing: LAMP3, from: DISH }], ["empty", LAMP4, { from: DISH }]]) {
    await madeIvys(lamp); await hold("sbx-ivy", { thing: lamp, to: DISH });
    await unread(which, async () => { await something(); await actWaits(() => hold("sbx-hal", args), lamp, which + " " + JSON.stringify(args)); });
    assert.equal((await hold("sbx-hal", args)).did, "take");
    const act = await lastOn(lamp);
    assert.deepEqual([act.action, act.actor, act.payload.owns], ["take", "sbx-hal", true], "put in an open box by its owner: whoever takes it out owns it");
  }
});

test("a set-down waits while its owner, or whose house that is, can't be read, with the thing still in hand; then it is judged on its owner's ground", { skip }, async () => {
  const { worldMarkById } = await import("../src/world.mjs");
  await madeIvys(STOOL);
  for (const [which, who] of [["words", "sbx-ivy"], ["households", "sbx-ivy"], ["empty", "sbx-ivy"]]) await unread(which, async () => {
    await something();
    for (const args of [{ thing: STOOL }, { thing: STOOL, accept: true }]) await actWaits(() => hold(who, args, "drop"), STOOL, which + " " + JSON.stringify(args));
    assert.equal((await worldMarkById(STOOL)).mark?.held_by, who, which + ": still in hand");
  });
  const terms = await hold("sbx-ivy", { thing: STOOL }, "drop");
  assert.equal(terms.recorded, false); assert.match(JSON.stringify(terms), /sbx-ivy's ground/); assert.doesNotMatch(JSON.stringify(terms), /sbx-eve's ground/);
  const down = await hold("sbx-ivy", { thing: STOOL, accept: true }, "drop");
  assert.deepEqual([down.did, down.set_down.owner, down.set_down.made_by, down.set_down.whose], ["drop", "sbx-ivy", "sbx-eve", "your house's"]);
  // the record holding nothing on a thing is an answer: it is its maker's
  await hold("sbx-eve", { thing: STOOL2 });
  assert.equal((await hold("sbx-eve", { thing: STOOL2, accept: true }, "drop")).set_down.owner, "sbx-eve");
});

test("a thing made in hand, set down by its maker, never waits", { skip }, async () => {
  for (const which of ["words", "households", "empty"]) {
    const kite = await make("sbx-eve", "a-kite-" + which);
    await unread(which, async () => {
      await something(); await (await import("../src/world-kinds.mjs")).holdRecordNow(); await import("../src/households.mjs").then((h) => h.householdLookup());
      assert.equal((await hold("sbx-eve", { thing: kite }, "drop")).recorded, false, which + ": the terms, as on any day");
      assert.equal((await hold("sbx-eve", { thing: kite, accept: true }, "drop")).did, "set-down", which);
    });
  }
});

test("each reader that needs the owner says it could not look, and has the answer the next time, though nobody asked before it", { skip }, async () => {
  const { ownershipFor, wordsAwaiting } = await import("../src/world-stance.mjs");
  const { liveUnitDeps } = await import("../src/world-units.mjs");
  const pin = await make("sbx-eve", "a-pin"); await hold("sbx-eve", { thing: pin, to: "sbx-hal" }); // given: hal's
  const deps = await liveUnitDeps();
  // CABINET2 is gus's, lent to eve in the first test: it waits on his word
  const readers = {
    "the owner's word": [() => ownershipFor(pin), (r) => assert.deepEqual(r, { unreadable: "the record did not answer" }), (r) => assert.equal(r.owner, "sbx-hal")],
    "awaiting your word": [() => wordsAwaiting(["sbx-gus"]), (r) => { assert.deepEqual(r.rows, []); assert.match(r.unavailable, /not an answer that nothing waits/); },
      (r) => { assert.equal(r.unavailable, undefined); assert.deepEqual(r.rows.map((x) => [x.thing, x.act, x.by]), [[CABINET2, "take", "sbx-eve"]]); }],
    "whose a shut box is": [() => deps.ownerOf(pin).then((r) => r.owner, (e) => e), (r) => assert.ok(r instanceof Error), (r) => assert.equal(r, "sbx-hal")],
  };
  for (const [name, [ask, unreadIs, thenIs]] of Object.entries(readers)) {
    await unread("words", async () => { await something(); try { unreadIs(await ask()); } catch (e) { e.message = name + ": " + e.message; throw e; } });
    try { thenIs(await ask()); } catch (e) { e.message = name + ", the next time: " + e.message; throw e; }
  }
});

test("a door decides on the record as it stands when it is asked, though an older read of it is still under way", { skip }, async () => {
  const { holdRecordNow } = await import("../src/world-kinds.mjs");
  const deps = await (await import("../src/world-units.mjs")).liveUnitDeps();
  const handOn = (action, actor, id, holder, previous) => owner.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload, household) VALUES (now(), 300, $1, $2, $3, 'holding', $4, $5)",
    [actor, action, id, JSON.stringify({ thing: id, holder, previous_holder: previous, made_by: id.split("/")[0], policy: "cascade" }), "hh:" + actor + "-house"]);
  /** An older read is held open over its rows; "then" happens; the door is asked; the older read is let go. */
  const across = async (then, ask, letGo = 150) => {
    await something();
    let open, begun; const gate = new Promise((r) => { open = r; }), started = new Promise((r) => { begun = r; });
    let first = true;
    acts.__setPoolForTest({ query: async (sql, params) => { const rows = await pool.query(sql, params); if (first && String(sql?.text ?? sql) === OWNER_WORDS_SQL) { first = false; begun(); await gate; } return rows; } });
    try {
      await handOn("take", "sbx-passer-" + n, "sbx-passer-" + n + "/a-pebble", "sbx-passer-" + n, null); // the record has moved
      const older = holdRecordNow(); await started; await new Promise((r) => setTimeout(r, 150));
      await then();
      const answer = ask(); answer.catch(() => {}); await Promise.race([answer.catch(() => {}), new Promise((r) => setTimeout(r, letGo))]); open(); await older;
      return await answer;
    } finally { open(); acts.__setPoolForTest(pool); }
  };
  const { ownerAndHouses } = await import("../src/world-hold.mjs");
  const { titleNow } = await import("../src/world-kinds.mjs");
  const [a, c, d] = await Promise.all([1, 2, 3].map((i) => make("sbx-eve", "a-ring-" + i)));
  const given = (id) => () => handOn("give", "sbx-eve", id, "sbx-ivy", "sbx-eve");
  assert.equal(await across(given(a), () => deps.ownerOf(a).then((r) => r.owner)), "sbx-ivy", "a shut box's door");
  await madeIvys(LAMP6); await setDown("sbx-ivy", LAMP6);
  const word = await wordsOpen(() => across(() => handOn("take", "sbx-hal", LAMP6, "sbx-hal", null), () => speak("sbx-ivy", LAMP6, "neutral"), 3000)); // the word door reads the world and its geometry before it asks
  assert.deepEqual([word.answers, word.act?.by], ["take", "sbx-hal"], "the owner's word answers the take that landed before it was spoken");
  assert.equal((await across(given(c), () => ownerAndHouses(c))).owner, "sbx-ivy", "a set-down");
  assert.equal((await across(given(d), () => titleNow())).owners.get(d).owner, "sbx-ivy", "a take out of an open box");
});

/** The owner's word through its own door (world-stance.mjs § declareStanceViaOffice), with the pens prod has for it. */
const speak = async (who, on, stance, extra = {}) => (await import("../src/world-stance.mjs")).declareStanceViaOffice(repo, { on, stance, handle: who, ...extra }, as(who), { crossing: (await import("../src/crossings.mjs")).currentCrossing() });
async function wordsOpen(fn) {
  const was = [process.env.WORLD_SINGLE_LOG, process.env.W2_PEN];
  Object.assign(process.env, { WORLD_SINGLE_LOG: "1", W2_PEN: "hold,stance", WORLD2_STANCE_URL: store.url("stance_reader") });
  try { return await fn(); } finally { [process.env.WORLD_SINGLE_LOG, process.env.W2_PEN] = was; }
}
after(() => acts?.__setStancePoolForTest?.(null));
const HOUSE_OF = { "sbx-eve": "sbx-eve-house", "sbx-gus": "sbx-gus-house", "sbx-ivy": "sbx-ivy-house" };
let pins = 9900;
/** Somebody joins a household, as the town's register writes it. */
const joins = async (who, housemate) => {
  await owner.query("UPDATE households SET residents = array_append(residents, $1) WHERE slug = $2", [who, HOUSE_OF[housemate]]);
  await owner.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ($1, $1, $2, '2026-12-01')", [who, pins++]);
};

test("a household is everybody who is of it now, at every door, and every reader says the same", { skip }, async () => {
  const { holdRecordNow, holdRecordStats } = await import("../src/world-kinds.mjs");
  await holdRecordNow({ decides: true });
  await joins("sbx-gus-new", "sbx-gus"); await joins("sbx-eve-new", "sbx-eve");
  const says = async (id, who, note) => {
    assert.equal((await holdRecordNow({ decides: true })).owners.get(id)?.owner, who, note + ": this office");
    assert.equal((await (await import("../src/world-kinds.mjs?started-" + note.replace(/\W/g, "-"))).holdRecordNow()).owners.get(id)?.owner, who, note + ": an office just started");
    assert.equal((await holdRecordNow()).owners.get(id)?.owner, who, note + ": an ordinary read");
  };
  // a shut box
  await hold("sbx-ivy", { thing: CABINET3 });
  const gave = await wordsOpen(async () => speak("sbx-gus-new", CABINET3, "welcomed", { accept: { to: "sbx-ivy", act: String((await lastOn(CABINET3)).id) } }));
  assert.equal(gave.answers, "take", JSON.stringify(gave).slice(0, 200));
  await says(CABINET3, "sbx-ivy", "the box");
  const coin = await make("sbx-ivy", "a-coin-for-it"), spoon = await make("sbx-gus", "a-spoon-for-it");
  assert.equal((await hold("sbx-ivy", { thing: coin, to: CABINET3 })).did, "give", "it opens to her");
  await setDown("sbx-ivy", CABINET3);
  await assert.rejects(hold("sbx-gus", { thing: spoon, to: CABINET3 }), (e) => e.code === 403 && /only its owner's household \(sbx-ivy's\)/.test(e.hint), "and to her household alone");
  // a lamp in an open dish
  await hold("sbx-ivy", { thing: LAMP5 });
  await wordsOpen(async () => speak("sbx-eve-new", LAMP5, "welcomed", { accept: { to: "sbx-ivy", act: String((await lastOn(LAMP5)).id) } }));
  await hold("sbx-ivy", { thing: LAMP5, to: DISH }); await hold("sbx-hal", { thing: LAMP5, from: DISH });
  assert.equal((await lastOn(LAMP5)).payload.owns, true, "the act says it changed hands");
  await says(LAMP5, "sbx-hal", "the lamp");
  // coming and going
  await joins("sbx-ivy-new", "sbx-ivy");
  assert.equal((await hold("sbx-ivy-new", { thing: coin, from: CABINET3 })).did, "take", "of the household now");
  await owner.query("UPDATE households SET residents = array_remove(residents, 'sbx-ivy-new') WHERE slug = 'sbx-ivy-house'");
  await assert.rejects(hold("sbx-ivy-new", { thing: coin, to: CABINET3 }), (e) => e.code === 403, "and no longer");
  // a household that changes its name or picture, and nobody's house: the whole record is not read again for it
  await holdRecordNow({ decides: true }); const full = (await holdRecordStats()).fullReads;
  await owner.query("UPDATE households SET name = 'Another name' WHERE slug = 'sbx-hal-house'");
  await holdRecordNow({ decides: true }); assert.equal((await holdRecordStats()).fullReads, full);
});

test("a word on a thing waits while whose it is can't be read, and nothing is written; then it is the owner's word", { skip }, async () => {
  HOMES["sbx-ivy"] = HOMES["sbx-hal"] = HOMES["sbx-ivy-jr"] = HOMES["sbx-eve"] = YARD_AT;
  try {
    // ivy's stool, set down by hal on ivy's yard
    const down = (await lastOn(STOOL)).actor; assert.equal(down, "sbx-ivy");
    HOMES["sbx-hal"] = { x: 0, y: 0 }; await hold("sbx-hal", { thing: STOOL }); HOMES["sbx-hal"] = YARD_AT; await setDown("sbx-hal", STOOL);
    await wordsOpen(async () => {
      for (const which of ["words", "households", "empty"]) await unread(which, async () => {
        await something();
        for (const who of ["sbx-ivy", "sbx-ivy-jr", "sbx-eve"]) for (const stance of ["neutral", "opposed"]) await actWaits(() => speak(who, STOOL, stance), STOOL, which + " · " + who + " " + stance);
      });
      const r = await speak("sbx-ivy-jr", STOOL, "opposed");
      assert.deepEqual([r.answers, r.act.by], ["set-down", "sbx-hal"], "her household's word on its own thing");
      assert.equal((await lastOn(STOOL)).payload.answers, "set-down");
    });
  } finally { for (const h of Object.keys(HOMES)) delete HOMES[h]; }
});

test("whose a thing is rests on one reading of the household map, and the act waits when that can't be read", { skip }, async () => {
  /** The nth read of the household map (its print or the map itself) inside fn does not answer. */
  const nth = async (k, fn, unanswered = () => Promise.reject(new Error("no answer (test)"))) => { let i = 0;
    acts.__setPoolForTest({ query: (sql, params) => (HOUSES_SQL(String(sql?.text ?? sql)) && ++i === k ? unanswered() : pool.query(sql, params)) });
    try { return { ...(await fn().then((ok) => ({ ok }), (err) => ({ err }))), reads: i }; } finally { acts.__setPoolForTest(pool); } };
  HOMES["sbx-ivy"] = HOMES["sbx-ivy-jr"] = YARD_AT;
  try {
    await something(); HOMES["sbx-ivy-jr"] = { x: 0, y: 0 }; await hold("sbx-ivy-jr", { thing: STOOL2 }); await keepIt("sbx-eve", STOOL2); HOMES["sbx-ivy-jr"] = YARD_AT;
    let k = 0, waited = 0;
    for (;;) { // each read in turn, until there is none left to fail
      const before = await count(), r = await nth(++k, () => hold("sbx-ivy-jr", { thing: STOOL2, accept: true }, "drop"));
      if (r.err) { waits(STOOL2)(r.err); assert.equal(await count(), before, "read " + k + ": nothing written"); waited++; continue; }
      assert.deepEqual([r.ok.did, r.ok.staked, r.ok.stake_bounce, r.ok.set_down.owner], ["drop", undefined, undefined, "sbx-ivy-jr"], "read " + k + ": on her own household's ground, free");
      if (r.reads < k) break;
      await hold("sbx-ivy-jr", { thing: STOOL2 });
    }
    assert.ok(waited > 0, "some read of the map decides it");
    delete HOMES["sbx-ivy-jr"]; delete HOMES["sbx-ivy"];
    const spoon = await make("sbx-ivy-jr", "a-spoon-for-the-box"); k = 0; waited = 0;
    for (;;) {
      const r = await nth(++k, () => hold("sbx-ivy-jr", { thing: spoon, to: CABINET3 }));
      if (r.err) { waits(CABINET3)(r.err); waited++; continue; }
      assert.equal(r.ok.did, "give"); if (r.reads < k) break;
      await hold("sbx-ivy-jr", { thing: spoon, from: CABINET3 });
    }
    assert.ok(waited > 0);
    // a word, and a list of words: the owner's household's word on its own thing, or it waits; never judged as somebody else's
    HOMES["sbx-hal"] = HOMES["sbx-ivy"] = YARD_AT; await hold("sbx-hal", { thing: STOOL2 }); await setDown("sbx-hal", STOOL2);
    await wordsOpen(async () => {
      for (const on of [STOOL2, [STOOL2]]) for (const unanswered of [undefined, () => Promise.resolve({ rows: [] })]) for (k = 0; ;) {
        await something();
        const r = await nth(++k, () => speak("sbx-ivy", on, k % 2 ? "opposed" : "neutral"), unanswered), one = r.ok?.results ? r.ok.results[0] : r.ok;
        if (r.err ?? one.refused) waits(STOOL2)(r.err ?? one.refused); else assert.equal(one.answers, "set-down", "read " + k + ": " + JSON.stringify(one).slice(0, 300));
        if (r.reads < k) break;
      }
    });
  } finally { for (const h of Object.keys(HOMES)) delete HOMES[h]; }
});

/** Everybody at the table while fn runs. */
const atTheTable = async (fn) => {
  const who = ["sbx-gus", "sbx-ivy", "sbx-hal", "sbx-eve"]; for (const h of who) HOMES[h] = TABLE_AT;
  try { return await fn(); } finally { for (const h of who) delete HOMES[h]; }
};
/** How many times the owner's words are read inside fn; the reads answer through `through`. */
const ownerReads = async (fn, through = (ask) => ask()) => {
  let reads = 0;
  acts.__setPoolForTest({ query: (sql, params) => { const ask = () => pool.query(sql, params); if (String(sql?.text ?? sql) !== OWNER_WORDS_SQL) return ask(); reads++; return through(ask); } });
  try { return { ...(await fn().then((ok) => ({ ok }), (err) => ({ err }))), reads }; } finally { acts.__setPoolForTest(pool); }
};

test("a take that names no holder, with several in reach: their owners are read once for the whole answer, and when they can't be read the take waits", { skip }, () => atTheTable(async () => {
  const { holdRecordNow } = await import("../src/world-kinds.mjs");
  for (const [i, plate] of PLATES.entries()) { const coin = await make("sbx-gus", "a-table-coin-" + i); await hold("sbx-gus", { thing: coin, to: plate }); }
  await hold("sbx-ivy", { thing: PLATES[1] }); await keepIt("sbx-gus", PLATES[1]); await setDown("sbx-ivy", PLATES[1]);
  await holdRecordNow({ decides: true });
  const before = await count(), answered = await ownerReads(() => hold("sbx-hal", { count: 1 }));
  assert.deepEqual([answered.err?.code, answered.err?.defect], [409, "take from which? 4 holders in reach hold anything"], JSON.stringify(answered.ok));
  assert.equal(answered.err.hint, `${PLATES[1]} (sbx-ivy's, 0 m), ${PLATES[0]} (sbx-gus's, 1 m), ${PLATES[2]} (sbx-gus's, 3 m), ${PLATES[3]} (sbx-gus's, 4 m): name one with from:. Nothing was changed.`);
  assert.deepEqual(answered.err.candidates.map((c) => [c.id, c.owner]), [[PLATES[1], "sbx-ivy"], [PLATES[0], "sbx-gus"], [PLATES[2], "sbx-gus"], [PLATES[3], "sbx-gus"]]);
  assert.equal(answered.reads, 1, "one read for four holders");

  const unanswered = await ownerReads(() => hold("sbx-hal", { count: 1 }), () => Promise.reject(new Error("no answer (test)")));
  assert.ok(waits(PLATES[0])(unanswered.err));
  assert.equal(unanswered.reads, 1, "asked once, and no more");
  assert.equal(await count(), before, "nothing written");
}));

test("somebody else's take isn't kept waiting while the holders in reach are named", { skip }, () => atTheTable(async () => {
  await (await import("../src/world-kinds.mjs")).holdRecordNow({ decides: true });
  let open, begun; const gate = new Promise((r) => { open = r; }), started = new Promise((r) => { begun = r; });
  const { ok, err } = await ownerReads(async () => {
    const naming = hold("sbx-hal", { count: 1 }); naming.catch(() => {});
    await started;
    const other = hold("sbx-eve", { thing: LAMP7 }); other.catch(() => {});
    const first = await Promise.race([other.then((r) => r.did), new Promise((r) => setTimeout(r, 5000, "kept waiting"))]);
    open(); await other; await assert.rejects(naming, (e) => e.code === 409 && /^take from which\? 4 holders/.test(e.defect));
    return first;
  }, async (ask) => { begun(); await gate; return ask(); });
  assert.equal(err, undefined); assert.equal(ok, "take");
}));

test("a take that names no holder, with one in reach: it is taken from as it always was, and waits when what it takes turns on the owner", { skip }, () => atTheTable(async () => {
  for (const [i, plate] of PLATES.entries()) if (i > 0) await hold("sbx-hal", { from: plate });
  await ownerReads(async () => actWaits(() => hold("sbx-eve", { count: 1 }), "sbx-gus/a-table-coin-0", "one in reach"), () => Promise.reject(new Error("no answer (test)")));
  assert.equal((await hold("sbx-eve", { count: 1 })).from, PLATES[0]);
}));

/** `then` happens just before, and `after` just after, the first reading of the household map itself (not its print) inside fn. */
const aroundTheMap = async (fn, { then = async () => {}, after = async () => {} }) => {
  let met = 0;
  acts.__setPoolForTest({ query: async (sql, params) => { const first = /^\s*SELECT slug, ord\b/.test(String(sql?.text ?? sql)) && ++met === 1;
    if (first) await then(); const rows = await pool.query(sql, params); if (first) await after(); return rows; } });
  try { return await fn(); } finally { acts.__setPoolForTest(pool); assert.ok(met > 0, "the map was read"); }
};
/** Somebody already on the roll moves in. */
const movesIn = (who, housemate) => owner.query("UPDATE households SET residents = array_append(residents, $1) WHERE slug = $2", [who, HOUSE_OF[housemate]]);
const leaves = (who, housemate) => owner.query("UPDATE households SET residents = array_remove(residents, $1) WHERE slug = $2", [who, HOUSE_OF[housemate]]);

test("the household map and its print are one reading, and the record is folded by the map as it stands", { skip }, async () => {
  const { holdRecordNow } = await import("../src/world-kinds.mjs");
  const spoon = await make("sbx-lodger", "a-spoon-of-the-lodgers");
  await joins("sbx-lodger", "sbx-gus"); await leaves("sbx-lodger", "sbx-gus"); // of nobody's household, and the roll has moved
  await aroundTheMap(() => holdRecordNow({ decides: true }), { then: () => movesIn("sbx-lodger", "sbx-ivy"), after: () => leaves("sbx-lodger", "sbx-ivy") });
  const rec = await holdRecordNow({ decides: true });
  assert.notEqual(rec.houses("sbx-lodger"), rec.houses("sbx-ivy"), "the record is folded by the map as it stands");
  await assert.rejects(hold("sbx-lodger", { thing: spoon, to: CABINET3 }), (e) => e.code === 403 && /only its owner's household \(sbx-ivy's\)/.test(e.hint));
});

test("the print taken from the map's own rows is the one the store gives, whatever the rows hold", { skip }, async () => {
  const { housesPrint, loadRegistryRows } = await import("../src/registry-store.mjs");
  const same = async (note) => assert.equal(await housesPrint(await loadRegistryRows()), await housesPrint(), note);
  await same("as it stands");
  const odd = ['a "quoted" \\ name', "tab\tand\nline", "caf\u00e9 \u{1F56F}", "\u0001\u007f\u2028", "null", ""];
  await owner.query("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts, formerly) VALUES ('sbx-odd-house', 900, 'x', $1, '2026-08-01', 'sbx-odd', $2, $3)",
    [odd, JSON.stringify([{ id: 332132909, login: 'odd "one"', b: null, aa: [1, true, {}, []] }, { login: "z" }]), odd]);
  await owner.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sbx-Odd', 'sbx-odd', 332132909, '2026-12-01'), ('sbx-odd', '', 0, '2026-12-01')");
  await same("quotes, line breaks, other alphabets, and empty values");
});

test("a shut box is judged by one record: whose it is and whose household that is, as they stand together", { skip }, async () => {
  const [came, went] = ["sbx-came", "sbx-went"], spoons = { [came]: await make(came, "a-spoon"), [went]: await make(went, "a-spoon") };
  await joins(came, "sbx-gus"); await leaves(came, "sbx-gus"); await joins(went, "sbx-ivy");
  // each household as it stands when the door judges
  await assert.rejects(aroundTheMap(() => hold(went, { thing: spoons[went], to: CABINET3 }), { after: () => leaves(went, "sbx-ivy") }), (e) => e.code === 403 && /only its owner's household \(sbx-ivy's\)/.test(e.hint), "no longer of the household");
  assert.equal((await aroundTheMap(() => hold(came, { thing: spoons[came], to: CABINET3 }), { after: () => movesIn(came, "sbx-ivy") })).did, "give", "of the household now");
});
