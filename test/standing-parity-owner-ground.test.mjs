// standing-parity-owner-ground.test.mjs — THE STANDING PARITY INSTRUMENT JUDGES A GIVEN THING ON ITS OWNER'S GROUND, as the gate
// and step 7 do (POS-1297; Rivet's lead review on Office #1647 at 1728d4f1).
//
//   node --test test/standing-parity-owner-ground.test.mjs
//
// LAW, World tools/marks-fold.mjs (POS-1293's port, standing.mjs § computeStanding): `mk._cred = credHh(ownedBy(mk) ?? mk.household)`,
// "its ground is judged by whoever has the say". The clearing writes the tier there (materialize.mjs § recomputeStanding, its owner
// map ownerKeysVia) and #1647's gate and ruling re-check walk there. The instrument (world2/tools/falsifier-standing-equality.mjs)
// walked every row on its MAKER's ground, so a thing given to another house and standing on its new owner's parcel read as a
// fold/store divergence that is not one.
//
// Invented houses: sable makes things in rabbit's house; ono, of the otter house, owns two of them. The fold oracle says what the
// World fold says (the owner's ground); the stored tiers are what the clearing wrote (the owner's ground too).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeStanding } from "../world2/tools/standing.mjs";
import { standingFindings, idempotenceFindings } from "../world2/tools/falsifier-standing-equality.mjs";

const at = (x) => ({ at: { x, y: 9000 }, extent: { w: 1, h: 1 } });
const parcel = (x) => ({ at: { x, y: 9000 }, extent: { w: 25, h: 25 } });
let n = 0;
const row = (slug, owner, household, geometry, data, kind = "sited") =>
  ({ id: `9c000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, slug, kind, owner, household, geometry, parent: null, data, submitted_at: "2026-12-01T00:00:00Z" });
// Rabbit's parcel spans x 9187.5..9212.5; otter's 9987.5..10012.5.
const ROWS = [
  row("sable/rabbit-parcel", "sable", "hh:rabbit", parcel(9200), { tier: "home" }, "parcel"),
  row("ono/otter-parcel", "ono", "hh:otter", parcel(10000), { tier: "home" }, "parcel"),
  row("sable/the-kettle", "sable", "hh:rabbit", at(9195), { tier: "home" }),                              // sable's own, on sable's parcel
  row("sable/the-gift", "sable", "hh:rabbit", at(10000), { owned_by: "ono", tier: "home" }),              // given to ono, on ono's parcel
  row("sable/the-misplaced", "sable", "hh:rabbit", at(9205), { owned_by: "ono", tier: "market" }),        // given to ono, on the MAKER's parcel
];
const houseOf = (x) => x;
const ownerHouseOf = (h) => ({ ono: "hh:otter", sable: "hh:rabbit" })[h] ?? `solo:${h}`;   // what ownerKeysVia resolves for these owners
// the World fold's verdicts: the owner's ground
const FOLD = { "sable/rabbit-parcel": "home", "ono/otter-parcel": "home", "sable/the-kettle": "home", "sable/the-gift": "home", "sable/the-misplaced": "market" };
const oracle = { records: ROWS.map((r) => ({ id: r.slug, kind: r.kind })), derive: (rec) => ({ tier: FOLD[rec.id], household: null }) };

test("the gate's walk, for reference: the gift stands home on its owner's ground, and the one given but left on its maker's ground is market", () => {
  const gate = computeStanding(ROWS, { houseOf, ownerHouseOf });   // what #1647's gate and ruling re-check walk
  assert.equal(gate.get("sable/the-gift"), "home");
  assert.equal(gate.get("sable/the-misplaced"), "market", "the control: the same kind of given thing, on its maker's ground, reads differently");
  const maker = computeStanding(ROWS, { houseOf });                // the maker's ground, which no step of the clearing walks any more
  assert.equal(maker.get("sable/the-gift"), "market");
  assert.equal(maker.get("sable/the-misplaced"), "home");
});

test("the instrument, handed the clearing's owner resolution, reads what the gate reads and finds no divergence", () => {
  const r = standingFindings(ROWS, oracle, { houseOf, classes: null, ownerHouseOf });
  assert.deepEqual(r.findings, [], `the gift and the misplaced read as the fold and the clearing read them: ${r.findings.join(" | ")}`);
  assert.ok(r.compared >= ROWS.length);
  assert.deepEqual(idempotenceFindings(ROWS, { houseOf, classes: null, ownerHouseOf }), [], "the repeated walks take the owner too");
  // and it still convicts: a stored tier the owner's ground does not back is a divergence
  const wrong = ROWS.map((x) => (x.slug === "sable/the-gift" ? { ...x, data: { ...x.data, tier: "market" } } : x));
  assert.ok(standingFindings(wrong, oracle, { houseOf, classes: null, ownerHouseOf }).findings.length > 0, "a wrong stored tier is still a finding");
});

test("without the owner resolution the instrument walks the maker's ground and calls both given things a divergence (the false finding this closes)", () => {
  const r = standingFindings(ROWS, oracle, { houseOf, classes: null });
  assert.ok(r.findings.some((f) => /sable\/the-gift/.test(f)) && r.findings.some((f) => /sable\/the-misplaced/.test(f)), r.findings.join(" | "));
});

test("the runner hands its walks the clearing's own owner resolution (materialize.mjs § ownerKeysVia), on every call", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "world2", "tools", "falsifier-standing-equality.mjs"), "utf8");
  assert.match(src, /ownerKeysVia\(/);
  for (const call of src.match(/(?<!function )(?:standingFindings|idempotenceFindings)\([^)]*\)/g) ?? []) assert.match(call, /ownerHouseOf/, call);
  for (const call of src.match(/computeStanding\([^)]*\)/g) ?? []) assert.match(call, /ownerHouseOf/, call);
});
