// settlement-printout.test.mjs — POS-1025: THE SETTLEMENT PRINTS ITS SEALED SNAPSHOT, TAGS IT, AND RECORDS IT.
// suite-file-timeout: 600000
//
// Darko 2026-11-13: POS-365/a "Printout only"; POS-1025/a "Every settlement" (the tag only after the printout,
// never rewritten); POS-1025/c "Report only" (nothing decided after the seal). On a real store and a real
// world tree (a full checkout of the office's pinned world clone, with the world's own fold and reparent
// verb), with the registry seeded from that tree's own WORLD/settlement-publications.json. The marks the
// store adds are INVENTED; the one it takes is a real commons mark of the pinned world, which the
// settlement's commons rule takes because nothing in this store stands behind it.
//
//   1  print: the delta between the last printed seal and this one, and nothing else — a new mark written at
//      its filing, a taken mark's file and empty seat removed, the registry as sealed (its other 1,4xx rows
//      byte for byte), the derived files folded, one `settlement: S<n> printout` commit; a second print of
//      the same seal is `already-printed` once recorded
//   2  tag: annotated settlement/S<n> at the printout, naming the digest; again is a no-op; a tag that
//      stands anywhere else is refused, never moved
//   3  record: the store keeps the sha once and moves world-marks only for the highest printed settlement;
//      a different sha is refused; an older settlement printed late is refused before it is rendered
//
//   node --test test/settlement-printout.test.mjs
//
// Minutes by design, and too near the suite's 180 s to run without a cap of its own. On CI on 28 December 2026 it took
// 108, 116 and 171 s over CORE-311's World pin (9c7be1ce), and once passed 180 s; over the pin before it, 86 s that day.
// The runner's own speed is part of that spread, so how much of it is the pin's is not measured.
// suite-file-timeout: 600000

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedRowsOf, seedPublications } from "../world2/tools/publications-seed.mjs";
import { printSettlement, tagSettlement, recordPrintout, digestOfTagMessage, deltaOf, printedDelta, printoutMessage, effectiveWelcomePairs } from "../world2/tools/settlement-printout.mjs";
import { renderRecord } from "../world2/tools/mark-render.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
import { WORLD_PIN_ROOT } from "../src/world-tool.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const LAW_SHA = execFileSync("git", ["-C", PINNED, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const TOWN_SHA = "t".repeat(40), TOWN_SHA2 = "u".repeat(40);
const WIN = 520;
const OPENED = new Date(Date.UTC(2026, 10, 2, 5, 45, 40));

