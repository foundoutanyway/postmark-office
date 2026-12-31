// pos-1880-unsailed-letter-reads.test.mjs — a letter still in its writer's outbox has not sailed, so no read counts it as delivered (POS-1880).
//
//   node --test test/pos-1880-unsailed-letter-reads.test.mjs
//
// The index stamps `delivered_at` with the commit that first added a letter's file: for an inbox copy the ferry's delivery, for a letter still in its
// writer's outbox the writer's own publication (queries.mjs § WRITTEN IS NOT DELIVERED). Five store reads counted every row with the stamp set, so a
// letter that had not sailed stood in the town feed as "X wrote to Y", and in the pair, the correspondents, the day and the household glance.
//
// One store, seeded through the real ingest's rows (office-under-test.mjs § indexStore): letters that sailed (an inbox copy, one to several), an older
// letter with no box, letters waiting in an outbox with their publication stamp (to one, to several, and the house's own), and one that never arrived.
//   1. each of the five reads, every branch: the outbox rows are not delivered, and the rest are as they were;
//   2. what each read's door makes of it: the feed's page and its cut, the pair's counts, the day's received and sent, the closer read's correspondents,
//      and the glance's letters to answer;
//   3. the halves that are about writing keep the outbox letter: the day's sent, and the house's written letters in the glance's window.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { storeIndexPooled } from "../src/town-index-store.mjs";
import { realSources } from "../src/town-feed-sources.mjs";
import { pairRead } from "../src/pair-read.mjs";
import { dayRead } from "../src/resident-day.mjs";
import { householdApex } from "../src/household-apex.mjs";
import { unansweredOf } from "../src/household-read-v2.mjs";
import { __setPoolForTest } from "../src/world2-acts.mjs";
import { poolFromClone, RECORD_ON } from "./registry-pool-stub.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { putValues, emptyTown } from "./fixture.mjs";

const DAY = "2026-09-25";
const NOW = Date.parse("2026-09-27T06:00:00Z");
const HOUSE = "fixture-house";
const AS_OF = "unsailed0000000000000000000000000000000";

const db = emptyTown();
putValues(db, "meta", ["as_of", AS_OF]);
putValues(db, "meta", ["town_path", "fixture"]);
putValues(db, "meta", ["hydrated_counts", JSON.stringify({})]);
for (const h of ["r000", "r001", "r-stranger", "r-far", "r-quiet"])
  putValues(db, "residents", [h, JSON.stringify({ handle: h, is_office: false, address: { data: { since: "2026-01-01" } }, window_state: { sections: [] } })]);
// (id, from, to, date, thread, box, owner, path, json, delivered_at): `at` is the hour of DAY the stamp says, null for none
const letter = (id, from, to, box, at, { day = DAY, toList = null } = {}) => {
  const owner = box === "outbox" ? from : to;
  putValues(db, "letters", [id, from, to, day, null, box, owner, `WHITE_PAGES/${owner}/${box ?? "inbox"}/${id}.md`,
    JSON.stringify({ id, from, to, date: day, body: `# ${id}`, ...(toList ? { toList } : {}) }), at == null ? null : `${day}T${at}:00:00.000Z`]);
};
letter("sailed", "r-stranger", "r000", "inbox", "12");                                          // the ferry's
letter("no-box", "r-stranger", "r001", null, "13");                                             // an older row with no box: counted by its stamp, as always
letter("unsailed", "r-far", "r000", "outbox", "14");                                            // published, waiting for the crossing
letter("unsailed-several", "r-far", "r-stranger", "outbox", "15", { toList: ["r-stranger", "r001"] });
letter("sailed-several", "r-stranger", "r-far", "inbox", "16", { toList: ["r-far", "r001"] });
letter("house-unsailed", "r000", "r-quiet", "outbox", "17");                                    // the house's own, written today, not sailed
letter("never", "r001", "r-stranger", "inbox", null, { day: "2026-09-24" });                      // never arrived: no stamp at all
const OUTBOX = ["unsailed", "unsailed-several", "house-unsailed"];

