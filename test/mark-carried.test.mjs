// mark-carried.test.mjs — the store records which settlement first carried each
// mark (POS-142 follow-up, "Proposal B"; migration 049).
//
//   EMBEDDED_PG_DIR=<dir holding embedded-postgres> node --test test/mark-carried.test.mjs
//
// THE RIG. A real Postgres (test/helpers/embedded-store.mjs) with the whole
// schema, and a tagged world repo built here: marks filed at their ids, a
// world-state.json listing them, one ANNOTATED `settlement/S<n>` tag per
// crossing, as the keeper makes them. The writer is the real tool's functions;
// the oracle is 1.0's own `readMarkReceipt` (the /world/investigate reader) on
// the same repo.
//
// The commits are dated in UTC on purpose. 1.0's receipt `at` is git's
// iso-strict spelling in the committer's zone; the box commits in UTC (every tag
// from S38 on reads `Z`, measured 2026-10-01), and the twin spells the stored
// instant in `Z`. A fixture committed in a local zone would test the spelling,
// not the record.
//
// Without EMBEDDED_PG_DIR the store cases SKIP and say why; the pure cases run.
// The world and the store are built before any test is declared: a top-level
// await between tests lets the root's `after` hooks run early.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { startStore } from "./helpers/embedded-store.mjs";
import { planCarried, receiptDisagreement, recordCarried, verifyCarried, receiptLine, TICK_CAP } from "../world2/tools/mark-carried-backfill.mjs";
import { readTagLines, settlementRowsFrom } from "../world2/tools/settlements-backfill.mjs";
import { readMarkReceipt } from "../src/mark-receipt.mjs";
import { twinReceipt, receiptTreeOnly } from "../src/world2-serve.mjs";

// ── the world ────────────────────────────────────────────────────────────────

const world = tempDir("postmark-mark-carried-");
after(() => rmSync(world, { recursive: true, force: true }));
let clock = Date.parse("2026-09-20T06:00:00Z");
const git = (...a) => execFileSync("git", ["-C", world, ...a], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, GIT_COMMITTER_DATE: new Date(clock).toISOString(), GIT_AUTHOR_DATE: new Date(clock).toISOString(), TZ: "UTC" },
});
/** What a mark that waits for its file reads, for most reasons (POS-2025; the words are Wright's). */
const keptAt = (candle) => `locked at candle ${candle} and still kept, but not yet written into the world: the town couldn't tell where to file it. Every settlement tries again. Nothing of it is lost, and you don't need to send it again`;
const put = (p, t) => { const f = join(world, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); };
const markPath = (id) => `WORLD/marks/${id}/mark.md`;
// Each body unlike every other: `--follow` pairs a new file with a similar old
// one as a rename, so three-line twins would follow into each other's history.
const body = (id, note) => `---\nby: ${id.split("/")[0]}\n---\n${id}: ${note}\n`
  + [...id].map((ch, i) => `${i} ${ch.charCodeAt(0) * (i + 7)} ${id.split("").reverse().join("")}`).join("\n") + "\n";
const ids = new Set();
function settle(n, { add = [], amend = [], listOnly = [], letGo = [] } = {}) {
  for (const id of letGo) { rmSync(join(world, markPath(id))); ids.delete(id); }
  for (const id of add) { put(markPath(id), body(id, "declared")); ids.add(id); }
  for (const id of amend) put(markPath(id), body(id, `amended at S${n}`));
  for (const id of listOnly) ids.add(id);
  put("WORLD/world-state.json", JSON.stringify({ marks: [...ids].sort().map((id) => ({ id })) }, null, 1));
  git("add", "-A");
  git("-c", "user.name=crossing", "-c", "user.email=c@t.invalid", "commit", "-q", "-m", `settlement: S${n}`);
  git("-c", "user.name=the Worldkeeper", "-c", "user.email=k@t.invalid", "tag", "-a", "-m", `S${n}`, `settlement/S${n}`);
  clock += 12 * 3600e3;
}
git("init", "-q", "-b", "main");
put("WORLD/README.md", "the world\n");
settle(1, { add: ["wright/the-lamp"] });
settle(2, { add: ["wright/the-gate"], amend: ["wright/the-lamp"], listOnly: ["wright/no-file-at-all"] });

// ── the store ────────────────────────────────────────────────────────────────

const store = await startStore({ db: "mark_carried_test" });
const skip = store.skip ?? false;
after(async () => { if (!skip) await store.stop(); });

// ── the pure half ────────────────────────────────────────────────────────────

test("plan: no row + an answer whose settlement has a row is `new`; one whose settlement has none is `unsettled`", () => {
  const plan = planCarried(
    [{ mark: "a/x", settlement: 3, added_sha: "1".repeat(40) }, { mark: "a/y", settlement: 9, added_sha: "2".repeat(40) }],
    [], [1, 2, 3]);
  assert.deepEqual(plan.map((p) => p.state), ["new", "unsettled"]);
});

test("plan: a row equal to 1.0's answer is `present`; a row naming another settlement is CONFLICT, never rewritten", () => {
  const plan = planCarried(
    [{ mark: "a/x", settlement: 3 }, { mark: "a/y", settlement: 4 }],
    [{ mark: "a/x", settlement: 3 }, { mark: "a/y", settlement: 2 }], [2, 3, 4]);
  assert.deepEqual(plan.map((p) => [p.state, p.have ?? null]), [["present", null], ["CONFLICT", 2]]);
});

test("plan: a mark 1.0 cannot answer gets no row, and a row 1.0 can no longer answer is DRIFT", () => {
  const plan = planCarried([{ mark: "a/x", state: "nopath" }, { mark: "a/y", state: "underivable" }, { mark: "a/z", state: "nopath" }],
    [{ mark: "a/z", settlement: 1 }], [1]);
  assert.deepEqual(plan.map((p) => p.state), ["nopath", "underivable", "DRIFT"]);
});

