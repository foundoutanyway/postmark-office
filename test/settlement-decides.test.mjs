// settlement-decides.test.mjs — POS-1025: THE SETTLEMENT'S LAST TWO DECISIONS ARE MADE BEFORE ITS SEAL.
//
// Darko 2026-11-13, POS-1025/c: "What publishes is decided inside the settlement and stays fixed." The two
// doors out of canon the sweep and retire-unpublished.mjs used to take AFTER the seal (the owner's
// withdrawal, the commons mark with no stamps behind it) are the clearing's step 7.5 now, on a real store,
// with the world's own unpublish rule read from the office's world clone at the pinned law
// (world2/tools/settlement-decides.mjs). Every house, handle and id here is INVENTED.
//
//   1  the commons rule takes the unbacked commons mark (retired settlement-unpublish, back to its drafts,
//      its registry row closed, out of the seal) and keeps the backed, the home, the stale and the held
//   2  the owner's withdrawal retires settlement-withdraw, returns nothing, closes its row; a slug locked
//      again in the same window waits for the next
//   2b WLD-179: except over a same-window hold printout, which the maker's withdrawal wins (a later
//      re-declaration still wins; the escrow is untouched; the docket all overtaken still seals the removal)
//   3  what the store cannot answer is KEPT and named: no world checkout, no escrow read at the sha
//   4  the registry is kept as the sweep kept its file: a new publication is admitted at its walked class,
//      a reclass keeps its place, a hand-off is not a publication, the town's own marks are never registered
//
//   node --test test/settlement-decides.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const WORLD = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const LAW_SHA = execFileSync("git", ["-C", WORLD, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();   // the world's own rule, at a real law
const TOWN_SHA = "t".repeat(40);
const WIN = 410;
const OPENED = new Date(Date.UTC(2026, 10, 1, 5, 45, 40));

const store = await startStore({ db: "settlement_decides_test" });
after(() => store.stop());
const skip = store.skip ?? false;

async function owner(fn) {
  const c = await store.connect("world2_owner");
  try { return await fn(c); } finally { await c.end(); }
}
const read = (sql, args = []) => owner(async (c) => (await c.query(sql, args)).rows);
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;
const EXT = { w: 4, h: 4 };
let n = 0;
const uuid = () => `d0000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

/** A standing mark on open ground (it walks `market`: commons), locked at an earlier window. */
async function mark(c, slug, ownerHandle, household, x, data = {}, { kind = "sited", ext = EXT } = {}) {
  const id = uuid(), at = { x, y: 9000 }, geometry = JSON.stringify({ at, extent: ext });
  await c.query(
    `INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
     VALUES ($1, $2, $10, $3, $4, 'locked', now(), $5, $6, $7::box, 1, $8, $9)`,
    [id, WIN - 1, ownerHandle, household, `${slug}, as it stood.`, geometry, box(at, ext), JSON.stringify({ by: ownerHandle, date: "2026-10-01", ...data }), slug, kind]);
  await c.query(
    `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
     VALUES ($1, $2, $10, $3, $4, $5, $6, $7::box, 'standing', $8, $9)`,
    [id, slug, ownerHandle, household, `${slug}, as it stood.`, geometry, box(at, ext), WIN - 1, JSON.stringify({ by: ownerHandle, date: "2026-10-01", ...data }), kind]);
  return id;
}

async function seed({ escrow = true, law = LAW_SHA } = {}) {
  n = 0;
  await owner(async (c) => {
    await c.query("TRUNCATE settlement_publications, world_snapshot_folds, world_snapshots, world_snapshot_marks, mark_versions, world_snapshot_register, register_versions, escrow_projection, acts, claims, marks, windows, projection_heads, households, household_pins, settlements CASCADE");
    for (const id of [WIN - 1, WIN]) {
      const opens = new Date(OPENED.getTime() + (id - WIN) * 12 * 3600e3).toISOString();
      await c.query(
        `INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $2::timestamptz + interval '12 hours', $3, $4)`,
        [id, opens, id === WIN ? "open" : "closed", id === WIN ? null : opens]);
    }
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", [law, TOWN_SHA]);
    await c.query(
      `INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts)
       VALUES ('rabbit', 0, 'Rabbit', ARRAY['sable','rei'], '2026-08-01', 'sable', '[]')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01'), ('rei', 'rei', 205, '2026-08-01')");
    await mark(c, "sable/the-lamp", "sable", "hh:rabbit", 9000);          // commons, nothing behind it: taken
    await mark(c, "sable/the-cup", "sable", "hh:rabbit", 9100);           // commons, one stamp behind it: kept
    await mark(c, "rei/rabbit-parcel", "rei", "hh:rabbit", 9200, {}, { kind: "parcel", ext: { w: 25, h: 25 } });   // rabbit's own ground (never registered)
    await mark(c, "rei/the-garage", "rei", "hh:rabbit", 9200);            // registered home, standing on its own ground: a candidate now, and the walk keeps it
    await mark(c, "sable/the-bench", "sable", "hh:rabbit", 9300);         // a stale row: never swept ("skip")
    await mark(c, "sable/the-cone", "sable", "hh:rabbit", 9400, { held_by: "rei" });   // held: published, unplaced
    await mark(c, "rei/the-shed", "rei", "hh:rabbit", 9500);              // its owner let it go
    await mark(c, "sable/the-founding-stone", "sable", "hh:rabbit", 9600); // not in the registry: founding estate
    if (escrow) await c.query(
      `INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k)
       VALUES ($1, 'sable/the-cup', 'rei', 'hh:rabbit', 'hh:rabbit', 1, 1)`, [TOWN_SHA]);
    let ord = 0;
    for (const [slug, cls, stale] of [["sable/the-lamp", "commons", false], ["sable/the-cup", "commons", false], ["rei/the-garage", "home", false],
      ["sable/the-bench", "commons", true], ["sable/the-cone", "commons", false], ["rei/the-shed", "commons", false]])
      await c.query("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, $2, $3, $4, 0)", [slug, cls, stale, ord++]);
    await c.query(
      `INSERT INTO acts (at, actor, action, object, class) VALUES (now() - interval '2 days', 'rei', 'leave-mark', 'rei/the-shed', 'mark'),
                                                                   (now() - interval '1 day', 'rei', 'withdraw', 'rei/the-shed', 'mark')`);
  });
}

