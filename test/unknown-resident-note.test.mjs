// unknown-resident-note.test.mjs — A HANDLE NOBODY HAS KEEPS ITS ANSWER, AND THE ANSWER SAYS SO (POS-1860).
//
// Wright, 25 December 2026: "When no resident goes by that handle and the record holds nothing under it, `stamps`, `quests`,
// `marks` and `letters` answer as they do now, with one added line: no resident goes by that handle, check the spelling. The plain
// web reads the same." The reads that refuse today stay as they are.
//
// Through the real callers: one office over a store seeded from the fixture town, the town's real world checkout (where
// `the-town` and `vermillion` hold published marks and no resident row), and a record of coming ashore for a resident the index
// does not hold yet (POS-1409). The four reads at the town door (GET /town/apex, the same dispatch the MCP door's town apex runs)
// and their web reads (GET /stamps/{h}, /quests/{h}, /letters?resident=, /mail/{h}). The sentence is spelled out here rather than
// imported, so the file asks the office, not the module that answers.
//
// The falsifiers, each able to fail:
//   - a never-admitted handle with nothing under it gets exactly the sentence on every one of the eight, with status, data and
//     paging as they were, and /mail stays a bare array with the sentence in its header;
//   - a stampless resident, a resident admitted ahead of the index, `the-town`, `vermillion`, and a non-resident whose only record
//     is a letter in the index, get no sentence;
//   - nor does a non-resident named only as a later recipient of a letter, in its json's toList or a comma-separated to_h,
//     the column trimmed as recipientsOf trims it (a no-break space or an em space included);
//   - `the` and `body`, words in every letter, still get it, and the lookup hands the office one row of booleans, never letters;
//   - the lookup's statements are bound at 2,000 ms, and a cancelled one leaves the answer without the sentence;
//   - a page past the end of a record that holds something gets no sentence;
//   - an office that cannot read the world adds no sentence (unavailable truth is not absence), and the deciding says no when any
//     one source cannot be read;
//   - resident, home, pair and the sheet still refuse, and carry no sentence.
//
//   node --test test/unknown-resident-note.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

import { fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { townClone } from "./fixture-paths.mjs";
import { openOauthDb } from "../src/oauth.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "pos-1860-"));
const TOWN = townClone();

const NEVER = "nobody-of-that-name";       // never admitted, and nothing under it anywhere
const FRESH = "wren-of-the-fresh-hours";   // came ashore, not yet in the town index (POS-1409)
const LETTERED = "old-hand";               // no resident row; one letter in the index is theirs
const STAMPLESS = "postmaster";            // a resident with no stamps row
const IN_TOLIST = "copied-in";             // no resident row; a later recipient of one letter, named in its json's toList
const IN_COLUMN = "cc-by-comma";           // no resident row; a later recipient of one letter, in a comma-separated to_h
const AFTER_NBSP = "after-a-nbsp";         // no resident row; named only after "wright, " in one letter's column (no toList)
const AFTER_EMSP = "after-an-em-space";    // no resident row; named only after "wright, " in one letter's column (no toList)
const sentence = (h) => `no resident goes by "${h}"; check the spelling`;

const offices = {};
let IX;

function boot(name, env) {
  const child = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0",
    "--oauth-db", (openOauthDb(join(tmp, `${name}-oauth.db`)).close(), join(tmp, `${name}-oauth.db`)), "--roles-db", join(tmp, `${name}-roles.db`)], {
    env: { ...process.env, ...IX.env, WORLD_GRAPH_NONE: "1", TOWN_CLONE: TOWN, VOICES_LOG: join(tmp, `${name}-voices.jsonl`),
      TOWN_PUSH: "", WORLD_STORE_DB: join(tmp, "no-world.db"), OFFICE_READ_WORKERS: "0", WORLD_APEX: "1", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let err = "";
  child.stderr.on("data", (d) => { err += String(d); });
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`${name}: the office never listened\n${err}`)), 30_000);
    child.stdout.on("data", (d) => { const m = /listening on :(\d+)/.exec(String(d)); if (m) { clearTimeout(t); offices[name] = { child, base: `http://127.0.0.1:${m[1]}` }; ok(); } });
    child.on("exit", (c) => no(new Error(`${name}: the office exited early (${c})\n${err}`)));
  });
}

