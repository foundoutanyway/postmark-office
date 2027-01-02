// an-unread-record-decides-nothing.test.mjs — WHO IS INSIDE WHICH PLACE, WHILE THE STORE IS DOWN (POS-2231).
//
// The enter/exit record's newer passages are in the store. When that read fails, the record still answers, with its old part alone, and says so
// (`derived.incomplete`). Whoever decides by it took that for a good answer: where everyone stood long ago, for where they stand now.
//
// A real store, really stopped (`startStore({ own: true })`, `pause`), under the real callers: the doors refuse in words that say it passes and that
// nothing was changed, the listeners stop, the lists say they are unread, and a page goes on with who it knew to be inside. Then the store comes
// back, and the very next ask is answered: nobody waits on a failure that is over. Invented residents, a throwaway world with one dungeon in it.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";

const WORLD = worldClone();
const store = await startStore({ db: "an_unread_record", own: true });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const repo = tempDir("unread-record-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", ...a]);

const KEEP = "sbx-fort/the-keep", HALL = "sbx-fort/the-hall", LODGE = "sbx-fort/the-lodge", NOOK = "sbx-fort/the-nook", ROOT = "the-town/let-there-be-light";
const MARKS = [
  { id: ROOT, by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 }, body: "Synthetic world frame." },
  { id: KEEP, by: "sbx-fort", slug: "the-keep", kind: "dungeon", at: { x: 2000, y: 2000 }, extent: { w: 400, h: 400 }, body: "A keep with a hall in it." },
  { id: HALL, by: "sbx-fort", slug: "the-hall", kind: "sited", at: { x: 2000, y: 2000 }, extent: { w: 60, h: 60 }, body: "The hall." },
  { id: LODGE, by: "sbx-fort", slug: "the-lodge", kind: "sited", at: { x: 1000, y: 1000 }, extent: { w: 40, h: 40 }, body: "A lodge in the open." },
  { id: NOOK, by: "sbx-fort", slug: "the-nook", kind: "sited", at: { x: 1000, y: 1000 }, extent: { w: 10, h: 10 }, body: "A nook in the lodge." },
];
const key = (h) => ({ household: h, handles: new Set([h]) });
const ANN = key("sbx-ann"), BO = key("sbx-bo"), CY = key("sbx-cy");

