// paged-reads-at-the-door-household.test.mjs — POS-732, truey-2's review finding 2 (Rivet's FIX, 2026-12-11): each paged household read
// has one assertion at the DOOR, so the test goes red when the door stops paging, not only when its builder does.
//
// Every read here is asked through household-apex.mjs § householdApex, the door the connector and REST both call, over a store holding
// more than one page (or an answer past the connector's cap), and the page the door answers is asserted: `limit: 1` over two or more
// rows answers one, with `next_offset` and `complete: false`. The store is one embedded store for everything the door reads: the town
// index in-process (helpers/office-under-test.mjs § indexStore), and the office's record (the registry, blocks, refusals, the posts,
// the docket) pointed at the same store. The size-at-scale tests (paged-reads-at-scale*.test.mjs) hold each read's budget and walk.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/paged-reads-at-the-door-household.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { emptyTown, putValues } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";

const HOUSE = "door-house";
const MEMBERS = ["r000", "r001"];
const KEY = { household: HOUSE, handles: new Set(MEMBERS) };
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const day = (ms) => iso(ms).slice(0, 10);

/** The town the index holds: the house's two residents and three strangers, and letters to r000 from each stranger. */
function town() {
  const t = emptyTown();
  putValues(t, "meta", ["as_of", "doorfixture00000000000000000000000000000"]);
  putValues(t, "meta", ["town_path", "fixture"]);
  putValues(t, "meta", ["hydrated_counts", JSON.stringify({})]);
  for (const h of [...MEMBERS, "s-one", "s-two", "s-three"])
    putValues(t, "residents", [h, JSON.stringify({ handle: h, is_office: false, address: { data: { since: "2026-01-01", joined: "2026-06-10" } } })]);
  // r000's ledger, as tools/mail-state.mjs writes it: three conversations, each the other side's turn
  putValues(t, "mail_state", ["r000", JSON.stringify({ handle: "r000", language: "sequence, never debt",
    conversations: ["s-one", "s-two", "s-three"].map((h, i) => ({ conversation: `r000~${h}`, next_actor: "you", attention_state: "new_inbound",
      latest_delivered_from: h, latest_delivered_id: `${h}-${day(NOW)}-to-r000-n${i}`, latest_event: { date: day(NOW) } })),
    summary: { they_spoke_last: 3, new_inbound: 3, they_spoke_again: 0, reply_queued: 0, last_word_yours: 0, bounced: 0 } })]);
  // three open pots on the board (town-index-quests.test.mjs writes its pots the same way)
  for (const id of ["pot-one", "pot-two", "pot-three"])
    putValues(t, "pots", [id, JSON.stringify({ title: `The ${id}`, beneficiary: "the-town", target_usd_per_epoch: 100, received_usd: 0, epoch_cadence: "monthly", status: "open", close: "epoch" })]);
  ["s-one", "s-two", "s-three"].forEach((from, i) => {
    const id = `${from}-${day(NOW)}-to-r000-n${i}`;
    putValues(t, "letters", [id, from, "r000", day(NOW), null, "inbox", "r000", `WHITE_PAGES/r000/inbox/${id}.md`,
      JSON.stringify({ id, from, to: "r000", body: `# letter ${i}` }), iso(NOW - (i + 1) * 3_600_000)]);
  });
  // POS-1947 (6): a second invented house, of one keeper, written to by many correspondents with long names, so a large page of its
  // closer/correspondents rows is held under the byte cap (page-rows.mjs § pageWindow) and fits fewer than asked
  putValues(t, "residents", [BIG_KEEPER, JSON.stringify({ handle: BIG_KEEPER, is_office: false, address: { data: { since: "2026-01-01", joined: "2026-06-10" } } })]);
  BIG_WRITERS.forEach((from, i) => {
    putValues(t, "residents", [from, JSON.stringify({ handle: from, is_office: false, address: { data: { since: "2026-01-01", joined: "2026-06-10" } } })]);
    const id = `${from}-${day(NOW)}-to-${BIG_KEEPER}-n${i}`;
    putValues(t, "letters", [id, from, BIG_KEEPER, day(NOW), null, "inbox", BIG_KEEPER, `WHITE_PAGES/${BIG_KEEPER}/inbox/${id}.md`,
      JSON.stringify({ id, from, to: BIG_KEEPER, body: `# letter ${i}` }), iso(NOW - (i + 1) * 60_000)]);
  });
  return t;
}
const BIG_HOUSE = "door-house-of-many-letters";
const BIG_KEEPER = "a-keeper-of-many-letters";
const BIG_WRITERS = Array.from({ length: 120 }, (_, i) => `a-correspondent-with-a-rather-long-town-name-number-${String(i).padStart(3, "0")}`);
const BIG_KEY = { household: BIG_HOUSE, handles: new Set([BIG_KEEPER]) };

