// mark-receipt.test.mjs — the canon receipt, in every tense the record has.
//
// THE PROMISE UNDER TEST, verbatim, from the town's bulletin entry `the-world`:
//
//   "If your mark does not ride a crossing, the reason is knowable — held,
//    contested, unbacked, or malformed — and the door will tell you which."
//
// and the plan of record's own rule for this lane: "'No mark' is only for a
// mark the record never saw. A withdrawn mark, an unindexed-but-published mark,
// and a never-was are three states and get three sentences."
//
// The derivation is PURE over records, so every tense below is built by hand —
// no settlement, no candle, no clone, no Postgres. That is deliberate:
// `receiptFrom` IS the decision about what a resident is told, and a test that
// could only reach it through a live store would be asserting the store.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";

import { receiptFrom, causeOf, checkNameOf, CAUSE_WORDS, RECEIPT_CLOCK, settlementThatCarried } from "../src/mark-receipt.mjs";

const ID = "wright/the-flip-day-plumb-line";
const S59 = { s: 59, sha: "5c2321aef89e65ac946b5d3b1dc4073da8af5f12", at: "2026-09-06T05:45:00Z" };
const CANON = { id: ID, by: "wright", kind: "thing", body: "a plumb line", at: { x: 1, y: 2 } };
const claim = (over = {}) => ({
  id: "c-1", slug: ID, class: "mark", claimant: "wright", household: "gh:67605380",
  status: "pending", window_id: 174, submitted_at: "2026-09-05T19:13:13Z",
  decided_at: null, refusal_check: null, stake: 1, supersedes: null, ...over,
});

// ── the walk's own mark, in the tense that produced the stopper ─────────────

test("#2526's shape: staked, on the docket, canon does not hold it — PENDING, not 'no mark'", () => {
  const r = receiptFrom({ id: ID, canon: null, claims: [claim()], settlement: S59 });
  assert.equal(r.status, "pending");
  assert.equal(r.window, 174, "the candle's window, and it is labelled as the candle's");
  assert.match(r.says, /pending at candle 174/);
  assert.match(r.says, /2026-09-05T19:13:13Z/, "a resident is told WHEN it went forward");
  assert.deepEqual(r.sources, ["claims"], "the receipt names the record that answered");
});

// POS-1947/7: "it rides when that candle closes" promised a ride the close does not give, and named no time. TRUE INSTEAD: the
// candle's own recorded close, what the clearing can rule, and that only a locked mark reaches the world; no time derived from a number.
test("POS-1947/7 · pending says when its candle closes, from the candle's own row, and that the ruling may refuse it", () => {
  const open = receiptFrom({ id: ID, canon: null, claims: [claim()], settlement: S59, candle: { id: 174, closes_at: "2026-09-06T18:00:00.000Z", status: "open" } });
  assert.equal(open.says, "pending at candle 174 — staked and on the public docket since 2026-09-05T19:13:13Z; candle 174 closes at 2026-09-06T18:00:00Z; "
    + "then the candle's clearing rules on it: it locks, or it is refused by name (contested, unbacked, malformed …), or it is held for a mind's review; only a locked mark reaches the world, at the settlement that carries that candle");
  assert.doesNotMatch(open.says, /it rides when/);
  const clearing = receiptFrom({ id: ID, canon: null, claims: [claim()], candle: { id: 174, closes_at: new Date("2026-09-06T18:00:00Z"), status: "clearing" } });
  assert.match(clearing.says, /candle 174 closed at 2026-09-06T18:00:00Z and its clearing has not ruled on this claim yet/);
  // unread: no time is made up from the window, crossing or settlement numbers
  const unread = receiptFrom({ id: ID, canon: null, claims: [claim()], settlement: S59 });
  assert.match(unread.says, /it is decided when candle 174 closes \(the candle's close time was not read here\)/);
  assert.doesNotMatch(unread.says, /clos(es|ed) at/, "no close time without the candle's row");
  assert.doesNotMatch(unread.says, /0?6:00|18:00|00:00|12:00/, "nor one worked out from a clock");
  assert.equal(unread.clock, RECEIPT_CLOCK, "the three clocks stay told apart on every answer");
});

test("the refusal the bulletin promised: refused@window, with the cause in the bulletin's own five words", () => {
  const r = receiptFrom({
    id: ID, canon: null, settlement: S59,
    claims: [claim({ status: "refused", refusal_check: "escrow", decided_at: "2026-09-06T17:45:00Z" })],
  });
  assert.equal(r.status, "refused");
  assert.equal(r.cause, "unbacked");
  assert.ok(CAUSE_WORDS.includes(r.cause), "the cause must be one of the five the bulletin published");
  assert.equal(r.cause_row, 'claims.refusal_check = "escrow"', "and it names the row it came from");
  assert.match(r.says, /refused at candle 174 — unbacked/);
});

test("AN UNMAPPED CHECK IS NOT 'malformed' — the receipt says it has no word yet, and names the row", () => {
  const r = receiptFrom({
    id: ID, canon: null, settlement: S59,
    claims: [claim({ status: "refused", refusal_check: "some-check-nobody-classified" })],
  });
  assert.equal(r.status, "refused");
  assert.equal(r.cause, null, "guessing one of five promised words is keeping the promise in appearance only");
  assert.equal(r.cause_row, 'claims.refusal_check = "some-check-nobody-classified"');
  assert.match(r.says, /no word in the bulletin's five yet/);
});

test("held_review is 'held' — a mind rules on it; it did not ride and it was not refused", () => {
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({ status: "held_review" })] });
  assert.equal(r.status, "held_review");
  assert.equal(r.cause, "held");
});

