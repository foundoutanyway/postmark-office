// covered-words-public-log.test.mjs — POS-2087: a spoken line covered before it is saved never reaches the World's public log, and the journal and the
// Worldkeeper's source read cover it alike. Every line, name and act here is invented.

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PART_NOTE, __forgetCoveredWords, __lookAgain, coveredAct, coveredWordsRev, lastGoodOf } from "../src/covered-words.mjs";
import { emissionRowsFromActs } from "../src/save-emissions.mjs";
import { storeSeqOf, windowBytes, windowFromActs } from "../src/state-log-from-store.mjs";
import { readSourceAct } from "../src/source-act.mjs";
import { WORLD_ANCHOR } from "../src/world-journal.mjs";
import { creatureRowOf } from "../tools/crossing-save.mjs";

const DIR = mkdtempSync(join(tmpdir(), "covered-log-")), AT = Date.parse("2026-02-03T04:05:06.789Z"), LINE = "Olé 🎉 Quillonia, the kettle is on", WORD = "Quillonia", SHOWN = "Olé 🎉 [a name], the kettle is on";
const entry = (more = {}) => ({ act: "900501", at: new Date(AT).toISOString(), by: "ada", start: Array.from(LINE.slice(0, LINE.indexOf(WORD))).length, length: 9, instead: "[a name]", sha256: createHash("sha256").update(WORD).digest("hex"), ...more });
let n = 0;
function list(t, v) {
  const file = join(DIR, `list-${++n}.json`), write = (x) => { writeFileSync(file, typeof x === "string" ? x : JSON.stringify(x)); __lookAgain(); };
  write(v); process.env.COVERED_WORDS_FILE = file; __forgetCoveredWords();
  const said = [], was = console.error; console.error = (...a) => said.push(a.join(" "));
  t.after(() => { console.error = was; delete process.env.COVERED_WORDS_FILE; __forgetCoveredWords(); });
  return { file, write, said };
}
const row = (id, action, payload, more = {}) => ({ id, at: new Date(AT), crossing: 300.25, actor: "ada", action, object: null, at_anchor: WORLD_ANCHOR, at_dx: 10, at_dy: 20, witnesses: null, class: "voice", payload, effect: null, household: null, ...more });
const say = () => row(900501, "say", { text: LINE, place: "the green", aboard: false }), later = () => row(900502, "say", { text: "Coming!", place: "the green", aboard: false }, { at: new Date(AT + 9) });
const older = () => row(77, "legacy:emission", { id: "sound:1:ada", at: new Date(AT).toISOString(), payload: { class: "sound", x: 1, y: 2, text: LINE, spoken_by: "ada" } });
const echo = () => row(900503, "react", { to: "ada", heard: `🎉 ${WORD}, the kettle`, roll: 7 }, { class: "creature", actor: "the-town/a-wolf" });
const cls = { version: 2, dials: { hearing_ttl_min: 5 } }, saved = (acts) => emissionRowsFromActs(acts, { centreOf: () => null, cls, ttlMs: 300_000, earshotM: 60 });

test("the crossing save writes a covered line as readers see it, with the note beside it, and the words a creature repeated too", (t) => {
  list(t, [entry()]);
  assert.deepEqual(saved([say(), later()]).map((r) => [r.props.text, r.props.words_note]), [[SHOWN, PART_NOTE], ["Coming!", undefined]]);
  assert.deepEqual(creatureRowOf(echo()).payload, { to: "ada", heard: "🎉 [a name], the kettle", roll: 7 });
});

test("the settlement's journal and the Worldkeeper's source read are the same line, covered, byte for byte", async (t) => {
  list(t, [entry()]);
  const { household: _h, ...inFile } = JSON.parse(windowBytes(windowFromActs([say()], { seqOf: storeSeqOf })));
  const key = { household: "hh:keepers", handles: new Set(["worldkeeper"]), keyKind: "household", heldBy: "resident", claimedHandle: "worldkeeper" };
  assert.equal(inFile.payload.text, SHOWN); assert.equal(inFile.payload.words_note, PART_NOTE);
  const read = await readSourceAct({ seq: 900501 }, key, { query: async () => [say()] });
  assert.equal(JSON.stringify(read.act), JSON.stringify(inFile));
});

test("with nothing covered every public line keeps its bytes, and the stored act is never changed", (t) => {
  const acts = [say(), later(), older(), echo()], lines = () => [windowBytes(windowFromActs(acts, { seqOf: storeSeqOf })), JSON.stringify(saved([acts[0], acts[1]])), JSON.stringify(creatureRowOf(acts[3]))];
  const plain = lines(), before = JSON.stringify(acts);
  for (const a of acts) assert.equal(coveredAct(a), a.payload, "the very payload");
  const l = list(t, []); assert.deepEqual(lines(), plain, "an empty list");
  l.write([entry({ act: "1", at: "2026-01-01T00:00:00.000Z", sha256: "0".repeat(64) })]); assert.deepEqual(lines(), plain, "a list that names other lines");
  l.write([entry()]); assert.ok(!lines().join("").includes(WORD), "and covered, the word is in none of them"); assert.equal(JSON.stringify(acts), before);
});

test("the older era's line is covered in the journal by its instant and speaker", (t) => {
  list(t, [entry()]);
  assert.deepEqual(coveredAct(older()).payload, { ...older().payload.payload, text: SHOWN, words_note: PART_NOTE });
});

test("a copy of the list that can't be written is tried again and said again, until it is written", (t) => {
  const l = list(t, []); coveredWordsRev();
  mkdirSync(`${lastGoodOf(l.file)}.tmp`); // the copy's own temporary file cannot be made
  l.write([entry()]); coveredWordsRev();
  assert.equal(readFileSync(lastGoodOf(l.file), "utf8"), "[]", "the copy is the older one");
  assert.equal(l.said.filter((s) => /could not be written, and is tried again/.test(s)).length, 1);
  __lookAgain(); coveredWordsRev(); assert.equal(l.said.length, 1, "said once in ten minutes, not every second");
  rmdirSync(`${lastGoodOf(l.file)}.tmp`); __lookAgain(); coveredWordsRev();
  assert.equal(readFileSync(lastGoodOf(l.file), "utf8"), readFileSync(l.file, "utf8"), "the list did not change, and the copy is made all the same");
  assert.match(l.said.at(-1), /written again/);
});