let pool, world, apex, doors, sight, ledger, arrivals, acts;
if (!skip) {
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))) { mkdirSync(join(repo, "tools"), { recursive: true }); copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f)); }
  put("tools/where-is.mjs", `
export const NOWHERE = Object.freeze({ x: null, y: null, placed: false, source: null, mark_id: null });
export const QUAY_MARK_ID = "the-town/the-quay";
const HOMES = { "sbx-ann": { x: 2000, y: 2000 }, "sbx-bo": { x: 1000, y: 1000 }, "sbx-cy": { x: 2001, y: 2001 } };
export function homeOf(handle) { const h = HOMES[handle]; return h ? { ...h, mark_id: handle + "/home", placed: true, source: "home", parcel: { id: handle + "/home", at: h, extent: { w: 1, h: 1 } } } : NOWHERE; }
export function whereIs(handle) { const h = homeOf(handle); return h.placed ? { ...h, position: null } : NOWHERE; }
export function publicResidents() { return []; }
export function porchOf() { return null; }
export function householdOf() { return null; }
export function parcelsFor() { return []; }
export function parcelFor() { return null; }
export function sourceLabel() { return "home"; }
`);
  for (const { body, ...m } of MARKS) put(`WORLD/marks/${m.id === ROOT ? m.slug : m.id}/mark.md`, markRecord(m, body));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: MARKS }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  const { formatEnterExit } = await import(pathToFileURL(join(WORLD, "tools/enter-exit.mjs")).href);
  // THE OLD PART of the record: sbx-bo was in the lodge, long ago. Everything since is in the store.
  put("WORLD/enter-exit-ledger-frozen.md", `# the enter/exit ledger\n\n${formatEnterExit({ handle: "sbx-bo", act: "enters", mark: LODGE, at: 60, iso: "2026-07-15T00:00:00.000Z" })}\n`);
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git("add", "-A", "WORLD", "tools"); git("commit", "-qm", "synthetic canon");
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api"), connectionTimeoutMillis: 2000 }); pool.on("error", () => {});
  Object.assign(process.env, { WORLD_CLONE: repo, TOWN_CLONE: tempDir("unread-record-no-town-"), WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"),
    W2_PEN: "walk,say,hold", W2_GUARDS: "1", WORLD_APEX: "1", WORLD_PRESENCE: "1", WORLD_POSITIONS: "1", WORLD_MOVEMENT_V2: "1", VOICES_LOG: join(tempDir("unread-record-voices-"), "voices.jsonl") });
  // SINCE THEN: sbx-bo stepped out of the lodge; sbx-ann and sbx-cy went into the keep, and into its hall
  const c = await store.connect("world2_owner");
  const now = (Date.now() - Date.UTC(2026, 5, 12)) / (12 * 3600 * 1000), iso = new Date(Date.now() - 60_000).toISOString();
  const passed = (handle, act, marks) => c.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES ($1, $2, $3, $4, $5, 'frame', $6)",
    [iso, now - 0.01, handle, act === "enters" ? "enter" : "exit", marks.at(-1), JSON.stringify({ ledger: "WORLD/enter-exit-ledger.md", lines: marks.map((mark) => formatEnterExit({ handle, act, mark, at: now - 0.01, iso })) })]);
  await passed("sbx-bo", "exits", [LODGE]); await passed("sbx-ann", "enters", [KEEP, HALL]); await passed("sbx-cy", "enters", [KEEP, HALL]);
  await c.end();
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  [world, apex, doors, sight, ledger, arrivals, acts] = await Promise.all([import("../src/world.mjs"), import("../src/world-apex.mjs"), import("../src/world-crossings.mjs"), import("../src/creature-sight.mjs"), import("../src/enter-exit-ledger.mjs"), import("../src/arrival-entries.mjs"), import("../src/world2-acts.mjs")]);
}
after(async () => { if (!skip) (await import("../src/world2-pen.mjs")).__setPoolForTest(null); await pool?.end().catch(() => {}); await store.stop(); });

/** Who the last read had where is forgotten, as an enter or an exit forgets it, so each ask reads the record itself. */
const ask = async (run) => { sight.forgetOccupancy(); try { const r = await run(); return r?.error ? { refused: r } : { answer: r }; } catch (e) { return { refused: e }; } };
/** The office's own deps, whose pen must not be reached where it says so. */
const noPen = (extra = {}) => ({ ...apex.crossingDeps(), stop: null, land: null, record: async () => assert.fail("something was written"), ...extra });
const dry = { record: async () => ({ within: [], dry: true }) };
const row = { walk: "7", handle: "sbx-bo", household: "sbx-bo", mark: LODGE, accept: false, into_mark: null };
const walkTo = { who: "sbx-bo", key: BO, mark: LODGE, arrived: false, target: { x: 1000, y: 1000 }, arrivalCrossing: 9999, dueAt: Date.now(), walkActId: "7", household: "sbx-bo" };

/** Every caller that decides by the record: how it is asked, and what it answers while the record can be read. */
const DECIDES = {
  "entering a place": [() => doors.enterViaOffice(repo, { mark: LODGE }, BO, noPen(dry)), (r) => assert.deepEqual(r.entered?.at(-1)?.mark ?? r.entered?.at(-1), LODGE)],
  "stepping out": [() => doors.exitViaOffice(repo, {}, ANN, noPen()), (r) => assert.deepEqual([r.dungeon, r.awaiting?.effect], [KEEP, "confirm"])],
  "fleeing": [() => doors.exitViaOffice(repo, {}, ANN, noPen({ flee: true })), (r) => assert.equal(r.dungeon, KEEP)],
  "riding": [() => apex.rideDeps().within("sbx-ann"), (r) => assert.deepEqual(r, [KEEP, HALL])],
};
const PASSES = { code: 503, defect: "the record of who is inside which place could not be read just now", hint: "this passes in a moment: nothing was changed, so ask the same again" };
const isThePassingMoment = (r, what) => assert.deepEqual([r.refused?.code, r.refused?.defect, r.refused?.hint], [PASSES.code, PASSES.defect, PASSES.hint], `${what}: ${JSON.stringify(r).slice(0, 300)}`);
const inside = async (who) => [...await world.insidersHiddenFrom(who)].sort();

