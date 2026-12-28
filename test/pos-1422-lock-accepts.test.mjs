// pos-1422-lock-accepts.test.mjs — POS-1422: a lock keeps its accepts list.
//
// The Office's writer could not make a lock that keeps what it accepts: `thing` rejects `properties`, and the leave door had no named input for
// `accepts`, though the World declares it sovereign on thing (the-town/thing-accepts: "Which marks a holding thing takes in, by id: the maker
// lists them"). Wright's direction: a named `accepts` list on the act that leaves a mark, carried through the holder helper (kind-holding.mjs §
// holderWordOf) with list validation, the sovereign and holder checks kept, `thing`'s refusal of arbitrary properties not relaxed, and named-making
// carrying it through the same helper. A household makes a lock that keeps its `accepts` through the door.
//
// THE ASSERTION THAT MATTERS is end to end on the normal journal road: `world { do: "leave-mark" }` through the apex on a real store, then the
// persisted record read back with the exact list: the stored `claims` row, and the owner household's live-layer read (the read the door's own
// gates use). The public reads do NOT show a draft's holder words (the portfolio shelf and the focused `args: { mark }` read summarise a draft
// without them, before this change too), so they are asserted here only for what they say: that the lock stands on the owner's drafts shelf.
// `[]` is the law's existing empty allow-list and is kept as `[]`; an absent `accepts` is another policy (whatever its room allows).
// Invented fixture households, nothing of any live resident's and nothing of the Moon's marks.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { execFileSync } from "node:child_process";
import { NO_WORLD, worldClone, townClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";

const WORLD = worldClone();
const store = await startStore({ db: "pos_1422_lock_accepts" });
// the portfolio read derives from the town clone's world-stake tool (the sparse local clone has it; the owner read below needs it)
const TOWN = townClone();
const skip = store.skip ?? (((!WORLD && NO_WORLD) || !TOWN) || false);
const repo = tempDir("pos-1422-");
const NO_TOWN = tempDir("pos-1422-no-town-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE", "WORLD_APEX", "WORLD2_CANDLE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
let pool;

const SHA = "e".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier, parent = null) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property",
  key: `${klass}/${name}`, data: { class: klass, parent, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [
  cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("thing", { extends: "sited" }),
  cls("chest", { extends: "thing" }), cls("bounty", { extends: "mark" }), prop("bounty", "makers", true, "constitution"),
  cls("entity", { extends: "postmark-node" }), cls("resident", { extends: "entity" }),
  prop("postmark-node", "makers", false, "constitution"), prop("thing", "makers", true, "constitution"),
  prop("thing", "holder", false, "sovereign"), prop("thing", "capacity", 30, "sovereign", "holder"),
  prop("thing", "min", 1, "constitution", "capacity"), prop("thing", "max", 120, "constitution", "capacity"),
  prop("thing", "open", true, "sovereign", "holder"), prop("thing", "portable", true, "sovereign"),
  prop("thing", "accepts", null, "sovereign", "holder"),
  // a kind of thing whose own accepts is the TOWN's (constitution tier): no instance writes it
  cls("sealed-vault", { extends: "thing" }), prop("sealed-vault", "holder", true, "constitution"), prop("sealed-vault", "accepts", ["the-town/key"], "constitution", "holder"),
];

let leaveMarkViaOffice, resetLawSnapshot, worldApex, resetWorldGraph;
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")))
    copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  put("tools/where-is.mjs", `
export const NOWHERE = Object.freeze({ x: null, y: null, placed: false, source: null, mark_id: null });
export const QUAY_MARK_ID = "the-town/the-quay";
const HOMES = { "sbx-vermillion": { x: 1010, y: 10 } };
export function homeOf(handle) { const h = HOMES[handle]; return h ? { ...h, mark_id: handle + "/home", placed: true, source: "home", parcel: { id: handle + "/home", at: { x: h.x, y: h.y }, extent: { w: 25, h: 25 } } } : NOWHERE; }
export function whereIs(handle) { const h = homeOf(handle); return h.placed ? { ...h, position: null } : NOWHERE; }
export function publicResidents() { return []; }
export function porchOf() { return null; }
export function householdOf() { return null; }
export function parcelsFor() { return []; }
export function parcelFor() { return null; }
export function sourceLabel() { return "home"; }
`);
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  const home = { id: "sbx-vermillion/home", by: "sbx-vermillion", slug: "home", kind: "parcel", at: { x: 1010, y: 10 }, extent: { w: 25, h: 25 } };
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  put(`WORLD/marks/${home.id}/mark.md`, markRecord(home, "A fixture household's home ground."));
  const classMarks = LAW.filter((r) => r.kind === "class").map((r) => ({ id: `the-town/${r.key}`, kind: "class", by: "the-town", household: "the-town", tier: "constitution", ...r.data }));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, home, ...classMarks] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-C", repo, "add", "-A", "WORLD", "tools"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  Object.assign(process.env, { WORLD_CLONE: repo, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_CANDLE: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "stance,hold,say,walk,frame,mark", W2_GUARDS: "1", TOWN_CLONE: TOWN });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  const snap = await import("../src/law-snapshot.mjs");
  resetLawSnapshot = snap.resetLawSnapshot;
  await snap.reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === snap.LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  ({ leaveMarkViaOffice } = await import("../src/world.mjs"));
  // the class layer the apex's gate reads: the resident class grants leave-mark ambiently, as the town's own does
  const g = await import("../src/world-graph-snapshot.mjs");
  resetWorldGraph = g.resetWorldGraph;
  const n = (id, subkind, props, extra = {}) => ({ id, kind: "mark", subkind, tier: "constitution", by: "the-town", at_x: 0, at_y: 0, extent_w: 100000, extent_h: 100000, props: JSON.stringify(props), ...extra });
  const actions = [{ action: "leave-mark", residue: "the-town/leave-mark" }];
  g.publishWorldGraphForTest({ meta: [{ key: "hydration_status", value: "OK" }, { key: "as_of_world", value: "pos1422" }],
    nodes: [n("the-town/let-there-be-light", "sited", { slug: "let-there-be-light", body: "Let there be light.", path: "WORLD/marks/let-there-be-light/mark.md" }),
      n("the-town/resident", "sited", { slug: "resident", class: "resident", class_version: 1, ambient: true, actions, body: "A household's living voice.",
        path: "WORLD/marks/let-there-be-light/the-town-centre/the-keeping-works/resident/mark.md" })],
    edges: [], events: [], geometryVersions: [], lintFindings: [] }, { label: "pos-1422" });
  process.env.WORLD_APEX = "1";
  ({ worldApex } = await import("../src/world-apex.mjs"));
}
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  resetLawSnapshot?.(); resetWorldGraph?.();
  if (!skip) (await import("../src/world2-pen.mjs")).__setPoolForTest(null);
  if (pool) await pool.end(); await store.stop();
  rmSync(NO_TOWN, { recursive: true, force: true });
});

