// hold-record.test.mjs — the hold lane's record kept and moved by its delta
// (src/hold-record.mjs; LOGOS v2 lane O2, review-610 S5 and F1).
//
// "Compute only the delta": the keeper folds the history once into a base and
// applies each change as the acts above its cutoff. Proven here with injected
// readers (the keeping itself) and, on the embedded store, the high-water read's
// plan (EXPLAIN: by the class index, no scan of acts).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { holdRecordKeeper, HOLD_TOP_SQL } from "../src/hold-record.mjs";
import { foldUnits, kindEdgesOf, totalOf, UNIT_ACTION } from "../src/world-stacks.mjs";
import { liveHolder } from "../src/world-hold.mjs";
import { startStore } from "./helpers/embedded-store.mjs";

const make = (id, to, n, kind = "pocket-comet") => ({ seq: id, class: "holding", action: UNIT_ACTION.make, object: to, payload: { moves: [{ from: null, to, kind, n }] } });
const move = (id, from, to, n, kind = "pocket-comet") => ({ seq: id, class: "holding", action: UNIT_ACTION.give, object: to, payload: { moves: [{ from, to, kind, n }] } });
const hold = (id, thing, entity) => ({ act_id: String(id), entity, target: thing, policy: "cascade", born_at: new Date(1_800_000_000_000 + id).toISOString() });

/** A record whose acts become visible (commit) in an order of the test's choosing. */
function record() {
  const holding = [], attachments = [];
  const calls = { holding: [], attachments: [], top: 0 };
  return {
    commit: (r) => (r.target ? attachments : holding).push(r),
    calls,
    readers: {
      readTop: async () => { calls.top += 1; const ids = [...holding.map((r) => r.seq), ...attachments.map((r) => Number(r.act_id))]; return ids.length ? String(Math.max(...ids)) : null; },
      readHolding: async ({ afterId = null } = {}) => { calls.holding.push(afterId); return holding.filter((r) => afterId == null || r.seq > afterId).sort((a, b) => a.seq - b.seq); },
      readAttachments: async ({ afterId = null } = {}) => { calls.attachments.push(afterId); return attachments.filter((r) => afterId == null || Number(r.act_id) > afterId).sort((a, b) => Number(a.act_id) - Number(b.act_id)); },
    },
    full: () => foldUnits([...holding].sort((a, b) => a.seq - b.seq)),
  };
}

test("between two hold acts a read reuses the kept record; a change applies only the acts above the cutoff", async () => {
  const rec = record();
  for (let i = 1; i <= 20; i++) rec.commit(make(i, "x/bowl", 1));
  const k = holdRecordKeeper({ ...rec.readers, width: 5 });
  const a = await k.now();
  assert.equal(totalOf(a.fold, "x/bowl"), 20);
  assert.equal(a.cutoff, 15, "the base is folded through 20 − 5");
  const b = await k.now();
  assert.equal(b, a, "no change: the same record, no re-read");
  assert.deepEqual(rec.calls.holding, [null], "one full read, ever, so far");
  rec.commit(make(21, "x/bowl", 2));
  const c = await k.now();
  assert.equal(totalOf(c.fold, "x/bowl"), 22);
  assert.deepEqual(rec.calls.holding, [null, 15], "the change read only the acts above the cutoff");
});

test("F1 · THE OVERLAP: an act whose id was taken before a neighbour's but committed after it is picked up by the next read", async () => {
  const rec = record();
  for (const i of [1, 2, 3, 4, 5, 6, 8, 9, 10]) rec.commit(make(i, "x/bowl", 1)); // 7 has its id but has not committed
  const k = holdRecordKeeper({ ...rec.readers, width: 5 });
  assert.equal(totalOf((await k.now()).fold, "x/bowl"), 9);
  rec.commit(make(7, "x/bowl", 10)); // 7 commits late — after 10 was read
  rec.commit(make(11, "x/bowl", 1));
  const r = await k.now();
  assert.equal(totalOf(r.fold, "x/bowl"), 20, "act 7 is in: the window above the cutoff is re-read whole");
  assert.deepEqual(r.fold.kinds, rec.full().kinds, "the kept record equals a fold of the whole history");
});

