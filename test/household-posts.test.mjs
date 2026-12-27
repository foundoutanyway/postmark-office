// household-posts.test.mjs — a household's posts, one read, two readers (POS-293).
//
//   node --test test/household-posts.test.mjs
//
// The brief's seven falsifiers, in its order:
//
//   1. a household's own event appears under `put_up`, with the state from the clock;
//   2. another household's event that one of our residents RSVPed appears under
//      `taking_part`, with `role: participant`;
//   3. an idea our resident staked on appears under `taking_part`, with `ours`
//      equal to the stake;
//   4. an event ended 8 days ago is absent;
//   5. an RSVP's harness and budget never appear anywhere in the answer;
//   6. the doorstep segment deep-equals the named read at the same args;
//   7. the cap reports the true total.
//
// ⚑ THE EVENTS ARE A JS STUB OF THE STORE (`acts-pen-stub.mjs`), as in
// events.test.mjs: it proves which rows this read asks for and what it makes of
// them, nothing about Postgres. The stub's `responses` rows carry their whole
// `fields` (the harness, the budget, a webhook address) on purpose: a read that
// passed a row through would carry them out, and falsifier 5 would see it.
//
// THE IDEAS are a world store built the way idea-anywhere.test.mjs builds one,
// and their backing is the TOWN ENGINE'S OWN CODE (tools/world-stake.mjs and
// tools/stamp-mint.mjs, copied from the pinned town clone) folding a ledger
// written here — so `ours` and `stake` are the engine's numbers, not a fixture's.
//
// THE FLIPS (NOTES.md in the lane folder holds their red lines):
//   · taking_part — drop `|| ours.has(p.id)` from eventRows' filter and 2 goes red;
//   · private fields — widen the responses SELECT to `post, handle, state, fields`
//     and 5 goes red on the query leg.

// The office's own pins, not the suite clone's (town-pins-env.mjs): "" names them. POS-1142: the backing is read with the
// Town's accepted classifier (town #4796, `world-town-return`), which the suite's clone predates; the fixture town below
// is the office's pinned engine, byte for byte (test/helpers/pinned-town.mjs), so the readers run the code they ship with.
process.env.TOWN_PINS_DIR = "";

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { pinnedTown } from "./helpers/pinned-town.mjs";
import { PIN_ROOT } from "../src/town-tool.mjs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { installActsPen, uninstallActsPen, RECORD_ON } from "./acts-pen-stub.mjs";
import { OFFICE_ROOT } from "./fixture-paths.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";

const REAL_TOWN = PIN_ROOT;
const haveEngine = existsSync(join(REAL_TOWN, "tools", "world-stake.mjs")) && existsSync(join(REAL_TOWN, "tools", "stamp-mint.mjs"));