const KEY = { household: "sbx-vermillion", handles: new Set(["sbx-vermillion"]) };
const owner = async (fn) => { const c = await store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } };
async function seed() {
  await owner(async (c) => {
    await c.query("TRUNCATE acts, claims, marks, windows, settlements, households, household_pins CASCADE");
    await c.query("INSERT INTO windows (id,opens_at,closes_at,status) VALUES (300,now()-interval '1 day',now()+interval '1 day','open')");
  });
}
const KEY_ID = "vermillion/lunar-launch-key";   // the Moon-shaped id the lock accepts (an invented fixture list entry, no live act)
let n = 0;
const lock = (over = {}) => ({ slug: `moon-lock-${++n}`, kind: "thing", at: { x: 1012, y: 12 }, extent: { w: 1, h: 1 }, body: "A lock that keeps only its key.",
  holder: true, capacity: 4, open: false, accepts: [KEY_ID], ...over });
const sentence = async (args) => {
  try { const r = await worldApex({ do: "leave-mark", args }, KEY); return r?.error ? String(r.defect) : "LANDED"; }
  catch (e) { return String(e.defect ?? e.message); }
};
/**
 * THE PERSISTED RECORD, as the owner's household reads it back: the live layer (`claims`, a draft's stored record), the one read the
 * door's own gates are judged on (guardedLiveMarks, scoped to the household and RLS-declared). The portfolio shelf (`world { read: "leave-mark" }`)
 * and the focused read (`args: { mark }`) summarise a draft without its holder words (kind, body, place, extent, claim_status; overlayShape in
 * guard-reads.mjs) and did so before this change; they are asserted here only for what they do say, that the lock stands on the shelf as a draft.
 */