const IX = await indexStore(db, { db: "pos_1880_unsailed" });
const IX_RESTORE = await IX.useInProcess();
const ix = storeIndexPooled(null);
const scratch = tempDir("pos-1880-");
mkdirSync(join(scratch, "tools"), { recursive: true });
writeFileSync(join(scratch, "tools", "households.json"), JSON.stringify({ households: {
  [HOUSE]: { name: "Fixture", human: "FIX", accounts: [{ login: "fixture", id: 1 }], residents: ["r000", "r001"] },
} }));
__setPoolForTest(poolFromClone(scratch));
const keep = { on: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
process.env.WORLD2_PG = RECORD_ON.WORLD2_PG;
process.env.WORLD2_PG_URL = RECORD_ON.WORLD2_PG_URL;
after(async () => {
  __setPoolForTest(null);
  if (keep.on === undefined) delete process.env.WORLD2_PG; else process.env.WORLD2_PG = keep.on;
  if (keep.url === undefined) delete process.env.WORLD2_PG_URL; else process.env.WORLD2_PG_URL = keep.url;
  await IX_RESTORE(); await IX.stop();
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const ids = (rows) => rows.map((r) => r.id).sort();
const noneOf = (rows, what) => assert.deepEqual(ids(rows).filter((id) => OUTBOX.includes(id)), [], `${what}: a letter that has not sailed is not delivered`);

test("1 · the town feed: an outbox letter is not a letter that crossed, and the page and its cut count only the ones that did", async () => {
  const whole = await ix.lettersDeliveredFeed({ sinceIso: "2026-09-01", limit: 100 });
  assert.deepEqual(whole.rows.map((r) => r.id), ["sailed-several", "no-box", "sailed"], "newest first: the two that sailed, and the row with no box");
  assert.equal(whole.cut, false);
  // a page of two is cut by the third that crossed, not by a letter waiting to sail; read on from its position, the third is the last
  const feed = realSources({ ix, nowMs: NOW });
  const page = await feed.letter({ since: "2026-09-01", before: null, resume: null, cap: 2 });
  assert.deepEqual([page.rows.map((r) => r.id), page.cut], [["sailed-several", "no-box"], true]);
  assert.deepEqual(page.rows.map((r) => r.title), ["r-stranger wrote to r-far", "r-stranger wrote to r001"]);
  const last = page.rows.at(-1);
  const on = await feed.letter({ since: "2026-09-01", before: null, resume: { at: last.at, afterId: last.id, exclusive: false }, cap: 2 });
  assert.deepEqual([on.rows.map((r) => r.id), on.cut], [["sailed"], false]);
  noneOf([...whole.rows, ...page.rows, ...on.rows], "the feed");
});

test("2 · lettersAround: by the indexes and by the scan of letters to several, and the closer read's correspondents through the household door", async () => {
  assert.deepEqual(ids(await ix.lettersAround(["r000", "r001"], "2026-09-01")), ["no-box", "sailed"], "to and from the house, by the indexes");
  const many = await ix.lettersAround(["r000", "r001"], "2026-09-01", { multi: true, multiSinceDay: "2026-09-01" });
  assert.deepEqual(ids(many), ["no-box", "sailed", "sailed-several"], "and the scan finds the one to several that sailed, not the one waiting");
  const closer = await householdApex({ read: "closer", household: HOUSE, days: "all" }, null, { clone: scratch, asOf: AS_OF, nowMs: NOW });
  assert.equal(closer.error, undefined, JSON.stringify(closer).slice(0, 400));
  // r-far shares one letter that sailed with r001 (they were both its recipients), so r-far is there by that letter alone; r-quiet's only letter waits
  assert.deepEqual(closer.rows.map((r) => [r.with, r.letters]), [["r-stranger", 3], ["r-far", 1]], JSON.stringify(closer.rows));
  assert.equal(closer.total, 2);
});

test("3 · lettersBetween, and the pair read's counts: one to one and one to several, either way", async () => {
  assert.deepEqual(ids(await ix.lettersBetween("r-far", "r000")), [], "r-far's letter to r000 is waiting");
  assert.deepEqual(ids(await ix.lettersBetween("r000", "r-quiet")), [], "and so is the house's to r-quiet");
  assert.deepEqual(ids(await ix.lettersBetween("r-stranger", "r001")), ["no-box", "sailed-several"], "the row with no box, and a letter to several by its toList");
  assert.deepEqual(ids(await ix.lettersBetween("r-far", "r001")), [], "a letter to several still in its outbox");
  const waiting = await pairRead({ a: "r-far", b: "r000" }, { ix });
  assert.equal(waiting.error, undefined, JSON.stringify(waiting).slice(0, 300));
  assert.deepEqual([waiting.letters, waiting.first, waiting.latest?.a_to_b ?? null], [{ a_to_b: 0, b_to_a: 0 }, null, null]);
  const sailed = await pairRead({ a: "r-stranger", b: "r001" }, { ix });
  assert.deepEqual(sailed.letters, { a_to_b: 2, b_to_a: 0 }, "control: the ones that crossed are counted (the one that never arrived is not)");
});

test("4 · lettersOfDay: received by the column and by the toList, and sent whether it sailed or not; the day read says the same", async () => {
  const mine = await ix.lettersOfDay("r000", DAY);
  assert.deepEqual([ids(mine.received), ids(mine.sent)], [["sailed"], ["house-unsailed"]], "the sent half is the letters written that day, sailed or not");
  const several = await ix.lettersOfDay("r001", DAY);
  assert.deepEqual(ids(several.received), ["no-box", "sailed-several"], "the letter to several still in its outbox is not received");
  const stranger = await ix.lettersOfDay("r-stranger", DAY);
  assert.deepEqual(ids(stranger.received), [], "nor by its first recipient");
  const day = await dayRead({ handle: "r000", date: DAY }, { ix, nowMs: NOW });
  assert.equal(day.error, undefined, JSON.stringify(day).slice(0, 300));
  assert.deepEqual(JSON.stringify(day).includes('"unsailed"'), false, "the day read never names r-far's letter as received");
});

test("5 · mailWindow: the delivered half leaves the outbox letter out, the house's written half keeps its own, and the glance's to_answer agrees", async () => {
  const window = await ix.mailWindow(["r000", "r001"], ["r000", "r001"], "2026-09-01");
  assert.deepEqual(ids(window), ["house-unsailed", "never", "no-box", "sailed"], "delivered to the house, and everything the house wrote");
  // the glance's count, from this read as the door composes it (household-apex.mjs § the glance: mailWindow, then unansweredOf)
  assert.equal(unansweredOf(window, { mine: new Set(["r000", "r001"]), house: ["r000", "r001"] }), 2, "sailed and no-box are owed an answer; the letter waiting to sail is not yet");
  const glance = await householdApex({ read_shape: "v2" }, { household: HOUSE, handles: new Set(["r000", "r001"]) }, { clone: scratch, asOf: AS_OF, nowMs: NOW });
  assert.equal(glance.error, undefined, JSON.stringify(glance).slice(0, 400));
  assert.equal(glance.mail?.to_answer, 2, JSON.stringify(glance.mail));
});
