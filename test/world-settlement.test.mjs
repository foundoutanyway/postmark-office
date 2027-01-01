// world-settlement.test.mjs — /world/state SERVES THE NEWEST SETTLEMENT, MINUS
// WHAT HAS BEEN OPPOSED (POS-359; rulings R2, R3, R5, R10, R16).
//
//   node --test test/world-settlement.test.mjs
//
// THE RIG. A real Postgres (test/helpers/embedded-store.mjs) holding two
// settlements, each naming a snapshot, and the office's own read of them as
// `office_api`. The engine is the world's own, materialised from the office's
// world clone at its HEAD (the snapshot's law_sha), so a return is the engine's
// return path, never a stand-in. One test hands a stand-in engine instead, to
// prove the town's words reach the engine as its own `townWords` argument,
// because the pinned world clone's engine predates world#146.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs"; // POS-1078: each stand-in World is one the office has pinned
import { join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { foldOfSnapshot, canonicalJson } from "../src/world-snapshot.mjs";
import { settlementRig, WORLD, LAW_SHA, TOWN_SHA, MARKS, git } from "./helpers/settlement-seed.mjs";
import {
  servedSettlement, settlementOrFile, settlementNumberOf, withHolderWords, vetoKey,
  resetSettlementCaches, foldText, settlementTakesAway, settlementFoldInputs, settlementHeader, REFRESH_MS,
} from "../src/world-settlement.mjs";

const store = await startStore({ db: "world_settlement_test" });
after(() => store.stop()); // a store never stopped left its server running on every run (POS-479)
const skip = store.skip ?? false;
const { owner, asOffice, seal, seed: seedRig, speak } = settlementRig(store);

// Stances count from the cutover on (Darko, 2026-10-09), as each seal recorded it (072):
// these tests seal S10 and S11 under a cutover at S10 unless a test names its own.
const seed = (o = {}) => seedRig({ cutover: "S10", ...o });
const serve = (opts = {}) => asOffice((p) => servedSettlement(p, { worldRepo: WORLD, ...opts }));
// The marks a resident placed (the class mark the law brings is the law's, and stands in every fold).
const ids = (state) => state.marks.map((m) => m.id).filter((id) => id !== "the-town/hall").sort();
// The fold as the snapshot holds it: the served marks less the two labels this read adds (R9, R14).
const unlabelled = (state) => ({ ...state, marks: state.marks.map(({ town_stance, awaiting, ...m }) => m) });
const markOf = (state, id) => state.marks.find((m) => m.id === id);

test("a settlement is named S<n>; anything else refuses, and absent means the newest", () => {
  assert.equal(settlementNumberOf("S95"), 95);
  assert.equal(settlementNumberOf("s7"), 7);
  assert.equal(settlementNumberOf("12"), 12);
  assert.equal(settlementNumberOf(""), null);
  assert.equal(settlementNumberOf(null), null);
  assert.throws(() => settlementNumberOf("newest"), (e) => e.code === 422);
  assert.throws(() => settlementNumberOf("S-1"), (e) => e.code === 422);
});

test("the newest settlement is served, as_of names it, and its World is the snapshot's fold, built once and kept", { skip }, async () => {
  const { s11 } = await seed();
  const first = await serve();
  assert.equal(first.meta.source, "settlement");
  assert.equal(first.meta.as_of.settlement, "S11");
  assert.equal(first.meta.as_of.digest, s11);
  assert.equal(first.meta.as_of.window, 501);
  assert.match(first.meta.built ?? "", /derived from the snapshot's sources/);
  assert.deepEqual(ids(first), ["ann/plot", "bo/shed", "bo/shed-name", "cy/bench", "cy/yard"]);

  // The served World IS the snapshot's: the one derivation --verify runs.
  const { materializeAtRef } = await import("../src/world-branches.mjs");
  const { filingAt } = await import("../src/world-filing-order.mjs");
  const { pathToFileURL } = await import("node:url");
  const tools = materializeAtRef(WORLD, LAW_SHA, "tools");
  const { fold } = await import(pathToFileURL(join(tools, "tools", "marks-fold.mjs")).href);
  const header = await asOffice(async (p) => (await p.query("SELECT * FROM world_snapshots WHERE id = 2")).rows[0]);
  const { state } = await asOffice((p) => foldOfSnapshot(p, header, { fold, filing: filingAt(WORLD, LAW_SHA) }));
  const { meta, ...served } = first;
  assert.equal(canonicalJson(unlabelled(served)), canonicalJson(state), "the served World equals the snapshot's fold, beside each mark's labels");

  // Kept under the snapshot's digest, as office_api, and read back from there.
  const [kept] = await owner(async (c) => (await c.query("SELECT state FROM world_snapshot_folds WHERE digest = $1", [s11])).rows);
  assert.ok(kept, "the World was kept in world_snapshot_folds");
  assert.equal(canonicalJson(JSON.parse(kept.state)), canonicalJson(state));
  resetSettlementCaches();
  const second = await serve();
  assert.equal(second.meta.built, undefined, "the second read comes from the cache");
  assert.equal(canonicalJson({ ...second, meta: null }), canonicalJson({ ...first, meta: null }));
});

test("?settlement=S<n> serves that settlement; one the store holds no snapshot for refuses by name", { skip }, async () => {
  const { s10 } = await seed();
  const older = await serve({ settlement: "S10" });
  assert.equal(older.meta.as_of.settlement, "S10");
  assert.equal(older.meta.as_of.digest, s10);
  assert.deepEqual(ids(older), ["ann/plot", "cy/bench"]);
  assert.equal(await serve({ settlement: "S12" }), null);
  await assert.rejects(
    settlementOrFile({ asked: "S12", engaged: true, pool: async () => ({ query: (...a) => asOffice((p) => p.query(...a)) }), worldRepo: WORLD, fileAnswer: async () => ({ marks: [] }) }),
    (e) => e.code === 404 && /S12/.test(e.defect));
});

test("a newer settlement with no snapshot yet is said, not skipped silently", { skip }, async () => {
  await seed();
  await owner((c) => c.query("INSERT INTO settlements (number, tag_sha, published_at, window_id) VALUES (12, $1, now(), NULL)", [LAW_SHA]));
  const r = await serve();
  assert.equal(r.meta.as_of.settlement, "S11");
  assert.equal(r.meta.newer_unsealed, "S12");
});

test("a parcel holder's opposed word takes the mark and its subtree away AT ONCE, through the engine's own return path (R10, R16)", { skip }, async () => {
  await seed();
  const before = await serve();
  assert.ok(ids(before).includes("bo/shed"));
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed" });
  resetSettlementCaches();                                   // the refresh, without waiting for it
  const after = await serve();
  assert.equal(after.meta.as_of.settlement, "S11", "still the same settlement: nothing waited for a clearing");
  assert.deepEqual(ids(after), ["ann/plot", "cy/bench", "cy/yard"], "the shed and the name that continues it are gone");
  const ret = after.returned.find((r) => r.mark === "bo/shed");
  assert.ok(ret, "returned, not dropped: the engine names it");
  assert.equal(ret.returned_from, "ann/plot");
  assert.deepEqual(ret.subtree, ["bo/shed-name"]);
  assert.deepEqual(after.meta.opposed.holders, [{ by: "ann", on: "bo/shed" }]);
  // The cache is the settlement's, untouched by the word.
  const [kept] = await owner(async (c) => (await c.query("SELECT state FROM world_snapshot_folds")).rows);
  assert.ok(JSON.parse(kept.state).marks.some((m) => m.id === "bo/shed"), "the kept World is the snapshot's, never the opposed view");
});

// THE PLAIN WORLD IS KEPT (POS-2196). The read counts its folds here: the inputs a worker keeps for the newest settlement carry the engine's
// `fold`, and the count wraps it. `later()` is the refresh, without forgetting what the worker keeps.
const countFolds = async () => {
  const inputs = await asOffice(async (p) => settlementFoldInputs(p, (await settlementHeader(p, {})).header, { worldRepo: WORLD, townRepo: null }));
  const fold = inputs.fold;
  let n = 0;
  inputs.fold = (a) => { n += 1; return fold(a); };
  return () => { const had = n; n = 0; return had; };
};
let clock = Date.now();
const later = () => ({ now: (clock += REFRESH_MS + 1) });
const fresh = async () => { resetSettlementCaches(); return serve(); };
const decided = (n) => ({ counted: true, cutover: "S10", settlement_inferred: n, how: "row" });
const window = (c, id, opens) => c.query("INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $2::timestamptz + interval '12 hours', 'closed', $2)", [id, opens]);
const plainly = (state) => canonicalJson({ ...state, meta: { ...state.meta, built: null } });

test("a stance folds the World once, not twice, and the answer is the one a worker that kept nothing gives (POS-2196)", { skip }, async () => {
  await seed();
  const folds = await countFolds();
  assert.ok(ids(await serve(later())).includes("bo/shed"));
  assert.equal(folds(), 1, "the first look makes the plain World");
  const said = [];
  for (const w of [
    { actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-04T00:00:00Z" },
    { actor: "cy", on: "cy/bench", stance: "opposed", at: "2026-10-04T00:00:01Z" },
    { actor: "ann", on: "bo/shed", stance: "welcomed", at: "2026-10-04T00:00:02Z" },
  ]) {
    await speak(w);
    const got = await serve(later());
    assert.equal(folds(), 1, `${w.actor}'s ${w.stance} on ${w.on}: one fold, with the words; the plain World is the kept one`);
    said.push(plainly(got));
  }
  assert.equal(new Set(said).size, 3, "each word moved the World");
  assert.equal(said[2], plainly(await fresh()), "after three words, still what a worker that kept nothing serves");
});

test("the plain World is never written on: what was taken away comes back whole when the word is taken back (POS-2196)", { skip }, async () => {
  await seed();
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-04T00:00:00Z" });
  const away = await serve(later());
  assert.ok(!ids(away).includes("bo/shed"));
  await speak({ actor: "ann", on: "bo/shed", stance: "neutral", at: "2026-10-04T00:00:01Z" });
  const back = await serve(later());
  assert.ok(ids(back).includes("bo/shed"));
  assert.deepEqual(back.meta.opposed, { town: [], holders: [], limits: [] }, "no veto of the earlier view stayed on it");
  assert.equal(plainly(back), plainly(await fresh()));
});

test("the plain World itself, when it is what is served, is handed out as a copy: it is frozen here, and a write would throw (POS-2196)", { skip }, async () => {
  // S12 is sealed with ann's opposition, and she takes it back: what is served is then the plain World, not the store's kept one
  await seed();
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-02T01:00:00Z" });
  await owner(async (c) => {
    await window(c, 502, "2026-10-02T06:00:00Z");
    const through = (await c.query("SELECT max(id)::text AS t FROM acts WHERE class = 'stance'")).rows[0].t;
    await seal(c, { id: 3, window: 502, number: 12, marks: [MARKS.plot, MARKS.bench, MARKS.shed, MARKS.name], stanceThrough: through, stances: decided(12) });
  });
  const inputs = await asOffice(async (p) => settlementFoldInputs(p, (await settlementHeader(p, {})).header, { worldRepo: WORLD, townRepo: null }));
  const fold = inputs.fold;
  const freeze = (x) => { if (x && typeof x === "object" && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) freeze(v); } return x; };
  let plain = null;
  // the first fold is the plain one; a limit's return stands in it, so the read has vetoes to note beside it
  inputs.fold = (a) => { const made = fold(a); if (plain) return made; return (plain = freeze({ ...made, returned: [...(made.returned ?? []), { mark: "cy/second", state: "returned", law: "the-town/claim-cap" }] })); };
  assert.ok(!ids(await serve(later())).includes("bo/shed"), "S12 as sealed");
  await speak({ actor: "ann", on: "bo/shed", stance: "neutral", at: "2026-10-05T00:00:00Z" });
  const back = await serve(later());
  assert.ok(ids(back).includes("bo/shed"), "the word is taken back");
  assert.deepEqual(back.meta.opposed.limits, [{ mark: "cy/second", law: "the-town/claim-cap" }], "noted on the copy");
  assert.equal(plain.__vetoes, undefined);
});

test("a new settlement with nobody's word standing is served as itself, and kept in the store as itself (POS-2196)", { skip }, async () => {
  await seed();
  assert.equal((await serve(later())).meta.as_of.settlement, "S11");
  const bench = { ...MARKS.bench, body: "A bench, painted." };
  await owner(async (c) => { await window(c, 502, "2026-10-02T06:00:00Z"); await seal(c, { id: 3, window: 502, number: 12, marks: [MARKS.plot, bench, MARKS.shed, MARKS.name], stances: decided(12) }); });
  const s12 = await serve(later());
  assert.equal(s12.meta.as_of.settlement, "S12");
  assert.ok(!ids(s12).includes("cy/yard"), "S11's yard is not in S12");
  assert.equal(markOf(s12, "cy/bench").body, "A bench, painted.");
  const { rows } = await owner((c) => c.query("SELECT state FROM world_snapshot_folds WHERE digest = $1", [s12.meta.as_of.digest]));
  assert.ok(!JSON.parse(rows[0].state).marks.some((m) => m.id === "cy/yard"), "nor in what the store keeps for it");
});

test("two visitors at once in one worker make the World once, and its labels once; a making that failed is tried again (POS-2196)", { skip }, async () => {
  await seed();
  const folds = await countFolds();
  await serve(later());
  folds();
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-04T00:00:00Z" });
  const at = later();
  const [a, b, c] = await Promise.all([serve(at), serve(at), serve(at)]);
  assert.equal(folds(), 1, "three looks, one fold");
  assert.equal(plainly(a), plainly(b));
  assert.equal(plainly(a), plainly(c));
  assert.equal(a.marks.find((m) => m.id === "cy/bench"), b.marks.find((m) => m.id === "cy/bench"), "the same marks, labelled once");

  // and right after a start, when a worker holds nothing at all
  resetSettlementCaches();
  const again = await countFolds();
  await Promise.all([serve(), serve()]);
  assert.equal(again(), 2, "the plain World and the one with ann's word, each once for both");
  await serve();
  assert.equal(again(), 0, "and the third look finds it under the name the first two kept it under");

  // a fold that throws fails those who waited for it, and is kept by nobody
  await speak({ actor: "cy", on: "cy/bench", stance: "opposed", at: "2026-10-04T00:00:01Z" });
  const inputs = await asOffice(async (p) => settlementFoldInputs(p, (await settlementHeader(p, {})).header, { worldRepo: WORLD, townRepo: null }));
  const sound = inputs.fold;
  inputs.fold = () => { throw new Error("the fold broke"); };
  const broken = later();
  const both = await Promise.allSettled([serve(broken), serve(broken)]);
  assert.deepEqual(both.map((r) => r.status), ["rejected", "rejected"]);
  inputs.fold = sound;
  assert.deepEqual((await serve(broken)).meta.opposed.holders.map((h) => h.on).sort(), ["bo/shed", "cy/bench"], "the next look makes it");
});

test("a World kept in the store is still served when its sources can't be read: naming it asks for them, and lives without (POS-2196)", { skip }, async () => {
  const { s11 } = await seed();
  const whole = await serve();
  resetSettlementCaches();                                   // a start: this worker holds nothing, the store holds the World
  // its law names a commit this World's clone doesn't hold, so there is no engine: no fold could be made now
  await owner((c) => c.query("UPDATE world_snapshots SET law_sha = repeat('f', 40) WHERE digest = $1", [s11]));
  await assert.rejects(asOffice(async (p) => settlementFoldInputs(p, (await settlementHeader(p, {})).header, { worldRepo: WORLD, townRepo: null })), "the sources really can't be read");
  const got = await serve();
  assert.equal(got.meta.built, undefined, "read from the store, not made");
  assert.deepEqual(ids(got), ids(whole));
  // a word that needs a fold says so, and nothing half made is served
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-04T00:00:00Z" });
  await assert.rejects(serve(later()));
});

test("between two folds the thread lets go: what waited through the first is done before the second (POS-2196)", { skip }, async () => {
  await seed();
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-04T00:00:00Z" });
  const inputs = await asOffice(async (p) => settlementFoldInputs(p, (await settlementHeader(p, {})).header, { worldRepo: WORLD, townRepo: null }));
  const fold = inputs.fold;
  const at = [];
  let waited = 0;
  inputs.fold = (a) => { at.push(waited); setTimeout(() => { waited += 1; }, 1); return fold(a); };
  await serve();
  assert.deepEqual(at, [0, 1], "two folds, and the first one's neighbour went between them");
});

test("what makes the plain World anew: a new settlement, and the same marks under a new law; never an older one's (POS-2196)", { skip }, async () => {
  await seed();
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-04T00:00:00Z" });
  assert.equal((await serve(later())).meta.as_of.settlement, "S11");

  // S12: cy's yard is gone and the bench has other words
  const bench = { ...MARKS.bench, body: "A bench, painted." };
  await owner(async (c) => { await window(c, 502, "2026-10-02T06:00:00Z"); await seal(c, { id: 3, window: 502, number: 12, marks: [MARKS.plot, bench, MARKS.shed, MARKS.name], stances: decided(12) }); });
  const s12 = await serve(later());
  assert.equal(s12.meta.as_of.settlement, "S12");
  assert.deepEqual(ids(s12), ["ann/plot", "cy/bench"], "S12's marks, less ann's opposed shed; the yard S11 had is not served");
  assert.equal(markOf(s12, "cy/bench").body, "A bench, painted.");
  assert.equal(plainly(s12), plainly(await fresh()));

  // S13: S12's own marks, folded under another law
  const law = git(WORLD, "rev-parse", `${LAW_SHA}^`);
  await owner(async (c) => {
    await window(c, 503, "2026-10-02T18:00:00Z");
    await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) SELECT $1, kind, path, key, data FROM law_projection WHERE law_sha = $2", [law, LAW_SHA]);
    await c.query("UPDATE law_projection SET data = '{\"id\":\"the-town/hall\",\"kind\":\"class\",\"class\":\"hall\",\"body\":\"The hall, by the new law.\"}' WHERE law_sha = $1 AND kind = 'class'", [law]);
    await seal(c, { id: 4, window: 503, number: 13, marks: [MARKS.plot, bench, MARKS.shed, MARKS.name], lawSha: law, stances: decided(13) });
  });
  const s13 = await serve(later());
  assert.equal(s13.meta.as_of.settlement, "S13");
  assert.equal(s13.meta.as_of.law_sha, law);
  assert.equal(markOf(s13, "the-town/hall").body, "The hall, by the new law.", "the class mark is the new law's");
  assert.equal(plainly(s13), plainly(await fresh()));

  // and an older settlement asked for by name neither reads the newest one's plain World nor takes its place
  const folds = await countFolds();
  const s11 = await serve({ settlement: "S11", ...later() });
  assert.ok(ids(s11).includes("cy/yard"), "S11 by name is S11");
  folds();
  await speak({ actor: "ann", on: "bo/shed-name", stance: "opposed", at: "2026-10-04T00:00:01Z" });
  await serve(later());
  assert.equal(folds(), 1, "the newest one's plain World was still there");
});

test("a word on ground the speaker does not hold takes nothing away: the engine asks, not this office", { skip }, async () => {
  await seed();
  await speak({ actor: "cy", on: "bo/shed", stance: "opposed" });    // cy holds a parcel, but not under the shed
  const { withHolderWords: w } = await import("../src/world-settlement.mjs");
  assert.ok(w([{ id: "cy/yard" }], [{ by: "cy", on: "bo/shed" }], { parcels: [{ id: "cy/yard", household: "cy" }] })[0].consent, "the word is written on cy's parcel; the engine is the one that weighs the ground");
  resetSettlementCaches();
  const r = await serve();
  assert.ok(ids(r).includes("bo/shed"));
  assert.deepEqual(r.returned, []);
});

test("an opposed mark with open stakes stands until they unwind (the escrow guard)", { skip }, async () => {
  await seed();
  await owner((c) => c.query(
    `INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, 'bo/shed', 'bo', 'bo', 'bo', 2, 1)`, [TOWN_SHA]));
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed" });
  resetSettlementCaches();
  const r = await serve();
  assert.ok(ids(r).includes("bo/shed"), "it stands");
  assert.equal(r.returned.find((x) => x.mark === "bo/shed")?.state, "pending-escrow");
});

test("a later word revises an earlier one: latest wins, and a welcomed takes nothing away", { skip }, async () => {
  await seed();
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-03T00:00:00Z" });
  await speak({ actor: "ann", on: "bo/shed", stance: "welcomed", at: "2026-10-04T00:00:00Z" });
  resetSettlementCaches();
  const r = await serve();
  assert.ok(ids(r).includes("bo/shed"));
  assert.deepEqual(r.meta.opposed.holders, []);
});

test("the town's opposed word reaches the engine as its own `townWords`; an engine older than world#146 is disclosed, never pretended", { skip }, async () => {
  // A stand-in engine at a law sha of its own: it returns whatever the town opposes.
  const repo = tempDir("settlement-engine-");
  const pinsBefore = process.env.WORLD_PINS_DIR;   // POS-1078: the stand-in engine is pinned for this test only
  try {
    mkdirSync(join(repo, "tools"));
    writeFileSync(join(repo, "tools", "consent.mjs"), 'export const TOWN_WORDS = new Set(["neutral", "opposed"]);\n');
    writeFileSync(join(repo, "tools", "marks-fold.mjs"), [
      "export function fold({ marks, townWords = null }) {",
      "  const opposed = new Set([...(townWords ?? new Map())].filter(([, w]) => w === 'opposed').map(([id]) => id));",
      "  return { marks: marks.filter((m) => !opposed.has(m.id)).map((m) => ({ id: m.id })), parcels: [], returned: [...opposed].map((mark) => ({ mark, returned_from: 'the-town' })) };",
      "}", ""].join("\n"));
    git(repo, "init", "-q");
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "add", ".");
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "stand-in engine");
    const stand = git(repo, "rev-parse", "HEAD");
    pinFixtureWorld(repo);
    await seed({ lawSha: stand });
    const { TOWN_SPEAKER } = await import("../src/town-stance.mjs");
    await speak({ actor: TOWN_SPEAKER, on: "cy/bench", stance: "opposed", as: "town" });
    resetSettlementCaches();
    const r = await serve({ worldRepo: repo });
    assert.ok(!ids(r).includes("cy/bench"), "the town's opposition took the bench away");
    assert.deepEqual(r.meta.opposed.town, ["cy/bench"]);
    assert.equal(r.meta.opposed_unread, undefined);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    if (pinsBefore === undefined) delete process.env.WORLD_PINS_DIR; else process.env.WORLD_PINS_DIR = pinsBefore;
  }

  // The pinned clone's engine has no TOWN_WORDS: the word is named as not carried.
  await seed();
  const { TOWN_SPEAKER } = await import("../src/town-stance.mjs");
  await speak({ actor: TOWN_SPEAKER, on: "cy/bench", stance: "opposed", as: "town" });
  resetSettlementCaches();
  const old = await serve();
  const { TOWN_WORDS } = await import(`${(await import("node:url")).pathToFileURL(join((await import("../src/world-branches.mjs")).materializeAtRef(WORLD, LAW_SHA, "tools"), "tools", "consent.mjs")).href}`);
  if (TOWN_WORDS instanceof Set) assert.ok(!ids(old).includes("cy/bench"));
  else assert.match(old.meta.opposed_unread ?? "", /predates the town's word/);
});