test("locked: the candle ruled for it, and the receipt does not pretend it is on the world yet", () => {
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({ status: "locked" })] });
  assert.equal(r.status, "locked");
  assert.match(r.says, /it reaches the world at the settlement that carries that candle/);
});

// ── A CANDLE A SETTLEMENT HAS CLOSED (Wright, on office #539) ───────────────
//
// A swept mark keeps a locked claim as its newest row. Once a settlement has
// closed that candle, "it reaches the world at the settlement that carries that
// candle" is about the past. THE FLIP: drop the `closed` branch and the first
// two of these red.

test("locked at a candle a settlement has closed, and carried: past tense, names the settlement, says it is gone", () => {
  const r = receiptFrom({ id: ID, canon: null, published_at: S59, settlement: S59, settled_window: 180,
    claims: [claim({ status: "locked", window_id: 174 })] });
  assert.equal(r.status, "locked");
  assert.match(r.says, /^locked at candle 174 and carried to the world at S59 \(5c2321ae\), but the world does not hold it now: /);
  assert.match(r.says, /by a withdrawal or by the sweep/);
  assert.doesNotMatch(r.says, /it reaches the world/, "no promise about a settlement that already ran");
  assert.equal(r.settlement_sha, S59.sha);
});

test("locked at a candle a settlement has closed, with no carried row: says so, and invents no S-number", () => {
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, settled_window: 174,
    claims: [claim({ status: "locked", window_id: 174 })] });
  assert.match(r.says, /^locked at candle 174, and a settlement has closed that candle since, but the world does not hold this mark now: /);
  assert.doesNotMatch(r.says, /carried to the world at S/);
  assert.doesNotMatch(r.says, /it reaches the world/);
});

test("locked at a candle no settlement has closed yet, or with no settled window to read: the sentence is unchanged", () => {
  for (const settled_window of [173, null, undefined]) {
    const r = receiptFrom({ id: ID, canon: null, settlement: S59, settled_window,
      claims: [claim({ status: "locked", window_id: 174 })] });
    assert.match(r.says, /it reaches the world at the settlement that carries that candle/, String(settled_window));
  }
});

// ── the three absences, three sentences (walk #7 item 4) ────────────────────

test("PUBLISHED names the settlement that carried it, by number AND sha", () => {
  const r = receiptFrom({ id: ID, canon: CANON, published_at: S59, settlement: S59, claims: [] });
  assert.equal(r.status, "published");
  assert.equal(r.settlement_sha, S59.sha);
  assert.deepEqual(r.crossing, S59);
  assert.match(r.says, /published at S59 \(5c2321ae\)/);
});

test("published but the tags cannot say WHICH settlement — it says that, and invents no S-number", () => {
  const r = receiptFrom({ id: ID, canon: CANON, published_at: null, settlement: null, claims: [] });
  assert.equal(r.status, "published");
  assert.equal(r.settlement_sha, null);
  assert.match(r.says, /which settlement carried it could not be read from the tags/);
  assert.doesNotMatch(r.says, /S\d/, "an invented S-number is worse than an absent one");
});

test("WITHDRAWN, still standing: canon holds it and the resident has declared the removal", () => {
  const r = receiptFrom({ id: ID, canon: CANON, published_at: S59, settlement: S59, claims: [], withdrawn: true });
  assert.equal(r.status, "published");
  assert.match(r.withdrawal_standing, /it stands in the world until a crossing carries the removal/);
});

test("WITHDRAWN, nothing left standing — its own sentence, not 'no mark'", () => {
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [], withdrawn: true });
  assert.equal(r.status, "withdrawn");
  assert.match(r.says, /you let this one go/);
});

test("DRAFT: private, and the receipt says what would put it forward", () => {
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({ status: "draft", window_id: 174 })] });
  assert.equal(r.status, "draft");
  assert.match(r.says, /not the town's canon: it stands on no docket and lives only in your own reading of the world/);
  assert.match(r.says, /Staking it is what puts it forward/);
});

test("a sketchbook-only mark (no claim row at all) is also a draft — the pre-flag half still answers", () => {
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [], sketchbook: { id: ID, status: "added" } });
  assert.equal(r.status, "draft");
  assert.ok(r.sources.includes("sketchbook"));
});

test("NEVER-WAS is the only case that may say the record holds no such mark", () => {
  const r = receiptFrom({ id: "nobody/a-thing-that-was-not", canon: null, settlement: S59, claims: [] });
  assert.equal(r.status, "never-was");
  assert.match(r.says, /no canon entry, no claim on the docket, and nothing in your own compose space/);
});

// ── the disclosure: an unreadable docket is never an empty one ──────────────

test("claims: null and claims: [] are DIFFERENT — an unreadable store discloses instead of answering 'never-was'", () => {
  const readable = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [] });
  const unreadable = receiptFrom({ id: ID, canon: null, settlement: S59, claims: null });

  assert.equal(readable.status, "never-was");
  assert.equal(readable.docket, undefined, "a store that answered has nothing to disclose");

  assert.equal(unreadable.status, "never-was");
  assert.equal(unreadable.docket.readable, false);
  assert.match(unreadable.docket.reason, /a claim standing on the docket would not appear in it/);
  assert.match(unreadable.says, /the docket could not be read/,
    "the law is the-town/the-disclosure — refuse or disclose absent inputs; never quietly substitute");
});

