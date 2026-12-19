// store-pool.mjs — how every office pool on the store is built, and the one
// rule a held store connection keeps (POS-370).
//
// ── WHY THIS FILE EXISTS ─────────────────────────────────────────────────────
//
// 2026-10-04, 16:52Z: switch 2 (TOWN_INDEX_READS=store) went live and the office
// stalled for about an hour. At 19:33Z nine `office_api` sessions sat "idle in
// transaction" for 81 and 48 minutes, every one last running the quest board's
// `town_quest_progress` read, with no lock waits and the CPU at 9%. Nine is
// three read workers times the pen's pool of three: every connection the office
// had was checked out, and every later index read waited for one forever.
//
// Nothing leaked in the sense of a missing release. The quest board read its
// progress row inside the pen's READ ONLY transaction and then, still holding
// it, asked the world whether the resident's home stands. With the kept
// positions on (WORLD_POSITIONS=1, WORLD_MOVEMENT_V2=1) that read rebuilds the
// positions projection once a minute, and the rebuild reads the clearing's
// snapshot through `officeRead`: a SECOND connection from the SAME pool of
// three. Three boards in one worker hold all three connections and wait on a
// rebuild that waits for a fourth. It never comes, and the rebuild is shared, so
// every standpoint read in that worker waits on it too.
//
// Three things here keep that from being able to stall the town again:
//
//   · ONE PEN CONNECTION PER CALL CHAIN. A call that holds a pen connection and
//     asks the pen for another is refused at once, by name (NestedStoreError),
//     instead of waiting for a connection its own chain is keeping busy. The
//     marker is an AsyncLocalStorage, so "the same chain" is exact: two requests
//     in flight are two chains, and a request's own awaited work is one.
//
//   · AN ACQUIRE TIMEOUT. A request that cannot get a connection fails in
//     WORLD2_PG_ACQUIRE_MS (default 10 s) with a sentence naming the pool, never
//     hangs. pg-pool's connectionTimeoutMillis bounds the wait in its queue as
//     well as the dial.
//
//   · THE SERVER ENDS AN IDLE TRANSACTION. Every pool asks for
//     idle_in_transaction_session_timeout (WORLD2_PG_IDLE_TX_MS, default 30 s)
//     as a startup parameter, so a transaction left open by any future mistake
//     is closed by Postgres and its connection comes back. DEPLOY.md § POS-370
//     sets the same on the roles, for every other client that logs in as them.

import { AsyncLocalStorage } from "node:async_hooks";
import { threadId } from "node:worker_threads";
import { leaseStart } from "./read-timing.mjs"; // POS-1064/b: each pen lease's acquire wait and held time, under the request that took it (measurement only)
import { penCaller, penCallerLabel, penLabelBase } from "./pen-caller-labels.mjs"; // POS-1697: each pen borrow's fixed caller name

export const ACQUIRE_MS_DEFAULT = 10_000;
export const IDLE_TX_MS_DEFAULT = 30_000;
const KEEPALIVE_DELAY_MS = 10_000;

