// town-index-store.mjs — the office's town index readers, over the store's
// town_* tables (033_town_index.sql). Each was ported from its office.db reader
// in queries.mjs (POS-268), answering exactly what that reader answered; those
// readers went with office.db (POS-656), and their answers over the suites'
// fixture are kept as the record the readers are still held to (test/golden/office-db-twins,
// test/town-index-reads.test.mjs and its siblings). The SQL lives here; the
// answer shapes it fills are queries.mjs's exports.
//
// A door that cannot reach the store says so (the pen's 503); there is no other
// index to answer from (`the-town/the-disclosure`).
//
// ── WHAT A PORT HAS TO CARRY ─────────────────────────────────────────────────
//
// Three sqlite behaviours the doors' answers depended on without saying so, and
// still do:
//   · text compares and sorts BYTEWISE. Postgres' default collation does not, so
//     every comparison and ORDER BY on text here is `COLLATE "C"`.
//   · LIKE ignores ASCII case, and only ASCII case. `ilike` would fold more
//     than that, so both sides are folded with `translate` over A–Z alone.
//   · rows come back in insert order where nothing orders them (a commit's files
//     by rowid). The store keeps that order as `n` (town_repo_log).
// And one it did say: `GROUP BY sha ORDER BY committed_at DESC` breaks ties by
// sha ascending (measured on the live index: 47 tied timestamps, 0 positions
// that differ from that order), so the port names the tiebreak.
//
// Every reader takes a client (anything with pg's `query`), so a caller runs it
// inside `officeRead`'s READ ONLY transaction and a test runs it on its own.

import { dayListSince, utcDayBound } from "./date-filter.mjs";
import { PEN_CALLERS } from "./pen-caller-labels.mjs"; // POS-1697: the index's pen borrows (both pools below) say they are the index's
import { wholeNumber } from "./whole-number.mjs";
import { deepFreeze, sameScalars } from "./hoist.mjs"; // POS-1086: the doorstep's town-wide halves, kept once per input
import { publicActSql } from "./hearth-public.mjs"; // POS-1027: which acts a public read may name
// The row SHAPES (pages, cards, entries) are queries.mjs's own exported
// functions; only the SQL is written here. A reader that restated a shape
// would be the private copy that drifts.
import {
  repoLogPage, repoLogCommit, regionListing, regionPage, regionWhole,
  bulletinListing, bulletinTeaserOf, bulletinEntryOf,
  stampsRosterPage, stampsDetailOf, stampParties,
  potBoardOf, questBoardWith, withGivers,
  excerpt, deliveryOf, LETTER_READING_LAW_LINE, withWhole, MAIL_PAGE, SEARCH_LETTERS, SEARCH_RESIDENTS,
  mailListOf, letterListNoRegion, letterListPage, letterPageCap, correspondentsOf, mailAwaitingOf, searchPage, metricsMailOf,
  rollEntry, residentPageOf, townSummaryOf, residentOf, windowReadOf, psaFoldOf, doorstepOf, DOORSTEP_SIZES, PSA_SLUG, CARD_MAIL,
} from "./queries.mjs";
import { isResidentHandle, isPublicResident, PEN_HANDLE } from "./residency.mjs"; // the door's admission grammar, as readRoll filters by it
import { retiredPotsOf, treasuryOf } from "./funding.mjs"; // POS-1946: the treasury's receipts are set apart from a pot's goal progress; CORE-307: which pots have retired
import { lastActiveFor } from "./last-active.mjs"; // a resident's newest act, from acts and town_letters (POS-481)
import { CROSSING_SEAL_SUBJECT, copyCrossing, notInCopyDefect } from "./crossings.mjs"; // the crossing's closing commit, and its words (POS-332)
import { holdStoreProbe, UNREACHABLE_DEFECT, UNREACHABLE_HINT } from "./index-probe.mjs";
import { errorSaid } from "./fault-words.mjs"; // an error's text for the LOG only (the quest board's fault line, POS-965)
import { discoveryAsk, readCursor, textBoundOf, discoveryPage, discoveryTablesIn, generationOf, DISCOVERY_LIMITS, PAST_EVERY_KEY,
  NOT_INSTALLED, NOT_BUILT, noResident, resetNote } from "./town-discovery.mjs"; // POS-497: discovery's bounds, cursor and words

import { freshnessFor, composeHome, composeFoundedHome } from "./paper-fresh.mjs"; // the freshness ladder, as home below uses it
import { holdByLimit, PAGE_DEFAULT } from "./page-rows.mjs"; // POS-732: the awaiting segment, held as its read is
import { TRIM_SET } from "./unknown-resident-note.mjs"; // what String.prototype.trim removes, for the database's btrim (read at call time: that module reads this one)
import { residentLensVia, actorsThrough, participantsThrough } from "./resident-rename.mjs"; // POS-1908: a renamed resident's mailbox under every name they have held

/**
 * A SAY'S PARENT REFERENCE (POS-1035; the close block's POS-1024 row): the act number a say answers (`payload.reply_to`), selected
 * alone — never the payload, never the words — and only for `action = 'say'`. Null for every other act and every old say.
 */
export const SAY_REPLY_SQL = "CASE WHEN action = 'say' THEN payload->>'reply_to' END AS reply_to";

/** sqlite's LIKE: ASCII case folded on both sides, nothing else. The fold is search's, and for its reason (`like` below, POS-1072): `translate` made a read of one file's log take seconds (POS-2114). */
const likeAscii = (col, param, escape = "\\") => `lower(${col} COLLATE "C") LIKE lower(${param}::text COLLATE "C") ESCAPE '${escape}'`;

/**
 * The town's mail ledger, every event in ledger order (POS-351: the site's
 * ledger.json comes through the office). Each entry is the vendored reader's
 * own object, stored whole in `town_ledger.json`.
 */
export async function townLedger(q) {
  const asOf = await townIndexAsOf(q);
  const entries = (await q.query("SELECT json FROM town_ledger ORDER BY seq")).rows.map((r) => JSON.parse(r.json));
  return { as_of: asOf, total: entries.length, entries };
}

/** The town's docs (POS-351), from town_meta `docs`; `{}` when the index predates the key. */
export async function townDocs(q) {
  const asOf = await townIndexAsOf(q);
  const r = (await q.query("SELECT value FROM town_meta WHERE key = 'docs'")).rows[0];
  return { as_of: asOf, docs: r?.value ? JSON.parse(r.value) : {} };
}

/** The sha the store's index was last ingested at (town_meta `as_of`), or null. */
export async function townIndexAsOf(q) {
  const r = await q.query("SELECT value FROM town_meta WHERE key = 'as_of'");
  return r.rows[0]?.value ?? null;
}

/** The copy the index holds: the newest commit time and the newest crossing seal in town_repo_log. */
export async function indexCopy(q) {
  const newest = (await q.query("SELECT MAX(committed_at COLLATE \"C\") AS at FROM town_repo_log")).rows[0]?.at ?? null;
  const seal = (await q.query(`SELECT sha, committed_at AS at FROM town_repo_log WHERE subject = $1
      ORDER BY committed_at COLLATE "C" DESC, sha COLLATE "C" LIMIT 1`, [CROSSING_SEAL_SUBJECT])).rows[0];
  return { newest, seal: seal ? { sha: seal.sha, at: seal.at } : null };
}

/**
 * The 404 for a letter id the door's index does not hold (POS-332): the copy
 * that was read, and the crossing it has caught up to, from the store's
 * repo_log, the index the lookup asked. A history that cannot be read is said;
 * it never turns the 404 into a 500.
 */
export async function letterNotInCopy({ env = process.env } = {}) {
  let copy;
  try {
    const r = await storeAnswer((c) => indexCopy(c), { env });
    copy = r.refused ? undefined : r.out;
  } catch { copy = undefined; }
  return notInCopyDefect(copy === undefined ? undefined : copyCrossing(copy.seal), copy === undefined ? undefined : copy.newest); // POS-1438: the newest change too, not only the last seal
}