const persisted = async (id) => {
  const { guardedLiveMarks } = await import("../src/world2-guards.mjs");
  return (await guardedLiveMarks(null, { household: "sbx-vermillion", actor: "sbx-vermillion" })).find((m) => m.id === id);
};
const shelfDraft = async (id) => ((await worldApex({ read: "leave-mark" }, KEY)).marks?.drafts ?? []).find((r) => r.id === id);

test("POS-1422 · THE FALSIFIER · a household makes a lock through the door on the normal journal road, and the persisted record read back carries its accepts list exact, the other holder words unchanged", { skip }, async () => {
  await seed();
  const id = "sbx-vermillion/moon-lock";
  const made = await worldApex({ do: "leave-mark", args: lock({ slug: "moon-lock" }) }, KEY);
  assert.equal(made.error, undefined, JSON.stringify(made).slice(0, 600));
  // the PERSISTED claim row itself (not the helper's return, not the schema): the draft the journal road stored
  const rows = await owner(async (c) => (await c.query("SELECT status, data FROM claims WHERE slug = $1", [id])).rows);
  assert.equal(rows.length, 1, "one stored draft");
  assert.deepEqual(rows[0].data.accepts, [KEY_ID], "the exact list is in the stored record");
  // and as the owner's household reads it back
  const rec = await persisted(id);
  assert.ok(rec, "the lock stands in the owner's live layer");
  assert.deepEqual(rec.accepts, [KEY_ID], "the exact list, as persisted and read back");
  assert.equal(rec.holder, "true", "holder unchanged (the train persists the word, POS-1260; on main this was the Boolean true)");
  assert.equal(rec.capacity, 4, "capacity unchanged");
  assert.equal(rec.open, "false", "open unchanged (the word, POS-1260)");
  assert.equal(rec.kind, "thing");
  assert.equal(rec.body, "A lock that keeps only its key.");
  assert.deepEqual(rec.at, { x: 1012, y: 12 });
  // the owner's portfolio shows it on the drafts shelf
  const row = await shelfDraft(id);
  assert.ok(row && row.claim_status === "draft", "the lock is on the owner's drafts shelf");
  // and the holding law reads that record as a lock that keeps what it accepts (no change to what a lock may accept: the law's own reader)
  const { holdingOf } = await import("../src/holding-law.mjs");
  const { classProperty } = await import("../src/world-classes.mjs");
  const law = holdingOf({ mark: rec, className: "thing", classProperty });
  assert.deepEqual([law.holder, law.capacity, law.open, law.accepts], [true, 4, false, [KEY_ID]]);
});

test("POS-1422 · accepts is judged as a list: not a string, not an empty list, no empty or non-string entries, and nothing is made", { skip }, async () => {
  await seed();
  for (const bad of ["vermillion/lunar-launch-key", [""], ["a/b", 7], [["a/b"]], { 0: "a/b" }, null, `["a/b"]`]) {
    const said = await sentence(lock({ accepts: bad }));
    assert.match(said, /accepts is a list of mark ids/, `${JSON.stringify(bad)} -> ${said}`);
  }
  assert.equal((await owner(async (c) => (await c.query("SELECT count(*)::int AS n FROM claims")).rows[0].n)), 0, "nothing was written by a refused list");
});