let IX = null, restore = null, skip = false, owner = null;
const keep = { on: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
let householdApex;
before(async () => {
  IX = await indexStore(town(), { db: "paged_door_household" });
  if (IX.store.skip) { skip = IX.store.skip; return; }
  restore = await IX.useInProcess();
  process.env.WORLD2_PG = "1";
  process.env.WORLD2_PG_URL = IX.store.url("office_api");
  owner = await IX.store.connect("world2_owner");
  await owner.query("TRUNCATE households, household_pins CASCADE");
  await owner.query("INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ($1, 0, 'Door House', $2::text[], '2026-08-01', 'r000')", [HOUSE, MEMBERS]);
  await owner.query("INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ($1, 1, 'Door House of Many Letters', $2::text[], '2026-08-01', $3)", [BIG_HOUSE, [BIG_KEEPER], BIG_KEEPER]);
  ({ householdApex } = await import("../src/household-apex.mjs"));
});
after(async () => {
  await owner?.end().catch(() => {});
  await restore?.();
  await IX?.stop?.();
  if (keep.on === undefined) delete process.env.WORLD2_PG; else process.env.WORLD2_PG = keep.on;
  if (keep.url === undefined) delete process.env.WORLD2_PG_URL; else process.env.WORLD2_PG_URL = keep.url;
});

const scratch = mkdtempSync(join(tmpdir(), "postmark-door-household-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const ctx = (more = {}) => ({ clone: scratch, asOf: "doorfixture00000000000000000000000000000", odb: null, nowMs: NOW, ...more });
const door = (args, more) => householdApex(args, KEY, ctx(more));

/** A page of one: one row, the walk-on pair, and not complete. `rowsOf` names the page's rows. */
function onePage(name, a, rowsOf, { total = null } = {}) {
  assert.ok(a && !a.error, `${name}: the door refused: ${JSON.stringify(a).slice(0, 300)}`);
  const rows = rowsOf(a);
  assert.equal(rows.length, 1, `${name}: limit 1 answers one row (the door paged): ${JSON.stringify(a).slice(0, 300)}`);
  const pager = a.next_offset !== undefined ? a : (rowsOf.pager?.(a) ?? a);
  assert.equal(pager.complete, false, `${name}: and says it is not complete`);
  assert.equal(pager.next_offset, 1, `${name}: and names where the rest starts`);
  assert.match(pager.more_note, /offset: 1/, `${name}: in its more_note`);
  if (total != null) assert.equal(pager.total, total, `${name}: the total is the whole list`);
}

test('household { read: "mail" } (inbox): the door pages', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const a = await door({ read: "mail", handle: "r000", limit: 1 });
  onePage("mail", a, (x) => x.letters ?? x.inbox ?? x.rows, { total: 3 });
});

test('household { read: "mail", view: "correspondents" }: the door pages', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const a = await door({ read: "mail", view: "correspondents", handle: "r000", limit: 1 });
  onePage("correspondents view", a, (x) => x.correspondents, { total: 3 });
});

test('household { read: "mail", view: "awaiting" }: the door asks the store at the page it was given', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  // the view keeps its prefixed fields (Rivet's Settled): each list says its own page
  const a = await door({ read: "mail", view: "awaiting", handle: "r000", limit: 1 });
  assert.ok(a && !a.error, JSON.stringify(a).slice(0, 300));
  assert.equal(a.conversations.length, 1, `limit 1 answers one conversation (the door paged): ${JSON.stringify(a).slice(0, 400)}`);
  assert.equal(a.conversations_total, 3);
  assert.equal(a.conversations_complete, false);
  assert.equal(a.threads.length, 1, "and one thread");
});

