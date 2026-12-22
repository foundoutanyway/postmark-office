// site-refresh-store-as-of.test.mjs — POS-1522: the box's site refresh asks the office for its baked-store token and keys on it, as it does the index's version.
//
// THE INSTANCE. Much of what the site bakes is read from the office's own record and is in no git repo (the calendar, the quest and idea posts, the Spark
// register, the households). Nothing of it was in the refresh's key, so an amended event or a new idea reached its page only when some unrelated commit next
// moved the key. The office now states one token for those rows on its box door (src/baked-store-as-of.mjs; test/baked-store-as-of.test.mjs holds what moves it,
// on a real Postgres), and survey() carries it as a sixth, OPTIONAL input.
//
// WHAT THIS HOLDS, on the shipped store_as_of() and survey() run verbatim under bash (test/helpers/site-refresh-survey.mjs):
//   · the read: the box door's header, asked keylessly, printed bare; anything else is unknown, prints nothing and never fails the run;
//   · an office without the read (a 404): the key is the old key byte for byte;
//   · an office that answers: the key carries the token, after the world tags and before the index term;
//   · the read flaps (a 503, a refused connection, a restart): the key does not move;
//   · the token is read back out of the last key the way the index's version is, and reading one never disturbs the other;
//   · SITE_REFRESH_STORE_KEY=0 is its off: the read is never asked and the key is the five-input key;
//   · a moved key is said by the NAMES of the terms that moved, never a value; and the quiet line names the store only for what
//     the tick knows of it (read and unmoved, not readable, or not named at all when the key carries no token).
// deploy/site-refresh-selftest.sh holds the same cases on the whole script, on a POSIX box.
//
//   node --test test/site-refresh-store-as-of.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { SCRIPT, fn, keyBefore, keyWithStore, localOffice, runSurvey, surveyDir } from "./helpers/site-refresh-survey.mjs";

const TOWN = "a".repeat(40);
const TOKEN_1 = "1".repeat(40);
const TOKEN_2 = "2".repeat(40);

// the office: its index version (level with the town throughout), and the box door's answer for the store
let store = () => ({ status: 404, headers: {} });
const office = await localOffice({
  "/residents": () => ({ status: 200, headers: { "x-postmark-town-index-as-of": TOWN } }),
  "/box/baked-store-as-of": (req) => store(req),
});
after(() => office.close());
const answers = (token) => () => ({ status: 200, headers: { "x-postmark-baked-store-as-of": token } });

/** `store_as_of`, verbatim, under the script's own shell options, against `api`. */
function ask(api = office.api) {
  return new Promise((ok) => {
    const p = spawn("bash", ["-c", `set -Eeuo pipefail\nAPI=${JSON.stringify(api)}\n${fn("store_as_of")}\nout="$(store_as_of)"\nprintf '%s' "$out"`]);
    let out = "", err = "";
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; });
    p.on("close", (status) => ok({ out, status, err }));
  });
}

test("the token is the box door's own header, asked keylessly in one bounded request, and printed bare", async () => {
  office.asked.length = 0;
  store = answers(TOKEN_1);
  const r = await ask();
  assert.deepEqual([r.status, r.out], [0, TOKEN_1]);
  assert.equal(office.asked.length, 1, "one request");
  assert.equal(office.asked[0].url, "/box/baked-store-as-of", "the box door's own read");
  assert.deepEqual([office.asked[0].auth, office.asked[0].cookie], [null, null], "no credential rides it");
  store = () => ({ status: 200, headers: { "X-Postmark-Baked-Store-As-Of": TOKEN_2 } });
  assert.equal((await ask()).out, TOKEN_2, "header names are case-insensitive on the wire");
  assert.match(fn("store_as_of"), /curl -fsS --max-time 10 /, "bounded at ten seconds, as the index's read is");
});

