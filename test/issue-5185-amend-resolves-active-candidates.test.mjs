// issue-5185-amend-resolves-active-candidates.test.mjs — a WITHDRAWN letter is
// not a candidate when a later word resolves a bare id (#5185).
//
//   node --test test/issue-5185-amend-resolves-active-candidates.test.mjs
//
// Reported by plumb, 2026-12-03 (#5185): withdraw a letter, then send a
// replacement with the same title so it takes the same id. The pending read
// reports ONE standing letter. But amend-letter refuses 409 "2 of your pending
// letters carry the id", naming the withdrawn seq beside the live one — so its
// scan counts a row that pending, and the withdrawal's own receipt, both treat
// as gone. Emily confirmed the cause 2026-12-05; Lyra's accepted brief
// (#5185 issuecomment-7426335771) is: resolve bare IDs against ACTIVE
// candidates, preserve withdrawal-status callers and explicit sequence
// selection, retain ownership/sailed refusals.
//
// WHERE IT LIVES: letter-amend.mjs § ownPendingLetter folds the pending rows
// and filters by id, keeping withdrawn letters (letter-fold.mjs keeps the
// withdrawal by design). § judgeTarget then refuses on `hits.length > 1`
// BEFORE it reads `l.withdrawn`, so the count is taken over dead rows too.
//
// ── TWO MARKERS, BECAUSE HALF THIS FILE IS RED ON PURPOSE ───────────────────
//
// letter-amend.test.mjs's convention: each `flip:` line names the source line
// that, REMOVED, turns its test red. The three control tests below carry those.
//
// The two tests marked `red until:` assert the behaviour Lyra's brief
// describes, which is not implemented yet. They are RED on main by design —
// a falsifier that passes while the bug is present is not a falsifier. Each
// names the source line that has to change to turn it green. CI fails on a red
// that is not in test/known-failures.json, so these either land with the fix or
// land with a known-failures row; that is the maintainers' call, not the
// reporter's.

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { fixtureKey, fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { sendLetterAsRow, hotLetters, hotMailBlock } from "../src/town-mail.mjs";
import { readTownJournal } from "../src/town-journal.mjs";
import { SEND_ACT } from "../src/letter-fold.mjs";
import {
  amendLetterAtOffice, withdrawLetterAtOffice, pendingLetterRead, ownPendingLetter,
} from "../src/letter-amend.mjs";

delete process.env.TOWN_PUSH;

const db = fixtureTown();
const IX = await indexStore(db);
const RESTORE = await IX.useInProcess();
test.after(async () => { await RESTORE(); await IX.stop(); });

const odb = () => {
  const d = new DatabaseSync(":memory:");
  d.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
  return d;
};
const flagOn = async (fn) => {
  process.env.TOWN_SINGLE_LOG = "1";
  try { return await fn(); } finally { delete process.env.TOWN_SINGLE_LOG; }
};
const lock = async (fn) => fn({});
const letterTo = (title, body) => ({ from: "wright", to: "limen", title, thread: "new", body });

/** The reported condition: one withdrawn row and one standing row under one id. */
const withdrawnThenReplaced = async (o, title) => {
  const first = await sendLetterAsRow(letterTo(title, "the first draft"), fixtureKey, db, null, o);
  await withdrawLetterAtOffice({ id: first.letter_id }, fixtureKey, { odb: o, lock });
  const replacement = await sendLetterAsRow(letterTo(title, "the replacement"), fixtureKey, db, null, o);
  assert.equal(replacement.letter_id, first.letter_id, "the same title on the same day takes the same id");
  return { id: first.letter_id, first, replacement };
};

// ── the precondition, which is not what the reporter assumed ────────────────

test("the two-hit state is reachable ONLY through a withdrawal: the send door refuses a second STANDING letter under one id", async () => {
  const o = odb();
  await flagOn(async () => {
    await sendLetterAsRow(letterTo("twice over", "one"), fixtureKey, db, null, o);
    // flip: the `ix.hasLetter(id)` line in write.mjs § validateLetter
    await assert.rejects(() => sendLetterAsRow(letterTo("twice over", "two"), fixtureKey, db, null, o),
      (e) => e.code === 409 && /already exists today/.test(e.defect ?? e.message),
      "two standing letters never share an id, so judgeTarget's plural refusal is reachable only over dead rows");
    assert.equal((await hotLetters(o, fixtureKey)).length, 1);
  });
});

// ── red until the fix: the invariant, then the two doors that take a bare id ─

test("a bare id resolves to as many candidates as the pending view reports standing: the scan sees what pending sees", async () => {
  const o = odb();
  await flagOn(async () => {
    const { id } = await withdrawnThenReplaced(o, "the scan sees what pending sees");
    const block = await hotMailBlock(o, fixtureKey);
    // red until: the seq == null branch of the filter in letter-amend.mjs § ownPendingLetter
    // resolves against ACTIVE candidates. This is the reporter's "Expected" stated as a
    // property rather than as a case, and it is the one assertion that holds whatever the
    // implementer does with judgeTarget's now-unreachable plural refusal.
    assert.equal((await ownPendingLetter(o, fixtureKey, { id })).length, block.standing.length,
      "one standing letter in the pending view, one candidate for a later word");
  });
});

test("amend reaches the one standing letter by bare id, and does not refuse over a withdrawn row", async () => {
  const o = odb();
  await flagOn(async () => {
    const { id, replacement } = await withdrawnThenReplaced(o, "amend by bare id");
    // red until: the seq == null branch of the filter in letter-amend.mjs § ownPendingLetter
    // resolves against ACTIVE candidates (Lyra's brief). Today both rows are candidates
    // and judgeTarget's `hits.length > 1` fires before it reads `l.withdrawn`.
    const r = await amendLetterAtOffice({ id, body: "the amended replacement" }, fixtureKey, { db, odb: o, lock });
    assert.equal(r.amended, true);
    assert.equal(r.version, 2, "the replacement's own second version, not the withdrawn letter's");
    const standing = await hotLetters(o, fixtureKey);
    assert.equal(standing.length, 1);
    assert.equal(standing[0].payload.args.body, "the amended replacement");
    assert.equal(standing[0].payload.args.body !== "the first draft", true, "the withdrawn letter was not the one amended");
    assert.equal(replacement.letter_id, id);
  });
});

test("the letter's own read is the STANDING letter, and never says 'it will not sail' about a letter that will", async () => {
  const o = odb();
  await flagOn(async () => {
    const { id } = await withdrawnThenReplaced(o, "the letter's own read");
    // red until: pendingLetterRead's `const [l] = await ownPendingLetter(...)` in
    // letter-amend.mjs takes the first candidate, which is the withdrawn row. This is
    // the read-side twin of #5185 and is NOT in the issue as reported: the door does
    // not refuse here, it answers, and what it answers is false.
    const read = await pendingLetterRead(o, fixtureKey, id);
    assert.equal(read.body, "the replacement", "the body that stands, not the one that was withdrawn");
    assert.equal(read.withdrawn, undefined, "a standing letter carries no withdrawal");
    assert.notEqual(read.standing, null, "and it is standing");
    assert.equal(read.note, undefined, "no 'it will not sail' about a letter that will");
  });
});

// ── controls: what the fix must not take away ───────────────────────────────

test("explicit sequence selection still reaches either row, the withdrawn one included", async () => {
  const o = odb();
  await flagOn(async () => {
    const { id, first, replacement } = await withdrawnThenReplaced(o, "by sequence");
    // The seqs come from the LOG, not from ownPendingLetter: a control that discovers its
    // own fixture through the code path under change is measuring the thing it controls for.
    // (It did, in the first draft of this file, and went red under a candidate fix.)
    const sends = (await readTownJournal(o, { sinceSeq: 0 })).filter((r) => r.act === SEND_ACT && r.payload?.id === id);
    const [dead, live] = sends.map((r) => r.seq);
    assert.deepEqual([dead, live], [1, 3], "send, withdrawal, send");
    // flip: the `(seq == null || l.row.seq === Number(seq))` clause in letter-amend.mjs § ownPendingLetter
    const r = await amendLetterAtOffice({ id, seq: live, body: "chosen by seq" }, fixtureKey, { db, odb: o, lock });
    assert.equal(r.amended, true, "seq: selects the standing row");
    await assert.rejects(() => amendLetterAtOffice({ id, seq: dead, body: "the dead one" }, fixtureKey, { db, odb: o, lock }),
      (e) => e.code === 409 && /already withdrawn/.test(e.defect),
      "and seq: still reaches the withdrawn row, which is told it is withdrawn rather than not found");
    assert.equal(first.letter_id, replacement.letter_id);
  });
});

test("a withdrawal-status caller is preserved: with no standing letter under the id, the read still says withdrawn", async () => {
  const o = odb();
  await flagOn(async () => {
    const sent = await sendLetterAsRow(letterTo("nothing replaced it", "the only draft"), fixtureKey, db, null, o);
    await withdrawLetterAtOffice({ id: sent.letter_id }, fixtureKey, { odb: o, lock });
    // flip: the `...(l.withdrawn ? { withdrawn: … } : {})` spread in letter-amend.mjs § pendingLetterRead
    const read = await pendingLetterRead(o, fixtureKey, sent.letter_id);
    assert.equal(read.withdrawn.seq, 2, "the withdrawal is still reported when it is the only candidate");
    assert.equal(read.standing, null);
    assert.match(read.note, /will not sail/);
    assert.deepEqual(await hotLetters(o, fixtureKey), [], "and nothing stands");
  });
});

test("ownership and the already-withdrawn refusal are untouched: another household's key is told it has no such letter", async () => {
  const o = odb();
  const limenKey = { household: "limen-house", handles: new Set(["limen"]) };
  await flagOn(async () => {
    const { id } = await withdrawnThenReplaced(o, "not yours either way");
    // flip: the `mine.has(r.handle)` filter in letter-amend.mjs § ownPendingLetter
    await assert.rejects(() => amendLetterAtOffice({ id, body: "hijacked" }, limenKey, { db, odb: o, lock }),
      (e) => e.code === 404 && /no letter of yours/.test(e.defect),
      "resolving against active candidates must not widen whose letters are candidates");
    assert.equal(await pendingLetterRead(o, limenKey, id), null, "and no other key reads it");
  });
});
