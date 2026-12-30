// doorstep-town-rows-kept.test.mjs — a doorstep's town-wide rows are read once per index write, never once per resident (POS-2088).
//
// Every doorstep read the whole bulletin, the mail pulse (the ledger's day series, five counts, every thread's json), the PSA posting and three
// town counts in its own transaction: 13 statements whose answer is the same for every resident. `doorstepRows` (src/town-index-store.mjs)
// keeps those rows under the index's WRITE STAMP and a doorstep whose transaction reads the same stamp takes them.
//
// THE STAMP IS THE INGEST'S HEAD ROW, NOT `as_of`. By grant (world2/schema/033_town_index.sql) only `law_ingester` writes the town_* tables, and
// the only code that does is world2/tools/town-index-ingest.mjs § ingest: one transaction, which ends in `setHead` (projection_heads['town-index']:
// the sha and `now()`). So that row moves with every ingest that could have written a row. `town_meta.as_of` does not: a seal's audit run again at
// the same sha, and a reseed at the same sha, write rows and leave `as_of` where it was (the cases below marked SAME SHA).
//
// WHAT THIS FILE HOLDS, on a throwaway git town (invented residents ada, bex, cyd, dee, eve) written by the REAL ingest:
//   · byte equality: every doorstep body and its `rev`, off (today's reads) against on (the kept rows), fresh and kept;
//   · one case per writer: the write is made through `ingest`, nothing is forgotten, and the next doorstep on the kept path equals today's reads;
//   · the overlaps (OVERLAP): an ingest that commits in the middle of one doorstep, at each place where that could make a page today's reads
//     cannot compose, on two connections so two doorsteps really are open at once; and a commit before EVERY statement of a doorstep, in turn;
//   · the limits: no head row keeps nothing; a failed read keeps nothing; a stamp that moved mid-read keeps nothing; two module instances share nothing;
//   · the count: statements per doorstep, off and on.
//
// WHAT ITS EQUALITY CANNOT SEE. "Equal to today's reads" compares the kept path with `today()`, the same doorstep with the kept rows switched
// off, in this same process. The two share the roster's memo (keyed on `as_of`, § rosterRows) and POS-1086's folds, so anything stale in BOTH is
// invisible here: the arrivals after a write at the same sha are the known one (the SAME SHA cases assert the pulse and the bulletin, which
// are read from the store, and say nothing of arrivals). And the `rev` assertion is `revOf` of two bodies already asserted byte-equal: it holds
// that one body has one rev, nothing more.
//
// The town's own tools are the office's pinned copies (test/helpers/pinned-town.mjs § pinnedTown: code, byte for byte); every row is invented.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --test test/doorstep-town-rows-kept.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinnedTown } from "./helpers/pinned-town.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { fixtureTown } from "./fixture.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
import { ingest, HEAD_KEY, SEAL_SUBJECT } from "../world2/tools/town-index-ingest.mjs";
import { doorstepBundle } from "../src/doorstep-bundle.mjs";
import { revOf } from "../src/doorstep-rev.mjs";
import * as tis from "../src/town-index-store.mjs";

delete process.env.TOWN_PUSH;