test('household { read: "blocks" }: the door pages', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  await owner.query("DELETE FROM mail_blocks WHERE household = $1", [`hh:${HOUSE}`]);
  for (let i = 0; i < 3; i++)
    await owner.query("INSERT INTO mail_blocks (household, blocked, placed_at, placed_by) VALUES ($1, $2, $3, 'r000')", [`hh:${HOUSE}`, `hh:a-blocked-house-${i}`, new Date(NOW - i * 60_000)]);
  onePage("blocks", await door({ read: "blocks", limit: 1 }), (x) => x.blocks, { total: 3 });
});

test('household { read: "refusals" }: the door pages', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  await owner.query("DELETE FROM refused_acts WHERE household = $1", [`hh:${HOUSE}`]);
  for (let i = 0; i < 3; i++)
    await owner.query(`INSERT INTO refused_acts (household, handle, held, door, act, target, code, defect, hint, at)
      VALUES ($1, 'r000', $2::text[], 'mcp', 'household:letter-note', $3, 422, 'not yours', null, $4)`, [`hh:${HOUSE}`, MEMBERS, JSON.stringify({ letter: `l-${i}` }), new Date(NOW - i * 60_000)]);
  onePage("refusals", await door({ read: "refusals", limit: 1 }), (x) => x.refusals, { total: 3 });
});

test('household { read: "happened" }: the door pages', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  for (let i = 0; i < 3; i++)
    await owner.query("INSERT INTO acts (at, actor, action, class, household, object) VALUES ($1, 'r000', 'say', 'voice', $2, null)", [iso(NOW - (i + 1) * 600_000), `hh:${HOUSE}`]);
  onePage("happened", await door({ read: "happened", args: { limit: 1 } }), (x) => x.rows);
});

test('household { read: "stamps", view: "went" }: the door pages', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const hex = (n) => n.toString(16).padStart(64, "0");
  for (let i = 1; i <= 3; i++)
    await owner.query("INSERT INTO stamp_lines (seq, canonical, sig, seal, written_at) VALUES ($1, $2, 'sig', $3, $4) ON CONFLICT DO NOTHING",
      [9000 + i, `- ${day(NOW)} · r000 → stake:world-mark/s-one/mark-${i} · 1 · via: api`, hex(9000 + i), iso(NOW - i * 600_000)]);
  onePage("went", await door({ read: "stamps", args: { view: "went", limit: 1 } }), (x) => x.rows);
});

for (const read of ["closer", "correspondents"])
  test(`household { read: "${read}" }: the door pages`, { skip }, async (t) => {
    if (skip) return t.skip(skip);
    onePage(read, await door({ read, args: { limit: 1 } }), (x) => x.rows, { total: 3 });
  });