test("withHolderWords writes a household's word on every parcel it holds, copying, never editing", () => {
  const marks = [{ id: "ann/plot", kind: "parcel" }, { id: "ann/other", kind: "parcel", consent: { "x/y": "welcomed" } }, { id: "bo/shed" }];
  const parcels = [{ id: "ann/plot", household: "ann" }, { id: "ann/other", household: "ann2" }];
  const householdOf = (h) => (h === "ann2" ? "hh:ann" : h === "ann" ? "hh:ann" : h);
  const out = withHolderWords(marks, [{ by: "ann", on: "bo/shed" }], { parcels, householdOf });
  assert.deepEqual(out[0].consent, { "bo/shed": "opposed" });
  assert.deepEqual(out[1].consent, { "x/y": "welcomed", "bo/shed": "opposed" });
  assert.equal(out[2], marks[2]);
  assert.equal(marks[0].consent, undefined, "the input is not edited");
  assert.equal(withHolderWords(marks, [], { parcels }), marks);
});

test("the served view's key moves with the opposed words and nothing else", () => {
  const a = vetoKey(new Map([["x", "opposed"], ["y", "neutral"]]), []);
  assert.equal(a, vetoKey(new Map([["x", "opposed"]]), []), "a neutral word moves nothing here");
  assert.notEqual(a, vetoKey(new Map(), []));
  assert.notEqual(a, vetoKey(new Map([["x", "opposed"]]), [{ by: "ann", on: "z" }]));
});

