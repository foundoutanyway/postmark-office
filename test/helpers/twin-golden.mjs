// twin-golden.mjs — the office.db twins' answers, frozen (POS-656).
//
// Until POS-656 these suites held each store reader, and each door switched to
// the store, equal to its office.db twin asked alike over one fixture town.
// office.db is gone, so the twins' answers were recorded once, in the last tree
// that had both (train/2026-w43 at 941a0ed40; the PR names the run), over the
// same fixture rows, and the suites hold the store to that record:
// test/golden/office-db-twins/<suite>.json, each label mapped to the twin's
// answer as the suite compared it (a door's status and bytes, or a reader's
// JSON). A label the record lacks fails by name, so a renamed ask cannot pass
// quietly against nothing.
//
// TWIN_GOLDEN_RECORD=<dir> is how the record was made: the base tree's suites,
// patched to call `record` with each twin answer, wrote <dir>/<suite>.json.
// No suite in this tree records.

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MARKS_LIST, MARKS_KEY, JUDGED_ON_LEDGER, JUDGED_ON_COPY } from "../../src/doorstep-stakes.mjs"; // POS-1545: the exact values withoutStakesClarity sets aside
import { STAKES_LIST } from "../../src/household-stakes.mjs";

// The town's day, as the town's own townDay() counts it (America/New_York unless TOWN_TZ).
const townDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TOWN_TZ ?? "America/New_York" }).format(new Date());

// Fields that are the live clock, not the index: the next boat, the crossing a
// copy has caught up to as of now, when a standing letter is expected to sail,
// the crossings an outcomes read spans, the next settlement and when a stake
// catches up to it, and when the world-write budget resets.
const LIVE = new Set(["next_crossing", "copy", "expected_crossing", "since_crossing", "through_crossing",
  "next_settlement", "catches_up_at", "resets_at"]);

/**
 * An answer as the record keeps it: its JSON text with the live clock taken
 * out, so the record holds on any day. The LIVE fields go, and the town's day,
 * wherever an answer states it (`today.day`, a quest row's day) or mints it
 * into a letter id, reads "<today>". JSON carried as text (an MCP result's
 * content) is opened, so its clock goes too. A failed command's own words
 * (git's, inside an "unreadable" note, with the test's temp path in them) and a
 * checkout's line endings differ by machine and by run: the first reads
 * "(<a command failed>)", CRLF reads LF, and a hung pane's file size (the
 * checkout's bytes) is left out. Every other byte stays, key order included.
 */
export function steady(value, { today = townDay() } = {}) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (text === undefined) return "undefined";
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === "string" && /^\s*[{[]/.test(v)) { try { return { "<json>": walk(JSON.parse(v)) }; } catch { /* prose that starts with a bracket */ } }
    if (typeof v === "string" && v.includes("(Command failed: ")) return v.replace(/\(Command failed: [\s\S]*$/, "(<a command failed>)");
    if (typeof v === "string") {
      // a checkout's line endings are the machine's (git's autocrlf on Windows), not the office's
      // and a hung pane's size in the checkout (queries.mjs § the window's note) is the checkout's
      const s = v.replace(/\r\n/g, "\n").replace(/\b\d+ bytes at (WHITE_PAGES\/[^ ]+\/WINDOW\/window\.html)/g, "<n> bytes at $1");
      return s === today ? "<today>" : s.split(`-${today}-to-`).join("-<today>-to-");
    }
    if (!v || typeof v !== "object") return v;
    const out = {};
    // a hung pane's `bytes` is its file's size in this checkout, line endings and all
    const checkout = (k) => k === "bytes" && Object.hasOwn(v, "hung");
    for (const [k, x] of Object.entries(v)) if (!LIVE.has(k) && !checkout(k)) out[k] = walk(x);
    return out;
  };
  try { return JSON.stringify(walk(JSON.parse(text))); } catch { return text.split(today).join("<today>"); }
}

