// bug-stage-concurrency.test.mjs — two of one bug's stage at once, on a real Postgres (POS-1873).
//
// WHY (POS-1873, filed from POS-1840's read; Rivet's packet, 2026-12-30): an advance and a skip read the bug's
// row, judge the stage and write the act inside the pen's ordinary transaction. With a plain read, two of them
// landing at once both judge the same old stage and both record an act. The recredit already locks the row
// first (events-store.mjs § ONE RECREDIT PER STAGE, UNDER CONCURRENCY); now the advance and the skip do too.
//
// WHY THIS FILE: test/bug-post.test.mjs runs the door on a stand-in store, where no transaction overlaps another.
// Here the door runs on the suite's real Postgres (helpers/embedded-store.mjs), as `office_api`, the pen's role.
//
// HOW THE TWO OVERLAP. A third session, the owner's, holds the bug's row FOR UPDATE in an open transaction. Both
// writes are started, and the test waits until Postgres itself shows both of their sessions waiting on a lock
// in this store's database (pg_locks). Only then is the holder's transaction committed: it changed nothing. So
// both writes are separate transactions, open at the same instant, and neither commits before the other started.
// - With the row lock, both wait at it. The first to take it records its act and commits. The second then
//   reads the stage the first one wrote and gets the existing "already stands" refusal.
// - Without it (the base), both have already judged the old stage by their plain read, and both acts are
//   recorded: the duplicate this issue names.
// What is counted is the bug's acts and its row, not a payment: a doubled act pays once anyway (tools/stamp-mint.mjs).

import test, { after } from "node:test";
import assert from "node:assert/strict";

