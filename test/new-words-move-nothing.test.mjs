// new-words-move-nothing.test.mjs — POS-1798: a change of words alone changes the words, and nothing else moves.
// suite-file-timeout: 400000
//
// LAW (Darko, 2026-12-23, `POS-1798/keep-what-is-left-out`): when a maker changes a mark and leaves out its kind, place, size or outline,
// "keep all four, and go on asking for the words every time". POS-1322: the kept fields come from the maker's own newest waiting version,
// else the published one. A place it kept is a copy, and says which act gave it: "a later change that sent a place wins over an earlier
// set-down; one that didn't send a place says nothing about it" (Wright, 2026-12-27). So a set-down stands whenever the words came.
//
// THE WALK. After it is published, a thing's place can be written by six hands: its maker's change waiting for the settlement, its maker's
// private draft, somebody taking it, somebody else setting it down, its maker setting it down, and a settlement that carries it along
// inside something its household moved. Every one of those, and every ordered pair of them, is a history here, with and without a
// settlement between, and with one after the pair wherever something outlives it (a draft, or a set-down a settlement has printed over).
// The maker's own set-down is walked alone and not in the pairs: nothing asks who set a thing down, so there it is the other's again.
// Each hand writes its own place, and each of the maker's versions its own size and outline too, so a value kept from the wrong one is a
// number no other history has. The hold record is read just before every settlement, so an answer remembered across one shows.
//
// Not here, because the town refuses it: a mark whose own change is waiting is not carried, and the whole move around it is refused
// (world2/tools/carry.mjs § WHO RIDES, POS-441).
//
// TWO COPIES OF EACH HISTORY. One is given new words through the real leave door (world.mjs § leaveMarkViaOffice), sending its slug and
// body and nothing more. The other is left alone. Both are settled by the real clearing (world2/tools/clearing-job.mjs) over one real
// store. Then: the words changed; what stands is what the history says; and place, size, outline and holder are the untouched copy's.
// A maker's private draft of a published thing keeps its own place, whoever has set the thing down since (Rivet, 2026-12-27). It is not in the untouched copy's settlement at
// all, so there the draft is read, and the standing mark must be the untouched copy's, words included.
//
// Every thing has a parcel of its maker's to itself, so a change there goes forward with no stamp; a private draft stands on the commons.
// The earlier steps are rows, written as the pen writes them; the door's own runs of them are the tests after the walk.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/new-words-move-nothing.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { markRecord } from "../src/mark-record.mjs";
import { ringMovedTo } from "../src/ring-box.mjs";
import { MEDIA_BASE, useMediaLedger } from "../src/media.mjs";
import { holdMedia } from "./helpers/media-ledger.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const WORLD = worldClone();
const store = await startStore({ db: "new_words_move_nothing" });
const skip = store.skip ?? ((!WORLD && NO_WORLD) || false);
const WIN = 300;
const KEY = { household: "ash", handles: new Set(["ash"]) };

// ── the histories ────────────────────────────────────────────────────────────
const [WAITING, DRAFT, HELD, OTHER, MAKER, CARRIED] = ["waiting", "private draft", "held", "set down by another", "set down by the maker", "carried along"];
const HANDS = [WAITING, DRAFT, HELD, OTHER, MAKER, CARRIED];
const HISTORIES = [[], ...HANDS.flatMap((a) => [false, true].map((settled) => [{ hand: a, settled }])),
  ...HANDS.flatMap((a) => HANDS.flatMap((b) => [[false, false], [true, false], [false, true], [true, true]].map(([x, y]) => [{ hand: a, settled: x }, { hand: b, settled: y }])))]
  // only a settlement carries; it carries nothing with its own change waiting; and a pair settled at its end is here when something outlives that
  .filter((h) => h.every(({ hand, settled }) => settled || hand !== CARRIED))
  .filter(([a, b]) => !(b?.hand === CARRIED && a.hand === WAITING && !a.settled))
  .filter(([a, b]) => !b?.settled || (b.hand === CARRIED ? true : !a.settled && (a.hand === DRAFT || b.hand === DRAFT || (a.hand === OTHER && b.hand === WAITING))))
  .filter((h) => h.length < 2 || h.every(({ hand }) => hand !== MAKER));
const nameOf = (h) => (h.length ? h.map((s) => `${s.hand}${s.settled ? ", settled" : ""}`).join(" → ") : "published");

// every copy's own ground: `n` the copy, `j` the step
const homeOf = (n) => ({ x: 1000 + (n % 14) * 100, y: 1000 + Math.floor(n / 14) * 100 });
const tri = (at, { w, h }) => [[at.x - w / 2, at.y - h / 2], [at.x + w / 2, at.y - h / 2], [at.x + w / 2, at.y + h / 2]];
const COMMONS = -3000; // a draft's place, off everybody's ground
const placeFor = (n, j, hand) => (hand === DRAFT ? { x: homeOf(n).x + j * 6, y: homeOf(n).y + COMMONS } : { x: homeOf(n).x - 3 + j * 6, y: homeOf(n).y - 8 + (HANDS.indexOf(hand) + 1) * 3 });
const sizeFor = (j) => (j === 0 ? { w: 3, h: 2 } : { w: 2, h: 3.5 });
const RIDE = { x: 1.5, y: 1 }; // how far the crate goes, with the thing in it
const BASE = (n) => { const { x, y } = homeOf(n), at = { x: x - 8, y: y - 9 }, extent = { w: 1, h: 1 }; return { at, extent, points: tri(at, extent), holder: null }; };