test("F1 · SINGLE-FLIGHT: reads that arrive while a change is applied share one application", async () => {
  const rec = record();
  for (let i = 1; i <= 10; i++) rec.commit(make(i, "x/bowl", 1));
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const slow = { ...rec.readers, readHolding: async (o) => { await gate; return rec.readers.readHolding(o); } };
  const k = holdRecordKeeper({ ...slow, width: 5 });
  const reads = [k.now(), k.now(), k.now(), k.now()];
  release();
  const out = await Promise.all(reads);
  assert.ok(out.every((r) => r === out[0]), "one record for all four");
  assert.equal(k.stats().rebuilds, 1, "one application, however many asked");
  assert.deepEqual(rec.calls.holding, [null]);
});

test("the base advances when the window outgrows it, and stays equal to the whole fold — moves, holds and set-downs", async () => {
  const rec = record();
  let id = 0;
  const k = holdRecordKeeper({ ...rec.readers, width: 4, placesOf: async (drops) => new Map([...drops].map(([t, r]) => [t, { x: r.seq, y: 0 }])) });
  for (let round = 0; round < 12; round++) {
    rec.commit(make(++id, "x/bowl", 3));
    rec.commit(move(++id, "x/bowl", "cy", 1));
    rec.commit(hold(++id, `x/thing-${round % 3}`, round % 2 ? "cy" : "x/bowl"));
    if (round % 4 === 0) rec.commit({ seq: ++id, class: "holding", action: "drop", object: "x/thing-0", payload: {} });
    const r = await k.now();
    assert.deepEqual(r.fold.kinds, rec.full().kinds, `round ${round}: the fold`);
    for (let t = 0; t < 3; t++) {
      const all = [];
      // the whole history's holder, last row wins
      for (const a of (await rec.readers.readAttachments({}))) all.push(a);
      assert.equal(liveHolder(r.attachments, `x/thing-${t}`), liveHolder(all, `x/thing-${t}`), `round ${round}: who holds x/thing-${t}`);
    }
  }
  assert.ok(k.stats().cutoff > 0, "the base advanced");
  assert.ok(rec.calls.holding.filter((x) => x == null).length === 1, "and the whole history was read once");
});

const store = await startStore({ db: "hold_record_top" });
after(async () => { await store.stop(); });
test("F1 · the high-water read is answered by the class index, never a scan of acts", { skip: store.skip ?? false }, async () => {
  const c = await store.connect("world2_owner");
  try {
    await c.query("SET enable_seqscan = off"); // a plan that can only scan says so: it costs off the scale, and the plan shows it
    const plan = (await c.query(`EXPLAIN (COSTS OFF) ${HOLD_TOP_SQL}`)).rows.map((r) => r["QUERY PLAN"]).join("\n");
    assert.match(plan, /acts_class_idx/, plan);
    assert.doesNotMatch(plan, /Seq Scan on acts/, plan);
    assert.match(plan, /Index Cond: \(class = 'holding'::text\)/, plan);
    // the old form, for the record: an OR across class and action has no index to stand on, so the plan
    // walks acts backward from the newest by its primary key, filtering: every say and walk since the last hold act
    const old = (await c.query("EXPLAIN (COSTS OFF) SELECT max(id) FROM acts WHERE class = 'holding' OR action = ANY($1)", [["give", "take"]])).rows.map((r) => r["QUERY PLAN"]).join("\n");
    assert.match(old, /Filter: .*OR/, old);
  } finally { await c.end(); }
});

test("round 3 · K2: a late commit below a compacted cutoff is missed by the deltas — and picked up at the next settlement's full read", async () => {
  const rec = record();
  let epoch = 300;
  for (let i = 1; i <= 20; i++) if (i !== 7) rec.commit(make(i, "x/bowl", 1)); // 7 holds its id, uncommitted
  const k = holdRecordKeeper({ ...rec.readers, readEpoch: async () => epoch, width: 5 });
  assert.equal(totalOf((await k.now()).fold, "x/bowl"), 19);
  for (let i = 21; i <= 40; i++) rec.commit(make(i, "x/bowl", 1));
  await k.now();
  assert.ok(k.stats().cutoff > 7, "the window compacted past act 7");
  rec.commit(make(7, "x/bowl", 100)); // 7 commits now, below the cutoff
  rec.commit(make(41, "x/bowl", 1));
  assert.equal(totalOf((await k.now()).fold, "x/bowl"), 40, "inside one settlement the deltas cannot see below the cutoff: the bound");
  epoch = 301; // the next settlement
  const r = await k.now();
  assert.equal(totalOf(r.fold, "x/bowl"), 140, "the settlement's full read picks it up");
  assert.deepEqual(r.fold.kinds, rec.full().kinds);
  assert.equal(k.stats().fullReads, 2);
});