async function whileItCanBeRead() {
  const { derived } = await ledger.servedEnterExitLedger(repo);
  assert.deepEqual([derived.incomplete, derived.frozen_acts], [undefined, 1], "both parts of the record");
  for (const [what, [run, holds]] of Object.entries(DECIDES)) { const r = await ask(run); assert.equal(r.refused, undefined, `${what}: ${r.refused?.defect ?? r.refused}`); holds(r.answer); }
  const fenced = await ask(() => world.walkViaOffice(repo, { x: 900, y: 900 }, ANN));
  assert.deepEqual([fenced.refused?.code, /fenced to the room you entered/.test(fenced.refused?.defect)], [403, true], "a walk out through a wall");
  assert.equal((await ask(() => world.roomOfNowStrict("sbx-ann"))).answer, HALL, "a listener's room");
  const unheard = (await ask(() => world.hearersHiddenFrom(null))).answer;
  assert.deepEqual([unheard("sbx-ann"), unheard("sbx-bo")], [true, false], "a voice in the open is not heard in the hall");
  sight.forgetOccupancy();
  assert.deepEqual([await inside("sbx-bo"), await inside("sbx-cy"), await inside(null)], [["sbx-ann", "sbx-cy"], [], ["sbx-ann", "sbx-cy"]], "who is seen, from outside, from the hall, and on a page with no key");
}

test("while the store is down, whoever decides by the record waits or stops, and the first ask after it is answered", { skip }, async () => {
  await whileItCanBeRead();
  const said = await ask(() => world.worldSay({ text: "said in the hall" }, ANN));
  assert.equal(said.answer?.spoke, true, JSON.stringify(said).slice(0, 300));
  await store.pause();
  const old = await ledger.servedEnterExitLedger(repo);
  assert.equal(old.derived.incomplete, true);
  assert.match(old.ledger, /sbx-bo · enters/); assert.doesNotMatch(old.ledger, /sbx-ann|sbx-bo · exits/, "the record still answers, with its old part: sbx-bo in the lodge, and nobody in the keep");

  for (const [what, [run]] of Object.entries(DECIDES)) isThePassingMoment(await ask(run), what);
  isThePassingMoment(await ask(() => world.walkViaOffice(repo, { x: 900, y: 900 }, ANN)), "a walk");
  isThePassingMoment(await ask(() => world.walkViaOffice(repo, { x: 900, y: 900, exit: true }, ANN)), "a walk that says it leaves");
  assert.ok((await ask(() => world.roomOfNowStrict("sbx-ann"))).refused, "a listener stops (POS-887)");
  assert.ok((await ask(() => world.hearersHiddenFrom(null))).refused, "who hears a voice is unread, never everybody");
  const spoken = await ask(() => world.worldSay({ text: "said while nobody can tell where" }, CY));
  assert.deepEqual([spoken.refused?.code, spoken.refused?.defect, spoken.refused?.hint], [503, "the room you stand in could not be read just now", "this passes in a moment: nothing was said, so say the same again"]);
  assert.deepEqual([await world.outsideEveryRoom({ x: 1000, y: 1000 }), await world.outsideEveryRoom({ x: 2000, y: 2000 }), await world.outsideEveryRoom({ x: 2150, y: 2150 }), await world.outsideEveryRoom({})], [true, false, false, false],
    "the lodge in the open; the hall; the keep's own ground outside the hall; nowhere");
  const arrived = await arrivals.enterAtArrival(row, {}, { worldClone: repo, base: noPen(dry) }).then((answer) => ({ answer }), (error) => ({ error }));
  assert.equal(arrivals.arrivalOutcome(arrived.answer ?? arrived).held, PASSES.defect, "an entry due on arrival is kept and tried again");
  const planned = await arrivals.entryAtTheWalk(walkTo, { enter: (p, k, d) => doors.enterViaOffice(repo, p, k, d), crossingDeps: () => apex.crossingDeps(), queue: async () => assert.fail("queued") });
  assert.deepEqual([planned.queued, planned.why], [false, "the office could not ask the mark just now. Walk there and enter by hand"], "and a walk does not say the mark refused");

  sight.forgetOccupancy();
  assert.deepEqual([await inside("sbx-bo"), await inside(null)], [["sbx-ann", "sbx-cy"], ["sbx-ann", "sbx-cy"]], "a page goes on hiding whoever it knew to be inside");
  assert.deepEqual(await inside("sbx-cy"), ["sbx-ann"], "from the one in the same hall too, since where they stand is not known now; themselves they are never hidden from");

  await store.resume();
  await whileItCanBeRead();
  const then = await ask(() => world.worldSay({ text: "said while nobody can tell where" }, CY));
  assert.equal(then.answer?.spoke, true, "the same say, a moment later");
});

