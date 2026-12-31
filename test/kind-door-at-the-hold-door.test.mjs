// kind-door-at-the-hold-door.test.mjs — LOGOS v2 part 2, lane O2: the kind
// door reached through the REAL `world_hold` door (callHoldTool), the flat
// tool's own implementation, with prod's flags (the hold lane flipped, the
// guards on) on a real store, over a throwaway world that holds a published
// Candy Bowl. The office's live collaborators answer: the law snapshot, the
// world's own marks, the reach. Every call here stops at a refusal that only
// the kind door says, and writes nothing — which is the wiring proven: a
// count with no label reaches the kind door, a `label:` reaches #499's.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { execFileSync } from "node:child_process";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";

const WORLD = worldClone();
const store = await startStore({ db: "kind_door_at_the_hold_door" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const BOWL = "sbx-ana/the-bowl";
const repo = tempDir("o2-hold-door-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
let pool;

const SHA = "e".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier, parent = null) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property",
  key: `${klass}/${name}`, data: { class: klass, parent, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [
  cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("thing", { extends: "sited" }),
  cls("consumable", { extends: "thing" }), cls("candy", { extends: "consumable" }), cls("pocket-comet", { extends: "candy" }),
  cls("entity", { extends: "postmark-node" }), cls("resident", { extends: "entity" }), cls("halloween-candy-bowl", { extends: "thing" }),
  prop("postmark-node", "makers", false, "constitution"), prop("thing", "makers", true, "constitution"),
  prop("resident", "holder", true, "constitution"), prop("resident", "capacity", 24, "constitution", "holder"),
  prop("thing", "holder", false, "sovereign"), prop("thing", "capacity", 30, "sovereign", "holder"), prop("thing", "open", true, "sovereign", "holder"),
  prop("halloween-candy-bowl", "holder", true, "constitution"),
];

let callHoldTool, resetLawSnapshot, walk;
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")))
    copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  const bowl = { id: BOWL, by: "sbx-ana", slug: "the-bowl", kind: "sited", class: "halloween-candy-bowl", at: { x: 300, y: 300 }, extent: { w: 2, h: 2 } };
  const postcard = { id: "sbx-ana/a-postcard", by: "sbx-ana", slug: "a-postcard",
    kind: "thing", class: "thing", at: { x: 0, y: 0 }, extent: { w: 1, h: 1 } };
  // 424 m from the Origin: since world#265 (POS-740) a resident the record places nowhere else stands
  // at the Origin, so the bowl stands out of reach and the reach is still what answers below
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  put("WORLD/marks/sbx-ana/the-bowl/mark.md", markRecord(bowl, "A bowl of candy by the door."));
  put("WORLD/marks/sbx-ana/a-postcard/mark.md", markRecord(postcard, "A published postcard."));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, bowl, postcard] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json")); // the town's own: the engine reads its elevation and light
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-C", repo, "add", "-A", "WORLD", "tools"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  // no town clone: a purse is unread, so a set-down's stake terms are asked and its accept is not refused on a balance (POS-766)
  Object.assign(process.env, { TOWN_CLONE: join(repo, "no-town-clone"), WORLD_CLONE: repo, WORLD_SINGLE_LOG: "", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "hold", W2_GUARDS: "1" });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  const snap = await import("../src/law-snapshot.mjs");
  resetLawSnapshot = snap.resetLawSnapshot;
  await snap.reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === snap.LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  // a set-down's ground is the settlement's own walk over the store (POS-625), and it waits when that can't be read (POS-1977): the
  // walk gets this canon and these houses in a store of its own (test/helpers/walk-store.mjs)
  walk = await (await import("./helpers/walk-store.mjs")).walkStore({ db: "kind_door_at_the_hold_door_walk",
    houses: { "sbx-ana": ["sbx-ana"], "sbx-cy": ["sbx-cy"], "sbx-dee": ["sbx-dee"] }, marks: [root, bowl, postcard] });
  ({ callHoldTool } = await import("../src/world-hold.mjs"));
}
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  resetLawSnapshot?.();
  if (!skip) (await import("../src/world2-pen.mjs")).__setPoolForTest(null);
  await walk?.stop();
  if (pool) await pool.end(); await store.stop();
});
const KEY = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
const units = async () => { const c = await store.connect("world2_owner"); try { return (await c.query("SELECT count(*)::int AS n FROM acts WHERE action LIKE 'units:%'")).rows[0].n; } finally { await c.end(); } };

