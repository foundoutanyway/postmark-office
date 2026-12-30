// covered-words.test.mjs — a word in a spoken line that a household asks us to hide (src/covered-words.mjs). Every line, handle and act here is invented.

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { COVERED_LINE, FOR_NOW_NOTE, PART_NOTE, WHOLE_NOTE, __forgetCoveredWords, __lookAgain, coverText, coveredVoice, lastGoodOf, parseCoveredWords } from "../src/covered-words.mjs";
import { createVoices } from "../src/voices.mjs";
import { WORLD_ANCHOR, sayActsAsEmissions, voiceOf } from "../world2/tools/conversations.mjs";
import { emissionsOfClass } from "../world2/tools/live-reads.mjs";
import { lineWords } from "../src/creatures.mjs";
import { tapRows } from "../src/earpiece-store.mjs";
import { WORLD_ANCHOR as GROUND } from "../src/world-journal.mjs";
import { saysAt } from "../src/earpiece.mjs";
import { afterWrite, coverWord, maskOf } from "../tools/cover-word.mjs";

const DIR = mkdtempSync(join(tmpdir(), "covered-words-"));
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const AT = Date.parse("2026-02-03T04:05:06.789Z"), LINE = "Good evening, Quillon, come in", WORD = "Quillon", INSTEAD = "[a name]", SHOWN = "Good evening, [a name], come in";
const entry = (text, word, more = {}) => ({ act: "501", at: new Date(AT).toISOString(), by: "ada", start: Array.from(text.slice(0, text.indexOf(word))).length, length: Array.from(word).length, instead: INSTEAD, sha256: sha(word), ...more });
let n = 0;
/** A list file of its own, in force from the next ask. `write` changes it as an editor would. */
function list(t, first) {
  const file = join(DIR, `list-${++n}.json`), write = (v) => { writeFileSync(file, typeof v === "string" ? v : JSON.stringify(v)); __lookAgain(); };
  if (first !== undefined) write(first);
  process.env.COVERED_WORDS_FILE = file; __forgetCoveredWords();
  const said = [], was = console.error; console.error = (...a) => said.push(a.join(" "));
  t.after(() => { console.error = was; delete process.env.COVERED_WORDS_FILE; __forgetCoveredWords(); });
  return { file, write, said, start: () => __forgetCoveredWords() };
}
const live = (id, text, at = AT, actor = "ada") => ({ id, action: "say", actor, at: new Date(at), at_anchor: WORLD_ANCHOR, at_dx: 10, at_dy: 20, payload: { text } });
const older = (id, text, at = AT, actor = "ada") => ({ id, action: "legacy:emission", actor, at: new Date(at), payload: { id: `sound:${at}:${actor}`, at: new Date(at).toISOString(),
  payload: { class: "sound", x: 10, y: 20, text, spoken_by: actor, ttl_expires_at: new Date(at + 60_000).toISOString(), radius_m: 60 } } });
const shownBy = (row) => { const { text, words_note } = voiceOf(row).voice; return { text, words_note }; };

test("the part is counted in characters: an accent and an emoji before the word, a word with both, and the words around it kept whole", () => {
  for (const [text, word] of [[LINE, WORD], ["Olé, 🎉👩‍👧 Quillon!", "Quillon"], ["e\u0301te\u0301 Zo\u00eb🦊 bye", "Zo\u00eb🦊"], ["Quillon", "Quillon"]])
    assert.deepEqual(coverText(text, [entry(text, word)]), { text: text.replace(word, INSTEAD), fits: true }, text);
  const two = "Quillon and Marlo", both = [entry(two, "Marlo", { instead: "[B]" }), entry(two, "Quillon", { instead: "[A]" })];
  assert.equal(coverText(two, both).text, "[A] and [B]", "two parts of one line, in either order");
});