test("a store with no settlement falls to the file and says why; an office with no store serves the file as before", { skip }, async () => {
  await owner((c) => c.query("TRUNCATE world_snapshot_folds, settlements, world_snapshots CASCADE"));
  resetSettlementCaches();
  const pool = async () => ({ query: (...a) => asOffice((p) => p.query(...a)) });
  const r = await settlementOrFile({ asked: null, engaged: true, pool, worldRepo: WORLD, fileAnswer: async () => ({ marks: [{ id: "f" }] }) });
  assert.equal(r.meta.source, "file");
  assert.match(r.meta.not_settlement, /no settlement that names a snapshot/);
  const bare = await settlementOrFile({ asked: null, engaged: false, pool, worldRepo: WORLD, fileAnswer: async () => ({ marks: [{ id: "f" }] }) });
  assert.deepEqual(bare, { marks: [{ id: "f" }] }, "no store: the file's bytes, untouched");
  await assert.rejects(settlementOrFile({ asked: "S3", engaged: false, pool, worldRepo: WORLD, fileAnswer: async () => ({}) }), (e) => e.code === 404);
});

test("foldText is the fold's own file form", () => {
  assert.equal(foldText({ a: 1 }), '{\n  "a": 1\n}\n');
});

test("with no cutover at the seal, no mark is labelled: the old blessing carries over (R14), and meta says why", { skip }, async () => {
  for (const [how, opts] of [
    ["no decision recorded (sealed before 072)", { cutover: null }],
    ["the cutover unset at the seal", { s11Stances: { counted: false, cutover: null, settlement_inferred: 11, how: "inferred" } }],
  ]) {
    await seed(opts);
    resetSettlementCaches();
    const r = await serve();
    for (const m of r.marks) {
      assert.equal(m.town_stance, undefined, `${how}: ${m.id} carries no stance label`);
      assert.equal(m.awaiting, undefined, `${how}: ${m.id} awaits no one on this answer`);
    }
    assert.match(r.meta.labels_omitted, opts.cutover === null ? /recorded no stance decision at its seal/ : /TOWN_STANCE_CUTOVER was not set when S11 was sealed/, how);
  }
});

