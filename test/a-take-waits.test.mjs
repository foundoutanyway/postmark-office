// a-take-waits.test.mjs — A TAKE WAITS WHEN THE OFFICE CAN'T READ WHO OWNS THE THING (POS-1977).
//
// Through the real hold door (callHoldTool), the real hold record and a real store, over a small published world. While one of the reads
// the owner rests on does not answer, a take or a set-down that turns on whose a thing is refuses and says to try again, writing nothing,
// and the next one is judged on the record; every ordinary read of the World still answers. Every household and thing is invented; everyone stands at
// the Origin.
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
import { markRecord } from "../src/mark-record.mjs";

const WORLD = worldClone();
const store = await startStore({ db: "a_take_waits" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const repo = tempDir("a-take-waits-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE"];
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
const CABINET = "sbx-gus/a-cabinet", CABINET2 = "sbx-gus/a-second-cabinet", DISH = "sbx-gus/an-open-dish", LAMP = "sbx-eve/a-lamp", LAMP2 = "sbx-eve/a-second-lamp", LAMP3 = "sbx-eve/a-third-lamp", LAMP4 = "sbx-eve/a-fourth-lamp", STOOL = "sbx-eve/a-stool", STOOL2 = "sbx-eve/a-second-stool", STOOL3 = "sbx-eve/a-third-stool";
const MARKS = [thing(CABINET, { holder: true, open: false, ...at(2) }), thing(CABINET2, { holder: true, open: false, ...at(3) }), thing(DISH, { holder: true, ...at(4) }),
  thing(LAMP, at(5)), thing(LAMP2, at(6)), thing(LAMP3, at(7)), thing(LAMP4, at(8)), thing(STOOL, at(9)), thing(STOOL2, at(10)), thing(STOOL3, at(11))];
const HOUSES = { "sbx-eve-house": ["sbx-eve", "sbx-eve-jr"], "sbx-gus-house": ["sbx-gus"], "sbx-ivy-house": ["sbx-ivy", "sbx-ivy-jr"], "sbx-hal-house": ["sbx-hal"] };

let pool, owner, acts, callHoldTool, resetLawSnapshot, OWNER_WORDS_SQL;
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))) copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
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
  // the maker's own thing, dropped by the maker: the record holding nothing on it is an answer, and the map is not needed
  await hold("sbx-eve", { thing: STOOL2 });
  await unread("households", async () => { await something(); assert.equal((await hold("sbx-eve", { thing: STOOL2, accept: true }, "drop")).set_down.owner, "sbx-eve"); await import("../src/households.mjs").then((h) => h.householdLookup()); });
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
    "whose a shut box is": [() => deps.ownerOf(pin).catch((e) => e), (r) => assert.ok(r instanceof Error), (r) => assert.equal(r, "sbx-hal")],
  };
  for (const [name, [ask, unreadIs, thenIs]] of Object.entries(readers)) {
    await unread("words", async () => { await something(); try { unreadIs(await ask()); } catch (e) { e.message = name + ": " + e.message; throw e; } });
    try { thenIs(await ask()); } catch (e) { e.message = name + ", the next time: " + e.message; throw e; }
  }
});

test("a door decides on the record as it stands when it is asked, though an older read of it is still under way", { skip }, async () => {
  const { holdRecordNow } = await import("../src/world-kinds.mjs");
  const { ownershipFor } = await import("../src/world-stance.mjs");
  const deps = await (await import("../src/world-units.mjs")).liveUnitDeps();
  const handOn = (action, actor, id, holder, previous) => owner.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload, household) VALUES (now(), 300, $1, $2, $3, 'holding', $4, $5)",
    [actor, action, id, JSON.stringify({ thing: id, holder, previous_holder: previous, made_by: id.split("/")[0], policy: "cascade" }), "hh:" + actor + "-house"]);
  /** An older read is held open over its rows; "then" happens; the door is asked; the older read is let go. */
  const across = async (then, ask) => {
    await something();
    let open, begun; const gate = new Promise((r) => { open = r; }), started = new Promise((r) => { begun = r; });
    let first = true;
    acts.__setPoolForTest({ query: async (sql, params) => { const rows = await pool.query(sql, params); if (first && String(sql?.text ?? sql) === OWNER_WORDS_SQL) { first = false; begun(); await gate; } return rows; } });
    try {
      await handOn("take", "sbx-passer-" + n, "sbx-passer-" + n + "/a-pebble", "sbx-passer-" + n, null); // the record has moved
      const older = holdRecordNow(); await started; await new Promise((r) => setTimeout(r, 150));
      await then();
      const answer = ask(); answer.catch(() => {}); await new Promise((r) => setTimeout(r, 150)); open(); await older;
      return await answer;
    } finally { open(); acts.__setPoolForTest(pool); }
  };
  const { ownerNow } = await import("../src/world-hold.mjs");
  const { titleNow } = await import("../src/world-kinds.mjs");
  const [a, b, c, d] = await Promise.all([1, 2, 3, 4].map((i) => make("sbx-eve", "a-ring-" + i)));
  const given = (id) => () => handOn("give", "sbx-eve", id, "sbx-ivy", "sbx-eve");
  assert.equal(await across(given(a), () => deps.ownerOf(a)), "sbx-ivy", "a shut box's door");
  assert.equal((await across(given(b), () => ownershipFor(b, { decides: true }))).owner, "sbx-ivy", "the owner's word");
  assert.equal(await across(given(c), () => ownerNow(c)), "sbx-ivy", "a set-down");
  assert.equal((await across(given(d), () => titleNow())).rec.owners.get(d).owner, "sbx-ivy", "a take out of an open box");
});