test("world_hold { kind, count, to: <the published bowl> } reaches the kind door: the bowl is read from the world and the law, and the reach answers", { skip }, async () => {
  await assert.rejects(callHoldTool("world_hold", { kind: "pocket-comet", count: 2, to: BOWL }, KEY), (e) => {
    assert.equal(e.code, 409, `${e.defect} — ${e.hint}`);
    assert.match(e.defect, /you are not standing where sbx-ana\/the-bowl stands/, "past the holder law, at the reach: the resident stands at the Origin, 424 m off");
    return true;
  });
  assert.equal(await units(), 0, "nothing written");
});

test("world_hold { from: <a draft> } and { act: refill, thing: <a draft> } are the kind door's refusals: a holder not on the world is reached by nothing (WLD-138 F3: never 'a draft holds nothing yet', which a full holder set down is not)", { skip }, async () => {
  await assert.rejects(callHoldTool("world_hold", { from: "sbx-cy/a-draft-bowl" }, KEY), (e) => e.code === 404 && /nothing goes in or comes out until it publishes/.test(e.hint) && !/a draft holds nothing yet/.test(e.hint));
  await assert.rejects(callHoldTool("world_hold", { act: "refill", thing: "sbx-cy/a-draft-bowl", kind: "pocket-comet" }, KEY), (e) => e.code === 404);
  await assert.rejects(callHoldTool("world_hold", { from: BOWL, kind: "no-such-kind" }, KEY), (e) => e.code === 409 && /you are not standing where sbx-ana\/the-bowl stands/.test(e.defect));
  assert.equal(await units(), 0);
});

test("world_hold { from, label } still reaches #499's door (dark under #608), never the kind door", { skip }, async () => {
  await assert.rejects(callHoldTool("world_hold", { from: BOWL, label: "test-comets" }, KEY), (e) => !/draft holds nothing yet|holds nothing$/.test(String(e.hint ?? "")) && /chest/.test(`${e.defect} ${e.hint}`));
  assert.equal(await units(), 0);
});

test("POS-766 · a thing made in hand at the real door: world_hold { act: consume, thing } eats it, and a candy is never set down (refused by name, nothing written)", { skip }, async () => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const comet = "sbx-cy/a-comet-of-mine";
  await leaveMarkViaOffice(repo, { slug: "a-comet-of-mine", body: "A pocket comet I made myself.", kind: "pocket-comet", to: "sbx-cy" }, KEY);
  const acts = async () => { const c = await store.connect("world2_owner"); try { return (await c.query("SELECT action, object FROM acts WHERE object = $1 ORDER BY id", [comet])).rows; } finally { await c.end(); } };
  await assert.rejects(callHoldTool("world_hold", { thing: comet }, KEY, { verb: "drop" }), (e) => {
    assert.equal(e.code, 422, `${e.defect} — ${e.hint}`);
    assert.match(e.defect, /is a pocket-comet, a kind of candy, and candy is not set down on the ground/);
    return true;
  });
  const r = await callHoldTool("world_hold", { act: "consume", thing: comet }, KEY);
  assert.deepEqual([r.did, r.thing], ["consume", comet]);
  assert.deepEqual((await acts()).map((a) => a.action), ["make", "consume"], "no set-down was written");
});

