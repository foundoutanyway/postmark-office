// unconfirmed-stake-doors.test.mjs — THE DOORS THAT STAKE INSIDE ANOTHER ACT, WHEN THAT STAKE IS NOT CONFIRMED (POS-2046).
//
//   node --test test/unconfirmed-stake-doors.test.mjs
//
// LAW (POS-2046; Wright, 30 December 2026): "We couldn't confirm whether its stake was recorded. Look before you stake again:
// stake_bounce says how.", and the answer also says plainly that the act itself went through, so that nobody makes that again either.
// A set-down, a left mark and a spark each make a stake of their own and word its failure themselves: "did not land", with the call
// that stakes it. Each case here has a control: an ordinary refusal keeps the words and the call it always had. The pen's own half is
// test/stamp-acts-unconfirmed.test.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCK_BUSY } from "../src/town-lock.mjs";
import { STAKE_UNCONFIRMED, UNCONFIRMED_DEFECT, markStakeRead, putBackSaid, stampsHint, wentRead } from "../src/unconfirmed.mjs";
import { stakeTheDrop } from "../src/world-hold.mjs";
import { setDownWords } from "../src/named-making.mjs";
import { townPostVisible } from "../src/world.mjs";

const HINT = stampsHint(wentRead());
const NOT_KNOWN = { error: "bounce", code: 503, defect: UNCONFIRMED_DEFECT, hint: HINT };
const BUSY = { error: "bounce", ...LOCK_BUSY };
const STAKES_AGAIN = /do: "stake"/, DID_NOT_LAND = /did not land|nothing stands behind|no stamp stands/;

test("the words, whole", () => {
  assert.equal(STAKE_UNCONFIRMED, "We couldn't confirm whether its stake was recorded. Look before you stake again: stake_bounce says how.");
  assert.equal(markStakeRead("a/b"), 'world { read: "stake", args: { mark: "a/b" } }');
});

test("a set-down's stake: says the thing is set down, keeps the pen's words, and never hands back the stake call; a busy lock still does", async () => {
  const drop = (r) => stakeTheDrop({ thing: "sbx-ana/lamp", actor: "sbx-ana", key: null }, { stake: async () => r });
  const out = (await drop(NOT_KNOWN)).stake_bounce;
  assert.deepEqual(out, { defect: UNCONFIRMED_DEFECT, hint: `sbx-ana/lamp is set down. ${HINT}` });
  assert.doesNotMatch(out.hint, STAKES_AGAIN); assert.doesNotMatch(out.hint, DID_NOT_LAND);
  const control = (await drop(BUSY)).stake_bounce;
  assert.match(control.hint, STAKES_AGAIN); assert.match(control.hint, DID_NOT_LAND);
});

test("a set-down's own line: the thing is set down, and its stake is neither staked nor bounced", () => {
  const say = (stake, holds) => setDownWords({ id: "sbx-ana/lamp", maker: "sbx-ana", stake, holds });
  assert.equal(say("unconfirmed"), `sbx-ana/lamp is set down where you stood, as sbx-ana's draft. ${STAKE_UNCONFIRMED}`);
  assert.match(say("unconfirmed", "3 units"), /^sbx-ana\/lamp is set down where you stood, as sbx-ana's draft, holding 3 units: .* We couldn't confirm/);
  assert.match(say("bounced"), DID_NOT_LAND);
});

test("an idea's `visible` line: the post went through, and it never says its stake did not land, nor asks for it again", () => {
  const posted = (bounce) => townPostVisible({ id: "sbx-ana/idea", put_forward: true, publishing: { heads_up: "x" }, stake_bounce: { defect: bounce.defect, hint: bounce.hint } }, 1);
  assert.match(posted(NOT_KNOWN), /^The post itself went through: /);
  assert.ok(posted(NOT_KNOWN).endsWith(STAKE_UNCONFIRMED));
  assert.doesNotMatch(posted(NOT_KNOWN), STAKES_AGAIN); assert.doesNotMatch(posted(NOT_KNOWN), DID_NOT_LAND);
  assert.match(posted(BUSY), STAKES_AGAIN);
});

test("a hand tool never says \"nothing written\" of a landing that is not known", () => {
  assert.equal(putBackSaid(NOT_KNOWN), "Put back in this clone, but the town may hold it: read the town's ledger on its main before running this again.");
  assert.equal(putBackSaid(BUSY), "Put back, nothing written.");
});
