// withdraw-a-waiting-mark.test.mjs — A HOUSEHOLD TAKES BACK ITS OWN WAITING MARK AT THE DOOR (POS-2054).
//
//   LAW: the World's "Withdraw" ends your own mark, and names no exception for one waiting to be printed (LOGOS/classes.md § The revision
//   verbs; Wright, 2026-12-29: it works like every other taking back, only its maker can do it and a stamp behind it goes home the usual
//   way first; no later settlement prints it; the same name can be used again).
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/world-pins-env.mjs --test test/withdraw-a-waiting-mark.test.mjs
//
// THE RIG IS THE WHOLE ROAD, small: a World of its own with the pinned engine, a real store, the real doors (withdraw and leave-mark, with
// prod's flags), the real clearing (`clearing-job.mjs`, its own process), the real seal and the real printout, one settlement after
// another. A mark WAITS for real: the printout itself holds it, because its folder is another maker's printed note. Every name is invented.
//
//   W0   printed: sable's yard, shed, plot (sable's own ground) and stall, sable's flag on the stall, rei's bench, and rei's old notes
//        `rei/a-bell` and `rei/a-gong` on the yard, filed (before the maker-folder rule) in the yard's `a-bell` and `a-gong` folders. In
//        the store: sable's notes `sable/a-bell` and `sable/a-gong` on the yard, standing, whose folders are those same ones, so the
//        printout holds them (path-held-by-another-id): they wait
//   then  only its maker, and only once a stamp behind it is home; taken back, retired at the next settlement and never printed; the same
//        name left again on the plot, printed there under the same id; ordinary withdrawals as they were; withdrawn and left again in
//        ONE window (the leave is refused, and the waiting mark stays: the way out is the ordinary one); no later settlement brings the
//        original back; the issue's trial, a note whose parent is taken down and left again; and a mark the candle has just locked,
//        which is not waiting yet: refused by name until its own settlement has printed it, then withdrawn as any printed mark; and,
//        for Wright's words, a note held because its title is another maker's folder, taken back and left again under another title
//        in one window: the next settlement retires the old one and prints the new one, another mark with its own id; the door's canon
//        a settlement behind the store's printout record (503, nothing written); and a settlement decided and not yet recorded, on the
//        real road, in both orders at one clearing (the withdrawal first is in the decision; the decision first answers 503)
//
// What it found, for the words (the issue's "to try once it's built"): left again after its parent was taken down and left again, the
// note is the same note (one id for life, POS-241) on the same parent id, printed in that parent's folder as before. It costs what any
// note costs on that ground: nothing on the household's own ground (stake_needed 0), one stamp on commons-class ground (the shed, 1).

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
import { renderRecord } from "../world2/tools/mark-render.mjs";
import { sealSnapshot } from "../world2/tools/world-snapshot-seal.mjs";
import { printSettlement, recordPrintout } from "../world2/tools/settlement-printout.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = join(ROOT, "world2", "tools", "clearing-job.mjs");
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const store = await startStore({ db: "withdraw_waiting_mark" });
const skip = store.skip ?? (existsSync(join(PINNED, "tools", "marks-fold.mjs")) ? false : "no World clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const as = async (role, fn) => { const c = await store.connect(role); try { return await fn((t, a) => c.query(t, a)); } finally { await c.end(); } };
const read = (sql, args = []) => as("world2_owner", async (q) => (await q(sql, args)).rows);
const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;
const LAW_SHA = git(PINNED, "rev-parse", "HEAD"), TOWN_SHA = "t".repeat(40);
const HOUSE = { sable: "hh:rabbit", rei: "hh:otter", mari: "hh:heron" };

// ── the World: a World of its own, with the pinned one's engine and files and its root mark ──
const WORLD = join(tempDir("waiting-mark-"), "world");
const fileAt = (path) => join(WORLD, path);
const commit = (what) => { git(WORLD, "add", "-A"); git(WORLD, "commit", "-qm", what); return git(WORLD, "rev-parse", "HEAD"); };
const EXT = { w: 4, h: 4 };
const sited = (slug, at) => ({ slug, kind: "sited", at, ext: EXT, path: `WORLD/marks/${slug}/mark.md`, data: { by: slug.split("/")[0], date: "2026-08-20" } });
const note = (slug, on, path = `${dirname(on.path)}/${slug.split("/")[1]}/mark.md`) => ({ slug, kind: "naming", on, path,
  data: { by: slug.split("/")[0], date: "2026-08-20", value: slug.split("/")[1].toUpperCase(), parent_id: on.slug } });
const YARD = sited("sable/the-yard", { x: -6000, y: -6000 }), SHED = sited("sable/the-shed", { x: -6100, y: -6000 }), BENCH = sited("rei/the-bench", { x: 6000, y: 6000 });
const OLD_BELL = note("rei/a-bell", YARD);            // rei's, saved before the maker-folder rule: in the yard's `a-bell` folder
const WAITING = note("sable/a-bell", YARD);          // sable's own note on sable's own yard: the same folder, so it waits
const PLOT = { ...sited("sable/the-plot", { x: -7000, y: -7000 }), kind: "parcel", ext: { w: 40, h: 40 } };   // sable's own ground: a note there asks no stake
// the same again, for THE SAME WINDOW: rei's old gong in the yard's `a-gong` folder, and sable's gong waiting for it
const OLD_GONG = note("rei/a-gong", YARD), GONG = note("sable/a-gong", YARD);
// THE NOTE WHOSE PARENT IS TAKEN DOWN AND LEFT AGAIN (the issue's trial): sable's stall, on sable's plot, and sable's flag on it, both
// printed. (Only a note can wait for another's folder, since the World reads a sited mark's id from its folder, and only a sited mark or a
// parcel holds a note: so the parent in this trial is printed, not waiting.)
const STALL = sited("sable/the-stall", { x: -6990, y: -6990 }), FLAG = note("sable/a-flag", STALL);
const PRINTED = [YARD, SHED, BENCH, OLD_BELL, PLOT, OLD_GONG, STALL, FLAG];
const WAITS = [WAITING, GONG];
const FROZEN = [OLD_BELL, OLD_GONG];   // the World's frozen filings: their folders never move

let window = 600;
/** The store's row for a mark, as the clearing would have locked it. */
async function standRow(q, m, w) {
  const owner = m.slug.split("/")[0];
  const parent = m.on ? (await q("SELECT id FROM marks WHERE slug = $1", [m.on.slug])).rows[0]?.id ?? null : null;
  await q(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data, parent)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7::box, 'standing', $8, $9, $10)`,
    [m.slug, m.kind, owner, HOUSE[owner], `${m.slug}, invented.`, JSON.stringify(m.at ? { at: m.at, extent: m.ext } : { slug: m.slug }),
     m.at ? box(m.at, m.ext) : box({ x: 0, y: 0 }, { w: 0, h: 0 }), w, JSON.stringify(m.data), parent]);
}
/** One settlement after the clearing: the real seal and the real printout. `stakes` stand behind every printed mark. */
async function sealAndPrint(w, stakes) {
  await as("clearing_job", async (q) => { await q("BEGIN"); await sealSnapshot(q, { windowId: w, settlement: 90000 + w }); await q("COMMIT"); });
  const printed = await as("clearing_job", (q) => printSettlement(q, { world: WORLD, window: w, stakes }));
  await as("clearing_job", (q) => recordPrintout(q, { window: w, commit: printed.commit }));
  return printed;
}
/** The ids the printed World's own fold holds. */
const printedIds = () => new Set(JSON.parse(readFileSync(fileAt("WORLD/world-state.json"), "utf8")).marks.map((m) => m.id));

if (!skip) {
  cpSync(join(PINNED, "tools"), join(WORLD, "tools"), { recursive: true });
  for (const f of readdirSync(join(PINNED, "WORLD"), { withFileTypes: true })) if (f.name !== "marks") cpSync(join(PINNED, "WORLD", f.name), join(WORLD, "WORLD", f.name), { recursive: true });
  mkdirSync(fileAt("WORLD/marks/let-there-be-light"), { recursive: true });
  cpSync(join(PINNED, "WORLD", "marks", "let-there-be-light", "mark.md"), fileAt("WORLD/marks/let-there-be-light/mark.md"));
  for (const m of PRINTED) {
    mkdirSync(dirname(fileAt(m.path)), { recursive: true });
    writeFileSync(fileAt(m.path), renderRecord({ slug: m.slug, kind: m.kind, owner: m.slug.split("/")[0], body: `${m.slug}, invented.`,
      geometry: m.at ? { at: m.at, extent: m.ext } : null, data: m.data }));
  }
  writeFileSync(fileAt("WORLD/settlement-publications.json"), `${JSON.stringify({ version: 1, published: Object.fromEntries(PRINTED.map((m) =>
    [m.slug, { household: HOUSE[m.slug.split("/")[0]].slice(3), path: m.path, class: "commons" }])) }, null, 2)}\n`);
  const freeze = JSON.parse(readFileSync(fileAt("WORLD/filing-freeze.json"), "utf8"));
  freeze.marks = { ...(freeze.marks ?? {}), ...Object.fromEntries(FROZEN.map((m) => [m.slug, dirname(m.path)])) };
  writeFileSync(fileAt("WORLD/filing-freeze.json"), `${JSON.stringify(freeze, null, 2)}\n`);
  writeFileSync(fileAt("WORLD/world-state.json"), `${JSON.stringify({ marks: [] })}\n`);
  execFileSync("git", ["init", "-q", "-b", "main", WORLD]);
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.invalid"], ["core.autocrlf", "false"]]) git(WORLD, "config", k, v);
}

test("W0: printed, the yard, the shed, the bench and rei's old bell; sable's bell stands in the store and the printout holds it: it waits", { skip }, async () => {
  const base = commit("a small World");
  pinFixtureWorld(WORLD);
  await as("world2_owner", async (q) => {
    await q("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('rabbit', 0, 'Rabbit', ARRAY['sable'], '2026-08-01', 'sable', '[]'), ('otter', 1, 'Otter', ARRAY['rei'], '2026-08-01', 'rei', '[]'), ('heron', 2, 'Heron', ARRAY['mari'], '2026-08-01', 'mari', '[]')");
    await q("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('sable', 'sable', 204, '2026-08-01'), ('rei', 'rei', 205, '2026-08-01'), ('mari', 'mari', 206, '2026-08-01')");
    await q("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('town', $2, now())", [LAW_SHA, TOWN_SHA]);
    await q("INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1::int, timestamptz '2026-01-01Z' + $1::int * interval '12 hours', timestamptz '2026-01-01Z' + ($1::int + 1) * interval '12 hours', 'closed', now())", [window]);
    for (const [i, m] of PRINTED.entries()) {
      await standRow(q, m, window);
      await q("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $2, $3)", [m.slug, i, window]);
    }
  });
  await as("clearing_job", async (q) => { await q("BEGIN"); await sealSnapshot(q, { windowId: window, settlement: 90000 + window }); await q("COMMIT"); });
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [base, window]);
  // the settlement that took sable's bell: it stands in the store, and the printout holds it
  window += 1;
  await as("world2_owner", async (q) => {
    await q("INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES ($1::int, timestamptz '2026-01-01Z' + $1::int * interval '12 hours', timestamptz '2026-01-01Z' + ($1::int + 1) * interval '12 hours', 'closed', now())", [window]);
    for (const m of WAITS) await standRow(q, m, window);
  });
  const p = await sealAndPrint(window, STAKES());
  assert.deepEqual(p.written, [], "nothing of these prints");
  assert.deepEqual(p.held_path_collision.map((h) => [h.id, h.held_by_filing_of, h.crossing_output]).sort(), [
    [GONG.slug, OLD_GONG.slug, "path-held-by-another-id"], [WAITING.slug, OLD_BELL.slug, "path-held-by-another-id"]].sort());
  for (const m of PRINTED) assert.ok(printedIds().has(m.slug), `${m.slug} printed`);
  for (const m of WAITS) assert.ok(!printedIds().has(m.slug), `${m.slug} is not printed: it waits`);
  await openWindow();
  await doors();
});
/** The next window, open: the candle the doors file into. */
const openWindow = () => as("world2_owner", (q) => q("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1::int, timestamptz '2026-01-01Z' + $1::int * interval '12 hours', timestamptz '2026-01-01Z' + ($1::int + 1) * interval '12 hours', 'open') ON CONFLICT (id) DO NOTHING", [window + 1]));

// ── the doors, with prod's flags (the hold and mark lanes flipped, the guards on, the single log), over this World ──
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD_POOL", "TOWN_CLONE", "WORLD2_CANDLE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
let pool, withdrawMarkViaOffice, leaveMarkViaOffice;
async function doors() {
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api") });
  Object.assign(process.env, { TOWN_CLONE: join(WORLD, "..", "no-town-clone"), WORLD_CLONE: WORLD, WORLD_SINGLE_LOG: "1", WORLD_POOL: "0", WORLD2_PG: "1",
    WORLD2_PG_URL: store.url("office_api"), W2_PEN: "hold,mark", W2_GUARDS: "1", WORLD2_CANDLE: "1" });
  for (const m of POOLED) (await import(m)).__setPoolForTest(pool);
  ({ withdrawMarkViaOffice, leaveMarkViaOffice } = await import("../src/world.mjs"));
}
const POOLED = ["../src/world2-pen.mjs", "../src/world2-claims.mjs", "../src/world2-acts.mjs"];
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  if (pool) {
    for (const m of POOLED) (await import(m)).__setPoolForTest(null);
    await pool.end();
  }
  await store.stop();
});
const keyOf = (h) => ({ household: h, handles: new Set([h]) });
/** The withdraw door, with the escrow the ledger would answer under the mark's lock (the town's own ledger is not in this rig). */
const withdraw = (who, mark, escrow = 0) => withdrawMarkViaOffice(WORLD, { mark }, keyOf(who), { escrowOf: async () => escrow });
/** Every act naming a mark, oldest first. */
const actsOf = (id) => read("SELECT action, actor, payload FROM acts WHERE object = $1 AND class = 'mark' ORDER BY id", [id]);
const rowOf = async (slug) => (await read("SELECT id::text, status, retired_cause, owner, parent::text AS parent FROM marks WHERE slug = $1", [slug]))[0] ?? null;

test("ONLY ITS MAKER: another household's key is refused, a row that merely carries the caller's name is no mark of theirs, and a stamp behind it comes home first; nothing is written", { skip }, async () => {
  const before = await actsOf(WAITING.slug);
  await assert.rejects(withdraw("rei", WAITING.slug), (e) => e.code === 403 && /only the hand that left a mark may withdraw it/.test(e.defect));
  // a standing row whose id says rei and whose owner is sable: the id is the caller's word, the row's owner is the store's
  await as("world2_owner", (q) => standRow(q, { ...sited("rei/the-trap", { x: 9000, y: 9000 }), data: { by: "sable", date: "2026-08-20" } }, window));
  await as("world2_owner", (q) => q("UPDATE marks SET owner = 'sable', household = 'hh:rabbit' WHERE slug = 'rei/the-trap'"));
  await assert.rejects(withdraw("rei", "rei/the-trap"), (e) => e.code === 404 && /no mark "rei\/the-trap" in your world/.test(e.defect));
  assert.deepEqual((await rowOf("rei/the-trap")).status, "standing");
  assert.deepEqual(await actsOf("rei/the-trap"), []);
  // a stamp behind it: its owner unstakes first, the usual way, and the withdrawal waits for that
  await assert.rejects(withdraw("sable", WAITING.slug, 2), (e) => e.code === 409 && /stand in escrow on "sable\/a-bell" — a staked mark cannot be withdrawn/.test(e.defect));
  // nothing standing on it may be stranded: a row the store stands on it (written here in the store itself, since the door lets no note hold
  // a note; a waiting sited mark's own notes wait with it this way) holds it, as a child holds any mark
  await as("world2_owner", (q) => standRow(q, note("mari/a-tassel", WAITING), window));
  assert.deepEqual(await refusal(withdraw("sable", WAITING.slug)), [409, `"${WAITING.slug}" still holds marks inside it`]);
  await as("world2_owner", (q) => q("UPDATE marks SET status = 'retired', retired_window = $1 WHERE slug = 'mari/a-tassel'", [window]));
  assert.deepEqual(await actsOf(WAITING.slug), before, "nothing written");
});

test("ITS MAKER TAKES IT BACK: one withdraw act, as for every standing mark; it is not printed, and it still stands until the settlement", { skip }, async () => {
  const w = await withdraw("sable", WAITING.slug);
  assert.deepEqual([w.id, w.withdrawn, w.was_published], [WAITING.slug, true, false], JSON.stringify(w).slice(0, 400));
  assert.match(w.effect, /^it was waiting to be printed and never was; the next settlement takes it out of the World without printing it/);
  // the order the name comes back in, said and not promised for one window (WITHDRAWN AND LEFT AGAIN IN ONE WINDOW, below, holds what happens otherwise)
  assert.match(w.effect, /To use the name again, leave it after that settlement: left again before it, the new one is refused and this one keeps waiting$/);
  const acts = await actsOf(WAITING.slug);
  assert.deepEqual(acts.map((a) => [a.action, a.actor, a.payload.was_published]), [["withdraw", "sable", false]]);
  assert.equal((await rowOf(WAITING.slug)).status, "standing", "the settlement retires it, not the door");
});

/** The real clearing of the open window, in its own process under its own pen; then that window's seal and printout. */
async function settle(stakes = STAKES()) {
  window += 1;
  const r = spawnSync(process.execPath, [JOB, "--window", String(window)], { cwd: ROOT, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") } });
  assert.equal(r.status, 0, `the clearing of ${window} runs:\n${r.stdout}\n${r.stderr}`);
  const printed = await sealAndPrint(window, stakes);
  await openWindow();
  return { clearing: `${r.stdout}\n${r.stderr}`, printed };
}
const STAKES = () => [...PRINTED, ...WAITS].map((m) => ({ mark: m.slug, holder: "mari", n: 1 }));

test("THE NEXT SETTLEMENT TAKES IT OUT: retired as its owner's withdrawal, never printed; everything else as it was", { skip }, async () => {
  const { clearing, printed } = await settle();
  assert.match(clearing, /settlement: sable\/a-bell withdrawn by its owner — retired \(settlement-withdraw\)/, clearing);
  assert.deepEqual([(await rowOf(WAITING.slug)).status, (await rowOf(WAITING.slug)).retired_cause], ["retired", "settlement-withdraw"]);
  assert.deepEqual(printed.held_path_collision.map((h) => h.id), [GONG.slug], "sable's bell waits no more; the gong still does");
  const ids = printedIds();
  assert.ok(!ids.has(WAITING.slug), "never printed");
  for (const m of PRINTED) assert.ok(ids.has(m.slug), `${m.slug} still printed`);
  assert.match(readFileSync(fileAt(OLD_BELL.path), "utf8"), /rei\/a-bell, invented\./, "rei's bell keeps its file");
});

const leave = (who, slug, fields) => leaveMarkViaOffice(WORLD, { slug, body: `${who}/${slug}, invented.`, ...fields }, keyOf(who));

test("THE SAME NAME AGAIN: left at the leave door on sable's own plot, and the next settlement prints it there, the same id, and never the old one", { skip }, async () => {
  const id = (await rowOf(WAITING.slug)).id;
  const left = await leave("sable", "a-bell", { kind: "naming", parent_id: PLOT.slug, value: "A-BELL", stamps: 0 });
  assert.deepEqual([left.id, left.put_forward, left.ground_forecast?.stake_needed, left.dir], [WAITING.slug, true, 0, "sable/the-plot/a-bell"], JSON.stringify(left).slice(0, 600));
  const { printed } = await settle();
  const row = await rowOf(WAITING.slug);
  assert.deepEqual([row.id, row.status, row.parent], [id, "standing", (await rowOf(PLOT.slug)).id], "revived: the same id, standing, on the plot");
  assert.deepEqual(printed.written.map((w) => [w.id, w.path]), [[WAITING.slug, "WORLD/marks/sable/the-plot/a-bell/mark.md"]]);
  assert.ok(printedIds().has(WAITING.slug), "printed, the new one");
  assert.match(readFileSync(fileAt("WORLD/marks/sable/the-plot/a-bell/mark.md"), "utf8"), /sable\/a-bell, invented\./);
  assert.match(readFileSync(fileAt(OLD_BELL.path), "utf8"), /rei\/a-bell, invented\./, "the yard's a-bell folder is still rei's: the old one was never printed there");
});

const state = async (slug) => { const r = await rowOf(slug); return r ? [r.status, r.retired_cause ?? null] : null; };
const refusal = (p) => p.then(() => null, (e) => [e.code, e.defect]);
let STALL_ID = null, FLAG_ID = null;

test("ORDINARY WITHDRAWALS ARE AS THEY WERE: another's printed mark, a draft and a pending claim, and a printed note", { skip }, async () => {
  [STALL_ID, FLAG_ID] = [(await rowOf(STALL.slug)).id, (await rowOf(FLAG.slug)).id];
  // rei takes back the printed old bell: the published effect, and the yard's `a-bell` folder frees at the settlement
  const published = await withdraw("rei", OLD_BELL.slug);
  assert.deepEqual([published.withdrawn, published.was_published], [true, true]);
  assert.match(published.effect, /^your sketchbook lets it go now; canon lets it go at the next settlement/);
  // a draft (on the shed: commons-class, one stamp to put forward, so none sent stays a draft) and a pending claim (on the plot, none asked)
  const draft = await leave("sable", "a-sketch", { kind: "naming", parent_id: SHED.slug, value: "A-SKETCH" });
  assert.deepEqual([draft.put_forward, draft.ground_forecast], [false, { standing: "market", stake_needed: 1 }]);
  assert.match((await withdraw("sable", "sable/a-sketch")).effect, /^the draft is gone/);
  const pending = await leave("sable", "a-pin", { kind: "naming", parent_id: PLOT.slug, value: "A-PIN", stamps: 0 });
  assert.equal(pending.put_forward, true);
  assert.equal((await withdraw("sable", "sable/a-pin")).withdrawn, true);
  assert.deepEqual((await read("SELECT status FROM claims WHERE slug = 'sable/a-pin'")).map((r) => r.status), ["retracted"]);
  // the printed flag on the stall, taken back the ordinary way (the stall follows in the issue's trial below)
  assert.equal((await withdraw("sable", FLAG.slug)).was_published, true);
});

test("WITHDRAWN AND LEFT AGAIN IN ONE WINDOW: the leave is refused at the settlement, and the waiting mark still stands, because the leave is now its owner's latest word; withdrawn again, the next settlement takes it", { skip }, async () => {
  assert.equal((await withdraw("sable", GONG.slug)).withdrawn, true);
  const again = await leave("sable", "a-gong", { kind: "naming", parent_id: PLOT.slug, value: "A-GONG", stamps: 0 });
  assert.equal(again.put_forward, true, "the door takes it: nothing in the live layer or canon has the name");
  const { printed } = await settle();
  assert.deepEqual((await read("SELECT status, refusal_check FROM claims WHERE slug = $1", [GONG.slug])).map((r) => [r.status, r.refusal_check]),
    [["refused", "duplicate: a standing mark already carries this slug"]]);
  assert.deepEqual(await state(GONG.slug), ["standing", null], "the withdrawal is owed no more: the owner's latest mark act is the leave");
  assert.ok(!printedIds().has(GONG.slug) && !printed.written.some((w) => w.id === GONG.slug), "and it is still not printed: it waits");
  // the rest of that settlement: rei's old bell and sable's flag taken out, the folder free, sable's bell where it was left again
  assert.deepEqual([await state(OLD_BELL.slug), await state(FLAG.slug)], [["retired", "settlement-withdraw"], ["retired", "settlement-withdraw"]]);
  assert.deepEqual(printed.removed.filter((r) => r.path).map((r) => [r.slug, r.path]).sort(), [[FLAG.slug, FLAG.path], [OLD_BELL.slug, OLD_BELL.path]].sort());
  assert.ok(!existsSync(fileAt(OLD_BELL.path)), "the yard's a-bell folder is free");
  // the way out is the ordinary one: take it back again, and leave it again after the settlement that takes it
  assert.equal((await withdraw("sable", GONG.slug)).withdrawn, true);
  await settle();
  assert.deepEqual(await state(GONG.slug), ["retired", "settlement-withdraw"]);
  assert.equal((await leave("sable", "a-gong", { kind: "naming", parent_id: PLOT.slug, value: "A-GONG", stamps: 0 })).put_forward, true);
  const last = await settle();
  assert.deepEqual(last.printed.written.map((w) => [w.id, w.path]), [[GONG.slug, "WORLD/marks/sable/the-plot/a-gong/mark.md"]]);
});

test("NO LATER SETTLEMENT BRINGS THE ORIGINAL BACK: its folder has been free for settlements, and sable's bell is the one left again, on the plot", { skip }, async () => {
  const before = (await rowOf(WAITING.slug)).id;
  const { printed } = await settle();
  assert.deepEqual(printed.written, []);
  assert.ok(!existsSync(fileAt(OLD_BELL.path)) && !existsSync(fileAt(WAITING.path)), "nothing is printed in the yard's a-bell folder");
  assert.match(readFileSync(fileAt("WORLD/marks/sable/the-plot/a-bell/mark.md"), "utf8"), /sable\/a-bell, invented\./);
  assert.deepEqual([(await rowOf(WAITING.slug)).id, (await rowOf(WAITING.slug)).parent], [before, (await rowOf(PLOT.slug)).id]);
});

test("THE NOTE WHOSE PARENT IS TAKEN DOWN AND LEFT AGAIN (the issue's trial): left again on it, the note is the same note on the same parent, at no stake on its own ground", { skip }, async () => {
  // the flag was taken out above; now the stall it hung on, and then both are left again
  assert.equal((await withdraw("sable", STALL.slug)).was_published, true);
  await settle();
  assert.deepEqual(await state(STALL.slug), ["retired", "settlement-withdraw"]);
  assert.ok(!existsSync(fileAt(STALL.path)));
  const stall = await leave("sable", "the-stall", { kind: "sited", at: STALL.at, extent: STALL.ext, stamps: 0 });
  assert.deepEqual([stall.put_forward, stall.ground_forecast?.stake_needed], [true, 0], JSON.stringify(stall).slice(0, 400));
  await settle();
  assert.deepEqual([(await rowOf(STALL.slug)).id, (await rowOf(STALL.slug)).status], [STALL_ID, "standing"], "the parent is the same mark, the same id, standing again");
  const flag = await leave("sable", "a-flag", { kind: "naming", parent_id: STALL.slug, value: "A-FLAG", stamps: 0 });
  assert.deepEqual([flag.put_forward, flag.ground_forecast, flag.dir], [true, { standing: "home", stake_needed: 0 }, "sable/the-stall/a-flag"]);
  const { printed } = await settle();
  assert.deepEqual(printed.written.map((w) => [w.id, w.path]), [[FLAG.slug, FLAG.path]], "printed in the stall's folder, as before");
  const row = await rowOf(FLAG.slug);
  assert.deepEqual([row.id, row.status, row.parent], [FLAG_ID, "standing", STALL_ID], "attached to the stall left again: the same parent id, and the same note id");
});

// ── A MARK THE CANDLE HAS JUST LOCKED IS NOT WAITING YET (Truey F1's independent review of Office #1775, finding 1; the lead's FIX) ──
// Between its lock and its own settlement a mark stands in the store too, in no live layer and not in canon. But its own settlement's
// docket still holds it (fold-delta.mjs § THE DOCKET WINS ITS OWN CROSSING), and that settlement prints it whatever is filed now. So the
// door must not answer it as a waiting mark, "never printed": it is refused by name, nothing is written, and once its settlement has
// printed it, it is withdrawn as any printed mark is. The reviewer's probe, kept: the same road, the same clearing, the same printout.
test("A JUST-LOCKED MARK IS NOT WAITING: refused by name before its own settlement, which prints it; then withdrawn as a printed mark", { skip }, async () => {
  const LAMP = "sable/a-lamp";
  const left = await leave("sable", "a-lamp", { kind: "naming", parent_id: PLOT.slug, value: "A-LAMP", stamps: 0 });
  assert.equal(left.put_forward, true, JSON.stringify(left).slice(0, 400));
  // the candle locks the open window (the real clearing, its own process); its settlement has not been printed
  window += 1;
  const r = spawnSync(process.execPath, [JOB, "--window", String(window)], { cwd: ROOT, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD2_CLEARING_URL: store.url("clearing_job") } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.deepEqual((await read("SELECT status, window_id FROM claims WHERE slug = $1", [LAMP])).map((c) => [c.status, c.window_id]), [["locked", window]]);
  assert.deepEqual([await state(LAMP), printedIds().has(LAMP)], [["standing", null], false], "locked: it stands in the store, unprinted");
  const before = await actsOf(LAMP);
  assert.deepEqual(await refusal(withdraw("sable", LAMP)),
    [409, `"${LAMP}" is locked for the settlement of candle ${window}, which has not been printed yet`]);
  assert.deepEqual(await actsOf(LAMP), before, "nothing written: no withdrawal is owed, so no later settlement is told to take it out");
  // its own settlement prints it, as it was locked
  const printed = await sealAndPrint(window, STAKES());
  await openWindow();
  assert.deepEqual(printed.written.map((w) => [w.id, w.path]), [[LAMP, "WORLD/marks/sable/the-plot/a-lamp/mark.md"]]);
  // printed, it is withdrawn the ordinary way, and the next settlement unpublishes it
  const w = await withdraw("sable", LAMP);
  assert.deepEqual([w.withdrawn, w.was_published], [true, true]);
  await settle();
  assert.deepEqual([await state(LAMP), printedIds().has(LAMP)], [["retired", "settlement-withdraw"], false]);
});

// ── A TITLE THAT IS ANOTHER MAKER'S FOLDER, LEFT AGAIN UNDER ANOTHER TITLE (Wright's wording trial, relayed by Jetto, 2026-12-30) ──
// Wright's words for `title-is-a-maker-folder` depend on one question: can taking the held mark back and leaving it again under another
// title both happen before one settlement? A note's title is its slug: its id is `<maker>/<title>`, and a note on its own household's
// mark files at `<parent dir>/<title>` (world-journal.mjs § makerFolderRule, the "plain" place). So another title is another id, and
// another mark, not the held one renamed; the displayed value is left the same here on purpose, because it decides neither.
// Reached for real: sable's note titled `mari` and mari's own note on sable's plot (filed `<plot>/mari/<title>`, under its maker's name)
// are locked in one window; the real printout files mari's and holds sable's ("title-is-a-maker-folder"). mari's claim is written in the
// store, with a stamp behind it, because her note on sable's ground asks a stamp and the town's ledger is not in this rig.
test("A TITLE THAT IS ANOTHER MAKER'S FOLDER: taken back and left again under another title before one settlement, the old one retired, the new one printed", { skip }, async () => {
  const held = await leave("sable", "mari", { kind: "naming", parent_id: PLOT.slug, value: "MARI", stamps: 0 });
  assert.deepEqual([held.put_forward, held.dir], [true, "sable/the-plot/mari"], "the door files it plain: nothing is under that folder on main yet");
  const [door] = await read("SELECT window_id, parent FROM claims WHERE slug = 'sable/mari' AND status = 'pending'");
  await as("world2_owner", async (q) => {
    await q(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, parent)
             VALUES ($1, 'naming', 'mari', 'hh:heron', 'pending', 'mari/a-wish, invented.', $2, NULL, 1, $3, 'mari/a-wish', $4)`,
      [door.window_id, JSON.stringify({ slug: "mari/a-wish" }), JSON.stringify({ by: "mari", date: "2026-12-30", kind: "naming", value: "A-WISH", parent_id: PLOT.slug }), door.parent]);
    await q("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, 'mari/a-wish', 'mari', 'hh:heron', 'hh:heron', 1, 1)", [TOWN_SHA]);
  });
  const stakes = [...STAKES(), { mark: "mari/a-wish", holder: "mari", n: 1 }];
  const first = await settle(stakes);
  assert.deepEqual(first.printed.written.map((w) => [w.id, w.path]), [["mari/a-wish", "WORLD/marks/sable/the-plot/mari/a-wish/mark.md"]]);
  assert.deepEqual(first.printed.held_path_collision.map((h) => [h.id, h.crossing_output]), [["sable/mari", "title-is-a-maker-folder"]],
    "held for its title, not for another id's filing");
  const old = await rowOf("sable/mari");
  assert.equal(old.status, "standing");
  // in one window: taken back (it waits: its own settlement has been printed), and left again under another title
  const w = await withdraw("sable", "sable/mari");
  assert.deepEqual([w.withdrawn, w.was_published], [true, false]);
  const other = await leave("sable", "for-mari", { kind: "naming", parent_id: PLOT.slug, value: "MARI", stamps: 0 });
  assert.deepEqual([other.id, other.put_forward, other.ground_forecast, other.dir],
    ["sable/for-mari", true, { standing: "home", stake_needed: 0 }, "sable/the-plot/for-mari"]);
  const next = await settle(stakes);
  assert.deepEqual((await read("SELECT status FROM claims WHERE slug = 'sable/for-mari'")).map((c) => c.status), ["locked"], "no duplicate: another title is another name");
  assert.deepEqual(next.printed.written.map((x) => [x.id, x.path]), [["sable/for-mari", "WORLD/marks/sable/the-plot/for-mari/mark.md"]]);
  assert.deepEqual(await state("sable/mari"), ["retired", "settlement-withdraw"]);
  assert.ok(!printedIds().has("sable/mari") && printedIds().has("sable/for-mari"), "the held one never printed; the one under another title printed");
  const now = await rowOf("sable/for-mari");
  assert.notEqual(now.id, old.id, "another title is another mark, its own id");
  assert.equal(now.parent, old.parent, "on the same parent");
});

