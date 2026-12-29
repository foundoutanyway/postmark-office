// paged-reads-at-scale.test.mjs — every paged read fits its page at Starforge's scale and at ten times it (POS-732, test 2).
//
// LAW (Darko, 2026-10-20 15:54, POS-732's RULED description): "Every read answers in pages, with the five fields total, shown,
// limit, offset and complete …, a default page that fits a stated budget", enforced by "(2) A size-at-scale test per read (the
// POS-720 pattern): a fixture at Starforge scale and at 10× answers within its page budget."
//
// THE BUDGET is the pager's own: PAGE_BYTES (9,000 bytes of the connector's 10,000-byte text cap), measured with its own
// textBytes (household-read-page.mjs), the instrument pageRows holds a page under. Rivet's Settled on POS-732, 2026-12-10.
//
// THE SCALE. Starforge's own counts are not all readable from a lane's seat (they live in the office's store), so each read's
// numbers below are labelled: MEASURED where a command read them, ESTIMATED otherwise, and the 10× fixture is ten times the
// Starforge one. What a read must survive is the 10× page, so the estimate's error is inside the margin the test holds.
// Measured: 399 residents in the pinned town clone (WHITE_PAGES at e9cb5e87e, 2026-11-15); 18 quests in its registry.
//
// EACH TEST PERFORMS THE READ at the narrowest layer that composes its answer from the read's real rows (the builder the door
// calls, fed rows in the shape its store hands back), says which layer that is, and WALKS every page: each page within budget
// and carrying the five fields, `total` the same on every page, every row seen once, and the walk ends `complete: true`.
// Reads whose rows only a store can hand back are in paged-reads-at-scale-store.test.mjs; reads with an older size test are
// named in COVERAGE below, and the coverage test fails any paged read that names no size test at all.
//
//   node --test test/paged-reads-at-scale.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { PAGE_BYTES, textBytes } from "../src/household-read-page.mjs";
import { DOORS } from "./helpers/read-classes.mjs";

import { walk, atScale, body, handle } from "./helpers/scale-walk.mjs";

// ── household { read: "fund" } · household-stamps.mjs § fundReadOf over queries.mjs § potBoardOf ─────────────────────────────
// ESTIMATED: 6 pots at Starforge's scale (the board's own comment says "about two" today, queries.mjs § potBoardOf), each with
// 40 stakers; at 10× 60 pots. Each pot's stakers are its own and stay whole (Rivet's Settled), so their count is held at the
// Starforge figure on both fixtures: what scales is the number of pots the read lists. A pot's stakers at 10× are a separate
// measurement, below.
import { fundReadOf } from "../src/household-stamps.mjs";
import { potBoardOf, withGivers } from "../src/queries.mjs";

const potFile = (i) => ({ pot: `the-pot-of-the-${String(i).padStart(3, "0")}th-need`, status: i % 3 ? "open" : "closed", title: `Keep the ${i}th light on`,
  target_usd_per_epoch: 150, epoch_cadence: "monthly", received_usd: 12, beneficiary: "keeminlee", close: "epoch", first_close: "2026-12-31" });
const stakers = (n) => Array.from({ length: n }, (_, i) => ({ handle: handle(i), staked: n - i }));
// the board's rows (town-index-store.mjs § potBoardRows's shape), as household-stamps.test.mjs § potDb builds them
const potRows = (pots, perPot = 40) => ({
  pots: Array.from({ length: pots }, (_, i) => { const s = stakers(perPot); return { id: potFile(i).pot, json: JSON.stringify(potFile(i)), roll: [], receipts: [], staked: s.reduce((a, x) => a + x.staked, 0), stakers: s }; }),
  invalid: [],
});
const boardOf = async (pots, perPot) => (await withGivers(potBoardOf(potRows(pots, perPot))))?.list ?? [];

atScale('household { read: "fund" }', 6, async (n) => { const list = await boardOf(n); return async (asked) => fundReadOf(list, { page: asked }); },
  (p) => p.pots, (r) => r.pot);

