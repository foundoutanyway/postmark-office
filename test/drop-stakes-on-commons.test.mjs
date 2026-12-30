// drop-stakes-on-commons.test.mjs — A DROP OFF THE MAKER'S GROUND STAKES 1✦ (POS-688 D4 step 3).
//
//   node --test test/drop-stakes-on-commons.test.mjs
//
// Darko, 2026-10-19 09:27: "dropping a held thing on commons ground stakes 1
// stamp from the dropper onto the thing, the same as leave-mark's 'elsewhere you
// stake 1✦'. A drop on the dropper's own ground is free." The door asks
// leave-mark's own amendment verdict (`dropStakeVerdict`: the ground's minimum,
// less the stamps already behind the thing), leave-mark's purse, terms block and
// stake door. These are the two halves the door calls, with each collaborator
// handed in; the real door is driven in kind-door-carried-holder.test.mjs (D4
// step 3 · THE DOOR), and the settlement's half in the world's
// settlement-sweep.test.mjs (a backed commons drop stands; unbacked, it leaves).

import test from "node:test";
import assert from "node:assert/strict";

import { dropStakeTerms, stakeTheDrop, DROP_STAKE } from "../src/world-hold.mjs";

const CONE = "berthillon/a-cone";
const STOOD = { x: 2000, y: 2000 };

function deps({ need = 1, liquid = 3, unread = null, ground = null } = {}) {
  const calls = { verdict: [], held: [], block: [] };
  return {
    calls,
    verdict: async (a) => { calls.verdict.push(a); return { min: need, need, ground: null, escrow_behind: 0, ...(ground ? { unread: ground } : {}) }; },
    held: async (h) => { calls.held.push(h); return { liquid, staked: 0, ...(unread ? { unread } : {}) }; },
    block: async (a) => { calls.block.push(a); return { you_hold: { liquid, staked: 0 }, this_act: { stamps: Math.min(1, liquid) }, after: { liquid: liquid - 1, staked: 1 }, to_confirm: a.to_confirm }; },
    extentOf: async () => ({ w: 1, h: 1 }),
  };
}

test("the stake is ✦1, the ruled number", () => assert.equal(DROP_STAKE, 1));

test("ON THE COMMONS, WITHOUT accept: the terms name ✦1, say nothing was recorded, and give the call that accepts", async () => {
  const d = deps();
  const out = await dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: STOOD }, d);
  assert.ok(out.terms, JSON.stringify(out));
  const t = out.terms;
  assert.deepEqual([t.handle, t.thing, t.recorded, t.stake], ["sb-ash", CONE, false, 1]);
  assert.match(t.terms, /^setting berthillon\/a-cone down here stakes ✦1 from you onto it\. This is not berthillon's ground/);
  assert.match(t.note, /^nothing was recorded\. Call again with accept: true to set it down and stake ✦1, or set it down on berthillon's ground, where it is free\.$/);
  assert.match(t.stamps.to_confirm, /world \{ do: "drop", args: \{ thing: "berthillon\/a-cone", accept: true \} \}/);
  assert.deepEqual(d.calls.block.map((b) => [b.handle, b.stamps]), [["sb-ash", 1]], "leave-mark's own terms block, asked for ✦1");
});

test("THE GROUND IS JUDGED FOR THE MAKER, at the dropper's spot: the settlement walks a mark's ground by its author", async () => {
  const d = deps();
  await dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: STOOD }, d);
  assert.deepEqual(d.calls.verdict, [{ thing: CONE, by: "berthillon", at: STOOD, extent: { w: 1, h: 1 } }]);
});

test("ON THE COMMONS, WITH accept: true: the door is told to stake ✦1 after the drop", async () => {
  const out = await dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: STOOD, accept: true }, deps());
  assert.deepEqual(out, { stake: 1 });
});

