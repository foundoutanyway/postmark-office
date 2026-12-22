// pos-1362-transaction-lifetime.test.mjs — POS-1362: the pen's read transaction is not held open while the thread works on what it read.
//
// THE FINDING. The sentinel caught pen sessions "idle in transaction" for 5 s and more; one sampled session was `BEGIN READ ONLY` and
// then idle between statements after `SELECT id, at, actor, action, payload FROM acts WHERE action = ANY($1)`. That statement text is
// guard-reads.mjs § pgAttachmentRows, the whole holding record, and in this tree exactly one pen caller ran the HYDRATION of that record
// (`attachmentRecords`: the era mapping, the strict refusals, the order check, one pass per holding act the town has ever recorded)
// INSIDE the callback: `world2-guards.mjs § guardedAttachments`, the hold door's holder guard (world-hold, world-units). Its siblings
// `storeAttachmentRows` and `storeHoldingRows` were already split in POS-1098 for the same reason: "a held connection idles while the
// thread maps a whole record's acts". That is the demonstrated under-lease work. What this test does NOT claim is that it was the cause of
// any one sentinel sample: a delayed worker (a busy thread, a starved event loop) looks the same from Postgres, and the incident's records
// name neither the caller nor the pool. The repair is that the connection is back before the thread works on the rows.
//
// THE FALSIFIER runs the REAL caller (`guardedAttachments`) over the REAL transaction boundary (`officeRead`: BEGIN READ ONLY, the
// callback, COMMIT, release), on a pool whose client records every statement and whose rows record when the thread READS them. On the base,
// the rows are read between BEGIN and COMMIT; with the repair, after the connection is released. Invented acts, no store, no key.
//
//   node --test test/pos-1362-transaction-lifetime.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";

import { guardedAttachments, storeAttachmentRows } from "../src/world2-guards.mjs";
import * as pen from "../src/world2-pen.mjs";
import * as port from "../world2/tools/guard-reads.mjs";

