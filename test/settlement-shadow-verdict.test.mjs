// settlement-shadow-verdict.test.mjs — THE ONLY THING PROD RECEIVES OF THE SHADOW, AND WHAT ITS READERS MAKE OF IT (POS-1462).
//
//   node --test test/settlement-shadow-verdict.test.mjs
//
// src/settlement-shadow/verdict.mjs is the contract between the Beelink's shadow (the producer), the Operations receiver
// (POS-1463) and prod's readers (the sentinel and the World card). Rivet's plan on POS-1446, § 3: "fresh valid
// would-settle is healthy; would-refuse warns; missing, invalid, incomplete or expired evidence is never green. Arrival
// cannot rejuvenate an old snapshot." The brief adds wrong-copy and replayed to the never-green list.
//
// THE CAN-FAIL FLIPS: make statusOf answer would-settle over a failed stage (the derivation test goes red); measure age
// from `received_at` (the arrival test goes red); drop the run_id or high-water check in acceptVerdict (the replay tests
// go red); drop a wrong-copy consistency check (its row goes red); let an unknown key through (the closed-contract test).

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import {
  acceptVerdict, canonical, composeVerdict, DELIVERED_FILE, MAX_AGE_MS, MAX_VERDICT_BYTES, readDelivered, readSlot,
  REFUSAL_CODES, STAGES, verdictDigest, verdictProblems,
  MAX_WARNINGS, NOT_REHEARSED, STAGES_V1, UNMEASURED, VERDICT_SCHEMA_V1, VERDICT_SCHEMA_V2, WARNING_CODES,
} from "../src/settlement-shadow/verdict.mjs";

const scratch = tempDir("postmark-shadow-verdict-");
after(() => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });
let seq = 0;
const slot = () => join(scratch, `slot-${++seq}`);

const H = (c) => c.repeat(64);
const C = (c) => c.repeat(40);
const CAPTURE_AT = "2026-12-20T16:10:00.000Z";
const NOW = Date.parse("2026-12-20T17:00:00.000Z");
// a whole run: every stage the shadow rehearses passed, and each step it does not rehearse is `not-run` (verdict/2)
const ok = (name) => ({ name, outcome: Object.hasOwn(NOT_REHEARSED, name) ? "not-run" : "ok", ms: Object.hasOwn(NOT_REHEARSED, name) ? 0 : 1000 });

/** A whole run's parts, every stage passed; `over` replaces any. */
function parts(over = {}) {
  return {
    run_id: "a".repeat(32),
    window: { id: 401, opens_at: "2026-12-20T06:00:00.000Z", closes_at: "2026-12-20T18:00:00.000Z" },
    capture: { id: H("c"), at: CAPTURE_AT, dump_sha256: H("d"), dump_bytes: 123456, manifest_sha256: H("e"), cost: { cpu_s: 42.5, wall_s: 61 } },
    copy: { capture_id: H("c"), restored_at: "2026-12-20T16:14:00.000Z", policy: `shadow-policy/1@${H("f")}`, dropped: true },
    pins: { office: C("1"), world: C("2"), town: C("3"), law: C("4") },
    snapshot: { window_id: 401, digest: H("5") },
    started_at: "2026-12-20T16:12:00.000Z",
    completed_at: "2026-12-20T16:50:00.000Z",
    stages: STAGES.map(ok),
    refusal: null,
    resources: { cpu_s: 1800, max_rss_bytes: 2_000_000_000, disk_peak_bytes: 5_000_000_000, wall_s: 2280,
      budget: { cpu_s: 3600, memory_bytes: 4 * 1024 ** 3, wall_s: 3 * 3600 }, exhausted: false },
    ...over,
  };
}
const withStage = (name, outcome) => STAGES.map((s) => (s === name ? { name, outcome, ms: 10 } : ok(s)));
const deliver = (dir, v, at = NOW) => acceptVerdict(dir, Buffer.from(JSON.stringify(v)), { now: at });

// ── the producer: the status is derived, never passed ────────────────────────