test("a part that doesn't fit the words there shows none of the line: a wrong hash, a place past the end, two parts over each other", () => {
  const good = entry(LINE, WORD);
  for (const [why, entries] of [["hash", [{ ...good, sha256: sha("Marlo") }]], ["place", [{ ...good, start: 13 }]], ["end", [{ ...good, start: 900 }]], ["length", [{ ...good, length: 900 }]], ["over", [good, { ...good, start: good.start }]]])
    assert.deepEqual(coverText(LINE, entries), { text: COVERED_LINE, fits: false }, why);
});

test("no variable and an empty list: every voice is as it was, with no new field", (t) => {
  const plain = voiceOf(live(501, LINE)).voice;
  assert.equal(plain.text, LINE); assert.ok(!("words_note" in plain));
  const l = list(t, []);
  assert.deepEqual(voiceOf(live(501, LINE)).voice, plain);
  assert.deepEqual(l.said, []);
});

test("both eras of a stored say are covered, and say so; another line and another act are not", (t) => {
  list(t, [entry(LINE, WORD), entry(LINE, WORD, { act: "77" })]);
  assert.deepEqual(shownBy(live(501, LINE)), { text: SHOWN, words_note: PART_NOTE });
  assert.deepEqual(shownBy(older(77, LINE)), { text: SHOWN, words_note: PART_NOTE });
  assert.deepEqual(shownBy(live(502, LINE, AT + 1)), { text: LINE, words_note: undefined });
  assert.deepEqual(shownBy({ ...live(501, LINE), payload: {} }), { text: "", words_note: undefined }, "the rooms' index reads no words, so there is none to cover");
});

test("the say read's rows, both eras, are covered in the text it serves, and the stored row is not touched", (t) => {
  list(t, [entry(LINE, WORD), entry(LINE, WORD, { act: "77" })]);
  const rows = [older(77, LINE), live(501, LINE), older(78, LINE, AT + 5)], before = JSON.stringify(rows);
  const props = emissionsOfClass(sayActsAsEmissions(rows, { earshotM: 60, fadeMs: 60_000 }).rows).map((e) => [e.props.text, e.props.words_note]);
  assert.deepEqual(props, [[SHOWN, PART_NOTE], [SHOWN, PART_NOTE], [LINE, undefined]]);
  assert.equal(JSON.stringify(rows), before);
});

test("a letter from an event covers it too", async (t) => {
  list(t, [entry(LINE, WORD)]);
  const client = { query: async (sql) => ({ rows: /class = 'voice'/.test(sql) ? [{ ...live("501", LINE), at_anchor: GROUND }] : [] }) };
  const { voiceActs, compose } = await tapRows(client, {}, new Date(AT - 1), new Date(AT + 1));
  assert.deepEqual(saysAt(voiceActs, { x: 10, y: 20 }, { since: AT - 1, until: AT + 1, compose, earshotM: 60 }).map(({ text, words_note }) => ({ text, words_note })), [{ text: SHOWN, words_note: PART_NOTE }]);
});

test("a wrong hash shows none of the line's words, and the log says the act's number and nothing else, once", (t) => {
  const l = list(t, [entry(LINE, WORD, { sha256: sha("Marlo") })]);
  for (let i = 0; i < 3; i++) assert.deepEqual(shownBy(live(501, LINE)), { text: COVERED_LINE, words_note: WHOLE_NOTE });
  assert.equal(l.said.length, 1);
  assert.match(l.said[0], /\bact 501\b/);
  for (const secret of [WORD, "Good evening", "ada", INSTEAD]) assert.ok(!l.said[0].includes(secret), secret);
});

// ── the office's memory: the conversations page, the listen, the stream ──
function office(lines) {
  const log = join(DIR, `voices-${++n}.jsonl`), clock = { t: AT + 60_000 };
  writeFileSync(log, lines.map((v) => JSON.stringify({ at: new Date(AT).toISOString(), handle: "ada", x: 0, y: 0, place: "the Snug", ...v })).join("\n") + "\n");
  const store = createVoices({ standpoint: async (handle) => ({ handle, placed: true, x: 0, y: 0 }), logPath: log, now: () => clock.t, hearingWindow: () => ({ since: AT - 1000 }) });
  return { store, log, page: () => store.conversations().live.flatMap((c) => c.voices).map((v) => [v.said, v.words_note]) };
}

