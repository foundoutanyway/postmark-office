// left-the-world.test.mjs — a thing that has left the World fills no slot, and is let go free (town #5753).
//
// A maker withdraws a published thing, or a settlement lets it go, while somebody else has it in hand. Neither
// writes a holding act, so the hold record still says "taken", and the thing went on filling one of its holder's 24
// slots with nothing there. To be rid of it they were asked for a stamp, for a mark no settlement would print.
//
// PART A is the pure rule and the counts that read it. PART B drives the real doors (`callHoldTool`, `callKinds`, the
// withdraw door) on a real store, over a throwaway world, with prod's flags. The settlement's own count of the same
// room is held in hold-through-at-the-clearing.test.mjs, 5b2.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";
import { leftTheWorld } from "../src/held.mjs";
import { slotsOf } from "../src/world-hold.mjs";
import { handsCount } from "../src/world-kinds.mjs";
import { foldUnits } from "../src/world-stacks.mjs";

// ── A · the rule, and the counts ───────────────────────────────────────────

const row = (entity, target, policy = "cascade") => ({ entity, target, policy, born_at: "2026-12-22T00:00:00Z" });
const houses = { dee: "d", dot: "d", cy: "c" };
const facts = { standing: new Set(["dee/a-lamp"]), made: new Map([["dee/a-made-cup", {}]]), sameHouse: (a, b) => houses[a] === houses[b] };

test("A · a thing has left the World only when canon has no such mark, it was not made in hand, and its holder is not of its maker's house", () => {
  assert.equal(leftTheWorld("dee/a-gone-lamp", "cy", facts), true, "published once, withdrawn, in a stranger's hands");
  assert.equal(leftTheWorld("dee/a-lamp", "cy", facts), false, "it stands in canon");
  assert.equal(leftTheWorld("dee/a-made-cup", "cy", facts), false, "made in hand: no settlement prints it, and it is here all the same");
  assert.equal(leftTheWorld("dee/a-draft", "dot", facts), false, "a housemate may be holding the house's own unpublished draft");
});

test("A · the hands' count: the gone thing is still among the things in all, and fills no slot; unread, it counts as before", () => {
  const attachments = [row("cy", "dee/a-lamp"), row("cy", "dee/a-gone-lamp"), row("cy", "dee/a-made-cup")];
  const left = (id, holder) => leftTheWorld(id, holder, facts);
  assert.equal(slotsOf(attachments, "cy", left), 2);
  assert.equal(slotsOf(attachments, "cy", null), 3, "nothing could be read, so nothing is called gone");
  assert.equal(handsCount({ fold: foldUnits([]), attachments, handle: "cy", cap: 24, left }).shows, "2 of 24 slots · 3 things in all");
  assert.equal(handsCount({ fold: foldUnits([]), attachments, handle: "cy", cap: 24 }).shows, "3 of 24 slots · 3 things in all");
});

// ── B · the real doors ─────────────────────────────────────────────────────