test("a run whose every stage passed, whose copy was dropped and whose snapshot was read is would-settle; the unseen span is the capture to the close", () => {
  const v = composeVerdict(parts());
  assert.equal(v.status, "would-settle");
  assert.deepEqual(v.unseen, { from: CAPTURE_AT, to: "2026-12-20T18:00:00.000Z", minutes: 110 }, "Wright's condition 2: what the copy did not see");
  assert.equal(v.expires_at, new Date(Date.parse(CAPTURE_AT) + MAX_AGE_MS).toISOString(), "it expires from the CAPTURE");
  assert.deepEqual(verdictProblems(v), []);
  assert.ok(Buffer.byteLength(JSON.stringify(v)) < MAX_VERDICT_BYTES);
});

test("the status follows the stages: a finding refuses, the machinery and the copy's faults are incomplete, never would-settle", () => {
  // WOULD-REFUSE STAYS ONLY FOR WHAT HOLDS THE TOWN (POS-1542, Jetto): the clearing, the seal's dry run holding, the printout refusing
  for (const [stage, code] of [["clear", "clearing-refused"], ["seal-dry", "seal-held"], ["seal-dry", "seal-blocked"], ["seal-dry", "seal-refused"],
    ["seal-copy", "seal-refused"], ["printout", "printout-refused"]]) {
    assert.equal(composeVerdict(parts({ stages: withStage(stage, "refused"), refusal: { stage, code, count: null } })).status, "would-refuse", `${stage}/${code}`);
  }
  for (const [stage, code] of [["verify-capture", "capture-stale"], ["open-window", "open-window-count"], ["restore", "restore-failed"], ["harm", "harm-could-not-gate"],
    // POS-1542: a seal pointed off the copy, a preflight the crossing only warns on, a printout of something other than the saved settlement
    ["seal-copy", "not-the-copy"], ["seal-dry", "preflight-warned"], ["printout", "printout-mismatch"]]) {
    const v = composeVerdict(parts({ stages: withStage(stage, "failed"), refusal: { stage, code, count: null }, snapshot: { window_id: null, digest: null } }));
    assert.equal(v.status, "incomplete", `${stage}/${code} says nothing about the next crossing`);
  }
  assert.equal(composeVerdict(parts({ resources: { ...parts().resources, exhausted: true }, stages: withStage("suite", "budget") })).status, "incomplete",
    "a budget that ran out is incomplete evidence, never fewer checks passed");
  assert.equal(composeVerdict(parts({ copy: { ...parts().copy, dropped: false } })).status, "incomplete", "a copy not dropped is not green (Wright's condition 3)");
  assert.equal(composeVerdict(parts({ stages: withStage("suite", "not-run") })).status, "incomplete");
  assert.equal(composeVerdict(parts({ snapshot: { window_id: 401, digest: null } })).status, "incomplete", "no saved decision's digest read, no would-settle");
  // a step the shadow does not rehearse can never be said to have run: invalid, and its status is never would-settle
  for (const name of Object.keys(NOT_REHEARSED)) {
    assert.throws(() => composeVerdict(parts({ stages: withStage(name, "ok") })), /is not rehearsed, and says ok/, name);
  }
});

test("POS-1542 · verdict/2's warnings: a closed set, each at its own stage, once, from a stage that ran, within its bound; a would-settle stays would-settle with them", () => {
  assert.deepEqual(WARNING_CODES, { "harm-named": "harm", "suite-red": "suite" }, "today's set (Jetto)");
  const both = [{ stage: "harm", code: "harm-named" }, { stage: "suite", code: "suite-red" }];
  const v = composeVerdict(parts({ warnings: both }));
  assert.deepEqual([v.status, v.warnings, v.schema], ["would-settle", both, VERDICT_SCHEMA_V2], "warnings never change the status");
  assert.deepEqual(verdictProblems(v), []);
  for (const [what, warnings] of [
    ["an unknown code", [{ stage: "harm", code: "harm-maybe" }]],
    ["a code at another stage", [{ stage: "suite", code: "harm-named" }]],
    ["a code twice", [{ stage: "harm", code: "harm-named" }, { stage: "harm", code: "harm-named" }]],
    ["over the bound", [...both, { stage: "suite", code: "suite-red" }]],
    ["a free-text field", [{ stage: "harm", code: "harm-named", detail: "the bell is bad" }]],
    ["not a list", { stage: "harm", code: "harm-named" }],
  ]) {
    assert.throws(() => composeVerdict(parts({ warnings })), /composed no verdict/, `composed: ${what}`);
    const forgedV = { ...composeVerdict(parts()), warnings };
    assert.notDeepEqual(verdictProblems(forgedV), [], `read: ${what}`);
    assert.deepEqual(acceptVerdict(slot(), Buffer.from(JSON.stringify(forgedV)), { now: NOW }), { accepted: false, reason: "invalid" }, `the receiver refuses ${what}`);
  }
  assert.equal(MAX_WARNINGS, 2, "the bound is the set's size: each code at most once");
  // a warning from a stage that did not run to its end is not one
  assert.throws(() => composeVerdict(parts({ stages: withStage("suite", "budget"), warnings: [{ stage: "suite", code: "suite-red" }], resources: { ...parts().resources, exhausted: true } })), /did not run to its end/);
});

