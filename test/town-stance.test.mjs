// town-stance.test.mjs — POS-361, the office half: the town's stance as law.
//
// The rulings each test holds, verbatim (Darko, 2026-10-06, deep slot 1, on
// POS-361):
//
//   "Words: the town reuses the resident tri-state. A declared neutral replaces
//    'ratified': it clears 'awaiting the town' and confers nothing. opposed is
//    unchanged. A town welcomed is adoption, reserved, and refused for now.
//    Silence leaves the mark awaiting."
//   "Verb: no new verb. The town speaks with declare-stance-on."
//   "Speaker: postmark-pen, household the-town, as town quest posts already
//    are. The act names the hand that held the pen. Hands: darko, wright,
//    worldkeeper."
//   "Citations: law marks only, in the shape the world lints already use (law =
//    the mark id, plus its text verbatim)."
//   "Cutover (Q4): the first settlement after Sunday's ship, set by Wright at
//    the deploy."
//   "Version (Q5): every stance records the mark version it was spoken on; a
//    stale version is absent, so an amendment reopens every word."
//   "Awaiting (Q6): the stance door's overlap rule, grouped by HOUSEHOLD, with
//    seniority (a parcel holder speaks only on marks younger than the parcel)."
//
// Each numbered test is the falsifier for the brief's item of the same number;
// its flip is named in its header and in the PR body.
//
//   node --test test/town-stance.test.mjs

import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs"; // POS-1078: each stand-in World is one the office has pinned

import { installActsPen, uninstallActsPen, RECORD_ON } from "./acts-pen-stub.mjs";
import { __setStancePoolForTest } from "../src/world2-acts.mjs";
import { CLASS_STANCE, ACTION_STANCE, STANCE_TOOLS, __forgetStanceWorldForTest, candidatesFrom, declareStanceViaOffice, resetStanceGeometry, stanceInbox, stanceRows, standingStances, townOpposedEffect } from "../src/world-stance.mjs";
import { validateArgs } from "../src/validate-args.mjs";
import { capabilityIndex } from "../src/household-apex.mjs";
import {
  TOWN, TOWN_HANDS, TOWN_SPEAKER, awaitingLabels, awaitingOf, citeLaw, clearedAtCutover, cutoverNumber, elderByFirstCover, elderByFirstLaid,
  readCutover, townSeatOf, townWordsOf, versionAt, versionsFromRows,
} from "../src/town-stance.mjs";

const sweep = (d) => { try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* litter */ } };
const scratch = tempDir("postmark-town-stance-");
after(() => sweep(scratch));

// ── the world in a bottle ────────────────────────────────────────────────────
//
// alpha and alpha2 are ONE household (hh:alpha). alpha's parcel stood on 08-01;
// alpha2's cairn sits inside it, later. beta's cairn (08-10) overlaps both.
// epsilon's mark stood before alpha's parcel and overlaps it. Two town marks:
// one law (tier constitution), one market stall (not law).

const repo = join(scratch, "world");
mkdirSync(repo, { recursive: true });
const put = (p, t) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); };
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const UNMOVED = "A departure is judged against the stop geometry of its own instant — rearranging the world never makes the past late.";
const MARKS = [
  { id: "the-town/let-there-be-light", by: "the-town", kind: "sited", tier: "constitution", at: { x: 0, y: 0 }, extent: { w: 1, h: 1 }, date: "2026-07-01", body: "the world frame" },
  { id: "the-town/the-unmoved-past", by: "the-town", kind: "class", tier: "constitution", date: "2026-08-19", body: UNMOVED },
  { id: "the-town/a-market-stall", by: "the-town", kind: "sited", tier: "market", at: { x: 9000, y: -9000 }, extent: { w: 2, h: 2 }, date: "2026-07-02", body: "a stall, not a law" },
  { id: "alpha/alphas-parcel", by: "alpha", kind: "parcel", tier: "home", at: { x: 100, y: 100 }, extent: { w: 25, h: 25 }, date: "2026-08-01", body: "alpha's ground" },
  { id: "alpha2/the-cairn", by: "alpha2", kind: "sited", tier: "home", at: { x: 110, y: 100 }, extent: { w: 4, h: 4 }, date: "2026-08-05", body: "alpha2's cairn, inside the house's parcel" },
  { id: "beta/on-alphas-edge", by: "beta", kind: "sited", tier: "market", at: { x: 112, y: 100 }, extent: { w: 4, h: 4 }, date: "2026-08-10", body: "beta's cairn, half over the line" },
  { id: "epsilon/was-here-first", by: "epsilon", kind: "sited", tier: "market", at: { x: 90, y: 100 }, extent: { w: 6, h: 6 }, date: "2026-07-15", body: "standing here since before alpha arrived" },
];
const HOUSEHOLDS = { alpha: "hh:alpha", alpha2: "hh:alpha", beta: "hh:beta", epsilon: "hh:epsilon" };

put("tools/geometry.mjs", `
export const rect = (mk) => ({ x: mk.at?.x ?? 0, y: mk.at?.y ?? 0, w: mk.extent?.w ?? 1, h: mk.extent?.h ?? 1 });
export function overlapArea(a, b) {
  const dx = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
  const dy = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
  return dx > 0 && dy > 0 ? dx * dy : 0;
}
`);
put("WORLD/world-state.json", JSON.stringify({ tick: 0, marks: MARKS, parcels: [], households: HOUSEHOLDS }));
put("WORLD/skeleton.json", JSON.stringify({ features: [] }));
git("init", "-q", "-b", "main");
git("config", "user.email", "t@postmark.invalid");
git("config", "user.name", "town stance falsifier");
git("add", "-A");
git("commit", "-qm", "canon");
pinFixtureWorld(repo);   // POS-1078: this stand-in World is one the office has pinned (the cell Worlds carry the suite's engine)
const MAIN_SHA = git("rev-parse", "HEAD").trim();

// ── the store's claims, as the stance credential reads them ─────────────────
//
// A pool that answers the two questions the stance credential asks: the live
// sketches (none here; every mark above is canon) and the versions. The version
// answer is computed from CLAIMS by the real SQL's own predicate, so a test
// that amends a mark does it by adding a claim, the way the store does.
let CLAIMS = [];
// The live layer: drafts the stance credential sees (023's carve). Empty unless a test plants one.
let LIVE = [];
// The marks' own first claims, for the first-laid read (postmark#4450). Empty unless a test plants one.
let FIRST = [];
const claim = (slug, id, { status = "locked", window_id = 10, at = "2026-08-20T00:00:00Z" } = {}) =>
  ({ slug, id, status, window_id, submitted_at: at, decided_at: status === "locked" ? at : null });
const stancePool = {
  async query(text, params = []) {
    if (/FROM claims\s+WHERE slug = ANY\(\$1\) AND status = ANY\(\$2\)/.test(text)) {
      const slugs = new Set(params[0]), statuses = new Set(params[1]);
      return { rows: CLAIMS.filter((c) => slugs.has(c.slug) && statuses.has(c.status)) };
    }
    if (/FROM claims\s+WHERE status = ANY\(\$1\)/.test(text)) return { rows: LIVE.filter((r) => params[0].includes(r.status)) };
    // The first-laid read (postmark#4450). CLAIMS here are version rows for the
    // amendment tests, not the marks' first claims, so it reads FIRST instead,
    // empty unless a test plants one, and the marks keep their own dates. The
    // status clause is applied only when the SQL carries it, so a read that
    // dropped it would count a claim that never stood (5e).
    const firstLaid = /FROM claims\s+WHERE slug = ANY\(\$1\)( AND status = 'locked')?\s*$/.exec(text);
    if (firstLaid) {
      const slugs = new Set(params[0]);
      return { rows: FIRST.filter((c) => slugs.has(c.slug) && (!firstLaid[1] || c.status === "locked")) };
    }
    throw new Error(`the stance pool stub does not answer: ${text.slice(0, 80)}`);
  },
  async end() {},
};

const wright = { household: "wright", handles: new Set(["wright"]) };
const alpha = { household: "alpha", handles: new Set(["alpha"]) };
const alpha2 = { household: "alpha2", handles: new Set(["alpha2"]) };
const beta = { household: "beta", handles: new Set(["beta"]) };

let pen;
beforeEach(() => {
  process.env.WORLD_SINGLE_LOG = "1";
  process.env.WORLD2_STANCE_URL = "postgres://stub/none";
  process.env.WORLD2_PG = RECORD_ON.WORLD2_PG;
  process.env.WORLD2_PG_URL = RECORD_ON.WORLD2_PG_URL;
  process.env.W2_LATE_ARRIVAL = "town-stance.test.mjs fixtures declare at crossing 145 on purpose";
  __setStancePoolForTest(stancePool);
  pen = installActsPen();
  resetStanceGeometry();
  CLAIMS = [claim("beta/on-alphas-edge", "c-beta-1"), claim("alpha/alphas-parcel", "c-alpha-1")];
  LIVE = [];
  FIRST = [];
});
after(() => {
  for (const k of ["WORLD_SINGLE_LOG", "WORLD2_STANCE_URL", "WORLD2_PG", "WORLD2_PG_URL", "W2_LATE_ARRIVAL"]) delete process.env[k];
  __setStancePoolForTest(null);
  uninstallActsPen();
});

const speak = (args, key) => declareStanceViaOffice(repo, args, key, { crossing: 145 });
const written = () => pen.rows().filter((r) => r.class === CLASS_STANCE)
  .map((r) => ({ ...r, seq: r.id, payload: JSON.parse(r.payload), written_at: r.at }));
const overlaps = (a, b) => {
  const r = (m) => ({ x: m.at.x, y: m.at.y, w: m.extent.w, h: m.extent.h });
  const A = r(a), B = r(b);
  return Math.min(A.x + A.w / 2, B.x + B.w / 2) - Math.max(A.x - A.w / 2, B.x - B.w / 2) > 0
      && Math.min(A.y + A.h / 2, B.y + B.h / 2) - Math.max(A.y - A.h / 2, B.y - B.h / 2) > 0;
};
const mark = (id) => ({ ...MARKS.find((m) => m.id === id), published: true });
const householdOf = (h) => HOUSEHOLDS[h] ?? h;

