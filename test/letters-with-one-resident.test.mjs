// letters-with-one-resident.test.mjs — reading back with ONE correspondent, without paging everybody's mail.
//
//   EMBEDDED_PG_DIR=<dir with embedded-postgres> node --test test/letters-with-one-resident.test.mjs
//
// The defect: `town { read: "pair" }` held every letter between two residents and answered only the newest each way (`limit` was refused), and a box of mail
// could not be narrowed to one correspondent (`with` was refused), so the last five letters with a friend cost every page of both boxes back to the fifth.
//
//   1-3. pair: `limit: 5` is the last five each way; the walk visits every letter once; the answer is held under the page budget as served; bare is unchanged.
//   4-6. mail: `with:` on the inbox and the outbox, at the store, the MCP door and REST, composing with since/until and the pager, and naming itself.
//   7.   what is refused: an empty name, a name nobody has, a view that cannot be narrowed. Never the whole box in place of one friend's letters.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

import { fixtureTown, putValues } from "./fixture.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
import * as store from "../src/town-index-store.mjs";
import { openOauthDb } from "../src/oauth.mjs";
import { pairRead } from "../src/pair-read.mjs";
import { householdApex } from "../src/household-apex.mjs";
import { PAGE_BYTES, textBytes } from "../src/household-read-page.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ── the pair read, over plain rows (no store) ───────────────────────────────
const at = (n) => new Date(Date.UTC(2026, 0, 1) + n * 43_200_000).toISOString();
const row = (n, from, to, slug = "x") => ({ id: `${from}-${at(n).slice(0, 10)}-to-${to}-${slug}-${n}`, from_h: from, to_h: to, date: at(n).slice(0, 10), delivered_at: at(n), thread: n % 3 ? "new" : `${to}-earlier-${n}`, multi: null });
const ixOf = (rows) => ({
  hasResident: async () => true, lettersBetween: async () => rows, letterBodies: async () => new Map(), questBoard: async () => ({ quests: [] }), asOf: async () => "head",
});
const thread = (fromAda, fromBo, slug) => [...Array.from({ length: fromAda }, (_, i) => row(2 * i, "ada", "bo", slug)), ...Array.from({ length: fromBo }, (_, i) => row(2 * i + 1, "bo", "ada", slug))];

test("1 · pair with limit: 5 lists the last five letters each way, newest first, and says how many there are", async () => {
  const rows = thread(14, 12);
  const r = await pairRead({ a: "ada", b: "bo", limit: 5 }, { ix: ixOf(rows) });
  const want = (from) => rows.filter((x) => x.from_h === from).map((x) => x.id).reverse().slice(0, 5);
  assert.deepEqual(r.list.a_to_b.map((x) => x.id), want("ada"));
  assert.deepEqual(r.list.b_to_a.map((x) => x.id), want("bo"));
  assert.deepEqual(Object.keys(r.list.a_to_b[0]), ["id", "date", "delivered_at", "thread"]);
  assert.equal(r.list.a_to_b[0].id, r.latest.a_to_b.id, "the list opens on the letter `latest` names");
  assert.deepEqual(r.letters, { a_to_b: 14, b_to_a: 12 }, "the counts are still the whole correspondence");
  assert.deepEqual([r.total, r.shown, r.limit, r.offset, r.complete, r.next_offset], [26, 10, 5, 0, false, 5]);
  // fewer than five on one side: all of them, and no invented rows
  const short = await pairRead({ a: "ada", b: "bo", limit: 5 }, { ix: ixOf(thread(7, 2)) });
  assert.deepEqual([short.list.a_to_b.length, short.list.b_to_a.length, short.complete], [5, 2, false]);
  const none = await pairRead({ a: "ada", b: "bo", limit: 5 }, { ix: ixOf([]) });
  assert.deepEqual([none.list, none.complete, none.total], [{ a_to_b: [], b_to_a: [] }, true, 0]);
});