// POS-1947 (6), Jetto's finding on #1729: the house's page helper (household-apex.mjs § page) picked the pager's fields out by name
// and left `limit_note` behind, so a page the byte hold cut said the smaller limit with no word why. At the door, for both selectors:
// asked for 100, held to fewer, the producer's own sentence rides; asked for 2, an uncut page the caller sized, it does not.
// FLIP: the helper without `limit_note` → the held pages red with no note.
for (const read of ["closer", "correspondents"])
  test(`POS-1947 · household { read: "${read}" }: a page held to fewer rows than asked says it was full; a page the caller sized does not`, { skip }, async (t) => {
    if (skip) return t.skip(skip);
    const held = await householdApex({ read, args: { limit: 100 } }, BIG_KEY, ctx());
    assert.ok(held && !held.error, JSON.stringify(held).slice(0, 300));
    t.diagnostic(`${read}: total ${held.total}, limit ${held.limit}, shown ${held.shown}, limit_note ${JSON.stringify(held.limit_note ?? null)}`);
    assert.equal(held.total, BIG_WRITERS.length, "every correspondent is a row");
    assert.ok(held.shown < 100 && held.limit === held.shown, `the byte hold cut the page: limit ${held.limit}, shown ${held.shown}`);
    assert.equal(held.limit_note, `the page was full at ${held.shown} rows of the 100 asked for: an answer is held under 9000 bytes, so limit is how many fit; next_offset goes on from there`);
    assert.equal(held.next_offset, held.shown, "the walk goes on where the page stopped");
    const sized = await householdApex({ read, args: { limit: 2 } }, BIG_KEY, ctx());
    assert.deepEqual([sized.limit, sized.shown, "limit_note" in sized], [2, 2, false], "a page the caller sized is theirs, and is not called full");
  });

test('household { read: "fund" }: the door pages the pots', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  onePage("fund", await door({ read: "fund", args: { limit: 1 } }), (x) => x.pots, { total: 3 });
});

test('household { read: "quests" }: the door pages the quests and pots.list in step', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  // the board's quests come from the pinned town tool (null where this bench's clone is not the pin); the pots are the store's
  const a = await door({ read: "quests", handle: "r000", args: { limit: 1 } });
  assert.ok(a && !a.error, JSON.stringify(a).slice(0, 300));
  assert.equal(a.pots.list.length, 1, `limit 1 answers one pot (the door paged): ${JSON.stringify(a).slice(0, 300)}`);
  assert.deepEqual(a.per_list["pots.list"], { total: 3, shown: 1 });
  assert.equal(a.complete, false);
  assert.equal(a.next_offset, 1);
});

test('household { read: "media" }: the door pages', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const { ensureMediaTable } = await import("../src/media.mjs");
  const odb = new DatabaseSync(":memory:");
  ensureMediaTable(odb);
  const put = odb.prepare("INSERT INTO media (household, sha, ext, bytes, by_handle, created) VALUES (?, ?, ?, ?, ?, ?)");
  for (let i = 0; i < 3; i++) put.run(HOUSE, i.toString(16).padStart(64, "0"), "png", 20000 + i, "r000", NOW - i * 60_000);
  onePage("media", await householdApex({ read: "media", args: { limit: 1 } }, KEY, ctx({ odb })), (x) => x.uploads, { total: 3 });
});

test('household { read: "house" }: the door pages the members', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  onePage("house", await door({ read: "house", household: HOUSE, args: { limit: 1 } }), (x) => x.members, { total: 2 });
});

test('household { read: "stances" }: the connector\'s door pages an answer past its cap', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const { textBytes, PAGE_BYTES } = await import("../src/household-read-page.mjs");
  const body = (i) => `a mark laid over your ground, number ${i}: ${"its body runs on for a paragraph, as a resident's does. ".repeat(6)}`;
  const awaiting = Array.from({ length: 100 }, (_, i) => ({ mark: `s-one/m-${i}`, by: "s-one", on_your_ground: ["r000/garden"], kind: "mark", date: "2026-12-01", body: body(i) }));
  const stances = async () => ({ stances_awaiting: 100, stances_awaiting_ground: "household", awaiting, cursor: null, complete: true, set_downs_awaiting: [], standing: [], ground: ["r000/garden"], law: "A stance is a revisable word on an edge." });
  const a = await householdApex({ read: "stances" }, KEY, ctx({ connector: true, readers: { stances } }));
  assert.ok(a && !a.error, JSON.stringify(a).slice(0, 300));
  assert.ok(textBytes(a) <= PAGE_BYTES, `the page fits the budget: ${textBytes(a)} bytes`);
  assert.ok(a.awaiting.length < 100 && a.complete === false && a.cursor != null, `the door paged it by size, with a cursor: ${a.awaiting.length} shown`);
});