// ── 1 · the town speaks through declare-stance-on ───────────────────────────
// FLIP: in declareStanceViaOffice, skip the `as: "town"` arm → the hand is read
// as a resident with no ground there and refused 403, and no pen row exists.

test("1 · the town speaks through declare-stance-on, written by its own pen, naming the hand", async () => {
  assert.deepEqual(TOWN_HANDS, ["darko", "wright", "worldkeeper"], "the ruled hands, darko included (inert until a key holds it)");

  const r = await speak({ as: "town", on: "beta/on-alphas-edge", stance: "neutral" }, wright);
  assert.equal(r.by, TOWN_SPEAKER, "the speaker is the town's pen");
  assert.equal(r.household, TOWN);
  assert.equal(r.hand, "wright", "and the act names the hand that held it");

  const [row] = written();
  assert.equal(row.action, ACTION_STANCE, "no new verb");
  assert.equal(row.actor, "postmark-pen");
  assert.equal(row.payload.as, "town");
  assert.equal(row.payload.hand, "wright");

  await assert.rejects(() => speak({ on: "beta/on-alphas-edge", stance: "neutral" }, wright), (e) => {
    assert.equal(e.code, 403, "without as: \"town\" the same hand is a resident, with no ground there");
    return true;
  }, "the town's word is one explicit field, never inferred from the key");
  await assert.rejects(() => speak({ as: "town", on: "beta/on-alphas-edge", stance: "neutral" }, beta), (e) => {
    assert.equal(e.code, 403);
    assert.match(e.defect, /only the town's hands/);
    return true;
  });
  await assert.rejects(() => speak({ as: "mayor", on: "beta/on-alphas-edge", stance: "neutral" }, wright), (e) => e.code === 422);
  assert.equal(written().length, 1, "every refusal left nothing behind");
});

// ── 2 · the words ───────────────────────────────────────────────────────────
// FLIP: let judgeTownWord pass "welcomed" → the town's welcomed is written.

test("2 · the town says neutral or opposed; its welcomed is adoption, reserved; a resident may say neutral", async () => {
  await assert.rejects(() => speak({ as: "town", on: "beta/on-alphas-edge", stance: "welcomed", law: ["the-town/the-unmoved-past"] }, wright), (e) => {
    assert.equal(e.code, 422);
    assert.match(e.defect, /adoption, and it is reserved/);
    return true;
  });
  assert.equal(written().length, 0, "nothing was written");

  const n = await speak({ as: "town", on: "beta/on-alphas-edge", stance: "neutral" }, wright);
  assert.match(n.effect, /clears "awaiting the town" and confers nothing/);

  const res = await speak({ on: "beta/on-alphas-edge", stance: "neutral" }, alpha);
  assert.equal(res.stance, "neutral", "and the resident's neutral is a word too: one taxonomy");
});

// ── 3 · citations: law marks only ───────────────────────────────────────────
// FLIP: drop citeLaw's "opposition cites the law" refusal → an uncited
// opposition is written.

test("3 · an opposition cites law marks at the law sha, recorded with their words verbatim", async () => {
  await assert.rejects(() => speak({ as: "town", on: "beta/on-alphas-edge", stance: "opposed" }, wright), (e) => {
    assert.equal(e.code, 422);
    assert.match(e.defect, /cites the law it applies/);
    return true;
  }, "an uncited opposition is opinion, and the town's word is law");
  await assert.rejects(() => speak({ as: "town", on: "beta/on-alphas-edge", stance: "opposed", law: ["the-town/no-such-law"] }, wright),
    (e) => e.code === 422 && /not a mark at the law sha/.test(e.defect));
  await assert.rejects(() => speak({ as: "town", on: "beta/on-alphas-edge", stance: "opposed", law: ["the-town/a-market-stall"] }, wright),
    (e) => e.code === 422 && /is not law/.test(e.defect), "a mark that is not of the constitution tier is not law");
  assert.equal(written().length, 0, "nothing was written by any of the three");

  const r = await speak({ as: "town", on: "beta/on-alphas-edge", stance: "opposed", law: ["the-town/the-unmoved-past"] }, wright);
  assert.deepEqual(r.law, [{ law: "the-town/the-unmoved-past", law_text: UNMOVED }], "the lints' shape: the id, and its words verbatim");
  assert.equal(r.law_sha, MAIN_SHA, "read at the law sha (no snapshot, no tag in this bottle: main, and it says so)");
  assert.deepEqual(written()[0].payload.law, r.law, "and the record holds what the answer says");

  // Neutral may carry a citation and does not need one.
  assert.deepEqual(citeLaw(undefined, { word: "neutral", lawMarks: [mark("the-town/the-unmoved-past")], sha: MAIN_SHA }), []);
});

// ── 4 · the version a word is spoken on ─────────────────────────────────────
// FLIP: make onCurrentVersion answer true → the amended mark keeps the town's
// opposition and stays out of alpha's inbox.

test("4 · every stance records the version it was spoken on, and an amendment reopens every word", async () => {
  await speak({ as: "town", on: "beta/on-alphas-edge", stance: "opposed", law: "the-town/the-unmoved-past" }, wright);
  const said = await speak({ on: "beta/on-alphas-edge", stance: "opposed" }, alpha);
  assert.equal(said.version, "c-beta-1", "the resident's word names the version");
  assert.deepEqual(written().map((r) => r.payload.version), ["c-beta-1", "c-beta-1"], "and so does the town's");

  let read = versionsFromRows(CLAIMS);
  assert.deepEqual([...townWordsOf(written(), { versions: read })], [["beta/on-alphas-edge", "opposed"]]);
  let inbox = await stanceInbox(repo, alpha);
  assert.equal(inbox.candidates.some((c) => c.mark === "beta/on-alphas-edge"), false, "alpha has spoken");

  // beta amends: the store locks a new claim that supersedes the first.
  CLAIMS.push(claim("beta/on-alphas-edge", "c-beta-2", { window_id: 12, at: "2026-09-01T00:00:00Z" }));
  read = versionsFromRows(CLAIMS);
  assert.equal(townWordsOf(written(), { versions: read }).size, 0, "the town's word was on the old version: absent");
  inbox = await stanceInbox(repo, alpha);
  assert.ok(inbox.candidates.some((c) => c.mark === "beta/on-alphas-edge"), "and the amendment reopens the resident's word");
  assert.equal(inbox.standing.some((s) => s.on === "beta/on-alphas-edge"), false, "a stale word does not stand");

  // A pending amendment has not published, so it reopens nothing yet.
  CLAIMS.push(claim("beta/on-alphas-edge", "c-beta-3", { status: "pending", window_id: 13, at: "2026-09-05T00:00:00Z" }));
  assert.equal(versionsFromRows(CLAIMS).get("beta/on-alphas-edge").current.id, "c-beta-2");

  // A word written before versions were recorded is read on the claim that
  // carried the mark at its instant.
  const legacy = { class: CLASS_STANCE, object: "beta/on-alphas-edge", actor: "alpha", payload: { stance: "opposed" }, written_at: "2026-08-25T00:00:00Z", seq: 9 };
  assert.equal(versionAt(versionsFromRows(CLAIMS).get("beta/on-alphas-edge"), legacy.written_at), "c-beta-1");
  assert.deepEqual(standingStances([legacy], { versions: versionsFromRows(CLAIMS) }), [], "so the amendment reopens it too");
});

// ── 4b · a word written before versions were recorded ───────────────────────
// FLIP: read a row with no recorded version as unknown (rowVersion → null) →
// the pre-change word survives the amendment.

test("4b · a pre-change word reads as spoken on the claim current at its instant: it stands until an amendment, then it is absent", () => {
  // Wright, 2026-10-06 (b): "A legacy row with no version reads as spoken on
  // the claim current at its instant, derived from claims."
  const legacy = [
    { class: CLASS_STANCE, object: "beta/on-alphas-edge", actor: "alpha", payload: { stance: "opposed" }, written_at: "2026-08-25T00:00:00Z", seq: 9 },
    { class: CLASS_STANCE, object: "beta/on-alphas-edge", actor: TOWN_SPEAKER, payload: { stance: "opposed", as: "town" }, written_at: "2026-08-26T00:00:00Z", seq: 10 },
  ];
  const before = versionsFromRows(CLAIMS);
  assert.deepEqual(standingStances(legacy, { versions: before }).map((s) => s.by).sort(), ["alpha", TOWN_SPEAKER],
    "with no amendment since, both pre-change words stand");
  assert.deepEqual([...townWordsOf(legacy, { versions: before })], [["beta/on-alphas-edge", "opposed"]]);

  const after = versionsFromRows([...CLAIMS, claim("beta/on-alphas-edge", "c-beta-2", { window_id: 12, at: "2026-09-01T00:00:00Z" })]);
  assert.deepEqual(standingStances(legacy, { versions: after }), [], "after an amendment, the pre-change words are absent");
  assert.equal(townWordsOf(legacy, { versions: after }).size, 0, "the town's too");

  // POS-362: AS OF A SEAL. A seal taken before the amendment was decided saw the
  // old version as current, so the words stand in that settlement however the
  // store has moved since. Judged by the decision's instant (Wright's review).
  const atSeal = versionsFromRows([...CLAIMS, claim("beta/on-alphas-edge", "c-beta-2", { window_id: 12, at: "2026-09-01T00:00:00Z" })], { at: "2026-08-31T00:00:00Z" });
  assert.notEqual(atSeal.get("beta/on-alphas-edge").current.id, "c-beta-2", "an amendment decided after the seal is not its current version");
  assert.deepEqual([...townWordsOf(legacy, { versions: atSeal })], [["beta/on-alphas-edge", "opposed"]], "so the word spoken on the older version stands at that seal");
});

// ── 4c · the town speaks only on published marks ────────────────────────────
// FLIP: let the town's arm find unpublished marks → the town's word on a
// household's draft is written.

test("4c · the town speaks only on PUBLISHED marks: a draft is its household's own, and the refusal says so", async () => {
  // Wright, 2026-10-06 (c): "A draft is its household's own (private drafts
  // live at the world door), and a town that read drafts through the stance
  // carve would breach that. Refuse with a sentence that says so."
  LIVE = [{ slug: "beta/a-private-sketch", claimant: "beta", status: "draft", at: { x: 104, y: 100 }, extent: { w: 2, h: 2 }, kind: "sited", date: "2026-09-02", declared_by: "beta" }];
  for (const on of ["beta/a-private-sketch", "beta/no-such-mark"]) {
    await assert.rejects(() => speak({ as: "town", on, stance: "opposed", law: ["the-town/the-unmoved-past"] }, wright), (e) => {
      assert.equal(e.code, 404);
      assert.equal(e.defect, `no published mark "${on}"`, "one answer for a draft and for nothing: the refusal never says which");
      assert.match(e.hint, /a draft is its household's own until it publishes/);
      assert.match(e.hint, /waits for the publish/);
      return true;
    });
  }
  assert.equal(written().length, 0, "nothing was written");
  // The same draft is still a resident's candidate (the-late-welcome), so the
  // stub really does hold it.
  assert.ok((await stanceInbox(repo, alpha)).candidates.some((c) => c.mark === "beta/a-private-sketch"));
});

// ── 5 · who a mark awaits: households, seniority, one function ──────────────
// FLIPS: (a) drop the seniority test in awaitingOf → epsilon's older mark
// awaits alpha's house; (b) group by handle instead of household → the house
// is listed twice and alpha2's word does not clear it.

test("5 · awaiting is grouped by household, with seniority, and the inbox reads the label's function", async () => {
  const marks = MARKS.map((m) => ({ ...m, published: true }));
  const a = awaitingOf(mark("beta/on-alphas-edge"), { marks, overlaps, householdOf });
  assert.deepEqual(a, [{ who: "hh:alpha", ground: ["alpha/alphas-parcel", "alpha2/the-cairn"] }],
    "one entry for the house, carrying both residents' ground");

  assert.deepEqual(awaitingOf(mark("epsilon/was-here-first"), { marks, overlaps, householdOf }), [],
    "seniority: alpha's house holds nothing older than epsilon's mark, so it has no word on it");
  assert.deepEqual(awaitingOf(mark("alpha/alphas-parcel"), { marks, overlaps, householdOf }).map((x) => x.who), ["hh:epsilon"],
    "and the same edge read from the side that was there first");

  const words = [{ on: "beta/on-alphas-edge", stance: "neutral", by: "alpha2" }];
  assert.deepEqual(awaitingOf(mark("beta/on-alphas-edge"), { marks, overlaps, householdOf, words }), [],
    "one word per household: alpha2's word answers for alpha");

  // THE INBOX AND THE LABEL READ ONE FUNCTION. alpha's inbox is exactly the
  // marks whose label names alpha's house.
  const labels = awaitingLabels(marks, { overlaps, householdOf });
  const labelled = [...labels].filter(([, who]) => who.includes("hh:alpha")).map(([id]) => id).sort();
  const inbox = await stanceInbox(repo, alpha);
  assert.deepEqual(inbox.candidates.map((c) => c.mark).sort(), labelled);
  assert.equal(inbox.scope, "household", "and the number says whose ground it counted: the house's, alpha2's cairn included");
  const pure = candidatesFrom({ mine: marks.filter((m) => householdOf(m.by) === "hh:alpha"), all: marks, overlaps, householdOf });
  assert.deepEqual(pure.map((c) => c.mark).sort(), labelled);

  // At the door: alpha2's word is the house's, and a housemate's mark is never
  // the house's ground.
  await speak({ on: "beta/on-alphas-edge", stance: "opposed" }, alpha2);
  assert.equal((await stanceInbox(repo, alpha)).candidates.some((c) => c.mark === "beta/on-alphas-edge"), false,
    "alpha's inbox is cleared by a housemate's word");
  await assert.rejects(() => speak({ on: "alpha2/the-cairn", stance: "opposed" }, alpha),
    (e) => e.code === 422 && /own household's ground/.test(e.defect));
});

// ── 5b · postmark#4450: a thing is not ground, and age is the first-laid date ──
// Errant's report: a receipt bird (a thing, laid 10-10) was listed as ground
// under the Snug (first laid 09-18, amended 10-23). Both readers are handed in;
// `awaitingOf` itself stays pure.
const box = (id, by, date, extra = {}) => ({ id, by, date, at: { x: 0, y: 0 }, extent: { w: 4, h: 4 }, published: true, ...extra });

test("5b · an older thing over a newer mark is not ground: with isThing it awaits no one", () => {
  const bird = box("errant/a-bird", "errant", "2026-10-10", { kind: "thing" });
  const table = box("current/a-table", "current", "2026-10-20");
  const isThing = (m) => m.kind === "thing";
  assert.deepEqual(awaitingOf(table, { marks: [bird], overlaps }), [{ who: "errant", ground: ["errant/a-bird"] }],
    "without the reader the thing still files as ground, which is the reported row");
  assert.deepEqual(awaitingOf(table, { marks: [bird], overlaps, isThing }), [],
    "with it, the thing is left out of the ground");
});

test("5c · an elder mark amended after a younger one is still elder, by its first-laid date", () => {
  const snug = box("current/the-snug", "current", "2026-10-23");
  const bird = box("errant/a-bird", "errant", "2026-10-10");
  const firstLaid = new Map([["current/the-snug", Date.parse("2026-09-18")], ["errant/a-bird", Date.parse("2026-10-10")]]);
  const ageOf = (m) => firstLaid.get(m.id) ?? Date.parse(m.date);
  const elder = (g, m) => ageOf(g) < ageOf(m);
  assert.deepEqual(awaitingOf(bird, { marks: [snug], overlaps }), [],
    "by the amended date the Snug looks younger and has no word on the bird");
  assert.deepEqual(awaitingOf(bird, { marks: [snug], overlaps, elder }), [{ who: "current", ground: ["current/the-snug"] }],
    "by its first-laid date the Snug stood first, and the bird awaits its house");
});

test("5d · the candidate rows carry no first-laid date: only the comparison crosses", () => {
  const snug = box("current/the-snug", "current", "2026-10-23");
  const bird = box("errant/a-bird", "errant", "2026-10-10");
  const firstLaid = new Map([["current/the-snug", Date.parse("2026-09-18")]]);
  const ageOf = (m) => firstLaid.get(m.id) ?? Date.parse(m.date);
  const elder = (g, m) => ageOf(g) < ageOf(m);
  const plain = candidatesFrom({ mine: [box("current/the-snug", "current", "2026-09-18")], all: [bird], overlaps });
  const read = candidatesFrom({ mine: [snug], all: [bird], overlaps, elder });
  assert.equal(read.length, 1);
  assert.deepEqual(Object.keys(read[0]).sort(), Object.keys(plain[0]).sort(), "the same fields as a candidate read without it");
  assert.equal(JSON.stringify(read).includes("2026-09-18"), false, "the first-laid instant appears nowhere in the rows");
});

// FLIP: drop `AND status = 'locked'` from world-stance.mjs § FIRST_LAID_SELECT →
// the refused claim dated 07-01 lays beta's cairn before alpha's parcel, and
// the last assertion reds.
test("5e · the first-laid read counts only a claim that stood (Wright on office#924)", async () => {
  const awaitsAlpha = async () => (await stanceInbox(repo, alpha)).candidates.some((c) => c.mark === "beta/on-alphas-edge");
  assert.equal(await awaitsAlpha(), true, "with no first claims planted, beta's cairn (08-10) lands on alpha's older parcel (08-01)");
  FIRST = [{ slug: "beta/on-alphas-edge", status: "locked", laid_date: "2026-07-01", submitted_at: "2026-07-01T00:00:00Z" }];
  assert.equal(await awaitsAlpha(), false, "first laid 07-01 by a claim that stood, the cairn is elder, and alpha has no word on it");
  FIRST = [
    { slug: "beta/on-alphas-edge", status: "refused", laid_date: "2026-07-01", submitted_at: "2026-07-01T00:00:00Z" },
    { slug: "beta/on-alphas-edge", status: "locked", laid_date: "2026-08-10", submitted_at: "2026-08-10T00:00:00Z" },
  ];
  assert.equal(await awaitsAlpha(), true, "a refused claim never stood, so it laid nothing: the cairn is still 08-10");
});

// FLIP: in world-settlement.mjs § labelMarks, stop passing `isThing, elder` to
// `awaitingOf` → the label files the thing as ground and reads the amended date,
// and both label assertions red while the inbox's stay green.
test("5f · the label reads the same two readers as the inbox, so the two agree", async () => {
  const { labelMarks } = await import("../src/world-settlement.mjs");
  const isThing = (m) => m.kind === "thing";
  const elder = elderByFirstLaid(new Map([["current/the-snug", "2026-09-18"]]));
  const awaits = (labelled, id) => (labelled.find((m) => m.id === id)?.awaiting ?? []).filter((w) => w !== TOWN);

  const bird = box("errant/a-bird", "errant", "2026-10-10", { kind: "thing" });
  const table = box("current/a-table", "current", "2026-10-20");
  const things = await labelMarks([bird, table], { townWords: new Map(), overlaps, isThing, elder });
  assert.deepEqual(awaits(things, "current/a-table"), [], "the bird is a thing, so the table awaits no one on its account");
  assert.deepEqual(candidatesFrom({ mine: [bird], all: [table], overlaps, isThing, elder }), [], "and the inbox says the same");

  const snug = box("current/the-snug", "current", "2026-10-23");
  const sketch = box("errant/a-sketch", "errant", "2026-10-10");
  const ages = await labelMarks([snug, sketch], { townWords: new Map(), overlaps, isThing, elder });
  assert.deepEqual(awaits(ages, "errant/a-sketch"), ["current"], "the Snug, first laid 09-18, is elder over a mark laid 10-10");
  assert.equal(candidatesFrom({ mine: [snug], all: [sketch], overlaps, isThing, elder }).length, 1, "and the inbox says the same");
});

test("5g · elderByFirstLaid: first-laid instants as ISO or milliseconds, else the mark's own date, and the id breaks a tie", () => {
  const a = { id: "a/one", date: "2026-10-23" }, b = { id: "b/two", date: "2026-10-10" };
  assert.equal(elderByFirstLaid(new Map())(a, b), false, "with no entries it reads the current date, as before");
  assert.equal(elderByFirstLaid(new Map([["a/one", "2026-09-18"]]))(a, b), true, "an ISO first-laid instant");
  assert.equal(elderByFirstLaid(new Map([["a/one", Date.parse("2026-09-18")]]))(a, b), true, "milliseconds");
  const same = elderByFirstLaid(new Map([["a/one", "2026-09-18"], ["b/two", "2026-09-18"]]));
  assert.equal(same(a, b), true, "a tie goes to the id, as `before` breaks one");
  assert.equal(same(b, a), false);
});

// ── 5h · the door reads seniority cell by cell, as the fold does (POS-571) ──
//
// World LOGOS conflict-matrix § Roles from seniority (RULED 2026-10-04):
// "per-cell (whoever first covered a cell is that cell's incumbent)", and "an
// expansion is a newcomer on its new cells". The fold reads that off a mark's
// footprints (world consent.mjs § seniorAtContact). Bevel's FIX of office#1019
// (2026-11-13 16:33Z): the door's offers and its recording ask the same blessed
// engine, of the same locked claims the stance credential already reads.
//
// The estate was first laid 08-01 over x -50..50 and amended 08-20 to reach
// x 150; the mill was laid 08-15 at x 100..140, ground only the amend reached.
// This World carries the real engine at the suite's pin.
//
// FLIP: in world-stance.mjs § worldForStances, hand `awaitingOf` the whole-mark
// `elderByFirstLaid(firstLaid)` again → the estate is offered the mill, the
// mill's word is refused, and the first half reds.

/** A World in a bottle carrying the real engine at the suite's pin, serving `marks`. → its path. */
async function cellWorld(name, marks, households) {
  const dir = join(scratch, name);
  const { worldClone } = await import("./fixture-paths.mjs");
  const engine = execFileSync("git", ["-C", worldClone(), "ls-tree", "--name-only", "HEAD", "tools/"], { encoding: "utf8" })
    .split("\n").filter((p) => /^tools\/[^/]+\.mjs$/.test(p) && !p.endsWith(".test.mjs"));
  for (const p of engine) {
    const f = join(dir, p);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, execFileSync("git", ["-C", worldClone(), "show", `HEAD:${p}`], { encoding: "utf8", maxBuffer: 64 << 20 }));
  }
  const f = join(dir, "WORLD", "world-state.json");
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ tick: 0, marks, parcels: [], households }));
  writeFileSync(join(dir, "WORLD", "skeleton.json"), JSON.stringify({ features: [] }));
  const g = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  g("init", "-q", "-b", "main"); g("config", "user.email", "t@postmark.invalid"); g("config", "user.name", "cells");
  g("add", "-A"); g("commit", "-qm", "canon");
  return dir;
}
const CELL_HOUSEHOLDS = { east: "hh:east", miller: "hh:mill", holder: "hh:holder", shedder: "hh:shed", barner: "hh:barn" };
let cellRepo;
{
  const D = (d) => `2026-08-${d}T00:00:00.000Z`;
  const cellMarks = [
    { id: "east/the-estate", by: "east", kind: "sited", tier: "market", at: { x: 50, y: 0 }, extent: { w: 200, h: 100 }, date: D("20"), body: "the estate, reaching east" },
    { id: "miller/the-mill", by: "miller", kind: "sited", tier: "market", at: { x: 120, y: 0 }, extent: { w: 40, h: 40 }, date: D("15"), body: "the mill" },
    // P2's shapes, far from the estate: a parcel claimed 08-10, and a shed first laid 08-01 over its
    // west edge, amended 09-01 to reach further in
    { id: "holder/the-plot", by: "holder", kind: "parcel", tier: "home", at: { x: 1000, y: 0 }, extent: { w: 25, h: 25 }, date: D("10"), body: "the plot" },
    { id: "shedder/the-shed", by: "shedder", kind: "sited", tier: "market", at: { x: 990, y: 0 }, extent: { w: 40, h: 20 }, date: "2026-09-01T00:00:00.000Z", body: "the shed" },
    // P3's barn, laid 09-05 at x 220..240: ground only the estate's later amend (09-10) reaches
    { id: "barner/the-barn", by: "barner", kind: "sited", tier: "market", at: { x: 230, y: 0 }, extent: { w: 20, h: 20 }, date: "2026-09-05T00:00:00.000Z", body: "the barn" },
  ];
  cellRepo = await cellWorld("world-cells", cellMarks, CELL_HOUSEHOLDS);
}
const CELL_D = (d) => `2026-08-${d}T00:00:00.000Z`;
const ESTATE_ORIGIN = { slug: "east/the-estate", id: "c-estate-0", status: "locked", laid_date: CELL_D("01"), submitted_at: CELL_D("01"), decided_at: CELL_D("01"), geometry: { at: { x: 0, y: 0 }, extent: { w: 100, h: 100 } } };
const ESTATE_AMEND = { slug: "east/the-estate", id: "c-estate-1", status: "locked", laid_date: CELL_D("20"), submitted_at: CELL_D("19"), decided_at: CELL_D("20"), geometry: { at: { x: 50, y: 0 }, extent: { w: 200, h: 100 } } };
const MILL_CLAIM = { slug: "miller/the-mill", id: "c-mill-0", status: "locked", laid_date: CELL_D("15"), submitted_at: CELL_D("15"), decided_at: CELL_D("15"), geometry: { at: { x: 120, y: 0 }, extent: { w: 40, h: 40 } } };
const east = { household: "hh:east", handles: new Set(["east"]) };
const miller = { household: "hh:mill", handles: new Set(["miller"]) };
const cellSpeak = (args, key) => declareStanceViaOffice(cellRepo, args, key, { crossing: 145 });
const offered = async (key) => (await stanceInbox(cellRepo, key)).candidates.map((c) => c.mark);