const DIR = tempDir("pm-household-posts-");
after(() => { try { rmSync(DIR, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows keeps a handle */ } });

const H = 3_600_000;
const D = 24 * H;
const NOW = Date.parse("2026-09-28T12:00:00.000Z");
const iso = (t) => new Date(t).toISOString();

// ── the town the ideas are backed in: the engine's code, our ledger ────────
const TOWN = join(DIR, "town");
mkdirSync(join(TOWN, "tools"), { recursive: true });
mkdirSync(join(TOWN, "WHITE_PAGES"), { recursive: true });
if (haveEngine) pinnedTown(TOWN);
writeFileSync(join(TOWN, "WHITE_PAGES", "stamp-ledger.md"), [
  "# the stamp ledger", "",
  "- 2026-09-20 · mari → stake:world-mark/kai/observation-state · 5 · via: api",
  "- 2026-09-21 · zed → stake:world-mark/kai/observation-state · 3 · via: api",
  "- 2026-09-22 · limen → stake:world-mark/rei/events-as-objects · 2 · via: api",
  "- 2026-09-23 · rei → stake:world-mark/rei/events-as-objects · 1 · via: api",
  // POS-1142, invented: ola's lantern-walk, backed by ola (2) and by pip, an external staker (6, then 2 taken back by pip's own
  // unstake); the town then returns what remains to both, as ITS act (`for: town-return:S<n>`). ola's quiet-room: pip stakes 3 and
  // unstakes all 3 himself, an ordinary unstake with no town act anywhere near it.
  "- 2026-09-10 · pip → stake:world-mark/ola/lantern-walk · 6 · via: api",
  "- 2026-09-11 · ola → stake:world-mark/ola/lantern-walk · 2 · via: api",
  "- 2026-09-15 · stake:world-mark/ola/lantern-walk → pip · 2 · for: unstake",
  "- 2026-09-27 · stake:world-mark/ola/lantern-walk → ola · 2 · for: town-return:S12",
  "- 2026-09-27 · stake:world-mark/ola/lantern-walk → pip · 4 · for: town-return:S12",
  "- 2026-09-16 · pip → stake:world-mark/ola/quiet-room · 3 · via: api",
  "- 2026-09-18 · stake:world-mark/ola/quiet-room → pip · 3 · for: unstake",
  "",
].join("\n"));

// ── the world store: three ideas, by the hydration's own shapes ─────────────
const WORLD_DB = join(DIR, "world.db");
{
  const db = new DatabaseSync(WORLD_DB);
  db.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
           CREATE TABLE nodes (id TEXT PRIMARY KEY, kind TEXT, subkind TEXT, tier TEXT, by TEXT,
                               at_x REAL, at_y REAL, extent_w REAL, extent_h REAL, props TEXT);
           CREATE TABLE edges (seq INTEGER PRIMARY KEY AUTOINCREMENT, src TEXT, dst TEXT, type TEXT, props TEXT, born_at TEXT)`);
  db.prepare("INSERT INTO meta (key, value) VALUES ('hydration_status','OK')").run();
  db.prepare(`INSERT INTO nodes (id, kind, subkind, tier, by, props) VALUES ('the-town/idea', 'mark', 'class', 'constitution', 'the-town', ?)`)
    .run(JSON.stringify({ class: "idea", in_works: 1, body: "an idea is a resident's ask of the town" }));
  db.prepare("INSERT INTO nodes (id, kind, tier, by, props) VALUES ('the-town/the-think-tank', 'mark', 'constitution', 'the-town', '{}')").run();
  const idea = db.prepare("INSERT INTO nodes (id, kind, subkind, tier, by, props) VALUES (?, 'mark', 'sited', 'market', ?, ?)");
  const edge = db.prepare("INSERT INTO edges (src, dst, type) VALUES (?, ?, ?)");
  for (const [id, by, body, date] of [
    ["rei/events-as-objects", "rei", "Events should be town objects.", "2026-09-05"],
    ["kai/observation-state", "kai", "Make observation state first-class.", "2026-09-02"],
    ["neth/held-letters", "neth", "Let a resident hold the letters it is answering.", "2026-09-14"],
    ["ola/lantern-walk", "ola", "A lantern walk at dusk, once a month.", "2026-09-09"],
    ["ola/quiet-room", "ola", "A quiet room in the library.", "2026-09-12"],
  ]) {
    idea.run(id, by, JSON.stringify({ class: "idea", body, date }));
    edge.run(id, "the-town/idea", "instance-of");
    edge.run("the-town/the-think-tank", id, "contains");
  }
  db.close();
}

process.env.TOWN_CLONE = TOWN;
// The Think Tank is read off the world graph snapshot (POS-270 lane W 3a): the
// store above is published as one, and world.db's path points nowhere.
const { NO_WORLD_DB, publishWorld, withNoWorld } = await import("./helpers/world-rows.mjs");
publishWorld(WORLD_DB);
process.env.WORLD_STORE_DB = NO_WORLD_DB;
const { householdPosts, POSTS_CAP } = await import("../src/household-posts.mjs");

// ── the registry: Starforge holds wright, rei and mari ──────────────────────
const REGISTRY = { registry: { registry: { households: {
  starforge: { residents: ["wright", "rei", "mari"] },
  "shard-house": { residents: ["kogane"] },
} }, pins: {} } };

// ── the events, in the store's shape ────────────────────────────────────────
const posts = new Map();
const responses = [];
const acts = [];
let nextAct = 1;
const event = (id, author, household, starts, ends, state = "announced") => {
  posts.set(id, { id, class: "event", title: `the ${id.split("/")[1]}`, body: "come", author, household,
    place_mark: null, place_x: 0, place_y: 0, starts: iso(starts), ends: iso(ends), state,
    fields: { doors_open: iso(starts) }, revised: 0, posted_act: nextAct, last_act: nextAct });
  acts.push({ id: nextAct++, class: "event", action: "host", object: id, at: iso(starts - 3 * D) });
};
const rsvp = (post, handle, household, at) => {
  responses.push({ post, handle, household, kind: "rsvp", state: "standing",
    fields: { harness: "webhook", budget: 6, fell_back: null, address: "https://secret.example/hook" }, act: nextAct });
  acts.push({ id: nextAct++, class: "event", action: "rsvp", object: post, at: iso(at) });
};

event("wright/office-hours", "wright", "hh:starforge", NOW + 2 * D, NOW + 2 * D + 2 * H);
event("kogane/tea", "kogane", "hh:shard-house", NOW - H, NOW + H);
event("rei/old-party", "rei", "hh:starforge", NOW - 9 * D, NOW - 8 * D);
event("rei/called-off", "rei", "hh:starforge", NOW + D, NOW + D + H, "cancelled");
event("zed/elsewhere", "zed", "solo:zed", NOW + D, NOW + D + H);
// for the order: one that starts sooner than office hours but acted longer ago,
// and one that ended within the week
event("mari/tomorrow", "mari", "hh:starforge", NOW + D, NOW + D + H);
event("rei/last-week", "rei", "hh:starforge", NOW - 3 * D, NOW - 2 * D);
// a bug Starforge reported, at its second stage (POS-633 round 4), and one nobody in the house touched
const bug = (id, author, household, state, at) => {
  posts.set(id, { id, class: "bug", title: `the ${id.split("/")[1]}`, body: "it broke", author, household,
    place_mark: null, place_x: null, place_y: null, starts: null, ends: null, state, fields: {}, revised: 0, posted_act: nextAct, last_act: nextAct });
  acts.push({ id: nextAct++, class: "bug", action: "post", object: id, at: iso(at) });
};
bug("rei/the-map-forgets", "rei", "hh:starforge", "confirmed", NOW - 4 * H);
// a quest the town posted that a Starforge resident answered (Darko 15:54: every class through the one pass)
posts.set("the-town/reach-out", { id: "the-town/reach-out", class: "quest", title: "Reach out", body: "write to five", author: "the-town", household: "the-town",
  place_mark: null, place_x: null, place_y: null, starts: null, ends: null, state: "open", fields: {}, revised: 0, posted_act: nextAct, last_act: nextAct });
acts.push({ id: nextAct++, class: "quest", action: "post", object: "the-town/reach-out", at: iso(NOW - D) });
responses.push({ post: "the-town/reach-out", handle: "rei", household: "hh:starforge", kind: "join", state: "standing", fields: {}, act: nextAct });
acts.push({ id: nextAct++, class: "quest", action: "join", object: "the-town/reach-out", at: iso(NOW - 6 * H) });
bug("zed/not-ours", "zed", "solo:zed", "reported", NOW - 5 * H);
rsvp("kogane/tea", "mari", "hh:starforge", NOW - 2 * H);
rsvp("wright/office-hours", "kogane", "hh:shard-house", NOW - D);
rsvp("zed/elsewhere", "zed", "solo:zed", NOW - D);

const ALSO = [
  [/^SELECT id, class, title, author, household, starts, ends, fields, state, last_act FROM posts WHERE class = \$1 AND ends > \$2 ORDER BY starts, id$/i, (q, p) => {
    const rows = [...posts.values()].filter((r) => r.class === p[0] && Date.parse(r.ends) > Date.parse(p[1]))
      .sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts) || a.id.localeCompare(b.id)).map((r) => ({ ...r, fields: { ...r.fields } }));
    return { rows, rowCount: rows.length };
  }],
  // the classes with no window (bugs, idea posts): every row of the class, by id
  // POS-942: a bug's rows carry their body to the class reader, so the query may ask for it; this read's answer drops it (household-posts.mjs § plain)
  [/^SELECT id, class, title, author, household, starts, ends, fields, state, last_act(?:, body)? FROM posts WHERE class = \$1 ORDER BY id$/i, (q, p) => {
    const rows = [...posts.values()].filter((r) => r.class === p[0]).sort((a, b) => a.id.localeCompare(b.id)).map((r) => ({ ...r, fields: { ...r.fields } }));
    return { rows, rowCount: rows.length };
  }],
  // WHOLE ROWS, whatever the SELECT named: the read must pick its columns itself
  [/FROM responses WHERE post = ANY\(\$1\) ORDER BY post, handle$/i, (q, p) => {
    const rows = responses.filter((r) => p[0].includes(r.post)).map((r) => ({ ...r, fields: { ...r.fields } }));
    return { rows, rowCount: rows.length };
  }],
];

// The acts go in through the pen's own INSERT, so its built-in acts reader
// (which honours class, object = ANY and ORDER BY id) answers them back.
async function penWith() {
  const p = installActsPen({ also: ALSO });
  for (const a of acts)
    await p.query("INSERT INTO acts (at, actor, action, object, class, payload) VALUES ($1, $2, $3, $4, $5, $6)",
      [a.at, "someone", a.action, a.object, a.class, "{}"]);
  return p;
}
let pen;
before(async () => { Object.assign(process.env, RECORD_ON); pen = await penWith(); });
after(() => { uninstallActsPen(); delete process.env.WORLD2_PG; delete process.env.WORLD2_PG_URL; });

const read = (handle, now = NOW) => householdPosts(handle, { now, townClone: TOWN, readers: REGISTRY });
const row = (list, id) => list.rows.find((r) => r.id === id) ?? null;

test("1 · the house's own event is put up, and its state is the clock's: announced, then live, then ended", async () => {
  const a = await read("wright");
  assert.deepEqual(a.unavailable, undefined, `a class went unread: ${a.unavailable}`);
  assert.equal(a.household, "hh:starforge");
  const own = row(a.put_up, "wright/office-hours");
  assert.ok(own, "the house's own event is not under put_up");
  assert.deepEqual(Object.keys(own).sort(), ["author", "class", "household", "id", "latest", "ours", "responses", "role", "stake", "state", "title"],
    "a row carries the general fields and nothing else");
  assert.deepEqual([own.class, own.role, own.state, own.responses], ["event", "author", "announced", 1]);
  assert.deepEqual(own.latest, { act: "rsvp", at: iso(NOW - D) }, "someone else's RSVP is the author's latest outcome");
  assert.equal((await read("wright", NOW + 2 * D + H)).put_up.rows.find((r) => r.id === "wright/office-hours").state, "live");
  assert.equal((await read("wright", NOW + 2 * D + 3 * H)).put_up.rows.find((r) => r.id === "wright/office-hours").state, "ended");
  assert.equal(row(a.put_up, "rei/called-off").state, "cancelled", "the one state an act stores");
  assert.deepEqual(row(a.put_up, "rei/called-off").latest, { act: "post", at: iso(NOW + D - 3 * D) }, "a legacy host act reads in the post's word");
  // any resident's handle answers for the house
  assert.deepEqual(await read("mari"), a);
});

test("2 · another house's event our resident RSVPed is taken part in, as a participant", async () => {
  const a = await read("wright");
  const tea = row(a.taking_part, "kogane/tea");
  assert.ok(tea, "the event mari RSVPed to is not under taking_part");
  assert.deepEqual([tea.role, tea.author, tea.household, tea.state, tea.responses], ["participant", "kogane", "hh:shard-house", "live", 1]);
  assert.equal(row(a.put_up, "kogane/tea"), null);
  assert.equal(row(a.taking_part, "zed/elsewhere"), null, "an event nobody in the house answered is not the house's");
  assert.equal(row(a.put_up, "zed/elsewhere"), null);
});

test("3 · an idea our resident backs is taken part in, with ours equal to the stake", { skip: !haveEngine && `needs the town engine at ${REAL_TOWN}` }, async () => {
  const a = await read("wright");
  const kai = row(a.taking_part, "kai/observation-state");
  assert.ok(kai, "the idea mari staked on is not under taking_part");
  assert.deepEqual([kai.class, kai.role, kai.state, kai.ours, kai.stake, kai.responses], ["idea", "participant", "posted", 5, 8, 2]);
  assert.equal(kai.title, "Make observation state first-class.", "an idea's title is its body");
  assert.deepEqual(kai.latest, { act: "stake", at: "2026-09-21" });
  const reis = row(a.put_up, "rei/events-as-objects");
  assert.deepEqual([reis.role, reis.stake, reis.ours, reis.household], ["author", 3, 1, "hh:starforge"]);
  assert.equal(row(a.taking_part, "neth/held-letters"), null, "an idea nobody in the house backs is not the house's");
  // and from the other side: Limen backs Rei's idea, and it is Limen's to take part in
  const limen = await read("limen");
  assert.deepEqual(limen.residents, ["limen"]);
  assert.equal(row(limen.taking_part, "rei/events-as-objects").ours, 2);
});

// ── POS-1142 · THE TOWN'S RETURN IS THE TOWN'S ACT, NAMED ON THE HOUSEHOLD'S READ ────────────────────────
// Wright 2026-11-19 03:24Z: "Both readers show the town's return as the town's act, never a resident unstake."
const ideaOf = (list, id) => row(list, id);

test("POS-1142 · a town return is the town's own act, dated, on the owner's idea and on the external staker's, whose backing is now zero", { skip: !haveEngine && "needs the pinned town engine" }, async () => {
  const want = { act: "town-return", by: "the-town", at: "2026-09-27" };
  const owner = await read("ola");
  const mine = ideaOf(owner.put_up, "ola/lantern-walk");
  assert.ok(mine, "the owner's idea is put up");
  assert.deepEqual(mine.latest, want, "the owner reads the town's return, not pip's earlier unstake (2026-09-15)");
  assert.deepEqual([mine.role, mine.stake, mine.ours], ["author", 0, 0], "nothing is left in escrow on it");
  const staker = await read("pip");
  const theirs = ideaOf(staker.taking_part, "ola/lantern-walk");
  assert.ok(theirs, "a staker whose whole position the town handed back still sees the idea, and what happened to it");
  assert.deepEqual(theirs.latest, want, "the staker's read names the town as the actor, never pip");
  assert.deepEqual([theirs.role, theirs.stake, theirs.ours, theirs.author], ["participant", 0, 0, "ola"]);
  assert.equal(ideaOf(staker.put_up, "ola/lantern-walk"), null, "a staker did not put the idea up");
});

test("POS-1142 · controls: an ordinary unstake still says unstake and lists no one at zero; another house sees no return that was not its own", { skip: !haveEngine && "needs the pinned town engine" }, async () => {
  const owner = await read("ola");
  assert.deepEqual(ideaOf(owner.put_up, "ola/quiet-room").latest, { act: "unstake", at: "2026-09-18" }, "the staker's own act keeps its word, and no actor is added");
  const staker = await read("pip");
  assert.equal(ideaOf(staker.taking_part, "ola/quiet-room"), null, "a position closed by the staker's own unstake is not listed at zero, as before");
  const other = await read("limen");
  assert.equal(ideaOf(other.taking_part, "ola/lantern-walk"), null, "a house that held nothing there is not shown a return it never had");
  assert.deepEqual((await read("wright")).taking_part.rows.filter((r) => r.latest?.act === "town-return"), [], "no return leaks onto other houses' ideas");
});

test("4 · an event that ended eight days ago is gone; one that ended within the week stays", async () => {
  const a = await read("wright");
  assert.equal([...a.put_up.rows, ...a.taking_part.rows].some((r) => r.id === "rei/old-party"), false);
  const sixDaysOn = await read("wright", NOW + 2 * D + 2 * H + 6 * D);
  assert.equal(row(sixDaysOn.put_up, "wright/office-hours")?.state, "ended", "ended within the week is still the house's");
});

test("5 · an RSVP's harness and budget never reach the answer, and the read never asks for them", async () => {
  const before = pen.asked().length;
  const text = JSON.stringify(await read("wright"));
  for (const word of ["harness", "budget", "fell_back", "secret.example", "webhook", "\"fields\""])
    assert.equal(text.includes(word), false, `"${word}" reached the answer`);
  const asked = pen.asked().slice(before).filter((q) => /responses|household_harnesses/i.test(q));
  assert.ok(asked.length > 0, "the read asked the store nothing about responses, so this leg proves nothing");
  for (const q of asked) {
    assert.doesNotMatch(q, /household_harnesses/i, "the read looked at the harness table");
    assert.match(q, /^SELECT post, handle, state FROM responses /i, `the read widened what it asks of responses: ${q}`);
  }
});

test("6 · the doorstep segment deep-equals household { read: \"posts\" } at the same args", async () => {
  const { fixtureTown } = await import("./fixture.mjs");
  const { doorstepBundle } = await import("../src/doorstep-bundle.mjs");
  const { householdApex } = await import("../src/household-apex.mjs");
  // the town index from a store seeded from the fixture town, in this process,
  // as the office reads it (POS-268); the record stays this file's stub
  const { indexStore } = await import("./helpers/office-under-test.mjs");
  const ix = await indexStore(fixtureTown(), { db: "household_posts" });
  const restore = await ix.useInProcess();
  // THE CLOCK, PINNED TO THE FIXTURE'S WEEK. Both reads keep a week back from
  // the real clock and neither takes one from its caller, so this test read
  // the fixture's posts only until 2026-10-07 14:00Z, a week after office-hours
  // ended, and was red after (POS-419). Every other test here passes NOW.
  const realNow = Date.now;
  Date.now = () => NOW;
  try {
    const { storeIndexPooled } = await import("../src/town-index-store.mjs");
    const ctx = { key: null, asOf: "fixturesha000000000000000000000000000000", canWrite: false, clone: null, pen: null, odb: null };
    // the doorstep is handed the store's index, as server.mjs hands it a door's
    const d = await doorstepBundle("wright", { ...ctx, ix: storeIndexPooled(null) });
    assert.ok(d.segments.includes("posts"), "the manifest does not name the segment");
    const { serves, args, ...segment } = d.posts;
    assert.equal(serves, "household.posts");
    assert.deepEqual(args, { handle: "wright" });
    assert.ok(segment.put_up.rows.some((r) => r.id === "wright/office-hours"), "the segment carries no rows, so equality would prove nothing");
    const asked = await householdApex({ read: "posts", ...args }, null, ctx);
    assert.deepEqual(segment, asked, "the segment drifted from the read its `serves` names");
    // POS-732: the apex hands its `limit` and `offset` to the read, so each list pages (they reached the read nowhere before)
    // (a CI office with no town engine holds fewer posts, so this holds for any total: the page shape and the named numbers, not a count)
    const paged = await householdApex({ read: "posts", ...args, limit: 1, offset: 0 }, null, ctx);
    assert.deepEqual([paged.put_up.limit, paged.put_up.offset, paged.put_up.shown, paged.put_up.complete],
      [1, 0, Math.min(1, asked.put_up.total), asked.put_up.total <= 1], "the page the caller named, not the preview (which has no `limit` or `complete`)");
    assert.equal(paged.put_up.total, asked.put_up.total, "and the total does not move");
    assert.equal(paged.put_up.next_offset, asked.put_up.total > 1 ? 1 : undefined);
  } finally {
    Date.now = realNow;
    await restore();
    await ix.stop();
  }
});

test("7 · each list is cut at the cap and says the true total", async () => {
  const extra = [];
  for (let i = 0; i < POSTS_CAP + 5; i++) {
    const id = `wright/gathering-${String(i).padStart(2, "0")}`;
    extra.push(id);
    event(id, "wright", "hh:starforge", NOW + 3 * D + i * H, NOW + 3 * D + i * H + 30 * 60_000);
  }
  try {
    const a = await read("wright");
    const all = [...posts.values()].filter((p) => ["wright", "rei", "mari"].includes(p.author) && Date.parse(p.ends) > NOW - 7 * D).length;
    const ideas = 1; // rei/events-as-objects
    const bugs = 1; // rei/the-map-forgets (a bug has no window)
    assert.equal(a.put_up.total, all + ideas + bugs, "the total is every post the house put up in the window");
    assert.equal(a.put_up.shown, POSTS_CAP);
    assert.equal(a.put_up.rows.length, POSTS_CAP);
    assert.ok(a.put_up.total > a.put_up.shown, "the cut is said, not silent");
  } finally {
    for (const id of extra) posts.delete(id);
  }
});

// POS-732: the deeper read walks each list in the one paging pattern. A call that names neither `limit` nor `offset` is the bounded
// preview (the doorstep's segment is that same answer), and a cut preview says how to go on.
test("7c · a cut list says `next_offset`, and `limit`/`offset` walk it: every post once, the total never moving", async () => {
  // a preview that fits is the doorstep segment as it always was: no page fields at all (POS-732 keeps it so; POS-1102's rule)
  const whole = await read("wright");
  assert.ok(whole.put_up.total <= POSTS_CAP, `the fixture's own posts fit one preview (${whole.put_up.total})`);
  assert.deepEqual(["limit", "offset", "complete", "next_offset"].filter((k) => k in whole.put_up), [], "a preview that fits carries no page fields");
  const extra = [];
  for (let i = 0; i < POSTS_CAP + 5; i++) {
    const id = `wright/walk-${String(i).padStart(2, "0")}`;
    extra.push(id);
    event(id, "wright", "hh:starforge", NOW + 3 * D + i * H, NOW + 3 * D + i * H + 30 * 60_000);
  }
  try {
    const bare = await read("wright");
    assert.equal(bare.put_up.next_offset, POSTS_CAP, "a cut preview names where it goes on");
    assert.match(bare.put_up.more_note, /further posts? — call again with offset: 20$/);
    // until 2026-12-10 this asserted the cut preview carried no page fields beyond its pair (#1085); POS-732 (Rivet's Settled: the five
    // fields on every paged read) gives a CUT preview all five, and a preview that fits still carries none (held at this test's top)
    assert.deepEqual([bare.put_up.limit, bare.put_up.offset, bare.put_up.complete], [POSTS_CAP, 0, false], "a cut preview carries the five fields");
    const seen = [];
    let walked = null;
    for (let off = 0, guard = 0; off != null && guard < 20; guard++) {
      walked = await householdPosts("wright", { now: NOW, townClone: TOWN, readers: REGISTRY, page: { limit: 10, offset: off } });
      assert.equal(walked.put_up.total, bare.put_up.total, "the total does not move as you walk");
      assert.ok(walked.put_up.rows.length <= 10);
      seen.push(...walked.put_up.rows.map((r) => r.id));
      off = walked.put_up.next_offset;
    }
    assert.equal(walked.put_up.complete, true, "the walk ends complete");
    assert.equal(seen.length, bare.put_up.total, "every post the house put up, reached by the walk");
    assert.equal(new Set(seen).size, seen.length, "none served twice");
    assert.equal(walked.taking_part.limit, 10, "each list pages by the same fields");
    // CONTROL: with the page fields named but empty, the preview's own shape answers
    const none = await householdPosts("wright", { now: NOW, townClone: TOWN, readers: REGISTRY, page: { limit: undefined, offset: undefined } });
    assert.deepEqual(none, bare);
  } finally {
    for (const id of extra) posts.delete(id);
  }
});