test("the receipt check compares S-number, the whole sha, and the date, and names each that differs", () => {
  const row = { settlement: 5, tag_sha: "a".repeat(40), published_at: new Date("2026-09-29T18:00:43Z") };
  const ok = { status: "published", crossing: { s: 5, sha: "a".repeat(40), at: "2026-09-29T18:00:43Z" } };
  assert.deepEqual(receiptDisagreement(row, ok, null), []);
  const bad = { status: "published", crossing: { s: 4, sha: "b".repeat(40), at: "2026-09-29T18:00:44Z" } };
  assert.equal(receiptDisagreement(row, bad, null).length, 3);
  // 1.0 names no date beyond its 20 newest tags: the tag's own date stands in.
  const old = { status: "published", crossing: { s: 5, sha: "a".repeat(40), at: null } };
  assert.deepEqual(receiptDisagreement(row, old, "2026-09-29T14:00:43-04:00"), []);
  assert.equal(receiptDisagreement(row, old, null).length, 1, "no date anywhere is a disagreement, never a pass");
  assert.match(receiptDisagreement(row, { status: "published", crossing: { n: 5, sha: "a" } }, null)[0], /names no carrying settlement/);
});

/** The settlements rows from the repo's tags, as settlements-backfill derives them. */
async function settleRows(c) {
  for (const r of settlementRowsFrom(readTagLines(world)))
    await c.query("INSERT INTO settlements (number, tag_sha, published_at, blessed_at) VALUES ($1, $2, $3, $4) ON CONFLICT (number) DO NOTHING",
      [r.number, r.tag_sha, r.published_at, r.blessed_at]);
}
async function owner(fn) { const c = await store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } }
async function asApi(fn) { const c = await store.connect("office_api"); try { return await fn(c); } finally { await c.end(); } }
const carriedRows = () => owner(async (c) => (await c.query("SELECT mark, settlement FROM mark_carried ORDER BY mark")).rows.map((r) => `${r.mark}@S${r.settlement}`));

test("the backfill refuses on a planted disagreement — a settlements row whose sha is not the tag's — and writes nothing", { skip }, async () => {
  await owner(async (c) => {
    await c.query("TRUNCATE mark_carried, amend_carried, settlements");
    await settleRows(c);
    await c.query("UPDATE settlements SET tag_sha = $1 WHERE number = 2", ["f".repeat(40)]);
  });
  const r = await asApi((c) => recordCarried(c, world, { apply: true }));
  assert.equal(r.verdict, "DISAGREE");
  assert.deepEqual(r.disagree.map((d) => d.mark), ["wright/the-gate"], "the row riding S2 is the one whose sha disagrees with 1.0's receipt");
  assert.match(r.disagree[0].why.join(" "), /^sha: 1\.0 [0-9a-f]{8}, row ffffffff/);
  assert.deepEqual(await carriedRows(), [], "one disagreement rolls back the whole write, the agreeing row included");
  assert.match(receiptLine(r), /^carried: REFUSED, nothing written/);
});

test("the backfill fills every answerable mark from 1.0's answer, and the one with no file stays without a row", { skip }, async () => {
  await owner(async (c) => { await c.query("TRUNCATE mark_carried, amend_carried, settlements"); await settleRows(c); });
  const r = await asApi((c) => recordCarried(c, world, { apply: true }));
  assert.equal(r.verdict, "ok");
  assert.deepEqual(await carriedRows(), ["wright/the-gate@S2", "wright/the-lamp@S1"], "the amended lamp is S1's, not the amend's");
  assert.equal(r.nopath, 1, "wright/no-file-at-all has no filed path: no row, never a guess");
  const v = await asApi((c) => verifyCarried(c, world));
  assert.equal(v.verdict, "ok", JSON.stringify(v.disagree));
});

test("a newly blessed settlement records exactly the marks it newly carried, on the tick's capped call", { skip }, async () => {
  settle(3, { add: ["wright/the-well", "keemin/the-bench"] });
  await owner((c) => settleRows(c));
  const r = await asApi((c) => recordCarried(c, world, { apply: true, cap: TICK_CAP }));
  assert.equal(r.verdict, "ok");
  assert.deepEqual(r.by_settlement, { 3: 2 });
  assert.deepEqual(await carriedRows(), ["keemin/the-bench@S3", "wright/the-gate@S2", "wright/the-lamp@S1", "wright/the-well@S3"]);
});

test("a re-bless never overwrites: S4 amends a recorded mark and its row stays S1; the pen holds no UPDATE", { skip }, async () => {
  settle(4, { amend: ["wright/the-lamp", "wright/the-well"] });
  await owner((c) => settleRows(c));
  const r = await asApi((c) => recordCarried(c, world, { apply: true, cap: TICK_CAP }));
  assert.equal(r.wrote, 0);
  assert.deepEqual(await carriedRows(), ["keemin/the-bench@S3", "wright/the-gate@S2", "wright/the-lamp@S1", "wright/the-well@S3"]);
  await asApi(async (c) => {
    await assert.rejects(c.query("UPDATE mark_carried SET settlement = 4 WHERE mark = 'wright/the-lamp'"), (e) => e.code === "42501");
    await assert.rejects(c.query("DELETE FROM mark_carried WHERE mark = 'wright/the-lamp'"), (e) => e.code === "42501");
  });
});

test("the tick's cap skips a store the backfill has not reached, and says which tool to run", { skip }, async () => {
  await owner((c) => c.query("TRUNCATE mark_carried"));
  const r = await asApi((c) => recordCarried(c, world, { apply: true, cap: 2 }));
  assert.equal(r.verdict, "skipped");
  assert.match(receiptLine(r), /4 published marks with a path have no row.*mark-carried-backfill\.mjs --apply/);
  assert.deepEqual(await carriedRows(), []);
  await asApi((c) => recordCarried(c, world, { apply: true }));     // restore for the twin cases
});

