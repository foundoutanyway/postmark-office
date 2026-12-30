// doorstep-stakes.test.mjs — the ninth doorstep segment: your marks, the escrow
// behind each, which stand at risk at the next settlement (postmark#2919).
//
// THE FALSIFIER THE ISSUE NAMES: a fixture household with one mark at escrow 0
// → the segment names it FIRST, with the crossing time and the stake envelope;
// flip reds. The fixture below carries the four shapes the sweep tells apart —
// a commons mark at ✦0 (at risk), a commons mark at ✦2 (not), a home-class
// parcel at ✦0 (never swept), a founding mark the registry does not hold at ✦0
// (never swept) — because a predicate that reads only the number would flag two
// of them wrongly and pass a test with one mark in it.
//
// THE FLIPS, run 2026-09-18 against commit `fb36916` of this branch:
//   1. src/doorstep-stakes.mjs § stakesRowsFrom, `cls === "commons" && escrow === 0`
//      → `escrow === 0` (the number alone): 5 of 11 red — the four-shape test
//      ("a home-class parcel at ✦0 is NOT at risk", "founding estate is NOT at
//      risk"), and every test that pins the order, because two more rows became
//      at-risk and sorted ahead.
//   2. the `rows.sort(...)` line removed: 5 of 11 red — "the at-risk mark is
//      FIRST" and every order pin.
//
// The escrow reader is proven the way `docketEscrow` is (test/stake-held.test.mjs):
// a narrow pool stand-in that answers the two statements and throws on any other,
// because there is no lab store — the box's world2_dev IS prod.

import test from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";