const store = await startStore({ db: "settlement_printout_test" });
after(() => store.stop());
const skip = store.skip ?? false;
const scratch = mkdtempSync(join(tmpdir(), "settlement-printout-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
const pinnedWorld = (name) => import(pathToFileURL(join(WORLD_PIN_ROOT, "tools", name)).href);
// the World's own locator of P (Wright, POS-1628): the printout subject, matched whole, from the closure the office pinned
const { PRINTOUT_SUBJECT, printoutSettlement } = await pinnedWorld("ground-welcomes.mjs");
// a FULL working tree of the pinned world (its objects are whole; only its checkout is sparse)
const WORLD = join(scratch, "world");
let ENGINE_SHA = null;   // main after the pinned engine is laid over it: what the first printout measures its own changes from
if (!skip) {
  execFileSync("git", ["clone", "-q", "--no-checkout", PINNED, WORLD]);
  git(WORLD, "checkout", "-q", "-B", "main", LAW_SHA);
  git(WORLD, "config", "user.name", "the settlement sweep (box)");
  git(WORLD, "config", "user.email", "postmark-settlement@users.noreply.github.com");
  // THE WORLD'S ENGINE IS THE ONE THE OFFICE PINNED (POS-1078; POS-1629): the office's pins stand at World 90775005, whose fold reads
  // the welcome relation the printout writes, bound to the fresh frame it is told (--printout-frame). The pinned closure is laid over this World's tools/ and committed, so the printout's own
  // fold child is that engine (and the at-head rule finds it byte-equal to the pins after each printout commit); the World's data
  // stays the pinned clone's. pinFixtureWorld names it as reviewed, as a real pin PR would.
  const PIN_TOOLS = join(ROOT, "src", "world-pins", "tools");
  for (const f of readdirSync(PIN_TOOLS)) copyFileSync(join(PIN_TOOLS, f), join(WORLD, "tools", f));
  git(WORLD, "add", "tools");
  // --allow-empty (CORE-311): when the suite's World clone stands where the office's pins were read (World 9c7be1ce holds every
  // pinned file byte for byte, src/world-pins/PINS.json), the overlay changes nothing; the commit is still made, so ENGINE_SHA
  // stays a commit of its own after LAW_SHA, as the printouts below measure from. Until 2026-12-23 the overlay always differed.
  git(WORLD, "commit", "--allow-empty", "-qm", "the World engine the office pinned");
  ENGINE_SHA = git(WORLD, "rev-parse", "HEAD").trim();
  pinFixtureWorld(WORLD);
}
const FILE = skip ? null : JSON.parse(git(WORLD, "show", `${LAW_SHA}:WORLD/settlement-publications.json`));
// A real commons mark of the pinned world, filed where its registry row says, which the store will take.
const TAKEN = skip ? null : Object.entries(FILE.published).find(([id, r]) => r.class === "commons" && existsSync(join(WORLD, r.path))
  && /^by:\s*(.+)$/m.exec(readFileSync(join(WORLD, r.path), "utf8"))?.[1]?.trim() === id.split("/")[0]);

async function owner(fn) {
  const c = await store.connect("world2_owner");
  try { return await fn(c); } finally { await c.end(); }
}
const read = (sql, args = []) => owner(async (c) => (await c.query(sql, args)).rows);
async function asClearing(fn) {
  const c = await store.connect("clearing_job");
  try { return await fn((t, a) => c.query(t, a)); } finally { await c.end(); }
}
const box = (at, ext) => `((${at.x - ext.w / 2},${at.y - ext.h / 2}),(${at.x + ext.w / 2},${at.y + ext.h / 2}))`;
const EXT = { w: 4, h: 4 };
// The clearing saves its decision, and the settlement crossing seals it before it prints (POS-1025/d): each clearing here is
// followed by the crossing's seal step through its window, as on the box. Nothing these windows decide pays a town return.
const SEAL = join(ROOT, "world2", "tools", "settlement-seal.mjs");
function clear(win, { worldRepo = PINNED } = {}) {
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") };
  const r = spawnSync(process.execPath, [JOB, "--window", String(win), "--world-repo", worldRepo], { cwd: ROOT, encoding: "utf8", env });
  if (r.status !== 0) return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
  const s = spawnSync(process.execPath, [SEAL, "--through", String(win)], { cwd: ROOT, encoding: "utf8", env });
  return { code: s.status, out: `${r.stdout}\n${r.stderr}\n${s.stdout}\n${s.stderr}` };
}

const NEW = "sable/the-new-well";
let S1, S2;

test("setup: the last printed seal (S1, the pinned world's main) and the next (S2: one new mark, one taken)", { skip }, async () => {
  assert.ok(TAKEN, "the pinned world holds a commons mark filed where its row says");
  const [takenId] = TAKEN;
  await owner(async (c) => {
    await c.query("TRUNCATE settlement_publications, world_snapshot_folds, world_snapshots, world_snapshot_marks, mark_versions, world_snapshot_register, register_versions, escrow_projection, acts, claims, marks, windows, projection_heads, households, household_pins, settlements CASCADE");
    for (const id of [WIN, WIN + 1]) {
      const opens = new Date(OPENED.getTime() + (id - WIN) * 12 * 3600e3).toISOString();
      await c.query(`INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2, $2::timestamptz + interval '12 hours', 'open')`, [id, opens]);
    }
    await c.query("UPDATE windows SET status = 'closed', cleared_at = opens_at WHERE id = $1", [WIN + 1]);   // reopened below, in order
    await c.query("UPDATE windows SET status = 'open' WHERE id = $1", [WIN + 1]);
    await c.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now()), ('world-marks', $1, now())", [LAW_SHA, TOWN_SHA]);
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('rabbit', 0, 'Rabbit', ARRAY['sable'], '2026-08-01', 'sable', '[]')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01')");
    // the keeper's last tag, read by the office tick: the pinned world carries real settlement tags, and the
    // settlement continues past every number the store has named
    await c.query("INSERT INTO settlements (number, tag_sha, published_at, window_id, blessed_at) VALUES (90000, $1, '2026-11-01T06:00:00Z', NULL, '2026-11-01T06:00:00Z')", [LAW_SHA]);
    // the taken mark stands in the store, as the cutover's store holds it
    const at = { x: -90000, y: -90000 };
    await c.query(
      `INSERT INTO claims (id, window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug)
       VALUES ('e0000000-0000-4000-8000-000000000001', $1, 'sited', $2, 'hh:taken', 'locked', now(), 'as it stood', $3, $4::box, 1, '{}', $5)`,
      [WIN, takenId.split("/")[0], JSON.stringify({ at, extent: EXT }), box(at, EXT), takenId]);
    await c.query(
      `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
       VALUES ('e0000000-0000-4000-8000-000000000001', $1, 'sited', $2, 'hh:taken', 'as it stood', $3, $4::box, 'standing', $5, '{}')`,
      [takenId, takenId.split("/")[0], JSON.stringify({ at, extent: EXT }), box(at, EXT), WIN]);
    // At S1's town sha a stamp stands behind the taken mark; at S2's, the stamp has gone (only the new well is staked).
    await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'sable', 'hh:rabbit', 'hh:rabbit', 1, 1)`, [TOWN_SHA, takenId]);
    await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'sable', 'hh:rabbit', 'hh:rabbit', 1, 1)`, [TOWN_SHA2, NEW]);
    // THE CUTOVER: the registry, seeded from the world's own file at main, before the first new clearing
    const paths = new Set(git(WORLD, "ls-tree", "-r", "--name-only", LAW_SHA, "--", "WORLD/marks").split("\n").filter(Boolean));
    const seeded = await seedPublications((t, a) => c.query(t, a), seedRowsOf(JSON.stringify(FILE), (p) => paths.has(p)));
    assert.equal(seeded.status, "seeded");
  });
  // S1: window WIN seals; it is the last printout, which is the pinned world's main
  let r = clear(WIN);
  assert.equal(r.code, 0, r.out);
  await owner(async (c) => {
    await c.query("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [LAW_SHA, WIN]);
    await c.query("UPDATE projection_heads SET sha = $1 WHERE repo = 'town'", [TOWN_SHA2]);   // the town moves on
  });
  // S2: a new mark is put forward and locks; the taken mark has no stamp behind it, and the settlement takes it
  await owner((c) => c.query(
    `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
     VALUES ($1, 'sited', 'sable', 'hh:rabbit', 'pending', 'A well, new this window.', $2, $3::box, 1, $4, $5)`,
    [WIN + 1, JSON.stringify({ slug: NEW, at: { x: -91000, y: -91000 }, extent: EXT }), box({ x: -91000, y: -91000 }, EXT),
      JSON.stringify({ by: "sable", date: "2026-11-02" }), NEW]));
  r = clear(WIN + 1);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, new RegExp(`${takenId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} a commons mark with no stamps behind it`));
  [S1, S2] = await read("SELECT window_id, sealed_settlement, digest FROM world_snapshots ORDER BY window_id");
  assert.equal(S2.sealed_settlement, S1.sealed_settlement + 1);
});