// ── the clock, named on every answer (R4) ──────────────────────────────────

test("EVERY receipt names its clock, and the word 'crossing' here is the SETTLEMENT's", () => {
  for (const records of [
    { id: ID, canon: CANON, published_at: S59, settlement: S59, claims: [] },
    { id: ID, canon: null, settlement: S59, claims: [claim()] },
    { id: ID, canon: null, settlement: S59, claims: [] },
    { id: ID, canon: null, settlement: S59, claims: null },
  ]) {
    const r = receiptFrom(records);
    assert.equal(r.clock, RECEIPT_CLOCK, "a receipt that did not name its clock is the R4 finding, shipped");
    assert.match(r.clock, /SETTLEMENT epoch/);
    assert.match(r.clock, /not the ferry's 00:00\/12:00Z crossing/);
  }
});

test("`window` is the candle's and `crossing` is the settlement's — the two are never the same field", () => {
  const r = receiptFrom({ id: ID, canon: CANON, published_at: S59, settlement: S59, claims: [claim({ status: "locked" })] });
  assert.equal(r.window, 174, "the candle's window rides `window`");
  assert.equal(r.crossing.s, 59, "the settlement epoch rides `crossing`");
  assert.notEqual(r.window, r.crossing.s);
});

// ── the field nothing records ──────────────────────────────────────────────

test("site_pin is null and stays null — nothing in the office records what the site is pinned to", () => {
  const r = receiptFrom({ id: ID, canon: CANON, published_at: S59, settlement: S59, claims: [] });
  assert.equal(r.site_pin, null,
    "a FINDING, not a schema change: either the site publishes its pin at a door the office can read, or the field leaves the shape");
});

// ── latest-wins over the row history ───────────────────────────────────────

test("the NEWEST row decides the tense; the older ones are its history, never an average", () => {
  const rows = [
    claim({ id: "c-2", status: "refused", refusal_check: "geometry", submitted_at: "2026-09-06T02:00:00Z" }),
    claim({ id: "c-1", status: "draft", submitted_at: "2026-09-05T19:13:13Z" }),
  ];
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: rows });
  assert.equal(r.status, "refused");
  assert.equal(r.cause, "malformed");
});

// ── the map itself ─────────────────────────────────────────────────────────

test("causeOf maps every check it knows into the bulletin's five, and nothing else", () => {
  assert.deepEqual(causeOf("collision"), { cause: "contested", cause_row: 'claims.refusal_check = "collision"' });
  assert.equal(causeOf("QUARANTINE").cause, "quarantined", "the map is case-insensitive on the check");
  assert.equal(causeOf("held").cause, "held", "a check already spelled as one of the five passes through");
  assert.deepEqual(causeOf(null), { cause: null, cause_row: null });
  assert.deepEqual(causeOf("  "), { cause: null, cause_row: null });
});