test("5h · an EXPANSION is a newcomer on its new cells at the door too: the mill is offered the estate and its word is recorded; the estate's obsolete word on the mill is refused; the fold agrees", async () => {
  FIRST = [ESTATE_ORIGIN, ESTATE_AMEND, MILL_CLAIM];
  CLAIMS = [claim("east/the-estate", "c-estate-1"), claim("miller/the-mill", "c-mill-0")];
  assert.deepEqual(await offered(miller), ["east/the-estate"], "the mill was first on the cells the estate's amend added");
  assert.deepEqual(await offered(east), [], "and the estate has no word on the mill there");
  const r = await cellSpeak({ on: "east/the-estate", stance: "opposed" }, miller);
  assert.equal(r.on, "east/the-estate", "the incumbent's word is recorded");
  assert.equal(written().filter((w) => w.payload.on === "east/the-estate").length, 1);
  await assert.rejects(() => cellSpeak({ on: "miller/the-mill", stance: "opposed" }, east), (e) => {
    assert.equal(e.code, 403, "the obsolete word, the one the fold would now discard, is refused");
    return true;
  });
  assert.equal(written().filter((w) => w.payload.on === "miller/the-mill").length, 0, "and nothing was written for it");

  // THE FOLD AGREES: the same engine, the same footprints (the write-down's own builder), the same claims
  const { pathToFileURL } = await import("node:url");
  const engine = await import(pathToFileURL(join(cellRepo, "tools", "marks-fold.mjs")).href);
  const { footprintsFromChain } = await import("../world2/tools/mark-render.mjs");
  const estate = { id: "east/the-estate", slug: "the-estate", by: "east", household: "east", kind: "sited", tier: "market", at: { x: 50, y: 0 }, extent: { w: 200, h: 100 }, date: CELL_D("20"), claimed_at: CELL_D("01"), body: "e",
    footprints: footprintsFromChain({ chain: [ESTATE_ORIGIN, ESTATE_AMEND], originId: "c-estate-0", originSince: CELL_D("01"), current: { at: { x: 50, y: 0 }, extent: { w: 200, h: 100 } } }) };
  const mill = { id: "miller/the-mill", slug: "the-mill", by: "miller", household: "miller", kind: "sited", tier: "market", at: { x: 120, y: 0 }, extent: { w: 40, h: 40 }, date: CELL_D("15"), body: "m" };
  const stood = (state, id) => state.marks.some((m) => m.id === id);
  const millSays = engine.fold({ marks: [estate, { ...mill, consent: { "east/the-estate": "opposed" } }], terrain: { features: [] }, tick: 1, stakes: [{ holder: "s", mark: "miller/the-mill", n: 100, weight: 100, tick: 0 }] });
  assert.equal(stood(millSays, "east/the-estate"), false, "the fold counts the word the door recorded");
  const estateSays = engine.fold({ marks: [{ ...estate, consent: { "miller/the-mill": "opposed" } }, mill], terrain: { features: [] }, tick: 1, stakes: [{ holder: "s", mark: "east/the-estate", n: 100, weight: 100, tick: 0 }] });
  assert.equal(stood(estateSays, "miller/the-mill"), true, "and discards the word the door refused");
});

