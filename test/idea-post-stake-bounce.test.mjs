// idea-post-stake-bounce.test.mjs — an idea post whose stake bounced is not told it publishes (postmark#4772, reported by mari).
//
// THE INSTANCE (mari, 2026-11-17, kept receipt seq 54733). `town { do: "post", args: { class: "idea" } }` stakes ✦1 by default.
// The leave door wrote mari/the-kept-chairs and put its claim on the docket at the ✦1 asked; the inline stake then bounced on
// the town lock ("the office pen is busy — other writes hold the town lock", "nothing was recorded"). The answer carried that
// `stake_bounce` and the leave door's heads-up, and over both `visible` still read "the town sees it at the next settlement".
// She did not stake again. The docket row read stake 1, held 0; the 18:00Z candle (317) refused the claim `unbacked`
// (escrow-absent), and the idea was not among crossing 318's 92 ideas. Diagnosed 2026-11-19 (credit mari); the accepted
// light brief: option 1 or 2 closes the acceptance hole. This is option 2, honest failure: when the in-flow stake bounces,
// the receipt says the stake failed, promises nothing, and names the stake call that retries it.
//
// TWO TIERS. The pure tier reads `townPostVisible` (src/world.mjs) for every shape the leave door answers. The door tier is
// the REAL town post door → leave-mark → journal pass, on prod's flags, over a real Postgres (test/helpers/embedded-store.mjs)
// and a throwaway world, as held-extent.test.mjs does. One collaborator is stood in for: the inline stake's door
// (`townPost`'s `deps.stake` → leaveMarkAct § `stake`), because the town lock is linux's flock and cannot be held busy on any
// other platform. It answers exactly what world-stake.mjs § runExec answers when flock's wait runs out: `bounce(LOCK_BUSY…)`.
//
// THE BRIEF'S CHECKS, as asserted here:
//   1. the seq 54733 flow (a commons idea, ✦1, the stake bouncing on the town lock) never again ends "accepted + promised
//      publication": the receipt says the stake failed and names the retry, on both roads it can take (a stake before the
//      close; after a refusal, the same post again)  → door tier A and D, pure tier
//   2. (option 3, supplementary, not in this change) the docket row: read here as the instance's own evidence, stake 1 on a
//      pending claim with nothing staked behind it, so the receipt is what changed and not the docket
//   3. published ideas and standing marks are unaffected: a stake that lands, and a stake that bounces on the poster's own
//      ground (where nothing needs buying), keep the old sentence byte for byte  → door tier B and C, pure tier
// The brief's falsifier is door tier A run against main: the idea is accepted, publication promised, the claim pending unbacked.
//
// THE CAN-FAIL FLIPS (each run red, then restored with `git checkout HEAD -- src/world.mjs`):
//   · townPost answers `visible: TOWN_POST_VISIBLE` again (main's constant)   → A and D red (A is the brief's falsifier)
//   · townPostVisible returns the constant whatever the act did               → A, D, the pure mari case and the pure draft case red
//   · townPostVisible ignores the publish note (every bounce reads unbacked)  → C and the pure own-ground case red
//   · townPostVisible drops its `put_forward: false` branch                    → the pure draft case reds
//   · townPostVisible reads an absent verdict as false (the git lane)          → the pure git-lane case reds
//   · the line promises a stake publishes whenever it lands (one road only)   → A, D and the pure mari case red: after the
//     candle refuses the claim a stake files nothing, so that sentence would be a second false promise
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/idea-post-stake-bounce.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";
import { LOCK_BUSY } from "../src/town-lock.mjs";

// ── the setup, BEFORE world.mjs loads ───────────────────────────────────────
//
// world-stake.mjs reads TOWN_CLONE once, at module load, and the leave door's empty-purse pre-check (office #226) reads the
// poster's balance there. Loaded first, it bound to the suite's pinned town, where the poster holds 0, and ruled every post a
// ✦0 draft. So the env is set here, and the office is imported after it: a town it cannot read moves no ruling (held: null).