// ── THE STRINGS THE TOWN ACTUALLY WRITES ───────────────────────────────────
//
// The first version of this map was built from the SWEEP's channel names and
// never measured against the CANDLE's writers — so it matched none of the eight
// strings `refusal_check` can actually hold, and every live refusal answered
// `cause: null`. The lane's own charter is "measure the premise first", and the
// premise here was a vocabulary nobody had read.
//
// EVERY WRITER EMITS `<name>: <detail>`. These eight are copied VERBATIM from
// the files that write the column, each row labelled with where it came from, so
// the leg cannot drift into asserting a shape this file invented. One row has
// drifted since: the insufficient-stamps literal below predates the `held` term
// (the writer now emits `staked N, held M, liquid L at town …`). It is left as
// it was because `causeOf` keys on the prefix before the colon, so the detail
// text does not change what the row asserts. The source
// now cites its steps rather than its lines; the step each row below comes from
// (the label strings in the third column keep the line numbers the table was
// written with, and those lines have since moved):
//
//   world2/tools/clearing-job.mjs  step 1 (duplicate), step 2 (superseded),
//                                  step 4 (parcel-overlap), step 5 (counterclaim)
//   world2/tools/escrow-presence.mjs § unbackedStakesAmong  (insufficient-stamps,
//                                  which clearing-job.mjs step 3 calls)
//   world2/tools/review-rule.mjs § main  (review-ruling, refused and granted)
//
// If a writer gains a ninth prefix, this table does not know about it and the
// receipt answers `null` — which is the honest failure and is asserted below.
const REAL_REFUSAL_CHECKS = [
  ["duplicate: a standing mark already carries this slug", "contested", "clearing-job.mjs:131"],
  ["duplicate: a standing mark carries this slug, and this claim supersedes ab12cd34, which is not it", "contested", "clearing-job.mjs:129"],
  ["superseded: a later claim in this candle amends this one", "contested", "clearing-job.mjs:141"],
  ["insufficient-stamps: staked 3, liquid 1 at town 9f2a1b0c", "unbacked", "clearing-job.mjs:158"],
  ['parcel-overlap: standing parcel "k-of-garrison/the-long-field"', "contested", "clearing-job.mjs:176"],
  ["counterclaim: collides with 77 — a mind rules (census D2)", "contested", "clearing-job.mjs:190-191"],
  ["review-ruling: wright refused this contest — the ground was already spoken for", "contested", "review-rule.mjs:247"],
  ["review-ruling: wright granted the-long-field — the elder claim stands", "contested", "review-rule.mjs:248"],
  // ⚑ THE SIXTH WORD, RULED 2026-09-08 (postmark#2594). This answered `null` for
  // one lap — none of the four bulletin words nor `quarantined` is honest about
  // a mark the WORLD has no file for — and the founder then classified it as
  // `unpublished`. It lives in THIS list rather than in a test of its own
  // because this list is "every refusal string the town can write", and an
  // exception kept somewhere else is an exception nobody re-reads. THE TOWN HALF
  // IS STILL OWED: the bulletin's published sentence lists four.
  ["canon-absent: lupi/the-drift-room @ 91536f76", "unpublished", "falsifier-canon-locks.mjs (the nightly read; no candle step writes it) / canon-register.mjs"],
  // ⚑ THE TWO #2594 CHECKS — escrow at the candle, canon on the nightly read —
  // ANSWER DIFFERENT WORDS, ON PURPOSE. `canon-absent`
  // says the world has no file yet; `escrow-absent` says the world's own sweep
  // would refuse it for want of a stake ("commons needs escrow > 0"). A resident
  // told `unpublished` waits; a resident told `unbacked` stakes. Collapsing them
  // to one word would cost the reader the only thing the difference is for.
  ["escrow-absent: lupi/the-drift-room @ 723005e5", "unbacked", "clearing-job.mjs step 5.5 / escrow-presence.mjs"],
  // ⚑ RULED 2026-10-08 (POS-356): a claim refused alone because the store would not file it.
  ["unfileable: no such household stands in the town for gabo: the town's roll does not name gabo, so this mark had no household to stand in. Nothing else waited on it. Once your house is on the roll, put the mark forward again.", "quarantined", "clearing-job.mjs step 5.4 / materialize.mjs § noHouseCheck"],
  ["unfileable: another mark already carries the name cleo/a-lamp-2, so this one could not be filed under it. Nothing else waited on it. (store: marks_slug_key)", "quarantined", "materialize.mjs § unfileableCheckOf (step 6)"],
  ["unfileable: the move of rei/the-district couldn't carry rei/the-lamp: rei/the-lamp is a sited mark with no place, so it could not be filed. (store: sited_marks_have_a_where)", "quarantined", "clearing-job.mjs step 6.1 (the move as one unit)"],
  // POS-692, PROPOSED for Darko: a candy whose record names no proved set-down. The first is
  // amia-semper's four at S118, verbatim; the second is a named act that does not prove.
  ["dropped-unit-unproven: no act", "malformed", "clearing-job.mjs step 5.45 / drop-provenance.mjs (no act named)"],
  ["dropped-unit-unproven: act 9223372036854775807", "malformed", "drop-provenance.mjs (an act named, unproved)"],
];

test("a candy refused for its set-down reads a word, never the blank cause (POS-692, amia-semper's four)", () => {
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({ status: "refused", refusal_check: "dropped-unit-unproven: no act" })] });
  assert.equal(r.cause, "malformed");
  assert.match(r.says, /refused at candle 174 — malformed/);
  assert.doesNotMatch(r.says, /no word in the bulletin's five/);
  // and the way that works rides beside the word: candy is made by its kind (Darko 2026-10-19)
  assert.match(r.next, /made by its kind/);
  assert.ok(r.says.endsWith(`: ${r.next}`), r.says);
  assert.equal(causeOf("collision").next, undefined, "a check with no next step carries none");
});

test("EVERY refusal string the town can write gets the word this map decided for it", () => {
  const misses = [];
  for (const [raw, expected, where] of REAL_REFUSAL_CHECKS) {
    const { cause, cause_row } = causeOf(raw);
    if (cause !== expected) misses.push(`${where} → ${JSON.stringify(raw.slice(0, 48))} gave ${JSON.stringify(cause)}, wanted ${JSON.stringify(expected)}`);
    assert.equal(cause_row, `claims.refusal_check = ${JSON.stringify(raw)}`,
      "the whole stored row rides beside the word, so a reader can go check the translation");
  }
  assert.deepEqual(misses, [],
    `${misses.length} of ${REAL_REFUSAL_CHECKS.length} real refusal strings do not map — a promise kept in appearance only`);
});

test("the detail after the colon does not change the word — the PREFIX is the check", () => {
  // Every one of these is `insufficient-stamps` with different arithmetic in it.
  for (const detail of ["staked 3, liquid 1 at town 9f2a1b0c", "staked 1, liquid 0 at town ?", ""]) {
    assert.equal(causeOf(`insufficient-stamps:${detail ? " " + detail : ""}`).cause, "unbacked");
  }
});

test("A CHECK NOBODY HAS CLASSIFIED STILL ANSWERS NULL — the discipline that saved this map", () => {
  for (const invented of [
    "a-check-that-does-not-exist: with a detail",
    "a-check-that-does-not-exist",
    "notaprefix",
  ]) {
    const { cause, cause_row } = causeOf(invented);
    assert.equal(cause, null, "guessing one of five promised words for an unclassified refusal is worse than an absent one");
    assert.equal(cause_row, `claims.refusal_check = ${JSON.stringify(invented)}`);
  }
});

test("a colon inside the DETAIL cannot be read as the check — the split is on the FIRST colon", () => {
  assert.equal(causeOf("review-ruling: wright refused this: it collides").cause, "contested");
});