test("5h · NO HISTORY keeps the whole-mark door: without the amend's locked claim the estate is the mill's elder, and no date or footprint reaches a candidate", async () => {
  FIRST = [ESTATE_ORIGIN, MILL_CLAIM];
  CLAIMS = [claim("east/the-estate", "c-estate-0"), claim("miller/the-mill", "c-mill-0")];
  assert.deepEqual(await offered(east), ["miller/the-mill"], "dated 08-01 as a whole, the estate is offered the mill");
  assert.deepEqual(await offered(miller), [], "and the mill is offered nothing");
  FIRST = [ESTATE_ORIGIN, ESTATE_AMEND, MILL_CLAIM];
  // the estate's own date (08-20, its amend) is a candidate field as it always was; its first-laid instant and footprints are not
  const read = JSON.stringify((await stanceInbox(cellRepo, miller)).candidates);
  assert.ok(read.includes("east/the-estate"), "the candidate is there to read");
  for (const leak of ["2026-08-01", "footprints", "claimed_at", "since", "geometry"])
    assert.equal(read.includes(leak), false, `no ${leak} in the candidate rows`);
});

// 5h, A LATER AMEND LOCKED BUT NOT YET CROSSED (P3, round 3 of the review of
// office#1019; Bevel's FIX 17:35Z): the estate's expansion (08-20) crossed, so
// canon serves it and the fold read its file's two footprints; a further amend
// (09-10, reaching x 250) is locked and has not crossed. The door judges canon's
// shape, so it reads the chain through that shape (mark-render.mjs §
// footprintsThroughShape), never the whole-chain rule that drops it. Once the
// newer shape is served, the door reads through it. FLIP: in worldForStances use
// footprintsFromChain again → the first two assertions red (the scalar answer).
const ESTATE_LATER = { slug: "east/the-estate", id: "c-estate-2", status: "locked", laid_date: "2026-09-10T00:00:00.000Z", submitted_at: "2026-09-10T00:00:00.000Z", decided_at: "2026-09-10T00:00:00.000Z", geometry: { at: { x: 100, y: 0 }, extent: { w: 300, h: 100 } } };
const BARN_CLAIM = { slug: "barner/the-barn", id: "c-barn-0", status: "locked", laid_date: "2026-09-05T00:00:00.000Z", submitted_at: "2026-09-05T00:00:00.000Z", decided_at: "2026-09-05T00:00:00.000Z", geometry: { at: { x: 230, y: 0 }, extent: { w: 20, h: 20 } } };
const barner = { household: "hh:barn", handles: new Set(["barner"]) };
const offeredAt = async (repo, key) => (await stanceInbox(repo, key)).candidates.map((c) => c.mark);