test("round 3 · K1: a failed rebuild leaves the kept state where it was — the next read tries again and answers the new record", async () => {
  const rec = record();
  for (let i = 1; i <= 10; i++) rec.commit(make(i, "x/bowl", 1));
  let fail = false;
  // the change fails while it COMPOSES (after its rows were read): probe K1's case
  const placesOf = async () => { if (fail) { fail = false; throw new Error("the store hiccuped"); } return new Map(); };
  const k = holdRecordKeeper({ ...rec.readers, placesOf, width: 5 });
  assert.equal(totalOf((await k.now()).fold, "x/bowl"), 10);
  for (let i = 11; i <= 15; i++) rec.commit(make(i, "x/bowl", 1));
  fail = true;
  await assert.rejects(k.now(), /hiccuped/);
  assert.equal(k.stats().top, "10", "the kept top did not move with a change that never composed");
  assert.equal(totalOf((await k.now()).fold, "x/bowl"), 15, "never the old record under the new top");
});

test("round 3 · K3: reversed clocks across the cutoff — attachments merge back into the readers' order (born_at first) before last-row-wins", async () => {
  const rec = record();
  for (let i = 1; i <= 12; i++) rec.commit(make(i, "x/bowl", 1));
  // act 3 (base) sets x/lamp down in a's hands at T+20; act 11 (window) gave it to b at T+10, its clock earlier
  rec.commit({ act_id: "3", entity: "a", target: "x/lamp", policy: "cascade", born_at: "2026-10-17T00:00:20Z" });
  rec.commit({ act_id: "11", entity: "b", target: "x/lamp", policy: "cascade", born_at: "2026-10-17T00:00:10Z" });
  const k = holdRecordKeeper({ ...rec.readers, width: 5 });
  const r = await k.now();
  assert.ok(r.cutoff >= 3 && r.cutoff < 11, "the two rows sit either side of the cutoff");
  assert.equal(liveHolder(r.attachments, "x/lamp"), "a", "the later clock wins, as the readers' ORDER BY has it");
});

test("round 3 · the legacy half of the high-water read: a frozen-era act above every hold act is the top", { skip: store.skip ?? false }, async () => {
  const c = await store.connect("world2_owner");
  try {
    await c.query("TRUNCATE acts CASCADE");
    await c.query("INSERT INTO acts (at,crossing,actor,action,object,class,payload,household) VALUES (now(),300,'cy','units:make','x/bowl','holding','{}','cy')");
    const { rows: [l] } = await c.query("INSERT INTO acts (at,crossing,actor,action,object,class,payload,household) VALUES (now(),300,'cy','legacy:attachment','x/lamp','legacy','{}','cy') RETURNING id::text");
    await c.query("INSERT INTO acts (at,crossing,actor,action,object,class,payload,household) VALUES (now(),300,'cy','say',NULL,'voice','{}','cy')");
    assert.equal((await c.query(HOLD_TOP_SQL)).rows[0].top, l.id, "the legacy act is the high water; the say after it is not a hold act");
  } finally { await c.end(); }
});

test("POS-688 · the owners fold with the record, across the base and its window: a take borrows, the owner's welcomed (a word) gives it", async () => {
  const rec = record();
  const words = [];
  const take = (id, actor) => ({ seq: id, class: "holding", action: "take", actor, object: "berthillon/a-cone", payload: { thing: "berthillon/a-cone", holder: actor } });
  rec.commit(take(1, "sb-ash"));
  for (let i = 2; i <= 12; i++) rec.commit(make(i, "x/bowl", 1));
  const readWords = async ({ afterId = null } = {}) => words.filter((w) => afterId == null || w.id > afterId);
  const k = holdRecordKeeper({ ...rec.readers, readWords, width: 5 });
  const a = await k.now();
  assert.ok(a.cutoff >= 1, "the take is in the base");
  assert.equal(a.owners.get("berthillon/a-cone").owner, "berthillon", "borrowed");
  assert.equal(a.owners.get("berthillon/a-cone").outing.acts.length, 1);
  words.push({ id: 13, actor: "berthillon", object: "berthillon/a-cone", payload: { stance: "welcomed", answers: "take", act: { act_id: "1", by: "sb-ash" } } });
  rec.commit(make(14, "x/bowl", 1));
  const b = await k.now();
  assert.equal(b.owners.get("berthillon/a-cone").owner, "sb-ash", "the word in the window reaches the take in the base");
});

// ── WHO OWNS WHAT, OR UNREAD (POS-1977) ─────────────────────────────────────