test("with the cutover set: a mark from before it carries nothing, a town-neutral one says so, and `awaiting` names who has not spoken (R9, R14; one taxonomy)", { skip }, async () => {
  await seed();
  const before = process.env.TOWN_STANCE_CUTOVER;
  process.env.TOWN_STANCE_CUTOVER = "S10";              // window 500
  try {
    // The bench's and the shed's current versions locked in window 501, after the cutover.
    for (const [slug, by] of [["cy/bench", "cy"], ["bo/shed", "bo"]])
      await owner((c) => c.query(
        `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug, decided_at)
         VALUES (501, 'sited', $2, $2, 'locked', 'x', '{}'::jsonb, 0, '{}'::jsonb, $1, '2026-10-02T06:00:00Z')`, [slug, by]));
    resetSettlementCaches();
    let r = await serve();
    assert.equal(r.meta.labels_omitted, undefined);
    assert.ok(r.marks.every((m) => !("ratification" in m)), "no ratification field anywhere (R7/R15 superseded)");
    assert.deepEqual(markOf(r, "the-town/hall"), unlabelled(r).marks.find((m) => m.id === "the-town/hall"), "the law is not a cleared mark");
    const plot = markOf(r, "ann/plot");
    assert.equal(plot.town_stance, undefined, "it stood at the cutover: the old blessing carries over");
    assert.equal(plot.awaiting, undefined);
    assert.equal(markOf(r, "cy/bench").town_stance, undefined, "the town has not spoken");
    assert.deepEqual(markOf(r, "cy/bench").awaiting, ["the-town"]);
    assert.deepEqual(markOf(r, "bo/shed").awaiting, ["the-town", "ann"], "the shed stands on ann's earlier ground");

    // The town declares neutral on the bench; ann welcomes the shed.
    const { TOWN_SPEAKER } = await import("../src/town-stance.mjs");
    await speak({ actor: TOWN_SPEAKER, on: "cy/bench", stance: "neutral", as: "town" });
    await speak({ actor: "ann", on: "bo/shed", stance: "welcomed" });
    resetSettlementCaches();
    r = await serve();
    assert.equal(markOf(r, "cy/bench").town_stance, "neutral");
    assert.equal(markOf(r, "cy/bench").awaiting, undefined, "the field appears only when it is not empty");
    assert.deepEqual(markOf(r, "bo/shed").awaiting, ["the-town"], "ann's word clears her household's seat");
    assert.equal(markOf(r, "bo/shed").town_stance, undefined);

    // The labels read the cutover the SEAL recorded (072), never the variable now.
    process.env.TOWN_STANCE_CUTOVER = "S77";
    resetSettlementCaches();
    r = await serve();
    assert.deepEqual(markOf(r, "bo/shed").awaiting, ["the-town"], "a different variable today changes nothing about S11");
    // Sealed under a cutover AFTER it: the old blessing, no label.
    await seed({ cutover: "S77" });
    resetSettlementCaches();
    r = await serve();
    assert.equal(markOf(r, "bo/shed").awaiting, undefined);
    assert.match(r.meta.labels_omitted ?? "", /S11 was below the cutover S77 when it was sealed/);
    // Sealed under a cutover at or before it that the store holds no row for: said, never labelled.
    await seed({ cutover: "S5" });
    resetSettlementCaches();
    r = await serve();
    assert.equal(markOf(r, "bo/shed").awaiting, undefined);
    assert.match(r.meta.labels_unread ?? "", /S5/);
  } finally {
    if (before === undefined) delete process.env.TOWN_STANCE_CUTOVER; else process.env.TOWN_STANCE_CUTOVER = before;
  }
});