test("POS-1542 F2 · THE ORDER (Jetto, 12-11 14:06Z): would-refuse at any stage, then incomplete naming every unmeasured step, then would-settle with its warnings; and no refused stage hides behind an unmeasured one", () => {
  assert.deepEqual(UNMEASURED, { "seal-dry": "preflight-warned", "harm": "harm-could-not-gate" }, "the two steps the crossing only warns on and goes past");
  const stagesWith = (outcomes) => STAGES.map((s) => (Object.hasOwn(outcomes, s) ? { name: s, outcome: outcomes[s], ms: 10 } : ok(s)));
  const read = (v) => { const dir = slot(); assert.equal(deliver(dir, v).accepted, true); return readSlot(dir, { now: NOW }); };
  // a preflight warning, then a printout that refuses: would-refuse AT THE PRINTOUT, never incomplete at seal-dry
  const refused = composeVerdict(parts({ stages: stagesWith({ "seal-dry": "failed", printout: "refused" }), refusal: { stage: "printout", code: "printout-refused", count: null } }));
  assert.equal(refused.status, "would-refuse");
  const r = read(refused);
  assert.equal(r.state, "would-refuse");
  assert.match(r.why, /^the next crossing would refuse at printout: printout-refused; not measured, and the chain went on past it: preflight-warned at seal-dry$/);
  // a preflight warning, then a clean chain (every later stage ran): incomplete, naming it, and never "stopped"
  const clean = composeVerdict(parts({ stages: stagesWith({ "seal-dry": "failed" }), refusal: { stage: "seal-dry", code: "preflight-warned", count: 1 } }));
  assert.equal(clean.status, "incomplete");
  assert.deepEqual(clean.stages.filter((s) => s.outcome === "ok").map((s) => s.name).slice(-5), ["seal-copy", "printout", "harm", "suite", "drop"], "every later stage ran");
  const c = read(clean);
  assert.equal(c.state, "incomplete");
  assert.equal(c.why, "not measured, and the chain went on past it: preflight-warned at seal-dry");
  // both unmeasured steps, and the suite's warning: incomplete, every step named, the warning first
  const both = composeVerdict(parts({ stages: stagesWith({ "seal-dry": "failed", harm: "failed" }), refusal: { stage: "seal-dry", code: "preflight-warned", count: 1 }, warnings: [{ stage: "suite", code: "suite-red" }] }));
  assert.equal(both.status, "incomplete", "a warning never lifts an unmeasured step");
  assert.match(read(both).why, /^WARNINGS: suite-red at suite .*; not measured, and the chain went on past it: preflight-warned at seal-dry, harm-could-not-gate at harm$/);
  // a stopping fault after an unmeasured step: it is still said where the run stopped, and the step before it is still named
  const stoppedAfter = composeVerdict(parts({ stages: stagesWith({ "seal-dry": "failed", printout: "failed", harm: "not-run", suite: "not-run" }), refusal: { stage: "printout", code: "printout-mismatch", count: null }, snapshot: { window_id: 401, digest: H("5") } }));
  assert.equal(read(stoppedAfter).why, "stopped at printout: printout-mismatch; not measured, and the chain went on past it: preflight-warned at seal-dry");
  // THE RECEIVER'S HALF: a refused stage the refusal does not name is invalid, so no producer can file a would-refuse as incomplete
  for (const [what, refusal] of [["behind the unmeasured step", { stage: "seal-dry", code: "preflight-warned", count: 1 }], ["behind no refusal", null]]) {
    const forged = { ...refused, refusal };
    forged.status = "incomplete";
    assert.match(verdictProblems(forged).join("; "), /stages\[11\] \(printout\) refused, and the refusal names/, what);
    assert.deepEqual(acceptVerdict(slot(), Buffer.from(JSON.stringify(forged)), { now: NOW }), { accepted: false, reason: "invalid" }, `the receiver refuses a refusal hidden ${what}`);
    assert.throws(() => composeVerdict(parts({ stages: refused.stages, refusal })), /composed no verdict/, `the producer cannot compose one ${what}`);
  }
});