test("POS-766 part 2 · SET DOWN: the maker's house sets a thing made in hand down as its own draft where it stands; the stake's terms come first, the holding ends, and the world lays it in no more", { skip }, async () => {
  const { leaveMarkViaOffice, worldMarkById } = await import("../src/world.mjs");
  const pebble = "sbx-cy/a-pebble";
  await leaveMarkViaOffice(repo, { slug: "a-pebble", body: "A smooth pebble.", to: "sbx-cy" }, KEY);
  const c = await store.connect("world2_owner");
  const q = async (sql, a = []) => (await c.query(sql, a)).rows;
  try {
    // the Origin is the town's ground, not sbx-cy's: the terms first, nothing recorded
    const terms = await callHoldTool("world_hold", { thing: pebble }, KEY, { verb: "drop" });
    assert.deepEqual([terms.recorded, terms.stake], [false, 1], JSON.stringify(terms).slice(0, 300));
    assert.equal((await q("SELECT count(*)::int AS n FROM acts WHERE object = $1 AND action = 'set-down'", [pebble]))[0].n, 0, "nothing recorded before accept");
    const r = await callHoldTool("world_hold", { thing: pebble, accept: true }, KEY, { verb: "drop" });
    assert.equal(r.did, "set-down", JSON.stringify(r).slice(0, 400));
    assert.equal(r.draft, pebble);
    // the stake was asked (commons): its words say whether it landed, never "free"
    assert.match(r.stands_note, r.stake_bounce ? /but the stamp did not land/ : /with your stamp behind it/);
    // the draft is leave-mark's own (this office files it on the git lane: W2_PEN holds hold alone), by its maker, sited where it was set down
    assert.deepEqual([r.leave?.id, r.leave?.kind, r.leave?.at, r.leave?.extent], [pebble, "thing", r.at, { w: 1, h: 1 }], JSON.stringify(r.leave).slice(0, 300));
    assert.equal(r.leave?.branch, "draft/sbx-cy");
    const hold = await q("SELECT action, payload FROM acts WHERE object = $1 AND class = 'holding' ORDER BY id", [pebble]);
    assert.deepEqual(hold.map((a) => a.action), ["make", "set-down"]);
    assert.equal(hold[1].payload.policy, "detach");
    assert.equal((await worldMarkById(pebble)).mark, null, "set down: the overlay lets it go, and its draft is its maker's own");
    // (P2-d, "a holder is set down empty", gave way on WLD-138: a full holder is set down in the tests below)
    // P2-a: another house holding it is told what it can do, and nothing is written
    await leaveMarkViaOffice(repo, { slug: "a-gift-for-dee", body: "A paper boat.", to: "sbx-cy" }, KEY);
    await callHoldTool("world_hold", { thing: "sbx-cy/a-gift-for-dee", to: "sbx-dee" }, KEY);
    const DEE = { household: "sbx-dee", handles: new Set(["sbx-dee"]) };
    const gift = "sbx-cy/a-gift-for-dee";
    const giftActs = () => q("SELECT * FROM acts WHERE object = $1 ORDER BY id", [gift]);
    const before = await giftActs();
    const draftRefs = () => execFileSync("git", ["-C", repo, "for-each-ref", "refs/heads/draft"], { encoding: "utf8" });
    const draftsBefore = draftRefs();
    for (const args of [{ thing: gift }, { thing: gift, accept: true }]) {
      await assert.rejects(callHoldTool("world_hold", args, DEE, { verb: "drop" }), (e) => {
        assert.equal(e.code, 403, `${e.defect} — ${e.hint}`);
        assert.match(e.hint, /Give it back to its maker's house to set down, or keep, give or eat it/);
        return true;
      });
      assert.deepEqual(await giftActs(), before, "the refusal writes no act for the gift");
      assert.equal(draftRefs(), draftsBefore, "the refusal writes no draft");
      assert.equal((await worldMarkById(gift)).mark?.held_by, "sbx-dee");
    }
  } finally { await c.end(); }
});

test("#5000: a published thing can be set down by a holder outside the maker's house", { skip }, async () => {
  const thing = "sbx-ana/a-postcard";
  const taken = await callHoldTool("world_hold", { thing }, KEY, { verb: "take" });
  assert.equal(taken.did, "take");
  const terms = await callHoldTool("world_hold", { thing }, KEY, { verb: "drop" });
  assert.deepEqual([terms.recorded, terms.stake], [false, 1]);
  const dropped = await callHoldTool("world_hold", { thing, accept: true }, KEY, { verb: "drop" });
  assert.equal(dropped.did, "drop");
});

test("POS-766 · a thing made in hand changes hands like any held thing: given to another resident at the real door, it is theirs to hold", { skip }, async () => {
  const { leaveMarkViaOffice, worldMarkById } = await import("../src/world.mjs");
  const gift = "sbx-cy/a-gift";
  await leaveMarkViaOffice(repo, { slug: "a-gift", body: "A paper star, folded small.", to: "sbx-cy" }, KEY);
  const r = await callHoldTool("world_hold", { thing: gift, to: "sbx-dee" }, KEY);
  assert.equal(r.did, "give", JSON.stringify(r).slice(0, 300));
  assert.equal((await worldMarkById(gift)).mark?.held_by, "sbx-dee");
});

test("a closed box given away at the real door: from the give itself, the one it was given to puts in and takes out, and its maker is refused, nothing written", { skip }, async () => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const DEE = { household: "sbx-dee", handles: new Set(["sbx-dee"]) };
  const box = "sbx-cy/a-closed-box", note = "sbx-dee/a-note-of-dees", ribbon = "sbx-cy/a-ribbon";
  await leaveMarkViaOffice(repo, { slug: "a-closed-box", body: "A small box with a latch.", holder: true, open: false, to: "sbx-cy" }, KEY);
  await leaveMarkViaOffice(repo, { slug: "a-ribbon", body: "A blue ribbon.", to: "sbx-cy" }, KEY);
  await leaveMarkViaOffice(repo, { slug: "a-note-of-dees", body: "A folded note.", to: "sbx-dee" }, DEE);
  const c = await store.connect("world2_owner");
  const rows = async () => (await c.query("SELECT count(*)::int AS n FROM acts WHERE object = ANY($1)", [[box, note, ribbon]])).rows[0].n;
  const shut = (e) => { assert.equal(e.code, 403, `${e.defect} · ${e.hint}`); assert.match(e.defect, /not open to other households/); return true; };
  try {
    // still its maker's: dee, beside cy, is kept out
    await assert.rejects(callHoldTool("world_hold", { thing: note, to: box }, DEE), shut);
    // the give, and nothing else: no settlement, no printed owner
    assert.equal((await callHoldTool("world_hold", { thing: box, to: "sbx-dee" }, KEY)).did, "give");
    const before = await rows();
    await assert.rejects(callHoldTool("world_hold", { thing: ribbon, to: box }, KEY), shut);
    assert.equal(await rows(), before, "the maker's refusal wrote nothing");
    const put = await callHoldTool("world_hold", { thing: note, to: box }, DEE);
    assert.deepEqual([put.did, put.to], ["give", box], JSON.stringify(put).slice(0, 300));
    const out = await callHoldTool("world_hold", { thing: note, from: box }, DEE);
    assert.deepEqual([out.did, out.holder], ["take", "sbx-dee"], JSON.stringify(out).slice(0, 300));
  } finally { await c.end(); }
});