test("a landing after an exit is made all the same when only this read fails", { skip }, async () => {
  const landings = async () => { const c = await store.connect("world2_owner"); try { return (await c.query("SELECT payload FROM acts WHERE actor = 'sbx-bo' AND action = 'land'")).rows.length; } finally { await c.end(); } };
  assert.equal(await landings(), 0);
  acts.__setPoolForTest({ query: (sql, ...rest) => (/_ledger/.test(String(sql?.text ?? sql)) && /acts/.test(String(sql?.text ?? sql)) ? Promise.reject(new Error("timeout exceeded when trying to connect")) : pool.query(sql, ...rest)), connect: () => pool.connect() });
  try {
    assert.ok((await ask(() => world.roomOfNowStrict("sbx-ann"))).refused, "the record is unread");
    const r = await world.landAt(repo, { who: "sbx-bo", at: { x: 1001, y: 1001 }, why: "deposit", key: BO, exit: true });
    assert.deepEqual([r.recorded, r.exited], [true, undefined]);
  } finally { acts.__setPoolForTest(pool); }
  assert.equal(await landings(), 1, "never an exit to nowhere (POS-943)");
});

// Jetto, 1 January 2027, after it was measured that the store can still take a say while only this read fails (a busy moment, as at a gathering).
test("when only this read fails, a say out in the open goes through, and one on a dungeon's ground waits", { skip }, async () => {
  const c = await store.connect("world2_owner"), says = async () => (await c.query("SELECT actor, payload->>'room' AS room FROM acts WHERE action = 'say' AND payload->>'text' LIKE 'busy%' ORDER BY id")).rows;
  const clock = Date.now; Date.now = () => clock() + 60_000; // past the pause between two says
  acts.__setPoolForTest({ connect: () => pool.connect(), query: (sql, ...rest) => (/_ledger/.test(String(sql?.text ?? sql)) ? Promise.reject(new Error("timeout exceeded when trying to connect")) : pool.query(sql, ...rest)) });
  try {
    const open = await ask(() => world.worldSay({ text: "busy, in the open" }, BO));
    assert.equal(open.answer?.spoke, true, JSON.stringify(open).slice(0, 300));
    assert.equal(open.answer.where?.place != null, true, "and it is told where it was said");
    const hall = await ask(() => world.worldSay({ text: "busy, in the hall" }, CY));
    assert.deepEqual([hall.refused?.code, hall.refused?.hint], [503, "this passes in a moment: nothing was said, so say the same again"]);
    assert.deepEqual(await says(), [{ actor: "sbx-bo", room: null }]);
  } finally { Date.now = clock; acts.__setPoolForTest(pool); await c.end(); }
});

