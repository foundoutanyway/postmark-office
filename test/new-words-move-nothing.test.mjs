// new-words-move-nothing.test.mjs — POS-1798: a change of words alone changes the words, and nothing else moves.
//
// LAW (Darko, 2026-12-23, `POS-1798/keep-what-is-left-out`): when a maker changes a mark and leaves out its kind, place, size or outline,
// "keep all four, and go on asking for the words every time". POS-1322: the kept fields come from the maker's own newest waiting version,
// else the published one.
//
// THE WALK. A thing's place can be written by four hands: published, then the maker's own waiting change, somebody taking it, somebody
// else setting it down, or the maker setting it down. Every one of those, settled or still waiting, and every ordered pair of them, with
// and without a settlement between, is a history here. (A pair settled at its end is one settled row again, which the single ones cover.)
// Each hand writes its own place, and each waiting change its own size and outline too, so a value kept
// from the wrong one is a number no other history has.
//
// TWO COPIES OF EACH HISTORY. One is given new words through the real leave door (world.mjs § leaveMarkViaOffice), sending its slug and
// body and nothing more. The other is left alone. Both are settled by the real clearing (world2/tools/clearing-job.mjs) over one real
// store. Then: the words changed; place, size, holder are the untouched copy's; and all of it, the outline too, is what the history says.
// The outline is not compared between the copies: a settlement that prints a set-down drops it (hold-through.mjs), which is older than
// this change, and new words sent before that settlement keep it.
//
// Every thing has a parcel of its maker's to itself, so a change goes forward with no stamp, and no thing is carried inside another's move.
//
// FLIPS: size taken from the published row after a set-down → the waiting-then-set-down histories red; the held thing's from the
// published row → the waiting-then-held ones; the place from the maker's older version → every set-down one.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/new-words-move-nothing.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";
import { ringMovedTo } from "../src/ring-box.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const WORLD = worldClone();
const store = await startStore({ db: "new_words_move_nothing" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const WIN = 300;
const KEY = { household: "ash", handles: new Set(["ash"]) };

// ── the histories ────────────────────────────────────────────────────────────
const HANDS = ["waiting", "held", "set down by another", "set down by the maker"];
const steps = [];
for (const settled of [false, true]) for (const a of HANDS) steps.push([{ hand: a, settled }], ...HANDS.map((b) => [{ hand: a, settled }, { hand: b, settled: false }]));
const HISTORIES = [[], ...steps];
const nameOf = (h) => (h.length ? h.map((s) => `${s.hand}${s.settled ? ", settled" : ""}`).join(" → ") : "published");

// every copy's own ground: `n` the copy, `j` the step
const homeOf = (n) => ({ x: 1000 + (n % 12) * 100, y: 1000 + Math.floor(n / 12) * 100 });
const tri = (at, { w, h }) => [[at.x - w / 2, at.y - h / 2], [at.x + w / 2, at.y - h / 2], [at.x + w / 2, at.y + h / 2]];
const placeFor = (n, j, hand) => ({ x: homeOf(n).x - 3 + j * 6, y: homeOf(n).y - 8 + (HANDS.indexOf(hand) + 1) * 4 });
const sizeFor = (j) => (j === 0 ? { w: 3, h: 2 } : { w: 2, h: 3.5 });
const BASE = (n) => { const { x, y } = homeOf(n), at = { x: x - 8, y: y - 9 }, extent = { w: 1, h: 1 }; return { at, extent, points: tri(at, extent), holder: null }; };

/**
 * What the history says stands before the new words: each hand writes only what is its own to write. `s` is what the maker or a settlement
 * last wrote, `down` a set-down no settlement has printed yet: taken again before one does, it leaves no place behind.
 */
function standsAfter(h, n) {
  let s = BASE(n), down = null;
  h.forEach(({ hand, settled }, j) => {
    if (hand === "waiting") { const at = placeFor(n, j, hand), extent = sizeFor(j); s = { ...s, at, extent, points: tri(at, extent) }; down = null; }
    else if (hand === "held") { s = { ...s, holder: "birch" }; down = null; }
    else { s = { ...s, holder: null }; down = placeFor(n, j, hand); }
    if (settled && down) { s = { ...s, at: down, points: null }; down = null; } // a settlement that prints a set-down prints no outline
  });
  return down ? { ...s, at: down, points: s.points && ringMovedTo(s.points, down) } : s;
}

// ── the bench ────────────────────────────────────────────────────────────────
let ownerClient = null; // one connection for the whole walk
const owner = async (fn) => fn(ownerClient ??= await store.connect("world2_owner"));
const box = (at, e) => `((${at.x - e.w / 2},${at.y - e.h / 2}),(${at.x + e.w / 2},${at.y + e.h / 2}))`;
const things = HISTORIES.flatMap((h, i) => ["left alone", "new words"].map((arm, k) => ({ h, i, n: i * 2 + k, arm, slug: `thing-${i}-${k ? "w" : "c"}` })));
const SHA = "e".repeat(40), TOWN_SHA = "t".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property", key: `${klass}/${name}`, data: { class: klass, parent: null, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("thing", { extends: "sited" }), prop("thing", "makers", true, "constitution")];
const FLAGS = { WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_CANDLE: "1", W2_PEN: "hold,mark", W2_GUARDS: "1" };
const saved = Object.fromEntries([...Object.keys(FLAGS), "WORLD_CLONE", "WORLD2_PG_URL"].map((k) => [k, process.env[k]]));
let pool, leave, resetLaw;

if (!skip) {
  const repo = tempDir("new-words-"), put = (p, text) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); };
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((n) => n.endsWith(".mjs") && !n.endsWith(".test.mjs"))) copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", tier: "constitution", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  const homes = things.map(({ n }) => ({ id: `ash/home-${n}`, by: "ash", slug: `home-${n}`, kind: "parcel", tier: "home", at: homeOf(n), extent: { w: 25, h: 25 } }));
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  const canon = things.map(({ slug, n }) => { const { holder: _h, ...g } = BASE(n); return { id: `ash/${slug}`, by: "ash", slug, kind: "thing", tier: "home", body: "as published", ...g }; });
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, ...homes, ...canon] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-C", repo, "add", "-A", "WORLD", "tools"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "synthetic canon"]);

  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  Object.assign(process.env, FLAGS, { WORLD_CLONE: repo, WORLD2_PG_URL: store.url("office_api") });
  (await import("../src/world2-pen.mjs")).__setPoolForTest(pool);
  const snap = await import("../src/law-snapshot.mjs");
  resetLaw = snap.resetLawSnapshot;
  await snap.reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === snap.LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  leave = (payload) => leaveMarkViaOffice(repo, payload, KEY);

  await owner(async (c) => {
    await c.query(`INSERT INTO windows (id, opens_at, closes_at, status, cleared_at, receipts)
                   SELECT v.* FROM (SELECT date_trunc('hour', now()) AS h) t, LATERAL (VALUES ($1::int, h - interval '12 hours', h, 'closed', h, '{"hold_through": 100}'::jsonb),
                          ($2::int, h, h + interval '12 hours', 'open', NULL, NULL)) v(id, o, cl, s, cd, r)`, [WIN - 1, WIN]);
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", ["l".repeat(40), TOWN_SHA]);
    await c.query("INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ('ash', 0, 'Ash', ARRAY['ash'], '2026-08-01', 'ash'), ('birch', 1, 'Birch', ARRAY['birch'], '2026-08-01', 'birch')");
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('ash', 'ash', 301, '2026-08-01'), ('birch', 'birch', 302, '2026-08-01')");
    const stand = async (slug, kind, { at, extent, points }) => {
      const id = randomUUID(), g = JSON.stringify({ at, extent, ...(points ? { points } : {}) }), d = JSON.stringify({ tier: "home", date: "2026-08-26" });
      await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
                     VALUES ($1, $2, $3, 'ash', 'hh:ash', 'locked', now(), 'as published', $4, $5::box, 0, $6, $7)`, [id, WIN - 1, kind, g, box(at, extent), d, slug]);
      await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
                     VALUES ($1, $2, $3, 'ash', 'hh:ash', 'as published', $4, $5::box, 'standing', $6, $7)`, [id, slug, kind, g, box(at, extent), WIN - 1, d]);
    };
    for (const p of homes) await stand(p.id, "parcel", { at: p.at, extent: p.extent });
    for (const { slug, n } of things) await stand(`ash/${slug}`, "thing", BASE(n));
    await c.query("SELECT setval(pg_get_serial_sequence('acts', 'id'), 1000)");
  });
}
after(async () => {
  for (const [k, v] of Object.entries(saved)) if (v == null) delete process.env[k]; else process.env[k] = v;
  resetLaw?.();
  if (!skip) (await import("../src/world2-pen.mjs")).__setPoolForTest(null);
  if (ownerClient) await ownerClient.end();
  if (pool) await pool.end();
  await store.stop();
});