test("UNKNOWN prints nothing and never fails the run: an office without the read, a 503, no header, a value that is not a plain token, an unreachable office", async () => {
  for (const [what, r] of [
    ["an office that has no such read (404)", () => ({ status: 404, headers: {} })],
    ["a 404 that carries the header anyway", () => ({ status: 404, headers: { "x-postmark-baked-store-as-of": TOKEN_1 } })],
    ["a 503", () => ({ status: 503, headers: { "x-postmark-baked-store-as-of": TOKEN_1 } })],
    ["no header", () => ({ status: 200, headers: {} })],
    ["a value with spaces", () => ({ status: 200, headers: { "x-postmark-baked-store-as-of": "two words" } })],
    ["a value over eighty characters", () => ({ status: 200, headers: { "x-postmark-baked-store-as-of": "c".repeat(81) } })],
    ["a value with shell metacharacters", () => ({ status: 200, headers: { "x-postmark-baked-store-as-of": "x;rm" } })],
  ]) {
    store = r;
    const got = await ask();
    assert.deepEqual([got.status, got.out], [0, ""], what);
  }
  const closed = await ask("http://127.0.0.1:9");   // nothing listens: the connection is refused
  assert.deepEqual([closed.status, closed.out], [0, ""], "an unreachable office is unknown, not an outage");
});

test("AN OFFICE WITHOUT THE READ: the key is the old key, byte for byte", async () => {
  store = () => ({ status: 404, headers: {} });
  const r = await runSurvey({ api: office.api, dir: surveyDir(TOWN) });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.key, keyBefore(TOWN, TOWN), "five inputs, spelled as they were: a script installed ahead of its office changes nothing");
  assert.equal(r.store, "");
  assert.deepEqual(r.said, []);
});

test("THE OFFICE ANSWERS: the key carries the token, after the world tags and before the index term; a moved token is a moved key", async () => {
  store = answers(TOKEN_1);
  const dir = surveyDir(TOWN);
  const one = await runSurvey({ api: office.api, dir });
  assert.equal(one.status, 0, one.err);
  assert.equal(one.key, keyWithStore(TOWN, TOKEN_1, TOWN));
  // the same token again, as the next tick reads it with the last key's token in hand: the same key, so the tick is quiet
  const again = await runSurvey({ api: office.api, dir, vars: { STORE_KEYED: TOKEN_1, INDEX_KEYED: TOWN } });
  assert.equal(again.key, one.key, "an unchanged store is an unchanged key");
  // THE POINT: the store moves and no git input does
  store = answers(TOKEN_2);
  const moved = await runSurvey({ api: office.api, dir, vars: { STORE_KEYED: TOKEN_1, INDEX_KEYED: TOWN } });
  assert.equal(moved.key, keyWithStore(TOWN, TOKEN_2, TOWN));
  assert.notEqual(moved.key, one.key, "a change that lives only in the store starts a pass");
});

test("THE READ FLAPS: a 503, a refused connection and an office mid-restart are not moved inputs, and the token comes back unchanged without a second build", async () => {
  const dir = surveyDir(TOWN);
  store = answers(TOKEN_1);
  const built = (await runSurvey({ api: office.api, dir })).key;
  for (const [what, r] of [
    ["a 503 (the store cannot be read)", () => ({ status: 503, headers: {} })],
    ["a 404 (an office rolled back to one without the read)", () => ({ status: 404, headers: {} })],
    ["a 200 with no header", () => ({ status: 200, headers: {} })],
  ]) {
    store = r;
    const blip = await runSurvey({ api: office.api, dir, vars: { STORE_KEYED: TOKEN_1, INDEX_KEYED: TOWN } });
    assert.equal(blip.status, 0, blip.err);
    assert.equal(blip.key, built, `${what}: the key keeps the token it last carried`);
    assert.equal(blip.store, "", `${what}: and the survey read nothing`);
  }
  store = answers(TOKEN_1);
  const back = await runSurvey({ api: office.api, dir, vars: { STORE_KEYED: TOKEN_1, INDEX_KEYED: TOWN } });
  assert.equal(back.key, built, "the same token after the blip: the same key");
});

test("ITS OFF: SITE_REFRESH_STORE_KEY=0 never asks the office and carries no token, whatever the last key held", async () => {
  store = answers(TOKEN_1);
  office.asked.length = 0;
  const off = await runSurvey({ api: office.api, dir: surveyDir(TOWN), vars: { STORE_KEY: "0" } });
  assert.equal(off.status, 0, off.err);
  assert.equal(off.key, keyBefore(TOWN, TOWN), "the five-input key, byte for byte, though the office would have answered");
  assert.equal(office.asked.filter((a) => a.url.startsWith("/box/")).length, 0, "the read was never asked");
  assert.match(SCRIPT, /^STORE_KEY="\$\{SITE_REFRESH_STORE_KEY:-1\}"\n\[ "\$STORE_KEY" != 0 \] \|\| STORE_KEYED=""$/m, "on unless it is 0; off, the token the last key held is dropped too");
  const on = await runSurvey({ api: office.api, dir: surveyDir(TOWN), vars: { STORE_KEY: "1" } });
  assert.equal(on.key, keyWithStore(TOWN, TOKEN_1, TOWN), "and on again, the token is back in the key");
});