const WORLD = worldClone();
const store = await startStore({ db: "left_the_world" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const repo = tempDir("left-the-world-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", ...a]);
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "WORLD2_STANCE_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));

const SHA = "e".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier, parent = null) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property",
  key: `${klass}/${name}`, data: { class: klass, parent, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [
  cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("thing", { extends: "sited" }),
  cls("consumable", { extends: "thing" }), cls("candy", { extends: "consumable" }), cls("pocket-comet", { extends: "candy" }),
  cls("entity", { extends: "postmark-node" }), cls("resident", { extends: "entity" }),
  prop("postmark-node", "makers", false, "constitution"), prop("thing", "makers", true, "constitution"),
  prop("resident", "holder", true, "constitution"), prop("resident", "capacity", 24, "constitution", "holder"),
  prop("thing", "holder", false, "sovereign"), prop("thing", "capacity", 30, "sovereign", "holder"), prop("thing", "open", true, "sovereign", "holder"),
];
const CY = { household: "sbx-cy", handles: new Set(["sbx-cy"]) };
const DEE = { household: "sbx-dee", handles: new Set(["sbx-dee"]) };
const LAMP = "sbx-dee/a-lamp", ROPE = "sbx-dee/a-rope";

let pool, hold, kinds, world, resetLawSnapshot, walk;
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")))
    copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  const thing = (id) => ({ id, by: id.split("/")[0], slug: id.split("/")[1], kind: "thing", class: "thing", at: { x: 0, y: 0 }, extent: { w: 1, h: 1 } });
  const marks = [root, thing(LAMP), thing(ROPE)];
  for (const m of marks) put(`WORLD/marks/${m.id === root.id ? m.slug : m.id}/mark.md`, markRecord(m, `The ${m.slug}.`));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git("add", "-A", "WORLD", "tools"); git("commit", "-qm", "synthetic canon");
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  Object.assign(process.env, { TOWN_CLONE: join(repo, "no-town-clone"), WORLD_CLONE: repo, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0",
    WORLD2_STANCE_URL: store.url("stance_reader"), WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "hold,stance", W2_GUARDS: "1" });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  const snap = await import("../src/law-snapshot.mjs");
  resetLawSnapshot = snap.resetLawSnapshot;
  await snap.reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === snap.LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  // a set-down's ground is the settlement's own walk over the store (POS-625), and it waits when that can't be read (POS-1977): the
  // walk gets this canon and these houses in a store of its own (test/helpers/walk-store.mjs)
  walk = await (await import("./helpers/walk-store.mjs")).walkStore({ db: "left_the_world_walk", houses: { "sbx-cy": ["sbx-cy"], "sbx-dee": ["sbx-dee"] }, marks });
  [hold, kinds, world] = await Promise.all([import("../src/world-hold.mjs"), import("../src/world-kinds.mjs"), import("../src/world.mjs")]);
}
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  resetLawSnapshot?.();
  if (!skip) (await import("../src/world2-pen.mjs")).__setPoolForTest(null);
  await walk?.stop();
  if (pool) await pool.end();
  await store.stop();
});

const act = (args, key) => hold.callHoldTool("world_hold", args, key);
const hands = async (who) => (await kinds.kindsHeldBy(who)).hands.shows;
const inHand = async (who) => hold.holdingsOf((await kinds.holdRecordNow()).attachments, who);
const make = async (n) => kinds.callKinds("make", { kind: "pocket-comet", count: n, to: "sbx-cy" }, CY, "sbx-cy", await (await import("../src/world-units.mjs")).liveUnitDeps());
const lastAct = async (id) => { const c = await store.connect("world2_owner"); try { return (await c.query("SELECT action, effect, payload FROM acts WHERE object = $1 ORDER BY id DESC LIMIT 1", [id])).rows[0]; } finally { await c.end(); } };
/** The settlement carries the mark out of the World: its file and its line in the fold are gone at the next commit. */
const leaves = (id) => {
  rmSync(join(repo, "WORLD/marks", id), { recursive: true });
  const f = join(repo, "WORLD/world-state.json"), s = JSON.parse(readFileSync(f, "utf8"));
  writeFileSync(f, JSON.stringify({ ...s, tick: s.tick + 1, marks: s.marks.filter((m) => m.id !== id) }));
  git("add", "-A", "WORLD"); git("commit", "-qm", `${id} leaves the World`);
};
/** What the store keeps of it: the retired row every published mark that left has (POS-1805: the door reads its words, and "had already left", off this). */
const retiredInTheStore = async (id) => {
  const c = await store.connect("world2_owner");
  try {
    await c.query("INSERT INTO windows (id, opens_at, closes_at) VALUES (700, now() - interval '101 days', now() - interval '100 days') ON CONFLICT DO NOTHING");
    await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, retired_window, retired_cause)
                   VALUES (gen_random_uuid(), $1, 'thing', 'sbx-dee', 'sbx-dee', 'The a-lamp.', '{}', '((1,1),(0,0))'::box, 'retired', 700, 700, 'settlement-withdraw')`, [id]);
  } finally { await c.end(); }
};

test("B · withdrawn while cy holds it: the lamp stays in cy's hands and gives its slot back; the rope beside it still fills one", { skip }, async () => {
  await act({ thing: LAMP }, CY);
  await act({ thing: ROPE }, CY);
  assert.equal(await hands("sbx-cy"), "2 of 24 slots · 2 things in all");
  await world.withdrawMarkViaOffice(repo, { mark: LAMP }, DEE);
  assert.equal(await hands("sbx-cy"), "2 of 24 slots · 2 things in all", "withdrawn, and in the World until the settlement carries it out");
  leaves(LAMP);
  await retiredInTheStore(LAMP);
  assert.equal(await hands("sbx-cy"), "1 of 24 slots · 2 things in all");
  assert.deepEqual(await inHand("sbx-cy"), [LAMP, ROPE], "nothing was taken out of anybody's hands");
});

// Until 2026-12-28 this asserted that a thing on its way back fills its slot. The ruling says it fills none "until they let it go" (POS-1805; Rivet's
// review), so it fills none until canon has it: the-holder-keeps-it.test.mjs, B4b, walks the way back.
test("B · dee puts the lamp forward again: until the World has it, it still fills no slot", { skip }, async () => {
  const c = await store.connect("world2_owner");
  try {
    await c.query("INSERT INTO windows (id, opens_at, closes_at) VALUES (900, now() - interval '1 hour', now() + interval '11 hours') ON CONFLICT DO NOTHING");
    await c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
                   VALUES (900, 'thing', 'sbx-dee', 'sbx-dee', 'pending', 'A lamp.', $1, '((1,1),(0,0))'::box, 1, '{}', $2)`,
      [JSON.stringify({ slug: LAMP, at: { x: 0, y: 0 }, extent: { w: 1, h: 1 } }), LAMP]);
    assert.equal(await hands("sbx-cy"), "1 of 24 slots · 2 things in all");
    await c.query("UPDATE claims SET status = 'retracted' WHERE slug = $1", [LAMP]);
  } finally { await c.end(); }
  assert.equal(await hands("sbx-cy"), "1 of 24 slots · 2 things in all");
});