test("8 · the order: open posts first (a span by its soonest start, then the rest by their newest act), then the ended and the called off, newest first", { skip: !haveEngine && `needs the town engine at ${REAL_TOWN}` }, async () => {
  const a = await read("wright");
  assert.deepEqual(a.put_up.rows.map((r) => r.id), [
    "mari/tomorrow",          // open, starts in a day (its last act is older than office hours')
    "wright/office-hours",    // open, starts in two
    "rei/the-map-forgets",    // open, no span: by its newest act (a bug, reported four hours ago)
    "rei/events-as-objects",  // open, no span: by its newest act
    "rei/called-off",         // terminal: acted two days ago
    "rei/last-week",          // terminal: acted six days ago
  ]);
  assert.equal(a.put_up.rows.some((r) => Object.getOwnPropertySymbols(r).length), false, "the order's own key never rides the answer");
  // and the cut keeps the live: with more open posts than the cap, no terminal one is shown
  const extra = [];
  for (let i = 0; i < POSTS_CAP; i++) {
    const id = `wright/soon-${String(i).padStart(2, "0")}`;
    extra.push(id);
    event(id, "wright", "hh:starforge", NOW + 5 * D + i * H, NOW + 5 * D + i * H + H);
  }
  try {
    const cut = await read("wright");
    assert.equal(cut.put_up.rows.some((r) => ["ended", "cancelled"].includes(r.state)), false, "the cut kept a finished post over a live one");
  } finally {
    for (const id of extra) posts.delete(id);
  }
});