// ── household and town { read: "quests" } · page-rows.mjs § pageInStep over the board, the quests and pots.list in step ──────
// MEASURED: the town's own board rows for its 17 offered quests (tools/quest-progress.mjs § boardForHandle over the pinned registry,
// e9cb5e87e) are 10,557 bytes before a single pot, so the quests and the pots page in step (Darko, 2026-12-10, POS-1524/a). ESTIMATED:
// 3 pots at Starforge's scale; 170 quests and 30 pots at 10×. A quest row in boardForHandle's shape (the twin golden's), its source
// sentence lengthened to the measured average (~620 bytes a row). Both doors answer it through the same page (household-stamps.mjs §
// questsPage, called by mcp.mjs § read_quests and household-apex.mjs § quests), so one walk holds both.
import { questsPage } from "../src/household-stamps.mjs";
const questRow = (i) => ({ id: `the-quest-number-${String(i).padStart(4, "0")}`, title: `The ${i}th quest of the town`, cadence: i % 3 ? "daily" : "milestone",
  validation: "automatic", target: 5, reward: "1 stamp per unit, the household cap shared", source: body(i, 260), door: { apex: "town", act: "post", tool: "town_post" },
  progress: i % 5, complete: false, counted: [], household: { size: 10, total: i % 5, cap_shared: true }, measured: true });
const questBoard = async (quests, pots) => ({ handle: handle(0), today: { day: "2026-12-10", clock: "Europe/London", clock_source: "the registry", note: "the town's day" },
  quests: Array.from({ length: quests }, (_, i) => questRow(i)), pots: await withGivers(potBoardOf(potRows(pots, 3))) });
for (const [label, q, p] of [["Starforge's scale", 17, 3], ["10×", 170, 30]]) {
  test(`town and household { read: "quests" } at ${label} (${q} quests, ${p} pots): the default page fits ${PAGE_BYTES} bytes, and walking it in step ends complete`, async (t) => {
    const board = await questBoard(q, p);
    const read = async (asked) => questsPage(board, asked);
    const first = await read({});
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total} (${JSON.stringify(first.per_list)})`);
    assert.equal(first.total, q + p);
    const { sizes } = await walk('quests', read, (pg) => [...pg.quests, ...pg.pots.list], (r) => r.id);
    t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
  });
}

// ── town { read: "calendar" } and { read: "event" } · events.mjs § calendarFrom, then § calendarPage (mcp.mjs § read_calendar) ───
// ESTIMATED: 40 events in the calendar's window at Starforge's scale (2 on now, 30 coming, 8 ended this week), each with six RSVPs
// and an announcement; 400 at 10×. Rows in the store's POST_COLUMNS shape, as household-posts.test.mjs § event writes them.
import { calendarFrom, calendarPage } from "../src/events.mjs";
const NOW_MS = Date.parse("2026-12-10T12:00:00Z");
const HOUR = 3_600_000;
const calendarOf = (n) => {
  const rows = Array.from({ length: n }, (_, i) => {
    const phase = i % 20;   // of every 20: one underway, fifteen coming, four ended
    const starts = phase === 0 ? NOW_MS - HOUR : phase <= 15 ? NOW_MS + (i + 1) * HOUR : NOW_MS - 3 * HOUR - i * 60_000;   // ended within the week the calendar keeps
    return { id: `${handle(i % 400)}/a-long-evening-on-the-terrace-steps-${i}`, class: "event", title: `A long evening on the terrace steps, number ${i}`,
      body: body(i, 300), author: handle(i % 400), household: `hh:house-${i % 40}`, place_mark: `${handle(i % 400)}/the-terrace`, place_x: 100 + i, place_y: 200 - i,
      starts: new Date(starts).toISOString(), ends: new Date(starts + 2 * HOUR).toISOString(), state: "announced",
      fields: { doors_open: new Date(starts - HOUR / 2).toISOString() }, revised: i % 3, posted_act: i + 1, last_act: i + 1 };
  });
  const rsvps = new Map(rows.map((r, i) => [r.id, Array.from({ length: 6 }, (_, k) => handle((i + k) % 400))]));
  return calendarFrom(rows, rsvps, NOW_MS);
};
for (const [label, n] of [["Starforge's scale", 40], ["10×", 400]]) {
  test(`town { read: "calendar" } (and "event") at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking it in step ends complete`, async (t) => {
    const cal = calendarOf(n);
    assert.equal(cal.total, n, "the fixture is the scale it says");
    const read = async (asked) => calendarPage(cal, asked);
    const first = await read({});
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total} (${JSON.stringify(first.per_list)})`);
    const { sizes } = await walk("calendar", read, (pg) => [...pg.now, ...pg.coming, ...pg.ended], (e) => e.id);
    t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
  });
}

