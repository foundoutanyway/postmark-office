// printed-unregistered-catch-up.test.mjs — A MARK A SETTLEMENT PRINTED WHILE IT COULDN'T READ THE WORLD'S RULES IS REGISTERED AT THE
// NEXT ONE THAT CAN (POS-2003).
// suite-file-timeout: 900000
// (one road of eight settlements, the real clearing, seal and printout over a full checkout of the World: about 8 minutes on a pool tree)
//
//   WHY: the independent review of Office #1743 (28 December 2026): "World rules unreadable at B: the mark comes back and prints, but never
//   enters the publication registry. It then stays even with no stamp. New claims already have this gap today, so it needs its own issue."
//   #1743 catches up the returning marks; this is every other mark. CHOSEN (Bevel, 30 December): catch up at the next settlement that can
//   read the pinned World rules; never stop the settlement.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/printed-unregistered-catch-up.test.mjs
//
// THE RIG is late-stamp-road.test.mjs's, with invented marks and houses: a signed stamp ledger in a scratch town (the town's own writers),
// the real `clearing-job.mjs --town-repo`, the real `settlement-seal.mjs` and the real printout into a full checkout of the pinned World. A
// morning's settlement is one whose World checkout doesn't hold the pinned law (a one-commit clone), as every morning's was (POS-1875):
// it reads no rule, registers nothing, and prints what it locked.
//
//   W0   the pinned World, sealed as last printed; sable's cup printed and registered before; sable's founding stone printed, never registered
//   K1   a morning: four new benches of sable's lock with a stamp each, and print, unregistered; so do sable's hand-off of the founding
//        stone to rei (only `owned_by` moves) and the town's bollard
//   K2   a morning again: the stamp behind the loose bench has come out; unread, it is kept, as ever
//   K3   readable: the kept bench is registered (at K3, at the end of the order, named with the window that printed it), its file untouched;
//        the loose one, with nothing behind it, is taken by the commons rule; the one its owner withdrew is gone by that door; a new
//        bench beside them is admitted as any is; the cup is unchanged; the stone and the bollard stay unregistered
//        (between K2's printout and K3, the World's keeper takes the gone bench's file off main: it is not caught up, and stays off main)
//   K4   nothing is caught up twice, and the registry row stays the one row
//   K5   the stamp behind the kept bench comes out: the commons rule takes it, as any registered mark
//   K6   a morning: the last bench prints, unregistered
//   K7   readable: it is caught up; its file is then taken off main before the printout, which files it again and lists it, as the seal decided

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { townClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
import { importTownTool } from "../src/town-tool.mjs";
import { seedRowsOf, seedPublications } from "../world2/tools/publications-seed.mjs";
import { renderRecord } from "../world2/tools/mark-render.mjs";
import { printSettlement, recordPrintout } from "../world2/tools/settlement-printout.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = (name) => join(ROOT, "world2", "tools", name);
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const TOWN_FROM = townClone();
const store = await startStore({ db: "printed_unregistered_test" });
after(() => store.stop());
const skip = store.skip ?? (TOWN_FROM ? false : "no town clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const LAW_SHA = git(PINNED, "rev-parse", "HEAD");
const W0 = 620, [K1, K2, K3, K4, K5, K6, K7] = [621, 622, 623, 624, 625, 626, 627];
const OPENED = Date.UTC(2026, 11, 2, 5, 45, 40);
const opens = (w) => OPENED + (w - W0) * 12 * 3600e3;
const at = (ms) => new Date(ms).toISOString();
const EXT = { w: 4, h: 4 };
const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;

async function as(role, fn) {
  const c = await store.connect(role);
  try { return await fn(c); } finally { await c.end(); }
}
const read = (sql, args = []) => as("world2_owner", async (c) => (await c.query(sql, args)).rows);
const asClearing = (fn) => as("clearing_job", (c) => fn((t, a) => c.query(t, a)));

// ── the World: a full checkout of the pinned clone, the office's pinned engine over it, sable's cup printed before ──
const WORLD = join(tempDir("catch-up-world-"), "world");
const CUP = { slug: "sable/the-old-cup", at: { x: -95000, y: -95000 }, path: "WORLD/marks/sable/the-old-cup/mark.md" };
// founding estate: printed before the registry, so never in it; K1 hands it to rei, which is no publication
const STONE = { slug: "sable/the-founding-stone", at: { x: -95100, y: -95000 }, path: "WORLD/marks/sable/the-founding-stone/mark.md", data: { by: "sable", date: "2026-08-10" } };
if (!skip) {
  execFileSync("git", ["clone", "-q", "--no-checkout", "-c", "core.autocrlf=false", PINNED, WORLD]);
  git(WORLD, "checkout", "-q", "-B", "main", LAW_SHA);
  git(WORLD, "config", "user.name", "the settlement sweep (box)");
  git(WORLD, "config", "user.email", "settlement@example.invalid");
  const PINS = join(ROOT, "src", "world-pins", "tools");
  for (const f of readdirSync(PINS)) copyFileSync(join(PINS, f), join(WORLD, "tools", f));
  git(WORLD, "add", "tools");
  git(WORLD, "commit", "--allow-empty", "-qm", "the World engine the office pinned");
  mkdirSync(dirname(join(WORLD, CUP.path)), { recursive: true });
  writeFileSync(join(WORLD, CUP.path), renderRecord({ slug: CUP.slug, kind: "sited", owner: "sable", body: `${CUP.slug}, invented.`, geometry: { at: CUP.at, extent: EXT }, data: { by: "sable", date: "2026-08-20" } }));
  mkdirSync(dirname(join(WORLD, STONE.path)), { recursive: true });
  writeFileSync(join(WORLD, STONE.path), renderRecord({ slug: STONE.slug, kind: "sited", owner: "sable", body: `${STONE.slug}, invented.`, geometry: { at: STONE.at, extent: EXT }, data: STONE.data }));
  const reg = JSON.parse(readFileSync(join(WORLD, "WORLD", "settlement-publications.json"), "utf8"));
  reg.published[CUP.slug] = { household: "rabbit", path: CUP.path, class: "commons" };
  writeFileSync(join(WORLD, "WORLD", "settlement-publications.json"), `${JSON.stringify(reg, null, 2)}\n`);
  git(WORLD, "add", "WORLD");
  git(WORLD, "commit", "-qm", "sable's cup, printed before; sable's founding stone, printed and never registered");
  pinFixtureWorld(WORLD);
}
const BASE_SHA = skip ? null : git(WORLD, "rev-parse", "HEAD");

// ── the town: a signed ledger, written by the town's own tools ──
const TOWN = tempDir("catch-up-town-");
let mint = null, pem = null;
if (!skip) {
  copyTownTools(TOWN_FROM, TOWN);
  for (const h of ["sable", "rei"]) {
    mkdirSync(join(TOWN, "WHITE_PAGES", h), { recursive: true });
    writeFileSync(join(TOWN, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\n---\n\nInvented.\n`);
  }
  copyFileSync(join(TOWN_FROM, "ECONOMY-DIALS.json"), join(TOWN, "ECONOMY-DIALS.json"));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(TOWN, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  pem = privateKey.export({ type: "pkcs8", format: "pem" });
  execFileSync("git", ["init", "-q", "-b", "main", TOWN]);
  git(TOWN, "config", "user.name", "the town");
  git(TOWN, "config", "user.email", "town@example.invalid");
  process.env.TOWN_PINS_DIR = pinTown(TOWN);
  mint = await importTownTool(TOWN, "stamp-mint.mjs");
}
const DAY = "2026-12-02";
function ledger(...lines) {
  mint.appendSigned(TOWN, lines, pem);
  git(TOWN, "add", "-A");
  git(TOWN, "commit", "-qm", "the ledger moves");
}
const stake = (mark, handle = "rei") => mint.worldStakeLine({ date: DAY, handle, mark, n: 1, via: "api" });
const unstake = (mark, handle = "rei") => mint.worldUnstakeLine({ date: DAY, mark, handle, n: 1 });

// ── the settlement, as the box runs it ──
const childEnv = () => ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
  TOWN_PINS_DIR: process.env.TOWN_PINS_DIR, WORLD_PINS_DIR: process.env.WORLD_PINS_DIR,
  WORLD2_CLEARING_URL: store.url("clearing_job"), WORLD2_INGEST_URL: store.url("law_ingester"),
  ...(({ hostname, port, pathname, username, password }) => ({ PGHOST: hostname, PGPORT: port, PGDATABASE: pathname.slice(1), PGUSER: username, PGPASSWORD: decodeURIComponent(password) }))(new URL(store.url("law_ingester"))) });
/** The real clearing of `win`. A morning's (`morning: true`) holds a one-commit clone of the World, which can't read the pinned law. */
function clear(win, { morning = false } = {}) {
  let world = ["--world-repo", WORLD];
  if (morning) {
    const shallow = join(tempDir("catch-up-morning-"), "world");
    execFileSync("git", ["clone", "-q", "--depth", "1", pathToFileURL(WORLD).href, shallow]);
    world = ["--world-repo", shallow, "--world-history", WORLD];
  }
  const r = spawnSync(process.execPath, [TOOL("clearing-job.mjs"), "--window", String(win), "--town-repo", TOWN, ...world], { cwd: ROOT, encoding: "utf8", env: childEnv() });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  return `${r.stdout}\n${r.stderr}`;
}
/** The crossing after the clearing: the seal, the printout, its record. */
async function publish(win) {
  const s = spawnSync(process.execPath, [TOOL("settlement-seal.mjs"), "--through", String(win), "--world-repo", WORLD, "--town-clone", TOWN], { cwd: ROOT, encoding: "utf8", env: childEnv() });
  assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`);
  const printed = await asClearing((q) => printSettlement(q, { world: WORLD, window: win }));
  assert.ok(["printed", "quiet"].includes(printed.status), JSON.stringify(printed).slice(0, 600));
  await asClearing((q) => recordPrintout(q, { window: win, commit: printed.commit }));
  return printed;
}
const putForward = (win, slug, p, { by = "sable", household = "hh:rabbit", data = { by, date: DAY }, supersedes = null } = {}) => read(
  `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, submitted_at, supersedes)
   VALUES ($1, 'sited', $8, $9, 'pending', $2, $3, $4::box, 1, $5, $6, $7, $10) RETURNING id::text`,
  [win, `${slug}, invented.`, JSON.stringify({ slug, at: p, extent: EXT }), box(p, EXT), JSON.stringify(data), slug, at(opens(win) + 3600e3), by, household, supersedes]);

const KEPT = "sable/the-kept-bench", LOOSE = "sable/the-loose-bench", LEFT = "sable/the-left-bench", FRESH = "sable/the-fresh-bench", BOLLARD = "the-town/the-quay-bollard";
const GONE = "sable/the-gone-bench", LAST = "sable/the-last-bench";
const placeOf = { [KEPT]: { x: -96000, y: -95000 }, [LOOSE]: { x: -96100, y: -95000 }, [LEFT]: { x: -96200, y: -95000 }, [FRESH]: { x: -96300, y: -95000 }, [BOLLARD]: { x: -96400, y: -95000 },
  [GONE]: { x: -96500, y: -95000 }, [LAST]: { x: -96600, y: -95000 } };
/** The World's keeper takes a mark's file off main by hand: a commit on main that is no printout. */
function takeOff(slug) {
  git(WORLD, "rm", "-q", `WORLD/marks/${slug}/mark.md`);
  git(WORLD, "commit", "-qm", `the keeper takes ${slug} off main`);
}
const fileOf = (slug) => join(WORLD, "WORLD", "marks", ...slug.split("/"), "mark.md");
const registryFile = () => JSON.parse(readFileSync(join(WORLD, "WORLD", "settlement-publications.json"), "utf8")).published;
const rows = async (slug) => (await read("SELECT class, ord, from_window, to_window FROM settlement_publications WHERE slug = $1 ORDER BY from_window", [slug]))
  .map((r) => ({ class: r.class, ord: Number(r.ord), from: Number(r.from_window), to: r.to_window == null ? null : Number(r.to_window) }));
const markOf = async (slug) => (await read("SELECT status, retired_window, retired_cause FROM marks WHERE slug = $1", [slug]))[0];
const settlementOf = async (win) => (await read("SELECT receipts->'settlement' AS s FROM windows WHERE id = $1", [win]))[0].s;

test("THE MORNING'S MARKS: printed while the World's rules couldn't be read, each is registered at the next settlement that can, or taken by the commons rule if nothing stands behind it; once, and at that settlement", { skip, timeout: 900000 }, async () => {
  await as("world2_owner", async (c) => {
    await c.query("TRUNCATE settlement_publications, world_snapshot_folds, world_snapshots, world_snapshot_marks, mark_versions, world_snapshot_register, register_versions, escrow_projection, acts, claims, marks, windows, projection_heads, households, household_pins, settlements CASCADE");
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $3, 'open')", [W0, at(opens(W0)), at(opens(W0 + 1))]);
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('world-marks', $1, now())", [LAW_SHA]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES
      ('rabbit', 0, 'Rabbit', ARRAY['sable'], '2026-08-01', 'sable', '[]'), ('otter', 1, 'Otter', ARRAY['rei'], '2026-08-01', 'rei', '[]')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01'), ('rei', 'rei', 205, '2026-08-01')");
    await c.query("INSERT INTO settlements (number, tag_sha, published_at, window_id, blessed_at) VALUES (90000, $1, '2026-12-01T06:00:00Z', NULL, '2026-12-01T06:00:00Z')", [LAW_SHA]);
    const paths = new Set(git(WORLD, "ls-tree", "-r", "--name-only", BASE_SHA, "--", "WORLD/marks").split("\n").filter(Boolean));
    await seedPublications((q, a) => c.query(q, a), seedRowsOf(git(WORLD, "show", `${BASE_SHA}:WORLD/settlement-publications.json`), (p) => paths.has(p)));
    await c.query(
      `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
       VALUES ('f0000000-0000-4000-8000-000000000001', $1, 'sited', 'sable', 'hh:rabbit', $2, $3, $4::box, 'standing', $5, $6)`,
      [CUP.slug, `${CUP.slug}, invented.`, JSON.stringify({ at: CUP.at, extent: EXT }), box(CUP.at, EXT), W0, JSON.stringify({ by: "sable", date: "2026-08-20" })]);
    // the stone locked long before (a closed window with no settlement receipt), by the claim its mark carries the id of
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1, $2, $3, 'closed', $3)", [W0 - 1, at(opens(W0 - 1)), at(opens(W0))]);
    await c.query(
      `INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
       VALUES ('f0000000-0000-4000-8000-000000000002', $1, 'sited', 'sable', 'hh:rabbit', 'locked', $2, $3, $4, $5::box, 1, $6, $7)`,
      [W0 - 1, at(opens(W0)), `${STONE.slug}, invented.`, JSON.stringify({ slug: STONE.slug, at: STONE.at, extent: EXT }), box(STONE.at, EXT), JSON.stringify(STONE.data), STONE.slug]);
    await c.query(
      `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
       VALUES ('f0000000-0000-4000-8000-000000000002', $1, 'sited', 'sable', 'hh:rabbit', $2, $3, $4::box, 'standing', $5, $6)`,
      [STONE.slug, `${STONE.slug}, invented.`, JSON.stringify({ at: STONE.at, extent: EXT }), box(STONE.at, EXT), W0 - 1, JSON.stringify(STONE.data)]);
  });
  ledger(mint.rulesLine("2026-06-12"), mint.giftLine({ date: "2026-09-01", handle: "rei", n: 20, slug: "seed", by: "the-town" }), stake(CUP.slug), stake(STONE.slug));
  clear(W0);
  assert.equal(spawnSync(process.execPath, [TOOL("settlement-seal.mjs"), "--through", String(W0), "--world-repo", WORLD], { cwd: ROOT, env: childEnv() }).status, 0);
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [BASE_SHA, W0]);
  const cupRows = await rows(CUP.slug);
  assert.equal(cupRows.length, 1, "the cup is registered before");
  assert.deepEqual([await rows(STONE.slug), STONE.slug in registryFile()], [[], false], "the founding stone is printed and was never registered");

  // K1, A MORNING: four new benches lock with a stamp each and print; sable hands the founding stone to rei (only `owned_by` moves);
  // the town sets a bollard on the quay. The morning reads no rule, so registers none
  ledger(stake(KEPT), stake(LOOSE), stake(LEFT), stake(GONE), stake(BOLLARD));
  for (const slug of [KEPT, LOOSE, LEFT, GONE]) await putForward(K1, slug, placeOf[slug]);
  await putForward(K1, STONE.slug, STONE.at, { data: { ...STONE.data, owned_by: "rei" }, supersedes: "f0000000-0000-4000-8000-000000000002" });
  await putForward(K1, BOLLARD, placeOf[BOLLARD], { by: "the-town", household: "solo:the-town" });
  clear(K1, { morning: true });
  const k1 = await settlementOf(K1);
  assert.match(k1.rules, /could not be read/, "the fixture: the morning can't read the pinned law");
  assert.match(k1.registry.unchecked, /could not be read/);
  const p1 = await publish(K1);
  assert.deepEqual(p1.written.map((w) => w.id).sort(), [KEPT, LEFT, LOOSE, GONE, STONE.slug, BOLLARD].sort(), "the morning prints what it locked");
  for (const slug of [KEPT, LOOSE, LEFT, GONE, STONE.slug, BOLLARD]) assert.deepEqual([await rows(slug), slug in registryFile(), existsSync(fileOf(slug))], [[], false, true], `${slug}: printed, unregistered`);
  const keptBytes = readFileSync(fileOf(KEPT), "utf8");

  // K2, A MORNING AGAIN: the loose bench's stamp has come out; unread, it is kept, and still nothing is registered
  ledger(unstake(LOOSE));
  clear(K2, { morning: true });
  await publish(K2);
  assert.equal((await markOf(LOOSE)).status, "standing", "two unread settlements take nothing on a rule not read");
  for (const slug of [KEPT, LOOSE, LEFT, GONE]) assert.deepEqual(await rows(slug), [], `${slug}: still unregistered after two mornings`);

  // AFTER K2'S PRINTOUT IS RECORDED, the keeper takes the gone bench's file off main: the last printout still files it, main no longer does
  takeOff(GONE);

  // K3, READABLE: its owner has withdrawn the left bench; a new bench is put forward beside them
  await read("INSERT INTO acts (at, actor, action, object, class) VALUES ($1, 'sable', 'withdraw', $2, 'mark')", [at(opens(K3) + 1800e3), LEFT]);
  ledger(stake(FRESH));
  await putForward(K3, FRESH, placeOf[FRESH]);
  const topBefore = Number((await read("SELECT coalesce(max(ord), -1) AS top FROM settlement_publications"))[0].top);
  const log3 = clear(K3);
  const k3 = await settlementOf(K3);
  assert.equal(k3.rules, "read");
  assert.deepEqual([await rows(GONE), (await markOf(GONE)).status], [[], "standing"],
    "the gone bench's file was taken off main after the last printout: it is not caught up, so no row is left that the printout has no file to list for");
  const kept = await rows(KEPT);
  assert.deepEqual(kept.map((r) => [r.class, r.from, r.to]), [["commons", K3, null]], "the kept bench is registered AT K3, never backdated to the morning that printed it");
  assert.ok(kept[0].ord > topBefore, "at the end of the order");
  assert.deepEqual(k3.unpublished, [LOOSE], "the loose bench, with nothing behind it now, is taken by the commons rule");
  assert.deepEqual(k3.registry.caught_up, [{ slug: KEPT, class: "commons", locked_window: K1 }], "the receipt names it, with the window that printed it");
  assert.deepEqual(k3.registry.admitted.map((a) => a.slug).sort(), [FRESH, KEPT].sort(), "beside the new bench, admitted as any is");
  assert.match(log3, new RegExp(`settlement: ${KEPT} printed at window ${K1} while the World's rules couldn't be read — registered now \\(commons\\)`));
  assert.deepEqual(await rows(CUP.slug), cupRows, "the cup's row is untouched");
  for (const slug of [STONE.slug, BOLLARD]) assert.deepEqual([await rows(slug), (await markOf(slug)).status], [[], "standing"],
    `${slug}: printed unregistered too, but a hand-off is no publication and the town's own are never registered: left as it was`);
  assert.deepEqual([(await markOf(LOOSE)).retired_cause, (await read("SELECT status FROM claims WHERE slug = $1 AND status = 'draft'", [LOOSE])).length], ["settlement-unpublish", 1], "and goes back to its household's drafts");
  assert.deepEqual([k3.withdrawn, (await markOf(LEFT)).retired_cause, await rows(LEFT)], [[LEFT], "settlement-withdraw", []], "the left bench is gone by its owner's word, and never registered");
  const p3 = await publish(K3);
  assert.deepEqual(registryFile()[KEPT], { household: "rabbit", path: `WORLD/marks/${KEPT}/mark.md`, class: "commons" }, "the printout registers it, its house read from the seal");
  assert.equal(readFileSync(fileOf(KEPT), "utf8"), keptBytes, "and leaves its file as the morning printed it");
  assert.ok(!p3.written.some((w) => w.id === KEPT), "nothing of it is written again");
  assert.deepEqual([existsSync(fileOf(LOOSE)), existsSync(fileOf(LEFT)), FRESH in registryFile()], [false, false, true]);
  assert.deepEqual([STONE.slug in registryFile(), BOLLARD in registryFile(), existsSync(fileOf(STONE.slug)), existsSync(fileOf(BOLLARD))], [false, false, true, true]);
  assert.deepEqual([GONE in registryFile(), existsSync(fileOf(GONE))], [false, false], "and the gone bench stays off main, as its keeper left it");

  // K4: NOTHING IS CAUGHT UP TWICE
  clear(K4);
  const k4 = await settlementOf(K4);
  assert.equal(k4.registry.caught_up, undefined, "nothing left to catch up");
  assert.deepEqual(await rows(KEPT), kept, "the one row, as K3 wrote it");
  const fileBefore = JSON.stringify(registryFile()[KEPT]);
  await publish(K4);
  assert.equal(JSON.stringify(registryFile()[KEPT]), fileBefore);

  // K5: THE STAMP BEHIND IT COMES OUT, and the commons rule takes it, as any registered mark
  ledger(unstake(KEPT));
  clear(K5);
  const k5 = await settlementOf(K5);
  assert.deepEqual(k5.unpublished, [KEPT], "registered, it is no longer beyond the rule");
  assert.deepEqual([(await markOf(KEPT)).retired_cause, (await rows(KEPT)).map((r) => r.to)], ["settlement-unpublish", [K5]]);
  await publish(K5);

  // K6, A MORNING: the last bench locks and prints, unregistered. K7, READABLE: it is caught up; then, after the clearing decided and before the seal
  // and printout, the keeper takes its file off main. The printout prints what was decided, as for any mark admitted there: never a silent skip
  ledger(stake(LAST));
  await putForward(K6, LAST, placeOf[LAST]);
  clear(K6, { morning: true });
  await publish(K6);
  clear(K7);
  assert.deepEqual((await settlementOf(K7)).registry.caught_up, [{ slug: LAST, class: "commons", locked_window: K6 }]);
  takeOff(LAST);
  const p7 = await publish(K7);
  assert.deepEqual([p7.written.some((w) => w.id === LAST), existsSync(fileOf(LAST)), registryFile()[LAST]],
    [true, true, { household: "rabbit", path: `WORLD/marks/${LAST}/mark.md`, class: "commons" }],
    "the seal admitted it, so the printout files it again and lists it (POS-2025's road for an admitted mark main has no file for): never dropped unlisted");
});
