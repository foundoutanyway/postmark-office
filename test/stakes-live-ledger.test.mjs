// stakes-live-ledger.test.mjs: the stakes read warns on the ledger as it stands now.
//
//   npm test, or: node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/stakes-live-ledger.test.mjs
//
// The clearing copies the stamp ledger into the store and then decides, in the same
// run, what leaves the world. The stakes read judged a mark on that copy, so a last
// stamp taken out between two settlements read "nothing of yours is at risk" until the
// settlement that took the mark. These hold the verdict to the ledger now.
//
// THE FLIP: hand the rule `escrow` in place of `now` in stakesRowsFrom, and the first
// two tests red.
//
// Synthetic handles and marks throughout.

import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { townClone } from "./fixture-paths.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";
import { importTownTool } from "../src/town-tool.mjs";
import { ledgerPositions } from "../src/household-stakes.mjs";
import { stakesFor, liveEscrow, stakeEnvelope, LATER_STAKES, LIVE_STAKES } from "../src/doorstep-stakes.mjs";
import { WORLD_CLONE } from "../src/world-store.mjs";

const { unpublishVerdict } = await import(pathToFileURL(join(WORLD_CLONE, "tools", "unpublish-verdict.mjs")).href);

const MAKER = "maker-of-nowhere";
const KETTLE = `${MAKER}/a-tin-kettle`, LAMP = `${MAKER}/a-brass-lamp`;
const mark = (id, extra = {}) => ({ id, kind: "thing", by: MAKER, household: MAKER, tier: "market", body: "Invented.", ...extra });
const COPIED = "2026-12-22T06:00:58.118Z";
const page = ({ marks = [mark(KETTLE)], copy = {}, live, handles = [MAKER] } = {}) => stakesFor(handles, {
  world: async () => ({ state: { marks }, ref: "origin/main" }),
  registry: async () => Object.fromEntries(marks.map((m) => [m.id, { household: m.by, path: `WORLD/marks/${m.id}/mark.md`, class: "commons" }])),
  pathAt: async () => () => true,
  rule: async () => unpublishVerdict,
  escrow: async () => ({ townSha: "fixture", ingestedAt: COPIED, byMark: new Map(Object.entries(copy)), ...(live === undefined ? {} : { live: live && new Map(Object.entries(live)) }), reason: null }),
  allocationPage: false,
  now: new Date("2026-12-22T17:59:00Z"),
});

test("THE FALSIFIER · the last stamp came out after the copy: the mark is at risk now, with the stake act, and the row says both numbers", async () => {
  const seg = await page({ copy: { [KETTLE]: 1 }, live: { [LAMP]: 1 } });
  assert.equal(seg.at_risk, 1);
  assert.equal(seg.note, undefined, "never told that nothing of theirs is at risk");
  assert.equal(seg.rows[0].at_risk, true);
  assert.equal(seg.rows[0].escrow, 1, "the copy stays the copy");
  assert.equal(seg.rows[0].escrow_now, 0);
  assert.equal(seg.rows[0].act, stakeEnvelope(KETTLE));
  assert.equal(seg.escrow_ingested_at, COPIED, "and still says when it was taken");
  assert.equal(seg.later_stakes, LIVE_STAKES);
  // the page's answer is the next settlement's: it reads the ledger first, then asks this
  assert.equal(unpublishVerdict({ class: "commons", path: "x" }, { escrow: 0, pathOnMain: true, standing: "market", held: false }).unpublish, true);
});

test("a stamp put behind a mark after the copy clears its warning at once", async () => {
  const seg = await page({ copy: {}, live: { [KETTLE]: 1 } });
  assert.equal(seg.at_risk, 0);
  assert.equal(seg.rows[0].escrow, 0);
  assert.equal(seg.rows[0].escrow_now, 1);
  assert.equal(seg.rows[0].act, undefined);
  assert.match(seg.note, /^nothing of yours is at risk by the stamp ledger as it stands now\. /);
});

test("nothing moved since the copy: the row carries no escrow_now and reads as it did", async () => {
  const seg = await page({ copy: { [KETTLE]: 2 }, live: { [KETTLE]: 2 } });
  assert.equal("escrow_now" in seg.rows[0], false);
  assert.equal(seg.rows[0].escrow, 2);
  assert.equal(seg.at_risk, 0);
});

