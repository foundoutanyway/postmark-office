// the-holder-keeps-it.test.mjs — A HOLDER KEEPS A THING THAT LEAVES THE WORLD (POS-1805).
//
// RULED (Darko, 2026-12-23, POS-1805/the-holder-keeps-it: "8-11 yes"): when a thing leaves the World while somebody is
// holding it, "they keep it, with its last words, until they let it go; it fills none of their places, and letting it go
// costs nothing."
//
// The slot and the free letting-go are town #5753's (left-the-world.test.mjs). This file holds the rest: every read that
// shows what somebody carries says its name and its last words and marks it as gone; what it cannot do any more is refused
// in words that say why, and writes nothing; it is let go once, for good, and its history stays; and nobody's hold brings
// it back. Real doors (`callHoldTool`, `worldApex`, `worldStakeViaOffice`, the leave-mark and withdraw doors), a real
// store, the store's own retirement (`retireMarks`), a throwaway world, invented residents.
//
// The settlement's half is in hold-through-at-the-clearing.test.mjs, § POS-1805.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";
import { leftTheWorld } from "../src/held.mjs";

const RULED = "POS-1805: they keep it, with its last words, until they let it go; it fills none of their places, and letting it go costs nothing";

// ── A · the rule ───────────────────────────────────────────────────────────

test("A · a thing that was in the World when this hold was on it has left it, whoever holds it, a housemate too; a house's own draft has not", () => {
  const houses = { dee: "d", dot: "d", cy: "c" };
  const facts = { standing: new Set(["dee/a-lamp"]), made: new Map(), kept: new Set(["dee/a-cup"]), sameHouse: (a, b) => houses[a] === houses[b] };
  assert.equal(leftTheWorld("dee/a-cup", "dot", facts), true, `in a housemate's hands: ${RULED}`);
  assert.equal(leftTheWorld("dee/a-cup", "cy", facts), true);
  assert.equal(leftTheWorld("dee/a-draft", "dot", facts), false, "never published: the house's own draft");
  assert.equal(leftTheWorld("dee/a-lamp", "dot", { ...facts, kept: new Set(["dee/a-lamp"]) }), false, "it left once and stands again: it is in the World");
});

// ── B · the real doors ─────────────────────────────────────────────────────

const WORLD = worldClone();
const store = await startStore({ db: "the_holder_keeps_it" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const repo = tempDir("holder-keeps-");
const NO_TOWN = tempDir("holder-keeps-no-town-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", ...a]);
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "WORLD2_STANCE_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE", "WORLD_APEX", "WORLD2_CANDLE"];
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
  prop("thing", "holder", false, "sovereign"), prop("thing", "capacity", 30, "sovereign", "holder"),
  prop("thing", "open", true, "sovereign", "holder"), prop("thing", "portable", true, "sovereign"),
];
const key = (h) => ({ household: h, handles: new Set([h]) });
const CAM = { household: "sbx-cy", handles: new Set(["sbx-cam"]) }; // cy's housemate, on a key of their own
const CY = key("sbx-cy"), DOT = key("sbx-dot"), DEE = { household: "sbx-dee", handles: new Set(["sbx-dee"]) };
// LAMP is withdrawn by its maker, CONE is let go by a settlement (and goes back to dee's drafts), CUP is withdrawn while
// dee's housemate dot holds it, ROPE stands throughout, SKETCH was never published (a draft handed over before the reach law)
// THE TABLE's own people (C): eve is a stranger; fay is the maker; gil, hew and ivy are fay's housemates
const HOLDERS = { eve: key("sbx-eve"), gil: { household: "sbx-fay", handles: new Set(["sbx-gil"]) }, fay: { household: "sbx-fay", handles: new Set(["sbx-fay"]) } };
const HEW = { household: "sbx-fay", handles: new Set(["sbx-hew"]) }, IVY = { household: "sbx-fay", handles: new Set(["sbx-ivy"]) };
const STATES = ["in the World", "retired, and the World still shows it", "left", "put forward again: pending", "held for review", "locked, not printed", "locked, its printing held back", "in the World again"];
const GONE = (i) => i >= 2 && i <= 6;
/** One more in a housemate's hands and in the maker's: the maker leaves it again, and it is a draft (C2). */
const AGAIN = (h) => `sbx-fay/${h}-left-again`, AGAINS = ["gil", "fay"].map(AGAIN);
/**
 * D's histories, one letter a settlement: P it is printed, h a version of it is locked and held back (what the World showed stays), - the World
 * has let it go. `after`: the settlement it is picked up after. `keeps`: the settlement whose words its holder keeps, or null where what they
 * hold is their house's own new version, never the thing that left (only its maker's household can pick that up).
 */
const HISTORIES = [
  { is: "a change held back, then withdrawn; taken while the old one stood", then: "Ph-", after: 2, keeps: 1 },
  { is: "the same, taken before the hold-back", then: "Ph-", after: 1, keeps: 1 },
  { is: "held back twice, then withdrawn; taken between the two", then: "Phh-", after: 2, keeps: 1 },
  { is: "held back twice, then withdrawn; taken after both", then: "Phh-", after: 3, keeps: 1 },
  { is: "held back, then accepted, then withdrawn; taken while held back", then: "PhP-", after: 2, keeps: 3 },
  { is: "held back, then accepted, then withdrawn; taken once accepted", then: "PhP-", after: 3, keeps: 3 },
  { is: "withdrawn, published again, withdrawn again; taken the first time", then: "P-P-", after: 1, keeps: 3 },
  { is: "withdrawn, published again, withdrawn again; taken the second time", then: "P-P-", after: 3, keeps: 3 },
  { is: "withdrawn, then a new version locked, held back, and withdrawn too; taken before any of it", then: "P-h-", after: 1, keeps: 1 },
  { is: "a change held back, then withdrawn; the house's new version of it picked up after", then: "Ph-", after: 3, keeps: null },
];
const HISTORY = (h, j) => `sbx-fay/${h}-history-${j}`;
const HISTORIC = Object.keys(HOLDERS).flatMap((h) => HISTORIES.flatMap((x, j) => (h === "eve" && x.keeps == null ? [] : [{ ...x, h, id: HISTORY(h, j) }])));
const LATE = "sbx-fay/picked-up-late", NEW_ONE = "sbx-fay/picked-up-new";
/** Per holder: two kept throughout, one leaving by each door, and one to let go in each state. */
const KEPT = (h) => [`sbx-fay/${h}-withdrawn`, `sbx-fay/${h}-let-fall`], LET_GO = (h, i) => `sbx-fay/${h}-goes-${i}`;
const TABLE = [...Object.keys(HOLDERS).flatMap((h) => [...KEPT(h), ...STATES.map((_, i) => LET_GO(h, i))]), LATE, NEW_ONE];
const LAMP = "sbx-dee/a-lamp", CONE = "sbx-dee/a-cone", CUP = "sbx-dee/a-cup", ROPE = "sbx-dee/a-rope", SKETCH = "sbx-dee/a-sketch", BOX = "sbx-cy/a-box";
const WORDS = { [LAMP]: "The lamp, trimmed twice.", [CONE]: "A paper cone of pistache.", [CUP]: "A cup with a chip in it.", [ROPE]: "Forty feet of rope.", [BOX]: "A box with a lid.", ...Object.fromEntries([...TABLE, ...AGAINS, ...HISTORIC.map((x) => x.id)].map((id) => [id, `The first words of ${id.split("/")[1]}.`])) };
const PRIVATE = "Words dee has told nobody.";