// The clearing saves its decision and the settlement crossing seals it (POS-1025/d), as on the box: each clearing here is followed
// by the crossing's seal step through its window (nothing these tests decide pays a town return).
const SEAL = join(ROOT, "world2", "tools", "settlement-seal.mjs");
function clear(win = WIN, { worldRepo = WORLD } = {}) {
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") };
  const r = spawnSync(process.execPath, [JOB, "--window", String(win), ...(worldRepo ? ["--world-repo", worldRepo] : [])], { cwd: ROOT, encoding: "utf8", env });
  if (r.status !== 0) return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
  const s = spawnSync(process.execPath, [SEAL, "--through", String(win)], { cwd: ROOT, encoding: "utf8", env });
  return { code: s.status, out: `${r.stdout}\n${r.stderr}\n${s.stdout}\n${s.stderr}` };
}
const marksBy = async () => Object.fromEntries((await read("SELECT slug, status, retired_cause FROM marks ORDER BY slug")).map((r) => [r.slug, r.status === "standing" ? "standing" : r.retired_cause]));
const live = async () => (await read("SELECT slug, class, stale, ord, from_window FROM settlement_publications WHERE to_window IS NULL ORDER BY ord")).map((r) => [r.slug, r.class, Number(r.ord)]);
const receiptOf = async (win = WIN) => (await read("SELECT receipts FROM windows WHERE id = $1", [win]))[0].receipts.settlement;
const sealedSlugs = async (win = WIN) => (await read(
  "SELECT sm.slug FROM world_snapshots s JOIN world_snapshot_marks sm ON sm.marks_digest = s.marks_digest WHERE s.window_id = $1 ORDER BY sm.slug", [win])).map((r) => r.slug);

test("1 · THE COMMONS RULE, BEFORE THE SEAL: the unbacked commons mark leaves (settlement-unpublish, back to its drafts, its row closed, out of the seal); backed, home, stale and held stay", { skip }, async () => {
  await seed();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /settlement: sable\/the-lamp a commons mark with no stamps behind it — retired \(settlement-unpublish\)/);
  const m = await marksBy();
  assert.equal(m["sable/the-lamp"], "settlement-unpublish");
  for (const kept of ["sable/the-cup", "rei/the-garage", "sable/the-bench", "sable/the-cone", "sable/the-founding-stone"])
    assert.equal(m[kept], "standing", `${kept} stands`);
  const [draft, ...more] = await read("SELECT claimant, household, stake, window_id, data FROM claims WHERE status = 'draft' AND slug = 'sable/the-lamp'");
  assert.equal(more.length, 0);
  assert.deepEqual([draft.claimant, draft.household, draft.stake, draft.window_id], ["sable", "hh:rabbit", 0, WIN], "back in its household's drafts, at ✦0, in the window that took it");
  assert.equal(draft.data._returned.cause, "settlement-unpublish");
  assert.ok(!(await live()).some(([s]) => s === "sable/the-lamp"), "its registry row is closed");
  assert.deepEqual((await read("SELECT to_window FROM settlement_publications WHERE slug = 'sable/the-lamp'")).map((x) => x.to_window), [WIN], "closed AT this window, kept for the registry as sealed before it");
  const sealed = await sealedSlugs();
  assert.ok(!sealed.includes("sable/the-lamp"), "THE SEAL IS THE WORLD AS DECIDED: the taken mark is not in it");
  assert.ok(sealed.includes("sable/the-cup") && sealed.includes("sable/the-cone"));
  const receipt = await receiptOf();
  assert.deepEqual(receipt.unpublished, ["sable/the-lamp"]);
  assert.equal(receipt.rules, "read", "the world's rule was read at the pinned law");
  assert.ok(receipt.restanding, "ground left, so the standing was walked again before the seal");
});

