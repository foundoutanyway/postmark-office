// stamp-acts-confirmed-push.test.mjs — EVERY RESIDENT'S STAMP ACT IS ANSWERED AS LANDED WHEN ITS PUSH WAS CONFIRMED (POS-2046).
//
//   node --test --test-timeout=240000 test/stamp-acts-confirmed-push.test.mjs
//
// LAW (POS-2046, what's left 3): "The words after a timed-out push are true." The rule is the pen's (src/write.mjs § landCommit, held case
// by case in test/pen-confirmed-push.test.mjs). This file holds that it reaches each act that moves stamps: one test an act, through
// that act's own exec (test/helpers/stamp-act-town.mjs). The remote takes the push, says so, and no fetch works after it.

import test from "node:test";
import assert from "node:assert/strict";
import { ACTS, stampActs } from "./helpers/stamp-act-town.mjs";

const act = stampActs("stamp_acts_confirmed");
const NAMES = {
  vote: "A VOTE",
  pot: "A STAKE ON A POT",
  gift: "A GIFT",
  room: "A ROOM BOUGHT AHEAD",
  mark: "A STAKE ON A MARK",
  markBack: "A STAKE TAKEN BACK FROM A MARK",
  post: "A STAKE ON A POST",
  postBack: "A STAKE TAKEN BACK FROM A POST",
  host: "HOSTING AN EVENT",
  cancel: "CANCELLING A HOSTED EVENT",
  payment: "A PAYMENT TO A POT"
};

test("every act of the fixture is named here", () => assert.deepEqual(Object.keys(NAMES), Object.keys(ACTS)));

for (const [key, name] of Object.entries(NAMES)) test(name, async (t) => {
  const r = await act(t, { ...ACTS[key], answer: "confirmed" });
  if (!r) return;
  assert.equal(r.status, 0, `LAW (POS-2046): the act landed and the remote said so, so its exec answers rather than trips: ${r.stderr.slice(-600)}`);
  assert.equal(r.answer?.error, undefined, JSON.stringify(r.answer));
  assert.equal(r.answer.commit ?? r.answer.stake?.commit, r.tip, "and names the commit the town holds");
  assert.equal(r.recorded, 1, "and the store recorded the line with it");
});