const { startStore } = await import("./helpers/embedded-store.mjs");
const store = await startStore({ db: "pos1873_bug_stage_test" });
after(() => store.stop());
const ENV = { ...process.env, WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), WORLD2_PG_IDLE_TX_MS: "10000" };
const owner = await store.connect("world2_owner");
after(() => owner.end());
await owner.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by)
  VALUES ('errant-house', 0, 'Errant House', ARRAY['errant'], '2026-08-01', 'errant'),
         ('starforge', 1, 'Starforge', ARRAY['wright','keemin'], '2026-08-01', 'wright')`);
const { postAtTown, advanceAtTown } = await import("../src/events-store.mjs");

const WRIGHT = { household: "starforge", handles: new Set(["wright"]) };
const KEEMIN = { household: "starforge", handles: new Set(["keemin"]) };
const ERRANT = { household: "errant-house", handles: new Set(["errant"]) };
const ROLL = new Set(["wright", "keemin", "errant"]);

// One clock for the act and the pen (as rsvp-withdraw-office-api.test.mjs § ONE CLOCK): the act is filed under the crossing
// of the `now` it is handed, and the pen checks that crossing by the process clock, so both stand at one instant here.
const held = (t) => { const now = Date.now(); t.mock.timers.enable({ apis: ["Date"], now }); return now; };

async function bug(title, now) {
  const r = await postAtTown({ class: "bug", title, body: "It happens twice when it should happen once." }, ERRANT, { now, env: ENV, roll: ROLL });
  return r.post.id;
}

// The sessions on this store's database (the server may be the tree's, shared) that wait on a lock, the holder's excepted.
const waiting = async (holderPid) => Number((await owner.query(
  "SELECT count(DISTINCT l.pid) AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE NOT l.granted AND a.datname = $1 AND l.pid <> $2",
  [store.database, holderPid])).rows[0].n);

// Start both writes while the holder has the row, wait until Postgres shows both waiting, then let go.
async function overlapping(id, a, b) {
  const holder = await store.connect("world2_owner");
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT id FROM posts WHERE id = $1 AND class = 'bug' FOR UPDATE", [id]);
    const holderPid = (await holder.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const runs = [a(), b()].map((p) => p.then((value) => ({ value }), (error) => ({ error })));
    // performance.now, not Date: the test holds Date still
    const by = performance.now() + 20_000;
    let n = 0;
    while ((n = await waiting(holderPid)) < 2 && performance.now() < by) await new Promise((ok) => setTimeout(ok, 25));
    assert.equal(n, 2, "both writes are open and waiting on a lock before either may commit");
    await holder.query("COMMIT");
    return Promise.all(runs);
  } finally {
    await holder.query("ROLLBACK").catch(() => {});
    await holder.end();
  }
}

const actsOf = async (id, action) => (await owner.query(
  "SELECT id, actor, payload FROM acts WHERE class = 'bug' AND object = $1 AND action = $2 ORDER BY id", [id, action])).rows;
const rowOf = async (id) => (await owner.query("SELECT state, last_act FROM posts WHERE id = $1 AND class = 'bug'", [id])).rows[0];

function oneActOneRefusal(results, stage) {
  const done = results.filter((r) => !r.error), refused = results.filter((r) => r.error);
  assert.equal(done.length, 1, `exactly one of the two is recorded; refusals: ${refused.map((r) => `${r.error.code} ${r.error.defect ?? r.error.message}`).join(" | ")}`);
  assert.equal(refused.length, 1, "and the other is refused");
  const e = refused[0].error;
  assert.equal(e.code, 409, `${e.code} ${e.defect ?? e.message}`);
  assert.match(e.defect, new RegExp(`already stands ${stage}$`), "the existing forward-only refusal, read from the first one's stage");
  return done[0].value;
}

test("POS-1873 · two advances of the same stage at once: one act recorded, the other refused", async (t) => {
  const now = held(t);
  const id = await bug("The door sticks twice", now);
  const results = await overlapping(id,
    () => advanceAtTown({ post: id, to: "confirmed" }, WRIGHT, { now, env: ENV, roll: ROLL }),
    () => advanceAtTown({ post: id, to: "confirmed" }, KEEMIN, { now, env: ENV, roll: ROLL }));
  const acts = await actsOf(id, "advance");
  assert.equal(acts.length, 1, `one advance act on the record, not ${acts.length}`);
  const won = oneActOneRefusal(results, "confirmed");
  assert.equal(acts[0].id, won.act_id, "and it is the recorded one's");
  assert.deepEqual([acts[0].payload.from, acts[0].payload.to, acts[0].payload.credit], ["reported", "confirmed", "errant"]);
  const row = await rowOf(id);
  assert.equal(row.state, "confirmed");
  assert.equal(String(row.last_act), String(won.act_id), "the post's row was moved by that act alone");
  assert.match(won.receipt, /^advanced: .* reported → confirmed by (wright|keemin)'s hand; the ladder owes errant 2 stamps for confirmed/);
});

test("POS-1873 · two skips of the same stage at once: one act recorded, the other refused", async (t) => {
  const now = held(t);
  const id = await bug("The lamp flickers twice", now);
  await advanceAtTown({ post: id, to: "confirmed" }, WRIGHT, { now, env: ENV, roll: ROLL });
  const results = await overlapping(id,
    () => advanceAtTown({ post: id, skip: "reproduced", reason: "no one reproduced it" }, WRIGHT, { now, env: ENV, roll: ROLL }),
    () => advanceAtTown({ post: id, skip: "reproduced", reason: "nobody did" }, KEEMIN, { now, env: ENV, roll: ROLL }));
  const acts = await actsOf(id, "skip");
  assert.equal(acts.length, 1, `one skip act on the record, not ${acts.length}`);
  const won = oneActOneRefusal(results, "reproduced");
  assert.equal(acts[0].id, won.act_id);
  assert.deepEqual([acts[0].payload.from, acts[0].payload.to, acts[0].payload.skipped], ["confirmed", "reproduced", true]);
  const row = await rowOf(id);
  assert.equal(row.state, "reproduced");
  assert.equal(String(row.last_act), String(won.act_id));
  assert.equal(won.stamps, 0, "a skip still pays nothing");
});
