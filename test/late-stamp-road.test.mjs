// late-stamp-road.test.mjs — A STAMP THAT LANDS JUST AFTER THE SETTLEMENT READ THE LEDGER BRINGS A STANDING
// MARK BACK AT THE NEXT ONE (POS-1776).
// suite-file-timeout: 1200000
// (five roads in one file, each the real clearing, seal and printout over a full checkout of the World: about 6 minutes on GitHub)
//
//   LAW: Darko, 2026-12-22, POS-1776/a: "yes, at the next settlement". "If the stamp is still behind the mark by then,
//   the mark goes back where it stood, with nothing more asked."
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/late-stamp-road.test.mjs
//   (the rule's other cases, on the store alone: late-stamp-restoration.test.mjs)
//
// THE RIG IS THE WHOLE ROAD, with invented marks: a signed stamp ledger in a scratch town (the town's own writers), the real
// `clearing-job.mjs --town-repo` (its first step ingests that ledger as `law_ingester`), the real `settlement-seal.mjs`, and
// the real printout into a full checkout of the pinned World. The late stamp is late for real: the candle's lock is held as a
// door holds it, the clearing pins the ledger and waits for the candle, and the stamp is signed and committed in that gap.
//
//   W0   the World as printed last: five marks of sable's on open ground, each with one stamp of rei's behind it, and the yard one
//        of them is filed in. That one, `nested`, is of the old filing: its file is inside the yard's folder, with numbers written
//        from the yard's centre, and its store row carries them (`_fileAt`), as the seed import left such rows
//   A    the stamps behind all but `early` (and the yard) come out before A's pin. In the gap after the pin, a stamp lands behind
//        `kept`, `nested`, `gone` and a new claim
//        Also on this road: `again` is sable's own late stamp, and sable reads the alert and stakes again before B.
//        The mast has no stamp and its name has a late one; the hull has a late stamp and so have the two marks that continue it, one
//        ordered before the hull and filed the old way, one ordered after.
//        rei's bell on the yard, and rei's note on that bell, were filed the old way too and have late stamps; sable leaves a note of the
//        same title there at A. Sable's knot on rei's quay is the same, and rei leaves a knot there at B
//   B    before B's pin the stamp behind `gone` comes out again. In B's own gap the ledger moves once more (kept's out, never's in):
//        B is judged on its pin, so that changes nothing at B

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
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
import { heldFor } from "../src/stamps-preview.mjs";
import { seedRowsOf, seedPublications } from "../world2/tools/publications-seed.mjs";
import { renderRecord } from "../world2/tools/mark-render.mjs";
import { printSettlement, recordPrintout } from "../world2/tools/settlement-printout.mjs";
import { DOOR_SHARES_THE_CANDLE } from "../world2/tools/candle-lock.mjs";
import { alertsFor, LATE_STAMP_WORDS } from "../src/alerts.mjs";
import { filedPathOfAt } from "../src/world-journal.mjs";
import { heldFiling, sealHeldOf } from "../src/locked-receipt-facts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = (name) => join(ROOT, "world2", "tools", name);
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const TOWN_FROM = townClone();
const store = await startStore({ db: "late_stamp_test" });
after(() => store.stop());
const skip = store.skip ?? (TOWN_FROM ? false : "no town clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const LAW_SHA = git(PINNED, "rev-parse", "HEAD");
const W0 = 520, A = 521, B = 522;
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
const EXT = { w: 4, h: 4 };
const mark = (slug, at, more = {}) => ({ slug, at, extent: EXT, body: `${slug}, invented.`, path: `WORLD/marks/${slug}/mark.md`, data: { by: "sable", date: "2026-08-20" }, ...more });
const YARD = mark("sable/the-yard", { x: -90000, y: -90000 }, { extent: { w: 200, h: 200 } });
const NESTED = mark("sable/the-nested-lamp", { x: -89970, y: -89990 }, { path: "WORLD/marks/sable/the-yard/the-nested-lamp/mark.md",
  data: { by: "sable", date: "2026-08-20", _fileAt: { x: 30, y: 10 }, _origin: YARD.at, _parentMarkId: YARD.slug } });
const MARKS = { early: "sable/the-early-lamp", kept: "sable/the-kept-lamp", gone: "sable/the-gone-lamp", never: "sable/the-never-lamp", nested: NESTED.slug, again: "sable/the-again-lamp" };
const FIRST = [YARD, NESTED, ...["early", "kept", "gone", "never", "again"].map((k, i) => mark(MARKS[k], { x: -92000 - 1000 * i, y: -91000 }))];
/** A mark that continues `of`: it has no place of its own, and its file is in that mark's folder. */
const on = (of, slug, kind, data) => ({ slug, of, kind, body: `${slug}, invented.`, path: of.path.replace(/mark\.md$/, `${slug.split("/")[1]}/mark.md`), data: { by: slug.split("/")[0], date: "2026-08-20", ...data } });
const MAST = mark("sable/the-mast", { x: -92000, y: -93000 }), HULL = mark("sable/the-hull", { x: -93000, y: -93000 });
const MAST_NAME = on(MAST, "rei/a-mast-name", "naming", { value: "MAST", parent_id: MAST.slug });
const HULL_NAME = on(HULL, "rei/a-hull-name", "naming", { value: "HULL", _parentMarkId: HULL.slug });   // ordered before the hull; its folder is all that says whose name it is
const HULL_NOTE = on(HULL, "sable/z-hull-note", "predicated", { slot: "colour", value: "blue", parent_id: HULL.slug });   // ordered after it
const BELL = on(YARD, "rei/a-bell", "naming", { value: "BELL", parent_id: YARD.slug });   // rei's, on sable's yard, saved before POS-1874: under its title alone
const [SIGN, FLAG, FAN, POST] = ["sign", "flag", "fan", "post"].map((k) => on(YARD, `rei/a-${k}`, "naming", { value: k.toUpperCase(), parent_id: YARD.slug }));   // the same; three leave only in THE PLACE IS TAKEN
const BUOY = mark("sable/the-buoy", { x: -92990, y: -92995 }, { path: "WORLD/marks/sable/the-hull/the-buoy/mark.md",   // filed inside the hull, and out and back with it
  data: { by: "sable", date: "2026-08-20", _fileAt: { x: 10, y: 5 }, _origin: HULL.at, _parentMarkId: HULL.slug } });
const ON_BELL = on(BELL, "rei/a-bell-note", "predicated", { slot: "tone", value: "low", parent_id: BELL.slug });   // a note hanging on that name
// the same on rei's own quay, the other way round: sable's knot returns to it, and rei leaves a knot there at B
const QUAY = mark("rei/the-quay", { x: -96000, y: -93000 }, { data: { by: "rei", date: "2026-08-20" } });
const KNOT = on(QUAY, "sable/a-knot", "naming", { value: "KNOT", parent_id: QUAY.slug });
const PEG = mark("sable/the-peg", { x: -91990, y: -92995 }, { path: "WORLD/marks/sable/the-mast/the-peg/mark.md",   // filed inside the mast, which leaves for good
  data: { by: "sable", date: "2026-08-20", _fileAt: { x: 10, y: 5 }, _origin: MAST.at, _parentMarkId: MAST.slug } });
const PAIRS = [MAST, HULL, MAST_NAME, HULL_NAME, HULL_NOTE, BELL, ON_BELL, BUOY, KNOT, PEG];
// four more on the yard, for NOTHING ELSE WAITS: three of rei's and one of mari's. And one more inside the mast
const [KITE, DRUM, HORN] = ["kite", "drum", "horn"].map((k) => on(YARD, `rei/a-${k}`, "naming", { value: k.toUpperCase(), parent_id: YARD.slug })), LUTE = on(YARD, "mari/a-lute", "naming", { value: "LUTE", parent_id: YARD.slug });
const CRATE = mark("sable/the-crate", { x: -91980, y: -92990 }, { path: "WORLD/marks/sable/the-mast/the-crate/mark.md", data: { by: "sable", date: "2026-08-20", _fileAt: { x: 20, y: 10 }, _origin: MAST.at, _parentMarkId: MAST.slug } });
const STAYS = [YARD, QUAY, SIGN, FLAG, FAN, POST, KITE, DRUM, HORN, LUTE, CRATE];
const FROZEN = [NESTED, BELL, HULL_NAME, KNOT, PEG];   // the World's frozen filings: "it never moves again" (WORLD/filing-freeze.json), and its own checker refuses one that has
FIRST.push(...PAIRS, ...STAYS.filter((m) => m !== YARD));
if (!skip) {
  execFileSync("git", ["clone", "-q", "--no-checkout", "-c", "core.autocrlf=false", PINNED, WORLD]);
  git(WORLD, "checkout", "-q", "-B", "main", LAW_SHA);
  git(WORLD, "config", "user.name", "the settlement sweep (box)");
  git(WORLD, "config", "user.email", "settlement@example.invalid");
  const PINS = join(ROOT, "src", "world-pins", "tools");
  for (const f of readdirSync(PINS)) copyFileSync(join(PINS, f), join(WORLD, "tools", f));
  git(WORLD, "add", "tools");
  git(WORLD, "commit", "--allow-empty", "-qm", "the World engine the office pinned");   // empty when the suite's World clone already holds every pinned file
  for (const m of FIRST) {
    mkdirSync(dirname(join(WORLD, m.path)), { recursive: true });
    writeFileSync(join(WORLD, m.path), renderRecord({ slug: m.slug, kind: m.kind ?? "sited", owner: m.slug.split("/")[0], body: m.body, geometry: m.at ? { at: m.at, extent: m.extent } : null, data: m.data }));
  }
  const reg = JSON.parse(readFileSync(join(WORLD, "WORLD", "settlement-publications.json"), "utf8"));
  for (const m of FIRST) reg.published[m.slug] = { household: m.data.by === "rei" ? "otter" : "rabbit", path: m.path, class: "commons" };
  writeFileSync(join(WORLD, "WORLD", "settlement-publications.json"), `${JSON.stringify(reg, null, 2)}\n`);
  const freeze = JSON.parse(readFileSync(join(WORLD, "WORLD", "filing-freeze.json"), "utf8"));
  for (const m of FROZEN) freeze.marks[m.slug] = dirname(m.path);
  writeFileSync(join(WORLD, "WORLD", "filing-freeze.json"), `${JSON.stringify(freeze, null, 2)}\n`);
  git(WORLD, "add", "WORLD");
  git(WORLD, "commit", "-qm", "sable's marks, printed before");
  pinFixtureWorld(WORLD);
}
const BASE_SHA = skip ? null : git(WORLD, "rev-parse", "HEAD");

// ── the town: a signed ledger, written by the town's own tools ──
const TOWN = tempDir("late-stamp-town-");
let mint = null, engine = null, pem = null;
if (!skip) {
  copyTownTools(TOWN_FROM, TOWN);
  for (const h of ["sable", "rei", "mari"]) {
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
  engine = await importTownTool(TOWN, "world-stake.mjs");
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
async function clear(win, { inTheGap = null, town = TOWN, world = ["--world-repo", WORLD] } = {}) {
  let door = null;
  if (inTheGap) {
    door = await store.connect("office_api");
    await door.query("BEGIN");
    await door.query(DOOR_SHARES_THE_CANDLE);
  }
  const child = spawn(process.execPath, [TOOL("clearing-job.mjs"), "--window", String(win), "--town-repo", town, ...world], { cwd: ROOT, env: childEnv() });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const done = new Promise((ok) => child.on("close", (code) => ok(code)));
  if (door) {
    const pin = git(town, "rev-parse", "HEAD");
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

const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;
const putForward = (win, slug, p, { filed = opens(win) + 3600e3 } = {}) => read(
  `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, submitted_at)
   VALUES ($1, 'sited', 'sable', 'hh:rabbit', 'pending', $2, $3, $4::box, 1, $5, $6, $7) RETURNING id::text`,
  [win, `${slug}, invented.`, JSON.stringify({ slug, at: p, extent: EXT }), box(p, EXT), JSON.stringify({ by: "sable", date: DAY }), slug, at(filed)]);

/** A note `slug` its maker leaves on the standing mark `of`, put forward in `win`. */
const leaveNote = (win, slug, of, value) => read(
  `INSERT INTO claims (window_id, class, claimant, household, status, body, stake, data, slug, parent, submitted_at)
   VALUES ($1, 'naming', $2, $3, 'pending', $4, 1, $5, $6, (SELECT id FROM marks WHERE slug = $7), $8) RETURNING id::text`,
  [win, slug.split("/")[0], slug.startsWith("rei/") ? "hh:otter" : "hh:rabbit", `${slug}, invented.`,
    JSON.stringify({ by: slug.split("/")[0], date: DAY, value, parent_id: of.slug }), slug, of.slug, at(opens(win) + 3600e3)]);

/** One stamp staked at the office's own stake door, by `handle`, over this town's ledger and this store. */
async function atTheStakeDoor(handle, mark) {
  const { worldStakeViaOffice } = await import("../src/world-stake.mjs");
  const claims = await import("../src/world2-claims.mjs");
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: store.url("office_api"), max: 2 });
  claims.__setPoolForTest(pool);
  const on = { WORLD2_CANDLE: "1", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") };
  try {
    return await worldStakeViaOffice({ mark, stamps: 1, handle }, { household: handle === "rei" ? "otter" : "rabbit", handles: new Set([handle]) }, {
      exists: async () => ({ known: true, exists: true }), left: async () => null, tending: async () => null, held: (h) => heldFor(TOWN, h, { env: {} }),
      promote: ({ key: _key, ...p }) => claims.promoteDraftOnStake(p, on), standing: (p) => claims.markStandingStatus(p, on),
      ledger: async ({ handle: by, mark: m, n, via, date }) => { const r = engine.worldStakeApply(TOWN, { handle: by, mark: m, n, via, date }, pem); git(TOWN, "commit", "-qam", "a stake lands"); return r; },
    });
  } finally { claims.__setPoolForTest(null); await pool.end(); }
}

const NEWCOMER = "sable/the-new-bench", NEW_NOTE = "rei/a-new-note", OTHER_BELL = "sable/a-bell", MARI_SIGN = "mari/a-sign", OTHER_KNOT = "rei/a-knot";
const markOf = async (slug) => (await read("SELECT id::text, status, retired_window, retired_cause, body, geometry, owner, household FROM marks WHERE slug = $1", [slug]))[0];
const statusOf = async () => Object.fromEntries(await Promise.all(Object.entries(MARKS).map(async ([k, s]) => [k, (await markOf(s))?.status ?? "absent"])));
const fileOf = (slug) => join(WORLD, "WORLD", "marks", ...slug.split("/"), "mark.md");
/** The printed World's own fold: where it says each mark stands, or null where it holds none. Never read off a path. */
const folded = () => { const m = new Map(JSON.parse(readFileSync(join(WORLD, "WORLD", "world-state.json"), "utf8")).marks.map((x) => [x.id, x])); return (slug) => m.get(slug)?.at ?? null; };
/** What the World's own checker refuses in the checkout as it stands: each error, by file. */
const refusals = () => JSON.parse(spawnSync(process.execPath, [join(WORLD, "tools", "mark-lint.mjs"), "--json"], { cwd: WORLD, encoding: "utf8", maxBuffer: 1 << 28 }).stdout).findings.filter((f) => f.sev === "ERROR").map((f) => `${f.file}: ${f.msg}`);
const inFold = () => new Set(JSON.parse(readFileSync(join(WORLD, "WORLD", "world-state.json"), "utf8")).marks.map((x) => x.id));
const inWorld = () => { const at = folded(); return Object.fromEntries(Object.entries(MARKS).map(([k, s]) => [k, at(s) !== null])); };
const alerts = (handles) => as("office_api", (c) => alertsFor(handles, { now: new Date(opens(B) + 3600e3), store: async () => c, worldIds: async () => new Set() }));

test("THE ROAD: the late stamp saves nothing at A, and at B it brings back exactly the mark it still stands behind", { skip, timeout: 900000 }, async (t) => {
  await as("world2_owner", async (c) => {
    await c.query("TRUNCATE settlement_publications, world_snapshot_folds, world_snapshots, world_snapshot_marks, mark_versions, world_snapshot_register, register_versions, escrow_projection, acts, claims, marks, windows, projection_heads, households, household_pins, settlements CASCADE");
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $3, 'open')", [W0, at(opens(W0)), at(opens(W0 + 1))]);
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('world-marks', $1, now())", [LAW_SHA]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES
      ('rabbit', 0, 'Rabbit', ARRAY['sable', 'mari'], '2026-08-01', 'sable', '[]'), ('otter', 1, 'Otter', ARRAY['rei'], '2026-08-01', 'rei', '[]')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01'), ('rei', 'rei', 205, '2026-08-01'), ('mari', 'mari', 206, '2026-08-01')");
    await c.query("INSERT INTO settlements (number, tag_sha, published_at, window_id, blessed_at) VALUES (90000, $1, '2026-11-01T06:00:00Z', NULL, '2026-11-01T06:00:00Z')", [LAW_SHA]);
    const paths = new Set(git(WORLD, "ls-tree", "-r", "--name-only", BASE_SHA, "--", "WORLD/marks").split("\n").filter(Boolean));
    await seedPublications((q, a) => c.query(q, a), seedRowsOf(git(WORLD, "show", `${BASE_SHA}:WORLD/settlement-publications.json`), (p) => paths.has(p)));
    for (const [i, m] of FIRST.entries()) await c.query(
      `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data, parent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::box, 'standing', $9, $10, (SELECT id FROM marks WHERE slug = $11))`,
      [`e0000000-0000-4000-8000-0000000000${String(i + 1).padStart(2, "0")}`, m.slug, m.kind ?? "sited", m.data.by, m.data.by === "rei" ? "hh:otter" : "hh:rabbit", m.body,
        m.at ? JSON.stringify({ at: m.at, extent: m.extent }) : null, m.at ? box(m.at, m.extent) : null, W0, JSON.stringify(m.data), m.of?.slug ?? null]);
  });
  const refusedBefore = refusals();
  // W0 seals the pinned World as the last printed settlement
  ledger(mint.rulesLine("2026-06-12"), mint.giftLine({ date: "2026-09-01", handle: "rei", n: 20, slug: "seed", by: "the-town" }),
    mint.giftLine({ date: "2026-09-01", handle: "sable", n: 20, slug: "seed", by: "the-town" }), ...FIRST.map((m) => stake(m.slug)), stake(OTHER_BELL));
  await clear(W0);
  assert.equal(spawnSync(process.execPath, [TOOL("settlement-seal.mjs"), "--through", String(W0), "--world-repo", WORLD], { cwd: ROOT, env: childEnv() }).status, 0);
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [BASE_SHA, W0]);

  const born = await markOf(MARKS.kept), bytes = readFileSync(fileOf(MARKS.kept), "utf8");
  const nestedBytes = readFileSync(join(WORLD, NESTED.path), "utf8");
  const pairBytes = new Map(PAIRS.map((m) => [m.slug, readFileSync(join(WORLD, m.path), "utf8")]));

  // A: the stamps come out before the pin; the late ones land after it
  ledger(...["kept", "gone", "never", "nested", "again"].map((k) => unstake(MARKS[k])), ...PAIRS.map((m) => unstake(m.slug)));
  await putForward(A, NEWCOMER, { x: -99000, y: -91000 }, { filed: opens(A + 1) + 20e3 });
  await leaveNote(A, OTHER_BELL, YARD, "another bell");   // the bell's file is still on main, so A's settlement holds this one (WLD-230)
  await clear(A, { inTheGap: () => ledger(stake(MARKS.kept), stake(MARKS.nested), stake(MARKS.gone), stake(NEWCOMER), stake(MARKS.again, "sable"),
    ...[MAST_NAME, HULL_NAME, HULL, HULL_NOTE, BELL, ON_BELL, BUOY, KNOT, PEG].map((m) => stake(m.slug))) });
  const gone = await publish(A);
  t.diagnostic(`after A: ${JSON.stringify(await statusOf())}; in the printed World: ${JSON.stringify(inWorld())}`);
  assert.deepEqual(await statusOf(), { early: "standing", kept: "retired", gone: "retired", never: "retired", nested: "retired", again: "retired" }, "A is judged on A's own pin: no rescue inside A");
  assert.deepEqual(inWorld(), { early: true, kept: false, gone: false, never: false, nested: false, again: false });
  assert.deepEqual(gone.removed.map((g) => g.path).sort(), FIRST.filter((m) => !STAYS.includes(m) && m.slug !== MARKS.early).map((m) => m.path).sort(), "the printout takes their files, the old filing's included");
  const told = (await alerts(["sable", "rei"])).alerts;
  assert.deepEqual(told.map((a) => a.about.mark).sort(), [MARKS.gone, MARKS.kept, MARKS.nested, MARKS.never, MARKS.again, ...PAIRS.map((m) => m.slug)].sort());
  assert.ok(told.every((a) => a.kind === "mark-taken" && a.message.includes(` settlement. ${LATE_STAMP_WORDS} It's back in your household's drafts`)), "until B, the household hears that a late stamp counts at the next settlement");
  assert.deepEqual(await read("SELECT status, window_id FROM claims WHERE slug = $1", [NEWCOMER]), [{ status: "pending", window_id: B }], "the new claim's carry (#5406) is as it was");

  // SABLE STAKES AGAIN ANYWAY, at the real stake door over this ledger: the draft A wrote back goes forward with the second stamp
  const second = await atTheStakeDoor("sable", MARKS.again);
  assert.deepEqual([second.put_forward, second.applied, second.mark_escrow_before, second.mark_escrow_after], [true, 1, 1, 2], JSON.stringify(second));
  assert.match(second.effect, /it is on the public docket now/);
  assert.ok(!(await alerts(["sable"])).alerts.some((a) => a.about.mark === MARKS.again), "put forward, it is no longer said to be out");
  // and the neighbour whose stamp was late can't pay twice: the door refuses before the ledger
  const neighbour = await atTheStakeDoor("rei", MARKS.kept);
  assert.deepEqual([neighbour.code, neighbour.defect], [422, `"${MARKS.kept}" is not standing — it returned to your drafts`]);

  // B: one late stamp is still there, one has come out. And rei leaves a new note on the yard, and one on the quay
  ledger(unstake(MARKS.gone), stake(NEW_NOTE), stake(OTHER_KNOT));
  await leaveNote(B, NEW_NOTE, YARD, "a new note");
  await leaveNote(B, OTHER_KNOT, QUAY, "another knot");
  const draftOf = (slug) => read("SELECT * FROM claims WHERE slug = $1 AND status = 'draft'", [slug]);
  const nameDraft = await draftOf(MAST_NAME.slug);
  const pinB = git(TOWN, "rev-parse", "HEAD");
  const rows = await read("SELECT (SELECT count(*)::int FROM acts) AS acts, (SELECT count(*)::int FROM claims) AS claims");
  const saidB = await clear(B, { inTheGap: () => ledger(unstake(MARKS.kept), stake(MARKS.never)) });
  assert.deepEqual(await read("SELECT (SELECT count(*)::int FROM acts) AS acts, (SELECT count(*)::int FROM claims) AS claims"), rows, "no act and no claim is written for it");
  const printed = await publish(B);
  t.diagnostic(`after B: ${JSON.stringify(await statusOf())}; in the printed World: ${JSON.stringify(inWorld())}`);
  assert.equal((await read("SELECT status FROM claims WHERE slug = $1", [NEWCOMER]))[0].status, "locked", "the new claim locks at B, as it did");
  assert.deepEqual(await statusOf(), { early: "standing", kept: "standing", gone: "retired", never: "retired", nested: "standing", again: "standing" },
    "LAW: \"If the stamp is still behind the mark by then, the mark goes back where it stood\"");
  assert.deepEqual(inWorld(), { early: true, kept: true, gone: false, never: false, nested: true, again: true }, "and the printed World holds it, not only the store");
  const back = await markOf(MARKS.kept);
  assert.deepEqual([back.id, back.body, back.geometry, back.owner, back.household], [born.id, born.body, born.geometry, born.owner, born.household], "the same mark, where it stood");
  assert.equal(readFileSync(fileOf(MARKS.kept), "utf8"), bytes, "the same file, byte for byte");
  assert.deepEqual(printed.written.map((w) => w.id).sort(), [NEWCOMER, NEW_NOTE, MARKS.kept, MARKS.nested, MARKS.again, HULL.slug, HULL_NAME.slug, HULL_NOTE.slug, BELL.slug, ON_BELL.slug, BUOY.slug, KNOT.slug, PEG.slug].sort(), "the printout writes the marks that came back and the new claims, nothing else");

  // ONE MARK, BOTH STAMPS BEHIND IT, THEIRS TO TAKE HOME
  assert.deepEqual(await read("SELECT count(*)::int AS n, min(id::text) AS id FROM marks WHERE slug = $1", [MARKS.again]), [{ n: 1, id: `e0000000-0000-4000-8000-${String(FIRST.findIndex((m) => m.slug === MARKS.again) + 1).padStart(12, "0")}` }], "one mark, the one it always was");
  assert.deepEqual(await read("SELECT holder, n FROM escrow_projection WHERE town_sha = $1 AND mark = $2", [pinB, MARKS.again]), [{ holder: "sable", n: 2 }]);
  assert.deepEqual(await draftOf(MARKS.again), [], "and no draft of it left over");
  const home = engine.worldUnstakeApply(TOWN, { handle: "sable", mark: MARKS.again, n: 2, date: DAY }, pem);
  assert.deepEqual([home.applied, home.mark_escrow_after, (await heldFor(TOWN, "sable", { env: {} })).liquid], [2, 0, 20], "both come home: sable holds what sable held");

  // A MARK WHOSE PARENT IS OUT STAYS OUT, AND SAYS WHY; BOTH BACK, EACH FILES UNDER ITS PARENT AGAIN
  assert.deepEqual([(await markOf(MAST.slug)).status, (await markOf(MAST_NAME.slug)).status, existsSync(join(WORLD, MAST_NAME.path)), existsSync(join(WORLD, MAST.path))], ["retired", "retired", false, false]);
  assert.deepEqual(await draftOf(MAST_NAME.slug), nameDraft, "its draft is as it was");
  const registry = JSON.parse(readFileSync(join(WORLD, "WORLD", "settlement-publications.json"), "utf8")).published;
  assert.ok(!(MAST.slug in registry) && !(MAST_NAME.slug in registry));
  const loaded = new Map((await import(pathToFileURL(join(WORLD, "tools", "marks-fold.mjs")).href)).loadMarks(join(WORLD, "WORLD", "marks")).map((m) => [m.id, m]));
  // THE SAME MARK, NOT A NEW ONE (Bevel, 2026-12-29): each goes back to the place it was last saved at, under the mark it continues. That holds
  // for a name another household left before its folder rule (POS-1874), and for a mark filed inside a neighbour's folder. A new note beside
  // them is filed by the rule.
  const officeFiles = filedPathOfAt(WORLD, git(WORLD, "rev-parse", "HEAD"));
  for (const m of [HULL, HULL_NOTE, HULL_NAME, BELL, ON_BELL, BUOY, KNOT]) {
    const path = m.path;
    assert.equal(readFileSync(join(WORLD, path), "utf8"), pairBytes.get(m.slug), `${m.slug}: the same file`);
    assert.deepEqual([registry[m.slug]?.path, officeFiles(m.slug)], [path, path], `${m.slug}: the World's list and the Office both look for it there`);
    assert.equal(loaded.get(m.slug)?._parentMarkId ?? null, (m === BUOY ? HULL : m.of)?.slug ?? null, `${m.slug}: the World reads it under the mark it continues`);
  }
  assert.deepEqual((await read("SELECT slug FROM claims WHERE status = 'draft' ORDER BY slug")).map((r) => r.slug), [MARKS.gone, MARKS.never, MAST.slug, MAST_NAME.slug].sort(), "the drafts A returned: only the marks still out keep theirs");
  assert.deepEqual([registry[NESTED.slug]?.path, officeFiles(NESTED.slug), readFileSync(join(WORLD, NESTED.path), "utf8")], [NESTED.path, NESTED.path, nestedBytes], "a mark filed inside the yard: the same file at the same place, its numbers that folder's");
  assert.deepEqual([NESTED, BUOY].map((m) => folded()(m.slug)), [NESTED.at, BUOY.at], "and each stands where it stood, the one whose frame came back with it too");
  assert.deepEqual([registry[PEG.slug]?.path, existsSync(join(WORLD, MAST.path)), folded()(PEG.slug)], [PEG.path, false, PEG.at], "and so does one whose frame is gone for good: the same folder, its numbers the World's own");
  assert.deepEqual([registry[NEW_NOTE]?.path, loaded.get(NEW_NOTE)?._parentMarkId], ["WORLD/marks/sable/the-yard/rei/a-new-note/mark.md", YARD.slug], "a new note is filed under its maker's name, then its title");
  assert.deepEqual(refusals().filter((f) => !refusedBefore.includes(f)), [], "and the World's own checker refuses nothing it didn't before");
  // and sable's own bell, held at A by the file rei's bell still had there, isn't written over the one that came back
  // (asked again at B, like every held note: POS-2025); nor is rei's own knot, which locked at B as sable's came back. B's seal holds both, and says
  // that each place is a returning mark's, not a file on main
  assert.deepEqual([printed.held_path_collision, printed.sealed_held], [[], [{ slug: OTHER_KNOT, held: "filing-collision", path: KNOT.path, held_by_filing_of: KNOT.slug },
    { slug: OTHER_BELL, held: "filing-collision", path: BELL.path, held_by_filing_of: BELL.slug }]]);
  assert.equal(heldFiling({ settled_window: B, held_path_collision: sealHeldOf(printed.sealed_held) }, OTHER_BELL, A)?.held_by_filing_of, BELL.slug, "sable's receipt says whose place it is, in the words it already has");
  assert.match(saidB, new RegExp(`held: ${OTHER_KNOT} — its filing ${KNOT.path} is ${KNOT.slug}'s, which a late stamp brings back to it in this same settlement`));
  for (const [slug, value] of [[OTHER_BELL, "another bell"], [OTHER_KNOT, "another knot"]]) {
    const [row] = await read("SELECT status, owner, body, data->>'value' AS value, data->>'parent_id' AS parent FROM marks WHERE slug = $1", [slug]);
    assert.deepEqual(row, { status: "standing", owner: slug.split("/")[0], body: `${slug}, invented.`, value, parent: slug === OTHER_BELL ? YARD.slug : QUAY.slug }, `${slug}: its row and words are kept`);
    assert.deepEqual([loaded.has(slug), slug in registry, officeFiles(slug)], [false, false, null], `${slug}: neither printed, nor counted as published, nor filed under another name`);
  }
  assert.equal(printed.summary.written, printed.written.length);
  const { late_stamp } = (await read("SELECT receipts FROM windows WHERE id = $1", [B]))[0].receipts;
  const [{ town_sha: pinA }] = await read("SELECT town_sha FROM windows WHERE id = $1", [A]);
  assert.deepEqual(late_stamp, { town_sha: pinB, not_restored: [{ slug: MAST_NAME.slug, stamps: 1, why: `it continues ${MAST.slug}, which isn't in the World` }], unchecked: [],
    restored: await Promise.all([BELL.slug, ON_BELL.slug, KNOT.slug, BUOY.slug, HULL.slug, MARKS.kept, MARKS.nested, PEG.slug, HULL_NOTE.slug, HULL_NAME.slug].map(async (slug) => (
    { slug, id: (await markOf(slug)).id, left_window: A, left_town_sha: pinA, stamps: 1 }))) }, "the receipt names each mark, the window that took it, and both ledger commits");
  assert.deepEqual((await alerts(["sable", "rei"])).alerts.map((a) => [a.kind, a.about.mark, a.message.includes(LATE_STAMP_WORDS)]).sort(),
    [["escrow-on-missing-mark", MAST_NAME.slug, false], ...[MARKS.gone, MARKS.never, MAST.slug, MAST_NAME.slug].map((m) => ["mark-taken", m, false])].sort(), "a mark that is back is no longer said to have left, and the marks still out are promised nothing");
});

// deploy/world2-clearing.sh, over twelve hours late: it refreshes its checkout of the town once, then clears each window that is due.
test("A LATE RUN: three windows on one refresh of the town are one reading. A stamp signed just after the first is heard once the town is refreshed again, and the household is told to wait until then", { skip, timeout: 900000 }, async () => {
  const [X, Y, Z, NEXT] = [1, 2, 3, 4].map((n) => B + n), lamp = MARKS.early;
  const checkout = join(tempDir("late-stamp-checkout-"), "town");
  const refresh = () => { if (existsSync(checkout)) git(checkout, "pull", "-q", "--ff-only"); else execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", TOWN, checkout]); };
  ledger(unstake(lamp));
  refresh();
  const read1 = git(checkout, "rev-parse", "HEAD");
  await clear(X, { town: checkout, inTheGap: () => ledger(stake(lamp)) });
  assert.equal((await markOf(lamp)).status, "retired");
  for (const w of [Y, Z]) {
    await clear(w, { town: checkout });
    const [{ town_sha, receipts }] = await read("SELECT town_sha, receipts FROM windows WHERE id = $1", [w]);
    assert.equal(town_sha, read1, "the fixture: the same commit, ingested again");
    assert.deepEqual(receipts.late_stamp.unchecked.filter((u) => u.slug === lamp), [{ slug: lamp, why: `the ledger was read at town ${read1.slice(0, 8)}, the commit it was read at when the mark left: nothing newer to count` }]);
    assert.equal((await markOf(lamp)).status, "retired");
  }
  const [told] = (await alerts(["sable"])).alerts.filter((a) => a.about.mark === lamp);
  assert.ok(told.message.includes(LATE_STAMP_WORDS));
  refresh();
  await clear(NEXT, { town: checkout });
  assert.equal((await markOf(lamp)).status, "standing");
  assert.deepEqual((await read("SELECT receipts->'late_stamp'->'restored' AS back FROM windows WHERE id = $1", [NEXT]))[0].back.map((r) => [r.slug, r.left_window, r.left_town_sha, r.stamps]), [[lamp, X, read1, 1]]);
});

// Three names rei left on the yard before POS-1874 (a sign, a flag, a fan), and the notes sable leaves under the same titles while they are out.
test("THE PLACE IS TAKEN: a returning mark is held while another note stands where it was, and asked again at every settlement; the first that finds its place free prints it there, with nothing more asked. Nothing is written over anything, and no settlement stops", { skip, timeout: 900000 }, async (t) => {
  const [X, Y, BLIND, H1, H2, H3, H4, H5, H6, H7] = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((n) => B + n);
  const checkout = join(tempDir("late-stamp-taken-"), "town");
  const refresh = () => git(checkout, "pull", "-q", "--ff-only");
  const sables = (m) => `sable/${m.slug.split("/")[1]}`, OUT = [SIGN, FLAG, FAN];
  const original = new Map(OUT.map((m) => [m.slug, readFileSync(join(WORLD, m.path), "utf8")])), refusedBefore = refusals();
  const main = (m) => (existsSync(join(WORLD, m.path)) ? readFileSync(join(WORLD, m.path), "utf8").match(/^by: (.+)$/m)[1] : null);
  const elsewhere = (m) => existsSync(join(WORLD, "WORLD/marks/sable/the-yard/rei", m.slug.split("/")[1], "mark.md"));
  const states = async () => Object.fromEntries(await Promise.all(OUT.map(async (m) => [m.slug, (await markOf(m.slug)).status])));
  const all = (v) => Object.fromEntries(OUT.map((m) => [m.slug, v]));
  const bench = async (w) => { const slug = `sable/bench-${w}`; await putForward(w, slug, { x: -99000, y: -92000 - 20 * w }); return slug; };
  const heldBy = (p, m) => p.sealed_held.find((h) => h.slug === m.slug)?.held_by_filing_of ?? null;

  ledger(...OUT.map((m) => unstake(m.slug)), ...OUT.map((m) => stake(sables(m))), stake("sable/a-post"), stake(MARI_SIGN), ...[BLIND, H2, H5].map((w) => stake(`sable/bench-${w}`)));
  execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", TOWN, checkout]);
  await clear(X, { town: checkout, inTheGap: () => ledger(...OUT.map((m) => stake(m.slug))) });
  await publish(X);
  for (const m of OUT) await leaveNote(Y, sables(m), YARD, "sable's");
  await clear(Y, { town: checkout });   // the same reading of the town: rei's marks wait, and sable's notes are filed
  await publish(Y);
  const theirs = new Map(OUT.map((m) => [m.slug, readFileSync(join(WORLD, m.path), "utf8")]));
  assert.deepEqual(OUT.map(main), ["sable", "sable", "sable"], "the fixture: sable's notes are filed where rei's were");
  refresh();

  // THE WORLD'S PAST CAN'T BE READ: as the box has it, the clearing's own checkout holds the last printout and the law, and no commit before them.
  // Only rei's marks wait. An unrelated note whose place is taken is held as ever, and an unrelated bench is printed.
  const shallow = join(tempDir("late-stamp-shallow-"), "world");
  execFileSync("git", ["clone", "-q", "--depth", "1", pathToFileURL(WORLD).href, shallow]);
  git(shallow, "fetch", "-q", "--depth", "1", "origin", LAW_SHA);
  assert.equal(git(shallow, "rev-list", "--count", "HEAD"), "1");
  /** That checkout again, as the box refreshes it before each clearing: the World as last printed, and no past. */
  const latest = () => { git(shallow, "fetch", "-q", "--depth", "1", "origin", "main"); git(shallow, "reset", "-q", "--hard", "FETCH_HEAD"); return shallow; };
  await leaveNote(BLIND, "sable/a-post", YARD, "another post");
  const bench1 = await bench(BLIND);
  const said = await clear(BLIND, { town: checkout, world: ["--world-repo", shallow, "--world-history", join(shallow, "no-such-checkout")] });
  const took = (await read("SELECT printout_sha FROM world_snapshots WHERE window_id = $1", [X]))[0].printout_sha.slice(0, 12);
  assert.deepEqual(await states(), all("retired"));
  assert.deepEqual((await read("SELECT receipts->'late_stamp'->'unchecked' AS waits FROM windows WHERE id = $1", [BLIND]))[0].waits.filter((u) => u.slug in all()), OUT.map((m) => ({ slug: m.slug, why: `the World's commit that last kept its file (${took}^) could not be read` })).sort((x, y) => (x.slug < y.slug ? -1 : 1)));
  assert.match(said, new RegExp(`late stamp: ${SIGN.slug} UNCHECKED, still out, and asked again at the next settlement — .*could not be read \\(`), "and the log says why");
  assert.doesNotMatch(said, /back where it stood/);
  const p0 = await publish(BLIND);
  assert.deepEqual([p0.written.map((w) => w.id), p0.sealed_held.filter((h) => ![OTHER_BELL, OTHER_KNOT].includes(h.slug))], [[bench1], [{ slug: "sable/a-post", held: "filing-collision", path: POST.path, held_by_filing_of: POST.slug }]]);
  assert.deepEqual(p0.sealed_held.map((h) => h.slug), [OTHER_KNOT, OTHER_BELL, "sable/a-post"], "and the two notes that waited before wait on, by name (POS-2025)");

  // HELD FOR FOUR SETTLEMENTS, in each of which the rest is printed; the second can't read the World's past
  for (const w of [H1, H2, H3, H4]) {
    if (w === H3) {   // rei takes the flag down, and takes the fan's stamp home
      await read("INSERT INTO acts (at, crossing, actor, action, object, class, payload) VALUES (now(), $1, 'rei', 'withdraw', $2, 'mark', NULL)", [w, FLAG.slug]);
      ledger(unstake(FAN.slug));
    }
    if (w === H4) {   // sable's notes leave, and as the sign's place comes free sable's housemate leaves one there too
      ledger(...OUT.map((m) => unstake(sables(m))));
      await leaveNote(w, MARI_SIGN, YARD, "mari's");
    }
    const more = w === H2 ? await bench(w) : null;
    refresh();
    const log = await clear(w, w === H2 ? { town: checkout, world: ["--world-repo", latest(), "--world-history", shallow] } : { town: checkout });
    const p = await publish(w);
    assert.deepEqual(await states(), w === H1 || w === H2 ? all("standing") : { ...all("retired"), [SIGN.slug]: "standing" }, `window ${w}`);
    if (w === H1) for (const m of OUT) assert.match(log, new RegExp(`late stamp: ${m.slug} — back where it stood.*its old place is ${m.path}[\\s\\S]*held: ${m.slug} — its filing ${m.path} is ${sables(m)}'s on main`));
    if (w === H2) assert.match(log, new RegExp(`held: ${SIGN.slug} — a late stamp brought it back, and where it was last saved could not be read`));
    assert.deepEqual([p.sealed_held.find((h) => h.slug === SIGN.slug).held, heldBy(p, SIGN)], w === H2 ? ["saved-place-unread", null] : ["filing-collision", sables(SIGN)]);
    assert.deepEqual(p.written.map((x) => x.id), more ? [more] : []);
    assert.ok(!p.held_path_collision.some((h) => h.id === SIGN.slug), "what the seal holds the printout doesn't judge again");
    if (w !== H4) assert.deepEqual(OUT.map((m) => readFileSync(join(WORLD, m.path), "utf8")), OUT.map((m) => theirs.get(m.slug)), "nothing is written over sable's");
    assert.ok(!OUT.some(elsewhere), "and nothing is filed anew");
    if (w === H3) {
      assert.deepEqual([(await markOf(FLAG.slug)).retired_cause, (await markOf(FAN.slug)).retired_cause], ["settlement-withdraw", "settlement-unpublish"], "taken down by its owner; out for want of stamps, like any mark");
      assert.deepEqual((await read("SELECT slug FROM claims WHERE status = 'draft' AND slug = ANY($1)", [OUT.map((m) => m.slug)])).map((r) => r.slug), [FAN.slug], "and that one is back in rei's drafts");
    }
  }
  assert.deepEqual(OUT.map(main), [null, null, null], "all three places are free");

  // SOMETHING STANDS THERE THAT THE SEAL COULDN'T SEE: a file put on main by hand between the seal and the printout. The mark waits; the rest is printed
  const bench2 = await bench(H5);
  await clear(H5, { town: checkout });
  mkdirSync(dirname(join(WORLD, SIGN.path)), { recursive: true });
  writeFileSync(join(WORLD, SIGN.path), theirs.get(SIGN.slug).replace("by: sable", "by: someone"));
  git(WORLD, "add", "WORLD"); git(WORLD, "commit", "-qm", "by hand");
  const p5 = await publish(H5);
  assert.deepEqual([p5.written.map((w) => w.id), main(SIGN)], [[bench2], "someone"]);
  assert.deepEqual(p5.held_path_collision.map((h) => [h.id, h.held_by_filing_of]), [[SIGN.slug, "someone/a-sign"]]);
  assert.equal(p5.sealed_held.find((h) => h.slug === MARI_SIGN).held_by_filing_of, SIGN.slug, "mari's note waits for the returning mark, whose place it is");
  git(WORLD, "rm", "-q", SIGN.path); git(WORLD, "commit", "-qm", "and taken away again");

  // FREE: it is printed there, by itself, at the first settlement whose last printout shows the place free
  await clear(H6, { town: checkout });
  assert.deepEqual((await publish(H6)).written, []);
  await clear(H7, { town: checkout });
  const p6 = await publish(H7);
  assert.deepEqual(p6.written, [{ id: SIGN.slug, path: SIGN.path }]);
  assert.equal(readFileSync(join(WORLD, SIGN.path), "utf8"), original.get(SIGN.slug), "the same file, byte for byte");
  assert.deepEqual([FLAG, FAN].map(main), [null, null], "the one taken down and the one with no stamps stay out, though their places are free");
  assert.deepEqual([(await markOf(MARI_SIGN)).status, inFold().has(MARI_SIGN)], ["standing", false], "and mari's note, left there as the first one went, is the one that waits");
  const registry = JSON.parse(readFileSync(join(WORLD, "WORLD", "settlement-publications.json"), "utf8")).published;
  assert.deepEqual([registry[SIGN.slug]?.path, FLAG.slug in registry, FAN.slug in registry, MARI_SIGN in registry], [SIGN.path, false, false, false]);
  assert.deepEqual(refusals().filter((f) => !refusedBefore.includes(f)), []);
});

// What the printout meets that the seal couldn't see. Rei's kite is the returning mark whose place somebody fills by hand after the seal;
// the drum is printed and then taken off main by hand; the horn is printed by a settlement that couldn't read the World's rules (every
// morning's, POS-1875); mari's lute comes back while mari is on no household's list; and
// the crate comes back into a folder where somebody has just put a mark by hand that no fold has placed yet.
test("NOTHING ELSE WAITS: a returning mark the printout can't file is left out with whatever hangs on it, however deep, and everything else is printed; all of it is printed once it can be. One already printed is no longer looked for", { skip, timeout: 900000 }, async () => {
  const [{ open }] = await read("SELECT max(id) AS open FROM windows"), [K1, K2, K3, K4, K5, K6, K7, K8, K9] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => open + n);
  const OUT = [KITE, DRUM, HORN, LUTE, CRATE], original = new Map(OUT.map((m) => [m.slug, readFileSync(join(WORLD, m.path), "utf8")]));
  const T1 = "rei/a-tail", T2 = "sable/on-the-tail", T3 = "sable/a-string", T4 = "rei/on-the-crate", at_ = (p) => existsSync(join(WORLD, p)), kiteDir = dirname(KITE.path);
  const files = { [T1]: `${kiteDir}/a-tail/mark.md`, [T2]: `${kiteDir}/a-tail/sable/on-the-tail/mark.md`, [T3]: `${kiteDir}/sable/a-string/mark.md`, [T4]: `${dirname(CRATE.path)}/rei/on-the-crate/mark.md` };
  const registry = () => JSON.parse(readFileSync(join(WORLD, "WORLD", "settlement-publications.json"), "utf8")).published;
  const byHand = (put, take = [], crane = null) => {   // `crane`: who the placed mark above the crate is by
    if (crane) { mkdirSync(dirname(join(WORLD, MAST.path)), { recursive: true }); writeFileSync(join(WORLD, MAST.path), `---\nkind: sited\nby: ${crane}\ndate: 2026-08-20\nat: { x: -92000, y: -93000 }\nextent: { w: 4, h: 4 }\n---\n\nBy hand.\n`); }
    for (const p of put) { mkdirSync(dirname(join(WORLD, p)), { recursive: true }); writeFileSync(join(WORLD, p), "---\nkind: naming\nby: someone\ndate: 2026-08-20\nvalue: X\n---\n\nBy hand.\n"); }
    for (const p of take) git(WORLD, "rm", "-q", p);
    git(WORLD, "add", "WORLD"); git(WORLD, "commit", "-qm", "by hand");
  };
  const home = (on) => read(on ? "UPDATE households SET residents = ARRAY['sable', 'mari'] WHERE slug = 'rabbit'" : "UPDATE households SET residents = ARRAY['sable'] WHERE slug = 'rabbit'")
    .then(() => read(on ? "INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('mari', 'mari', 206, '2026-08-01')" : "DELETE FROM household_pins WHERE handle = 'mari'"));
  const bench = async (w) => { const slug = `sable/bench-${w}`; ledger(stake(slug)); await putForward(w, slug, { x: -99000, y: -92000 - 20 * w }); return slug; };
  const wrote = (p) => p.written.map((w) => w.id).sort();

  ledger(...OUT.map((m) => unstake(m.slug)));
  await clear(K1, { inTheGap: () => ledger(...OUT.map((m) => stake(m.slug))) });
  await publish(K1);
  assert.deepEqual(OUT.map((m) => at_(m.path)), OUT.map(() => false));

  // a morning: its checkout doesn't hold the law, so no mark is registered. A file is put at the kite's place by hand, and mari has no household
  const nolaw = join(tempDir("late-stamp-nolaw-"), "world");
  execFileSync("git", ["clone", "-q", "--depth", "1", pathToFileURL(WORLD).href, nolaw]);
  await home(false);
  const b2 = await bench(K2);
  await clear(K2, { world: ["--world-repo", nolaw, "--world-history", WORLD] });
  assert.match((await read("SELECT receipts->'settlement'->>'rules' AS rules FROM windows WHERE id = $1", [K2]))[0].rules, /could not be read/, "the fixture");
  byHand([KITE.path], [], "someone");
  assert.deepEqual(wrote(await publish(K2)), [DRUM.slug, HORN.slug, CRATE.slug, b2].sort());
  assert.deepEqual(folded()(CRATE.slug), CRATE.at, "the crate stands where it stood, its numbers from the mark that is above it now");
  for (const m of [DRUM, HORN]) assert.equal(readFileSync(join(WORLD, m.path), "utf8"), original.get(m.slug));

  // the evening after registers what that morning printed, and is printed itself
  const b3 = await bench(K3);
  ledger(stake(T4));
  await leaveNote(K3, T4, CRATE, "on the crate");
  await clear(K3);
  const p3 = await publish(K3);
  assert.deepEqual([wrote(p3), p3.held_path_collision.map((h) => [h.id, h.crossing_output])], [[T4, b3].sort(), [[LUTE.slug, "no-sealed-household"]]]);
  assert.deepEqual([DRUM, HORN].map((m) => registry()[m.slug]), [DRUM, HORN].map((m) => ({ household: "otter", path: m.path, class: "commons" })));
  byHand([], [KITE.path]);
  await clear(K4);
  assert.deepEqual(wrote(await publish(K4)), []);

  // the kite's place is free, and a note is left on it, and a note on that; then its place is filled by hand again
  ledger(stake(T1), stake(T2), stake(T3));
  await leaveNote(K5, T1, KITE, "a tail");
  const b5 = await bench(K5);
  await clear(K5);
  byHand([KITE.path]);
  assert.deepEqual(wrote(await publish(K5)), [b5], "the kite and its tail are left out, and the rest is printed");
  await leaveNote(K6, T2, { slug: T1 }, "on the tail");
  await leaveNote(K6, T3, KITE, "a string");
  const b6 = await bench(K6);
  await clear(K6);
  assert.deepEqual(wrote(await publish(K6)), [b6], "and so at the next, with two more notes hanging there");
  byHand([], [KITE.path]);
  await clear(K7);
  await publish(K7);

  // two files are taken off main by hand: the drum's, brought back and printed since, and the post's, which never left
  byHand([], [DRUM.path, POST.path]);
  await home(true);
  await clear(K8);
  assert.deepEqual(wrote(await publish(K8)), [KITE.slug, LUTE.slug, T1, T2, T3].sort(), "the kite, all that hangs on it, and the lute, by themselves; not the drum");
  for (const m of [KITE, LUTE]) assert.equal(readFileSync(join(WORLD, m.path), "utf8"), original.get(m.slug));
  for (const [slug, path] of Object.entries(files)) assert.deepEqual([registry()[slug]?.path, at_(path)], [path, true], slug);
  await clear(K9);
  assert.deepEqual(wrote(await publish(K9)), ["sable/a-post"], "neither of the two; but sable's note, which waited for the post's place, has it now (POS-2025)");
  assert.deepEqual([at_(DRUM.path), /^by: sable$/m.test(readFileSync(join(WORLD, POST.path), "utf8"))], [false, true]);
});

test("THE LEDGER EMPTIED: every open stake in the town comes home before the next reading. It is read, and its answer is zero: the hearing is over, and a stamp by the settlement after brings nothing back by itself", { skip, timeout: 900000 }, async () => {
  const [X, Y, Z] = [24, 25, 26].map((n) => B + n), lamp = MARKS.early;
  ledger(unstake(lamp));
  await clear(X, { inTheGap: () => ledger(stake(lamp)) });
  assert.equal((await markOf(lamp)).status, "retired");
  ledger(...[...engine.worldStakeState(TOWN).positions].filter(([, n]) => n > 0).map(([key, n]) => { const i = key.lastIndexOf("|"); return mint.worldUnstakeLine({ date: DAY, mark: key.slice(0, i), handle: key.slice(i + 1), n }); }));
  await clear(Y);
  const [{ town_sha, receipts }] = await read("SELECT town_sha, receipts FROM windows WHERE id = $1", [Y]);
  // one of each for every room in the scratch town: the three made above, and any that holds code a town tool imports (copyTownTools)
  const rooms = readdirSync(join(TOWN, "WHITE_PAGES"), { withFileTypes: true }).filter((e) => e.isDirectory()).length;
  assert.ok(rooms >= 3);
  assert.deepEqual(await read("SELECT (SELECT count(*)::int FROM escrow_projection WHERE town_sha = $1) AS escrow, (SELECT count(*)::int FROM stamp_projection WHERE town_sha = $1) AS stamps, (SELECT count(*)::int FROM town_roll WHERE town_sha = $1) AS roll", [town_sha]),
    [{ escrow: 0, stamps: rooms, roll: rooms }], "what the town's own ingest leaves of an emptied ledger");
  assert.equal(receipts.late_stamp, undefined, "nobody waits");
  ledger(stake(lamp));
  await clear(Z);
  assert.equal((await markOf(lamp)).status, "retired");
});
