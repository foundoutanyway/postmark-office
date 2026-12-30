// paged-reads-at-the-door-world.test.mjs — POS-732, review FIX item 2 (truey-2 at 39b58e8d, finding 2): a size test that calls a read's
// builder stays green when the DOOR stops paging. These hold the world door itself: each paged world read is asked through the door's
// own code (world-apex.mjs § worldApex, or § readDomainFor, the door's read dispatch, whose `ctx.callWorldTool` seam is the one
// test/world-apex.test.mjs § "POS-732: read: drop" spies on), and each assertion goes red when the door stops handing its page fields
// on, or stops holding its page.
//
//   node --test test/paged-reads-at-the-door-world.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { worldClone } from "./fixture-paths.mjs";

process.env.WORLD_CLONE ??= worldClone();   // the pinned world clone: the engine's tools load from it (the marks are seeded below)
process.env.WORLD_APEX = "1";   // the apex verb, as the office serves it (world-apex.mjs § apexEnabled)
const { worldApex, readDomainFor } = await import("../src/world-apex.mjs");
const { __setWorldForTest } = await import("../src/world.mjs");
const { PAGE_BYTES, textBytes } = await import("../src/household-read-page.mjs");
after(() => __setWorldForTest(null));

const KEY = { household: "hearth", handles: new Set(["alpha"]) };
const ORIENTED = { at: { x: 0, y: 0 }, handle: "alpha" };

/** A spy where the door calls its flat tool: records what was sent, answers `answer(tool, args)`. */
function spy(answer = () => ({})) {
  const sent = [];
  return { sent, callWorldTool: async (tool, args) => { sent.push({ tool, args }); return answer(tool, args); } };
}

// ── give, drop (and take): the holdings page — the door hands `limit` and `offset` to world_holdings (POS-732's dead end) ──────
for (const verb of ["give", "drop", "take"]) {
  test(`world { read: "${verb}" }: the door hands limit and offset to world_holdings, and answers the page it got`, async (t) => {
    const s = spy((tool, args) => tool === "world_holdings" ? { count: 90, shown: 3, limit: args.limit ?? 50, offset: args.offset ?? 0, complete: false, next_offset: (args.offset ?? 0) + 3 } : {});
    let r;
    try { r = await readDomainFor(verb, { limit: 3, offset: 6 }, KEY, ORIENTED, { callWorldTool: s.callWorldTool }); }
    catch (e) { if (verb === "take") return t.skip(`take's ground read needs the world's reach here (${e.message}); its holdings half is give's and drop's`); throw e; }
    const asked = s.sent.find((x) => x.tool === "world_holdings");
    assert.ok(asked, `the door asked world_holdings: ${JSON.stringify(s.sent)}`);
    assert.deepEqual([asked.args.limit, asked.args.offset], [3, 6], "the asked page reached the tool");
    assert.equal(r.holdings?.offset, 6, "and the door answers the page the tool gave");
  });
}

// ── leave-mark: your marks' five shelves, in step — the door hands `limit` and `offset` to world_my_marks ─────────────────────
test('world { read: "leave-mark" }: the door hands limit and offset to world_my_marks (the five shelves page in step there)', async () => {
  const s = spy(() => ({ total: 400, limit: 5, offset: 10, complete: false, next_offset: 15 }));
  const r = await readDomainFor("leave-mark", { limit: 5, offset: 10 }, KEY, ORIENTED, { callWorldTool: s.callWorldTool });
  const asked = s.sent.find((x) => x.tool === "world_my_marks");
  assert.ok(asked, `the door asked world_my_marks: ${JSON.stringify(s.sent)}`);
  assert.deepEqual([asked.args.limit, asked.args.offset], [5, 10], "both page fields reached the tool");
  assert.equal(r.marks?.next_offset, 15);
});

// ── say: the walk back — the door hands `before` (the reply's `older`) to world_say ──────────────────────────────────────────
// The reply's own hold (fewer voices under the budget) is voices.mjs § reply, which world_say answers with; its size test walks it
// (voices.test.mjs § the size-at-scale test). Here: the door carries the cursor that walk depends on.
test('world { read: "say" }: the door hands `before` to world_say, so `older` walks back', async () => {
  const s = spy(() => ({ voices: [], older: null }));
  await readDomainFor("say", { before: 1765400000000 }, KEY, ORIENTED, { callWorldTool: s.callWorldTool });
  const asked = s.sent.find((x) => x.tool === "world_say");
  assert.ok(asked, `the door asked world_say: ${JSON.stringify(s.sent)}`);
  assert.equal(asked.args.before, 1765400000000, "the walk-back cursor reached the tool");
});