test("the contract is closed: an unknown key, a free-text field, a wrong stage order or an unsafe code is invalid", () => {
  const good = composeVerdict(parts());
  const cases = [
    { ...good, detail: "stderr: password=hunter2" },
    { ...good, refusal: { stage: "printout", code: "a message from a tool", count: null } },
    { ...good, stages: [...good.stages].reverse() },
    { ...good, stages: good.stages.slice(1) },
    { ...good, capture: { ...good.capture, claimant: "rei" } },
    { ...good, schema: "postmark.settlement-shadow.verdict/3" },
    { ...good, status: "would-settle", stages: withStage("printout", "refused"), refusal: { stage: "printout", code: "printout-refused", count: null } },
    // POS-1542: the old crossing's stages and codes are verdict/1's, never a v2's
    { ...good, refusal: { stage: "printout", code: "sweep-refused", count: null } },
    { ...good, stages: STAGES_V1.map(ok) },
    { ...good, warnings: undefined },
  ];
  for (const v of cases) assert.notDeepEqual(verdictProblems(v), [], JSON.stringify(v).slice(0, 120));
  assert.throws(() => composeVerdict(parts({ refusal: { stage: "printout", code: "not-a-code", count: null } })), /composed no verdict/);
  assert.ok(Object.values(REFUSAL_CODES).every((k) => ["input", "machinery", "finding"].includes(k)));
});

test("wrong-copy is detectable from the verdict alone: the copy, the snapshot and the capture must agree with the window", () => {
  const good = composeVerdict(parts());
  const wrong = [
    { ...good, copy: { ...good.copy, capture_id: H("9") } },
    { ...good, snapshot: { ...good.snapshot, window_id: 400 } },
    { ...good, capture: { ...good.capture, at: "2026-12-20T18:30:00.000Z" }, unseen: { ...good.unseen, from: "2026-12-20T18:30:00.000Z" } },
    { ...good, capture: { ...good.capture, at: "2026-12-20T05:00:00.000Z" }, unseen: { ...good.unseen, from: "2026-12-20T05:00:00.000Z" } },
  ];
  for (const v of wrong) assert.ok(verdictProblems(v).some((x) => x.startsWith("wrong-copy")), JSON.stringify(verdictProblems(v)));
  assert.notDeepEqual(verdictProblems({ ...good, unseen: { ...good.unseen, minutes: 1 } }), [], "the unseen span cannot be understated");
  assert.notDeepEqual(verdictProblems({ ...good, expires_at: "2026-12-30T00:00:00.000Z" }), [], "nor its life lengthened");
});

// ── the receiver: validate, refuse a replay, install whole ───────────────────

test("the receiver installs a valid verdict whole, under one file, and refuses an invalid, oversize or future one, writing nothing", () => {
  const dir = slot();
  for (const [bytes, reason] of [
    [Buffer.from("not json"), "not-json"],
    [Buffer.from(JSON.stringify({ ...composeVerdict(parts()), extra: 1 })), "invalid"],
    [Buffer.alloc(MAX_VERDICT_BYTES + 1, 32), "oversize"],
  ]) assert.deepEqual(acceptVerdict(dir, bytes, { now: NOW }), { accepted: false, reason });
  const future = composeVerdict(parts({ capture: { ...parts().capture, at: "2026-12-20T16:59:00.000Z" }, started_at: "2026-12-20T17:01:00.000Z", completed_at: "2026-12-20T17:20:00.000Z" }));
  assert.deepEqual(acceptVerdict(dir, Buffer.from(JSON.stringify(future)), { now: NOW }), { accepted: false, reason: "future" });
  assert.equal(existsSync(join(dir, DELIVERED_FILE)), false, "nothing written for a refusal");
  const v = composeVerdict(parts());
  const r = deliver(dir, v);
  assert.equal(r.accepted, true);
  const on = JSON.parse(readFileSync(join(dir, DELIVERED_FILE), "utf8"));
  assert.deepEqual(on.verdict, v);
  assert.equal(on.verdict_sha256, verdictDigest(v));
  assert.equal(on.high_water_capture_at, CAPTURE_AT);
  assert.deepEqual(readdirSync(dir), [DELIVERED_FILE], "no temporary file left beside it");
});