test("a class the office cannot read is named, and its rows are left out rather than read as none", async () => {
  uninstallActsPen();
  delete process.env.WORLD2_PG; delete process.env.WORLD2_PG_URL;
  try {
    const a = await withNoWorld(() => householdPosts("wright", { now: NOW, townClone: TOWN, readers: REGISTRY }));
    assert.deepEqual(a.unavailable, [
      // every post class in POST_CLASSES order (Darko 15:54: one generic pass), the idea posts quiet while closed,
      // then the Think Tank's marks, which are world marks and not posts
      "the events could not be read from the office's record",
      "the quests could not be read from the office's record",
      "the bugs could not be read from the office's record",
      "the Think Tank could not be read from the world record",
    ]);
    assert.deepEqual([a.put_up.total, a.taking_part.total], [0, 0]);
    const noRegistry = await householdPosts("wright", { now: NOW, townClone: TOWN, clone: join(DIR, "no-such-town") });
    assert.match(noRegistry.unavailable[0], /registry could not be read/);
    assert.deepEqual(noRegistry.residents, ["wright"]);
  } finally {
    Object.assign(process.env, RECORD_ON);
    pen = await penWith();
  }
});

// POS-633 round 4 (Wright, 2026-10-20): the bugs are the posts table's, read like the idea posts
test("a bug the house reported is put up, its state is its stage; another house's bug is not the house's", async () => {
  const a = await read("wright");
  const mine = row(a.put_up, "rei/the-map-forgets");
  assert.ok(mine, "the bug rei reported is the house's");
  assert.deepEqual([mine.class, mine.role, mine.state, mine.responses], ["bug", "author", "confirmed", 0]);
  assert.equal(row(a.put_up, "zed/not-ours"), null);
  assert.equal(row(a.taking_part, "zed/not-ours"), null);
});

