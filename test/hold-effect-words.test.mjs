// hold-effect-words.test.mjs: the sentence `since:` gives a resident for each hold face says what
// happened, and only a give says "handed". A make, a set-down and a consume used to fall through to
// the give's sentence, so a thing put on the ground read as "handed <thing> to somebody" while the
// same event's holder was null. put-back (WLD-138) and withdraw (POS-992) met the same fall-through
// and each got its own words; this walks the whole list (guard-reads § HOLD_FACES), so a face added
// there reds here until it has words of its own. PURE: rows in, answers out. Invented ids only.
//
//   node --test test/hold-effect-words.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { HOLD_FACES } from "../world2/tools/guard-reads.mjs";
import { holdEffectsFrom } from "../src/world-hold.mjs";

const ANA = "sbx-ana", BO = "sbx-bo", CUP = "sbx-ana/a-cup", BAG = "sbx-ana/a-bag";

/** One holding row, told to the household that did it. */
const told = (action, { holder = null, previous_holder = null, object = CUP } = {}) => {
  const out = holdEffectsFrom({
    rows: [{ class: "holding", action, actor: ANA, object, crossing: 7, payload: { thing: object, holder, previous_holder, made_by: ANA } }],
    handles: [ANA], sinceCrossing: 7, nowCrossing: 7,
  });
  assert.equal(out.length, 1, `${action} is one event`);
  return out[0];
};

// the payload each face is written with: who holds the thing after it, and who held it before
const FACES = {
  give: { holder: BO, previous_holder: ANA, says: `${ANA} handed ${CUP} to ${BO}` },
  take: { holder: ANA, previous_holder: BAG, says: `${ANA} took up ${CUP}` },
  drop: { holder: null, previous_holder: ANA, says: `${ANA} set ${CUP} down` },
  "set-down": { holder: null, previous_holder: ANA, says: `${ANA} set ${CUP} down` },
  make: { holder: ANA, previous_holder: null, says: `${ANA} made ${CUP} into their own hands` },
  consume: { holder: null, previous_holder: ANA, says: `${ANA} consumed ${CUP}: it is used up and gone` },
  "put-back": { holder: ANA, previous_holder: null, says: `${CUP} came back to ${ANA}, whole, its draft withdrawn before it published` },
  withdraw: { holder: null, previous_holder: ANA, says: `${ANA} withdrew ${CUP}: withdrawn by its maker, it is gone, and its name is never made again` },
};

test("every hold face has a case here: a face added to HOLD_FACES reds until it has words", () => {
  assert.deepEqual(Object.keys(FACES).sort(), [...HOLD_FACES].sort());
});

for (const [face, { says, ...row }] of Object.entries(FACES))
  test(`${face}: the sentence says what happened`, () => {
    const e = told(face, row);
    assert.equal(e.kind, `hold-${face}`);
    assert.equal(e.summary, says);
  });

test("only a give is a hand-over, and no sentence ends at an unnamed somebody", () => {
  for (const [face, row] of Object.entries(FACES)) {
    const { summary } = told(face, row);
    if (face !== "give") assert.doesNotMatch(summary, /handed/, face);
    assert.doesNotMatch(summary, /somebody/, face);
  }
});

test("a make into a holder names the holder, not the maker's hands", () => {
  assert.equal(told("make", { holder: BAG }).summary, `${ANA} made ${CUP} into ${BAG}`);
});

test("a face this shelf has no words for is named plainly, never told as a hand-over", () => {
  const { summary } = told("polish", { holder: ANA, previous_holder: ANA });
  assert.doesNotMatch(summary, /handed/);
  assert.match(summary, /polish/);
  assert.match(summary, new RegExp(CUP));
});