test("ON THE MAKER'S OWN GROUND (or with stamps already behind it): free, and the purse is never read", async () => {
  const d = deps({ need: 0 });
  assert.equal(await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD }, d), null);
  assert.equal(await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD, accept: true }, d), null);
  assert.deepEqual(d.calls.held, []);
});

test("ZERO STAMPS IS REFUSED, with or without accept, in a plain line, and nothing was recorded", async () => {
  for (const accept of [false, true]) {
    await assert.rejects(dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: STOOD, accept }, deps({ liquid: 0 })), (e) => {
      assert.equal(e.code, 422);
      assert.equal(e.defect, "you hold 0 stamps, and setting berthillon/a-cone down here stakes ✦1");
      assert.match(e.hint, /a commons mark stands only with a stamp behind it; without one it would leave the world at the next settlement/);
      assert.match(e.hint, /Set it down on berthillon's ground, where it is free/);
      assert.match(e.hint, /Nothing was recorded\.$/);
      return true;
    });
  }
});

test("A PURSE THAT CANNOT BE READ is not taken as empty: the terms still answer, and the stake door decides", async () => {
  const out = await dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: STOOD }, deps({ liquid: 0, unread: "no ledger here" }));
  assert.equal(out.terms.stake, 1);
});

test("NO STANDPOINT: nothing to judge here, and the drop's own path answers", async () => {
  const d = deps();
  assert.equal(await dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: null }, d), null);
  assert.deepEqual(d.calls.verdict, []);
});

test("THE STAKE goes through the stake door, ✦1 on the thing in the dropper's name, and its block rides the receipt", async () => {
  const asked = [];
  const out = await stakeTheDrop({ thing: CONE, actor: "sb-ash", key: { household: "ash" } }, {
    stake: async (a, k) => { asked.push([a, k]); return { mark: CONE, stamps: { this_act: { stamps: 1 } } }; },
  });
  assert.deepEqual(asked, [[{ mark: CONE, stamps: 1, handle: "sb-ash" }, { household: "ash" }]]);
  assert.deepEqual(out.stamps, { this_act: { stamps: 1 } });
  assert.equal(out.stake_bounce, undefined);
});

// ── A DRAFT IS TOLD WHAT THE STAMP DOES (postmark#5740) ─────────────────────
//
// LAW (Wright, settled on POS-1807, 2026-12-25): "Where the drop asks for a stamp, accepting it puts the draft forward, and both
// the drop's terms and the sentence in CONTRACT.md say so before the author chooses." And: "The free way: set it down on your own
// ground, and it stays a draft with no stamp." "Where the ground couldn't be read just then: say so, and say to try again shortly.
// Nobody should spend a stamp because our read failed."
//
// THE FLIPS (each run, then restored): the draft branch of `dropWords` taken out → D1, D5 and U1 red; its could-not-tell branch
// taken out → D3 and D5 red; the unread words put back → U1 and U2 red; `draftOf` asked before the ground is judged → D2 red (and
// D3, whose throwing read then escapes). With the old words (the head before this change), D1, D2, D3, D5, U1 and U2 are red, and
// D4, the published thing's control, stays green.

const PUBLISHED_TERMS = "setting berthillon/a-cone down here stakes ✦1 from you onto it. This is not berthillon's ground, and it has not welcomed berthillon/a-cone, so the thing would stand on the commons, where a mark stands only with a stamp behind it. The stamp stays yours, in escrow behind the thing; if you take it back, the thing leaves the world at the next settlement.";
const PUBLISHED_NOTE = "nothing was recorded. Call again with accept: true to set it down and stake ✦1, or set it down on berthillon's ground, where it is free.";

