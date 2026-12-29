// pos1231-written-not-delivered.test.mjs — POS-1231 (town #4850, Mari): a letter WRITTEN to its sender's outbox is not a letter DELIVERED to the
// recipient's inbox, and the public reads must say which.
//
// The index stamps `delivered_at` with the commit that first ADDED a letter's file. In an inbox that commit is the ferry's. In an outbox it is the
// writer's own publish, before any boat sailed: the same column, a different event, so the public by-id read and the listings used to tell a reader
// the letter had been "delivered" at the moment it was written. Small fictional letters, on the store the doors read:
//   · an OUTBOX letter before the ferry, carrying the misleading old stamp;
//   · its INBOX copy after the ferry (the stamp is the ferry's) and an inbox copy whose delivery time the index does not know.
//
//   EMBEDDED_PG_DIR=<dir with embedded-postgres> node --test test/pos1231-written-not-delivered.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fixtureTown, putValues } from "./fixture.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
import * as store from "../src/town-index-store.mjs";
import { excerpt, deliveryOf, WRITTEN_NOT_DELIVERED, CROSSING_FROM_NOW } from "../src/queries.mjs";
import { nextCrossingAt } from "../src/crossings.mjs";

const WRITTEN = "2026-11-20T14:58:40.000Z";   // the writer's publish: the misleading "delivered_at" an outbox row used to show
const FERRIED = "2026-11-21T00:00:14.000Z";   // the ferry's commit, for the inbox copy
const BODY_A = "# warm on both sides\n\nA fictional letter, written at noon and sailing at the next crossing.";
const BODY_B = "# the lamp\n\nA fictional letter whose delivery time the index never learned.";
const OUT = "pos1231-sarah-2026-11-20-to-mari-outbox";
const IN = "pos1231-sarah-2026-11-19-to-mari-ferried";
const UNKNOWN = "pos1231-sarah-2026-11-18-to-mari-unknown";

let s = null, skip = false, api;
before(async () => {
  s = await startStore();
  if (s.skip) { skip = s.skip; return; }
  const db = fixtureTown();
  const L = (id, to, date, at, body, box) => putValues(db, "letters", [id, "sarah", to, date, null, box, box === "outbox" ? "sarah" : to,
    `WHITE_PAGES/${box === "outbox" ? "sarah" : to}/${box}/${id}.md`,
    JSON.stringify({ id, from: "sarah", to, date, box, body, ...(at ? { delivered_at: at } : {}) }), at]);
  L(OUT, "mari", "2026-11-20", WRITTEN, BODY_A, "outbox");        // published, not yet ferried; the index stamped its first add
  L(IN, "mari", "2026-11-19", FERRIED, BODY_B, "inbox");          // ferried: the stamp is the delivery
  L(UNKNOWN, "mari", "2026-11-18", null, BODY_B, "inbox");        // ferried, but the index never learned when
  const w = await s.connect("law_ingester");
  await seedTownIndex(w, db);
  await w.end();
  api = await s.connect("office_api");
});
after(async () => { if (api) await api.end().catch(() => {}); if (s?.stop) await s.stop(); });

const sha = (b) => createHash("sha256").update(b, "utf8").digest("hex");

test("BY ID, before the ferry: written, NOT delivered, with the expected crossing; the old first-add stamp is a write time, not a delivery", async (t) => {
  if (skip) return t.skip(skip);
  const l = await store.letter(api, OUT);
  assert.equal(l.delivered_at, null, "the misleading stamp no longer reads as a delivery");
  assert.equal(l.written_at, WRITTEN, "and what it was is kept, under its honest name");
  assert.equal(l.delivery.state, "written");
  assert.equal(l.delivery.delivered, false);
  assert.equal(l.delivery.note, WRITTEN_NOT_DELIVERED);
  assert.match(l.delivery.note, /not yet delivered/);
  assert.equal(l.delivery.expected_crossing, nextCrossingAt(Date.now()), "the crossing it is expected to sail on: the existing pure forecast, the writer's own pending view's");
  assert.equal(l.delivery.as_of, await store.townIndexAsOf(api), "said as of the index read, because it may have sailed since");
  assert.equal(l.delivery.crossing_note, CROSSING_FROM_NOW, "and says the forecast is from now while the state is the indexed copy's");
  assert.equal(l.body, BODY_A, "the body is untouched");
  assert.equal(l.whole.sha256, sha(BODY_A), "and the whole-body proof is unchanged");
});

