// pos-1518-shadow-saved-decision.test.mjs — THE SHADOW CERTIFIES THE WINDOW'S SAVED DECISION (POS-1518).
//
// RULED (Rivet on POS-1518, 2026-12-11): "the shadow certifies this window's saved decision, with its digest read from
// `settlement_decisions`", keeping "the 64-hex check and the window match". Why: under POS-1025/d (Darko 2026-11-21,
// "Save first, then pay") the clearing saves its decision and the settlement crossing seals it only after paying, and
// POS-1462's shadow never pays, so it never sees a seal. The seal copies the saved header, nothing read live, and refuses
// (seal-disagrees) a digest that is not the saved one (world2/tools/world-snapshot-seal.mjs § sealDecision).
//
// What each case falsifies, against a real store (the decisions are planted; every value is invented here):
//   · the saved decision's digest is READ, the exact one planted: never null, never another row's;
//   · a decision saved for another window is not this window's: no digest (by the SQL, and by the helper's own window
//     check when a reader hands back another window's row);
//   · a missing or malformed digest is no digest, and statusOf makes such a verdict incomplete, never would-settle.
// THE RUNNER DOES NOT USE IT (POS-1518, the money-path review's finding 1, Wright's call): on this joined tree the
// shadow's fold-input step cannot read the window's settlement (it looks for the seal the shadow never makes), so the
// saved digest alone would let a run say would-settle without having folded the settlement. Until the runner is
// pointed at the saved decision's printout, its docket reads the seal and a run here is incomplete; this helper and its
// cases are kept, unwired, for that retargeting (POS-1542).

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { NO_STORE, startStore } from "./helpers/embedded-store.mjs";
import { savedDecisionDigest } from "../src/settlement-shadow/runner.mjs";
import { statusOf } from "../src/settlement-shadow/verdict.mjs";

const HEX = (c) => c.repeat(64);
let store, owner;
before(async () => {
  store = await startStore({ db: "pos_1518_shadow_saved" }).catch((e) => ({ failed: e }));
  if (store.failed) return;
  owner = await store.connect("world2_owner");
});
after(async () => { if (owner) await owner.end().catch(() => {}); if (store?.stop) await store.stop(); });
const ready = () => { if (store?.failed) assert.fail(`${NO_STORE}: ${store.failed.message}`); };
const q = (text, args) => owner.query(text, args);
let next = 9000;
const BASE = Date.parse("2020-01-01T00:00:00Z"), HALF_DAY = 12 * 3600 * 1000;
/** A window (the candle tiles time: each opens where the one before it closed) and, when `header` is given, its saved
 *  decision (095's settlement_decisions, as the clearing writes it). */
async function windowWith(header) {
  const id = ++next;
  const opens = new Date(BASE + (id - 9001) * HALF_DAY), closes = new Date(BASE + (id - 9000) * HALF_DAY);
  await q("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $3, 'closed')", [id, opens, closes]);
  if (header) await q("INSERT INTO settlement_decisions (window_id, settlement, day, header) VALUES ($1, $2, current_date, $3)", [id, id, JSON.stringify(header)]);
  return id;
}

test("POS-1518 · the saved decision's digest is read, exactly the one the clearing saved for this window", async () => {
  ready();
  const w = await windowWith({ digest: HEX("a"), marks_digest: HEX("b") });
  await windowWith({ digest: HEX("c"), marks_digest: HEX("d") }); // a neighbour: never this window's
  assert.equal(await savedDecisionDigest(q, w), HEX("a"), "LAW (Rivet, POS-1518): \"its digest read from settlement_decisions\"");
});

test("POS-1518 · a decision saved for ANOTHER window is no digest for this one (the SQL, and the helper's own window match)", async () => {
  ready();
  const other = await windowWith({ digest: HEX("e"), marks_digest: HEX("f") });
  const bare = await windowWith(null);
  assert.equal(await savedDecisionDigest(q, bare), null, "a window with no saved decision has no digest, though its neighbour has one");
  // a reader that hands back another window's row (the window match is the helper's, not only the SQL's)
  const wrong = async () => ({ rows: [{ window_id: other, digest: HEX("e") }] });
  assert.equal(await savedDecisionDigest(wrong, bare), null, "LAW (Rivet, POS-1518): \"keeps ... the window match\"");
});

test("POS-1518 · a missing or malformed digest is no digest, and the verdict built on it is incomplete, never would-settle", async () => {
  ready();
  for (const digest of [null, HEX("A"), "a".repeat(63), "a".repeat(65), 42]) {
    const w = await windowWith({ digest, marks_digest: HEX("b") });
    assert.equal(await savedDecisionDigest(q, w), null, `LAW (Rivet, POS-1518): "keeps the 64-hex check" (digest ${JSON.stringify(digest)})`);
  }
  // statusOf, with every other piece of complete evidence: the digest alone decides
  const window = { id: 7 };
  const stages = ["verify-capture", "restore", "policy", "open-window", "clear", "docket", "fold-input", "writedown", "sweep", "harm", "suite", "drop"]
    .map((name) => ({ name, outcome: "ok", ms: 1 }));
  const resources = { cpu_s: 1, max_rss_bytes: 1, disk_peak_bytes: 1, wall_s: 1, budget: { cpu_s: 10, memory_bytes: 10, wall_s: 10 }, exhausted: false };
  const copy = { capture_id: HEX("1"), restored_at: new Date(0).toISOString(), policy: "p", dropped: true };
  const pins = { office: "1".repeat(40), world: "2".repeat(40), town: "3".repeat(40), law: "4".repeat(40) };
  assert.equal(statusOf(stages, null, resources, copy, { window_id: 7, digest: HEX("a") }, pins, window), "would-settle", "the control: complete evidence settles");
  assert.equal(statusOf(stages, null, resources, copy, { window_id: 7, digest: null }, pins, window), "incomplete", "no digest: incomplete");
});