test("labelMarks: before the cutover nothing, even on another's ground; after it, only the town's neutral and who awaits", async () => {
  const { labelMarks } = await import("../src/world-settlement.mjs");
  const { TOWN_SPEAKER } = await import("../src/town-stance.mjs");
  const ground = { id: "g/plot", kind: "parcel", by: "g", date: "2026-09-01", at: { x: 0, y: 0 }, extent: { w: 9, h: 9 } };
  const mark = { id: "x/a", kind: "sited", by: "x", date: "2026-10-02", at: { x: 0, y: 0 }, extent: { w: 1, h: 1 } };
  const cutover = { number: 10, window_id: 500 };
  const overlaps = (a, b) => a.id !== b.id;
  const at = (w) => new Map([["x/a", { current: { id: "9", status: "locked", window_id: w } }], ["g/plot", { current: { id: "1", status: "locked", window_id: 400 } }]]);
  const [, old] = await labelMarks([ground, mark], { townWords: new Map(), cutover, versions: at(499), overlaps });
  assert.deepEqual(old, mark, "a mark that stood at the cutover carries no label at all");
  const [, after] = await labelMarks([ground, mark], { townWords: new Map(), cutover, versions: at(501), overlaps });
  assert.deepEqual(after.awaiting, ["the-town", "g"]);
  assert.equal(after.town_stance, undefined);
  const spoken = [{ on: "x/a", by: TOWN_SPEAKER, as: "town", stance: "neutral" }, { on: "x/a", by: "g", stance: "welcomed" }];
  const [, cleared] = await labelMarks([ground, mark], { townWords: new Map([["x/a", "neutral"]]), cutover, versions: at(501), words: spoken, overlaps });
  assert.equal(cleared.town_stance, "neutral");
  assert.equal(cleared.awaiting, undefined, "everyone with standing has spoken");
});

test("the graph's mark nodes are the served settlement's: an opposed mark and its edges leave, other kinds stay, counts follow (Wright's option A)", async () => {
  const { filterPayload } = await import("../src/world-graph.mjs");
  const { graphOnSettlement } = await import("../src/world-settlement.mjs");
  const node = (id, kind) => ({ data: { id, kind } });
  const payload = {
    as_of: { world: "w", as_of_settlement: "S98" }, counts: {},
    elements: {
      nodes: [node("ann/plot", "mark"), node("bo/shed", "mark"), node("the-town/hall", "class"), node("tools/x.mjs", "code")],
      edges: [{ data: { source: "bo/shed", target: "ann/plot", type: "contains" } }, { data: { source: "the-town/hall", target: "tools/x.mjs", type: "implements" } }],
    },
  };
  const settled = { ids: new Set(["ann/plot", "the-town/hall"]), settlement: "S11", digest: "d".repeat(64) };
  const view = graphOnSettlement(filterPayload(payload, { keepMarks: settled.ids }), settled);
  assert.deepEqual(view.elements.nodes.map((n) => n.data.id), ["ann/plot", "the-town/hall", "tools/x.mjs"]);
  assert.deepEqual(view.elements.edges.map((e) => e.data.type), ["implements"], "the opposed mark's edge left with it");
  assert.equal(view.counts.nodes, 3);
  assert.equal(view.as_of.settlement, "S11");
  assert.equal(view.as_of.digest, "d".repeat(64));
  assert.equal(filterPayload(payload, {}), payload, "no settlement, no narrowing: the payload as hydrated");
  assert.match(graphOnSettlement(payload, { unread: "boom" }).as_of.settlement_unread, /not narrowed to a settlement: boom/);
  assert.equal(graphOnSettlement(payload, null), payload);
});

// ── POS-362 (Darko 2026-10-08, option A): THE SETTLEMENT FOLDS ITS SEAL'S WORDS ──
//
// The seal records the newest stance act (069 stance_through). The settlement's
// World is its sources folded with the words standing at the seal; an asked
// ?settlement=S<n> serves exactly that, and the newest World (nothing asked)
// takes the words standing now. A holder's word is the engine's parcel veto at
// the pinned world clone; the town's needs world#146, so it is carried by a
// stand-in engine here, as above.

const keptOf = async (digest) => {
  const [r] = await owner(async (c) => (await c.query("SELECT state FROM world_snapshot_folds WHERE digest = $1", [digest])).rows);
  return r ? JSON.parse(r.state) : null;
};

