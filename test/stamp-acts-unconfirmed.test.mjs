// stamp-acts-unconfirmed.test.mjs — EVERY STAMP ACT WHOSE LANDING COULD NOT BE LEARNED SAYS SO, AND NAMES WHERE TO LOOK (POS-2046).
//
//   node --test --test-timeout=240000 test/stamp-acts-unconfirmed.test.mjs
//
// LAW (POS-2046): "after a timed-out push the resident reads what is really known." The words are Wright's (30 December 2026), held here
// whole. Each act runs through its own exec (test/helpers/stamp-act-town.mjs): the remote takes the push, its answer never arrives, and
// no fetch works after it. So the line IS on the town, the office cannot know it, and the answer must claim neither.

import test from "node:test";
import assert from "node:assert/strict";
import { ACTS, stampActs } from "./helpers/stamp-act-town.mjs";
import { decodeCursor } from "../src/read-grammar.mjs";
import { LOOKBACK_MS, wentRows } from "../src/household-read-v2.mjs";
import { stampLinesSince } from "../src/town-index-store.mjs";

const act = stampActs("stamp_acts_unconfirmed");
const TAKEN = "The town may have taken this, but the office couldn't confirm it in time.";
const words = (read) => `${TAKEN} It may or may not be on the town's record. Don't make it again yet: if it did land, that would do it twice. Wait about half an hour, then look for it in ${read}. If it's there, it's done. If it still isn't there once the next boat has come in, it's safe to make again.`;
const PAYMENT = "This payment may or may not be recorded yet. The payment itself is untouched. Ask again with the same transaction: it's recorded once, however many times you ask.";
const WENT = /household \{ read: "stamps", args: \{ view: "went", since: "(c1\.\d+\.\d+\.)" \} \}/;

// where each act shows: "went" lists the stamps that left the house, so what came home, or was made for somebody else, is read elsewhere
const SHOWN = { vote: "went", pot: "went", room: "went", mark: "went", post: "went", host: "went",
  cancel: 'household { read: "stamps" }',
  gift: 'town { read: "stamps", args: { handle: "ana" } }',
  markBack: 'world { read: "stake", args: { mark: "bo/lamp" } }',
  postBack: 'town { read: "stake", args: { mark: "ana/an-idea" } }',
  payment: null };

test("every act of the fixture is asked where it shows", () => assert.deepEqual(Object.keys(SHOWN).sort(), Object.keys(ACTS).sort()));

for (const [key, read] of Object.entries(SHOWN)) test(`${key}: claims neither, in Wright's words, and looks in ${read ?? "nothing: asking again is safe"}`, async (t) => {
  const r = await act(t, { ...ACTS[key], answer: "lost" });
  if (!r) return;
  assert.equal(r.status, 0, `an answer, not a trip: ${r.stderr.slice(-600)}`);
  const e = r.answer?.error;
  assert.equal(e?.code, 503, JSON.stringify(r.answer));
  assert.equal(r.recorded, 0, "the store did not record a line it cannot know landed");
  assert.equal(r.dirt, "", "the clone is clean");
  const said = `${e.defect} ${e.hint}`;
  if (read === null) assert.equal(said, PAYMENT);
  else if (read !== "went") assert.equal(said, words(read));
  else {
    const cursor = WENT.exec(said);
    assert.ok(cursor, said);
    assert.equal(said, words(cursor[0]));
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
});