test("the token is read back from the last key as the index's version is, each without disturbing the other", () => {
  const lines = SCRIPT.match(/^INDEX_KEYED="\$\([^\n]*\n(?:#[^\n]*\n)*STORE_KEYED="\$\([^\n]*\n/m);
  assert.ok(lines, "deploy/site-refresh.sh no longer reads INDEX_KEYED and then STORE_KEYED from the state file");
  const dir = surveyDir(TOWN);
  const state = join(dir, "state.json").replace(/\\/g, "/");
  const read = (key) => {
    // the state file exactly as build_once writes it
    writeFileSync(state, `{\n "key": "${key}",\n "built_at": "2026-12-10T00:00:00Z",\n "town_sha": "${TOWN}",\n "index_as_of": "",\n "site_main": "x",\n "release_tag": "x",\n "release_dir": "x"\n}\n`);
    const r = spawnSync("bash", ["-c", `set -Eeuo pipefail\nSTATE=${JSON.stringify(state)}\n${lines[0]}printf '%s|%s' "$INDEX_KEYED" "$STORE_KEYED"`], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.equal(read(keyBefore(TOWN, "")), "|", "the four-input key: neither");
  assert.equal(read(keyBefore(TOWN, "idx7")), "idx7|", "a key from before this change: the index's version, as before, and no token");
  assert.equal(read(keyWithStore(TOWN, TOKEN_1, "")), `|${TOKEN_1}`, "a token and no index version");
  assert.equal(read(keyWithStore(TOWN, TOKEN_1, "idx7")), `idx7|${TOKEN_1}`, "both");
  const missing = spawnSync("bash", ["-c", `set -Eeuo pipefail\nSTATE=${JSON.stringify(`${state}.absent`)}\n${lines[0]}printf '%s|%s' "$INDEX_KEYED" "$STORE_KEYED"`], { encoding: "utf8" });
  assert.deepEqual([missing.status, missing.stdout], [0, "|"], "no state file yet: neither, and the run goes on");
});

test("where it goes: into the key and nowhere else (it is not stamped: the site's stamper names its fields, and this is not one)", () => {
  const survey = fn("survey");
  assert.match(survey, /STORE_AS_OF="\$\(store_as_of\)"/, "survey asks it");
  assert.match(survey, /\[ -z "\$STORE_AS_OF" \] \|\| STORE_KEYED="\$STORE_AS_OF"/, "a read token becomes the keyed one; an unreadable one leaves it");
  assert.ok(survey.indexOf("level_index") < survey.indexOf('STORE_AS_OF="$(store_as_of)"'), "asked after the index is read and levelled");
  const build = fn("build_once");
  assert.doesNotMatch(build, /STORE_AS_OF|STORE_KEYED|BUILD_STORE/, "the pass hands the stamper nothing new");
});

// ── which inputs moved, by name; and a quiet line that claims only what the tick knows (POS-1522) ──

/** The shipped decision between the first survey and the first pass (quiet, or which inputs moved), run verbatim over a state file holding `last`. */
function decide({ last, key, storeAsOf = "", storeKeyed = "" }) {
  const block = SCRIPT.match(/^LAST="\$\([^\n]*\n[\s\S]*?\n(?:#[^\n]*\n)*if \[ -n "\$LAST" \]; then moved_terms [^\n]*moved since the last build[^\n]*\n/m);
  assert.ok(block, "deploy/site-refresh.sh no longer decides quiet-or-moved the way this test reads it");
  const dir = surveyDir(TOWN);
  const state = join(dir, "state.json").replace(/\\/g, "/");
  if (last != null) writeFileSync(state, `{\n "key": "${last}",\n "built_at": "2026-12-10T00:00:00Z"\n}\n`);
  const r = spawnSync("bash", ["-c", [
    "set -Eeuo pipefail",
    `STATE=${JSON.stringify(state)}`, `KEY=${JSON.stringify(key)}`, `TOWN_SHA=${JSON.stringify(TOWN)}`, 'TAG="release/2026-w50"',
    `STORE_AS_OF=${JSON.stringify(storeAsOf)}`, `STORE_KEYED=${JSON.stringify(storeKeyed)}`,
    'say() { echo "[site-refresh] $*"; }', "report() { :; }",
    fn("key_term"), fn("moved_terms"), block[0], 'echo "[the run goes on to build]"',
  ].join("\n")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split("\n");
}

test("MOVED TERMS, BY NAME: the survey says which inputs differ from the last build's key, and never a value", () => {
  const moved = (a, b) => {
    const r = spawnSync("bash", ["-c", `set -Eeuo pipefail\n${fn("key_term")}${fn("moved_terms")}moved_terms ${JSON.stringify(a)} ${JSON.stringify(b)}; printf '%s' "$MOVED"`], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const TOWN_2 = "b".repeat(40);
  assert.equal(moved(keyWithStore(TOWN, TOKEN_1, TOWN), keyWithStore(TOWN, TOKEN_1, TOWN)), "", "the same key: nothing");
  assert.equal(moved(keyWithStore(TOWN, TOKEN_1, TOWN), keyWithStore(TOWN, TOKEN_2, TOWN)), "store", "the store alone");
  assert.equal(moved(keyWithStore(TOWN, TOKEN_1, TOWN), keyWithStore(TOWN_2, TOKEN_1, TOWN_2)), "town, index", "a commit, with the index level with it");
  assert.equal(moved(keyBefore(TOWN, "old"), keyBefore(TOWN, TOWN)), "index", "the index catching up");
  assert.equal(moved(keyBefore(TOWN, TOWN), keyWithStore(TOWN, TOKEN_1, TOWN)), "store", "the first token an office states is a moved store");
  assert.equal(moved(keyWithStore(TOWN, TOKEN_1, TOWN), keyBefore(TOWN, TOWN)), "store", "and a token dropped (SITE_REFRESH_STORE_KEY=0) is one too");
  assert.equal(moved(keyBefore(TOWN, TOWN).replace("tag:release/2026-w50@", "tag:release/2026-w49@"), keyBefore(TOWN, TOWN)), "tag");
  assert.equal(moved(keyBefore(TOWN, TOWN).replace(/ world:[0-9a-f]+/, " world:0000"), keyBefore(TOWN, TOWN)), "world");
  assert.equal(moved(keyBefore(TOWN, TOWN).replace(/ site:[0-9a-f]+/, " site:0000"), keyBefore(TOWN, TOWN)), "site");

  // and the survey says it, once, before the first pass
  const started = decide({ last: keyWithStore(TOWN, TOKEN_1, TOWN), key: keyWithStore(TOWN, TOKEN_2, TOWN), storeAsOf: TOKEN_2, storeKeyed: TOKEN_2 });
  assert.deepEqual(started, ["[site-refresh] moved since the last build: store", "[the run goes on to build]"]);
  assert.doesNotMatch(started.join("\n"), new RegExp(`${TOKEN_1}|${TOKEN_2}`), "the token itself is never printed");
  assert.deepEqual(decide({ last: null, key: keyBefore(TOWN, TOWN) }), ["[site-refresh] no earlier build's key on this box: every input is new", "[the run goes on to build]"]);
});

test("THE QUIET LINE CLAIMS ONLY WHAT THE TICK KNOWS OF THE STORE: read and unmoved, unreadable, or not named at all", () => {
  // the line names the events too since POS-1654 (main's wording, taken at week 53's take of main); the store's clause follows it
  const BEFORE = "[site-refresh] quiet: town, site main, release/2026-w50, the settlement tags, the office index and the events are all where the last build left them";
  // no token in the key (an office that never stated one, or SITE_REFRESH_STORE_KEY=0): the line without a store clause, to the byte
  assert.deepEqual(decide({ last: keyBefore(TOWN, TOWN), key: keyBefore(TOWN, TOWN) }), [BEFORE]);
  // read this tick, and unmoved
  assert.deepEqual(decide({ last: keyWithStore(TOWN, TOKEN_1, TOWN), key: keyWithStore(TOWN, TOKEN_1, TOWN), storeAsOf: TOKEN_1, storeKeyed: TOKEN_1 }),
    [`${BEFORE}; so is the office's baked store`]);
  // not readable this tick: the key keeps its token, and the line says that is an assumption
  assert.deepEqual(decide({ last: keyWithStore(TOWN, TOKEN_1, TOWN), key: keyWithStore(TOWN, TOKEN_1, TOWN), storeAsOf: "", storeKeyed: TOKEN_1 }),
    [`${BEFORE}; the office's baked store could not be read this tick and is taken as unmoved`]);
});