test("a replay never displaces: the same run, or any capture not newer than the slot's, is refused; a newer one replaces it", () => {
  const dir = slot();
  const first = composeVerdict(parts());
  assert.equal(deliver(dir, first).accepted, true);
  assert.deepEqual(deliver(dir, first), { accepted: false, reason: "replayed" });
  const sameCapture = composeVerdict(parts({ run_id: "b".repeat(32) }));
  assert.deepEqual(deliver(dir, sameCapture), { accepted: false, reason: "older" }, "a second verdict over the same capture is not news");
  const older = composeVerdict(parts({ run_id: "c".repeat(32), capture: { ...parts().capture, at: "2026-12-20T07:00:00.000Z" }, started_at: "2026-12-20T07:05:00.000Z" }));
  assert.deepEqual(deliver(dir, older), { accepted: false, reason: "older" });
  const newer = composeVerdict(parts({ run_id: "d".repeat(32), capture: { ...parts().capture, at: "2026-12-20T16:30:00.000Z" }, started_at: "2026-12-20T16:31:00.000Z" }));
  assert.equal(deliver(dir, newer).accepted, true);
  const on = JSON.parse(readFileSync(join(dir, DELIVERED_FILE), "utf8"));
  assert.equal(on.verdict.run_id, "d".repeat(32));
  assert.equal(on.previous_run_id, "a".repeat(32));
});

// ── the readers: only a fresh, valid would-settle is green ───────────────────

test("the readers: fresh would-settle is ok; would-refuse warns; missing, unreadable, invalid, incomplete, expired and replayed are never ok", () => {
  const dir = slot();
  assert.deepEqual([readSlot(dir, { now: NOW }).health, readSlot(dir, { now: NOW }).state], ["warn", "missing"]);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, DELIVERED_FILE), "{ half");
  assert.equal(readSlot(dir, { now: NOW }).state, "unreadable");
  rmSync(join(dir, DELIVERED_FILE));

  assert.equal(deliver(dir, composeVerdict(parts())).accepted, true);
  const green = readSlot(dir, { now: NOW });
  assert.deepEqual([green.health, green.state], ["ok", "would-settle"]);
  assert.match(green.why, /110 min of it not seen/);

  const refusing = slot();
  deliver(refusing, composeVerdict(parts({ stages: withStage("printout", "refused"), refusal: { stage: "printout", code: "printout-refused", count: null } })));
  assert.deepEqual([readSlot(refusing, { now: NOW }).health, readSlot(refusing, { now: NOW }).state], ["warn", "would-refuse"]);
  // POS-1542: A WOULD-SETTLE WITH WARNINGS IS NEVER PLAIN GREEN (Jetto), and each warning is named first, before anything a reader might cut
  const warned = slot();
  deliver(warned, composeVerdict(parts({ warnings: [{ stage: "harm", code: "harm-named" }, { stage: "suite", code: "suite-red" }] })));
  const w = readSlot(warned, { now: NOW });
  assert.deepEqual([w.health, w.state], ["warn", "would-settle"]);
  assert.deepEqual(w.warnings, [{ stage: "harm", code: "harm-named" }, { stage: "suite", code: "suite-red" }]);
  assert.match(w.why, /^WARNINGS: harm-named at harm, suite-red at suite/);
  // and what a v2 green does not certify is in the verdict's own reading, not only in the box packet (Jetto)
  assert.match(green.why, /window 401 would settle: sealed on the copy, unpaid; not certified: .*the town's returns paying and POS-1138's gate.*world main's push, the settlement tag/);

  const partial = slot();
  deliver(partial, composeVerdict(parts({ stages: withStage("restore", "failed"), refusal: { stage: "restore", code: "restore-failed", count: null }, snapshot: { window_id: null, digest: null } })));
  assert.deepEqual([readSlot(partial, { now: NOW }).health, readSlot(partial, { now: NOW }).state], ["warn", "incomplete"]);

  // tampering after acceptance: a different verdict under the accepted digest, or an older one put back
  const d = JSON.parse(readFileSync(join(dir, DELIVERED_FILE), "utf8"));
  assert.deepEqual([readDelivered({ ...d, verdict: { ...d.verdict, status: "would-refuse" } }, { now: NOW }).state], ["invalid"]);
  assert.equal(readDelivered({ ...d, verdict: { ...d.verdict, run_id: "e".repeat(32) } }, { now: NOW }).state, "invalid", "the digest binds the run");
  assert.equal(readDelivered({ ...d, high_water_capture_at: "2026-12-20T16:40:00.000Z" }, { now: NOW }).state, "replayed");
  const wrongCopy = { ...d, verdict: { ...d.verdict, copy: { ...d.verdict.copy, capture_id: H("9") } } };
  wrongCopy.verdict_sha256 = verdictDigest(wrongCopy.verdict);
  assert.match(readDelivered(wrongCopy, { now: NOW }).why, /different copy or window/);
});

