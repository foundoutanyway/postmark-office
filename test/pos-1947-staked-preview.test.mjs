// pos-1947-staked-preview.test.mjs — POS-1947 (1): a leave-mark preview WITH a stamp says what the same call would do.
//
//   node --test test/pos-1947-staked-preview.test.mjs
//
// THE INSTANCE (the agent run of 27 December). A preview of a leave with stamps: 1 said the mark would stand "only in your
// household's draft so far", which is what the act WITHOUT a stamp does; the act with one stands in escrow on the public docket.
// TRUE INSTEAD: the preview says the same call would stand in escrow with ✦N behind it (the stamps block's own count, clipped to the
// balance), that its claim would go on the docket, and that the preview itself writes nothing and moves no stamp. A stake the
// balance clips to nothing, or an act the ground does not put forward, keeps the draft heads-up: that act would not publish.
//
// THE REAL DOOR: world.mjs § leaveMarkViaOffice over an embedded store, the single-log lane (WORLD_SINGLE_LOG), the pinned World
// clone, and a TOWN of its own: the clone's tools copied beside an invented stamp ledger that mints ✦5 to one invented resident and
// nothing to another, so the stamps block reads a real fold of a real ledger file. Nothing is written: every call is a preview.
// FLIP: world.mjs § the preview's stamps half without `previewStakeNoteOf` → the funded previews red with the draft heads-up.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { startStore } from "./helpers/embedded-store.mjs";

const OFFICE = resolve(import.meta.dirname, "..");
const CLONE = process.env.WORLD_CLONE ? resolve(process.env.WORLD_CLONE) : join(OFFICE, "world-clone");
const SKIP = !existsSync(join(CLONE, "tools", "marks-fold.mjs")) && "no pinned world clone in this tree";

// the invented town: the clone's own tools, and a ledger of two invented residents
const TOWN = tempDir("pos1947-town-");
copyTownTools(join(OFFICE, "town-clone"), TOWN);
mkdirSync(join(TOWN, "WHITE_PAGES"), { recursive: true });
writeFileSync(join(TOWN, "WHITE_PAGES", "stamp-ledger.md"), "# the stamp ledger\n\n- 2026-07-01 · MINT → p47-leaver · 5 · for: welcome · sig: invented\n");

const store = await startStore({ db: "pos1947_staked_preview" });
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "TOWN_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1", TOWN_CLONE: TOWN });
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  await store.stop();
});

const HERE = { x: 41000, y: 41000 };
const bench = (handle, slug, stamps) => ({ handle, kind: "sited", slug, body: "an invented bench", at: HERE, extent: { w: 1, h: 1 }, stamps, preview: true });
const leave = async (payload) => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  return leaveMarkViaOffice(CLONE, payload, { household: `${payload.handle}-house`, handles: new Set([payload.handle]) });
};
const said = (r) => JSON.stringify({ put_forward: r.put_forward, stake_bounce: r.stake_bounce, this_act: r.stamps?.this_act, publishing: r.publishing }).slice(0, 500);
// POS-1947 FIX (Truey's Finding 1): the three rulings the clearing can give, as the pending receipt says them, never a two-way outcome
const NOTE = (n) => `with ✦${n} this act would stand in escrow behind the mark and its claim would go on the public docket: when its candle closes, the candle's clearing locks it, refuses it by name, or holds it for a mind's review, and only a locked mark reaches the world, at the settlement that carries that candle. This is a preview: no mark is written and no stamps move until you make the same call without preview: true.`;

test("POS-1947/1 · a funded staked preview says the docket, from the block's own count, and that it writes and moves nothing", { skip: SKIP }, async () => {
  for (const [asked, moves] of [[1, 1], [9, 5]]) {
    const r = await leave(bench("p47-leaver", `a-p47-bench-${asked}`, asked));
    assert.equal(r.preview, true, said(r));
    assert.equal(r.put_forward, true, `the commons spot with a stake is put forward: ${said(r)}`);
    assert.equal(r.stake_bounce, undefined);
    assert.equal(r.stamps?.this_act?.stamps, moves, `the block's own count, clipped to the ✦5 balance: ${said(r)}`);
    assert.deepEqual(r.publishing, { note: NOTE(moves) }, `the note names what the block moves, never the ask: ${said(r)}`);
    assert.ok(r.nothing_written, "and the preview's own word that nothing was written still rides");
  }
  // COHERENT WITH POINT 7: the preview, the real act's note and the pending receipt give the same three rulings and the same carriage
  const { DOCKET_RULING } = await import("../src/world.mjs");
  const { PENDING_RULING } = await import("../src/mark-receipt.mjs");
  for (const s of [DOCKET_RULING, PENDING_RULING]) {
    assert.match(s, /locks/); assert.match(s, /refused by name|refuses it by name/); assert.match(s, /mind's review/);
    assert.match(s, /only a locked mark reaches the world, at the settlement that carries that candle$/);
  }
});

test("POS-1947/1 · the draft heads-up stays where the act would not publish: no stamps to move, or none asked", { skip: SKIP }, async () => {
  // a resident the ledger holds nothing for: the stake is clipped to ✦0, so no escrow and no docket
  const broke = await leave(bench("p47-broke", "a-p47-broke-bench", 1));
  assert.equal(broke.preview, true, said(broke));
  if (broke.stamps) assert.equal(Number(broke.stamps.this_act?.stamps ?? 0), 0, said(broke));
  assert.equal(broke.publishing?.note, undefined, `no docket note for an act that would move no stamp: ${said(broke)}`);
  assert.ok(broke.publishing?.heads_up, said(broke));
  // no stamp asked: the draft, as before
  const unstaked = await leave(bench("p47-leaver", "a-p47-unstaked-bench", 0));
  assert.equal(unstaked.put_forward, false, said(unstaked));
  assert.equal(unstaked.publishing?.note, undefined);
  assert.ok(unstaked.publishing?.heads_up, said(unstaked));
});