test("5h · a LATER amend locked but not crossed keeps the door on the served history: the mill is still offered the estate, the estate refused on the mill; once the newer shape is served, the door advances", async () => {
  FIRST = [ESTATE_ORIGIN, ESTATE_AMEND, ESTATE_LATER, MILL_CLAIM, BARN_CLAIM];
  CLAIMS = [claim("east/the-estate", "c-estate-2"), claim("miller/the-mill", "c-mill-0"), claim("barner/the-barn", "c-barn-0")];
  assert.deepEqual(await offered(miller), ["east/the-estate"], "the crossed expansion still makes the mill first on those cells");
  assert.deepEqual(await offered(east), [], "and gives the estate no word on the mill");
  assert.deepEqual(await offered(barner), [], "the barn is on no ground the served estate covers");
  const r = await cellSpeak({ on: "east/the-estate", stance: "opposed" }, miller);
  assert.equal(r.on, "east/the-estate", "the incumbent's word is recorded");
  await assert.rejects(() => cellSpeak({ on: "miller/the-mill", stance: "opposed" }, east), (e) => e.code === 403);
  assert.equal(written().filter((w) => w.payload.on === "miller/the-mill").length, 0);

  // THE SERVED FOLD'S HISTORY: what the crossed file carries is exactly what the door reads now
  const { footprintsFromChain, footprintsThroughShape } = await import("../world2/tools/mark-render.mjs");
  const served = { at: { x: 50, y: 0 }, extent: { w: 200, h: 100 } };
  const atTheCrossing = footprintsFromChain({ chain: [ESTATE_ORIGIN, ESTATE_AMEND], originId: "c-estate-0", originSince: CELL_D("01"), current: served });
  assert.equal(atTheCrossing?.length, 2, "the write-down printed two footprints at the crossing");
  assert.deepEqual(footprintsThroughShape({ chain: [ESTATE_ORIGIN, ESTATE_AMEND, ESTATE_LATER], originId: "c-estate-0", originSince: CELL_D("01"), current: served }), atTheCrossing,
    "the door's history through the served shape is the file's");
  assert.equal(footprintsFromChain({ chain: [ESTATE_ORIGIN, ESTATE_AMEND, ESTATE_LATER], originId: "c-estate-0", originSince: CELL_D("01"), current: served }), null,
    "where the whole-chain rule, the write-down's, would read nothing");

  // ONCE THE NEWER SHAPE IS SERVED: the door reads through it
  const next = await cellWorld("world-cells-next", [
    { id: "east/the-estate", by: "east", kind: "sited", tier: "market", at: { x: 100, y: 0 }, extent: { w: 300, h: 100 }, date: "2026-09-10T00:00:00.000Z", body: "the estate, reaching further" },
    { id: "miller/the-mill", by: "miller", kind: "sited", tier: "market", at: { x: 120, y: 0 }, extent: { w: 40, h: 40 }, date: CELL_D("15"), body: "the mill" },
    { id: "barner/the-barn", by: "barner", kind: "sited", tier: "market", at: { x: 230, y: 0 }, extent: { w: 20, h: 20 }, date: "2026-09-05T00:00:00.000Z", body: "the barn" },
  ], CELL_HOUSEHOLDS);
  assert.deepEqual(await offeredAt(next, barner), ["east/the-estate"], "the barn was first on the cells the later amend added");
  assert.deepEqual(await offeredAt(next, east), [], "and the estate has no word on the barn or the mill");
  // (the mill's household has already spoken on the estate above, so its inbox no longer offers it)
  await assert.rejects(() => declareStanceViaOffice(next, { on: "miller/the-mill", stance: "opposed" }, east, { crossing: 145 }), (e) => e.code === 403,
    "the mill keeps its cells: the estate's word on it is still refused");
});

// 5h, A PARCEL KEEPS ITS OWN LAW (P2, round 2 of the review of office#1019; Bevel's
// FIX 17:07Z): a parcel "speaks only on what came after it", whole-mark (world
// consent.mjs § cameAfter), and seniority at contact never reads cells for a
// parcel. The shed was first laid 08-01, before the plot (08-10), and amended
// 09-01 further into it: the fold ignores the plot's word on it, so the door
// neither offers it nor records it. FLIP: drop the parcel guard in town-stance.mjs
// § elderByFirstCover → the plot's household is offered the shed, and this reds.
const PLOT_CLAIM = { slug: "holder/the-plot", id: "c-plot-0", status: "locked", laid_date: CELL_D("10"), submitted_at: CELL_D("10"), decided_at: CELL_D("10"), geometry: { at: { x: 1000, y: 0 }, extent: { w: 25, h: 25 } } };
const SHED_ORIGIN = { slug: "shedder/the-shed", id: "c-shed-0", status: "locked", laid_date: CELL_D("01"), submitted_at: CELL_D("01"), decided_at: CELL_D("01"), geometry: { at: { x: 980, y: 0 }, extent: { w: 20, h: 20 } } };
const SHED_AMEND = { slug: "shedder/the-shed", id: "c-shed-1", status: "locked", laid_date: "2026-09-01T00:00:00.000Z", submitted_at: "2026-09-01T00:00:00.000Z", decided_at: "2026-09-01T00:00:00.000Z", geometry: { at: { x: 990, y: 0 }, extent: { w: 40, h: 20 } } };
const holder = { household: "hh:holder", handles: new Set(["holder"]) };

test("5h · a PARCEL keeps its own law at the door: the plot's household is not offered the shed amended into it, its word is refused with nothing written, and the fold ignores that word too", async () => {
  FIRST = [PLOT_CLAIM, SHED_ORIGIN, SHED_AMEND];
  CLAIMS = [claim("holder/the-plot", "c-plot-0"), claim("shedder/the-shed", "c-shed-1")];
  assert.deepEqual(await offered(holder), [], "first laid before the plot, the shed is not the plot's to answer, whatever its amend reached");
  await assert.rejects(() => cellSpeak({ on: "shedder/the-shed", stance: "opposed" }, holder), (e) => {
    assert.equal(e.code, 403, "the word the fold would ignore is refused");
    return true;
  });
  assert.equal(written().filter((w) => w.payload.on === "shedder/the-shed").length, 0, "and nothing was written");

  const { pathToFileURL } = await import("node:url");
  const engine = await import(pathToFileURL(join(cellRepo, "tools", "marks-fold.mjs")).href);
  const { footprintsFromChain } = await import("../world2/tools/mark-render.mjs");
  const shed = { id: "shedder/the-shed", slug: "the-shed", by: "shedder", household: "shedder", kind: "sited", tier: "market", at: { x: 990, y: 0 }, extent: { w: 40, h: 20 }, date: "2026-09-01T00:00:00.000Z", claimed_at: CELL_D("01"), body: "s",
    footprints: footprintsFromChain({ chain: [SHED_ORIGIN, SHED_AMEND], originId: "c-shed-0", originSince: CELL_D("01"), current: { at: { x: 990, y: 0 }, extent: { w: 40, h: 20 } } }) };
  const plot = { id: "holder/the-plot", slug: "the-plot", by: "holder", household: "holder", kind: "parcel", tier: "market", at: { x: 1000, y: 0 }, extent: { w: 25, h: 25 }, date: CELL_D("10"), body: "p", consent: { "shedder/the-shed": "opposed" } };
  assert.equal(shed.footprints?.length, 2, "the shed carries its history, so the cells could have been asked");
  const state = engine.fold({ marks: [plot, shed], terrain: { features: [] }, tick: 1, stakes: [] });
  assert.ok(state.marks.some((m) => m.id === "shedder/the-shed"), "the fold ignores the plot's word: the shed came first");
});