test("ARRIVAL CANNOT REFRESH AN OLD CAPTURE: a verdict delivered just now about a copy older than its age limit is expired", () => {
  const dir = slot();
  const old = composeVerdict(parts());
  const later = Date.parse(CAPTURE_AT) + MAX_AGE_MS + 60_000;
  assert.equal(acceptVerdict(dir, Buffer.from(JSON.stringify(old)), { now: later }).accepted, true, "accepted (it is the newest the slot has seen)");
  const r = readSlot(dir, { now: later });
  assert.deepEqual([r.health, r.state], ["warn", "expired"], "received a minute ago, captured fourteen hours ago: expired");
  const delivered = JSON.parse(readFileSync(join(dir, DELIVERED_FILE), "utf8"));
  assert.equal(Date.parse(delivered.received_at), later, "the receipt time is recorded, and judged by nobody");
  assert.equal(readSlot(dir, { now: Date.parse(CAPTURE_AT) + MAX_AGE_MS - 60_000 }).state, "would-settle", "the same file a minute inside its life is green");
});

// ── Rivet's contract read of fc614836: three corrections, each held here ─────

/** A verdict written by hand, not composed: its status and flags are whatever the writer claims, its digest honest. */
const forged = (over) => { const v = { ...composeVerdict(parts()), ...over }; return v; };
const deliveryOf = (v) => ({ schema: "postmark.settlement-shadow.delivered/1", received_at: new Date(NOW).toISOString(), verdict_sha256: verdictDigest(v),
  high_water_capture_at: v.capture.at, previous_run_id: null, verdict: v });

test("(1) all-green stages never hide missing evidence: a null pin, a snapshot of no window, no restore or no peak measured is incomplete", () => {
  for (const [what, over] of [
    ["a null law pin", { pins: { ...parts().pins, law: null } }],
    ["a null office pin", { pins: { ...parts().pins, office: null } }],
    ["a snapshot of no window", { snapshot: { window_id: null, digest: H("5") } }],
    ["no restore", { copy: { ...parts().copy, restored_at: null } }],
    ["no peak memory measured", { resources: { ...parts().resources, max_rss_bytes: null } }],
  ]) {
    assert.equal(composeVerdict(parts(over)).status, "incomplete", `composed: ${what}`);
    const claimed = forged({ ...over, status: "would-settle" });
    assert.match(verdictProblems(claimed).join("; "), /the stages say incomplete/, `a hand-written would-settle with ${what} is invalid`);
    assert.deepEqual(acceptVerdict(slot(), Buffer.from(JSON.stringify(claimed)), { now: NOW }), { accepted: false, reason: "invalid" }, `the receiver refuses ${what}`);
    assert.equal(readDelivered(deliveryOf(claimed), { now: NOW }).state, "invalid", `and a reader handed it says invalid: ${what}`);
  }
});

test("(1) a measured overrun is exhaustion whatever the flag says: composed, it is marked and incomplete; claimed otherwise, it is invalid", () => {
  for (const [what, r] of [
    ["CPU over its budget", { cpu_s: 3601 }],
    ["wall clock over its budget", { wall_s: 3 * 3600 + 1 }],
    ["peak memory over its budget", { max_rss_bytes: 4 * 1024 ** 3 + 1 }],
  ]) {
    const v = composeVerdict(parts({ resources: { ...parts().resources, ...r, exhausted: false } }));
    assert.deepEqual([v.status, v.resources.exhausted], ["incomplete", true], `composed: ${what}`);
    const claimed = forged({ resources: { ...parts().resources, ...r, exhausted: false } });
    assert.ok(verdictProblems(claimed).some((x) => /measured over budget/.test(x)), `a flag of false over ${what} is invalid`);
    assert.deepEqual(acceptVerdict(slot(), Buffer.from(JSON.stringify(claimed)), { now: NOW }), { accepted: false, reason: "invalid" });
    assert.equal(readDelivered(deliveryOf(claimed), { now: NOW }).state, "invalid");
  }
  assert.equal(composeVerdict(parts()).status, "would-settle", "the control: within budget, all evidence, green");
});