test("B · the door counts as the read does: 23 more fit beside the rope, and 24 do not", { skip }, async () => {
  await assert.rejects(make(24), (e) => e.code === 409 && /has room for 23, not 24/.test(e.defect));
  await make(23);
  assert.equal(await hands("sbx-cy"), "24 of 24 slots · 25 things in all");
});

test("B · a take of the gone lamp cy already holds is refused, and does not let it go (POS-1805)", { skip }, async () => {
  await assert.rejects(hold.callHoldTool("world_hold", { thing: LAMP }, CY, { verb: "take" }), (e) => e.code === 409 && /already in your hands/.test(e.hint));
  assert.ok((await inHand("sbx-cy")).includes(LAMP), "still in cy's hands");
});

test("B · cy lets the gone lamp go: no stamp is asked, nothing claims it was set down, and the hold ends", { skip }, async () => {
  const r = await act({ thing: LAMP }, CY);
  assert.equal(r.did, "drop");
  assert.equal(r.left_the_world, true);
  assert.equal(r.terms, undefined, "no terms to accept");
  assert.equal(r.staked, undefined); assert.equal(r.stake_bounce, undefined);
  assert.equal(r.stands_at, undefined, "it stands nowhere"); assert.equal(r.stands_note, undefined);
  assert.match(r.note, /^sbx-cy let go of sbx-dee\/a-lamp, which had already left the World/);
  const a = await lastAct(LAMP);
  assert.deepEqual([a.action, a.payload.policy, a.effect], ["drop", "detach", "sbx-cy let go of sbx-dee/a-lamp, which had already left the World"]);
  assert.deepEqual(await inHand("sbx-cy"), [ROPE]);
});

test("B · a published thing is set down on the same terms as before: 1 stamp off its owner's ground", { skip }, async () => {
  const r = await act({ thing: ROPE }, CY);
  assert.equal(r.recorded, false);
  assert.equal(r.stake, 1);
  assert.match(r.terms, /setting sbx-dee\/a-rope down here stakes ✦1/);
  assert.deepEqual(await inHand("sbx-cy"), [ROPE], "nothing was recorded");
});