process.env.WORLD_STORE_DB ??= "/nonexistent/postmark-no-world-store.db";
const WORLD = worldClone();
const store = await startStore({ db: "idea_post_stake_bounce" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const repo = tempDir("pm4772-idea-post-");
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE", "WORLD2_CANDLE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
let pool;

const WINDOW = 317; // mari's candle
const SHA = "e".repeat(40);
const cls = (key, data = {}) => ({ number: WINDOW, tag_sha: SHA, newest: WINDOW, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier, parent = null) => ({ number: WINDOW, tag_sha: SHA, newest: WINDOW, kind: "property",
  key: `${klass}/${name}`, data: { class: klass, parent, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
// idea under post under mark, as the world's tree files it (WLD-73 G7: a post class keeps the old form); residents make posts
const LAW = [
  cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }),
  cls("post", { extends: "mark" }), cls("idea", { extends: "post" }),
  prop("postmark-node", "makers", false, "constitution"), prop("post", "makers", true, "constitution"),
];

const WHO = "sbx-mari";
const KEY = { household: WHO, handles: new Set([WHO]) };
const YARD = { x: 40, y: 40 }; // WHO's own parcel, 25 m a side
const COMMONS = { x: 283, y: -187 }; // where mari's docket row stood: open ground, nobody's parcel

let resetLawSnapshot;
if (!skip) {
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")))
    copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  const yard = { id: `${WHO}/yard`, by: WHO, slug: "yard", kind: "parcel", at: YARD, extent: { w: 25, h: 25 }, date: "2026-01-01" };
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  put(`WORLD/marks/${WHO}/yard/mark.md`, markRecord(yard, "A synthetic parcel."));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, yard] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-C", repo, "add", "-A", "WORLD", "tools"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  Object.assign(process.env, { TOWN_CLONE: join(repo, "no-town-clone"), WORLD_CLONE: repo, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1",
    WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD2_CANDLE: "1" });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  const snap = await import("../src/law-snapshot.mjs");
  resetLawSnapshot = snap.resetLawSnapshot;
  await snap.reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === snap.LAW_REFRESH_SQLS.pin ? [{ newest: WINDOW, pinned: WINDOW }] : LAW }) });
}
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  resetLawSnapshot?.();
  if (!skip) (await import("../src/world2-pen.mjs")).__setPoolForTest(null);
  if (pool) await pool.end(); await store.stop();
});

const { townPost, townPostVisible, TOWN_POST_VISIBLE } = await import("../src/world.mjs");

// ── the pure tier ───────────────────────────────────────────────────────────

const NOT_PROMISED = /the town does NOT see it at the next settlement/;

const HEADS_UP = { heads_up: "your mark stands, but only in your household's draft so far: …", to_publish: { do: "stake", tool: "world_stake", args: { mark: "mari/the-kept-chairs", stamps: 1 } } };

test("mari's shape: put forward, the stake bounced on the town lock, the publish note rides → the stake failed, nothing promised, the retry named", () => {
  const line = townPostVisible({ id: "mari/the-kept-chairs", put_forward: true, publishing: HEADS_UP,
    stake_bounce: { defect: LOCK_BUSY.defect, hint: LOCK_BUSY.hint } }, 1);
  assert.notEqual(line, TOWN_POST_VISIBLE, "the old promise is not what a bounced stake is told");
  assert.match(line, NOT_PROMISED);
  assert.match(line, /its stake did not land \(stake_bounce says why\), so nothing stands behind it/);
  assert.match(line, /stake it before the current candle closes: world \{ do: "stake", args: \{ mark: "mari\/the-kept-chairs", stamps: 1 \} \}/,
    "the first road: the exact stake call, while the claim is still on the docket");
  assert.match(line, /If the candle refuses it first, a stake no longer puts it forward: post it again with the same slug and stamps, which files it anew$/,
    "the second road, once the candle has refused it (door tier D drives it)");
  assert.match(townPostVisible({ id: "a/b", put_forward: true, publishing: HEADS_UP, stake_bounce: { defect: "x" } }, 3),
    /stamps: 3 \}/, "the retry stakes what the poster asked");
});

// POS-1947 (FIX 2): a docketed claim's visible line names the candle's three rulings and the carriage, as the escrow note and the
// pending receipt do; never the two-way "locks or is refused by name at the next settlement"
const RULED = /the claim is on the public docket: when its candle closes, the candle's clearing locks it, refuses it by name, or holds it for a mind's review, and only a locked mark reaches the world, at the settlement that carries that candle$/;
const TWO_WAY = /locks,? or is refused by name/;

