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

test("A · a thing its maker withdrew has left the World whoever holds it, a housemate too; a house's own draft has not", () => {
  const houses = { dee: "d", dot: "d", cy: "c" };
  const facts = { standing: new Set(["dee/a-lamp"]), made: new Map(), withdrawn: new Set(["dee/a-cup"]), sameHouse: (a, b) => houses[a] === houses[b] };
  assert.equal(leftTheWorld("dee/a-cup", "dot", facts), true, `withdrawn, in a housemate's hands: ${RULED}`);
  assert.equal(leftTheWorld("dee/a-cup", "cy", facts), true);
  assert.equal(leftTheWorld("dee/a-draft", "dot", facts), false, "never published: the house's own draft");
  assert.equal(leftTheWorld("dee/a-lamp", "dot", { ...facts, withdrawn: new Set(["dee/a-lamp"]) }), false, "withdrawn once and standing again: it is in the World");
});

// ── B · the real doors ─────────────────────────────────────────────────────

const WORLD = worldClone();
const store = await startStore({ db: "the_holder_keeps_it" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const repo = tempDir("holder-keeps-");
const NO_TOWN = tempDir("holder-keeps-no-town-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", ...a]);
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "WORLD2_STANCE_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE", "WORLD_APEX"];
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
const LAMP = "sbx-dee/a-lamp", CONE = "sbx-dee/a-cone", CUP = "sbx-dee/a-cup", ROPE = "sbx-dee/a-rope", SKETCH = "sbx-dee/a-sketch", BOX = "sbx-cy/a-box";
const WORDS = { [LAMP]: "The lamp, trimmed twice.", [CONE]: "A paper cone of pistache.", [CUP]: "A cup with a chip in it.", [ROPE]: "Forty feet of rope.", [BOX]: "A box with a lid." };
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
const HOMES = { "sbx-cy": { x: 1010, y: 10 }, "sbx-dee": { x: 1012, y: 10 }, "sbx-dot": { x: 1011, y: 11 }, "sbx-cam": { x: 1009, y: 11 } };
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
    WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "hold,stance", W2_GUARDS: "1", WORLD_APEX: "1" });
  await owner(async (c) => {
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (299, now() - interval '13 hours', now() - interval '1 hour', 'closed'), (300, now() - interval '1 hour', now() + interval '11 hours', 'open')");
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES
      ('sbx-cy', 0, 'Cy', ARRAY['sbx-cy', 'sbx-cam'], '2026-08-01', 'sbx-cy'), ('sbx-dee', 1, 'Dee and Dot', ARRAY['sbx-dee', 'sbx-dot'], '2026-08-01', 'sbx-dee')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sbx-cy', 'sbx-cy', 901, '2026-08-01'), ('sbx-dee', 'sbx-dee', 902, '2026-08-01'), ('sbx-dot', 'sbx-dee', 902, '2026-08-01'), ('sbx-cam', 'sbx-cy', 901, '2026-08-01')");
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
  walk = await (await import("./helpers/walk-store.mjs")).walkStore({ db: "the_holder_keeps_it_walk", houses: { "sbx-cy": ["sbx-cy", "sbx-cam"], "sbx-dee": ["sbx-dee", "sbx-dot"] }, marks });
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
/** The settlement carries marks out: their files and their lines in the fold go at the next commit, and the store retires them by its own writer. */
async function leave(ids, cause) {
  for (const id of ids) rmSync(join(repo, "WORLD/marks", id), { recursive: true });
  const f = join(repo, "WORLD/world-state.json"), s = JSON.parse(readFileSync(f, "utf8"));
  writeFileSync(f, JSON.stringify({ ...s, tick: s.tick + 1, marks: s.marks.filter((m) => !ids.includes(m.id)) }));
  git("add", "-A", "WORLD"); git("commit", "-qm", `${ids.join(", ")} leave the World`);
  const { retireMarks } = await import("../world2/tools/materialize.mjs");
  const r = await owner((c) => retireMarks((sql, p) => c.query(sql, p), { slugs: ids, windowId: 300, cause }));
  assert.equal(r.retired.length, ids.length, "the store's own retirement ran");
  await owner((c) => c.query("UPDATE windows SET cleared_at = now() WHERE id = 300")); // the moment they left (clearing-job.mjs)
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
  const { goneInHands, GONE_ROWS_SQL } = await import("../src/held-view.mjs"), { WITHDRAWN_SQL } = await import("../src/held.mjs");
  Client.prototype.query = function (q, ...a) { asked.push(typeof q === "string" ? q : q?.text); return real.call(this, q, ...a); };
  const ours = () => asked.filter((q) => q === WITHDRAWN_SQL || q === GONE_ROWS_SQL).length;
  try {
    assert.equal((await goneInHands([CUP, "sbx-dot/a-paper-boat"], "sbx-dot")).size, 0);
    assert.equal(ours(), 0);
    assert.equal((await goneInHands([SKETCH], "sbx-cy")).size, 1);
    assert.equal(ours(), 2, "and the count does see the two questions a gone thing asks");
  } finally { Client.prototype.query = real; }
  await world.withdrawMarkViaOffice(repo, { mark: "sbx-dot/a-paper-boat" }, DOT);
});

test("B1 · the lamp is withdrawn and the cone let go: every read of cy's hands names them, gives their last words and marks them gone; the rope reads as before", { skip }, async () => {
  await world.withdrawMarkViaOffice(repo, { mark: LAMP }, DEE);
  // the clearing before it left had sealed the World it stood in, by the store's own writer
  const { sealSnapshot } = await import("../world2/tools/world-snapshot-seal.mjs");
  await owner((c) => sealSnapshot((sql, p) => c.query(sql, p), { windowId: 299 }));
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

test("B4b · dee puts the cone forward again: pending, held for review, and locked but not printed yet, cy keeps its LAST words, never the waiting ones, and it fills no place", { skip }, async () => {
  const NEW = PRIVATE; // the draft the settlement gave back to dee, with dee's own words on it since; staked, it goes forward
  const claim = (sql, ...p) => owner((c) => c.query(sql, p));
  const cleared = async (sql, ...p) => { const c = await store.connect("clearing_job"); try { return await c.query(sql, p); } finally { await c.end(); } }; // the clearing's own pen
  const { rows: [{ id }] } = await claim("UPDATE claims SET status = 'pending', submitted_at = now(), stake = 1 WHERE slug = $1 AND status = 'draft' RETURNING id::text", CONE);
  const keeps = async (when) => {
    const row = (await hold.callHoldTool("world_holdings", {}, CY)).holding[1];
    assert.deepEqual([row.thing, row.name, row.body, row.left_the_world, row.why], [CONE, "A Cone", WORDS[CONE], true, "it had no stamps behind it, so a settlement let it go"], `${when}: ${RULED}`);
    assert.equal(await slots("sbx-cy"), "1 of 24 slots · 4 things in all", `${when}: ${RULED}`);
    const v2 = await apex.worldApex({ read_shape: "v2" }, CY), look = await world.worldInvestigate({ mark: CONE }, CY);
    assert.deepEqual([v2.you.holding[1].body, look.standing, look.body], [WORDS[CONE], false, WORDS[CONE]], when);
    assert.ok(!JSON.stringify([row, v2, look]).includes(NEW), `${when}: the waiting words are not its last words`);
    await refused(() => act("give", { thing: CONE, to: "sbx-dee" }, CY), /can't be given/, "sbx-cy", CONE);
  };
  await keeps("pending");
  await cleared("UPDATE claims SET status = 'held_review' WHERE id = $1", id);
  await keeps("held for review");
  // the clearing locks it: the retired row stands again under the new words (materialize.mjs § fileOne), and the World has not printed it
  await cleared("UPDATE claims SET status = 'locked', decided_at = now() WHERE id = $1", id);
  await claim("UPDATE marks SET status = 'standing', retired_window = NULL, body = $1, locked_window = 300 WHERE slug = $2", NEW, CONE);
  await keeps("locked, not printed yet");
  // THE WORLD HAS IT AGAIN: the same hold, an ordinary thing in cy's hands, in its place among the 24
  const f = join(repo, "WORLD/world-state.json"), s = JSON.parse(readFileSync(f, "utf8"));
  const print = (marks) => { writeFileSync(f, JSON.stringify({ ...s, tick: s.tick + 1, marks })); git("add", "-A", "WORLD"); git("commit", "-qm", "the World's fold"); };
  print([...s.marks, { id: CONE, by: "sbx-dee", slug: "a-cone", kind: "thing", body: NEW, held_by: "sbx-cy" }]);
  assert.deepEqual((await hold.callHoldTool("world_holdings", {}, CY)).holding[1], { thing: CONE, made_by: "sbx-dee" });
  assert.equal(await slots("sbx-cy"), "2 of 24 slots · 4 things in all");
  // and let go by a settlement once more, for what follows
  print(s.marks);
  await claim("UPDATE marks SET status = 'retired', retired_window = 300, body = $1, locked_window = 299 WHERE slug = $2", WORDS[CONE], CONE);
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
  // and while dee's new version of it waits, dot still has the cup that left (POS-1805, Rivet's review)
  const { rows: [{ id }] } = await owner((c) => c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug)
    VALUES (300, 'thing', 'sbx-dee', 'hh:sbx-dee', 'pending', 'A cup, mended.', '{"at":{"x":1011,"y":11},"extent":{"w":1,"h":1}}', 1, '{}', $1) RETURNING id::text`, [CUP]));
  assert.equal(await slots("sbx-dot"), "0 of 24 slots · 1 thing in all", RULED);
  assert.equal((await hold.callHoldTool("world_holdings", {}, DOT)).holding[0].body, WORDS[CUP]);
  await owner((c) => c.query("UPDATE claims SET status = 'retracted' WHERE id = $1", [id]));
  const r = await act("drop", { thing: CUP }, DOT);
  assert.equal(r.left_the_world, true, "and it is let go free");
  assert.equal(r.terms, undefined);
});

test("B6b · dee drafts the cup again and dot picks THAT up: it is their house's draft, as any draft of theirs is, never the cup that left", { skip }, async () => {
  await owner((c) => c.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug)
    VALUES (300, 'thing', 'sbx-dee', 'hh:sbx-dee', 'draft', 'A new cup.', '{"at":{"x":1011,"y":11},"extent":{"w":1,"h":1}}', 0, '{}', $1)`, [CUP]));
  await act("take", { thing: CUP }, DOT);
  assert.deepEqual((await hold.callHoldTool("world_holdings", {}, DOT)).holding, [{ thing: CUP, made_by: "sbx-dee" }]);
  assert.equal(await slots("sbx-dot"), "1 of 24 slots · 1 thing in all");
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

test("B10 · if the last words can't be read, the thing is still marked, and the read says so rather than calling it wordless", { skip }, async () => {
  const { goneRow } = await import("../src/left-the-world.mjs");
  const nameOf = () => "A Cone";
  assert.deepEqual(goneRow(CONE, undefined, nameOf), { name: "A Cone", body: "", not_in_the_world: true, why: "it is not in the World, and its last words could not be read just now" });
  assert.match(goneRow(CONE, null, nameOf).why, /no published words/);
  // a naming mark's name is its name; two that disagree name nothing (world.mjs § markName, the same rule)
  assert.equal(goneRow(CONE, { body: "b", names: ["The Green One"] }, nameOf).name, "The Green One");
  assert.equal(goneRow(CONE, { body: "b", names: ["The Green One", "The Blue One"] }, nameOf).name, "A Cone");
});