test('household { read: "stakes" }: the door pages both parts', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const ids = [0, 1, 2].map((i) => `r000/stake-mark-${i}`);
  const marks = ids.map((id, i) => ({ id, kind: "sited", by: "r000", household: HOUSE, body: `mark ${i}`, date: `2026-10-0${i + 1}T00:00:00.000Z` }));
  const rows = ids.map((id) => ({ kind: "mark", id, stamps: 1, at_risk: false, by: [{ handle: "r000", stamps: 1 }] }));
  const stakesReaders = {
    world: async () => ({ state: { marks }, ref: "origin/main" }),
    registry: async () => Object.fromEntries(ids.map((id) => [id, { household: HOUSE, path: `WORLD/marks/${id}/mark.md`, class: "commons" }])),
    escrow: async () => ({ townSha: "a".repeat(40), byMark: new Map(ids.map((id) => [id, 1])), reason: null }),
    rule: async () => () => ({ unpublish: false }), pathAt: async () => () => true,
    allocation: async () => ({ total: 3, count: 3, ledger_staked: 3, rows }),
  };
  onePage("stakes", await householdApex({ read: "stakes", args: { limit: 1 } }, KEY, ctx({ stakesReaders })), (x) => x.rows);
});

test('household { read: "marks" }: the door pages each list', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const row = (h, i, tag) => ({ id: `${h}/${tag}-${i}`, kind: "mark", tier: "market", body: `the ${tag} ${i}`, date: `2026-12-0${i + 1}`, at: null, stamps: 0, weight: 0 });
  const readers = {
    marks: {
      liveDocket: async () => ({ readable: true, rows: [] }),
      liveDocketFor: async () => ({ readable: true, rows: [] }),
      liveDraftsFor: async (h) => ({ readable: true, rows: h === "r000" ? [0, 1, 2].map((i) => row(h, i, "draft")) : [] }),
      publishedMarksOf: async () => ({ rows: [], made: [] }),
      MADE_UNREADABLE: "could not look",
    },
    claimEffects: async () => ({ readable: true, events: [] }),
    stakesFor: async () => ({ next_settlement: null, rows: [] }),
  };
  const a = await householdApex({ read: "marks", args: { limit: 1 } }, KEY, ctx({ readers }));
  assert.ok(a && !a.error, JSON.stringify(a).slice(0, 300));
  onePage("marks (drafts)", a.drafts, (x) => x.rows, { total: 3 });
  // POS-688: your own standing marks are placed as every read places them, so a thing in hands says whose
  const lamp = (h) => (h === "r000" ? [{ ...row("r000", 0, "lamp"), held_by: "r001" }] : []);
  readers.marks.publishedMarksOf = async (h) => ({ rows: lamp(h), made: [] });
  const b = await householdApex({ read: "marks", args: { state: "standing" } }, KEY, ctx({ readers }));
  assert.deepEqual(b.standing.rows.map((r) => [r.id, r.at, r.held_by]), [["r000/lamp-0", null, "r001"]]);
  // POS-766: what you made in hand is a list of its own, paged like the rest; a record nobody could read is said, never "none"
  const { by: _by, at: _at, tier: _tier, ...ticket } = row("r000", 0, "ticket");
  readers.marks.publishedMarksOf = async (h) => ({ rows: lamp(h), made: h === "r000" ? [0, 1, 2].map((i) => ({ ...ticket, id: `r000/ticket-${i}`, held_by: "r001" })) : [] });
  const c = await householdApex({ read: "marks", args: { state: "made_in_hand", limit: 1 } }, KEY, ctx({ readers }));
  onePage("marks (made in hand)", c.made_in_hand, (x) => x.rows, { total: 3 });
  assert.deepEqual([c.made_in_hand.rows[0].by, c.made_in_hand.rows[0].held_by, "standing" in c], ["r000", "r001", false]);
  assert.equal((await householdApex({ read: "marks", args: {} }, KEY, ctx({ readers }))).standing.total, 1, "the printed ones keep their own count");
  readers.marks.publishedMarksOf = async (h) => ({ rows: lamp(h), made: null });
  assert.equal((await householdApex({ read: "marks", args: {} }, KEY, ctx({ readers }))).unread.made_in_hand, "could not look");
});

