// pos1480-delivered-twin.test.mjs — POS-1480: the twin strip `withoutDeliveredState` (test/helpers/twin-golden.mjs) takes the delivered
// state out of exactly the letters the by-id read would give it to: an inbox copy with a known (non-empty) `delivered_at`. An inbox copy
// whose time is empty is not delivered as far as the read knows (queries.mjs § deliveryOf), so a delivered claim on it is a real difference
// and must stay to be compared. Literal, invented letters only.
//
//   node --test test/pos1480-delivered-twin.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { withoutDeliveredState } from "./helpers/twin-golden.mjs";

const DELIVERED = { state: "delivered", delivered: true };

test("an inbox copy with an empty delivery time keeps a delivered claim, and nothing is counted", () => {
  const letter = { id: "pos1480-wren-to-ivo-empty", box: "inbox", delivered_at: "", delivery: DELIVERED, subject: "the kettle" };
  const text = JSON.stringify(letter);
  const { out, found } = withoutDeliveredState("empty time", text);
  assert.equal(found, 0);
  assert.deepEqual(JSON.parse(out), letter);
});

test("the same copy with a known delivery time loses exactly that field, and is counted once", () => {
  const letter = { id: "pos1480-wren-to-ivo-known", box: "inbox", delivered_at: "2026-11-21T00:00:14.000Z", delivery: DELIVERED, subject: "the kettle" };
  const { out, found } = withoutDeliveredState("known time", JSON.stringify(letter));
  assert.equal(found, 1);
  const { delivery, ...rest } = letter;
  assert.deepEqual(JSON.parse(out), rest);
});