test("#5407 · an inline-backed claim is docketed for a decision, while the own-ground answer stays", () => {
  const staked = { id: "a/b", put_forward: true, staked: { applied: 1 }, publishing: { note: "✦1 stands in escrow behind it — the claim is on the public docket: …" } };
  assert.match(townPostVisible(staked, 1), RULED);
  assert.doesNotMatch(townPostVisible(staked, 1), TWO_WAY);
  // own ground: publishNoteFor is silent there, and a bounced stake was only extra weight, so the mark still publishes free
  assert.equal(townPostVisible({ id: "a/b", put_forward: true, stake_bounce: { defect: LOCK_BUSY.defect } }, 1), TOWN_POST_VISIBLE);
  assert.equal(townPostVisible({ id: "a/b", put_forward: true }, 1), TOWN_POST_VISIBLE);
});

test("not put forward → a draft, never a promise: with a bounce it names the retry; without one it points at to_publish", () => {
  const preWrite = townPostVisible({ id: "a/b", put_forward: false, stake_bounce: { defect: "your balance has no stamps free to stake" }, to_publish: "…" }, 1);
  assert.match(preWrite, NOT_PROMISED);
  assert.match(preWrite, /its stake did not land/);
  assert.match(preWrite, /so it stands as your draft/);
  assert.match(preWrite, /stake it: world \{ do: "stake", args: \{ mark: "a\/b", stamps: 1 \} \}\. That puts it forward$/, "a draft is put forward by a stake at any time");
  const refused = townPostVisible({ id: "a/b", put_forward: false, refused_the_stake: true, to_publish: "stake at least ✦3" }, 1);
  assert.match(refused, NOT_PROMISED);
  assert.match(refused, /did not put it forward \(to_publish says what would\)/);
  assert.doesNotMatch(refused, /world \{ do: "stake"/, "no retry call at a stake the ground already said is too small");
});

test("no verdict at all (the git lane, which rules none and runs no inline stake) → the promise, unchanged", () => {
  assert.equal(townPostVisible({ id: "a/b" }, 1), TOWN_POST_VISIBLE);
  assert.equal(townPostVisible(null, 1), TOWN_POST_VISIBLE);
});

// ── the door tier ───────────────────────────────────────────────────────────

const owner = async (fn) => { const c = await store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } };
const q = (sql, a = []) => owner(async (c) => (await c.query(sql, a)).rows);
const seedWindow = () => q(`INSERT INTO windows (id, opens_at, closes_at, status) VALUES (${WINDOW}, now() - interval '2 hours', now() + interval '2 hours', 'open') ON CONFLICT (id) DO NOTHING`);
const claimOf = async (id) => (await q("SELECT status, stake, window_id FROM claims WHERE slug = $1 ORDER BY submitted_at DESC LIMIT 1", [id]))[0] ?? null;
const escrowOf = async (id) => Number((await q("SELECT coalesce(sum(n), 0)::int AS n FROM escrow_projection WHERE mark = $1", [id]))[0]?.n ?? 0);

// The two answers the stake door gives the leave door. The bounce is runExec's own, when flock's 30 s wait runs out.
const stakes = [];
const lockBusy = async (args) => { stakes.push(args); return { error: "bounce", code: LOCK_BUSY.code, defect: LOCK_BUSY.defect, hint: LOCK_BUSY.hint }; };
const lands = async (args) => { stakes.push(args); return { mark: args.mark, applied: args.stamps, stamps: { moves: args.stamps } }; };
const post = (slug, at, stake) => townPost({ class: "idea", slug, at, body: `${slug}: an idea for the town.` }, KEY, { stake });