test("2 · asked for no page, the pair answers as it always has", async () => {
  const r = await pairRead({ a: "ada", b: "bo" }, { ix: ixOf(thread(14, 12)) });
  assert.deepEqual(Object.keys(r), ["read", "a", "b", "first", "letters", "latest", "milestones", "quote_rule", "letters_from", "as_of"]);
});

test("3 · every page as served is under the budget, and the walk visits every letter once, whatever the counts and the id lengths", async () => {
  for (const [x, y] of [[1, 0], [5, 5], [6, 5], [19, 40], [130, 3], [90, 210], [900, 800]]) for (const len of [4, 60, 180]) for (const limit of [1, 5, 20, 200]) {
    const rows = thread(x, y, "s".repeat(len));
    if (limit < 20 && x + y > 60) continue;
    const seen = { a_to_b: [], b_to_a: [] };
    let offset = 0;
    for (;;) {
      const r = await pairRead({ a: "ada", b: "bo", limit, offset }, { ix: ixOf(rows) });
      assert.ok(textBytes(r) <= PAGE_BYTES, `${x}/${y} id+${len} limit ${limit} offset ${offset}: ${textBytes(r)} bytes`);
      for (const k of ["a_to_b", "b_to_a"]) seen[k].push(...r.list[k].map((l) => l.id));
      if (r.complete) break;
      assert.ok(r.next_offset > offset, "the walk moves"); offset = r.next_offset;
    }
    assert.deepEqual(seen, { a_to_b: rows.filter((l) => l.from_h === "ada").map((l) => l.id).reverse(), b_to_a: rows.filter((l) => l.from_h === "bo").map((l) => l.id).reverse() });
  }
});