const GIVEN = "berthillon/a-cone";
/** A record in which sb-ash was given a thing for good: the take is act 1 and the word on it act 2, then "acts" more. "down" names the reads that do not answer. */
function givenRecord({ acts = 0, width = 5 } = {}) {
  const rec = record(), down = new Set(), asked = { words: 0, houses: 0 };
  rec.commit({ seq: 1, class: "holding", action: "take", actor: "sb-ash", object: GIVEN, payload: { thing: GIVEN, holder: "sb-ash" } });
  rec.commit(hold(1, GIVEN, "sb-ash"));
  const words = [{ id: 2, actor: "berthillon", object: GIVEN, payload: { stance: "welcomed", answers: "take", act: { act_id: "1", by: "sb-ash" } } }];
  let id = 2; const more = (n = 1) => { for (let i = 0; i < n; i++) rec.commit(make(++id, "x/bowl", 1)); };
  more(acts);
  const gate = { words: null };
  const k = holdRecordKeeper({ ...rec.readers, width,
    readWords: async ({ afterId = null } = {}) => { asked.words++; await gate.words; if (down.has("words")) throw new Error("no answer (test)"); return words.filter((w) => afterId == null || w.id > afterId); },
    houses: async () => { asked.houses++; return down.has("houses") ? null : (h) => h; } });
  return { k, rec, down, asked, more, gate, owner: (r) => r.owners && r.owners.get(GIVEN)?.owner };
}

test("POS-1977 · a read the owners rest on does not answer: the owners are unread; all else is there; the next asker has them, wherever the word stands", async () => {
  for (const which of ["words", "houses"]) for (const acts of [1, 40]) for (const warm of [false, true]) {
    const note = which + ", " + acts + " acts, " + (warm ? "a change to a kept record" : "the first read");
    if (which === "houses" && warm) continue; // the map is read once, with the whole record
    const w = givenRecord({ acts });
    if (warm) { assert.equal(w.owner(await w.k.now()), "sb-ash"); w.more(); }
    w.down.add(which);
    const r = await w.k.now({ owners: true });
    assert.equal(r.owners, null, note);
    assert.equal(liveHolder(r.attachments, GIVEN), "sb-ash", note + ": who holds what is there");
    assert.equal(totalOf(r.fold, "x/bowl"), acts + (warm ? 1 : 0), note + ": and the counts");
    assert.equal((await w.k.now({ owners: true })).owners, null, note + ": still unread while it does not answer");
    w.more(20); // the record moves on meanwhile, past the kept window
    assert.equal((await w.k.now({ owners: true })).owners, null, note);
    w.down.clear();
    assert.equal(w.owner(await w.k.now({ owners: true })), "sb-ash", note + ": the next asker has the owner");
    w.more(20);
    assert.equal(w.owner(await w.k.now()), "sb-ash", note + ": and it stays, as the window moves");
    assert.ok(w.k.stats().cutoff > 0, note + ": the base is kept again");
  }
});

test("POS-1977 · an ordinary read never waits on it, and still sets it right for the next; one asking at a time", async () => {
  const w = givenRecord({ acts: 3 });
  w.down.add("words"); await w.k.now(); w.down.clear();
  let open; w.gate.words = new Promise((r) => { open = r; });
  const before = w.asked.words;
  const early = await Promise.all([w.k.now(), w.k.now(), w.k.now()]); // answered while the asking is held open
  assert.ok(early.every((r) => r.owners === null && liveHolder(r.attachments, GIVEN) === "sb-ash"), "answered at once, the owners unread");
  assert.equal(w.asked.words, before + 1, "one asking, however many read");
  const waiting = w.k.now({ owners: true });
  open(); w.gate.words = null;
  assert.equal(w.owner(await waiting), "sb-ash", "a reader that needs the owner waits for it");
  assert.equal(w.owner(await w.k.now()), "sb-ash", "and the ordinary read after it has it too");
  assert.equal(w.asked.words, before + 1);
});

test("POS-1977 · an asking for an older record never answers for a newer one", async () => {
  const w = givenRecord({ acts: 3 });
  w.down.add("words"); await w.k.now();
  let open; w.gate.words = new Promise((r) => { open = r; });
  const old = w.k.now({ owners: true });
  await new Promise((r) => setImmediate(r));
  const held = w.gate.words; w.gate.words = null;
  w.more(); const moved = await w.k.now(); // a change, applied while the older asking is still open, and unread too
  assert.equal(moved.owners, null);
  w.down.clear();
  const r = await w.k.now({ owners: true });
  assert.equal(r.top, moved.top, "the newer record's own answer"); assert.equal(w.owner(r), "sb-ash");
  const applied = w.k.stats().rebuilds;
  open(); await held; await old;
  assert.equal((await w.k.now()).top, moved.top);
  assert.equal(w.k.stats().rebuilds, applied, "and the older one, answering late, replaces nothing: no change is applied again");
});

