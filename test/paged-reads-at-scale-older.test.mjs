// paged-reads-at-scale-older.test.mjs — the size-at-scale test (POS-732, test 2) for the reads that paged before POS-732, conformed by it
// (Rivet's Settled, 2026-12-10: "the five fields added beside the existing names, the byte hold, and the default limit at 20").
//
// The law, the budget and the walk are paged-reads-at-scale.test.mjs's (test/helpers/scale-walk.mjs). Each read here is performed the
// way its agent door composes it: the read's own pure builder over rows in the shape its store hands back, then the door's hold
// (page-rows.mjs § holdPage, queries.mjs § searchHeld, the builder's own pager), with the page's rows cut from the fixture the way the
// store's LIMIT and OFFSET would cut them. The store's SQL is not run here; each read's store suite holds that half (named per read).
// The scales are labelled MEASURED (a command read them) or ESTIMATED.
//
//   node --test test/paged-reads-at-scale-older.test.mjs

import { atScale, body, handle } from "./helpers/scale-walk.mjs";
import { holdPage, pageAsked } from "../src/page-rows.mjs";
import {
  residentPageOf, rollEntry, letterListPage, repoLogCommit, repoLogPage, regionListing, regionPage, stampsRosterPage,
  bulletinListing, bulletinTeaserOf, searchPage, searchHeld, mailListOf, correspondentsOf, excerpt, MORE_NOTES,
} from "../src/queries.mjs";

const day = (i) => new Date(Date.UTC(2026, 11, 10) - i * 3_600_000).toISOString();
// a letter row as the store's LETTER_COLS hand it back (town-index-store.mjs), its body a realistic letter
const letterRow = (i) => ({
  id: `${handle(i % 400)}-2026-12-0${(i % 9) + 1}-to-${handle((i + 1) % 400)}-on-the-lamps-${i}`, from_h: handle(i % 400), to_h: handle((i + 1) % 400),
  date: day(i).slice(0, 10), thread: i % 3 ? `${handle(i % 400)}-2026-11-30-to-${handle((i + 1) % 400)}-the-gap` : null, delivered_at: day(i),
  json: JSON.stringify({ body: body(i, 900) }),
});

// ── town { read: "residents" } · queries.mjs § residentPageOf, last_active on each row, then mcp.mjs § holdPage ───────────────────
// MEASURED: 399 residents in the pinned town clone (WHITE_PAGES at e9cb5e87e). The door adds last_active per row before it holds the
// page (mcp.mjs § list_residents); so does this.
atScale('town { read: "residents" }', 399, async (n) => {
  const roll = Array.from({ length: n }, (_, i) => ({ ...rollEntry(handle(i), { display: `Resident ${i} of the Long Name`, github: `gh-user-${i}`, address: { data: { joined: "2026-08-01" } } }),
    last_active: "2026-12-09T01:06:25.633Z", last_active_crossing: 360 }));
  return async (asked) => holdPage(residentPageOf(roll, pageAsked(asked)), "residents", { moreNote: MORE_NOTES.residents });
}, (p) => p.residents, (r) => r.handle);

// ── town { read: "letters" } · queries.mjs § letterListPage over the store's window, then holdPage ──────────────────────────────
// ESTIMATED: 4,000 public letters at Starforge's scale (about ten for each of 399 residents), 40,000 at 10×.
atScale('town { read: "letters" }', 4000, async (n) => async (asked) => {
  const { limit, offset } = pageAsked(asked);
  const rows = Array.from({ length: Math.max(0, Math.min(limit, n - offset)) }, (_, k) => letterRow(offset + k));
  return holdPage(letterListPage({ total: n, rows, limit, offset, asOf: "fixturesha" }), "letters", { shownAlso: ["count"], moreNote: (l, x) => MORE_NOTES.letters(l, x) });
}, (p) => p.letters, (r) => r.id);