test("elderByFirstCover · a parcel on EITHER side keeps the whole-mark answer, whatever the cells would say", () => {
  const always = (grantorFirst) => () => ({ grantorFirst });
  const asked = [];
  const wholeMark = (g, m) => { asked.push([g.id, m.id]); return g.id < m.id; };
  const parcel = { id: "a/plot", kind: "parcel" }, sited = { id: "b/shed", kind: "sited" }, other = { id: "c/mill", kind: "sited" };
  for (const cells of [true, false]) {
    const elder = elderByFirstCover({ firstCoverOrder: always(cells), recordOf: (m) => m, wholeMark });
    assert.equal(elder(parcel, sited), true, "a parcel as the ground: whole-mark");
    assert.equal(elder(sited, parcel), false, "a parcel as the newcomer: whole-mark");
    assert.equal(elder(sited, other), cells, "and two non-parcels take the cells' answer");
  }
  assert.deepEqual(asked, [["a/plot", "b/shed"], ["b/shed", "a/plot"], ["a/plot", "b/shed"], ["b/shed", "a/plot"]], "whole-mark answered every parcel comparison, and only those");
});

// 5f, on the estate and the mill (Bevel's FIX, 16:39Z: "the label and door agree
// with the fold, not merely the helper names"): the label and the inbox, each
// handed `elderByFirstCover` over the engine's own `firstCoverOrder`, say what
// the fold does. FLIP: hand labelMarks `elderByFirstLaid` instead → the label
// files the estate over the mill, and the first assertion reds.
test("5f · on an EXPANSION the label, the inbox and the fold agree: the estate awaits the mill's household, the mill awaits nothing of the estate's", async () => {
  const { labelMarks } = await import("../src/world-settlement.mjs");
  const { pathToFileURL } = await import("node:url");
  const consent = await import(pathToFileURL(join(cellRepo, "tools", "consent.mjs")).href);
  const engine = await import(pathToFileURL(join(cellRepo, "tools", "marks-fold.mjs")).href);
  const { footprintsFromChain } = await import("../world2/tools/mark-render.mjs");
  const estate = { id: "east/the-estate", by: "east", kind: "sited", tier: "market", at: { x: 50, y: 0 }, extent: { w: 200, h: 100 }, date: CELL_D("20"), published: true };
  const mill = { id: "miller/the-mill", by: "miller", kind: "sited", tier: "market", at: { x: 120, y: 0 }, extent: { w: 40, h: 40 }, date: CELL_D("15"), published: true };
  const facts = new Map([
    [estate.id, { ...estate, claimed_at: CELL_D("01"), footprints: footprintsFromChain({ chain: [ESTATE_ORIGIN, ESTATE_AMEND], originId: "c-estate-0", originSince: CELL_D("01"), current: estate }) }],
    [mill.id, { ...mill, claimed_at: CELL_D("15") }],
  ]);
  const elder = elderByFirstCover({ firstCoverOrder: consent.firstCoverOrder, recordOf: (m) => facts.get(m.id) ?? m,
    wholeMark: elderByFirstLaid(new Map([[estate.id, CELL_D("01")], [mill.id, CELL_D("15")]])) });
  const hh = { east: "hh:east", miller: "hh:mill" };
  const ctx = { townWords: new Map(), overlaps, isThing: () => false, elder, householdOf: (h) => hh[h] ?? h };
  const labelled = await labelMarks([estate, mill], ctx);
  const awaits = (id) => (labelled.find((m) => m.id === id)?.awaiting ?? []).filter((w) => w !== TOWN);
  assert.deepEqual(awaits(estate.id), ["hh:mill"], "the label: the estate awaits the mill's household");
  assert.deepEqual(awaits(mill.id), [], "and the mill awaits no one of the estate's");
  assert.deepEqual(candidatesFrom({ mine: [mill], all: [estate, mill], overlaps, householdOf: ctx.householdOf, isThing: ctx.isThing, elder }).map((c) => c.mark), [estate.id], "the inbox offers the mill the estate");
  assert.deepEqual(candidatesFrom({ mine: [estate], all: [estate, mill], overlaps, householdOf: ctx.householdOf, isThing: ctx.isThing, elder }), [], "and offers the estate nothing");
  const rec = (m, extra) => ({ ...facts.get(m.id), slug: m.id.split("/")[1], household: m.by, body: "x", ...extra });
  const state = engine.fold({ marks: [rec(estate), rec(mill, { consent: { [estate.id]: "opposed" } })], terrain: { features: [] }, tick: 1, stakes: [{ holder: "s", mark: mill.id, n: 100, weight: 100, tick: 0 }] });
  assert.equal(state.marks.some((m) => m.id === estate.id), false, "and the fold counts the mill's word");
});

// ── 6 · the cutover ─────────────────────────────────────────────────────────
// FLIP: make clearedAtCutover answer false → a mark that stood at the cutover
// awaits the town.

test("6 · a mark whose current version stood at or before the cutover never awaits the town", async () => {
  const versions = versionsFromRows(CLAIMS);
  const cutover = { number: 94, window_id: 11, published_at: null };
  const beta = mark("beta/on-alphas-edge");
  assert.equal(clearedAtCutover(beta, { cutover, versions }), true, "locked in window 10, before S94's window 11");
  assert.deepEqual(awaitingOf(beta, { marks: [], overlaps, townSeat: townSeatOf({ cutover, versions }) }), []);

  const amended = versionsFromRows([...CLAIMS, claim("beta/on-alphas-edge", "c-beta-2", { window_id: 12, at: "2026-09-01T00:00:00Z" })]);
  assert.deepEqual(awaitingOf(beta, { marks: [], overlaps, townSeat: townSeatOf({ cutover, versions: amended }) }),
    [{ who: TOWN, ground: [] }], "an amendment after the cutover starts awaiting the town");
  assert.deepEqual(awaitingOf(beta, { marks: [], overlaps, townSeat: townSeatOf({ cutover: null, versions }) }),
    [{ who: TOWN, ground: [] }], "unset means no cutover: every published mark awaits the town");
  assert.deepEqual(awaitingOf({ ...beta, published: false }, { marks: [], overlaps, townSeat: townSeatOf({ cutover: null, versions }) }), [],
    "a sketch is not the town's yet");
  assert.deepEqual(awaitingOf(beta, { marks: [], overlaps, townSeat: townSeatOf({ cutover: null, versions }),
    words: [{ on: beta.id, by: TOWN_SPEAKER, as: "town", stance: "neutral" }] }), [], "the town's word clears it");

  assert.equal(cutoverNumber({}), null);
  assert.equal(cutoverNumber({ TOWN_STANCE_CUTOVER: "S94" }), 94);
  assert.throws(() => cutoverNumber({ TOWN_STANCE_CUTOVER: "next sunday" }), /names no settlement/);
  const read = await readCutover({ env: { TOWN_STANCE_CUTOVER: "S94" }, query: async (_t, p) => (p[0] === 94 ? [{ number: 94, window_id: 11, published_at: null }] : []) });
  assert.deepEqual(read, { number: 94, window_id: 11, published_at: null });
  await assert.rejects(() => readCutover({ env: { TOWN_STANCE_CUTOVER: "S95" }, query: async () => [] }), (e) => e.code === 503);
});

// ── 7 · the fold's input ────────────────────────────────────────────────────

test("7 · townWordsOf is the map world#146's resolveConsent takes: the town's newest word per mark", async () => {
  await speak({ as: "town", on: "beta/on-alphas-edge", stance: "opposed", law: ["the-town/the-unmoved-past"] }, wright);
  // A resident's later word on the same mark, in a word the town also speaks:
  // it must not move the town's.
  await speak({ on: "beta/on-alphas-edge", stance: "neutral" }, alpha);
  await speak({ as: "town", on: "alpha/alphas-parcel", stance: "neutral" }, wright);
  await speak({ as: "town", on: "alpha/alphas-parcel", stance: "opposed", law: ["the-town/the-unmoved-past"] }, wright);
  // The record as the register reads it back (jsonb payloads are objects there).
  const rows = await stanceRows({ acts: pen.rows().map((r) => ({ ...r, payload: JSON.parse(r.payload) })) });
  const words = townWordsOf(rows, { versions: versionsFromRows(CLAIMS) });
  assert.ok(words instanceof Map);
  assert.deepEqual([...words].sort(), [["alpha/alphas-parcel", "opposed"], ["beta/on-alphas-edge", "opposed"]],
    "latest wins per mark; a resident's word is not the town's");
});

// ── a review granted after the seal never reaches back into it (#432 review) ─
// review-rule.mjs locks a held_review claim LATER and keeps its submit window,
// so the window alone would let a grant in W+1 rewrite the asked S(W). The
// seal's own instant decides: a claim counts as locked at the seal only if it
// was decided by then.
test("4c · a review granted after the seal never changes the version the seal saw", () => {
  const rows = [
    { slug: "bo/shed", id: "v1", status: "locked", window_id: 20, submitted_at: "2026-10-01T01:00:00Z", decided_at: "2026-10-01T06:00:00Z" },
    // V2 was submitted in window 21 and held for review at 21's seal (18:00Z);
    // a mind granted it the next morning, and it keeps window 21.
    { slug: "bo/shed", id: "v2", status: "locked", window_id: 21, submitted_at: "2026-10-01T09:00:00Z", decided_at: "2026-10-02T07:00:00Z" },
  ];
  const sealOf21 = "2026-10-01T18:00:00Z";
  assert.equal(versionsFromRows(rows, { window: 21, at: sealOf21 }).get("bo/shed").current.id, "v1",
    "at window 21's seal V2 was still held, so V1 is the version that stood");
  assert.equal(versionsFromRows(rows, { window: 21 }).get("bo/shed").current.id, "v2",
    "(the window alone would have answered V2: the defect this guards)");
  assert.equal(versionsFromRows(rows, { window: 22, at: "2026-10-02T18:00:00Z" }).get("bo/shed").current.id, "v2",
    "and the next seal after the grant sees V2");
  // A seed claim with no decision time falls back to the window rule.
  const seed = [{ slug: "bo/old", id: "s1", status: "locked", window_id: null, submitted_at: null, decided_at: null }];
  assert.equal(versionsFromRows(seed, { window: 21, at: sealOf21 }).get("bo/old").current.id, "s1");
});

