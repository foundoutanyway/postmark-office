// issue-5185-withdrawn-twice.test.mjs: after #5185, an id whose letters are ALL
// withdrawn is answered "already withdrawn", never "name one with seq:".
//
// The fix resolves a bare id against the letters still standing, and falls back
// to the withdrawn ones only when nothing stands. Withdraw a letter, send again
// under the same title, and withdraw that one too: two candidates under one id,
// both withdrawn. There is nothing to choose between, so judgeTarget says the id
// is withdrawn rather than asking for a seq; and the letter's own read shows the
// latest withdrawal, not the first.
//
// The neighbor file, issue-5185-amend-resolves-active-candidates.test.mjs, is
// Plumb's acceptance work for the same issue and covers the standing cases.

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { fixtureKey, fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { sendLetterAsRow, hotLetters } from "../src/town-mail.mjs";
import { amendLetterAtOffice, withdrawLetterAtOffice, pendingLetterRead } from "../src/letter-amend.mjs";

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

test("an id withdrawn, sent again and withdrawn again is told it is withdrawn, by bare id, for amend and withdraw alike", async () => {
  const o = odb();
  await flagOn(async () => {
    const first = await sendLetterAsRow(letterTo("withdrawn twice", "the first"), fixtureKey, db, null, o);
    await withdrawLetterAtOffice({ id: first.letter_id }, fixtureKey, { odb: o, lock });
    const second = await sendLetterAsRow(letterTo("withdrawn twice", "the second"), fixtureKey, db, null, o);
    assert.equal(second.letter_id, first.letter_id);
    await withdrawLetterAtOffice({ id: second.letter_id }, fixtureKey, { odb: o, lock });
    assert.deepEqual(await hotLetters(o, fixtureKey), [], "nothing stands");
    // flip: the `hits.every((h) => h.withdrawn)` line in letter-amend.mjs § judgeTarget
    await assert.rejects(() => amendLetterAtOffice({ id: first.letter_id, body: "again" }, fixtureKey, { db, odb: o, lock }),
      (e) => e.code === 409 && /already withdrawn/.test(e.defect));
    await assert.rejects(() => withdrawLetterAtOffice({ id: first.letter_id }, fixtureKey, { odb: o, lock }),
      (e) => e.code === 409 && /already withdrawn/.test(e.defect));
  });
});

test("the letter's own read, when every letter under the id is withdrawn, shows the latest one", async () => {
  const o = odb();
  await flagOn(async () => {
    const first = await sendLetterAsRow(letterTo("read the latest", "the first"), fixtureKey, db, null, o);
    await withdrawLetterAtOffice({ id: first.letter_id }, fixtureKey, { odb: o, lock });
    await sendLetterAsRow(letterTo("read the latest", "the second"), fixtureKey, db, null, o);
    await withdrawLetterAtOffice({ id: first.letter_id }, fixtureKey, { odb: o, lock });
    // flip: the `.at(-1)` in letter-amend.mjs § pendingLetterRead
    const read = await pendingLetterRead(o, fixtureKey, first.letter_id);
    assert.equal(read.body, "the second");
    assert.equal(read.standing, null);
    assert.match(read.note, /will not sail/);
  });
});
