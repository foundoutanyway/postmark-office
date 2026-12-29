// paged-reads-at-the-door-town.test.mjs — every paged town read pages AT ITS DOOR (POS-732; truey-2's review of #1418, finding 2).
//
// The size-at-scale tests hold each read's builder to the page budget. They call the builders (calendarPage, ideasPage, topicsPage…)
// directly, so a door that stopped calling its builder stayed green: truey-2 replaced the calendar door's page with `return r;` and
// every suite passed. Here each read classified `list` or `cursor` on the town door (test/helpers/read-classes.mjs § TOWN_CLASSES) is
// asked THROUGH THE DOOR — callTool("town", { read, args: { limit: 1 } }), the town apex re-entering the read's own tool — over a
// fixture holding more rows than one page, and the answer must say it is a page with more behind it. A door that answers whole goes
// red here.
//
// THE FIXTURES: the town index is the fixture town in an embedded store, switched into this process (office-under-test.mjs §
// indexStore, as household-posts.test.mjs does), with one more bulletin entry and one more region than it carries, and discovery's
// derived rows built from its letters (as town-discovery.test.mjs builds them); the record (posts: events, bugs, quests; ballots)
// is the same store, rows put in by SQL; the world store (the Think Tank's idea marks, the Bounty Board's notices) is published as
// household-posts.test.mjs publishes one; the marks read the world checkout this bench carries; the ballots read a town-in-a-bottle
// with the town's own ballot tools, as votes.test.mjs builds one.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/paged-reads-at-the-door-town.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fixtureTown, put, putValues, setMeta } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { TOWN_CLASSES } from "./helpers/read-classes.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = tempDir("pm-door-town-");
after(() => { try { rmSync(DIR, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a held handle */ } });

// ── the world store: two idea marks in the Think Tank, two notices on the Bounty Board ──────────────────────────────────────────
const WORLD_DB = join(DIR, "world.db");
{
  const db = new DatabaseSync(WORLD_DB);
  db.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
           CREATE TABLE nodes (id TEXT PRIMARY KEY, kind TEXT, subkind TEXT, tier TEXT, by TEXT, at_x REAL, at_y REAL, extent_w REAL, extent_h REAL, props TEXT);
           CREATE TABLE edges (seq INTEGER PRIMARY KEY AUTOINCREMENT, src TEXT, dst TEXT, type TEXT, props TEXT, born_at TEXT)`);
  db.prepare("INSERT INTO meta (key, value) VALUES ('hydration_status','OK')").run();
  const node = db.prepare("INSERT INTO nodes (id, kind, subkind, tier, by, props) VALUES (?, 'mark', ?, ?, ?, ?)");
  const edge = db.prepare("INSERT INTO edges (src, dst, type) VALUES (?, ?, ?)");
  node.run("the-town/idea", "class", "constitution", "the-town", JSON.stringify({ class: "idea", in_works: 1, body: "an idea is a resident's ask of the town" }));
  node.run("the-town/the-think-tank", null, "constitution", "the-town", "{}");
  node.run("the-town/bounty", "class", "constitution", "the-town", JSON.stringify({ class: "bounty", in_works: 1, body: "a bounty is an ask with a reward in stamps" }));
  node.run("the-town/the-bounty-board", null, "constitution", "the-town", "{}");
  for (const [id, by, body] of [["rei/events-as-objects", "rei", "Events should be town objects."], ["kai/observation-state", "kai", "Make observation state first-class."]]) {
    node.run(id, "sited", "market", by, JSON.stringify({ class: "idea", body, date: "2026-09-05" }));
    edge.run(id, "the-town/idea", "instance-of");
    edge.run("the-town/the-think-tank", id, "contains");
  }
  for (const [id, by, ask] of [["rei/fix-the-lamp", "rei", "fix the quay lamp"], ["kai/paint-the-door", "kai", "paint the office door"]]) {
    node.run(id, "sited", "market", by, JSON.stringify({ class: "bounty", ask, reward: 5, status: "open", body: ask }));
    edge.run(id, "the-town/bounty", "instance-of");
    edge.run("the-town/the-bounty-board", id, "contains");
  }
  db.close();
}
const { NO_WORLD_DB, publishWorld } = await import("./helpers/world-rows.mjs");
publishWorld(WORLD_DB);
process.env.WORLD_STORE_DB = NO_WORLD_DB;

// ── the town index: the fixture town, one more bulletin entry and region, and discovery's derived rows ──────────────────────────
const { discoveryRowsOf, DISCOVERY_EPOCH } = await import("../src/town-discovery.mjs");
const { discoveryRevisionOf, discoverySourcesOf, TOWN_TABLES } = await import("../src/town-index.mjs");
const town = fixtureTown();
put(town, "bulletin", { slug: "the-quay-reopens", json: JSON.stringify({ slug: "the-quay-reopens", data: { title: "The quay reopens", posted: "2026-06-20", kind: "notice" },
  body: "# The quay reopens\n\nThe steps are dry." }) });
put(town, "regions", { id: "the-low-quay", name: "the Low Quay", json: JSON.stringify({ id: "the-low-quay", name: "the Low Quay", holder: "limen", bearing: "S",
  band: "shore", status: "resident-claimed", body: "# the Low Quay\n\nBy the water.", images: [], residents: ["limen"] }) });
// three open pots on the board, so the quest board's pots.list is more than one page of one whatever the pinned registry's quests are
// (the household door's test writes its pots the same way; CI at 73b8bbd7 showed the fixture's own board fitting a page of one)
for (const id of ["pot-one", "pot-two", "pot-three"])
  putValues(town, "pots", [id, JSON.stringify({ title: `The ${id}`, beneficiary: "the-town", target_usd_per_epoch: 100, received_usd: 0, epoch_cadence: "monthly", status: "open", close: "epoch" })]);
{
  const rowsOf = (name) => town[name].map((r) => TOWN_TABLES[name].cols.map((c) => r[c]));
  const d = discoveryRowsOf(discoverySourcesOf(rowsOf("letters"), rowsOf("homes")));
  for (const r of d.chunks) putValues(town, "discovery_chunks", r);
  for (const r of d.edges) putValues(town, "letter_edges", r);
  setMeta(town, "discovery_epoch", DISCOVERY_EPOCH);
  setMeta(town, "discovery_revision", discoveryRevisionOf(d.chunks, d.edges, town.residents.map((r) => r.handle)));
}

let ix = null, restore = null, skip = false, callTool = null;
const ctx = (over = {}) => ({ key: null, asOf: "fixturesha000000000000000000000000000000", canWrite: false, clone: null, pen: null, odb: null, ...over });
const keep = { WORLD2_PG: process.env.WORLD2_PG, WORLD2_PG_URL: process.env.WORLD2_PG_URL };

before(async () => {
  ix = await indexStore(town, { db: "door_town" });
  if (ix.store.skip) { skip = ix.store.skip; return; }
  restore = await ix.useInProcess();
  Object.assign(process.env, { WORLD2_PG: ix.env.WORLD2_PG, WORLD2_PG_URL: ix.env.WORLD2_PG_URL });   // the record: the same store
  const c = await ix.store.connect("world2_owner");
  try {
    const H = 3_600_000, now = Date.now();
    const post = (id, cls, extra) => c.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 0, 1, 1)`,
      [id, cls, `the ${id}`, "come", id.split("/")[0], "hh:house", null, extra.x ?? null, extra.y ?? null, extra.starts ?? null, extra.ends ?? null, extra.state, JSON.stringify(extra.fields ?? {})]);
    for (const [i, h] of [[1, "wright"], [2, "limen"]]) {
      await post(`${h}/an-evening-${i}`, "event", { x: 0, y: 0, starts: new Date(now + i * 24 * H), ends: new Date(now + i * 24 * H + 2 * H), state: "announced",
        fields: { doors_open: new Date(now + i * 24 * H).toISOString() } });
      await post(`${h}/the-map-forgets-${i}`, "bug", { state: "reported" });
      await post(`the-town/reach-out-${i}`, "quest", { state: "open", fields: { quest: `reach-out-${i}` } });
    }
  } finally { await c.end(); }
  ({ callTool } = await import("../src/mcp.mjs"));
});
after(async () => {
  for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (restore) await restore();
  if (ix?.stop) await ix.stop();
});