test("the twin equals 1.0 on a published mark: crossing, settlement_sha and says, with nothing declared", { skip }, async () => {
  const { default: pg } = await import("pg");
  const p = new pg.Pool({ connectionString: store.url("office_api"), max: 2 });
  try {
    const sha = git("rev-parse", "settlement/S4^{commit}").trim();
    for (const id of ["wright/the-lamp", "wright/the-gate", "keemin/the-bench"]) {
      const one = await readMarkReceipt(id, { repo: world, canon: { id }, publishedSha: sha });
      const two = await twinReceipt(p, id, { standing: true });
      assert.equal(two.status, "published");
      assert.deepEqual(two.crossing, one.crossing, `${id}: crossing`);
      assert.equal(two.settlement_sha, one.settlement_sha, `${id}: settlement_sha`);
      assert.equal(two.says, one.says, `${id}: says`);
      assert.ok(!Object.keys(receiptTreeOnly(two)).some((k) => k.includes("receipt.crossing")), `${id}: no crossing field is declared once the row answers it`);
    }
    assert.match((await twinReceipt(p, "wright/the-lamp", { standing: true })).says, /^published at S1 \([0-9a-f]{8}\) on 2026-09-20T06:00:00Z$/);
    // A published mark with no row keeps the declaration.
    const none = await twinReceipt(p, "wright/no-file-at-all", { standing: true });
    assert.equal(none.crossing, null);
    assert.match(none.says, /not recorded in the store/);
    assert.ok(Object.keys(receiptTreeOnly(none)).includes("receipt.crossing · receipt.settlement_sha · receipt.says"));
  } finally { await p.end(); }
});

test("a mark let go keeps its row: the verify counts it kept and compares only what is still published", { skip }, async () => {
  settle(5, { letGo: ["wright/the-gate"] });
  await owner((c) => settleRows(c));
  const r = await asApi((c) => recordCarried(c, world, { apply: true, cap: TICK_CAP }));
  assert.equal(r.wrote, 0);
  assert.ok((await carriedRows()).includes("wright/the-gate@S2"), "the fact that S2 carried it does not end");
  const v = await asApi((c) => verifyCarried(c, world));
  assert.equal(v.verdict, "ok", JSON.stringify(v.disagree));
  assert.equal(v.kept, 1);
  assert.equal(v.compared, 3);
});

// ── A MARK CARRIED AND SINCE GONE (Wright, on office #539) ──────────────────
//
// The sweep takes a mark off the world and leaves its newest claim locked. Once
// a settlement has closed that candle, the twin's receipt must not promise the
// settlement that carries it: it names the one that did, from the row that
// outlives the mark. THE FLIP: pass no `settled_window` from twinReceipt, or
// drop the `closed` branch in mark-receipt.mjs, and this reds.
test("a mark carried and since gone: the receipt names the settlement that carried it, and promises none", { skip }, async () => {
  await owner(async (c) => {
    // Two candles that tile time, as the store requires.
    for (const [id, opens, closes] of [[299, "2026-09-30T06:00:00Z", "2026-09-30T18:00:00Z"], [300, "2026-09-30T18:00:00Z", "2026-10-01T06:00:00Z"]])
      await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $3, 'closed') ON CONFLICT (id) DO NOTHING", [id, opens, closes]);
    await c.query("INSERT INTO claims (window_id, slug, class, claimant, status, decided_at) VALUES (300, 'wright/the-gate', 'mark', 'wright', 'locked', now())");
    await c.query("UPDATE settlements SET window_id = 300 WHERE number = 5");
  });
  const { default: pg } = await import("pg");
  const p = new pg.Pool({ connectionString: store.url("office_api"), max: 2 });
  try {
    const gone = await twinReceipt(p, "wright/the-gate", { standing: false });
    assert.equal(gone.status, "locked");
    assert.match(gone.says, /^locked at candle 300 and carried to the world at S2 \([0-9a-f]{8}\), but the world does not hold it now: /);
    assert.doesNotMatch(gone.says, /it reaches the world/);
    assert.equal(gone.crossing?.s, 2);

    // A candle no settlement has closed yet keeps the future tense.
    await owner((c) => c.query("UPDATE settlements SET window_id = 299 WHERE number = 5"));
    const waiting = await twinReceipt(p, "wright/the-gate", { standing: false });
    assert.match(waiting.says, /it reaches the world at the settlement that carries that candle/);
  } finally { await p.end(); }
});

test("#4896: both doors and the locked shelf identify the held signature at a closed candle", { skip }, async () => {
  const held = "lyra-of-the-east-tower/signed-la-linterna";
  const holder = "seth/signed-la-linterna";
  settle(181, { add: [holder] });
  settle(185, { amend: ["wright/the-lamp"] });
  await owner(async (c) => {
    await settleRows(c);
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (325, '2026-11-22T06:00Z', '2026-11-22T18:00Z', 'closed')");
    await c.query("INSERT INTO claims (window_id, slug, class, claimant, status, decided_at) VALUES (325, $1, 'mark', 'lyra-of-the-east-tower', 'locked', now())", [held]);
    await c.query("UPDATE settlements SET window_id = 325 WHERE number = 185");
  });
  await asApi((c) => recordCarried(c, world, { apply: true }));
  const { default: pg } = await import("pg");
  const { __setPoolForTest: claimsPool } = await import("../src/world2-claims.mjs");
  const { __setPoolForTest: actsPool } = await import("../src/world2-acts.mjs");
  const { lockedReceiptFacts } = await import("../src/locked-receipt-facts.mjs");
  const { lockedRowsFrom } = await import("../src/claim-effects.mjs");
  const { recordReceipt } = await import("../src/crossing-receipts.mjs");
  const saved = { WORLD2_PG: process.env.WORLD2_PG, WORLD2_PG_URL: process.env.WORLD2_PG_URL };
  const p = new pg.Pool({ connectionString: store.url("office_api") });
  const focus = (id) => readMarkReceipt(id, { repo: world });
  const event = { kind: "claim-locked", yours: true, mark: held, window: 325 };
  try {
    Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") });
    claimsPool(p);
    actsPool(p);
    const collision = { id: held, locked_window: 325, held_by_filing_of: holder, crossing_output: "path-held-by-another-id" };
    async function record(n, row) {
      await recordReceipt(JSON.stringify({ status: "published", world_to: git("rev-parse", `settlement/S${n}^{commit}`).trim(),
        store: { ran: true, rehearsal: false, held_path_collision: [row] } }));
    }
    // A store outage must preserve the entire prior receipt, including its source disclosure.
    process.env.WORLD2_PG = "0";
    const disabled = await focus(held);
    process.env.WORLD2_PG = "1";
    const offline = { query: async () => { throw new Error("offline"); } };
    claimsPool(offline);
    actsPool(offline);
    assert.deepEqual(await focus(held), disabled);
    claimsPool(p);
    actsPool(p);
    await record(181, collision);
    await record(185, { ...collision, locked_window: 299 });
    const closed = await focus(held);
    assert.equal(closed.cause, null);
    assert.match(closed.says, /has closed that candle/);
    assert.equal(closed.says, (await twinReceipt(p, held)).says);

    await record(185, collision);
    const one = await focus(held);
    assert.equal(one.status, "locked");
    assert.equal(one.crossing, null);
    assert.equal(one.settlement_sha, null);
    assert.equal(one.cause, "held-path-collision");
    assert.equal(one.cause_row, "crossing_receipts.receipt.store.held_path_collision", "an older receipt's hold still names `store`");
    assert.equal(one.says, keptAt(325));
    assert.equal((await twinReceipt(p, held, { standing: true })).says, one.says);
    assert.equal(lockedRowsFrom([event], new Set(), await lockedReceiptFacts(p))[0].says, one.says);
    const original = await focus(holder);
    assert.equal(original.status, "published");
    assert.equal(original.crossing.s, 181);
    assert.equal((await twinReceipt(p, holder, { standing: true })).says, original.says);

    await owner((c) => c.query("UPDATE settlements SET window_id = 300 WHERE number = 185"));
    const future = await focus(held);
    assert.equal(future.cause, null);
    assert.match(future.says, /it reaches the world/);
    assert.equal(future.says, (await twinReceipt(p, held, { standing: true })).says);
  } finally {
    claimsPool(null);
    actsPool(null);
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await p.end();
  }
});