test("POS-1977 · a door about to decide is answered only by a read that began after it asked; an ordinary read still shares the one under way", async () => {
  const w = givenRecord({ acts: 3 });
  await w.k.now(); w.more();
  let open; w.gate.words = new Promise((r) => { open = r; });
  const older = w.k.now(); await new Promise((r) => setImmediate(r)); // its rows are read, and it is still under way
  const held = w.gate.words; w.gate.words = null; void held;
  w.more(); // an act lands after those rows
  const ordinary = w.k.now(), door = w.k.now({ decides: true }), door2 = w.k.now({ decides: true });
  await new Promise((r) => setImmediate(r));
  const runs = w.k.stats().rebuilds;
  open();
  assert.equal(totalOf((await older).fold, "x/bowl"), 4);
  assert.equal(await ordinary, await older, "an ordinary read shares the read under way");
  assert.equal(totalOf((await door).fold, "x/bowl"), 5, "the door has the act that landed before it asked");
  assert.equal(await door2, await door, "two doors share one read"); assert.equal(w.k.stats().rebuilds, runs + 1);
  const r = w.k.stats().rebuilds; await w.k.now({ decides: true });
  assert.equal(w.k.stats().rebuilds, r + 1, "and a door reads again even when nothing seems to have moved");
  w.down.add("words"); assert.equal((await w.k.now({ decides: true })).owners, null, "unread is still unread");
});

test("POS-1977 · the record is folded by the household map as it stands, and an unchanged map costs its print alone", async () => {
  const rec = record(), asked = { map: 0, print: 0 };
  // act 1 is a take, act 2 the word on it, by sb-jun
  rec.commit({ seq: 1, class: "holding", action: "take", actor: "sb-ash", object: GIVEN, payload: { thing: GIVEN, holder: "sb-ash" } });
  for (let i = 3; i <= 40; i++) rec.commit(make(i, "x/bowl", 1));
  const words = [{ id: 2, actor: "sb-jun", object: GIVEN, payload: { stance: "welcomed", answers: "take", act: { act_id: "1", by: "sb-ash" } } }];
  let house = {}, answers = true;
  const print = () => JSON.stringify(house);
  const k = holdRecordKeeper({ ...rec.readers, width: 5, readWords: async ({ afterId = null } = {}) => words.filter((w) => afterId == null || w.id > afterId),
    housesPrint: async () => { asked.print++; if (!answers) throw new Error("no answer (test)"); return print(); },
    houses: async () => { asked.map++; const now = { ...house }; return Object.assign((h) => now[h] ?? h, { print: print() }); } });
  const owner = (r) => r.owners?.get(GIVEN)?.owner;
  assert.equal(owner(await k.now()), "berthillon"); assert.ok(k.stats().cutoff > 2, "both acts are in the base");
  await k.now({ decides: true }); await k.now({ decides: true });
  assert.deepEqual([asked.map, k.stats().fullReads], [1, 1], "the map unchanged: neither it nor the whole record is read again");
  house = { "sb-jun": "berthillon" }; // the map changes, and nothing else does
  const r = await k.now({ decides: true });
  assert.equal(owner(r), "sb-ash", "a door's read"); assert.equal(r.houses("sb-jun"), "berthillon", "and says which map it was folded by");
  assert.deepEqual([asked.map, k.stats().fullReads], [2, 2]);
  house = {}; rec.commit(make(41, "x/bowl", 1)); // it changes back, and an act lands: an ordinary read of the moved record
  assert.equal(owner(await k.now()), "berthillon"); assert.equal(k.stats().fullReads, 3);
  // the print unread: the owners are unread, everything else is there, and the base is kept for when it answers
  answers = false; const blind = await k.now({ decides: true });
  assert.deepEqual([blind.owners, blind.houses, totalOf(blind.fold, "x/bowl")], [null, null, 39]);
  answers = true; assert.equal(owner(await k.now({ owners: true })), "berthillon"); assert.equal(k.stats().fullReads, 3, "the same map: no whole read for it");
  answers = false; await k.now({ decides: true }); house = { "sb-jun": "berthillon" }; answers = true; // it changed while it could not be read
  assert.equal(owner(await k.now({ owners: true })), "sb-ash"); assert.equal(k.stats().fullReads, 4);
});
