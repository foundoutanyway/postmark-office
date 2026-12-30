// stamp-acts-unconfirmed.test.mjs — EVERY STAMP ACT WHOSE LANDING COULD NOT BE LEARNED SAYS SO, AND NAMES WHERE TO LOOK (POS-2046).
//
//   node --test --test-timeout=240000 test/stamp-acts-unconfirmed.test.mjs
//
// LAW (POS-2046): "after a timed-out push the resident reads what is really known." The words are Wright's (30 December 2026), held here
// whole. Each act runs through its own exec (test/helpers/stamp-act-town.mjs): the remote takes the push, its answer never arrives, and
// no fetch works after it. So the line IS on the town, the office cannot know it, and the answer must claim neither.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTS, stampActs } from "./helpers/stamp-act-town.mjs";
import { decodeCursor } from "../src/read-grammar.mjs";
import { LOOKBACK_MS, wentRows } from "../src/household-read-v2.mjs";
import { stampLinesSince } from "../src/town-index-store.mjs";

const act = stampActs("stamp_acts_unconfirmed");
const TAKEN = "The town may have taken this, but the office couldn't confirm it in time.";
const FIRST = `${TAKEN} It may or may not be on the town's record. Don't make it again yet: if it did land, that would do it twice. Wait about half an hour, then `;
const BOAT = "once the next boat has come in, it's safe to";
const PAYMENT = "This payment may or may not be recorded yet. The payment itself is untouched. Ask again with the same transaction: it's recorded once, however many times you ask.";
const WENT = /household \{ read: "stamps", args: \{ view: "went", since: "(c1\.\d+\.\d+\.)" \} \}/;

// Each act's whole answer, `went` standing for the call that lists the stamps that left the house. What came home, or was made for somebody
// else, is read elsewhere; a stake taken back is done when it is GONE from its read; and three acts have a second half in the office's record.
const found = (read) => `${FIRST}look for it in ${read}. If it's there, it's done. If it still isn't there ${BOAT} make again.`;
const back = (read) => `${FIRST}look at the stake itself: ${read}. If your stake there is gone, or smaller by what you took back, it's done. If it still stands as before ${BOAT} take it back again.`;
const SAID = {
  pot: found, room: found, mark: found, post: found,
  gift: () => found('town { read: "stamps", args: { handle: "ana" } }'),
  markBack: () => back('world { read: "stake", args: { mark: "bo/lamp" } }'),
  postBack: () => back('town { read: "stake", args: { mark: "ana/an-idea" } }'),
  vote: (went) => `${FIRST}look for it in town { read: "votes", args: { topic: "the-lantern-vote" } }, and for its stamps in ${went}. If it's there, it's done. If the stamps moved but your vote isn't there, don't vote again: write to the Postmaster. If it still isn't there ${BOAT} make again.`,
  host: (went) => `${FIRST}look for it in town { read: "calendar", args: { event: "wright/an-evening" } }, and for its stamps in ${went}. If it's there, it's done. If the stamps moved but the event isn't there, don't host it again: write to the Postmaster. If it still isn't there ${BOAT} make again.`,
  cancel: () => `${FIRST}look at the event itself in town { read: "calendar", args: { event: "wright/a-cancelled-evening" } }, and for its stamps in household { read: "stamps" }. If it's gone or marked cancelled, it's done. If the stamps moved but the event still stands, don't cancel it again: write to the Postmaster. If it still stands as before ${BOAT} cancel it again.`,
  payment: () => PAYMENT,
};
/** The acts whose answer names "went": it is opened, and must list them. */
const IN_WENT = ["pot", "room", "mark", "post", "vote", "host"];

test("every act of the fixture has its words here", () => assert.deepEqual(Object.keys(SAID).sort(), Object.keys(ACTS).sort()));

for (const [key, words] of Object.entries(SAID)) test(`${key}: claims neither, in Wright's words, and looks where the act shows`, async (t) => {
  const r = await act(t, { ...ACTS[key], answer: "lost" });
  if (!r) return;
  assert.equal(r.status, 0, `an answer, not a trip: ${r.stderr.slice(-600)}`);
  const e = r.answer?.error;
  assert.equal(e?.code, 503, JSON.stringify(r.answer));
  assert.equal(r.recorded, 0, "the store did not record a line it cannot know landed");
  assert.equal(r.dirt, "", "the clone is clean");
  const said = `${e.defect} ${e.hint}`;
  const cursor = WENT.exec(said);
  assert.equal(Boolean(cursor), IN_WENT.includes(key), said);
  assert.equal(said, words(cursor?.[0]));
  if (cursor) {
    // THE CALL FINDS IT. Once the office has caught up, the read the answer names lists the act: from its own cursor, and even when it is
    // asked after the next boat, when the view's own twelve hours no longer reach back to the line.
    await r.answerAgain();
    const since = decodeCursor(cursor[1]).ms;
    assert.ok(since < r.started, "the cursor is of a moment before the act");
    const rows = async (from) => wentRows((await stampLinesSince(r.office, new Date(from).toISOString())).rows.filter((x) => x.canonical.includes(ACTS[key].line)), new Set([ACTS[key].payload.handle]));
    assert.equal((await rows(since)).length, 1, "listed from the cursor");
    const afterTheNextBoat = Date.now() + LOOKBACK_MS + 60_000;
    assert.equal((await rows(afterTheNextBoat - LOOKBACK_MS)).length, 0, "control: without the cursor, the same call after the next boat would not show it");
  }
  if (key === "markBack" || key === "postBack") {
    // THE READ TURNS THE SAME WAY ROUND AS THE WORDS: what it is drawn from holds the stake before the act is known, and not after.
    const open = () => r.town.M.parseStampLedger(readFileSync(join(r.town.dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8")).reduce((n, x) => {
      const target = key === "markBack" ? "stake:world-mark/bo/lamp" : "stake:post/ana/an-idea";
      return n + (x.canonical.includes(`bo → ${target}`) ? 1 : 0) - (x.canonical.includes(`${target} → bo`) ? 1 : 0);
    }, 0);
    assert.equal(open(), 1, "until the office has caught up, the stake still stands in its copy");
    await r.answerAgain();
    assert.equal(open(), 0, "it landed: once caught up, the stake is gone, which the answer calls done");
  }
});