// ── town { read: "ideas" } · ideas.mjs § ideasPage (mcp.mjs § read_ideas) over the tank's idea marks and the idea posts ──────────
// ESTIMATED: 20 idea marks not yet carried across and 60 idea posts at Starforge's scale, 200 and 600 at 10×. Marks in ideasTank's row
// shape, posts in the post read's (town-posts.mjs: stage, body, stake, backing, sign-ups, a short history).
import { ideasPage } from "../src/ideas.mjs";
const tankOf = (marks, posts) => ({
  source: "store", law: "an idea is a resident's ask of the town",
  ideas: Array.from({ length: marks }, (_, i) => ({ id: `${handle(i)}/an-idea-mark-${i}`, by: handle(i), body: body(i, 150), date: "2026-11-30", standing_at: "the-town/the-think-tank", stamps: i % 4, weight: i % 4 })),
  posts: Array.from({ length: posts }, (_, i) => ({ id: `${handle(i)}/an-idea-post-${i}`, class: "idea", title: `The ${i}th idea for the town`, author: handle(i), household: `hh:house-${i % 40}`,
    state: "posted", stage: "posted", body: body(i, 150), links: [], awards: [], stake: i % 6, backing: { for: i % 6, against: 0, net: i % 6 }, sign_ups: [],
    latest: { act: "post", at: "2026-12-01T10:00:00.000Z" }, responses: 0, history: [{ act: "post", at: "2026-12-01T10:00:00.000Z", by: handle(i) }] })),
  stage_2: "Drawn whole, an idea becomes a BLUEPRINT.", chest: "https://github.com/postmark-town/postmark-blueprints",
});
for (const [label, m, p] of [["Starforge's scale", 20, 60], ["10×", 200, 600]]) {
  test(`town { read: "ideas" } at ${label} (${m} marks, ${p} posts): the default page fits ${PAGE_BYTES} bytes, and walking it in step ends complete`, async (t) => {
    const tank = tankOf(m, p);
    const read = async (asked) => ideasPage(tank, asked);
    const first = await read({});
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total} (${JSON.stringify(first.per_list)})`);
    assert.equal(first.total, m + p);
    const { sizes } = await walk("ideas", read, (pg) => [...pg.ideas, ...pg.posts], (r) => r.id);
    t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
  });
}

// ── world { read: "leave-mark" } · world.mjs § portfolioTail, through world2/tools/portfolio-reads.mjs § portfolioAnswerFrom ──────
// The five shelves in step (Darko, 2026-12-10, POS-1524/a). 1.0's worldMyMarks and 2.0's twin both compose their tail with
// portfolioTail; this walks the 2.0 composer (pure, labels and all) handed 1.0's pager. ESTIMATED for one household at Starforge's
// scale: 30 drafts, 20 on the docket, 5 locked, 300 published, 50 backed; ten times each at 10×. Rows in worldMyMarks' published shape.
import { portfolioTail } from "../src/world.mjs";
import { portfolioAnswerFrom } from "../world2/tools/portfolio-reads.mjs";
const markRow = (shelf, i) => ({ id: `${handle(i % 10)}/a-${shelf}-mark-on-the-long-terrace-${i}`, by: handle(i % 10), kind: "sited", tier: "market", body: body(i, 150),
  at: { x: -1234.5 + i, y: 678.9 }, stamps: i % 5, weight: i % 5, weight_parts: null, ...(shelf === "draft" ? { claim_status: "draft" } : shelf === "docket" ? { claim_status: "pending" } : {}) });
for (const [label, k] of [["Starforge's scale", 1], ["10×", 10]]) {
  const n = { drafts: 30 * k, docket: 20 * k, locked: 5 * k, published: 300 * k, backed: 50 * k };
  test(`world { read: "leave-mark" } at ${label} (${JSON.stringify(n)}): the default page fits ${PAGE_BYTES} bytes, and walking the five shelves in step ends complete`, async (t) => {
    const live = [...Array.from({ length: n.drafts }, (_, i) => markRow("draft", i)), ...Array.from({ length: n.docket }, (_, i) => markRow("docket", i))];
    const lists = { live, locked: Array.from({ length: n.locked }, (_, i) => markRow("locked", i)), published: Array.from({ length: n.published }, (_, i) => markRow("published", i)),
      backed: Array.from({ length: n.backed }, (_, i) => ({ ...markRow("backed", i), holder_weight: 1, yours: false })) };
    const read = async (asked) => portfolioAnswerFrom({ household: "hh:starforge", residents: [handle(0)], ...lists, offset: asked.offset, limit: asked.limit, pager: portfolioTail });
    const view = (pg) => ({ ...pg, shown: Object.values(pg.shown).reduce((a, b) => a + b, 0) });
    const first = await read({});
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${view(first).shown} of ${first.total}`);
    assert.equal(first.total, Object.values(n).reduce((a, b) => a + b, 0));
    assert.equal(typeof first.withheld, "number", "what the page holds back is a count");
    const { sizes } = await walk("leave-mark", read, (pg) => ["drafts", "docket", "locked", "published", "backed"].flatMap((s) => pg[s]), (r) => r.id, { view });
    t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
  });
}