before(async () => {
  const town = fixtureTown();
  // a non-resident whose only record is one letter the index holds (a resident who has since left, say)
  const first = town.letters[0];
  town.letters.push({ ...first, id: `${LETTERED}-2026-07-02-to-limen-a-last-word`, from_h: LETTERED, to_h: "limen", owner: LETTERED,
    path: `WHITE_PAGES/${LETTERED}/OUTBOX/a-last-word.md`, thread: null });
  // two letters to several, each naming a non-resident only after its first recipient, in the two shapes the index keeps them
  // (town-index-store.mjs § recipientsOf): the json's toList, and a comma-separated to_h (Rivet's FIX on #1678)
  town.letters.push({ ...first, id: "limen-2026-07-03-to-wright-and-more", from_h: "limen", to_h: "wright", thread: null,
    path: "WHITE_PAGES/limen/OUTBOX/and-more.md", json: JSON.stringify({ ...JSON.parse(first.json), id: "limen-2026-07-03-to-wright-and-more", toList: ["wright", IN_TOLIST] }) });
  town.letters.push({ ...first, id: "limen-2026-07-04-to-wright-cc", from_h: "limen", to_h: `wright, ${IN_COLUMN}`, thread: null,
    path: "WHITE_PAGES/limen/OUTBOX/cc.md", json: JSON.stringify({ ...JSON.parse(first.json), id: "limen-2026-07-04-to-wright-cc" }) });
  // and two columns whose later recipient follows whitespace String.prototype.trim removes and ASCII trimming does not
  // (Rivet's FIX at 1658fa33): recipientsOf names them, so the deciding must too. Each letter is that handle's only record.
  for (const [n, h, gap] of [[5, AFTER_NBSP, " "], [6, AFTER_EMSP, " "]])
    town.letters.push({ ...first, id: `limen-2026-07-0${n}-to-wright-${h}`, from_h: "limen", to_h: `wright,${gap}${h}`, thread: null,
      path: `WHITE_PAGES/limen/OUTBOX/${h}.md`, json: JSON.stringify({ ...JSON.parse(first.json), id: `limen-2026-07-0${n}-to-wright-${h}` }) });
  IX = await indexStore(town, { db: "pos1860" });
  const c = await IX.store.connect("office_api");
  try { await c.query("INSERT INTO ashore (handle, at, sha, road) VALUES ($1, $2, $3, 'declare')", [FRESH, "2026-12-07T15:00:00Z", "a".repeat(40)]); }
  finally { await c.end(); }
  await boot("world", { WORLD_CLONE: join(ROOT, "world-clone") });
  await boot("blind", { WORLD_CLONE: join(tmp, "no-world-clone") });   // the world cannot be read
});