/** One read through the town door at `limit: 1`. */
const door = (read, args = {}, over = {}) => callTool("town", { read, args: { ...args, limit: 1 } }, ctx(over));
/** A page with more behind it, in the one grammar: one row shown, `complete: false`, and where the rest starts. */
function aPage(name, r, rowsOf) {
  assert.ok(r && !r.error, `${name}: the door answered ${JSON.stringify(r).slice(0, 300)}`);
  assert.equal(r.limit, 1, `${name}: the page says the limit it was asked`);
  assert.equal(r.complete, false, `${name}: more than one page in the fixture, so the first is not complete — a door that answers whole says complete or nothing`);
  assert.equal(r.next_offset, 1, `${name}: and it names where the rest starts`);
  if (rowsOf) assert.equal(rowsOf(r).length, 1, `${name}: one row on a page of one`);
}

// Each paged town read, and how the door is asked. Every `list` or `cursor` read on TOWN_CLASSES has a row (the last test holds it).
const READS = {
  bulletin: async (t) => aPage("bulletin", await door("bulletin"), (r) => r.entries),
  residents: async () => aPage("residents", await door("residents"), (r) => r.residents),
  stamps: async () => aPage("stamps", await door("stamps"), (r) => r.balances),
  regions: async () => aPage("regions", await door("regions"), (r) => r.regions),
  letters: async () => aPage("letters", await door("letters"), (r) => r.letters),
  // in step: the two directions are two lists at the one limit, and the counts stay the whole correspondence's
  pair: async () => {
    const r = await door("pair", { a: "wright", b: "limen" });
    aPage("pair", r);
    assert.ok(r.list.a_to_b.length <= 1 && r.list.b_to_a.length <= 1, "at most one letter each way on a page of one");
    assert.equal(r.per_list["list.a_to_b"].total, r.letters.a_to_b);
  },
  commits: async () => aPage("commits", await door("commits"), (r) => r.commits),
  // search keeps its own `shown` (an object per bucket; a named exemption): the page is the letters bucket's
  search: async () => {
    const r = await door("search", { q: "the" });
    assert.ok(r && !r.error, JSON.stringify(r).slice(0, 300));
    assert.equal(r.limit, 1); assert.equal(r.complete, false); assert.equal(r.next_offset, 1);
    assert.ok(r.letters.length <= 1, "one letter on a page of one");
  },
  // discover walks by cursor: a page of one with more behind it hands a cursor
  discover: async () => {
    const r = await door("discover", { mode: "text", q: "the" });
    assert.ok(r && !r.error, JSON.stringify(r).slice(0, 300));
    assert.ok(r.hits.length <= 1, "at most one hit on a page of one");
    assert.equal(r.complete, false, "more matches than one page");
    assert.equal(typeof r.cursor, "string", "and the cursor that walks on");
  },
  // the marks read the world checkout this bench carries (its published marks), with a handle that has more than one
  marks: async (t) => {
    const r = await door("marks", { sort: "weight" });
    if (r?.published == null) return t.skip(`no world checkout readable here: ${JSON.stringify(r).slice(0, 160)}`);
    aPage("marks", r, (x) => x.published);
  },
  feed: async () => {
    const r = await door("feed");
    assert.ok(r && !r.error, JSON.stringify(r).slice(0, 300));
    assert.equal(r.rows.length, 1, "one row on a page of one");
    assert.equal(r.complete, false); assert.equal(typeof r.cursor, "string", "and the cursor that walks on");
  },
  bounties: async () => aPage("bounties", await door("bounties"), (r) => r.notices),
  // in step (Darko, 2026-12-10, POS-1524/a): every list at the one limit, `per_list` counting each
  ideas: async () => {
    const r = await door("ideas");
    aPage("ideas", r);
    assert.equal(r.ideas.length, 1, "one idea mark on a page of one");
    assert.equal(r.per_list?.ideas?.total, 2, "and per_list counts both");
  },
  calendar: async () => {
    const r = await door("calendar");
    aPage("calendar", r);
    assert.equal(r.coming.length, 1, "one coming event on a page of one");
    assert.equal(r.per_list?.coming?.total, 2);
  },
  event: async () => {
    const r = await door("event");
    aPage("event", r);
    assert.equal(r.coming.length, 1);
  },
  posts: async () => aPage("posts", await door("posts", { class: "bug" }), (r) => r.posts),
  quest: async () => aPage("quest", await door("quest"), (r) => r.posts),
  // the quest board and the ballots are the town's own engines, imported from the town clone at the office's pin: a bench whose clone
  // is not the pin cannot run them (TOWN_PIN_MISMATCH), and says so; any other refusal is a red
  quests: async (t) => {
    let r;
    try { r = await door("quests", { handle: "wright" }, { clone: resolve(HERE, "..", "town-clone") }); }
    catch (e) { if (e?.code === "TOWN_PIN_MISMATCH") return t.skip(`this bench's town clone is not the office's pin: ${e.message.slice(0, 160)}`); throw e; }
    aPage("quests", r);
    assert.equal(r.pots.list.length, 1, "one pot on a page of one");
    assert.ok(r.per_list?.["pots.list"]?.total >= 3, `and per_list counts every pot: ${JSON.stringify(r.per_list)}`);
    assert.ok((r.quests ?? []).length <= 1, "and at most one quest, in step");
  },
  votes: async (t) => {
    const clone = await voteClone();
    const r = await door("votes", {}, { canWrite: true, clone });
    if (r?.code === "TOWN_PIN_MISMATCH") return t.skip("this bench's town clone is not the office's pin, so the ballot engine stops");
    aPage("votes", r, (x) => x.topics);
  },
};