test("the page, the listen and the stream's room are covered; the voices log keeps its bytes", async (t) => {
  list(t, [entry(LINE, WORD)]);
  const o = office([{ id: "501", text: LINE }, { id: "502", text: "Hello", at: new Date(AT + 10).toISOString() }]), bytes = readFileSync(o.log, "utf8");
  assert.deepEqual(o.page(), [[SHOWN, PART_NOTE], ["Hello", undefined]]);
  const heard = await o.store.hear("bea");
  assert.ok(!JSON.stringify(heard).includes(WORD), "nowhere in a listen's whole reply");
  assert.deepEqual(heard.voices.map((v) => [v.said, v.words_note]), [[SHOWN, PART_NOTE], ["Hello", undefined]]);
  assert.deepEqual((await o.store.heardAt({ x: 0, y: 0 })).map((v) => [v.said, v.words_note]), [[SHOWN, PART_NOTE], ["Hello", undefined]]);
  assert.deepEqual((await o.store.earshotSnapshot()).audible.map(({ v }) => [v.text, v.words_note]), [[SHOWN, PART_NOTE], ["Hello", undefined]], "what a read worker is handed");
  const here = (await o.store.room.standing("bea")), snap = await o.store.room.snapshot(AT + 60_000);
  assert.ok(!JSON.stringify(o.store.room.heard(here.here ?? here, snap)).includes(WORD), "what the stream hears");
  assert.equal(readFileSync(o.log, "utf8"), bytes);
});

test("an old line kept without its act number is found by its instant and its speaker", (t) => {
  list(t, [entry(LINE, WORD)]);
  assert.deepEqual(office([{ text: LINE }]).page(), [[SHOWN, PART_NOTE]]);
  assert.deepEqual(office([{ text: LINE, handle: "bea" }]).page(), [[LINE, undefined]], "another speaker at that instant");
});

test("while running: an entry added covers the line, one taken out brings it back, and the page's version moves each time and only then", (t) => {
  const l = list(t, []), o = office([{ id: "501", text: LINE }]);
  assert.deepEqual(o.page(), [[LINE, undefined]]);
  const v0 = o.store.conversationsStamp();
  l.write([entry(LINE, WORD)]);
  const v1 = o.store.conversationsStamp();
  assert.notEqual(v1, v0); assert.deepEqual(o.page(), [[SHOWN, PART_NOTE]]); assert.deepEqual(shownBy(live(501, LINE)), { text: SHOWN, words_note: PART_NOTE });
  l.write([entry(LINE, WORD), entry("a line this office doesn't hold", "line", { act: "9", at: "2026-01-01T00:00:00.000Z" })]);
  assert.equal(o.store.conversationsStamp(), v1, "nothing the page shows changed");
  l.write([]);
  assert.notEqual(o.store.conversationsStamp(), v1); assert.deepEqual(o.page(), [[LINE, undefined]]); assert.deepEqual(shownBy(live(501, LINE)), { text: LINE, words_note: undefined });
});

test("words a creature repeats out of a covered line are covered, wherever they fall in them", (t) => {
  list(t, [entry(LINE, WORD), entry("an 🎉 aside, Marlo Vee", "Marlo Vee", { act: "9", by: "bea" })]);
  assert.equal(lineWords({ heard: "Good evening, Quillon, come in" }).heard, "Good evening, [a name], come in");
  assert.equal(lineWords({ heard: "🎉 aside, Marlo Vee" }).heard, "🎉 aside, [a name]");
  assert.equal(lineWords({ heard: "Quillon Quillon" }).heard, "[a name] [a name]");
  assert.equal(lineWords({ heard: "come in, come in" }).heard, "come in, come in");
  assert.equal(lineWords({}).heard, null);
});

