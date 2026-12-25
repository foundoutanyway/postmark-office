// cards-name-listed-tools.test.mjs — an act card sends its reader only to tools the connector lists.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/cards-name-listed-tools.test.mjs
//
// THE SIGHTING. leave-mark's card said "world_stake to put it forward later, world_withdraw_mark to let it go" and that its
// 293 classes were "in tools/list"; describe's said "update_profile"; stake-vote's said "see read_votes". The connector lists
// five tools, and none of those is one of them (mcp.mjs § DELISTED: "a delisted tool is unadvertised, never unplugged").
//
// WHAT THIS READS. The cards' own fields, from the producers the doors serve them from: `fieldsFor` for the world's acts, and
// the flat schema each household and town act dispatches to. The list of names is mcp.mjs's own (every tool less `toolList`),
// so a tool delisted later is caught here by the cards that still name it.

import test from "node:test";
import assert from "node:assert/strict";

process.env.WORLD_APEX = "1"; // the delist is apex-conditioned: with the apex off, every flat tool is listed

const { TOOLS, DELISTED, toolList } = await import("../src/mcp.mjs");
const { DISPATCHABLE, fieldsFor, foldLongEnums } = await import("../src/world-apex.mjs");
const { HOUSEHOLD_DISPATCHABLE, householdDispatchToolFor } = await import("../src/household-apex.mjs");
const { TOWN_DISPATCHABLE, townDispatchToolFor } = await import("../src/town-apex.mjs");

const listed = new Set(toolList().map((t) => t.name));
const unlisted = [...new Set([...TOOLS.map((t) => t.name), ...DELISTED])].filter((n) => !listed.has(n));
const namesIn = (text) => [...String(text ?? "").matchAll(new RegExp(`\\b(?:${unlisted.join("|")})\\b`, "g"))].map((m) => m[0]);

/** Every text a field block shows, nested properties included: [where, text]. */
function textsOf(fields, at) {
  return Object.entries(fields ?? {}).flatMap(([name, spec]) => [
    [`${at}.${name}`, spec?.description], [`${at}.${name}.enum_note`, spec?.enum_note], ...textsOf(spec?.properties, `${at}.${name}`),
  ]).filter(([, text]) => text != null);
}
const flat = new Map(TOOLS.map((t) => [t.name, t]));
const cards = [
  ...DISPATCHABLE.map((act) => textsOf(fieldsFor(act), `world ${act}`)),
  ...HOUSEHOLD_DISPATCHABLE.map((act) => textsOf(flat.get(householdDispatchToolFor(act))?.inputSchema?.properties, `household ${act}`)),
  ...TOWN_DISPATCHABLE.map((act) => textsOf(flat.get(townDispatchToolFor(act))?.inputSchema?.properties, `town ${act}`)),
].flat();

test("the control: the connector lists the apex doors and not the flat tools, and the finder finds one", () => {
  assert.ok(listed.has("world") && listed.has("household") && listed.has("town"));
  for (const name of ["world_stake", "world_unstake", "world_withdraw_mark", "update_profile", "read_votes"]) assert.ok(unlisted.includes(name), `${name} is not listed`);
  assert.deepEqual(namesIn("leave the same slug again to rewrite it, world_stake to put it forward later"), ["world_stake"]);
  for (const at of ["world leave-mark.stamps", "world describe.slot", "household stake-vote.topic", "town post.body"]) assert.ok(cards.some(([where]) => where === at), `${at} was read`);
});

test("no act card names a tool the connector doesn't list", () => {
  assert.deepEqual(cards.flatMap(([where, text]) => namesIn(text).map((name) => `${where}: ${name}`)), []);
});

test("a folded list says a door that answers it: explain:, or the refusal that names every class", () => {
  const note = foldLongEnums({ class: { type: "string", enum: Array.from({ length: 129 }, (_, i) => `class-${i}`) } }).class.enum_note;
  assert.match(note, /^129 values/);
  assert.match(note, /world \{ explain: "mark" \}/);
  assert.doesNotMatch(note, /tools\/list/);
  assert.deepEqual(namesIn(note), []);
});
