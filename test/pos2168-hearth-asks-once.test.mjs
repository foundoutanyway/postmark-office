// pos2168-hearth-asks-once.test.mjs — within one Hearth the same question is asked once, and the answer is the one it always was (POS-2168).
//
//   node --test test/pos2168-hearth-asks-once.test.mjs
//
//   1. askOnce alone: the same arguments are asked once; a failure, or a value its reader calls no answer, is forgotten; each asker gets its own copy.
//   2. THE SAME ANSWER, BYTE FOR BYTE: a Hearth equals the one composed from its parts' standalone calls, each asking for itself, as it was made before.
//   3. ONCE: no resident is looked up twice, no outsider's board read twice, the day's ledger is read once for all the days, and the trips to the store are
//      fewer than half.
//   4. A question that failed is asked again by the next part.
//   5. IT DIES WITH ITS ANSWER: the next Hearth sees what changed in between.
//   6. NOTHING IS SHARED: a Hearth held halfway, and one read beside it after a change, on the house's own key: each keeps its own town, and neither carries
//      an owner's word.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import pg from "pg";
import { askOnce } from "../src/ask-once.mjs";
import { hearthBundle } from "../src/hearth-bundle.mjs";
import { householdApex } from "../src/household-apex.mjs";
import { callTool } from "../src/mcp.mjs";
import { __setPoolForTest } from "../src/world2-acts.mjs";
import { poolFromClone, RECORD_ON } from "./registry-pool-stub.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { emptyTown, putValues } from "./fixture.mjs";
import { townClone, townModuleUrl } from "./fixture-paths.mjs";