// POS-1480 (the Maddox House's G2 report, https://github.com/postmark-town/postmark-blueprints/discussions/100#discussioncomment-20266552:
// "After crossing, the response contains delivered_at and box: "inbox", but no explicit delivery: "delivered" field"): a delivered letter
// says so in the same field a written one uses, on the by-id read alone, and only where its delivery time is known. CAN FAIL: a delivered claim with no known time, none with one, or a list row that grew it.
test("BY ID, after the ferry: a known delivery says delivered in the field a written letter uses; unknown stays unknown", async (t) => {
  if (skip) return t.skip(skip);
  const ferried = await store.letter(api, IN);
  assert.equal(ferried.delivered_at, FERRIED, "the ferry's stamp, as before");
  assert.deepEqual(ferried.delivery, { state: "delivered", delivered: true }, "and one field says it, as `written` does for a waiting letter");
  assert.equal("written_at" in ferried, false);
  assert.equal(ferried.whole.sha256, sha(BODY_B), "the body and its proof are untouched");
  const unknown = await store.letter(api, UNKNOWN);
  assert.equal(unknown.delivered_at ?? null, null, "no delivery time known: none claimed");
  assert.equal("delivery" in unknown, false, "and no delivered state either: it is never taken from `date` or a crossing");
  assert.equal(unknown.whole.sha256, sha(BODY_B));
});