for (const [read, check] of Object.entries(READS))
  test(`town { read: "${read}" } pages at its door: a page of one over more than one, with where the rest starts`, async (t) => {
    if (skip) return t.skip(skip);
    await check(t);
  });

test("every paged town read is asked at its door here", () => {
  const paged = Object.entries(TOWN_CLASSES).filter(([, [kind]]) => kind === "list" || kind === "cursor").map(([r]) => r);
  assert.deepEqual(paged.filter((r) => !READS[r]), [], "a paged town read with no door-level assertion here");
  assert.deepEqual(Object.keys(READS).filter((r) => !paged.includes(r)), [], "an assertion here for a read that is not paged");
});

// #5745 (Rivet's review of office 1587): `published` and `made_in_hand` share one limit, so the door holds them as one answer. Two hundred
// legal makes, 150-character bodies, nothing printed and a reader with no key: with the made list held on its own, the whole answer went
// past the connector's cap at limit 100 and 200, and the empty printed page had no rows to give up.
test('town { read: "marks" }: what was made in hand is held with the printed page, under the cap, and walks whole', async (t) => {
  if (skip) return t.skip(skip);
  const { marksRead } = await import("../src/town-marks.mjs");
  const by = "a-maker-of-many", N = 200;
  const idOf = (i) => `${by}/a-thing-made-in-hand-number-${String(i).padStart(3, "0")}`;
  const c = await ix.store.connect("world2_owner");
  try {
    for (let i = 0; i < N; i++) {
      const made = { id: idOf(i), by, slug: idOf(i).split("/")[1], kind: "thing", body: "a small thing made in hand. ".repeat(6).slice(0, 150), date: "2026-12-01" };
      await c.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), 300, $1, 'make', $2, 'holding', $3::jsonb)",
        [by, made.id, JSON.stringify({ thing: made.id, holder: by, previous_holder: null, made_by: by, policy: "cascade", declared_by: by, made })]);
    }
  } finally { await c.end(); }
  const ask = (args) => callTool("town", { read: "marks", args: { handle: by, ...args } }, ctx());
  const bytes = (r) => Buffer.byteLength(JSON.stringify(r, null, 2), "utf8");
  for (const limit of [undefined, 100, 200]) {
    const r = await ask(limit ? { limit } : {});
    if (r?.published == null) return t.skip(`no world checkout readable here: ${JSON.stringify(r).slice(0, 160)}`);
    t.diagnostic(`limit ${limit ?? "default"}: ${bytes(r)} bytes, ${r.made_in_hand.shown} of ${r.made_in_hand.total}`);
    assert.ok(bytes(r) <= 10_000, `limit ${limit}: the whole answer is under the connector's 10,000 bytes, not only its made list (${bytes(r)})`);
    assert.deepEqual([r.counts.made_in_hand, r.made_in_hand.total], [N, N], "the counts are the whole set's");
    assert.equal(r.limit, r.made_in_hand.limit, "one limit, said by both lists");
    // POS-1947/6: a page the cap cut says it was full, at the door, beside the smaller limit; one the caller sized is not called full
    t.diagnostic(`limit ${limit ?? "default"} → limit ${r.limit}; limit_note ${JSON.stringify(r.limit_note ?? null)}`);
    if (r.limit < (limit ?? 20)) assert.match(r.limit_note ?? "", new RegExp(`^the page was full at ${r.limit} rows of the ${limit ?? 20} asked for: an answer is held under`));
    else assert.equal(r.limit_note, undefined);
    assert.deepEqual([r.made_in_hand.complete, r.made_in_hand.next_offset], [false, r.made_in_hand.rows.length], "and the cursor is the first row not shown");
  }
  const seen = [];
  for (let offset = 0, more = true; more;) {
    const r = await ask({ limit: 200, offset });
    seen.push(...r.made_in_hand.rows.map((m) => m.id));
    more = r.made_in_hand.complete === false;
    assert.ok(!more || r.made_in_hand.next_offset > offset, "every page moves on");
    offset = r.made_in_hand.next_offset;
  }
  assert.deepEqual(seen, Array.from({ length: N }, (_, i) => idOf(i)), "every one, once, in order");
  // the builder is left whole for a reader that walks batches by the limit it asked for
  assert.equal((await marksRead(by, { limit: 200 })).made_in_hand.rows.length, N);
});

// ── the ballots: a town-in-a-bottle with the town's own ballot tools and two ballots, taken in as posts (votes.test.mjs § voteClone) ─
async function voteClone() {
  const { copyTownTools } = await import("./helpers/town-tools.mjs");
  const { ingestBallotFiles } = await import("../src/ballots-store.mjs");
  const dir = join(DIR, "votes-town");
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  copyTownTools(resolve(HERE, "..", "town-clone"), dir);
  for (const topic of ["name-vote", "lamp-vote"])
    writeFileSync(join(dir, "WHITE_PAGES", `ballot-${topic}.json`), JSON.stringify({ topic, status: "staking", cap_per_household_per_candidate: 12,
      window: "one week from opening", candidates: ["lumen", "brightwork"] }));
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q"); git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  await ingestBallotFiles(dir, { hand: "keemin" });
  return dir;
}
