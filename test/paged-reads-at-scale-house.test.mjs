// paged-reads-at-scale-house.test.mjs — the size-at-scale test (POS-732, test 2) for the household's typed deep reads: closer (and its
// name correspondents), happened, and stamps' went. Each is called as the household door calls it (household-apex.mjs § householdDeep,
// with the fields the door hands it; the door's own dispatch is test/house-read.test.mjs § THE DEEP READS'), the registry store stubbed
// as test/registry-pool-stub.mjs stubs it and the town index handed in `ctx.ix` in the shape the store hands back
// (town-index-store.mjs § houseActs, § stampLinesSince, § lettersAround: newest first, the store's own cut and next_before).
// The law, the budget and the walk are paged-reads-at-scale.test.mjs's (test/helpers/scale-walk.mjs).
//
//   node --test test/paged-reads-at-scale-house.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { atScale, FIVE, body, handle } from "./helpers/scale-walk.mjs";
import { PAGE_BYTES, textBytes } from "../src/household-read-page.mjs";
import { householdDeep } from "../src/household-apex.mjs";
const deep = (what, f, ctx) => householdDeep(what, f, {}, KEY, ctx);
import { DEEP_ROWS } from "../src/town-index-store.mjs";
import { poolFromClone, RECORD_ON } from "./registry-pool-stub.mjs";
import { __setPoolForTest } from "../src/world2-acts.mjs";