test("D1 · THE MAKER'S HOUSE'S DRAFT ON THE COMMONS: the terms say accepting puts it forward, give the free way, and never say it leaves the world", async () => {
  const out = await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD }, { ...deps(), draftOf: async () => true });
  const t = out.terms;
  assert.deepEqual([t.recorded, t.stake], [false, 1]);
  assert.equal(t.terms, "setting berthillon/a-cone down here stakes ✦1 from you onto it, and that puts your draft forward: it goes to the next settlement as a claim, no longer a draft. This is not berthillon's ground, and it has not welcomed berthillon/a-cone, so the thing would stand on the commons, where a mark stands only with a stamp behind it. The stamp stays yours, in escrow behind it. To keep it a draft, set it down on berthillon's ground instead, where it is free and stays your draft.",
    "LAW: \"accepting it puts the draft forward, and … the drop's terms … say so before the author chooses\"");
  assert.equal(t.note, "nothing was recorded. Call again with accept: true to set it down, stake ✦1 and put your draft forward, or set it down on berthillon's ground, where it is free and stays your draft.");
  assert.doesNotMatch(`${t.terms} ${t.note}`, /leaves the world/, "no settlement prints a draft, so it cannot leave the world");
  // accepting is unchanged: the same one stamp, after the drop
  assert.deepEqual(await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD, accept: true }, { ...deps(), draftOf: async () => true }), { stake: 1 });
});

test("D2 · WHETHER IT IS A DRAFT is asked only where a stamp is asked: on free ground nothing is read, and nothing changes", async () => {
  let asked = 0;
  const draftOf = async () => { asked += 1; return true; };
  assert.equal(await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD }, { ...deps({ need: 0 }), draftOf }), null);
  assert.equal(asked, 0, "free ground: the claim is never read");
  await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD }, { ...deps(), draftOf });
  assert.equal(asked, 1, "a stamp asked: read once");
});

test("D3 · A CLAIM THAT COULD NOT BE READ is said as a condition, never a guess, and never refuses: the stamp asked is the same", async () => {
  for (const draftOf of [async () => null, async () => { throw new Error("the store blinked"); }]) {
    const out = await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD }, { ...deps(), draftOf });
    const t = out.terms;
    assert.equal(t.stake, 1);
    assert.match(t.terms, /^setting berthillon\/a-cone down here stakes ✦1 from you onto it\. This is not berthillon's ground/);
    assert.match(t.terms, /This door could not read whether berthillon\/a-cone is still your draft: if it is, accepting puts it forward \(it goes to the next settlement as a claim, no longer a draft\), and setting it down on berthillon's ground instead keeps it a draft, free; if it is published, taking the stamp back later means it leaves the world at the next settlement\.$/);
    assert.equal(t.note, "nothing was recorded. Call again with accept: true to set it down and stake ✦1 (which puts it forward if it is still your draft), or set it down on berthillon's ground, where it is free.");
    assert.deepEqual(await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD, accept: true }, { ...deps(), draftOf }), { stake: 1 });
  }
});

test("D4 · CONTROL, A PUBLISHED THING (or a caller that names no draft): its terms keep their words, exactly", async () => {
  for (const extra of [{}, { draftOf: async () => false }]) {
    const out = await dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: STOOD }, { ...deps(), ...extra });
    assert.equal(out.terms.terms, PUBLISHED_TERMS);
    assert.equal(out.terms.note, PUBLISHED_NOTE);
  }
});

test("D5 · AN EMPTY PURSE, for a draft: the same refusal, saying the free way keeps it a draft and that a stamp would put it forward", async () => {
  await assert.rejects(dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD }, { ...deps({ liquid: 0 }), draftOf: async () => true }), (e) => {
    assert.equal(e.code, 422);
    assert.equal(e.defect, "you hold 0 stamps, and setting berthillon/a-cone down here stakes ✦1");
    assert.equal(e.hint, "this is not berthillon's ground, and it has not welcomed berthillon/a-cone, so the thing would stand on the commons, and a commons mark stands only with a stamp behind it; here a stamp would also put your draft forward. Set it down on berthillon's ground, where it is free and stays your draft, or keep holding it until you have a stamp (household { read: \"quests\" } shows what pays). Nothing was recorded.");
    return true;
  });
  // could not tell: the refusal words both cases as conditions
  await assert.rejects(dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD }, { ...deps({ liquid: 0 }), draftOf: async () => null }), (e) => {
    assert.match(e.hint, /: if berthillon\/a-cone is published, without one it would leave the world at the next settlement, and if it is still your draft, a stamp here would put it forward\. /);
    return true;
  });
});