/** One hold act, as the hold door writes it. */
const hold = (slug, actor, action, at = null) => owner((c) => c.query(
  "INSERT INTO acts (at, crossing, actor, action, object, at_dx, at_dy, class, payload) VALUES (clock_timestamp(), $1, $2, $3, $4, $5, $6, 'holding', $7)",
  [WIN + 0.1, actor, action, `ash/${slug}`, at?.x ?? null, at?.y ?? null, JSON.stringify({ thing: `ash/${slug}`, holder: action === "drop" ? null : actor, policy: action === "drop" ? "detach" : "cascade", made_by: "ash" })]));
/** The maker's waiting change, filed as the pen files one: its act, then its claim in place of any the maker had waiting. */
const waiting = (id, { body, at, extent, points }) => owner(async (c) => {
  const { rows: [act] } = await c.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (clock_timestamp(), $1, 'ash', 'amend', $2, 'mark', $3) RETURNING id::text",
    [WIN + 0.1, id, JSON.stringify({ slug: id.split("/")[1], by: "ash", kind: "thing", body, at, extent, points, put_forward: true })]);
  await c.query("UPDATE claims SET status = 'retracted', decided_at = clock_timestamp() WHERE slug = $1 AND status = 'pending'", [id]);
  await c.query(`INSERT INTO claims (window_id, class, claimant, household, status, submitted_at, body, geometry, bbox, stake, data, slug, supersedes)
                 SELECT (SELECT max(w.id) FROM windows w WHERE w.status = 'open'), 'thing', 'ash', 'hh:ash', 'pending', clock_timestamp(), $2, $3, $4::box, 0, $5, m.slug, m.id
                   FROM marks m WHERE m.slug = $1 AND m.status = 'standing'`,
    [id, body, JSON.stringify({ slug: id, at, extent, points }), box(at, extent), JSON.stringify({ by: "ash", kind: "thing", date: "2026-12-27", _act_id: act.id })]);
});
async function act({ slug, n, h }, j) {
  const { hand } = h[j], at = placeFor(n, j, hand);
  if (hand === "waiting") {
    const extent = sizeFor(j);
    return waiting(`ash/${slug}`, { body: `waiting ${j}`, at, extent, points: tri(at, extent) });
  }
  if (hand === "held") return hold(slug, "birch", "take");
  const who = hand === "set down by the maker" ? "ash" : "birch";
  await hold(slug, who, "take");
  await hold(slug, who, "drop", at);
}
function settle(win) {
  const r = spawnSync(process.execPath, [join(OFFICE, "world2", "tools", "clearing-job.mjs"), "--window", String(win)], { cwd: OFFICE, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
}

test("POS-1798 · NEW WORDS MOVE NOTHING: every hand that writes a thing's place, alone and in every ordered pair, settled between or not", { skip }, async () => {
  assert.equal(new Set(HISTORIES.map(nameOf)).size, 1 + 4 * 2 + 4 * 4 * 2, "the walk is whole: published, each hand settled or not, each ordered pair with a settlement between or not");
  let win = WIN;
  // the steps with a settlement after them, one settlement for everybody, then the rest
  const rounds = [[], []];
  for (const t of things) {
    t.h.forEach(({ settled }, j) => rounds[settled ? 0 : 1].push([t, j]));
  }
  for (const [n, round] of rounds.entries()) {
    round.sort((a, b) => a[1] - b[1]);
    for (const [t, j] of round) await act(t, j);
    if (n === 0) settle(win++);
  }
  const kept = new Map();
  for (const t of things.filter((x) => x.arm === "new words")) {
    const out = await leave({ slug: t.slug, amend: true, body: `new words ${t.i}` });
    assert.equal(out.amended, true, `${nameOf(t.h)}: ${JSON.stringify(out).slice(0, 300)}`);
    kept.set(t.i, out);
  }
  settle(win);

  const rows = new Map((await owner((c) => c.query("SELECT slug, body, geometry, data FROM marks WHERE status = 'standing' AND kind = 'thing'"))).rows.map((r) => [r.slug, r]));
  const read = (slug) => { const r = rows.get(`ash/${slug}`), g = r.geometry ?? r.data._placed; return { body: r.body, at: g.at, extent: g.extent, points: g.points ?? null, holder: r.data.held_by ?? null, placed: r.geometry != null }; };
  const wrong = [];
  const fromHome = (r, n) => ({ ...r, at: { x: r.at.x - homeOf(n).x, y: r.at.y - homeOf(n).y } }); // the two copies stand on two grounds
  for (const { h, i, n, slug } of things.filter((x) => x.arm === "new words")) {
    const words = read(slug), want = standsAfter(h, n), here = fromHome(words, n), alone = fromHome(read(slug.replace(/-w$/, "-c")), n - 1);
    try {
      assert.equal(words.body, `new words ${i}`, "the words changed");
      for (const k of ["at", "extent", "holder", "placed"]) assert.deepEqual(here[k], alone[k], `${k}: as the untouched copy settled`);
      for (const k of ["at", "extent", "holder"]) assert.deepEqual(words[k], want[k], `${k}: as its history says`);
      assert.deepEqual(words.points?.map((p) => p.map((v) => +v.toFixed(6))) ?? null, want.points?.map((p) => p.map((v) => +v.toFixed(6))) ?? null, "points: the same outline, where it stands");
      assert.deepEqual(kept.get(i).fields_dropped, [], "and the answer names nothing dropped");
      assert.equal("fields_moved" in kept.get(i), false, "nor moved");
    } catch (e) { wrong.push(`${nameOf(h)}: ${e.message.split("\n").slice(0, 12).join(" ")}`); }
  }
  assert.deepEqual(wrong, [], `${wrong.length} of ${HISTORIES.length} histories`);
});