// ── town { read: "commits" } · queries.mjs § repoLogCommit and § repoLogPage over the store's window, then holdPage ─────────────
// MEASURED: 28,878 commits in the pinned town clone (git rev-list --count at e9cb5e87e); a ferry commit touches a few files.
atScale('town { read: "commits" }', 28878, async (n) => async (asked) => {
  const { limit, offset } = pageAsked(asked);
  const commits = Array.from({ length: Math.max(0, Math.min(limit, n - offset)) }, (_, k) => {
    const i = offset + k;
    const files = Array.from({ length: 6 }, (_, j) => ({ path: `WHITE_PAGES/${handle(j)}/INBOX/${handle(i % 400)}-2026-12-01-to-${handle(j)}.md`, op: "A" }));
    return repoLogCommit({ sha: String(i).padStart(40, "a"), committed_at: day(i), author: "postmark-ferry[bot]", subject: `ferry: crossing ${i}, 14 letters delivered` }, files, files.length);
  });
  return holdPage(repoLogPage({ total: n, limit, offset }, commits), "commits", { shownAlso: ["count"], moreNote: MORE_NOTES.commits });
}, (p) => p.commits, (c) => c.sha);

// ── town { read: "regions" } · queries.mjs § regionListing and § regionPage, then holdPage ───────────────────────────────────────
// ESTIMATED: 40 founded regions, each with 30 residents (25 listed, the rest counted); 400 at 10×.
atScale('town { read: "regions" }', 40, async (n) => async (asked) => {
  const { limit, offset } = pageAsked(asked);
  const regions = Array.from({ length: Math.max(0, Math.min(limit, n - offset)) }, (_, k) => regionListing({ id: `region-${offset + k}`, name: `The ${offset + k}th Region`,
    json: JSON.stringify({ body: body(offset + k, 400), residents: Array.from({ length: 30 }, (_, j) => handle(j)) }) }));
  return holdPage(regionPage({ total: n, n: limit, start: offset }, regions), "regions", { moreNote: MORE_NOTES.regions });
}, (p) => p.regions, (r) => r.slug);

// ── town { read: "stamps" } (the roster) · queries.mjs § stampsRosterPage, then holdPage with `total` beside `accounts` ────────────
// ESTIMATED: 450 accounts (399 residents and the stake:* escrow rows), 4,500 at 10×.
atScale('town { read: "stamps" }', 450, async (n) => async (asked) => {
  const { limit, offset } = pageAsked(asked);
  const balances = Array.from({ length: Math.max(0, Math.min(limit, n - offset)) }, (_, k) => ({ handle: handle(offset + k), balance: 1000 - k }));
  const r = stampsRosterPage({ minted: 120000, accounts: n, n: limit, start: offset }, balances);
  return holdPage(r, "balances", { total: r.accounts, moreNote: MORE_NOTES.stamps });
}, (p) => p.balances, (b) => b.handle);

// ── town { read: "bulletin" } · queries.mjs § bulletinTeaserOf over the listing (the teaser pages and holds itself) ───────────────
// MEASURED: 34 entries in the pinned town clone's TOWN_BULLETIN.
atScale('town { read: "bulletin" }', 34, async (n) => {
  const listing = Array.from({ length: n }, (_, i) => bulletinListing({ slug: `notice-${String(i).padStart(4, "0")}`,
    json: JSON.stringify({ data: { title: `Release notes: the ${i}th thing`, posted: day(i).slice(0, 10), kind: "news", teaser: body(i, 140) }, body: body(i, 600) }) }));
  return async (asked) => bulletinTeaserOf(listing, pageAsked(asked));
}, (p) => p.entries, (e) => e.slug);

// ── town { read: "search" } · queries.mjs § searchPage, then § searchHeld (Rivet's named exemption: its own per-bucket counts) ─────
// ESTIMATED: 900 letters match a common word at Starforge's scale, 9,000 at 10×; the residents bucket is a fixed ten.
const searchView = (p) => ({ total: p.matches.letters, shown: p.shown.letters, limit: p.limit, offset: p.offset, complete: p.complete, next_offset: p.next_offset, more_note: p.more_note });
atScale('town { read: "search" }', 900, async (n) => async (asked) => {
  const { limit, offset } = pageAsked(asked);
  const letters = Array.from({ length: Math.max(0, Math.min(limit, n - offset)) }, (_, k) => excerpt(letterRow(offset + k)));
  const residents = Array.from({ length: 10 }, (_, i) => ({ handle: handle(i), display: `Resident ${i}` }));
  return searchHeld(searchPage({ q: "lamps", n: limit, start: offset, lettersTotal: n, residentsTotal: 30, residents, letters }));
}, (p) => p.letters, (l) => l.id, { view: searchView });