/**
 * What the history says stands before the new words. `row` is what a settlement last wrote; `mine` the maker's own newest version not yet
 * settled, and `behind` a waiting change it stands in front of; `down` a set-down no settlement has printed; `over` one that came after
 * `mine`. Each hand writes only what is its own to write. `fixed` is a set-down a settlement has printed and its maker has not changed since:
 * every later settlement prints it there again, until something gives the thing a place by a later act. A carry does (POS-1929, Alance
 * 2026-12-30: "what somebody carried stays where they carried it"; a set-down prints only if nothing has moved the thing since, judged by
 * which act came last): the crate's move is filed after the printed set-down, so the thing stays where the crate took it (clearing-job.mjs
 * § 6.1, `_place_from`). A set-down still waiting (`down`) is not overruled: the crate was laid around the place the row still shows, which
 * the thing had already left, so it never held it, and the set-down prints (hold-through.mjs § setDownsWaiting).
 */
function standsAfter(h, n) {
  let row = BASE(n), mine = null, behind = null, down = null, over = null, holder = null, placed = true, fixed = false;
  h.forEach(({ hand, settled }, j) => {
    const at = placeFor(n, j, hand);
    if (hand === WAITING) { mine = { at, extent: sizeFor(j), points: tri(at, sizeFor(j)), draft: false }; behind = down = over = null; }
    else if (hand === DRAFT) { behind = mine && !mine.draft ? mine : behind; mine = { at, extent: sizeFor(j), points: tri(at, sizeFor(j)), draft: true }; over = null; }
    else if (hand === HELD) { holder = "birch"; down = over = null; }
    else if (hand === CARRIED) { if (placed) { const to = { x: row.at.x + RIDE.x, y: row.at.y + RIDE.y }; row = { ...row, at: to, points: row.points && ringMovedTo(row.points, to) }; fixed = false; } }
    else { holder = null; down = over = at; }
    if (!settled) return;
    const waits = mine && !mine.draft ? mine : behind;
    if (waits) { row = { at: waits.at, extent: waits.extent, points: waits.points }; fixed = false; }
    if (down) fixed = true;
    if (down) row = { ...row, at: down, points: row.points && ringMovedTo(row.points, down) }; // the outline goes with it
    if (mine && !mine.draft) { mine = null; over = null; }
    behind = down = null; placed = holder == null;
  });
  const own = mine ?? row, at = holder || mine?.draft ? own.at : (mine ? over : down) ?? own.at;
  return { at, extent: own.extent, points: at === own.at ? own.points : own.points && ringMovedTo(own.points, at), holder, draft: mine?.draft === true };
}

// ── the bench ────────────────────────────────────────────────────────────────
let ownerClient = null; // one connection for the whole walk
const owner = async (fn) => fn(ownerClient ??= await store.connect("world2_owner"));
const box = (at, e) => `((${at.x - e.w / 2},${at.y - e.h / 2}),(${at.x + e.w / 2},${at.y + e.h / 2}))`;
// for the tests after the walk: a thing unless it says otherwise, and standing unless it is new
const EXTRA = [["a settlement"], ["a set-down"], ["a draft"], ["a minute"], ["the gap"], ["a running settlement"], ["a move"], ["a classless piece", "sited"], ["a note", "note"], ["a table", "sited"], ["a table left alone", "sited"],
  ...["words first", "refile first", "a move since"].flatMap((w) => [[`${w}, waiting`, "thing", true], [`${w}, private`, "thing", true]]), ["an adoption"], ["a withdrawal", "thing", true], ["a stake", "thing", true],
  ["a picture"], ["a property", "lamp"]]
  .map(([why, kind = "thing", fresh = false], k) => ({ why, kind, fresh, n: HISTORIES.length * 2 + k, slug: `extra-${k}` }));