// ── POS-1707: THE HOLD LIST WHERE THE PRINTOUT WRITES IT ─────────────────────
//
// Since the printout cutover (POS-365) the settlement receipt keeps the planner's
// hold list under `receipt.printout` (deploy/settlement-receipt.mjs), and has no
// `store` block. S238's receipt (crossing_receipts id 144, read on the box on
// 18 December) is the shape below: its top-level keys and its printout's keys as
// stored, and its one held entry as stored. The other values are filler.
// THE FLIP: read only `receipt.store` in locked-receipt-facts.mjs (main before
// POS-1707), and the door tells beck's household the signature "left after it was
// ruled, by a withdrawal or by the sweep".
const S238_HELD = { by: "beck", id: "beck/signed-the-beak", path: "WORLD/marks/little-bird/crumb-7-of-7/signed-the-beak/mark.md",
  slug: "signed-the-beak", household: "hh:pobblebonk-hall", locked_window: 377, crossing_output: "path-held-by-another-id",
  held_by_filing_of: "ash-of-the-garden-annexe/signed-the-beak" };
function s238Receipt(worldTo, printoutStatus = "printed") {
  return {
    at: "2026-12-15T18:16:02Z", dry: printoutStatus === "dry", tag: { status: "tagged", tag: "settlement/S238", commit: worldTo, digest: "d".repeat(64) },
    harm: null, seal: null, class: null, suite: null, detail: "S238 printed", docket: { window: 377, cleared_at: null, by_hand: false, waited_s: 0 },
    record: { status: "recorded", settlement: 238, commit: worldTo, head_advanced: true }, status: "published", by_hand: false, channels: null,
    printout: {
      ran: true, base: { settlement: 237, window: 376, printout_sha: "b".repeat(40), world: "c".repeat(40) }, commit: worldTo, framed: [],
      status: printoutStatus, window: 377, removed: [], summary: { written: 0, unchanged: 0, removed: 0, reframed: 0 }, written: [], reframed: [],
      registry: { added: [], removed: [], set: [], reclassed: [] }, snapshot: { id: 1, digest: "e".repeat(64), town_sha: "f".repeat(40) },
      held_path_collision: [S238_HELD], held_path_collision_count: 1,
    },
    registry: null, town_sha: "f".repeat(40), withheld: [], world_to: worldTo, state_log: null, settlement: 238, world_from: "c".repeat(40),
  };
}

test("POS-1707: the fixture is S238's stored shape: a printout with its hold list, no `store`, no `rehearsal`", () => {
  const r = s238Receipt("a".repeat(40));
  // The keys as read on the box, in the order they were read.
  assert.deepEqual(Object.keys(r).sort(), ["at", "dry", "tag", "harm", "seal", "class", "suite", "detail", "docket", "record", "status",
    "by_hand", "channels", "printout", "registry", "town_sha", "withheld", "world_to", "state_log", "settlement", "world_from"].sort());
  assert.deepEqual(Object.keys(r.printout).sort(), ["ran", "base", "commit", "framed", "status", "window", "removed", "summary", "written",
    "reframed", "registry", "snapshot", "held_path_collision", "held_path_collision_count"].sort());
});

const PRINTOUT_ROW = "crossing_receipts.receipt.printout.held_path_collision";
const STORE_ROW = "crossing_receipts.receipt.store.held_path_collision";

test("POS-1707: the hold list is read from the printout that printed, and from an older receipt's store; never from a rehearsal, a refusal or a retry", async () => {
  const { heldEvidenceOf } = await import("../src/locked-receipt-facts.mjs");
  const w = "a".repeat(40);
  assert.deepEqual(heldEvidenceOf(s238Receipt(w)), { held_path_collision: [S238_HELD], held_from: PRINTOUT_ROW }, "S238's printout: the held entry is found");
  assert.deepEqual(heldEvidenceOf(s238Receipt(w, "quiet")), { held_path_collision: [S238_HELD], held_from: PRINTOUT_ROW }, "a quiet printout still commits and still holds");
  assert.equal(heldEvidenceOf(s238Receipt(w, "dry")), null, "a dry printout is the rehearsal: it decided nothing");
  // Synthetic: the receipt writer carries no list on a refusal. It shows `ran: true` alone is not the printout's success test.
  assert.equal(heldEvidenceOf(s238Receipt(w, "refused")), null, "a refused printout says ran: true and printed nothing");
  assert.equal(heldEvidenceOf(s238Receipt(w, "already-printed")), null, "a retry printed nothing: it is not the settlement's word on its holds");
  assert.equal(heldEvidenceOf({ printout: { ran: false, reason: "the crossing ended before its printout" } }), null);
  const old = { status: "published", store: { ran: true, rehearsal: false, held_path_collision: [S238_HELD] } };
  assert.deepEqual(heldEvidenceOf(old), { held_path_collision: [S238_HELD], held_from: STORE_ROW }, "an older receipt's store is still read, and named");
  assert.equal(heldEvidenceOf({ store: { ...old.store, rehearsal: true } }), null, "an older rehearsal is still not");
  assert.equal(heldEvidenceOf(null), null);
});