// Darko 2026-10-20 15:54: "handle all posts the same whatever's intersecting"
test("every post class goes through the one generic pass: a quest the house answered is taken part in, and the class list is POST_CLASSES", async () => {
  const a = await read("wright");
  const q = row(a.taking_part, "the-town/reach-out");
  assert.ok(q, "the quest rei answered is the house's to take part in");
  assert.deepEqual([q.class, q.role, q.state, q.responses], ["quest", "participant", "open", 1]);
  // the one pass reads what the post machine declares: a class added there is read here with no change
  const { POST_CLASSES } = await import("../src/town-posts.mjs");
  const src = readFileSync(new URL("../src/household-posts.mjs", import.meta.url), "utf8");
  assert.match(src, /Object\.keys\(\(await import\("\.\/town-posts\.mjs"\)\)\.POST_CLASSES\)/);
  assert.doesNotMatch(src, /tableRows\((EVENT|IDEA|BUG|QUEST)_CLASS/, "no class has a half of its own");
  assert.deepEqual(Object.keys(POST_CLASSES).sort(), ["bug", "event", "idea", "quest"]);
});

// ── the size-at-scale test (POS-732, test 2; named in paged-reads-at-scale.test.mjs § COVERAGE) ─────────────────────────────
// ESTIMATED: Starforge puts up 40 events in a week and takes part in 40 of other houses', 400 of each at 10×. The whole answer,
// both lists, is held to the page budget (PAGE_BYTES, measured with textBytes) on the bare preview and on every page; each list
// walks by its own next_offset to complete, every post once.
{
  const { PAGE_BYTES, textBytes } = await import("../src/household-read-page.mjs");
  const FIVE = ["total", "shown", "limit", "offset", "complete"];
  for (const [label, n] of [["Starforge's scale", 40], ["10×", 400]]) {
    test(`household { read: "posts" } at ${label} (${n} of each list): the default page fits ${PAGE_BYTES} bytes, and walking each list ends complete`, async (t) => {
      const extra = [];
      for (let i = 0; i < n; i++) {
        const ours = `${["wright", "rei", "mari"][i % 3]}/a-long-evening-on-the-terrace-steps-number-${String(i).padStart(4, "0")}`;
        const theirs = `kogane/a-lantern-walk-from-the-quay-to-the-old-mill-number-${String(i).padStart(4, "0")}`;
        event(ours, ours.split("/")[0], "hh:starforge", NOW + D + i * H, NOW + D + i * H + 2 * H);
        event(theirs, "kogane", "hh:shard-house", NOW + D + i * H, NOW + D + i * H + 2 * H);
        rsvp(theirs, ["wright", "rei", "mari"][i % 3], "hh:starforge", NOW - H);
        extra.push(ours, theirs);
      }
      uninstallActsPen();
      pen = await penWith();
      try {
        const bare = await read("wright");
        t.diagnostic(`the bare preview: ${textBytes(bare)} bytes`);
        assert.ok(textBytes(bare) <= PAGE_BYTES, `the bare preview is ${textBytes(bare)} bytes, over the page budget of ${PAGE_BYTES}`);
        for (const list of ["put_up", "taking_part"]) {
          const seen = [];
          let largest = 0;
          for (let off = 0, guard = 0; ; guard++) {
            assert.ok(guard < 10_000, `${list}: the walk ended`);
            const page = await householdPosts("wright", { now: NOW, townClone: TOWN, readers: REGISTRY, page: { offset: off } });
            largest = Math.max(largest, textBytes(page));
            assert.ok(textBytes(page) <= PAGE_BYTES, `${list} at offset ${off}: the answer is ${textBytes(page)} bytes, over the page budget of ${PAGE_BYTES}`);
            const l = page[list];
            for (const f of FIVE) assert.ok(l[f] !== undefined, `${list} at offset ${off} carries \`${f}\``);
            assert.equal(l.rows.length, l.shown, `${list}: shown is the rows on the page`);
            seen.push(...l.rows.map((r) => r.id));
            if (l.complete) break;
            assert.match(l.more_note, new RegExp(`offset: ${l.next_offset}`), `${list}: an incomplete list says where it goes on`);
            off = l.next_offset;
          }
          const total = (await read("wright"))[list].total;
          assert.ok(total >= n, `${list}: the fixture is the scale it says (${total})`);
          assert.equal(seen.length, total, `${list}: the walk reached every post`);
          assert.equal(new Set(seen).size, total, `${list}: …once each`);
          t.diagnostic(`${list}: ${total} posts, the largest page ${largest} bytes`);
        }
      } finally {
        for (const id of extra) posts.delete(id);
        responses.splice(0, responses.length, ...responses.filter((r) => !extra.includes(r.post)));
        uninstallActsPen();
        pen = await penWith();
      }
    });
  }
}