const TOWN = townClone();
const SKIP = TOWN ? false : "no town clone beside the office: the quest board reads the town's own tools from it";
const HOUSE = "fixture-house";
const MEMBERS = ["r000", "r001", "r002", "r003"];
const OUT = ["out0", "out1", "out2", "out3", "out4"];
const DAY = new Date().toISOString().slice(0, 10);
const dayBefore = (n) => new Date(Date.parse(`${DAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

// ── a house of four, and five residents outside it, each of whom wrote with three of the four: fifteen pairs ──────────────────────────────────────────
const db = emptyTown();
const meta = (...v) => putValues(db, "meta", v);
meta("as_of", "first0000000000000000000000000000000000");
meta("town_path", "fixture");
meta("hydrated_counts", "{}");
if (TOWN) {
  const { townDay } = await import(townModuleUrl("tools", "quest-progress.mjs"));
  meta("quest_registry", readFileSync(join(TOWN, "quest-registry.json"), "utf8"));
  meta("quest_day", townDay());
}
for (const h of [...MEMBERS, ...OUT]) putValues(db, "residents", [h, JSON.stringify({ handle: h, is_office: false, last_active: `${dayBefore(1)}T10:00:00.000Z`,
  address: { data: { since: "2026-01-01", joined: "2026-06-10" } }, window_state: { hand_set: "2026-08-24", sections: [] } })]);
const letter = (id, from, to, day) => putValues(db, "letters", [id, from, to, day, null, "inbox", to, `WHITE_PAGES/${to}/inbox/${id}.md`,
  JSON.stringify({ id, from, to, body: `# ${id}\n\nA line from ${from}.` }), `${day}T08:00:00.000Z`]);
for (const [j, o] of OUT.entries()) for (let k = 0; k < 3; k++) { const m = MEMBERS[(j + k) % 4]; letter(`${o}-to-${m}`, o, m, dayBefore(2)); letter(`${m}-to-${o}`, m, o, dayBefore(1)); }
for (const h of [...MEMBERS, ...OUT]) putValues(db, "quest_progress", [h, 1, 1, 1, 1, 1, "[]", "[]"], ["handle", "send", "receive", "house_size", "house_send", "house_receive", "sent_to", "heard_from"]);
putValues(db, "quest_standing", ["r000", JSON.stringify({ depth: { eachWay: 5, best: 5, since: dayBefore(3), friends: [{ with: "out0", threshold: 5, date: dayBefore(3) }] } })], ["handle", "json"]);

const IX = await indexStore(db, { db: "pos2168" });
const IX_RESTORE = await IX.useInProcess();
const scratch = mkdtempSync(join(tmpdir(), "postmark-pos2168-"));
mkdirSync(join(scratch, "tools"), { recursive: true });
writeFileSync(join(scratch, "tools", "households.json"), JSON.stringify({ households: {
  [HOUSE]: { name: "Fixture", human: "FIX", accounts: [{ login: "fixture", id: 1 }], residents: MEMBERS } } }));
__setPoolForTest(poolFromClone(scratch));
const keep = { on: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
process.env.WORLD2_PG = RECORD_ON.WORLD2_PG;
process.env.WORLD2_PG_URL = RECORD_ON.WORLD2_PG_URL;

// every statement this process sends, and a way to hold or fail one: `on.query(text, params)` may return a promise to wait for first
const real = pg.Client.prototype.query;
const on = { query: null };
pg.Client.prototype.query = function (...a) {
  const held = on.query?.(typeof a[0] === "string" ? a[0] : a[0]?.text ?? "", a[1] ?? []);
  return held ? held.then(() => real.apply(this, a)) : real.apply(this, a);
};
after(async () => {
  pg.Client.prototype.query = real;
  __setPoolForTest(null);
  if (keep.on === undefined) delete process.env.WORLD2_PG; else process.env.WORLD2_PG = keep.on;
  if (keep.url === undefined) delete process.env.WORLD2_PG_URL; else process.env.WORLD2_PG_URL = keep.url;
  await IX_RESTORE(); await IX.stop();
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const NOW = Date.now();
const ownerKey = { household: HOUSE, handles: new Set(MEMBERS) };
const ctx = () => ({ clone: TOWN, asOf: null, nowMs: NOW });
const hearth = (key = null) => householdApex({ read: "hearth", household: HOUSE }, key, ctx());
const standalone = (via) => via.door === "household"
  ? householdApex({ read: via.read, args: via.args }, null, ctx())
  : callTool({ posts: "read_posts", feed: "read_feed", pair: "read_pair" }[via.read], via.args, { db: null, key: null, asOf: null, canWrite: false, clone: TOWN });
/** As sent, with the walkers roll's own running clock (a number, `at`) held: it moves between any two calls. */
const sent = (v) => JSON.stringify(v, (k, x) => (k === "at" && typeof x === "number" ? 0 : x));
/** What `fn` asked of the store: each statement's text with its values, and how often. */
async function asked(fn) {
  const seen = new Map();
  on.query = (text, params) => { const k = `${text.replace(/\s+/g, " ").trim()} ${JSON.stringify(params)}`; seen.set(k, (seen.get(k) ?? 0) + 1); };
  try { await fn(); } finally { on.query = null; }
  return seen;
}
/** The index's own pen, which deletes and inserts (never updates), in one transaction as the ingest writes. */
async function ingest(...statements) {
  const w = await IX.store.connect("law_ingester");
  try { await w.query("BEGIN"); for (const [sql, params] of statements) await w.query(sql, params); await w.query("COMMIT"); } finally { await w.end(); }
}
const moveIndex = (to) => ingest(["DELETE FROM town_meta WHERE key = 'as_of'"], ["INSERT INTO town_meta (key, value, digest) VALUES ('as_of', $1, 'moved')", [to]]);

test("1 · askOnce: once for the same arguments, a failure is forgotten, each asker has its own copy", async () => {
  let n = 0;
  const f = askOnce(async (x) => { n++; if (x === "bad" && n < 3) throw new Error("no answer"); return { x, n }; });
  const [a, b] = await Promise.all([f("one"), f("one")]);
  assert.deepEqual([a, b, n], [{ x: "one", n: 1 }, { x: "one", n: 1 }, 1]);
  a.x = "changed";
  assert.equal((await f("one")).x, "one", "what one asker did to its copy, no other sees");
  await assert.rejects(f("bad"), /no answer/);
  assert.equal((await f("bad")).n, 3, "asked again after the failure");
  let m = 0;
  const g = askOnce(async () => ({ ids: m++ ? ["an-idea"] : null }), { answered: (r) => r.ids !== null });
  assert.deepEqual([await g(), await g(), await g(), m], [{ ids: null }, { ids: ["an-idea"] }, { ids: ["an-idea"] }, 2], "a value that is no answer is not kept");
});

test("2 · the same answer, byte for byte, as when every part asks for itself", { skip: SKIP }, async () => {
  const one = await hearth();
  assert.equal(one.error, undefined, JSON.stringify(one).slice(0, 400));
  assert.equal(one.parts.pairs.length, 15);
  assert.equal(one.parts.days.length, 4);
  const before = await hearthBundle({ slug: HOUSE, nowMs: NOW }, standalone);
  assert.equal(sent(one), sent(before));
  const quests = one.parts.house.data.quests;
  assert.ok(MEMBERS.every((h) => quests[h]?.quests?.length), "the boards are real ones, not reads that failed alike");
  const met = one.parts.pairs.find((p) => p.via.args.a === "r000" && p.via.args.b === "out0");
  assert.deepEqual(met.data.milestones, [{ threshold: 5, date: dayBefore(3), by: "r000" }], "and a remembered board still gives a pair its milestone");
});

test("3 · each question once: a resident, a board, the day's ledger; fewer than half the trips", { skip: SKIP }, async () => {
  const seen = await asked(hearth);
  const of = (re) => [...seen].filter(([k]) => re.test(k));
  const looked = of(/^SELECT 1 FROM town_residents WHERE handle = \$1 /);
  // (the house part's one doorstep looks its own resident up inside its own read, which is not the index's hasResident)
  for (const [k, n] of looked) assert.ok(n <= (k.includes('"r000"') ? 2 : 1), `${n} x ${k}`);
  assert.equal(looked.length, 9, "each of the nine residents");
  const boards = of(/FROM town_quest_progress WHERE handle = \$1 /);
  assert.equal(boards.length, 9);
  for (const h of OUT) assert.equal(boards.find(([k]) => k.includes(`"${h}"`))[1], 1, `${h}'s board, in three pairs`);
  const before = await asked(() => hearthBundle({ slug: HOUSE, nowMs: NOW }, standalone));
  const ledger = (m) => m.get("SELECT max(seq) AS s FROM stamp_lines []");
  assert.deepEqual([ledger(before), ledger(seen)], [6, 3], "the ties' window, the last twelve hours and the day: three windows, not one for each of the four days");
  const trips = (m) => m.get("BEGIN READ ONLY []");
  assert.ok(trips(seen) < trips(before) / 2, `${trips(seen)} trips, ${trips(before)} when every part asks for itself`);
});

test("4 · a question that failed is asked again by the next part", { skip: SKIP }, async () => {
  let failed = 0;
  on.query = (text, params) => (/FROM town_quest_progress WHERE handle/.test(text) && params[0] === "out1" && failed++ === 0 ? Promise.reject(new Error("the board could not be read")) : null);
  let one;
  try { one = await hearth(); } finally { on.query = null; }
  const pairs = one.parts.pairs.filter((p) => p.via.args.b === "out1");
  assert.equal(pairs.length, 3);
  assert.deepEqual(pairs.map((p) => p.data.milestones_unavailable !== undefined), [true, false, false], "the one that met the failure says so; the next two asked again");
  assert.equal(failed, 2, "and the second answer was kept");
});

test("5 · it dies with its answer: the next Hearth sees what changed in between", { skip: SKIP }, async () => {
  const dates = (h) => new Set([h.parts.house, ...h.parts.days, ...h.parts.pairs].map((p) => p.data.as_of));
  const one = await hearth();
  await moveIndex("second000000000000000000000000000000000");
  await ingest(["DELETE FROM town_residents WHERE handle = 'r003'"]);
  const two = await hearth();
  assert.deepEqual([...dates(one)], ["first0000000000000000000000000000000000"]);
  assert.deepEqual([...dates(two)], ["second000000000000000000000000000000000"]);
  assert.equal(one.parts.days.length, 4);
  assert.deepEqual(two.parts.days.map((d) => d.via.args.handle), ["r000", "r001", "r002"], "r003 is gone from the index, and from the next Hearth");
});

test("6 · two Hearths at once share nothing, on the house's key or without one", { skip: SKIP }, async () => {
  await moveIndex("third0000000000000000000000000000000000");
  let go, reached;
  const gate = new Promise((r) => { go = r; });
  const there = new Promise((r) => { reached = r; });
  let first = true;
  on.query = (text) => { if (first && /^SELECT id, json FROM town_letters WHERE id = ANY/.test(text)) { first = false; reached(); return gate; } return null; };
  let held, beside;
  try {
    const visitor = hearth();                  // stops at its first pair, with the house, the ties and the days already asked
    await Promise.race([there, visitor.then(() => { throw new Error("the Hearth ended without stopping at a pair: this test holds nothing"); })]);
    await moveIndex("fourth000000000000000000000000000000000");
    beside = await hearth(ownerKey);           // read whole while the other waits
    go();
    held = await visitor;
  } finally { go(); on.query = null; }
  const pairDates = (h) => [...new Set(h.parts.pairs.map((p) => p.data.as_of))];
  assert.deepEqual(pairDates(held), ["third0000000000000000000000000000000000"], "the one that began before the change keeps its own moment to its end");
  assert.deepEqual(pairDates(beside), ["fourth000000000000000000000000000000000"], "the one beside it asked for itself");
  const again = await hearth();
  assert.equal(sent(again), sent(beside), "and the owner's Hearth is the visitor's: no word of the key's in it");
});