test("an opposition spoken before the seal is in the settlement itself: the asked S<n>, the kept World, and the derivation --verify runs", { skip }, async () => {
  const { s11 } = await seed({ sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
  const asked = await serve({ settlement: "S11" });
  assert.deepEqual(ids(asked), ["ann/plot", "cy/bench", "cy/yard"], "the shed and the name that continues it left the settlement");
  assert.equal(asked.meta.words.as_of, "the seal");
  assert.ok(asked.meta.words.stance_through, "it names how far the words reached");
  assert.deepEqual(asked.meta.opposed.holders, [{ by: "ann", on: "bo/shed" }]);
  assert.equal(asked.returned.find((r) => r.mark === "bo/shed")?.returned_from, "ann/plot", "through the engine's own return path");

  const kept = await keptOf(s11);
  assert.ok(kept && !kept.marks.some((m) => m.id === "bo/shed"), "the World kept under the digest is the settlement, words and all");

  // --verify's road: the sources and the seal's words, folded again, are the kept World.
  const { settlementFoldInputs, wordsAtSeal, foldWithWords } = await import("../src/world-settlement.mjs");
  const header = await asOffice(async (p) => (await p.query("SELECT * FROM world_snapshots WHERE id = 2")).rows[0]);
  const derived = await asOffice(async (p) => foldWithWords(
    await settlementFoldInputs(p, header, { worldRepo: WORLD, townRepo: null }), await wordsAtSeal(p, header, { worldRepo: WORLD })));
  assert.equal(canonicalJson(derived.state), canonicalJson(kept));

  const newest = await serve();
  assert.deepEqual(ids(newest), ids(asked), "the same words stand now: the newest World is the kept one");
  assert.equal(newest.meta.words.as_of, "now");
});

test("an opposition placed AFTER S11's seal is absent from S11-as-asked and present in what is served now (R16)", { skip }, async () => {
  await seed({ sealWords: [{ actor: "cy", on: "bo/shed", stance: "welcomed" }] });
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-04T00:00:00Z" });
  resetSettlementCaches();
  const asked = await serve({ settlement: "S11" });
  assert.ok(ids(asked).includes("bo/shed"), "S11 is what it was sealed with: ann had not spoken");
  assert.deepEqual(asked.meta.opposed.holders, []);
  const newest = await serve();
  assert.ok(!ids(newest).includes("bo/shed"), "the newest World takes ann's word at once");
  assert.deepEqual(newest.meta.opposed.holders, [{ by: "ann", on: "bo/shed" }]);
  assert.equal(newest.meta.as_of.settlement, "S11", "nothing waited for a clearing");
});

test("a word taken back after the seal: the newest World gives the mark back, the asked settlement keeps its seal's word", { skip }, async () => {
  await seed({ sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
  await speak({ actor: "ann", on: "bo/shed", stance: "welcomed", at: "2026-10-04T00:00:00Z" });
  resetSettlementCaches();
  assert.ok(ids(await serve()).includes("bo/shed"), "today ann welcomes it");
  assert.ok(!ids(await serve({ settlement: "S11" })).includes("bo/shed"), "at S11's seal she had opposed it");
});

test("a word counts on the version that stood at the seal: an amendment cleared after it reopens the word now, never in the settlement (R15)", { skip }, async () => {
  const V1 = "51000000-0000-4000-8000-000000000501", V2 = "52000000-0000-4000-8000-000000000502";
  await seed({
    // The shed's version at the seal locked in window 501. Its amendment was submitted BEFORE the seal
    // (pending then) and DECIDED after it: only the decision's instant says it was not yet current.
    before: async (c) => {
      await c.query("INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES (502, '2026-10-02T06:00Z', '2026-10-02T18:00Z', 'closed', '2026-10-04T18:00Z')");
      await c.query(
        `INSERT INTO claims (id, window_id, class, claimant, household, status, body, geometry, stake, data, slug, submitted_at, decided_at) VALUES
           ($1, 501, 'sited', 'bo', 'bo', 'locked', 'x', '{}'::jsonb, 0, '{}'::jsonb, 'bo/shed', '2026-10-02T00:00:00Z', '2026-10-02T06:00:00Z'),
           ($2, 502, 'sited', 'bo', 'bo', 'locked', 'y', '{}'::jsonb, 0, '{}'::jsonb, 'bo/shed', '2026-10-02T20:00:00Z', '2026-10-04T18:00:00Z')`, [V1, V2]);
    },
    // ann's word was spoken on the version that stood (V1).
    sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-02T12:00:00Z", version: V1 }],
  });
  assert.ok(!ids(await serve({ settlement: "S11" })).includes("bo/shed"), "at the seal the word stood on the shed's version");
  resetSettlementCaches();
  assert.ok(ids(await serve()).includes("bo/shed"), "now the shed's version is the amendment: the word is on an older one, so it is absent");
});

test("a held_review claim granted AFTER the seal keeps its window, and still cannot reach back into the settlement (Wright's review of #432)", { skip }, async () => {
  // review-rule.mjs locks a held_review claim in a LATER clearing and keeps the
  // window it was submitted in. Held at 501 (S11's own window), granted after
  // S11's seal: by window it would read as S11's current version, and the word
  // ann spoke on the version that stood would drop out of a sealed settlement.
  const V1 = "61000000-0000-4000-8000-000000000501", V2 = "62000000-0000-4000-8000-000000000501";
  await seed({
    before: async (c) => {
      await c.query(
        `INSERT INTO claims (id, window_id, class, claimant, household, status, body, geometry, stake, data, slug, submitted_at, decided_at) VALUES
           ($1, 501, 'sited', 'bo', 'bo', 'locked', 'x', '{}'::jsonb, 0, '{}'::jsonb, 'bo/shed', '2026-10-02T00:00:00Z', '2026-10-02T06:00:00Z'),
           ($2, 501, 'sited', 'bo', 'bo', 'locked', 'y', '{}'::jsonb, 0, '{}'::jsonb, 'bo/shed', '2026-10-02T10:00:00Z', '2026-10-04T18:00:00Z')`, [V1, V2]);
    },
    sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed", at: "2026-10-02T12:00:00Z", version: V1 }],
  });
  const asked = await serve({ settlement: "S11" });
  assert.ok(!ids(asked).includes("bo/shed"), "S11 is unchanged by a grant decided after its seal: ann's word stands on the version it was spoken on");
  assert.deepEqual(asked.meta.opposed.holders, [{ by: "ann", on: "bo/shed" }]);
  resetSettlementCaches();
  assert.ok(ids(await serve()).includes("bo/shed"), "the newest World reads the grant: the word is on an older version now");
});

test("--verify derives a settlement carrying stance_through: the seal's words, and the kept World VALUE-EQUAL to it", { skip }, async () => {
  const { spawnSync } = await import("node:child_process");
  const { s11 } = await seed({ sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
  await serve({ settlement: "S11" });                     // the office keeps S11's World under its digest
  const r = spawnSync(process.execPath, [join(WORLD, "..", "world2", "tools", "world-snapshot.mjs"), "--verify", "--window", "501", "--world-repo", WORLD],
    // WORLD_PINS_DIR: the World pins in force (POS-1078), handed to the verify as the box hands it the office's own
    { encoding: "utf8", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_PG_URL: store.url("office_api"), WORLD_PINS_DIR: process.env.WORLD_PINS_DIR } });
  const out = `${r.stdout}\n${r.stderr}`;
  assert.match(out, /digests: .* hash to what they say/, out);
  assert.match(out, /words: the stance acts up to \d+ — the town opposes 0 mark\(s\), holders 1 word\(s\)/, out);
  assert.match(out, new RegExp(`the settlement \\(with its seal's words\\) vs the cached fold of ${s11.slice(0, 12)}: VALUE-EQUAL`), out);
});

test("the town's word at the seal reaches the engine as `townWords`, and the asked settlement serves it", { skip }, async () => {
  const repo = tempDir("settlement-engine-");
  const pinsBefore = process.env.WORLD_PINS_DIR;   // POS-1078: the stand-in engine is pinned for this test only
  try {
    mkdirSync(join(repo, "tools"));
    writeFileSync(join(repo, "tools", "consent.mjs"), 'export const TOWN_WORDS = new Set(["neutral", "opposed"]);\n');
    writeFileSync(join(repo, "tools", "marks-fold.mjs"), [
      "export function fold({ marks, townWords = null }) {",
      "  const opposed = new Set([...(townWords ?? new Map())].filter(([, w]) => w === 'opposed').map(([id]) => id));",
      "  return { marks: marks.filter((m) => !opposed.has(m.id)).map((m) => ({ id: m.id })), parcels: [], returned: [...opposed].map((mark) => ({ mark, returned_from: 'the-town' })) };",
      "}", ""].join("\n"));
    git(repo, "init", "-q");
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "add", ".");
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "stand-in engine");
    const stand = git(repo, "rev-parse", "HEAD");
    pinFixtureWorld(repo);
    const { TOWN_SPEAKER } = await import("../src/town-stance.mjs");
    await seed({ lawSha: stand, sealWords: [{ actor: TOWN_SPEAKER, on: "cy/bench", stance: "opposed", as: "town" }] });
    const r = await serve({ worldRepo: repo, settlement: "S11" });
    assert.ok(!ids(r).includes("cy/bench"), "the town's opposition at the seal took the bench out of S11");
    assert.deepEqual(r.meta.opposed.town, ["cy/bench"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    if (pinsBefore === undefined) delete process.env.WORLD_PINS_DIR; else process.env.WORLD_PINS_DIR = pinsBefore;
  }
});

// ── R14 (POS-364 delta review): NO STANCE TAKES A MARK OUT OF GIT BEFORE THE CUTOVER ──
//
// Everything before TOWN_STANCE_CUTOVER counts as ratified. A stance act already
// in the store at the deploy must not withhold its mark (and the mark's subtree)
// from the sweep while the cutover is unset; once it is set, it does.

test("R14 · CUTOVER UNSET: ann's opposition to bo/shed is in the seal, and git still carries the shed and its name", { skip }, async () => {
  await seed({ sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }], s11Stances: { counted: false, cutover: null, settlement_inferred: 11, how: "inferred" } });
  const header = await asOffice(async (p) => (await p.query("SELECT * FROM world_snapshots WHERE id = 2")).rows[0]);
  const away = await asOffice((p) => settlementTakesAway(p, header, { worldRepo: WORLD }));
  assert.deepEqual([...away.slugs], [], "nothing is taken away by a word before the cutover");
  assert.equal(away.stances_not_counted, "TOWN_STANCE_CUTOVER was not set when S11 was sealed: before the cutover every mark counts as ratified (R14), so no stance takes one out of git");
});

test("R14 · CUTOVER SET: the same opposition takes the shed and the name that continues it out of git", { skip }, async () => {
  await seed({ sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
  const header = await asOffice(async (p) => (await p.query("SELECT * FROM world_snapshots WHERE id = 2")).rows[0]);
  const away = await asOffice((p) => settlementTakesAway(p, header, { worldRepo: WORLD }));
  assert.deepEqual([...away.slugs].sort(), ["bo/shed", "bo/shed-name"]);
  assert.equal(away.stances_not_counted, undefined);
});

// ── THE CUTOVER IS A SETTLEMENT NUMBER (Darko, 2026-10-09 10:25 EDT) ─────────
//
// "A settlement numbered below n folds with no stances; this is R14, everything
// ratified. From S<n> on, every opposition standing at that settlement's seal
// counts, earlier acts included. So a sealed settlement always folds the same
// way, whatever the env var says today."

test("THE CUTOVER IS A SETTLEMENT NUMBER, DECIDED AT THE SEAL: S11 sealed under S10 or S11 counts ann's word, under S12 does not, whatever the variable says now", { skip }, async () => {
  const header = () => asOffice(async (p) => (await p.query("SELECT * FROM world_snapshots WHERE id = 2")).rows[0]);
  const was = process.env.TOWN_STANCE_CUTOVER;
  try {
    for (const cutover of ["S10", "S11"]) {
      await seed({ cutover, sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
      for (const now of [undefined, "S12", "S99"]) {
        if (now === undefined) delete process.env.TOWN_STANCE_CUTOVER; else process.env.TOWN_STANCE_CUTOVER = now;
        const away = await asOffice(async (p) => settlementTakesAway(p, await header(), { worldRepo: WORLD }));
        assert.deepEqual([...away.slugs].sort(), ["bo/shed", "bo/shed-name"], `sealed under ${cutover}, read with ${now ?? "nothing"} set: ann's word counts`);
        assert.deepEqual(away.stances, { counted: true, cutover, settlement_inferred: 11, how: "row" });
      }
    }
    await seed({ cutover: "S12", sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
    process.env.TOWN_STANCE_CUTOVER = "S1";
    const above = await asOffice(async (p) => settlementTakesAway(p, await header(), { worldRepo: WORLD }));
    assert.deepEqual([...above.slugs], [], "sealed below the cutover S12: every mark ratified, the word included, whatever is set now");
    assert.equal(above.stances_not_counted, "S11 was below the cutover S12 when it was sealed: a settlement before the cutover counts every mark as ratified (R14), so no stance takes one out of git");
  } finally {
    if (was === undefined) delete process.env.TOWN_STANCE_CUTOVER; else process.env.TOWN_STANCE_CUTOVER = was;
  }
});

test("THE SEAL'S DECISION: stancesAtSeal reads the settlement this crossing makes, the store's newest plus one, against the cutover it is handed", { skip }, async () => {
  await seed();
  const { stancesAtSeal } = await import("../src/world-settlement.mjs");
  const at = (cutover) => asOffice((p) => stancesAtSeal(p, { env: cutover ? { TOWN_STANCE_CUTOVER: cutover } : {} }));
  assert.deepEqual(await at("S12"), { counted: true, cutover: "S12", settlement_inferred: 12, how: "inferred", welcomes: true });
  assert.deepEqual(await at("S13"), { counted: false, cutover: "S13", settlement_inferred: 12, how: "inferred", welcomes: true });
  assert.deepEqual(await at(null), { counted: false, cutover: null, settlement_inferred: 12, how: "inferred", welcomes: true });
  const named = await asOffice((p) => stancesAtSeal(p, { env: { TOWN_STANCE_CUTOVER: "S11" }, header: { id: 2 } }));
  assert.deepEqual(named, { counted: true, cutover: "S11", settlement_inferred: 11, how: "row", welcomes: true }, "a snapshot a settlement already names reads its row");
});

test("A LAGGING INGEST IS DECIDED ONCE: S11 sealed while the store's newest was S9 records S10, not counted; S10's and S11's rows arrive, and every re-fold still answers not counted", { skip }, async () => {
  // The seal's own read, against the store as it stood: S10's tag not yet ingested.
  const { stancesAtSeal } = await import("../src/world-settlement.mjs");
  const lagging = { query: async (sql) => ({ rows: /snapshot_id/.test(sql) ? [] : [{ n: 9 }] }) };
  const decided = await stancesAtSeal(lagging, { env: { TOWN_STANCE_CUTOVER: "S11" } });
  assert.deepEqual(decided, { counted: false, cutover: "S11", settlement_inferred: 10, how: "inferred", welcomes: true });
  // Sealed with that record; the rows for S10 and S11 are written later by the tick.
  await seed({ cutover: "S11", s11Stances: decided, sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
  // Every re-fold runs on the box as it is now: the cutover set to S11, and S11 a settlements row.
  const was = process.env.TOWN_STANCE_CUTOVER;
  process.env.TOWN_STANCE_CUTOVER = "S11";
  try {
    const header = await asOffice(async (p) => (await p.query("SELECT * FROM world_snapshots WHERE id = 2")).rows[0]);
    const away = await asOffice((p) => settlementTakesAway(p, header, { worldRepo: WORLD }));
    assert.deepEqual([...away.slugs], [], "git: the record stands, though the row now says S11");
    assert.equal(away.stances_not_counted, "this seal read itself as S10 (inferred at the seal: the store's newest settlement, S9, plus one), below the cutover S11: a settlement before the cutover counts every mark as ratified (R14), so no stance takes one out of git", "the inferred number is named as the seal's own reading, never a bare S10 beside S11 (review F6)");
    resetSettlementCaches();
    const asked = await serve({ settlement: "S11" });
    assert.ok(ids(asked).includes("bo/shed"), "the served World agrees with git");
    assert.equal(asked.meta.words.counted, false);
    const newest = await serve();
    assert.ok(ids(newest).includes("bo/shed"), "and so does the newest");
  } finally {
    if (was === undefined) delete process.env.TOWN_STANCE_CUTOVER; else process.env.TOWN_STANCE_CUTOVER = was;
  }
});

test("THE SERVED WORLD READS THE RECORD: the same S11, sealed counted and sealed not, asked", { skip }, async () => {
  await seed({ cutover: "S11", sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
  const at11 = await serve({ settlement: "S11" });
  assert.ok(!ids(at11).includes("bo/shed"), "sealed at the cutover: ann's word at its seal counts");
  assert.equal(at11.meta.words.counted, true);
  await seed({ cutover: "S12", sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
  resetSettlementCaches();
  const at12 = await serve({ settlement: "S11" });
  assert.ok(ids(at12).includes("bo/shed"), "sealed before the cutover S12: every mark ratified, the shed stands");
  assert.equal(at12.meta.words.counted, false);
  assert.match(at12.meta.words.not_counted, /^S11 was below the cutover S12 when it was sealed/);
  assert.deepEqual(at12.meta.opposed, { town: [], holders: [], limits: [] });
});

test("THE LABELS READ THE RECORD TOO: a settlement sealed below the cutover carries no label, and meta says why", { skip }, async () => {
  await seed({ cutover: "S12" });
  resetSettlementCaches();
  const r = await serve();
  assert.equal(r.meta.as_of.settlement, "S11");
  assert.match(r.meta.labels_omitted ?? "", /^town_stance and awaiting are omitted: S11 was below the cutover S12 when it was sealed/);
  assert.ok(r.marks.every((m) => m.awaiting === undefined && m.town_stance === undefined));
});

test("a settlement with no stance_through (sealed before 069, or back-filled) folds with no words", { skip }, async () => {
  await seed();
  await speak({ actor: "ann", on: "bo/shed", stance: "opposed" });
  resetSettlementCaches();
  const asked = await serve({ settlement: "S11" });
  assert.ok(ids(asked).includes("bo/shed"), "no word was read at its seal");
  assert.equal(asked.meta.words.stance_through, null);
  assert.ok(!ids(await serve()).includes("bo/shed"), "the newest World still takes today's word");
});

// ── POS-364 (R11 as Darko amended it 10-04): THE SETTLEMENT APPLIES THE LIMITS ──
//
// "The settlement applies limits in chronological order of the acts. The first
// N welcomed stand; the rest are opposed, citing the limit." The engine here is
// a stand-in with the world fold's two limits in claim order (marks-fold §
// admissibility: one parcel per resident, then the household cap, each an
// `errors` entry in the fold's own sentence) and world#146's town veto with the
// subtree; the pinned clone predates #146. The real engine's run is in the PR.

const ONE_PER_RESIDENT = "this resident already holds a parcel; a household may hold up to three, one per resident (the-town/one-per-resident; relocation = replace, not add)";
function limitEngine({ marks, townWords = null }) {
  const opposed = new Set([...(townWords ?? new Map())].filter(([, w]) => w === "opposed").map(([id]) => id));
  const errors = [], parcels = [], byResident = new Set(), byHouse = new Map();
  for (const m of [...marks].filter((x) => x.kind === "parcel").sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    if (byResident.has(m.by)) { errors.push({ mark: m.id, error: ONE_PER_RESIDENT }); continue; }
    const held = byHouse.get(m.household) ?? 0;
    if (held >= 3) { errors.push({ mark: m.id, error: `parcel claim capped — this credential household already holds ${held} (cap 3 per household, ruled 2026-07-30; prior estate stands, new claims wait on the founder's word)` }); continue; }
    byResident.add(m.by); byHouse.set(m.household, held + 1); parcels.push({ id: m.id, household: m.by });
  }
  const kids = (id) => marks.filter((m) => m.parent === id).map((m) => m.id);
  const returned = [], gone = new Set();
  for (const id of [...opposed].sort()) {
    if (!marks.some((m) => m.id === id)) continue;
    const subtree = kids(id);
    returned.push({ mark: id, returned_from: "the-town", authority: "the town (absolute)", subtree, state: "returned" });
    gone.add(id); for (const k of subtree) gone.add(k);
  }
  return { marks: marks.filter((m) => !gone.has(m.id)).map((m) => ({ id: m.id })), parcels: parcels.filter((p) => !gone.has(p.id)), errors, returned, households: {} };
}

test("the settlement applies the limits in act order: fifteen pending parcels, a limit of three — the first three stand, twelve are opposed citing the-town/claim-cap (R11)", async () => {
  const { foldWithWords, limitOppositions } = await import("../src/world-settlement.mjs");
  // One household, fifteen residents, one parcel each, filed an hour apart and handed over shuffled.
  const marks = Array.from({ length: 15 }, (_, i) => ({
    id: `r${String(i).padStart(2, "0")}/plot`, kind: "parcel", by: `r${String(i).padStart(2, "0")}`, household: "one-house",
    date: `2026-10-08T${String(i).padStart(2, "0")}:00:00Z`,
  })).reverse();
  marks.push({ id: "r14/plot-name", kind: "naming", by: "r14", household: "one-house", parent: "r14/plot", date: "2026-10-08T23:00:00Z" });
  const inputs = { fold: limitEngine, args: { marks }, townWordsRead: true, claimOrderRead: true };
  const cleared = limitEngine({ marks: structuredClone(marks) });
  assert.equal(limitOppositions(cleared).length, 12, "the fold names twelve over the cap");
  const { state, vetoes } = foldWithWords(inputs, null);
  const standing = state.marks.map((m) => m.id).filter((id) => id.endsWith("/plot")).sort();
  assert.deepEqual(standing, ["r00/plot", "r01/plot", "r02/plot"], "the FIRST three by act order stand");
  assert.equal(vetoes.limits.length, 12);
  assert.ok(vetoes.limits.every((l) => l.law === "the-town/claim-cap"), "each cites the cap's law mark");
  assert.ok(!state.marks.some((m) => m.id === "r14/plot-name"), "the opposed parcel's subtree goes with it");
  const r14 = state.returned.find((r) => r.mark === "r14/plot");
  assert.equal(r14.law, "the-town/claim-cap");
  assert.match(r14.limit, /parcel claim capped/);
  assert.deepEqual(state.errors, [], "each limit's error is answered by its return");
});

test("one parcel per resident is applied the same way: a resident's second parcel is opposed citing the-town/one-per-resident; the first stands", async () => {
  const { foldWithWords } = await import("../src/world-settlement.mjs");
  const marks = [
    { id: "ash/first", kind: "parcel", by: "ash", household: "ash-house", date: "2026-10-01T00:00:00Z" },
    { id: "ash/second", kind: "parcel", by: "ash", household: "ash-house", date: "2026-10-02T00:00:00Z" },
  ];
  const { state, vetoes } = foldWithWords({ fold: limitEngine, args: { marks }, townWordsRead: true, claimOrderRead: true }, null);
  assert.deepEqual(state.marks.map((m) => m.id), ["ash/first"]);
  assert.deepEqual(vetoes.limits, [{ mark: "ash/second", law: "the-town/one-per-resident" }]);
});

test("an engine without world#146 or world#166 applies no limit: the World is the cleared one, and the answer names what was not applied", async () => {
  const { foldWithWords } = await import("../src/world-settlement.mjs");
  const marks = [
    { id: "ash/first", kind: "parcel", by: "ash", household: "ash-house", date: "2026-10-01T00:00:00Z" },
    { id: "ash/second", kind: "parcel", by: "ash", household: "ash-house", date: "2026-10-02T00:00:00Z" },
  ];
  for (const engine of [{ townWordsRead: false, claimOrderRead: true }, { townWordsRead: true, claimOrderRead: false }]) {
    // Either half missing (world#146's town word, world#166's first-claim order) applies no limit.
    const { state, vetoes } = foldWithWords({ fold: limitEngine, args: { marks }, ...engine }, null);
    assert.ok(state.marks.some((m) => m.id === "ash/second"), "nothing is subtracted by hand");
    assert.deepEqual(vetoes.limits_unread, [{ mark: "ash/second", law: "the-town/one-per-resident" }], JSON.stringify(engine));
  }
});

test("A 069-ERA HEADER NEVER READS A KEPT WORLD (review of #451, F2): stance_through set, no decision recorded, and an older office's kept fold is folded past, not served", { skip }, async () => {
  const { s11 } = await seed({ cutover: null, sealWords: [{ actor: "ann", on: "bo/shed", stance: "opposed" }] });
  // What #432's code kept under this digest: the World with the seal's words applied (here, a stand-in the read must not serve).
  await owner((c) => c.query("INSERT INTO world_snapshot_folds (digest, state) VALUES ($1, $2)", [s11, JSON.stringify({ marks: [], returned: [{ mark: "bo/shed", state: "returned", subtree: [] }] })]));
  resetSettlementCaches();
  const r = await serve({ settlement: "S11" });
  assert.ok(ids(r).includes("bo/shed"), "not counted (no decision recorded), so the shed stands, as git keeps it");
  assert.deepEqual(r.returned ?? [], []);
  assert.equal(r.meta.words.counted, false);
});

test("AT THE SEAL THE ROW IS NOT LOOKED FOR (review of #451, F5): no snapshot id yet, one query, nothing caught inside the clearing's transaction", async () => {
  const { stancesAtSeal } = await import("../src/world-settlement.mjs");
  const asked = [];
  const pen = { query: async (sql) => {
    asked.push(sql);
    if (/snapshot_id/.test(sql)) throw Object.assign(new Error("current transaction is aborted"), { code: "25P02" });
    return { rows: [{ n: 41 }] };
  } };
  assert.deepEqual(await stancesAtSeal(pen, { env: { TOWN_STANCE_CUTOVER: "S42" } }), { counted: true, cutover: "S42", settlement_inferred: 42, how: "inferred", welcomes: true });
  assert.equal(asked.length, 1, "only the newest settlement is read");
});