// ── THE DOOR'S CANON A SETTLEMENT BEHIND THE STORE'S PRINTOUT RECORD (Truey F1's finding A on ae02355b; the lead's FIX, option a) ──
// The door's canon is the newest `settlement/S<n>` tag in the office's World clone (world-branches.mjs § blessed). The store's
// printout record can be newer: the office clone fetches on its own tick, and a printout can be recorded by hand before it is
// blessed. A mark that printout printed is then absent from the door's canon, and called waiting it would be filed
// `was_published: false` for good, outside its house's public record (hearth-public.mjs). So the commit the door's ids were read at
// must have reached the newest recorded printout; until it has, nothing is written and the door says so (503). The reviewer's probe,
// kept: the World is blessed once, then a settlement prints and records with no new blessing, standing in for the clone's next
// fetch. LAST in the file, since from here the World is tagged and canon follows its tags.
test("THE DOOR'S CANON BEHIND THE PRINTOUT: a printed mark and a held one both refused, 503 and nothing written; caught up, the printed one withdraws as published and the held one as waiting", { skip }, async () => {
  const { canonForGuards } = await import("../src/world.mjs");
  const before = git(WORLD, "rev-parse", "HEAD");
  git(WORLD, "tag", "-a", "settlement/S1", "-m", "the blessing before", before);
  assert.deepEqual([canonForGuards().sha, canonForGuards().ids.has(YARD.slug)], [before, true], "the door's canon is that blessing");
  const CANDLE = "sable/a-candle";
  assert.equal((await leave("sable", "a-candle", { kind: "naming", parent_id: PLOT.slug, value: "A-CANDLE", stamps: 0 })).put_forward, true);
  // and the note titled `mari` again: the same id revived, its folder still holding mari's note, so the same settlement holds it again
  assert.equal((await leave("sable", "mari", { kind: "naming", parent_id: PLOT.slug, value: "MARI", stamps: 0 })).put_forward, true);
  const { printed } = await settle([...STAKES(), { mark: "mari/a-wish", holder: "mari", n: 1 }]);
  // THE PREMISE: it really printed, its printout is recorded, and the door's canon is still the blessing before
  assert.deepEqual(printed.written.map((x) => [x.id, x.path]), [[CANDLE, "WORLD/marks/sable/the-plot/a-candle/mark.md"]]);
  assert.deepEqual(printed.held_path_collision.map((h) => [h.id, h.crossing_output]), [["sable/mari", "title-is-a-maker-folder"]]);
  const [newest] = await read("SELECT printout_sha FROM world_snapshots WHERE printout_sha IS NOT NULL ORDER BY sealed_settlement DESC LIMIT 1");
  assert.equal(newest.printout_sha, printed.commit, "the store records the printout");
  assert.ok(printedIds().has(CANDLE), "main holds it");
  assert.deepEqual([canonForGuards().sha, canonForGuards().ids.has(CANDLE)], [before, false], "the door's canon does not, yet");
  const withdrawals = async (id) => (await actsOf(id)).filter((a) => a.action === "withdraw").map((a) => a.payload.was_published);
  const priorMari = await withdrawals("sable/mari");
  for (const id of [CANDLE, "sable/mari"]) {
    const refused = await refusal(withdraw("sable", id));
    assert.ok(refused, `${id} was withdrawn while the door's canon is behind the printout that may have printed it`);
    const [code, defect] = refused;
    assert.equal(code, 503, `${id}: ${defect}`);
    assert.match(defect, new RegExp(`^the office's copy of the World has not caught up with the last printed settlement \\(S${printed.settlement}\\), so whether "${id}" was printed there cannot be told yet$`));
  }
  assert.deepEqual([await withdrawals(CANDLE), await withdrawals("sable/mari")], [[], priorMari], "nothing written for either");
  // CAUGHT UP: the printout blessed, as the settlement tags it, and the door's canon is that commit
  git(WORLD, "tag", "-a", `settlement/S${printed.settlement}`, "-m", "the printout, blessed", printed.commit);
  assert.deepEqual([canonForGuards().sha, canonForGuards().ids.has(CANDLE)], [printed.commit, true]);
  const w = await withdraw("sable", CANDLE);
  assert.deepEqual([w.withdrawn, w.was_published], [true, true], "the printed mark is withdrawn as the printed mark it is");
  assert.match(w.effect, /^your sketchbook lets it go now; canon lets it go at the next settlement/);
  const held = await withdraw("sable", "sable/mari");
  assert.deepEqual([held.withdrawn, held.was_published], [true, false], "the held one, caught up, is waiting and is withdrawn as waiting");
  assert.match(held.effect, /^it was waiting to be printed and never was/);
  assert.deepEqual([await withdrawals(CANDLE), await withdrawals("sable/mari")], [[true], [...priorMari, false]], "one withdraw act each, and the truth in it");
});

