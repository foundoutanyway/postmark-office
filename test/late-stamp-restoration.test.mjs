// late-stamp-restoration.test.mjs — A STAMP THAT LANDS JUST AFTER THE SETTLEMENT READ THE LEDGER BRINGS A STANDING
// MARK BACK AT THE NEXT ONE (POS-1776).
//
//   LAW: Darko, 2026-12-22, POS-1776/a: "yes, at the next settlement". "If the stamp is still behind the mark by then,
//   the mark goes back where it stood, with nothing more asked."
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/late-stamp-restoration.test.mjs
//
// THE RIG IS THE WHOLE ROAD, with invented marks: a signed stamp ledger in a scratch town (the town's own writers), the real
// `clearing-job.mjs --town-repo` (its first step ingests that ledger as `law_ingester`), the real `settlement-seal.mjs`, and
// the real printout into a full checkout of the pinned World. The late stamp is late for real: the candle's lock is held as a
// door holds it, the clearing pins the ledger and waits for the candle, and the stamp is signed and committed in that gap.
//
//   S1   five marks of sable's are born on open ground, one stamp behind each, and are printed
//   A    four stamps come out before A's pin. In the gap after the pin, a stamp lands behind `kept`, `gone` and a new claim
//   B    before B's pin the stamp behind `gone` comes out again

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { townClone } from "./fixture-paths.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
import { importTownTool } from "../src/town-tool.mjs";
import { seedRowsOf, seedPublications } from "../world2/tools/publications-seed.mjs";
import { printSettlement, recordPrintout } from "../world2/tools/settlement-printout.mjs";
import { DOOR_SHARES_THE_CANDLE } from "../world2/tools/candle-lock.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = (name) => join(ROOT, "world2", "tools", name);
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const TOWN_FROM = townClone();
const store = await startStore({ db: "late_stamp_test" });
after(() => store.stop());
const skip = store.skip ?? (TOWN_FROM ? false : "no town clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const LAW_SHA = git(PINNED, "rev-parse", "HEAD");
const W0 = 520, S1 = 521, A = 522, B = 523;
const OPENED = Date.UTC(2026, 10, 2, 5, 45, 40);
const opens = (w) => OPENED + (w - W0) * 12 * 3600e3;
const at = (ms) => new Date(ms).toISOString();

async function as(role, fn) {
  const c = await store.connect(role);
  try { return await fn(c); } finally { await c.end(); }
}
const read = (sql, args = []) => as("world2_owner", async (c) => (await c.query(sql, args)).rows);
const asClearing = (fn) => as("clearing_job", (c) => fn((t, a) => c.query(t, a)));

// ── the World: a full checkout of the pinned clone, the office's pinned engine over it (settlement-printout.test.mjs's) ──
const WORLD = join(tempDir("late-stamp-world-"), "world");
if (!skip) {
  execFileSync("git", ["clone", "-q", "--no-checkout", "-c", "core.autocrlf=false", PINNED, WORLD]);
  git(WORLD, "checkout", "-q", "-B", "main", LAW_SHA);
  git(WORLD, "config", "user.name", "the settlement sweep (box)");
  git(WORLD, "config", "user.email", "settlement@example.invalid");
  const PINS = join(ROOT, "src", "world-pins", "tools");
  for (const f of readdirSync(PINS)) copyFileSync(join(PINS, f), join(WORLD, "tools", f));
  git(WORLD, "add", "tools");
  git(WORLD, "commit", "-qm", "the World engine the office pinned");
  pinFixtureWorld(WORLD);
}

// ── the town: a signed ledger, written by the town's own tools ──
const TOWN = tempDir("late-stamp-town-");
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
const DAY = "2026-11-02";
/** Signs the lines onto the ledger and commits them: the town's head moves, as a stake's landing moves it. */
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
  // stamp-ingest.mjs dials by the PG* names, as deploy/world2-clearing.sh exports them
  ...(({ hostname, port, pathname, username, password }) => ({ PGHOST: hostname, PGPORT: port, PGDATABASE: pathname.slice(1), PGUSER: username, PGPASSWORD: decodeURIComponent(password) }))(new URL(store.url("law_ingester"))) });