test("2 · THE OWNER'S WITHDRAWAL: retired settlement-withdraw, returned to no drafts, its row closed; locked again in the same window, it waits for the next", { skip }, async () => {
  await seed();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.equal((await marksBy())["rei/the-shed"], "settlement-withdraw");
  assert.deepEqual(await read("SELECT slug FROM claims WHERE status = 'draft' AND slug = 'rei/the-shed'"), [], "the author let it go: no draft");
  assert.ok(!(await live()).some(([s]) => s === "rei/the-shed"));
  assert.deepEqual((await receiptOf()).withdrawn, ["rei/the-shed"]);
  assert.ok(!(await sealedSlugs()).includes("rei/the-shed"));

  // the docket wins its own crossing: an amend of the shed locked in the same window defers the withdrawal
  await seed();
  await owner((c) => c.query(
    `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
     SELECT $1, 'sited', 'rei', 'hh:rabbit', 'pending', 'the shed, repainted', geometry, bbox, 1, data, slug, id FROM marks WHERE slug = 'rei/the-shed'`, [WIN]));
  await owner((c) => c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, 'rei/the-shed', 'sable', 'hh:rabbit', 'hh:rabbit', 1, 1)`, [TOWN_SHA]));
  const again = clear();
  assert.equal(again.code, 0, again.out);
  const receipt = await receiptOf();
  assert.deepEqual(receipt.deferred, ["rei/the-shed"]);
  assert.equal((await marksBy())["rei/the-shed"], "standing", "it stands this window; the next one carries the withdrawal");
});

// ── WLD-179: THE MAKER'S WITHDRAWAL WINS A SAME-WINDOW HOLD PRINTOUT ─────────
//
// Darko, 2026-11-16: "Withdrawal wins is the correct short-term solution". Carried from the retired
// withdrawal-carried.test.mjs (its fold-input half) to the step that decides now. rei takes two of sable's
// stations; this clearing's hold write-through prints the takes (hold-through.mjs: a locked docket row in
// sable's name with `held_by` and `_held_through`, no act of sable's), and sable withdraws both. Station one
// stays withdrawn; station two sable leaves again afterwards, so its latest word is the re-declaration.
const STATION = "sable/station-one", RELEFT = "sable/station-two";

async function seedHeld() {
  await owner(async (c) => {
    await mark(c, STATION, "sable", "hh:rabbit", 9800);
    await mark(c, RELEFT, "sable", "hh:rabbit", 9900);
    const { rows: [{ top }] } = await c.query("SELECT coalesce(max(ord), -1) AS top FROM settlement_publications");
    await c.query("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $3, 0), ($2, 'commons', false, $4, 0)",
      [STATION, RELEFT, Number(top) + 1, Number(top) + 2]);
    const act = (minutes, actor, action, object, cls, payload = null) => c.query(
      `INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now() - make_interval(mins => $1), $2, $3, $4, $5, $6, $7)`,
      [minutes, WIN, actor, action, object, cls, payload ? JSON.stringify(payload) : null]);
    for (const [slug, base] of [[STATION, 60], [RELEFT, 50]]) {
      await act(base + 600, "sable", "leave-mark", slug, "mark");
      await act(base, "rei", "take", slug, "holding", { thing: slug, holder: "rei", policy: "cascade", made_by: "sable", previous_holder: null });
      await act(base - 5, "sable", "withdraw", slug, "mark");
    }
    await act(10, "sable", "leave-mark", RELEFT, "mark");   // station two, left again after its withdrawal
  });
}

test("2b · WLD-179 · THE MAKER'S WITHDRAWAL WINS A SAME-WINDOW HOLD PRINTOUT: retired settlement-withdraw, out of the seal, its history kept; a re-declared held mark stays; any other docket entry still defers", { skip }, async () => {
  await seed();
  await seedHeld();
  // ALL OVERTAKEN, WITH ESCROW STANDING (the retired test's second case): this window's docket is the two printouts
  // alone, and a stamp stands on the station the withdrawal wins. The window still clears and seals the removal;
  // no stamp moves (the store's escrow is the town's, read and never written here).
  await owner((c) => c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:rabbit', 'hh:rabbit', 1, 1)`, [TOWN_SHA, STATION]));
  const r = clear();
  assert.equal(r.code, 0, r.out);
  assert.deepEqual((await read("SELECT DISTINCT slug FROM claims WHERE window_id = $1 AND status = 'locked' ORDER BY slug", [WIN])).map((x) => x.slug), [STATION, RELEFT].sort(),
    "the window's docket is the two hold printouts and nothing else");
  assert.deepEqual(await read("SELECT mark, n FROM escrow_projection WHERE mark = $1", [STATION]), [{ mark: STATION, n: 1 }], "the stamp is untouched");
  assert.match(r.out, /hold: sable\/station-one — held by rei/, "the clearing printed the take this window");
  const receipt = await receiptOf();
  assert.deepEqual(receipt.over_hold_printout, [STATION], `the withdrawal won the printout: ${JSON.stringify(receipt)}`);
  assert.ok(receipt.withdrawn.includes(STATION));
  assert.ok(!(receipt.deferred ?? []).includes(STATION), "nothing waits a settlement behind it");
  assert.ok(!receipt.withdrawn.includes(RELEFT) && !(receipt.deferred ?? []).includes(RELEFT), "a later re-declaration still wins");
  const m = await marksBy();
  assert.equal(m[STATION], "settlement-withdraw");
  assert.equal(m[RELEFT], "standing");
  assert.equal((await read("SELECT data FROM marks WHERE slug = $1", [RELEFT]))[0].data.held_by, "rei", "the re-declared station's printout stands");
  const sealed = await sealedSlugs();
  assert.ok(!sealed.includes(STATION), "the seal no longer holds it: the printout removes its file, and nothing writes it too");
  assert.ok(sealed.includes(RELEFT));
  assert.ok(!(await live()).some(([s]) => s === STATION), "its registry row is closed");
  assert.deepEqual(await read("SELECT slug FROM claims WHERE status = 'draft' AND slug = $1", [STATION]), [], "returned to no drafts");
  // its whole life stays in the record: the leave, rei's take and the withdraw
  assert.deepEqual((await read("SELECT action FROM acts WHERE object = $1 ORDER BY at", [STATION])).map((x) => x.action), ["leave-mark", "take", "withdraw"]);
});

test("3 · WHAT THE STORE CANNOT ANSWER IS KEPT, BY NAME: no world checkout, and no escrow read at the window's sha", { skip }, async () => {
  await seed();
  const blind = clear(WIN, { worldRepo: null });
  assert.equal(blind.code, 0, blind.out);
  assert.equal((await marksBy())["sable/the-lamp"], "standing", "never taken on a rule not read");
  const receipt = await receiptOf();
  assert.match(receipt.rules, /no --world-repo/);
  assert.ok(receipt.unchecked.some((u) => u.slug === "sable/the-lamp"));
  assert.match(blind.out, /sable\/the-lamp UNCHECKED for the commons rule \(kept\)/);
  assert.match(receipt.registry.unchecked, /no --world-repo/, "and the registry is left as it was, said so");
  assert.deepEqual((await receiptOf()).withdrawn, ["rei/the-shed"], "the withdrawal needs no world rule, and is made");

  await seed({ escrow: false });
  const unread = clear();
  assert.equal(unread.code, 0, unread.out);
  assert.equal((await marksBy())["sable/the-lamp"], "standing", "no escrow at this sha is not 'nobody stakes'");
  const r2 = await receiptOf();
  assert.equal(r2.escrow, "unread");
  assert.ok(r2.unchecked.some((u) => u.slug === "sable/the-lamp" && u.why === "escrow-unread"));
});