test("stancesCountAt: the cutover is a settlement NUMBER; below it nothing counts, at and after it everything standing at the seal does (Darko, 2026-10-09)", async () => {
  const { stancesCountAt } = await import("../src/town-stance.mjs");
  assert.deepEqual(stancesCountAt(11, {}), { counts: false, cutover: null, number: 11, why: "TOWN_STANCE_CUTOVER is not set: before the cutover every mark counts as ratified (R14)" });
  assert.equal(stancesCountAt(11, { TOWN_STANCE_CUTOVER: "S11" }).counts, true, "at the cutover");
  assert.equal(stancesCountAt(12, { TOWN_STANCE_CUTOVER: "S11" }).counts, true, "after it");
  const below = stancesCountAt(10, { TOWN_STANCE_CUTOVER: "S11" });
  assert.equal(below.counts, false, "before it, though the variable is set");
  assert.match(below.why, /^S10 is below the cutover S11/);
  assert.equal(stancesCountAt(null, { TOWN_STANCE_CUTOVER: "S11" }).counts, false, "a number nobody can read is not known to be after it");
  assert.throws(() => stancesCountAt(11, { TOWN_STANCE_CUTOVER: "yes" }), /names no settlement/, "a cutover is a number, never a yes");
});

// ── POS-1057 · the inbox's pair work: overlap first, one read per mark, the words by their mark ──
//
// Why: from w47 a doorstep cost about 2.7 times more (POS-1064's table, 2026-11-17). The stance inbox weighs every mark against
// the house's ground, and POS-571 made the seniority question a cell-by-cell read that was asked before the overlap question, of
// every pair. None of these change an answer; each test holds the answer and the work.
// FLIPS: (a) put `!elder(g, mark)` back before `!overlaps(g, mark)` in awaitingOf → `asked` holds all three marks;
// (b) drop the WeakMap in elderByFirstLaid → `reads` counts a read per comparison, not per mark;
// (c) hand awaitingOf every word again in candidatesFrom → still green (the answer is the same), so (c) is pinned by its two answers only.

test("POS-1057 · seniority is asked only of ground that overlaps, each mark's date is read once, and a word is found by its mark", () => {
  const box = (id, by, x, date) => ({ id, by, kind: "structure", at: { x, y: 0 }, extent: { w: 2, h: 2 }, date });
  const touches = (a, b) => Math.abs(a.at.x - b.at.x) < 2;
  const incoming = box("new/arrival", "new", 0, "2026-11-10");
  const under = box("old/under-it", "old", 1, "2026-09-01");
  const marks = [under, box("far/away", "far", 50, "2026-09-01"), box("far2/away", "far2", 90, "2026-09-01")];

  // (a) overlap first
  const asked = [];
  const elder = (g, m) => { asked.push(g.id); return Date.parse(g.date) < Date.parse(m.date); };
  assert.deepEqual(awaitingOf(incoming, { marks, overlaps: touches, elder }), [{ who: "old", ground: ["old/under-it"] }], "the answer the old order gave");
  assert.deepEqual(asked, ["old/under-it"], "the two marks that touch nothing are never weighed for seniority");

  // (b) one read per mark, however many pairs ask
  let reads = 0;
  const dated = (id, date) => ({ id, get date() { reads += 1; return date; } });
  const a = dated("a/one", "2026-09-01"), b = dated("b/two", "2026-10-01");
  const byDate = elderByFirstLaid(new Map());
  for (let i = 0; i < 5; i += 1) { assert.equal(byDate(a, b), true); assert.equal(byDate(b, a), false); }
  assert.equal(reads, 2, "each mark's date is read once for the life of the comparison");
  assert.equal(byDate({ id: "a/one", date: "2026-11-01" }, b), false, "a fresh object is read fresh: the same id with a later date is the younger one");

  // (c) the words by their mark: a word on another mark clears nothing, a word on this one clears the house
  const ask = (words) => candidatesFrom({ mine: [under], all: [incoming, ...marks], overlaps: touches, words }).map((c) => c.mark);
  assert.deepEqual(ask([]), ["new/arrival"]);
  assert.deepEqual(ask([{ on: "far/away", by: "old", stance: "neutral" }]), ["new/arrival"], "a word spoken on another mark is not a word on this one");
  assert.deepEqual(ask([{ on: "new/arrival", by: "old", stance: "neutral" }]), [], "the house's word on this mark takes it off the list");
});

// ── POS-1057 · the slow half of the stance world is kept until its inputs move ──
//
// Why: Darko, 2026-11-17 09:44 EST: "instead of cell by cell, could we just sacrifice big O space instead of time by having
// everything precomputed? like each settlement it's very clear which marks are new". worldForStances keeps canon's marks and
// the locked claims' fold per office thread, keyed on the published state, the live ids and the store's print of its locked
// claims (their count, newest decision and the sum of their row versions), which it reads on every call.
//
// The stub answers that print the way the store does: any write to a locked row moves it. `laidReads` counts the first-laid
// read, which is the read the memo saves.
// FLIPS, in world-stance.mjs § stanceWorldFor's `is`:
//   (a) drop `k.print === want.print` → the amend locked between settlements is not seen: the mill is offered nothing (red);
//   (b) drop `k.liveKey === want.liveKey` → the new sketch's slug is never asked of the first-laid read: `laidReads` stays (red);
//   (c) answer `slot.built` for any key (drop the whole test) → both of the above red;
// and in § worldForStances: (d) drop `canonMark &&` from the record cache's set → a live claim's record would outlive its read
//   (not reachable by a test here: a WeakMap keyed on a fresh object is never found again; kept as a note, not a pin).

test("POS-1057 · the stance world's slow half is kept between reads, equals a fresh build, and a claim locked between settlements is seen on the very next read", async () => {
  __forgetStanceWorldForTest();
  let writes = 100, laidReads = 0, printReads = 0, printAnswers = true;
  __setStancePoolForTest({
    async query(text, params = []) {
      if (/sum\(xmin::text::bigint\)/.test(text)) {
        printReads += 1;
        if (!printAnswers) throw new Error("this store cannot say");
        return { rows: [{ n: FIRST.filter((c) => c.status === "locked").length, newest: null, writes: String(writes) }] };
      }
      if (/WHERE slug = ANY\(\$1\) AND status = 'locked'\s*$/.test(text)) laidReads += 1;
      return stancePool.query(text, params);
    },
    async end() {},
  });
  const storeWrites = (rows) => { FIRST = rows; writes += 1; };   // a write to a locked row moves the print, as xmin does
  const whole = async (key) => { const i = await stanceInbox(cellRepo, key); return JSON.stringify({ candidates: i.candidates, standing: i.standing, mine: i.mine, scope: i.scope }); };
  try {
    // KEPT: two houses read one world, and the first-laid read ran once; the print is read every time
    storeWrites([ESTATE_ORIGIN, MILL_CLAIM]);
    CLAIMS = [claim("east/the-estate", "c-estate-0"), claim("miller/the-mill", "c-mill-0")];
    assert.deepEqual(await offered(east), ["miller/the-mill"], "no history yet: the estate, dated 08-01 as a whole, is offered the mill");
    assert.deepEqual(await offered(miller), []);
    assert.equal(laidReads, 1, "the second house's read reused the first's fold");
    assert.equal(printReads, 2, "and each read asked the store whether its locked claims had moved");

    // A CLAIM LOCKED BETWEEN SETTLEMENTS: the estate's amend locks now, and the very next read sees it
    storeWrites([ESTATE_ORIGIN, ESTATE_AMEND, MILL_CLAIM]);
    CLAIMS = [claim("east/the-estate", "c-estate-1"), claim("miller/the-mill", "c-mill-0")];
    assert.deepEqual(await offered(miller), ["east/the-estate"], "the mill was first on the cells the amend added");
    assert.deepEqual(await offered(east), [], "and the estate has no word on the mill there");
    assert.equal(laidReads, 2, "one more fold, for the moved print");

    // EQUAL TO A FRESH BUILD: the kept answer, then the same read with nothing kept
    const keptAnswers = [await whole(miller), await whole(east), await whole(barner)];
    assert.equal(laidReads, 2, "all three were kept reads");
    __forgetStanceWorldForTest();
    assert.deepEqual([await whole(miller), await whole(east), await whole(barner)], keptAnswers, "byte for byte what a fresh build answers");

    // READS THAT ARRIVE TOGETHER share one build
    __forgetStanceWorldForTest();
    const before = laidReads;
    assert.deepEqual(await Promise.all([offered(miller), offered(east), offered(barner)]), [["east/the-estate"], [], []]);
    assert.equal(laidReads, before + 1, "three reads at once, one fold");

    // A NEW SKETCH's slug is asked of the first-laid read: the live ids are part of the key
    const sketchAt = laidReads;
    LIVE = [{ slug: "walker/a-new-hut", claimant: "walker", status: "draft", at: { x: 125, y: 0 }, extent: { w: 10, h: 10 }, kind: "sited", date: "2026-11-17T00:00:00.000Z", declared_by: "walker" }];
    assert.ok((await offered(miller)).includes("walker/a-new-hut"), "the sketch on the mill's ground is offered to the mill at once (the-late-welcome)");
    assert.equal(laidReads, sketchAt + 1, "and the fold was built for the slugs that now include it");
    LIVE = [];

    // A STORE THAT CANNOT SAY gets no memo: every read builds, and answers the same
    printAnswers = false;
    const unsure = laidReads;
    assert.deepEqual(await offered(miller), ["east/the-estate"]);
    assert.deepEqual(await offered(miller), ["east/the-estate"]);
    assert.equal(laidReads, unsure + 2, "nothing is kept when the store's print cannot be read");
  } finally {
    LIVE = [];
    __forgetStanceWorldForTest();
  }
});