// ── A SETTLEMENT DECIDED AND NOT YET RECORDED (Truey F1's residual R on 8bfd109d; the lead's FIX) ──────────────────────────────
// The clearing decides a settlement (its owed withdrawals read, every held mark asked again: settlement-decides.mjs § stillHeld)
// under the candle's lock, exclusive, and saves it; the seal, the printout and its record come after. A withdrawal filed after that
// decision is not in it, so the decided settlement can still print the mark the door would call waiting. So the door asks again on
// its own write's client, after sharing the same candle (world2-claims.mjs § waitingAskedAgain), and one of two orders holds:
//   · THE WITHDRAWAL FIRST: the door holds the candle, the clearing waits for its COMMIT, and the decision carries the withdrawal;
//   · THE DECISION FIRST: the door answers 503 and writes nothing, while the settlement is decided, sealed, printed and unrecorded
//     (a failed tag or record leaves it so until a by-hand crossing records it); recorded and blessed, the mark is a printed one.
// THE REAL ROAD here, as settlement-auto runs it: the clearing with the World (`--world-repo`, so #1772's asking again runs), the
// saved decision's seal (`settlement-seal.mjs`), the printout, its record, and its blessing. Two twins wait, each for its title:
// `sable/rei` on the plot under rei's note, and `sable/mari` on the stall under mari's; both notes are then taken back, and the
// settlement after asks both again and prints them, unless a withdrawal is in its decision.
// The orders are made with the locks the door already takes, never a timer: the test holds the waiting mark's own chest lock
// (chest-lock.mjs, taken by the door after the candle), so the real door stops mid-write holding the candle, and the test watches
// the clearing wait for it in `pg_locks`.
const ROAD_ENV = () => ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WORLD_PINS_DIR: process.env.WORLD_PINS_DIR, WORLD2_CLEARING_URL: store.url("clearing_job") });
const clearingOf = (w) => new Promise((done) => {
  const job = spawn(process.execPath, [JOB, "--window", String(w), "--world-repo", WORLD], { cwd: ROOT, env: ROAD_ENV() });
  let out = "";
  job.stdout.on("data", (d) => { out += d; });
  job.stderr.on("data", (d) => { out += d; });
  job.on("exit", (code) => done({ code, out }));
});
const sealOf = (w) => spawnSync(process.execPath, [join(ROOT, "world2", "tools", "settlement-seal.mjs"), "--through", String(w), "--world-repo", WORLD], { cwd: ROOT, encoding: "utf8", env: ROAD_ENV() });
const ROAD_STAKES = () => [...STAKES(), ...["mari/a-wish", "sable/a-lute", "sable/a-reed", "kit/a-lute", "kit/a-reed"].map((mark) => ({ mark, holder: "mari", n: 1 }))];
/** The printout of a sealed window, and (unless `record` is false) its record and its blessing, as settlement-auto prints, tags and records. */
async function printOf(w, { record = true } = {}) {
  const printed = await as("clearing_job", (q) => printSettlement(q, { world: WORLD, window: w, stakes: ROAD_STAKES() }));
  if (record) {
    await as("clearing_job", (q) => recordPrintout(q, { window: w, commit: printed.commit }));
    git(WORLD, "tag", "-a", `settlement/S${printed.settlement}`, "-m", "blessed", printed.commit);
  }
  return printed;
}
/** One whole settlement on the real road. */
async function road() {
  window += 1;
  const cleared = await clearingOf(window);
  assert.equal(cleared.code, 0, cleared.out);
  const sealed = sealOf(window);
  assert.equal(sealed.status, 0, `${sealed.stdout}\n${sealed.stderr}`);
  const printed = await printOf(window);
  await openWindow();
  return printed;
}
/** Wait, bounded, for a state of the store's locks (never for a length of time). */
async function until(what, ask) {
  for (let i = 0; i < 400; i += 1) { if (await ask()) return; await new Promise((r) => setTimeout(r, 25)); }
  assert.fail(`${what}: not within 10 s`);
}
/** How many of a role's connections wait on an advisory lock now. */
const lockWaits = async (role) => (await read(
  "SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE NOT l.granted AND l.locktype = 'advisory' AND a.usename = $1", [role]))[0].n;