test("4 · THE REGISTRY, AS THE SWEEP KEPT ITS FILE: a new publication is admitted at its walked class at the end, a republish keeps its place, a hand-off is not a publication, the town is never registered", { skip }, async () => {
  await seed();
  assert.equal(clear().code, 0);   // window WIN seals the first snapshot (the lamp leaves)
  const before = await live();
  await owner(async (c) => {
    await c.query(
      `INSERT INTO windows (id, opens_at, closes_at, status) SELECT $1, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = $2
       ON CONFLICT (id) DO NOTHING`, [WIN + 1, WIN]);
    const file = async (slug, ownerHandle, x, data, supersedes = null) => {
      const at = { x, y: 9000 };
      await c.query(
        `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
         VALUES ($1, 'sited', $2, $3, 'pending', $4, $5, $6::box, 1, $7, $8, $9)`,
        [WIN + 1, ownerHandle, ownerHandle === "the-town" ? "solo:the-town" : "hh:rabbit", `${slug}, as it stood.`, JSON.stringify({ slug, at, extent: EXT }), box(at, EXT),
          JSON.stringify({ by: ownerHandle, date: "2026-10-01", ...data }), slug, supersedes]);
      await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:rabbit', 'hh:rabbit', 1, 1) ON CONFLICT DO NOTHING`, [TOWN_SHA, slug]);
    };
    await file("sable/the-new-well", "sable", 9700, {});                                    // a new publication
    const { rows: [stone] } = await c.query("SELECT id FROM marks WHERE slug = 'sable/the-founding-stone'");
    await file("sable/the-founding-stone", "sable", 9600, { colour: "grey" }, stone.id);      // founding estate, republished by an amend
    const { rows: [cone] } = await c.query("SELECT id FROM marks WHERE slug = 'sable/the-cone'");
    await file("sable/the-cone", "sable", 9400, { held_by: "sable" }, cone.id);              // only the hand moved: a hand-off
  });
  const r = clear(WIN + 1);
  assert.equal(r.code, 0, r.out);
  const after = await live();
  const receipt = await receiptOf(WIN + 1);
  assert.deepEqual(after.slice(0, before.length), before, "every row that stood keeps its place and class");
  assert.deepEqual(after.slice(before.length).map(([s, c]) => [s, c]), [["sable/the-founding-stone", "commons"], ["sable/the-new-well", "commons"]],
    "the new publications are admitted at the end, at the class their ground walks (open ground: commons)");
  assert.deepEqual(receipt.registry.hand_offs, ["sable/the-cone"], "the cone moved hands only: not a publication");
  assert.equal(after.find(([s]) => s === "sable/the-cone")[1], "commons");
});

// ── POS-1293: THE DECISION STEP COUNTS HOME ROWS, AS THE WORLD'S VERDICT DOES ─────────────────────────────────────────
//
// Wright, 2026-11-30: "the decision step considers home rows as the World's verdict does, so a visitor's take-and-drop of a
// resident's thing between snapshots is not missed." The World's candidate list is commons AND home (unpublish-verdict.mjs §
// CANDIDATE_CLASSES, WLD-51 G2) and the walk decides; the caller used to hand the verdict only `commons` rows. And a hand-off
// between two UNHELD snapshots (the take and the set-down both fell between them) is recognised only through the owner that
// changed (mark-kind.mjs § holdOnlyChange), so its landing is a drop all the same and takes the class its place walks.
//
// The inputs, stated. rabbit's own ground is the parcel `rei/rabbit-parcel` (x 9187.5..9212.5); open ground is anywhere else on
// y 9000. Every row is registered in the classes below; `owned_by` is printed only when the owner is not the maker (LOGOS
// classes.md § a thing's owner), so a visitor-borrowed thing has none and an OWNERSHIP TRANSITION prints one.
//   kite       registered home · unheld · no owned_by · open ground (x 9800) · backing 0      → walks market: TAKEN
//   drop       registered home · snapshot 1: unheld, off the parcel on open ground (9850: it walks market), no owned_by, backing 1
//                              · snapshot 2: unheld, owned_by rei, set down at 9900 (open ground, same walked tier), backing 1
//                              → holdOnlyChange is true on the owner alone (both endpoints unheld), the registry still says home:
//                                BACKED so kept, and its class follows the verdict: home → commons. (Where the tier moves with
//                                the place, the rest of the record differs and it is an ordinary republish, which reclasses.)
//   ground     registered home · snapshot 1 at 9195 · snapshot 2: owned_by rei, at 9203 (still rabbit's ground), backing 1
//                              → a hand-off whose landing walks home: stays home
//   borrowed   registered home · snapshot 1 at 9190 · snapshot 2: held_by rei (a take alone), backing 1 → held: stays home
const HOME = [["sable/the-kite", 9800], ["sable/the-drop", 9850], ["sable/the-ground", 9195], ["sable/the-borrowed", 9190]];

async function seedHomeRows() {
  await seed();
  await owner(async (c) => {
    let { rows: [{ top }] } = await c.query("SELECT coalesce(max(ord), -1) AS top FROM settlement_publications");
    for (const [slug, x] of HOME) {
      await mark(c, slug, "sable", "hh:rabbit", x);
      await c.query("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'home', false, $2, 0)", [slug, Number(++top)]);
      if (slug !== "sable/the-kite")
        await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:rabbit', 'hh:rabbit', 1, 1)`, [TOWN_SHA, slug]);
    }
  });
}