test("1 · PRINT, DELAYED PAST A HOUSEHOLD CHANGE: the sealed delta and nothing else — the new mark at its sealed filing, the taken file and its seat gone, the registry as sealed, the fold, one commit", { skip, timeout: 240000 }, async () => {
  const [takenId, takenRow] = TAKEN;
  // AFTER S2 SEALED, BEFORE IT PRINTS (the review of #1022, Rivet's fix 2): sable leaves Rabbit for a new house,
  // Otter, in the live register, and the live marks row follows. The seal named Rabbit; the printout files from the
  // seal, so the delayed print renders exactly the tree a prompt one would have.
  await owner(async (c) => {
    await c.query("DELETE FROM households WHERE slug = 'rabbit'");
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('otter', 1, 'Otter', ARRAY['sable'], '2026-11-03', 'sable', '[]')`);
    await c.query("UPDATE marks SET household = 'hh:otter' WHERE slug = $1", [NEW]);
  });
  // POS-1629, BEFORE THE FOLD AND OVER A STALE ONE: main carries an earlier carrier that cannot be read. The World's fold never reads a
  // malformed carrier as empty (it refuses), so this printout folds only if it wrote its own relation first, over this one.
  writeFileSync(join(WORLD, "WORLD", "ground-welcomes.json"), `${JSON.stringify({ format: "postmark-ground-welcomes", version: 1, seal: { settlement: "S0" }, lines: "a stale carrier no fold can read" })}\n`);
  git(WORLD, "add", "WORLD/ground-welcomes.json");
  git(WORLD, "commit", "-qm", "an earlier settlement's carrier, unreadable");
  // WLD-224, THE WIRING: the pinned World predates tools/parcel-captures.mjs, so a recording stand-in of its interface sits in this
  // World's tools/ (untracked: the printout stages WORLD/ only) and answers what the World would for no capture. The printout must ask
  // it of the fold it just wrote, over what it published, with main's pre-print parents (settlement-printout-parcel-captures.test.mjs
  // holds the seam and the receipt).
  const askedPath = join(scratch, "captures-asked.json");
  const stand = join(WORLD, "tools", "parcel-captures.mjs");
  writeFileSync(stand, `import { writeFileSync } from "node:fs";
export function parcelCaptures({ state, publishedIds, priorParentOf }) {
  const ids = [...publishedIds];
  writeFileSync(${JSON.stringify(askedPath)}, JSON.stringify({ publishedIds: ids, folded: ids.filter((id) => state.marks.some((m) => m.id === id)), prior: ids.map((id) => priorParentOf(id)) }));
  return { checked: true, parcels_checked: 0, events: [] };
}`);
  let out;
  try { out = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 1 })); }
  finally { rmSync(stand, { force: true }); }
  assert.deepEqual(out.parcel_captures, { checked: true, parcels_checked: 0, events: [] }, "the World's report rides the printout's receipt");
  assert.deepEqual(JSON.parse(readFileSync(askedPath, "utf8")), { publishedIds: [NEW], folded: [NEW], prior: [null] },
    "asked over what this printout published, of the fold it just wrote, with main's parent before the print (a new mark: none)");
  assert.equal(out.filed_from?.household, "the register sealed with this settlement", "the receipt says where filing came from");
  assert.equal(out.status, "printed", JSON.stringify(out).slice(0, 600));
  assert.equal(out.settlement, S2.sealed_settlement);
  assert.deepEqual(out.written.map((w) => w.id), [NEW]);
  assert.deepEqual(out.removed.map((g) => g.slug), [takenId]);
  assert.equal(out.removed[0].path, takenRow.path);

  const head = git(WORLD, "rev-parse", "HEAD").trim();
  assert.equal(out.commit, head);
  assert.match(git(WORLD, "log", "-1", "--format=%s"), new RegExp(`^settlement: S${S2.sealed_settlement} printout — 1 written, 1 removed`), "the subject the printout's readers know");
  // POS-940 (fix c), carried onto the printout: the commit the tag blesses names its window in a Window: trailer, which the backfill prefers to the clock
  assert.match(git(WORLD, "log", "-1", "--format=%B"), new RegExp("\\n\\nWindow: " + (WIN + 1) + "\\s*$"), "the printout commit ends in its window's trailer");
  const touched = git(WORLD, "diff", "--name-only", `${ENGINE_SHA}..HEAD`).split("\n").filter(Boolean).sort();
  const newPath = out.written[0].path;
  assert.ok(touched.includes(newPath) && touched.includes(takenRow.path) && touched.includes("WORLD/settlement-publications.json"), touched.join(", "));
  assert.ok(touched.every((p) => p === newPath || p === takenRow.path || p === "WORLD/settlement-publications.json" || p.startsWith(dirname(takenRow.path))
    || ["WORLD/world-state.json", "WORLD/INDEX.md", "WORLD/region-outsiders.json", "WORLD/region-outsiders.md", "WORLD/containment.json"].includes(p)
    || p === "WORLD/ground-welcomes.json"),
    `the delta and the derived files only, no field-order rewrites: ${touched.join(", ")}`);
  // POS-1629: the printed tree's welcome relation is part of its printout commit: the thing and the ground, nothing else. This seal
  // resolves no line, so the relation is the printed records' own authored welcomes, complete (never an overlay, never left out)
  const carried = JSON.parse(git(WORLD, "show", "HEAD:WORLD/ground-welcomes.json"));
  assert.ok(Array.isArray(carried) && carried.every((p) => Object.keys(p).sort().join() === "ground,thing"), "only the thing and the ground (Darko, POS-1629/b)");
  const printedRecords = (await pinnedWorld("marks-fold.mjs")).loadMarks(join(WORLD, "WORLD", "marks"));
  const authored = (await pinnedWorld("ground-welcomes.mjs")).encodeGroundWelcomes(effectiveWelcomePairs(printedRecords, new Map()));
  assert.deepEqual(carried, authored.map((p) => ({ ...p })), "the printed records' complete effective relation");
  assert.deepEqual(out.ground_welcomes, { path: "WORLD/ground-welcomes.json", pairs: carried.length, lines: 0, omitted: [], applies: out.ground_welcomes.applies }, "and the report says so");
  // THE FRESH FRAME: the fold was told this working tree is its frame (the spawn's --printout-frame), so the stale carrier was never read
  assert.match(git(WORLD, "log", "-1", "--format=%s").trim(), PRINTOUT_SUBJECT, "and its subject is the one the World locates P by");

  const [row] = await read("SELECT slug, kind, owner, body, geometry, data FROM marks WHERE slug = $1", [NEW]);
  assert.equal(readFileSync(join(WORLD, newPath), "utf8"), renderRecord(row), "the bytes are the one serializer's, from the sealed row");
  assert.equal(newPath, `WORLD/marks/${NEW}/mark.md`, "a new mark files at its identity (Gate B)");
  assert.ok(!existsSync(join(WORLD, takenRow.path)), "the taken mark's file is gone");

  const after = JSON.parse(readFileSync(join(WORLD, "WORLD/settlement-publications.json"), "utf8")).published;
  const keys = Object.keys(after);
  assert.ok(!(takenId in after), "its registry row goes with it");
  assert.equal(keys.at(-1), NEW, "the new publication joins at the end, as the sweep's object did");
  assert.deepEqual(after[NEW].path, newPath);
  assert.equal(after[NEW].household, "rabbit", "registered under the house the seal names, never Otter, where sable lives now");
  for (const [id, r] of Object.entries(FILE.published)) if (id !== takenId) assert.deepEqual(after[id], r, `${id}: kept byte for byte`);
  assert.deepEqual(keys.filter((k) => k !== NEW), Object.keys(FILE.published).filter((k) => k !== takenId), "and in the file's own order");
});

test("1b · a RETRY before the record finds its printout already on main: the same commit, nothing printed twice under one number", { skip }, async () => {
  const head = git(WORLD, "rev-parse", "HEAD").trim();
  const again = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 1 }));
  assert.deepEqual([again.status, again.settlement, again.commit], ["already-on-main", S2.sealed_settlement, head]);
  assert.equal(git(WORLD, "rev-parse", "HEAD").trim(), head, "no second (empty) printout for the same settlement");
});

test("2 · TAG: settlement/S<n> at the printout, naming the digest; again is a no-op; a tag standing anywhere else is refused, never moved", { skip }, async () => {
  const head = git(WORLD, "rev-parse", "HEAD").trim();
  const tag = await asClearing((q) => tagSettlement(q, { world: WORLD, window: WIN + 1, commit: head }));
  assert.equal(tag.status, "tagged");
  assert.equal(tag.tag, `settlement/S${S2.sealed_settlement}`);
  assert.equal(git(WORLD, "cat-file", "-t", tag.tag).trim(), "tag", "annotated");
  assert.equal(git(WORLD, "rev-parse", `${tag.tag}^{commit}`).trim(), head);
  const msg = git(WORLD, "for-each-ref", `refs/tags/${tag.tag}`, "--format=%(contents)");
  assert.equal(digestOfTagMessage(msg), S2.digest);
  assert.match(msg, new RegExp(`\\bTown ${TOWN_SHA2}\\b`), "the town line snapshot-backfill reads: S2's own town sha");
  const again = await asClearing((q) => tagSettlement(q, { world: WORLD, window: WIN + 1, commit: head }));
  assert.equal(again.status, "already-tagged");
  await assert.rejects(asClearing((q) => tagSettlement(q, { world: WORLD, window: WIN + 1, commit: LAW_SHA })), (e) => e.reason === "tag-conflict");
  assert.equal(git(WORLD, "rev-parse", `${tag.tag}^{commit}`).trim(), head, "and it did not move");
});

test("3 · RECORD: once, the world-marks head only for the highest printed; a different sha refused; an older settlement printed late refused before it renders", { skip }, async () => {
  const head = git(WORLD, "rev-parse", "HEAD").trim();
  const rec = await asClearing((q) => recordPrintout(q, { window: WIN + 1, commit: head }));
  assert.deepEqual([rec.settlement, rec.commit, rec.head_advanced], [S2.sealed_settlement, head, true]);
  assert.equal((await read("SELECT sha FROM projection_heads WHERE repo = 'world-marks'"))[0].sha, head, "the head the class layer and the next seal read");
  const again = await asClearing((q) => recordPrintout(q, { window: WIN + 1, commit: head }));
  assert.equal(again.head_advanced, true, "a re-run is the same record");
  await assert.rejects(asClearing((q) => recordPrintout(q, { window: WIN + 1, commit: LAW_SHA })), /already printed at/);
  // S1 recorded late: kept, but it never moves the head back
  await owner((c) => c.query("UPDATE world_snapshots SET printout_sha = NULL WHERE window_id = $1", [WIN]));
  const late = await asClearing((q) => recordPrintout(q, { window: WIN, commit: LAW_SHA }));
  assert.equal(late.head_advanced, false);
  assert.equal((await read("SELECT sha FROM projection_heads WHERE repo = 'world-marks'"))[0].sha, head);
  // and printing S1 now is a stale replay
  await owner((c) => c.query("UPDATE world_snapshots SET printout_sha = NULL WHERE window_id = $1", [WIN]));
  await assert.rejects(asClearing((q) => printSettlement(q, { world: WORLD, window: WIN })), (e) => e.reason === "stale-replay");
  const printed = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 1 }));
  assert.equal(printed.status, "already-printed", "a recorded printout is not printed twice");
});

test("4 · EVERY SETTLEMENT IS PRINTED: one that changed nothing is an EMPTY printout commit for its tag to stand on; dry, it says quiet and writes nothing", { skip, timeout: 240000 }, async () => {
  // The clearing of WIN+1 opened WIN+2; it clears with nothing claimed, and its seal changes nothing on main.
  const r = clear(WIN + 2);
  assert.equal(r.code, 0, r.out);
  const [S3] = await read("SELECT sealed_settlement FROM world_snapshots WHERE window_id = $1", [WIN + 2]);
  assert.equal(S3.sealed_settlement, S2.sealed_settlement + 1, "every seal is numbered, a quiet one too");
  // the cutover's base, left in a unit's environment past the first printout, is refused by name, nothing printed
  await assert.rejects(asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 2, sinceWindow: WIN, dryRun: true })),
    (e) => e.reason === "since-window-after-cutover" && /Remove SETTLEMENT_SINCE_WINDOW/.test(e.detail));
  const head = git(WORLD, "rev-parse", "HEAD").trim();
  const dry = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 2, dryRun: true }));
  assert.deepEqual([dry.status, dry.quiet], ["dry", true]);
  // a dry run writes what the real one would, so its fold reads them (POS-1629): the relation it writes is main's own, byte for byte
  assert.equal(git(WORLD, "status", "--porcelain", "--", "WORLD").trim(), "", "and it wrote nothing");
  const out = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 2 }));
  assert.equal(out.status, "quiet");
  assert.equal(git(WORLD, "rev-parse", "HEAD^").trim(), head, "one commit on main");
  assert.equal(out.commit, git(WORLD, "rev-parse", "HEAD").trim());
  // WHOLLY EMPTY: the relation this printout wrote equals main's, so the commit carries no file at all (`--allow-empty`)
  assert.equal(git(WORLD, "diff", "--name-only", head, "HEAD").trim(), "", "and it is empty");
  assert.match(git(WORLD, "log", "-1", "--format=%B"), /changed nothing on main: an empty printout/);
  assert.match(git(WORLD, "log", "-1", "--format=%s").trim(), new RegExp(`^settlement: S${S3.sealed_settlement} printout — 0 written, 0 removed, 0 re-framed$`));
  assert.equal(printoutSettlement(git(WORLD, "log", "-1", "--format=%s").trim()), S3.sealed_settlement, "the World locates it as S3's printout");
  const tag = await asClearing((q) => tagSettlement(q, { world: WORLD, window: WIN + 2, commit: out.commit }));
  assert.equal(tag.status, "tagged", "its own tag on its own commit, never a second number on another settlement's");
});

// THE GAP CARRIED (the brief's own falsifier: "after an unprinted seal, the next successful delta must include all
// still-canonical changes since the last successful printout, not only the next window's docket"). A change sealed
// in a window whose settlement is never printed must reach world main with the next printout, read off the rendered
// tree and the printout's base: a base taken from the last WINDOW instead of the last PRINTED seal would leave it out.
const GAP = "sable/the-gap-stone", NEXT = "sable/the-next-lamp";
const putForward = (win, slug, at, body) => owner(async (c) => {
  await c.query(
    `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
     VALUES ($1, 'sited', 'sable', 'hh:otter', 'pending', $2, $3, $4::box, 1, $5, $6)`,
    [win, body, JSON.stringify({ slug, at, extent: EXT }), box(at, EXT), JSON.stringify({ by: "sable", date: "2026-11-04" }), slug]);
  // a stamp behind it at the town's sha, so the commons rule keeps it standing through every later seal
  await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'sable', 'hh:otter', 'hh:otter', 1, 1)`, [TOWN_SHA2, slug]);
});

test("5 · THE GAP CARRIED: a change sealed in a window never printed reaches main with the next printout, measured from the last PRINTED seal", { skip, timeout: 240000 }, async () => {
  // S3 (window WIN+2, test 4) printed but was never recorded: its retry finds it on main and records it, so S3 is the last printed seal
  const s3 = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 2 }));
  assert.equal(s3.status, "already-on-main");
  await asClearing((q) => recordPrintout(q, { window: WIN + 2, commit: s3.commit }));

  // S4 (window WIN+3): the gap stone locks and seals; its settlement is never printed
  await putForward(WIN + 3, GAP, { x: -92000, y: -92000 }, "A stone sealed in a window nobody printed.");
  let r = clear(WIN + 3);
  assert.equal(r.code, 0, r.out);
  // S5 (window WIN+4): the next lamp locks and seals; this is the printout that runs
  await putForward(WIN + 4, NEXT, { x: -93000, y: -93000 }, "A lamp, the next window's own.");
  r = clear(WIN + 4);
  assert.equal(r.code, 0, r.out);
  const [S3, S4, S5] = await read("SELECT window_id, sealed_settlement, printout_sha FROM world_snapshots WHERE window_id = ANY($1) ORDER BY window_id", [[WIN + 2, WIN + 3, WIN + 4]]);
  assert.equal(S4.printout_sha, null, "S4 is sealed and unprinted: the gap");

  const before = git(WORLD, "rev-parse", "HEAD").trim();
  const out = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 4 }));
  assert.equal(out.status, "printed", JSON.stringify(out).slice(0, 600));
  assert.equal(out.settlement, S5.sealed_settlement);
  assert.deepEqual([out.base.settlement, out.base.window, out.base.printout_sha], [S3.sealed_settlement, WIN + 2, s3.commit],
    "measured from the last PRINTED seal (S3), never the last window (S4)");
  assert.deepEqual(out.written.map((w) => w.id).sort(), [GAP, NEXT].sort(), "the gap's change and the next window's, both");

  // the artifact itself: both files stand on main at their filing, each the one serializer's bytes of its sealed row
  const touched = git(WORLD, "diff", "--name-only", `${before}..HEAD`).split("\n").filter(Boolean);
  for (const slug of [GAP, NEXT]) {
    const path = `WORLD/marks/${slug}/mark.md`;
    assert.ok(touched.includes(path), `${path} is in the printout's commit: ${touched.join(", ")}`);
    const [row] = await read("SELECT slug, kind, owner, body, geometry, data FROM marks WHERE slug = $1", [slug]);
    assert.equal(readFileSync(join(WORLD, path), "utf8"), renderRecord(row), `${slug}: rendered from the seal`);
  }
  const registry = JSON.parse(readFileSync(join(WORLD, "WORLD/settlement-publications.json"), "utf8")).published;
  assert.ok(GAP in registry && NEXT in registry, "and both join the registry as sealed");
});

