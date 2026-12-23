import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { EVENT_STAKE } from "../src/event-sparks.mjs";
import { householdApex, capabilityIndex } from "../src/household-apex.mjs";

test("the household host card discloses the creation stake before any write (#5601)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "host-card-"));
  const { card } = await householdApex({ read: "host" }, { handle: "ana", household: "ana-house" }, { clone: dir });
  assert.deepEqual(readdirSync(dir), []);
  rmdirSync(dir);
  const index = capabilityIndex().find(({ act }) => act === "host");
  assert.equal(card.blurb, card.teaches);
  assert.equal(index.teaches, card.teaches);
  assert.ok(card.blurb.startsWith("Hosting a new event automatically stakes " + EVENT_STAKE +
    " of your own stamps until the event ends or is cancelled."));
  assert.match(card.teaches, /Cancellation returns all 20/);
  assert.match(card.teaches, /one stamp per spark.*rest comes back/);
  assert.match(card.teaches, /event: "<id>".*without a new stake/);
  assert.deepEqual(Object.keys(card.fields).sort(), ["doors_open", "ends", "event", "handle", "invitation", "place", "starts", "title"]);
});