test("POS-766 · leave-mark { slug, body, kind, to: yourself } at the flat tool: one make act in the store, the thing in the one world, investigate says published by its holder, its name taken for good, eaten by consume { thing }", { skip }, async () => {
  const { leaveMarkViaOffice, worldMarkById, worldInvestigate } = await import("../src/world.mjs");
  const { callKinds } = await import("../src/world-kinds.mjs");
  const { liveUnitDeps } = await import("../src/world-units.mjs");
  const id = "sbx-cy/my-comet";
  const r = await leaveMarkViaOffice(repo, { slug: "my-comet", body: "A comet of my own, still warm.", kind: "pocket-comet", to: "sbx-cy" }, KEY);
  assert.deepEqual([r.did, r.made, r.kind, r.live, r.stamps], ["make", id, "pocket-comet", true, 0]);
  const c = await store.connect("world2_owner");
  let made;
  try { made = (await c.query("SELECT action, object, class, actor, payload FROM acts WHERE object = $1 ORDER BY id", [id])).rows; } finally { await c.end(); }
  assert.deepEqual(made.map((a) => [a.action, a.object, a.class, a.actor]), [["make", id, "holding", "sbx-cy"]]);
  assert.equal(made[0].payload.made.body, "A comet of my own, still warm.");
  // the one world lays it in, held and unplaced, from the store alone
  const m = (await worldMarkById(id)).mark;
  assert.equal(m?.held_by, "sbx-cy");
  assert.equal(m?.at, undefined);
  // investigate reads it as the resident would: published by its holder, never draft or never-was
  const look = await worldInvestigate({ mark: id }, KEY);
  assert.equal(look.receipt?.status, "published", JSON.stringify(look).slice(0, 400));
  assert.equal(look.receipt?.made_in_hand, true);
  assert.match(look.receipt?.says ?? "", /published by its holder .* held by sbx-cy/);
  // its name is taken for good: a second make, and a mark on the ground by that slug, are refused
  await assert.rejects(leaveMarkViaOffice(repo, { slug: "my-comet", body: "Again.", to: "sbx-cy" }, KEY), (e) => e.code === 409);
  await assert.rejects(leaveMarkViaOffice(repo, { slug: "my-comet", body: "On the ground.", kind: "sited", at: { x: 1, y: 1 }, extent: { w: 1, h: 1 } }, KEY),
    (e) => e.code === 409 && /taken for good/.test(e.defect));
  // eaten from hand: the holding ends, and the world no longer holds it
  const eaten = await callKinds("consume", { thing: id }, KEY, "sbx-cy", await liveUnitDeps());
  assert.equal(eaten.thing, id);
  assert.equal((await worldMarkById(id)).mark, null);
});