/** The real receipt writer (deploy/settlement-receipt.mjs) over a printout report, the way settlement-auto.sh's `report` runs it. */
function writtenReceipt({ status, worldTo, printout, at, dry = false }) {
  const path = join(tempDir("pos1707-receipt-"), "printout.json");   // removed at the file's exit (helpers/temp-dir.mjs)
  writeFileSync(path, JSON.stringify(printout));
  const env = { ...process.env, SETTLEMENT_STATUS: status, SETTLEMENT_AT: at, SETTLEMENT_WORLD_TO: worldTo, SETTLEMENT_WORLD_FROM: "c".repeat(40),
    SETTLEMENT_PRINTOUT_JSON: path, SETTLEMENT_DRY: dry ? "1" : "" };
  delete env.SETTLEMENT_TOWN_SNAPSHOT;
  return execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "..", "deploy", "settlement-receipt.mjs")], { encoding: "utf8", env });
}
/** settlement-printout.mjs § printSettlement's answer for a settlement that changed nothing on main: its holds are still named. */
const quietPrintout = ({ settlement, window, held, commit }) => ({
  status: "quiet", settlement, window, snapshot: { id: settlement, digest: "e".repeat(64), town_sha: "f".repeat(40) },
  base: { settlement: settlement - 1, window: window - 2, printout_sha: "b".repeat(40), world: "c".repeat(40) },
  changed: 0, written: [], unchanged: [], removed: [], reframed: [], framed: [], registry: { added: [], removed: [], set: [], reclassed: [] },
  held_path_collision: held, held_path_collision_count: held.length, sealed_held: [], summary: { written: 0, unchanged: 0, removed: 0, reframed: 0 }, commit,
});
/** A quiet settlement's printout commit: empty, as settlement-printout.mjs makes it, tagged by the keeper. */
function settleQuiet(n) {
  git("-c", "user.name=crossing", "-c", "user.email=c@t.invalid", "commit", "-q", "--allow-empty", "-m", `settlement: S${n} printout — 0 written, 0 removed, 0 re-framed`);
  git("-c", "user.name=the Worldkeeper", "-c", "user.email=k@t.invalid", "tag", "-a", "-m", `S${n}`, `settlement/S${n}`);
  clock += 12 * 3600e3;
  return git("rev-parse", `settlement/S${n}^{commit}`).trim();
}

/** The mark's door, the twin and the locked shelf, read together for one locked mark. */
async function threeDoors(p, id, window) {
  const { lockedReceiptFacts } = await import("../src/locked-receipt-facts.mjs");
  const { lockedRowsFrom } = await import("../src/claim-effects.mjs");
  const mark = await readMarkReceipt(id, { repo: world });
  const twin = await twinReceipt(p, id, { standing: false });   // a held mark is not on the world

  const shelf = lockedRowsFrom([{ kind: "claim-locked", yours: true, mark: id, window }], new Set(), await lockedReceiptFacts(p))[0];
  return { mark, twin, shelf };
}
async function withDoors(fn) {
  const { default: pg } = await import("pg");
  const { __setPoolForTest: claimsPool } = await import("../src/world2-claims.mjs");
  const { __setPoolForTest: actsPool } = await import("../src/world2-acts.mjs");
  const saved = { WORLD2_PG: process.env.WORLD2_PG, WORLD2_PG_URL: process.env.WORLD2_PG_URL };
  const p = new pg.Pool({ connectionString: store.url("office_api") });
  try {
    Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") });
    claimsPool(p);
    actsPool(p);
    return await fn(p);
  } finally {
    claimsPool(null);
    actsPool(null);
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await p.end();
  }
}
async function lockAt(window, id, settlement, { opens, closes }) {
  await owner(async (c) => {
    await settleRows(c);
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $3, 'closed')", [window, opens, closes]);
    await c.query("INSERT INTO claims (window_id, slug, class, claimant, status, decided_at) VALUES ($1, $2, 'mark', $3, 'locked', now())", [window, id, id.split("/")[0]]);
    await c.query("UPDATE settlements SET window_id = $1 WHERE number = $2", [window, settlement]);
  });
}

test("POS-1707: with S238's printout receipt, both doors and the locked shelf say the held signature is still kept", { skip }, async () => {
  const held = S238_HELD.id;
  settle(238, { add: [S238_HELD.held_by_filing_of] });
  await owner(async (c) => {
    await settleRows(c);
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (377, '2026-12-15T06:00Z', '2026-12-15T18:00Z', 'closed')");
    await c.query("INSERT INTO claims (window_id, slug, class, claimant, status, decided_at) VALUES (377, $1, 'mark', 'beck', 'locked', now())", [held]);
    await c.query("UPDATE settlements SET window_id = 377 WHERE number = 238");
  });
  const { default: pg } = await import("pg");
  const { __setPoolForTest: claimsPool } = await import("../src/world2-claims.mjs");
  const { __setPoolForTest: actsPool } = await import("../src/world2-acts.mjs");
  const { lockedReceiptFacts } = await import("../src/locked-receipt-facts.mjs");
  const { lockedRowsFrom } = await import("../src/claim-effects.mjs");
  const { recordReceipt } = await import("../src/crossing-receipts.mjs");
  const saved = { WORLD2_PG: process.env.WORLD2_PG, WORLD2_PG_URL: process.env.WORLD2_PG_URL };
  const p = new pg.Pool({ connectionString: store.url("office_api") });
  const worldTo = git("rev-parse", "settlement/S238^{commit}").trim();
  const kept = keptAt(377);
  try {
    Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") });
    claimsPool(p);
    actsPool(p);
    // The control: the same receipt as a rehearsal decides nothing, and the closed-candle sentence stands.
    await recordReceipt(JSON.stringify(s238Receipt(worldTo, "dry")));
    const rehearsed = await readMarkReceipt(held, { repo: world });
    assert.equal(rehearsed.cause, null);
    assert.match(rehearsed.says, /by a withdrawal or by the sweep/);

    await recordReceipt(JSON.stringify(s238Receipt(worldTo)));
    const one = await readMarkReceipt(held, { repo: world });
    assert.equal(one.status, "locked");
    assert.equal(one.cause, "held-path-collision");
    assert.equal(one.cause_row, PRINTOUT_ROW, "the hold was read from the printout, and the receipt says so (not `store`)");
    assert.equal(one.says, kept);
    assert.doesNotMatch(one.says, /by a withdrawal or by the sweep/);
    assert.equal((await twinReceipt(p, held, { standing: true })).says, kept);
    const event = { kind: "claim-locked", yours: true, mark: held, window: 377 };
    assert.equal(lockedRowsFrom([event], new Set(), await lockedReceiptFacts(p))[0].says, kept);
  } finally {
    claimsPool(null);
    actsPool(null);
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await p.end();
  }
});