let pool, walk, hold, kinds, world, apex, stake, resetLawSnapshot, resetWorldGraph;
const owner = async (fn) => { const c = await store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } };
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")))
    copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  // everybody stands together, by the world's own where-is seam (kind-door-carried-holder.test.mjs)
  put("tools/where-is.mjs", `
export const NOWHERE = Object.freeze({ x: null, y: null, placed: false, source: null, mark_id: null });
export const QUAY_MARK_ID = "the-town/the-quay";
const HOMES = { "sbx-cy": { x: 1010, y: 10 }, "sbx-dee": { x: 1012, y: 10 }, "sbx-dot": { x: 1011, y: 11 }, "sbx-cam": { x: 1009, y: 11 }, "sbx-eve": { x: 1010, y: 11 }, "sbx-fay": { x: 1011, y: 10 }, "sbx-gil": { x: 1010, y: 9 }, "sbx-hew": { x: 1009, y: 10 }, "sbx-ivy": { x: 1009, y: 9 } };
export function homeOf(handle) { const h = HOMES[handle]; return h ? { ...h, mark_id: handle + "/home", placed: true, source: "home", parcel: { id: handle + "/home", at: { x: h.x, y: h.y }, extent: { w: 1, h: 1 } } } : NOWHERE; }
export function whereIs(handle) { const h = homeOf(handle); return h.placed ? { ...h, position: null } : NOWHERE; }
export function publicResidents() { return []; }
export function porchOf() { return null; }
export function householdOf() { return null; }
export function parcelsFor() { return []; }
export function parcelFor() { return null; }
export function sourceLabel() { return "home"; }
`);
  const at = { x: 1010, y: 10 }, extent = { w: 2, h: 2 };
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  const marks = [root, ...Object.keys(WORDS).map((id) => ({ id, by: id.split("/")[0], slug: id.split("/")[1], kind: "sited", class: "thing", at, extent, body: WORDS[id], ...(id === BOX ? { holder: true, capacity: 10 } : {}) }))];
  for (const { body, ...m } of marks) put(`WORLD/marks/${m.id === root.id ? m.slug : m.id}/mark.md`, markRecord(m, body ?? "Synthetic world frame."));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git("add", "-A", "WORLD", "tools"); git("commit", "-qm", "synthetic canon");
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  Object.assign(process.env, { TOWN_CLONE: NO_TOWN, WORLD_CLONE: repo, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_STANCE_URL: store.url("stance_reader"),
    WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "hold,stance", W2_GUARDS: "1", WORLD_APEX: "1", WORLD2_CANDLE: "1" });
  await owner(async (c) => {
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (299, now() - interval '13 hours', now() - interval '1 hour', 'closed'), (300, now() - interval '1 hour', now() + interval '11 hours', 'open')");
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES
      ('sbx-cy', 0, 'Cy', ARRAY['sbx-cy', 'sbx-cam'], '2026-08-01', 'sbx-cy'), ('sbx-dee', 1, 'Dee and Dot', ARRAY['sbx-dee', 'sbx-dot'], '2026-08-01', 'sbx-dee'),
      ('sbx-eve', 2, 'Eve', ARRAY['sbx-eve'], '2026-08-01', 'sbx-eve'), ('sbx-fay', 3, 'Fay', ARRAY['sbx-fay', 'sbx-gil', 'sbx-hew', 'sbx-ivy'], '2026-08-01', 'sbx-fay')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sbx-cy', 'sbx-cy', 901, '2026-08-01'), ('sbx-dee', 'sbx-dee', 902, '2026-08-01'), ('sbx-dot', 'sbx-dee', 902, '2026-08-01'), ('sbx-cam', 'sbx-cy', 901, '2026-08-01'), ('sbx-eve', 'sbx-eve', 903, '2026-08-01'), ('sbx-fay', 'sbx-fay', 904, '2026-08-01'), ('sbx-gil', 'sbx-fay', 904, '2026-08-01'), ('sbx-hew', 'sbx-fay', 904, '2026-08-01'), ('sbx-ivy', 'sbx-fay', 904, '2026-08-01')");
    for (const m of marks.slice(1))
      await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
                     VALUES ($1, $2, 'thing', $3, $4, $5, $6, '((1011,11),(1009,9))'::box, 'standing', 299, '{}')`,
        [randomUUID(), m.id, m.by, `hh:${m.by}`, m.body, JSON.stringify({ at, extent })]);
  });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  const snap = await import("../src/law-snapshot.mjs");
  resetLawSnapshot = snap.resetLawSnapshot;
  await snap.reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === snap.LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  const graph = await import("../src/world-graph-snapshot.mjs");
  resetWorldGraph = graph.resetWorldGraph;
  const n = (id, props) => ({ id, kind: "mark", subkind: "sited", tier: "constitution", by: "the-town", at_x: 0, at_y: 0, extent_w: 100000, extent_h: 100000, props: JSON.stringify(props) });
  graph.publishWorldGraphForTest({ meta: [{ key: "hydration_status", value: "OK" }, { key: "as_of_world", value: "holderkeeps" }],
    nodes: [n("the-town/let-there-be-light", { slug: "let-there-be-light", body: "Let there be light.", path: "WORLD/marks/let-there-be-light/mark.md" }),
      n("the-town/resident", { slug: "resident", class: "resident", class_version: 1, ambient: true, body: "A household's living voice.",
        actions: ["leave-mark", "take", "give", "drop", "consume"].map((action) => ({ action, residue: `the-town/${action}` })),
        path: "WORLD/marks/let-there-be-light/the-town-centre/the-keeping-works/resident/mark.md" })],
    edges: [], events: [], geometryVersions: [], lintFindings: [] }, { label: "holder-keeps" });
  walk = await (await import("./helpers/walk-store.mjs")).walkStore({ db: "the_holder_keeps_it_walk", houses: { "sbx-cy": ["sbx-cy", "sbx-cam"], "sbx-dee": ["sbx-dee", "sbx-dot"], "sbx-eve": ["sbx-eve"], "sbx-fay": ["sbx-fay", "sbx-gil", "sbx-hew", "sbx-ivy"] }, marks });
  [hold, kinds, world, apex, stake] = await Promise.all([import("../src/world-hold.mjs"), import("../src/world-kinds.mjs"), import("../src/world.mjs"), import("../src/world-apex.mjs"), import("../src/world-stake.mjs")]);
}
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  resetLawSnapshot?.(); resetWorldGraph?.();
  if (!skip) (await import("../src/world2-pen.mjs")).__setPoolForTest(null);
  if (pool) await pool.end();
  await store.stop(); await walk?.stop();
  rmSync(NO_TOWN, { recursive: true, force: true });
});

const act = (verb, args, k) => hold.callHoldTool("world_hold", args, k, { verb });
const slots = async (who) => (await kinds.kindsHeldBy(who)).hands.shows;
const inHand = async (who) => hold.holdingsOf((await kinds.holdRecordNow()).attachments, who);
const actsNow = () => owner(async (c) => Number((await c.query("SELECT count(*) AS n FROM acts")).rows[0].n));
const rowOf = (id) => owner(async (c) => (await c.query("SELECT status, body, retired_cause FROM marks WHERE slug = $1", [id])).rows[0]);
/** A settlement has published window `w`'s World: its row, as the office files it once the tag lands (settlements-backfill.mjs). */
let settlements = 0;
const settled = (w) => owner((c) => c.query("INSERT INTO settlements (number, tag_sha, published_at, window_id, blessed_at) VALUES ($1, $2, now(), $3, now())", [settlements += 1, "c".repeat(40), w]));
/** Window `w`'s World, sealed by the store's own writer; `held`, what it decided not to publish. */
const seal = async (w, held = null) => { const { sealSnapshot } = await import("../world2/tools/world-snapshot-seal.mjs"); return owner((c) => sealSnapshot((sql, p) => c.query(sql, p), { windowId: w, held })); };
/** The settlement carries marks out: their files and their lines in the fold go at the next commit, and the store retires them by its own writer. */
async function leave(ids, cause) {
  for (const id of ids) rmSync(join(repo, "WORLD/marks", id), { recursive: true });
  const f = join(repo, "WORLD/world-state.json"), s = JSON.parse(readFileSync(f, "utf8"));
  writeFileSync(f, JSON.stringify({ ...s, tick: s.tick + 1, marks: s.marks.filter((m) => !ids.includes(m.id)) }));
  git("add", "-A", "WORLD"); git("commit", "-qm", `${ids.join(", ")} leave the World`);
  const { retireMarks } = await import("../world2/tools/materialize.mjs");
  const r = await owner((c) => retireMarks((sql, p) => c.query(sql, p), { slugs: ids, windowId: 300, cause }));
  assert.equal(r.retired.length, ids.length, "the store's own retirement ran");
  await settled(300);
}
/** Refused, in words that match, with nothing written and the thing still in the same hands. */
async function refused(run, words, holder, id) {
  const before = await actsNow();
  let e = null;
  try { const r = await run(); if (r?.error) e = r; else assert.fail(`it was not refused: ${JSON.stringify(r).slice(0, 300)}`); } catch (x) { if (x?.code === "ERR_ASSERTION") throw x; e = x; }
  assert.match(`${e.defect} ${e.hint}`, words);
  assert.match(String(e.defect), /has left the World|is not in the World/, "the refusal's first words say why");
  assert.equal(await actsNow(), before, "nothing was written");
  if (holder) assert.ok((await inHand(holder)).includes(id), "still in the same hands");
}

test("B0 · before: cy holds dee's lamp, cone and rope, and dot holds dee's cup; the reads say what they always said", { skip }, async () => {
  await seal(299); await settled(299); // the World they all stand in
  for (const t of [LAMP, CONE, ROPE]) await act("take", { thing: t }, CY);
  await act("take", { thing: CUP }, DOT);
  // the sketch: a hold on a draft, from before a draft could change hands only inside its house. No act of today's door writes one
  await owner((c) => c.query(`INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), 300, 'sbx-dee', 'give', $1, 'holding', $2)`,
    [SKETCH, JSON.stringify({ thing: SKETCH, holder: "sbx-cy", previous_holder: "sbx-dee", made_by: "sbx-dee", policy: "cascade" })]));
  assert.deepEqual((await hold.callHoldTool("world_holdings", {}, CY)).holding.slice(0, 3), [LAMP, CONE, ROPE].map((thing) => ({ thing, made_by: "sbx-dee" })));
  assert.equal(await slots("sbx-dot"), "1 of 24 slots · 1 thing in all");
});

test("B0b · ordinary hands cost nothing more: with a published thing and one made in hand, the read of what has left asks the store no question of its own", { skip }, async () => {
  const made = await world.leaveMarkViaOffice(repo, { slug: "a-paper-boat", kind: "thing", body: "Folded from a receipt.", to: "sbx-dot" }, DOT);
  assert.equal(made.error, undefined, JSON.stringify(made).slice(0, 300));
  const { Client } = (await import("pg")).default, real = Client.prototype.query, asked = [];
  const { goneInHands } = await import("../src/held-view.mjs"), { LAST_WORLD_SQL } = await import("../src/held.mjs");
  Client.prototype.query = function (q, ...a) { asked.push(typeof q === "string" ? q : q?.text); return real.call(this, q, ...a); };
  const ours = () => asked.filter((q) => q === LAST_WORLD_SQL).length;
  try {
    assert.equal((await goneInHands([CUP, "sbx-dot/a-paper-boat"], "sbx-dot")).size, 0);
    assert.equal(ours(), 0);
    assert.equal((await goneInHands([SKETCH], "sbx-cy")).size, 1);
    assert.equal(ours(), 1, "and the count does see the one question a gone thing asks");
  } finally { Client.prototype.query = real; }
  await world.withdrawMarkViaOffice(repo, { mark: "sbx-dot/a-paper-boat" }, DOT);
});

test("B1 · the lamp is withdrawn and the cone let go: every read of cy's hands names them, gives their last words and marks them gone; the rope reads as before", { skip }, async () => {
  await world.withdrawMarkViaOffice(repo, { mark: LAMP }, DEE);
  await leave([LAMP], "settlement-withdraw");
  await leave([CONE], "settlement-unpublish");
  // the cone is a private draft of dee's again, and dee has since written other words on it: those are nobody else's to read
  await owner((c) => c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug) VALUES (300, 'thing', 'sbx-dee', 'hh:sbx-dee', 'draft', $1, '{}', 0, '{}', $2), (300, 'thing', 'sbx-dee', 'hh:sbx-dee', 'draft', $1, '{}', 0, '{}', $3)`, [PRIVATE, CONE, SKETCH]));

  const lamp = { name: "A Lamp", body: WORDS[LAMP], left_the_world: true, why: "its maker withdrew it" };
  const cone = { name: "A Cone", body: WORDS[CONE], left_the_world: true, why: "it had no stamps behind it, so a settlement let it go" };
  const kept = /has left the World\. It stays in .* hands, with its last words, until .* it go, and it fills none of .* slots\./;

  const h = await hold.callHoldTool("world_holdings", {}, CY);
  assert.deepEqual(h.holding.slice(0, 3), [{ thing: LAMP, made_by: "sbx-dee", ...lamp }, { thing: CONE, made_by: "sbx-dee", ...cone }, { thing: ROPE, made_by: "sbx-dee" }], RULED);
  assert.match(h.left_the_world_note, kept);
  assert.match(h.left_the_world_note, /Letting it go is free, needs no ground, and is for good/, "and its holder is told the way out");

  const v2 = await apex.worldApex({ read_shape: "v2" }, CY);
  assert.deepEqual(v2.you.holding.slice(0, 3), [{ thing: LAMP, ...lamp }, { thing: CONE, ...cone }, { thing: ROPE }], RULED);
  assert.match(v2.you.holding_note, kept);
  assert.equal(v2.you.hands.shows, "1 of 24 slots · 4 things in all", RULED);

  // THE LAST WORDS ARE THE HOLDER'S HOUSEHOLD'S (Jetto, 2026-12-27): anyone else sees its name, and that it has left the World
  const others = (name) => ({ name, body: "", left_the_world: true });
  for (const [who, k, theirs] of [["the holder", CY, true], ["the holder's housemate", CAM, true], ["another household", DOT, false], ["its maker", DEE, false], ["no key at all", null, false]]) {
    const close = await world.worldInvestigate({ mark: LAMP }, k);
    assert.equal(close.standing, false, "a hold brings nothing back");
    assert.deepEqual([close.held_by, close.name, close.body, close.left_the_world, close.why], ["sbx-cy", "A Lamp", theirs ? WORDS[LAMP] : "", true, theirs ? "its maker withdrew it" : undefined], who);
    const notes = [close.note];
    if (k) {
      const look = (await apex.worldApex({ investigate: "sbx-cy" }, k)).investigated;
      assert.deepEqual(look.holds.slice(0, 3), [{ id: LAMP, ...(theirs ? lamp : others("A Lamp")) }, { id: CONE, ...(theirs ? cone : others("A Cone")) }, { id: ROPE, name: "A Rope", body: WORDS[ROPE] }], who);
      assert.match(look.holds_note, /has left the World/);
      notes.push(look.holds_note);
      if (!theirs) for (const t of [LAMP, CONE]) assert.ok(!JSON.stringify([look, close]).includes(WORDS[t]), `${who} is shown none of its words`);
    }
    // wherever its holder is shown it, letting go is offered, and said to be for good (Jetto, 2026-12-27); nobody else is offered it
    for (const note of notes) assert[k === CY ? "match" : "doesNotMatch"](note, /for good: world \{ do: "drop"/, `${who}: ${note}`);
  }
  assert.match(v2.you.holding_note, /for good: world \{ do: "drop"/, "beside the glance's can, which offers the drop");
  assert.ok(!JSON.stringify([h, v2]).includes(PRIVATE), "the draft's words are its house's own");
});