// ── ONE WORD, ONE STATE (repair 8) ─────────────────────────────────────────
//
// `review-ruling` was mapped to `held` from the WRITER'S NAME — "a mind ruled,
// so: held" — rather than from the STATE that writer leaves the row in.
// `review-rule.mjs:245-248` writes the check ONLY on `refused`; the hold arm
// writes none. So the receipt said "refused at window N — held" on one object,
// while the `held_review` arm defines `held` as "it did not ride and IT WAS NOT
// REFUSED" — the literal opposite. This is the leg that keeps the two apart.

test("a REVIEW refusal and a HELD claim never share a word", () => {
  const refused = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({
    status: "refused", refusal_check: "review-ruling: wright refused this contest — the ground was spoken for" })] });
  const held = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({ status: "held_review" })] });

  assert.equal(refused.cause, "contested", "a mind ruled AGAINST it — the contest is over");
  assert.equal(held.cause, "held", "a mind has not ruled yet");
  assert.notEqual(refused.cause, held.cause,
    "one bulletin word on two opposite states is the defect: a resident told \"refused — held\" concludes a mind is still deciding");
  assert.match(refused.says, /refused at candle 174 — contested/);
  assert.match(held.says, /did not ride and it was not refused/);
});

test("a GRANT to somebody else is contested too — you lost the contest, you were not held", () => {
  const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({
    status: "refused", refusal_check: "review-ruling: wright granted the-long-field — the elder claim stands" })] });
  assert.equal(r.cause, "contested");
  assert.equal(r.cause_row, 'claims.refusal_check = "review-ruling: wright granted the-long-field — the elder claim stands"',
    "and the row still rides beside the word, so a resident can read who ruled and why");
});

test("`held` is now reachable ONLY from held_review — the word names one state", () => {
  // Every mapped check, and the only one that may answer `held` is the status
  // arm. If a future check earns the word, this leg says so out loud rather
  // than letting two states share it again.
  const viaCheck = REAL_REFUSAL_CHECKS.map(([raw]) => causeOf(raw).cause);
  assert.ok(!viaCheck.includes("held"),
    `a refusal_check mapped to "held": ${JSON.stringify(REAL_REFUSAL_CHECKS.filter(([r]) => causeOf(r).cause === "held").map(([r]) => r))}`);
  assert.equal(receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({ status: "held_review" })] }).cause, "held");
});

// ── WHICH SETTLEMENT CARRIED IT — derived, because nothing records it ───────
//
// `WORLD/settlement-publications.json` names which marks are published and, in
// `settlements.mjs`'s own words, "holds neither an index nor a date". So the
// S-number a mark rode is derived from the commit that first added its file and
// the `settlement/S<n>` tags that contain that commit. The fixture below is a
// world repo with three settlements and a mark that landed at the middle one.

