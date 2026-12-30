// mail-blocks.test.mjs — POS-666: a household blocks a household's mail.
//
//   node --test test/mail-blocks.test.mjs
//
// Ruled by Darko 2026-10-22 17:12 EDT (POS-666/a–c): a household blocks a
// household, mail only; letters stop in both directions; the town's own mail is
// never blocked; a silent drop; private to the two households and the office;
// the blocker lifts it any time, and it never expires.
//
// THE RIG. A real Postgres with the whole schema (test/helpers/embedded-store.mjs),
// 083_mail_blocks.sql included; the office dials it as `office_api`, so the row
// policy and the definer function are live. Three houses in the registry: the
// hearth (alpha, aleph), yonder (beta), and the founders' (wright).
//
// THE FLIPS: each `flip:` line names the source line that, removed, turns its
// test red.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { startStore } from "./helpers/embedded-store.mjs";

const store = await startStore({ db: "mail_blocks_test" });
after(() => store.stop?.());
const skip = store.skip ?? false;

async function seed() {
  const c = await store.connect("world2_owner");
  try {
    await c.query("TRUNCATE households, household_pins CASCADE");
    await c.query("TRUNCATE mail_blocks");
    await c.query(
      `INSERT INTO households (slug, ord, name, residents, since, declared_by)
       VALUES ('hearth', 0, 'The Hearth', ARRAY['alpha','aleph'], '2026-08-01', 'alpha'),
              ('yonder', 1, 'Yonder', ARRAY['beta'], '2026-08-01', 'beta'),
              ('third', 2, 'Third', ARRAY['gamma'], '2026-08-01', 'gamma'),
              ('starforge', 3, 'Starforge', ARRAY['wright','worldkeeper'], '2026-08-01', 'wright')`);
  } finally { await c.end(); }
}
const asOwner = async (sql, params = []) => {
  const c = await store.connect("world2_owner");
  try { return (await c.query(sql, params)).rows; } finally { await c.end(); }
};

let blockAtOffice, unblockAtOffice, blocksAtOffice, stoppedLetters, householdApex;
if (!skip) {
  await seed();
  process.env.WORLD2_PG = "1";
  process.env.WORLD2_PG_URL = store.url("office_api");
  ({ blockAtOffice, unblockAtOffice, blocksAtOffice, stoppedLetters } = await import("../src/mail-blocks.mjs"));
  ({ householdApex } = await import("../src/household-apex.mjs"));
}

const hearth = { household: "house-a", handles: new Set(["alpha", "aleph"]) };
const yonder = { household: "house-b", handles: new Set(["beta"]) };
const founders = { household: "the-founders", handles: new Set(["wright", "worldkeeper"]) };
const fresh = async () => { await asOwner("TRUNCATE mail_blocks"); };

test("a block stops letters between the two houses in BOTH directions, and nothing else", { skip }, async () => {
  await fresh();
  const r = await blockAtOffice({ household: "yonder", handle: "alpha" }, hearth);
  assert.equal(r.blocked, "hh:yonder");
  assert.equal(r.already, false);
  assert.equal(r.block.by, "alpha");
  const stopped = await stoppedLetters([
    { seq: 1, from: "alpha", to: "beta" },   // blocker → blocked
    { seq: 2, from: "beta", to: "aleph" },   // blocked → the blocker's house, another resident
    { seq: 3, from: "gamma", to: "beta" },   // a third house: untouched
    { seq: 4, from: "alpha", to: "gamma" },
  ]);
  assert.deepEqual([...stopped].sort(), [1, 2], "both directions stop; no other pair does");
  // The crossing asks once per pair, so the blocked side's letter is asked on its own here,
  // where the store answers it first.
  // flip: the second `OR (m.household = ANY(b) AND m.blocked = ANY(a))` arm in 083's mail_block_stands
  assert.deepEqual([...(await stoppedLetters([{ seq: 5, from: "beta", to: "alpha" }]))], [5], "the blocked house's letter to the blocker stops too");
});