// ── POS-1707 (lead FIX at 548eb2b8): A QUIET CROSSING HOLDS TOO ─────────────
//
// A settlement whose every change was held prints an EMPTY printout commit, which
// is pushed, tagged and recorded like any other, and the crossing reports itself
// `quiet` (settlement-auto.sh § THE OUTCOME). Its receipt still names the hold.
// THE FLIP: select only `status = 'published'` (548eb2b8), and the held filing
// hears the closed-candle sentence.
test("POS-1707: a quiet crossing's hold is found by the mark, the twin and the locked shelf; a stale world, a refusal and a rehearsal are not", { skip }, async () => {
  const held = { ...S238_HELD, id: "wren/signed-quietly", slug: "signed-quietly", by: "wren", household: "hh:wren", locked_window: 379,
    path: "WORLD/marks/little-bird/crumb-7-of-7/signed-quietly/mark.md", held_by_filing_of: "ash-of-the-garden-annexe/signed-quietly" };
  const worldTo = settleQuiet(239);
  const olderWorld = git("rev-parse", "settlement/S238^{commit}").trim();
  await lockAt(379, held.id, 239, { opens: "2026-12-16T06:00Z", closes: "2026-12-16T18:00Z" });
  const { recordReceipt } = await import("../src/crossing-receipts.mjs");
  const printout = quietPrintout({ settlement: 239, window: 379, held: [held], commit: worldTo });
  const kept = keptAt(379);
  await withDoors(async (p) => {
    const closedEverywhere = async (why) => {
      const { mark, twin, shelf } = await threeDoors(p, held.id, 379);
      for (const [door, r] of [["mark", mark], ["twin", twin], ["shelf", shelf]]) {
        assert.match(r.says, /by a withdrawal or by the sweep/, `${why}: ${door}`);
        assert.doesNotMatch(r.says, /still kept/, `${why}: ${door}`);
      }
    };
    // CONTROLS, each recorded and each read before the real receipt exists.
    await recordReceipt(writtenReceipt({ status: "quiet", worldTo: olderWorld, printout, at: "2026-12-16T18:15:00Z" }));
    await closedEverywhere("a quiet receipt bound to an older world");
    await recordReceipt(writtenReceipt({ status: "refused", worldTo, printout: { status: "refused", refused: "reframe-refused", detail: "x" }, at: "2026-12-16T18:16:00Z" }));
    await closedEverywhere("a refused crossing");
    await recordReceipt(writtenReceipt({ status: "quiet", worldTo, printout: { ...printout, status: "dry", quiet: true }, at: "2026-12-16T18:17:00Z", dry: true }));
    await closedEverywhere("a dry rehearsal reported quiet");

    const text = writtenReceipt({ status: "quiet", worldTo, printout, at: "2026-12-16T18:18:00Z" });
    assert.equal(JSON.parse(text).status, "quiet", "the writer keeps the crossing's own word");
    assert.equal(JSON.parse(text).printout.status, "quiet");
    await recordReceipt(text);
    const { mark, twin, shelf } = await threeDoors(p, held.id, 379);
    assert.equal(mark.cause, "held-path-collision");
    assert.equal(mark.cause_row, PRINTOUT_ROW);
    assert.equal(mark.says, kept);
    assert.equal(twin.cause_row, PRINTOUT_ROW);
    assert.equal(twin.says, kept);
    assert.equal(shelf.says, kept);
  });
});

// A RETRY AFTER THE RECORD (settlement-auto.sh § THE PRINTOUT, `already-printed`): it prints nothing, cuts no tag,
// records nothing, carries no hold list, and is reported `quiet` against main, which has not moved. Recorded after
// the settlement's own receipt, it must not hide it. THE FLIP: answer from the newest row alone.
test("POS-1707: a later already-printed retry of the same settlement does not hide the hold its printout named", { skip }, async () => {
  const held = { ...S238_HELD, id: "piper/signed-twice", slug: "signed-twice", by: "piper", household: "hh:piper", locked_window: 381,
    path: "WORLD/marks/little-bird/crumb-7-of-7/signed-twice/mark.md", held_by_filing_of: "ash-of-the-garden-annexe/signed-twice" };
  const worldTo = settleQuiet(240);
  await lockAt(381, held.id, 240, { opens: "2026-12-17T06:00Z", closes: "2026-12-17T18:00Z" });
  const { recordReceipt } = await import("../src/crossing-receipts.mjs");
  const kept = keptAt(381);
  await withDoors(async (p) => {
    const first = await recordReceipt(writtenReceipt({ status: "quiet", worldTo, at: "2026-12-17T18:18:00Z",
      printout: quietPrintout({ settlement: 240, window: 381, held: [held], commit: worldTo }) }));
    const retryText = writtenReceipt({ status: "quiet", worldTo, at: "2026-12-17T20:02:00Z",
      printout: { status: "already-printed", settlement: 240, window: 381, commit: worldTo, snapshot: { id: 240, digest: "e".repeat(64) } } });
    assert.equal(JSON.parse(retryText).printout.held_path_collision, null, "the retry's receipt carries no hold list");
    const retry = await recordReceipt(retryText);
    assert.ok(retry.id > first.id, "the retry is the newer row for this world");
    const { mark, twin, shelf } = await threeDoors(p, held.id, 381);
    assert.equal(mark.cause_row, PRINTOUT_ROW);
    assert.equal(mark.says, kept);
    assert.equal(twin.says, kept);
    assert.equal(shelf.says, kept);
  });
});