test("A SETTLEMENT DECIDED AND NOT YET RECORDED: a withdrawal the door commits first is in the decision; one after it answers 503 while the settlement is decided, sealed, printed and unrecorded, then withdraws a printed mark", { skip }, async () => {
  const X = "kit/a-lute", Y = "kit/a-reed";
  // kit, sable's housemate: a note of kit's on sable's ground files plain, at `<parent dir>/<title>`, where sable's of that title is
  await as("world2_owner", async (q) => {
    await q("UPDATE households SET residents = ARRAY['sable', 'kit'] WHERE slug = 'rabbit'");
    await q("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('kit', 'kit', 207, '2026-08-01')");
  });
  HOUSE.kit = "hh:rabbit";
  // the law the clearing reads the World at is a commit of this World (as held-marks-asked-again.test.mjs has it), so the decision
  // plans its filings, and names what waits, before its seal
  await read("UPDATE projection_heads SET sha = $1 WHERE repo = 'world-law'", [git(WORLD, "rev-parse", "HEAD")]);
  // what holds them, printed first: sable's lute on the plot and sable's reed on the stall
  for (const [slug, on] of [["a-lute", PLOT], ["a-reed", STALL]])
    assert.equal((await leave("sable", slug, { kind: "naming", parent_id: on.slug, value: "X", stamps: 0 })).put_forward, true, slug);
  const a = await road();
  assert.deepEqual(a.written.map((x) => x.id).sort(), ["sable/a-lute", "sable/a-reed"]);
  // the twins: kit's of the same titles, on the same marks; their place is sable's, so they wait, named so by the seal
  for (const [slug, on] of [["a-lute", PLOT], ["a-reed", STALL]])
    assert.equal((await leave("kit", slug, { kind: "naming", parent_id: on.slug, value: "X", stamps: 0 })).put_forward, true, slug);
  const b = await road();
  const sealHeld = async (w) => ((await read("SELECT held FROM world_snapshots WHERE window_id = $1", [w]))[0].held ?? []).map((h) => [h.slug, h.held ?? h.crossing_output]).sort();
  assert.deepEqual([b.written, await sealHeld(b.window)], [[], [[X, "filing-collision"], [Y, "filing-collision"]]]);
  // what held them is taken back, and goes at the settlement after; the twins still wait through it, as the last printed World had it
  for (const slug of ["sable/a-lute", "sable/a-reed"]) assert.equal((await withdraw("sable", slug)).was_published, true);
  const c = await road();
  assert.deepEqual(c.removed.filter((r) => r.path).map((r) => r.slug).sort(), ["sable/a-lute", "sable/a-reed"]);
  for (const id of [X, Y]) assert.deepEqual([(await rowOf(id)).status, printedIds().has(id)], ["standing", false], `${id} still waits`);

  // ── BOTH ORDERS AT ONE REAL CLEARING ──
  // THE WITHDRAWAL FIRST: the real door stops mid-write on Y's chest lock, holding the candle; the clearing waits for its COMMIT.
  // THE DECISION FIRST: a second door, for X, arrives while the clearing waits; Postgres queues its share behind the clearing's
  // waiting exclusive request, so the clearing decides first, and the door asks only once that decision is committed.
  const holder = await store.connect("world2_owner");
  await holder.query("SELECT pg_advisory_lock(hashtext($1))", [`wld27-chest:${Y}`]);
  const doorY = withdraw("kit", Y).then((r) => ({ r }), (e) => ({ e }));
  await until("the door stops on Y's chest lock", async () => await lockWaits("office_api") >= 1);
  window += 1;
  let cleared = null;
  const clearing = clearingOf(window).then((r) => { cleared = r; return r; });
  await until("the clearing waits for the door, or has run", async () => cleared != null || await lockWaits("clearing_job") >= 1);
  assert.equal(cleared, null, "the clearing waits on the candle the door holds: it cannot decide while this withdrawal is being written");
  const doorX = withdraw("kit", X).then((r) => ({ r }), (e) => ({ e }));
  await until("the second door waits behind the clearing", async () => await lockWaits("office_api") >= 2);
  await holder.query("SELECT pg_advisory_unlock(hashtext($1))", [`wld27-chest:${Y}`]);
  await holder.end();
  const tookY = await doorY;
  assert.ok(tookY.r, `the first door withdraws Y: ${tookY.e?.defect ?? tookY.e}`);
  assert.deepEqual([tookY.r.withdrawn, tookY.r.was_published], [true, false]);
  assert.equal((await clearing).code, 0, cleared.out);
  const D = window;
  const [{ settlement: n }] = await read("SELECT settlement FROM settlement_decisions WHERE window_id = $1", [D]);
  const pendingRefusal = [503, `settlement S${n} has been decided and its printout is not recorded yet, so whether it prints "${X}" cannot be told yet`];
  const tookX = await doorX;
  assert.ok(tookX.e, `the second door must not withdraw X as waiting once a settlement that can print it is decided: ${JSON.stringify(tookX.r)}`);
  assert.deepEqual([tookX.e.code, tookX.e.defect], pendingRefusal, "decided, not yet sealed: the door that arrived during the clearing");
  assert.deepEqual(await state(Y), ["retired", "settlement-withdraw"], "the decision carries the withdrawal that committed before it");
  assert.equal((await rowOf(X)).status, "standing", "and asks its twin again, to be printed");

  // ── THE DECISION FIRST, after it: decided, sealed, printed and unrecorded, the door answers 503 and writes nothing ──
  const withdrawals = async (id) => (await actsOf(id)).filter((x) => x.action === "withdraw").map((x) => x.payload.was_published);
  assert.deepEqual(await refusal(withdraw("kit", X)), pendingRefusal, "decided, not yet sealed");
  const sealed = sealOf(D);
  assert.equal(sealed.status, 0, `${sealed.stdout}\n${sealed.stderr}`);
  assert.deepEqual(await refusal(withdraw("kit", X)), pendingRefusal, "sealed, not yet printed");
  const d = await printOf(D, { record: false });
  assert.deepEqual(d.written.map((x) => [x.id, x.path]), [[X, "WORLD/marks/sable/the-plot/a-lute/mark.md"]], "the decided settlement prints X, and not Y");
  assert.deepEqual(await refusal(withdraw("kit", X)), pendingRefusal, "printed, its record not made (a failed tag or record stays so)");
  assert.deepEqual(await withdrawals(X), [], "nothing written while it could not be told");
  // recorded and blessed: X is a printed mark, withdrawn as one
  await as("clearing_job", (q) => recordPrintout(q, { window: D, commit: d.commit }));
  git(WORLD, "tag", "-a", `settlement/S${d.settlement}`, "-m", "blessed", d.commit);
  await openWindow();
  const w = await withdraw("kit", X);
  assert.deepEqual([w.withdrawn, w.was_published], [true, true]);
  assert.deepEqual([await withdrawals(X), await withdrawals(Y)], [[true], [false]], "one act each, and the truth in each");
  assert.ok(!printedIds().has(Y), "Y was never printed");
});