test("#759 review A · a leave-mark when the made names cannot be read fails CLOSED: 503, nothing written (a made name is never reused by a guess)", { skip }, async () => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  // the hold lane is on the record (W2_PEN hold, guards on), and the made-names read is the one that fails
  const acts = await import("../src/world2-acts.mjs");
  const { MADE_NAMES_SQL } = await import("../src/named-making.mjs");
  acts.__setPoolForTest({ query: (sql, params) => (sql === MADE_NAMES_SQL ? Promise.reject(new Error("the record could not be reached (test)")) : pool.query(sql, params)) });
  try {
    await assert.rejects(leaveMarkViaOffice(repo, { slug: "a-name", body: "On the ground.", kind: "sited", at: { x: 1, y: 1 }, extent: { w: 1, h: 1 } }, KEY), (e) => {
      assert.equal(e.code, 503, String(e.defect));
      assert.match(e.defect, /could not read the hold record, so it cannot tell whether that name was made in hand/);
      return true;
    });
    await assert.rejects(leaveMarkViaOffice(repo, { slug: "a-made-name", body: "In hand.", to: "sbx-cy" }, KEY), (e) => e.code === 503);
  } finally { acts.__setPoolForTest(pool); }
});

test("#760 review 3 · a named make when the maker's drafts cannot be read fails CLOSED: 503, nothing made", { skip }, async () => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const { useGuardReader } = await import("../src/world2-guards.mjs");
  const undo = useGuardReader(async () => { throw new Error("the record could not be reached (test)"); });
  try {
    await assert.rejects(leaveMarkViaOffice(repo, { slug: "while-blind", body: "Made blind.", to: "sbx-cy" }, KEY), (e) => {
      assert.equal(e.code, 503, String(e.defect));
      assert.match(e.defect, /could not read your household's drafts, so it cannot tell whether that name is taken/);
      return true;
    });
  } finally { undo(); }
  const c = await store.connect("world2_owner");
  try { assert.equal((await c.query("SELECT count(*)::int AS n FROM acts WHERE object = 'sbx-cy/while-blind'")).rows[0].n, 0, "nothing made"); } finally { await c.end(); }
});

