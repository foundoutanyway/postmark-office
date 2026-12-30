// site-refresh-list-key.test.mjs — POS-2084: a changed list of words to hide starts the next site build by itself.
//
// The Site's build covers, on the replay, a word in a spoken line that a household asks us to hide. It reads the list the office reads
// (COVERED_WORDS_FILE). The list is in no git repo and in no answer of the office's, so without a term of its own a new entry reached the
// replay only when something else next moved the key. What is held here, on the shipped survey() run verbatim (helpers/site-refresh-survey.mjs):
//   · no variable: the key is the old key, byte for byte;
//   · the list's words moving moves the key, and nothing else does (the same bytes written again don't);
//   · a list that is named and can't be read is a term too, so the build is tried, and its own stop rings;
//   · nothing of the list and nothing of its path is printed: the log says `list`, by name.
//
//   node --test test/site-refresh-list-key.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { SCRIPT, keyWithStore, localOffice, fn, keyBefore, runSurvey, surveyDir } from "./helpers/site-refresh-survey.mjs";

const TOWN = "a".repeat(40);
const office = await localOffice({ "/residents": () => ({ status: 200, headers: { "x-postmark-town-index-as-of": TOWN } }) });
after(() => office.close());

const OLD = keyBefore(TOWN, TOWN);
const dir = surveyDir(TOWN), list = join(dir, "the-list.json");
const survey = (file, more = {}) => runSurvey({ api: office.api, dir, env: { COVERED_WORDS_FILE: file ?? "" }, ...more });
const termOf = (key) => / list:(\S+)$/.exec(key)?.[1] ?? null;

test("no variable: the key is the old key, byte for byte", async () => {
  assert.equal((await survey(null)).key, OLD);
});

test("the list's words are in the key as a short hash, last, and only a change of them moves it", async () => {
  writeFileSync(list, "[]\n");
  const empty = await survey(list);
  assert.match(termOf(empty.key), /^[0-9a-f]{16}$/);
  assert.equal(empty.key, `${OLD} list:${termOf(empty.key)}`);
  writeFileSync(list, "[]\n");
  assert.equal((await survey(list)).key, empty.key, "the same words written again");
  writeFileSync(list, '[{"act":"7"}]\n');
  const one = await survey(list);
  assert.notEqual(one.key, empty.key, "an entry added");
  writeFileSync(list, "[]\n");
  assert.equal((await survey(list)).key, empty.key, "and taken out again");
});

test("a list that is named and can't be read moves the key, so a build is tried and stops loudly", async () => {
  writeFileSync(list, "[]\n");
  const good = await survey(list);
  const folder = join(dir, "a-folder");
  mkdirSync(folder, { recursive: true });
  for (const bad of [join(dir, "not-there.json"), folder]) {
    const r = await survey(bad);
    assert.equal(r.status, 0, "the survey itself goes on");
    assert.equal(termOf(r.key), "unreadable");
    assert.notEqual(r.key, good.key);
  }
});

test("nothing of the list or its path is printed, and what moved is said by name", async () => {
  writeFileSync(list, '[{"act":"7","by":"a-made-up-speaker"}]\n');
  const then = `${fn("key_term")}\n${fn("moved_terms")}\nmoved_terms ${JSON.stringify(OLD)} "$KEY"; echo "MOVED=$MOVED"`;
  for (const file of [list, join(dir, "not-there.json")]) {
    const r = await survey(file, { then });
    assert.match(r.out, /^MOVED=list$/m);
    assert.equal(r.said.length, 0);
    assert.doesNotMatch(r.err + r.out, /the-list|not-there|made-up/);
  }
});

test("the other terms are still read back out of a key that carries the list", () => {
  const key = `${keyWithStore(TOWN, "s".repeat(40), TOWN)} events:5:9 list:0123456789abcdef`;
  const seed = (name) => new RegExp(SCRIPT.match(new RegExp(`^${name}=.*s/(.*)/\\\\1/p`, "m"))[1].replace(/\\\(/g, "(").replace(/\\\)/g, ")")).exec(` "key": "${key}",`)?.[1];
  assert.deepEqual([seed("STORE_KEYED"), seed("INDEX_KEYED"), seed("EVENTS_KEYED")], ["s".repeat(40), TOWN, "5:9"]);
});