// The doorstep's `holds` block, as the record kept it: the doors ship dark (chests-candy.mjs); this removal goes when LOGOS v2's doors open.
const DARK_HOLDS = /"holds":\{"serves":"world\.holdings","args":\{"handle":"[a-z0-9-]+"\},"unavailable":"[^"]*"\},/g;

/** The record's text with the dark doors' `holds` taken out. A strip that removes nothing is stale, and fails by name. */
export function withoutHolds(label, text) {
  const out = text.replace(DARK_HOLDS, "");
  if (out === text) throw new Error(`${label}: the record holds no doorstep holds block, so this strip is stale`);
  return out;
}

// ── THE PAGING ENVELOPE, OWNED BY POS-732 (2026-12-10) ─────────────────────────────────────────────────────────────────────
// POS-732 gave the agent's doors one paging envelope (Rivet's Settled): the five fields on every page, the default page 20, and the
// page held under the cap. The record was made before, so a twin of a conformed read differs from it in that envelope and in
// nothing else. `unpaged` takes the envelope out of every object that carries one (an object with `complete`), on both sides, and
// what is left (every row, every count of its own, every note) must still be the record's, byte for byte. A strip that finds no
// envelope on either side is a strip on a read POS-732 did not touch, and fails by name.
export const PAGING_ENVELOPE = Object.freeze(["total", "shown", "limit", "offset", "complete", "next_offset", "more_note", "more"]);
export function unpaged(label, text) {
  let found = false;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const paged = Object.hasOwn(v, "complete");
    if (paged) found = true;
    return Object.fromEntries(Object.entries(v).filter(([k]) => !(paged && PAGING_ENVELOPE.includes(k))).map(([k, x]) => [k, walk(x)]));
  };
  const out = JSON.stringify(walk(JSON.parse(text)));
  return { out, found };
}

// A POT'S STAKERS, CAPPED WITH A COUNT (POS-732; Darko, 2026-12-10, POS-1524/a: "a nested list is capped at 20 with a count"). The
// board's escrow (queries.mjs § potBoardOf), and the fund read's pot rows, now carry `stakers_total` (and `stakers_shown`, and
// `stakers_note` when cut) beside `stakers`, and the escrow's teach sentence says the list is the biggest 20. The record's pots have
// fewer than 20 stakers, so the list itself is unchanged; this takes the count keys out of every object with a `stakers` list on the
// LIVE side, and words the teach sentence back to the record's. Every other key and word stays to be compared. A strip that finds
// no staker list is stale.
export const ESCROW_TEACH_RECORDED = "(biggest first; the sum of the list IS `staked`, and a resident";
export const ESCROW_TEACH_NOW = "(biggest first, the biggest 20, with `stakers_total` counting every one; `staked` is the sum of every staker, listed or not, and a resident";
export function withoutStakerCount(label, text) {
  let found = 0;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === "string") return v.split(ESCROW_TEACH_NOW).join(ESCROW_TEACH_RECORDED);
    if (!v || typeof v !== "object") return v;
    const listed = Array.isArray(v.stakers);
    if (listed) found++;
    return Object.fromEntries(Object.entries(v).filter(([k]) => !(listed && ["stakers_total", "stakers_shown", "stakers_note"].includes(k))).map(([k, x]) => [k, walk(x)]));
  };
  return { out: JSON.stringify(walk(JSON.parse(text))), found };
}

// A POT'S PERIOD (POS-1946). The board's pots (queries.mjs § potBoardOf), and one pot's whole entry on the fund read, now carry
// `period` (how far the pot is from its goal in the goal's own period, funding.mjs § potPeriodOf), and the fund entry its
// `lifetime_received_usd`, beside everything the record carried. This takes exactly those two keys out of every pot on the LIVE
// side (an object with `period` and a receipt or gift list); every other key stays to be compared. A strip that finds no pot is stale.
export function withoutPeriod(label, text) {
  let found = 0;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const pot = Object.hasOwn(v, "period") && (Object.hasOwn(v, "receipts") || Object.hasOwn(v, "gifts"));
    if (pot) found++;
    return Object.fromEntries(Object.entries(v).filter(([k]) => !(pot && ["period", "lifetime_received_usd"].includes(k))).map(([k, x]) => [k, walk(x)]));
  };
  return { out: JSON.stringify(walk(JSON.parse(text))), found };
}