// WLD-138 (Darko 2026-11-03 00:09 EDT, "Yes, at settlement"): a filled holder is set down WITH what it holds. The
// contents are never copied or re-filed: they stay held by the holder's id, so the record that already says what is
// in the holder is the record that says it afterwards (hold-through's printout is proved on it in
// set-down-full-holder-printout.test.mjs). Nothing here is a real record: sbx-cy, a bag and two slips are invented.
const fullBag = async (leaveMarkViaOffice, bag, slips) => {
  await leaveMarkViaOffice(repo, { slug: bag.split("/")[1], body: "A cloth bag.", holder: true, to: "sbx-cy" }, KEY);
  for (const s of slips) await leaveMarkViaOffice(repo, { slug: s.split("/")[1], body: "A slip of paper.", to: bag }, KEY);
};

test("WLD-138 · SET DOWN FULL: the door permits a full holder, asks the stake first, and writes ONE set-down act: its contents are neither moved, copied nor freed", { skip }, async () => {
  const { leaveMarkViaOffice, worldMarkById } = await import("../src/world.mjs");
  const bag = "sbx-cy/a-full-bag", s1 = "sbx-cy/a-slip-one", s2 = "sbx-cy/a-slip-two";
  await fullBag(leaveMarkViaOffice, bag, [s1, s2]);
  const c = await store.connect("world2_owner");
  const rowsOf = async (ids) => (await c.query("SELECT id::int AS id, action, object, payload FROM acts WHERE class = 'holding' AND object = ANY($1) ORDER BY id", [ids])).rows;
  try {
    const before = await rowsOf([bag, s1, s2]);
    assert.deepEqual(before.map((r) => [r.action, r.object]), [["make", bag], ["make", s1], ["make", s2]]);
    // the terms come first, exactly as for an empty holder: nothing is recorded
    const terms = await callHoldTool("world_hold", { thing: bag }, KEY, { verb: "drop" });
    assert.deepEqual([terms.recorded, terms.stake], [false, 1], JSON.stringify(terms).slice(0, 300));
    assert.deepEqual(await rowsOf([bag, s1, s2]), before, "no act before accept");
    // P2-d gave way: the full holder is set down (the stake bounces in this purse-less fixture; the words say so, as for any set-down)
    const r = await callHoldTool("world_hold", { thing: bag, accept: true }, KEY, { verb: "drop" });
    assert.equal(r.did, "set-down", JSON.stringify(r).slice(0, 400));
    assert.equal(r.draft, bag);
    assert.match(r.stands_note, /publishes at the next settlement|but the stamp did not land|with your stamp behind it/);
    // exactly one new act, the holder's own: both slips' rows are byte-for-byte what they were
    const after = await rowsOf([bag, s1, s2]);
    assert.deepEqual(after.slice(0, 3), before, "the earlier rows are untouched");
    assert.deepEqual(after.slice(3).map((a) => [a.action, a.object, a.payload.holder, a.payload.policy]), [["set-down", bag, null, "detach"]]);
    // PENDING, not live: the holder is its maker's draft until the settlement, and the world lays it in no more ...
    assert.equal((await worldMarkById(bag)).mark, null, "the holder waits for the settlement");
    // ... and its contents are still the holder's contents: held by its id, not loose, not in anyone's hands
    for (const s of [s1, s2]) {
      const m = (await worldMarkById(s)).mark;
      assert.equal(m?.held_by, bag, `${s} stays held by the holder`);
      assert.equal(m?.at, undefined, `${s} is not loose on the ground`);
    }
  } finally { await c.end(); }
});