/** A mark of ash's, standing since the window before the first. */
async function stand(c, slug, kind, { at, extent, points }) {
  const id = randomUUID(), g = JSON.stringify({ at, extent, ...(points ? { points } : {}) }), d = JSON.stringify({ tier: "home", date: "2026-08-26" });
  await c.query(`INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
                 VALUES ($1, $2, $3, 'ash', 'hh:ash', 'locked', now(), 'as published', $4, $5::box, 0, $6, $7)`, [id, WIN - 1, kind, g, box(at, extent), d, slug]);
  await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
                 VALUES ($1, $2, $3, 'ash', 'hh:ash', 'as published', $4, $5::box, 'standing', $6, $7)`, [id, slug, kind, g, box(at, extent), WIN - 1, d]);
}
const things = HISTORIES.flatMap((h, i) => ["left alone", "new words"].map((arm, k) => ({ h, i, n: i * 2 + k, arm, slug: `thing-${i}-${k ? "w" : "c"}` })));
const SHA = "e".repeat(40), TOWN_SHA = "t".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property", key: `${klass}/${name}`, data: { class: klass, parent: null, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("thing", { extends: "sited" }), prop("thing", "makers", true, "constitution"),
  cls("note", { extends: "sited" }), prop("note", "makers", true, "constitution"),
  cls("lamp", { extends: "sited" }), prop("lamp", "makers", true, "constitution"), prop("lamp", "colour", "white", "home")];
const FLAGS = { WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_CANDLE: "1", W2_PEN: "hold,mark", W2_GUARDS: "1" };
const saved = Object.fromEntries([...Object.keys(FLAGS), "WORLD_CLONE", "WORLD2_PG_URL"].map((k) => [k, process.env[k]]));
let pool, leave, resetLaw, win = WIN;

if (!skip) {
  const repo = tempDir("new-words-"), put = (p, text) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); };
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((n) => n.endsWith(".mjs") && !n.endsWith(".test.mjs"))) copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", tier: "constitution", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
  const everything = [...things, ...EXTRA];
  const homes = everything.map(({ n }) => ({ id: `ash/home-${n}`, by: "ash", slug: `home-${n}`, kind: "parcel", tier: "home", at: homeOf(n), extent: { w: 25, h: 25 } }));
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  const standing = everything.filter((x) => !x.fresh);
  const canon = standing.map(({ slug, n, kind = "thing" }) => { const { holder: _h, ...g } = BASE(n); return { id: `ash/${slug}`, by: "ash", slug, kind, tier: "home", body: "as published", ...g }; });
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root, ...homes, ...canon] }));
  copyFileSync(join(WORLD, "WORLD", "skeleton.json"), join(repo, "WORLD", "skeleton.json"));
  put("WORLD/walk-ledger.md", "");
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  // The office keeps git's answers, but only where git has one: with no walk ledger, and a World that does not know the pins' commit, every
  // call through the door asks both again. So the ledger is there, empty, and the pins' commit is known by the clone's own objects, as a
  // root (its history is not needed: this World never came from it).
  const pins = join(process.env.WORLD_PINS_DIR || join(OFFICE, "src", "world-pins"), "PINS.json");
  writeFileSync(join(repo, ".git", "objects", "info", "alternates"), resolve(WORLD, execFileSync("git", ["-C", WORLD, "rev-parse", "--git-path", "objects"], { encoding: "utf8" }).trim()).replace(/\\/g, "/") + "\n");
  writeFileSync(join(repo, ".git", "shallow"), JSON.parse(readFileSync(pins, "utf8")).world_commit + "\n");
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
    for (const p of homes) await stand(c, p.id, "parcel", { at: p.at, extent: p.extent });
    for (const { slug, n, kind = "thing" } of standing) await stand(c, `ash/${slug}`, kind, BASE(n));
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
const declaration = (id, { body, at, extent, points }) => ({ slug: id.split("/")[1], by: "ash", kind: "thing", body, at, extent, points, date: new Date().toISOString() });
/** The maker's waiting change, filed as the pen files one: its act, then its claim in place of any the maker had waiting, a private draft put forward by it. */
const waiting = (id, said, kind = "thing") => owner(async (c) => {
  const d = { ...declaration(id, said), kind };
  const { rows: [act] } = await c.query("INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (clock_timestamp(), $1, 'ash', 'amend', $2, 'mark', $3) RETURNING id::text",
    [WIN + 0.1, id, JSON.stringify({ ...d, put_forward: true })]);
  await c.query("UPDATE claims SET status = 'retracted', decided_at = clock_timestamp() WHERE slug = $1 AND status = 'pending'", [id]);
  await c.query("DELETE FROM claims WHERE slug = $1 AND status = 'draft'", [id]);
  await file(c, id, said, "pending", { by: "ash", kind, date: d.date, _act_id: act.id });
});
/**
 * The maker's private draft, as the pen leaves one written again: no act, and the row keeps the moment it was first written
 * (world2-claims.mjs), which here is the day before anything else in the history. Its `date` is when it was last written. In front of a
 * change already waiting it is always the newer row: putting that one forward took any older draft with it.
 */
const draft = (id, said) => owner(async (c) => {
  const data = { by: "ash", kind: "thing", date: declaration(id, said).date };
  const { rowCount } = await c.query("UPDATE claims SET body = $2, geometry = $3, bbox = $4::box, data = $5 WHERE slug = $1 AND status = 'draft'", [id, said.body, geometry(id, said), box(said.at, said.extent), JSON.stringify(data)]);
  if (!rowCount) await file(c, id, said, "draft", data);
  await c.query("UPDATE claims SET submitted_at = now() - interval '1 day' WHERE slug = $1 AND status = 'draft' AND NOT EXISTS (SELECT 1 FROM claims w WHERE w.slug = $1 AND w.status = 'pending')", [id]);
});
const geometry = (id, { at, extent, points }) => JSON.stringify({ slug: id, at, extent, ...(points ? { points } : {}) });
const file = (c, id, said, status, data) => c.query(`INSERT INTO claims (window_id, class, claimant, household, status, submitted_at, body, geometry, bbox, stake, data, slug, supersedes)
                 SELECT (SELECT max(w.id) FROM windows w WHERE w.status = 'open'), $7, 'ash', 'hh:ash', $6, clock_timestamp(), $2, $3, $4::box, 0, $5, m.slug, m.id
                   FROM marks m WHERE m.slug = $1 AND m.status = 'standing'`, [id, said.body, geometry(id, said), box(said.at, said.extent), JSON.stringify(data), status, data.kind]);
/** A crate of the maker's around the thing where it stands, and the crate's move put forward: the settlement carries the thing along. */
const carry = async (slug, n, j = 0) => {
  const { rows: [m] } = await owner((c) => c.query("SELECT coalesce(geometry, data->'_placed')->'at' AS at FROM marks WHERE slug = $1 AND status = 'standing'", [`ash/${slug}`]));
  const id = `ash/crate-${n}-${randomUUID().slice(0, 4)}`, extent = { w: 5 + j, h: 5 + j }; // a second one goes around the first
  await owner((c) => stand(c, id, "sited", { at: m.at, extent }));
  await waiting(id, { body: "a crate, moved", at: { x: m.at.x + RIDE.x, y: m.at.y + RIDE.y }, extent }, "sited");
};
async function act({ slug, n, h }, j) {
  const { hand } = h[j], at = placeFor(n, j, hand);
  if (hand === CARRIED) return carry(slug, n, j);
  if (hand === WAITING || hand === DRAFT) return (hand === DRAFT ? draft : waiting)(`ash/${slug}`, { body: `${hand} ${j}`, at, extent: sizeFor(j), points: tri(at, sizeFor(j)) });
  if (hand === HELD) return hold(slug, "birch", "take");
  const who = hand === MAKER ? "ash" : "birch";
  await hold(slug, who, "take");
  await hold(slug, who, "drop", at);
}
/** The next settlement. The hold record is read just before it, as any look at the World reads it, and what that read keeps is kept. */
async function settle() {
  await (await import("../src/held-view.mjs")).heldView();
  settleNow();
}
function settleNow() {
  const r = spawnSync(process.execPath, [join(OFFICE, "world2", "tools", "clearing-job.mjs"), "--window", String(win++)], { cwd: OFFICE, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
}
const tidy = (points) => points?.map((p) => p.map((v) => +v.toFixed(6))) ?? null;
const shape = (g) => ({ at: g.at, extent: g.extent, points: tidy(g.points) });
/** What stands under a thing's name, and its maker's private draft of it if there is one. */
const seen = async (slug) => {
  const { rows: [r] } = await owner((c) => c.query("SELECT body, geometry, data FROM marks WHERE slug = $1 AND status = 'standing'", [`ash/${slug}`]));
  const { rows: [d] } = await owner((c) => c.query("SELECT body, geometry FROM claims WHERE slug = $1 AND status = 'draft'", [`ash/${slug}`]));
  return { row: { body: r.body, ...shape(r.geometry ?? r.data._placed), holder: r.data.held_by ?? null, placed: r.geometry != null }, draft: d ? { body: d.body, ...shape(d.geometry) } : null };
};

test("POS-1798 · NEW WORDS MOVE NOTHING: every hand that writes a thing's place, alone and in every ordered pair, across the settlements between and after", { skip }, async () => {
  const names = new Set(HISTORIES.map(nameOf));
  assert.equal(names.size, HISTORIES.length, "no history twice");
  assert.ok(names.has(MAKER) && names.has(`${MAKER}, settled`), "the maker's own set-down is walked");
  const paired = HANDS.filter((x) => x !== MAKER);
  for (const a of paired) for (const b of paired) assert.ok([...names].some((n) => n.startsWith(a) && n.includes("→") && n.replace(/, settled/g, "").endsWith(`→ ${b}`)), `${a} → ${b} is walked`);
  // three rounds, a settlement after the first two. A history settled at its end takes the second and says its new words straight after it,
  // before anybody's hands move again: whatever was remembered from before that settlement is still remembered then.
  const rounds = [[], [], []];
  for (const t of things) t.h.forEach(({ settled }, j) => rounds[!t.h.at(-1).settled ? (settled ? 0 : 2) : j === 0 && t.h.length === 2 && settled ? 0 : 1].push([t, j]));
  const said = new Map();
  for (const [n, round] of rounds.entries()) {
    round.sort((a, b) => a[1] - b[1]);
    for (const [t, j] of round) await act(t, j);
    if (n < 2) await settle();
    if (n > 0) for (const t of things.filter((x) => x.arm === "new words" && (x.h.at(-1)?.settled === true) === (n === 1))) {
      const out = await leave({ slug: t.slug, amend: true, body: `new words ${t.i}` });
      assert.equal(out.amended, true, `${nameOf(t.h)}: ${JSON.stringify(out).slice(0, 300)}`);
      said.set(t.i, out);
    }
  }
  await settle();

  const wrong = [], fromHome = (r, n) => r && ({ ...r, at: { x: r.at.x - homeOf(n).x, y: r.at.y - homeOf(n).y }, points: tidy(r.points?.map(([x, y]) => [x - homeOf(n).x, y - homeOf(n).y])) }); // the two copies stand on two grounds
  for (const { h, i, n, slug } of things.filter((x) => x.arm === "new words")) {
    const words = await seen(slug), alone = await seen(slug.replace(/-w$/, "-c")), want = standsAfter(h, n), commons = want.at.y < 0;
    try {
      const mine = commons ? words.draft : words.row;
      assert.equal(mine?.body, `new words ${i}`, commons ? "the draft's words changed, and it is still a draft" : "the words changed");
      for (const k of ["at", "extent"]) assert.deepEqual(mine[k], want[k], `${k}: as its history says`);
      assert.deepEqual(mine.points, tidy(want.points), "points: the same outline, where it stands");
      assert.equal(words.row.holder, want.holder, "holder: as its history says");
      if (commons) assert.deepEqual(fromHome(words.row, n), fromHome(alone.row, n - 1), "and what stands is the untouched copy's, words included");
      else if (!want.draft) for (const k of ["at", "extent", "points", "holder", "placed"]) assert.deepEqual(fromHome(words.row, n)[k], fromHome(alone.row, n - 1)[k], `${k}: as the untouched copy settled`);
      assert.deepEqual(said.get(i).fields_dropped, [], "the answer names nothing dropped");
      assert.equal("fields_moved" in said.get(i), false, "nor moved");
    } catch (e) { wrong.push(`${nameOf(h)}: ${e.message.split("\n").slice(0, 12).join(" ")}`); }
  }
  assert.deepEqual(wrong, [], `${wrong.length} of ${HISTORIES.length} histories`);
});

// ── in the middle of a request ───────────────────────────────────────────────
//
// The door reads the mark, judges the change, and then writes. `during` runs at one moment of that, as somebody else's request: by default
// the last one before the write's transaction asks for the candle's lock, after everything the door judged and before anything is held.
const CANDLE = "world2:candle", THE_ACT = "INSERT INTO acts";
const THE_ORDER = "mark-claims:"; // the lock that puts one mark's claims in order: from here to the write, nothing else is written on it
async function whileWriting(request, during, before = CANDLE) {
  const { default: pg } = await import("pg"), query = pg.Client.prototype.query, elsewhere = AsyncLocalStorage.snapshot(), reading = new Set();
  let done = false;
  pg.Client.prototype.query = function (...a) {
    const text = typeof a[0] === "string" ? a[0] : a[0]?.text ?? "";
    if (text.startsWith("BEGIN")) reading[text.includes("READ ONLY") ? "add" : "delete"](this); // the write's own transaction, never a read's
    if (done || this === ownerClient || reading.has(this) || !`${text} ${Array.isArray(a[1]) ? a[1][0] : ""}`.includes(before)) return query.apply(this, a);
    done = true;
    return Promise.resolve(elsewhere(during)).then(() => query.apply(this, a));
  };
  try { return await request().catch((e) => e); }
  finally { pg.Client.prototype.query = query; assert.ok(done, "it ran inside the request"); }
}
const wordsWhile = (slug, during, before) => whileWriting(() => leave({ slug, amend: true, body: "new words" }), during, before);
const refusedAsChanged = async (out, slug) => {
  assert.equal(out.code, 409, JSON.stringify(out).slice(0, 300));
  assert.match(out.defect, /changed while your change was being judged/);
  assert.match(out.hint, /Nothing was changed.*You can send your change again/);
  const { rows } = await owner((c) => c.query("SELECT 1 FROM claims WHERE slug = $1 AND status IN ('draft', 'pending') AND body = 'new words'", [`ash/${slug}`]));
  assert.equal(rows.length, 0);
};
const extra = (why) => EXTRA.find((e) => e.why === why);
/** Sent again, the words land and nothing moves. */
const thenLands = async (slug, at) => {
  assert.deepEqual((await leave({ slug, amend: true, body: "new words" })).at, at);
  await settle();
  const { row } = await seen(slug);
  assert.deepEqual([row.body, row.at], ["new words", at]);
};

test("POS-1798 · A SETTLEMENT IN THE MIDDLE OF THE REQUEST that carries the mark along: refused, and never put back where it was", { skip }, async () => {
  const { slug, n } = extra("a settlement"), was = BASE(n).at, at = { x: was.x + RIDE.x, y: was.y + RIDE.y };
  await carry(slug, n);
  await refusedAsChanged(await wordsWhile(slug, settleNow), slug);
  assert.deepEqual((await seen(slug)).row.at, at, "control: that settlement carried it");
  await thenLands(slug, at);
});

/** The words are written and the set-down stands, whichever came first. */
const bothStand = async (out, slug, at) => {
  assert.equal(out.amended, true, JSON.stringify(out).slice(0, 300));
  await settle();
  const { row } = await seen(slug);
  assert.deepEqual([row.body, row.at, row.holder], ["new words", at, null], "the words changed, and it is where birch set it down");
};

test("POS-1798 · A SET-DOWN IN THE MIDDLE OF THE REQUEST stands, and the words are written", { skip }, async () => {
  const { slug, n } = extra("a set-down"), at = placeFor(n, 0, OTHER);
  await bothStand(await wordsWhile(slug, async () => { await hold(slug, "birch", "take"); await hold(slug, "birch", "drop", at); }), slug, at);
});

// The hold door's own write, as the town's server makes it: birch takes the thing, or lets go of it at `at`.
const birch = async (slug, at = { x: 0, y: 0 }, { arrived = null } = {}) => (await import("../src/world-hold.mjs")).declareHoldingFlipped({ db: null, thing: `ash/${slug}`, actor: "birch",
  key: { household: "birch", handles: new Set(["birch"]) }, deps: { witnessStamp: async () => { await arrived?.(); return { at: { dx: at.x, dy: at.y }, witnesses: [] }; } } });
const soon = (p, what, ms = 20_000) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what}: still waiting after ${ms} ms`)), ms); })]).finally(() => clearTimeout(t)); };
const beat = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Birch takes it and sets it down at `at`, given a second to land: a hold act that had to wait for the change's own write would never end here. */
const quickly = (slug, at) => Promise.race([birch(slug).then(() => birch(slug, at)), beat(1000)]);