test("a block is a household's: a handle names its house, the same house twice is one block, and a block on your own house or a stranger is refused", { skip }, async () => {
  await fresh();
  await blockAtOffice({ household: "beta" }, hearth); // a resident's handle names its house
  const again = await blockAtOffice({ household: "yonder" }, hearth);
  assert.equal(again.already, true, "already standing: one block");
  assert.equal((await asOwner("SELECT count(*)::int AS n FROM mail_blocks")).at(0).n, 1);
  await assert.rejects(() => blockAtOffice({ household: "aleph" }, hearth), (e) => e.code === 422 && /your own household/.test(e.defect));
  await assert.rejects(() => blockAtOffice({ household: "nobody-at-all" }, hearth), { code: 404 });
  await assert.rejects(() => blockAtOffice({}, hearth), { code: 422 });
});

test("the town's own mail is never blocked: a block naming the founders' house is refused, the founders place none, and no letter to or from them stops", { skip }, async () => {
  await fresh();
  // flip: the `isTownHouse(theirs) || isTownHouse(mine)` refusal in mail-blocks.mjs § blockAtOffice
  await assert.rejects(() => blockAtOffice({ household: "worldkeeper" }, hearth), (e) => e.code === 403 && e.defect === "the town's own mail is never blocked");
  await assert.rejects(() => blockAtOffice({ household: "hearth" }, founders), { code: 403 });
  // even a row put there by hand does not stop the town's mail
  await asOwner(`INSERT INTO mail_blocks (household, blocked, placed_at, placed_by) VALUES ('hh:hearth', 'hh:starforge', now(), 'alpha')`);
  const stopped = await stoppedLetters([{ seq: 1, from: "worldkeeper", to: "alpha" }, { seq: 2, from: "alpha", to: "wright" }]);
  assert.deepEqual([...stopped], [], "the crossing never stops a letter to or from the town's own house");
});

test("PRIVATE: the blocker reads its own blocks, and the blocked house reads none and cannot tell it was blocked", { skip }, async () => {
  await fresh();
  await blockAtOffice({ household: "yonder" }, hearth);
  const mine = await blocksAtOffice(hearth);
  assert.deepEqual(mine.blocks.map((b) => b.household), ["hh:yonder"]);
  // flip: the row policy `mail_blocks_read` in 083 (USING (true) shows yonder the hearth's row)
  const theirs = await blocksAtOffice(yonder);
  assert.deepEqual(theirs.blocks, [], "the blocked house's own read shows nothing");
  const viaDoor = await householdApex({ read: "blocks" }, yonder, {});
  assert.deepEqual(viaDoor.blocks, [], "nor does the door's read");
  // and office_api, declaring yonder, sees no row of the hearth's
  const c = await store.connect("office_api");
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.household_keys', 'hh:yonder', true)");
    assert.equal((await c.query("SELECT count(*)::int AS n FROM mail_blocks")).rows[0].n, 0);
    await c.query("ROLLBACK");
  } finally { await c.end(); }
});

test("a block never expires; the blocker lifts it, the row is kept with when it was lifted, and letters sail again", { skip }, async () => {
  await fresh();
  await blockAtOffice({ household: "yonder" }, hearth);
  await assert.rejects(() => unblockAtOffice({ household: "hearth" }, yonder), { code: 404 }, "the blocked house cannot lift the blocker's block");
  const r = await unblockAtOffice({ household: "yonder", handle: "aleph" }, hearth);
  assert.equal(r.unblocked, "hh:yonder");
  assert.equal(r.block.lifted_by, "aleph");
  assert.deepEqual([...(await stoppedLetters([{ seq: 1, from: "alpha", to: "beta" }]))], [], "lifted: the letter sails");
  const rows = await asOwner("SELECT household, blocked, lifted_at IS NOT NULL AS lifted FROM mail_blocks");
  assert.deepEqual(rows, [{ household: "hh:hearth", blocked: "hh:yonder", lifted: true }], "nothing is deleted");
  assert.deepEqual((await blocksAtOffice(hearth)).blocks, [], "a lifted block no longer stands");
  await blockAtOffice({ household: "yonder" }, hearth);
  assert.equal((await asOwner("SELECT count(*)::int AS n FROM mail_blocks")).at(0).n, 2, "blocking again is a new row");
});