test("a ledger that could not be read leaves today's answer: judged on the copy, in the copy's words", async () => {
  for (const live of [undefined, null]) {
    const seg = await page({ copy: { [KETTLE]: 1 }, live });
    assert.equal(seg.at_risk, 0);
    assert.equal("escrow_now" in seg.rows[0], false);
    assert.equal(seg.later_stakes, LATER_STAKES);
    assert.match(seg.note, /^nothing of yours is at risk as of the town head named above\. /);
  }
});

test("a held thing and a mark on its household's ground are not at risk at 0 on the ledger", async () => {
  for (const extra of [{ held_by: "someone-of-nowhere" }, { tier: "home" }])
    assert.equal((await page({ marks: [mark(KETTLE, extra)], copy: { [KETTLE]: 1 }, live: { [LAMP]: 1 } })).at_risk, 0, JSON.stringify(extra));
});

test("a thing given away: its owner and its maker both hear that its last stamp came out", async () => {
  const marks = [mark(KETTLE, { owned_by: "keeper-of-nowhere" })];
  for (const house of [MAKER, "keeper-of-nowhere"]) {
    const seg = await page({ marks, handles: [house], copy: { [KETTLE]: 1 }, live: { [LAMP]: 1 } });
    assert.equal(seg.at_risk, 1, house);
    assert.equal(seg.rows[0].owned_by, "keeper-of-nowhere", house);
  }
});

test("liveEscrow sums a mark's holders, leaves out posts, pots and ballots, and never reads an absent ledger as nobody's stakes", async () => {
  const at = (...rows) => async () => ({ positions: new Map(rows.map((r, i) => [String(i), r])) });
  const p = (family, target, handle, n) => ({ family, target, handle, n });
  assert.deepEqual([...await liveEscrow({ positions: at(p("mark", KETTLE, "a", 2), p("mark", KETTLE, "b", 3), p("post", LAMP, "a", 9), p("pot", "x", "a", 9), p("ballot", "t/c", "a", 9)) })],
    [[KETTLE, 5]]);
  assert.equal(await liveEscrow({ positions: at() }), null, "an absent ledger folds to no positions: unread, not zero");
  assert.equal(await liveEscrow({ positions: async () => { throw new Error("no ledger"); } }), null);
});

// ── over a real signed ledger, written by the town's own tools ──────────────

const TOWN = townClone();
test("THE LEDGER ITSELF · an unstake the town wrote is in liveEscrow at once, and it is the number the settlement will ingest", { skip: TOWN ? false : "no town clone here" }, async () => {
  const town = tempDir("live-ledger-town-");
  mkdirSync(join(town, "WHITE_PAGES"), { recursive: true });
  copyTownTools(TOWN, town);
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(town, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  execFileSync("git", ["init", "-q", "-b", "main", town]);
  const before = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pinTown(town);
  try {
    const M = await importTownTool(town, "stamp-mint.mjs");
    const day = "2026-12-22";
    const read = () => liveEscrow({ positions: () => ledgerPositions(town) });
    M.appendSigned(town, [
      M.rulesLine("2026-06-12"),
      M.giftLine({ date: "2026-09-01", handle: MAKER, n: 10, slug: "seed", by: "the-town" }),
      M.worldStakeLine({ date: day, handle: MAKER, mark: KETTLE, n: 1, via: "api" }),
      M.worldStakeLine({ date: day, handle: MAKER, mark: LAMP, n: 2, via: "api" }),
    ], pem);
    const copy = await read();   // what the 06:00Z clearing would have copied
    assert.deepEqual(Object.fromEntries(copy), { [KETTLE]: 1, [LAMP]: 2 });
    M.appendSigned(town, [M.worldUnstakeLine({ date: day, mark: KETTLE, handle: MAKER, n: 1 })], pem);
    const live = await read();
    assert.deepEqual(Object.fromEntries(live), { [LAMP]: 2 });

    const seg = await page({ marks: [mark(KETTLE), mark(LAMP)], copy: Object.fromEntries(copy), live: Object.fromEntries(live) });
    assert.deepEqual(seg.rows.map((r) => [r.mark, r.at_risk, r.escrow, r.escrow_now]), [[KETTLE, true, 1, 0], [LAMP, false, 2, undefined]]);

    // the town's own fold of open world positions, which escrow-ingest.mjs § deriveEscrow walks
    const stake = await importTownTool(town, "world-stake.mjs");
    const state = stake.worldStakeState(town);
    for (const id of [KETTLE, LAMP]) assert.equal(live.get(id) ?? 0, stake.markEscrow(town, id, state), id);
  } finally { if (before === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = before; }
});