// A DELIVERED LETTER SAYS SO (POS-1480). The by-id letter read (town-index-store.mjs § letter, through queries.mjs § deliveryOf) now adds
// `delivery: { state: "delivered", delivered: true }` to an inbox copy whose delivery time is known; the record predates it. This takes
// exactly that value out of exactly those letters on the LIVE side (an object with `box: "inbox"` and a non-empty `delivered_at`); a `delivery`
// of any other value, or on any other object, stays to be compared. `found` counts the letters it touched, so a stale strip shows.
export function withoutDeliveredState(label, text) {
  let found = 0;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const said = v.box === "inbox" && typeof v.delivered_at === "string" && v.delivered_at && v.delivery && Object.keys(v.delivery).length === 2
      && v.delivery.state === "delivered" && v.delivery.delivered === true;
    if (said) found++;
    return Object.fromEntries(Object.entries(v).filter(([k]) => !(said && k === "delivery")).map(([k, x]) => [k, walk(x)]));
  };
  try { return { out: JSON.stringify(walk(JSON.parse(text))), found }; } catch { return { out: text, found }; }
}

// THE STAKES READ SAYS WHICH LIST IS WHICH (POS-1545). The stakes answer (doorstep-stakes.mjs § stakesFor), and so the doorstep's stakes
// segment, now carries `judged_on`, `list` and (outside the connector skin) `key`; each of its mark rows `why`, and `registered` beside a null
// class, `escrow_yours` beside stamps and `escrow_now_yours` beside `escrow_now`; `allocation` its `list`; and the connector skin's `abridged`
// says it drops the rows' `key` too. The record predates all of it. This takes exactly those keys out of a stakes answer on the LIVE side (an
// object that `serves` household.stakes, or one carrying `later_stakes` and `rows`) and out of its rows (an object with a `mark` and an
// `at_risk`), each only where and as the producer writes it: a name, a key or `judged_on` only at its own value, `registered` only beside
// `class: null`, `escrow_yours` only beside a positive `escrow`, `escrow_now_yours` only beside a positive `escrow_now`. The record's sentence
// is put back in the answer's own `abridged` and nowhere else. Every other key and value stays to be compared. `found` counts the answers.
export const STAKES_ABRIDGED_NOW = "and `later_stakes` and the rows' `key` with them.";
export const STAKES_ABRIDGED_RECORDED = "and `later_stakes` with them.";
export function withoutStakesClarity(label, text) {
  let found = 0;
  const positive = (n) => typeof n === "number" && n > 0;
  const said = (o, k, values) => Object.hasOwn(o, k) && values.some((x) => Object.is(x, o[k]));
  const walk = (v, inStakes = false) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, inStakes));
    if (!v || typeof v !== "object") return v;
    const answer = v.serves === "household.stakes" || (Object.hasOwn(v, "later_stakes") && Array.isArray(v.rows));
    const row = inStakes && typeof v.mark === "string" && Object.hasOwn(v, "at_risk");
    const allocation = inStakes && Object.hasOwn(v, "key") && Object.hasOwn(v, "ledger_staked");
    if (answer) found++;
    const drop = new Set();
    if (answer) {
      if (said(v, "judged_on", [null, JUDGED_ON_LEDGER, JUDGED_ON_COPY])) drop.add("judged_on");
      if (said(v, "list", [MARKS_LIST])) drop.add("list");
      if (said(v, "key", [MARKS_KEY])) drop.add("key");
    } else if (row) {
      if (v.class === null && said(v, "registered", [true, false, null])) drop.add("registered");
      if (Object.hasOwn(v, "why") && (v.why === null || typeof v.why === "string")) drop.add("why");
      if (positive(v.escrow) && Object.hasOwn(v, "escrow_yours")) drop.add("escrow_yours");
      if (positive(v.escrow_now) && Object.hasOwn(v, "escrow_now_yours")) drop.add("escrow_now_yours");
    } else if (allocation && said(v, "list", [STAKES_LIST])) drop.add("list");
    return Object.fromEntries(Object.entries(v).filter(([k]) => !drop.has(k)).map(([k, x]) => [k,
      answer && k === "abridged" && typeof x === "string" ? x.split(STAKES_ABRIDGED_NOW).join(STAKES_ABRIDGED_RECORDED) : walk(x, inStakes || answer)]));
  };
  try { return { out: JSON.stringify(walk(JSON.parse(text))), found }; } catch { return { out: text, found }; }
}

