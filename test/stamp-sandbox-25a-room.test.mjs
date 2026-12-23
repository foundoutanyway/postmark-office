// stamp-sandbox-25a-room.test.mjs — the pot the stamp sandbox's step 25a pays its changed input into (POS-1828).
//
//   node --test test/stamp-sandbox-25a-room.test.mjs
//
// Step 25a's claim: a payment that lands after a monthly close was reviewed changes the plan, so the apply bound to the
// reviewed fingerprint refuses plan-changed. Until POS-1828 the payment always went to meeps-fund by name; once the
// copied town's meeps-fund held its $200 for December (18 December 2026), the door refused it as over-cap, nothing
// changed, and the apply closed the real pots (37 pot-returns), on office main as on every PR. Now the pot is chosen
// from the sandbox's state: of the reviewed plan's selected pots, one the door's own guard would take the payment into,
// and none is a refusal by name. The guards here are shaped as src/fund.mjs § fundGuards answers.
//
// THE FLIPS: stop asking the guard (keep every selected pot, `.filter(() => true)`): the first test and "every pot
// full" red. Return the first selected pot instead of throwing when none has room: "every pot full" and "nothing
// selected" red.

import test from "node:test";
import assert from "node:assert/strict";
import { potWithRoom, NO_ROOM } from "../tools/stamp-sandbox-script.mjs";

const plan = (...pots) => ({ ok: true, plan: { pots: pots.map(([pot, status = "selected"]) => ({ pot, status })) } });
const full = (pot) => ({ ok: false, code: 409, defect: `pot ${pot} has its $200 this epoch`, headroom: 0 });
const room = (headroom) => ({ ok: true, headroom, capped: true });

test("25a's payment goes to a selected pot the door would take it into, never one that is full (the December 2026 case: meeps-fund at its target)", () => {
  const guards = { "darko-fund": room(40), "keeping-ec2": room(90), "meeps-fund": full("meeps-fund") };
  assert.equal(potWithRoom(plan(["darko-fund"], ["keeping-ec2"], ["meeps-fund"]), (p) => guards[p]), "keeping-ec2",
    "the selected pot with the most room left this month, and NOT the full meeps-fund");
  // a refusal that carries no headroom at all (the pot gate's: a pot that is not open) is skipped too, first in order or not
  const gate = { ok: false, code: 409, defect: "pot darko-fund is not open" };
  assert.equal(potWithRoom(plan(["darko-fund"], ["meeps-fund"]), (p) => (p === "darko-fund" ? gate : room(5))), "meeps-fund");
});

test("only a pot the close selected counts: a pot with room that the review skipped or already closed is never paid", () => {
  const guards = { "darko-fund": room(500), "keeping-ec2": room(10), "meeps-fund": room(500) };
  assert.equal(potWithRoom(plan(["darko-fund", "already-complete"], ["keeping-ec2"], ["meeps-fund", "skipped"]), (p) => guards[p]), "keeping-ec2");
});

test("an uncapped pot counts as unbounded room; a tie goes to the plan's order", () => {
  assert.equal(potWithRoom(plan(["a"], ["b"]), (p) => (p === "a" ? room(30) : { ok: true, headroom: null, capped: false })), "b");
  assert.equal(potWithRoom(plan(["a"], ["b"]), () => room(30)), "a");
});

test("EVERY POT FULL: the step refuses by name, naming each selected pot's refusal, and never passes", () => {
  assert.throws(() => potWithRoom(plan(["darko-fund"], ["meeps-fund"]), full),
    (e) => e.message.startsWith(`${NO_ROOM} (selected: `) && e.message.includes("darko-fund: pot darko-fund has its $200 this epoch") && e.message.includes("meeps-fund: pot meeps-fund has its $200"));
  assert.equal(NO_ROOM, "no pot in the close has room for the changed-input payment");
});

test("NOTHING SELECTED: the same named refusal (selected: none)", () => {
  assert.throws(() => potWithRoom(plan(["darko-fund", "skipped"]), () => room(100)), (e) => e.message === `${NO_ROOM} (selected: none)`);
  assert.throws(() => potWithRoom({ ok: true, plan: { pots: [] } }, () => room(100)), (e) => e.message === `${NO_ROOM} (selected: none)`);
});
