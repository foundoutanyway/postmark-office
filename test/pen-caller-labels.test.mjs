// pen-caller-labels.test.mjs — POS-1697: every physical borrow from the pen pool names its fixed caller in `application_name`.
//
//   node --test test/pen-caller-labels.test.mjs
//
// The label is the code's (pen-caller-labels.mjs § PEN_CALLERS), never the request's, and it is on the borrowed connection from before
// the borrower's first statement until the connection is back, then the pool's own name again. What is shown here:
//   1. THE REAL STORE, as the sentinel sees it (pg_stat_activity, from a second session) and as the session sees itself (SHOW):
//      a. setup: the name is on the connection BEFORE its BEGIN, while it is still idle outside any transaction;
//      b. held: idle in a transaction, it carries the name;
//      c. concurrent distinct callers each carry their own, and never each other's;
//      d. ONE client reused (a pool of one) after a success, a callback error and an SQL error: each borrow sees only its own name and
//         the pool's name in between, never the last borrower's;
//      e. the pooled session lock's road (mark-stake-lock.mjs § withMarkHeld, `connection: "pool"`): named `mark-lock`, still untracked,
//         the lock held outside any transaction, and the next borrower of the same client does not inherit the name;
//      f. the resolver's road (world2-pen.mjs § officeWrite → sessionKeysVia): its registry reads are `session-keys` borrows of their
//         own, before and outside the write's transaction, the writer's transaction carries the writer's name, and the registry cache
//         is kept (a second write does not ask again).
//   2. STRICT DOUBLES for what the real store will not do on demand: a reset that fails discards, a label that fails discards and runs
//      nothing, a borrower that already discarded is not reset, and the borrower's own result or error is what the caller gets.
//   3. THE CATALOG: short ASCII tokens, `unnamed` for anything else, within 63 bytes and the sentinel's 60 characters.
//   4. THE INVENTORY: every borrowing module takes its pen through `penFor` with its own name; both readTownIndex branches carry it.
//   5. The fakes model the added SQL and still refuse SQL they do not model.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { startStore } from "./helpers/embedded-store.mjs";
import { PEN_CALLERS, PEN_CALLER_DEFAULT, penCaller, penCallerLabel, penLabelBase } from "../src/pen-caller-labels.mjs";
import { storePoolOptions, onPenClient, penBorrowNamed, labelledQueryable, penHeld } from "../src/store-pool.mjs";
import * as pen from "../src/world2-pen.mjs";
import { withMarkHeld } from "../src/mark-stake-lock.mjs";
import { __clearHouseCache } from "../src/household-deriver.mjs";
import { readTownIndex, __setTownIndexPoolForTest } from "../src/town-index-store.mjs";
import { makeActsPen } from "./acts-pen-stub.mjs";
import { Pool as FakePool, resetStore } from "./helpers/fake-pen.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NAME_SQL = "SELECT set_config('application_name', $1, false)";
const KEEP = Object.fromEntries(["WORLD2_PG", "WORLD2_PG_URL"].map((k) => [k, process.env[k]]));
const restore = () => { for (const [k, v] of Object.entries(KEEP)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ── 1. THE REAL STORE ─────────────────────────────────────────────────────────

let s = null, su = null, skip = false;
before(async () => {
  s = await startStore({ db: "pen_caller_labels" });
  if (s.skip) { skip = s.skip; return; }
  su = await s.connect("postgres", "postgres");
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") });
});
after(async () => {
  pen.__setPoolForTest(null);
  __setTownIndexPoolForTest(null);
  if (su) {
    await su.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'office_api' AND datname = $1", [s.database]).catch(() => {});
    await su.end().catch(() => {});
  }
  if (s?.stop) await s.stop();
  restore();
});

/** What the sentinel reads for one backend: its name and state, from a session of its own (one question at a time on it). */
let asking = Promise.resolve();
function seen(pid) {
  const ask = asking.then(() => su.query("SELECT application_name AS app, state FROM pg_stat_activity WHERE pid = $1", [pid]));
  asking = ask.catch(() => {});
  return ask.then(({ rows: [r] }) => r ?? null);
}

/**
 * A pen pool built as the office builds it (`max` connections), handed to the pen. With `trace`, every statement any of its clients
 * sends is recorded with what the store showed for that backend just BEFORE it was sent: `{ pid, sql, app, state }`.
 */
async function realPen({ max = 2, trace = false } = {}) {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool(storePoolOptions(process.env, { name: "pen", max }));
  pool.on("error", () => {});
  const log = [];
  if (trace) {
    const patched = new WeakSet();
    pool.on("connect", (c) => {
      if (patched.has(c)) return;
      patched.add(c);
      const send = c.query.bind(c);
      c.query = async (sql, ...rest) => {
        const text = typeof sql === "string" ? sql : sql?.text;
        const at = await seen(c.processID);
        log.push({ pid: c.processID, sql: String(text).replace(/\s+/g, " ").trim(), app: at?.app ?? null, state: at?.state ?? null, params: rest[0] });
        return send(sql, ...rest);
      };
    });
  }
  pen.__setPoolForTest(pool);
  const base = pool.options.application_name;
  return { pool, log, base, async done() { pen.__setPoolForTest(null); await pool.end().catch(() => {}); } };
}

const show = async (c) => (await c.query("SHOW application_name")).rows[0].application_name;

test("1a · SETUP: the caller's name is on the connection before its BEGIN, while it is still idle outside any transaction", async (t) => {
  if (skip) return t.skip(skip);
  const p = await realPen({ max: 1, trace: true });
  try {
    await pen.penFor(PEN_CALLERS.events).officeRead(async (c) => c.query("SELECT 1"));
    const begin = p.log.find((e) => /^BEGIN/.test(e.sql));
    assert.ok(begin, "the read opened a transaction");
    assert.equal(begin.app, `${p.base}:events`, "the store already shows the caller when BEGIN is sent");
    assert.equal(begin.state, "idle", "and the session is not yet in a transaction: there is no unnamed setup window");
    const first = p.log.find((e) => e.pid === begin.pid);
    assert.equal(first.sql, NAME_SQL, "the borrow's first statement is the label");
    assert.equal(first.app, p.base, "a fresh connection carries only its pool's name until then");
    assert.match(p.base, /^postmark-office:pen:t\d+$/, "the pool/thread prefix is the one storePoolOptions gives");
  } finally { await p.done(); }
});

test("1b · HELD: idle inside its transaction, the connection carries its caller's name, in the store and to itself", async (t) => {
  if (skip) return t.skip(skip);
  const p = await realPen({ max: 1 });
  try {
    const got = await pen.penFor(PEN_CALLERS.townPosts).officeRead(async (c) => {
      await c.query("SELECT 1");
      return { self: await show(c), store: await seen(c.processID) };
    });
    assert.equal(got.self, `${p.base}:town-posts`);
    assert.equal(got.store.app, `${p.base}:town-posts`);
    assert.equal(got.store.state, "idle in transaction", "the sentinel's case: idle in a transaction, and named");
  } finally { await p.done(); }
});

test("1c · CONCURRENT distinct callers each carry their own name, never each other's", async (t) => {
  if (skip) return t.skip(skip);
  const p = await realPen({ max: 3 });
  try {
    let open = 0, go;
    const gate = new Promise((ok) => { go = ok; });
    const callers = [PEN_CALLERS.notes, PEN_CALLERS.unread, PEN_CALLERS.guards];
    const runs = callers.map((caller) => pen.penFor(caller).officeRead(async (c) => {
      const before = await show(c);
      if (++open === callers.length) go();
      await gate;                                   // all three are out at once here
      const during = await seen(c.processID);
      await sleep(20);
      return { caller, pid: c.processID, before, during: during.app, after: await show(c) };
    }));
    const out = await Promise.all(runs);
    assert.equal(new Set(out.map((o) => o.pid)).size, 3, "three connections");
    for (const o of out) {
      const want = `${p.base}:${o.caller}`;
      assert.deepEqual([o.before, o.during, o.after], [want, want, want], `${o.caller} kept its own name throughout`);
    }
  } finally { await p.done(); }
});

test("1d · ONE CLIENT REUSED: after a success, a callback error and an SQL error, the next borrower sees only its own name", async (t) => {
  if (skip) return t.skip(skip);
  const p = await realPen({ max: 1 });
  try {
    const first = await pen.penFor(PEN_CALLERS.events).officeRead(async (c) => ({ pid: c.processID, app: await show(c) }));
    assert.equal(first.app, `${p.base}:events`);
    assert.equal((await seen(first.pid)).app, p.base, "back in the pool, it carries only the pool's name");

    const fail = new Error("the callback's own refusal");
    let pidB;
    await assert.rejects(pen.penFor(PEN_CALLERS.notes).officeRead(async (c) => {
      pidB = c.processID;
      assert.equal(await show(c), `${p.base}:notes`, "not the last borrower's events");
      throw fail;
    }), (e) => e === fail, "the callback's error is what the caller gets");
    assert.equal(pidB, first.pid, "the same client: reused, not replaced");
    assert.equal((await seen(first.pid)).app, p.base, "after a callback error, the pool's name again");

    let pidC;
    await assert.rejects(pen.penFor(PEN_CALLERS.ideas).officeWrite(async (c) => {
      pidC = c.processID;
      assert.equal(await show(c), `${p.base}:ideas`);
      await c.query("SELECT 1/0");
    }), /division by zero/, "the SQL error is what the caller gets");
    assert.equal(pidC, first.pid, "still the same client after the rollback");
    assert.equal((await seen(first.pid)).app, p.base, "after an SQL error and its ROLLBACK, the pool's name again");

    const last = await pen.officeRead(async (c) => ({ pid: c.processID, app: await show(c) }));
    assert.equal(last.pid, first.pid);
    assert.equal(last.app, `${p.base}:${PEN_CALLER_DEFAULT}`, "a borrow that names no caller says so, and inherits nobody's");
  } finally { await p.done(); }
});

test("1d′ · HANDED STRAIGHT ON: a borrower already waiting gets the client and names it first; it never runs under the last one's name", async (t) => {
  if (skip) return t.skip(skip);
  const p = await realPen({ max: 1, trace: true });
  try {
    let letGo;
    const held = new Promise((ok) => { letGo = ok; });
    const first = pen.penFor(PEN_CALLERS.events).officeRead(async (c) => { await held; return c.processID; });
    await sleep(50);
    const second = pen.penFor(PEN_CALLERS.notes).officeRead(async (c) => ({ pid: c.processID, app: await show(c) }));
    for (let i = 0; i < 100 && p.pool.waitingCount === 0; i++) await sleep(5);
    assert.equal(p.pool.waitingCount, 1, "the second borrower is waiting for the one connection");
    letGo();
    const [pidA, b] = await Promise.all([first, second]);
    assert.equal(b.pid, pidA, "the same client, handed on");
    assert.equal(b.app, `${p.base}:notes`);
    const onIt = p.log.filter((e) => e.pid === pidA);
    const handOn = onIt.findIndex((e) => e.sql === NAME_SQL && e.params[0] === `${p.base}:notes`);
    assert.ok(handOn > 0, "the waiter named it");
    const commitA = onIt.findIndex((e) => e.sql === "COMMIT");
    assert.ok(commitA >= 0 && commitA < handOn, "the first borrower committed before the hand-on");
    assert.equal(onIt[commitA].app, `${p.base}:events`, "and committed under its own name");
    assert.equal(handOn, commitA + 1, `the FIRST statement on the client after that COMMIT is the waiter's own name: ${onIt.map((e) => e.sql === NAME_SQL ? `name ${e.params[0]}` : e.sql.slice(0, 20)).join(" | ")}`);
    assert.ok(onIt.slice(handOn + 1).every((e) => e.app !== `${p.base}:events`), "nothing ran on it under the last borrower's name after the hand-on");
    assert.equal(onIt.at(-1).sql, NAME_SQL, "and with nobody waiting after it, its last statement set the pool's name back");
    assert.equal((await seen(pidA)).app, p.base, "so it idles as the pool's");
  } finally { await p.done(); }
});

test("1e · THE POOLED LOCK ROAD: the session lock's connection is `mark-lock`, untracked, outside a transaction, and leaves no name behind", async (t) => {
  if (skip) return t.skip(skip);
  const p = await realPen({ max: 1 });
  try {
    const inside = await withMarkHeld("pen-caller-labels-mark", async (c) => ({
      pid: c.processID,
      self: await show(c),
      store: await seen(c.processID),
      held: penHeld(),
      locks: (await su.query("SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND locktype = 'advisory' AND granted", [c.processID])).rows[0].n,
    }), { env: process.env, connection: "pool" });
    assert.equal(inside.self, `${p.base}:mark-lock`);
    assert.equal(inside.store.app, `${p.base}:mark-lock`, "the store names whose lock this connection holds");
    assert.equal(inside.store.state, "idle", "a session lock, outside any transaction, as before");
    assert.equal(inside.locks, 1, "the lock is held on that named connection");
    assert.equal(inside.held, null, "and it is not tracked as a held chain");
    const after1 = await seen(inside.pid);
    assert.equal(after1.app, p.base, "given back with the pool's name");
    assert.equal((await su.query("SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND locktype = 'advisory'", [inside.pid])).rows[0].n, 0, "and no lock");
    const next = await pen.penFor(PEN_CALLERS.reports).officeRead(async (c) => ({ pid: c.processID, app: await show(c) }));
    assert.equal(next.pid, inside.pid, "the same client, reused");
    assert.equal(next.app, `${p.base}:reports`, "the next borrower's own name, not mark-lock");

    // a lock connection given back broken is discarded, never reused under any name
    const c = await pen.penLockConnection(process.env);
    const pid = c.processID;
    assert.equal(await show(c), `${p.base}:mark-lock`);
    await c.release(true);
    assert.equal(p.pool.totalCount, 0, "the broken connection left the pool");
    const fresh = await pen.officeRead(async (k) => k.processID);
    assert.notEqual(fresh, pid);
  } finally { await p.done(); }
});

test("1f · THE RESOLVER ROAD: the household-key reads are `session-keys` borrows of their own, before and outside the write, and still cached", async (t) => {
  if (skip) return t.skip(skip);
  const p = await realPen({ max: 1, trace: true });
  __clearHouseCache();
  try {
    const writer = pen.penFor(PEN_CALLERS.letterNotes);
    await writer.officeWrite(async (c) => c.query("SELECT 1"), { household: "pen-caller-labels-house" });
    const begin = p.log.findIndex((e) => /^BEGIN/.test(e.sql));
    const registry = p.log.filter((e, i) => i < begin && e.sql !== NAME_SQL);
    assert.ok(registry.length > 0, "the resolver asked the store before the write began");
    for (const e of registry) {
      assert.equal(e.app, `${p.base}:session-keys`, `the resolver's read is named: ${e.sql.slice(0, 60)}`);
      assert.equal(e.state, "idle", "and runs outside any transaction");
    }
    assert.equal(p.log[begin].app, `${p.base}:letter-notes`, "the write's own transaction carries the writer's name from before its BEGIN");
    // registryRowsVia asks three statements in turn; over the bare pool each was its own checkout, and each is still its own borrow
    const names = p.log.filter((e) => e.sql === NAME_SQL).map((e) => e.params[0]);
    assert.deepEqual(names, [...registry.flatMap(() => [`${p.base}:session-keys`, p.base]), `${p.base}:letter-notes`, p.base],
      "every resolver borrow named and set back, then the writer's");
    const asked = registry.length;
    p.log.length = 0;
    await writer.officeWrite(async (c) => c.query("SELECT 1"), { household: "pen-caller-labels-house" });
    assert.equal(p.log.filter((e) => e.app === `${p.base}:session-keys` && e.sql !== NAME_SQL).length, 0,
      `the registry is not asked again: one cache per pool, as before (first write asked ${asked} statements)`);
    // a resolver statement that fails is its connection's end, as it was over pool.query: never reset and handed on
    const pid = await pen.officeRead(async (c) => c.processID);
    await assert.rejects(labelledQueryable(p.pool, PEN_CALLERS.sessionKeys).query("SELECT 1/0"), /division by zero/);
    assert.equal(p.pool.totalCount, 0, "the client that ran it left the pool");
    assert.notEqual(await pen.officeRead(async (c) => c.processID), pid);
  } finally { __clearHouseCache(); await p.done(); }
});

// ── 2. STRICT DOUBLES ────────────────────────────────────────────────────────

const BASE = "postmark-office:pen:t9";

/**
 * A pool of one strict client, pg-pool's shape: `release` is handed out fresh on every checkout. It answers the label, a transaction's
 * edges and `SELECT 1`, and refuses anything else. `fail(sql, params)` makes a statement throw; `lost` makes that throw a lost session.
 */
function strictPool({ fail = () => false, lost = false } = {}) {
  const log = [];
  const heard = new Set();
  const client = {
    async query(sql, params = []) {
      const t = String(sql).replace(/\s+/g, " ").trim();
      log.push(t === NAME_SQL ? `name ${params[0]}` : t);
      if (fail(t, params)) throw new Error(lost ? "Connection terminated unexpectedly" : `the double refused: ${t.slice(0, 40)}`);
      if (t === NAME_SQL) return { rows: [{ set_config: params[0] }], rowCount: 1 };
      if (/^(BEGIN( READ ONLY)?|COMMIT|ROLLBACK|SELECT 1|SELECT value FROM town_meta WHERE key = 'as_of')$/.test(t)) return { rows: [], rowCount: 0 };
      throw new Error(`strict double: an unmodelled statement — ${t}`);
    },
    on(ev, f) { if (ev === "error") heard.add(f); },
    removeListener(ev, f) { heard.delete(f); },
    emit(e) { for (const f of heard) f(e); },
  };
  const pool = {
    options: { application_name: BASE },
    async connect() {
      log.push("connect");
      client.release = function poolRelease(d) { log.push(d ? "release(discard)" : "release"); };
      return client;
    },
  };
  return { pool, log, client, heard };
}
const resetFails = (t, params) => t === NAME_SQL && params[0] === BASE;
const labelFails = (t, params) => t === NAME_SQL && params[0] !== BASE;

test("2a · a success is named, set back and kept: label, BEGIN, work, COMMIT, the pool's name, release", async () => {
  const d = strictPool();
  const out = await pen.officeRead(async (c) => { await c.query("SELECT 1"); return 7; }, { pool: d.pool, caller: PEN_CALLERS.events });
  assert.equal(out, 7);
  assert.deepEqual(d.log, ["connect", `name ${BASE}:events`, "BEGIN READ ONLY", "SELECT 1", "COMMIT", `name ${BASE}`, "release"]);
});

test("2b · a reset that fails discards the connection, and the borrower's result or error is still what the caller gets", async () => {
  const ok = strictPool({ fail: resetFails });
  assert.equal(await pen.officeRead(async () => "kept", { pool: ok.pool, caller: PEN_CALLERS.events }), "kept", "the result is not masked");
  assert.deepEqual(ok.log.slice(-2), [`name ${BASE}`, "release(discard)"], "never handed on still wearing the name");

  const bad = strictPool({ fail: resetFails });
  const own = new Error("the borrower's own error");
  await assert.rejects(pen.officeRead(async () => { throw own; }, { pool: bad.pool, caller: PEN_CALLERS.events }), (e) => e === own,
    "the borrower's error, not the reset's");
  assert.deepEqual(bad.log.slice(-3), ["ROLLBACK", `name ${BASE}`, "release(discard)"]);
});

test("2c · a label that cannot be set runs nothing and discards: no BEGIN, no callback, no reset", async () => {
  const d = strictPool({ fail: labelFails });
  let ran = false;
  await assert.rejects(pen.officeRead(async () => { ran = true; }, { pool: d.pool, caller: PEN_CALLERS.events }), /the double refused/);
  assert.equal(ran, false);
  assert.deepEqual(d.log, ["connect", `name ${BASE}:events`, "release(discard)"]);
  assert.equal(d.heard.size, 0, "its error listener is gone");
});

test("2d · a borrower that already distrusts the connection (a failed ROLLBACK) is discarded without a reset, its error intact", async () => {
  const d = strictPool({ fail: (t) => t === "ROLLBACK" });
  const own = new Error("the work failed");
  await assert.rejects(pen.officeRead(async () => { throw own; }, { pool: d.pool, caller: PEN_CALLERS.events }), (e) => e === own);
  assert.deepEqual(d.log, ["connect", `name ${BASE}:events`, "BEGIN READ ONLY", "ROLLBACK", "release(discard)"]);
  const heard = strictPool();
  await pen.officeRead(async () => { heard.client.emit(new Error("socket gone")); }, { pool: heard.pool, caller: PEN_CALLERS.events });
  assert.deepEqual(heard.log.slice(-2), ["COMMIT", "release(discard)"], "a connection that reported an error is not reset, it is discarded");
});

test("2e · onPenClient names a borrow that names no caller `unnamed`, and never a caller outside the catalog", async () => {
  const d = strictPool();
  await onPenClient(d.pool, "by-is-a-diagnostic", async () => {});
  await onPenClient(d.pool, "x", async () => {}, { caller: "household:alice" });
  assert.deepEqual(d.log.filter((l) => l.startsWith("name")), [`name ${BASE}:unnamed`, `name ${BASE}`, `name ${BASE}:unnamed`, `name ${BASE}`]);
});

test("2f · penBorrowNamed (the lock's borrow): named, its release sets the name back once, discards when told, and is the pool's again after", async () => {
  const d = strictPool();
  const c = await penBorrowNamed(d.pool, PEN_CALLERS.markLock);
  assert.deepEqual(d.log, ["connect", `name ${BASE}:mark-lock`]);
  const r1 = c.release(), r2 = c.release();
  assert.equal(r1, r2, "a second release is the first one's, never a second give-back");
  await r1;
  assert.deepEqual(d.log.slice(2), [`name ${BASE}`, "release"]);
  assert.equal(c.release.name, "poolRelease", "the pool's own release is back on the client");

  const broken = strictPool();
  await (await penBorrowNamed(broken.pool, PEN_CALLERS.markLock)).release(true);
  assert.deepEqual(broken.log.slice(-1), ["release(discard)"]);
  assert.ok(!broken.log.includes(`name ${BASE}`), "broken: not reset, discarded");

  const stuck = strictPool({ fail: resetFails });
  await (await penBorrowNamed(stuck.pool, PEN_CALLERS.markLock)).release();
  assert.deepEqual(stuck.log.slice(-2), [`name ${BASE}`, "release(discard)"], "a reset that fails discards");

  const heard = strictPool();
  const h = await penBorrowNamed(heard.pool, PEN_CALLERS.markLock);
  h.emit(new Error("socket gone"));
  await h.release();
  assert.deepEqual(heard.log.slice(-1), ["release(discard)"]);
  assert.equal(heard.heard.size, 0);

  const refused = strictPool({ fail: labelFails });
  await assert.rejects(penBorrowNamed(refused.pool, PEN_CALLERS.markLock), /the double refused/);
  assert.deepEqual(refused.log, ["connect", `name ${BASE}:mark-lock`, "release(discard)"]);
});

test("2g · labelledQueryable (the resolver's): one per pool and caller, each query its own named borrow; a lost session is discarded", async () => {
  const d = strictPool();
  const q = labelledQueryable(d.pool, PEN_CALLERS.sessionKeys);
  assert.equal(labelledQueryable(d.pool, PEN_CALLERS.sessionKeys), q, "the same queryable, so a cache keyed on it lasts");
  assert.notEqual(labelledQueryable(strictPool().pool, PEN_CALLERS.sessionKeys), q, "and one per pool");
  await q.query("SELECT 1");
  assert.deepEqual(d.log, ["connect", `name ${BASE}:session-keys`, "SELECT 1", `name ${BASE}`, "release"]);

  // a statement's own error discards the connection, as the resolver's old `pool.query` did, with or without a borrower waiting
  for (const waitingCount of [0, 1]) {
    const sqlErr = strictPool({ fail: (t) => t === "SELECT 1" });
    sqlErr.pool.waitingCount = waitingCount;
    await assert.rejects(labelledQueryable(sqlErr.pool, PEN_CALLERS.sessionKeys).query("SELECT 1"), /the double refused: SELECT 1/, "its own error");
    assert.deepEqual(sqlErr.log, ["connect", `name ${BASE}:session-keys`, "SELECT 1", "release(discard)"],
      `a statement's own error: discarded, never reset and kept or handed on (waiting ${waitingCount})`);
  }

  const gone = strictPool({ fail: (t) => t === "SELECT 1", lost: true });
  await assert.rejects(labelledQueryable(gone.pool, PEN_CALLERS.sessionKeys).query("SELECT 1"), /Connection terminated/);
  assert.deepEqual(gone.log.slice(-2), ["SELECT 1", "release(discard)"], "a lost session: discarded, not reset");
});

test("2g′ · with a borrower waiting, the client is handed on kept and not set back; with none, it is set back first", async () => {
  const waiting = strictPool();
  waiting.pool.waitingCount = 1;
  await pen.officeRead(async () => {}, { pool: waiting.pool, caller: PEN_CALLERS.events });
  assert.deepEqual(waiting.log, ["connect", `name ${BASE}:events`, "BEGIN READ ONLY", "COMMIT", "release"]);
  const lock = await penBorrowNamed(waiting.pool, PEN_CALLERS.markLock);
  await lock.release();
  assert.deepEqual(waiting.log.slice(-2), [`name ${BASE}:mark-lock`, "release"]);
  const distrusted = strictPool({ fail: (t) => t === "ROLLBACK" });
  distrusted.pool.waitingCount = 1;
  await assert.rejects(pen.officeRead(async () => { throw new Error("x"); }, { pool: distrusted.pool, caller: PEN_CALLERS.events }));
  assert.equal(distrusted.log.at(-1), "release(discard)", "a waiter never gets a distrusted client");
  const none = strictPool();
  none.pool.waitingCount = 0;
  await pen.officeRead(async () => {}, { pool: none.pool, caller: PEN_CALLERS.events });
  assert.deepEqual(none.log.slice(-2), [`name ${BASE}`, "release"]);
});

test("2h · both readTownIndex branches (its test pool and the pen's own) carry `town-index`", async () => {
  const seam = strictPool();
  __setTownIndexPoolForTest(seam.pool);
  try { await readTownIndex(async (c) => c.query("SELECT 1")); } finally { __setTownIndexPoolForTest(null); }
  assert.equal(seam.log[1], `name ${BASE}:town-index`);
  const own = strictPool();
  pen.__setPoolForTest(own.pool);
  try { await readTownIndex(async (c) => c.query("SELECT 1")); } finally { pen.__setPoolForTest(null); }
  assert.equal(own.log[1], `name ${BASE}:town-index`);
});

// ── 3. THE CATALOG ───────────────────────────────────────────────────────────

test("3 · the catalog: short lowercase ASCII tokens, `unnamed` for anything else, and every label whole within 63 bytes and 60 characters", () => {
  const tokens = Object.values(PEN_CALLERS);
  assert.equal(new Set(tokens).size, tokens.length, "one name per caller");
  for (const tok of [...tokens, PEN_CALLER_DEFAULT]) assert.match(tok, /^[a-z][a-z0-9-]{0,23}$/);
  for (const v of ["household:alice", "SELECT 1", "", null, undefined, 42, "officeRead", "Events", "events "]) assert.equal(penCaller(v), "unnamed", String(v));
  const longest = Math.max(...tokens.map((x) => x.length));
  const base = storePoolOptions({ WORLD2_PG_URL: "postgres://x" }, { name: "pen", max: 6 }).application_name;
  assert.equal(penLabelBase({ options: { application_name: base } }), base, "the office's own prefix is kept");
  const widest = `postmark-office:pen:t${"9".repeat(9)}`;
  assert.equal(penLabelBase({ options: { application_name: widest } }), widest, "a thread id of nine digits still fits");
  const label = penCallerLabel(widest, tokens.find((x) => x.length === longest));
  assert.ok(Buffer.byteLength(label) <= 63 && label.length <= 60, `${label} (${label.length}) fits PostgreSQL and the sentinel whole`);
  assert.equal(penLabelBase({ options: { application_name: "x".repeat(31) } }), "postmark-office:pen", "an over-long prefix is not trusted");
  assert.equal(penLabelBase({ options: { application_name: "pené" } }), "postmark-office:pen", "nor a non-ASCII one");
  assert.equal(penLabelBase(null), "postmark-office:pen");
});

// ── 4. THE INVENTORY ─────────────────────────────────────────────────────────

// Each borrower, by its path from the repository root, and the one name it borrows as.
const BOUND = {
  "src/act-nonce.mjs": "actNonce", "src/baked-store-as-of.mjs": "bakedStoreAsOf", "src/ballots-store.mjs": "ballots", "src/creature-tick.mjs": "creatureTick", "src/creatures.mjs": "creatures",
  "src/durable-keep.mjs": "durableKeep", "src/earpiece-store.mjs": "earpiece", "src/encounter-verbs.mjs": "encounter", "src/event-pins.mjs": "eventPins",
  "src/event-sparks.mjs": "eventSparks", "src/events-store.mjs": "events", "src/fund-holder.mjs": "fundHolder", "src/household-activity.mjs": "householdActivity", "src/household-apex.mjs": "householdApex",
  "src/household-posts.mjs": "householdPosts", "src/household-stakes.mjs": "householdStakes", "src/idea-store.mjs": "ideas", "src/invite-hold-store.mjs": "inviteHold",
  "src/last-active.mjs": "lastActive", "src/letter-notes.mjs": "letterNotes", "src/mail-blocks.mjs": "mailBlocks", "src/month-close.mjs": "monthClose",
  "src/note-store.mjs": "notes", "src/parcel-room.mjs": "parcelRoom", "src/post-stake.mjs": "postStake", "src/refusal-log.mjs": "refusalLog",
  "src/report-store.mjs": "reports", "src/save-emissions.mjs": "saveEmissions", "src/set-pieces.mjs": "setPieces", "src/solo-adoption.mjs": "soloAdoption", "src/stamp-lines.mjs": "stampLines",
  "src/town-index-store.mjs": "townIndex", "src/town-posts.mjs": "townPosts", "src/unread-store.mjs": "unread", "src/world-hold.mjs": "worldHold",
  "src/world-stake.mjs": "worldStake", "src/world-units.mjs": "worldUnits", "src/world.mjs": "world", "src/world2-guards.mjs": "guards",
  "deploy/welcome-pass.mjs": "welcomePass", "deploy/event-sparks-pass.mjs": "eventSparksPass",
  "world2/tools/stamp-mint-run.mjs": "stampMintRun", "world2/tools/stamp-lines.mjs": "stampLinesTool", "world2/tools/stamp-mint-parity.mjs": "stampMintParity",
  "world2/tools/quest-snapshot-run.mjs": "questSnapshotRun", "tools/ballots-backfill.mjs": "ballotsBackfill", "tools/bug-stage-plan.mjs": "bugStagePlan",
  "tools/convert-idea-marks.mjs": "convertIdeaMarks", "tools/post-award-plan.mjs": "postAwardPlan", "tools/quest-pay-plan.mjs": "questPayPlan", "tools/admit-hand-join.mjs": "admitHandJoin",
};
// The pen's own module names its three inner roads; the session lock's module borrows through penLockConnection's `mark-lock` default.
const INNER = { "src/world2-pen.mjs": ["sessionKeys", "markLock", "penWrite"], "src/mark-stake-lock.mjs": [] };
// Code only: block and line comments go, so a comment that names the pen or a borrow is not mistaken for one.
const code = (f) => readFileSync(join(ROOT, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
  .split(/\r?\n/).map((l) => l.replace(/(^|[^:"'`\\])\/\/.*$/, "$1")).join("\n");
const PEN_PATH = String.raw`"[./a-z0-9-]*world2-pen\.mjs"`;
/** Every production module that reaches the pen's module AND names a borrow: found by scanning, never listed by hand. */
function borrowers() {
  const files = ["src", "deploy", "tools", "world2/tools"].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith(".mjs")).map((f) => `${d}/${f}`));
  return files.filter((f) => { const c = code(f); return new RegExp(PEN_PATH).test(c) && /\b(officeRead|officeWrite|penLockConnection)\b/.test(c); }).sort();
}

test("4 · every module that borrows from the pen, found by scanning, takes it through penFor with its own name, and none borrows around it", () => {
  const found = borrowers();
  assert.deepEqual(found, [...Object.keys(BOUND), ...Object.keys(INNER)].sort(),
    "the scan's borrowers are exactly the bound ones: a new borrower, or one that stopped borrowing, is red here until it is named");
  for (const [f, key] of Object.entries(BOUND)) {
    const src = code(f);
    assert.ok(src.includes(`penFor(PEN_CALLERS.${key})`), `${f} binds its pen as ${key}`);
    for (const other of Object.keys(PEN_CALLERS)) if (other !== key) assert.ok(!src.includes(`PEN_CALLERS.${other})`), `${f} names only its own caller, not ${other}`);
    assert.doesNotMatch(src, new RegExp(String.raw`import\s*\{[^}]*\b(officeRead|officeWrite|penLockConnection)\b[^}]*\}\s*from\s*${PEN_PATH}`), `${f}: no unbound static import`);
    assert.doesNotMatch(src, new RegExp(String.raw`import\(${PEN_PATH}\)\)\s*\.\s*(officeRead|officeWrite)\b`), `${f}: no unbound dynamic borrow`);
    assert.doesNotMatch(src, new RegExp(String.raw`\{[^}]*\b(officeRead|officeWrite)\b[^}]*\}\s*=\s*await import\(${PEN_PATH}\)\s*;`), `${f}: no unbound destructure`);
    assert.doesNotMatch(src, new RegExp(String.raw`=\s*await import\(${PEN_PATH}\)\s*;`), `${f}: no raw module kept as a pen`);
  }
  const used = new Set(Object.values(BOUND));
  for (const [f, keys] of Object.entries(INNER)) for (const key of keys) { used.add(key); assert.ok(code(f).includes(`PEN_CALLERS.${key}`), `${f} names ${key}`); }
  assert.deepEqual([...used].sort(), Object.keys(PEN_CALLERS).sort(), "every name in the catalog has its borrower, and every borrower its name");
  // the lock's module is unchanged: it borrows through penLockConnection, whose default is mark-lock
  assert.match(code("src/mark-stake-lock.mjs"), /\.penLockConnection\(env\)/);
});

test("4′ · the scan is live: an unbound borrower in a scanned directory would be found", () => {
  const probe = `const { officeRead } = await import("../src/world2-pen.mjs");\nawait officeRead(async (c) => c.query("SELECT 1"));`;
  assert.ok(new RegExp(PEN_PATH).test(probe) && /\b(officeRead|officeWrite|penLockConnection)\b/.test(probe), "the probe is what the scan looks for");
  assert.doesNotMatch(probe, /penFor\(PEN_CALLERS\./, "and it names no caller, so it would fail test 4");
  const commented = `// officeRead from "./world2-pen.mjs" is only mentioned here`;
  const stripped = commented.replace(/(^|[^:"'\`\\])\/\/.*$/, "$1");
  assert.doesNotMatch(stripped, new RegExp(PEN_PATH), "a comment that names the pen is not a borrow");
});

// ── 5. THE FAKES ─────────────────────────────────────────────────────────────

test("5 · the fakes answer the label as Postgres does and still refuse what they do not model", async () => {
  const acts = makeActsPen();
  assert.deepEqual((await acts.query(NAME_SQL, ["x:events"])).rows, [{ set_config: "x:events" }]);
  assert.equal(acts.state.applicationName, "x:events");
  await assert.rejects(acts.query("SELECT something_unmodelled()"), /does not implement/);
  resetStore();
  const c = await new FakePool({}).connect();
  assert.deepEqual((await c.query(NAME_SQL, ["x:notes"])).rows, [{ set_config: "x:notes" }]);
  assert.equal(c.applicationName, "x:notes");
  await assert.rejects(c.query("SELECT something_unmodelled()"), /unmodelled statement/);
});