// ── the mail, over a real store ─────────────────────────────────────────────
let s, api, office, tmp, skip = null;
before(async () => {
  s = await startStore();
  if (s?.skip) { skip = s.skip; return; }
  tmp = mkdtempSync(join(tmpdir(), "one-resident-"));
  const db = fixtureTown();
  const letter = (id, from, to, date, delivered, extra = {}, box = "inbox") => putValues(db, "letters",
    [id, from, to, date, "new", box, box === "inbox" ? to : from, `WHITE_PAGES/${box === "inbox" ? to : from}/${box}/${id}.md`, JSON.stringify({ id, from, to, date, thread: "new", body: `Dear ${to}, a letter.`, ...extra }), delivered]);
  // a crowded box: one friend's twelve letters under three hundred from everybody else
  for (let i = 0; i < 300; i++) letter(`crowd-${i}`, `neighbour-${i % 40}`, "wright", at(151 + i).slice(0, 10), at(151 + i));
  for (let i = 0; i < 12; i++) letter(`friend-in-${String(i).padStart(2, "0")}`, "old-friend", "wright", at(150 + i * 4).slice(0, 10), at(150 + i * 4));
  for (let i = 0; i < 9; i++) letter(`friend-out-${i}`, "wright", "old-friend", at(151 + i * 4).slice(0, 10), at(151 + i * 4));
  letter("out-many", "wright", "someone", "2026-06-01", "2026-06-01T12:00:00.000Z", { toList: ["someone", "old-friend"] });
  letter("out-column", "wright", "someone, old-friend", "2026-06-02", "2026-06-02T12:00:00.000Z");
  letter("out-empty-list", "wright", "old-friend", "2026-06-03", "2026-06-03T12:00:00.000Z", { toList: [] });
  letter("out-never-arrived", "wright", "nul-friend", "2026-06-08", null, { toList: ["nul-friend"] });
  letter("out-near-name", "wright", "old-friend-two", "2026-06-04", "2026-06-04T12:00:00.000Z");
  letter("out-talks-about-it", "wright", "someone", "2026-06-05", "2026-06-05T12:00:00.000Z", { body: 'the field is called "toList": ["old-friend"]' });
  letter("out-nul", "wright", "nul-friend", "2026-06-06", "2026-06-06T12:00:00.000Z", { toList: ["nul-friend"], body: "a \u0000 in the words" });
  letter("out-nbsp", "wright", "someone,\u00a0nbsp-friend", "2026-06-07", "2026-06-07T12:00:00.000Z");
  // recipients beside words Postgres will not cast, and words that only look like them: each letter keeps everyone it was sent to
  const several = { toList: ["someone", "esc-friend"] };
  letter("esc-quoted-nul", "wright", "someone", "2026-06-09", "2026-06-09T12:00:00.000Z", { ...several, body: "in code a NUL is written \\u0000, and twice \\\\u0000" });
  letter("esc-real-nul", "wright", "someone", "2026-06-10", "2026-06-10T12:00:00.000Z", { ...several, body: "\u0000\u0000 a real one, beside \\\u0000" });
  letter("esc-half-emoji", "wright", "someone", "2026-06-11", "2026-06-11T12:00:00.000Z", { ...several, body: "cut short \ud83d" });
  letter("esc-half-quoted", "wright", "someone", "2026-06-12", "2026-06-12T12:00:00.000Z", { ...several, body: "it is written \\ud83d, and the whole one is \ud83d\ude00" });
  // a friend who was `quill`, then `wander`, and is `wanderer` now; `quillon` is somebody else, and `never-wrote` became `quiet-now`
  const RENAMED = [["in-quill", "quill", "wright"], ["in-wander", "wander", "wright"], ["in-wanderer", "wanderer", "wright"], ["in-quillon", "quillon", "wright"],
    ["out-quill", "wright", "quill"], ["out-wander", "wright", "someone", { toList: ["someone", "wander"] }], ["out-wanderer", "wright", "wanderer"], ["out-quillon", "wright", "quillon"]];
  RENAMED.forEach(([id, from, to, extra], i) => letter(`ren-${id}`, from, to, `2026-07-0${i + 1}`, `2026-07-0${i + 1}T12:00:00.000Z`, extra));
  const w = await s.connect("law_ingester"); await seedTownIndex(w, db); await w.end();
  const o = await s.connect("world2_owner");
  for (const [old, now] of [["quill", "wander"], ["wander", "wanderer"], ["never-wrote", "quiet-now"]]) await o.query("INSERT INTO household_pins (handle, login, gh_id, retired, renamed_to) VALUES ($1, 'friend-gh', 7001, '2026-07-01', $2)", [old, now]);
  await o.end();
  api = await s.connect("office_api");
  openOauthDb(join(tmp, "oauth.db")).close();
  const child = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0", "--oauth-db", join(tmp, "oauth.db"), "--roles-db", join(tmp, "roles.db")], {
    env: { ...process.env, WORLD_GRAPH_NONE: "1", TOWN_CLONE: join(tmp, "none"), WORLD_CLONE: join(ROOT, "world-clone"), VOICES_LOG: join(tmp, "v.jsonl"), TOWN_PUSH: "", WORLD_STORE_DB: join(tmp, "no.db"), OFFICE_READ_WORKERS: "0", WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") },
    stdio: ["ignore", "pipe", "pipe"] });
  office = { child, base: await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error("the office never listened")), 20_000);
    child.stdout.on("data", (d) => { const m = /listening on :(\d+)/.exec(String(d)); if (m) { clearTimeout(t); ok(`http://127.0.0.1:${m[1]}`); } });
    child.on("exit", (c) => no(new Error(`the office exited early (${c})`)));
  }) };
});
after(async () => {
  if (office?.child?.exitCode === null) { const gone = new Promise((ok) => office.child.on("exit", ok)); office.child.kill(); await gone; }
  if (api) await api.end().catch(() => {});
  if (s?.stop) await s.stop();
  if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const OUT = ["out-empty-list", "out-column", "out-many", ...Array.from({ length: 9 }, (_, i) => `friend-out-${i}`)];
test("4 · a box narrowed to one correspondent holds only their letters, counts only theirs, and says whose they are", async (t) => {
  if (skip) return t.skip(skip);
  const r = await store.mailList(api, "wright", "inbox", { with: "old-friend", limit: 5 });
  assert.deepEqual(r.letters.map((l) => l.id), ["friend-in-11", "friend-in-10", "friend-in-09", "friend-in-08", "friend-in-07"]);
  assert.deepEqual([r.with, r.total, r.shown, r.complete, r.next_offset], ["old-friend", 12, 5, false, 5]);
  const out = await store.mailList(api, "wright", "outbox", { with: "old-friend", limit: 200 });
  assert.deepEqual(new Set(out.letters.map((l) => l.id)), new Set(OUT), "a letter to several counts for each; a longer name that starts the same, and a body that quotes the field, do not");
  assert.equal(out.total, OUT.length);
  const whole = await store.mailList(api, "wright", "inbox", { limit: 1 });
  assert.ok(whole.total > 300 && !("with" in whole), "unasked, the box is the whole box and names nobody");
});

test("5 · with: composes with since, until and the pager", async (t) => {
  if (skip) return t.skip(skip);
  const day = (i) => at(150 + i * 4).slice(0, 10);
  const r = await store.mailList(api, "wright", "inbox", { with: "old-friend", since: day(3), until: day(8), limit: 2, offset: 2 });
  assert.deepEqual([r.total, r.letters.map((l) => l.id)], [6, ["friend-in-06", "friend-in-05"]]);
});

test("6 · REST /mail/{handle}?with= answers the same letters as its bare array, and a refusal keeps its status", async (t) => {
  if (skip) return t.skip(skip);
  const get = async (q) => { const r = await fetch(`${office.base}/mail/wright?${q}`); return [r.status, await r.json()]; };
  const [ok, letters] = await get("with=old-friend&limit=3");
  assert.deepEqual([ok, letters.map((l) => l.id)], [200, ["friend-in-11", "friend-in-10", "friend-in-09"]]);
  const [nobody, why] = await get("with=no-such-person");
  assert.deepEqual([nobody, why], [200, []], "the body stays the bare array (POS-1860)");
  const noted = await fetch(`${office.base}/mail/wright?with=no-such-person`);
  assert.equal(noted.headers.get("x-postmark-note"), 'no resident goes by "no-such-person"; check the spelling');
  assert.equal((await fetch(`${office.base}/mail/wright?with=old-friend`)).headers.get("x-postmark-note"), null);
  assert.deepEqual(await get(`with=${encodeURIComponent("κανείς")}`), [200, []], "a name a header cannot carry is still answered");
  assert.equal((await get("with="))[0], 422);
});

test("7 · an empty name and a view that cannot be narrowed are refused, never answered with everybody's mail", async (t) => {
  if (skip) return t.skip(skip);
  assert.deepEqual([store.withDefect(undefined), store.withDefect("old-friend"), store.withDefect(" ").code], [null, null, 422]);
  const key = { household: "keemin", handles: new Set(["wright"]) };
  for (const view of ["awaiting", "pending", "correspondents"]) {
    const r = await householdApex({ read: "mail", args: { view, with: "old-friend" } }, key, { strictFields: true });
    assert.deepEqual([r.error, r.code], ["bounce", 422], view); assert.match(r.hint, /read: "pair"/);
  }
});

test("8 · the note is followed as written: a narrowed box's next page is still that friend's, and a whole box says it can be narrowed", async (t) => {
  if (skip) return t.skip(skip);
  const { callTool } = await import("../src/mcp.mjs");
  process.env.WORLD2_PG = "1"; process.env.WORLD2_PG_URL = s.url("office_api");
  const ask = async (args) => { const r = await callTool("list_mail", { handle: "wright", ...args }, {}); return r?.content ? JSON.parse(r.content[0].text) : r; };
  const got = [];
  let args = { box: "inbox", with: "old-friend", limit: 5 };
  for (;;) {
    const r = await ask(args);
    got.push(...r.letters.map((l) => l.id));
    if (r.complete) break;
    const said = /call again with offset: (\d+), keeping with: "([^"]+)"/.exec(r.more_note);
    assert.ok(said, r.more_note);
    args = { box: "inbox", with: said[2], offset: Number(said[1]) }; // only what the note says
  }
  assert.deepEqual(got, Array.from({ length: 12 }, (_, i) => `friend-in-${String(11 - i).padStart(2, "0")}`));
  assert.match((await ask({ box: "inbox" })).more_note, /with: "<resident>" keeps only one correspondent's/);
});

test("9 · household { read: \"mail\", with } and the flat door answer one friend's letters in either box, and say when nobody has the name", async (t) => {
  if (skip) return t.skip(skip);
  const { callTool } = await import("../src/mcp.mjs");
  const { default: pg } = await import("pg");
  const pen = await import("../src/world2-pen.mjs");
  const pool = new pg.Pool({ connectionString: s.url("office_api"), max: 2 });
  const keep = { WORLD_CLONE: process.env.WORLD_CLONE, WORLD2_PG: process.env.WORLD2_PG, WORLD2_PG_URL: process.env.WORLD2_PG_URL };
  const key = { household: "keemin", handles: new Set(["wright"]) };
  try {
    Object.assign(process.env, { WORLD_CLONE: join(ROOT, "world-clone"), WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") });
    pen.__setPoolForTest(pool);
    const doors = {
      household: (box, args) => householdApex({ read: "mail", args: { view: box, ...args } }, key, { strictFields: true, clone: join(tmp, "none") }),
      flat: async (box, args) => { const r = await callTool("list_mail", { handle: "wright", box, ...args }, {}); return r?.content ? JSON.parse(r.content[0].text) : r; },
    };
    for (const [door, ask] of Object.entries(doors)) {
      const got = await ask("inbox", { with: " old-friend ", limit: 3 });
      assert.deepEqual([got.with, got.total, got.letters.map((l) => l.id)], ["old-friend", 12, ["friend-in-11", "friend-in-10", "friend-in-09"]], door);
      assert.match(got.more_note, /offset: 3, keeping with: "old-friend"/, door);
      assert.equal((await ask("outbox", { with: "old-friend" })).total, OUT.length, door);
      const no = await ask("inbox", { with: "" });
      assert.deepEqual([no.error, no.code, no.letters], ["bounce", 422, undefined], door);
      const nobody = await ask("inbox", { with: "old-frend" });
      assert.deepEqual([nobody.total, nobody.letters, nobody.note], [0, [], 'no resident goes by "old-frend"; check the spelling'], door);
      const number = await ask("inbox", { with: 7 });
      assert.deepEqual([number.total ?? 0, (number.letters ?? []).length], [0, 0], `${door}: a number is nobody's name, and never the whole box`);
      const quiet = await ask("inbox", { with: "limen", since: "2020-01-01", until: "2020-01-02" });
      assert.deepEqual([quiet.total, "note" in quiet], [0, false], `${door}: a real neighbour who hasn't written is not called a misspelling`);
    }
  } finally {
    pen.__setPoolForTest(null);
    await pool.end();
    for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test("10 · the pair is found by the database: every shape of recipient, and no letter's words cross to the office", async (t) => {
  if (skip) return t.skip(skip);
  const crossed = [];
  const spy = { query: async (...a) => { const r = await api.query(...a); if (/FROM town_letters/.test(a[0])) crossed.push(...r.rows); return r; } };   // the letters alone: who was renamed is asked of the register first (POS-2240)
  const rows = await store.lettersBetween(spy, "wright", "old-friend");
  assert.deepEqual(new Set(rows.map((r) => r.id)), new Set([...OUT, ...Array.from({ length: 12 }, (_, i) => `friend-in-${String(i).padStart(2, "0")}`)]));
  assert.equal(crossed.length, rows.length, "only this pair's letters cross");
  assert.deepEqual(Object.keys(crossed[0]).sort(), ["date", "delivered_at", "from_h", "id", "thread", "to_h"]);
  assert.deepEqual((await store.lettersBetween(api, "nul-friend", "wright")).map((r) => r.id), ["out-nul"], "and a letter that never arrived is no correspondence");
  assert.deepEqual((await store.lettersBetween(api, "wright", "nbsp-friend")).map((r) => r.id), ["out-nbsp"]);
  assert.deepEqual((await store.mailList(api, "wright", "outbox", { with: "nbsp-friend" })).letters.map((l) => l.id), ["out-nbsp"]);
});

test("11 · a letter to several keeps everyone it was sent to, whatever its words hold", async (t) => {
  if (skip) return t.skip(skip);
  const all = ["esc-half-emoji", "esc-half-quoted", "esc-quoted-nul", "esc-real-nul"];
  assert.deepEqual((await store.lettersBetween(api, "wright", "esc-friend")).map((r) => r.id).sort(), all);
  const box = await store.mailList(api, "wright", "outbox", { with: "esc-friend" });
  assert.deepEqual([box.total, box.letters.map((l) => l.id).sort()], [4, all]);
});

test("12 · a friend who was renamed is one friend: with: finds their letters under every name they have held, whichever name is asked", async (t) => {
  if (skip) return t.skip(skip);
  const { callTool } = await import("../src/mcp.mjs");
  const { default: pg } = await import("pg");
  const pen = await import("../src/world2-pen.mjs");
  const { __clearHouseCache } = await import("../src/household-deriver.mjs");
  for (const name of ["quill", "wander", "wanderer"]) {
    const inbox = await store.mailList(api, "wright", "inbox", { with: name });
    assert.deepEqual([inbox.with, inbox.total, inbox.letters.map((l) => l.id)], [name, 3, ["ren-in-wanderer", "ren-in-wander", "ren-in-quill"]], name);
    const outbox = await store.mailList(api, "wright", "outbox", { with: name });
    assert.deepEqual([outbox.total, outbox.letters.map((l) => l.id)], [3, ["ren-out-wanderer", "ren-out-wander", "ren-out-quill"]], name);
  }
  assert.deepEqual((await store.mailList(api, "wright", "inbox", { with: "quillon" })).letters.map((l) => l.id), ["ren-in-quillon"], "a longer name that starts the same is somebody else");
  // both ends renamed: the owner's box under every name of theirs, narrowed to every name of the friend's
  assert.deepEqual((await store.mailList(api, "wander", "outbox", { with: "wright" })).letters.map((l) => l.id), ["ren-in-wanderer", "ren-in-wander", "ren-in-quill"]);
  // a former name with no letter under it belongs to somebody: an empty box, and no word about spelling
  const pool = new pg.Pool({ connectionString: s.url("office_api"), max: 2 });
  const keep = { WORLD_CLONE: process.env.WORLD_CLONE, WORLD2_PG: process.env.WORLD2_PG, WORLD2_PG_URL: process.env.WORLD2_PG_URL };
  try {
    Object.assign(process.env, { WORLD_CLONE: join(ROOT, "world-clone"), WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") });
    pen.__setPoolForTest(pool); __clearHouseCache();
    const ask = async (name) => { const r = await callTool("list_mail", { handle: "wright", with: name }, {}); return r?.content ? JSON.parse(r.content[0].text) : r; };
    const former = await ask("never-wrote");
    assert.deepEqual([former.total, "note" in former], [0, false]);
    assert.match((await ask("never-lived")).note, /check the spelling/);
  } finally {
    pen.__setPoolForTest(null); __clearHouseCache(); await pool.end();
    for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  const web = await fetch(`${office.base}/mail/wright?with=never-wrote`);
  assert.deepEqual([web.status, await web.json(), web.headers.get("x-postmark-note")], [200, [], null]);
});

test("13 · the pair's own note is followed as written, and stays with the same two at the same pace", async () => {
  const rows = thread(14, 12);
  const seen = [];
  let args = { a: "ada", b: "bo", limit: 5 };
  for (;;) {
    const r = await pairRead(args, { ix: ixOf(rows) });
    seen.push(...r.list.a_to_b.map((l) => l.id), ...r.list.b_to_a.map((l) => l.id));
    if (r.complete) break;
    const said = /call again with offset: (\d+), keeping a: "([^"]+)", b: "([^"]+)" and limit: (\d+)$/.exec(r.more_note);
    assert.ok(said, r.more_note);
    args = { a: said[2], b: said[3], limit: Number(said[4]), offset: Number(said[1]) }; // only what the note says
  }
  assert.deepEqual(seen.sort(), rows.map((r) => r.id).sort());
});