// WLD-230, DECIDED BEFORE THE SEAL (POS-1025 scope 4). A predicate files at `<parent>/<slug>/mark.md` without its author, so sable's
// same-leaf predicate under a real published parent of the pinned world plans ANOTHER author's published file. The clearing holds it
// before the seal and names it, with the filing it met, in the seal's held list; the registry never admits it; its store row stands;
// and the printout prints the rest of the window around it, the other author's bytes untouched.
const BELL = "sable/the-third-bell";
// POS-1874 (Darko, 2026-12-26: "yeah always"): this case was WLD-230's collision, a second maker's note of one title under another household's
// mark meeting the first maker's file and held. Under the ruling it never meets it: every new note on another household's mark files under its
// maker's name, then its title. So it is the ruling's printout falsifier now: admitted, printed at `<parent dir>/sable/<leaf>/`, the first maker's
// file and row untouched. (WLD-230's hold stays for a filing that is another id's, store-writedown.test.mjs § filingHolds.)
test("6 · POS-1874 BEFORE THE SEAL: a second maker's note of the same title on another household's mark is not held; it prints under its maker's name, beside the first, which is untouched", { skip, timeout: 240000 }, async () => {
  // S5 (test 5) is recorded, so its commit is the main this window's filings are checked against
  const s5 = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 4 }));
  assert.equal(s5.status, "already-on-main");
  await asClearing((q) => recordPrintout(q, { window: WIN + 4, commit: s5.commit }));
  const main = JSON.parse(readFileSync(join(WORLD, "WORLD/settlement-publications.json"), "utf8")).published;
  const byPath = new Map(Object.entries(main).map(([id, r]) => [r.path, id]));
  // a real nested filing on main, under a parent of another author, both filed where their rows say
  const [occupant, occRow] = Object.entries(main).find(([id, r]) => {
    const parentPath = r.path.replace(/\/[^/]+\/mark\.md$/, "/mark.md");
    return parentPath !== r.path && byPath.has(parentPath) && id.split("/")[0] !== "sable" && existsSync(join(WORLD, r.path)) && existsSync(join(WORLD, parentPath));
  }) ?? [];
  assert.ok(occupant, "the pinned world files a mark under another's parent");
  const parent = byPath.get(occRow.path.replace(/\/[^/]+\/mark\.md$/, "/mark.md"));
  const leaf = occRow.path.split("/").at(-2);
  const CLASH = `sable/${leaf}`;
  const occBytes = readFileSync(join(WORLD, occRow.path), "utf8");

  // A SECOND MAKER UNDER THE SAME MARK (POS-1874, finding 3's falsifier below): pebble, of a house of its own, leaves `zz-pebble-note`.
  // Filed, `<parent dir>/pebble/…` walks before `<parent dir>/sable/…`; forecast by title, `<parent dir>/<leaf>` walks before
  // `<parent dir>/zz-pebble-note`: the pair the snapshot's forecast must order as the printed tree does.
  const PEBBLE = "pebble/zz-pebble-note";
  const upper = (x) => x.toUpperCase();
  assert.ok(upper(leaf) < "PEBBLE" && "PEBBLE" < "SABLE" && upper(leaf) < "ZZ-PEBBLE-NOTE", `the pinned leaf ${leaf} sorts before pebble, and pebble before sable`);
  await owner(async (c) => {
    await c.query(`INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('pebble', 2, 'Pebble', ARRAY['pebble'], '2026-11-04', 'pebble', '[]')`);
    await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
       VALUES ($1, 'predicated', 'sable', 'hh:otter', 'pending', 'Sable signs it too.', NULL, NULL, 1, $2, $3)`,
      [WIN + 5, JSON.stringify({ by: "sable", date: "2026-11-05", slot: "sign", value: "Sable", parent_id: parent }), CLASH]);
    await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'sable', 'hh:otter', 'hh:otter', 1, 1)`, [TOWN_SHA2, CLASH]);
    await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
       VALUES ($1, 'predicated', 'pebble', 'hh:pebble', 'pending', 'Pebble was here.', NULL, NULL, 1, $2, $3)`,
      [WIN + 5, JSON.stringify({ by: "pebble", date: "2026-11-05", slot: "visited", value: "Pebble", parent_id: parent }), PEBBLE]);
    await c.query(`INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'pebble', 'hh:pebble', 'hh:pebble', 1, 1)`, [TOWN_SHA2, PEBBLE]);
  });
  await putForward(WIN + 5, BELL, { x: -94000, y: -94000 }, "A bell, printed around the hold.");
  // the clearing's world checkout holds the printouts (as the box's does once it fetches main), so it reads S5's main
  const r = clear(WIN + 5, { worldRepo: WORLD });
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, new RegExp(`⚑ held: ${CLASH}\\b`), "not held: under its maker's name it meets no one's file");

  const [S6] = await read("SELECT sealed_settlement, held FROM world_snapshots WHERE window_id = $1", [WIN + 5]);
  assert.deepEqual((S6.held ?? []).filter((h) => h.slug === CLASH), [], "the seal holds nothing of it");
  assert.equal((await read("SELECT slug FROM settlement_publications WHERE slug = $1 AND to_window IS NULL", [CLASH])).length, 1, "admitted as sealed-published");

  // THE SEAL TO THE PRINT, ACROSS A HOUSEHOLD CHANGE (POS-1874, the review's finding 2): after the seal, before the print, the parent's
  // maker moves into sable's house (Otter) in the live register. Read live, the note would now be a housemate's and plan the title
  // path, which is the occupant's file: a print-time collision the seal never recorded. The printout decides over S's sealed register,
  // so it files the note exactly where the seal decided, under sable's name, and holds nothing.
  const parentMaker = parent.split("/")[0];
  const wasHoused = await read("SELECT slug, residents FROM households WHERE $1 = ANY(residents)", [parentMaker]);
  await owner(async (c) => {
    await c.query("UPDATE households SET residents = array_remove(residents, $1) WHERE $1 = ANY(residents)", [parentMaker]);
    await c.query("UPDATE households SET residents = array_append(residents, $1) WHERE slug = 'otter'", [parentMaker]);
  });
  const { registerRowsNow, registerOfVersions, snapshotRegisterRows } = await import("../src/world-snapshot.mjs");
  const { noteHouseIn } = await import("../src/households.mjs");
  const houseFrom = async (rows) => { const { registry, pins } = await registerOfVersions(rows); return noteHouseIn(registry, pins); };
  const liveHouse = await asClearing((q) => registerRowsNow({ query: q }).then(houseFrom));
  const [{ register_digest: S6Register }] = await read("SELECT register_digest FROM world_snapshots WHERE window_id = $1", [WIN + 5]);
  const sealedHouse = await asClearing((q) => snapshotRegisterRows({ query: q }, S6Register).then(houseFrom));
  assert.equal(liveHouse(parentMaker), liveHouse("sable"), "the live register now holds the parent's maker in sable's house");
  assert.notEqual(sealedHouse(parentMaker), sealedHouse("sable"), "and S's sealed register does not");

  // THE REAL COMMAND EXITS (POS-1874; Jetto's review, 2026-12-27: "check that a test runs the real command and fails if it doesn't exit.
  // The settlement runs that same command."). Step 2 had the printout import the seal's module while running, and the seal's module imports
  // the printout: a printout run as a command is still evaluating its top-level `await main()`, so it waited on itself and never exited,
  // which only a command shows (every test here calls printSettlement as a library). So the command itself runs here, on this sealed,
  // unprinted window, through the write-down plan that asks the note-house facts, and is killed and fails BY NAME if it has not exited
  // within its deadline. It runs on its own clone of this World: a dry printout writes the files it would print and commits nothing.
  const cliWorld = join(scratch, "cli-world");
  git(scratch, "clone", "-q", WORLD, cliWorld);
  const cmd = spawnSync(process.execPath, [join(ROOT, "world2", "tools", "settlement-printout.mjs"), "print", "--world", cliWorld, "--window", String(WIN + 5), "--dry-run"], {
    cwd: ROOT, encoding: "utf8", timeout: 180000, killSignal: "SIGKILL",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job"),
      ...(process.env.TOWN_CLONE ? { TOWN_CLONE: process.env.TOWN_CLONE } : {}) },
  });
  assert.equal(cmd.signal, null, `the printout command did not exit within 180 s and was killed (${cmd.signal}): ${String(cmd.stderr).slice(-600)}`);
  assert.equal(cmd.status, 0, `${cmd.stdout}\n${cmd.stderr}`);
  const dry = JSON.parse(cmd.stdout);
  assert.equal(dry.status, "dry", cmd.stdout.slice(0, 600));
  assert.deepEqual(dry.written.find((w) => w.id === CLASH)?.path, `${occRow.path.replace(/\/[^/]+\/mark\.md$/, "")}/sable/${leaf}/mark.md`,
    "the command plans the note where the library prints it");

  const before = git(WORLD, "rev-parse", "HEAD").trim();
  const out = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 5 }));
  assert.equal(out.status, "printed", JSON.stringify(out).slice(0, 600));
  assert.equal(out.settlement, S6.sealed_settlement);
  assert.deepEqual(out.written.map((w) => w.id).sort(), [BELL, CLASH, PEBBLE].sort(), "the bell and the two notes are printed");
  assert.deepEqual(out.sealed_held ?? [], [], "and nothing is held");
  assert.deepEqual(out.held_path_collision ?? [], [], "no print-time collision: the household change after the seal moved no folder");
  const parentDir = occRow.path.replace(/\/[^/]+\/mark\.md$/, "");
  const nested = `${parentDir}/sable/${leaf}/mark.md`;
  assert.ok(existsSync(join(WORLD, nested)), `filed under its maker's name, then its title: ${nested}`);
  assert.match(readFileSync(join(WORLD, nested), "utf8"), /^by: sable$/m, "sable's own file");
  const touched = git(WORLD, "diff", "--name-only", `${before}..HEAD`).split("\n").filter(Boolean);
  assert.ok(!touched.includes(occRow.path), `the other author's filing is not touched: ${touched.join(", ")}`);
  assert.equal(readFileSync(join(WORLD, occRow.path), "utf8"), occBytes, `${occupant}'s bytes, as they were`);
  const registry = JSON.parse(readFileSync(join(WORLD, "WORLD/settlement-publications.json"), "utf8")).published;
  assert.ok(BELL in registry && CLASH in registry && PEBBLE in registry, "all three join the registry");
  assert.equal(registry[PEBBLE].path, `${parentDir}/pebble/zz-pebble-note/mark.md`, "pebble's note under pebble's name");
  assert.equal(registry[CLASH].path, nested, "the note at its nested path");
  assert.equal(registry[occupant].path, occRow.path, "and the first maker keeps its row and its title-only file");
  // THE SNAPSHOT'S FILING FORECAST, THROUGH ITS REAL STEP (POS-1874, the review's finding 3): S6's own records, ordered by the one step
  // every fold of a snapshot orders its marks by (world-snapshot.mjs § orderedSnapshotMarks: § snapshotFoldArgs for the seal's settlement
  // World and --verify's derived fold, the one --published compares with git's printout, and --verify's store-row fold), with S6's own
  // sealed register, stand where the World's loader reads them on the printed tree, around the note, though it was absent from S6's
  // law_sha. Forecast by its title, it would stand beside the occupant's file instead. (The class marks the full fold adds are filed at
  // law_sha, so they take no forecast; this suite's store holds no law projection to add them.)
  const { snapshotRows, markRowsOfVersions, orderedSnapshotMarks } = await import("../src/world-snapshot.mjs");
  const { marksFromRows } = await import("../src/world2-fold.mjs");
  const { filingAt } = await import("../src/world-filing-order.mjs");
  const [S6header] = await read("SELECT * FROM world_snapshots WHERE window_id = $1", [WIN + 5]);
  const ordered = await asClearing(async (q) => orderedSnapshotMarks({ query: q }, S6header,
    marksFromRows(markRowsOfVersions(await snapshotRows({ query: q }, S6header.marks_digest)), []), filingAt(WORLD, S6header.law_sha)));
  // the two orders over the marks both hold (the snapshot's records are the store's; the tree also holds the fossils around them)
  const inFold = new Set(ordered.map((m) => m.id));
  const treeOrder = (await pinnedWorld("marks-fold.mjs")).loadMarks(join(WORLD, "WORLD", "marks")).filter((m) => m?.id && !m._error && inFold.has(m.id)).map((m) => m.id);
  const inTree = new Set(treeOrder);
  const foldOrder = ordered.map((m) => m.id).filter((id) => inTree.has(id));
  assert.ok(foldOrder.length > 2 && inTree.has(CLASH), `enough shared marks to have neighbours (${foldOrder.length})`);
  const around = (order) => { const i = order.indexOf(CLASH); return i < 0 ? null : order.slice(Math.max(0, i - 1), i + 2); };
  assert.deepEqual(around(foldOrder), around(treeOrder), "the sealed World's order is the printed tree's, around the note");
  // the live register as it was, for the tests after this one
  await owner(async (c) => {
    await c.query("UPDATE households SET residents = array_remove(residents, $1) WHERE slug = 'otter'", [parentMaker]);
    for (const h of wasHoused) await c.query("UPDATE households SET residents = $2 WHERE slug = $1", [h.slug, h.residents]);
  });
});