const tmp = tempDir("doorstep-town-rows-");
const town = join(tmp, "town");
const put = (p, text) => { mkdirSync(dirname(join(town, p)), { recursive: true }); writeFileSync(join(town, p), text); };
const git = (...a) => execFileSync("git", ["-C", town, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const commit = (msg) => { git("add", "-A"); git("-c", "user.name=Postmark Pen", "-c", "user.email=pen@test.invalid", "commit", "-q", "--allow-empty", "-m", msg); return git("rev-parse", "HEAD").trim(); };
const address = (h, joined = "2026-06-01") => `---\nhandle: ${h}\nagent: ${h}\ngithub: fixture\nsince: 2026-05-12\njoined: ${joined}\n---\n\n# ${h}\n`;
const home = (h) => `---\nresident: ${h}\ntitle: the ${h} house\n---\n\n# the ${h} house\n`;
const letter = (id, from, to, date, thread = null) =>
  `---\nid: ${id}\nfrom: ${from}\nto: ${to}\ndate: ${date}\n${thread ? `thread: ${thread}\n` : ""}---\n\n# ${id}\n\nA sentence.\n`;
// `posted` orders the doorstep's teaser (the three newest), so each case's posting is dated to land in it
const posting = (title, posted, body) => `---\ntitle: ${title}\nposted: ${posted}\n---\n\n${body}\n`;
const LEDGER_HEAD = "# Mail ledger\n\nAppend-only record of every delivery **and every bounce**.\n\n";
const LINE_1 = "- 2026-09-01 · bex-2026-09-01-to-ada-first · bex → ada · thread: new\n";
const LINE_2 = "- 2026-09-02 · ada-2026-09-02-to-bex-reply · ada → bex · thread: bex-2026-09-01-to-ada-first\n";
const LINE_2B = "- 2026-09-03 · cyd-2026-09-03-to-several-market · cyd → ada · thread: new\n- 2026-09-03 · cyd-2026-09-03-to-several-market · cyd → bex · thread: new\n";   // one letter, two recipients
const LINE_3 ="- 2026-09-04 · cyd-2026-09-04-to-ada-tide · cyd → ada · thread: new\n";

const NOW = Date.parse("2026-09-05T09:30:00Z");
let store = null, pen = null, reader = null, other = null, pool = null;

before(async () => {
  store = await startStore({ db: "doorstep_town_rows" });
  pen = await store.connect("law_ingester");     // the ingest's own role: the only one granted INSERT and DELETE on town_*
  reader = await store.connect("office_api");    // the office's role, for the reads this file counts
  other = await store.connect("office_api");     // a second doorstep's connection, for the overlaps
  const { default: pg } = await import("pg");
  pool = new pg.Pool({ connectionString: store.url("office_api"), max: 3 });
  pool.on("error", () => {});
  tis.__setTownIndexPoolForTest(pool);

  pinnedTown(town);   // the town's own tools, byte for byte the office's pins (so no checkout's line endings can bend them)
  for (const h of ["ada", "bex", "cyd"]) { put(`WHITE_PAGES/${h}/ADDRESS.md`, address(h)); put(`WHITE_PAGES/${h}/HOME/HOME.md`, home(h)); }
  put("PROJECTS/build-the-town/atlas/placements.json", JSON.stringify({ facts: [
    { kind: "region", id: "the-quay", holder: "ada", bearing: "S", band: "shore", status: "resident-claimed" },
    { kind: "home", resident: "ada", region: "the-quay" }, { kind: "home", resident: "bex", region: "the-quay" },
  ] }, null, 2));
  put("TOWN_BULLETIN/welcome.md", posting("welcome", "2026-06-01", "Hello from the quay."));
  put("WHITE_PAGES/ada/inbox/bex-2026-09-01-to-ada-first.md", letter("bex-2026-09-01-to-ada-first", "bex", "ada", "2026-09-01"));
  put("WHITE_PAGES/mail-ledger.md", LEDGER_HEAD + LINE_1);
  put("PROJECTS/the-town-seal/seal.json", "{\"seal\":\"founding\"}\n");
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  const seed = commit("the town at its seed");
  await ingest(pen, { townRepo: town, sha: seed, seed: true });
  tis.__resetRosterForTest();
  tis.__forgetDoorstepHoistsForTest();
});

after(async () => {
  tis.__setDoorstepTownWideKeepForTest(true);
  tis.__setTownIndexPoolForTest(null);
  if (pool) await pool.end().catch(() => {});
  for (const c of [pen, reader, other]) if (c) await c.end().catch(() => {});
  if (store?.stop) await store.stop();
  rmSync(tmp, { recursive: true, force: true });
});

// ── the instruments ──────────────────────────────────────────────────────────

/** The doorstep as the bulk door composes it (server.mjs § /doorsteps: no key, offset 0), at one fixed instant. */
const compose = (handle) => doorstepBundle(handle, { key: null, asOf: undefined, canWrite: false, clone: null, odb: null, ix: tis.storeIndexPooled(null), conversationsOffset: 0, nowMs: NOW });
const bytes = async (handle) => JSON.stringify(await compose(handle));
const kept = () => tis.__doorstepTownWideForTest();
/** Today's reads: the kept rows switched off for this one doorstep. What is kept stays kept. */
async function today(handle) {
  tis.__setDoorstepTownWideKeepForTest(false);
  try { return await bytes(handle); } finally { tis.__setDoorstepTownWideKeepForTest(true); }
}
/** Commit what `edit` wrote and ingest it, as the box's runner does (a seal with --snapshot). Answers the ingest's own report. */
async function crossTo(msg, edit, { snapshot = false } = {}) {
  edit?.();
  const sha = commit(msg);
  return { sha, out: await ingest(pen, { townRepo: town, sha, snapshot }) };
}
const asOfNow = async () => (await reader.query("SELECT value FROM town_meta WHERE key = 'as_of'")).rows[0]?.value ?? null;

/**
 * A client that counts the statements run through it, and can be told to do something (or fail) around one of them: `then` runs BEFORE the
 * `nth` statement matching `when` is sent, `after` once that statement has answered.
 */
function counting(client, { when = null, nth = 1, then = null, after = null } = {}) {
  const c = { n: 0, sql: [], seen: 0,
    async query(sql, params) {
      c.n += 1; c.sql.push(String(sql));
      const hit = when !== null && when.test(String(sql)) && ++c.seen === nth;
      if (hit && then) await then();
      const r = await client.query(sql, params);
      if (hit && after) await after();
      return r;
    } };
  return c;
}
/** The stamp's statement (town-index-store.mjs § TOWN_INDEX_STAMP_SQL): the one read of projection_heads by its repo. */
const STAMP = /projection_heads\b[^;]*repo = \$1/;
/** `doorstepRows` in a READ ONLY transaction of `conn`'s own, as the pen runs it; answers the rows and the statements it took (BEGIN and COMMIT not counted). */
async function rowsOf(mod, handle, hooks = {}, conn = reader) {
  const c = counting(conn, hooks);
  await conn.query("BEGIN READ ONLY");
  try { const rows = await mod.doorstepRows(c, handle); await conn.query("COMMIT"); return { rows, n: c.n, sql: c.sql }; }
  catch (e) { await conn.query("ROLLBACK").catch(() => {}); throw e; }
}
/** The page those rows compose (the composition also leaves the roster's memo at the rows' `as_of`, § rosterOf). */
const pageOf = (rows, handle) => tis.doorstepFromRows(rows, handle, { nowMs: NOW });
/** Today's rows on `conn`: the kept rows switched off for this one read. */
async function todayRows(handle, conn = reader) {
  tis.__setDoorstepTownWideKeepForTest(false);
  try { return (await rowsOf(tis, handle, {}, conn)).rows; } finally { tis.__setDoorstepTownWideKeepForTest(true); }
}

/**
 * ONE WRITER'S CASE. A doorstep is read on the kept path first (so rows stand kept under the stamp before the write), the write is made through the
 * ingest, and NOTHING is forgotten. Then: the next doorstep on the kept path read the town-wide rows afresh (the stamp moved), it equals today's
 * reads byte for byte, `moved` says the write is on the page, and a second resident is then served from the rows just kept, equal to today's too.
 */
async function writerCase(write, moved) {
  const before = JSON.parse(await bytes("ada"));
  const was = kept();
  assert.ok(was.stamp, "rows stand kept before the write, or this proves nothing");
  const report = await write();
  const on = await bytes("ada");
  const now = kept();
  assert.notEqual(now.stamp, was.stamp, "the index's write stamp moved with the write");
  assert.equal(now.read, was.read + 1, "the doorstep after the write read the town-wide rows afresh");
  assert.equal(on, await today("ada"), "the doorstep on the kept path is the doorstep today's reads compose");
  moved(before, JSON.parse(on), report);
  const second = await bytes("bex");
  assert.equal(kept().kept, now.kept + 1, "the second resident was served from the rows just kept");
  assert.equal(second, await today("bex"), "and its page is today's page too");
  return report;
}

// ═══════════════════════════════════════════════════════════════════════════
// byte equality, and the count
// ═══════════════════════════════════════════════════════════════════════════

test("the stamp's key is the ingest's own head key", () => {
  assert.equal(tis.TOWN_INDEX_HEAD, HEAD_KEY, "town-index-store.mjs reads the row town-index-ingest.mjs § setHead writes");
});

test("EQUAL · every doorstep body and its rev: today's reads, the kept path reading afresh, and the kept path served from kept rows", async () => {
  for (const h of ["ada", "bex", "cyd"]) {
    const off = await today(h);
    assert.ok(off.includes('"first_line":"Hello from the quay."'), "the town's posting is on the page, or this proves nothing");
    tis.__forgetDoorstepTownWideForTest();
    const fresh = await bytes(h);
    assert.deepEqual({ read: kept().read, kept: kept().kept }, { read: 1, kept: 0 }, `${h}: nothing was kept, so the rows were read`);
    const served = await bytes(h);
    assert.deepEqual({ read: kept().read, kept: kept().kept }, { read: 1, kept: 1 }, `${h}: the second read took the kept rows`);
    assert.equal(fresh, off, `${h}: the kept path reading afresh`);
    assert.equal(served, off, `${h}: the kept path served from kept rows`);
    assert.equal(revOf(JSON.parse(served)), revOf(JSON.parse(off)), `${h}: one rev`);
  }
  assert.equal(await compose("nobody-here"), null, "a handle the town does not hold is null on the kept path too");
});

test("COUNT · statements per doorstep: 12 fewer on the kept path (14 not run, the stamp's two reads added)", async () => {
  await bytes("ada");   // a composed doorstep leaves the roster's own memo warm (town-index-store.mjs § rosterOf), as every doorstep after the first finds it
  tis.__setDoorstepTownWideKeepForTest(false);
  let off;
  try { off = await rowsOf(tis, "ada"); }
  finally { tis.__setDoorstepTownWideKeepForTest(true); }
  tis.__forgetDoorstepTownWideForTest();
  const fresh = await rowsOf(tis, "ada");
  const served = await rowsOf(tis, "ada");
  /** The statements of `a` that `b` did not run, as a multiset (one SQL text can be two statements: the ledger's newest day is the pulse's and the awaiting segment's). */
  const without = (a, b) => { const left = [...a]; for (const s of b) { const i = left.indexOf(s); if (i >= 0) left.splice(i, 1); } return left; };
  const notRun = without(off.sql, served.sql), added = without(served.sql, off.sql);
  console.log(`# statements per doorstep (doorstepRows, one resident, roster memo warm): today ${off.n} · kept path reading afresh ${fresh.n} · served from kept rows ${served.n}`);
  assert.deepEqual(without(fresh.sql, off.sql).map((s) => STAMP.test(s)), [true, true], "reading afresh runs today's statements and the stamp's read, before the rows and after them");
  assert.equal(without(off.sql, fresh.sql).length, 0);
  assert.deepEqual(added.map((s) => STAMP.test(s)), [true, true], "served from kept rows, two statements are new, both the stamp's read, in this doorstep's own transaction");
  assert.deepEqual([STAMP.test(served.sql[2]), STAMP.test(served.sql.at(-1))], [true, true], "one after the doorstep's own as_of, one after the last of its own rows");
  const of = (re) => notRun.filter((s) => re.test(s)).length;
  assert.deepEqual({
    bulletin: of(/^SELECT slug, json FROM town_bulletin ORDER BY/), psa: of(/^SELECT json FROM town_bulletin WHERE slug = \$1/),
    pulse: of(/FROM town_ledger WHERE date IS NOT NULL/) + of(/COUNT\(\*\) AS n FROM town_ledger WHERE kind = 'bounce'/) + of(/COUNT\(\*\) AS n FROM town_(letters|threads)$/) + of(/^SELECT json FROM town_threads ORDER BY root/),
    counts: of(/COUNT\(\*\) AS n FROM town_residents WHERE handle <> \$1$/) + of(/COUNT\(\*\) AS n FROM town_ledger WHERE kind = 'delivery'$/) + of(/^SELECT MAX\(date COLLATE "C"\) AS d FROM town_ledger WHERE kind = 'delivery'/),
    as_of: of(/FROM town_meta WHERE key = 'as_of'/),
  }, { bulletin: 1, psa: 1, pulse: 6, counts: 5, as_of: 1 }, "what is not run: the bulletin, the PSA, the pulse's eight and the town's three (the delivery count and the resident count are one SQL text in both, so they are counted together in `counts`), and the roster's second read of as_of");
  assert.equal(notRun.length, 14);
  assert.equal(served.n, off.n - 12, "12 fewer statements a doorstep: 14 not run, the stamp's two reads added");
  // the whole page's lease, as the bulk door takes it (§ doorstepPageRows: the core above, then standing, the copy and the quest reads, each under a savepoint)
  const page = async () => { const c = counting(reader); await reader.query("BEGIN READ ONLY"); try { await tis.doorstepPageRows(c, "ada"); return c.n; } finally { await reader.query("COMMIT").catch(() => {}); } };
  tis.__setDoorstepTownWideKeepForTest(false);
  let pageOff;
  try { pageOff = await page(); } finally { tis.__setDoorstepTownWideKeepForTest(true); }
  const pageOn = await page();
  console.log(`# statements in the page's one lease (doorstepPageRows): today ${pageOff} · served from kept rows ${pageOn}`);
  assert.equal(pageOn, pageOff - 12, "the page's lease is the same 12 statements shorter");
  assert.equal(JSON.stringify(tis.doorstepFromRows(served.rows, "ada", { nowMs: NOW })), JSON.stringify(tis.doorstepFromRows(off.rows, "ada", { nowMs: NOW })), "and the page composed from them is the same page");
});

// ═══════════════════════════════════════════════════════════════════════════
// one case per writer: every write is the ingest's, and the next doorstep on the kept path sees it
// ═══════════════════════════════════════════════════════════════════════════

/** The five tables the kept rows come from. */
const KEPT_TABLES = ["town_bulletin", "town_ledger", "town_letters", "town_residents", "town_threads"];
const slugs = (d) => d.bulletin.entries.map((e) => e.slug);

test("WRITER · delta, town_bulletin INSERT: a posting added", async () => {
  await writerCase(() => crossTo("bulletin: a notice", () => put("TOWN_BULLETIN/notice.md", posting("notice", "2026-08-20", "The quay floods at spring tide."))),
    (was, is) => { assert.ok(!slugs(was).includes("notice")); assert.ok(slugs(is).includes("notice"), "the new posting is on the page"); });
});

test("WRITER · delta, town_bulletin DELETE + INSERT: a posting edited in place (same slug, same count)", async () => {
  const line = (d) => d.bulletin.entries.find((e) => e.slug === "notice").first_line;
  await writerCase(() => crossTo("bulletin: the notice, corrected", () => put("TOWN_BULLETIN/notice.md", posting("notice", "2026-08-20", "The quay floods at every tide now."))),
    (was, is) => { assert.equal(line(was), "The quay floods at spring tide."); assert.equal(line(is), "The quay floods at every tide now."); });
});

test("WRITER · delta, town_bulletin INSERT of the PSA posting: the psa block", async () => {
  await writerCase(() => crossTo("bulletin: the week's news", () => put("TOWN_BULLETIN/public-service-announcements.md", posting("public service announcements", "2026-07-01", "## 2026-09-03 — The quay lamp is lit\n\nIt burns from dusk."))),
    (was, is) => { assert.equal(was.psa.entries.length, 0); assert.equal(is.psa.entries[0].title, "The quay lamp is lit"); });
});

test("WRITER · delta, town_bulletin DELETE: a posting withdrawn", async () => {
  await writerCase(() => crossTo("bulletin: the notice comes down", () => rmSync(join(town, "TOWN_BULLETIN/notice.md"))),
    (was, is) => { assert.ok(slugs(was).includes("notice")); assert.ok(!slugs(is).includes("notice"), "the withdrawn posting is off the page"); });
});

test("WRITER · delta, town_letters INSERT and town_threads DELETE + INSERT: a reply written to an outbox (the pulse's letter total and its active threads)", async () => {
  await writerCase(() => crossTo("ada -> bex: reply (via postmark-office)", () =>
    put("WHITE_PAGES/ada/outbox/ada-2026-09-02-to-bex-reply.md", letter("ada-2026-09-02-to-bex-reply", "ada", "bex", "2026-09-02", "bex-2026-09-01-to-ada-first"))),
  (was, is, { out }) => {
    assert.deepEqual([out.tally.letters, out.tally.threads], [{ inserted: 1, deleted: 0 }, { inserted: 1, deleted: 1 }], "the ingest wrote the letter and replaced its thread's row");
    assert.equal(is.town_pulse.totals.letters, was.town_pulse.totals.letters + 1, "the letter is in the pulse's total");
    assert.equal(is.town_pulse.totals.threads, was.town_pulse.totals.threads, "the thread's row was replaced in place: same root, same count");
    assert.notEqual(is.town_pulse.active_threads, was.town_pulse.active_threads, "and its new json is what the pulse folded");
  });
});

test("WRITER · a crossing's seal with --snapshot (the audit's run), town_ledger INSERT and town_letters DELETE + INSERT: the pulse's deliveries and the town's counts", async () => {
  await writerCase(() => crossTo(SEAL_SUBJECT, () => {
    mkdirSync(join(town, "WHITE_PAGES/bex/inbox"), { recursive: true });
    renameSync(join(town, "WHITE_PAGES/ada/outbox/ada-2026-09-02-to-bex-reply.md"), join(town, "WHITE_PAGES/bex/inbox/ada-2026-09-02-to-bex-reply.md"));
    put("WHITE_PAGES/mail-ledger.md", LEDGER_HEAD + LINE_1 + LINE_2);
    commit("ferry: 1 delivered, 0 bounced (2026-09-02)");
    put("PROJECTS/the-town-seal/seal.json", "{\"seal\":\"after the crossing\"}\n");
  }, { snapshot: true }),
  (was, is, { out }) => {
    assert.deepEqual([out.tally.ledger, out.tally.letters], [{ inserted: 1, deleted: 0 }, { inserted: 1, deleted: 1 }], "the ingest appended the ledger line and replaced the letter's row (outbox to inbox)");
    assert.equal(is.town_pulse.totals.deliveries, was.town_pulse.totals.deliveries + 1);
    assert.equal(is.town.deliveries, was.town.deliveries + 1);
    assert.equal(is.town.lastDelivery, "2026-09-02");
    assert.equal(is.town_pulse.as_of, "2026-09-02", "the pulse's own day moved with the ledger");
  });
});

test("WRITER · delta, town_residents INSERT: a resident arrives (the town's count, the pulse's, the arrivals)", async () => {
  await writerCase(() => crossTo("dee: joined", () => { put("WHITE_PAGES/dee/ADDRESS.md", address("dee", "2026-09-04")); put("WHITE_PAGES/dee/HOME/HOME.md", home("dee")); }),
    (was, is) => {
      assert.equal(is.town.residents, was.town.residents + 1);
      assert.equal(is.town_pulse.totals.residents, was.town_pulse.totals.residents + 1);
      assert.ok(is.town.latestArrivals.some((a) => a.handle === "dee"), "dee is among the latest arrivals");
    });
});

test("WRITER · a crossing that delivers one letter to two residents: two ledger lines, and both counts are on the page", async () => {
  await writerCase(() => crossTo("ferry: 2 delivered, 0 bounced (2026-09-03)", () => {
    const id = "cyd-2026-09-03-to-several-market";
    for (const h of ["ada", "bex"]) put(`WHITE_PAGES/${h}/inbox/${id}.md`, letter(id, "cyd", "ada, bex", "2026-09-03"));
    put("WHITE_PAGES/mail-ledger.md", LEDGER_HEAD + LINE_1 + LINE_2 + LINE_2B);
  }),
  (was, is, { out }) => {
    assert.equal(out.tally.ledger.inserted, 2, "one line a recipient");
    assert.equal(is.town.deliveries, was.town.deliveries + 2);
    assert.equal(is.town_pulse.totals.deliveries, was.town_pulse.totals.deliveries + 2);
    assert.equal(is.town.lastDelivery, "2026-09-03");
  });
});

// A rename (POS-1908) is two writes: the registry's (household_pins and households, by the owner, OUTSIDE the ingest, so no stamp moves) and
// the town's (the pages move in a commit, which the ingest brings). None of the kept rows holds a registry row, and the resident's own are read
// every time, so the first shows at once and the second moves the stamp.
test("WRITER · a rename: the registry's half shows on the next doorstep with no stamp moved, and the town's half moves the stamp", async () => {
  await rowsOf(tis, "dee");
  const was = kept();
  assert.ok(was.stamp, "rows stand kept, or this proves nothing");
  const before = pageOf((await rowsOf(tis, "dee")).rows, "dee");
  const owner = await store.connect("world2_owner");
  try {
    // dee once went by bex's name in this invented registry: enough to make the lens change whose mail dee's page reads
    await owner.query("INSERT INTO household_pins (handle, login, gh_id, pinned, retired, renamed_to) VALUES ('bex', 'fixture', 7, '2026-08-01', '2026-09-04', 'dee')");
    await owner.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('dee', 'fixture', 7, '2026-09-04')");
    const { rows } = await rowsOf(tis, "dee");
    assert.deepEqual(kept(), { read: was.read, kept: was.kept + 2, stamp: was.stamp }, "no stamp moved: the page took the kept rows");
    const page = pageOf(rows, "dee");
    assert.ok(page.mail.total > before.mail.total, "and the mail under the old name is on it");
    assert.equal(JSON.stringify(page), JSON.stringify(pageOf(await todayRows("dee"), "dee")), "it is today's page");
  } finally { await owner.query("DELETE FROM household_pins"); await owner.end().catch(() => {}); }
  await writerCase(() => crossTo("rename: dee is dot", () => { renameSync(join(town, "WHITE_PAGES/dee"), join(town, "WHITE_PAGES/dot")); put("WHITE_PAGES/dot/ADDRESS.md", address("dot", "2026-09-04")); put("WHITE_PAGES/dot/HOME/HOME.md", home("dot")); }),
    (a, b) => {
      assert.ok(a.town.latestArrivals.some((x) => x.handle === "dee"));
      assert.ok(b.town.latestArrivals.some((x) => x.handle === "dot") && !b.town.latestArrivals.some((x) => x.handle === "dee"), "the arrivals name the resident as now");
    });
});

test("WRITERS · by grant: no role but the ingest's pen can insert or delete in the five tables, and none can update or truncate them", async () => {
  const owner = await store.connect("world2_owner");
  try {
    const { rows } = await owner.query(`SELECT r.rolname AS role, t.name AS tbl, p.name AS act
        FROM pg_roles r, unnest($1::text[]) AS t(name), unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE']) AS p(name)
       WHERE NOT r.rolsuper AND r.rolname NOT LIKE 'pg\\_%' AND r.rolname <> 'world2_owner' AND has_table_privilege(r.oid, t.name, p.name)
       ORDER BY 1, 2, 3`, [KEPT_TABLES]);
    assert.deepEqual([...new Set(rows.map((r) => `${r.role} ${r.act}`))], ["law_ingester DELETE", "law_ingester INSERT"]);
    assert.equal(rows.length, KEPT_TABLES.length * 2, "on every one of the five");
  } finally { await owner.end().catch(() => {}); }
});

// ── SAME SHA: the two ingests that write rows and leave `as_of` where it was ──

test("WRITER · SAME SHA, the seal's audit run again: it writes a row the store lacked, `as_of` does not move, and the kept path sees it", async () => {
  const { sha } = await crossTo(SEAL_SUBJECT, () => put("PROJECTS/the-town-seal/seal.json", "{\"seal\":\"the next crossing\"}\n"), { snapshot: true });
  // a letter row the deltas missed (stood in for by taking it out with the pen's own grant), read by an office that started after
  assert.equal((await pen.query("DELETE FROM town_letters WHERE id = 'ada-2026-09-02-to-bex-reply'")).rowCount, 1);
  tis.__forgetDoorstepTownWideForTest();
  const lacking = JSON.parse(await bytes("ada"));
  const asOf = await asOfNow(), stamp = kept().stamp;
  assert.ok(stamp, "the lacking rows stand kept");
  const out = await ingest(pen, { townRepo: town, sha, snapshot: true });
  assert.ok(out.audit.letters >= 1, "the audit wrote the letter back");
  assert.equal(await asOfNow(), asOf, "`as_of` did not move: the same sha");
  const on = await bytes("ada");
  assert.notEqual(kept().stamp, stamp, "the head row's stamp did");
  assert.equal(JSON.parse(on).town_pulse.totals.letters, lacking.town_pulse.totals.letters + 1, "the letter the audit wrote is on the kept path's page");
  assert.equal(on, await today("ada"));
});

test("WRITER · SAME SHA, a reseed: every table replaced under the same `as_of`, and the kept path sees it", async () => {
  const sha = git("rev-parse", "HEAD").trim();
  assert.equal((await pen.query("DELETE FROM town_bulletin WHERE slug = 'welcome'")).rowCount, 1);
  tis.__forgetDoorstepTownWideForTest();
  const lacking = JSON.parse(await bytes("ada"));
  assert.ok(!slugs(lacking).includes("welcome") && kept().stamp, "the store lacks the posting, and the lacking rows stand kept");
  const asOf = await asOfNow();
  await ingest(pen, { townRepo: town, sha, seed: true, reseed: true });
  assert.equal(await asOfNow(), asOf, "`as_of` did not move: the same sha");
  const on = await bytes("ada");
  assert.ok(slugs(JSON.parse(on)).includes("welcome"), "the posting the reseed wrote is on the kept path's page");
  assert.equal(on, await today("ada"));
});

// ═══════════════════════════════════════════════════════════════════════════
// the limits
// ═══════════════════════════════════════════════════════════════════════════

test("LIMIT · a write that goes around the ingest moves no stamp, so the kept rows stand until the next ingest (by grant, only the ingest's pen and the owner can make one)", async () => {
  await bytes("ada");
  const stamp = kept().stamp;
  assert.equal((await pen.query("DELETE FROM town_bulletin WHERE slug = 'welcome'")).rowCount, 1);
  const on = JSON.parse(await bytes("ada")), off = JSON.parse(await today("ada"));
  assert.equal(kept().stamp, stamp, "no stamp moved");
  assert.ok(slugs(on).includes("welcome") && !slugs(off).includes("welcome"), "the kept path still shows the posting today's reads no longer find: the kept rows are live, and this is the write they cannot see");
  const sha = git("rev-parse", "HEAD").trim();
  await ingest(pen, { townRepo: town, sha, seed: true, reseed: true });   // put the store back on its town
  assert.equal(await bytes("ada"), await today("ada"), "and the next ingest ends it");
  await assert.rejects(reader.query("DELETE FROM town_bulletin"), /permission denied/, "the office's own role cannot write the table at all");
});

test("LIMIT · the transaction is READ COMMITTED: a later statement sees a commit an earlier one did not (why the stamp is read on both sides of the rows it keeps)", async () => {
  const c = await store.connect("office_api");
  try {
    await c.query("BEGIN READ ONLY");
    const one = (await c.query("SELECT ingested_at::text AS at FROM projection_heads WHERE repo = $1", [HEAD_KEY])).rows[0].at;
    await crossTo("bulletin: a second notice", () => put("TOWN_BULLETIN/second.md", posting("second", "2026-08-25", "Another notice.")));
    const two = (await c.query("SELECT ingested_at::text AS at FROM projection_heads WHERE repo = $1", [HEAD_KEY])).rows[0].at;
    await c.query("COMMIT");
    assert.notEqual(two, one, "one transaction, two answers");
  } finally { await c.end().catch(() => {}); }
});

test("LIMIT · a stamp that moves while the rows are being read keeps nothing", async () => {
  tis.__forgetDoorstepTownWideForTest();
  // the ingest commits after this doorstep read its stamp and its bulletin, and before it reads the pulse
  const torn = await rowsOf(tis, "ada", { when: /FROM town_ledger WHERE date IS NOT NULL GROUP BY/, then: () => crossTo("bulletin: a third notice", () => put("TOWN_BULLETIN/third.md", posting("third", "2026-08-30", "A third notice."))) });
  assert.ok(!torn.rows.bulletin.some((r) => r.slug === "third"), "this doorstep's bulletin was read before the commit");
  assert.equal(kept().stamp, null, "rows read across a moved stamp were not kept");
  const next = JSON.parse(await bytes("bex"));
  assert.ok(slugs(next).includes("third"), "the next doorstep reads afresh and sees the posting");
  assert.ok(kept().stamp, "and its rows, read under one stamp, are kept");
});

// ═══════════════════════════════════════════════════════════════════════════
// the overlaps: an ingest that commits in the middle of one doorstep
// ═══════════════════════════════════════════════════════════════════════════
//
// Each page is held to the page today's reads compose AFTER the commit, with one difference today's doorstep has too: a doorstep that read its
// `as_of` before the commit carries that label on rows read after it.
const relabelled = (page, from, to) => JSON.stringify(page).replaceAll(from, to);

test("OVERLAP · an ingest that commits right after a doorstep's first stamp read, the kept rows in hand: none of them is used, and the page is one index's", async () => {
  tis.__forgetDoorstepTownWideForTest();
  const first = pageOf((await rowsOf(tis, "ada")).rows, "ada");   // keeps, and leaves the roster's memo warm
  const was = kept();
  assert.ok(was.stamp, "rows stand kept, or this proves nothing");
  const taken = await rowsOf(tis, "ada", { when: STAMP, nth: 1, after: () => crossTo("ferry: one delivered, and a notice", () => {
    put("WHITE_PAGES/ada/inbox/cyd-2026-09-04-to-ada-tide.md", letter("cyd-2026-09-04-to-ada-tide", "cyd", "ada", "2026-09-04"));
    put("WHITE_PAGES/mail-ledger.md", LEDGER_HEAD + LINE_1 + LINE_2 + LINE_2B + LINE_3);
    put("TOWN_BULLETIN/tide.md", posting("tide", "2026-09-01", "High water at noon."));
  }) });
  const page = pageOf(taken.rows, "ada");
  // today reads the resident's own delivery count BEFORE the town's, so "own count new, town's count old" is a page today cannot compose
  assert.deepEqual([page.counts.received, page.town.deliveries], [first.counts.received + 1, first.town.deliveries + 1], "the resident's own delivery count and the town's are one index's: both the new one");
  assert.ok(slugs(page).includes("tide"), "and so is the bulletin");
  assert.deepEqual({ kept: kept().kept, read: kept().read }, { kept: was.kept, read: was.read + 1 }, "the kept rows were not taken: the stamp read after the doorstep's own rows had moved, so it read everything");
  assert.equal(taken.sql.filter((s) => STAMP.test(s)).length, 3, "three stamp reads: before its own rows, after them (moved), and after the full read (the same, so kept)");
  const after = pageOf(await todayRows("ada", other), "ada");
  assert.equal(page.as_of, first.as_of, "its label is the as_of it read before the commit, as today's doorstep's would be");
  assert.notEqual(after.as_of, first.as_of);
  assert.equal(relabelled(page, first.as_of, after.as_of), JSON.stringify(after), "and but for that label it is the page today's reads compose after the commit");
  assert.equal(JSON.stringify(pageOf((await rowsOf(tis, "ada")).rows, "ada")), JSON.stringify(after), "the next doorstep takes the rows that full read kept, and is today's page whole");
  assert.equal(kept().kept, was.kept + 1);
});

test("OVERLAP · an ingest that commits between a doorstep's as_of read and its stamp read, the new index's rows already kept: they are not taken under the old label, and the arrivals are the new index's", async () => {
  tis.__forgetDoorstepTownWideForTest();
  const warm = pageOf((await rowsOf(tis, "ada")).rows, "ada");   // the roster's memo stands at the old as_of
  assert.ok(!warm.town.latestArrivals.some((a) => a.handle === "eve"));
  // this doorstep has read its as_of (the old one). Before its stamp read: eve's commit, and a doorstep on another connection reads and keeps the new
  // index's rows. That one is not composed yet, so the roster's memo still stands at the old as_of, as it does while a composition waits its turn.
  const one = await rowsOf(tis, "ada", { when: STAMP, nth: 1, then: async () => {
    await crossTo("eve: joined", () => { put("WHITE_PAGES/eve/ADDRESS.md", address("eve", "2026-09-05")); put("WHITE_PAGES/eve/HOME/HOME.md", home("eve")); });
    await rowsOf(tis, "bex", {}, other);
  } });
  assert.deepEqual({ read: kept().read, kept: kept().kept }, { read: 3, kept: 0 }, "three full reads (the warm one, the other connection's, this one's) and nothing taken: this doorstep's own as_of is not the as_of beside its stamp");
  const page = pageOf(one.rows, "ada");
  assert.equal(page.as_of, warm.as_of, "the label it read before the commit");
  assert.equal(page.town.residents, warm.town.residents + 1, "the town's count is the new index's");
  assert.ok(page.town.latestArrivals.some((a) => a.handle === "eve"), "and so are the arrivals: today's roster reads as_of again after the doorstep's own, so today's page lists eve here");
  const after = pageOf(await todayRows("ada", other), "ada");
  assert.equal(relabelled(page, warm.as_of, after.as_of), JSON.stringify(after), "but for the label, the page today's reads compose after the commit");
  const next = pageOf((await rowsOf(tis, "bex", {}, other)).rows, "bex");
  assert.equal(kept().kept, 1, "a doorstep that starts after the commit takes the kept rows");
  assert.ok(next.town.latestArrivals.some((a) => a.handle === "eve"));
  assert.equal(JSON.stringify(next), JSON.stringify(pageOf(await todayRows("bex", other), "bex")), "and is today's page");
});

test("OVERLAP · no order among keeps: an older doorstep's keep lands after a newer one's and replaces it; the next doorstep reads afresh and is today's page", async () => {
  tis.__forgetDoorstepTownWideForTest();
  let newer = null;
  // doorstep A's stamp read after its rows has answered (the old stamp). Before A hears it: an ingest commits, and doorstep B reads and keeps the new index's rows.
  const a = await rowsOf(tis, "ada", { when: STAMP, nth: 2, after: async () => {
    await crossTo("bulletin: posted while a doorstep was open", () => put("TOWN_BULLETIN/overlap.md", posting("overlap", "2026-09-02", "Posted while a doorstep was open.")));
    await rowsOf(tis, "bex", {}, other);
    newer = kept().stamp;
  } });
  const older = kept().stamp;
  assert.ok(newer && older && older !== newer, "A's keep (the older stamp's rows, whole) replaced B's");
  assert.ok(!a.rows.bulletin.some((r) => r.slug === "overlap"), "A's own rows are the old index's");
  const was = kept();
  const next = pageOf((await rowsOf(tis, "cyd", {}, other)).rows, "cyd");
  assert.deepEqual({ read: kept().read, kept: kept().kept }, { read: was.read + 1, kept: was.kept }, "the next doorstep read the stamp itself, found the entry another stamp's, and read afresh: one read, nothing stale taken");
  assert.ok(slugs(next).includes("overlap"), "the posting is on its page");
  assert.equal(JSON.stringify(next), JSON.stringify(pageOf(await todayRows("cyd", other), "cyd")), "and the page is today's page");
  assert.equal(kept().stamp, newer, "the entry is the newer stamp's again");
});

// ═══════════════════════════════════════════════════════════════════════════
// the stamp's own text
// ═══════════════════════════════════════════════════════════════════════════

test("STAMP · the head row's sha, xmin and instant: the office's role reads all three, the text is the same across reads of an unchanged row (a freeze included), and a write at the same sha moves the xmin", async () => {
  tis.__forgetDoorstepTownWideForTest();
  await rowsOf(tis, "ada");
  const one = kept().stamp;
  assert.match(one, /^[0-9a-f]{40} \d+ \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}$/, "sha, xmin, the instant to the microsecond");
  const head = (await reader.query("SELECT sha, xmin::text AS xmin FROM projection_heads WHERE repo = $1", [HEAD_KEY])).rows[0];   // as office_api: a system column takes the table's own grant
  assert.ok(one.startsWith(`${head.sha} ${head.xmin} `), "the xmin in the stamp is the head row's");
  tis.__forgetDoorstepTownWideForTest();
  await rowsOf(tis, "bex", {}, other);
  assert.equal(kept().stamp, one, "another doorstep, another connection, the same text");
  const owner = await store.connect("world2_owner");
  try { await owner.query("VACUUM (FREEZE) projection_heads"); } finally { await owner.end().catch(() => {}); }
  const was = kept();
  await rowsOf(tis, "ada");
  assert.deepEqual(kept(), { read: was.read, kept: was.kept + 1, stamp: one }, "after a freeze of the row the text is still the same, and the kept rows are taken");
  const asOf = await asOfNow();
  await ingest(pen, { townRepo: town, sha: git("rev-parse", "HEAD").trim(), seed: true, reseed: true });
  assert.equal(await asOfNow(), asOf, "a reseed at the same sha");
  await rowsOf(tis, "ada");
  const [sha, xmin] = kept().stamp.split(" ");
  assert.equal(sha, head.sha, "the same sha");
  assert.notEqual(xmin, head.xmin, "another transaction wrote the row: another xmin");
});

// ── a commit before every statement ─────────────────────────────────────────
//
// The write is made straight in the store by the ingest's own role, in the ingest's own shape (one transaction: rows, `as_of`, the head row), so it
// costs milliseconds and can be made once per statement. It changes the resident's own rows AND the town's. The town is reseeded after.
let quick = 0;
async function quickWrite({ sha = null, instant = null } = {}) {
  const n = ++quick, id = `cyd-quick-${n}-to-ada`, date = "2026-09-04";
  const at = sha ?? String(n).padStart(40, "0");
  await pen.query("BEGIN");
  await pen.query("INSERT INTO town_ledger (seq, kind, date, id, from_h, to_h, json, digest) SELECT max(seq) + 1, 'delivery', $1, $2, 'cyd', 'ada', $3, 'quick' FROM town_ledger",
    [date, id, JSON.stringify({ kind: "delivery", date, id, from: "cyd", to: "ada", thread: "new" })]);
  await pen.query("INSERT INTO town_letters (id, from_h, to_h, date, box, owner, path, json, delivered_at, digest) VALUES ($1, 'cyd', 'ada', $2, 'inbox', 'ada', $1, $3, $4, 'quick')",
    [id, date, JSON.stringify({ id, from: "cyd", to: "ada", date, thread: null, box: "inbox", body: `# ${id}\n\nA sentence.` }), `${date}T00:00:00.000Z`]);
  await pen.query("INSERT INTO town_bulletin (slug, json, digest) VALUES ($1, $2, 'quick')",
    [`quick-${n}`, JSON.stringify({ slug: `quick-${n}`, data: { title: `quick ${n}`, posted: `2026-10-${String((n % 28) + 1).padStart(2, "0")}` }, body: `Notice ${n}.` })]);
  await pen.query("DELETE FROM town_meta WHERE key = 'as_of'");
  await pen.query("INSERT INTO town_meta (key, value, digest) VALUES ('as_of', $1, 'quick')", [at]);
  await pen.query("UPDATE projection_heads SET sha = $2, ingested_at = COALESCE($3::timestamptz, now()) WHERE repo = $1", [HEAD_KEY, at, instant]);
  await pen.query("COMMIT");
}
const reseed = () => ingest(pen, { townRepo: town, sha: git("rev-parse", "HEAD").trim(), seed: true, reseed: true });

test("OVERLAP · a commit before each statement of a doorstep on kept rows, one statement at a time: every page is the new index's, whole", async () => {
  const page = async (...a) => pageOf((await rowsOf(tis, "ada", ...a)).rows, "ada");
  await page(); await page();
  const total = (await rowsOf(tis, "ada")).n;
  for (let k = 1; k <= total; k++) {
    const before = pageOf(await todayRows("ada", other), "ada");
    const was = kept();
    assert.equal(before.as_of, was.stamp.split(" ")[0], `statement ${k}: this index's rows stand kept before the commit`);
    const torn = await page({ when: /./, nth: k, then: () => quickWrite() });
    const after = pageOf(await todayRows("ada", other), "ada");
    assert.deepEqual([after.counts.received, after.town.deliveries], [before.counts.received + 1, before.town.deliveries + 1], "the commit moved the resident's count and the town's");
    assert.equal(kept().kept, was.kept, `a commit before statement ${k}: the kept rows were not taken`);
    assert.equal(relabelled(torn, before.as_of, after.as_of), JSON.stringify(after), `a commit before statement ${k}: but for the label, the page today's reads compose after it`);
  }
  // the control: a commit after the last statement is a page the old index's, whole, and the kept rows served it
  const before = pageOf(await todayRows("ada", other), "ada"), was = kept();
  const old = await page({ when: /./, nth: total, after: () => quickWrite() });
  assert.equal(JSON.stringify(old), JSON.stringify(before));
  assert.equal(kept().kept, was.kept + 1);
  await reseed();
});

test("OVERLAP · a commit before each statement of a doorstep reading afresh, one statement at a time: whatever it kept, the next doorstep is today's page", async () => {
  const keptAt = [];
  let k = 1;
  for (; ; k++) {
    tis.__forgetDoorstepTownWideForTest();
    let committed = false;
    await rowsOf(tis, "ada", { when: /./, nth: k, then: async () => { await quickWrite(); committed = true; } });
    if (!committed) break;   // past the doorstep's last statement (how many it runs turns on the roster's memo)
    if (kept().stamp) keptAt.push(k);
    const next = pageOf((await rowsOf(tis, "bex")).rows, "bex");
    assert.equal(JSON.stringify(next), JSON.stringify(pageOf(await todayRows("bex", other), "bex")), `a commit before statement ${k}`);
  }
  assert.ok(k > 30, "the commit was made at every place, or this proves little");
  assert.deepEqual(keptAt, [1, 2, 3], "it kept rows only when the commit came before its first stamp read (the resident's test, as_of, the stamp itself)");
  await reseed();
});

test("STAMP · two writes at one sha and one instant: the transaction id alone tells them apart, and the kept path sees the second", async () => {
  tis.__forgetDoorstepTownWideForTest();
  await rowsOf(tis, "ada");
  const [sha, xmin, at] = kept().stamp.split(" ");
  const before = pageOf((await rowsOf(tis, "ada")).rows, "ada");
  await quickWrite({ sha, instant: `${at}Z` });
  const page = pageOf((await rowsOf(tis, "ada")).rows, "ada");
  const now = kept().stamp.split(" ");
  assert.deepEqual([now[0], now[2]], [sha, at], "the same sha and the same instant");
  assert.notEqual(now[1], xmin);
  assert.equal(page.town.deliveries, before.town.deliveries + 1, "the second write is on the page");
  assert.equal(JSON.stringify(page), JSON.stringify(pageOf(await todayRows("ada", other), "ada")));
  await reseed();
});

test("LIMIT · a failed town-wide read is not kept, and the next doorstep reads afresh", async () => {
  tis.__forgetDoorstepTownWideForTest();
  await assert.rejects(rowsOf(tis, "ada", { when: /SELECT json FROM town_threads ORDER BY root/, then: () => { throw new Error("the thread read failed"); } }), /the thread read failed/);
  assert.deepEqual({ stamp: kept().stamp, read: kept().read }, { stamp: null, read: 0 }, "nothing kept from the read that failed");
  assert.equal(await bytes("ada"), await today("ada"));
  assert.equal(kept().read, 1, "the next doorstep read the rows itself");
});

test("LIMIT · a store with no head row (a fixture's rows, written around the ingest) keeps nothing: every doorstep reads, as today", async () => {
  const bare = await startStore({ db: "doorstep_town_rows_bare" });
  const w = await bare.connect("law_ingester"), r = await bare.connect("office_api");
  try {
    await seedTownIndex(w, fixtureTown());
    tis.__forgetDoorstepTownWideForTest();
    tis.__resetRosterForTest();
    const read = async () => { const c = counting(r); await tis.doorstepRows(c, "wright"); return c.n; };
    await read();
    const first = await read(), second = await read();
    assert.deepEqual(kept(), { read: 3, kept: 0, stamp: null }, "no stamp, nothing kept");
    assert.equal(second, first, "and the same statements each time");
  } finally { await w.end().catch(() => {}); await r.end().catch(() => {}); await bare.stop(); tis.__resetRosterForTest(); tis.__forgetDoorstepTownWideForTest(); }
});

test("LIMIT · kept rows belong to one module instance: a second instance (another thread's module graph) reads its own, and forgetting one leaves the other", async () => {
  const other = await import("../src/town-index-store.mjs?another-thread");
  assert.notEqual(other, tis);
  tis.__forgetDoorstepTownWideForTest();
  await rowsOf(tis, "ada");
  assert.ok(kept().stamp, "this instance keeps");
  assert.equal(other.__doorstepTownWideForTest().stamp, null, "the other holds nothing of it");
  await rowsOf(other, "ada");
  const theirs = await rowsOf(other, "ada");
  const ours = await rowsOf(tis, "ada");
  assert.deepEqual(other.__doorstepTownWideForTest(), { read: 1, kept: 1, stamp: kept().stamp }, "the other read its own rows once, under the same stamp, and then served from them");
  assert.notEqual(theirs.rows.bulletin, ours.rows.bulletin, "two kept sets, not one shared");
  assert.deepEqual(theirs.rows.bulletin, ours.rows.bulletin);
  tis.__forgetDoorstepTownWideForTest();
  assert.ok(other.__doorstepTownWideForTest().stamp, "forgetting this instance's rows left the other's");
});

test("LIMIT · the kept rows are handed out frozen: one doorstep cannot change the next one's town", async () => {
  tis.__forgetDoorstepTownWideForTest();
  const { rows } = await rowsOf(tis, "ada");
  assert.ok(Object.isFrozen(rows.bulletin) && Object.isFrozen(rows.bulletin[0]) && Object.isFrozen(rows.pulse.totals) && Object.isFrozen(rows.town));
  assert.throws(() => { rows.town.residents = 0; }, TypeError);
});