/** The repo log, newest commit first: filtered by path prefix, author, since and until, paged, with the total (the commit and page shapes are queries.mjs § repoLogCommit and repoLogPage). */
export async function repoLog(q, opts = {}) {
  const limit = Math.min(Math.max(wholeNumber(opts.limit) || 30, 1), 200);
  const offset = Math.max(wholeNumber(opts.offset) || 0, 0);
  const where = [];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const likePrefix = opts.path ? String(opts.path).replace(/[\\%_]/g, (c) => "\\" + c) + "%" : null;
  if (likePrefix) where.push(likeAscii("path", p(likePrefix)));
  if (opts.author) where.push(likeAscii("author", p(`%${opts.author}%`), "")); // sqlite's author LIKE has no escape at all
  if (opts.since) where.push(`committed_at COLLATE "C" >= ${p(String(opts.since))}`);
  if (opts.until) {
    const u = String(opts.until);
    where.push(`committed_at COLLATE "C" <= ${p(u.length === 10 ? `${u}T23:59:59.999Z` : u)}`);
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const fixed = params.slice();
  // One commit's rows share its time, author and subject, so min() is that value.
  const commits = (await q.query(
    `SELECT sha, min(committed_at) AS committed_at, min(author) AS author, min(subject) AS subject
       FROM town_repo_log ${clause} GROUP BY sha
      ORDER BY min(committed_at) COLLATE "C" DESC, sha COLLATE "C" LIMIT ${p(limit)} OFFSET ${p(offset)}`, params)).rows;
  const total = Number((await q.query(`SELECT COUNT(DISTINCT sha) AS n FROM town_repo_log ${clause}`, fixed)).rows[0].n);
  const filesWhere = likePrefix ? `sha = $1 AND ${likeAscii("path", "$2")}` : "sha = $1";
  const filesArgs = (sha) => (likePrefix ? [sha, likePrefix] : [sha]);
  const out = [];
  for (const c of commits) {
    const files = (await q.query(`SELECT op, path FROM town_repo_log WHERE ${filesWhere} ORDER BY n LIMIT 100`, filesArgs(c.sha))).rows
      .map((r) => ({ op: r.op, path: r.path }));
    const ft = files.length === 100
      ? Number((await q.query(`SELECT COUNT(*) AS n FROM town_repo_log WHERE ${filesWhere}`, filesArgs(c.sha))).rows[0].n)
      : files.length;
    out.push(repoLogCommit(c, files, ft));
  }
  return repoLogPage({ total, limit, offset }, out);
}

const REGIONS_PAGE = 25;

/** The atlas's regions, by id, paged (listing and page shapes: queries.mjs § regionListing, regionPage). */
export async function regionList(q, { limit, offset } = {}) {
  const n = Math.min(Math.max(wholeNumber(limit) || REGIONS_PAGE, 1), 200);
  const start = Math.max(wholeNumber(offset) || 0, 0);
  const total = Number((await q.query("SELECT COUNT(*) AS n FROM town_regions")).rows[0].n);
  const rows = (await q.query(`SELECT id, name, json FROM town_regions ORDER BY id COLLATE "C" LIMIT $1 OFFSET $2`, [n, start])).rows;
  return regionPage({ total, n, start }, rows.map(regionListing));
}

/**
 * One region whole, by id or name, or null. sqlite's `.get()` on `id = ? OR name = ?`
 * answered the first row in table order; a slug that is one region's id and
 * another's name is not a case the atlas has, and the id match is taken first.
 */
export async function regionOne(q, slug) {
  const row = (await q.query(
    `SELECT id, name, json FROM town_regions WHERE id = $1 OR name = $1 ORDER BY (id = $1) DESC, id COLLATE "C" LIMIT 1`, [slug])).rows[0];
  return row ? regionWhole(row) : null;
}

/** The bulletin's listing: every posting's listing line, by slug, bytewise. */
export async function bulletinList(q) {
  return (await bulletinRows(q)).map(bulletinListing);
}

/** The bulletin's rows as the store holds them: the SQL half of bulletinList (POS-1064: the doorstep loads rows under the connection and lists them after). */
async function bulletinRows(q) {
  return (await q.query(`SELECT slug, json FROM town_bulletin ORDER BY slug COLLATE "C"`)).rows;
}

/** The bulletin's teaser page (read_bulletin's paged answer, and the doorstep's teaser). */
export async function bulletinTeaser(q, opts = {}) {
  return bulletinTeaserOf(await bulletinList(q), opts);
}

/** One bulletin posting whole, or null. */
export async function bulletinEntry(q, slug) {
  const row = (await q.query("SELECT json FROM town_bulletin WHERE slug = $1", [slug])).rows[0];
  return row ? bulletinEntryOf(row.json) : null;
}

// The stamps roster page a caller who names no size gets. ✎ A proposal: the top
// of the table is what a roster read is for, and the whole table was 256 rows
// when this was first written (more than the town's 131 people then, because
// escrow accounts are rows too) and grows with every household.
const STAMPS_PAGE = 50;

/** The stamps roster, richest first, paged; the minted total is the store's own meta. */
export async function stampsRoster(q, { limit, offset } = {}) {
  const n = Math.min(Math.max(wholeNumber(limit) || STAMPS_PAGE, 1), 200);
  const start = Math.max(wholeNumber(offset) || 0, 0);
  const accounts = Number((await q.query("SELECT COUNT(*) AS n FROM town_stamps")).rows[0].n);
  const balances = (await q.query(
    `SELECT handle, balance FROM town_stamps ORDER BY balance DESC, handle COLLATE "C" LIMIT $1 OFFSET $2`, [n, start])).rows;
  const minted = (await q.query("SELECT value FROM town_meta WHERE key = 'stamps_minted'")).rows[0]?.value;
  return stampsRosterPage({ minted, accounts, n, start }, balances);
}

/** One handle's stamps detail: its balance row, with the funding and keeping rows of its parties. */
export async function stampsDetail(q, handle) {
  const r = await stampsDetailRows(q, handle);
  return stampsDetailOf(r.row, { holoRows: r.holoRows, keepingRows: r.keepingRows });
}

/** The SQL half of stampsDetail: the balance row and the funding rows of the handle's parties (the doorstep composes them after the connection is back). */
async function stampsDetailRows(q, handle) {
  const row = (await q.query("SELECT balance, mint_count, staked FROM town_stamps WHERE handle = $1", [handle])).rows[0];
  const parties = await stampParties(handle, q);   // the registry through the held client, never a second pool while this transaction is open (POS-963)
  const holoRows = (await q.query(
    `SELECT h.party, h.pot, h.holo, h.epoch, h.date, h.receipt, r.usd AS usd
       FROM town_funding_holo h LEFT JOIN town_pot_receipts r ON r.receipt = h.receipt
      WHERE h.party = ANY($1::text[]) ORDER BY h.date COLLATE "C", h.seq, r.seq`, [parties])).rows;
  const keepingRows = (await q.query(
    `SELECT pot, n, epoch, date FROM town_funding_keeping_mint WHERE party = ANY($1::text[]) ORDER BY date COLLATE "C", seq`, [parties])).rows;
  return { row, holoRows, keepingRows };
}

/** The pot board's rows: each pot with its roll, receipts, escrow and stakers, by id (bytewise where sqlite compared text), and the funding ledger's invalid lines. */
export async function potBoardRows(q) {
  const pots = (await q.query(`SELECT id, json FROM town_pots ORDER BY id COLLATE "C"`)).rows;
  const out = [];
  for (const r of pots) {
    out.push({
      id: r.id, json: r.json,
      roll: (await q.query(`SELECT patron, usd, date, receipt, holo FROM town_funding_roll WHERE pot = $1 ORDER BY date COLLATE "C", seq`, [r.id])).rows,
      receipts: (await q.query(`SELECT rail, usd, date, receipt, payer FROM town_pot_receipts WHERE pot = $1 ORDER BY date COLLATE "C", seq`, [r.id])).rows,
      staked: (await q.query("SELECT staked FROM town_pot_escrow WHERE pot = $1", [r.id])).rows[0]?.staked ?? 0,
      stakers: (await q.query(`SELECT handle, staked FROM town_pot_stakers WHERE pot = $1 ORDER BY staked DESC, handle COLLATE "C"`, [r.id])).rows,
      // POS-1946: the epochs a close settled receipts in, as the index holds them (a close's holo rows, and the retired keeping rows):
      // the label of the pot's period (funding.mjs § potPeriodOf)
      closed: (await q.query(`SELECT DISTINCT epoch FROM town_funding_holo WHERE pot = $1 AND epoch IS NOT NULL
        UNION SELECT DISTINCT epoch FROM town_funding_keeping_mint WHERE pot = $1 AND epoch IS NOT NULL ORDER BY 1`, [r.id])).rows.map((x) => x.epoch),
    });
  }
  return { pots: out, invalid: (await q.query("SELECT row_kind, line, reason FROM town_funding_invalid ORDER BY seq")).rows };
}

/**
 * Each handle's open pot stakes, from the store: Map(handle -> Map(pot -> staked)).
 * town_pot_stakers is funding.mjs § foldFunding's own `potEscrowByHandle` (town-index.mjs
 * writes it, zeros dropped), re-derived by the ingest whenever the ledger moves, so
 * the estate reads the fold the index already ran instead of folding the whole
 * ledger on every call (POS-718).
 */
export async function potStakes(q, handles = []) {
  const rows = (await q.query(`SELECT handle, pot, staked FROM town_pot_stakers WHERE handle = ANY($1::text[])`, [handles])).rows;
  const out = new Map();
  for (const r of rows) {
    if (!out.has(r.handle)) out.set(r.handle, new Map());
    out.get(r.handle).set(r.pot, r.staked);
  }
  return out;
}

/**
 * Each handle's open pot LOTS (POS-1305): Map(handle -> [{ pot, lot, staked, keep, changed }]), in pot and lot order.
 * town_pot_lots is funding.mjs § foldPotLotIndex's open lots (107_pot_choices.sql), re-derived by the ingest with the
 * rest of the funding fold. A store without 107 answers `null` (the projection is not installed there), never an
 * empty map that would read as "no lots".
 */
export async function potLots(q, handles = []) {
  const present = (await q.query("SELECT to_regclass('town_pot_lots') IS NOT NULL AS present")).rows[0]?.present === true;
  if (!present) return null;
  const rows = (await q.query(
    `SELECT handle, pot, lot, staked, keep, changed FROM town_pot_lots WHERE handle = ANY($1::text[]) ORDER BY pot COLLATE "C", lot COLLATE "C"`,
    [handles])).rows;
  const out = new Map();
  for (const r of rows) {
    if (!out.has(r.handle)) out.set(r.handle, []);
    out.get(r.handle).push({ pot: r.pot, lot: r.lot, staked: r.staked, keep: r.keep, changed: r.changed });
  }
  return out;
}

/** What every board reads from the clone beside its rows: the town's treasury handle (POS-1946) and the pots the ledger says have retired (CORE-307). */
const boardFacts = (clone) => ({ treasury: treasuryOf(clone), retired: retiredPotsOf(clone) });

/** The pot board (queries.mjs § potBoardOf) over potBoardRows. `opts` is § boardFacts. */
export async function potBoard(q, extraInvalid = [], opts = {}) {
  return potBoardOf(await potBoardRows(q), extraInvalid, opts);
}

/** A handle's standing row, or null. */
export async function standingFor(q, handle) {
  return standingOfJson(await standingJsonFor(q, handle));
}

/** The SQL half of `standingFor` (POS-1129): the row's json text, or null, so a caller holding the connection parses it after (`standingOfJson`). */
export async function standingJsonFor(q, handle) {
  return (await q.query("SELECT json FROM town_quest_standing WHERE handle = $1", [handle])).rows[0]?.json ?? null;
}

/** `standingJsonFor`'s text, parsed: a bent row (json that does not parse) is null, not a throw. */
export function standingOfJson(json) {
  try { return json ? JSON.parse(json) : null; } catch { return null; }
}

/** The index meta a quest board reads (quest_registry, quest_day, and POS-961's quest_invites), from the store's own town_meta. */
async function questMeta(q) {
  const rows = (await q.query("SELECT key, value FROM town_meta WHERE key IN ('quest_registry', 'quest_day', 'quest_invites')")).rows;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

// ── THE QUEST BOARD: ITS ROWS IN THE TRANSACTION, THE BOARD AFTER IT (POS-370) ──
//
// The board is more than its index rows. Between reading the resident's
// progress and their standing, questBoardWith loads the town's quest tools from
// the clone and asks the WORLD whether their home stands (worldSitedFor), and
// with the kept positions on that world read rebuilds the positions projection
// through the pen. Composed inside the transaction, the board held one pen
// connection while that rebuild waited for another from the same pool of three:
// on 2026-10-04 three boards per worker held all three, the rebuild waited for a
// fourth forever, and the office stalled for an hour (nine sessions idle in
// transaction, every one last running the progress read below).
//
// So the store half is ONLY reads: every row the board can ask for, read in the
// caller's transaction (questIndexRows), and the board is composed from those
// rows once the connection is back (questBoardOfRows). A door runs the two
// together itself (server.mjs /quests/:handle, mcp.mjs read_quests).

const PROGRESS_SQL = "SELECT handle, send, receive, house_size, house_send, house_receive, sent_to, heard_from FROM town_quest_progress WHERE handle = $1";

/**
 * Every index row a quest board can read, from one client, and nothing else.
 *
 * Each read's failure is KEPT and handed back where the board asks for that row,
 * so the board fails exactly where it failed when it read the store itself (a
 * pot table it cannot read is the pots section's own degrade, not the whole
 * board's). The progress row is read whatever its day: the board decides
 * freshness from the town's own clock, and one row it does not use costs nothing.
 */
export async function questIndexRows(q, handle) {
  const named = !(handle == null || String(handle).trim() === "");
  const kept = async (fn) => { try { return { v: await fn() }; } catch (e) { return { e }; } };
  const rows = { handle, meta: await questMeta(q) };
  if (named) {
    rows.progress = await kept(async () => (await q.query(PROGRESS_SQL, [handle])).rows[0]);
    rows.standing = await kept(() => standingJsonFor(q, handle));   // the text; parsed after the connection is back (§ heldQuestSource, POS-1129)
  }
  rows.potIds = await kept(async () => (await q.query("SELECT id FROM town_pots")).rows.map((r) => r.id));
  rows.potRows = await kept(() => potBoardRows(q));
  return rows;
}

/** questBoardWith's reads, answered from rows already read. A handle the rows were not read for is a programming error, named. */
function heldQuestSource(rows, clone) {
  const take = (r) => { if (r.e) throw r.e; return r.v; };
  const ours = (h, what) => {
    if (h !== rows.handle) throw new Error(`the quest board's ${what} was read for ${JSON.stringify(rows.handle)}, not ${JSON.stringify(h)}`);
  };
  return {
    progressRow: async (h) => { ours(h, "progress"); return take(rows.progress); },
    standing: async (h) => { ours(h, "standing"); return standingOfJson(take(rows.standing)); },
    pots: async (extraInvalid) => potBoardOf(take(rows.potRows), extraInvalid, boardFacts(clone)),
    potIds: async () => take(rows.potIds),
  };
}

/**
 * The quest board (queries.mjs § questBoardWith) composed from rows the store
 * answered. Its meta (the registry and the day the progress was folded on) is
 * the store's own, never a caller's: the progress rows and the day they are
 * good for come from one index. Holds no connection: call it after the
 * transaction has ended.
 */
export async function questBoardOfRows(rows, clone, opts = {}) {
  return questBoardWith(heldQuestSource(rows, clone), rows.meta, rows.handle, clone, opts);
}

/**
 * The reads household-stamps makes, over one client (the door's one READ ONLY
 * transaction): stampsDetail, potStakes, lastActiveFor, questBoard and potBoard.
 */
export const storeIndex = (q, clone) => ({
  stampsDetail: (handle) => stampsDetail(q, handle),
  potStakes: (handles) => potStakes(q, handles),
  potLots: (handles) => potLots(q, handles),
  lastActiveFor: (handles) => lastActiveFor(q, handles),
  // rows first, then the board: a caller holding `q` inside a pen transaction
  // would still be holding it while the board asks the world (see above), and
  // the pen refuses that by name (store-pool.mjs § NestedStoreError)
  questBoard: async (handle, opts) => questBoardOfRows(await questIndexRows(q, handle), clone, opts),
  // the index's board only: the gifts' households (POS-550) are a second read,
  // and a caller holding `q` must not ask the pool for one. The door's
  // storeIndexPooled adds them once its connection is back.
  potBoard: (extraInvalid) => potBoard(q, extraInvalid, boardFacts(clone)),
});

/** Thrown by a pooled index method when the store cannot be reached; a door turns it into its 503. */
export class TownIndexUnreachable extends Error {
  constructor(refused = UNREACHABLE) { super(refused.defect); this.name = "TownIndexUnreachable"; this.refused = refused; }
}

/**
 * The same methods as storeIndex, each in its OWN short READ ONLY transaction.
 *
 * THIS IS THE ONE A DOOR USES. A composed read (the estate, a doorstep) does
 * more than read the index between its reads: the world's siting, the quest
 * tools, a household's store writes. Holding one pooled connection across all
 * of that while other work asks the same small pool (the pen's max, 6 since POS-1095) for another is how
 * three concurrent readers each hold one connection and wait forever for a
 * second. So each method takes a connection, reads, and gives it back. A store
 * that cannot be reached throws TownIndexUnreachable, never an empty answer.
 */
export function storeIndexPooled(clone, { env = process.env } = {}) {
  // `then` is the half of a read that is not the index: it runs after the
  // connection is back (storeAnswer § then), with the same arguments.
  const via = (fn, then = null) => async (...args) => {
    const r = await storeAnswer((c) => fn(c, ...args), { env, then: then && ((out) => then(out, ...args)) });
    if (r.refused) throw new TownIndexUnreachable(r.refused);
    return r.out;
  };
  return {
    // one box, newest first, paged: the public outbox the full house read carries for each declared member (house-companions.mjs, POS-1070)
    mailList: via((c, handle, box, opts) => mailList(c, handle, box, opts)),
    stampsDetail: via((c, handle) => stampsDetail(c, handle)),
    // the estate's escrow split: each resident's open pot stakes (POS-718)
    potStakes: via((c, handles) => potStakes(c, handles)),
    // and each resident's open lots, the stake's own choice (POS-1305, 107)
    potLots: via((c, handles) => potLots(c, handles)),
    questBoard: via((c, handle) => questIndexRows(c, handle), (rows, _handle, opts) => questBoardOfRows(rows, clone, opts)),
    // the givers' households after the connection is back (queries.mjs § withGivers)
    potBoard: via((c, extraInvalid) => potBoard(c, extraInvalid, boardFacts(clone)), (board) => withGivers(board)),
    // the doorstep's and the house's reads (group 3)
    asOf: via((c) => townIndexAsOf(c)),
    copy: via((c) => indexCopy(c)),
    // the page's rows under the connection, its composition after it is back (POS-1064; storeAnswer § then)
    doorstep: via((c, handle, _asOf, opts) => doorstepRows(c, handle, opts), (rows, handle, _asOf, opts) => (rows ? doorstepFromRows(rows, handle, opts) : null)),
    // the doorstep's whole town-index half in that one lease: the core, plus fresh's standing, the copy and the next steps' quest reads (POS-1129)
    doorstepPage: (handle, _asOf, opts) => doorstepPagePooled(handle, opts, { clone, env }),
    // the house read's per-resident segments: their rows under the connection, their composition after it is back (POS-1081; storeAnswer § then)
    residentSegments: via((c, handle, _fresh, standing) => residentSegmentsRows(c, handle, standing), (rows, handle, fresh, standing) => residentSegmentsFromRows(rows, handle, fresh, standing)),
    hasResident: via((c, handle) => hasResident(c, handle)),
    // the house's last_active, every resident in one statement (POS-481)
    lastActiveFor: via((c, handles) => lastActiveFor(c, handles)),
    // the household read v2's deep reads (POS-633 part 2): the house's acts, its letters, its ledger lines
    houseActs: via((c, household, opts) => houseActs(c, household, opts)),
    lettersAround: via((c, handles, sinceDay, opts) => lettersAround(c, handles, sinceDay, opts)),
    // the Hearth's public reads (POS-1027): a pair's letters, bodies by id, the town's newest deliveries, a resident's day, an actor's acts, the roster
    letterBounceState: via((c, id) => letterBounceState(c, id)),
    lettersBetween: via((c, a, b) => lettersBetween(c, a, b)),
    letterBodies: via((c, ids) => letterBodies(c, ids)),
    lettersDeliveredFeed: via((c, opts) => lettersDeliveredFeed(c, opts)),
    lettersOfDay: via((c, handle, day) => lettersOfDay(c, handle, day)),
    actsOfActor: via((c, actor, opts) => actsOfActor(c, actor, opts)),
    roster: via((c) => roster(c)),
    stampLinesSince: via((c, sinceIso, opts) => stampLinesSince(c, sinceIso, opts)),
    // the household glance's mail window (POS-633): letters in, and the house's letters out
    mailWindow: via((c, handles, house, sinceDay) => mailWindow(c, handles, house, sinceDay)),
    mailAwaiting: via((c, handle, opts) => mailAwaiting(c, handle, opts)),
    standing: via((c, handle) => standingFor(c, handle)),
    // the town's quest registry (town_meta `quest_registry`), as the doorstep's next steps read it; null when the index has none
    questRegistry: via(async (c) => (await questMeta(c)).quest_registry ?? null),
    home: via((c, handle, fresh) => home(c, handle, fresh)),
    deliveredTo: via((c, handle) => deliveredTo(c, handle)),
    resident: via((c, handle, fresh) => resident(c, handle, fresh)),
    windowRead: via((c, handle, fresh) => windowRead(c, handle, fresh)),
  };
}

// ── letters and mail (group 2) ───────────────────────────────────────────────

// A letter row as the shapes read it: the table's columns, never `digest` (the ingest's change stamp; readers do not select it).
const LETTER_COLS = "id, from_h, to_h, date, thread, box, owner, path, json, delivered_at";
// Newest first, bytewise: real timestamps (delivered_at) win over a bare same-day date.
const NEWEST = `COALESCE(delivered_at, date) COLLATE "C" DESC, id COLLATE "C"`;
// (NEWEST above: delivered_at is UTC ISO, so bytewise string order IS time
// order, and a bare `date` sorts as that day's midnight, before any timestamped
// same-day letter. Ties break on id.)
const count = async (q, sql, params = []) => Number((await q.query(sql, params)).rows[0].n);

/** One letter whole, or null. */
export async function letter(q, id) {
  const row = (await q.query("SELECT json, box, delivered_at FROM town_letters WHERE id = $1", [id])).rows[0];
  if (!row) return null;
  const asOf = await townIndexAsOf(q);
  // POS-1231: the stored json carries the index's first-add stamp as `delivered_at`; say what it is (queries.mjs § WRITTEN IS NOT DELIVERED). The body is untouched.
  const said = deliveryOf(row, { asOf });
  return withWhole({ ...JSON.parse(row.json), ...(said ?? {}) }, { asOf }); // withWhole: queries.mjs § A COPY CARRIES PROOF IT'S WHOLE (POS-334)
}

/** The letter as the doors answer it: the letter whole with the reading-law line first (queries.mjs § LETTER_READING_LAW_LINE), or null. */
export async function letterAnswer(q, id) {
  const l = await letter(q, id);
  return l ? { reading_law: LETTER_READING_LAW_LINE, ...l } : null;
}

/** One box, newest first, paged (the list shape is queries.mjs § mailListOf). */
export async function mailList(q, handle, box = "inbox", opts = {}) {
  return mailListOf(handle, box, await mailPage(q, handle, box, opts), opts.with);
}

/**
 * What is wrong with a `with:` before a box is read by it, or null: only an empty name, since dropping it would hand back everybody's mail. A name nobody has is
 * not refused: the box answers empty and says so (POS-1860, unknown-resident-note.mjs), as the letter list does.
 */
export function withDefect(other) {
  if (other == null || String(other).trim()) return null;
  return { error: "bounce", code: 422, defect: "with whom?", hint: 'with: is one resident\'s handle: household { read: "mail", args: { view: "inbox", with: "<resident>" } }' };
}

/** One box's page: { total, limit, offset, letters }. */
export async function mailPage(q, handle, box, opts = {}) {
  return mailPageOf(await mailPageRows(q, handle, box, opts));
}

/** The SQL half of mailPage: the box's total and its page of rows, unexcerpted. */
//
// BOTH NAMES, ONE MAILBOX (POS-1908). A letter keeps the `from:` and `to:` it was sent under, for life, so after a rename the resident's
// old mail still names the old handle. The box is asked under EVERY NAME THIS RESIDENT HAS HELD, the rename relationship read from the
// same store (resident-rename.mjs § THE LENS): never the household's or the account's other residents, whose mail stays theirs. With no
// rename it is the one handle, as before.
async function mailPageRows(q, handle, box, { since, until, with: other, limit, offset } = {}) {
  const where = [`${box === "outbox" ? "from_h" : "to_h"} = ANY($1::text[])`];
  if (box !== "outbox") where.push("(box = 'inbox' OR box IS NULL)");
  const lens = await residentLensVia(q);
  const params = [lens.spellingsOf(handle)];
  // Ingest stores UTC ISO timestamps, with NULL for deliveries missing from history.
  const filterDay = box === "outbox" ? "date" : "COALESCE(left(delivered_at, 10), date)";
  if (since) { params.push(box === "outbox" ? since : utcDayBound(since)); where.push(`${filterDay} COLLATE "C" >= $${params.length}`); }
  if (until) { params.push(box === "outbox" ? until : utcDayBound(until)); where.push(`${filterDay} COLLATE "C" <= $${params.length}`); }
  // ONE CORRESPONDENT: who wrote it (inbox), or anyone it was written to (outbox), under every name THEY have held too, by the same lens.
  if (other != null) {
    params.push(lens.spellingsOf(String(other).trim()));
    const names = `$${params.length}::text[]`;
    if (box !== "outbox") where.push(`from_h = ANY(${names})`);
    else { params.push(TRIM_SET); where.push(writtenTo(names, `$${params.length}`)); }
  }
  const clause = `WHERE ${where.join(" AND ")}`;
  const n = Math.min(Math.max(wholeNumber(limit) || MAIL_PAGE, 1), 200);
  const start = Math.max(wholeNumber(offset) || 0, 0);
  const total = await count(q, `SELECT COUNT(*) AS n FROM town_letters ${clause}`, params);
  const rows = (await q.query(`SELECT ${LETTER_COLS} FROM town_letters ${clause} ORDER BY ${NEWEST} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, n, start])).rows;
  return { total, n, start, rows };
}
const mailPageOf = ({ total, n, start, rows }) => ({ total, limit: n, offset: start, letters: rows.map(excerpt) });

/** How many letters sit in a resident's outbox, under every name they have held. */
export async function outboxSettled(q, handle) {
  return count(q, "SELECT COUNT(*) AS n FROM town_letters WHERE from_h = ANY($1::text[]) AND box = 'outbox'", [(await residentLensVia(q)).spellingsOf(handle)]);
}

/** How many letters the ferry has brought a resident and how many it has carried for them, under every name they have held (POS-2240). */
async function deliveryCounts(q, handle) {
  const names = [(await residentLensVia(q)).spellingsOf(handle)];
  return {
    received: await count(q, "SELECT COUNT(*) AS n FROM town_ledger WHERE kind = 'delivery' AND to_h = ANY($1::text[])", names),
    sent: await count(q, "SELECT COUNT(*) AS n FROM town_ledger WHERE kind = 'delivery' AND from_h = ANY($1::text[])", names),
  };
}

/** Every name these residents have held: what a read by name asks the letters for. */
const everyNameOf = (lens, handles) => [...new Set([...handles].flatMap((h) => lens.spellingsOf(h)))];

/**
 * Letter rows with every name on them read as the resident it names NOW (POS-2240; resident-rename.mjs § THE LENS), for a reader that counts or
 * groups them by person: a friend who wrote under two names is one friend. Copies, where a name was renamed away; the letters keep their own.
 * `multi` is the letter's json, whose toList holds the recipients, and is opened only when it holds an old name.
 */
function underNamesNow(rows, lens) {
  if (!lens.size) return rows;
  const quoted = lens.olds().map((h) => JSON.stringify(h));
  return actorsThrough(actorsThrough(rows, lens, "from_h"), lens, "to_h").map((r) => {
    if (!r.multi || !quoted.some((h) => r.multi.includes(h))) return r;
    try { const l = JSON.parse(r.multi); return { ...r, multi: JSON.stringify({ ...l, toList: participantsThrough(l.toList, lens) }) }; } catch { return r; }
  });
}

/** A region's roll, by slug or display name. */
export async function regionResidents(q, slugOrName) {
  const row = (await q.query(`SELECT json FROM town_regions WHERE id = $1 OR name = $1 ORDER BY (id = $1) DESC, id COLLATE "C" LIMIT 1`, [slugOrName])).rows[0];
  return row ? (JSON.parse(row.json).residents ?? []) : [];
}

/** Every resident whose card says office (the roster's flag). */
export async function officeHandles(q) {
  return (await roster(q)).filter((e) => e.is_office).map((e) => e.handle);
}

// ── THE ROSTER, READ ONCE PER INGEST (group 3) ──────────────────────────────
//
// Every resident's card is ~125 KB (it carries their boxes), 26 MB in all, and
// half the office wants only the roll's line from each: the roll memo behind
// the position doors, the roster, the town card's offices, the doorstep's
// arrivals. So the lines are kept, keyed on the store's own head (town_meta
// as_of, one row): a new ingest moves the head and the next read re-reads the
// cards once. (The office.db roll memo this replaced keyed on that file's change
// stamp for the same reason; this one keys on the store's clock.)
// Entries hold rollEntry's line for EVERY row (the admission grammar is applied
// by the readers that want it, residentList for one), never a card.
let _roster = { asOf: undefined, entries: null };
export async function roster(q) {
  return rosterEntries(q);
}

/** The SQL half of roster: the kept entries when the store's head has not moved, else the cards' rows (POS-1064: parsed after the connection is back). */
async function rosterRows(q, known) {   // `known`: the head the caller has already read (a doorstep on kept rows, which checks that it still stands); omitted, it is read here
  const asOf = known !== undefined ? known : await townIndexAsOf(q);
  if (_roster.entries && _roster.asOf === asOf) return { asOf, entries: _roster.entries };
  return { asOf, rows: (await q.query(`SELECT handle, json FROM town_residents ORDER BY handle COLLATE "C"`)).rows };
}
function rosterOf({ asOf, entries, rows }) {
  if (entries) return entries;
  const built = rows.map((r) => rollEntry(r.handle, JSON.parse(r.json)));
  _roster = { asOf, entries: built };
  return built;
}

/**
 * ONE COLD LOAD PER HEAD, SHARED (POS-1098). When the head moves, the first read of the roster reads every card (26-48 MB) and parses them (about
 * 0.23 s of main-thread CPU, measured on a 389-card store); until it finishes the memo is cold, so every read that arrived meanwhile read and
 * parsed them again. A caller that holds its connection for the whole roster (`roster`, hence residentList and the bare list; the doorstep's
 * split read, which parses after its connection is back, keeps its own `rosterRows`) now waits for a load already running for the SAME head
 * and takes its entries; if that load fails it does its own, so a failure is never shared. (The waiter holds its connection for at most that
 * one load: the alternative was its own read and parse.) `knownAsOf` is the head the caller has already read.
 */
let _rosterLoad = null;                                     // { asOf, promise → entries }
const _resident = { page_hits: 0, page_misses: 0, roster_loads: 0, roster_shared: 0 };
/** The counters behind the bare list's reuse (POS-1098): page hits and misses, cold roster loads, and loads a concurrent read shared. For measurement and the tests. */
export const residentCacheStats = () => ({ ..._resident });
async function rosterEntries(q, knownAsOf = null) {
  const asOf = knownAsOf ?? await townIndexAsOf(q);
  if (_roster.entries && _roster.asOf === asOf) return _roster.entries;
  if (_rosterLoad && _rosterLoad.asOf === asOf) {
    const shared = await _rosterLoad.promise.catch(() => null);
    if (shared) { _resident.roster_shared += 1; return shared; }
  }
  const load = { asOf, promise: null };
  load.promise = (async () => {
    const rows = (await q.query(`SELECT handle, json FROM town_residents ORDER BY handle COLLATE "C"`)).rows;
    _resident.roster_loads += 1;
    return rosterOf({ asOf, rows });
  })();
  _rosterLoad = load;
  const done = () => { if (_rosterLoad === load) _rosterLoad = null; };
  load.promise.then(done, done);
  return load.promise;
}
// THE ROLL'S HANDLES, HELD FOR THE SYNC READERS. The position doors
// (server.mjs § townRoll) and the MCP roll (mcp.mjs § rollOf) ask for the roll
// synchronously, on every call. They read this (every door reads the store; no
// TOWN_INDEX_READS switch is left): the store's
// roll as the office last loaded it, refreshed by the office's own reload poll
// (refreshStoreRoll) and at boot. Null until the first load, and null is what
// those readers already disclose as "the roll could not be read", never an
// empty town.
let _rollHandles = null;
export const storeRollHandles = () => _rollHandles;
export async function refreshStoreRoll({ env = process.env, statementTimeoutMs = null } = {}) {
  const r = await storeAnswer((c) => residentList(c), { env, statementTimeoutMs }).catch(() => ({ refused: UNREACHABLE }));
  if (!r.refused) _rollHandles = r.out.map((e) => e.handle);
  return _rollHandles;
}

// THE WRITE PATH'S PROBE (group 4; index-probe.mjs says what it answers). The
// resident handles (every row, as office.db's `SELECT 1 FROM residents` saw
// every row), the letter ids, and each resident's GitHub line in the order
// office.db's rowid kept, which is the vendored readTown's sorted listing:
// bytewise. The GitHub line is picked in JS from the two jsonb values, with
// `??` as office.db's reader did, so a JSON null and a missing key read alike.
//
// THE TWO JSONB VALUES come from two stored columns when the table has them
// (world2/schema/100_town_residents_github.sql: `github_top` and `github_address`,
// the same two expressions, generated at write time), and from the two casts of
// every resident's whole JSON when it doesn't (POS-1095 b: this code ships with
// the train, the columns arrive at the restart after it). The table is asked each
// read, so a store that gets the columns mid-run is read through them at its next
// reload; the question is one catalog lookup.
export const RESIDENT_GITHUB_SQL = Object.freeze({
  stored: `SELECT handle, github_top AS g1, github_address AS g2 FROM town_residents ORDER BY handle COLLATE "C"`,
  cast: `SELECT handle, json::jsonb -> 'github' AS g1, json::jsonb -> 'address' -> 'data' -> 'github' AS g2 FROM town_residents ORDER BY handle COLLATE "C"`,
});
async function residentGithubStored(q) {
  const { rows } = await q.query(
    `SELECT count(*)::int AS n FROM pg_attribute
      WHERE attrelid = to_regclass('town_residents') AND attname IN ('github_top', 'github_address') AND NOT attisdropped`);
  return rows[0]?.n === 2;
}
export async function probeRows(q, { letters = true, logins = true } = {}) {
  const rows = (await q.query(logins
    ? ((await residentGithubStored(q)) ? RESIDENT_GITHUB_SQL.stored : RESIDENT_GITHUB_SQL.cast)
    : `SELECT handle FROM town_residents`)).rows;
  return {
    asOf: await townIndexAsOf(q),
    handles: new Set(rows.map((r) => r.handle)),
    letters: letters ? new Set((await q.query("SELECT id FROM town_letters")).rows.map((r) => r.id)) : null,
    logins: logins ? rows.map((r) => ({ handle: r.handle, github: r.g1 ?? r.g2 ?? "" })) : null,
  };
}

// A question the snapshot was not loaded to answer is a programming error, named.
const notLoaded = (what) => { throw new Error(`the store's probe was loaded without ${what}`); };

/** The probe over a snapshot. `mail` holds the mail_state rows a caller read for this call (handle -> json|null);
 *  `standing` the sender's own standing letters with their roots (handle -> [{ letter_id, thread, root }]). */
export function probeOver(rows, { mail = null, standing = null } = {}) {
  return Object.freeze({
    hasResident: (h) => rows.handles.has(h),
    hasLetter: (id) => (rows.letters ?? notLoaded("letter ids")).has(id),
    loginStamp: () => `store:${rows.asOf}`,
    loginRows: () => rows.logins ?? notLoaded("GitHub lines"),
    mailStateJson: (h) => (mail?.has(h) ? mail.get(h) : notLoaded(`${h}'s mail_state`)),
    mailStanding: (h) => standing?.get(h) ?? [],
  });
}

// THE OFFICE'S HELD SNAPSHOT: loaded at boot and on the reload poll beside the
// roll, and re-read only when the store's head moved. A refresh that cannot
// reach the store keeps the last snapshot (as a failed office.db reload once kept
// the file it had); a process that never loaded one refuses every check (503).
let _probeRows = null;
export async function refreshStoreProbe({ env = process.env, letters = true, logins = true, statementTimeoutMs = null } = {}) {
  const r = await storeAnswer(async (c) => {
    if (_probeRows && _probeRows.asOf === await townIndexAsOf(c)) return _probeRows;
    return probeRows(c, { letters, logins });
  }, { env, statementTimeoutMs }).catch(() => ({ refused: UNREACHABLE }));
  if (!r.refused) { _probeRows = r.out; holdStoreProbe(probeOver(_probeRows)); }
  return !r.refused;
}

/** The store's as-of (town_meta `as_of`) the held probe was read at, or null before the first load. */
export const storeProbeAsOf = () => _probeRows?.asOf ?? null;

/**
 * The held probe with one resident's mail_state row read now, for the reply
 * hint a send draws. Throws when the store cannot answer; the send has already
 * gone by then, so its caller says nothing rather than refuse a sent letter.
 * `standing` is the sender's own standing letters (a key that holds the
 * sender only), rooted here so the hint reads them as replies (POS-375).
 */
export async function probeWithMailState(handle, { env = process.env, standing = null } = {}) {
  if (!_probeRows) throw new TownIndexUnreachable();
  const r = await storeAnswer(async (c) => ({
    json: (await c.query("SELECT json FROM town_mail_state WHERE handle = $1", [handle])).rows[0]?.json ?? null,
    standing: await standingRoots(c, standing),
  }), { env });
  if (r.refused) throw new TownIndexUnreachable();
  return probeOver(_probeRows, { mail: new Map([[handle, r.out.json]]), standing: new Map([[handle, r.out.standing]]) });
}

/** Test seam: forget the roster memo (a suite that rewrites rows under one head). */
export function __resetRosterForTest() {
  _roster = { asOf: undefined, entries: null }; _rosterLoad = null; _pages = { asOf: undefined, byOpts: new Map() };
  for (const k of Object.keys(_resident)) _resident[k] = 0;
}
/** Test seam: forget the held probe (a suite whose stores share one head, the fixture's). */
export function __resetProbeForTest() { _probeRows = null; holdStoreProbe(null); }

/** The roll, admission grammar applied, each caller its own copies. */
export async function residentList(q) {
  return (await roster(q)).filter((e) => isResidentHandle(e.handle)).map((e) => ({ ...e }));
}

// THE BARE LIST, COMPOSED ONCE PER HEAD (POS-1098). A page is the roll with the admission grammar applied, copied, filtered and cut: pure of
// the roster's entries and the ask. Both are fixed while the store's head (town_meta as_of, the roster memo's own key) is, so the composed page is
// kept under (head, ask) and each read gets its OWN COPY: a hit never re-filters the roll, and what a caller does to its copy (the last_active
// stamp the door writes onto every row, from the acts it reads per request) never reaches the kept one. The head's identity alone therefore
// freezes nothing that moves faster than it: last_active is read again for every answer. No expiry and no age is invented: a new head is a new
// key and the old pages go with it; at most PAGE_KEEP different asks are kept (the ask is the caller's, so the count must not be).
const PAGE_KEEP = 16;
let _pages = { asOf: undefined, byOpts: new Map() };
const pageAsk = (o = {}) => JSON.stringify([o.limit ?? null, o.offset ?? null, o.since ?? null, o.office ?? null]);

/**
 * THE PUBLIC ROLL (POS-1240): residentList without the Pen. `residentList` stays the OPERATIONAL roll (the position doors' handles, refreshStoreRoll, the Pen's own paths); this is
 * what a reader is shown as the town's residents. Each caller its own copies; the roster's kept entries are never mutated.
 */
export async function publicResidentList(q) {
  return (await roster(q)).filter((e) => isPublicResident(e.handle)).map((e) => ({ ...e }));
}

/** The roster page over the PUBLIC roll (the page shape is queries.mjs § residentPageOf): the Pen is left out BEFORE the filters, the paging and the counts. */
export async function residentPage(q, opts = {}) {
  const asOf = await townIndexAsOf(q);
  const ask = pageAsk(opts);
  if (_pages.asOf === asOf && _pages.byOpts.has(ask)) { _resident.page_hits += 1; return structuredClone(_pages.byOpts.get(ask)); }
  _resident.page_misses += 1;
  const entries = await rosterEntries(q, asOf);
  const page = residentPageOf(entries.filter((e) => isPublicResident(e.handle)).map((e) => ({ ...e })), opts);
  if (_pages.asOf !== asOf) _pages = { asOf, byOpts: new Map() };
  if (!_pages.byOpts.has(ask) && _pages.byOpts.size >= PAGE_KEEP) _pages.byOpts.delete(_pages.byOpts.keys().next().value);
  _pages.byOpts.set(ask, structuredClone(page));
  return page;
}

/** The index meta the town card reads, from the store's own town_meta. */
async function storeMeta(q) {
  return Object.fromEntries((await q.query("SELECT key, value FROM town_meta")).rows.map((r) => [r.key, r.value]));
}

/** The town card (queries.mjs § townSummaryOf): the store's own meta, never a caller's. */
export async function townSummary(q) {
  // the town card's population is the PUBLIC one (POS-1240): its resident count and its offices both leave the Pen out
  const all = (await roster(q)).filter((e) => e.is_office && isPublicResident(e.handle)).map((e) => e.handle).sort();
  return townSummaryOf(await storeMeta(q), all, (await publicResidentList(q)).length);
}

/** A resident's stored card, parsed, or null. */
async function card(q, handle) {
  const row = await cardRow(q, handle);
  return row ? JSON.parse(row.json) : null;
}
async function cardRow(q, handle) {
  return (await q.query("SELECT json FROM town_residents WHERE handle = $1", [handle])).rows[0];
}

/** Whether the town index holds the same resident row the card reads. */
export async function residentExists(q, handle) {
  return Boolean(await cardRow(q, handle));
}

/** The freshness context for a row the STORE answered: dated by the store's head (home's rule). */
async function storeFresh(q, handle, fresh) {
  return freshnessFor(handle, { ...fresh, asOf: await townIndexAsOf(q) });
}

/** The composed address card (queries.mjs § residentOf), or null. */
export async function resident(q, handle, fresh = null) {
  const d = await card(q, handle);
  if (!d) return null;
  const ctx = await storeFresh(q, handle, fresh);
  const pages = {};
  for (const box of ["inbox", "outbox"]) pages[box] = await mailPage(q, handle, box, { limit: CARD_MAIL });
  return residentOf(d, pages, handle, ctx);
}

/** A resident's window read (queries.mjs § windowReadOf), or null. */
export async function windowRead(q, handle, fresh = null) {
  return windowOfRow(await cardRow(q, handle), handle, fresh, await townIndexAsOf(q));
}
/** The window from the resident's stored card row (the card is parsed here, after the SQL: POS-1064). The freshness is dated by the store's head `asOf`, as storeFresh dates it. */
function windowOfRow(row, handle, fresh, asOf) {
  const d = row ? JSON.parse(row.json) : null;
  if (!d) return null;
  return windowReadOf(d.window_state ?? null, handle, freshnessFor(handle, { ...fresh, asOf }));
}

/** The public-service-announcements fold over the PSA posting (queries.mjs § psaFoldOf). */
export async function psaFold(q, opts = {}) {
  return psaFoldOf(await psaRow(q), opts);
}
async function psaRow(q) {
  return (await q.query("SELECT json FROM town_bulletin WHERE slug = $1", [PSA_SLUG])).rows[0]?.json ?? null;
}

// ── the household read v2's deep reads (POS-633 part 2) ──────────────────────

/** How many rows a deep read takes from the store at most, whatever the window. */
export const DEEP_ROWS = 500;
/** How far back read: "closer" scans for letters to several (no index reaches a letter's toList), whatever `days` asks. */
export const MULTI_DAYS = 14;

/**
 * The house's own acts, newest first: every act the record files under the
 * house's key (`hh:<slug>`, acts_household_idx). After `afterId` (the
 * cursor's high-water mark) when one is given, else since `sinceIso`. Also
 * answers the store's act high-water mark, for the next cursor.
 */
export async function houseActs(q, household, { afterId = null, sinceIso = null, beforeId = null, limit = DEEP_ROWS, actors = null, verbs = null } = {}) {
  const n = Math.min(Math.max(Number(limit) || DEEP_ROWS, 1), DEEP_ROWS);
  const hw = (await q.query("SELECT max(id)::text AS hw FROM acts")).rows[0]?.hw ?? null;
  const id = (v) => (v != null && /^\d+$/.test(String(v)) ? String(v) : null);
  // A TIME WINDOW BECOMES AN ID WINDOW FIRST (review of #678, item 1): acts are indexed (household, id) and not by
  // `at`, so `at >= since` alone walked the house's whole history. The window's first id is found by point lookups
  // on the primary key (actsIdSince), and the read is an index range from there; `at >= since` still filters it.
  const after = id(afterId);
  const from = after ? null : sinceIso ? await actsIdSince(q, sinceIso) : null;
  const before = id(beforeId);
  // `actors`: the residents the key holds and the house's own human hand (review of #679, item 7)
  const who = Array.isArray(actors) ? actors.map(String) : null;
  const params = [household];
  const where = ["household = $1"];
  const add = (sql, v) => { params.push(v); where.push(sql.replace("$?", `$${params.length}`)); };
  if (after) add("id > $?::bigint", after);
  if (from) add("id >= $?::bigint", from);
  if (sinceIso && !after) add("at >= $?::timestamptz", sinceIso);
  if (before) add("id < $?::bigint", before);
  if (who) add("actor = ANY($?::text[])", who);
  // POS-1027: a PUBLIC read names the verbs that are public record (hearth-public.mjs § PUBLIC_HOUSE_VERBS); an owner's read names none and sees every act of the house
  if (Array.isArray(verbs)) { add("action = ANY($?::text[])", verbs.map(String)); where.push(publicActSql()); }   // and a verb is not proof: a draft's withdrawal, a draft's leave/amend (hearth-public.mjs)
  // 079's columns, when the store has them (POS-633 part 3): the recorded hand, for and route
  const { actsHaveProvenance } = await import("./act-provenance.mjs");
  const recorded = (await actsHaveProvenance(q)) ? ", hand, for_handle, route" : "";
  const facts = Array.isArray(verbs) ? ", class, payload->>'was_published' AS was_published, payload->>'put_forward' AS put_forward" : "";   // kept for the public projection's second filter; happenedRow never shows them
  // POS-1035: a say's one stored parent reference (its act number), and only that scalar — never the words (SAY_REPLY_SQL)
  const rows = (await q.query(`SELECT id::text AS id, at, actor, action, object, at_anchor, payload->>'as_human' AS as_human, ${SAY_REPLY_SQL}${recorded}${facts}
      FROM acts WHERE ${where.join(" AND ")} ORDER BY acts.id DESC LIMIT ${n + 1}`, params)).rows;
  const kept = rows.slice(0, n);
  // past the cut, the read goes on below the last id it kept (review of #678, item 4)
  return { hw, rows: kept, cut: rows.length > n, ...(rows.length > n ? { next_before: kept.at(-1)?.id ?? null } : {}) };
}

/**
 * The first act id at or after `sinceIso`, by a binary search of point lookups on the primary key (about 15 for
 * 21,000 acts), the way stampLinesSince finds its first seq. Acts are appended in time, so their `at` rises with
 * their id; the few that arrive late (a pen that files a crossing's act after the fact) can sit a little out of
 * order, and the caller filters `at >= since` again over the range, so the bound only narrows the read. Null when
 * the record holds no act.
 */
export async function actsIdSince(q, sinceIso) {
  const since = Date.parse(sinceIso);
  if (!Number.isFinite(since)) return null;
  const ends = (await q.query("SELECT min(id)::text AS lo, max(id)::text AS hi FROM acts")).rows[0];
  if (!ends?.lo) return null;
  let lo = BigInt(ends.lo), hi = BigInt(ends.hi) + 1n;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    const r = (await q.query("SELECT id::text AS id, at FROM acts WHERE id >= $1::bigint ORDER BY acts.id LIMIT 1", [String(mid)])).rows[0];
    if (!r || new Date(r.at).getTime() >= since) hi = mid;
    else lo = BigInt(r.id) + 1n;
  }
  return String(lo);
}

/**
 * A DELIVERED LETTER, as these reads count one (POS-1880). An outbox row's `delivered_at` is its writer's publication, not a ferry's delivery (queries.mjs §
 * WRITTEN IS NOT DELIVERED), so a letter still in its writer's outbox has not sailed and is no letter that crossed. An inbox row and an older row with no box
 * count by their stamp, as they always have. Said in the SQL, so a row that has not sailed is never selected, counted or opened.
 */
const SAILED = "delivered_at IS NOT NULL AND box IS DISTINCT FROM 'outbox'";

/**
 * The letters between `handles` and anyone, DELIVERED (a letter that never
 * arrived is no correspondence), written since `sinceDay`. The indexes
 * (to_h, date) and (from_h, date) serve it: one range per side.
 *
 * `multi: true` adds the letters where one of `handles` was among several
 * recipients but not the first. No index reaches into a letter's toList, so
 * that query scans the table, filtering by `date` before it opens any letter's
 * json; an index on `date` would be a migration, named here and not added.
 * read: "closer" asks for it; the glance does not.
 */
export async function lettersAround(q, handles, sinceDay, { multi = false, multiSinceDay = sinceDay } = {}) {
  const cols = `id, from_h, to_h, date, delivered_at, CASE WHEN strpos(json, '"toList"') > 0 THEN json ELSE NULL END AS multi`;
  const lens = await residentLensVia(q);
  const list = everyNameOf(lens, handles);
  const byIndex = (await q.query(`SELECT ${cols} FROM town_letters WHERE from_h = ANY($1::text[]) AND date >= $2 AND ${SAILED}
    UNION SELECT ${cols} FROM town_letters WHERE to_h = ANY($1::text[]) AND date >= $2 AND ${SAILED}`, [list, sinceDay])).rows;
  if (!multi) return underNamesNow(byIndex, lens);
  const seen = new Set(byIndex.map((r) => r.id));
  // the scan's window is its own (review of #678, item 3): read: "closer" caps it at MULTI_DAYS whatever `days` asks
  const many = (await q.query(`SELECT ${cols} FROM town_letters
     WHERE date >= $1 AND ${SAILED} AND strpos(json, '"toList"') > 0`, [multiSinceDay > sinceDay ? multiSinceDay : sinceDay])).rows;
  return underNamesNow([...byIndex, ...many.filter((r) => !seen.has(r.id))], lens);
}

// ── the Hearth's public reads (POS-1027) ─────────────────────────────────────

/** A letter's recipients from a row: the toList when its json holds one, else the column's own recipient (a "x, y" column is split). */
export function recipientsOf(row) {
  if (row.multi) { try { const l = JSON.parse(row.multi); if (Array.isArray(l?.toList) && l.toList.length) return l.toList.map(String).filter(Boolean); } catch { /* the column's own recipient */ } }
  return String(row.to_h ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/**
 * A letter's json, for a cast to jsonb. Two escapes stand in a json that JSON.parse reads and Postgres refuses to cast: a NUL (\u0000) and half of a surrogate
 * pair (an emoji cut in two). One such letter would take the whole read with it, so those are read as a question mark (ASCII, so any database encoding takes it). An escaped backslash is spelled \u005c first, so
 * a body that only QUOTES an escape (backslash, backslash, u0000) is left as it is, and the letter keeps every recipient. The replacing is done only where such an escape could stand.
 */
const castable = `CASE WHEN json ~ '\\\\u(0000|[dD][89a-fA-F])' THEN
    regexp_replace(replace(json, '\\\\', '\\u005c'), '\\\\u(0000|[dD][89a-fA-F][0-9a-fA-F]{2})', '?', 'g') ELSE json END::jsonb`;

/**
 * recipientsOf, asked of the database: a letter's recipients as a text[], so no letter's words cross to the office to learn whom it was for (every letter's json
 * carries a toList, so choosing by the json's presence sent them all). The precedence and the trim are recipientsOf's own; `trim` is the placeholder TRIM_SET is
 * bound to.
 */
const recipientsSql = (trim) => {
  const column = `ARRAY(SELECT btrim(t, ${trim}) FROM unnest(string_to_array(COALESCE(to_h, ''), ',')) AS t)`;
  return `(SELECT CASE WHEN jsonb_typeof(l.list) IS DISTINCT FROM 'array' THEN ${column}
      WHEN jsonb_array_length(l.list) = 0 THEN ${column}
      ELSE ARRAY(SELECT jsonb_array_elements_text(l.list)) END
    FROM (SELECT CASE WHEN strpos(json, '"toList"') = 0 THEN NULL ELSE (${castable}) -> 'toList' END AS list) AS l)`;
};

/**
 * Was this letter written to any of `names` (a text[], every name one resident has held)? Only a letter that could name them has its json opened; the CASE keeps
 * that order, which a bare AND would not.
 */
export const writtenTo = (names, trim) =>
  `CASE WHEN NOT EXISTS (SELECT 1 FROM unnest(${names}) AS w WHERE strpos(COALESCE(to_h, ''), w) > 0 OR strpos(json, '"' || w || '"') > 0) THEN false
    ELSE ${names} && ${recipientsSql(trim)} END`;

/**
 * Every DELIVERED letter between two residents, either way, as the public letter index holds them (a letter that never arrived is no correspondence). A letter has
 * one sender, so `from_h` alone finds both directions (the (from_h, date) index); a letter to several is read from its toList, which no index reaches but this
 * read does not need one for. Rows carry no body: letterBodies reads the one or two a caller wants. Each is asked for by every name they have held, and the
 * rows name them as they are now (§ underNamesNow).
 */
export async function lettersBetween(q, a, b) {
  const lens = await residentLensVia(q);
  return underNamesNow((await q.query(`SELECT id, from_h, to_h, date, delivered_at, thread FROM town_letters
    WHERE ${SAILED} AND ((from_h = ANY($1::text[]) AND ${writtenTo("$2::text[]", "$3")}) OR (from_h = ANY($2::text[]) AND ${writtenTo("$1::text[]", "$3")}))`,
  [lens.spellingsOf(a), lens.spellingsOf(b), TRIM_SET])).rows, lens);
}

/** The whole parsed letters for some ids, as a Map id → { body, ... } (the json column; there is no body column and no file read). */
export async function letterBodies(q, ids) {
  const list = [...new Set((ids ?? []).map(String))];
  if (!list.length) return new Map();
  const rows = (await q.query("SELECT id, json FROM town_letters WHERE id = ANY($1::text[])", [list])).rows;
  const out = new Map();
  for (const r of rows) { try { out.set(r.id, JSON.parse(r.json)); } catch { /* an unreadable json has no body here */ } }
  return out;
}

/**
 * The newest delivered letters town-wide, newest first, for the feed: at most `limit` rows, and only those delivered at or after `sinceIso` when one is given.
 * The order is the public letter index's own (NEWEST: delivered_at as text, a bare date as that day's midnight, ties on id).
 */
export async function lettersDeliveredFeed(q, { sinceIso = null, beforeIso = null, resume = null, limit = 200 } = {}) {
  const n = Math.min(Math.max(Number(limit) || 200, 1), 1000);
  const params = [];
  let where = SAILED;
  if (sinceIso) { params.push(sinceIso); where += ` AND delivered_at COLLATE "C" >= $${params.length}`; }
  if (resume?.at) {
    // the feed's cursor, as a POSITION in its order (time newest first, then id ascending): older letters, and at that very instant only those after the cursor's id
    // (none when the instant is wholly served), so a run of equal times longer than the page is read on from the exact letter, never from the instant
    params.push(resume.at);
    const t = `$${params.length}`;
    if (resume.exclusive) where += ` AND delivered_at COLLATE "C" < ${t}`;
    else if (resume.afterId != null) { params.push(resume.afterId); where += ` AND (delivered_at COLLATE "C" < ${t} OR (delivered_at COLLATE "C" = ${t} AND id COLLATE "C" > $${params.length}))`; }
    else where += ` AND delivered_at COLLATE "C" <= ${t}`;
  } else if (beforeIso) { params.push(beforeIso); where += ` AND delivered_at COLLATE "C" <= $${params.length}`; }   // inclusive: a page boundary never skips a letter delivered at the very instant
  const rows = (await q.query(`SELECT id, from_h, to_h, date, delivered_at, thread FROM town_letters WHERE ${where} ORDER BY ${NEWEST} LIMIT ${n + 1}`, params)).rows;
  return { rows: rows.slice(0, n), cut: rows.length > n };
}

/**
 * One resident's letters written on `day` (the letter's own date), delivered or not, and the delivered ones that arrived in the 14 days before and were delivered on it.
 * Both ride the (from_h, date) and (to_h, date) indexes.
 */
export async function lettersOfDay(q, handle, day) {
  const cols = "id, from_h, to_h, date, delivered_at, CASE WHEN strpos(json, '\"toList\"') > 0 THEN json ELSE NULL END AS multi";
  const lens = await residentLensVia(q), names = lens.spellingsOf(handle);
  const sent = (await q.query(`SELECT ${cols} FROM town_letters WHERE from_h = ANY($1::text[]) AND date = $2`, [names, day])).rows;
  const before = new Date(Date.parse(`${day}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
  // the column holds the letter's FIRST recipient (town-index.mjs § letterRows: `l.to`); the rest of a letter to several ride only in its json toList, which no index
  // reaches, so that half is a scan of the same 15-day window (as lettersAround's multi scan), kept to the letters that really name this resident
  const first = (await q.query(`SELECT ${cols} FROM town_letters WHERE to_h = ANY($1::text[]) AND date >= $2 AND date <= $3 AND ${SAILED}`, [names, before, day])).rows;
  const several = (await q.query(`SELECT ${cols} FROM town_letters WHERE date >= $1 AND date <= $2 AND ${SAILED} AND strpos(json, '"toList"') > 0`, [before, day])).rows
    .filter((r) => recipientsOf(r).some((h) => names.includes(h)));
  const seen = new Set(first.map((r) => r.id));
  const got = [...first, ...several.filter((r) => !seen.has(r.id))].filter((r) => String(r.delivered_at).startsWith(day));
  return { sent: underNamesNow(sent, lens), received: underNamesNow(got, lens) };
}

/**
 * One actor's acts inside [fromIso, toIso), the public verbs only (`verbs`), oldest first. The window becomes an id window first (actsIdSince, point lookups on the
 * primary key), then an index range on (actor, id); `at` filters the few that were filed a little out of order. `cut` says more than `limit` rows stand.
 */
export async function actsOfActor(q, actor, { fromIso, toIso, verbs, limit = 500 } = {}) {
  const n = Math.min(Math.max(Number(limit) || 500, 1), 2000);
  const lo = await actsIdSince(q, fromIso);
  if (lo == null) return { rows: [], cut: false };
  const hiRaw = await actsIdSince(q, toIso);
  const params = [actor, lo, fromIso, toIso, verbs.map(String)];
  let hiSql = "";
  if (hiRaw != null) { params.push(String(BigInt(hiRaw) + 50n)); hiSql = " AND id < $6::bigint"; }   // the few acts filed late sit a little past the bound; `at` decides
  const rows = (await q.query(`SELECT id::text AS id, at, action, object, class, at_anchor, payload->>'was_published' AS was_published, payload->>'put_forward' AS put_forward, ${SAY_REPLY_SQL} FROM acts
      WHERE actor = $1 AND id >= $2::bigint${hiSql} AND at >= $3::timestamptz AND at < $4::timestamptz AND action = ANY($5::text[]) AND ${publicActSql()} ORDER BY acts.id LIMIT ${n + 1}`, params)).rows;
  return { rows: rows.slice(0, n), cut: rows.length > n };
}

/**
 * The stamp ledger's lines written since `sinceIso`, newest first (stamp_lines,
 * 066). stamp_lines has no index on written_at, and its seq is the ledger's
 * append order, so the window's first seq is found by a binary search of point
 * lookups on the primary key (about 15 for 23,000 lines), and the read is the
 * seq range from there. Never a walk of the whole ledger.
 */
export async function stampLinesSince(q, sinceIso, { limit = 5000, beforeSeq = null } = {}) {
  const cap = Math.max(1, Math.min(Number(limit) || 5000, 20000));
  const top = Number((await q.query("SELECT max(seq) AS s FROM stamp_lines")).rows[0]?.s ?? 0);
  if (!top) return { rows: [], cut: false };
  const since = Date.parse(sinceIso);
  const at = async (seq) => {
    const r = (await q.query("SELECT written_at FROM stamp_lines WHERE seq = $1", [seq])).rows[0];
    return r ? new Date(r.written_at).getTime() : null;
  };
  // the first seq written at or after `since`: [lo, hi], seq 1..top
  let lo = 1, hi = top + 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const t = await at(mid);
    if (t == null || t >= since) hi = mid; else lo = mid + 1;
  }
  // past the cut, the read goes on below the last seq it kept (review of #678, item 4)
  const below = beforeSeq != null && /^\d+$/.test(String(beforeSeq)) ? Number(beforeSeq) : null;
  const rows = (await q.query(`SELECT seq, canonical, written_at FROM stamp_lines WHERE seq >= $1${below ? " AND seq < $2" : ""} ORDER BY seq DESC LIMIT ${cap + 1}`, below ? [lo, below] : [lo])).rows
    .filter((r) => new Date(r.written_at).getTime() >= since);
  const kept = rows.slice(0, cap);
  return { rows: kept, cut: rows.length > cap, ...(rows.length > cap ? { next_before: String(kept.at(-1)?.seq ?? "") } : {}) };
}

/**
 * The household glance's mail window (POS-633; Darko 2026-10-20): letters
 * delivered to `handles` since `sinceDay`, and every letter the house wrote
 * since then (delivered or not: an answer counts the day it is written). Both
 * halves ride the (to_h, date) and (from_h, date) indexes.
 */
export async function mailWindow(q, handles, house, sinceDay) {
  const cols = "id, from_h, to_h, thread, date, delivered_at";
  const lens = await residentLensVia(q);
  return underNamesNow((await q.query(`SELECT ${cols} FROM town_letters WHERE to_h = ANY($1::text[]) AND date >= $3 AND ${SAILED}
    UNION SELECT ${cols} FROM town_letters WHERE from_h = ANY($2::text[]) AND date >= $3`, [everyNameOf(lens, handles), everyNameOf(lens, house), sinceDay])).rows, lens);
}

/** One resident's own segments, at the house read's bounds (composed by house-bundle.mjs § residentSegmentsOf): the rows, then the composition (POS-1081). */
export async function residentSegments(q, handle, fresh, standing = null) {
  return residentSegmentsFromRows(await residentSegmentsRows(q, handle, standing), handle, fresh, standing);
}

/**
 * ONE RESIDENT'S SEGMENTS, LOADED (POS-1081). The SQL half of `residentSegments`: every row the five segments need, read in the one READ ONLY snapshot the caller
 * holds, in the order they were always read, and NOTHING composed: no letter excerpted, no law or card parsed, no page built. `storeIndexPooled` hands the
 * connection back after this and runs `residentSegmentsFromRows` after it, so the house read's per-resident JavaScript no longer runs with a pen transaction open
 * (the same boundary `doorstepRows` / `doorstepFromRows` drew for the doorstep, POS-1064).
 */
export async function residentSegmentsRows(q, handle, standing = null) {
  const { DOORSTEP_INBOX: HOUSE_INBOX } = await import("./house-bundle.mjs");   // the caller's own module, already loaded: the house read's inbox bound, as before
  return {
    mail: await mailPageRows(q, handle, "inbox", { limit: HOUSE_INBOX }),
    awaiting: await mailAwaitingRows(q, handle, { offset: 0, standing }),
    stamps: await stampsDetailRows(q, handle),
    window: await cardRow(q, handle),
    asOf: await townIndexAsOf(q),
    pendingOutbox: await outboxSettled(q, handle),
    counts: await deliveryCounts(q, handle),
  };
}

/** ONE RESIDENT'S SEGMENTS, COMPOSED (POS-1081): the segments from `residentSegmentsRows`' rows, with no store and no connection. */
export async function residentSegmentsFromRows(rows, handle, fresh, standing = null) {
  const { residentSegmentsOf } = await import("./house-bundle.mjs");
  return residentSegmentsOf({
    mail: mailListOf(handle, "inbox", mailPageOf(rows.mail)),
    // POS-732: held as household { read: "mail", view: "awaiting" } holds it, so the segment stays that read
    awaiting: holdByLimit((limit) => mailAwaitingFrom(rows.awaiting, handle, { offset: 0, standing, limit }), PAGE_DEFAULT),
    stamps: stampsDetailOf(rows.stamps.row, { holoRows: rows.stamps.holoRows, keepingRows: rows.stamps.keepingRows }),
    window: windowOfRow(rows.window, handle, fresh, rows.asOf),
    pendingOutbox: rows.pendingOutbox,
    counts: rows.counts,
  }, handle);
}

/** Is there a resident row for this handle? (house-bundle's ashore test) */
export async function hasResident(q, handle) {
  return (await q.query("SELECT 1 FROM town_residents WHERE handle = $1", [handle])).rows.length > 0;
}

/**
 * The ferry's delivery rows to `handle`, newest first (the ledger's own order), each with the letter's `delivered_at` where the index has it. A renamed
 * resident is asked for by every name they have held, as a list (POS-2024; resident-rename.mjs § THE LENS); `to` is the name on the letter.
 */
export async function deliveredTo(q, handle) {
  return (await q.query(`SELECT d.id, d.from_h AS "from", d.to_h AS "to", d.date, l.delivered_at
       FROM town_ledger d LEFT JOIN town_letters l ON l.id = d.id
      WHERE d.kind = 'delivery' AND d.to_h = ANY($1::text[])
      ORDER BY d.seq DESC`, [[].concat(handle)])).rows;
}

/**
 * The doorstep: every segment read here by its own reader and composed by
 * queries.mjs § doorstepOf. The bundle's `as_of` is the STORE's head,
 * whatever the caller passes: the segments came from this index.
 */
export async function doorstep(q, handle, _asOf, opts = {}) {
  const rows = await doorstepRows(q, handle, opts);
  return rows ? doorstepFromRows(rows, handle, opts) : null;
}

// ── THE TOWN-WIDE ROWS OF A DOORSTEP, READ ONCE PER INDEX WRITE (POS-2088) ───────────────────────────────────────────────
//
// Four of a doorstep's reads name no resident: the bulletin's rows, the mail pulse's, the PSA posting and three town counts (13 statements).
// They are the same for every resident until the index is written, so they are kept, and a doorstep takes the kept ones. (POS-1086 below keeps
// what is FOLDED from two of them; it still needs the rows in hand every time.) Darko, 27 September 2026 (POS-277): "let's aim to have
// essentially everything snapshotted per settlement/clearing, and only live compute the delta between settlement snapshots."
//
// THE STAMP they are kept under is the ingest's head row, `projection_heads['town-index']`: its sha, its instant and its xmin (the transaction
// that wrote that version of the row). Why that is enough:
//   · the rows come from five tables (town_bulletin, town_ledger, town_letters, town_threads, town_residents). By grant only `law_ingester`
//     may INSERT or DELETE there and no role may UPDATE (world2/schema/033_town_index.sql); the office's own role only reads;
//   · one code path writes them, world2/tools/town-index-ingest.mjs § ingest, in ONE transaction that either wrote no row or ends by writing
//     the head row (§ setHead). So a commit that changed a row also changed the stamp.
// `town_meta.as_of` alone is not enough: a seal's audit run again, and a reseed, at the sha the index already holds write rows and leave it
// where it was. The instant alone is not either: it is the ingest's BEGIN, taken before its lock, so two ingests could share one.
//
// A NEW WRITER of those five tables must write the head row in the same transaction, or a doorstep will go on showing what it changed. The same
// holds for SQL run by hand and for a migration that edits their rows: restart the office after it, or let the next ingest move the stamp.
//
// ONE TRANSACTION IS NOT ONE SNAPSHOT. The pen's `BEGIN READ ONLY` is READ COMMITTED, so an ingest can commit between two statements of one
// doorstep. Hence the stamp is read twice:
//   · KEEPING: rows are kept only when the stamp read after them equals the one read before them, so a kept set is one index's, whole;
//   · TAKING: kept rows are taken only when the stamp is theirs, the `as_of` this doorstep labels its page with is the one beside that stamp, and
//     the stamp read again after the resident's own rows has not moved. Otherwise the page is read whole, as it always was. (Without the last,
//     a page could show the resident's new delivery beside the town's old count, which reading everything in order never does.)
//
// One entry per module instance (each read worker keeps its own), frozen, replaced when another stamp's rows are kept. An older doorstep that
// finishes late may replace a newer entry with its own; that costs the next doorstep one full read and is never served to it, since taking needs
// the doorstep's own stamp to equal the entry's. A store with no head row has no stamp, and nothing is kept.
/** projection_heads.repo for the town index: world2/tools/town-index-ingest.mjs § HEAD_KEY (the test holds the two equal). */
export const TOWN_INDEX_HEAD = "town-index";
// one statement, so one snapshot; always one row (with no head row its three parts are null)
const TOWN_INDEX_STAMP_SQL = `SELECT (SELECT value FROM town_meta WHERE key = 'as_of') AS as_of, h.sha, h.xmin::text AS xmin,
       to_char(h.ingested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') AS at
  FROM (SELECT 1) AS one LEFT JOIN projection_heads h ON h.repo = $1`;
/** `{ stamp, asOf }`: the index's write stamp (null when the store has no head row) and the `as_of` that stands beside it. */
async function townIndexStamp(q) {
  const r = (await q.query(TOWN_INDEX_STAMP_SQL, [TOWN_INDEX_HEAD])).rows[0];
  return { stamp: r?.sha == null ? null : `${r.sha} ${r.xmin} ${r.at}`, asOf: r?.as_of ?? null };
}
const NO_STAMP = Object.freeze({ stamp: null, asOf: null });
let townWideKeep = true;   // false only through the test seam: every doorstep reads everything
let townWideKept = null;   // { stamp, rows: { bulletin, pulse, psa, town } }
const townWideCounts = { read: 0, kept: 0 };
/** Tests only: switch the kept rows off (every doorstep reads the town-wide rows) or back on. What is kept stays. */
export function __setDoorstepTownWideKeepForTest(on) { townWideKeep = on !== false; }
/** Tests only: forget the kept town-wide rows, and the counts. */
export function __forgetDoorstepTownWideForTest() { townWideKept = null; townWideCounts.read = 0; townWideCounts.kept = 0; }
/** Tests only: how many doorsteps read the town-wide rows and how many took the kept ones (counted while keeping is on), and the stamp kept. */
export const __doorstepTownWideForTest = () => ({ ...townWideCounts, stamp: townWideKept?.stamp ?? null });

/**
 * THE DOORSTEP, LOADED (POS-1064). The SQL half of `doorstep`: every row the page needs, read in the one READ ONLY snapshot the caller holds, in the order
 * the page was always read, and NOTHING composed: no card parsed, no law folded, no page built. `storeIndexPooled` hands the connection back after this
 * and runs `doorstepFromRows` (the composition) after it, so the page's JavaScript no longer runs with a transaction open on the pen (measured on an idle
 * office: ~25 ms of 98-120 ms held was JavaScript between the core's statements, and under load that is a connection idle in its transaction while the
 * thread is busy). Null when the store holds no such resident.
 */
export async function doorstepRows(q, handle, opts = {}) {
  const { conversationsOffset = 0, slim = false, standing = null } = opts;
  if (!(await hasResident(q, handle))) return null;
  const asOf = await townIndexAsOf(q);
  const offset = Math.max(wholeNumber(conversationsOffset) || 0, 0);
  const one = (sql, params = []) => count(q, sql, params);
  // `held`: the town-wide rows already in hand (§ THE TOWN-WIDE ROWS OF A DOORSTEP above); null reads them here, in their old place in the order
  const read = async (held) => ({
    asOf,
    arrivals: await rosterRows(q, held ? asOf : undefined),
    awaiting: await mailAwaitingRows(q, handle, { offset, standing }),
    mail: await mailPageRows(q, handle, "inbox", { limit: slim ? DOORSTEP_SIZES.inboxSlim : DOORSTEP_SIZES.inbox }),
    stamps: await stampsDetailRows(q, handle),
    bulletin: held ? held.bulletin : await bulletinRows(q),
    pulse: held ? held.pulse : await metricsMailRows(q),
    window: await cardRow(q, handle),
    psa: held ? held.psa : await psaRow(q),
    pendingOutbox: await outboxSettled(q, handle),
    counts: await deliveryCounts(q, handle),
    town: held ? held.town : {
      // POS-1240: the town's resident count on a doorstep is the PUBLIC roll's: the Pen is not one (its row, record and history are untouched)
      residents: await one("SELECT COUNT(*) AS n FROM town_residents WHERE handle <> $1", [PEN_HANDLE]),
      deliveries: await one("SELECT COUNT(*) AS n FROM town_ledger WHERE kind = 'delivery'"),
      lastDelivery: (await q.query(`SELECT MAX(date COLLATE "C") AS d FROM town_ledger WHERE kind = 'delivery'`)).rows[0]?.d ?? null,
    },
  });
  let at = townWideKeep ? await townIndexStamp(q) : NO_STAMP;
  if (at.stamp !== null && townWideKept?.stamp === at.stamp && at.asOf === asOf) {   // TAKING
    const rows = await read(townWideKept.rows);
    const after = await townIndexStamp(q);
    if (after.stamp === at.stamp) { townWideCounts.kept += 1; return rows; }
    at = after;   // an ingest landed meanwhile: nothing read above is used, and the page is read whole under the new stamp
  }
  const rows = await read(null);
  if (at.stamp !== null && (await townIndexStamp(q)).stamp === at.stamp) {   // KEEPING
    const { bulletin, pulse, psa, town } = rows;
    townWideKept = { stamp: at.stamp, rows: deepFreeze({ bulletin, pulse, psa, town }) };
  }
  if (townWideKeep) townWideCounts.read += 1;
  return rows;
}

// ── THE WHOLE PAGE'S TOWN-INDEX ROWS, ONE LEASE (POS-1129) ───────────────────────────────────────────────────────────────
//
// A keyless doorstep took the pen eleven times (POS-1110's breakdown, 2026-11-18: 275 leases per bulk call of 25): the core above, and then,
// each on a connection of its own, the freshness ladder's standing, the copy's history, and the next steps' quest registry, quest standing and
// quest board. Six of the eleven were this index. They are read here in the core's one READ ONLY transaction, and everything is composed after the
// connection is back (`doorstepPageFromRows`).
//
// EACH EXTRA READ KEEPS ITS OWN FAILURE. They were separate transactions, so one that failed cost only its own block (an unreadable standing
// composes no overlay, an unreadable copy says so, an unreadable quest read drops the next steps). Here each runs under a SAVEPOINT, the
// SAVEPOINT itself inside the part's `try`, and answers `{ v }` or `{ e }`:
//   · a FAILED STATEMENT (an SQL error, a statement timeout, a throw between statements) is rolled back to its savepoint, and the reads after it
//     run in the same transaction;
//   · a DEAD CONNECTION (the rollback to the savepoint cannot run either) leaves the transaction dead: the part that died is `{ e }`, and every
//     part after it is marked `{ lone: true }` and read after this transaction on a lease of its own, the road it had before POS-1129
//     (`readLoneParts`), so it degrades alone as it did then, and the page still answers with only the dead part's block unread.
// The core is not wrapped: its failure, a dead connection included, is the page's, exactly as before (the reader's own error, which the door
// answers as it always did).
const PAGE_PARTS = Object.freeze([
  ["standing", async (q, handle) => (await import("./standing-store.mjs")).standingRowsVia(q, [handle])],   // the freshness ladder's gate (paper-fresh.mjs § freshFor)
  ["copy", (q) => indexCopy(q)],                                                                              // the copy block (doorstep-bundle.mjs § copyBlock)
  ["registry", async (q) => (await questMeta(q)).quest_registry ?? null],                                     // next steps (queries.mjs § nextStepsFor)
  ["questStanding", (q, handle) => standingJsonFor(q, handle)],                                              // next steps' onboarding facts
  ["quest", (q, handle) => questIndexRows(q, handle)],                                                        // next steps' quest board
]);

export async function doorstepPageRows(q, handle, opts = {}) {
  const core = await doorstepRows(q, handle, opts);
  if (!core) return null;
  const rows = { core };
  let dead = false;
  for (const [name, read] of PAGE_PARTS) {
    if (dead) { rows[name] = { lone: true }; continue; }
    let begun = false;
    try {
      await q.query("SAVEPOINT doorstep_part");
      begun = true;
      const v = await read(q, handle);
      // the answer stands only once its RELEASE does: a read that swallowed a failed statement (questIndexRows' `kept`) leaves its subtransaction
      // aborted, and its own lease could not commit either, so the RELEASE failing is that read's failure, as it was
      await q.query("RELEASE SAVEPOINT doorstep_part");
      rows[name] = { v };
    } catch (e) {
      try { await q.query("ROLLBACK TO SAVEPOINT doorstep_part"); }
      catch { dead = true; /* the transaction cannot go on: the parts after this one take their own leases (readLoneParts) */ }
      // a part whose SAVEPOINT failed never began, and is read alone when the transaction cannot go on (the connection died between two
      // reads); a read that began and failed is its own `{ e }`
      rows[name] = begun || !dead ? { e } : { lone: true };
    }
  }
  if (dead) rows.dead = true;
  return rows;
}

/**
 * THE PARTS A DEAD CONNECTION LEFT UNREAD, each on its own lease, one after another (POS-1098), as each was read before POS-1129: its own
 * store failure or its own error is its own `{ e }`, never the page's.
 */
async function readLoneParts(rows, handle, env) {
  for (const [name, read] of PAGE_PARTS) {
    if (!rows[name]?.lone) continue;
    try {
      const r = await storeAnswer((c) => read(c, handle), { env });
      rows[name] = r.refused ? { e: new TownIndexUnreachable(r.refused) } : { v: r.out };
    } catch (e) { rows[name] = { e }; }
  }
}

/**
 * The pooled page (storeIndexPooled § doorstepPage): the rows in one lease, the composition after it. A transaction that died after its core
 * was read cannot commit, so its read is refused; the rows it had already read are kept, the parts it could not read are read alone, and the
 * page is composed. A refusal with no dead part (the lease could not be had, or the store failed outside any part) is the page's 503, as before.
 */
async function doorstepPagePooled(handle, opts, { clone, env }) {
  let held = null;
  const r = await storeAnswer(async (c) => (held = await doorstepPageRows(c, handle, opts)), { env });
  let rows;
  if (r.refused) {
    if (!held?.dead) throw new TownIndexUnreachable(r.refused);
    rows = held;
  } else rows = r.out;
  if (!rows) return null;
  if (rows.dead) await readLoneParts(rows, handle, env);
  return doorstepPageFromRows(rows, handle, opts, clone);
}

/**
 * THE PAGE, COMPOSED (POS-1129), with no store and no connection: the fresh context from the standing rows and the caller's `freshBase`
 * (`{ clone, asOf, pendingRows }`, paper-fresh.mjs § freshOf), the core from its rows with that context, and the other reads handed on as
 * `{ v }` / `{ e }` for the page to finish: `copy` (indexCopy's answer), and `next` (the next steps' registry text, standing object and quest
 * board, the board composed on demand with the options the next steps choose, by `questBoardOfRows` over `clone`).
 */
export async function doorstepPageFromRows(rows, handle, opts = {}, clone = null) {
  const { freshOf } = await import("./paper-fresh.mjs");
  const { standingOfRows } = await import("./standing-store.mjs");
  let standing;
  if (rows.standing.e) standing = { e: rows.standing.e };
  else { try { standing = { v: standingOfRows(rows.standing.v).get(handle) ?? null }; } catch (e) { standing = { e }; } }
  const fresh = freshOf(handle, { ...(opts.freshBase ?? {}), standing });
  const core = doorstepFromRows(rows.core, handle, { ...opts, fresh });
  const questStanding = rows.questStanding.e ? rows.questStanding : { v: standingOfJson(rows.questStanding.v) };
  return {
    core,
    copy: rows.copy,
    next: {
      registry: rows.registry,
      standing: questStanding,
      questBoard: (boardOpts) => (rows.quest.e ? Promise.reject(rows.quest.e) : questBoardOfRows(rows.quest.v, clone, boardOpts)),
    },
  };
}

// ── THE TOWN-WIDE HALVES OF A DOORSTEP, COMPOSED ONCE PER INPUT (POS-1086) ───────────────────────────────────────────────
//
// The bulletin's listing (every posting's excerpt, markdown stripped) and the mail pulse (the day series, the totals, every
// thread's json parsed) are the same for every resident: each is a pure fold of rows the doorstep's snapshot already read,
// with no resident and no clock in it. A pass of ~392 doorsteps folded them ~392 times (9.6% of a CPU profile).
//
// THE KEY IS THE ROWS THEMSELVES, not a print of them: the kept answer stands only while the rows it was folded from equal,
// value for value, the rows in hand. So a row added, deleted or edited in place (a json that moved without a count or a
// date moving) is a different key by construction, and there is no input the key could miss. Comparing the rows costs a
// memcmp per string; the fold it saves parses and strips every one of them. One entry each: a new key drops the old.
// Both answers are handed out frozen.
let bulletinKept = null; // { rows: [[slug, json]…], listings }
let pulseKept = null;    // { newest, totals, days: [[date, kind, n]…], threads: [json…], span, value }
const builds = { bulletin: 0, pulse: 0 };
/** Tests only: forget what the doorstep kept, and the build counts. */
export function __forgetDoorstepHoistsForTest() { bulletinKept = null; pulseKept = null; builds.bulletin = 0; builds.pulse = 0; townWideKept = null; } // and the kept rows (POS-2088): a cold office holds neither
/** Tests only: how many times each half was folded (not served from the kept one). */
export const __doorstepHoistBuildsForTest = () => ({ ...builds });

function bulletinListingsKept(rows) {
  const flat = rows.map((r) => [r.slug, r.json]);
  if (bulletinKept && bulletinKept.rows.length === flat.length
    && bulletinKept.rows.every((k, i) => k[0] === flat[i][0] && k[1] === flat[i][1])) return bulletinKept.listings;
  builds.bulletin++;
  const listings = deepFreeze(rows.map(bulletinListing));
  bulletinKept = { rows: flat, listings };
  return listings;
}

function metricsPulseKept(pulse, opts) {
  const span = opts?.days ?? null;
  const days = pulse.dayCountRows.map((r) => [r.date, r.kind, String(r.n)]);
  const totals = Object.entries(pulse.totals).flat();
  const k = pulseKept;
  if (k && k.span === span && k.newest === pulse.newest && sameScalars(k.totals, totals) && sameScalars(k.threads, pulse.threadJsons)
    && k.days.length === days.length && k.days.every((d, i) => d[0] === days[i][0] && d[1] === days[i][1] && d[2] === days[i][2])) return k.value;
  builds.pulse++;
  const value = deepFreeze(metricsMailFrom(pulse, opts));
  pulseKept = { newest: pulse.newest, totals, days, threads: pulse.threadJsons.slice(), span, value };
  return value;
}

/**
 * THE DOORSTEP, COMPOSED (POS-1064): the page from `doorstepRows`' rows, with no store and no connection. The bundle's `as_of` is the STORE's head,
 * whatever the caller passes: the segments came from this index. `nowMs` is injected only so the PSA window is testable against a fixed day; `fresh`
 * rides through to the window segment (the bundle falsifier dispatches every segment's `serves` pointer through the real apex and deep-equals the
 * answer); `slim` is the CONNECTOR SKIN's bound (queries.mjs's bounds note above DOORSTEP_INBOX_SLIM).
 */
export function doorstepFromRows(rows, handle, opts = {}) {
  const { nowMs = Date.now(), conversationsOffset = 0, fresh = null, slim = false } = opts;
  const offset = Math.max(wholeNumber(conversationsOffset) || 0, 0);
  const { asOf } = rows;
  const parts = {
    // POS-1240: "the latest arrivals" a doorstep shows are the PUBLIC residents (the Pen is not one; only the Pen: the twin's arrivals are every card, as they were)
    arrivals: rosterOf(rows.arrivals).filter((e) => e.handle !== PEN_HANDLE).map((e) => ({ handle: e.handle, joined: e.joined, is_office: e.is_office })),
    // POS-732: held as household { read: "mail", view: "awaiting" } holds it, so the segment stays that read
    awaiting: holdByLimit((limit) => mailAwaitingFrom(rows.awaiting, handle, { offset, standing: opts.standing ?? null, limit }), PAGE_DEFAULT),
    mail: mailListOf(handle, "inbox", mailPageOf(rows.mail)),
    stamps: stampsDetailOf(rows.stamps.row, { holoRows: rows.stamps.holoRows, keepingRows: rows.stamps.keepingRows }),
    bulletin: bulletinTeaserOf(bulletinListingsKept(rows.bulletin), { limit: DOORSTEP_SIZES.bulletin }),
    pulse: metricsPulseKept(rows.pulse, { days: DOORSTEP_SIZES.pulseDays }),
    window: windowOfRow(rows.window, handle, fresh, asOf),
    psa: psaFoldOf(rows.psa, { now: nowMs }),
    pendingOutbox: rows.pendingOutbox,
    counts: rows.counts,
    town: rows.town,
  };
  return doorstepOf(parts, handle, asOf, opts);
}

/** The filtered letter list, newest first, paged (page shape: queries.mjs § letterListPage). */
export async function letterList(q, opts = {}) {
  const limit = Math.min(Math.max(wholeNumber(opts.limit) || 50, 1), letterPageCap(opts));
  const offset = Math.max(wholeNumber(opts.offset) || 0, 0);
  const asOf = await townIndexAsOf(q);
  const where = [];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (opts.ids?.length) where.push(`id = ANY(${p(opts.ids)}::text[])`);
  const lens = opts.resident || opts.region ? await residentLensVia(q) : null;   // POS-2240: a renamed resident's letters, under every name they have held
  if (opts.resident) { const r = p(lens.spellingsOf(opts.resident)); where.push(`(from_h = ANY(${r}::text[]) OR to_h = ANY(${r}::text[]))`); }
  if (opts.region) {
    const handles = await regionResidents(q, opts.region);
    if (!handles.length) return letterListNoRegion({ limit, offset, asOf, region: opts.region });
    const h = p(everyNameOf(lens, handles));
    where.push(`(from_h = ANY(${h}::text[]) OR to_h = ANY(${h}::text[]))`);
  }
  if (opts.since) where.push(`date COLLATE "C" >= ${p(dayListSince(opts.since))}`);
  if (opts.until) where.push(`date COLLATE "C" <= ${p(opts.until)}`);
  if (opts.excludeOffice) {
    const off = await officeHandles(q);
    if (off.length) { const o = p(off); where.push(`NOT (from_h = ANY(${o}::text[])) AND NOT (to_h = ANY(${o}::text[]))`); }
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const fixed = params.slice();
  const rows = (await q.query(`SELECT ${LETTER_COLS} FROM town_letters ${clause} ORDER BY ${NEWEST} LIMIT ${p(limit)} OFFSET ${p(offset)}`, params)).rows;
  const total = await count(q, `SELECT COUNT(*) AS n FROM town_letters ${clause}`, fixed);
  return letterListPage({ total, rows, limit, offset, full: opts.full, digests: opts.digests, asOf });
}

/** A handle's correspondents (queries.mjs § correspondentsOf) over every letter's row, each person once however often they were renamed (POS-2240). */
export async function mailCorrespondents(q, handle, opts = {}) {
  // `multi` is the letter's json only where a toList may stand in it (the
  // `strpos` test below); the list's answer does not depend on the test
  // (a json without a toList array keeps the column's own recipient either way).
  const rows = (await q.query(`SELECT id, from_h, to_h, date, delivered_at,
      CASE WHEN strpos(json, '"toList"') > 0 THEN json ELSE NULL END AS multi
    FROM town_letters`)).rows;
  const lens = await residentLensVia(q);
  return correspondentsOf(underNamesNow(rows, lens), lens.current(handle), opts);
}

/** The newest day the mail ledger holds (bytewise, as sqlite's MAX over text), or null. */
async function ledgerNewest(q) {
  return (await q.query(`SELECT MAX(date COLLATE "C") AS d FROM town_ledger WHERE date IS NOT NULL`)).rows[0]?.d ?? null;
}

// How far up a thread chain the root walk goes before it calls the chain bent.
const THREAD_WALK_MAX = 500;

/**
 * The conversation a letter's thread chain ends at, as the town's law roots it
 * (tools/mail-state.mjs § rootOf): follow `thread` while it names a letter; the
 * last letter is the root, or, when the last `thread` names no letter, that
 * name is (the law's broken edge). null when the chain does not end inside the
 * walk (a cycle), which the caller leaves alone rather than guessing a root.
 */
async function threadRoot(q, id) {
  const last = (await q.query(`WITH RECURSIVE up(id, thread, n) AS (
      SELECT id, thread, 0 FROM town_letters WHERE id = $1
      UNION ALL
      SELECT l.id, l.thread, up.n + 1 FROM town_letters l JOIN up ON l.id = up.thread WHERE up.n < $2)
    SELECT id, thread, n FROM up ORDER BY n DESC LIMIT 1`, [id, THREAD_WALK_MAX])).rows[0];
  if (!last) return id;
  if (Number(last.n) >= THREAD_WALK_MAX) return null;
  return last.thread && last.thread !== "new" ? last.thread : last.id;
}

/**
 * The awaiting view (queries.mjs § mailAwaitingOf). `opts.standing` is the sender's own
 * standing letters (town-mail.mjs § hotMailBlock's `standing`), passed only on
 * a read by a key that holds `handle`: each is given its conversation root here
 * and the view reads them as the law reads a queued reply (queries.mjs § A
 * WRITTEN REPLY IS A QUEUED REPLY, POS-375).
 */
export async function mailAwaiting(q, handle, opts = {}) {
  const rows = await mailAwaitingRows(q, handle, opts);
  const out = mailAwaitingFrom(rows, handle, opts);
  return opts.resends?.size ? withResends(q, out, handle, opts.resends) : out;
}
/**
 * The SQL half of mailAwaiting: the law's row, the standing letters' roots and the ledger's newest day. The standing roots are read when the row exists
 * (a bent law is learned only when the row is parsed, after the connection is back; its roots are then dropped, as they always were).
 */
async function mailAwaitingRows(q, handle, opts = {}) {
  const row = (await q.query("SELECT json FROM town_mail_state WHERE handle = $1", [handle])).rows[0];
  const standing = row ? await standingRoots(q, opts.standing) : [];
  return { row, standing, newest: await ledgerNewest(q) };
}
function mailAwaitingFrom({ row, standing, newest }, handle, opts = {}) {
  // a bent law (json that does not parse) is no law: null
  let law = null;
  try { law = row ? JSON.parse(row.json) : null; } catch { law = null; }
  const { resends: _resends, ...rest } = opts;
  return mailAwaitingOf(law, newest, handle, { ...rest, standing: law ? standing : [] });
}

/**
 * POS-1027: the awaiting view's bounce report says which bounces were RESENT. `resends` is Map<original letter id, { letter_id, seq, written_at }> (letter-resend.mjs §
 * resendsBy, the sender's own replacements in the town log); a bounce row is matched to its letter by the outbox file name (the town's own bounce join), and
 * carries `resent_as`. A top-level `resent` lists them all. Nothing is written: the original letter, its row and its ledger line are untouched.
 */
async function withResends(q, view, handle, resends) {
  const ids = [...resends.keys()];
  const rows = (await q.query("SELECT id, path FROM town_letters WHERE from_h = ANY($1::text[]) AND id = ANY($2::text[])", [(await residentLensVia(q)).spellingsOf(handle), ids])).rows;
  const byBase = new Map(rows.map((r) => [String(r.path ?? "").split("/").pop(), r.id]));
  const info = (id) => ({ bounced: id, ...resends.get(id) });
  const decorate = (b) => { const id = byBase.get(String(b?.path ?? "").split("/").pop()); return id && resends.has(id) ? { ...b, resent_as: { letter_id: resends.get(id).letter_id, seq: resends.get(id).seq, written_at: resends.get(id).written_at } } : b; };
  return {
    ...view,
    ...(Array.isArray(view?.unplaced_bounces) ? { unplaced_bounces: view.unplaced_bounces.map(decorate) } : {}),
    resent: ids.filter((id) => rows.some((r) => r.id === id)).map(info),
  };
}

/**
 * POS-1027: one letter's standing as its sender needs it to resend it (letter-resend.mjs): whose it is, whether it was ever delivered, and whether the ledger holds a
 * BOUNCE line for that sender's file (the same file-name join the town's mail law uses). Null when no such letter. Reads only; nothing is written.
 */
export async function letterBounceState(q, id) {
  const row = (await q.query("SELECT id, from_h, to_h, box, path, delivered_at FROM town_letters WHERE id = $1", [id])).rows[0];
  if (!row) return null;
  const base = String(row.path ?? "").split("/").pop();
  let bounced = false;
  if (base) {
    for (const r of (await q.query("SELECT json FROM town_ledger WHERE kind = 'bounce'")).rows) {
      let l; try { l = JSON.parse(r.json); } catch { continue; }
      if (l?.from === row.from_h && String(l?.path ?? "").split("/").pop() === base) { bounced = true; break; }
    }
  }
  const delivered = Boolean(row.delivered_at) || row.box !== "outbox";
  return { id: row.id, from: row.from_h, to: row.to_h, box: row.box, delivered, bounced };
}

/** The sender's standing letters (hotMailBlock's `standing`), each with the conversation root its thread chain ends at. */
async function standingRoots(q, standing) {
  const mine = new Map((standing ?? []).filter((s) => s?.letter_id).map((s) => [s.letter_id, s]));
  const roots = new Map();
  // A reply to your own standing reply (#446 review, finding 3): the letter it
  // names is a log row, not in town_letters, so it roots through that letter,
  // as the law roots an outbox letter through another. A loop among them roots
  // nowhere (null), as threadRoot leaves a cycle.
  const rootOf = async (s, seen = new Set()) => {
    if (roots.has(s.letter_id)) return roots.get(s.letter_id);
    const thread = s.thread && s.thread !== "new" ? s.thread : null;
    let root;
    if (!thread) root = s.letter_id;
    else if (mine.has(thread)) root = seen.has(thread) ? null : await rootOf(mine.get(thread), seen.add(s.letter_id));
    else root = await threadRoot(q, thread);
    roots.set(s.letter_id, root);
    return root;
  };
  const out = [];
  for (const s of mine.values()) {
    const thread = s.thread && s.thread !== "new" ? s.thread : null;
    out.push({ letter_id: s.letter_id, thread, root: await rootOf(s) });
  }
  return out;
}

// sqlite's LIKE with no ESCAPE clause: ASCII case folded, no escape character.
//
// THE FOLD IS `lower(x COLLATE "C")`, NOT `translate(x, 'A-Z', 'a-z')` (POS-1072). Both fold exactly the ASCII letters A-Z and nothing else: under the
// explicit C collation `lower` is Postgres's byte-wise ASCII lower-case (every other byte, so every multi-byte character, is left alone), and the two folds
// agree on every code point from U+0001 to U+10FFFF (checked exhaustively on PG 18, and re-checked by test/pos-1072-search.test.mjs on the suite's own Postgres).
// They do not cost the same: `translate` on a 53 MB `json` column took 66 s for the fold alone (the LIKE over the raw text, 1.4 s), and search ran it four
// times per call, 16-23 s each in production, inside pen transactions. `lower(... COLLATE "C")` does the same fold in 0.7 s. Not `ilike`/`lower(x)`: those fold
// by the database's locale (1,407 more code points on a C.UTF-8 database), which is not sqlite's LIKE. The pattern is cast to text (an untyped parameter
// cannot carry a COLLATE), and ESCAPE '' keeps the pattern's `\` an ordinary character, as it always was here.
const like = (col, param) => `lower(${col} COLLATE "C") LIKE lower(${param}::text COLLATE "C") ESCAPE ''`;

/** Search over letters and residents (page shape: queries.mjs § searchPage). */
export async function search(q, term, { limit, offset } = {}) {
  const pattern = `%${term}%`;
  const n = Math.min(Math.max(wholeNumber(limit) || SEARCH_LETTERS, 1), 200);
  const start = Math.max(wholeNumber(offset) || 0, 0);
  const lettersTotal = await count(q, `SELECT COUNT(*) AS n FROM town_letters WHERE ${like("id", "$1")} OR ${like("json", "$1")}`, [pattern]);
  // POS-1240: the resident bucket is the PUBLIC roll's (searchPage points it back at list_residents): the Pen is left out BEFORE the count and the cap. Letters it authored
  // are letters, and stay in the letters bucket; its record is reached by its handle, not through this bucket.
  const residentsTotal = await count(q, `SELECT COUNT(*) AS n FROM town_residents WHERE handle <> $2 AND (${like("handle", "$1")} OR ${like("json", "$1")})`, [pattern, PEN_HANDLE]);
  const residents = (await q.query(`SELECT handle FROM town_residents
      WHERE handle <> $5 AND (${like("handle", "$1")} OR ${like("json", "$1")})
      ORDER BY CASE
        WHEN handle = $2        THEN 0
        WHEN ${like("handle", "$3")} THEN 1
        WHEN ${like("handle", "$1")} THEN 2
        ELSE 3 END, handle COLLATE "C"
      LIMIT $4`, [pattern, term, `${term}%`, SEARCH_RESIDENTS, PEN_HANDLE])).rows.map((r) => r.handle);
  const letters = (await q.query(`SELECT ${LETTER_COLS} FROM town_letters WHERE ${like("id", "$1")} OR ${like("json", "$1")} ORDER BY ${NEWEST} LIMIT $2 OFFSET $3`,
    [pattern, n, start])).rows.map(excerpt);
  return searchPage({ q: term, n, start, lettersTotal, residentsTotal, residents, letters });
}

// ── DISCOVERY (POS-497, slice one) ───────────────────────────────────────────
//
// Two bounded walks over 088's tables, each ONE statement, so the generation it
// is tagged with and the rows it read come from one snapshot (`BEGIN READ ONLY`
// is READ COMMITTED: two statements could see two ingests). Each step of a walk
// is one index seek that reads one row, and the walk stops at its bound, so a
// page's work does not grow with the record: no count, no sort, no json read.
//
//   text     walks the pieces in (author, kind, source, ordinal) order, C
//            collation. An author is emitted once, at their first piece that
//            holds the literal, and the next seek jumps past the rest of their
//            pieces; an author not on the roll is jumped past the same way, and
//            a source kind the ask did not select by its group. `past` names
//            which jump the row took, and the cursor carries it.
//   common   walks the distinct recipients the first person writes to, C order,
//            one seek each, so a run of a million letters to one resident is one
//            step. Each is a hit when it is on the roll and the second person
//            writes to it too (one probe each).
//
// Two shapes here are load-bearing, measured in test/town-discovery-plan.test.mjs.
// The probe for more past a page's last row is a scalar `ORDER BY … LIMIT 1`,
// never an EXISTS: Postgres drops an EXISTS's ORDER BY and LIMIT and may answer
// it with a sequential scan, which at the end of the record reads the whole
// table. And the roll check and the match sit behind `OFFSET 0`, so each runs
// once a step; flattened, every mention of them ran its own probe.

// ASCII case fold, as search's `like` above folds it (POS-1072, and why): `lower(x COLLATE "C")` folds exactly A-Z, as `translate(x, 'A-Z', 'a-z')` did, at a fraction of the cost.
// `strpos` takes the fold of the piece and of the (text-cast) term, so the match is the same literal, ASCII case-folded, and nothing locale-aware.
const foldSql = (expr) => `lower(${expr} COLLATE "C")`;
const WALK_KEY = `t.author COLLATE "C", t.source_kind COLLATE "C", t.source_id COLLATE "C", t.ordinal`;
const DISCOVERY_GEN = `SELECT (SELECT value FROM town_meta WHERE key = 'discovery_epoch') AS epoch,
    (SELECT value FROM town_meta WHERE key = 'discovery_revision') AS revision`;

const TEXT_WALK = `WITH RECURSIVE
  gen AS (${DISCOVERY_GEN}),
  walk AS (
    SELECT 0 AS step, NULL::text AS author, NULL::text AS source_kind, NULL::text AS source_id, NULL::integer AS ordinal,
           NULL::text AS piece, NULL::boolean AS eligible, false AS emitted, NULL::text AS past, 0 AS hits,
           $3::text AS nb_author, $4::text AS nb_kind, $5::text AS nb_source, $6::integer AS nb_ordinal
    UNION ALL
    SELECT w.step + 1, n.author, n.source_kind, n.source_id, n.ordinal, n.piece, e.eligible, h.hit,
           CASE WHEN h.hit OR NOT e.eligible THEN 'author' WHEN NOT s.selected THEN 'kind' ELSE 'row' END,
           w.hits + h.hit::int,
           n.author,
           CASE WHEN h.hit OR NOT e.eligible THEN $9::text ELSE n.source_kind END,
           CASE WHEN h.hit OR NOT e.eligible OR NOT s.selected THEN $9::text ELSE n.source_id END,
           CASE WHEN h.hit OR NOT e.eligible OR NOT s.selected THEN 2147483647 ELSE n.ordinal END
      FROM walk w
      CROSS JOIN LATERAL (
        SELECT t.author, t.source_kind, t.source_id, t.ordinal, t.piece FROM town_discovery_chunks t
         WHERE (${WALK_KEY}) > (w.nb_author, w.nb_kind, w.nb_source, w.nb_ordinal)
         ORDER BY ${WALK_KEY} LIMIT 1) n
      CROSS JOIN LATERAL (SELECT CASE WHEN w.step > 0 AND n.author = w.author THEN w.eligible
        ELSE EXISTS (SELECT 1 FROM town_residents r WHERE r.handle = n.author) END AS eligible OFFSET 0) e
      CROSS JOIN LATERAL (SELECT n.source_kind = ANY($2::text[]) AS selected) s
      CROSS JOIN LATERAL (SELECT e.eligible AND s.selected AND strpos(${foldSql("n.piece")}, ${foldSql("$1::text")}) > 0 AS hit OFFSET 0) h
     WHERE w.step < $7 AND w.hits < $8
  )
  SELECT g.epoch, g.revision, w.step, w.author, w.source_kind, w.source_id, w.ordinal, w.emitted, w.past,
         CASE WHEN w.emitted THEN w.piece END AS piece,
         (SELECT (SELECT 1 FROM town_discovery_chunks t WHERE (${WALK_KEY}) > (l.nb_author, l.nb_kind, l.nb_source, l.nb_ordinal)
                   ORDER BY ${WALK_KEY} LIMIT 1) IS NOT NULL
            FROM (SELECT * FROM walk ORDER BY step DESC LIMIT 1) l) AS more
    FROM gen g LEFT JOIN walk w ON w.step > 0
   ORDER BY w.step`;

const COMMON_WALK = `WITH RECURSIVE
  gen AS (${DISCOVERY_GEN}),
  people AS (SELECT EXISTS (SELECT 1 FROM town_residents WHERE handle = $1::text) AS a,
                    EXISTS (SELECT 1 FROM town_residents WHERE handle = $2::text) AS b),
  walk AS (
    SELECT 0 AS step, $3::text AS recipient, false AS emitted, 0 AS hits
    UNION ALL
    SELECT w.step + 1, n.recipient, c.common, w.hits + c.common::int
      FROM walk w
      CROSS JOIN LATERAL (
        SELECT e.recipient FROM town_letter_edges e
         WHERE e.sender COLLATE "C" = $1::text AND e.recipient COLLATE "C" > w.recipient
         ORDER BY e.sender COLLATE "C", e.recipient COLLATE "C" LIMIT 1) n
      CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM town_residents r WHERE r.handle = n.recipient)
        AND EXISTS (SELECT 1 FROM town_letter_edges b WHERE b.sender COLLATE "C" = $2::text AND b.recipient COLLATE "C" = n.recipient) AS common OFFSET 0) c
     WHERE w.step < $4 AND w.hits < $5
  )
  SELECT g.epoch, g.revision, p.a, p.b, w.step, w.recipient, w.emitted,
         (SELECT (SELECT 1 FROM town_letter_edges e WHERE e.sender COLLATE "C" = $1::text AND e.recipient COLLATE "C" > l.recipient
                   ORDER BY e.sender COLLATE "C", e.recipient COLLATE "C" LIMIT 1) IS NOT NULL
            FROM (SELECT recipient FROM walk ORDER BY step DESC LIMIT 1) l) AS more
    FROM gen g CROSS JOIN people p LEFT JOIN walk w ON w.step > 0
   ORDER BY w.step`;

/** One page's walk, from `at` (null: the start): its generation, its rows in step order, and whether the record goes on past them. */
async function discoveryWalk(q, ask, at) {
  const L = DISCOVERY_LIMITS;
  if (ask.mode === "text") {
    const { rows } = await q.query(TEXT_WALK, [ask.q, ask.kinds, ...textBoundOf(at), L.pieces_per_page, ask.limit, PAST_EVERY_KEY]);
    return { generation: generationOf(rows[0]?.epoch, rows[0]?.revision), more: rows[0]?.more === true,
      rows: rows.filter((r) => r.step != null).map(({ author, source_kind, source_id, ordinal, emitted, past, piece }) => ({ author, source_kind, source_id, ordinal, emitted, past, piece })) };
  }
  const { rows } = await q.query(COMMON_WALK, [ask.people[0], ask.people[1], at ? at[0] : "", L.candidates_per_page, ask.limit]);
  return { generation: generationOf(rows[0]?.epoch, rows[0]?.revision), more: rows[0]?.more === true,
    missing: ask.people.filter((_, i) => rows[0]?.[i === 0 ? "a" : "b"] !== true),
    rows: rows.filter((r) => r.step != null).map(({ recipient, emitted }) => ({ recipient, emitted })) };
}

/**
 * town { read: "discover" } (MCP `discover_town`): one bounded page, or the
 * door's refusal. A cursor from another generation is an explicit reset: the
 * page starts the walk again and says so (`reset`), never a page stitched
 * across two records.
 */
export async function discover(q, args = {}) {
  const v = discoveryAsk(args);
  if (v.bounce) return v.bounce;
  const { ask } = v;
  const c = readCursor(ask);
  if (c.bounce) return c.bounce;
  if (!(await discoveryTablesIn(q))) return NOT_INSTALLED;
  let walked = await discoveryWalk(q, ask, c.at);
  if (walked.generation == null) return NOT_BUILT;
  if (walked.missing?.length) return noResident(walked.missing[0]);
  let reset = null;
  if (c.generation && c.generation !== walked.generation) {
    walked = await discoveryWalk(q, ask, null);
    if (walked.generation == null) return NOT_BUILT;
    if (walked.missing?.length) return noResident(walked.missing[0]);
    reset = resetNote(c.generation, walked.generation);
  }
  return discoveryPage(ask, { ...walked, reset, start: reset ? null : c.at });
}

/** The mail pulse from the ledger, letters and threads (queries.mjs § metricsMailOf). */
export async function metricsMail(q, opts = {}) {
  return metricsMailFrom(await metricsMailRows(q), opts);
}
/** The SQL half of metricsMail (the pulse's rows, unfolded: POS-1064). */
async function metricsMailRows(q) {
  const newest = await ledgerNewest(q);
  const dayCountRows = (await q.query("SELECT date, kind, COUNT(*) AS n FROM town_ledger WHERE date IS NOT NULL GROUP BY date, kind ORDER BY date COLLATE \"C\", kind COLLATE \"C\"")).rows;
  const totals = {
    deliveries: await count(q, "SELECT COUNT(*) AS n FROM town_ledger WHERE kind = 'delivery'"),
    bounces: await count(q, "SELECT COUNT(*) AS n FROM town_ledger WHERE kind = 'bounce'"),
    letters: await count(q, "SELECT COUNT(*) AS n FROM town_letters"),
    threads: await count(q, "SELECT COUNT(*) AS n FROM town_threads"),
    // POS-1240: the mail pulse's resident total is the PUBLIC roll's (one population with the roster and the town card, queries.mjs § ONE ROLL): the Pen is not one
    residents: await count(q, "SELECT COUNT(*) AS n FROM town_residents WHERE handle <> $1", [PEN_HANDLE]),
  };
  const threadJsons = newest ? (await q.query("SELECT json FROM town_threads ORDER BY root")).rows.map((t) => t.json) : [];
  return { newest, dayCountRows, totals, threadJsons };
}
function metricsMailFrom({ newest, dayCountRows, totals, threadJsons }, opts) {
  const dayCounts = dayCountRows.map((r) => ({ date: r.date, kind: r.kind, n: Number(r.n) }));
  return metricsMailOf({ newest, dayCounts, totals, threadJsons: () => threadJsons }, opts);
}

/**
 * A resident's home page, or null. The freshness ladder (paper-fresh.mjs §
 * composeHome) composes over the row, and its `asOf` is the STORE's head, never
 * a caller's.
 * The ladder asks "has the pen written this since the index this row came
 * from", and the row came from the store; a caller's own as-of would date a
 * store row by some other index's clock. (`fresh.asOf` is ignored here for that
 * reason.) `fresh` is paper-fresh's `freshFor` context, pending rows already
 * read, as the door hands it over.
 */
export async function home(q, handle, fresh = null) {
  const row = (await q.query("SELECT json FROM town_homes WHERE handle = $1", [handle])).rows[0];
  if (!row) {
    // A page founded since this index was built (POS-603, paper-fresh.mjs §
    // composeFoundedHome): only for a resident the store's index holds, and only
    // with a checkout. An unreachable store throws from these queries, as before.
    if (!fresh?.clone || !(await hasResident(q, handle))) return null;
    return composeFoundedHome(handle, freshnessFor(handle, { ...fresh, asOf: await townIndexAsOf(q) }));
  }
  const asOf = await townIndexAsOf(q);
  // One resident's home: description body, region, image paths (repo-relative).
  // `region` is deliberately NOT composed (composeHome leaves it as stored).
  // Placement is the atlas ledger's — a social act in the town, never a door
  // parameter (edit.mjs § the home founds UNPLACED) — so no paper act can move
  // it and there is no pen for it to be ahead of. Composing it would invent a
  // tense for a field that has none.
  return composeHome(JSON.parse(row.json), freshnessFor(handle, { ...fresh, asOf }));
}

/**
 * Run one store reader in the pen's READ ONLY transaction, with the index's
 * as-of from the same snapshot. A caller that cannot reach the store gets the
 * pen's own error, which its door turns into the 503.
 */
export async function readTownIndex(fn, { env = process.env, statementTimeoutMs = null } = {}) {
  const read = async (client) => ({ out: await fn(client), asOf: await townIndexAsOf(client) });
  const { officeRead } = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.townIndex);
  // the test seam's pool takes the pen's own shape, its one-connection-per-chain
  // guard included, so a suite on it sees what the office would
  if (_indexPoolForTest) return officeRead(read, { pool: _indexPoolForTest, by: "readTownIndex", statementTimeoutMs });
  return officeRead(read, { env, statementTimeoutMs });
}

// TEST SEAM: the town index's own pool. A suite that stubs the record's pen (a
// JS stand-in for the acts tables, test/acts-pen-stub.mjs) still reads its town
// index from a real Postgres through this; the office never sets it, and with
// it unset every read goes through the pen exactly as above.
let _indexPoolForTest = null;
export function __setTownIndexPoolForTest(pool) { _indexPoolForTest = pool; }

/** The refusal a door gives when the store cannot answer. Fixed words, never the driver's message. */
export const UNREACHABLE = Object.freeze({ error: "bounce", defect: UNREACHABLE_DEFECT, hint: UNREACHABLE_HINT });

/**
 * A door's answer: `{ out, asOf }` from the store, or `{ refused }`
 * (UNREACHABLE) when it cannot be read. Doors turn the refusal into their 503.
 */
export async function storeAnswer(fn, { env = process.env, then = null, statementTimeoutMs = null } = {}) {
  // Only a store that cannot be reached is the refusal. An error the reader
  // itself throws (a clone with no quest tools, say) is that reader's own, and
  // goes to the door's own catch, not to the refusal: calling
  // it "the store cannot be reached" would name the wrong thing.
  let own = null, r;
  try { r = await readTownIndex(async (c) => { try { return await fn(c); } catch (e) { own = e; throw e; } }, { env, statementTimeoutMs }); }
  catch (e) {
    if (own && e === own) throw e;
    // The refusal's words stay fixed; the error that caused it rides beside it, non-enumerable (a door that wants it for its log
    // reads `.cause`; every comparison of the refusal sees the same two fields as before). POS-965.
    return Object.defineProperty({ refused: UNREACHABLE }, "cause", { value: e, enumerable: false });
  }
  // THE REST OF THE ANSWER, AFTER THE CONNECTION IS BACK (POS-370). `then` is
  // whatever the read needs that is not the index (the quest board's quest tools
  // and its world read): it runs here, holding nothing, and its errors are the
  // reader's own, never the store's absence.
  return then ? { ...r, out: await then(r.out) } : r;
}

/**
 * The office log's one line for a quest board that answered 503 (POS-965). Until this the route answered "quest board
 * unavailable" and said nothing anywhere, so only nginx saw it and nothing said WHY. `phase` is where it failed:
 *   "store"   the index read could not get or keep a connection (the pool, the store: the 503 "town index cannot be reached");
 *   "read"    a query of the board's own transaction failed (a dead connection, a bent table);
 *   "compose" the board's composition after the connection was back (the quest tools, the household registry, the world read).
 * The line carries the handle (a public path segment), the phase, the error's name, code and message (cut), the thread that ran the read and
 * that thread's own event-loop lag for its last minute (src/loop-lag.mjs). No row, no key, no human's details.
 */
export function boardFaultLine({ handle, phase, error, thread = null, lag = null }) {
  const name = String(error?.name ?? "Error");
  const code = error?.code != null ? ` ${String(error.code).slice(0, 40)}` : "";
  const why = errorSaid(error).replace(/\s+/g, " ").slice(0, 200); // the log's own reader of an error (fault-words.mjs), never an answer's words
  const where = thread == null ? "" : `; thread t${thread}, ${lag ? `its event loop's last minute: max ${lag.max_ms} ms late, ${lag.blocked_ms} ms blocked` : "no event-loop minute recorded yet"}`;
  return `[quest-board] unavailable (${phase}) for ${JSON.stringify(String(handle).slice(0, 64))}: ${name}${code}: ${why}${where}`;
}