// ── 8 · POS-1136 · the town's opposed removes the mark, a parcel included, and says so ────────────────────────
//
// Darko, 2026-11-18 14:53 EST: "the town declaring opposed to something should remove it, even parcels". Wright, 20:38Z: "stamps
// staked on a town-opposed mark go back to each staker when it leaves, the owner included. Nobody loses stamps because the town
// removed a mark." The act's answer, its preview and the row it writes SAY that; the fold that does it and the return of the stamps are
// the World's (WLD-201): this door computes, moves and refunds nothing.
// FLIP: put the old "an opposed mark with open stakes stands until they unwind" back in declareTownStance → 8a goes red.
// FLIP: let the preview fall through to writeStanceAct → 8b's no-write assertions go red.

const OPPOSED_WORDS = /the mark leaves at the next settlement, a parcel included, and any stamps staked on it go back to each staker, the owner included$/;
const OPPED = { as: "town", stance: "opposed", law: ["the-town/the-unmoved-past"] };

test("8a · an opposed town word says the mark leaves at the next settlement, a parcel included, and the staked stamps go back to each staker, the owner included", async () => {
  for (const [what, on] of [["an ordinary mark", "beta/on-alphas-edge"], ["a parcel", "alpha/alphas-parcel"]]) {
    const r = await speak({ ...OPPED, on, ...{} }, wright);
    assert.equal(r.stance, "opposed", what);
    assert.match(r.effect, OPPOSED_WORDS, `${what}: the answer`);
    assert.equal(r.effect, townOpposedEffect("the-town/the-unmoved-past"), `${what}: one sentence, built in one place`);
    assert.doesNotMatch(r.effect, /stands until|unwind|open stakes/, `${what}: the old exception is gone`);
    const row = written().at(-1);
    assert.equal(row.object, on);
    assert.equal(row.effect, r.effect, `${what}: the record says what the answer says`);
  }
  // the neutral word, the resident's words, and the cited law are untouched
  const n = await speak({ as: "town", on: "beta/on-alphas-edge", stance: "neutral" }, wright);
  assert.match(n.effect, /clears "awaiting the town" and confers nothing/);
  const own = await speak({ on: "beta/on-alphas-edge", stance: "opposed" }, alpha);
  assert.equal(own.stance, "opposed", "a resident's opposed is still a resident's word");
  assert.ok(!("effect" in own) || !OPPOSED_WORDS.test(own.effect ?? ""), "and does not carry the town's meaning");
});

test("8b · preview: true runs every town judgment, answers the same effect, and appends NOTHING", async () => {
  for (const [what, on] of [["an ordinary mark", "beta/on-alphas-edge"], ["a parcel", "alpha/alphas-parcel"]]) {
    const before = written().length;
    const p = await speak({ ...OPPED, on, preview: true }, wright);
    assert.equal(p.preview, true, what);
    assert.equal(p.would, "declare");
    assert.deepEqual([p.on, p.stance, p.as, p.by, p.household, p.hand], [on, "opposed", "town", TOWN_SPEAKER, TOWN, "wright"], `${what}: who and what`);
    assert.match(p.effect, OPPOSED_WORDS, `${what}: the preview says the ruled meaning`);
    assert.deepEqual(p.law, [{ law: "the-town/the-unmoved-past", law_text: UNMOVED }], "the law is judged and shown verbatim");
    assert.equal(p.law_sha, MAIN_SHA);
    assert.ok(!("seq" in p) && !("crossing" in p), "no act was made, so there is no seq");
    assert.match(p.nothing_written, /no act appended/);
    assert.equal(written().length, before, `${what}: nothing was appended`);
    // the real act then says exactly what its preview said
    const real = await speak({ ...OPPED, on }, wright);
    assert.equal(real.effect, p.effect, `${what}: the preview and the act answer the same effect`);
    assert.equal(written().length, before + 1, "and the act writes one row");
  }
  // a preview of a word that would replace another says so
  await speak({ as: "town", on: "beta/on-alphas-edge", stance: "neutral" }, wright);
  const p2 = await speak({ ...OPPED, on: "beta/on-alphas-edge", preview: true }, wright);
  assert.equal(p2.would_supersede?.stance, "neutral");
  // a neutral preview says the neutral effect
  const pn = await speak({ as: "town", on: "beta/on-alphas-edge", stance: "neutral", preview: true }, wright);
  assert.match(pn.effect, /clears "awaiting the town" and confers nothing/);
});

test("8c · a preview passes the same refusals as the act, and writes nothing on any of them", async () => {
  const before = written().length;
  const refuses = (args, key, code, re) => assert.rejects(() => speak({ ...args, preview: true }, key), (e) => { assert.equal(e.code, code); if (re) assert.match(e.defect, re); return true; });
  await refuses({ as: "town", on: "beta/on-alphas-edge", stance: "opposed", law: ["the-town/the-unmoved-past"] }, beta, 403, /only the town's hands/);
  await refuses({ as: "town", on: "beta/on-alphas-edge", stance: "opposed" }, wright, 422, /cites the law it applies/);
  await refuses({ as: "town", on: "beta/on-alphas-edge", stance: "opposed", law: ["the-town/a-market-stall"] }, wright, 422, /is not law/);
  await refuses({ as: "town", on: "beta/on-alphas-edge", stance: "welcomed", law: ["the-town/the-unmoved-past"] }, wright, 422, /adoption, and it is reserved/);
  await refuses({ as: "town", on: "nobody/no-such-mark", stance: "opposed", law: ["the-town/the-unmoved-past"] }, wright, 404, /no published mark/);
  await refuses({ as: "town", on: "", stance: "opposed", law: ["the-town/the-unmoved-past"] }, wright, 422, /which mark/);
  assert.equal(written().length, before, "no refusal left a row, and no preview made one");
});

test("8d · the flag is never accepted and dropped: a resident's stance and a list refuse a preview by name, a non-boolean refuses, false writes as ever", async () => {
  const before = written().length;
  await assert.rejects(() => speak({ on: "beta/on-alphas-edge", stance: "opposed", preview: true }, alpha), (e) => e.code === 422 && /a preview is the town's word on one mark/.test(e.defect),
    "a resident's stance is not previewed, so it never writes under a flag that says it will not");
  await assert.rejects(() => speak({ on: "beta/on-alphas-edge", stance: "neutral", preview: true }, alpha), (e) => e.code === 422);
  await assert.rejects(() => speak({ ...OPPED, on: ["beta/on-alphas-edge", "alpha/alphas-parcel"], preview: true }, wright), (e) => e.code === 422 && /a list of marks/.test(e.hint),
    "nor a list, the town's included");
  for (const bad of ["true", "yes", 1, 0, {}, [], null]) // null too: a generated call that sends it for an unset field must not become a write
    await assert.rejects(() => speak({ ...OPPED, on: "beta/on-alphas-edge", preview: bad }, wright), (e) => e.code === 422 && /preview is true or false/.test(e.defect), `preview ${JSON.stringify(bad)}`);
  assert.equal(written().length, before, "none of them wrote");
  // false and absent write normally, resident and town alike
  const a = await speak({ ...OPPED, on: "beta/on-alphas-edge", preview: false }, wright);
  assert.equal(a.stance, "opposed");
  const b = await speak({ on: "beta/on-alphas-edge", stance: "neutral", preview: false }, alpha);
  assert.equal(b.stance, "neutral");
  const l = await speak({ ...OPPED, on: ["beta/on-alphas-edge", "alpha/alphas-parcel"] }, wright);
  assert.equal(l.landed, 2, "a list of the town's words still writes each");
  assert.equal(written().length, before + 4);
  assert.ok(written().filter((r) => r.payload.as === "town" && r.payload.stance === "opposed").every((r) => OPPOSED_WORDS.test(r.effect)), "every written opposed row carries the ruled meaning");
});

test("8e · the door's schema takes preview as a boolean, and no agent-facing text still says an opposed mark stands while stakes are open", () => {
  const tool = STANCE_TOOLS[0];
  assert.equal(tool.inputSchema.properties.preview.type, "boolean");
  assert.equal(validateArgs(tool, { on: "beta/on-alphas-edge", stance: "opposed", as: "town", preview: true }), null, "the shared grammar accepts the flag at every door");
  assert.match(validateArgs(tool, { on: "beta/on-alphas-edge", stance: "opposed", preview: "true" })?.defect ?? "", /should be a boolean/);
  const text = JSON.stringify(tool);
  assert.doesNotMatch(text, /stands until|until they unwind|open stakes/);
  assert.match(text, /A TOWN OPPOSED REMOVES THE MARK, A PARCEL INCLUDED: it leaves at the next settlement, and any stamps staked on it go back to each staker, the owner included/);
  assert.match(tool.inputSchema.properties.stance.description, /town's opposed removes the mark at the next settlement, a parcel included/);
  // the connector's abridged index keeps the town hands' fields off it (the byte budget; household-apex.mjs § OFF_INDEX): preview joins as and law there
  const idx = capabilityIndex({}).find((a) => a.act === ACTION_STANCE);
  assert.deepEqual(Object.keys(idx.fields), ["on", "stance", "handle"], "the index row is unchanged; the card, REST and MCP schema carry preview");
});

test("while a mark is posted, a word is filed on the posted claim, not on a newer private change", () => {
  const posted = { slug: "beta/a-bench", id: "posted", status: "pending", submitted_at: "2026-12-30T01:00:00Z" };
  const change = { slug: "beta/a-bench", id: "private", status: "draft", submitted_at: "2026-12-30T02:00:00Z" };
  const current = (...rows) => versionsFromRows(rows).get("beta/a-bench").current.id;
  assert.equal(current(posted, change), "posted");
  assert.equal(current(change, posted), "posted", "whichever row comes first");
  assert.equal(current(change), "private", "a draft alone is its own current version, as before");
  assert.equal(current({ ...posted, status: "locked", decided_at: "2026-12-30T12:00:00Z" }, change), "posted", "and what stands is current, as before");
});