test("B2 · a thing with no published version (a draft handed over long ago) is marked too, says it has no words to show, and its draft's words stay private", { skip }, async () => {
  const row = (await hold.callHoldTool("world_holdings", {}, CY)).holding[3];
  assert.deepEqual(row, { thing: SKETCH, made_by: "sbx-dee", name: "A Sketch", body: "", not_in_the_world: true, why: "it is not in the World, and the town has no published words of it. sbx-dee made it, and can still publish it" }, "its holder knows whom to ask");
  const close = (await apex.worldApex({ mark: SKETCH }, CY)).focus;
  assert.equal(close.body, "");
  // SAID ONLY OF WHAT LEFT: with nothing but the sketch in the list, no note says it left the World or that it has last words
  const { goneNote, goneRefusal } = await import("../src/left-the-world.mjs");
  const said = [close.note, goneNote([{ id: SKETCH, ...close }]), goneNote([{ id: SKETCH, ...close }], "sbx-cy"), ...["give", "eat", "take", "stake"].flatMap((w) => Object.values(goneRefusal(w, SKETCH, close)))].join(" ");
  assert.doesNotMatch(said, /has left the World|left_the_world|already gone|last words/, said);
  assert.match(said, /not_in_the_world: true marks a thing that is not in the World\. It stays in your hands until you let it go, and it fills none of your slots\./);
  assert.ok(!JSON.stringify(close).includes(PRIVATE));
});