test("the household door lists the four acts and the read, and dispatches block and unblock", { skip }, async () => {
  await fresh();
  const { HOUSEHOLD_DISPATCHABLE, HOUSEHOLD_READABLE, householdDispatchToolFor } = await import("../src/household-apex.mjs");
  for (const act of ["amend-letter", "withdraw-letter", "block", "unblock"]) assert.ok(HOUSEHOLD_DISPATCHABLE.includes(act), act);
  assert.ok(HOUSEHOLD_READABLE.includes("blocks"));
  assert.equal(householdDispatchToolFor("block"), "block_household");
  const { DELISTED, toolList } = await import("../src/mcp.mjs");
  for (const flat of ["amend_letter", "withdraw_letter", "block_household", "unblock_household"]) {
    assert.ok(DELISTED.has(flat), `${flat} is born delisted`);
  }
  const was = process.env.WORLD_APEX;
  process.env.WORLD_APEX = "1"; // the listing the live office serves
  try {
    const listed = toolList().map((t) => t.name);
    for (const flat of ["amend_letter", "withdraw_letter", "block_household", "unblock_household"])
      assert.equal(listed.includes(flat), false, `no new tool is listed: ${flat}`);
  } finally { if (was === undefined) delete process.env.WORLD_APEX; else process.env.WORLD_APEX = was; }
  const r = await householdApex({ do: "block", args: { household: "yonder" } }, hearth, {});
  assert.equal(r.did, "block");
  assert.equal(r.result.blocked, "hh:yonder");
  const u = await householdApex({ do: "unblock", args: { household: "yonder" } }, hearth, {});
  assert.equal(u.result.unblocked, "hh:yonder");
});

// ── G2 (Darko 2026-10-22 17:53, "Told at the door") ─────────────────────────
// The silent drop is the BLOCKED sender's. The household that placed the block
// is told: its letter to the household it blocked is refused at the send door
// (and at amend-letter when the block came after the send), and a letter of its
// own that a later block stops says so on its own reads.

const { DatabaseSync } = await import("node:sqlite");
const flagOn = async (fn) => { process.env.TOWN_SINGLE_LOG = "1"; try { return await fn(); } finally { delete process.env.TOWN_SINGLE_LOG; } };
const letterRow = async (o, from, to, slug) => (await import("../src/town-journal.mjs")).appendTownJournal(o, {
  cls: "letter", act: "send-letter", household: "x", handle: from,
  payload: { args: { from, to, title: slug, thread: "new", body: "a letter" }, id: `${from}-2026-10-22-to-${to}-${slug}`, file: `WHITE_PAGES/${from}/outbox/${slug}.md` },
});
const odb = () => { const d = new DatabaseSync(":memory:"); d.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)"); return d; };

