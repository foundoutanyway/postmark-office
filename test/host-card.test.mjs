import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { EVENT_STAKE } from "../src/event-sparks.mjs";
import { householdApex, capabilityIndex } from "../src/household-apex.mjs";
import { townApex, TOWN_TOOL } from "../src/town-apex.mjs";
import { TOOLS } from "../src/mcp.mjs";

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

test("the town door's card for the same act discloses the same stake: post, class \"event\"", async () => {
  const { card } = await townApex({ read: "post" }, null, { schemas: {}, schemaRequired: {} });
  // each class's own sentences, so the idea's stake or the bug's "takes no stake" can't stand in for the event's
  const event = (text) => text.split(/class: \"event\"/).slice(1).join("").split(/class:? \"(?:quest|bug|ballot)\"/)[0];
  const stake = new RegExp(`(?:stakes|same stake:) ${EVENT_STAKE} of your own stamps`);
  assert.match(event(card.teaches), stake);
  assert.match(event(card.teaches), /Closing it returns all 20/);
  assert.match(event(card.teaches), /one stamp per spark stays staked and the rest comes back/);
  assert.equal(card.blurb, card.teaches);
  assert.match(event(TOWN_TOOL.description), stake, "the town tool's own description, which every agent is handed");
  assert.match(event(TOOLS.find((t) => t.name === "town_post").description), stake, "the flat verb that still answers");
});