test("(2) a damaged slot never resets the replay history: unreadable or invalid is left as it is and nothing installs; an expired valid one keeps its order", () => {
  const newer = composeVerdict(parts());
  for (const [what, bytes, reason] of [
    ["half a file", "{ \"schema\": \"postmark.settlement", "slot-unreadable"],
    ["not a delivery", JSON.stringify({ hello: 1 }), "slot-invalid"],
    ["a verdict not the one accepted", JSON.stringify({ ...deliveryOf(newer), verdict_sha256: H("0") }), "slot-invalid"],
    ["a high water not its verdict's", JSON.stringify({ ...deliveryOf(newer), high_water_capture_at: "2026-12-20T07:00:00.000Z" }), "slot-invalid"],
    ["a verdict breaking its contract", JSON.stringify({ ...deliveryOf(newer), verdict: { ...newer, extra: 1 } }), "slot-invalid"],
  ]) {
    const dir = slot();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, DELIVERED_FILE), bytes);
    assert.deepEqual(deliver(dir, newer), { accepted: false, reason }, what);
    assert.equal(readFileSync(join(dir, DELIVERED_FILE), "utf8"), bytes, `${what}: the slot is left for an operator, byte for byte`);
    assert.notEqual(readSlot(dir, { now: NOW }).health, "ok");
  }
  // a valid delivery that has since expired still holds its order: an older capture is refused, a newer one installs
  const dir = slot();
  const first = composeVerdict(parts());
  assert.equal(deliver(dir, first).accepted, true);
  const muchLater = Date.parse(CAPTURE_AT) + MAX_AGE_MS + 3600e3;
  assert.equal(readSlot(dir, { now: muchLater }).state, "expired");
  const older = composeVerdict(parts({ run_id: "f".repeat(32), capture: { ...parts().capture, at: "2026-12-20T07:00:00.000Z" }, started_at: "2026-12-20T07:05:00.000Z" }));
  assert.deepEqual(acceptVerdict(dir, Buffer.from(JSON.stringify(older)), { now: muchLater }), { accepted: false, reason: "older" });
});

test("(4) only true absence bootstraps: a slot file holding JSON null or any primitive is an invalid receipt, refused and left byte for byte (Rivet's read of bb000f6f)", () => {
  const v = composeVerdict(parts());
  for (const bytes of ["null", "null\n", " null ", "0", "42", "-1.5", "true", "false", "\"a delivery\"", "\"\"", "[]", "[null]"]) {
    const dir = slot();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, DELIVERED_FILE), bytes);
    assert.deepEqual(deliver(dir, v), { accepted: false, reason: "slot-invalid" }, `a slot file of ${JSON.stringify(bytes)}`);
    assert.equal(readFileSync(join(dir, DELIVERED_FILE), "utf8"), bytes, `${JSON.stringify(bytes)}: the slot is left for an operator, byte for byte`);
    assert.deepEqual([readSlot(dir, { now: NOW }).health, readSlot(dir, { now: NOW }).state], ["warn", "invalid"], `${JSON.stringify(bytes)} reads as invalid, never missing`);
  }
  // something there that is not a file of JSON at all: an empty file, a directory, a dangling link
  const empty = slot(); mkdirSync(empty, { recursive: true }); writeFileSync(join(empty, DELIVERED_FILE), "");
  const asDir = slot(); mkdirSync(join(asDir, DELIVERED_FILE), { recursive: true });
  const dangling = slot(); mkdirSync(dangling, { recursive: true }); symlinkSync(join(dangling, "nowhere.json"), join(dangling, DELIVERED_FILE));
  for (const [what, dir] of [["an empty file", empty], ["a directory", asDir], ["a dangling link", dangling]]) {
    assert.deepEqual(deliver(dir, v), { accepted: false, reason: "slot-unreadable" }, what);
    assert.equal(readSlot(dir, { now: NOW }).state, "unreadable", what);
  }
  assert.equal(readFileSync(join(empty, DELIVERED_FILE), "utf8"), "");
  assert.ok(lstatSync(join(dangling, DELIVERED_FILE)).isSymbolicLink(), "the dangling link is left as it is");
  // the control: a slot directory with no file in it at all bootstraps, and reads as missing before
  const none = slot();
  mkdirSync(none, { recursive: true });
  assert.equal(readSlot(none, { now: NOW }).state, "missing");
  assert.equal(deliver(none, v).accepted, true, "true absence is the only first delivery");
  assert.equal(readSlot(none, { now: NOW }).state, "would-settle");
});