test("A · mari's flow: a commons idea, ✦1, the stake bouncing on the town lock → its claim stands on the docket unbacked, and the receipt says the stake failed, not that it publishes", { skip }, async () => {
  await seedWindow();
  stakes.length = 0;
  const r = await post("the-kept-chairs", COMMONS, lockBusy);
  const id = `${WHO}/the-kept-chairs`;
  console.log(`    RECEIPT · posted=${r.posted} put_forward=${r.put_forward} stake_bounce=${JSON.stringify(r.stake_bounce)} heads_up=${Boolean(r.publishing?.heads_up)}\n    visible: ${r.visible}`);
  // control: the instance reproduces as it did on 11-17 — accepted, put forward, the stake asked and bounced
  assert.equal(r.posted, id);
  assert.equal(r.put_forward, true, "control: the leave door put the claim forward at the ✦1 asked");
  assert.deepEqual(stakes, [{ mark: id, stamps: 1, handle: WHO }], "control: the inline stake was asked exactly once, for ✦1");
  assert.deepEqual(r.stake_bounce, { defect: LOCK_BUSY.defect, hint: LOCK_BUSY.hint }, "control: the town lock's own words ride the answer");
  assert.ok(r.publishing?.heads_up, "control: the leave door's publish note rides, as on mari's receipt");
  // the docket row mari read: pending at stake 1 with nothing staked behind it (brief check 2's subject; unchanged here)
  const claim = await claimOf(id);
  assert.equal(claim?.status, "pending");
  assert.equal(Number(claim?.stake), 1, "the row carries the ✦1 asked");
  assert.equal(await escrowOf(id), 0, "and nothing is held behind it");
  // the fix: the receipt no longer outruns the act (brief check 1)
  assert.notEqual(r.visible, TOWN_POST_VISIBLE, "a bounced stake is never told the town sees it at the next settlement");
  assert.match(r.visible, NOT_PROMISED);
  assert.match(r.visible, /its stake did not land \(stake_bounce says why\)/);
  assert.ok(r.visible.includes(`stake it before the current candle closes: world { do: "stake", args: { mark: "${id}", stamps: 1 } }`), "the retry is named, with the mark and the ✦ asked");
});

test("B · the same commons idea when the stake lands → both receipt fields describe the conditional settlement", { skip }, async () => {
  await seedWindow();
  stakes.length = 0;
  const r = await post("a-backed-idea", { x: COMMONS.x + 3, y: COMMONS.y }, lands);
  assert.equal(r.put_forward, true);
  assert.equal(r.stake_bounce, undefined);
  assert.equal(stakes.length, 1, "control: the stake was asked");
  // POS-1947 FIX: the leave door's backed note names all three rulings (lock, refuse by name, hold for review) and that only a lock is carried
  assert.match(r.publishing?.note ?? "", /✦1 stands in escrow behind it — the claim is on the public docket: when its candle closes, the candle's clearing locks it, refuses it by name, or holds it for a mind's review, and only a locked mark reaches the world, at the settlement that carries that candle\./, "control: the leave door's own backed note");
  assert.doesNotMatch(r.publishing.note, TWO_WAY);
  assert.match(r.visible, RULED, "and the town post's visible line, in the same reply, says the same");
});

// POS-2046: a stake whose landing could not be learned is neither of the two above. Wright, 30 December 2026: "We couldn't confirm whether its
// stake was recorded. Look before you stake again: stake_bounce says how.", beside a plain word that the act itself went through.
test("B2 · the same commons idea when the stake is not confirmed → the idea went through, its stake is not known, and no line asks for it again", { skip }, async () => {
  await seedWindow();
  stakes.length = 0;
  const { STAKE_UNCONFIRMED, UNCONFIRMED_DEFECT, stampsHint, wentRead } = await import("../src/unconfirmed.mjs");
  const hint = stampsHint(wentRead());
  const r = await post("an-unconfirmed-idea", { x: COMMONS.x + 6, y: COMMONS.y }, async (args) => { stakes.push(args); return { error: "bounce", code: 503, defect: UNCONFIRMED_DEFECT, hint }; });
  assert.equal(stakes.length, 1, "control: the stake was asked");
  assert.equal(r.put_forward, true, "control: and the claim is on the docket");
  assert.deepEqual(r.stake_bounce, { defect: UNCONFIRMED_DEFECT, hint }, "the stake's own answer, whole");
  assert.deepEqual(r.publishing, { note: `The mark itself went through. ${STAKE_UNCONFIRMED}` });
  assert.equal(r.visible, `The post itself went through: your household's sketchbook holds it, put forward. ${STAKE_UNCONFIRMED}`);
  assert.doesNotMatch(JSON.stringify(r), /did not land|do: \\"stake\\"/, "nothing in the answer says it did not land, or hands back the call that stakes it");
});