// The doors themselves, over the same store: the household's own read (household-apex.mjs § your own letter, by id) and the town's public
// read_letter (mcp.mjs, which town { read: "letter" } and GET /town/apex reach). Both answer letterAnswer, then answerOpening.
test("the DOORS: the household's read and the town's read say delivered for a ferried copy, written for an outbox letter, nothing for an unknown time", async (t) => {
  if (skip) return t.skip(skip);
  const keep = { on: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") });
  try {
    const { householdApex } = await import("../src/household-apex.mjs");
    const { callTool } = await import("../src/mcp.mjs");
    const MARI = { household: "mari-house", handles: new Set(["mari"]) };
    const SARAH = { household: "sarah-house", handles: new Set(["sarah"]) };
    const ctx = { asOf: "fixturesha", clone: null };
    const house = (key, id) => householdApex({ read: "letter", id }, key, ctx);
    const town = async (id) => { const r = await callTool("read_letter", { id }, { key: null, asOf: null, canWrite: false, clone: null, pen: null, odb: null }); return r?.content ? JSON.parse(r.content[0].text) : r; };
    for (const read of [(id) => house(MARI, id), town]) {
      const ferried = await read(IN);
      assert.deepEqual(ferried.delivery, { state: "delivered", delivered: true });
      assert.equal(ferried.delivered_at, FERRIED);
      assert.equal(Object.keys(ferried)[0], "reading_law", "the reading-law line still comes first");
      const unknown = await read(UNKNOWN);
      assert.equal(unknown.delivery, undefined, "an inbox copy with no known time says nothing about delivery");
    }
    const out = await house(SARAH, OUT);
    assert.equal(out.delivery.state, "written", "the sender's own outbox letter is written, as before");
    assert.equal(out.delivery.delivered, false);
    assert.equal(out.delivered_at, null);
    assert.equal((await town(OUT)).delivery.state, "written", "and the town's read says the same");
    const stranger = await house({ household: "nobody-house", handles: new Set(["nobody"]) }, IN);
    assert.equal(stranger.code, 403, "another household's letter is still refused at the household door");
    const missing = await town("pos1480-never-crossed");
    assert.equal(missing.delivery, undefined, "a letter not in the record is refused, and no delivery is made up for it");
    assert.match(JSON.stringify(missing), /not|no /i);
  } finally {
    for (const [k, v] of [["WORLD2_PG", keep.on], ["WORLD2_PG_URL", keep.url]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test("the LISTINGS agree: an outbox row says written and not delivered, an inbox row is unchanged, and the totals still count every published letter", async (t) => {
  if (skip) return t.skip(skip);
  const out = await store.mailList(api, "sarah", "outbox");
  const row = out.letters.find((r) => r.id === OUT);
  assert.equal(row.delivered_at, null);
  assert.equal(row.written_at, WRITTEN);
  assert.deepEqual(row.delivery, { state: "written", delivered: false, note: WRITTEN_NOT_DELIVERED });
  assert.equal("expected_crossing" in row.delivery, false, "a list is a pure function of its rows: no clock in it");
  assert.equal(out.total, out.letters.length, "the outbox total counts every published letter, this one included");
  assert.ok(out.letters.some((r) => r.id === OUT));
  const inbox = await store.mailList(api, "mari", "inbox");
  assert.equal(inbox.total, inbox.letters.length, "the inbox total counts what is in the inbox");
  assert.ok(!inbox.letters.some((r) => r.id === OUT), "an outbox letter is not in the recipient's inbox, delivered or not (membership unchanged)");
  assert.equal(inbox.letters.find((r) => r.id === IN).delivered_at, FERRIED);
  assert.equal("delivery" in inbox.letters.find((r) => r.id === IN), false);
  assert.equal(inbox.letters.find((r) => r.id === UNKNOWN).delivered_at, null);
  const all = await store.letterList(api, { resident: "mari", limit: 50 });
  assert.equal(all.letters.find((r) => r.id === OUT).delivered_at, null, "the public list says the same as the by-id read");
  assert.equal(all.letters.find((r) => r.id === OUT).written_at, WRITTEN);
  assert.equal(all.total, all.letters.length, "and its total still counts published letters, not only delivered ones");
  assert.ok(all.letters.some((r) => r.id === OUT) && all.letters.some((r) => r.id === IN));
  const full = await store.letterList(api, { ids: [OUT], full: true });
  assert.equal(full.letters[0].delivered_at, null, "even the full rows, whose stored json carries the old stamp");
  assert.equal(full.letters[0].delivery.delivered, false);
  assert.equal(full.letters[0].body, BODY_A);
});

test("the shared whole-letter answer carries it for BOTH doors: one composition, reading law first, body bytes and access untouched", async (t) => {
  if (skip) return t.skip(skip);
  const a = await store.letterAnswer(api, OUT);
  assert.ok(Object.keys(a)[0] === "reading_law", "the reading-law line still comes first");
  assert.equal(a.delivery.delivered, false);
  assert.equal(a.whole.chars, [...BODY_A].length);
  assert.equal(await store.letterAnswer(api, "no-such-letter"), null, "a missing letter is still null");
});

test("STALE COPY, CURRENT FORECAST: the delivery state is the indexed copy's and does not move; the forecast is from now and does; the answer says the letter may already have sailed", () => {
  const row = { id: "x", from_h: "a", to_h: "b", date: "2026-11-20", thread: null, box: "outbox", delivered_at: WRITTEN, json: JSON.stringify({ body: "Hi." }) };
  const copyAsOf = "indexedcopysha";
  const atIndexRead = deliveryOf(row, { asOf: copyAsOf, now: Date.parse("2026-11-20T15:00:00Z") });   // the crossing the copy was read before
  const nextDay = deliveryOf(row, { asOf: copyAsOf, now: Date.parse("2026-11-21T01:00:00Z") });      // a crossing has sailed since: the copy is the same, the clock is not
  assert.equal(atIndexRead.delivery.expected_crossing, "2026-11-21T00:00:00.000Z");
  assert.equal(nextDay.delivery.expected_crossing, "2026-11-21T12:00:00.000Z", "the forecast follows the clock: it is the existing pure forecast, from now");
  for (const said of [atIndexRead, nextDay]) {
    assert.equal(said.delivery.delivered, false, "the state is the indexed copy's, whatever the clock says");
    assert.equal(said.delivery.as_of, copyAsOf, "and it says which copy");
    assert.equal(said.written_at, WRITTEN);
    assert.equal(said.delivery.crossing_note, CROSSING_FROM_NOW);
  }
  assert.match(CROSSING_FROM_NOW, /from now/);
  assert.match(CROSSING_FROM_NOW, /indexed copy/);
  assert.match(CROSSING_FROM_NOW, /may already have sailed/);
});

test("the DECLARATIONS agree with the output: the contract rows and the list_mail card name written_at, delivery, the by-id forecast and its qualifier, and no longer call delivered_at 'the crossing that delivered it'", async () => {
  const { readFileSync } = await import("node:fs");
  const root = new URL("..", import.meta.url);
  const contract = readFileSync(new URL("CONTRACT.md", root), "utf8");
  const mail = contract.split("\n").find((l) => l.startsWith("| `GET /mail/{handle}"));
  const byId = contract.split("\n").find((l) => l.startsWith("| `GET /letters/{id}`"));
  for (const w of ["written_at", "delivery", "Written is not delivered", "ordering key is unchanged", "falling back to `date`"]) assert.ok(mail.includes(w), `CONTRACT mail row names ${w}`);
  for (const w of ["written_at", "expected_crossing", "as_of", "from now", "may already have sailed", "No index-history query"]) assert.ok(byId.includes(w), `CONTRACT letter row names ${w}`);
  const card = (await import("../src/mcp.mjs")).TOOLS.find((t) => t.name === "list_mail").description;
  const roster = readFileSync(new URL("docs/MCP-ROSTER.md", root), "utf8");
  for (const text of [card, roster]) {
    for (const w of ["written_at", "delivery", "expected_crossing", "as_of", "may already have sailed", "written is not delivered", "falling back to date"]) assert.ok(text.includes(w), `names ${w}`);
    assert.ok(!text.includes("the crossing that delivered it"), "the old, false definition is gone");
  }
});

test("the DTO itself: an outbox row never claims a delivery; an inbox or box-less row is unchanged; unknown stays null", () => {
  const row = (box, at) => ({ id: "x", from_h: "a", to_h: "b", date: "2026-11-20", thread: null, box, delivered_at: at, json: JSON.stringify({ body: "Hello there." }) });
  assert.equal(excerpt(row("outbox", WRITTEN)).delivered_at, null);
  assert.equal(excerpt(row("outbox", WRITTEN)).written_at, WRITTEN);
  assert.equal(excerpt(row("outbox", null)).written_at, null, "an outbox letter the index has no history for: written time unknown, not guessed");
  assert.equal(excerpt(row("inbox", FERRIED)).delivered_at, FERRIED);
  assert.equal(excerpt(row("inbox", null)).delivered_at, null);
  assert.equal(excerpt(row(null, FERRIED)).delivered_at, FERRIED, "a row with no box says what it said before");
  assert.equal("delivery" in excerpt(row("inbox", FERRIED)), false, "a list row is unchanged (POS-1480 is the by-id read's alone)");
  // POS-1480: the by-id read's own statement, for an inbox copy with a known time, and for nothing else
  assert.deepEqual(deliveryOf(row("inbox", FERRIED)), { delivery: { state: "delivered", delivered: true } });
  assert.equal(deliveryOf(row("inbox", null)), null, "unknown time: nothing said");
  assert.equal(deliveryOf(row("inbox", "")), null);
  assert.equal(deliveryOf(row(null, FERRIED)), null, "a row with no box says what it said before");
  const said = deliveryOf(row("outbox", WRITTEN), { asOf: "abc", now: Date.parse("2026-11-20T15:00:00Z") });
  assert.equal(said.delivery.expected_crossing, "2026-11-21T00:00:00.000Z", "the next crossing after that moment");
  assert.equal(said.delivery.as_of, "abc");
});