import { stakesRowsFrom, stakesFor, doorstepStakes, stakeEnvelope, REGISTRY_PATH, SWEEP_RULE } from "../src/doorstep-stakes.mjs";
import { pathAtRef } from "../src/world-branches.mjs";
import { WORLD_CLONE } from "../src/world-store.mjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { nextSettlement, SETTLEMENT_CLOCK } from "../src/world-forecast.mjs";
import { DOORSTEP_SEGMENTS } from "../src/queries.mjs";
import { HOUSEHOLD_READABLE, HOUSEHOLD_READ_ENUM, HOUSEHOLD_READ_FIELDS, HOUSEHOLD_READS } from "../src/household-apex.mjs";
import { fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";

// ── the fixture household ───────────────────────────────────────────────────
const MARKS = [
  { id: "berthillon/chez-antoine", kind: "parcel", by: "berthillon", household: "berthillon", at: { x: 1, y: 1 } },
  { id: "berthillon/cone-coing", kind: "sited", by: "berthillon", household: "berthillon", at: { x: 2, y: 2 } },
  { id: "berthillon/the-orchard-bench", kind: "sited", by: "berthillon", household: "berthillon", at: { x: 3, y: 3 } },
  { id: "berthillon/the-old-lantern", kind: "sited", by: "berthillon", household: "berthillon", at: { x: 4, y: 4 } },
  { id: "someone-else/their-mark", kind: "sited", by: "someone-else", household: "someone-else", at: { x: 9, y: 9 } },
];
const REGISTRY = {
  "berthillon/chez-antoine": { household: "berthillon", path: "WORLD/marks/berthillon/chez-antoine/mark.md", class: "home" },
  "berthillon/cone-coing": { household: "berthillon", path: "WORLD/marks/berthillon/cone-coing/mark.md", class: "commons" },
  "berthillon/the-orchard-bench": { household: "berthillon", path: "WORLD/marks/berthillon/the-orchard-bench/mark.md", class: "commons" },
  // the-old-lantern is founding estate: absent from the registry
  "someone-else/their-mark": { household: "someone-else", path: "WORLD/marks/someone-else/their-mark/mark.md", class: "commons" },
};
const ESCROW = new Map([["berthillon/chez-antoine", 0], ["berthillon/cone-coing", 2], ["berthillon/the-orchard-bench", 0], ["berthillon/the-old-lantern", 0]]);
const HEAD = "276f1d20fbbea5da5e4f50531c5366f4690eb000";
// THE SWEEP'S OWN RULE (postmark#3757), from the pinned world clone: the same
// function the settlement's unpublish loop calls, never a copy of it.
const VERDICT = await import(pathToFileURL(join(WORLD_CLONE, "tools", "unpublish-verdict.mjs")).href);
const PRESENT = new Set(Object.values(REGISTRY).map((e) => e.path));   // every registered path is on main here
const onMain = (path) => PRESENT.has(path);
const readers = (over = {}) => ({
  rule: async () => VERDICT.unpublishVerdict,
  pathAt: async (ref) => { assert.equal(ref, "origin/main", "the path is asked at the ref the registry was read at"); return onMain; },
  world: async () => ({ state: { marks: MARKS }, ref: "origin/main", sha: "abc" }),
  registry: async (ref) => { assert.equal(ref, "origin/main", "the registry is read at the ref the world was"); return REGISTRY; },
  escrow: async () => ({ townSha: HEAD, byMark: ESCROW, reason: null }),
  now: new Date("2026-09-18T04:10:00Z"),
  ...over,
});

test("THE FALSIFIER · the one mark at ✦0 is named FIRST, with the settlement's time and the stake envelope", async () => {
  const seg = await stakesFor(["berthillon"], readers());
  assert.equal(seg.rows[0].mark, "berthillon/the-orchard-bench", "the at-risk mark is FIRST");
  assert.equal(seg.rows[0].at_risk, true);
  assert.equal(seg.rows[0].escrow, 0);
  assert.equal(seg.rows[0].class, "commons");
  assert.equal(seg.rows[0].act, stakeEnvelope("berthillon/the-orchard-bench"));
  assert.equal(seg.rows[0].act, 'world { do: "stake", args: { mark: "berthillon/the-orchard-bench", stamps: 1 } }');
  assert.equal(seg.next_settlement.at, "2026-09-18T06:00:00.000Z", "the first settlement after now — the sweep's clock, 06:00/18:00Z");
  assert.equal(seg.next_settlement.at, nextSettlement(new Date("2026-09-18T04:10:00Z")));
  assert.equal(seg.clock, SETTLEMENT_CLOCK);
  assert.match(seg.clock, /not the ferry's 00:00\/12:00Z crossing/, "the segment says which clock it reads");
  assert.equal(seg.at_risk, 1);
  assert.equal(seg.count, 4, "every published mark of the handle, not only the at-risk ones");
  assert.equal(seg.escrow_at_town_sha, HEAD, "the freshness stamp names its own source");
});

test("the sweep's other three shapes are NOT at risk: a commons mark with stamps, a home-class parcel at ✦0, founding estate at ✦0", async () => {
  const seg = await stakesFor(["berthillon"], readers());
  const by = Object.fromEntries(seg.rows.map((r) => [r.mark, r]));
  assert.equal(by["berthillon/cone-coing"].at_risk, false, "✦2 behind it");
  assert.equal(by["berthillon/cone-coing"].escrow, 2);
  assert.equal(by["berthillon/chez-antoine"].at_risk, false, "a home-class parcel at ✦0 is NOT at risk — the sweep never takes a home row");
  assert.equal(by["berthillon/chez-antoine"].class, "home");
  assert.equal(by["berthillon/the-old-lantern"].at_risk, false, "founding estate is NOT at risk — absent from the registry, it stays published");
  assert.equal(by["berthillon/the-old-lantern"].class, null);
  for (const r of seg.rows) if (!r.at_risk) assert.equal(r.act, undefined, "the act rides only an at-risk row");
  assert.deepEqual(seg.rows.map((r) => r.mark),
    ["berthillon/the-orchard-bench", "berthillon/chez-antoine", "berthillon/cone-coing", "berthillon/the-old-lantern"],
    "at-risk first, then by id");
  assert.ok(!seg.rows.some((r) => r.mark.startsWith("someone-else/")), "another resident's marks are not on this page");
});

test("the rows are pure over (handles, marks, registry, byMark, rule, pathOnMain) — the sweep's own inputs and its own rule", () => {
  const pure = { rule: VERDICT.unpublishVerdict, pathOnMain: onMain };
  const rows = stakesRowsFrom({ handles: ["berthillon"], marks: MARKS, registry: REGISTRY, byMark: ESCROW, ...pure });
  assert.equal(rows.length, 4);
  assert.equal(rows[0].mark, "berthillon/the-orchard-bench");
  // a mark the projection has no row for reads ✦0 — that is `escrowAbsentAmong`'s own reading of the Map
  const sparse = stakesRowsFrom({ handles: ["berthillon"], marks: MARKS, registry: REGISTRY, byMark: new Map([["berthillon/cone-coing", 2]]), ...pure });
  assert.equal(sparse.find((r) => r.mark === "berthillon/the-orchard-bench").escrow, 0);
  assert.equal(sparse.find((r) => r.mark === "berthillon/the-orchard-bench").at_risk, true);
});

test("THE TWO ABSENCES · a projection that REFUSED lists the marks with escrow null and at_risk null under an `unavailable` line — never ✦0", async () => {
  const seg = await stakesFor(["berthillon"], readers({ escrow: async () => ({ townSha: HEAD, byMark: null, reason: "escrow_projection cannot answer at town 276f1d20 (migration 014 not applied, or this sha not ingested) — what stands behind these marks is unknown, not zero" }) }));
  assert.match(seg.unavailable, /unknown, not zero/);
  assert.equal(seg.at_risk, null, "not measured is not zero");
  assert.equal(seg.count, 4, "what you hold is still listed");
  for (const r of seg.rows) { assert.equal(r.escrow, null); assert.equal(r.at_risk, null); assert.equal(r.act, undefined); }
  assert.equal(seg.note, undefined, "no 'nothing at risk' sentence on an unmeasured page");
  // and a reader that THROWS is the same absence, disclosed
  const thrown = await stakesFor(["berthillon"], readers({ escrow: async () => { throw new Error("connection refused"); } }));
  assert.match(thrown.unavailable, /could not be read \(the record did not answer\)/); // POS-657: never the error's own text
  assert.equal(thrown.at_risk, null);
});

test("an office with no docket store configured says so, through the doorstep's own reader", async () => {
  const saved = { PG: process.env.WORLD2_PG, URL: process.env.WORLD2_PG_URL };
  delete process.env.WORLD2_PG; delete process.env.WORLD2_PG_URL;
  try {
    const seg = await doorstepStakes("berthillon", { world: readers().world, registry: readers().registry });
    assert.match(seg.unavailable, /keeps no docket store/);
    assert.equal(seg.count, 4);
    assert.equal(seg.at_risk, null);
  } finally {
    if (saved.PG !== undefined) process.env.WORLD2_PG = saved.PG;
    if (saved.URL !== undefined) process.env.WORLD2_PG_URL = saved.URL;
  }
});

test("a quiet page says so, and an empty one points at the portfolio", async () => {
  const quiet = await stakesFor(["berthillon"], readers({ escrow: async () => ({ townSha: HEAD, byMark: new Map([["berthillon/the-orchard-bench", 1], ["berthillon/cone-coing", 2]]), reason: null }) }));
  assert.equal(quiet.at_risk, 0);
  assert.match(quiet.note, /^nothing of yours is at risk as of the town head named above\. /);
  const empty = await stakesFor(["nobody"], readers());
  assert.equal(empty.count, 0);
  assert.match(empty.note, /no published mark of yours stands on world main/);
  assert.match(empty.read_the_rest, /world \{ read: "leave-mark" \}/, "the portfolio's own grammar");
});

// WLD-51 (Wright, 2026-11-03 19:25 EST): the warning states the frame it was read in. The words are spelled here, not
// imported, so a changed sentence or a surface that stops saying it reds on this assertion. SWEEP_RULE is the verbatim
// ruling and does not carry it; the existing optional prose does, and no field is added.
const FRAME = "This reads the world as of the last settlement. A thing set down since then can change what the next sweep takes.";
const KNOWN_KEYS = new Set(["next_settlement", "clock", "rule", "unavailable", "registry_unavailable", "escrow_at_town_sha", "escrow_ingested_at",
  "catches_up_at", "later_stakes", "count", "at_risk", "note", "read_the_rest", "rows",
  // until POS-1100 (2026-11-17) this segment had no `allocation`: it is everything the house has stamps behind, the one new field, beside the marks
  "allocation",
  // POS-1545: the marks list's name and key, and the balance its verdicts were asked with
  "list", "key", "judged_on"]);

test("WLD-51 · the at-risk segment states its frame in existing prose, with the at-risk row, the quiet note and the unmeasured read alike", async () => {
  const risky = await stakesFor(["berthillon"], readers());
  assert.equal(risky.at_risk, 1, "the warning is live on this page");
  assert.ok(risky.later_stakes.endsWith(`shows it now. ${FRAME}`), `later_stakes: ${risky.later_stakes}`);
  assert.ok(risky.later_stakes.startsWith("a stake or unstake made after escrow_ingested_at shows here at catches_up_at"), "and keeps its own words");
  assert.equal(risky.rule, SWEEP_RULE, "the sweep's rule is the ruling verbatim and does not carry the frame");
  assert.ok(!risky.rule.includes("last settlement"));
  const quiet = await stakesFor(["berthillon"], readers({ escrow: async () => ({ townSha: HEAD, byMark: new Map([["berthillon/the-orchard-bench", 1], ["berthillon/cone-coing", 2]]), reason: null }) }));
  assert.equal(quiet.at_risk, 0);
  assert.ok(quiet.note.endsWith(`as of the town head named above. ${FRAME}`), `the "nothing at risk" note: ${quiet.note}`);
  const blind = await stakesFor(["berthillon"], readers({ escrow: async () => ({ townSha: null, byMark: null, reason: "no town head" }) }));
  assert.equal(blind.at_risk, null);
  assert.ok(blind.later_stakes.endsWith(FRAME));
  for (const seg of [risky, quiet, blind]) for (const k of Object.keys(seg)) assert.ok(KNOWN_KEYS.has(k), `no new field: ${k}`);
  assert.deepEqual(risky.rows[0].act, stakeEnvelope("berthillon/the-orchard-bench"), "the row's act is untouched by prose");
});

test("scope is the stances/rulings grammar: a named handle is one resident, bare is the whole house the key holds", async () => {
  const marks = [...MARKS, { id: "antoine/the-cellar", kind: "sited", by: "antoine", household: "berthillon" }];
  const cellar = "WORLD/marks/antoine/the-cellar/mark.md";
  const reg = { ...REGISTRY, "antoine/the-cellar": { household: "berthillon", path: cellar, class: "commons" } };
  const r = readers({ world: async () => ({ state: { marks }, ref: "origin/main" }), registry: async () => reg,
    pathAt: async () => (path) => path === cellar || onMain(path) });
  const key = { household: "deva-commons", handles: new Set(["berthillon", "antoine"]) };
  const house = await doorstepStakes(null, { key, ...r });
  assert.equal(house.count, 5);
  assert.equal(house.rows[0].mark, "antoine/the-cellar", "no projection row → ✦0 → at risk, and first");
  const one = await doorstepStakes("berthillon", { key, ...r });
  assert.equal(one.count, 4);
});

test("the world record unreadable is a disclosed absence, not an empty page", async () => {
  const seg = await stakesFor(["berthillon"], readers({ world: async () => { throw new Error("no clone"); } }));
  assert.match(seg.unavailable, /the world record could not be read \(the world's files could not be read\)/); // POS-657
  assert.equal(seg.count, 0);
  assert.equal(seg.at_risk, null);
  assert.equal(seg.next_settlement.at, "2026-09-18T06:00:00.000Z", "the clock still answers");
});

// ── the escrow reader, wired to the store the candle reads ──────────────────
// A pool stand-in for the two statements `docketEscrow` issues — the shape
// test/stake-held.test.mjs uses. Throws on anything else.
const escrowPool = ({ head = HEAD, rows = null }) => ({
  async query(text, params) {
    const t = String(text).replace(/\s+/g, " ").trim();
    if (/FROM projection_heads WHERE repo = 'town'/.test(t)) return { rows: head ? [{ sha: head }] : [] };
    if (/to_regclass\('public\.escrow_projection'\)/.test(t)) return { rows: [{ ok: rows !== "no-table" }] };
    if (/FROM escrow_projection WHERE town_sha = \$1/.test(t)) {
      assert.equal(params[0], head, "the projection is read AT the town head — the sha the next crossing judges on");
      return { rows: rows === "no-table" ? [] : (rows ?? []) };
    }
    throw new Error(`escrowPool: unmodelled statement — "${t.slice(0, 90)}"`);
  },
});

test("the segment's escrow is `escrow_projection` at projection_heads['town'], through the candle's own reader", async () => {
  const { escrowAtTownHead } = await import("../src/world2-serve.mjs");
  const p = escrowPool({ rows: [{ mark: "berthillon/cone-coing", n: 2 }, { mark: "berthillon/the-orchard-bench", n: 0 }] });
  const seg = await stakesFor(["berthillon"], readers({ escrow: () => escrowAtTownHead({ p }) }));
  assert.equal(seg.escrow_at_town_sha, HEAD);
  assert.equal(seg.rows[0].mark, "berthillon/the-orchard-bench");
  assert.equal(seg.rows[0].escrow, 0);
  assert.equal(seg.rows.find((r) => r.mark === "berthillon/cone-coing").escrow, 2);
  // no head ingested → refused, disclosed
  const noHead = await stakesFor(["berthillon"], readers({ escrow: () => escrowAtTownHead({ p: escrowPool({ head: null }) }) }));
  assert.match(noHead.unavailable, /no town sha is ingested/);
  assert.equal(noHead.at_risk, null);
});

// ── the doors ───────────────────────────────────────────────────────────────

test("the manifest names ten, `stakes` is the ninth, and `household read: \"stakes\"` is a real door — advertised, accepted, fielded", () => {
  // ten since 2026-09-28: `posts` (POS-293) joined after it
  assert.equal(DOORSTEP_SEGMENTS.length, 10);
  assert.equal(DOORSTEP_SEGMENTS.at(8), "stakes");
  assert.ok(HOUSEHOLD_READABLE.includes("stakes"), "the door accepts it");
  assert.ok(HOUSEHOLD_READ_ENUM.includes("stakes"), "and the tool schema advertises it");
  // until POS-1100 (2026-11-17) this asserted `["limit"]` alone: `offset` pages `allocation`, everything the house has stamps behind
  assert.deepEqual(Object.keys(HOUSEHOLD_READ_FIELDS.stakes), ["limit", "offset"], "it takes a preview size (POS-902), the allocation's page start (POS-1100) and no other field but the standpoint handle");
  assert.match(HOUSEHOLD_READS.stakes, /everything your house has stamps behind/, "the gloss says the read lists everything the house has stamps behind (POS-844 call 7), apart from do: \"stake\" and read: \"stamps\"");
  assert.equal(REGISTRY_PATH, "WORLD/settlement-publications.json", "the sweep's own file");
});

test("the finished doorstep carries the segment, always — serves, args, and the domain — on both skins", async () => {
  const { doorstepBundle } = await import("../src/doorstep-bundle.mjs");
  // the town index the doorstep reads: the store, seeded from the fixture town (POS-656)
  const ix = await indexStore(fixtureTown(), { db: "stakes_doorstep" });
  const restore = await ix.useInProcess();
  try {
    const ctx = { key: null, asOf: "fixturesha000000000000000000000000000000", canWrite: false, clone: null, pen: null, odb: null };
    for (const slim of [false, true]) {
      const d = await doorstepBundle("wright", { ...ctx, slim });
      assert.ok(d.segments.includes("stakes"));
      assert.equal(d.stakes.serves, "household.stakes");
      assert.deepEqual(d.stakes.args, { handle: "wright", limit: 10 }, "the pointer names the preview it is (POS-902); the read at these args is this segment");
      assert.ok(Array.isArray(d.stakes.rows));
      assert.ok(typeof d.stakes.next_settlement?.at === "string");
      assert.ok("at_risk" in d.stakes);
      assert.equal(d.stakes.clock, SETTLEMENT_CLOCK, "the clock — a disclosure — rides both skins");
      if (slim) {
        // THE CONNECTOR SKIN CUTS THE TEACHING, the stances idiom: the rule and
        // the pointers are dropped, the door is named, the cut is said.
        assert.equal(d.stakes.rule, undefined, "no `rule` on this skin at all");
        assert.equal(d.stakes.read_the_rest, undefined);
        assert.match(d.stakes.teach_at, /household \{ read: "stakes" \}/);
        assert.match(d.stakes.abridged, /drops `rule` and `read_the_rest`/);
        // WLD-51: this skin strips `later_stakes`, so the frame rides the cut's own words, which stay on the page
        assert.equal(d.stakes.later_stakes, undefined);
        assert.ok(d.stakes.abridged.endsWith(`answers it whole. ${FRAME}`), `the slim skin's abridged states the frame: ${d.stakes.abridged}`);
      } else {
        assert.match(d.stakes.rule, /a commons mark with no stamps behind it leaves the world/, "REST answers the read whole — the bundle law");
        assert.equal(d.stakes.teach_at, undefined);
        assert.ok(d.stakes.later_stakes.endsWith(FRAME), `the full skin's later_stakes states the frame: ${d.stakes.later_stakes}`); // WLD-51
      }
    }
  } finally { await restore(); await ix.stop(); }
});

// ── postmark#3757: THE WARNING IS THE SWEEP'S OWN RULE ──────────────────────
//
// kinofire's fireplace and firepit were re-filed under spin-ghar-manor by hand
// (world #140, 10-04) and their registry rows kept the old root paths and the
// class commons. The sweep's unpublish loop skips a row whose registered path
// is not on main, so it never took them; this segment asked only class and
// escrow, and told Kino at every doorstep that "the next settlement sweeps it
// first". The verdict is now the world's `unpublishVerdict`, read from the
// engine; this file measures its inputs.
const KINO = [
  { id: "kinofire/the-too-big-fireplace", kind: "predicated", by: "kinofire", household: "kinofire" },
  { id: "kinofire/the-gloaming", kind: "sited", by: "kinofire", household: "kinofire", at: { x: 5, y: 5 } },
];
const KINO_REGISTRY = {
  // the stale row exactly as world main holds it (9988b669)
  "kinofire/the-too-big-fireplace": { household: "house-of-many-doors", path: "WORLD/marks/let-there-be-light/the-too-big-fireplace/mark.md", class: "commons" },
  // an ordinary commons row at a path that is on main: the control
  "kinofire/the-gloaming": { household: "house-of-many-doors", path: "WORLD/marks/kinofire/the-gloaming/mark.md", class: "commons" },
};
const kinoReaders = (over = {}) => readers({
  world: async () => ({ state: { marks: KINO }, ref: "origin/main" }),
  registry: async () => KINO_REGISTRY,
  pathAt: async () => (path) => path === "WORLD/marks/kinofire/the-gloaming/mark.md",
  escrow: async () => ({ townSha: HEAD, byMark: new Map(), reason: null }),
  ...over,
});

test("postmark#3757 · THE FALSIFIER: a commons row whose registered path left main is NOT at risk, because the sweep skips it; the control at a path on main is", async () => {
  const seg = await stakesFor(["kinofire"], kinoReaders());
  const by = Object.fromEntries(seg.rows.map((r) => [r.mark, r]));
  assert.equal(by["kinofire/the-too-big-fireplace"].at_risk, false, "the fireplace is not swept, so it is not warned");
  assert.equal(by["kinofire/the-too-big-fireplace"].act, undefined, "and no stake is asked for");
  assert.equal(by["kinofire/the-too-big-fireplace"].class, "commons", "the row still reads as the registry holds it");
  assert.equal(by["kinofire/the-gloaming"].at_risk, true, "THE CONTROL: commons, ✦0, path on main — swept, and warned");
  assert.equal(seg.at_risk, 1);
  // the verdict IS the sweep's: the same function, asked the same row
  assert.equal(VERDICT.unpublishVerdict(KINO_REGISTRY["kinofire/the-too-big-fireplace"], { escrow: 0, pathOnMain: false, standing: null }).unpublish,
    by["kinofire/the-too-big-fireplace"].at_risk);
});

test("postmark#3757 · a registered path the tree could not be asked about is UNJUDGED (null), and the page never calls the house safe", async () => {
  const seg = await stakesFor(["kinofire"], kinoReaders({ pathAt: async () => () => null }));
  for (const r of seg.rows) assert.equal(r.at_risk, null, `${r.mark}: unread is not safe`);
  assert.equal(seg.at_risk, 0, "nothing was found at risk…");
  assert.equal(seg.note, undefined, "…and still no 'nothing of yours is at risk' sentence over unjudged rows");
  const thrown = await stakesFor(["kinofire"], kinoReaders({ pathAt: async () => { throw new Error("no clone"); } }));
  for (const r of thrown.rows) assert.equal(r.at_risk, null, "a path reader that throws is the same absence");
});

test("postmark#3757 · an engine that carries no unpublish rule judges nothing, and says so", async () => {
  const seg = await stakesFor(["berthillon"], readers({ rule: async () => null }));
  assert.match(seg.unavailable, /unpublish rule could not be read from the world engine/);
  assert.equal(seg.at_risk, null);
  const by = Object.fromEntries(seg.rows.map((r) => [r.mark, r]));
  assert.equal(by["berthillon/the-orchard-bench"].at_risk, null, "a registry row goes unjudged");
  // WLD-252 (Darko 2026-11-25; review R1): registry absence is no exemption, so a mark with no row needs the rule too, and with none read it is unjudged
  assert.equal(by["berthillon/the-old-lantern"].at_risk, null, "a mark with no row goes unjudged too, never called safe");
  assert.equal(seg.note, undefined);
});

test("postmark#3757 · the rule's words are the world's: Darko's plain sentence", () => {
  assert.equal(SWEEP_RULE, VERDICT.UNPUBLISH_RULE, "the quoted sentence is the world's, at the pinned clone");
  assert.match(SWEEP_RULE, /^At each settlement, a commons mark with no stamps behind it leaves the world\./, "Darko's sentence (WLD-51, 14:31 EDT)");
});

test("postmark#3757 · pathAtRef: in the tree, not in it, and a ref this clone cannot resolve", () => {
  const repo = tempDir("pm-path-at-ref-");
  try {
    const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    git("init", "-q", "-b", "main");
    mkdirSync(join(repo, "WORLD", "marks", "kinofire", "spin-ghar-manor", "the-too-big-fireplace"), { recursive: true });
    writeFileSync(join(repo, "WORLD", "marks", "kinofire", "spin-ghar-manor", "the-too-big-fireplace", "mark.md"), "a fireplace\n");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@postmark.test", "commit", "-qm", "the fireplace, filed under its house");
    assert.equal(pathAtRef(repo, "main", "WORLD/marks/kinofire/spin-ghar-manor/the-too-big-fireplace/mark.md"), true);
    assert.equal(pathAtRef(repo, "main", "WORLD/marks/let-there-be-light/the-too-big-fireplace/mark.md"), false, "the registry's old root path");
    assert.equal(pathAtRef(repo, "refs/tags/settlement/S999", "WORLD/marks/x/mark.md"), null, "a ref the clone does not hold is unread, not absent");
  } finally { rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test("postmark#3757 · THE SAFETY HALF: a commons row whose mark now walks home is not at risk at ✦0, and is not warned", async () => {
  // keith/the-garage's shape (world main 9988b669): admitted as commons, its
  // row written once, its household's parcel around it now. The sweep walks
  // its standing at the crossing and keeps it; so does this page.
  const marks = [
    { id: "keith/the-garage", kind: "sited", by: "keith", household: "keith", tier: "home" },
    { id: "keith/a-bench-on-the-road", kind: "sited", by: "keith", household: "keith", tier: "market" },
  ];
  const reg = {
    "keith/the-garage": { household: "keith", path: "WORLD/marks/keith/the-garage/mark.md", class: "commons" },
    "keith/a-bench-on-the-road": { household: "keith", path: "WORLD/marks/keith/a-bench-on-the-road/mark.md", class: "commons" },
  };
  const seg = await stakesFor(["keith"], readers({
    world: async () => ({ state: { marks }, ref: "origin/main" }), registry: async () => reg,
    pathAt: async () => () => true, escrow: async () => ({ townSha: HEAD, byMark: new Map(), reason: null }),
  }));
  const by = Object.fromEntries(seg.rows.map((r) => [r.mark, r]));
  assert.equal(by["keith/the-garage"].at_risk, false, "a home is not swept, whatever its row says");
  assert.equal(by["keith/the-garage"].class, "commons", "the row still reads as the registry holds it");
  assert.equal(by["keith/a-bench-on-the-road"].at_risk, true, "THE CONTROL: a commons mark that walks market is");
  assert.match(SWEEP_RULE, /your household's ground or the town's never does/);
});

test("WLD-51 part 3 · every stakes row carries its mark's whole body (Darko, 2026-10-14 22:33: a read that shows a mark carries its body)", async () => {
  const body = "A rootwood bookend, carved from a fallen root — the grain still runs the way the tree grew, and it holds up four books.";
  const marks = MARKS.map((m) => ({ ...m, body: `${m.id}: ${body}` }));
  const seg = await stakesFor(["berthillon"], readers({ world: async () => ({ state: { marks }, ref: "origin/main", sha: "abc" }) }));
  assert.equal(seg.rows.length, 4);
  for (const row of seg.rows) assert.equal(row.body, `${row.mark}: ${body}`, `${row.mark} carries its body, whole`);
  const bare = stakesRowsFrom({ handles: ["berthillon"], marks: [{ id: "berthillon/x", kind: "sited", by: "berthillon" }], registry: {}, byMark: new Map() });
  assert.equal(bare[0].body, null, "a mark the fold holds no body for says so: null, never a missing key");
});

// ── WLD-51 · A THING IN HANDS IS NOT AT RISK (POS-688's held veto, handed in) ──
//
// The sweep asks the verdict whether a mark is printed as held (`held_by`):
// a thing in someone's hands is published but unplaced, never a candidate while
// held (world unpublish-verdict.mjs, `held`). Until WLD-51 this page asked the
// same function without that input, so a held thing at ✦0 read "at risk", with
// a stake act, while the sweep kept it: postmark#3757's class, the warning and
// the sweep disagreeing. Invented handles; the verdict is the pinned world's.
//
// THE FLIP: drop `held: heldBy(m) != null` from stakesRowsFrom's rule call, and
// the first test below reds on the held row.

const MARK_KIND = await import(pathToFileURL(join(WORLD_CLONE, "tools", "mark-kind.mjs")).href);
const TINKER = "tinker-of-nowhere";
const heldReaders = (marks, over = {}) => readers({
  world: async () => ({ state: { marks }, ref: "origin/main" }),
  registry: async () => Object.fromEntries(marks.map((m) => [m.id, { household: TINKER, path: `WORLD/marks/${m.id}/mark.md`, class: "commons" }])),
  pathAt: async () => () => true,
  escrow: async () => ({ townSha: HEAD, byMark: new Map(), reason: null }),
  ...over,
});
const thing = (slug, extra = {}) => ({ id: `${TINKER}/${slug}`, kind: "sited", by: TINKER, household: TINKER, tier: "market", ...extra });

test("WLD-51 · THE FALSIFIER: a held thing on a commons row at ✦0 is not at risk and asks no stake; the same thing set down is", async () => {
  const held = thing("a-brass-whistle", { held_by: "some-other-house" });
  const placed = thing("a-tin-kettle", { at: { x: 5, y: 5 } });
  const seg = await stakesFor([TINKER], heldReaders([held, placed]));
  const by = Object.fromEntries(seg.rows.map((r) => [r.mark, r]));
  assert.equal(by[held.id].at_risk, false, "in someone's hands: the sweep keeps it, so the page does not warn");
  assert.equal(by[held.id].act, undefined, "and no stake is asked for");
  assert.equal(by[held.id].class, "commons", "the row still reads as the registry holds it");
  assert.equal(by[placed.id].at_risk, true, "THE CONTROL: unheld, commons, ✦0, path on main — swept, and warned");
  assert.equal(by[placed.id].act, stakeEnvelope(placed.id), "with the ordinary stake act");
  assert.equal(seg.at_risk, 1);
  // the page's answer IS the sweep's: the same function, asked with the held state the sweep reads
  for (const m of [held, placed])
    assert.equal(VERDICT.unpublishVerdict({ class: "commons", path: `WORLD/marks/${m.id}/mark.md` },
      { escrow: 0, pathOnMain: true, standing: "market", held: MARK_KIND.isHeld(m) }).unpublish, by[m.id].at_risk, m.id);
});

test("WLD-51 · the held fact is the world's own reading of `held_by`: every printed shape reaches the verdict as the sweep reads it", () => {
  const shapes = [
    ["a-named-holder", { held_by: "some-other-house" }],
    ["a-padded-holder", { held_by: "  some-other-house  " }],
    ["a-holder-thing", { held_by: "some-other-house/a-chest" }],
    ["a-blank-holder", { held_by: "   " }],
    ["an-empty-holder", { held_by: "" }],
    ["a-null-holder", { held_by: null }],
    ["a-number-holder", { held_by: 7 }],
    ["no-holder-at-all", {}],
  ].map(([slug, extra]) => thing(slug, extra));
  const asked = new Map();
  const spy = (entry, args) => { asked.set(entry.path, args.held); return { unpublish: args.held ? false : true }; };
  const reg = Object.fromEntries(shapes.map((m) => [m.id, { household: TINKER, path: m.id, class: "commons" }]));
  const rows = stakesRowsFrom({ handles: [TINKER], marks: shapes, registry: reg, byMark: new Map(), rule: spy, pathOnMain: () => true });
  assert.equal(asked.size, shapes.length, "the rule was asked of every row");
  for (const m of shapes) {
    assert.equal(asked.get(m.id), MARK_KIND.isHeld(m), `${m.id}: the page hands in what the sweep's isHeld reads`);
    assert.equal(rows.find((r) => r.mark === m.id).at_risk, !MARK_KIND.isHeld(m), m.id);
  }
  assert.deepEqual(shapes.filter((m) => MARK_KIND.isHeld(m)).map((m) => m.id.split("/")[1]), ["a-named-holder", "a-padded-holder", "a-holder-thing"],
    "held is a printed holder; a blank, empty, null or non-string field is a placed thing, as the sweep reads it");
});

test("WLD-51 · held changes nothing that was unknown, backed or never a candidate", async () => {
  const held = thing("a-brass-whistle", { held_by: "some-other-house" });
  // the projection refused: unknown, never safe, held or not
  const refused = await stakesFor([TINKER], heldReaders([held], { escrow: async () => ({ townSha: null, byMark: null, reason: "no town head" }) }));
  assert.equal(refused.rows[0].at_risk, null, "escrow unread is unjudged, held or not");
  assert.equal(refused.at_risk, null);
  // no rule in the engine: unjudged
  const noRule = await stakesFor([TINKER], heldReaders([held], { rule: async () => null }));
  assert.equal(noRule.rows[0].at_risk, null, "no rule, no judgment");
  // backed: kept either way
  const backed = await stakesFor([TINKER], heldReaders([held, thing("a-tin-kettle")], { escrow: async () => ({ townSha: HEAD, byMark: new Map([[held.id, 2], [`${TINKER}/a-tin-kettle`, 2]]), reason: null }) }));
  for (const r of backed.rows) assert.equal(r.at_risk, false, `${r.mark}: ✦2 behind it`);
  // walks home, or no registry row: never at risk, held or not
  const home = await stakesFor([TINKER], heldReaders([thing("a-hearth-stone", { tier: "home" })]));
  assert.equal(home.rows[0].at_risk, false, "a mark that walks home is never swept");
  const founding = stakesRowsFrom({ handles: [TINKER], marks: [held], registry: {}, byMark: new Map(), rule: VERDICT.unpublishVerdict, pathOnMain: () => true });
  assert.equal(founding[0].at_risk, false, "no registry row: founding estate");
});

// ── WLD-51 · the quiet note tells the truth about a commons row with no stamps behind it (Wright 2026-11-04T17:06:41.928Z) ──
//
// The quiet note used to say "every commons mark you hold has stamps behind it". A held commons row at ✦0 exists (the sweep
// keeps it, so the page does not warn) and has NO stamps; the sentence was false on exactly that page. The approved fix is the
// one existing note sentence, neutral: "nothing of yours is at risk as of the town head named above." and the frame, unchanged.
// These run the real exported `stakesFor` over the world's own rule and `isHeld` (heldBy → stakesRowsFrom → the note); the
// sentence is spelled here, not imported. Counted commons ROWS remain on the page; their STAMPS are zero.
const SAFE_NOTE = `nothing of yours is at risk as of the town head named above. ${FRAME}`;
const OLD_CLAIMS = [/every commons mark you hold/, /has stamps behind it/, /at the next settlement —/];
const commonsAtZero = (seg) => seg.rows.filter((r) => r.class === "commons" && r.escrow === 0 && r.at_risk === false);

test("WLD-51 · A HELD COMMONS ROW AT ✦0 (own maker): the page has a commons row with no stamps, nothing is at risk, and the note does not claim stamps", async () => {
  const held = thing("a-brass-whistle", { held_by: "some-other-house" });
  const seg = await stakesFor([TINKER], heldReaders([held]));
  assert.equal(seg.count, 1, "the commons row is on the page");
  assert.equal(commonsAtZero(seg).length, 1, "a commons row, escrow 0, at_risk false: stamps zero is the case the old sentence denied");
  assert.equal(seg.rows[0].id ?? seg.rows[0].mark, held.id);
  assert.equal(seg.at_risk, 0);
  assert.equal(seg.note, SAFE_NOTE, "the approved neutral sentence and the exact frame");
  for (const re of OLD_CLAIMS) assert.doesNotMatch(seg.note, re, "the old false cause is gone");
  assert.equal(seg.note.slice(-FRAME.length), FRAME);
  assert.equal(FRAME.length, 113, "the frame is the 113 characters");
});

test("WLD-51 · MIXED: a held commons row at ✦0 beside a backed one (✦2): the page is quiet, one row has no stamps, and the note stays true", async () => {
  const held = thing("a-brass-whistle", { held_by: "some-other-house" });
  const backed = thing("a-tin-kettle", { at: { x: 5, y: 5 } });
  const seg = await stakesFor([TINKER], heldReaders([held, backed], { escrow: async () => ({ townSha: HEAD, byMark: new Map([[backed.id, 2]]), reason: null }) }));
  assert.equal(seg.count, 2);
  assert.equal(seg.at_risk, 0);
  assert.deepEqual(commonsAtZero(seg).map((r) => r.mark), [held.id], "exactly the held row is a commons row with no stamps");
  assert.equal(seg.rows.find((r) => r.mark === backed.id).escrow, 2);
  assert.equal(seg.note, SAFE_NOTE);
  for (const re of OLD_CLAIMS) assert.doesNotMatch(seg.note, re);
});

test("WLD-51 · THE CONTROLS the note must not touch: an unheld ✦0 commons row warns and carries no quiet note; backed-only, a home row, founding estate and an empty page keep their reads", async () => {
  const placed = thing("a-tin-kettle", { at: { x: 5, y: 5 } });
  const risky = await stakesFor([TINKER], heldReaders([placed]));
  assert.equal(risky.at_risk, 1, "unheld, commons, ✦0, path on main: still at risk");
  assert.equal(risky.rows[0].act, stakeEnvelope(placed.id));
  assert.equal(risky.note, undefined, "and no quiet note beside a warning");
  const backedOnly = await stakesFor([TINKER], heldReaders([placed], { escrow: async () => ({ townSha: HEAD, byMark: new Map([[placed.id, 2]]), reason: null }) }));
  assert.equal(backedOnly.at_risk, 0);
  assert.equal(backedOnly.note, SAFE_NOTE, "backed-only: quiet, in the same words");
  const home = await stakesFor([TINKER], heldReaders([thing("a-hearth-stone", { tier: "home" })]));
  assert.equal(home.at_risk, 0);
  assert.equal(home.note, SAFE_NOTE, "a mark that walks home is never swept: quiet");
  // WLD-252 (Darko, 2026-11-25; World S214, the pin of POS-1401): a missing registry row no longer keeps a mark by itself. Until then this asserted
  // "no registry row: founding estate stays published" for a market mark; the engine now judges a no-row mark by its walk and its filing. So the
  // founding estate that stays published is one that does not stand (the walk reaches no ground: not-standing), and a no-row mark that does
  // stand, with its filing unread, is NOT called safe: no quiet note (the rule's own "filing-unread", never "no").
  const founding = await stakesFor([TINKER], heldReaders([thing("a-founders-lamp", { tier: null })], { registry: async () => ({}) }));
  assert.equal(founding.at_risk, 0, "no registry row, and it stands nowhere: founding estate stays published");
  assert.equal(founding.note, SAFE_NOTE);
  const unfiled = await stakesFor([TINKER], heldReaders([thing("a-founders-lamp")], { registry: async () => ({}) }));
  assert.equal(unfiled.rows[0].at_risk, null, "no registry row, standing on market ground, its filing unread: unjudged, never safe");
  assert.equal(unfiled.note, undefined, "and no quiet note beside an unjudged row");
  const empty = await stakesFor(["nobody-at-all"], heldReaders([placed]));
  assert.equal(empty.count, 0);
  assert.match(empty.note, /^no published mark of yours stands on world main/, "an empty page keeps its own note");
  assert.ok(!empty.note.includes(FRAME), "and carries no frame");
});

// ── POS-902 · the doorstep's stakes are the NEWEST FEW, and the whole report is one read away ───────────────────────────────

import { DOORSTEP_STAKES } from "../src/queries.mjs";
import { previewOf, newestFirst } from "../src/doorstep-stakes.mjs";
import { EXPECTED, readers as pos902Readers } from "./fixtures/pos902-doorstep.mjs";

// independent of the code under test: by the fixture's own dates, the ten newest marks are risk-02, risk-01, risk-00 (Nov 22, 21, 20), then backed-17 … backed-11 (Nov 18 … 12)
const NEWEST_TEN = ["risk-02", "risk-01", "risk-00", ...Array.from({ length: 7 }, (_, i) => `backed-${17 - i}`)].map((s) => `${EXPECTED.prolific.handle}/${s}`);

test("POS-902 · a prolific house's preview is the newest DOORSTEP_STAKES rows by the mark's own date; the counts, the at-risk number and every clock stay the whole report's", async () => {
  const E = EXPECTED.prolific;
  const whole = await stakesFor([E.handle], await pos902Readers());
  const seg = await stakesFor([E.handle], await pos902Readers({ limit: DOORSTEP_STAKES }));
  assert.equal(DOORSTEP_STAKES, 10, "a small named limit");
  assert.deepEqual(seg.rows.map((r) => r.mark), NEWEST_TEN, "newest first, by date");
  assert.equal(seg.count, E.count, "count is the whole report's: 60 published marks");
  assert.equal(seg.at_risk, E.atRisk, "at_risk is the whole report's: 12, not the preview's 3");
  assert.equal(seg.rows.filter((r) => r.at_risk).length, 3);
  assert.deepEqual([seg.total, seg.shown, seg.limit, seg.complete], [60, 10, 10, false], "it says it is a preview, and of what");
  assert.match(seg.order, /newest published marks first, by the mark's own date \(not printed\)/);
  assert.match(seg.order, /the whole report is at-risk first, then by mark id/, "and says what the whole report's own order is");
  // until 2026-11-17 (POS-1102) this asserted "household { read: "stakes" } with no limit is every row"; the stakes read now pages, so the rest is the lists' own pager
  assert.match(seg.more_note, /^50 further \(9 of them at risk\) — call again with offset: 10$/, "an at-risk row left out is NAMED, never hidden");
  assert.deepEqual([seg.offset, seg.next_offset], [0, 10], "the lists' own pager: offset walks on from where this page ended");
  for (const r of seg.rows) { assert.equal("date" in r, false, "no date is printed"); assert.deepEqual(r, whole.rows.find((w) => w.mark === r.mark), "a preview row is the whole report's row, whole (body included)"); }
  for (const k of ["next_settlement", "clock", "escrow_at_town_sha", "escrow_ingested_at", "catches_up_at", "rule", "later_stakes"])
    assert.deepEqual(seg[k], whole[k], `${k} stays whole`);
});

test("POS-902 · THE CONTINUATION RETURNS THE OMITTED ROWS: the bare read is every row, in the report's own order, with no preview fields", async () => {
  const E = EXPECTED.prolific;
  const whole = await stakesFor([E.handle], await pos902Readers());
  for (const k of ["shown", "total", "limit", "complete", "order", "more_note"]) assert.equal(k in whole, false, `the bare read is the whole report, as it always was: no ${k}, no silent preview`);
  assert.equal(whole.rows.length, 60);
  assert.deepEqual(whole.rows.slice(0, 12).every((r) => r.at_risk === true), true, "its own order: at-risk first");
  const preview = await stakesFor([E.handle], await pos902Readers({ limit: 10 }));
  const omitted = whole.rows.filter((r) => !preview.rows.some((p) => p.mark === r.mark));
  assert.equal(omitted.length, 50, "the 50 rows the preview left out are all in the whole read");
  assert.equal(omitted.filter((r) => r.at_risk).length, 9);
});

test("POS-902 · an ordinary house fits whole (complete, no continuation named); an empty one and an unreadable one keep their honest meaning", async () => {
  const ord = await stakesFor([EXPECTED.ordinary.handle], await pos902Readers({ limit: DOORSTEP_STAKES }));
  assert.deepEqual([ord.count, ord.at_risk, ord.rows.length], [8, 1, 8]);
  for (const k of ["shown", "total", "limit", "complete", "order", "more_note"]) assert.equal(k in ord, false, `nothing was cut, so there is no ${k}: the page is what it always was`);
  assert.equal(ord.rows[0].at_risk, true, "and in the report's own order, at-risk first");
  const none = await stakesFor([EXPECTED.empty.handle], await pos902Readers({ limit: DOORSTEP_STAKES }));
  assert.deepEqual([none.count, none.rows.length, "complete" in none], [0, 0, false]);
  assert.match(none.note, /no published mark of yours stands on world main/, "empty stays 'none', with its own note");
  const down = await stakesFor([EXPECTED.prolific.handle], await pos902Readers({ limit: DOORSTEP_STAKES, escrow: async () => ({ townSha: HEAD, byMark: null, reason: "the docket store is down — unknown, not zero" }) }));
  assert.match(down.unavailable, /unknown, not zero/);
  assert.equal(down.at_risk, null, "unavailable is not zero");
  assert.equal(down.count, 60); assert.equal(down.rows.length, 10);
  assert.ok(down.rows.every((r) => r.escrow === null && r.at_risk === null));
  assert.equal(/at risk\)/.test(down.more_note), false, "an unmeasured page names no at-risk count it does not have");
  const worldDown = await stakesFor([EXPECTED.prolific.handle], await pos902Readers({ limit: DOORSTEP_STAKES, world: async () => { throw new Error("no clone"); } }));
  assert.match(worldDown.unavailable, /unknown here, not empty/); assert.equal(worldDown.count, 0, "an unread world is its own sentence, not a preview");
});

test("POS-902 · newestFirst / previewOf: dated marks newest first, undated or unreadable dates last, ties by mark id; no limit is the list untouched", () => {
  const rows = [{ mark: "b" }, { mark: "a" }, { mark: "c" }, { mark: "d" }];
  const dates = { a: "2026-01-01T00:00:00Z", b: "2026-03-01T00:00:00Z", c: "not a date", d: undefined };
  assert.deepEqual(newestFirst(rows, (id) => dates[id]).map((r) => r.mark), ["b", "a", "c", "d"], "undated rows last, in id order");
  assert.deepEqual(previewOf(rows), { rows, meta: {} });
  assert.equal(previewOf(rows, { limit: 0, dateOf: (id) => dates[id] }).rows.length, 1, "a zero limit is not an empty preview");
  assert.deepEqual(previewOf(rows, { limit: 9, dateOf: (id) => dates[id] }), { rows, meta: {} }, "a list that fits is answered whole, in its own order");
});

// ── on the finished doorstep, both skins ────────────────────────────────────────────────────────────────────────────────────

test("POS-902 · the finished doorstep's stakes: the newest few on BOTH skins, the whole report's totals and clocks, and the named read returns every omitted row", async (t) => {
  const { doorstepBundle } = await import("../src/doorstep-bundle.mjs");
  const { callTool } = await import("../src/mcp.mjs");
  const { publishedState } = await import("../src/world-branches.mjs");
  const ix = await indexStore(fixtureTown(), { db: "stakes_902" });
  const restore = await ix.useInProcess();
  try {
    const ctx = { key: null, asOf: "fixturesha000000000000000000000000000000", canWrite: false, clone: null, pen: null, odb: null };
    const marks = (await publishedState(WORLD_CLONE)).state.marks.filter((m) => m.by === "wright");      // THE INDEPENDENT TOTAL, counted off the published world
    assert.ok(marks.length > DOORSTEP_STAKES * 5, `the pinned world gives wright many published marks (${marks.length}); a fixture that fits inside the cap proves nothing`);
    // until 2026-11-17 (POS-1102) the bare read was every row in one answer; it now pages at 20, so the whole report is the pages walked by next_offset
    const first = await callTool("household", { read: "stakes", args: { handle: "wright" } }, ctx);
    assert.equal(first.count, marks.length);
    assert.equal(first.rows.length, Math.min(first.limit, marks.length), "the bare read is one page");
    const whole = { ...first, rows: [...first.rows] };
    for (let off = first.next_offset, guard = 0; off != null && guard < 50; guard++) {
      const p = await callTool("household", { read: "stakes", args: { handle: "wright", offset: off } }, ctx);
      whole.rows.push(...p.rows); off = p.next_offset;
    }
    assert.equal(whole.rows.length, marks.length, "walking next_offset returns every row");
    assert.equal(new Set(whole.rows.map((r) => r.mark)).size, marks.length, "each once");
    const newestIds = [...marks].sort((a, b) => (Date.parse(b.date) || -Infinity) - (Date.parse(a.date) || -Infinity) || a.id.localeCompare(b.id)).slice(0, DOORSTEP_STAKES).map((m) => m.id);
    const sizes = {};
    for (const slim of [false, true]) {
      const d = await doorstepBundle("wright", { ...ctx, slim });
      const s = d.stakes, skin = slim ? "slim" : "full";
      assert.deepEqual(s.rows.map((r) => r.mark), newestIds, `${skin}: the newest ten by the published marks' own dates, counted independently`);
      assert.deepEqual([s.count, s.total, s.shown, s.complete], [marks.length, marks.length, DOORSTEP_STAKES, false], `${skin}: the true total`);
      assert.equal(s.at_risk, whole.at_risk, `${skin}: at_risk is the whole report's`);
      for (const k of ["next_settlement", "clock", "escrow_at_town_sha", "escrow_ingested_at", "catches_up_at"]) assert.deepEqual(s[k], whole[k], `${skin}: ${k} stays whole`);
      assert.match(s.more_note, new RegExp(`^${marks.length - DOORSTEP_STAKES} further .*call again with offset: ${DOORSTEP_STAKES}$`));
      assert.deepEqual(s.args, { handle: "wright", limit: DOORSTEP_STAKES });
      assert.equal(s.rows.some((r) => "date" in r), false, "no date is printed");
      const left = whole.rows.filter((r) => !s.rows.some((p) => p.mark === r.mark));
      assert.equal(left.length, marks.length - DOORSTEP_STAKES, `${skin}: every omitted row is in the continuation`);
      // SAME-FIXTURE SIZES, the original instruments: indent-1 serialized UTF-8 bytes, and compact JSON characters. The base is this very page with the stakes
      // segment as it was before the cap (every row, no preview fields); NOT compressed transfer, NOT today's production.
      const { limit: _l, offset: _f, shown: _s, total: _t, complete: _c, order: _o, next_offset: _n, more_note: _m, ...bare } = s;
      const baseSeg = { ...bare, args: { handle: "wright" }, rows: whole.rows };
      const base = { ...d, stakes: baseSeg };
      const m = (x) => ({ bytes: Buffer.byteLength(JSON.stringify(x, null, 1), "utf8"), chars: JSON.stringify(x).length });
      sizes[skin] = { base: m(base), candidate: m(d), stakesBase: m(baseSeg), stakesCandidate: m(s) };
      assert.ok(sizes[skin].candidate.bytes < sizes[skin].base.bytes, `${skin}: the capped page is smaller on the same fixture`);
      assert.ok(sizes[skin].stakesCandidate.bytes * 5 < sizes[skin].stakesBase.bytes, `${skin}: the stakes segment shrinks to a fraction of its uncapped self`);
    }
    t.diagnostic(`POS-902 sizes (same fixture: wright, ${marks.length} published marks; indent-1 UTF-8 bytes / compact JSON chars) ${JSON.stringify(sizes)}`);
  } finally { await restore(); await ix.stop(); }
});

test("POS-902 · a prolific house's doorstep, through the injected reader: the newest few with an at-risk total that is not the preview's; empty and unavailable keep their meaning", async () => {
  const { doorstepBundle } = await import("../src/doorstep-bundle.mjs");
  const ix = await indexStore(fixtureTown(), { db: "stakes_902_inv" });
  const restore = await ix.useInProcess();
  try {
    const ctx = { key: null, asOf: "fixturesha000000000000000000000000000000", canWrite: false, clone: null, pen: null, odb: null };
    const big = await doorstepBundle("wright", { ...ctx, stakesReaders: await pos902Readers({}, { prolific: "wright" }) });
    assert.deepEqual([big.stakes.count, big.stakes.at_risk, big.stakes.shown, big.stakes.total, big.stakes.complete], [60, 12, 10, 60, false], "totals known from how the invented house is built");
    assert.deepEqual(big.stakes.rows.map((r) => r.mark), NEWEST_TEN.map((id) => id.replace("prolific-one", "wright")));
    const none = await doorstepBundle("wright", { ...ctx, stakesReaders: await pos902Readers({}, { prolific: "someone-else" }) });
    assert.deepEqual([none.stakes.count, none.stakes.rows.length], [0, 0], "a resident with no published marks: an honest empty, with its note");
    assert.match(none.stakes.note, /no published mark of yours/);
    const down = await doorstepBundle("wright", { ...ctx, stakesReaders: await pos902Readers({ escrow: async () => { throw new Error("down"); } }, { prolific: "wright" }) });
    assert.equal(down.stakes.at_risk, null, "unavailable is never zero");
    assert.match(down.stakes.unavailable, /unknown, not zero/);
    assert.equal(down.stakes.count, 60);
  } finally { await restore(); await ix.stop(); }
});

// ── WLD-252 · a mark with NO registry row is the sweep's to judge too (Darko, 2026-11-25 08:53 EST) ──
// The doorstep measures; the engine decides. With an engine that spells an unregistered mark (world tools/unpublish-verdict.mjs § unregisteredEntry,
// WLD-252) the doorstep asks the engine's own verdict about it, with the engine's own filing index; with an engine that predates it, that engine's
// sweep never takes such a mark, and the doorstep says exactly that (false), as before. The rule below is a RECORDER of what the doorstep hands in:
// it judges nothing itself, so these tests pin the wiring, and the rule stays the engine's.
const UNREG = (household) => ({ household, unregistered: true });
const recorder = (answer) => { const calls = []; const rule = (entry, inputs) => { calls.push({ entry, inputs }); return answer(entry, inputs); }; return { rule, calls }; };
const LANTERN = "berthillon/the-old-lantern";
const tiered = MARKS.map((m) => (m.id === LANTERN ? { ...m, tier: "market" } : m));

test("WLD-252 · a no-row mark is asked of the engine's verdict as its unregistered entry, with the escrow, the walked tier, held and its current filing", () => {
  const rec = recorder((entry, inputs) => (entry.unregistered ? { unpublish: true, why: "unregistered-commons-unbacked", path: inputs.currentPath() } : VERDICT.unpublishVerdict(entry, inputs)));
  const rows = stakesRowsFrom({ handles: ["berthillon"], marks: tiered, registry: REGISTRY, byMark: ESCROW, rule: rec.rule, pathOnMain: onMain,
    unregisteredEntry: UNREG, currentPathOf: (id) => (id === LANTERN ? "WORLD/marks/berthillon/the-old-lantern/mark.md" : null) });
  const asked = rec.calls.find((c) => c.entry.unregistered);
  assert.deepEqual(asked.entry, { household: null, unregistered: true }, "the engine's own spelling, nothing invented");
  assert.equal(asked.inputs.escrow, 0);
  assert.equal(asked.inputs.standing, "market", "the tier the fold walked");
  assert.equal(asked.inputs.held, false);
  assert.equal(asked.inputs.currentPath(), "WORLD/marks/berthillon/the-old-lantern/mark.md", "the engine's filing index, at the ref");
  const lantern = rows.find((r) => r.mark === LANTERN);
  assert.equal(lantern.at_risk, true, "the engine said it would be taken, so the doorstep says at risk");
  assert.equal(lantern.class, null, "and it still has no registry class");
  assert.equal(lantern.act, stakeEnvelope(LANTERN), "with the stake that would keep it");
  assert.equal(rec.calls.filter((c) => c.entry.unregistered).length, 1, "only the one no-row mark is asked that way");
});

test("WLD-252 · the engine's answer is the doorstep's: kept (held, backed, home) reads false, unread reads null — never a false 'safe'", () => {
  for (const [answer, want] of [[{ unpublish: false, why: "held" }, false], [{ unpublish: false, why: "walks-not-commons" }, false], [{ unpublish: null, why: "filing-unread" }, null]]) {
    const rec = recorder((entry, inputs) => (entry.unregistered ? answer : VERDICT.unpublishVerdict(entry, inputs)));
    const rows = stakesRowsFrom({ handles: ["berthillon"], marks: tiered, registry: REGISTRY, byMark: ESCROW, rule: rec.rule, pathOnMain: onMain, unregisteredEntry: UNREG });
    assert.equal(rows.find((r) => r.mark === LANTERN).at_risk, want, `${answer.why}: ${want}`);
  }
  // held is measured from the print, as for a row
  const rec = recorder(() => ({ unpublish: false, why: "held" }));
  stakesRowsFrom({ handles: ["berthillon"], marks: tiered.map((m) => (m.id === LANTERN ? { ...m, held_by: "limen" } : m)), registry: REGISTRY, byMark: ESCROW, rule: rec.rule, pathOnMain: onMain, unregisteredEntry: UNREG });
  assert.equal(rec.calls.find((c) => c.entry.unregistered).inputs.held, true);
});

test("WLD-252 · an engine that predates it (no unregisteredEntry) keeps today's answer exactly: a no-row mark is not at risk, and its verdict is not asked", async () => {
  const rec = recorder((entry, inputs) => VERDICT.unpublishVerdict(entry, inputs));
  const rows = stakesRowsFrom({ handles: ["berthillon"], marks: tiered, registry: REGISTRY, byMark: ESCROW, rule: rec.rule, pathOnMain: onMain, unregisteredEntry: null });
  assert.equal(rows.find((r) => r.mark === LANTERN).at_risk, false);
  assert.equal(rec.calls.some((c) => c.entry.unregistered), false);
  const seg = await stakesFor(["berthillon"], readers({ unregistered: async () => null, filingAt: async () => () => null }));
  assert.equal(seg.rows.find((r) => r.mark === LANTERN).at_risk, false, "through stakesFor too");
  // and the readers it is handed are asked at the registry's ref, never thrown on
  const seen = [];
  const seg2 = await stakesFor(["berthillon"], readers({ unregistered: async () => { throw new Error("no engine"); }, filingAt: async (ref) => { seen.push(ref); throw new Error("no git"); } }));
  assert.deepEqual(seen, ["origin/main"], "the filing is asked at the ref the registry was read at");
  assert.equal(seg2.rows.find((r) => r.mark === LANTERN).at_risk, false, "the RULE was read; only its spelling of a no-row mark was not: judged as the old engine judges it");
});

test("WLD-252 (review R1) · an engine that could not be read at all judges NOTHING: a no-row mark reads null like every row, never 'not at risk'", async () => {
  const rows = stakesRowsFrom({ handles: ["berthillon"], marks: tiered, registry: REGISTRY, byMark: ESCROW, rule: null, pathOnMain: onMain, unregisteredEntry: null });
  assert.equal(rows.find((r) => r.mark === LANTERN).at_risk, null, "rule unread + no spelling: unjudged, not safe");
  assert.ok(rows.every((r) => r.at_risk === null), "and every row with it");
  // CONTROL: a readable old engine (the rule read, no spelling) keeps today's false
  const old = stakesRowsFrom({ handles: ["berthillon"], marks: tiered, registry: REGISTRY, byMark: ESCROW, rule: VERDICT.unpublishVerdict, pathOnMain: onMain, unregisteredEntry: null });
  assert.equal(old.find((r) => r.mark === LANTERN).at_risk, false);
  // through stakesFor: an engine whose rule and spelling both fail to load says so, and the no-row mark is not called safe
  const seg = await stakesFor(["berthillon"], readers({ rule: async () => null, unregistered: async () => null, filingAt: async () => () => null }));
  assert.match(seg.unavailable, /never called safe/);
  assert.equal(seg.rows.find((r) => r.mark === LANTERN).at_risk, null);
  assert.equal(seg.at_risk, null);
});

// ── A THING GIVEN AWAY WARNS ITS OWNER ──────────────────────────────────────
//
// Ownership passes by a give and the maker never changes (POS-688; World
// LOGOS/classes.md § Maker and owner). This page asked only who made a mark, so
// a gift about to leave the world warned the house that gave it away and told
// its owner "no published mark of yours stands on world main". Invented handles;
// the verdict is the pinned world's.
//
// THE FLIP: ask `mine.has(m.by)` alone in stakesRowsFrom, and the first test reds.

const KEEPER = "keeper-of-nowhere";
const given = (slug, extra = {}) => thing(slug, { owned_by: KEEPER, at: { x: 6, y: 6 }, ...extra });

test("GIVEN AWAY · THE FALSIFIER: a gift on the commons at ✦0 warns its owner, with the stake act, and still warns its maker", async () => {
  const cup = given("a-blue-cup");
  for (const house of [KEEPER, TINKER]) {
    const seg = await stakesFor([house], heldReaders([cup]));
    assert.equal(seg.at_risk, 1, house);
    assert.equal(seg.rows[0].mark, cup.id, house);
    assert.equal(seg.rows[0].act, stakeEnvelope(cup.id), house);
    assert.equal(seg.rows[0].owned_by, KEEPER, `${house}: the row says whose it is now`);
    assert.equal(seg.note, undefined, `${house}: not told that nothing of theirs stands`);
  }
});

test("GIVEN AWAY · a backed gift is its owner's quiet row, and one stamp is what keeps it", async () => {
  const cup = given("a-blue-cup");
  const seg = await stakesFor([KEEPER], heldReaders([cup], { escrow: async () => ({ townSha: HEAD, byMark: new Map([[cup.id, 1]]), reason: null }) }));
  assert.equal(seg.count, 1);
  assert.equal(seg.at_risk, 0);
  assert.equal(seg.rows[0].escrow, 1);
  assert.equal(seg.rows[0].act, undefined);
});

test("GIVEN AWAY · a gift on its owner's own ground walks home and warns nobody at ✦0", async () => {
  const cup = given("a-blue-cup", { tier: "home" });
  for (const house of [KEEPER, TINKER])
    assert.equal((await stakesFor([house], heldReaders([cup]))).at_risk, 0, house);
});

test("GIVEN AWAY · a held gift adds no row for its owner, and its maker's row is as it was", async () => {
  const cup = given("a-blue-cup", { held_by: KEEPER, at: undefined });
  assert.equal((await stakesFor([KEEPER], heldReaders([cup]))).count, 0, "the sweep never takes a held thing");
  const maker = await stakesFor([TINKER], heldReaders([cup]));
  assert.equal(maker.count, 1);
  assert.equal(maker.at_risk, 0);
});

test("GIVEN AWAY · a house that holds both the maker and the owner reads one row, and nobody else reads any", async () => {
  const cup = given("a-blue-cup");
  assert.equal((await stakesFor([TINKER, KEEPER], heldReaders([cup]))).count, 1);
  assert.equal((await stakesFor(["a-passer-by"], heldReaders([cup]))).count, 0);
});

test("GIVEN AWAY · a thing its maker still owns carries no owned_by, whether canon prints none or the maker", async () => {
  for (const mark of [thing("a-tin-kettle"), thing("a-tin-kettle", { owned_by: TINKER })]) {
    const seg = await stakesFor([TINKER], heldReaders([mark]));
    assert.equal(seg.count, 1);
    assert.equal("owned_by" in seg.rows[0], false);
  }
});
