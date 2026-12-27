// paged-reads-at-scale-cursor.test.mjs — the size-at-scale test (POS-732, test 2) for the paged reads that walk by a cursor or answer
// through injected readers: each read performed through its own function, its readers or sources stubbed in the shape the store hands
// back (the stub is named per read). The law, the budget and the walk are paged-reads-at-scale.test.mjs's (test/helpers/scale-walk.mjs).
//
//   node --test test/paged-reads-at-scale-cursor.test.mjs

import { atScaleCursor, body, handle } from "./helpers/scale-walk.mjs";

// ── town { read: "feed" } · town-feed.mjs § feedRead, its sources stubbed as test/town-feed.test.mjs § sources stubs them ──────────
// ESTIMATED: 6,000 public acts in the town's record at Starforge's scale (about 4,000 letters, the rest ideas, bugs, events, marks
// and arrivals), 60,000 at 10×. Each source answers `since`, `before`, `resume` and its cap as a real source does (newest first), over
// rows held time-sorted so a page's ask is a binary search, not a scan.
import { feedRead, FEED_KINDS, afterResume } from "../src/town-feed.mjs";

function feedSources(n) {
  const t0 = Date.parse("2026-12-10T12:00:00Z");
  const byKind = Object.fromEntries(FEED_KINDS.map((k) => [k, []]));
  for (let i = 0; i < n; i++) {
    const kind = FEED_KINDS[i % 3 === 0 ? i % FEED_KINDS.length : 0];   // two in three are letters
    byKind[kind].push({ id: `${kind}-${String(i).padStart(6, "0")}`, kind, at: new Date(t0 - i * 61_000).toISOString(), href: `https://postmark.town/${kind}/${i}`,
      title: `${handle(i % 400)} wrote to ${handle((i + 1) % 400)}: ${body(i, 60)}`, by: handle(i % 400) });
  }
  const firstAtOrBelow = (rows, iso) => { let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m].at > iso) lo = m + 1; else hi = m; } return lo; };
  const source = (kind) => async ({ since, before, resume, cap }) => {
    const rows = byKind[kind];
    const start = before ? firstAtOrBelow(rows, before) : resume?.at ? firstAtOrBelow(rows, resume.at) : 0;
    const out = [];
    for (let i = start; i < rows.length && out.length <= cap; i++) {
      const r = rows[i];
      if (since && r.at < since) break;
      if (afterResume(r, resume)) out.push(r);
    }
    return { rows: out.slice(0, cap), cut: out.length > cap };
  };
  return { ...Object.fromEntries(FEED_KINDS.map((k) => [k, source(k)])), origin: async () => ({ x: 0, y: 0, from: "the test" }), asOf: async () => "asof-1",
    members: async (slug) => ({ slug, members: [handle(0)] }) };
}

atScaleCursor('town { read: "feed" }', 6000, async (n) => {
  const sources = feedSources(n);
  return async (cursor) => feedRead(cursor ? { cursor } : {}, { sources });
}, (p) => p.rows, (r) => r.id, (p) => p.cursor ?? null);