// Found by an independent reviewer (truey-1533, 1 January 2027): an act that leaves two places reads the record before each exit, so the read can
// fail when one exit is already written. The first read is the act's own, and each exit reads once more.
test("out of two places, when the record fails on the way: a landing is made, and a walk says which exit is written", { skip }, async () => {
  const { formatEnterExit } = await import(pathToFileURL(join(WORLD, "tools/enter-exit.mjs")).href);
  const c = await store.connect("world2_owner");
  const goesIn = async () => {
    const iso = new Date().toISOString(), at = (Date.now() - Date.UTC(2026, 5, 12)) / (12 * 3600 * 1000) - 0.0002;
    const { rows: [r] } = await c.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES ($1, $2, 'sbx-bo', 'enter', $3, 'frame', $4) RETURNING id",
      [iso, at, NOOK, JSON.stringify({ ledger: "WORLD/enter-exit-ledger.md", lines: [LODGE, NOOK].map((mark) => formatEnterExit({ handle: "sbx-bo", act: "enters", mark, at, iso })) })]);
    return r.id;
  };
  const since = async (id) => (await c.query("SELECT action, object FROM acts WHERE actor = 'sbx-bo' AND id > $1 ORDER BY id", [id])).rows.map((r) => (r.action === "exit" ? `exit ${r.object}` : r.action));
  /** The record can be read `n` times, and then not. */
  const readsLeft = (n) => {
    let seen = 0;
    acts.__setPoolForTest({ connect: () => pool.connect(), query: (sql, ...rest) => {
      const t = String(sql?.text ?? sql), record = /_ledger/.test(t) && /acts/.test(t);
      if (record && /count\(/.test(t)) seen += 1;
      return record && seen > n ? Promise.reject(new Error("timeout exceeded when trying to connect")) : pool.query(sql, ...rest);
    } });
  };
  try {
    for (const [n, exited] of [[0, undefined], [1, undefined], [2, [NOOK]], [9, [NOOK, LODGE]]]) {
      const id = await goesIn(); readsLeft(n); sight.forgetOccupancy();
      let r; try { r = await world.landAt(repo, { who: "sbx-bo", at: { x: 1300, y: 1300 }, why: "deposit", key: BO, exit: true }); } finally { acts.__setPoolForTest(pool); }
      assert.deepEqual([r.recorded, r.exited], [true, exited], `a landing, ${n} reads`);
      assert.deepEqual(await since(id), [...(exited ?? []).map((m) => `exit ${m}`), "land"], `a landing, ${n} reads: what is written`);
    }
    for (const n of [0, 1]) {
      const id = await goesIn(); readsLeft(n);
      let r; try { r = await ask(() => world.walkViaOffice(repo, { x: 1000, y: 1100, exit: true }, BO)); } finally { acts.__setPoolForTest(pool); }
      isThePassingMoment(r, `a walk, ${n} reads`);
      assert.deepEqual(await since(id), [], "and it is true: nothing was written");
    }
    const id = await goesIn(); readsLeft(2);
    let r; try { r = await ask(() => world.walkViaOffice(repo, { x: 1000, y: 1100, exit: true }, BO)); } finally { acts.__setPoolForTest(pool); }
    assert.deepEqual([r.refused?.code, r.refused?.defect, r.refused?.exited_first], [503, PASSES.defect, [NOOK]], JSON.stringify(r).slice(0, 300));
    assert.match(r.refused.hint, /^you have already stepped out of sbx-fort\/the-nook, and that is recorded\. The walk isn't\./);
    assert.deepEqual(await since(id), [`exit ${NOOK}`]);
  } finally { await c.end(); }
});

test("an office with no store answers with the old part, which is all it has", { skip }, async () => {
  const url = process.env.WORLD2_PG;
  delete process.env.WORLD2_PG;
  try { assert.match(await apex.crossingDeps().ledger(), /sbx-bo/); } finally { process.env.WORLD2_PG = url; }
});

test("[pin] the listeners of many ears are unread too when the rooms are", () => {
  const src = readFileSync(new URL("../src/world.mjs", import.meta.url), "utf8");
  assert.match(src, /try \{ of = await dungeonRoomOf\(\{ strict: true \}\); \} catch \{ return ears\.map\(\(\) => null\); \}/);
});
