// scale-walk.mjs — the size-at-scale test's walk, shared by the files that hold every paged read to its page budget (POS-732, test 2).
//
// `walk` follows a read's own next_offset from offset 0 to `complete`, asserting on every page: within PAGE_BYTES (the pager's own
// budget, measured with its own textBytes), the five fields there, `total` the same throughout, `shown` the rows on the page, an
// incomplete page naming where the rest starts (and its more_note saying so), and at the end every row seen exactly once.
// `atScale` runs one read at Starforge's scale and at ten times it. A read whose page fields sit under its own names (search's
// per-bucket counts, and leave-mark's per-shelf `shown`: the named exemptions, read-classes.mjs § SHOWN_EXEMPTIONS) passes `view`,
// which answers the five from its page.

import test from "node:test";
import assert from "node:assert/strict";
import { PAGE_BYTES, textBytes } from "../../src/household-read-page.mjs";

export const FIVE = ["total", "shown", "limit", "offset", "complete"];
const asIs = (page) => page;

/**
 * Walk a read from offset 0 by its own next_offset. `read(asked)` answers one page; `rowsOf(page)` is its rows; `idOf(row)` names
 * one; `view(page)` answers the five fields (and next_offset, more_note) where the page keeps them under other names.
 */
export async function walk(name, read, rowsOf, idOf, { limit, view = asIs } = {}) {
  const seen = [];
  const sizes = [];
  let total = null;
  let page = await read(limit == null ? {} : { limit });
  for (let n = 0; ; n++) {
    assert.ok(n < 100_000, `${name}: the walk ended`); // the town's commits at 10× are about 48,000 pages of six
    const bytes = textBytes(page);
    sizes.push(bytes);
    assert.ok(bytes <= PAGE_BYTES, `${name}: page ${n} is ${bytes} bytes, over the page budget of ${PAGE_BYTES}`);
    const v = view(page);
    for (const f of FIVE) assert.ok(v[f] !== undefined, `${name}: page ${n} carries \`${f}\``);
    total ??= v.total;
    assert.equal(v.total, total, `${name}: total is the same on every page`);
    const rows = rowsOf(page);
    assert.equal(rows.length, v.shown, `${name}: shown is the rows on the page`);
    seen.push(...rows.map(idOf));
    if (v.complete) break;
    assert.ok(Number.isInteger(v.next_offset) && v.next_offset > v.offset, `${name}: an incomplete page names where the rest starts`);
    assert.match(v.more_note, new RegExp(`offset: ${v.next_offset}`), `${name}: and its more_note says so`);
    page = await read({ ...(limit == null ? {} : { limit }), offset: v.next_offset });
  }
  assert.equal(seen.length, total, `${name}: the walk saw every row`);
  assert.equal(new Set(seen).size, total, `${name}: …once each`);
  return { seen, sizes, total };
}

/** Run one read at Starforge's scale and at ten times it; `make(n)` builds the read at n and answers its page reader. */
export function atScale(name, starforge, make, rowsOf, idOf, { skip, todo, view = asIs, scales = [["Starforge's scale", starforge], ["10×", starforge * 10]] } = {}) {
  for (const [label, n] of scales) {
    // `skip` is a reason or nothing (fixture-paths' NO_TOWN is null when the clone is there, and node reads a null skip as a skip)
    test(`${name} at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its pages ends complete`, { skip: skip || false, todo: todo || false }, async (t) => {
      const read = await make(n);
      const first = await read({});
      t.diagnostic(`first page: ${textBytes(first)} bytes, ${view(first).shown} of ${view(first).total}`);
      assert.equal(view(first).total, n, `${name}: the fixture is the scale it says`);
      const { sizes } = await walk(name, read, rowsOf, idOf, { view });
      t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
    });
  }
}

/**
 * A CURSOR READ'S WALK (the feed, discover, the room, the stance inboxes): no total by construction, so the walk follows `next(page)`,
 * the cursor the page hands back (null when it says none), and holds each page within budget, its rows each seen once, the walk
 * ending `complete`, and every row the fixture holds reached.
 */
export async function walkCursor(name, read, rowsOf, idOf, next, { expect }) {
  const seen = [];
  const sizes = [];
  let page = await read(null);
  for (let n = 0; ; n++) {
    assert.ok(n < 100_000, `${name}: the walk ended`);
    const bytes = textBytes(page);
    sizes.push(bytes);
    assert.ok(bytes <= PAGE_BYTES, `${name}: page ${n} is ${bytes} bytes, over the page budget of ${PAGE_BYTES}`);
    seen.push(...rowsOf(page).map(idOf));
    const cursor = next(page);
    if (page.complete === true || cursor == null) { assert.equal(page.complete, true, `${name}: the walk's last page says complete`); break; }
    page = await read(cursor);
  }
  assert.equal(new Set(seen).size, seen.length, `${name}: every row once`);
  assert.equal(seen.length, expect, `${name}: the walk reached every row the fixture holds`);
  return { seen, sizes };
}

/** atScale for a cursor read. */
export function atScaleCursor(name, starforge, make, rowsOf, idOf, next, { skip, scales = [["Starforge's scale", starforge], ["10×", starforge * 10]] } = {}) {
  for (const [label, n] of scales) {
    test(`${name} at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its cursor ends complete`, { skip: skip || false }, async (t) => {
      const read = await make(n);
      const { sizes } = await walkCursor(name, read, rowsOf, idOf, next, { expect: n });
      t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
    });
  }
}

/** Invented text and handles of a realistic length, for every fixture. */
export const body = (i, n = 140) => `A gold drawing left on the terrace steps, number ${i}: a plumb line from a scaffold, its bob pointing at a mark on the floor. `.repeat(6).slice(0, n);
export const handle = (i) => `a-resident-with-a-long-handle-${String(i).padStart(4, "0")}`;