test("POS-1422 · the holder and sovereign checks are kept: accepts on a non-holder, and on a class whose accepts is the town's, are refused", { skip }, async () => {
  await seed();
  assert.match(await sentence(lock({ holder: false, capacity: undefined, open: undefined })), /accepts belongs to a holder/);
  assert.match(await sentence(lock({ holder: undefined, capacity: undefined, open: undefined })), /accepts belongs to a holder/);
  assert.match(await sentence(lock({ holder: false })), /capacity and open belong to a holder/, "the existing sentence for capacity and open is unchanged");
  assert.match(await sentence(lock({ kind: "sealed-vault", holder: undefined, capacity: undefined, open: undefined })), /accepts is the town's on a sealed-vault/);
  assert.match(await sentence(lock({ kind: "bounty", ask: "a thing", reward: 1 })), /belong to a thing/, "a class that is no thing still refuses a holder's word");
});

test("POS-1422 · `thing`'s refusal of arbitrary properties is not relaxed: accepts through properties is still refused, and the named input still lands", { skip }, async () => {
  await seed();
  const viaProps = await sentence(lock({ accepts: undefined, properties: { accepts: [KEY_ID] } }));
  assert.notEqual(viaProps, "LANDED", "accepts is not a way to smuggle arbitrary properties");
  assert.match(viaProps, /thing|propert/i);
  assert.equal(await sentence(lock({ accepts: [KEY_ID, "vermillion/second-key"] })), "LANDED");
  assert.equal(await sentence(lock({ accepts: undefined })), "LANDED", "absent accepts is the law's own default: a holder that takes whatever its room allows");
});

test("POS-1422 · named-making carries the same field through the same helper: a named thing with holder and accepts is made, and a bad list is refused there too", { skip }, async () => {
  await seed();
  const named = (over = {}) => ({ slug: `named-lock-${++n}`, body: "A named lock.", kind: "thing", holder: true, capacity: 4, accepts: [KEY_ID], to: "sbx-vermillion", ...over });
  const r = await worldApex({ do: "leave-mark", args: named({ slug: "named-lock" }) }, KEY);
  assert.equal(r.error, undefined, JSON.stringify(r).slice(0, 600));
  // the PERSISTED named record: the make act's `made` record, as the hold lane stored it
  const made = await owner(async (c) => (await c.query("SELECT payload FROM acts WHERE action = 'make' AND object = $1", ["sbx-vermillion/named-lock"])).rows);
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].payload.made.accepts, [KEY_ID], "the named record retained its exact list");
  assert.equal(made[0].payload.made.holder, "true", "the train writes the word (POS-1260); on main this was the Boolean true");
  assert.equal(made[0].payload.made.capacity, 4);
  assert.match(String(JSON.stringify(await worldApex({ do: "leave-mark", args: named({ accepts: "x" }) }, KEY))), /accepts is a list of mark ids/);
});

test("POS-1422 · [] is the law's existing empty allow-list: kept through creation and read-back (a lock that takes nothing in), a different policy from an absent accepts", { skip }, async () => {
  await seed();
  const id = "sbx-vermillion/empty-lock";
  const made = await worldApex({ do: "leave-mark", args: lock({ slug: "empty-lock", accepts: [] }) }, KEY);
  assert.equal(made.error, undefined, JSON.stringify(made).slice(0, 600));
  const rows = await owner(async (c) => (await c.query("SELECT data FROM claims WHERE slug = $1", [id])).rows);
  assert.deepEqual(rows[0].data.accepts, [], "[] is stored, not dropped");
  const rec = await persisted(id);
  assert.deepEqual(rec.accepts, [], "and read back as []");
  const { holdingOf } = await import("../src/holding-law.mjs");
  const { classProperty } = await import("../src/world-classes.mjs");
  assert.deepEqual(holdingOf({ mark: rec, className: "thing", classProperty }).accepts, [], "the law reads it as the empty allow-list");
  // the absent policy: no accepts key at all, so the law's accepts is null (whatever its room allows)
  await worldApex({ do: "leave-mark", args: lock({ slug: "open-lock", accepts: undefined }) }, KEY);
  const open = await persisted("sbx-vermillion/open-lock");
  assert.equal("accepts" in open, false, "absent stays absent");
  assert.equal(holdingOf({ mark: open, className: "thing", classProperty }).accepts, null);
  // and named-making keeps [] too
  const n1 = await worldApex({ do: "leave-mark", args: { slug: "named-empty", body: "A named empty lock.", kind: "thing", holder: true, accepts: [], to: "sbx-vermillion" } }, KEY);
  assert.equal(n1.error, undefined, JSON.stringify(n1).slice(0, 400));
  const nm = await owner(async (c) => (await c.query("SELECT payload FROM acts WHERE action = 'make' AND object = $1", ["sbx-vermillion/named-empty"])).rows);
  assert.deepEqual(nm[0].payload.made.accepts, []);
});