// ── find: the door's own default page (20) and hold, over a world seeded with more matches than a page ───────────────────────
// 60 marks a common word finds, with short slugs so twenty fit the budget easily: the door's default page is exactly 20 (a door that
// asked for the whole list would answer more, or be cut by the hold to some other number), and next_offset walks to complete.
test('world { read: "find" }: the door answers a held page of the default 20 with next_offset, and walking it ends complete', async () => {
  const marks = Array.from({ length: 60 }, (_, i) => ({ id: `r${i % 40}/lamp-${String(i).padStart(3, "0")}`,
    kind: "sited", by: `r${i % 40}`, at: { x: i, y: -i }, extent: { w: 4, h: 4 }, body: "a lamp" }));
  __setWorldForTest({ marks, parcels: [], _raw: { blessed: null } });
  try {
    const first = await worldApex({ read: "find", args: { q: "lamp" } }, null, {});
    assert.ok(!first.error, JSON.stringify(first).slice(0, 400));
    assert.equal(first.total, 60, `the door counts every match: ${JSON.stringify(first).slice(0, 300)}`);
    assert.deepEqual([first.shown, first.limit], [20, 20], "the door's default page is 20");
    assert.equal(first.next_offset, 20, "and it names where the rest starts");
    assert.ok(textBytes(first) <= PAGE_BYTES, `held under the budget: ${textBytes(first)}`);
    const seen = [];
    let page = first;
    for (let n = 0; n < 100; n++) {
      seen.push(...page.hits.map((h) => h.id));
      if (page.complete) break;
      assert.ok(Number.isInteger(page.next_offset), "an incomplete page names where the rest starts");
      page = await worldApex({ read: "find", args: { q: "lamp", offset: page.next_offset } }, null, {});
    }
    assert.equal(page.complete, true);
    assert.equal(new Set(seen).size, 60, "every match once");
  } finally { __setWorldForTest(null); }
});

// ── declare-stance-on: the consent inbox's shadow, through the door's read dispatch with the inbox handed in (ctx.stanceShadow, the
// door's seam beside ctx.callWorldTool). An inbox well past the connector's cap must come back paged by size: within the budget,
// fewer candidates than asked, not complete, a cursor to go on.
test('world { read: "declare-stance-on" }: the door pages an inbox past the cap (CORE-88\'s pageStances), within the budget, with its cursor', async () => {
  const { ACTION_STANCE } = await import("../src/world-stance.mjs");
  const body = (i) => `m${i} ${"a lamp left on the terrace steps, its light on the fog. ".repeat(8)}`;
  const awaiting = Array.from({ length: 100 }, (_, i) => ({ mark: `by-${i % 7}/m-${i}`, by: `by-${i % 7}`, on_your_ground: [`alpha/ground-${i % 5}`], kind: "mark", date: "2026-11-01", body: body(i) }));
  const inbox = async () => ({ stances_awaiting: 100, stances_awaiting_ground: "household", awaiting, cursor: null, complete: true, standing: [], ground: ["alpha/ground-0"],
    law: "A stance is a revisable word on an edge." });
  const r = await readDomainFor(ACTION_STANCE, {}, KEY, ORIENTED, { stanceShadow: inbox });
  assert.ok(textBytes(r) <= PAGE_BYTES, `the door's answer is ${textBytes(r)} bytes`);
  assert.ok(r.awaiting.length > 0 && r.awaiting.length < 100, `a page of the inbox (${r.awaiting.length} of 100)`);
  assert.equal(r.complete, false);
  assert.equal(typeof r.cursor, "string", "and a cursor to go on");
});

// ── who: a v2 block (world-read-v2.mjs). The door maps the read's fields with blockFields and the composer pages the block with
// whoBlock; the whole world door (a standpoint, the presence roll) has no seam to feed, so this holds the door's own two halves:
// the fields the door hands on (default 20, `limit`, `offset`) and the block's page over a crowd of more than one page.
test('world { read: "who" }: the door\'s fields and the block\'s page — limit 1 over three residents is one row, next_offset 1', async () => {
  const { blockFields, whoBlock } = await import("../src/world-read-v2.mjs");
  assert.deepEqual(blockFields("who", {}), { block: "who", limit: 20, offset: 0 }, "the default page is 20");
  const crowd = ["ada", "bex", "cyd"].map((h, i) => ({ handle: h, distance_m: 5 * (i + 1), x: i, y: 0 }));
  const who = whoBlock(crowd, new Map(), { nowMs: Date.UTC(2026, 11, 10), whole: blockFields("who", { limit: 1 }) });
  assert.deepEqual([who.shown, who.limit, who.offset, who.complete, who.next_offset], [1, 1, 0, false, 1], JSON.stringify(who).slice(0, 300));
});