test("6 · POS-1293 · A HOME ROW NOW WALKING THE COMMONS AT ZERO BACKING IS TAKEN, and one standing on its owner's ground is not", { skip }, async () => {
  await seedHomeRows();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const m = await marksBy();
  assert.equal(m["sable/the-kite"], "settlement-unpublish", "a home row on open ground at ✦0: the walk decides, and it walks market");
  for (const kept of ["rei/the-garage", "sable/the-drop", "sable/the-ground", "sable/the-borrowed"]) assert.equal(m[kept], "standing", `${kept}: on its owner's ground, or backed`);
  assert.deepEqual((await receiptOf()).unpublished, ["sable/the-kite", "sable/the-lamp"], "the home row joins the commons row the rule always took");
  assert.ok(!(await live()).some(([s]) => s === "sable/the-kite"), "its registry row is closed");
  assert.ok(!(await sealedSlugs()).includes("sable/the-kite"));
});

test("7 · POS-1293 · A TAKE-AND-DROP BETWEEN TWO UNHELD SNAPSHOTS: the backed drop off its owner's ground follows the verdict (home → commons, place kept); the drop on owner's ground and the borrowed thing stay home", { skip }, async () => {
  await seedHomeRows();
  assert.equal(clear().code, 0);   // window WIN seals snapshot 1: every row unheld, none yet owned by a visitor
  const before = await live();
  await owner(async (c) => {
    await c.query(
      `INSERT INTO windows (id, opens_at, closes_at, status) SELECT $1, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = $2
       ON CONFLICT (id) DO NOTHING`, [WIN + 1, WIN]);
    const refile = async (slug, x, data) => {
      const at = { x, y: 9000 };
      const { rows: [prior] } = await c.query("SELECT id FROM marks WHERE slug = $1", [slug]);
      await c.query(
        `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, supersedes)
         VALUES ($1, 'sited', 'sable', 'hh:rabbit', 'pending', $2, $3, $4::box, 1, $5, $6, $7)`,
        [WIN + 1, `${slug}, as it stood.`, JSON.stringify({ slug, at, extent: EXT }), box(at, EXT), JSON.stringify({ by: "sable", date: "2026-10-01", ...data }), slug, prior.id]);
    };
    await refile("sable/the-drop", 9900, { owned_by: "rei" });       // taken, given and set down off the parcel: an ownership transition
    await refile("sable/the-ground", 9203, { owned_by: "rei" });     // the same, set down on rabbit's own ground
    await refile("sable/the-borrowed", 9190, { held_by: "rei" });    // a take alone: held, ownership untouched
  });
  const r = clear(WIN + 1);
  assert.equal(r.code, 0, r.out);
  const receipt = await receiptOf(WIN + 1);
  assert.deepEqual(receipt.registry.hand_offs, ["sable/the-borrowed", "sable/the-drop", "sable/the-ground"], "all three are hand-offs, not publications");
  assert.deepEqual(receipt.registry.reclassed, [{ slug: "sable/the-drop", from: "home", to: "commons" }], "only the drop that landed on the commons changes class");
  assert.deepEqual(receipt.registry.admitted, []);
  const after = await live();
  const classOf = (rows, slug) => rows.find(([s]) => s === slug)?.[1];
  assert.equal(classOf(after, "sable/the-drop"), "commons", "the registry follows the verdict for the landed drop");
  assert.equal(classOf(after, "sable/the-ground"), "home", "a drop on its owner's ground stays free: home");
  assert.equal(classOf(after, "sable/the-borrowed"), "home", "a held thing's class is left alone");
  assert.equal(after.find(([s]) => s === "sable/the-drop")[2], before.find(([s]) => s === "sable/the-drop")[2], "the reclass keeps its place in the order");
  const m = await marksBy();
  for (const slug of ["sable/the-drop", "sable/the-ground", "sable/the-borrowed"]) assert.equal(m[slug], "standing", `${slug}: published, backed: nothing is removed by classing`);
  assert.ok((await sealedSlugs(WIN + 1)).includes("sable/the-drop"), "and the seal still holds it");
});

// ── POS-1293 (fix): A THING IS JUDGED ON ITS CURRENT OWNER'S GROUND, ACROSS HOUSEHOLDS ───────────────────────────────────
//
// The World's fold judges a thing owned apart from its maker on its OWNER's ground (marks-fold.mjs: `_cred = credHh(ownedBy(mk) ??
// household)`; "the owner, not the maker, is whose ground a thing is judged on", LOGOS classes.md). The store keeps `marks.owner` and
// `household` as the MAKER's (authorship, the amendment's authority) and the recorded owner in `data.owned_by`. The same-household
// fixtures above (sable and rei are both rabbit's) cannot tell the two apart: this one gives the owner a different house.
//   sable (house rabbit) made three things and gave each to ono (house otter); all three are registered `home`, unheld, backing 0:
//   gift        standing on ONO's parcel (x 10000) → owner's own ground: home, KEPT. (Judged on the maker it walked market: taken.)
//   loan        standing off any parcel (x 10200)   → the same pinned verdict as any ground that is not the owner's: market, TAKEN.
//   misplaced   standing on SABLE's parcel (x 9208) → the MAKER's ground is not the owner's: market, TAKEN. (Judged on the maker: home, kept.)
const CROSS = [["sable/the-gift", 10000], ["sable/the-loan", 10200], ["sable/the-misplaced", 9208]];