// ── the house: Starforge's ten residents, in a registry store stubbed from a scratch households.json ─────────────────────────────
const MEMBERS = Array.from({ length: 10 }, (_, i) => `starforge-resident-${String(i).padStart(2, "0")}`);
const scratch = mkdtempSync(join(tmpdir(), "postmark-scale-house-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
mkdirSync(join(scratch, "tools"), { recursive: true });
writeFileSync(join(scratch, "tools", "households.json"), JSON.stringify({ households: {
  starforge: { name: "Starforge", human: "STF", accounts: [{ login: "starforge", id: 1 }], residents: MEMBERS },
} }));
__setPoolForTest(poolFromClone(scratch));
const keepRecord = { on: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
process.env.WORLD2_PG = RECORD_ON.WORLD2_PG;
process.env.WORLD2_PG_URL = RECORD_ON.WORLD2_PG_URL;
after(() => {
  __setPoolForTest(null);
  if (keepRecord.on === undefined) delete process.env.WORLD2_PG; else process.env.WORLD2_PG = keepRecord.on;
  if (keepRecord.url === undefined) delete process.env.WORLD2_PG_URL; else process.env.WORLD2_PG_URL = keepRecord.url;
});
const KEY = { household: "starforge", handles: new Set(MEMBERS) };
const NOW = Date.parse("2026-12-10T12:00:00Z");
const member = (i) => MEMBERS[i % MEMBERS.length];

/** The town index the deep reads ask, over `acts` (newest first), `lines` (newest first) and `letters`, cut as the store cuts. */
function indexOf({ acts = [], lines = [], letters = [] }) {
  return {
    hasResident: async (h) => MEMBERS.includes(h),
    questBoard: async () => ({ quests: [] }),
    lettersAround: async () => letters,
    houseActs: async (_house, { beforeId = null, sinceIso = null } = {}) => {
      const rows = acts.filter((a) => (beforeId == null || Number(a.id) < Number(beforeId)) && (!sinceIso || a.at >= sinceIso)).slice(0, DEEP_ROWS + 1);
      const kept = rows.slice(0, DEEP_ROWS);
      return { hw: acts[0]?.id ?? null, rows: kept, cut: rows.length > DEEP_ROWS, ...(rows.length > DEEP_ROWS ? { next_before: kept.at(-1).id } : {}) };
    },
    stampLinesSince: async (sinceIso, { limit = 5000, beforeSeq = null } = {}) => {
      const cap = Math.min(limit, 20000);
      const rows = lines.filter((l) => (beforeSeq == null || l.seq < Number(beforeSeq)) && l.written_at >= sinceIso).slice(0, cap + 1);
      const kept = rows.slice(0, cap);
      return { rows: kept, cut: rows.length > cap, ...(rows.length > cap ? { next_before: String(kept.at(-1).seq) } : {}) };
    },
  };
}
const ctxOf = (ix) => ({ clone: scratch, odb: null, asOf: "fixture-as-of", nowMs: NOW, ix });

/**
 * A WINDOWED READ'S WALK: happened and went page by offset inside the window the store read, and past the store's cut a window's
 * last page hands `next_before`, the read below it. Every page within budget and carrying the five; every row once; the walk ends
 * complete; and every row the fixture holds reached.
 */
async function walkWindows(name, read, idOf, { expect }) {
  const seen = [];
  let windows = 1, before = null, page = await read({});
  for (let n = 0; ; n++) {
    assert.ok(n < 100_000, `${name}: the walk ended`);
    assert.ok(textBytes(page) <= PAGE_BYTES, `${name}: page ${n} is ${textBytes(page)} bytes, over the page budget of ${PAGE_BYTES}`);
    for (const f of FIVE) assert.ok(page[f] !== undefined, `${name}: page ${n} carries \`${f}\``);
    assert.equal(page.rows.length, page.shown, `${name}: shown is the rows on the page`);
    seen.push(...page.rows.map(idOf));
    if (page.next_offset != null) {
      assert.match(page.more_note, new RegExp(`offset: ${page.next_offset}`), `${name}: a page with more in its window says the offset`);
      page = await read({ ...(before ? { before } : {}), offset: page.next_offset });
    } else if (page.next_before != null) {
      assert.equal(page.complete, false, `${name}: a cut window is not complete`);
      assert.match(page.more_note, new RegExp(`before: "${page.next_before}"`), `${name}: the window's last page says where the rest starts`);
      before = page.next_before; windows += 1;
      page = await read({ before });
    } else { assert.equal(page.complete, true, `${name}: the walk's last page says complete`); break; }
  }
  assert.equal(new Set(seen).size, seen.length, `${name}: every row once`);
  assert.equal(seen.length, expect, `${name}: the walk reached every row the fixture holds`);
  return { windows };
}

// ── household { read: "happened" } · household-apex.mjs § householdDeep ──────────────────────────────────────────────────────────
// ESTIMATED: 300 acts by Starforge's ten residents and its human in the last 12 hours, 3,000 at 10× (six windows of the store's
// DEEP_ROWS, so the walk crosses the store's cut by `before`).
const actsOf = (n) => Array.from({ length: n }, (_, i) => ({ id: String(900000 - i), at: new Date(NOW - Math.floor(i * (11 * 3_600_000) / n)).toISOString(),
  actor: member(i), action: ["walk", "say", "home", "leave-mark"][i % 4], object: `${member(i + 3)}/the-long-named-home-of-${member(i + 3)}`, at_anchor: "the-town/quay", as_human: null }));
for (const [label, n] of [["Starforge's scale", 300], ["10×", 3000]]) {
  test(`household { read: "happened" } at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its window and the store's cut ends complete`, async (t) => {
    const ctx = ctxOf(indexOf({ acts: actsOf(n) }));
    const read = (args) => deep("happened", args, ctx);
    const first = await read({});
    assert.equal(first.read, "happened", JSON.stringify(first).slice(0, 300));
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total}`);
    const { windows } = await walkWindows("happened", read, (r) => `${r.at}|${r.do ?? r.action}|${r.object ?? r.what ?? ""}|${JSON.stringify(r)}`, { expect: n });
    t.diagnostic(`${windows} window(s)`);
  });
}

// ── household { read: "stamps", view: "went" } · household-apex.mjs § householdDeep ─────────────────────────────────────────────
// ESTIMATED: 200 ledger lines the house's stamps went by in 12 hours (stakes, gifts, burns), 2,000 at 10×; and a 12,000-line window
// past the store's own cut of 5,000, so the walk crosses it by `before`.
const linesOf = (n) => Array.from({ length: n }, (_, i) => ({ seq: 500000 - i, written_at: new Date(NOW - Math.floor(i * (11 * 3_600_000) / n)).toISOString(),
  canonical: `- 2026-12-10 · ${member(i)} → stake:world-mark/${handle(i % 400)}/the-long-named-mark-number-${i} · ${1 + (i % 5)} · via: api` }));
for (const [label, n] of [["Starforge's scale", 200], ["10×", 2000], ["past the store's cut", 12000]]) {
  test(`household { read: "stamps", view: "went" } at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its window ends complete`, async (t) => {
    const ctx = ctxOf(indexOf({ lines: linesOf(n) }));
    const read = (args) => deep("stamps", { view: "went", ...args }, ctx);
    const first = await read({});
    assert.equal(first.view, "went", JSON.stringify(first).slice(0, 300));
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total}`);
    const { windows } = await walkWindows("went", read, (r) => r.to, { expect: n });
    t.diagnostic(`${windows} window(s)`);
  });
}

// ── household { read: "closer" } and its name "correspondents" · household-apex.mjs § householdDeep, v2 § closerRows ──────────────
// ESTIMATED: 150 correspondents outside the house over the default 14 days, each with a few letters; 1,500 at 10×.
const lettersOf = (n) => Array.from({ length: n * 3 }, (_, i) => ({ id: `${member(i)}-2026-12-0${(i % 9) + 1}-to-${handle(i % n)}-on-the-lamps-${i}`,
  from_h: i % 2 ? member(i) : handle(i % n), to_h: i % 2 ? handle(i % n) : member(i), date: "2026-12-05", delivered_at: new Date(NOW - i * 60_000).toISOString(), multi: null }));
for (const read of ["closer", "correspondents"]) {
  atScale(`household { read: "${read}" }`, 150, async (n) => {
    const ctx = { ...ctxOf(indexOf({ letters: lettersOf(n) })) };
    return (args) => deep(read, args, ctx);
  }, (p) => p.rows, (r) => r.with);
}

/**
 * A READ OF SEVERAL LISTS IN STEP (one `offset` for all, each list its own five fields): the whole answer within budget on every page,
 * and each list walked by its own next_offset to complete, every row once, every row the fixture holds reached.
 */
async function walkLists(name, read, lists, idOf, expect) {
  const largest = {};
  for (const list of lists) {
    const seen = [];
    largest[list] = 0;
    for (let off = 0, n = 0; ; n++) {
      assert.ok(n < 100_000, `${name} ${list}: the walk ended`);
      const page = await read({ offset: off });
      const bytes = textBytes(page);
      largest[list] = Math.max(largest[list], bytes);
      assert.ok(bytes <= PAGE_BYTES, `${name} at offset ${off}: the answer is ${bytes} bytes, over the page budget of ${PAGE_BYTES}`);
      const l = page[list];
      for (const f of FIVE) assert.ok(l[f] !== undefined, `${name} ${list} at offset ${off} carries \`${f}\``);
      assert.equal(l.rows.length, l.shown, `${name} ${list}: shown is the rows on the page`);
      seen.push(...l.rows.map(idOf));
      if (l.complete) break;
      assert.match(l.more_note, new RegExp(`offset: ${l.next_offset}`), `${name} ${list}: an incomplete list says where it goes on`);
      off = l.next_offset;
    }
    assert.equal(new Set(seen).size, seen.length, `${name} ${list}: every row once`);
    assert.equal(seen.length, expect[list], `${name} ${list}: the walk reached every row the fixture holds`);
  }
  return largest;
}

// ── household { read: "marks" } · household-apex.mjs § householdMarks, its readers in ctx.readers ──────────────────────────
// ESTIMATED: Starforge's ten residents hold 30 drafts, 20 marks on the public docket and 300 published, each with a body of a
// paragraph; ten times each at 10×. Made in hand: 280, the most one maker held on 2026-12-22 (279), each with a body of the
// make's own 150 characters. Rows in town-marks.mjs § publicRow's shape (drafts and published) and the docket's claim rows.
const markRow = (h, i, tag) => ({ id: `${h}/the-${tag}-mark-on-the-long-terrace-number-${String(i).padStart(5, "0")}`, kind: "mark", tier: "market",
  body: body(i, 400), date: new Date(NOW - i * 3_600_000).toISOString().slice(0, 10), at: { x: -1234.5 + i, y: 678.9 }, stamps: i % 7, weight: i % 5 });
const marksReaders = ({ drafts, pending, standing, made_in_hand: made }) => ({
  marks: {
    liveDocket: async () => ({ readable: true, rows: Array.from({ length: pending }, (_, i) => ({ ...markRow(member(i), i, "docket"), claimant: member(i), submitted_at: new Date(NOW - i * 60_000).toISOString() })) }),
    liveDocketFor: async (h, { docket }) => ({ readable: true, rows: docket.rows.filter((c) => c.claimant === h) }),
    liveDraftsFor: async (h) => ({ readable: true, rows: Array.from({ length: drafts }, (_, i) => i).filter((i) => member(i) === h).map((i) => markRow(h, i, "draft")) }),
    publishedMarksOf: (h) => Array.from({ length: standing }, (_, i) => i).filter((i) => member(i) === h).map((i) => markRow(h, i, "standing")),
    liveMadeFor: async (h) => ({ readable: true, rows: Array.from({ length: made }, (_, i) => i).filter((i) => member(i) === h).map((i) => {
      const { id, kind, date } = markRow(h, i, "candy");
      return { id, kind, body: body(i, 150), date, held_by: member(i + 1) };
    }) }),
  },
  heldRows: async (rows) => rows.map((r) => ({ ...r, held_by: member(1) })), // every row held: the widest a standing row gets
  claimEffects: async () => ({ readable: true, events: [] }),
  stakesFor: async () => ({ next_settlement: { at: "2026-12-11T18:00:00.000Z" }, rows: [] }),
});
for (const [label, k] of [["Starforge's scale", 1], ["10×", 10]]) {
  const expect = { drafts: 30 * k, pending: 20 * k, standing: 300 * k, made_in_hand: 280 * k };
  test(`household { read: "marks" } at ${label} (${JSON.stringify(expect)}): the default page fits ${PAGE_BYTES} bytes, and walking each list ends complete`, async (t) => {
    const ctx = { ...ctxOf(indexOf({})), readers: marksReaders(expect) };
    const { householdMarks } = await import("../src/household-apex.mjs");
    const read = (f) => householdMarks(f, KEY, ctx);
    const first = await read({});
    assert.equal(first.read, "marks", JSON.stringify(first).slice(0, 300));
    t.diagnostic(`first page: ${textBytes(first)} bytes`);
    const largest = await walkLists('household { read: "marks" }', read, ["drafts", "pending", "standing", "made_in_hand"], (r) => r.id, expect);
    t.diagnostic(`the largest page walking each list: ${JSON.stringify(largest)}`);
  });
}