const repo = tempDir("postmark-carried-");
after(() => rmSync(repo, { recursive: true, force: true }));
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const put = (p, t) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); };
const commit = (m) => git("-c", "user.name=f", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", m);

put("WORLD/marks/wright/the-terrace/mark.md", "the terrace\n");
git("init", "-q", "-b", "main");
git("add", "-A");
commit("settlement: sweep 1 published");
git("tag", "settlement/S58");

put("WORLD/marks/wright/the-flip-day-plumb-line/mark.md", "a plumb line\n");
git("add", "-A");
commit("settlement: sweep 1 published");
git("tag", "settlement/S59");

put("WORLD/marks/k-of-garrison/a-hand-beside-hers/mark.md", "a hand\n");
git("add", "-A");
commit("settlement: sweep 1 published");
git("tag", "settlement/S60");

test("settlementThatCarried names the FIRST settlement that carried the mark, not the newest", () => {
  const c = settlementThatCarried(repo, "WORLD/marks/wright/the-flip-day-plumb-line/mark.md", { ref: "refs/heads/main" });
  assert.equal(c.s, 59, "S59, S60 and every later tag all CONTAIN the commit — the receipt wants the first");
  assert.equal(c.sha, git("rev-parse", "settlement/S59^{commit}").trim());
});

test("a mark the tags do not carry answers null — never a guessed S-number", () => {
  put("WORLD/marks/wright/an-untagged-thing/mark.md", "after every tag\n");
  git("add", "-A");
  commit("a commit no settlement tag contains");
  assert.equal(settlementThatCarried(repo, "WORLD/marks/wright/an-untagged-thing/mark.md", { ref: "refs/heads/main" }), null);
});

test("a path the repo never held answers null, and does not throw out of a read", () => {
  assert.equal(settlementThatCarried(repo, "WORLD/marks/nobody/never-was/mark.md", { ref: "refs/heads/main" }), null);
  assert.equal(settlementThatCarried(null, "x"), null);
  assert.equal(settlementThatCarried(repo, null), null);
});

// ── THE THREE LIVES A MARK'S FILE CAN HAVE ─────────────────────────────────
//
// Repaired 2026-09-07 on the reviewer's measurement. The first version ran
// `git log --diff-filter=A -1 <ref> -- <path>` and called the answer "the FIRST
// settlement that carried it". `-1` returns the NEWEST add, not the first, and
// without `--follow` a rename reads as an add at the new path. Measured on a
// tagged fixture:
//
//   amended after publication   truth S2 · answered S2   ok
//   withdrawn and re-left       truth S4 · answered S6   WRONG
//   file MOVED                  truth S7 · answered S8   WRONG
//
// The third is the live one: the filing freeze says a mark is written once and
// nothing moves it after, and the-town's own class marks were moved in August —
// so the receipt printed the settlement that MOVED the file as the settlement
// that CARRIED the mark, with a real sha, on a receipt whose whole argument is
// that an invented number is worse than an absent one.
//
// Both flags are needed and each fixes a different case: `--follow` fixes the
// move, oldest-add fixes the re-leave.

const lives = tempDir("postmark-carried-lives-");
after(() => rmSync(lives, { recursive: true, force: true }));
const lgit = (...a) => execFileSync("git", ["-C", lives, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const lput = (p, t) => { const f = join(lives, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); };
const lsettle = (n, msg) => {
  lgit("add", "-A");
  lgit("-c", "user.name=f", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", `settlement: ${msg}`);
  lgit("tag", `settlement/S${n}`);
};
const shaOfS = (n) => lgit("rev-parse", `settlement/S${n}^{commit}`).trim();

const AMENDED = "WORLD/marks/wright/the-amended-thing/mark.md";
const RELEFT = "WORLD/marks/wright/the-re-left-thing/mark.md";
const MOVED_TO = "WORLD/marks/let-there-be-light/the-garden/the-moved-thing/mark.md";
const MOVED_FROM = "WORLD/marks/wright/the-moved-thing/mark.md";

lgit("init", "-q", "-b", "main");
lput("WORLD/README.md", "the world\n");
lsettle(1, "the town begins");

lput(AMENDED, "the first declaration\n");
lsettle(2, "sweep 1 published — the amended thing arrives");          // ← truth for A

lput(AMENDED, "a newer declaration on my own node\n");
lsettle(3, "sweep 0 published — an amend, in place");

lput(RELEFT, "left once\n");
lsettle(4, "sweep 1 published — the re-left thing arrives");          // ← truth for B

rmSync(join(lives, RELEFT));
lsettle(5, "sweep 0 published, 1 withdrawn");

lput(RELEFT, "left again, same slug\n");
lsettle(6, "sweep 1 published — and again");

lput(MOVED_FROM, "a thing on open ground\n");
lsettle(7, "sweep 1 published — the moved thing arrives");            // ← truth for C

mkdirSync(dirname(join(lives, MOVED_TO)), { recursive: true });
lgit("mv", MOVED_FROM, MOVED_TO);
lsettle(8, "operator repair: re-home by geometry");

test("RED CONTROL: the fixture really is three different lives, tagged apart", () => {
  const at = (n, p) => { try { lgit("cat-file", "-e", `settlement/S${n}:${p}`); return true; } catch { return false; } };
  assert.equal(at(2, AMENDED), true, "A must be present from S2");
  assert.equal(at(1, AMENDED), false);
  assert.equal(at(4, RELEFT), true, "B must be present at S4");
  assert.equal(at(5, RELEFT), false, "and GONE at S5 — that is the withdrawal");
  assert.equal(at(6, RELEFT), true, "and back at S6");
  assert.equal(at(7, MOVED_FROM), true, "C must arrive at its ORIGINAL path at S7");
  assert.equal(at(8, MOVED_TO), true, "and stand at the new path at S8");
  assert.equal(at(8, MOVED_FROM), false, "the old path is gone at S8 — that is the move");
});

test("A · a mark AMENDED after publication names the settlement that carried it, not the amend", () => {
  const c = settlementThatCarried(lives, AMENDED, { ref: "refs/heads/main" });
  assert.equal(c.s, 2);
  assert.equal(c.sha, shaOfS(2));
});

test("B · a mark WITHDRAWN and RE-LEFT names the FIRST settlement, not the newest add", () => {
  const c = settlementThatCarried(lives, RELEFT, { ref: "refs/heads/main" });
  assert.equal(c.s, 4, "`-1` answered S6 here — the newest add, not the first");
  assert.equal(c.sha, shaOfS(4));
});

test("C · a mark whose FILE MOVED names the settlement that carried the MARK, not the move", () => {
  const c = settlementThatCarried(lives, MOVED_TO, { ref: "refs/heads/main" });
  assert.equal(c.s, 7, "without --follow the rename read as an add, and the receipt printed S8 with a real sha");
  assert.equal(c.sha, shaOfS(7));
});

// ── TWO MORE LIVES: THE LOOK-ALIKE, AND THE MOVE THAT ALSO EDITS (postmark#3548) ─
//
// `git log --follow` does not only follow renames. It runs copy detection too
// (tree-diff's follow sets find_copies_harder), so a NEW mark whose file is
// mostly the same as an OLDER mark's file reads as a copy of it, and the walk
// continues down the older file's history. On the live record that is
// little-bird/a-second-cold-cup-on-the-long-bench: its file first lands in the
// S97 commit, its body is the first cup's body, and its receipt named S42, the
// settlement that added the FIRST cup.
//
//   a look-alike of an older mark   truth S10 · answered S9   WRONG
//
// The second life here is the guard on the repair. Following exact matches only
// (`-M100%`) would fix the look-alike and break the real moves: the household
// un-nesting commit in the world repo (857dc401) renamed 255 mark files and 99
// of those renames also edited the file. So a move that edits must stay one life.

const TWIN_OLD = "WORLD/marks/wright/the-first-cup/mark.md";
const TWIN_NEW = "WORLD/marks/wright/the-second-cup/mark.md";
const EDITED_FROM = "WORLD/marks/let-there-be-light/the-garden/the-re-homed-thing/mark.md";
const EDITED_TO = "WORLD/marks/wright/the-re-homed-thing/mark.md";
const cupFile = (date, extra = "") =>
  `---\nkind: sited\nby: wright\ndate: ${date}\nat: { x: 176, y: 426.5 }\nextent: { w: 1, h: 1 }\n${extra}---\n\n` +
  "A lidded cup waits cold on the long bench, crooked caramel horn, blue at the rim, gold in the low band, for whoever waits.\n";

lput(TWIN_OLD, cupFile("2026-08-17T01:25:14.888Z"));
lsettle(9, "sweep 1 published — the first cup arrives");

lput(TWIN_NEW, cupFile("2026-10-07T02:45:23.176Z", "class: thing\n"));
lsettle(10, "sweep 1 published — a second cup, same words");           // ← truth for D

lput(EDITED_FROM, "---\nkind: sited\nby: wright\ndate: 2026-09-01T00:00:00.000Z\nat: { x: 4, y: 5 }\nextent: { w: 2, h: 2 }\n---\n\nA thing filed by geometry, before the households were un-nested.\n");
lsettle(11, "sweep 1 published — the re-homed thing arrives");          // ← truth for E

mkdirSync(dirname(join(lives, EDITED_TO)), { recursive: true });
lgit("mv", EDITED_FROM, EDITED_TO);
lput(EDITED_TO, "---\nkind: sited\nby: wright\ndate: 2026-09-01T00:00:00.000Z\nat: { x: 4, y: 5 }\nextent: { w: 2, h: 2 }\nparent: wright/the-garden\n---\n\nA thing filed by geometry, before the households were un-nested.\n");
lsettle(12, "operator repair: un-nest, and write the parent down");

test("RED CONTROL: the look-alike and the edited move are what they say they are", () => {
  const at = (n, p) => { try { lgit("cat-file", "-e", `settlement/S${n}:${p}`); return true; } catch { return false; } };
  assert.equal(at(9, TWIN_OLD), true, "the first cup arrives at S9");
  assert.equal(at(9, TWIN_NEW), false, "the second cup is NOT in S9");
  assert.equal(at(10, TWIN_NEW), true, "it arrives at S10");
  assert.equal(at(10, TWIN_OLD), true, "and the first cup is still standing — nothing was moved");
  // git itself calls the second cup a COPY of the first: that is the whole defect.
  const followed = lgit("log", "--follow", "--name-status", "--format=", "refs/heads/main", "--", TWIN_NEW);
  assert.match(followed, /^C\d+\s+\S*the-first-cup\/mark\.md\s+\S*the-second-cup\/mark\.md$/m, "the fixture must really trip copy detection, or D proves nothing");
  assert.equal(at(11, EDITED_FROM), true, "E arrives at its original path at S11");
  assert.equal(at(12, EDITED_TO), true, "and stands at the new path at S12");
  assert.equal(at(12, EDITED_FROM), false, "the old path is gone at S12");
  assert.notEqual(lgit("rev-parse", `settlement/S11:${EDITED_FROM}`).trim(), lgit("rev-parse", `settlement/S12:${EDITED_TO}`).trim(), "and the move EDITED the file, so an exact-match follow would lose it");
});

test("D · a LOOK-ALIKE of an older mark names its OWN settlement, not the older mark's", () => {
  const c = settlementThatCarried(lives, TWIN_NEW, { ref: "refs/heads/main" });
  assert.equal(c.s, 10, "--follow read the second cup as a copy of the first and answered S9, with a real sha");
  assert.equal(c.sha, shaOfS(10));
  const first = settlementThatCarried(lives, TWIN_OLD, { ref: "refs/heads/main" });
  assert.equal(first.s, 9, "and the older mark still names its own");
});

test("E · a mark MOVED AND EDITED in one commit is still one life", () => {
  const c = settlementThatCarried(lives, EDITED_TO, { ref: "refs/heads/main" });
  assert.equal(c.s, 11, "an exact-match-only follow answers S12 here — the un-nesting, not the arrival");
  assert.equal(c.sha, shaOfS(11));
});

// ── the canon-absent FINDING answers `unpublished`, by ruling (postmark#2594) ─
//
// For one lap this answered null by the guess-nothing rule; Keemin then named
// the word (2026-09-08). Asserted separately from the list above so the DECISION
// is legible and not merely a row that happens to expect a word. Nothing at the
// candle writes this check — the lock-time refusal was withdrawn the same day —
// so the string reaches `causeOf` from the nightly read,
// `falsifier-canon-locks.mjs`. A future reader changing the word to `malformed`
// reds here with the reason in front of them, which is the only thing that stops
// a well-meaning "fix" from making the town keep its promise in appearance only.
//
// THE CAN-FAIL FLIP: change `"canon-absent": "unpublished"` to `"malformed"` in
// CAUSE_OF_CHECK, src/mark-receipt.mjs. Both this test and the list test above go red.
test("canon-absent answers `unpublished`, and it is one of the words the town publishes", () => {
  const raw = "canon-absent: darko/the-second-foundation-stone @ a23a8d17";
  const { cause, cause_row } = causeOf(raw);
  assert.equal(cause, "unpublished",
    "a refusal that has a name must not answer null (Keemin, 2026-09-08)");
  assert.ok(CAUSE_WORDS.includes(cause),
    "the word the door answers must be a word the receipt's own vocabulary carries");
  assert.equal(cause_row, `claims.refusal_check = ${JSON.stringify(raw)}`);
  assert.equal(checkNameOf(raw), "canon-absent");
});

test("the guess-nothing rule is UNTOUCHED for the next unclassified check", () => {
  // The thing the fifth word must not cost: classifying one check is not licence
  // to guess at the next. A ruling named `canon-absent`; nothing named this.
  const { cause, cause_row } = causeOf("some-check-the-founder-has-not-ruled-on: with a detail");
  assert.equal(cause, null);
  assert.equal(cause_row, 'claims.refusal_check = "some-check-the-founder-has-not-ruled-on: with a detail"');
});

// ── THE LAST AMEND (POS-612, ruled by Darko 2026-10-14) ─────────────────────
//
// keith/waiting-room-stool-2026-09-10 was first carried at S65 (fc74bf68). Keith's
// amend (act 16921, claim 08a6b024) locked at candle 244 and S104 (a7215b3e)
// carried it. On 10-14 the receipt still read "published at S65 (fc74bf68)", and
// it was misread as an amend that never landed. `last_amended` names the
// settlement that carried the most recent amend, and the sentence names both:
// "published at S65, last amended at S104". `crossing` stays the first carriage,
// because `mark_carried` (049) is checked against it on every keep tick.
//
// THE CAN-FAIL FLIP: in receiptFrom's published branch, make `amended` always
// null. The first test goes red on its `says`.
const STOOL = "keith/waiting-room-stool-2026-09-10";
const S65 = { s: 65, sha: "fc74bf68909d701f2342b62f2e3f3b16b7aec4ca", at: null };
const S104_AMEND = { s: 104, sha: "a7215b3ea9a1de16ac038c68f8f16be8de3de653", at: "2026-10-12T06:01:14Z", window: 244 };

test("POS-612 · keith's stool: published at S65, last amended at S104; crossing stays S65 and status stays published", () => {
  const r = receiptFrom({ id: STOOL, canon: { id: STOOL }, published_at: S65, settlement: S65, claims: [], last_amended: S104_AMEND });
  assert.equal(r.says, "published at S65, last amended at S104", "short: no shas, no dates, no candle in the sentence");
  assert.deepEqual(r.last_amended, S104_AMEND, "the sha, the date and the candle are in the field");
  assert.deepEqual(r.crossing, S65, "crossing is the FIRST carriage: mark_carried is checked against it on the keep tick");
  assert.equal(r.settlement_sha, S65.sha);
  assert.equal(r.status, "published", "the enum callers branch on does not move");
  assert.equal(r.amends, undefined, "nothing is disclosed when the table was read");
});

test("POS-612 · never amended: the sentence is today's, byte for byte, and last_amended is null", () => {
  const r = receiptFrom({ id: ID, canon: CANON, published_at: S59, settlement: S59, claims: [], last_amended: null });
  assert.equal(r.says, "published at S59 (5c2321ae) on 2026-09-06T05:45:00Z");
  assert.equal(r.last_amended, null);
});

test("POS-612 · an amend the first carriage itself carried is not a later version", () => {
  const r = receiptFrom({ id: STOOL, canon: { id: STOOL }, published_at: S65, settlement: S65, claims: [], last_amended: { ...S104_AMEND, s: 65 } });
  assert.equal(r.last_amended, null);
  assert.equal(r.says, "published at S65 (fc74bf68)");
});

test("POS-612 · amend_carried unread: the sentence promises nothing about amends, and the receipt says it could not look", () => {
  const r = receiptFrom({ id: STOOL, canon: { id: STOOL }, published_at: S65, settlement: S65, claims: [], amends_unread: "the store did not answer" });
  assert.equal(r.last_amended, null);
  assert.equal(r.says, "published at S65 (fc74bf68)");
  assert.deepEqual(Object.keys(r.amends), ["readable", "reason"]);
  assert.equal(r.amends.readable, false);
  assert.match(r.amends.reason, /could not read amend_carried \(the store did not answer\)/);
});

test("POS-612 · tags unreadable but an amend recorded: it names the amend and invents no first S-number", () => {
  const r = receiptFrom({ id: STOOL, canon: { id: STOOL }, published_at: null, settlement: null, claims: [], last_amended: S104_AMEND });
  assert.match(r.says, /^published, last amended at S104 — /);
  assert.match(r.says, /could not be read from the tags/);
  assert.doesNotMatch(r.says.replace("S104", ""), /S\d/);
});

test("POS-612 · last_amended belongs to the published tense only", () => {
  for (const status of ["locked", "pending", "refused"]) {
    const r = receiptFrom({ id: ID, canon: null, settlement: S59, claims: [claim({ status })], last_amended: S104_AMEND });
    assert.equal("last_amended" in r, false, status);
  }
});

test("POS-612 · UNREAD IS NOT 'NEVER AMENDED': the two answers differ in a field a reader can branch on (Wright 10-14)", () => {
  const never = receiptFrom({ id: STOOL, canon: { id: STOOL }, published_at: S65, settlement: S65, claims: [], last_amended: null });
  const unread = receiptFrom({ id: STOOL, canon: { id: STOOL }, published_at: S65, settlement: S65, claims: [], amends_unread: "075 not applied" });
  assert.equal(never.last_amended, null);
  assert.equal(unread.last_amended, null, "the field is null either way");
  assert.equal("amends" in never, false, "never amended: nothing is disclosed");
  assert.equal(unread.amends.readable, false, "unread: the sibling says the table was not read");
  assert.equal(never.says, unread.says, "the sentence is today's in both; the disclosure is the field, as `docket` is");
  assert.notDeepEqual(never, unread);
});