test("7 · EVERY PRINTOUT WRITES ITS OWN RELATION (POS-1629): over a stale relation on main, a settlement that moves no mark carries only the tree's own relation, and is still quiet, numbered, committed and tagged", { skip, timeout: 240000 }, async () => {
  // S6 (window WIN+5, test 6) printed but was never recorded: its retry finds it on main and records it, so S6 is the last printed seal
  const s6 = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 5 }));
  assert.equal(s6.status, "already-on-main");
  await asClearing((q) => recordPrintout(q, { window: WIN + 5, commit: s6.commit }));
  // S7 (window WIN+6, opened by WIN+5's clearing) clears with nothing claimed
  const r = clear(WIN + 6, { worldRepo: WORLD });
  assert.equal(r.code, 0, r.out);
  const [S7] = await read("SELECT sealed_settlement FROM world_snapshots WHERE window_id = $1", [WIN + 6]);
  // main carries a stale relation (well formed, naming a pair this tree does not welcome), so this printout's differs while no mark moves
  const relation = git(WORLD, "show", "HEAD:WORLD/ground-welcomes.json");
  const records = (await pinnedWorld("marks-fold.mjs")).loadMarks(join(WORLD, "WORLD", "marks")).filter((m) => m?.id && !m._error);
  const [x, y] = records.map((m) => m.id).filter((id) => !relation.includes(JSON.stringify(id)));
  writeFileSync(join(WORLD, "WORLD", "ground-welcomes.json"), (await pinnedWorld("ground-welcomes.mjs")).serializeGroundWelcomes([{ thing: x, ground: y }]));
  git(WORLD, "commit", "-qam", "a stale relation on main");
  const stale = git(WORLD, "rev-parse", "HEAD").trim();
  const out = await asClearing((q) => printSettlement(q, { world: WORLD, window: WIN + 6 }));
  assert.equal(out.status, "quiet", JSON.stringify(out).slice(0, 600));
  assert.equal(git(WORLD, "rev-parse", "HEAD^").trim(), stale, "one commit on main");
  assert.equal(out.commit, git(WORLD, "rev-parse", "HEAD").trim());
  // it moves no mark; the one file it carries is the relation, replaced with this tree's. A relation is never a publication
  assert.equal(git(WORLD, "diff", "--name-only", stale, "HEAD").trim(), "WORLD/ground-welcomes.json", "and it moves no mark");
  assert.equal(git(WORLD, "show", "HEAD:WORLD/ground-welcomes.json"), relation, "this tree's own relation, not the stale one main held");
  assert.match(git(WORLD, "log", "-1", "--format=%B"), /changed no mark on main: its printout carries only its ground welcomes/);
  assert.match(git(WORLD, "log", "-1", "--format=%s").trim(), new RegExp(`^settlement: S${S7.sealed_settlement} printout — 0 written, 0 removed, 0 re-framed$`));
  const tag = await asClearing((q) => tagSettlement(q, { world: WORLD, window: WIN + 6, commit: out.commit }));
  assert.equal(tag.status, "tagged");
});