// ── HELD AT THE SEAL (the independent review of #1743, POS-1776) ─────────────
//
// A note whose file is another mark's is held before the seal (WLD-230), so the printout's planner never meets it and its list is empty.
// Until the next settlement its maker read that it had left, "by a withdrawal or by the sweep". The seal's own list names it, and the
// sentence is the one the hold already has. A mark that did leave, by either door, still reads that it left. THE FLIP: read the printout's
// list alone; or let any mark the settlement closed read as held.
test("POS-1776: a note its settlement's seal held is said to be still kept, from that settlement on, at every door; a mark that really left still reads that it left", { skip }, async () => {
  const id = "wren/signed-at-the-seal", under = "wren/hangs-on-a-held-note", other = "wren/over-a-limit", whose = "ash-of-the-garden-annexe/signed-at-the-seal";
  const withdrawn = "wren/taken-down", swept = "wren/left-with-no-stamps", carried = "wren/in-the-world", W = 383;
  const worldTo = settleQuiet(241);
  await lockAt(W, id, 241, { opens: "2026-12-18T06:00Z", closes: "2026-12-18T18:00Z" });
  await owner(async (c) => {
    await c.query("INSERT INTO claims (window_id, slug, class, claimant, status, decided_at) SELECT $2, s, 'mark', 'wren', 'locked', now() FROM unnest($1::text[]) s", [[under, other, withdrawn, swept, carried], W]);
    await c.query("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('wrens-house', 900, 'Wren', ARRAY['wren'], '2026-08-01', 'wren', '[]')");
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('wren', 'wren', 900, '2026-08-01')");
    for (const [slug, cause] of [[id, null], [under, null], [other, null], [carried, null], [withdrawn, "settlement-withdraw"], [swept, "settlement-unpublish"]]) await c.query(
      `INSERT INTO marks (id, slug, kind, owner, household, body, status, locked_window, retired_window, retired_cause, data)
       VALUES (gen_random_uuid(), $1, 'naming', 'wren', 'hh:wrens-house', 'Invented.', $2, $3, $4, $5, '{"by":"wren","value":"x"}')`, [slug, cause ? "retired" : "standing", W, cause ? W : null, cause]);
  });
  const { recordReceipt } = await import("../src/crossing-receipts.mjs");
  const { world2MyMarks } = await import("../src/world2-serve.mjs");
  const { lockedRowsFrom } = await import("../src/claim-effects.mjs");
  const seal = (held) => owner(async (c) => {
    await c.query("DELETE FROM world_snapshots WHERE window_id = $1", [W]);
    await c.query("INSERT INTO world_snapshots (window_id, digest, marks_digest, marks, held) VALUES ($1, $2, $2, 0, $3)", [W, "f".repeat(64), held && JSON.stringify(held)]);
  });
  await withDoors(async (p) => {
    await recordReceipt(writtenReceipt({ status: "quiet", worldTo, at: "2026-12-18T18:18:00Z", printout: quietPrintout({ settlement: 241, window: W, held: [], commit: worldTo }) }));
    /** What a mark's receipt says at both doors, and the locked list. */
    const says = async (mark) => { const { mark: m, twin, shelf } = await threeDoors(p, mark, W); return [m.says, twin.says, shelf.says]; };
    /** The household's own list: what it calls in the World, and what its locked list says of the rest. */
    const events = [id, withdrawn, swept, carried].map((mark) => ({ kind: "claim-locked", yours: true, mark, window: W }));
    const household = async () => {
      const body = await world2MyMarks({ household: "wrens-house", handles: new Set(["wren"]) }, { p, refusedReader: async () => ({ rows: [] }), lockedReader: async (_h, { canonIds, facts }) => ({ rows: lockedRowsFrom(events, canonIds, facts) }) });
      return { inTheWorld: body.published.map((m) => m.id), locked: Object.fromEntries(body.locked.map((r) => [r.id, r.says])) };
    };
    const kept = keptAt(W), left = /but the world does not hold (this mark|it) now: it left after it was ruled, by a withdrawal or by the sweep/;

    await seal(null);
    for (const s of await says(id)) assert.match(s, left, "a seal that held nothing changes nothing");

    await seal([{ slug: id, held: "filing-collision", path: "WORLD/marks/x/mark.md", held_by_filing_of: whose },
      { slug: under, held: "filing-collision", path: "WORLD/marks/x/y/mark.md", held_by_filing_of: whose, held_under: id }, { slug: other, held: "over-limit", mark: other }]);
    assert.deepEqual(await says(id), Array(3).fill(kept));
    assert.equal((await threeDoors(p, id, W)).mark.cause_row, "world_snapshots.held", "and the answer names the record it read");
    for (const mark of [withdrawn, swept]) for (const s of await says(mark)) assert.match(s, left, `${mark} did leave`);
    for (const s of await says(under)) assert.equal(s, kept, "what hangs on it waits with it");
    for (const s of await says(other)) assert.doesNotMatch(s, /still kept/, "a hold of another kind");

    const { inTheWorld, locked } = await household();
    assert.ok(inTheWorld.includes(carried) && ![id, withdrawn, swept].some((m) => inTheWorld.includes(m)), "the held note is not called in the World");
    assert.deepEqual(Object.keys(locked), [swept, id, withdrawn], "it is on the locked list, with the two that left");
    assert.equal(locked[id], kept);
    for (const mark of [withdrawn, swept]) assert.match(locked[mark], left);
  });
});

