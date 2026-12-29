import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { EVENT_STAKE, EVENT_SPARKS_MAX } from "../src/event-sparks.mjs";
import { HOSTING_CARD } from "../src/events.mjs";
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
  // POS-1808/keep-the-limit-shorter-line (Darko): the slim bare index carries his exact host line; the whole card stays at read: "host"
  assert.equal(index.teaches, `Put an event on the calendar: a title, a place (a standing mark, or a point), a start and an end. ${EVENT_STAKE} of your own stamps are held until it ends, then all come home. You choose which sparks to keep, one stamp lent behind each, or switch on keep_all_sparks. With event: "<id>" it amends one you host. The whole card: read: "host".`);
  assert.ok(card.teaches.includes(HOSTING_CARD), "the whole card, not the index line");
  // POS-1808 (Wright's addition 4): the card, in his order — what is held and that all of it comes home; at the end the host
  // chooses; each kept spark has one stamp LENT behind it, home if it is taken back; or keep_all_sparks does it for them
  assert.ok(card.blurb.startsWith(`Hosting a new event: ${EVENT_STAKE} of your own stamps are held while the event runs, and all ${EVENT_STAKE} come home when it ends (or if it is cancelled).`));
  assert.equal(HOSTING_CARD.match(/\d+/g).filter((n) => n === String(EVENT_STAKE)).length, 3, "the card's 20s are EVENT_STAKE's (held, home) and EVENT_SPARKS_MAX's");
  assert.equal(EVENT_SPARKS_MAX, EVENT_STAKE, "the card's one 'up to 20' is the spark cap");
  const order = ["are held while the event runs", "you choose which to keep", "one of your stamps lent behind it", "comes home if you take the spark back", "keep_all_sparks"]
    .map((words) => card.teaches.indexOf(words));
  assert.ok(order.every((at) => at >= 0), `every part of the card is there: ${order}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in Wright's order");
  assert.doesNotMatch(card.teaches, /\bspent\b|\bspend\b/, "a kept spark's stamp is lent, never spent");
  assert.match(card.teaches, /one of your stamps lent behind it, wherever it stands/, "Wright's fitted clause (POS-1808 FIX 2), in his final words");
  // Wright's final words, made true of the build: one spark per conversation, and one at the event's place when nobody spoke
  assert.match(card.teaches, /one for each conversation it held \(or one, if nobody spoke\), up to 20, and you choose which to keep/);
  assert.doesNotMatch(card.teaches, /private/i, "a draft is not called private (POS-752)");
  assert.match(card.teaches, /event: "<id>".*without a new stake/);
  assert.deepEqual(Object.keys(card.fields).sort(), ["doors_open", "ends", "event", "handle", "invitation", "keep_all_sparks", "place", "starts", "title"]);
});

test("the town door's card for the same act discloses the same stake: post, class \"event\"", async () => {
  const { card } = await townApex({ read: "post" }, null, { schemas: {}, schemaRequired: {} });
  // each class's own sentences, so the idea's stake or the bug's "takes no stake" can't stand in for the event's
  const event = (text) => text.split(/class: \"event\"/).slice(1).join("").split(/class:? \"(?:quest|bug|ballot)\"/)[0];
  const stake = new RegExp(`(?:stakes|same stake:) ${EVENT_STAKE} of your own stamps`);
  // postmark#5862: a reader of this card alone learns that posting an event holds 20 of their own stamps, and when they come back.
  // Until POS-1808 it said "stakes 20 … Closing it returns all 20; when it ends, one stamp per spark stays staked and the rest comes back"
  assert.ok(event(card.teaches).includes(HOSTING_CARD), "the approved hosting card, whole, in the event's own sentences");
  assert.match(event(card.teaches), new RegExp(`${EVENT_STAKE} of your own stamps are held while the event runs`), "what is held");
  assert.match(event(card.teaches), new RegExp(`all ${EVENT_STAKE} come home when it ends \\(or if it is cancelled\\)`), "and when it comes back");
  assert.doesNotMatch(event(card.teaches), /stays staked/, "nothing stays staked unless the host keeps a spark");
  // the card's "cancelled" is this door's `close`: the close card and the tool's own description both say so
  const close = (await townApex({ read: "close" }, null, { schemas: {}, schemaRequired: {} })).card;
  assert.match(close.teaches, /an event closes as cancelled/);
  assert.match(TOWN_TOOL.description, /do: "close" \(an event closes as cancelled\)/);
  assert.equal(card.blurb, card.teaches);
  assert.match(event(TOWN_TOOL.description), stake, "the town tool's own description, which every agent is handed");
  // POS-1808: the card says the switch can be turned on when posting or by amending, so both field lists name it
  assert.match(event(TOWN_TOOL.description), /doors_open\?, keep_all_sparks\? \}/, "the tool's event arguments");
  const amend = (await townApex({ read: "amend" }, null, { schemas: {}, schemaRequired: {} })).card;
  assert.match(amend.teaches, /class "event": title, body, place, starts, ends, doors_open, keep_all_sparks\. class "bug"/, "the amend card's event fields");
  assert.match(event(TOOLS.find((t) => t.name === "town_post").description), stake, "the flat verb that still answers");
});