test("POS-1798 · A SET-DOWN BETWEEN THE LAST READ AND THE WRITE stands, though the words are written after it", { skip }, async () => {
  const { slug, n } = extra("the gap"), at = placeFor(n, 0, OTHER);
  await bothStand(await soon(wordsWhile(slug, () => quickly(slug, at), THE_ACT), "the change"), slug, at);
});

test("POS-1798 · A PIECE THAT IS NOT A THING keeps its set-down too, before the words and in the gap: a classless piece, and a note", { skip }, async () => {
  for (const why of ["a classless piece", "a note"]) {
    const { slug, n } = extra(why), first = placeFor(n, 0, OTHER), then = placeFor(n, 1, OTHER);
    await birch(slug); await birch(slug, first);
    const out = await leave({ slug, amend: true, body: "words" });
    assert.deepEqual(out.at, first, `${why}: the answer says where it is`);
    await settle();
    assert.deepEqual([(await seen(slug)).row.body, (await seen(slug)).row.at], ["words", first], why);
    await bothStand(await wordsWhile(slug, () => quickly(slug, then), THE_ACT), slug, then);
  }
});

test("POS-1798 · THE LAMP ON THE TABLE: new words on a table somebody set down move the table no further, and nothing that stood on it", { skip }, async () => {
  const lamp = {};
  for (const why of ["a table", "a table left alone"]) {
    const { slug, n } = extra(why);
    await owner((c) => c.query("UPDATE marks SET geometry = $2, bbox = $3::box WHERE slug = $1", [`ash/${slug}`, JSON.stringify({ at: BASE(n).at, extent: { w: 6, h: 6 } }), box(BASE(n).at, { w: 6, h: 6 })]));
    lamp[why] = `lamp-${n}`;
    await owner((c) => stand(c, `ash/lamp-${n}`, "sited", { at: { x: BASE(n).at.x + 1, y: BASE(n).at.y + 1 }, extent: { w: 1, h: 1 } }));
    await birch(slug); await birch(slug, placeFor(n, 0, OTHER));
  }
  assert.equal((await leave({ slug: extra("a table").slug, amend: true, body: "new words" })).amended, true);
  await settle();
  for (const why of ["a table", "a table left alone"]) {
    const { slug, n } = extra(why);
    assert.deepEqual((await seen(slug)).row.at, placeFor(n, 0, OTHER), `${why}: where birch set it down`);
    assert.deepEqual((await seen(lamp[why])).row.at, { x: BASE(n).at.x + 1, y: BASE(n).at.y + 1 }, `${why}: the lamp stays`);
  }
});