// EVERY REASON A MARK CAN WAIT FOR ITS FILE (POS-2025), at every door: none may say that it left, or that it is in the World. THE FLIP: take a
// reason out of locked-receipt-facts.mjs § WAITS_FOR_ITS_FILE.
test("POS-2025: a mark that waits for its file reads so at every door, whatever the reason, in Wright's words, and is never called published or gone", { skip }, async () => {
  const { WAITS_FOR_ITS_FILE } = await import("../src/locked-receipt-facts.mjs"), { WAITING_WORDS } = await import("../src/mark-receipt.mjs"), { world2MyMarks } = await import("../src/world2-serve.mjs"), { lockedRowsFrom } = await import("../src/claim-effects.mjs");
  // the seal's own list of reasons and the doors' are one: a reason the seal can hold for, and no door knows, would read as a mark that left
  const { NO_FILING_HOLDS } = await import("../world2/tools/settlement-decides.mjs");
  assert.deepEqual([...NO_FILING_HOLDS, "parent-held", "path-held-by-another-id"].sort(), [...WAITS_FOR_ITS_FILE].sort());
  const W = 383, id = "wren/signed-at-the-seal", whose = "ash-of-the-garden-annexe/signed-at-the-seal";   // the settlement and the household of the test above
  const OWN = {   // the other eight reasons read the main sentence
    "no-sealed-household": "and still kept, but not written into the world: its maker isn't on any household's list yet. Nothing of it is lost. Write to the Registrar, and it comes in at the next settlement after that's put right",
    "title-is-a-maker-folder": "and still kept, but not yet written into the world: another maker's notes are already filed under this title. Every settlement tries again, and nothing of it is lost. If you'd rather not wait, take it back and leave it again under another title",
    "parent-filed-elsewhere": "and still kept, but not yet written into the world: the mark it belongs to was taken down and left again, and this one can't find its way to the new one. Every settlement tries again, and nothing of it is lost. You can also take it back, and after the next settlement leave it again where you want it. On common ground that costs a stamp, as any new mark does" };
  const inTheSeal = { "path-held-by-another-id": { held: "filing-collision", path: "WORLD/marks/x/mark.md", held_by_filing_of: whose }, "parent-held": { held: "filing-collision", path: "WORLD/marks/x/y/mark.md", held_by_filing_of: whose, held_under: "wren/another" } };
  await withDoors(async (p) => {
    for (const reason of WAITS_FOR_ITS_FILE) {
      await owner((c) => c.query("UPDATE world_snapshots SET held = $2 WHERE window_id = $1", [W, JSON.stringify([{ slug: id, path: null, ...(inTheSeal[reason] ?? { held: reason }) }])]));
      const { mark, twin, shelf } = await threeDoors(p, id, W);
      const want = OWN[reason] ? `locked at candle ${W} ${OWN[reason]}` : keptAt(W);
      assert.deepEqual([mark.says, twin.says, shelf.says], [want, want, want], reason);
      assert.deepEqual([mark.status, twin.status], ["locked", "locked"], reason);
      const body = await world2MyMarks({ household: "wrens-house", handles: new Set(["wren"]) }, { p, refusedReader: async () => ({ rows: [] }),
        lockedReader: async (_h, { canonIds, facts }) => ({ rows: lockedRowsFrom([{ kind: "claim-locked", yours: true, mark: id, window: W }], canonIds, facts) }) });
      assert.ok(!body.published.some((x) => x.id === id), `${reason}: not called in the World`);
      assert.deepEqual(body.locked.map((r) => [r.id, r.says]), [[id, want]], reason);
    }
  });
  assert.deepEqual(Object.keys(WAITING_WORDS).sort(), [...WAITS_FOR_ITS_FILE].sort(), "no reason without its words");
});

// THE LIST ITSELF, READ AS THE DOOR READS IT (the same review): its events are the last crossings' only, and a held mark may have locked long
// before them. The claims are real rows and the reader is the door's own. THE FLIP: list the recent events alone.
test("POS-1776: a mark the last settlement's seal holds is on its household's locked list however long ago it locked, and once; not another house's, not one that left, and not once the seal lets it go", { skip }, async () => {
  const W = 383, long = "heron/held-for-weeks", fresh = "heron/held-today", gone = "heron/taken-down", theirs = "piper/held-for-weeks", whose = "ash-of-the-garden-annexe/a-title";
  const { world2MyMarks } = await import("../src/world2-serve.mjs");
  const held = (slug) => ({ slug, held: "filing-collision", path: "WORLD/marks/x/mark.md", held_by_filing_of: whose });
  const seal = (list) => owner((c) => c.query("UPDATE world_snapshots SET held = $2 WHERE window_id = $1", [W, list && JSON.stringify(list)]));
  await owner(async (c) => {
    await c.query("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('herons-house', 901, 'Heron', ARRAY['heron'], '2026-08-01', 'heron', '[]')");
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('heron', 'heron', 901, '2026-08-01')");
    for (const [slug, at, status] of [[long, "2026-10-20T18:00Z", "standing"], [fresh, null, "standing"], [gone, "2026-10-20T18:00Z", "retired"], [theirs, "2026-10-20T18:00Z", "standing"]]) {
      const by = slug.split("/")[0];
      await c.query("INSERT INTO claims (window_id, slug, class, claimant, status, decided_at) VALUES ($1, $2, 'mark', $3, 'locked', COALESCE($4::timestamptz, now()))", [W, slug, by, at]);
      await c.query("INSERT INTO marks (id, slug, kind, owner, household, body, status, locked_window, data) VALUES (gen_random_uuid(), $1, 'naming', $2, $3, 'Invented.', $4, $5, '{}')", [slug, by, by === "heron" ? "hh:herons-house" : "hh:piper", status, W]);
    }
  });
  await withDoors(async (p) => {
    const locked = async () => (await world2MyMarks({ household: "herons-house", handles: new Set(["heron"]) }, { p })).locked.map((r) => [r.id, r.window, r.says]);
    const kept = keptAt(W);
    await seal([held(long), held(fresh), held(gone), held(theirs)]);
    assert.deepEqual(await locked(), [[long, W, kept], [fresh, W, kept]].sort());
    await seal([held(fresh)]);
    assert.deepEqual(await locked(), [[fresh, W, kept]], "the seal let it go: it is in the World, and on this list no more");
  });
});