// ── household { read: "house" } · house-bundle.mjs § housePage, its readers and index stubbed as house-read.test.mjs § "THE PAGE (POS-720):
// ten busy members at Starforge's scale serve under 8K" stubs them ───────────────────────────────────────────────────────────────────────
// That test holds Starforge's scale (ten busy members) to its own 8K and pages nothing; this walks the page at ten and at a hundred.
import { atScale } from "./helpers/scale-walk.mjs";
import { housePage } from "../src/house-bundle.mjs";
// MEASURED (POS-732): the page's frame listed the members ashore four times (`ashore` and each block's `scope`), 3,725 bytes at 10 members
// and 15,517 at 100, so at 10× no member page could fit. Darko ruled it (2026-12-10, POS-1524/a): a field that only repeats another part
// of the same answer is left out, so `scope` is said once in the shape line, and the 10× page fits (8 members, 8,773 bytes).
const houseAt = (n, opts) => atScale('household { read: "house" }', 10, houseRead, (p) => p.members, (m) => m.handle, opts);
async function houseRead(n) {
  const members = Array.from({ length: n }, (_, i) => `a-busy-resident-handle-${String(i).padStart(3, "0")}`);
  const readers = {
    registry: { registry: { households: { starforge: { name: "Starforge", residents: members } } }, pins: {}, from: "the registry store" },
    stances: async () => ({ stances_awaiting: 61, awaiting: [], standing: [], cursor: "20", complete: false, set_downs_awaiting: [] }),
    stakesFor: async () => ({ next_settlement: { at: "2026-12-11T18:00:00.000Z" }, count: 120, at_risk: 4, rows: [] }),
    walkers: async () => ({ at: 360.4, walkers: members.map((h, i) => ({ handle: h, x: -12345.6 + i, y: 23456.7, mark_id: i % 2 ? `${h}/the-long-named-home-of-${h}` : null, moving: i % 3 === 0 })) }),
    claimEffects: async () => ({ readable: true, store: "docket", events: [] }),
  };
  const ix = {
    asOf: async () => "fixture-as-of", hasResident: async () => true,
    mailAwaiting: async () => ({ summary: { they_spoke_last: 1193, new_inbound: 552, they_spoke_again: 641, reply_queued: 0, last_word_yours: 226, bounced: 12 } }),
    stampsDetail: async () => ({ tenses: { liquid: 123906, staked: 12424, minted: 129943 } }),
    lastActiveFor: async (hs) => new Map(hs.map((h) => [h, { at: "2026-12-10T01:06:25.633Z", crossing: 360 }])),
  };
  return async (asked) => housePage({ household: "starforge", ...asked }, { key: null, clone: null, odb: null, nowMs: Date.UTC(2026, 11, 10), ix, readers });
}
houseAt(10, { scales: [["Starforge's scale", 10]] });
houseAt(100, { scales: [["10×", 100]] });

// ── household { read: "media" } · household-media.mjs § mediaRead over an in-memory ledger (media.mjs § ensureMediaTable), the embedded-
// image scan stubbed as household-media.test.mjs stubs it, then the door's holdPage with `total` beside `count` ────────────────────────
// ESTIMATED: 200 uploads in a busy household's ledger, 2,000 at 10×.
import { DatabaseSync } from "node:sqlite";
import { ensureMediaTable } from "../src/media.mjs";
import { mediaRead, mediaMoreNote } from "../src/household-media.mjs";
import { holdPage } from "../src/page-rows.mjs";
atScale('household { read: "media" }', 200, async (n) => {
  const odb = new DatabaseSync(":memory:");
  ensureMediaTable(odb);
  const put = odb.prepare("INSERT INTO media (household, sha, ext, bytes, by_handle, created) VALUES (?, ?, ?, ?, ?, ?)");
  for (let i = 0; i < n; i++) put.run("testers", i.toString(16).padStart(64, "0"), "png", 20000 + i, "tester", Date.UTC(2026, 11, 1) + i * 60_000);
  const key = { household: "testers", handles: new Set(["tester"]) };
  const embedded = async () => ({ hits: new Set(), unreadable: [] });
  return async (asked) => { const r = await mediaRead(key, { odb, clone: null, embedded, limit: asked.limit, offset: asked.offset }); return holdPage(r, "uploads", { total: r?.count, moreNote: mediaMoreNote }); };
}, (p) => p.uploads, (u) => u.url ?? u.sha ?? JSON.stringify(u));

// the hold, which the default page never reaches: at the largest asked page (100) the page is cut to fit, says the rows it carried,
// and its cursor goes on below the last row it served, so the walk at limit 100 still reaches every row once
import test from "node:test";
import assert from "node:assert/strict";
import { walkCursor } from "./helpers/scale-walk.mjs";
import { PAGE_BYTES, textBytes } from "../src/household-read-page.mjs";
test('town { read: "feed" } at limit 100: the page is held under the budget and the cursor walk still reaches every row', async () => {
  const sources = feedSources(1000);
  const first = await feedRead({ limit: 100 }, { sources });
  assert.ok(textBytes(first) <= PAGE_BYTES, `the held page is ${textBytes(first)} bytes`);
  assert.ok(first.shown < 100 && first.limit === first.shown, `the cut page says the rows it carried (${first.shown}, limit ${first.limit})`);
  await walkCursor("feed at limit 100", (cursor) => feedRead({ limit: 100, ...(cursor ? { cursor } : {}) }, { sources }), (p) => p.rows, (r) => r.id, (p) => p.cursor ?? null, { expect: 1000 });
});