test("POS-1422 · A LOCK SET DOWN BEFORE IT IS PUBLISHED KEEPS ITS LIST (postmark#5740): its draft moves to the set-down place, still a draft, and every holder word the door takes is one a set-down carries", { skip }, async () => {
  await seed();
  const id = "sbx-vermillion/carried-lock", SET_DOWN = { x: 1010, y: 10 };
  const made = await worldApex({ do: "leave-mark", args: lock({ slug: "carried-lock" }) }, KEY);
  assert.equal(made.error, undefined, JSON.stringify(made).slice(0, 600));
  const { refileSetDownClaim, AMEND_CARRIES } = await import("../src/world-hold.mjs");
  const out = await refileSetDownClaim({ thing: id, stood: SET_DOWN, key: KEY, actor: "sbx-vermillion", actId: 901 });
  assert.deepEqual([out?.filed, out?.draft, out?.put_forward], [true, true, false], JSON.stringify(out));
  const rec = await persisted(id);
  assert.deepEqual([rec.at, rec.accepts, rec.claim_status], [SET_DOWN, [KEY_ID], "draft"], "the one draft, at the set-down place, with its list");
  assert.deepEqual([rec.holder, rec.capacity, rec.open], ["true", 4, "false"], "and its other holder words");
  // a holder word the door takes and a set-down does not carry is refused at every set-down, as accepts was
  const { HOLDER_FIELDS } = await import("../src/kind-holding.mjs");
  assert.deepEqual(HOLDER_FIELDS.filter((f) => !AMEND_CARRIES.includes(f)), []);
});

test("POS-1422 · the legacy chest path refuses a sent accepts rather than silently dropping it, and a chest without it is made as before", { skip }, async () => {
  await seed();
  const chest = (over = {}) => ({ slug: `a-chest-${++n}`, kind: "sited", class: "chest", at: { x: 1012, y: 12 }, extent: { w: 1, h: 1 }, body: "A bowl of sweets by the door.", ...over });
  // the older chest door ships closed (WORLD_CHESTS_CANDY, src/chests-candy.mjs); open it for this test only
  const was = process.env.WORLD_CHESTS_CANDY;
  process.env.WORLD_CHESTS_CANDY = "1";
  try {
    const said = await sentence(chest({ accepts: [KEY_ID] }));
    assert.match(said, /accepts belongs to a thing/, said);
    assert.equal((await owner(async (c) => (await c.query("SELECT count(*)::int AS n FROM claims")).rows[0].n)), 0, "nothing was made");
    assert.doesNotMatch(await sentence(chest()), /accepts|closed/, "a chest that sends no accepts is judged exactly as before");
  } finally { if (was == null) delete process.env.WORLD_CHESTS_CANDY; else process.env.WORLD_CHESTS_CANDY = was; }
});

// POS-1798 (Darko, 2026-12-23): a change keeps the kind, place, size and outline it leaves out, whichever door it comes by. The rule's
// cases are test/amendment-loss.test.mjs's; here the four roads in are walked over one real store, each on the row the last one left.
test("POS-1798 · EVERY DOOR KEEPS WHAT IS LEFT OUT: the apex, the flat tool, POST /world/marks and the leave door itself, over one real store", { skip }, async () => {
  await seed();
  const { callWorldTool, WORLD_TOOLS } = await import("../src/world.mjs");
  const { judgeRoute } = await import("../src/one-contract.mjs");
  const { validateArgs } = await import("../src/validate-args.mjs");
  const flat = WORLD_TOOLS.find((t) => t.name === "world_leave_mark");
  const row = async () => owner(async (c) => {
    const { rows } = await c.query("SELECT class, body, geometry, data FROM claims WHERE slug = 'sbx-vermillion/kite' AND status IN ('draft', 'pending') ORDER BY submitted_at DESC");
    return { rows: rows.length, kind: rows[0].class, body: rows[0].body, at: rows[0].geometry.at, extent: rows[0].geometry.extent, points: rows[0].geometry.points };
  });
  const ring = [[1010, 10], [1014, 10], [1012, 14]];
  const apex = async (args) => { const r = await worldApex({ do: "leave-mark", args }, KEY); return r.result ?? r; };
  const made = await apex({ slug: "kite", kind: "thing", points: ring, body: "a kite" });
  assert.equal(made.id, "sbx-vermillion/kite", JSON.stringify(made).slice(0, 300));
  const stands = { kind: "thing", at: { x: 1012, y: 12 }, extent: { w: 4, h: 4 }, points: ring };
  const roads = {
    apex,
    flat: (args) => { assert.equal(validateArgs(flat, args), null, "the flat's own check"); return callWorldTool("world_leave_mark", args, KEY); },
    rest: (args) => { const j = judgeRoute("POST /world/marks", args, { schemas: { world_leave_mark: flat.inputSchema.properties } }); assert.ok(j.fields, JSON.stringify(j)); return leaveMarkViaOffice(repo, j.fields, KEY); },
    door: (args) => leaveMarkViaOffice(repo, args, KEY),
  };
  for (const [road, send] of Object.entries(roads)) {
    const out = await send({ slug: "kite", amend: true, body: `a kite, by the ${road}` });
    assert.equal(out.amended, true, `${road}: ${JSON.stringify(out).slice(0, 300)}`);
    assert.deepEqual(out.fields_kept, ["at", "extent", "kind", "points"], road);
    assert.deepEqual(await row(), { rows: 1, body: `a kite, by the ${road}`, ...stands }, road);
  }
  const moved = await roads.apex({ slug: "kite", amend: true, body: "a kite, further on", at: { x: 1015, y: 13 } });
  assert.deepEqual([moved.fields_moved, moved.fields_kept], [["points"], ["extent", "kind"]]);
  assert.deepEqual((await row()).points, ring.map(([x, y]) => [x + 3, y + 1]));
  const off = await roads.flat({ slug: "kite", amend: true, body: "a kite, plain", clear: ["points"], extent: { w: 2, h: 2 } });
  assert.deepEqual(off.fields_dropped, ["points"]);
  assert.deepEqual(await row(), { rows: 1, kind: "thing", body: "a kite, plain", at: { x: 1015, y: 13 }, extent: { w: 2, h: 2 }, points: undefined });
});