async function seedCross() {
  await seed();
  await owner(async (c) => {
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('otter', 1, 'Otter', ARRAY['ono'], '2026-08-01', 'ono', '[]')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('ono', 'ono', 206, '2026-08-01')");
    await mark(c, "ono/otter-parcel", "ono", "hh:otter", 10000, {}, { kind: "parcel", ext: { w: 25, h: 25 } });   // otter's own ground
    let { rows: [{ top }] } = await c.query("SELECT coalesce(max(ord), -1) AS top FROM settlement_publications");
    for (const [slug, x] of CROSS) {
      await mark(c, slug, "sable", "hh:rabbit", x, { owned_by: "ono" });
      await c.query("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'home', false, $2, 0)", [slug, Number(++top)]);
    }
  });
}

test("8 · POS-1293 · THE OWNER'S OWN GROUND, ACROSS HOUSEHOLDS: a thing given to another house and standing on that house's parcel at ✦0 is kept; off the owner's ground (the maker's included) the same verdict takes it; the maker stays the maker", { skip }, async () => {
  await seedCross();
  const r = clear();
  assert.equal(r.code, 0, r.out);
  const m = await marksBy();
  assert.equal(m["sable/the-gift"], "standing", "on its owner's own ground at zero backing: home, never taken");
  assert.equal(m["sable/the-loan"], "settlement-unpublish", "off every parcel: the walk says market for its owner, and the verdict takes it");
  assert.equal(m["sable/the-misplaced"], "settlement-unpublish", "on the MAKER's parcel, not the owner's: market for its owner");
  const rows = await read("SELECT slug, owner, household, data->>'tier' AS tier, data->>'owned_by' AS owned_by FROM marks WHERE slug = ANY($1) ORDER BY slug", [CROSS.map(([s]) => s)]);
  const gift = rows.find((x) => x.slug === "sable/the-gift");
  assert.deepEqual([gift.owner, gift.household, gift.owned_by, gift.tier], ["sable", "hh:rabbit", "ono", "home"], "authorship and the maker's household are untouched; only the standing reads the owner");
  assert.deepEqual((await receiptOf()).unpublished.filter((s) => s.startsWith("sable/the-")).sort(), ["sable/the-lamp", "sable/the-loan", "sable/the-misplaced"]);
  assert.ok((await live()).some(([s]) => s === "sable/the-gift") && !(await live()).some(([s]) => s === "sable/the-loan"));
});

// ── the cutover's seed (publications-seed.mjs) ──────────────────────────────

const SEED = join(ROOT, "world2", "tools", "publications-seed.mjs");
function seedCli(args) {
  const u = new URL(store.url("world2_owner"));
  const r = spawnSync(process.execPath, [SEED, ...args], {
    cwd: ROOT, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PGHOST: u.hostname, PGPORT: u.port, PGUSER: decodeURIComponent(u.username),
      PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1) },
  });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* the assertion prints it */ }
  return { code: r.status, out, raw: `${r.stdout}\n${r.stderr}` };
}