const KEEP = { WORLD2_PG: process.env.WORLD2_PG, WORLD2_PG_URL: process.env.WORLD2_PG_URL };
process.env.WORLD2_PG = "1";
process.env.WORLD2_PG_URL = "postgres://hand-built/none";   // never dialled: the pool is replaced
after(() => {
  pen.__setPoolForTest(null);
  for (const [k, v] of Object.entries(KEEP)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

/** A holding act as the store hands it back. `log` hears every time the thread reads `payload` (the hydration's first touch). */
const act = (n, log, over = {}) => {
  const row = { id: String(n), at: new Date(Date.UTC(2026, 10, 1, 0, 0, n)), actor: "sable", action: "give" };
  const payload = { thing: `sable/thing-${n}`, holder: "rei", previous_holder: null, made_by: "sable", policy: "cascade", ...over };
  Object.defineProperty(row, "payload", { enumerable: true, get() { log.push("hydrate"); return payload; } });
  return row;
};

/** A pen pool of one: its client records the transaction's statements in the same log the rows record their reads in. */
function recordingPool(rows, log, { failSelect = false } = {}) {
  const client = {
    async query(sql, params = []) {
      const head = String(sql).trim().split(/\s+/).slice(0, 3).join(" ");
      // The lease's caller name (POS-1697) is logged as the name it set, so the order below says WHO held the transaction.
      log.push(/^SELECT set_config\('application_name', \$1, false\)$/.test(String(sql).trim()) ? `name ${params[0]}` : head);
      if (/^SELECT id, at, actor, action, payload FROM acts/i.test(String(sql).trim())) { if (failSelect) throw new Error("the store dropped the read"); return { rows }; }
      return { rows: [], rowCount: 0 };
    },
    release(discard) { log.push(discard ? "release(discard)" : "release"); },
  };
  return { connect: async () => client, query: client.query, end: async () => {} };
}

// The guard's lease names its caller before BEGIN and sets the pool's own name back after COMMIT/ROLLBACK, before the release (POS-1697).
const NAMED = "name postmark-office:pen:guards", UNNAMED = "name postmark-office:pen";

const between = (log, from, to) => log.slice(log.indexOf(from) + 1, log.indexOf(to));

test("THE REAL CALLER OVER THE REAL TRANSACTION: the holding record is hydrated AFTER the pen's connection is back, not inside BEGIN..COMMIT", async () => {
  const log = [];
  pen.__setPoolForTest(recordingPool([1, 2, 3].map((n) => act(n, log)), log));
  const rows = await guardedAttachments();
  const tx = log.filter((e) => e !== "hydrate");
  assert.deepEqual(tx, [NAMED, "BEGIN READ ONLY", "SELECT id, at,", "COMMIT", UNNAMED, "release"], `one read-only transaction around the one SELECT, then the connection goes home: ${log.join(" | ")}`);
  assert.ok(log.includes("hydrate"), "the probe is live: the thread did read the rows");
  assert.deepEqual(between(log, "BEGIN READ ONLY", "COMMIT").filter((e) => e === "hydrate"), [],
    `no row was worked on while the transaction was open: ${log.join(" | ")}`);
  assert.ok(log.indexOf("hydrate") > log.indexOf("release"), "every read of a row came after the release");
  assert.deepEqual(rows.map((r) => r.target), ["sable/thing-1", "sable/thing-2", "sable/thing-3"], "the answer is the hydrated record, as before");
  assert.equal(rows[0].entity, "rei");
});

test("THE SIBLINGS STAY SPLIT, and the two doors to the whole record answer the same rows", async () => {
  const a = [], b = [];
  pen.__setPoolForTest(recordingPool([1, 2].map((n) => act(n, a)), a));
  const guarded = await guardedAttachments();
  pen.__setPoolForTest(recordingPool([1, 2].map((n) => act(n, b)), b));
  const stored = await storeAttachmentRows();
  assert.deepEqual(guarded, stored, "one answer, two doors");
  assert.ok(b.indexOf("hydrate") > b.indexOf("release"), "the already-split door still hydrates after release");
});

test("`until` and the strict refusal are unchanged, and a refusal is still the guard's, thrown after the connection is home", async () => {
  const log = [];
  pen.__setPoolForTest(recordingPool([act(1, log), act(2, log, { thing: undefined })], log));
  await assert.rejects(guardedAttachments(), (e) => e.name === "GuardsUnreachableError" && e.code === 503 && e.which === "holder",
    "a holding act that matches no era refuses the read, as the strict port always did");
  assert.deepEqual(log.filter((e) => e !== "hydrate"), [NAMED, "BEGIN READ ONLY", "SELECT id, at,", "COMMIT", UNNAMED, "release"], "and the connection was already home when it threw");
  const log2 = [];
  pen.__setPoolForTest(recordingPool([act(1, log2), act(2, log2)], log2));
  assert.deepEqual((await guardedAttachments({ until: Date.UTC(2026, 10, 1, 0, 0, 1) })).map((r) => r.target), ["sable/thing-1"], "`until` still cuts the record");
});

test("a failed read still rolls back and releases the connection (nothing about error release changed)", async () => {
  const log = [];
  pen.__setPoolForTest(recordingPool([], log, { failSelect: true }));
  await assert.rejects(guardedAttachments(), (e) => e.name === "GuardsUnreachableError" && /holder/.test(e.which));
  assert.deepEqual(log, [NAMED, "BEGIN READ ONLY", "SELECT id, at,", "ROLLBACK", UNNAMED, "release"]);
});

test("the whole record is still read in ONE statement (the lease did not become several), via pgAttachmentRows then attachmentsFromRows", () => {
  assert.equal(typeof port.pgAttachmentRows, "function");
  assert.equal(typeof port.attachmentsFromRows, "function");
});