test("deltaOf is the sealed difference and nothing else (PURE)", () => {
  assert.deepEqual(deltaOf([{ slug: "a", digest: "1" }, { slug: "b", digest: "2" }, { slug: "c", digest: "3" }], [{ slug: "a", digest: "1" }, { slug: "b", digest: "9" }, { slug: "d", digest: "4" }]),
    { changed: ["b", "d"], removed: ["c"] });
});

test("printedDelta: a mark the seal HOLDS is never written; one its base held and it does not is printed now, changed or not; a removal is the sealed one (PURE, 095 held)", () => {
  const P = [{ slug: "a", digest: "1" }, { slug: "b", digest: "2" }, { slug: "c", digest: "3" }, { slug: "e", digest: "5" }];
  const S = [{ slug: "a", digest: "1" }, { slug: "b", digest: "9" }, { slug: "d", digest: "4" }, { slug: "e", digest: "5" }];
  assert.deepEqual(printedDelta(P, S), { changed: ["b", "d"], removed: ["c"] }, "nothing held: the sealed delta");
  assert.deepEqual(printedDelta(P, S, { sHeld: new Set(["b", "d"]) }), { changed: [], removed: ["c"] }, "held in S: not written, changed or new");
  assert.deepEqual(printedDelta(P, S, { pHeld: new Set(["e"]) }), { changed: ["b", "d", "e"], removed: ["c"] },
    "held in P (so never printed) and released in S: printed now, though its version did not change");
  assert.deepEqual(printedDelta(P, S, { pHeld: new Set(["e"]), sHeld: new Set(["e"]) }), { changed: ["b", "d"], removed: ["c"] }, "still held: still not");
  assert.deepEqual(printedDelta(P, S, { pHeld: new Set(["c"]) }), { changed: ["b", "d"], removed: ["c"] }, "a held mark that leaves the World is still a removal");
});