test("POS-1798 · THE MAKER'S OWN MOVE, landing while new words are being written, is not undone: the words are refused, and sent again they land", { skip }, async () => {
  const { slug, n } = extra("a move"), at = placeFor(n, 0, WAITING);
  await refusedAsChanged(await wordsWhile(slug, () => leave({ slug, amend: true, body: "over here", at }), THE_ORDER), slug);
  await thenLands(slug, at);
  // the other way round: a change that sends its place is not refused for words that came first
  const to = placeFor(n, 1, WAITING);
  const moved = await whileWriting(() => leave({ slug, amend: true, body: "and here", at: to }), () => leave({ slug, amend: true, body: "words" }), THE_ORDER);
  assert.equal(moved.amended, true, JSON.stringify(moved).slice(0, 300));
  assert.deepEqual(moved.at, to);
});

// POS-1931: the place is not the only thing new words keep. A picture or a property the maker changes in another request while the words
// are being written is kept too: the door reads the whole mark again inside its write (world.mjs § stillAsRead), and refuses the words when
// anything they would keep has changed. Removing that refusal (`if (!same) refuse(carry.MOVED_ON)`) turns the first half of each red.
const PICTURE = (n) => `${MEDIA_BASE}/media/ash/${String(n).repeat(64)}.png`;
/** The maker's change waiting for the settlement, as the pen filed it: its words and what it carries. */
const waitingNow = async (slug) => {
  const { rows } = await owner((c) => c.query("SELECT body, data FROM claims WHERE slug = $1 AND status = 'pending'", [`ash/${slug}`]));
  assert.equal(rows.length, 1, `one change of ${slug} waits`);
  return rows[0];
};
const standsNow = async (slug) => (await owner((c) => c.query("SELECT body, data FROM marks WHERE slug = $1 AND status = 'standing'", [`ash/${slug}`]))).rows[0];
for (const [what, why, change, field, again] of [
  ["A PICTURE", "a picture", (v) => ({ image: PICTURE(v) }), "image", (v) => PICTURE(v)],
  ["A PROPERTY", "a property", (v) => ({ properties: { colour: ["red", "green"][v - 1] } }), "colour", (v) => ["red", "green"][v - 1]],
]) test(`POS-1931 · ${what}, changed while new words are being written, is not written back: the words are refused, and sent again both stand`, { skip }, async () => {
  const { slug } = extra(why);
  const ledger = holdMedia(PICTURE(1), PICTURE(2));
  try {
    let landed = null;
    await refusedAsChanged(await wordsWhile(slug, async () => { landed = await leave({ slug, amend: true, body: `with ${why}`, ...change(1) }); }, THE_ORDER), slug);
    assert.equal(landed?.amended, true, `control: ${why} landed in the middle of the words: ${JSON.stringify(landed).slice(0, 300)}`);
    const kept = await waitingNow(slug);
    assert.deepEqual([kept.body, kept.data[field]], [`with ${why}`, again(1)], `${why} stands as its own change sent it`);
    // sent again, the words land and keep it
    const words = await leave({ slug, amend: true, body: "new words" });
    assert.equal(words.amended, true, JSON.stringify(words).slice(0, 300));
    const both = await waitingNow(slug);
    assert.deepEqual([both.body, both.data[field]], ["new words", again(1)], "the words, and what the other change wrote");
    await settle();
    const row = await standsNow(slug);
    assert.deepEqual([row.body, row.data[field]], ["new words", again(1)], "and the settlement prints both");
    // the other way round: a change that sends its own words is not refused for words that landed first, and what it sends is written
    const other = await whileWriting(() => leave({ slug, amend: true, body: `and another ${field}`, ...change(2) }), () => leave({ slug, amend: true, body: "words" }), THE_ORDER);
    assert.equal(other.amended, true, JSON.stringify(other).slice(0, 300));
    const last = await waitingNow(slug);
    assert.deepEqual([last.body, last.data[field]], [`and another ${field}`, again(2)]);
  } finally { ledger.close(); useMediaLedger(null); }
});