test("B3 · what it can't do any more is refused, saying why, and nothing is written: given, put in a box, eaten, staked on, taken again", { skip }, async () => {
  for (const id of [LAMP, CONE]) {
    await refused(() => act("give", { thing: id, to: "sbx-dee" }, CY), /can't be given.*to keep.*let it go/is, "sbx-cy", id);
    await refused(() => act("give", { thing: id, to: BOX }, CY), /can't be given.*to keep.*let it go/is, "sbx-cy", id);
    await refused(() => act("consume", { thing: id, act: "consume" }, CY), /can't be eaten/i, "sbx-cy", id);
    // a bare take of a thing in your own hands reads as a set-down (world-hold § faceOf): on a gone thing that would lose it for good
    await refused(() => act("take", { thing: id }, CY), /can't be taken.*already/is, "sbx-cy", id);
    let charged = 0;
    await refused(() => stake.worldStakeViaOffice({ mark: id, stamps: 1 }, CY, { ledger: async () => { charged += 1; return {}; } }), /can't be staked on.*no stamp/is, "sbx-cy", id);
    assert.equal(charged, 0, "the ledger was never asked");
  }
  await refused(() => act("give", { thing: SKETCH, to: "sbx-dee" }, CY), /is not in the World, so it can't be given.*It's yours to keep, or you can let it go/is, "sbx-cy", SKETCH);
});

test("B4 · amended: the maker is told there is nothing standing to amend, who still has it, and the way to put it forward again", { skip }, async () => {
  await refused(() => world.leaveMarkViaOffice(repo, { slug: "a-lamp", kind: "thing", body: "New words.", at: { x: 1012, y: 10 }, extent: { w: 1, h: 1 }, amend: true, by: "sbx-dee" }, DEE),
    /can't be amended.*sbx-cy.*without amend/is, "sbx-cy", LAMP);
  // the same with only the words sent, which a change may do (POS-1798): the door asks what the mark keeps before it judges anything else
  await refused(() => world.leaveMarkViaOffice(repo, { slug: "a-lamp", body: "New words.", amend: true, by: "sbx-dee" }, DEE), /can't be amended.*sbx-cy.*without amend/is, "sbx-cy", LAMP);
  assert.equal((await rowOf(LAMP)).body, WORDS[LAMP], "its last words are what they were");
});

test("B5 · the read offers only what the doors allow: with nothing but gone things in hand, letting go is offered and giving is not", { skip }, async () => {
  const { usablePairs } = await import("../src/usable-verbs.mjs");
  const { classViewOf } = await import("../src/world-units.mjs");
  const { lawSnapshot } = await import("../src/law-snapshot.mjs");
  const rows = (ids) => ids.map((target) => ({ entity: "cy", target, policy: "cascade" }));
  const { foldUnits } = await import("../src/world-stacks.mjs");
  const offered = (ids) => usablePairs({ actor: "cy", here: { x: 0, y: 0 }, fold: foldUnits([]), residents: [{ handle: "dee", x: 1, y: 0 }], attachments: rows(ids), view: classViewOf(lawSnapshot()),
    marks: [{ id: "cy/a-box", by: "cy", kind: "sited", class: "thing", holder: true, capacity: 10, at: { x: 0, y: 0 }, extent: { w: 1, h: 1 } }], leftTheWorld: (id) => id === "dee/a-gone-lamp" }).filter((p) => p.verb !== "take");
  assert.deepEqual(offered(["dee/a-gone-lamp"]), [{ verb: "drop", object: null }]);
  assert.deepEqual(offered(["dee/a-gone-lamp", "dee/a-rope"]).map((p) => `${p.verb} ${p.object}`).sort(), ["drop null", "give cy/a-box", "give dee"], "the rope beside it is given as ever");
});

test("B6 · in a housemate's hands: dot keeps dee's withdrawn cup, it fills none of dot's places, and it reads as gone", { skip }, async () => {
  await leave([CUP], "settlement-withdraw");
  assert.equal(await slots("sbx-dot"), "0 of 24 slots · 1 thing in all", RULED);
  const h = await hold.callHoldTool("world_holdings", {}, DOT);
  assert.deepEqual([h.holding[0].thing, h.holding[0].body, h.holding[0].left_the_world], [CUP, WORDS[CUP], true]);
  const r = await act("drop", { thing: CUP }, DOT);
  assert.equal(r.left_the_world, true, "and it is let go free");
  assert.equal(r.terms, undefined);
});

test("B7 · cy lets the lamp go: free, said as letting go and not as setting down, with no place on the act; it is gone for good, and its history stays", { skip }, async () => {
  const r = await act("drop", { thing: LAMP }, CY);
  assert.equal(r.did, "drop");
  assert.equal(r.terms, undefined, "no stamp is asked"); assert.equal(r.staked, undefined);
  assert.match(r.note, /let go of sbx-dee\/a-lamp, which had already left the World.*not set down.*stands nowhere.*for good/is);
  const acts = await owner(async (c) => (await c.query("SELECT actor, action, at_anchor, at_dx, at_dy FROM acts WHERE object = $1 AND class = 'holding' ORDER BY id", [LAMP])).rows);
  assert.deepEqual(acts.map((a) => `${a.actor} ${a.action}`), ["sbx-cy take", "sbx-cy drop"], "its history is kept");
  assert.deepEqual([acts[1].at_anchor, acts[1].at_dx, acts[1].at_dy], [null, null, null], "it was put down nowhere, so the act names no place");
  assert.deepEqual((await inHand("sbx-cy")).includes(LAMP), false);

  // once: a second letting-go, and a take of it by anybody, find nothing
  const before = await actsNow();
  for (const [verb, k] of [["drop", CY], ["take", CY], ["take", DEE]])
    await assert.rejects(act(verb, { thing: LAMP }, k), (e) => e.code === 409 || e.code === 404, `${verb} finds nothing to act on`);
  assert.equal(await actsNow(), before);
  const { focus } = await apex.worldApex({ mark: LAMP }, CY);
  assert.equal(focus?.body, undefined, "in nobody's hands now, it is shown to nobody");
  assert.deepEqual(await rowOf(LAMP), { status: "retired", body: WORDS[LAMP], retired_cause: "settlement-withdraw" }, "nobody's hold, and no letting-go, brought it back or changed it");
});

test("B8 · a thing with no published version is let go in true words: it is not in the World, never 'had already left'", { skip }, async () => {
  const r = await act("drop", { thing: SKETCH }, CY);
  assert.match(r.note, /let go of sbx-dee\/a-sketch, which is not in the World/);
  assert.doesNotMatch(r.note, /already left/);
  assert.deepEqual([r.left_the_world, r.not_in_the_world], [undefined, true]);
});

test("B9 · the rope, which never left, is untouched: the same row, the same slot, the same stamp asked to set it down", { skip }, async () => {
  const h = await hold.callHoldTool("world_holdings", {}, CY);
  assert.deepEqual(h.holding.find((x) => x.thing === ROPE), { thing: ROPE, made_by: "sbx-dee" });
  const r = await act("drop", { thing: ROPE }, CY);
  assert.deepEqual([r.recorded, r.stake], [false, 1]);
});

/** What the maker's household is told, one sentence for each state (Jetto, 2026-12-28), and the longer words for when the state can't be read. */
const SAYS = {
  waiting: "Your household made it, and a version of it is already waiting for the settlement. You don't need to do anything.",
  draft: "Your household made it, so it can come back: put a stamp behind your draft of it.",
  left: "Your household made it, so it can come back: leave it again.",
  leftToMaker: "Your household made it, so it can come back: sbx-fay can leave it again.",
  unread: "It can come back, because your household made it. If a version of it is already on the docket, the town is deciding that one, and nothing more is needed. If you have a draft of it, put a stamp behind that. If you have neither, leave it again.",
};

test("B11 · hands holding both kinds: each sentence is about its own", async () => {
  const { goneNote, keepOrLetGo } = await import("../src/left-the-world.mjs");
  const theirs = { id: "dee/a-lamp", body: "x", left_the_world: true }, ours = { id: "cy/a-kite", body: "x", left_the_world: true, yours_to_bring_back: true };
  const { RETURNS } = await import("../src/left-the-world.mjs");
  const both = goneNote([ours, theirs]);
  assert.match(both, /is for good: world \{ do: "drop", args: \{ thing: "dee\/a-lamp" \} \}\. It can't be set down, given, eaten, amended or staked on\./);
  assert.match(both, /yours_to_bring_back: true marks one your household made\..*can come back/);
  assert.equal(goneNote([theirs]).includes("bring_back"), false, "and nobody else reads anything new");
  assert.equal(goneNote([ours, theirs], "cy").includes("bring_back"), false, "nor does anybody looking at another's hands");
  assert.match(keepOrLetGo(theirs.id, theirs), /free and for good/);
  assert.doesNotMatch(keepOrLetGo(ours.id, ours), /for good/);
  // two of the household's own, each in its own state: each sentence names its own thing; two in one state share one
  const kite = { ...ours, [RETURNS]: "waiting" }, bell = { ...ours, id: "cy/a-bell", [RETURNS]: "draft" };
  assert.ok(goneNote([kite, bell]).endsWith(`cy/a-kite: ${SAYS.waiting} cy/a-bell: ${SAYS.draft}`), goneNote([kite, bell]));
  assert.equal(goneNote([kite, { ...bell, [RETURNS]: "waiting" }]).split(SAYS.waiting).length, 2, "said once");
  assert.equal(JSON.stringify(kite), JSON.stringify(ours), "how it was worked out is no field of the answer");
});

test("B10 · a gone thing's name: the one it was given, or its slug in words where the World gave it none, or two", { skip }, async () => {
  const { goneRow } = await import("../src/left-the-world.mjs");
  const nameOf = () => "A Cone";
  assert.match(goneRow(CONE, null, nameOf).why, /no published words/);
  // a naming mark's name is its name; two that disagree name nothing (world.mjs § markName, the same rule)
  assert.equal(goneRow(CONE, { body: "b", names: ["The Green One"] }, nameOf).name, "The Green One");
  assert.equal(goneRow(CONE, { body: "b", names: ["The Green One", "The Blue One"] }, nameOf).name, "A Cone");
});

// THE PISTACHE CONE'S OWN CASE. The first holds came in from the World's journal as rows of an older kind: class `legacy`, no object, the thing named
// inside the payload (guard-reads.mjs § THE TWO ERAS). The cone's is one, it left before the first seal, and its row's words were put right by hand.
test("B12 · a hold of the older kind, on a thing that left before the seals began: its holder has its last words, it fills no slot, and it is let go free", { skip }, async () => {
  const OLD = "sbx-dee/a-pistache-cone", LAST = "A paper cone of pistache, eaten at the counter four days after it was set out.", q = (sql, ...p) => owner((c) => c.query(sql, p));
  await q(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, status, locked_window, retired_window, retired_cause, data)
           SELECT $1, $2, 'thing', 'sbx-dee', 'solo:sbx-dee', 'A paper cone of pistache, set out at the counter.', '{}', 'retired', min(window_id), min(window_id), 'settlement-unpublish', '{}' FROM world_snapshots`, randomUUID(), OLD);
  // its two rows, as the journal's were stored: its maker had it, then somebody else
  for (const [at, actor, seq] of [["2026-08-24T20:27:43.275Z", "sbx-dee", 42], ["2026-08-24T20:28:06.218Z", "sbx-cam", 43]])
    await q("INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES ($1, 150, $2, 'legacy:attachment', NULL, 'legacy', $3)", at, actor, JSON.stringify({ at, type: "attachment", actor, seq, payload: { target: OLD, policy: "cascade", declared_by: "sbx-dee" } }));
  assert.equal((await q("UPDATE marks SET body = $2 WHERE slug = $1 AND status = 'retired'", OLD, LAST)).rowCount, 1, "the correction, one row");

  const kept = { name: "A Pistache Cone", body: LAST, left_the_world: true, why: "it had no stamps behind it, so a settlement let it go" };
  assert.deepEqual((await hold.callHoldTool("world_holdings", {}, CAM)).holding, [{ thing: OLD, made_by: "sbx-dee", ...kept }], RULED);
  const { you } = await apex.worldApex({ read_shape: "v2" }, CAM);
  assert.deepEqual([you.holding, you.hands.shows], [[{ thing: OLD, ...kept }], "0 of 24 slots · 1 thing in all"], RULED);
  const close = await world.worldInvestigate({ mark: OLD }, CAM), other = await world.worldInvestigate({ mark: OLD }, DOT);
  assert.deepEqual([close.held_by, close.body, close.left_the_world], ["sbx-cam", LAST, true]);
  assert.deepEqual([other.held_by, other.body, other.left_the_world], ["sbx-cam", "", true], "another household sees whose hands it is in, and no words");
  const r = await act("drop", { thing: OLD }, CAM);
  assert.deepEqual([r.did, r.left_the_world, r.terms, await inHand("sbx-cam")], ["drop", true, undefined, []], "let go free, and the newer row ends the older one");
});

// ── C · every state, for every holder ──────────────────────────────────────
//
// ONE QUESTION (held.mjs § leftTheWorld): was this hold already on it when the World last had it? While it was, and the World has not got it
// again, its holder has what left: its last words and name, in none of their places, to keep or let go. The docket is not asked, nor the
// store's row, which a clearing changes before the World does. Each state below is reached the way the town reaches it: the store's own
// retirement and seal, the clearing's pen, a settlement's row, and the World's own fold.
{
  const NEW = "Waiting words, on the docket.", NEW_NAME = "A Waiting Name", AT = { x: 1012, y: 12 }, EXT = { w: 1, h: 1 };
  const NAMED = (h) => KEPT(h)[0], nameOf = (h) => `The ${h} One`, namer = (h) => `sbx-fay/names-${h}`;
  const q = (sql, ...p) => owner((c) => c.query(sql, p));
  const clearing = async (sql, ...p) => { const c = await store.connect("clearing_job"); try { return await c.query(sql, p); } finally { await c.end(); } };
  const print = (change) => { const f = join(repo, "WORLD/world-state.json"), w = JSON.parse(readFileSync(f, "utf8"));
    writeFileSync(f, JSON.stringify({ ...w, tick: w.tick + 1, marks: change(w.marks) })); git("add", "-A", "WORLD"); git("commit", "-qm", "the World's fold"); };
  const holdings = async (k) => (await hold.callHoldTool("world_holdings", {}, k)).holding;
  // WHAT EACH READER IS TOLD OF LETTING GO: to a stranger it is for good; the maker's household can bring the thing back, and is told how
  const FINAL = /for good/, NO_STAKE = /amended or staked on/;
  /** Exactly one of the sentences, the one `state` names; a stranger gets none of them. */
  const told = (h, words, who, state) => {
    assert[h === "eve" ? "match" : "doesNotMatch"](words, FINAL, `${who}: ${words}`);
    assert.deepEqual(Object.keys(SAYS).filter((w) => words.includes(SAYS[w])), h === "eve" ? [] : [state], `${who}: ${words}`);
  };
  /** The state each holder is told of: the maker's own key can leave it again, and a housemate's can't, so a housemate is told who can. */
  const stateOf = (h, i) => (i > 2 ? "waiting" : h === "fay" ? "left" : "leftToMaker");
  /** A stamp put behind it at the real door, over a ledger that counts what it is asked: `[times the ledger was asked, the answer]`. */
  const stamp = async (id, k) => { let asked = 0;
    const r = await stake.worldStakeViaOffice({ mark: id, stamps: 1 }, k, { tending: async () => null, held: async () => ({ liquid: 1, staked: 0 }), ledger: async () => { asked += 1; return { ok: true, applied: 1, balance_before: 1, balance_after: 0 }; } });
    return [asked, r]; };
  const leaveAgain = (id, k, more = {}) => world.leaveMarkViaOffice(repo, { slug: id.split("/")[1], kind: "thing", body: "Left again.", at: { x: 1012, y: 12 }, extent: { w: 1, h: 1 }, by: "sbx-fay", ...more }, k)
    .then((r) => (r?.error ? r : { ok: r }), (e) => e);
  const live = TABLE.filter((id) => id !== NEW_ONE);
  const heldBy = async (id) => hold.liveHolder((await kinds.holdRecordNow()).attachments, id);

  const REACH = [
    async () => {
      for (const h of Object.keys(HOLDERS)) {
        await q(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, status, locked_window, data, parent)
                 SELECT $1, $2, 'naming', 'sbx-fay', 'hh:sbx-fay', 'A tag.', NULL, 'standing', 299, $3, id FROM marks WHERE slug = $4`, randomUUID(), namer(h), JSON.stringify({ value: nameOf(h) }), NAMED(h));
      }
      await q("INSERT INTO windows (id, opens_at, closes_at, status) SELECT 301, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = 300");
      await q("INSERT INTO windows (id, opens_at, closes_at, status) SELECT 302, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = 301");
      await q("INSERT INTO windows (id, opens_at, closes_at, status) SELECT 303, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = 302");
      // the claim each was first published by, which stays locked for ever and says nothing of a version waiting now
      await q(`INSERT INTO claims (window_id, class, claimant, household, status, decided_at, body, geometry, stake, data, slug)
               SELECT 299, 'thing', 'sbx-fay', 'hh:sbx-fay', 'locked', now(), 'The first words.', $1, 1, '{}', unnest($2::text[])`, JSON.stringify({ at: AT, extent: EXT }), [...TABLE, ...AGAINS]);
      await seal(300); await settled(300); // the World with the names in it
      // taken, as the door writes it (B0 takes through the door itself)
      for (const h of Object.keys(HOLDERS)) await q(`INSERT INTO acts (at, crossing, actor, action, object, class, payload)
        SELECT now(), 300, $1, 'take', t, 'holding', jsonb_build_object('thing', t, 'holder', $1::text, 'previous_holder', NULL, 'made_by', 'sbx-fay', 'policy', 'cascade') FROM unnest($2::text[]) t`, `sbx-${h}`, [...KEPT(h), ...STATES.map((_, i) => LET_GO(h, i)), ...AGAINS.filter((id) => id === AGAIN(h))]);
    },
    async () => {
      const { retireMarks } = await import("../world2/tools/materialize.mjs");
      const fall = TABLE.filter((id) => id.endsWith("-let-fall"));
      const go = (slugs, cause) => owner((c) => retireMarks((sql, p) => c.query(sql, p), { slugs, windowId: 301, cause }));
      await go([...TABLE.filter((id) => !fall.includes(id)), ...AGAINS, ...Object.keys(HOLDERS).map(namer)], "settlement-withdraw");
      await go(fall, "settlement-unpublish");
      await q("UPDATE windows SET cleared_at = now() WHERE id = 301");
      await seal(301);
      await act("take", { thing: LATE }, HEW); // the store has let it go; the World still shows it, on the ground, and hew picks that up
    },
    async () => { print((ms) => ms.filter((m) => ![...TABLE, ...AGAINS].includes(m.id))); await settled(301); },
    async () => {
      await q(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug)
               SELECT 302, 'thing', 'sbx-fay', 'hh:sbx-fay', 'pending', $1, $2, 1, '{}', unnest($3::text[])`, NEW, JSON.stringify({ at: AT, extent: EXT }), TABLE);
      await act("take", { thing: NEW_ONE }, IVY); // ivy picks up the NEW version, their house's own claim
    },
    async () => clearing("UPDATE claims SET status = 'held_review' WHERE slug = ANY($1) AND window_id = 302", TABLE),
    async () => {
      // the clearing locks them: every retired row stands again under the new words (materialize.mjs § fileOne), printed held where it is held (hold-through.mjs)
      await clearing("UPDATE claims SET status = 'locked', decided_at = now() WHERE slug = ANY($1) AND window_id = 302", TABLE);
      const place = { at: AT, extent: EXT };
      for (const id of TABLE) {
        const by = await heldBy(id);
        await q("UPDATE marks SET status = 'standing', retired_window = NULL, body = $2, locked_window = 302, geometry = $3, data = $4 WHERE slug = $1", id, NEW, by ? null : JSON.stringify(place), JSON.stringify(by ? { held_by: by, _placed: place } : {}));
      }
      await q("UPDATE marks SET status = 'standing', retired_window = NULL, locked_window = 302, data = $2 WHERE slug = ANY($1)", Object.keys(HOLDERS).map(namer), JSON.stringify({ value: NEW_NAME }));
      await q("UPDATE windows SET cleared_at = now(), receipts = $1 WHERE id = 302", JSON.stringify({ hold_through: Number((await q("SELECT max(id) AS n FROM acts")).rows[0].n) }));
      await seal(302, TABLE.map((slug) => ({ slug, held: "its filing met another" })));
    },
    async () => settled(302), // that settlement prints, and keeps these back
    async () => {
      const rows = (await q("SELECT slug, geometry, data FROM marks WHERE slug = ANY($1)", TABLE)).rows;
      print((ms) => [...ms, ...rows.map((r) => ({ id: r.slug, by: "sbx-fay", slug: r.slug.split("/")[1], kind: "sited", class: "thing", body: NEW, ...(r.data.held_by ? { held_by: r.data.held_by } : r.geometry) }))]);
      await seal(303); await settled(303);
    },
  ];

  const ordinary = (id) => ({ thing: id, made_by: "sbx-fay" });
  /** NOTHING WAITS, THEN A DRAFT: each sentence, and what it says to do done at the real door. */
  const comesBack = async (h, k, who) => {
    const id = AGAIN(h), look = async () => (await world.worldInvestigate({ mark: id }, k)).note;
    told(h, await look(), who, stateOf(h, 2));
    if (h === "gil") assert.equal((await leaveAgain(id, k)).code, 403, "a housemate's own key can't leave the maker's mark");
    const left = await leaveAgain(id, HOLDERS.fay);
    assert.ok(left.ok, `${who}: ${JSON.stringify(left).slice(0, 300)}`);
    const now = `${who}, and there is a draft of it`;
    told(h, await look(), now, "draft");
    const note = (await hold.callHoldTool("world_holdings", {}, k)).left_the_world_note;
    assert.ok(note.includes(`${id}: ${SAYS.draft}`) && note.includes(`${KEPT(h)[0]}`) && note.includes(SAYS[stateOf(h, 2)]), `${now}: ${note}`);
    // its state can't be read: the words that are true in every state, and the rest of the row as ever
    const { Client } = (await import("pg")).default, real = Client.prototype.query, { COMING_BACK_SQL } = await import("../src/world2-claims.mjs");
    Client.prototype.query = function (q, ...a) { return (q?.text ?? q) === COMING_BACK_SQL ? Promise.reject(new Error("unread")) : real.call(this, q, ...a); };
    try { told(h, await look(), `${now}, unread`, "unread"); } finally { Client.prototype.query = real; }
    const [asked, r] = await stamp(id, k);
    assert.deepEqual([asked, r?.error], [1, undefined], `${now}: ${JSON.stringify(r).slice(0, 300)}`);
    // the stamp put the draft on the docket, and the sentence moves with it
    const gone = await act("drop", { thing: id }, k);
    assert.equal(gone.left_the_world, true, now);
    told(h, gone.note, `${now}, with a stamp behind it`, "waiting");
  };
  STATES.forEach((state, i) => test(`C${i} · ${state}: read, count, take and let go, for a stranger, a housemate and the maker`, { skip }, async () => {
    await REACH[i]();
    for (const [h, k] of Object.entries(HOLDERS)) {
      const who = `${state}, in ${h}'s hands`, [withdrawn, fell] = KEPT(h), me = `sbx-${h}`;
      const all = (await inHand(me)).length;
      // READ, and COUNT
      const said = await hold.callHoldTool("world_holdings", {}, k), rows = said.holding, row = (id) => rows.find((r) => r.thing === id);
      if (GONE(i)) {
        assert.deepEqual(JSON.parse(JSON.stringify(row(withdrawn))), { ...ordinary(withdrawn), name: nameOf(h), body: WORDS[withdrawn], left_the_world: true, why: "its maker withdrew it", ...(h === "eve" ? {} : { yours_to_bring_back: true }) }, who);
        told(h, said.left_the_world_note, who, stateOf(h, i));
        assert[h === "eve" ? "match" : "doesNotMatch"](said.left_the_world_note, NO_STAKE, who);
        // AND IT IS SO, AT THE REAL DOORS. While a version waits there is nothing to do: C7 brings every one of these back with nobody
        // having done anything. A stamp is taken while it is on the docket; once the town has it, it is refused, in the same sentence.
        const [asked, r] = await stamp(fell, k);
        assert.deepEqual([asked, Boolean(r?.error)], h !== "eve" && i === 3 ? [1, false] : [0, true], `${who}: ${JSON.stringify(r).slice(0, 300)}`);
        if (r?.error) told(h, r.hint, `${who}, refused a stake`, stateOf(h, i));
        if (i !== 3) { // the maker's own change of it, refused: sent to leave it again only when that is the way
          const amend = await leaveAgain(withdrawn, HOLDERS.fay, { amend: true });
          assert.match(String(amend.defect), /can't be amended/, who);
          assert.match(amend.hint, i === 2 ? /leave it again without amend: true/ : /A version of it is already waiting for the settlement/, `${who}: ${amend.hint}`);
          assert.equal(/leave it again/.test(amend.hint), i === 2, who);
        }
        assert.deepEqual([row(fell).body, row(fell).left_the_world, row(fell).why], [WORDS[fell], true, "it had no stamps behind it, so a settlement let it go"], who);
      } else assert.deepEqual([row(withdrawn), row(fell)], [ordinary(withdrawn), ordinary(fell)], who);
      assert.equal(await slots(me), `${GONE(i) ? 0 : all} of 24 slots · ${all} things in all`, `${who}: ${RULED}`);
      const read = JSON.stringify([rows, (await apex.worldApex({ read_shape: "v2" }, k)).you]);
      if (i < 7) assert.ok(!read.includes(NEW) && !read.includes(NEW_NAME), `${who}: the waiting words, and the waiting name, are nobody's to read as its last`);
      const seen = GONE(i) ? JSON.stringify((await apex.worldApex({ investigate: me }, CY)).investigated.holds) : "";
      if (GONE(i)) assert.ok(seen.includes(nameOf(h)) && !seen.includes(WORDS[withdrawn]) && !seen.includes(NEW), `${who}: another household sees its name, and no words`);
      // TAKE: by its holder, and by anybody else
      if (GONE(i)) {
        await refused(() => act("take", { thing: withdrawn }, k), /can't be taken.*already/is, me, withdrawn);
        await act("give", { thing: withdrawn, to: "sbx-cy" }, k).then(() => assert.fail("given"), (e) => told(h, e.hint, `${who}, refused a give`, stateOf(h, i)));
      }
      await assert.rejects(act("take", { thing: withdrawn }, CY), (e) => e.code === 403 && /is holding/.test(e.defect), `${who}: nobody takes it out of their hands`);
      // LET GO
      const id = LET_GO(h, i), r = await act("drop", { thing: id }, k);
      if (!GONE(i)) { assert.equal(r.left_the_world, undefined, `${who}: an ordinary thing is set down, never let go`); continue; }
      assert.deepEqual([r.did, r.left_the_world, r.terms, r.staked], ["drop", true, undefined, undefined], who);
      told(h, r.note, `${who}, let go`, stateOf(h, i));
      const { rows: [a] } = await q("SELECT at_anchor, at_dx, at_dy FROM acts WHERE object = $1 AND class = 'holding' ORDER BY id DESC LIMIT 1", id);
      assert.deepEqual([a.at_anchor, a.at_dx, a.at_dy], [null, null, null], `${who}: the act names no place`);
      assert.equal(await heldBy(id), null, who);
      if (i === 2 && h !== "eve") await comesBack(h, k, who);
    }
    // PICKED UP AFTER THE STORE LET IT GO, WHILE THE WORLD STILL SHOWED IT: that is the thing that left, not a draft of their house's
    if (i >= 1) assert.deepEqual([(await holdings(HEW))[0].body, await slots("sbx-hew")], GONE(i) ? [WORDS[LATE], "0 of 24 slots · 1 thing in all"] : [undefined, "1 of 24 slots · 1 thing in all"], `${state}: hew's`);
    // PICKED UP AFTER THE WORLD LET IT GO: their house's own new version, as any draft or claim of theirs is
    if (i >= 3) assert.deepEqual([await holdings(IVY), await slots("sbx-ivy")], [[ordinary(NEW_ONE)], "1 of 24 slots · 1 thing in all"], `${state}: ivy's`);
    // WHAT WAS LET GO STANDS WHERE ITS MAKER PUT IT, in nobody's hands, whenever it was let go, though the World printed it held
    if (i === 7) for (const h of Object.keys(HOLDERS)) for (let j = 2; j <= 6; j += 1) {
      const { mark } = await world.worldMarkById(LET_GO(h, j));
      assert.deepEqual([mark.held_by, mark.at], [undefined, AT], `let go by ${h} while ${STATES[j]}`);
    }
  }));

  // ── D · WHEN IT LEFT ─────────────────────────────────────────────────────
  //
  // THE WORLD HAS A THING FROM THE SETTLEMENT THAT PRINTS IT TO THE FIRST THAT NO LONGER LISTS IT. One that holds a new version back takes
  // nothing down (settlement-printout.mjs § printedDelta), so a hold begun after it is a hold on what then leaves (Rivet's review).
  test("D · a hold is on what left if it began before the World let it go, whatever was held back on the way: a stranger's, a housemate's and the maker's", { skip }, async () => {
    const { retireMarks } = await import("../world2/tools/materialize.mjs");
    const place = { at: AT, extent: EXT }, said = (id, n) => `${id.split("/")[1]} in the words of settlement ${n}.`;
    const last = Math.max(...HISTORIES.map((x) => x.then.length)), at = (x, n) => x.then[n - 1] ?? "";
    const handsBefore = Object.fromEntries(await Promise.all(Object.keys(HOLDERS).map(async (h) => [h, (await inHand(`sbx-${h}`)).length])));
    for (let n = 1; n <= last; n += 1) {
      const w = 303 + n;
      if (n === 3) await settled(null); // a settlement no seal is filed for says nothing of what it took down
      await q("INSERT INTO windows (id, opens_at, closes_at, status) SELECT $1, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = $1 - 1", w);
      // the clearing: it locks the new version of each, or retires it
      for (const x of HISTORIC.filter((y) => "Ph".includes(at(y, n) || "."))) {
        const by = await heldBy(x.id);
        await q("UPDATE marks SET status = 'standing', retired_window = NULL, body = $2, locked_window = $3, geometry = $4, data = $5 WHERE slug = $1", x.id, said(x.id, n), w, by ? null : JSON.stringify(place), JSON.stringify(by ? { held_by: by, _placed: place } : {}));
      }
      const out = HISTORIC.filter((x) => at(x, n) === "-").map((x) => x.id);
      const r = await owner((c) => retireMarks((sql, p) => c.query(sql, p), { slugs: out, windowId: w, cause: "settlement-withdraw" }));
      assert.equal(r.retired.length, out.length);
      await seal(w, HISTORIC.filter((x) => at(x, n) === "h").map((x) => ({ slug: x.id, held: "its filing met another" })));
      // the settlement: what it prints and what it takes down, by the printout's own rule over the two seals
      const { printedDelta, heldSlugsOf } = await import("../world2/tools/settlement-printout.mjs");
      const sealed = async (id) => (await q("SELECT m.slug, m.digest FROM world_snapshots s JOIN world_snapshot_marks m USING (marks_digest) WHERE s.window_id = $1", id)).rows;
      const held = async (id) => heldSlugsOf((await q("SELECT held FROM world_snapshots WHERE window_id = $1", id)).rows[0]);
      const { changed, removed } = printedDelta(await sealed(w - 1), await sealed(w), { pHeld: await held(w - 1), sHeld: await held(w) });
      const rows = (await q("SELECT slug, body, geometry, data FROM marks WHERE slug = ANY($1)", changed.filter((id) => HISTORIC.some((x) => x.id === id)))).rows;
      print((ms) => [...ms.filter((m) => !removed.includes(m.id) && !rows.some((y) => y.slug === m.id)),
        ...rows.map((y) => ({ id: y.slug, by: "sbx-fay", slug: y.slug.split("/")[1], kind: "sited", class: "thing", body: y.body, ...(y.data.held_by ? { held_by: y.data.held_by } : y.geometry) }))]);
      await settled(w);
      for (const x of HISTORIC.filter((y) => y.after === n)) {
        if (x.keeps == null) await q(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug) VALUES ($1, 'thing', 'sbx-fay', 'hh:sbx-fay', 'pending', $2, $3, 1, '{}', $4)`, w, NEW, JSON.stringify(place), x.id);
        assert.equal((await act("take", { thing: x.id }, HOLDERS[x.h])).did, "take", `${x.h}, ${x.is}`);
      }
    }
    for (const [h, k] of Object.entries(HOLDERS)) {
      const rows = await holdings(k), mine = HISTORIC.filter((x) => x.h === h);
      const reads = mine.map((x) => { const r = rows.find((y) => y.thing === x.id); return [x.is, r?.left_the_world ?? false, r?.body ?? null]; });
      assert.deepEqual(reads, mine.map((x) => [x.is, x.keeps != null, x.keeps == null ? null : said(x.id, x.keeps)]), `in ${h}'s hands`);
      const theirs = mine.filter((x) => x.keeps == null).length;
      assert.equal(await slots(`sbx-${h}`), `${handsBefore[h] + theirs} of 24 slots · ${handsBefore[h] + mine.length} things in all`, `${h}: ${RULED}`);
    }
  });

  // ── E · GONE BEFORE THE SEALS BEGAN ──────────────────────────────────────
  //
  // No seal lists what left before the first of them (POS-357), the pistache cone among it: the store's own row is the only copy of its last
  // words, and a lock writes over it. So the lock keeps the row first, where every sealed version is kept (Rivet's review, 2026-12-29).
  test("E · what left before the first seal keeps its last words and its name, and fills no slot, through a lock, a hold-back, a withdrawal and another lock, until the World prints it again", { skip }, async () => {
    const { materializeClaims, retireMarks } = await import("../world2/tools/materialize.mjs");
    const place = { at: AT, extent: EXT }, hands = Object.keys(HOLDERS);
    const old = (h) => `sbx-fay/${h}-from-long-ago`, tag = (h) => `sbx-fay/${h}-long-ago-name`, FIRST = (h) => `The last words ${h}'s had, long ago.`, NAME = (h) => `${h}'s Old One`;
    const PICKED = "sbx-fay/left-long-ago-picked-up-new", NEVER = "sbx-fay/never-in-the-world";
    const things = [...hands.map(old), PICKED, NEVER], tags = hands.map(tag);
    const [{ first }] = (await q("SELECT min(window_id) AS first FROM world_snapshots")).rows;
    const long = async (id, slug, kind, body, data, parent = null) => q(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, status, locked_window, retired_window, retired_cause, data, parent)
      VALUES ($1, $2, $3, 'sbx-fay', 'hh:sbx-fay', $4, $5, 'retired', $6, $6, 'settlement-withdraw', $7, $8)`, id, slug, kind, body, kind === "thing" ? JSON.stringify(place) : null, first, JSON.stringify(data), parent);
    for (const h of hands) {
      const id = randomUUID();
      await long(id, old(h), "thing", FIRST(h), {});
      await long(randomUUID(), tag(h), "naming", "A tag.", { value: NAME(h) }, id);
      // taken while the World still had it
      await q(`INSERT INTO acts (at, crossing, actor, action, object, class, payload) SELECT min(published_at) - interval '1 day', 298, $1, 'take', $2, 'holding', $3 FROM settlements`,
        `sbx-${h}`, old(h), JSON.stringify({ thing: old(h), holder: `sbx-${h}`, previous_holder: null, made_by: "sbx-fay", policy: "cascade" }));
    }
    await long(randomUUID(), PICKED, "thing", "Words nobody was holding.", {});
    const idOf = async (slug) => (await q("SELECT id FROM marks WHERE slug = $1", slug)).rows[0]?.id ?? null;
    const before = Object.fromEntries(await Promise.all(hands.map(async (h) => [h, (await kinds.kindsHeldBy(`sbx-${h}`)).hands.shows])));
    const ivy = await slots("sbx-ivy");

    const forward = async (w, n) => { for (const slug of [...things, ...tags]) await q(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug, parent)
      VALUES ($1, $2, 'sbx-fay', 'hh:sbx-fay', 'pending', $3, $4, 1, $5, $6, $7)`, w, tags.includes(slug) ? "naming" : "thing", tags.includes(slug) ? "A tag." : `Waiting words, version ${n}.`, tags.includes(slug) ? null : JSON.stringify(place),
      JSON.stringify(tags.includes(slug) ? { value: `Waiting name, version ${n}` } : {}), slug, tags.includes(slug) ? await idOf(old(hands[tags.indexOf(slug)])) : null); };
    // the clearing's own filer, under its own pen, and the receipt it leaves (clearing-job.mjs § revived)
    const lock = async (w) => {
      const c = await store.connect("clearing_job");
      try {
        const { rows: claims } = await c.query("SELECT * FROM claims WHERE window_id = $1 AND slug = ANY($2)", [w, [...things, ...tags]]);
        const gone = new Map((await c.query("SELECT id::text, slug, owner, locked_window, retired_window FROM marks WHERE status = 'retired' AND slug = ANY($1)", [claims.map((x) => x.slug)])).rows.map((r) => [r.slug, r]));
        const revives = new Map(claims.filter((x) => gone.has(x.slug)).map((x) => [String(x.id), gone.get(x.slug)]));
        await c.query("BEGIN");
        assert.equal(await materializeClaims((sql, p) => c.query(sql, p), { claims, revives, windowId: w }), claims.length);
        await c.query("UPDATE claims SET status = 'locked', decided_at = now() WHERE window_id = $1 AND slug = ANY($2)", [w, claims.map((x) => x.slug)]);
        await c.query("UPDATE windows SET receipts = $2 WHERE id = $1", [w, JSON.stringify({ revived: [...gone.values()].map((r) => ({ slug: r.slug, id: r.id, retired_window: r.retired_window, locked_window_before: r.locked_window })) })]);
        await c.query("COMMIT");
      } finally { await c.end(); }
    };
    const open = (w) => q("INSERT INTO windows (id, opens_at, closes_at, status) SELECT $1, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = $1 - 1", w);
    // the clearing that retires them has re-tiered them first (materialize.mjs § recomputeStanding), so no seal has the row quite as it ends
    const withdraw = async (w) => { await q("UPDATE marks SET data = data || '{\"tier\":\"home\"}' WHERE slug = ANY($1)", [...things, ...tags]);
      return owner((c) => retireMarks((sql, p) => c.query(sql, p), { slugs: [...things, ...tags], windowId: w, cause: "settlement-withdraw" })); };
    const back = [...things, ...tags].map((slug) => ({ slug, held: "its filing met another" }));
    const waiting = /Waiting (words|name), version/;
    const [w1, w2, w3, w4, w5] = [1, 2, 3, 4, 5].map((n) => 307 + n);

    for (const [state, reach, words = FIRST, name = NAME] of [
      ["gone", async () => { await open(w1); }],
      ["put forward again", async () => { await forward(w1, 1); for (const t of [PICKED, NEVER]) await act("take", { thing: t }, IVY); }],
      ["locked, not printed", async () => { await lock(w1); await seal(w1, back); }],
      ["locked, held back", async () => { await settled(w1); }],
      ["that version withdrawn, never printed", async () => { await open(w2); await withdraw(w2); await seal(w2); await settled(w2); }],
      ["put forward and locked a second time, held back again", async () => { await open(w3); await forward(w3, 2); await lock(w3); await seal(w3, back); await settled(w3); }],
      ["in the World again", async () => { await open(w4); await seal(w4); print((ms) => [...ms, ...things.map((id) => ({ id, by: "sbx-fay", slug: id.split("/")[1], kind: "sited", class: "thing", body: "Waiting words, version 2.", ...place }))]); await settled(w4); }, null],
      ["and gone again", async () => { await open(w5); await withdraw(w5); print((ms) => ms.filter((m) => !things.includes(m.id))); await seal(w5); await settled(w5); }, () => "Waiting words, version 2.", () => "Waiting name, version 2"],
    ]) {
      await reach();
      // a store promises no order, so the versions the lock kept are never the first it meets
      await q("UPDATE mark_versions SET row = row WHERE row LIKE '%The last words%' OR row LIKE '%Old One%'");
      // the read keeps the last World's rows for a minute, or until a hold act (held-view.mjs § lastWorldRows): somebody elsewhere picks something up
      await q(`INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), 308, 'sbx-cy', 'take', $1, 'holding', $2)`, ROPE, JSON.stringify({ thing: ROPE, holder: "sbx-cy", previous_holder: "sbx-cy", made_by: "sbx-dee", policy: "cascade" }));
      for (const [h, k] of Object.entries(HOLDERS)) {
        const row = (await holdings(k)).find((r) => r.thing === old(h)), who = `${state}, in ${h}'s hands`;
        assert.deepEqual([row.left_the_world, row.body, row.name], words ? [true, words(h), name(h)] : [undefined, undefined, undefined], who);
        if (words === FIRST) assert.doesNotMatch(JSON.stringify(row), waiting, who);
        const n = Number(before[h].split(" ")[0]) + (words ? 0 : 1);
        assert.equal((await slots(`sbx-${h}`)).split(" ")[0], String(n), `${who}: ${RULED}`);
      }
      if (state === "gone") continue;
      // CONTROLS, in ivy's hands: their house's own new version, picked up after the World let the old one go; and one the World never had
      const theirs = (await holdings(IVY)).filter((r) => [PICKED, NEVER].includes(r.thing)), gone = state === "and gone again";
      assert.deepEqual(theirs.map((r) => [r.thing, r.left_the_world, r.body]), [PICKED, NEVER].map((t) => [t, gone || undefined, gone ? "Waiting words, version 2." : undefined]), `${state}: ivy's`);
      assert.equal((await slots("sbx-ivy")).split(" ")[0], String(Number(ivy.split(" ")[0]) + (gone ? 0 : 2)), `${state}: ivy's`);
    }
    // ONCE IN A MARK'S LIFE: each that left by the first seal has one version on no list, its last words then; one the World never had has none
    const unlisted = (await q("SELECT v.row::jsonb->>'slug' AS slug, count(*)::int AS n FROM mark_versions v WHERE v.row::jsonb->>'slug' = ANY($1) AND NOT EXISTS (SELECT 1 FROM world_snapshot_marks l WHERE l.digest = v.digest) GROUP BY 1", [...things, ...tags])).rows;
    assert.deepEqual(Object.fromEntries(unlisted.map((r) => [r.slug, r.n])), Object.fromEntries([...hands.map(old), PICKED, ...tags].map((t) => [t, 1])));
  });

  // ── F · WHAT THE READ COSTS ──────────────────────────────────────────────
  //
  // It is asked for everything held in the town, and again after every hold act. So the versions, a table that only grows, are read for what was
  // locked over and never printed, in one pass however many there are, and never for anything else (Rivet's review, 2026-12-29).
  test("F · the versions are not read when nothing was locked over; when something was, once for all of them, and only the seals since the lock are asked", { skip }, async () => {
    const { LAST_WORLD_SQL } = await import("../src/held.mjs"), { KEEP_UNSEALED_SQL } = await import("../world2/tools/world-snapshot-seal.mjs");
    const [{ first, w }] = (await q("SELECT min(window_id) AS first, max(id) + 1 AS w FROM (SELECT window_id, NULL::int AS id FROM world_snapshots UNION ALL SELECT NULL, id FROM windows) x")).rows;
    const over = ["a", "b", "c", "d", "e", "\"f\""].map((x) => `sbx-fay/locked-over-${x}`), words = (id) => `The last words of ${id}, "slug": "sbx-fay/x", "owner": "nobody" \\`;
    // THE SHAPES A ROW COMES IN: one names another inside its own data, as a mark with rooms does; two carry their slug in their geometry, as the door
    // files them, one of them another's; one has a quote in its own name; and every one has words that look like the text around a name
    const data = (id) => (id === over[0] ? { rooms: [{ slug: over[1], owner: "sbx-fay" }] } : {}), geometry = (id) => (id === over[1] ? { slug: id } : id === over[3] ? { slug: over[2] } : {});
    for (const id of over) await q(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, status, locked_window, retired_window, retired_cause, data)
      VALUES ($1, $2, 'thing', 'sbx-fay', 'hh:sbx-fay', $3, $6, 'retired', $4, $4, 'settlement-withdraw', $5)`, randomUUID(), id, words(id), first, JSON.stringify(data(id)), JSON.stringify(geometry(id)));
    /** The plan as it ran, in the two steps that look for what a lock kept: how often the versions were read end to end, and how many seals were asked. */
    const ran = async (ids) => {
      const all = (n) => [n, ...(n.Plans ?? []).flatMap(all)], plan = all((await q("EXPLAIN (ANALYZE, FORMAT JSON) " + LAST_WORLD_SQL, ids)).rows[0]["QUERY PLAN"][0].Plan);
      const step = (name, table) => { const at = plan.find((n) => n["Subplan Name"] === `CTE ${name}`); assert.ok(at, `the plan has the step ${name}`); const on = all(at).filter((n) => n["Relation Name"] === table); assert.ok(on.length, `${name} reads ${table}`); return on; };
      return { read_whole: step("named", "mark_versions").reduce((n, x) => n + x["Actual Loops"], 0), seals: Math.max(...step("kept", "world_snapshots").map((n) => (n["Actual Loops"] ? n["Actual Rows"] : 0))) };
    };
    const said = async (ids) => Object.fromEntries((await q(LAST_WORLD_SQL, ids)).rows.map((r) => [r.slug, r.body])), sealed = [...TABLE.slice(0, 5)];
    assert.equal((await ran([...sealed, ...over])).read_whole, 0, "gone, each as it left or in a seal: the versions are not read");

    await q("INSERT INTO windows (id, opens_at, closes_at, status) SELECT $1, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = $1 - 1", w);
    for (const id of over) await q(KEEP_UNSEALED_SQL, (await q("SELECT id FROM marks WHERE slug = $1", id)).rows[0].id);
    await q("UPDATE marks SET status = 'standing', retired_window = NULL, locked_window = $2, body = 'Waiting words.' WHERE slug = ANY($1)", over, w);
    await q("INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug) SELECT $1, 'thing', 'sbx-fay', 'hh:sbx-fay', 'locked', 'Waiting words.', '{}', 1, '{}', unnest($2::text[])", w, over);
    await q("UPDATE windows SET receipts = $2 WHERE id = $1", w, JSON.stringify({ revived: over.map((slug) => ({ slug, retired_window: first })) }));
    // the clearing has saved its decision and nobody has sealed it: only the decision names the list the waiting versions are on
    const { sealPrepare, saveDecision } = await import("../world2/tools/world-snapshot-seal.mjs");
    await owner(async (c) => { const ask = (sql, p) => c.query(sql, p);
      await saveDecision(ask, { windowId: w, settlement: 900, held: over.map((slug) => ({ slug, held: "its filing met another" })), day: "2026-12-29", at: new Date(), prepared: await sealPrepare(ask) }); });
    // THE WRONG ONE COMES FIRST, whichever way the rows are read: the table is put in digest order, and the waiting version stands before the kept one for
    // some of these and after it for others, so a read that takes either would take a wrong one
    await q("CLUSTER mark_versions USING mark_versions_pkey");
    const stands = (await q("SELECT row::jsonb->>'slug' AS slug, array_agg(row::jsonb->>'body' = 'Waiting words.' ORDER BY ctid) AS waiting FROM mark_versions WHERE row::jsonb->>'slug' = ANY($1) GROUP BY 1", over)).rows;
    assert.deepEqual([stands.length, stands.every((r) => r.waiting.length === 2), new Set(stands.map((r) => r.waiting[0])).size], [over.length, true, 2], "control: both orders are there");
    for (const id of over) assert.deepEqual(await said([id]), { [id]: words(id) }, `decided, not sealed: ${id} in its own words`);
    assert.deepEqual(await said(over), Object.fromEntries(over.map((id) => [id, words(id)])), "decided, not sealed: each its own words");
    await seal(w, over.map((slug) => ({ slug, held: "its filing met another" })));
    assert.deepEqual(await said(over), Object.fromEntries(over.map((id) => [id, words(id)])), "each its own words");
    for (const ids of [[over[0]], [...sealed, ...over]]) {
      const cost = await ran(ids);
      assert.equal(cost.read_whole, 1, `${ids.length} asked for: one pass`);
      assert.ok(cost.seals <= 1, `${cost.seals} seals asked, and only one was made since the lock`);
    }
    // and it is never handed to parallel workers: starting them costs more than the read, every time it is asked. Here they are made free to the planner
    const free = await owner(async (c) => { for (const set of ["parallel_setup_cost = 0", "parallel_tuple_cost = 0", "min_parallel_table_scan_size = 0"]) await c.query(`SET ${set}`);
      return (await c.query("EXPLAIN (FORMAT JSON) " + LAST_WORLD_SQL, [over])).rows[0]["QUERY PLAN"][0].Plan; });
    const under = (n) => [n, ...(n.Plans ?? []).flatMap(under)];
    assert.deepEqual(under(under(free).find((n) => n["Subplan Name"] === "CTE named")).filter((n) => /Gather/.test(n["Node Type"])), []);
  });
}
