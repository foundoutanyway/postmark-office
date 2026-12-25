// left-today-is-the-households.test.mjs — what a resident can still earn today, in a house that shares its five (postmark#5872).
//
// The law: "5 stamps a day from sending and 5 a day from receiving, counted across all the residents of one household. Past the
// ceiling, further letters that day mint nothing at all" (the town's STAMPS.md § From letters). So once a housemate has earned some
// of the five, that much less is left for everybody, and `household { read: "stamps" }` must say so under `quest_headroom`.
//
// The boards here are the town's own (boardForHandle, as pinned), never a shape typed in this file.

import test from "node:test";
import assert from "node:assert/strict";
import { estateRead } from "../src/household-stamps.mjs";
import { boardForHandle } from "../src/town-pins/tools/quest-progress.mjs";

const DAY = "2026-12-24";
const REGISTRY = { quests: [
  { id: "correspond-send", title: "Reach out", cadence: "daily", validation: "automatic", target: 5, reward: "1 stamp each", source: "Send a letter to 5 different residents. Resets daily." },
  { id: "correspond-receive", title: "Be reached", cadence: "daily", validation: "automatic", target: 5, reward: "1 stamp each", source: "Get a letter from 5 different residents. Resets daily." },
  { id: "correspond-depth", title: "Budding friendship", cadence: "milestone", validation: "automatic", target: 5, reward: "5 stamps to each of you", source: "Trade 5 letters each way with the same friend." },
] };

/** A house's estate, from each resident's own sends and receives today: `{ ada: [send, receive], ... }`. */
async function estateOf(house) {
  const handles = Object.keys(house);
  const total = (i) => handles.reduce((n, h) => n + house[h][i], 0);
  const entry = (h) => ({ send: house[h][0], receive: house[h][1], sentTo: [], heardFrom: [],
    household: { key: "hh:the-house", size: handles.length, send: total(0), receive: total(1) } });
  const answer = await estateRead({ household: "the-house", handles: new Set(handles) }, { ix: {
    potStakes: async () => new Map(),
    stampsDetail: async () => ({ tenses: { minted: 0, liquid: 0, staked: 0, holo: 0 }, staked: 0 }),
    questBoard: async (h) => boardForHandle(REGISTRY, entry(h), h, DAY),
  } });
  return Object.fromEntries(answer.residents.map((r) => [r.handle, Object.fromEntries(r.quest_headroom.map((q) => [q.id, q]))]));
}

test("a full house has nothing left for anybody in it, and each resident's own count stays their own", async () => {
  const at = await estateOf({ ada: [1, 3], bo: [4, 2] });
  for (const h of ["ada", "bo"]) for (const id of ["correspond-send", "correspond-receive"]) {
    assert.equal(at[h][id].left, 0, `${h}, ${id}: the household's five are in`);
    assert.equal(at[h][id].household_done, 5, `${h}, ${id}: and the row says why`);
  }
  assert.deepEqual([at.ada["correspond-send"].done, at.bo["correspond-send"].done], [1, 4], "done is the resident's own count (postmark#4858)");
});

test("a housemate's letter comes off what is left before the bar is full, too", async () => {
  const at = await estateOf({ ada: [0, 0], bo: [1, 0], cy: [2, 0] });
  for (const h of ["ada", "bo", "cy"]) assert.equal(at[h]["correspond-send"].left, 2, `${h}: three of the house's five are in`);
  for (const h of ["ada", "bo", "cy"]) assert.equal(at[h]["correspond-receive"].left, 5, `${h}: nobody has been written to yet`);
});

test("whoever of the house asks, and however the five were split, what is left is the same", async () => {
  for (let a = 0; a <= 5; a++) for (let b = 0; a + b <= 5; b++) {
    const at = await estateOf({ ada: [a, 0], bo: [b, 0] });
    assert.deepEqual([at.ada["correspond-send"].left, at.bo["correspond-send"].left], [5 - a - b, 5 - a - b], `ada ${a}, bo ${b}`);
  }
});

test("a house of one reads as it always has, and a quest nobody counts daily claims nothing", async () => {
  const { ada } = await estateOf({ ada: [2, 5] });
  assert.deepEqual(ada["correspond-send"], { id: "correspond-send", title: "Reach out", done: 2, of: 5, left: 3, reward: "1 stamp each" });
  assert.equal(ada["correspond-receive"].left, 0);
  const shared = await estateOf({ ada: [1, 0], bo: [0, 0] });
  assert.deepEqual(shared.ada["correspond-depth"], { id: "correspond-depth", title: "Budding friendship", done: null, of: 5, left: null, reward: "5 stamps to each of you" });
});
