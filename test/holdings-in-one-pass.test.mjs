// holdings-in-one-pass.test.mjs — what a resident holds is read off the town's holding history in ONE pass, and is the answer it always was (POS-1945).
//
// The rows are every take, give and set-down there has ever been, and every act and look asks. The reading below, `asItWas`, went through all of them again for each
// thing ever held: at the live town's size 0.4 s of the office's one thread, for every act. It is kept here as the yardstick.
//
// The cost is held by COUNTING how often a row is looked at, never by a clock, so a busy machine cannot turn it red.
//
// FLIPS (each reds the test named):
//   · world-hold.mjs § holdingsOf: the old two lines back                              → ONE PASS
//   · world-hold.mjs § holderOfEach: `holders.delete(r.target)` before the set          → THE SAME ANSWERS (the order)
//   · world-hold.mjs § holderOfEach: a set-down passed over instead of written as null  → THE SAME ANSWERS
//   · world-apex.mjs § doorHoldingsOf: holdingsOf for each holder                       → THE DOORS
//
//   node --test test/holdings-in-one-pass.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { holdingsOf, holdingsOfEach, liveHolder } from "../src/world-hold.mjs";

const asItWas = (rows, handle) => [...new Set(rows.map((r) => r.target))].filter((t) => liveHolder(rows, t) === handle);

const taken = (entity, target, born_at = 1) => ({ entity, target, policy: "cascade", born_at });
const setDown = (entity, target, born_at = 1) => ({ entity, target, policy: "detach", born_at });
const ODD = {
  "no history at all": [],
  "taken, set down, and taken again: it keeps its first place": [taken("ann", "x/cup", 1), taken("ann", "x/bell", 2), setDown("ann", "x/cup", 3), taken("ann", "x/cup", 4)],
  "given on, and given back": [taken("ann", "x/cup", 1), taken("bo", "x/cup", 2), taken("bo", "x/bell", 3), taken("ann", "x/cup", 4)],
  "set down by the last who had it": [taken("ann", "x/cup", 1), setDown("ann", "x/cup", 2)],
  "two rows of one instant: the later in the reader's order decides": [taken("ann", "x/cup", 5), taken("bo", "x/cup", 5), setDown("bo", "x/bell", 5), taken("ann", "x/bell", 5)],
  "rows with no thing in them": [taken("ann", null, 1), taken("ann", undefined, 2), taken("ann", "", 3), setDown("bo", null, 4), taken("bo", undefined, 5)],
  "rows with no holder, and a policy nobody knows": [taken(null, "x/cup", 1), taken(undefined, "x/bell", 2), { entity: "ann", target: "x/hat", policy: "loan" }, { entity: "ann", target: "x/pin" }],
  "a thing that is itself a holder": [taken("ann", "x/bag", 1), taken("x/bag", "x/slip", 2), taken("bo", "x/bag", 3)],
};
const ASKERS = ["ann", "bo", "x/bag", "nobody", "", null, undefined];

/** A made-up history, the same at every run: few things and many, so that each has been in many hands or in one. */
function history(n, things, seed) {
  let s = seed;
  const roll = (k) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * k); };
  return Array.from({ length: n }, (_, i) => {
    const target = roll(50) === 0 ? [null, undefined, ""][roll(3)] : `x/thing-${roll(things)}`;
    return { entity: `resident-${roll(12)}`, target, policy: roll(100) < 60 ? "cascade" : "detach", born_at: Math.floor(i / 2) };
  });
}

test("THE SAME ANSWERS, in the same order, as going through the whole history for each thing", () => {
  for (const [what, rows] of Object.entries(ODD))
    for (const who of ASKERS) assert.deepEqual(holdingsOf(rows, who), asItWas(rows, who), `${what}, asked for ${who}`);
  let held = 0;
  for (let i = 0; i < 400; i++) {
    const rows = history(1 + i, 1 + (i % 60), i + 1);
    for (const who of ["resident-1", "resident-7", "nobody", null, undefined]) {
      const want = asItWas(rows, who);
      held += want.length;
      assert.deepEqual(holdingsOf(rows, who), want, `history ${i}, asked for ${who}`);
    }
  }
  assert.ok(held > 5_000, `the premise: the made-up residents hold something (${held})`);
});

test("several holders at once: each has its own answer, and one named twice or holding nothing is answered too", () => {
  for (const rows of [...Object.values(ODD), history(300, 40, 9)]) {
    const who = ["ann", "bo", "x/bag", "resident-3", "nobody"];
    assert.deepEqual(holdingsOfEach(rows, who), Object.fromEntries(who.map((h) => [h, asItWas(rows, h)])));
  }
  assert.deepEqual(holdingsOfEach(ODD["given on, and given back"], []), {});
});

/** The same rows, counting every look at one's thing. */
function counted(rows) {
  const seen = { looks: 0 };
  return { seen, rows: rows.map(({ target, ...rest }) => Object.defineProperty({ ...rest }, "target", { get() { seen.looks += 1; return target; } })) };
}

test("ONE PASS: a row is looked at a fixed number of times, however many things and holders there are", () => {
  const plain = history(3_000, 1_200, 4);
  const one = counted(plain);
  assert.ok(holdingsOf(one.rows, "resident-1").length > 0);
  assert.ok(one.seen.looks <= 2 * plain.length, `${one.seen.looks} looks at ${plain.length} rows`);
  const ten = counted(plain);
  holdingsOfEach(ten.rows, Array.from({ length: 10 }, (_, i) => `resident-${i}`));
  assert.ok(ten.seen.looks <= 2 * plain.length, `${ten.seen.looks} looks for ten holders`);
  // the counter counts: the old reading looks at every row again for each thing
  const old = counted(plain);
  asItWas(old.rows, "resident-1");
  assert.ok(old.seen.looks > 100 * plain.length, `${old.seen.looks} looks, as it was`);
});

test("THE DOORS ask for all their holders in that one pass", () => {
  const body = readFileSync(new URL("../src/world-apex.mjs", import.meta.url), "utf8").match(/async function doorHoldingsOf\(holders\) \{[^]*?\n\}/)[0];
  assert.match(body, /return holdingsOfEach\(rows \?\? \[\], \[\.\.\.new Set\(/);
  assert.doesNotMatch(body, /holdingsOf\(/);
});