test("(3) the accept CLI reads at most the limit and one byte: a 2 GiB file is refused as oversize without being read", async () => {
  const { main, readBounded } = await import("../tools/settlement-shadow.mjs");
  const dir = slot();
  mkdirSync(dir, { recursive: true });
  const huge = join(dir, "huge.json");
  writeFileSync(huge, "");
  truncateSync(huge, 2 * 1024 ** 3); // sparse: two gigabytes the CLI must not load
  assert.equal(readBounded(huge, MAX_VERDICT_BYTES).length, MAX_VERDICT_BYTES + 1, "the read stops at the sentinel byte");
  const errs = [];
  const t0 = Date.now();
  const rc = await main(["accept", "--verdict", huge, "--slot", join(dir, "slot")], { log: () => {}, err: (l) => errs.push(l), now: NOW });
  assert.equal(rc, 1);
  assert.match(errs.join("\n"), /refused \(oversize\)/);
  assert.ok(Date.now() - t0 < 5000, "refused at once, not after reading gigabytes");
  assert.equal(existsSync(join(dir, "slot", DELIVERED_FILE)), false);
  // and the control: a verdict at its true size installs through the same CLI
  const ok = join(dir, "ok.json");
  writeFileSync(ok, JSON.stringify(composeVerdict(parts())));
  assert.equal(await main(["accept", "--verdict", ok, "--slot", join(dir, "slot")], { log: () => {}, err: () => {}, now: NOW }), 0);
});

test("POS-1542 · THE RECEIVER ACCEPTS verdict/1 AND verdict/2, AND NOTHING ELSE: a v1 verdict (the old crossing's stages) still installs and reads as before; a v3, or a v1 carrying v2's key, is refused", () => {
  const v1parts = { ...parts({ stages: STAGES_V1.map((name) => ({ name, outcome: "ok", ms: 1000 })) }), schema: VERDICT_SCHEMA_V1 };
  const v1 = composeVerdict(v1parts);
  assert.deepEqual([v1.schema, Object.hasOwn(v1, "warnings"), v1.status], [VERDICT_SCHEMA_V1, false, "would-settle"]);
  const dir1 = slot();
  assert.equal(deliver(dir1, v1).accepted, true, "a runner still on v1 is accepted (the receiver is installed first)");
  const r1 = readSlot(dir1, { now: NOW });
  assert.deepEqual([r1.health, r1.state, r1.warnings], ["ok", "would-settle", []]);
  assert.match(r1.why, /^window 401 would settle; 110 min/, "a v1 reads exactly as it did");
  const v2 = composeVerdict(parts());
  assert.equal(deliver(slot(), v2).accepted, true);
  for (const [what, v] of [
    ["verdict/3", { ...v2, schema: "postmark.settlement-shadow.verdict/3" }],
    ["no schema", { ...v2, schema: undefined }],
    ["a v1 carrying v2's warnings", { ...v1, warnings: [] }],
    ["a v1 with v2's stages", { ...v1, stages: v2.stages }],
    ["a v2 with v1's stages", { ...v2, stages: v1.stages }],
  ]) assert.deepEqual(acceptVerdict(slot(), Buffer.from(JSON.stringify(v)), { now: NOW }), { accepted: false, reason: "invalid" }, what);
});

test("canonical JSON is key-order independent, so the receipt's digest is of the content", () => {
  assert.equal(canonical({ b: 1, a: [{ d: 2, c: 3 }] }), canonical({ a: [{ c: 3, d: 2 }], b: 1 }));
  const v = composeVerdict(parts());
  const shuffled = Object.fromEntries(Object.entries(v).reverse());
  assert.equal(verdictDigest(shuffled), verdictDigest(v));
});