test("POS-1941 · A HOUSE THAT ADOPTS A PIECE somebody has just set down leaves it where it was set down", { skip }, async () => {
  const { slug, n } = extra("an adoption"), at = placeFor(n, 0, OTHER);
  const { CEREMONY_ADOPT_SQL } = await import("../src/solo-adoption.mjs");
  const { rows: [m] } = await owner((c) => c.query("UPDATE marks SET household = 'solo:ash', data = data || '{\"_act_id\": \"900\"}' WHERE slug = $1 RETURNING id::text", [`ash/${slug}`]));
  await birch(slug); await birch(slug, at);
  const { rows } = await pool.query(CEREMONY_ADOPT_SQL, ["ash", "hh:ash", "{}", "the house ash adopts 1 mark", [m.id]]);
  assert.equal(rows.length, 1, "control: adopted, by an act later than the set-down");
  await settle();
  const { rows: [after] } = await owner((c) => c.query("SELECT household, geometry->'at' AS at, data->'_place_from' AS given FROM marks WHERE slug = $1 AND status = 'standing'", [`ash/${slug}`]));
  assert.deepEqual([after.household, after.at, after.given], ["hh:ash", at, { act: "900" }]);
});

// ── a piece not yet published, set down by its own house ─────────────────────
//
// No settlement has a row of it to print, so the hold door moves the claim itself with a second write (world-hold.mjs § refileSetDownClaim),
// which copies the maker's words. That write and the maker's own can meet either way round.
const LEFT = { waiting: (n) => placeFor(n, 0, WAITING), private: (n) => placeFor(n, 0, DRAFT) };
/** Ash's new piece, picked up and set down again by ash's own house at `at`: answers the hold door's second write, not yet made. */
async function setDownNew(why, state) {
  const { slug, n } = extra(`${why}, ${state}`), at = { x: LEFT[state](n).x + 2, y: LEFT[state](n).y + 1 }, extent = { w: 2, h: 1 };
  const left = await leave({ slug, kind: "thing", body: "first words", at: LEFT[state](n), extent, points: tri(LEFT[state](n), extent), ...(state === "waiting" ? { stamps: 0 } : {}) });
  assert.equal(left.put_forward, state === "waiting", "control: put forward, or private");
  const { declareHoldingFlipped, refileSetDownClaim } = await import("../src/world-hold.mjs");
  const act = (p) => declareHoldingFlipped({ db: null, thing: `ash/${slug}`, actor: "ash", key: KEY, deps: { witnessStamp: async () => ({ at: { dx: p.x, dy: p.y }, witnesses: [] }) } });
  await act(at);
  const down = await act(at);
  assert.equal(down.did, "drop");
  return { slug, n, at, refile: () => refileSetDownClaim({ thing: `ash/${slug}`, stood: at, key: KEY, actor: "ash", actId: down.seq, writtenAt: down.at }) };
}
const live = async (slug) => (await owner((c) => c.query("SELECT body, status, geometry FROM claims WHERE slug = $1 AND status IN ('draft', 'pending')", [`ash/${slug}`]))).rows.map((r) => [r.body, r.status, r.geometry.at]);
const STATUS = { waiting: "pending", private: "draft" };