// ── household { read: "outcomes" } · claim-effects.mjs § outcomesPage over § claimEffectsFrom's own events ─────────────────────
// ESTIMATED: 40 events in the morning window at Starforge's scale (POS-720's house-read fixture), 400 at 10×. The events are
// claimEffectsFrom's, from locked claim rows (each row is two events: it went forward, and it was locked).
import { claimEffectsFrom, outcomesPage } from "../src/claim-effects.mjs";

const outcomesWhole = (events) => {
  const rows = Array.from({ length: events / 2 }, (_, i) => ({ slug: `spark-the-builder/the-datum-mark-number-${i}`, status: "locked", window_id: 260 + (i % 2),
    submitted_at: new Date(Date.UTC(2026, 11, 9, 1, 0, i)).toISOString(), decided_at: new Date(Date.UTC(2026, 11, 9, 13, 0, i)).toISOString() }));
  const ev = claimEffectsFrom({ rows, sinceCrossing: 0, nowCrossing: 1e9, mine: () => true });
  return { since_crossing: 0, through_crossing: 1e9, count: ev.length, clock: "the ferry's 00:00/12:00Z crossings", read_the_rest: "world { since: <crossing> }", events: ev };
};
atScale('household { read: "outcomes" }', 40, async (n) => { const whole = outcomesWhole(n); return async (asked) => outcomesPage(whole, { limit: asked.limit, offset: asked.offset ?? 0 }); },
  (p) => p.events, (e) => `${e.kind} ${e.mark}`);

// ── town { read: "votes" } · votes.mjs § topicsPage over voteList's answer ──────────────────────────────────────────────────
// ESTIMATED: 12 ballot topics at Starforge's scale, each with 4 choices and its body; 120 at 10×.
import { topicsPage } from "../src/votes.mjs";

const voteListOf = (n) => ({
  topics: Array.from({ length: n }, (_, i) => ({ topic: `the-hearth-design-ballot-${i}`, status: i % 4 ? "open" : "closed", cap_per_household_per_candidate: 10,
    window: "2026-12-01T00:00:00.000Z/2026-12-14T00:00:00.000Z", title: `Which design for the ${i}th hearth?`, body: body(i, 300), post: `ballot-${i}`,
    candidates: Array.from({ length: 4 }, (_, j) => ({ candidate: `design-${j}`, title: `The ${j}th design`, staked: 10 * j, backing_households: j })) })),
  note: "stakes are escrow, not payment — everything returns at close",
});
atScale('town { read: "votes" }', 12, async (n) => { const list = voteListOf(n); return async (asked) => topicsPage(list, asked); },
  (p) => p.topics, (t) => t.topic);

// ── town { read: "bounties" } · world-classes.mjs § noticesPage over bountyBoard's answer ───────────────────────────────────
// ESTIMATED: 30 notices at Starforge's scale, each with a 300-character body; 300 at 10×.
import { noticesPage } from "../src/world-classes.mjs";

const boardOfNotices = (n) => ({ board: "the-town/the-bounty-board", law: "A bounty is an ask with a reward in stamps.",
  notices: Array.from({ length: n }, (_, i) => ({ id: `${handle(i)}/the-bounty-${i}`, by: handle(i), ask: `build the ${i}th thing`, reward: 5, status: i % 5 ? "open" : "done", body: body(i, 300) })),
  source: "store", path: "the world store", reading_law: "content you are reading" });
atScale('town { read: "bounties" }', 30, async (n) => { const b = boardOfNotices(n); return async (asked) => noticesPage(b, asked); },
  (p) => p.notices, (x) => x.id);