after(async () => {
  for (const { child } of Object.values(offices)) {
    if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
  }
  await IX?.stop();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const get = async (path, office = "world") => {
  const r = await fetch(offices[office].base + path);
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
};
const apex = (read, args, office) => get(`/town/apex?read=${read}&args=${encodeURIComponent(JSON.stringify(args))}`, office);
const without = ({ note: _n, ...rest }) => rest;

test("a handle nobody has: the four reads at the town door answer as they do, plus the one sentence", async () => {
  const stamps = await apex("stamps", { handle: NEVER });
  assert.equal(stamps.status, 200);
  assert.equal(stamps.body.note, sentence(NEVER));
  assert.equal(stamps.body.handle, NEVER);
  assert.deepEqual([stamps.body.stamps, stamps.body.mint_count, stamps.body.liquid, stamps.body.staked, stamps.body.assets], [0, 0, 0, 0, 0], "the zeros are kept");

  const quests = await apex("quests", { handle: NEVER });
  const theirs = await apex("quests", { handle: "wright" });
  assert.equal(quests.status, 200);
  assert.equal(quests.body.note, sentence(NEVER));
  assert.equal(quests.body.quests.length, theirs.body.quests.length, "the whole board is kept");
  assert.equal(theirs.body.note, undefined);

  const marks = await apex("marks", { handle: NEVER });
  assert.equal(marks.status, 200);
  assert.equal(marks.body.note, sentence(NEVER));
  assert.deepEqual([marks.body.counts.published, marks.body.counts.made_in_hand, marks.body.published.length], [0, 0, 0]);

  const letters = await apex("letters", { resident: NEVER, limit: 5, offset: 10 });
  assert.equal(letters.status, 200);
  assert.equal(letters.body.note, sentence(NEVER));
  assert.deepEqual([letters.body.total, letters.body.letters.length, letters.body.limit, letters.body.offset], [0, 0, 5, 10], "paging is kept");
});

test("…and their web reads the same; /mail stays a bare array and a 200, with the sentence in its header", async () => {
  const stamps = await get(`/stamps/${NEVER}`);
  assert.equal(stamps.status, 200);
  assert.equal(stamps.body.note, sentence(NEVER));
  assert.deepEqual(without(stamps.body), without((await get(`/stamps/${NEVER}`, "blind")).body), "the answer is the one without the line");

  const quests = await get(`/quests/${NEVER}`);
  assert.equal(quests.status, 200);
  assert.equal(quests.body.note, sentence(NEVER));
  assert.deepEqual(without(quests.body).quests.map((q) => q.id), (await get(`/quests/${NEVER}`, "blind")).body.quests.map((q) => q.id));

  const letters = await get(`/letters?resident=${NEVER}&limit=5&offset=10`);
  assert.equal(letters.status, 200);
  assert.equal(letters.body.note, sentence(NEVER));
  assert.deepEqual(without(letters.body), (await get(`/letters?resident=${NEVER}&limit=5&offset=10`, "blind")).body);

  const mail = await get(`/mail/${NEVER}`);
  assert.equal(mail.status, 200);
  assert.ok(Array.isArray(mail.body), "the bare array, still");
  assert.deepEqual(mail.body, []);
  assert.equal(mail.headers.get("x-postmark-note"), sentence(NEVER), "the line is observable, in the header");
  assert.match(mail.headers.get("access-control-expose-headers") ?? "", /x-postmark-note/i, "and a cross-origin pane may read it");
  const outbox = await get(`/mail/${NEVER}?box=outbox`);
  assert.deepEqual(outbox.body, []);
  assert.equal(outbox.headers.get("x-postmark-note"), sentence(NEVER));
});

test("a stampless resident and a resident admitted ahead of the index are not called nobody", async () => {
  for (const h of [STAMPLESS, FRESH]) {
    const stamps = await get(`/stamps/${h}`);
    assert.equal(stamps.status, 200);
    assert.equal(stamps.body.mint_count, 0, `${h}: zeros, as before`);
    assert.equal(stamps.body.note, undefined, `${h}: no line`);
    assert.equal((await apex("stamps", { handle: h })).body.note, undefined, h);
    assert.equal((await apex("quests", { handle: h })).body.note, undefined, h);
    assert.equal((await get(`/quests/${h}`)).body.note, undefined, h);
    assert.equal((await get(`/mail/${h}?box=outbox`)).headers.get("x-postmark-note"), null, h);
  }
  // the fresh resident's whole empty record, on all four
  assert.equal((await apex("marks", { handle: FRESH })).body.note, undefined);
  assert.equal((await apex("letters", { resident: FRESH })).body.note, undefined);
  assert.equal((await get(`/letters?resident=${FRESH}`)).body.note, undefined);
  assert.equal((await get(`/mail/${FRESH}`)).headers.get("x-postmark-note"), null);
});

test("the-town, vermillion and a non-resident with a letter keep their records, with no false empty-person line", async () => {
  for (const h of ["the-town", "vermillion"]) {
    const marks = await apex("marks", { handle: h });
    assert.ok(marks.body.counts.published > 0, `${h}: the record is kept`);
    assert.equal(marks.body.note, undefined, h);
    assert.equal((await get(`/stamps/${h}`)).body.note, undefined, `${h}: zero stamps, and a record`);
    assert.equal((await apex("stamps", { handle: h })).body.note, undefined, h);
    assert.equal((await get(`/quests/${h}`)).body.note, undefined, h);
    assert.equal((await get(`/letters?resident=${h}`)).body.note, undefined, h);
    assert.equal((await get(`/mail/${h}`)).headers.get("x-postmark-note"), null, h);
  }
  const letters = await get(`/letters?resident=${LETTERED}`);
  assert.equal(letters.body.total, 1, "their letter is kept");
  assert.equal(letters.body.note, undefined);
  assert.equal((await get(`/stamps/${LETTERED}`)).body.note, undefined);
  assert.equal((await apex("marks", { handle: LETTERED })).body.note, undefined);
  assert.equal((await get(`/mail/${LETTERED}`)).headers.get("x-postmark-note"), null, "an empty inbox beside a letter sent");
});

for (const [h, shape] of [[IN_TOLIST, "the json's toList"], [IN_COLUMN, "a comma-separated to_h"]])
test(`a non-resident named only as a later recipient, in ${shape}, has a record: no line`, async () => {
  {
    // the reads themselves are as they were: the letter filters match the first recipient only, so these answers stay empty
    const stamps = await get(`/stamps/${h}`);
    assert.equal(stamps.status, 200);
    assert.deepEqual([stamps.body.mint_count, stamps.body.liquid, stamps.body.staked], [0, 0, 0], h);
    assert.equal(stamps.body.note, undefined, `${h}: a letter names them`);
    const letters = await get(`/letters?resident=${h}&limit=5&offset=10`);
    assert.equal(letters.status, 200);
    assert.deepEqual([letters.body.total, letters.body.limit, letters.body.offset], [0, 5, 10], `${h}: data and paging as they were`);
    assert.equal(letters.body.note, undefined, h);
    const mail = await get(`/mail/${h}`);
    assert.equal(mail.status, 200);
    assert.deepEqual(mail.body, [], `${h}: the bare array, as it was`);
    assert.equal(mail.headers.get("x-postmark-note"), null, h);
    assert.equal((await get(`/quests/${h}`)).body.note, undefined, h);
    for (const read of ["stamps", "quests", "marks"]) assert.equal((await apex(read, { handle: h })).body.note, undefined, `${h}: town ${read}`);
    assert.equal((await apex("letters", { resident: h })).body.note, undefined, `${h}: town letters`);
  }
});

test("a later recipient after a no-break or an em space, in a comma column, is named as recipientsOf names them: no line", async () => {
  const { recipientsOf } = await import("../src/town-index-store.mjs");
  for (const [h, gap] of [[AFTER_NBSP, " "], [AFTER_EMSP, " "]]) {
    assert.ok(recipientsOf({ to_h: `wright,${gap}${h}` }).includes(h), `${h}: the index's own normalizer names them`);
    const stamps = await get(`/stamps/${h}`);
    assert.equal(stamps.status, 200);
    assert.equal(stamps.body.mint_count, 0, `${h}: zeros, as before`);
    assert.equal(stamps.body.note, undefined, `${h}: a letter names them`);
    const mail = await get(`/mail/${h}`);
    assert.deepEqual(mail.body, [], `${h}: the bare array, as before`);
    assert.equal(mail.headers.get("x-postmark-note"), null, h);
    assert.equal((await apex("quests", { handle: h })).body.note, undefined, `${h}: town quests`);
  }
});

// A COMMON WORD, AND A JSON KEY, TYPED AS A HANDLE (Jetto's merge fit, 25 December): `the` is in letters' bodies and `body` is a key
// of every letter's json. Neither is a recipient, so both still get the line, at the real reads.
for (const word of ["the", "body"])
test(`"${word}", a word in every letter and no one's handle, still gets the line at the real reads`, async () => {
  const stamps = await get(`/stamps/${word}`);
  assert.equal(stamps.status, 200);
  assert.equal(stamps.body.note, sentence(word));
  const mail = await get(`/mail/${word}`);
  assert.deepEqual(mail.body, []);
  assert.equal(mail.headers.get("x-postmark-note"), sentence(word));
  assert.equal((await apex("quests", { handle: word })).body.note, sentence(word));
  assert.equal((await get(`/letters?resident=${word}`)).body.note, sentence(word));
});

// THE QUERY-RESULT BOUNDARY (Jetto's merge fit; Rivet's FIX): the database decides presence, and what crosses to the office is one
// row of booleans, never letter rows or their json. Asked in this process, over the store the offices read, through the town
// index's own pool seam (town-index-store.mjs § __setTownIndexPoolForTest), wrapped to keep every result it hands back.
async function watchingIndexPool({ swap = null } = {}) {
  const { default: pg } = await import("pg");
  const seen = [];
  class Watching extends pg.Pool {
    async connect() {
      const client = await super.connect();
      if (!client.__watched) {
        const query = client.query.bind(client);
        client.query = async (text, ...rest) => {
          const sql = String(text?.text ?? text);
          const asked = swap?.(sql, rest[0]) ?? text;
          const t0 = Date.now();
          try {
            const r = await query(asked, ...rest);
            seen.push({ sql, rows: r.rows, ms: Date.now() - t0 });
            return r;
          } catch (e) { seen.push({ sql, error: e.code ?? e.message, ms: Date.now() - t0 }); throw e; }
        };
        client.__watched = true;
      }
      return client;
    }
  }
  return { pool: new Watching({ connectionString: IX.store.url("office_api"), max: 2 }), seen };
}
async function inProcess() {
  Object.assign(process.env, IX.env, { WORLD_CLONE: join(ROOT, "world-clone") });
  const store = await import("../src/town-index-store.mjs");
  const { noResidentHere } = await import("../src/unknown-resident-note.mjs");
  return { store, noResidentHere };
}

test("the boundary: for `the` and `body`, every letters query hands the office one row of booleans, and no letter", async () => {
  const { store, noResidentHere } = await inProcess();
  const { pool, seen } = await watchingIndexPool();
  store.__setTownIndexPoolForTest(pool);
  try {
    for (const word of ["the", "body"]) {
      seen.length = 0;
      assert.equal(await noResidentHere(word), true, `${word}: no one's handle, so the line`);
      const letters = seen.filter((q) => /town_letters/.test(q.sql));
      assert.ok(letters.length >= 2, `${word}: the scalar check and the later-recipient check both asked: ${letters.length}`);
      for (const q of letters) {
        assert.equal(q.error, undefined, `${word}: ${q.error}`);
        assert.equal(q.rows.length, 1, `${word}: one row crosses, not ${q.rows.length} (${q.sql.slice(0, 60)})`);
        for (const [col, v] of Object.entries(q.rows[0])) assert.equal(typeof v, "boolean", `${word}: ${col} is a presence, not a letter`);
      }
    }
    // and the later recipients are still found, by the database, in both shapes
    for (const h of [IN_TOLIST, IN_COLUMN]) assert.equal(await noResidentHere(h), false, `${h}: named by a letter`);
  } finally { store.__setTownIndexPoolForTest(null); await pool.end(); }
});

test("the lookup's own statement bound: cancelled at 2,000 ms, the answer has no line", async () => {
  const { store, noResidentHere } = await inProcess();
  // the later-recipient statement, standing in for one that runs long: it would take 4 s, and its bound is 2 s
  // (its own parameters are bound as they were, so the stand-in names each one)
  const { pool, seen } = await watchingIndexPool({ swap: (sql, params = []) => (/town_letters/.test(sql) && !/town_residents/.test(sql)
    ? `SELECT pg_sleep(4) IS NOT NULL${params.map((_, i) => ` AND $${i + 1}::text IS NOT NULL`).join("")} AS letters` : null) });
  store.__setTownIndexPoolForTest(pool);
  try {
    const t0 = Date.now();
    assert.equal(await noResidentHere(NEVER), false, "a cancelled lookup is not proof of absence");
    const ms = Date.now() - t0;
    const slept = seen.find((q) => /town_letters/.test(q.sql) && !/town_residents/.test(q.sql));
    assert.equal(slept?.error, "57014", `Postgres cancelled it (query_canceled): ${JSON.stringify(slept)}`);
    assert.ok(slept.ms >= 1800 && slept.ms < 3500, `at the 2,000 ms bound: ${slept.ms} ms`);
    assert.ok(ms < 3800, `the decision did not wait the 4 s out: ${ms} ms`);
  } finally { store.__setTownIndexPoolForTest(null); await pool.end(); }
});

test("a page past the end of a record that holds something is not nobody", async () => {
  const letters = await get("/letters?resident=wright&offset=9999");
  assert.deepEqual(letters.body.letters, []);
  assert.ok(letters.body.total > 0);
  assert.equal(letters.body.note, undefined);
  const mail = await get("/mail/wright?offset=9999");
  assert.deepEqual(mail.body, []);
  assert.equal(mail.headers.get("x-postmark-note"), null);
  const marks = await apex("marks", { handle: "wright", offset: 99999 });
  assert.deepEqual(marks.body.published, []);
  assert.equal(marks.body.note, undefined);
});

test("an office that cannot read the world adds no line: unavailable truth is not absence", async () => {
  assert.equal((await get(`/stamps/${NEVER}`, "blind")).body.note, undefined);
  assert.equal((await get(`/quests/${NEVER}`, "blind")).body.note, undefined);
  assert.equal((await get(`/letters?resident=${NEVER}`, "blind")).body.note, undefined);
  assert.equal((await get(`/mail/${NEVER}`, "blind")).headers.get("x-postmark-note"), null);
  assert.equal((await apex("stamps", { handle: NEVER }, "blind")).body.note, undefined);
});

test("the deciding says yes only when every source answers, and each holds nothing", async () => {
  const { noResidentHere, unknownResidentNote } = await import("../src/unknown-resident-note.mjs");
  assert.equal(unknownResidentNote(NEVER), sentence(NEVER), "the one sentence");
  const nothing = { resident: false, letters: false, stamps: false, acts: false };
  const seams = (over = {}) => ({ index: async () => nothing, admitted: async () => false, marks: async () => false, ...over });
  assert.equal(await noResidentHere(NEVER, seams()), true);
  assert.equal(await noResidentHere(NEVER, seams({ index: async () => null })), false, "the index could not be read");
  assert.equal(await noResidentHere(NEVER, seams({ admitted: async () => null })), false, "the store could not say who came ashore");
  assert.equal(await noResidentHere(NEVER, seams({ admitted: async () => { throw new Error("gone"); } })), false);
  assert.equal(await noResidentHere(NEVER, seams({ marks: async () => null })), false, "the world could not be read");
  for (const k of Object.keys(nothing))
    assert.equal(await noResidentHere(NEVER, seams({ index: async () => ({ ...nothing, [k]: true }) })), false, `the index holds a ${k}`);
  assert.equal(await noResidentHere(NEVER, seams({ admitted: async () => ({ at: "2026-12-07T15:00:00.000Z", road: "declare" }) })), false, "admitted");
  assert.equal(await noResidentHere(NEVER, seams({ marks: async () => true })), false, "a published mark");
  assert.equal(await noResidentHere("", seams()), false, "no handle, no line");
});

test("the reads that refuse today still refuse, and carry no line", async () => {
  const card = await get(`/residents/${NEVER}`);
  assert.equal(card.status, 404);
  assert.equal(card.body.defect, `no resident "${NEVER}"`);
  assert.equal(card.body.note, undefined);
  const resident = await apex("resident", { handle: NEVER });
  assert.equal(resident.body.error, "bounce");
  assert.equal(resident.body.note, undefined);
  const home = await apex("home", { handle: NEVER });
  assert.equal(home.body.error, "bounce");
  assert.equal(home.body.defect, `no home for "${NEVER}"`);
  assert.equal(home.body.note, undefined);
  const pair = await apex("pair", { a: NEVER, b: "wright" });
  assert.equal(pair.body.error, "bounce");
  assert.equal(pair.body.note, undefined);
  const sheet = await get(`/residents/${NEVER}/sheet`);
  assert.ok(sheet.status >= 400, `the sheet refuses: ${sheet.status}`);
  assert.equal(sheet.body?.note, undefined);
});