test("POS-1798 · A NEW PIECE SET DOWN, and new words written while the set-down moves its claim: it moves with the new words, never the old", { skip }, async () => {
  for (const state of ["waiting", "private"]) {
    const { slug, at, refile } = await setDownNew("words first", state);
    const out = await whileWriting(refile, () => leave({ slug, amend: true, body: "new words" }), THE_ORDER);
    assert.equal(out.filed, true, `${state}: ${JSON.stringify(out)}`);
    assert.equal("stale" in out, false, "the retry is the office's own business");
    assert.deepEqual(await live(slug), [["new words", STATUS[state], at]], state);
  }
});

test("POS-1798 · A NEW PIECE SET DOWN while new words are being written: the words are refused, and sent again they keep the set-down", { skip }, async () => {
  for (const state of ["waiting", "private"]) {
    const { slug, at, refile } = await setDownNew("refile first", state);
    let refiled = null;
    await refusedAsChanged(await wordsWhile(slug, async () => { refiled = await refile(); }, THE_ORDER), slug);
    assert.equal(refiled.filed, true, `${state}: ${JSON.stringify(refiled)}`);
    assert.deepEqual((await leave({ slug, amend: true, body: "new words" })).at, at);
    assert.deepEqual(await live(slug), [["new words", STATUS[state], at]], state);
  }
});