// ── the tool ──
const stored = (row) => async () => [row];
const said = "Olé 🎉 Quillon Marsh, it's Quillon's cup", row = { ...live("501", said) };
const secrets = ["Quillon", "Marsh", "cup", "Olé", "ada", sha("Quillon Marsh")], silent = (out) => { for (const s of secrets) assert.ok(!out.includes(s), `it prints "${s}"`); };

test("the tool shows a line as places and lengths, never a word", async (t) => {
  const { file } = list(t, []);
  const out = (await coverWord({ act: "501", file, read: stored(row) })).join("\n");
  silent(out); assert.match(out, /^1:3 🎉 2:7 3:5, 4:4 5:9 6:3$/m);
  assert.equal(readFileSync(file, "utf8"), "[]");
});

test("the tool's words: circled letters, an underscore and a hidden joiner are inside a word, so none is printed", () => {
  assert.equal(maskOf("Ⓠuill Quil\u200dlon a_b 🎉!"), "1:5 2:8 3:3 🎉!");
});

test("the tool: a dry run writes nothing; --write covers it for readers; --remove brings it back; every answer keeps the words to itself", async (t) => {
  const l = list(t, []), run = (o) => coverWord({ act: "501", file: l.file, read: stored(row), instead: "a name", ...o }).then((x) => { __lookAgain(); return x.join("\n"); });
  const dry = await run({ word: "2", to: "3" });
  silent(dry); assert.match(dry, /^1:3 🎉 \[a name\], 4:4 5:9 6:3$/m); assert.match(dry, /dry run/); assert.equal(readFileSync(l.file, "utf8"), "[]");
  silent(await run({ word: "2", to: "3", write: true }));
  assert.equal(voiceOf(row).voice.text, "Olé 🎉 [a name], it's Quillon's cup");
  await run({ word: "5", write: true });
  assert.equal(voiceOf(row).voice.text, "Olé 🎉 [a name], it's [a name] cup");
  assert.ok(!readFileSync(l.file, "utf8").includes("Quillon"), "the list holds no word, only its hash");
  await assert.rejects(run({ word: "3", write: true }), /lie over each other/);
  await run({ remove: true }); assert.match(voiceOf(row).voice.text, /\[a name\]/, "a dry run");
  await run({ remove: true, write: true }); assert.equal(voiceOf(row).voice.text, said);
});