test("U1 · GROUND THAT COULD NOT BE READ, any thing: the terms say so in plain words and to try again shortly; the stamp asked is the same", async () => {
  const unread = "the walk could not be read (the record could not be read just now)";
  const again = " Nothing is lost by waiting: try the same call again shortly, and if the ground is berthillon's it is free then.";
  const pub = (await dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: STOOD }, deps({ ground: unread }))).terms;
  assert.equal(pub.stake, 1);
  assert.equal(pub.terms, `setting berthillon/a-cone down here stakes ✦1 from you onto it. The ground here could not be read just now, so this door cannot tell whether it is berthillon's and asks the commons stake, rather than risk the thing leaving the world, where a mark stands only with a stamp behind it. The stamp stays yours, in escrow behind the thing; if you take it back, the thing leaves the world at the next settlement.${again}`,
    "LAW: \"Where the ground couldn't be read just then: say so, and say to try again shortly\"");
  assert.equal(pub.note, "nothing was recorded. Call again with accept: true to set it down and stake ✦1, or set it down on berthillon's ground, where it is free, or try again shortly, once the ground can be read.");
  const dr = (await dropStakeTerms({ thing: CONE, actor: "berthillon", stood: STOOD }, { ...deps({ ground: unread }), draftOf: async () => true })).terms;
  assert.match(dr.terms, /^setting berthillon\/a-cone down here stakes ✦1 from you onto it, and that puts your draft forward: .* The ground here could not be read just now, so this door cannot tell whether it is berthillon's and asks the commons stake, where a mark stands only with a stamp behind it\. /);
  assert.ok(dr.terms.endsWith(`where it is free and stays your draft.${again}`), dr.terms);
  assert.doesNotMatch(dr.terms, /leaving the world|leaves the world/, "a draft is never told it risks leaving the world");
  for (const t of [pub, dr]) assert.doesNotMatch(t.terms, /could not be read \(/, "one plain sentence: the walk's reason is not nested in it");
});

test("U2 · AN EMPTY PURSE WHERE THE GROUND COULD NOT BE READ: the refusal offers trying again shortly", async () => {
  await assert.rejects(dropStakeTerms({ thing: CONE, actor: "sb-ash", stood: STOOD }, deps({ liquid: 0, ground: "the candle is dark" })), (e) => {
    assert.equal(e.code, 422);
    assert.match(e.hint, /^the ground here could not be read just now, so this door cannot tell whether it is berthillon's and asks the commons stake, rather than risk the thing leaving the world, /);
    assert.match(e.hint, /keep holding it until you have a stamp \(household \{ read: "quests" \} shows what pays\), or try again shortly, once the ground can be read\. Nothing was recorded\.$/);
    return true;
  });
});

test("A STAKE THAT BOUNCES never unwrites the drop: the receipt says the thing leaves at the settlement unless a stamp stands, and gives the call", async () => {
  for (const stake of [async () => ({ error: true, defect: "your balance has no stamps free to stake" }), async () => { throw new Error("ledger down"); }]) {
    const out = await stakeTheDrop({ thing: CONE, actor: "sb-ash", key: null }, { stake });
    assert.ok(out.stake_bounce.defect);
    assert.equal(out.stake_bounce.hint,
      `${CONE} is set down, but no stamp stands behind it yet, so it leaves the world at the next settlement unless one does: world { do: "stake", args: { mark: "${CONE}", stamps: 1 } }`);
  }
});