test("POS-1798 · A WITHDRAWAL AND A STAKE wait for words being written on the same piece, so neither is written over", { skip }, async () => {
  const later = (act) => { let landed = null; return { during: () => { landed = act(); return Promise.race([landed, beat(1000)]); }, landed: () => soon(landed, "the other act") }; };
  {
    const { slug, n } = extra("a withdrawal");
    await leave({ slug, kind: "thing", body: "first words", at: LEFT.waiting(n), extent: { w: 2, h: 1 }, stamps: 0 });
    const { journalWithdraw } = await import("../src/world.mjs"); // the withdraw door's own write; the door before it reads the stamp ledger
    const gone = later(() => journalWithdraw({ by: "ash", slug, household: "ash" }));
    assert.equal((await wordsWhile(slug, gone.during, THE_ACT)).amended, true);
    assert.equal((await gone.landed()).error, undefined);
    assert.deepEqual(await live(slug), [], "withdrawn is withdrawn");
  }
  {
    const { slug, n } = extra("a stake");
    await leave({ slug, kind: "thing", body: "first words", at: LEFT.private(n), extent: { w: 2, h: 1 } });
    const { promoteDraftOnStake } = await import("../src/world2-claims.mjs");
    const staked = later(() => promoteDraftOnStake({ actor: "ash", householdName: "ash", key: KEY, slug: `ash/${slug}`, stamps: 1 }));
    assert.equal((await wordsWhile(slug, staked.during, "UPDATE claims SET status = $12")).amended, true);
    assert.equal((await staked.landed()).promoted, true);
    assert.deepEqual(await live(slug), [["new words", "pending", LEFT.private(n)]], "the stake puts the new words forward");
  }
});

test("POS-1798 · A NEW PIECE THE MAKER MOVES after setting it down, before the set-down has moved its claim, stays where the maker put it", { skip }, async () => {
  const { setDownNote } = await import("../src/world-hold.mjs");
  for (const state of ["waiting", "private"]) {
    const { slug, n, refile } = await setDownNew("a move since", state), to = { x: LEFT[state](n).x - 3, y: LEFT[state](n).y };
    await leave({ slug, amend: true, body: "over here", at: to });
    await leave({ slug, amend: true, body: "new words" }); // which gave no place, and does not make the move look older or newer
    const out = await refile();
    assert.deepEqual([out.filed, out.moved_since], [false, true], state);
    assert.match(setDownNote({ claim: out }), /You have put it somewhere else since/);
    assert.deepEqual(await live(slug), [["new words", STATUS[state], to]], state);
  }
  await settle();
  const { slug, n } = extra("a move since, waiting");
  assert.deepEqual((await seen(slug)).row.at, { x: LEFT.waiting(n).x - 3, y: LEFT.waiting(n).y }, "and it publishes there");
});

test("POS-1798 · NEW WORDS WAITING FOR A SETTLEMENT TO FINISH hold nobody's hands up", { skip }, async () => {
  const { slug } = extra("a running settlement"), { CLEARING_TAKES_THE_CANDLE } = await import("../world2/tools/candle-lock.mjs");
  await owner(async (c) => { await c.query("BEGIN"); await c.query(CLEARING_TAKES_THE_CANDLE); });
  let words, landed = false;
  try {
    words = leave({ slug, amend: true, body: "new words" }).catch((e) => e).finally(() => { landed = true; });
    for (let i = 0; i < 400 && !(await owner((c) => c.query("SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted"))).rows.length; i += 1) await beat(25);
    assert.equal((await soon(birch(slug), "the take, while the settlement runs", 5000)).did, "take");
    assert.equal(landed, false, "control: the words were waiting all the while");
  } finally { await owner((c) => c.query("COMMIT")); }
  const out = await soon(words, "the change");
  assert.ok(out.amended === true || out.code === 409, JSON.stringify(out).slice(0, 300));
});

// ── the same hands, through their own door ───────────────────────────────────

test("POS-1798 · A PRIVATE DRAFT THE MAKER MOVED AGAIN after somebody set the thing down stays where the maker last put it", { skip }, async () => {
  const { slug, n } = extra("a draft"), first = placeFor(n, 0, DRAFT), then = placeFor(n, 1, DRAFT);
  assert.equal((await leave({ slug, amend: true, body: "to the plaza", at: first })).put_forward, false, "a draft: the commons, with no stamp");
  await hold(slug, "birch", "take"); await hold(slug, "birch", "drop", placeFor(n, 0, OTHER));
  await leave({ slug, amend: true, body: "nearer the well", at: then });
  const out = await leave({ slug, amend: true, body: "new words" });
  assert.deepEqual([out.at, out.put_forward], [then, false]);
  assert.deepEqual([(await seen(slug)).draft.body, (await seen(slug)).draft.at], ["new words", then]);
});

test("POS-1798 · THE MINUTE AFTER A SETTLEMENT: a set-down the maker has since moved, and a settlement has settled, is not remembered", { skip }, async () => {
  const { slug, n } = extra("a minute"), at = placeFor(n, 1, WAITING);
  await hold(slug, "birch", "take"); await hold(slug, "birch", "drop", placeFor(n, 0, OTHER));
  assert.equal((await leave({ slug, amend: true, body: "here", at })).put_forward, true);
  await settle();
  assert.deepEqual((await seen(slug)).row.at, at, "control: the settlement printed the maker's place");
  await thenLands(slug, at);
});