test("C · an idea on the poster's own parcel whose stake bounces → still the promise: nothing needs buying there, so it publishes free", { skip }, async () => {
  await seedWindow();
  // POS-625: the door's ground is the settlement's standing walk over the store, so the poster's house and parcel stand THERE, as the
  // settlement holds them (the roll names mari's house; the yard is a standing parcel of it), for this case only
  const yardId = "c0000000-0000-4000-8000-0000000000c1", geometry = JSON.stringify({ slug: `${WHO}/yard`, at: YARD, extent: { w: 25, h: 25 } });
  const bbox = `((${YARD.x - 12.5},${YARD.y - 12.5}),(${YARD.x + 12.5},${YARD.y + 12.5}))`;
  await owner(async (c) => {
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ($1, 0, 'Mari', ARRAY[$1], '2026-08-01', $1)`, [WHO]);
    await c.query(`INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ($1, $1, 601, '2026-08-01')`, [WHO]);
    await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
                   VALUES ($1, $2, 'parcel', $3, $4, 'locked', now(), 'A synthetic parcel.', $5, $6::box, 0, '{}', $7)`, [yardId, WINDOW, WHO, `hh:${WHO}`, geometry, bbox, `${WHO}/yard`]);
    await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
                   VALUES ($1, $2, 'parcel', $3, $4, 'A synthetic parcel.', $5, $6::box, 'standing', $7, '{"tier":"home"}')`, [yardId, `${WHO}/yard`, WHO, `hh:${WHO}`, geometry, bbox, WINDOW]);
  });
  try {
    const r = await post("an-idea-at-home", YARD, lockBusy);
    assert.equal(r.put_forward, true);
    assert.ok(r.stake_bounce, "control: the stake bounced here too");
    assert.equal(r.publishing?.heads_up, undefined, "control: no publish note on the poster's own ground (publishNoteFor)");
    assert.equal(r.visible, TOWN_POST_VISIBLE, "own ground: the bounce cost nothing, and the promise is still true");
  } finally {
    await owner(async (c) => {
      await c.query("DELETE FROM marks WHERE id = $1", [yardId]);
      await c.query("DELETE FROM household_pins WHERE handle = $1", [WHO]);
      await c.query("DELETE FROM households WHERE slug = $1", [WHO]);
    });
  }
});

// The line's second road, driven: once the candle has refused the unbacked claim (written as the clearing writes it, by its
// own role) and the next candle is lit, posting the same slug again with its stake files it anew on the open candle.
test("D · after the candle refuses it unbacked, the road the line names works: the same post again files a new claim on the next candle", { skip }, async () => {
  await seedWindow();
  const slug = "a-refused-idea";
  const id = `${WHO}/${slug}`;
  const first = await post(slug, { x: COMMONS.x - 3, y: COMMONS.y }, lockBusy);
  assert.match(first.visible, /post it again with the same slug and stamps, which files it anew$/, "control: the line names this road");
  const clearing = async (sql, a = []) => { const c = await store.connect("clearing_job"); try { return (await c.query(sql, a)).rows; } finally { await c.end(); } };
  await clearing("UPDATE claims SET status = 'refused', decided_at = now(), refusal_check = $2 WHERE slug = $1 AND status = 'pending'", [id, `escrow-absent: ${id} @ 43709803`]);
  await clearing(`UPDATE windows SET closes_at = now(), status = 'closed' WHERE id = ${WINDOW}`);
  await clearing(`INSERT INTO windows (id, opens_at, closes_at, status) SELECT ${WINDOW + 1}, closes_at, closes_at + interval '6 hours', 'open' FROM windows WHERE id = ${WINDOW}`);
  assert.equal((await claimOf(id))?.status, "refused", "control: the candle refused it");
  const again = await post(slug, { x: COMMONS.x - 3, y: COMMONS.y }, lands);
  assert.equal(again.put_forward, true);
  assert.match(again.visible, RULED);
  const rows = await q("SELECT status, stake, window_id FROM claims WHERE slug = $1 ORDER BY submitted_at", [id]);
  assert.deepEqual(rows.map((r) => [r.status, Number(r.stake), Number(r.window_id)]), [["refused", 1, WINDOW], ["pending", 1, WINDOW + 1]],
    "the refused row stays as the record of what happened; a new claim stands on the open candle");
});