test("5 · THE SEED copies today's registry ONCE: every row in the file's order and class, stale exactly where the world rule says the path is not on main; a re-run changes nothing; a store already keeping a different registry refuses", { skip }, async () => {
  const { seedRowsOf } = await import("../world2/tools/publications-seed.mjs");
  const text = execFileSync("git", ["-C", WORLD, "show", `${LAW_SHA}:WORLD/settlement-publications.json`], { encoding: "utf8", maxBuffer: 1 << 28 });
  const file = JSON.parse(text).published;
  const onMain = new Set(execFileSync("git", ["-C", WORLD, "ls-tree", "-r", "--name-only", LAW_SHA, "--", "WORLD/marks"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean));

  await owner((c) => c.query("TRUNCATE settlement_publications"));
  const dry = seedCli(["--world-repo", WORLD, "--sha", LAW_SHA, "--dry-run"]);
  assert.equal(dry.code, 0, dry.raw);
  assert.equal(dry.out.status, "would-seed");
  assert.equal((await read("SELECT count(*)::int AS n FROM settlement_publications"))[0].n, 0, "a dry run writes nothing");

  const run = seedCli(["--world-repo", WORLD, "--sha", LAW_SHA]);
  assert.equal(run.code, 0, run.raw);
  assert.equal(run.out.status, "seeded");
  const rows = await read("SELECT slug, class, stale, ord, from_window, to_window FROM settlement_publications ORDER BY ord");
  assert.deepEqual(rows.map((r) => r.slug), Object.keys(file), "every row, in the file's own order");
  for (const r of rows) {
    assert.equal(r.class, file[r.slug].class, r.slug);
    assert.equal(r.stale, !onMain.has(file[r.slug].path), `${r.slug}: stale exactly when its registered path is not on main`);
    assert.deepEqual([r.from_window, r.to_window], [0, null]);
  }
  assert.deepEqual(seedRowsOf(text, (p) => onMain.has(p)).map((r) => [r.slug, r.ord]), rows.map((r) => [r.slug, Number(r.ord)]), "the pure half agrees with what was written");

  const again = seedCli(["--world-repo", WORLD, "--sha", LAW_SHA]);
  assert.equal(again.code, 0, again.raw);
  assert.equal(again.out.status, "already-seeded");

  await owner((c) => c.query("UPDATE settlement_publications SET to_window = 1 WHERE ord = 0"));   // the clearing has moved on
  const over = seedCli(["--world-repo", WORLD, "--sha", LAW_SHA]);
  assert.equal(over.code, 1, over.raw);
  assert.equal(over.out.status, "refused");
  assert.match(over.out.why, /differs from the file/);
  assert.equal((await read("SELECT count(*)::int AS n FROM settlement_publications WHERE to_window IS NULL"))[0].n, rows.length - 1, "and nothing was written");
});

// POS-2061: THE LAW THE SETTLEMENT JUDGES BY IS ITS PIN, NOT MAIN'S TIP. On the box the clearing's World checkout held only main's
// newest commit; after the evening's crossing save main had moved past the law the store pins (the settlement before's printout), so
// none of the four checks could read it: the commons rule kept every candidate, the fold fell back to the forecasts, a parcel claim
// locked unjudged, and ruling B read unread, and only the log said so. Here the law is the suite World's HEAD~1 and main has moved one
// commit past it. A checkout of main alone (depth 1) cannot read it: every check keeps its safe fallback and the window's result counts
// what it could not check. The checkout that holds the law (the suite's, whole history, as deploy/world2-refresh-clone.sh keeps
// `world` since POS-1875) reads it at all four, the pinned law and not main's tip.
// THE FLIP: give the clearing the depth-1 checkout in the second half and its asserts go red.
test("POS-2061 · MAIN MOVED PAST THE PIN: a checkout of main alone reads none of the four checks and the result says how many marks went unchecked and why; the checkout that holds the pinned law reads all four", { skip }, async () => {
  const law = execFileSync("git", ["-C", WORLD, "rev-parse", "HEAD~1"], { encoding: "utf8" }).trim();
  const { tempDir } = await import("./helpers/temp-dir.mjs");
  const tip = join(tempDir("pos2061-world-tip-"), "world");
  execFileSync("git", ["clone", "-q", "--depth", "1", "--no-checkout", `file://${WORLD}`, tip]);
  assert.notEqual(spawnSync("git", ["-C", tip, "cat-file", "-e", `${law}^{commit}`]).status, 0, "the control: main's checkout does not hold the pinned law");
  const withParcel = async () => {
    await seed({ law });
    await owner((c) => c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
       VALUES ($1, 'parcel', 'sable', 'hh:rabbit', 'pending', 'sable/the-yard.', $2, $3::box, 0, '{"date":"2026-10-31"}', 'sable/the-yard')`,
      [WIN, JSON.stringify({ slug: "sable/the-yard", at: { x: 9800, y: 9000 }, extent: { w: 25, h: 25 } }), box({ x: 9800, y: 9000 }, { w: 25, h: 25 })]));
  };
  const receipts = async () => (await read("SELECT receipts FROM windows WHERE id = $1", [WIN]))[0].receipts;
  // The law pen's rows at the pinned law, as the box's store holds them (the fold before the seal reads its class marks there): the
  // World's own readers over that commit's tools/, WORLD/marks and the map (WORLD/skeleton.json), written as law-ingest writes them.
  const lawDir = tempDir("pos2061-law-");
  const tar = execFileSync("git", ["-C", WORLD, "archive", "--format=tar", law, "tools", "WORLD/marks", "WORLD/skeleton.json"], { maxBuffer: 1 << 29 });
  assert.equal(spawnSync("tar", ["-x", "-C", lawDir], { input: tar }).status, 0);
  const { deriveLaw } = await import("../world2/tools/law-ingest.mjs");
  const { rows: lawRows } = await deriveLaw({ lawRepo: lawDir });
  const lawPen = async () => owner(async (c) => {
    await c.query("DELETE FROM law_projection WHERE law_sha = $1", [law]);
    for (const row of lawRows)
      await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", [law, row.kind, row.path, row.key, JSON.stringify(row.data)]);
  });

  await withParcel();
  await lawPen();
  const blind = clear(WIN, { worldRepo: tip });
  assert.equal(blind.code, 0, blind.out);
  assert.equal((await marksBy())["sable/the-lamp"], "standing", "kept, as ever, on a law not read");
  const r = await receipts();
  assert.ok(r.settlement.unchecked.some((u) => u.slug === "sable/the-lamp"), "the commons rule: unread");
  assert.equal(r.parcel_cap.checked, false, "the parcel limits: unread");
  assert.match(r.settlement.takeaway?.unread ?? "", /could not be folded before its seal/, "the fold before the seal: the forecasts");
  assert.match(blind.out, new RegExp(`law ${law.slice(0, 12)} unread for ruling B`), "ruling B: unread");
  // THE RESULT SAYS IT (point 2): the window's receipt, and the one line the clearing's wrapper carries into its state file
  assert.equal(r.not_checked.law_sha, law);
  assert.equal(r.not_checked.marks, r.settlement.unchecked.length + 1, "every commons mark it kept unjudged, and the parcel claim");
  assert.equal(r.not_checked.commons, r.settlement.unchecked.length);
  assert.equal(r.not_checked.parcel_claims, 1);
  assert.match(r.not_checked.fold.unread, /could not be folded/);
  assert.equal(r.not_checked.ruling_b, "unread");
  assert.equal(Object.values(r.not_checked.why).reduce((a, b) => a + b, 0), r.not_checked.marks, "each one counted under its why");
  assert.match(blind.out, new RegExp(`^  ⚑ not checked: ${r.not_checked.marks} mark\\(s\\) against the law at ${law.slice(0, 12)} — `, "m"));

  const lawWhy = r.settlement.unchecked.find((u) => u.slug === "sable/the-lamp").why;

  await withParcel();
  await lawPen();
  const seen = clear(WIN, { worldRepo: WORLD });
  assert.equal(seen.code, 0, seen.out);
  const s = await receipts();
  // what is left unchecked, if anything, is not the law: no mark kept for the unread rule, no parcel unjudged, the fold ran, B read
  assert.ok(!Object.keys(s.not_checked?.why ?? {}).includes(lawWhy), `no mark kept because the law was unread (${lawWhy})`);
  assert.equal(s.not_checked?.parcel_claims ?? 0, 0);
  assert.equal(s.not_checked?.fold, undefined);
  assert.equal(s.not_checked?.ruling_b, undefined);
  assert.equal(s.parcel_cap.checked, true, "the parcel limits read the pinned law");
  assert.equal(s.parcel_cap.world_sha, law, "at the pin, not main's tip");
  assert.equal(s.settlement.takeaway?.unread, undefined, "the fold before the seal ran");
  assert.ok(!s.settlement.unchecked.some((u) => u.slug === "sable/the-lamp"), "the commons rule judged the lamp");
  assert.equal((await marksBy())["sable/the-lamp"], "settlement-unpublish", "and took it, by the law it read");
  assert.match(seen.out, new RegExp(`law ${law.slice(0, 12)} (carries|does NOT carry) ruling B`), "ruling B: read");
  assert.match(seen.out, new RegExp(`^  ⚑ not checked: ${s.not_checked?.marks ?? 0} mark\\(s\\) against the law at ${law.slice(0, 12)}`, "m"));
});

// POS-2061, Rivet's lead finding on #1786: THE STATE FILE'S COUNT IS NEVER A CLEAN ZERO OVER AN UNREAD CHECK. The clearing's wrapper
// carries what a run could not check into clearing.json (deploy/world2-lib.sh § w2_not_checked_field, over every window the run
// closed). A fold or ruling B that went unread counts no mark, so a window can say "0 mark(s)" and still not have checked; read as a
// number alone, an earlier such window and a later healthy one summed to a clean `not_checked: 0`. Here the producer is the real
// clearing over the fixture store and the consumer the shipped shell function: a run that read every check is a known 0; a fold left
// unread, alone or before a healthy window, or all four unread, is not known complete, and the marks it did count are kept; a window
// with no such line at all is unknown.
// THE FLIP: w2_not_checked_field summing the leading numbers alone reads the second and third cases as `"not_checked":0`.
test("POS-2061 · THE STATE FILE'S COUNT: a clean zero only when every window read every check; an unread fold, before a healthy window too, or a missing line is never a zero", { skip }, async () => {
  const law = execFileSync("git", ["-C", WORLD, "rev-parse", "HEAD~1"], { encoding: "utf8" }).trim();
  const { tempDir } = await import("./helpers/temp-dir.mjs");
  const tip = join(tempDir("pos2061-state-tip-"), "world");
  execFileSync("git", ["clone", "-q", "--depth", "1", "--no-checkout", `file://${WORLD}`, tip]);
  const lawDir = tempDir("pos2061-state-law-");
  const tar = execFileSync("git", ["-C", WORLD, "archive", "--format=tar", law, "tools", "WORLD/marks", "WORLD/skeleton.json"], { maxBuffer: 1 << 29 });
  assert.equal(spawnSync("tar", ["-x", "-C", lawDir], { input: tar }).status, 0);
  const { deriveLaw } = await import("../world2/tools/law-ingest.mjs");
  const { rows: lawRows } = await deriveLaw({ lawRepo: lawDir });
  // one window as the field reads it: the store seeded at the pinned law with nothing registered (no commons candidate, so no
  // mark the commons rule could leave unjudged), the law pen's rows written or not, and the clearing run over `worldRepo`
  const window = async ({ worldRepo, lawPen }) => {
    await seed({ law });
    await owner(async (c) => {
      await c.query("TRUNCATE settlement_publications");
      if (lawPen) for (const row of lawRows)
        await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", [law, row.kind, row.path, row.key, JSON.stringify(row.data)]);
      else await c.query("DELETE FROM law_projection WHERE law_sha = $1", [law]);
    });
    const run = clear(WIN, { worldRepo });
    assert.equal(run.code, 0, run.out);
    return { out: run.out, receipt: (await read("SELECT receipts FROM windows WHERE id = $1", [WIN]))[0].receipts.not_checked };
  };
  const field = (...outs) => {
    const r = spawnSync("bash", ["-c", '. "$0"; w2_not_checked_field "$@"', join(ROOT, "deploy", "world2-lib.sh"), ...outs], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(`{${r.stdout.replace(/^,/, "")}}`);
  };

  const healthy = await window({ worldRepo: WORLD, lawPen: true });
  assert.equal(healthy.receipt, undefined, "the control: every check read and judged, so the receipt carries no account");
  assert.match(healthy.out, new RegExp(`law ${law.slice(0, 12)} (carries|does NOT carry) ruling B`), "ruling B read (true or false, both read)");
  const foldOnly = await window({ worldRepo: WORLD, lawPen: false });
  assert.equal(foldOnly.receipt.marks, 0, "the fold counts no mark of its own");
  assert.match(foldOnly.receipt.fold.unread, /could not be folded before its seal/);
  assert.equal(foldOnly.receipt.ruling_b, undefined, "ruling B was read here");
  const blind = await window({ worldRepo: tip, lawPen: true });
  assert.equal(blind.receipt.ruling_b, "unread");
  assert.ok(blind.receipt.fold, "the fold unread too");
  assert.equal(blind.receipt.marks, 0, "and, with no candidate or parcel claim here, no mark counted: the zero that must not read clean");

  assert.deepEqual(field(healthy.out), { not_checked: 0 }, "every check read: a known zero");
  assert.deepEqual(field(healthy.out, healthy.out), { not_checked: 0 });
  for (const [what, outs] of [["an unread fold alone", [foldOnly.out]], ["an unread fold, then a healthy window", [foldOnly.out, healthy.out]],
    ["a healthy window, then an unread fold", [healthy.out, foldOnly.out]], ["no not-checked line", ["CLEARED window 1"]], ["a healthy window, then no line", [healthy.out, "CLEARED window 2"]]]) {
    const f = field(...outs);
    assert.equal(f.not_checked, undefined, `${what}: never a count that reads as complete`);
    assert.ok(f.not_checked_unknown, `${what}: says it is not known complete`);
  }
  const all = field(blind.out, healthy.out);
  assert.equal(all.not_checked, undefined);
  assert.equal(all.not_checked_at_least ?? 0, blind.receipt.marks, "the marks it did count are kept, as at least that many");
  assert.match(all.not_checked_unknown, /fold|ruling B/);
});