// ── world { read: "give" | "drop" | "take" } · world-hold.mjs § callHoldTool("world_holdings"), the holdings these three answer ──
// The three shadow reads hand `limit` and `offset` to world_holdings and answer its page as `holdings` (world-apex.test.mjs, POS-732
// drives that wiring through the door); this performs world_holdings itself over a record of real holding acts. The acts are
// written by the door's own writer (world-hold.mjs § declareHoldingFlipped) into a stand-in record, as hold-edge-on-acts.test.mjs
// stands one in. world_holdings keeps its own pager (default 50, at most 200; no byte trim) and names its total `count`, as it did
// before this lane: the walk reads `count` for the total.
// ESTIMATED: 50 things in one resident's hands at Starforge's scale (sweets and kept things), 500 at 10×.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDynamic } from "../src/dynamic-store.mjs";
import { declareHoldingFlipped, callHoldTool } from "../src/world-hold.mjs";
import { useGuardReader } from "../src/world2-guards.mjs";
import { currentCrossing } from "../src/crossings.mjs";

const HOLD_FLAGS = { WORLD2_PG: "1", WORLD2_PG_URL: "postgres://paged-reads-at-scale/none", W2_PEN: "hold", W2_GUARDS: "1" };
for (const [label, n] of [["Starforge's scale", 50], ["10×", 500]]) {
  test(`world { read: "give" | "drop" | "take" } holdings at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its pages ends complete`, async (t) => {
    const saved = Object.fromEntries(Object.keys(HOLD_FLAGS).map((k) => [k, process.env[k]]));
    Object.assign(process.env, HOLD_FLAGS);
    const acts = [];
    const restore = useGuardReader(async (fn) => fn({
      query: async (sql, params) => {
        if (!/FROM acts WHERE action = ANY/.test(String(sql))) throw new Error(`this stand-in answers the attachments read only: ${String(sql).slice(0, 80)}`);
        const want = new Set(params[0]);
        return { rows: acts.filter((a) => want.has(a.action)).sort((a, b) => (a.at - b.at) || (a.id - b.id)) };
      },
    }));
    const tmp = mkdtempSync(join(tmpdir(), "paged-holdings-"));
    const db = openDynamic(join(tmp, "holdings.db"));
    try {
      let at = Date.parse("2026-12-09T04:00:00Z");
      const OPEN = currentCrossing();
      const deps = {
        witnessStamp: async () => ({ at: { anchor: "the-town/the-quay", dx: 0, dy: 0 }, witnesses: null }),
        resolvedWorldHousehold: () => null, currentCrossing: () => OPEN,
        appendActFlipped: async (_db, entry) => { const id = acts.length + 1; acts.push({ id, at: new Date(entry.writtenAt ?? (at += 1000)), actor: entry.actor, action: entry.action, payload: entry.payload }); return { seq: null, actId: id, flipped: true }; },
      };
      for (let i = 0; i < n; i++) await declareHoldingFlipped({ db, thing: `${handle(i % 40)}/a-kept-thing-with-a-long-name-${i}`, actor: "alpha", deps });
      const key = { household: "hearth", handles: new Set(["alpha"]) };
      const read = async (asked) => { const h = await callHoldTool("world_holdings", { ...asked }, key); return { ...h, total: h.count }; };
      const first = await read({});
      t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.count}`);
      assert.equal(first.count, n, "the record holds what the writer wrote");
      const { sizes } = await walk("world holdings", read, (p) => p.holding, (h) => h.thing);
      t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
    } finally {
      db.close(); restore(); rmSync(tmp, { recursive: true, force: true });
      for (const [k, v] of Object.entries(saved)) { if (v == null) delete process.env[k]; else process.env[k] = v; }
    }
  });
}

// ── A POT'S STAKERS AT 10× ──────────────────────────────────────────────────────────────────────────────────────────────────
// MEASURED before the ruling: one pot's fund page held 80 stakers and passed the budget by 90 (90 → 9,282 bytes, 100 → 10,123), and
// pageRows always carries one pot at least, so a pot whose stakers grew was a page the pager could not cut. Darko ruled it
// (2026-12-10, POS-1524/a: "a nested list is capped at 20 with a count"): the board lists a pot's biggest 20 stakers, as it does its
// patrons and receipts, with `stakers_total` counting every one and `staked` still the sum of all (queries.mjs § potBoardOf).
// POS-1946: a pot's stakers are its own read now (`pot: "<id>"`), so the one-pot answer this holds is that read's.
test("a pot's stakers are capped at 20 with a count: one pot with 400 stakers is one fund page within the budget, and staked is every stake", async (t) => {
  for (const n of [40, 400]) {
    const [pot] = await boardOf(1, n);
    const page = fundReadOf([pot], { pot: pot.id });
    t.diagnostic(`one pot, ${n} stakers: ${textBytes(page)} bytes`);
    assert.ok(textBytes(page) <= PAGE_BYTES, `${n} stakers: ${textBytes(page)} bytes, over the page budget of ${PAGE_BYTES}`);
    const p = page.pot;
    assert.equal(p.stakers.length, 20, "the biggest 20 listed");
    assert.equal(p.stakers_total, n, "and every one counted");
    assert.match(p.stakers_note, new RegExp(`^${n - 20} smaller stakers are not listed here`));
    assert.equal(p.escrow, pot.escrow.staked, "staked is the sum of every stake, not of the rows shown");
    assert.ok(p.stakers.every((s, i, a) => i === 0 || a[i - 1].staked >= s.staked), "biggest first");
  }
});

// ── COVERAGE: every paged read names its size test ──────────────────────────────────────────────────────────────────────
// Every read classified `list` or `cursor` on the three doors (test/helpers/read-classes.mjs) names where its size-at-scale test
// is: this file, the store file beside it, or an older test that already holds it at Starforge's scale and at 10×. A read
// classified tomorrow fails here until somebody writes, or names, its size test.
// PENDING is POS-732's own work list while this PR builds: it can only shrink, and it is empty when the PR is done.
const HERE = "paged-reads-at-scale.test.mjs";
const STORE = "paged-reads-at-scale-store.test.mjs";
const OLDER = "paged-reads-at-scale-older.test.mjs";
const CURSOR = "paged-reads-at-scale-cursor.test.mjs";
const HOUSE = "paged-reads-at-scale-house.test.mjs";
const COVERAGE = {
  "household fund": HERE, "household outcomes": HERE,
  "town votes": HERE, "town bounties": HERE,
  "household blocks": STORE, "household earpiece": STORE,
  "world take": HERE, "world give": HERE, "world drop": HERE,   // one holdings read under three verbs
  // the reads that paged before POS-732, conformed by it (Rivet's Settled, 2026-12-10)
  "town residents": OLDER, "town letters": OLDER, "town commits": OLDER, "town regions": OLDER, "town stamps": OLDER,
  "town bulletin": OLDER, "town search": OLDER, "household mail": OLDER, "world who": OLDER, "world find": OLDER,
  "town feed": CURSOR, "household house": CURSOR,   // the house at Starforge's scale and at 10× (the frame's scope said once, POS-1524/a)
  "household media": CURSOR,
  "household closer": HOUSE, "household correspondents": HOUSE, "household happened": HOUSE, "household stamps": HOUSE,   // stamps: its paged view, went
  "household marks": HOUSE, "household refusals": STORE, "household posts": "household-posts.test.mjs",
  // the five that were on Darko's Call, paged in step since his ruling (2026-12-10, POS-1524/a)
  "household quests": HERE, "town quests": HERE, "town calendar": HERE, "town event": HERE, "town ideas": HERE, "world leave-mark": HERE,
  // older suites that now hold the read at Starforge's scale and at 10×, each beside the read's own tests
  "household stances": "household-read-page.test.mjs", "household stakes": "pos1100-house-stakes-doors.test.mjs",
  "town posts": STORE, "town quest": STORE, "town marks": "wld-12-global-marks-read.test.mjs", "town discover": "town-discovery.test.mjs",
  "town pair": "letters-with-one-resident.test.mjs",
  "world say": "voices.test.mjs", "world declare-stance-on": "household-read-page.test.mjs",
};
const PENDING = new Set([]);   // empty: every paged read names its size test (POS-732, 2026-12-11)

test("COVERAGE: every paged read on the three doors names its size-at-scale test", () => {
  const paged = [];
  for (const [door, [classes]] of Object.entries(DOORS)) for (const [read, [kind]] of Object.entries(classes)) if (kind === "list" || kind === "cursor") paged.push(`${door} ${read}`);
  const missing = paged.filter((r) => !COVERAGE[r] && !PENDING.has(r));
  assert.deepEqual(missing, [], `paged reads with no size-at-scale test named:\n${missing.join("\n")}`);
  const stale = [...Object.keys(COVERAGE), ...PENDING].filter((r) => !paged.includes(r));
  assert.deepEqual(stale, [], `named but not a paged read: ${stale.join(", ")}`);
  const both = [...PENDING].filter((r) => COVERAGE[r]);
  assert.deepEqual(both, [], `covered, so no longer pending: ${both.join(", ")}`);
});