/** The real clearing of `win`. `inTheGap` runs after the clearing pinned the ledger and before it holds the candle. */
async function clear(win, { inTheGap = null } = {}) {
  let door = null;
  if (inTheGap) {
    door = await store.connect("office_api");
    await door.query("BEGIN");
    await door.query(DOOR_SHARES_THE_CANDLE);
  }
  const child = spawn(process.execPath, [TOOL("clearing-job.mjs"), "--window", String(win), "--town-repo", TOWN, "--world-repo", WORLD], { cwd: ROOT, env: childEnv() });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const done = new Promise((ok) => child.on("close", (code) => ok(code)));
  if (door) {
    const pin = git(TOWN, "rev-parse", "HEAD");
    for (let waits = 0; !waits;) {
      [{ waits }] = await read("SELECT count(*)::int AS waits FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE NOT l.granted AND a.datname = current_database()");
      if (child.exitCode !== null) throw new Error(`the clearing ended before it asked for the candle:\n${out}`);
      if (!waits) await new Promise((ok) => setTimeout(ok, 50));
    }
    assert.equal((await read("SELECT sha FROM projection_heads WHERE repo = 'town'"))[0].sha, pin, "the ledger is pinned before the candle is held");
    await inTheGap();
    await door.query("ROLLBACK");
    await door.end();
  }
  assert.equal(await done, 0, out);
  return out;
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

const EXT = { w: 4, h: 4 };
const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;
const putForward = (win, slug, p, { filed = opens(win) + 3600e3 } = {}) => read(
  `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, submitted_at)
   VALUES ($1, 'sited', 'sable', 'hh:rabbit', 'pending', $2, $3, $4::box, 1, $5, $6, $7) RETURNING id::text`,
  [win, `${slug}, invented.`, JSON.stringify({ slug, at: p, extent: EXT }), box(p, EXT), JSON.stringify({ by: "sable", date: DAY }), slug, at(filed)]);

const MARKS = { early: "sable/the-early-lamp", kept: "sable/the-kept-lamp", gone: "sable/the-gone-lamp", never: "sable/the-never-lamp" };
const NEWCOMER = "sable/the-new-bench";
const markOf = async (slug) => (await read("SELECT id::text, status, retired_window, retired_cause, body, geometry, owner, household FROM marks WHERE slug = $1", [slug]))[0];
const statusOf = async () => Object.fromEntries(await Promise.all(Object.entries(MARKS).map(async ([k, s]) => [k, (await markOf(s))?.status ?? "absent"])));
const fileOf = (slug) => join(WORLD, "WORLD", "marks", ...slug.split("/"), "mark.md");
const inWorld = () => Object.fromEntries(Object.entries(MARKS).map(([k, s]) => [k, existsSync(fileOf(s))]));

test("THE ROAD: the late stamp saves nothing at A, and at B it brings back exactly the mark it still stands behind", { skip, timeout: 900000 }, async (t) => {
  await as("world2_owner", async (c) => {
    await c.query("TRUNCATE settlement_publications, world_snapshot_folds, world_snapshots, world_snapshot_marks, mark_versions, world_snapshot_register, register_versions, escrow_projection, acts, claims, marks, windows, projection_heads, households, household_pins, settlements CASCADE");
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $3, 'open')", [W0, at(opens(W0)), at(opens(W0 + 1))]);
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('world-marks', $1, now())", [LAW_SHA]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES
      ('rabbit', 0, 'Rabbit', ARRAY['sable'], '2026-08-01', 'sable', '[]'), ('otter', 1, 'Otter', ARRAY['rei'], '2026-08-01', 'rei', '[]')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01'), ('rei', 'rei', 205, '2026-08-01')");
    await c.query("INSERT INTO settlements (number, tag_sha, published_at, window_id, blessed_at) VALUES (90000, $1, '2026-11-01T06:00:00Z', NULL, '2026-11-01T06:00:00Z')", [LAW_SHA]);
    const paths = new Set(git(WORLD, "ls-tree", "-r", "--name-only", LAW_SHA, "--", "WORLD/marks").split("\n").filter(Boolean));
    await seedPublications((q, a) => c.query(q, a), seedRowsOf(git(WORLD, "show", `${LAW_SHA}:WORLD/settlement-publications.json`), (p) => paths.has(p)));
  });
  // W0 seals the pinned World as the last printed settlement
  ledger(mint.rulesLine("2026-06-12"), mint.giftLine({ date: "2026-09-01", handle: "rei", n: 20, slug: "seed", by: "the-town" }),
    mint.giftLine({ date: "2026-09-01", handle: "sable", n: 20, slug: "seed", by: "the-town" }));
  await clear(W0);
  assert.equal(spawnSync(process.execPath, [TOOL("settlement-seal.mjs"), "--through", String(W0), "--world-repo", WORLD], { cwd: ROOT, env: childEnv() }).status, 0);
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [LAW_SHA, W0]);

  // S1: the marks are born, a stamp behind each, and printed
  let x = -91000;
  for (const slug of Object.values(MARKS)) { await putForward(S1, slug, { x, y: -91000 }); x -= 1000; }
  ledger(...Object.values(MARKS).map((m) => stake(m)));
  await clear(S1);
  await publish(S1);
  assert.deepEqual(inWorld(), { early: true, kept: true, gone: true, never: true }, "the fixture: four marks stand in the printed World");
  const born = await markOf(MARKS.kept), bytes = readFileSync(fileOf(MARKS.kept), "utf8");

  // A: three stamps come out before the pin; the late ones land after it
  ledger(unstake(MARKS.kept), unstake(MARKS.gone), unstake(MARKS.never));
  await putForward(A, NEWCOMER, { x: -99000, y: -91000 }, { filed: opens(A + 1) + 20e3 });
  await clear(A, { inTheGap: () => ledger(stake(MARKS.kept), stake(MARKS.gone), stake(NEWCOMER)) });
  await publish(A);
  t.diagnostic(`after A: ${JSON.stringify(await statusOf())}; in the printed World: ${JSON.stringify(inWorld())}`);
  assert.deepEqual(await statusOf(), { early: "standing", kept: "retired", gone: "retired", never: "retired" }, "A is judged on A's own pin: no rescue inside A");
  assert.deepEqual(inWorld(), { early: true, kept: false, gone: false, never: false });
  assert.deepEqual(await read("SELECT status, window_id FROM claims WHERE slug = $1", [NEWCOMER]), [{ status: "pending", window_id: B }], "the new claim's carry (#5406) is as it was");

  // B: one late stamp is still there, one has come out
  ledger(unstake(MARKS.gone));
  await clear(B);
  const printed = await publish(B);
  t.diagnostic(`after B: ${JSON.stringify(await statusOf())}; in the printed World: ${JSON.stringify(inWorld())}`);
  assert.equal((await read("SELECT status FROM claims WHERE slug = $1", [NEWCOMER]))[0].status, "locked", "the new claim locks at B, as it did");
  assert.deepEqual(await statusOf(), { early: "standing", kept: "standing", gone: "retired", never: "retired" },
    "LAW: \"If the stamp is still behind the mark by then, the mark goes back where it stood\"");
  assert.deepEqual(inWorld(), { early: true, kept: true, gone: false, never: false }, "and the printed World holds it, not only the store");
  const back = await markOf(MARKS.kept);
  assert.deepEqual([back.id, back.body, back.geometry, back.owner, back.household], [born.id, born.body, born.geometry, born.owner, born.household], "the same mark, where it stood");
  assert.equal(readFileSync(fileOf(MARKS.kept), "utf8"), bytes, "the same file, byte for byte");
  assert.ok(printed.written.some((w) => w.id === MARKS.kept));
});