test('household { read: "outcomes" }: the household door pages the window\'s events', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const { currentCrossing } = await import("../src/crossings.mjs");
  const n = currentCrossing(NOW);
  await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $3, 'closed') ON CONFLICT DO NOTHING", [n, iso(NOW - 3_600_000), iso(NOW)]);
  for (let i = 0; i < 3; i++)
    await owner.query(`INSERT INTO claims (window_id, class, claimant, household, submitted_at, status, decided_at, slug, stake)
      VALUES ($1, 'mark', 'r000', $2, $3, 'locked', $4, $5, 1)`, [n, `hh:${HOUSE}`, iso(NOW - 3_000_000 + i * 1000), iso(NOW - 600_000 + i * 1000), `r000/outcome-mark-${i}`]);
  const a = await door({ read: "outcomes", args: { limit: 1 } });
  onePage("outcomes", a, (x) => x.events);
});

test('household { read: "posts" }: the door pages each list', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  for (let i = 0; i < 3; i++)
    await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
      VALUES ($1, 'event', $2, '', 'r000', $3, NULL, 100, 200, $4, $5, 'announced', $6, 0, $7, $7) ON CONFLICT DO NOTHING`,
      [`r000/door-evening-${i}`, `the evening ${i}`, `hh:${HOUSE}`, iso(NOW + (i + 1) * 3_600_000), iso(NOW + (i + 3) * 3_600_000), JSON.stringify({ doors_open: iso(NOW + (i + 1) * 3_600_000) }), 9000 + i]);
  const a = await door({ read: "posts", handle: "r000", args: { limit: 1 } });
  assert.ok(a && !a.error, JSON.stringify(a).slice(0, 300));
  onePage("posts (put_up)", a.put_up, (x) => x.rows, { total: 3 });
});

test('household { read: "earpiece" }: the door pages the wakes', { skip }, async (t) => {
  if (skip) return t.skip(skip);
  const { rsvpAtOffice } = await import("../src/events-store.mjs");
  const id = "s-one/the-door-evening";
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', 'the door evening', '', 's-one', 'solo:s-one', NULL, 100, 200, $2, $3, 'announced', $4, 0, 1, 1) ON CONFLICT DO NOTHING`,
    [id, iso(NOW + 3_600_000), iso(NOW + 3 * 3_600_000), JSON.stringify({ doors_open: iso(NOW + 3_600_000) })]);
  const r = await rsvpAtOffice({ event: id, handle: "r000" }, KEY, { now: NOW });
  assert.ok(!r?.error, JSON.stringify(r).slice(0, 300));
  for (let i = 0; i < 3; i++)
    await owner.query(`INSERT INTO earpiece_wakes (event, handle, household, harness, wake_n, sent_at, status, detail, budget_left, kind, announcement)
      VALUES ($1, 'r000', $2, 'webhook', $3, $4, 'delivered', NULL, 10, 'news', NULL)`, [id, `hh:${HOUSE}`, i + 1, new Date(NOW - (3 - i) * 60_000)]);
  onePage("earpiece", await door({ read: "earpiece", handle: "r000", args: { event: id, limit: 1 } }), (x) => x.wakes, { total: 3 });
});