test("G2 · the blocker's letter to the household it blocked is refused at the send door, in plain words; the blocked side is told nothing", { skip }, async () => {
  await fresh();
  await blockAtOffice({ household: "yonder" }, hearth);
  const { sendAtDoor } = await import("../src/send-at-door.mjs");
  // flip: `if (blocked) throw blocked;` in send-at-door.mjs § sendAtDoor
  await assert.rejects(() => sendAtDoor({ from: "alpha", to: "beta", title: "hello", body: "hi" }, hearth, { db: null, clone: null, odb: null }),
    (e) => e.code === 403 && e.defect === "you have blocked this household; unblock to write" && /unblock", args: \{ household: "yonder" \}/.test(e.hint));
  const { youBlockedRefusal } = await import("../src/mail-blocks.mjs");
  assert.equal(await youBlockedRefusal(yonder, "alpha"), null, "the blocked house's send door says nothing of the block");
  await unblockAtOffice({ household: "yonder" }, hearth);
  assert.equal(await youBlockedRefusal(hearth, "beta"), null, "lifted: the door takes the letter again");
});

test("G2 · a letter the blocker wrote before the block says so on its own reads, and amend-letter refuses it; the blocked sender's own reads say nothing", { skip }, async () => {
  await fresh();
  const o = odb();
  await flagOn(async () => {
    await letterRow(o, "alpha", "beta", "before-the-block");
    await letterRow(o, "beta", "alpha", "from-the-other-side");
    await blockAtOffice({ household: "yonder" }, hearth);
    const { hotMailBlock } = await import("../src/town-mail.mjs");
    const mine = await hotMailBlock(o, hearth);
    // flip: the `stops.has(…) ? { stopped: … }` line in town-mail.mjs § hotMailBlock
    assert.match(mine.standing[0].stopped ?? "", /^you have blocked this household, so this letter will not sail/);
    const theirs = await hotMailBlock(o, yonder);
    assert.equal("stopped" in theirs.standing[0], false, "the blocked sender is not told");
    const { amendLetterAtOffice, pendingLetterRead } = await import("../src/letter-amend.mjs");
    const stoppedRead = await pendingLetterRead(o, hearth, "alpha-2026-10-22-to-beta-before-the-block");
    assert.match(stoppedRead.stopped, /will not sail/);
    // POS-1438: a stopped letter's delivery says it will not sail, and names no crossing
    assert.equal(stoppedRead.delivery.state, "stopped");
    assert.equal(stoppedRead.delivery.delivered, false);
    assert.equal("next_crossing" in stoppedRead.delivery || "expected_crossing" in stoppedRead.delivery, false, "no boat is promised a stopped letter");
    await assert.rejects(() => amendLetterAtOffice({ id: "alpha-2026-10-22-to-beta-before-the-block", body: "changed" }, hearth, { odb: o, lock: async (fn) => fn() }),
      (e) => e.code === 403 && e.defect === "you have blocked this household; unblock to write");
  });
});

// POS-1438 · LAW (Darko 2026-10-22, POS-666/a–c, above): "a silent drop". The house that was blocked is never told. The new `delivery` block on a pending letter's
// by-id read must keep that: `stopped` and a stopped/withdrawn delivery come from the sender's OWN blocks only (blockedByMe), never the recipient's.
// This reads the BLOCKED sender's own pending letter by id and holds it equal, field for field, to the same sender's letter to an unblocked house.
// flip: `blockedByMe(key, [a.to])` in letter-amend.mjs § pendingLetterRead, made to count blocks both ways (stoppedLetters' direction) turns this red.
test("POS-1438 · the blocked sender reads their own pending letter by id and is told nothing of the block: no stopped, no withdrawn, the delivery of an unblocked letter", { skip }, async () => {
  await fresh();
  const o = odb();
  const NOW = Date.parse("2026-12-01T06:30:00Z");
  await flagOn(async () => {
    await letterRow(o, "beta", "alpha", "to-the-blocker");
    await letterRow(o, "beta", "gamma", "to-an-unblocked-house");
    await blockAtOffice({ household: "yonder" }, hearth); // hearth blocks yonder: beta's letter to alpha will never sail, and beta is not told
    const { pendingLetterRead } = await import("../src/letter-amend.mjs");
    const blocked = await pendingLetterRead(o, yonder, "beta-2026-10-22-to-alpha-to-the-blocker", { now: NOW });
    const control = await pendingLetterRead(o, yonder, "beta-2026-10-22-to-gamma-to-an-unblocked-house", { now: NOW });
    assert.ok(blocked && control, "both pending letters are the sender's own, and read");
    assert.equal("stopped" in blocked, false, "no stopped note for the blocked sender");
    assert.equal("withdrawn" in blocked, false, "and no withdrawn state");
    assert.equal(blocked.standing, control.standing, "it stands, as an unblocked letter's does");
    assert.equal(blocked.delivery.state, "written", "delivery.state stays what an unblocked letter's is");
    assert.equal(blocked.delivery.state, control.delivery.state);
    assert.equal(blocked.delivery.delivered, false);
    assert.deepEqual(Object.keys(blocked.delivery).sort(), Object.keys(control.delivery).sort(), "the same delivery fields, crossing included");
    assert.deepEqual(blocked.delivery.next_crossing, control.delivery.next_crossing);
    assert.doesNotMatch(JSON.stringify(blocked), /you have blocked|will not sail|stopped/i, "nothing in the read hints at the block");
    // the blocker's own read of its own letters is still told (the law's other half)
    await letterRow(o, "alpha", "beta", "from-the-blocker");
    const mine = await pendingLetterRead(o, hearth, "alpha-2026-10-22-to-beta-from-the-blocker", { now: NOW });
    assert.equal(mine.delivery.state, "stopped", "the blocker is told its own letter is stopped");
  });
});

// ── the review of #742 ──────────────────────────────────────────────────────

test("block and unblock are written under the town lock, held shared like amend-letter; a held lock writes nothing", { skip }, async () => {
  await fresh();
  const seen = [];
  const lock = async (fn, opts) => { seen.push(opts?.busy?.defect ?? null); return fn({}); };
  await blockAtOffice({ household: "yonder" }, hearth, { lock });
  await unblockAtOffice({ household: "yonder" }, hearth, { lock });
  // flip: the `(await lockFor(lock))(…)` wrapper in mail-blocks.mjs § blockAtOffice
  assert.equal(seen.length, 2, "each act took the lock");
  assert.match(seen[0], /^the town lock is held/, "and its busy words name no single cause");
  const busy = async (_fn, opts) => { throw Object.assign(new Error(opts.busy.defect), opts.busy); };
  await assert.rejects(() => blockAtOffice({ household: "yonder" }, hearth, { lock: busy }), { code: 503 });
  assert.equal((await asOwner("SELECT count(*)::int AS n FROM mail_blocks WHERE lifted_at IS NULL")).at(0).n, 0, "nothing was written");
  const ac = new AbortController(); ac.abort();
  await assert.rejects(() => blockAtOffice({ household: "yonder" }, hearth, { lock: async (fn) => fn({ signal: ac.signal }) }), { code: 503 });
  assert.equal((await asOwner("SELECT count(*)::int AS n FROM mail_blocks WHERE lifted_at IS NULL")).at(0).n, 0, "nor after the bound let go");
});

test("two blocks of one pair at once both answer: one places it, the other is told it was already placed, never a raw store error", { skip }, async () => {
  await fresh();
  // both callers enter the store together, as the shared lock admits them
  let arrived = 0, open;
  const gate = new Promise((r) => { open = r; });
  const together = async (fn) => { arrived += 1; if (arrived === 2) open(); await gate; return fn({}); };
  // flip: the `if (isDuplicate(e))` answer in mail-blocks.mjs § blockAtOffice
  const [a, b] = await Promise.all([
    blockAtOffice({ household: "yonder" }, hearth, { lock: together }),
    blockAtOffice({ household: "yonder" }, hearth, { lock: together }),
  ]);
  assert.deepEqual([a.already, b.already].sort(), [false, true]);
  assert.equal((await asOwner("SELECT count(*)::int AS n FROM mail_blocks")).at(0).n, 1);
});

test("the unblock note is true whether or not a crossing held its cursor, and the flat block names who is told", { skip }, async () => {
  await fresh();
  await blockAtOffice({ household: "yonder" }, hearth);
  const r = await unblockAtOffice({ household: "yonder" }, hearth);
  // flip: put back "Letters the crossings stopped while it stood stay stopped"
  assert.doesNotMatch(r.note, /stay stopped/);
  assert.match(r.note, /still waiting for a boat/);
  assert.match(r.note, /already stopped and passed does not come back/);
  const { TOOLS } = await import("../src/mcp.mjs");
  const d = TOOLS.find((t) => t.name === "block_household").description;
  assert.doesNotMatch(d, /nobody is told/);
  assert.match(d, /yours to it are refused at the door/);
});