test("POS-1798 · THE PARENT A HANGING MARK KEEPS, read by the store's own query: the row's edge, one that has since left included, then the door's word", { skip }, async () => {
  await seed();
  const { amendmentBeforeRecord } = await import("../src/world2-guards.mjs");
  const id = (n) => `c0000000-0000-4000-8000-00000000000${n}`;
  await owner(async (c) => {
    for (const [n, slug, kind, data, parent, status] of [
      [1, "sbx-vermillion/shelf", "sited", {}, null, "standing"], [2, "sbx-vermillion/old-shelf", "sited", {}, null, "retired"],
      [3, "sbx-vermillion/on-the-row", "naming", { value: "Shelf" }, 1, "standing"], [4, "sbx-vermillion/on-a-gone-one", "naming", { value: "Old" }, 2, "standing"],
      [5, "sbx-vermillion/by-word", "predicated", { slot: "s", value: "v", parent_id: "sbx-vermillion/shelf" }, null, "standing"], [6, "sbx-vermillion/filed", "sited", { _parentMarkId: "sbx-vermillion/shelf" }, null, "standing"]]) {
      const g = kind === "sited" ? JSON.stringify({ at: { x: n * 10, y: 0 }, extent: { w: 1, h: 1 } }) : null, box = g ? `((${n * 10 - 0.5},-0.5),(${n * 10 + 0.5},0.5))` : null;
      await c.query("INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug) VALUES ($1, 300, $2, 'sbx-vermillion', 'sbx-vermillion', 'locked', now(), 'b', $3, $4::box, 0, $5, $6)", [id(n), kind, g, box, JSON.stringify(data), slug]);
      await c.query("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data, parent) VALUES ($1, $2, $3, 'sbx-vermillion', 'sbx-vermillion', 'b', $4, $5::box, $6, 300, $7, $8)", [id(n), slug, kind, g, box, status, JSON.stringify(data), parent == null ? null : id(parent)]);
    }
  });
  const parentOf = async (slug) => (await amendmentBeforeRecord(`sbx-vermillion/${slug}`, { household: "sbx-vermillion", actor: "sbx-vermillion" })).settled.parent_id;
  assert.equal(await parentOf("on-the-row"), "sbx-vermillion/shelf");
  assert.equal(await parentOf("on-a-gone-one"), "sbx-vermillion/old-shelf", "named although it has left, so the refusal can say which it was");
  assert.equal(await parentOf("by-word"), "sbx-vermillion/shelf");
  assert.equal(await parentOf("filed"), undefined, "a placed mark's filing is no parent of its own");
});