// THE BULLETIN TEASER'S TWO NEW KEYS (POS-732, 2026-12-10). The teaser (queries.mjs § bulletinTeaserOf), and so the doorstep's
// bulletin segment, which IS that read at limit 3, now carries `limit` always and `offset` always; the record carried no `limit`, and
// `offset` only past the first page. This takes exactly those out of every teaser on the LIVE side (an object with `entries` and
// `complete`): `limit`, and `offset` where it is 0. Every other key stays to be compared. A strip that finds no teaser is stale.
export function withoutTeaserPager(label, text) {
  let found = 0;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const teaser = Array.isArray(v.entries) && Object.hasOwn(v, "complete") && Object.hasOwn(v, "limit");
    if (teaser) found++;
    return Object.fromEntries(Object.entries(v)
      .filter(([k, x]) => !(teaser && (k === "limit" || (k === "offset" && x === 0))))
      .map(([k, x]) => [k, walk(x)]));
  };
  const out = JSON.stringify(walk(JSON.parse(text)));
  if (!found) throw new Error(`${label}: the live answer carries no bulletin teaser with a limit, so this strip is stale`);
  return out;
}

export function twinGolden(suite) {
  const recording = process.env.TWIN_GOLDEN_RECORD;
  const taken = {};
  if (recording) process.on("exit", () => writeFileSync(join(recording, `${suite}.json`), JSON.stringify(taken, null, 1) + "\n"));
  let book = null;
  const read = () => (book ??= JSON.parse(readFileSync(new URL(`../golden/office-db-twins/${suite}.json`, import.meta.url), "utf8")));
  // read back through `steady` too, so the record and a new answer are held to one rule
  // `dark: true` reads the record as the dark doors answer it (withoutHolds): the RECORD side only, never a live answer
  const of = (label, { dark = false } = {}) => {
    const b = read();
    if (!Object.hasOwn(b, label)) throw new Error(`${suite}: no recorded twin answer for "${label}" (test/golden/office-db-twins/${suite}.json)`);
    return dark ? withoutHolds(label, steady(b[label])) : steady(b[label]);
  };
  return {
    /** The base tree's side: keep the twin's answer under its label. A label asked twice must answer alike. */
    record(label, value) {
      const v = steady(value);
      if (Object.hasOwn(taken, label) && taken[label] !== v) throw new Error(`${suite}: "${label}" was recorded twice with different answers`);
      taken[label] = v;
      return value;
    },
    /** The base tree's side, for a door: its status and bytes. */
    async recordResponse(label, response) {
      const body = await response.text();
      this.record(label, { status: response.status, body: steady(body) });
      return new Response(body, { status: response.status, headers: response.headers });
    },
    /** The twin's recorded answer for `label`, as `steady` keeps it. */
    of,
    /** This answer is the twin's, as recorded. */
    equal(label, value, message = label) { assert.equal(steady(value), of(label), message); },
    /** This answer is the twin's but for POS-732's paging envelope (unpaged, above), which the live side must carry. */
    equalUnpaged(label, value, message = label) {
      const live = unpaged(label, steady(value));
      assert.ok(live.found, `${label}: the live answer carries no paging envelope, so this strip is stale`);
      assert.equal(live.out, unpaged(label, of(label)).out, message);
    },
    /** This door's answer is the twin's: the same status and the same bytes. */
    async equalResponse(label, response, message = label) {
      const body = await response.text();
      assert.equal(steady({ status: response.status, body: steady(body) }), of(label), message);
      return body;
    },
  };
}