// A number of milliseconds from the env, or the default. 0 is a real value
// (pg reads it as "no limit"), so it is kept; anything unreadable is the default.
const msFrom = (raw, fallback) => {
  if (raw == null || String(raw).trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
export const acquireMs = (env = process.env) => msFrom(env.WORLD2_PG_ACQUIRE_MS, ACQUIRE_MS_DEFAULT);
export const idleTxMs = (env = process.env) => msFrom(env.WORLD2_PG_IDLE_TX_MS, IDLE_TX_MS_DEFAULT);

/**
 * The options every office pool on the store is built with. `name` lands in
 * pg_stat_activity as application_name (`postmark-office:<name>:t<thread>`), so
 * a stuck session says which pool and which worker holds it.
 */
export function storePoolOptions(env = process.env, { name, max, connectionString = env.WORLD2_PG_URL, ...rest } = {}) {
  return {
    connectionString,
    max,
    connectionTimeoutMillis: acquireMs(env),
    idle_in_transaction_session_timeout: idleTxMs(env),
    // TCP keepalive on every connection (review-595): a half-open socket, a
    // store that went away without a FIN, is found by the kernel's probes
    // and errors, rather than holding a pool slot until the process restarts.
    // `keepAlive: true` alone leaves the first probe to the kernel's idle
    // default (tcp_keepalive_time, 7200 s on a stock Linux host), and a read
    // waiting on a vanished store would sit that long with no error (POS-821).
    // The initial delay asks for the first probe after 10 s instead, the bound
    // the poll gives a statement. How long the probes after it take is the
    // platform's: Node's libuv sets the probe interval and count itself on
    // Linux (1 s, 10; libuv 1.51.0 src/unix/tcp.c), which is read from source,
    // not pinned here. This bounds a dead peer only; a peer that still answers
    // probes but not queries is bounded by the statement timeout alone.
    keepAlive: true,
    keepAliveInitialDelayMillis: KEEPALIVE_DELAY_MS,
    application_name: `postmark-office:${name}:t${threadId}`,
    ...rest,
  };
}

/** A pool that names its idle-client errors instead of taking the process down with them. */
export function watchPoolErrors(pool, name) {
  // a test's stand-in pg (test/helpers/fake-pen.mjs) may build a pool with no events
  pool.on?.("error", (e) => console.error(`[store-pool ${name}] an idle connection failed: ${String(e?.message ?? e).slice(0, 200)}`));
  return pool;
}

/** Thrown when a pool had no connection to give within the acquire timeout. */
export class StoreAcquireTimeout extends Error {
  constructor(name, max, ms, cause) {
    super(`the store's ${name} pool had no free connection within ${ms} ms (it holds ${max}): the office is answering slowly or a connection is held; this request was refused rather than left waiting`);
    this.name = "StoreAcquireTimeout";
    this.code = "store-acquire-timeout";
    this.pool = name;
    this.cause = cause;
  }
}

const isAcquireTimeout = (e) => /timeout exceeded when trying to connect/i.test(String(e?.message ?? ""));

/** `pool.connect()`, with pg-pool's timeout turned into a sentence that names the pool. */
export async function acquire(pool, name) {
  try { return await pool.connect(); }
  catch (e) {
    if (isAcquireTimeout(e)) throw new StoreAcquireTimeout(name, pool.options?.max ?? "?", pool.options?.connectionTimeoutMillis ?? "?", e);
    throw e;
  }
}

// ── A LOST STORE IS AN OUTAGE, NOT A FAULT (POS-544) ─────────────────────────
//
// Since POS-484 a store restart no longer crashes the office, but the request in
// flight when the session ends throws, and a door's catch answered it 500 ("the
// drafts door tripped") while the requests after it got the bearer check's 503
// with Retry-After (POS-480). These are the errors that mean "the office could
// not talk to its store", as Postgres, pg, pg-pool and Node raise them, so a
// door can answer them as the outage they are:
//
//   · SQLSTATE class 08 (connection exception); 57P01 admin_shutdown (a restart's
//     fast shutdown, pg_terminate_backend), 57P02 crash_shutdown, 57P03
//     cannot_connect_now (starting up, shutting down, in recovery); 53300
//     too_many_connections;
//   · the socket's own codes (refused, reset, unreachable, timed out);
//   · pg's sentences for a session that ended under a client, and the connect
//     timeouts of pg and pg-pool, including this file's StoreAcquireTimeout.
//
// The cause chain is walked (StoreAcquireTimeout and PenUnreachableError carry
// one), and so is an AggregateError's list (a dial that tried two addresses).
const LOST_SQLSTATE = /^(08...|57P0[123]|53300)$/;
const LOST_SOCKET = new Set(["ECONNREFUSED", "ECONNRESET", "EPIPE", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH"]);
const LOST_SAID = /^(Connection terminated|Client has encountered a connection error and is not queryable|timeout expired$|timeout exceeded when trying to connect)/;

/**
 * Does a bare `code` say the store is gone? For a writer that holds only the
 * code an error carried, not the error (server.mjs § j, POS-544's follow-up).
 */
export function isStoreLostCode(code) {
  return typeof code === "string" && (LOST_SQLSTATE.test(code) || LOST_SOCKET.has(code) || code === "store-acquire-timeout");
}

/** Does `e` say the office could not reach its store (rather than that the work itself failed)? */
export function isStoreUnreachable(e, depth = 0) {
  if (!e || typeof e !== "object" || depth > 4) return false;
  if (e instanceof StoreAcquireTimeout) return true;
  if (isStoreLostCode(e.code)) return true;
  if (LOST_SAID.test(String(e.message ?? ""))) return true;
  if (Array.isArray(e.errors) && e.errors.some((x) => isStoreUnreachable(x, depth + 1))) return true;
  return isStoreUnreachable(e.cause, depth + 1);
}

// ── ONE SCAN AT A TIME FOR A WHOLE BURST (POS-1048) ──────────────────────────
//
// La Cave's opening, 2026-11-14 20:10Z: about 70 residents acting at once, and
// the office logged "timeout exceeded when trying to connect" 25 times. The
// store was not out of connections. The ACTS pool is two, and every act door
// read the enter/exit record on it up to six times (once per orient and per
// eyes, each a `count(*)` over every passage ever made, then the whole table on
// a changed mark): 70 acts queued some 400 scans on two connections, so a
// request waited its 10 s in the pool's line and failed while Postgres sat idle
// (test/crowd-store-connections.test.mjs measures it).
//
// `trailingFlight(fn)` is the fix's one shape: callers that arrive while a run
// is in flight share ONE run that begins after the last of them arrived. A
// caller therefore never takes an answer older than its own ask (a run already
// in flight may have read the record before the act that came after it), and a
// burst of any size costs two scans, not one per caller. Errors go to the
// callers that shared the run; nothing is kept between bursts.
export function trailingFlight(fn) {
  let running = null;
  let waiting = null;
  const start = () => {
    const p = (async () => fn())();
    running = p;
    const done = () => { if (running === p) running = null; };
    p.then(done, done);
    return p;
  };
  return () => {
    if (!running) return start();
    if (!waiting) {
      waiting = running.then(() => {}, () => {}).then(() => { waiting = null; return start(); });
    }
    return waiting;
  };
}

// ── ONE PEN CONNECTION PER CALL CHAIN ────────────────────────────────────────

const holding = new AsyncLocalStorage();

/** Thrown when a call that holds a pen connection asks the pen for another. */
export class NestedStoreError extends Error {
  constructor(asked, held) {
    super(`${asked} asked the store's pen for a connection while this call already holds one (${held}): the pen's pool is small, and a call waiting on a second connection while holding the first is how three readers stall the office (POS-370). Read what the transaction needs, let it go, then do the rest.`);
    this.name = "NestedStoreError";
    this.code = "nested-store";
    this.asked = asked;
    this.held = held;
  }
}

/** Who holds a pen connection on this call chain right now, or null. */
export function penHeld() {
  const h = holding.getStore();
  return h && h.open ? h.by : null;
}

/** Refuse, by name, a pen ask from a chain that already holds a pen connection. */
export function refuseNested(asked) {
  const held = penHeld();
  if (held) throw new NestedStoreError(asked, held);
}

/**
 * Run `fn(client)` on a connection of the pen's pool, marked as held for this
 * call chain, and give it back on every path.
 *
 * `fn` owns the transaction (BEGIN, COMMIT, ROLLBACK). What this owns:
 *   · the nested refusal, before anything is asked of the pool;
 *   · an error listener for the time the connection is out, because pg emits a
 *     server-ended session (the idle-transaction timeout) as an 'error' event,
 *     and an unheard 'error' event is a crashed process;
 *   · the release, with `discard` when fn says the connection cannot be trusted
 *     (a ROLLBACK that failed may leave it inside a transaction, and a
 *     connection handed back mid-transaction is the next caller's leak).
 *
 * The mark is closed in `finally`, so work fn started and did not await does
 * not count as holding once the connection is back.
 *
 * `caller` (POS-1697) is the borrower's fixed name from pen-caller-labels.mjs §
 * PEN_CALLERS: the connection carries it in `application_name` from before fn
 * runs (so before its BEGIN, and before it can sit idle in a transaction) until
 * it is given back (§ labelPenClient).
 */
export async function onPenClient(pool, by, fn, { caller = null } = {}) {
  refuseNested(by);
  const lease = leaseStart();   // POS-1064/b: timing only; inert outside a request, and it never changes what follows
  let client;
  try { client = await acquire(pool, "pen"); } catch (e) { lease.failed(); throw e; }
  lease.got();
  const mark = { by, open: true };
  let discard = false;
  const heard = (e) => {
    discard = true;
    console.error(`[store-pool pen] a held connection failed (${by}): ${String(e?.message ?? e).slice(0, 200)}`);
  };
  client.on?.("error", heard); // a test's stub client may be a plain object with query and release
  const label = labelPenClient(pool, client, caller);
  try {
    await label.named;
    return await holding.run(mark, () => fn(client, () => { discard = true; }));
  } finally {
    mark.open = false;
    await label.giveBack(discard, (drop) => {
      client.removeListener?.("error", heard);
      client.release(drop ? true : undefined);
    });
    lease.released();
  }
}

// ── WHOSE CONNECTION THIS IS, BY A FIXED NAME (POS-1697) ─────────────────────
//
// Every physical borrow from the pen pool says its caller in `application_name`
// (pen-caller-labels.mjs) for as long as it is out. The label is a SESSION
// setting, set as the borrow's first statement, before any BEGIN: a
// transaction-local one would arrive only after the BEGIN's answer, and a
// transaction can sit idle in that gap with no name. Being a session setting,
// it would outlive the borrow, so it is set back to the pool's own prefix as the
// borrow's last statement, after the borrower's COMMIT or ROLLBACK, before it
// goes back to the pool to idle. Each connection carries only its own
// borrower's name, so two borrowers at once cannot exchange them. A connection
// whose name cannot be set back for certain (the reset failed, or the borrower
// already said not to trust it) is discarded, never handed to the next borrower
// still wearing this one's name; the borrower's own result or error is what the
// caller gets either way.
//
// ONE EXCEPTION, AND IT IS NOT A LEAK: when a borrower is already waiting for a
// connection, pg-pool hands this one straight to it inside `release` (pg-pool §
// _release → _pulseQueue, the client just released), and that borrower's own first
// statement is its own name. The connection then never idles in the pool, nor runs
// anyone's work, under this one's name, and setting the prefix back would only hold
// it one round trip longer while the queue waits: under a crowd that round trip
// alone spread the act doors' shared reads into more waves than they may take
// (test/crowd-store-connections.test.mjs). The queue is looked at in the same
// synchronous step as the release, so it cannot empty in between.
const NAME_SQL = "SELECT set_config('application_name', $1, false)";

/**
 * Name `client`, just taken from `pool`, as `caller`'s. → `{ named, giveBack(distrusted, release) }`: `named` settles once the label
 * is set (it rejects, and the client must be discarded, if it could not be). `giveBack` calls `release(drop)` exactly once and never
 * rejects: `drop` is true when the client must be discarded (`distrusted` already, its label never set, or the reset failed); it is
 * false once the pool's prefix is set back, or at once when a borrower is waiting to be handed this client.
 */
export function labelPenClient(pool, client, caller) {
  const base = penLabelBase(pool);
  let set = false;
  const named = Promise.resolve().then(() => client.query(NAME_SQL, [penCallerLabel(base, caller)])).then(() => { set = true; });
  named.catch(() => {});
  return {
    named,
    async giveBack(distrusted, release) {
      if (distrusted || !set) return release(true);
      if (pool?.waitingCount > 0) return release(false); // handed straight on, and named again first by its next borrower
      let kept = false;
      try { await client.query(NAME_SQL, [base]); kept = true; } catch { /* not set back: discarded below */ }
      return release(!kept);
    },
  };
}

/**
 * A pen-pool connection outside any held chain or transaction (the session advisory lock's, world2-pen.mjs § penLockConnection; the
 * household-key resolver's, § labelledQueryable), named as `caller`'s until it is given back. → the client, whose `release(broken)`
 * sets its name back and gives it back, discarding it when `broken` or when the name cannot be set back. Its `release` resolves once
 * the client is back; it never rejects.
 */
export async function penBorrowNamed(pool, caller) {
  const client = await acquire(pool, "pen");
  const giveBack = client.release;
  let broken = false;
  const heard = (e) => {
    broken = true;
    console.error(`[store-pool pen] a borrowed connection failed (${penCaller(caller)}): ${String(e?.message ?? e).slice(0, 200)}`);
  };
  client.on?.("error", heard);
  const label = labelPenClient(pool, client, caller);
  const back = (discard) => label.giveBack(discard || broken, (drop) => {
    client.removeListener?.("error", heard);
    client.release = giveBack; // the pool's own again, as it was handed over
    giveBack.call(client, drop ? true : undefined);
  });
  try { await label.named; }
  catch (e) { await back(true); throw e; }
  let gone = null;
  client.release = (b) => (gone ??= back(!!b));
  return client;
}

/**
 * A queryable over `pool` whose every query is its own named borrow (§ penBorrowNamed), given back when the query settles. ONE per
 * (pool, caller), so a reader that caches by its queryable (household-deriver.mjs § copyVia, the household-key resolver) keeps one
 * cache per pool, exactly as it did over the pool itself, and asks the store as often as it did. A query that fails, for ANY reason,
 * discards its connection, as `pool.query` did (pg-pool § query: `client.release(err)`), and its own error is what the caller gets.
 */
const queryables = new WeakMap();
export function labelledQueryable(pool, caller) {
  let byCaller = queryables.get(pool);
  if (!byCaller) queryables.set(pool, (byCaller = new Map()));
  let q = byCaller.get(caller);
  if (!q) {
    q = { async query(...args) {
      const c = await penBorrowNamed(pool, caller);
      let broken = false;
      try { return await c.query(...args); } catch (e) { broken = true; throw e; } finally { await c.release(broken); }
    } };
    byCaller.set(caller, q);
  }
  return q;
}