test("WLD-138 · SET DOWN FULL, ROLLBACK: the set-down act fails, the draft goes back out, the holder stays in hand with every slip in it; the retry then lands without touching a slip", { skip }, async () => {
  const { leaveMarkViaOffice, worldMarkById } = await import("../src/world.mjs");
  const pen = await import("../src/world2-pen.mjs");
  const bag = "sbx-cy/a-rollback-bag", s1 = "sbx-cy/a-rb-slip-one", s2 = "sbx-cy/a-rb-slip-two";
  await fullBag(leaveMarkViaOffice, bag, [s1, s2]);
  const refusing = {
    connect: async () => {
      const c = await pool.connect();
      return new Proxy(c, { get(t, k) {
        if (k === "query") return (text, params) => {
          const sql = String(text?.text ?? text), vals = params ?? text?.values ?? [];
          return /INSERT INTO acts/i.test(sql) && vals.includes("set-down") ? Promise.reject(new Error("the store refused the set-down (test)")) : t.query(text, params);
        };
        const v = t[k]; return typeof v === "function" ? v.bind(t) : v;
      } });
    },
    query: (...a) => pool.query(...a),
  };
  pen.__setPoolForTest(refusing);
  try {
    await assert.rejects(callHoldTool("world_hold", { thing: bag, accept: true }, KEY, { verb: "drop" }), (e) => String(e?.cause?.message ?? "").includes("refused the set-down (test)"));
  } finally { pen.__setPoolForTest(pool); }
  assert.equal((await worldMarkById(bag)).mark?.held_by, "sbx-cy", "still in hand");
  for (const s of [s1, s2]) assert.equal((await worldMarkById(s)).mark?.held_by, bag, `${s} still in the holder`);
  const r = await callHoldTool("world_hold", { thing: bag, accept: true }, KEY, { verb: "drop" });
  assert.equal(r.did, "set-down", JSON.stringify(r).slice(0, 300));
  for (const s of [s1, s2]) assert.equal((await worldMarkById(s)).mark?.held_by, bag, `${s} still in the holder after the retry`);
});

test("WLD-138 · an EMPTY holder is set down exactly as before (the ordinary case), and a holder is no longer asked to be empty", { skip }, async () => {
  const { leaveMarkViaOffice, worldMarkById } = await import("../src/world.mjs");
  const bag = "sbx-cy/an-empty-bag";
  await leaveMarkViaOffice(repo, { slug: "an-empty-bag", body: "A cloth bag.", holder: true, to: "sbx-cy" }, KEY);
  const r = await callHoldTool("world_hold", { thing: bag, accept: true }, KEY, { verb: "drop" });
  assert.equal(r.did, "set-down");
  assert.equal((await worldMarkById(bag)).mark, null);
});

test("#760 review 2 · THE ROLLBACK: the draft is filed, the set-down act fails, and the draft is withdrawn again, so the thing stays in hand and can be set down once the store answers", { skip }, async () => {
  const { leaveMarkViaOffice, worldMarkById } = await import("../src/world.mjs");
  const pen = await import("../src/world2-pen.mjs");
  const id = "sbx-cy/a-shell";
  await leaveMarkViaOffice(repo, { slug: "a-shell", body: "A spiral shell.", to: "sbx-cy" }, KEY);
  // the pen refuses exactly the set-down act; every other write lands
  const refusing = {
    connect: async () => {
      const c = await pool.connect();
      return new Proxy(c, { get(t, k) {
        if (k === "query") return (text, params) => {
          const sql = String(text?.text ?? text), vals = params ?? text?.values ?? [];
          return /INSERT INTO acts/i.test(sql) && vals.includes("set-down") ? Promise.reject(new Error("the store refused the set-down (test)")) : t.query(text, params);
        };
        const v = t[k]; return typeof v === "function" ? v.bind(t) : v;
      } });
    },
    query: (...a) => pool.query(...a),
  };
  pen.__setPoolForTest(refusing);
  try {
    await assert.rejects(callHoldTool("world_hold", { thing: id, accept: true }, KEY, { verb: "drop" }), (e) => String(e?.cause?.message ?? "").includes("refused the set-down (test)"), "the pen refused the set-down act");
  } finally { pen.__setPoolForTest(pool); }
  assert.equal((await worldMarkById(id)).mark?.held_by, "sbx-cy", "still in hand: no set-down act was written");
  // the draft went back out: the same set-down now files its draft afresh (a draft left behind would refuse it by name)
  const r = await callHoldTool("world_hold", { thing: id, accept: true }, KEY, { verb: "drop" });
  assert.equal(r.did, "set-down", JSON.stringify(r).slice(0, 300));
});