// THE SUBJECT IS A SHARED SHAPE (Wright, POS-1628, 2026-12-15): every committed read of the welcome relation locates P, the latest
// printout, by printoutMessage's first line, matched whole. The World pins it on its side (ground-welcomes.test.mjs § PRINTOUT_SUBJECT);
// this pins the office's, exactly, so a change to either turns one of them red.
test("printoutMessage's first line is exactly `settlement: S<n> printout — <written> written, <removed> removed, <reframed> re-framed`, and the World's pinned locator reads it (PURE)", () => {
  const base = { window: 7, snapshotId: "9", digest: "d".repeat(64), townSha: "t".repeat(40), from: { sealed_settlement: 6, window_id: 6 } };
  const printed = printoutMessage({ ...base, settlement: 233, written: 4, removed: 2, reframed: 1, quiet: false });
  const [first] = printed.split("\n");
  assert.equal(first, "settlement: S233 printout — 4 written, 2 removed, 1 re-framed", "the em dash, the order and the words, exactly");
  assert.match(first, PRINTOUT_SUBJECT);
  assert.equal(printoutSettlement(first), 233);
  for (const quiet of [{ quiet: true }, { quiet: true, carrierOnly: true }]) {
    const [line] = printoutMessage({ ...base, settlement: 234, written: 0, removed: 0, reframed: 0, ...quiet }).split("\n");
    assert.equal(line, "settlement: S234 printout — 0 written, 0 removed, 0 re-framed", "a quiet printout has the same subject with noughts");
    assert.equal(printoutSettlement(line), 234);
  }
  assert.equal(printed.split("\n")[1], "", "the subject stands alone on its line, the body after a blank one");
});