// ── household { read: "mail" } (inbox) and list_mail · queries.mjs § mailListOf over the store's window, then holdPage ─────────────
// ESTIMATED: 600 letters in a busy resident's inbox, 6,000 at 10×. (The awaiting view is held by asking again; its test is in
// doorstep-bundle.test.mjs § "awaiting is DERIVED FROM THE WHOLE LEDGER, then bounded", over a fixture whose twenty rows pass the budget.)
atScale('household { read: "mail" } (inbox)', 600, async (n) => async (asked) => {
  const { limit, offset } = pageAsked(asked);
  const letters = Array.from({ length: Math.max(0, Math.min(limit, n - offset)) }, (_, k) => excerpt(letterRow(offset + k)));
  return holdPage(mailListOf(handle(1), "inbox", { total: n, limit, offset, letters }), "letters", { moreNote: MORE_NOTES.mailbox });
}, (p) => p.letters, (l) => l.id);

// ── household { read: "mail", view: "correspondents" } · queries.mjs § correspondentsOf over the letter rows, then holdPage ──────────
// ESTIMATED: a resident who has written with 150 others, 1,500 at 10×.
atScale('household { read: "mail", view: "correspondents" }', 150, async (n) => {
  const me = "a-resident-me";
  const rows = Array.from({ length: n }, (_, i) => ({ id: `l-${i}`, from_h: me, to_h: handle(i), date: day(i).slice(0, 10), delivered_at: day(i), multi: null }));
  return async (asked) => holdPage(correspondentsOf(rows, me, pageAsked(asked)), "correspondents", { moreNote: MORE_NOTES.correspondents });
}, (p) => p.correspondents, (c) => c.handle ?? c.with ?? JSON.stringify(c));

// ── world { read: "who" } · world-read-v2.mjs § whoBlock's whole list (its own pager, held) ───────────────────────────────────────
// ESTIMATED: 60 residents within reach of a busy standpoint, 600 at 10×.
import { whoBlock, blockFields } from "../src/world-read-v2.mjs";
atScale('world { read: "who" }', 60, async (n) => {
  const crowd = Array.from({ length: n }, (_, i) => ({ handle: handle(i), distance_m: i * 3, bearing: "north-east", band: "near", moving: i % 4 === 0, carrying: i % 5 }));
  return async (asked) => { const { limit, offset } = blockFields("who", asked); return whoBlock(crowd, new Map(), { nowMs: Date.UTC(2026, 11, 10), whole: { limit, offset } }); };
}, (p) => p.rows, (r) => r.handle);

// ── world { read: "find" } · world-find.mjs § findMarks at the door's default, then holdPage with `total` beside `matches` ──────────
// ESTIMATED: 200 marks match a common word, 2,000 at 10×.
import { findMarks, findMoreNote, FIND_MAX } from "../src/world-find.mjs";
atScale('world { read: "find" }', 200, async (n) => {
  const marks = Array.from({ length: n }, (_, i) => ({ id: `${handle(i % 50)}/the-lamp-post-${i}`, kind: "sited", by: handle(i % 50), at: { x: i, y: -i }, body: body(i, 150) }));
  return async (asked) => {
    const r = findMarks(marks, "lamp", { at: { x: 0, y: 0 }, offset: asked.offset, limit: asked.limit ?? 20 });
    return holdPage(r, "hits", { total: r.matches, moreNote: (left, next) => findMoreNote(left, next, "lamp") });
  };
}, (p) => p.hits, (h) => h.id);
void FIND_MAX;