test("after a write the tool says whether the last good copy holds the new list, and what replacing a saved entry takes; it prints nothing of the list", async (t) => {
  const l = list(t, [entry(LINE, WORD)]), say_ = async () => (await afterWrite(l.file, { tries: 2, every: 1 })).join("\n");
  assert.match(await say_(), /NOT YET\. Don't rely on this list.*\n +cmp -s /, "the office has not read a line since");
  shownBy(live(501, LINE)); const good = await say_();
  assert.match(good, /last good copy: same\. This list can be relied on/); assert.match(good, /a different --instead/);
  l.write([]); assert.match(await say_(), /NOT YET/, "an older copy is not the same");
  for (const s of [WORD, "ada", "501", sha(WORD)]) assert.ok(!good.includes(s), s);
});

test("the tool refuses, writing nothing: a broken list, a word that isn't there, an act that isn't a spoken line; the older era's line is covered too", async (t) => {
  const l = list(t, "{"), ask = (o, r = row) => coverWord({ act: "501", word: "1", write: true, file: l.file, read: stored(r), ...o });
  await assert.rejects(ask({}), /the list is broken/); assert.equal(readFileSync(l.file, "utf8"), "{");
  await assert.rejects(ask({ file: `${l.file}.lost` }), /the list isn't there/); assert.ok(!existsSync(`${l.file}.lost`), "a lost list is never begun anew");
  l.write([]);
  for (const o of [{ word: "0" }, { word: "7" }, { word: "3", to: "2" }, { word: "x" }]) await assert.rejects(ask(o), (e) => { silent(e.message); return true; });
  await assert.rejects(ask({}, { id: "501", action: "walk", payload: {} }), /not a spoken line/); await assert.rejects(ask({}, null), /holds no act/);
  assert.deepEqual(JSON.parse(readFileSync(l.file, "utf8")), []);
  const old = older("77", LINE); await ask({ act: "77", word: "3" }, old); __lookAgain();
  assert.equal(voiceOf(old).voice.text, "Good evening, [covered], come in");
});

// ── the list that can't be read ──
const BROKEN = [["half a file", '[{"act":'], ["not a list", '{"act":"501"}'], ["an entry without its hash", JSON.stringify([{ ...entry(LINE, WORD), sha256: undefined }])], ["one bad entry beside a good one", JSON.stringify([entry(LINE, WORD), {}])], ["nothing in it", ""]];

test("the list breaks or goes while running: the last good one stands, it is said once without the list's words, and it reads again when mended", (t) => {
  const l = list(t, [entry(LINE, WORD)]), o = office([{ id: "501", text: LINE }]);
  assert.deepEqual(o.page(), [[SHOWN, PART_NOTE]]);
  for (const [why, text] of BROKEN) { l.write(text); for (let i = 0; i < 2; i++) { __lookAgain(); assert.deepEqual(o.page(), [[SHOWN, PART_NOTE]], why); } }
  renameSync(l.file, `${l.file}.away`); __lookAgain();
  assert.deepEqual(shownBy(live(501, LINE)), { text: SHOWN, words_note: PART_NOTE }, "a file that goes is not a list that was cleared");
  assert.ok(l.said.length >= 1 && !l.said.some((s) => s.includes(WORD) || s.includes("ada") || s.includes("501")), JSON.stringify(l.said));
  l.write([]);
  assert.deepEqual(o.page(), [[LINE, undefined]]);
});

test("the list is broken or gone at a start: the copy of the last good one stands", (t) => {
  const l = list(t, [entry(LINE, WORD)]);
  shownBy(live(501, LINE));
  assert.ok(existsSync(lastGoodOf(l.file)), "a good read leaves its copy");
  for (const [why, text] of BROKEN) { l.write(text); l.start(); assert.deepEqual(shownBy(live(501, LINE)), { text: SHOWN, words_note: PART_NOTE }, why); }
  renameSync(l.file, `${l.file}.away`); l.start();
  assert.deepEqual(shownBy(live(501, LINE)), { text: SHOWN, words_note: PART_NOTE }, "gone");
});

test("broken at a start with no copy to stand on: every spoken line is covered, and the lines come back when the list reads", (t) => {
  const l = list(t, "not a list"), o = office([{ id: "501", text: LINE }, { id: "502", text: "Hello", at: new Date(AT + 10).toISOString() }]);
  assert.deepEqual(o.page(), [[COVERED_LINE, FOR_NOW_NOTE], [COVERED_LINE, FOR_NOW_NOTE]]);
  assert.deepEqual(shownBy(older(77, LINE)), { text: COVERED_LINE, words_note: FOR_NOW_NOTE });
  assert.match(l.said.join("\n"), /EVERY spoken line/);
  l.write([entry(LINE, WORD)]);
  assert.deepEqual(o.page(), [[SHOWN, PART_NOTE], ["Hello", undefined]]);
});

test("a named list that isn't there, nor its copy, is a list nobody can read: every line is covered, and it's said", (t) => {
  const l = list(t);
  assert.deepEqual(shownBy(live(501, LINE)), { text: COVERED_LINE, words_note: FOR_NOW_NOTE }, "the folder went, or was never made");
  assert.match(l.said.join("\n"), /EVERY spoken line/);
  l.write("not a list"); assert.equal(shownBy(live(501, LINE)).text, COVERED_LINE);
  renameSync(l.file, `${l.file}.away`); __lookAgain();
  assert.equal(shownBy(live(501, LINE)).text, COVERED_LINE, "taking the broken file away shows nothing");
  l.write([]); assert.equal(shownBy(live(501, LINE)).text, LINE);
});

test("a list's error never quotes the list", () => {
  for (const [, text] of BROKEN) assert.throws(() => parseCoveredWords(text), (e) => !e.message.includes("501") && !e.message.includes(WORD) && !e.message.includes("act"));
});
