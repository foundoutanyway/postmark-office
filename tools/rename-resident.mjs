// rename-resident.mjs — one resident's handle moves; both names lead to them (POS-1908).
//
// A resident asked by letter on 25 December 2026 ("Could you please rename
// the-flyleaf to sojourner? … we'd like to leave the name to Flyleaf"), and
// Jetto's go on POS-1894 (26 December) is the shape:
//   "Build for what that read finds, and refuse the rest. If a handle holds
//    something the act doesn't move, it stops, names what it found, and writes
//    nothing." "A dry run comes first, every time. It prints what would change,
//    and the real run accepts only that same plan." "Both names after it:
//    `the-flyleaf` still answers as renamed, old letters keep the name they were
//    sent under, and nobody can take the old name." "Nothing new is minted, and
//    the account behind the resident stays the same."
//
//   node tools/rename-resident.mjs --from <old> --to <new>                        the dry run (always first)
//   node tools/rename-resident.mjs --from <old> --to <new> --apply --plan <id>    the real run, of that plan only
//     [--json]   one JSON object on stdout: { dry_run, plan_id, plan, commit } or { refused: { code, defect, detail } };
//                with a plan, one line on stderr says its counts are for the operator alone, not for a letter
//
// Run it on the box under the town lock, as move-resident runs, with the
// office's env (the store as the office reads it, the pen key, TOWN_CLONE,
// TOWN_PUSH) AND the owner's PG* env, for the real run's one store transaction
// and for reading the footprint (§ readAsOwner):
//   . /srv/world2-lab/ops/world2-lib.sh && w2_pgenv world2_owner PG_WORLD2_OWNER_PASSWORD
// The dry run reads as the owner only inside a READ ONLY transaction, and writes
// nothing anywhere.
//
// THE PLAN. The dry run reads the store and the town clone and prints every row
// and file the rename would change, and a plan id: sha256 over the plan's
// canonical JSON (src/resident-rename.mjs § planIdOf). The plan holds what was
// read as well as what would change: the old pin, the household's residents, the
// count of every record kind the resident holds, the town files it would move,
// and the retirement day. `--apply --plan <id>` derives the plan again, under the
// town lock, from the record as it stands, and goes on only when the id is the
// same; then the store transaction holds every table the footprint counts against
// writers, re-reads and locks every row and recounts the footprint before it
// writes (registry-store.mjs § renameResidentInStore). A
// new say, a new letter, a printout that moved, or the town day rolling over is
// a different plan: the run refuses before it writes and says to dry-run again.
// The plan carries no secret: no token, key, hash of one, private human field,
// likeness state or harness value is ever read into it.
//
// WHAT MOVES:
//   · THE STORE, in one owner transaction (all or nothing): a new pin at the new
//     handle, a copy of the old one (same login and GitHub id, same `pinned` day);
//     the old pin kept, `retired` on the plan's town day and `renamed_to` the new
//     handle; and the one household's `residents` naming the new handle in the
//     old one's place. The other residents of the household and of the account
//     are not touched, and no key, scope or credential row is.
//   · THE TOWN, in one pen commit: the registry drain prints tools/households.json
//     and tools/github-ids.json from the store (the existing store → drain → pen
//     road); WHITE_PAGES/<old>/ moves to WHITE_PAGES/<new>/ whole; and the
//     card's `handle:` line names the new handle. Nothing else in the card, and
//     no letter, changes: a letter keeps the `from:` and `to:` it was sent under.
//
// WHAT DOES NOT, AND WHY BOTH NAMES STILL LEAD TO ONE RESIDENT: acts, room lines
// and their roots and ids, replies, position snapshots, the finished arrival,
// letters and envelopes, the journal and sealed stamp lines keep the name they
// were made under. The readers find the resident through the old pin's
// `renamed_to` (src/resident-rename.mjs § THE LENS): where they stand, what
// contains them, their circles and rooms, their admission, and their mail. The
// old name's public resident read stays the 404 CONTRACT.md promises a
// renamed-away pin; no redirect is added.
//
// OPENED LETTERS STAY, AND ARE READ THROUGH THE RENAME (POS-1991, POS-2024): the rows that say which letters the resident
// opened keep the old name and the household they were written for, unchanged. The unread count, opening a letter and the
// household's own letter door ask under every name the resident has held (src/unread-store.mjs § A RENAME MOVES NO OPENING).
//
// WHAT IT REFUSES, writing nothing: a handle holding any record kind the act does
// not move (marks, unfinished drafts and claims waiting for the settlement, things
// in their hands, events and RSVPs, harness bindings, pictures and likeness,
// media, notes, standing acts, key claims or a key scope naming it, an open
// arrival, mail still waiting in an outbox, any act kind but speech, walking,
// entering and a draft let go, and the rest, each named with its count); a new handle anything
// already holds; a retirement day on which a sealed line paid to the old name
// would turn unlawful (the dated-pay check, the Quay greeting among them); and a
// town printout that is behind the store anywhere else.
//
// A LETTER ON ITS WAY REFUSES TOO (POS-2243), from the resident or to them, wherever it waits: as a file in an outbox, or
// accepted at the door and still in the town log. The crossing judges a letter by the names that stand then, so one to the old
// name would be dropped and one from it written into a folder that has moved. Rename after the boat has gone; the refusal says
// how many wait and when it goes. A town log that cannot be read refuses: nobody can say then that none waits.
//
// RESUMABLE. The store renames before the commit, so a push that cannot land
// leaves the store renamed and the town as it was. The next dry run sees it (the
// old pin already `renamed_to` the new handle, the town not yet printed) and
// plans the publication alone; its `--apply --plan` finishes it, whatever stands
// in the store under the new name since. TWO THINGS STOP IT FOR A PERSON: mail
// sent from or delivered to the new name in between (both folders exist, and
// this act joins none), and a run that died with its files written and not
// committed (put the town copy back to its last commit, then dry-run again).

import { readFileSync, writeFileSync, existsSync, readdirSync, renameSync, statSync, realpathSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { loadRegistryRows, renameResidentInStore, RENAME_ROW_REFUSALS } from "../src/registry-store.mjs";
import { renderPublicRegistry } from "../src/registry-rows.mjs";
import { actsQuery } from "../src/world2-acts.mjs";
import { collectingDrain } from "../src/ceremony.mjs";
import { NOT_LANDED, penTransaction, penCommit } from "../src/write.mjs";
import { REGISTRY_PATH, PINS_PATH, isResidentHandle, isReservedHandle } from "../src/residency.mjs";
import { reservedHandleRefusal } from "../vendor/tools/reserved-handles.mjs";
import { importTownTool, isPinStop } from "../src/town-tool.mjs";
import { LEDGER_REL } from "../src/house-key.mjs";
import { datedPayLines, DATED_PAY_KINDS, planIdOf, canonicalJson } from "../src/resident-rename.mjs";
import { paperOnPool, paperworkPoolTypes } from "../src/paperwork.mjs";
import { pendingRows } from "../src/town-journal.mjs";
import { standingLetters } from "../src/letter-fold.mjs";
import { nextCrossingBlock } from "../src/crossings.mjs";
import { easternDate } from "./rekey-household.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

export const RENAME_REFUSALS = Object.freeze({
  NO_RECORD: { code: 503, defect: "the office cannot reach the town's record — nothing was written" },
  BAD_HANDLE: { code: 422, defect: "a handle is lowercase letters, digits and single hyphens" },
  SAME_HANDLE: { code: 422, defect: "--from and --to are the same handle" },
  RESERVED: { code: 409, defect: "--to is reserved: it names the town, a town office, the template, or wears a reserved prefix" },
  NO_PIN: { code: 404, defect: "--from names no pinned resident" },
  RENAMED_ELSEWHERE: { code: 409, defect: "--from is already retired or renamed, and not to --to" },
  DONE: { code: 409, defect: "--from is already renamed to --to and the town has printed it — nothing to do" },
  TAKEN: { code: 409, defect: "--to is not free: something already holds it" },
  NOT_HOUSED: { code: 409, defect: "--from is listed in no household, or in more than one" },
  UNSUPPORTED: { code: 409, defect: "--from holds something this act does not move — nothing was written" },
  PENDING_MAIL: { code: 409, defect: "mail from or to --from is still waiting in an outbox: the ferry would carry it to a name that has moved — nothing was written" },
  WAITING_LETTERS: { code: 409, defect: "letters from or to --from are accepted and have not sailed: the crossing would lose them under a name that has moved — nothing was written; rename after the boat" },
  LOG_UNREAD: { code: 503, defect: "the town log could not be read, so nobody can say whether a letter from or to --from is waiting — nothing was written" },
  DATED_PAY: { code: 409, defect: "a sealed line paid to --from would turn unlawful if the name retired today — nothing was written" },
  TOWN_SHAPE: { code: 409, defect: "the town's pages for --from are not the shape this act moves — a person reads them; nothing was written" },
  COLLATERAL: { code: 409, defect: "printing the registry would change more than this resident — the town's files are behind the store elsewhere; run the registry drain first" },
  PIN_STOP: { code: 503, defect: "the office's pinned town code does not match the clone, so the ledger cannot be read — nothing was written" },
  PLAN_REQUIRED: { code: 422, defect: "--apply runs a plan: pass --plan <id>, the id the dry run printed" },
  PLAN_CHANGED: { code: 409, defect: "the plan read now is not the plan given — the record moved since the dry run; nothing was written, run the dry run again" },
  STORE_CHANGED: RENAME_ROW_REFUSALS.CHANGED,
  STORE_BUSY: RENAME_ROW_REFUSALS.BUSY,
  NOT_OWNER: RENAME_ROW_REFUSALS.NOT_OWNER,
  DRAIN_REFUSED: { code: 409, defect: "the registry drain refused to print" },
});

const refuse = (r, detail = null) => Object.assign(new Error(r.defect), { code: r.code, defect: r.defect, detail });
const read = (clone, rel) => { try { return readFileSync(join(clone, rel), "utf8"); } catch { return null; } };
const gitOut = (clone, args) => execFileSync("git", ["-C", clone, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();

// ── THE FOOTPRINT: every record kind a handle holds ─────────────────────────
//
// Jetto's live read (POS-1894, 26 December) is the measure of what this act
// supports, by KIND, never by count: speech, one walk and one entry, the room
// lines they made, the ashore row, a finished arrival, position snapshots, the
// journal's entries and the refused acts. Each of those is history the act keeps
// and the readers find through the lens. Opened letters and decided claims are
// history too, kept as they are. Everything else a handle can hold is a current
// binding this act does not move, and refuses by name.
//
// Read as counts only (never a row's contents), through whichever queryable the
// caller holds: the office's pool for the dry run, the owner's client inside the
// store transaction for the recount. A table or column a store has not taken
// reads as nothing held, and is listed under `unread`.
//
// A PRIVATE DRAFT HAS NO ACT (POS-1991): it is a `claims` row alone (world-journal.mjs § privateDraftAct), so counting acts and
// marks missed it, and the rename left it under a name nobody can act as. It is refused, never carried: the store's guard lets
// nobody change whose a draft is (007 § claims_update_guard). The way out is to let it go first, and that writes one `withdraw`
// act. So `withdraw` is history this act keeps; whoever ever put a mark forward is still refused, by its row or its other acts.
//
// NAMED IN THE STORE AND NOT COUNTED, each read (POS-1991): who declared or invited a household, who filed a report about whom,
// a room's frozen `participants`, what others wrote (history, which no rename rewrites); and the town's index, stamp, escrow and
// World tables, which are printed again from the ledger, the pages and canon. STAMPS ARE HELD BY NAME in the ledger: this act
// moves none and does not refuse them.

/** The act kinds this act keeps as history: speech (voices, circles), departures (positions), passages (containment), each read through the lens; and a draft let go. */
export const SUPPORTED_ACTIONS = Object.freeze(["say", "walk", "land", "legacy:departure", "enter", "exit", "legacy:enter", "legacy:exit", "withdraw"]);

const HELD = Object.freeze([
  // [label, sql, kept] — kept: history this act keeps as it is; otherwise a binding it refuses
  ["durable_room_says", "SELECT count(*)::int AS n FROM durable_room_says WHERE handle = $1", true],
  ["ashore", "SELECT count(*)::int AS n FROM ashore WHERE handle = $1", true],
  ["arrival_entries.settled", "SELECT count(*)::int AS n FROM arrival_entries WHERE handle = $1 AND settled_at IS NOT NULL", true],
  ["position_snapshot_rows", "SELECT count(*)::int AS n FROM position_snapshot_rows WHERE handle = $1", true],
  ["office_town_journal", "SELECT count(*)::int AS n FROM office_town_journal WHERE handle = $1", true],
  ["refused_acts", "SELECT count(*)::int AS n FROM refused_acts WHERE handle = $1", true],
  ["claims.decided", "SELECT count(*)::int AS n FROM claims WHERE claimant = $1 AND status IN ('locked', 'refused', 'retracted')", true],
  ["letter_opens", "SELECT count(*)::int AS n FROM letter_opens WHERE handle = $1", true],
  ["claims.draft", "SELECT count(*)::int AS n FROM claims WHERE claimant = $1 AND status = 'draft'", false],
  ["claims.waiting", "SELECT count(*)::int AS n FROM claims WHERE claimant = $1 AND status NOT IN ('draft', 'locked', 'refused', 'retracted')", false],
  ["arrival_entries.open", "SELECT count(*)::int AS n FROM arrival_entries WHERE handle = $1 AND settled_at IS NULL", false],
  ["acts.filed_for_by_another", "SELECT count(*)::int AS n FROM acts WHERE for_handle = $1 AND actor IS DISTINCT FROM $1", false],
  ["acts.put_in_their_hands_by_another", "SELECT count(*)::int AS n FROM acts WHERE payload ->> 'holder' = $1 AND actor IS DISTINCT FROM $1", false],
  ["marks.owner", "SELECT count(*)::int AS n FROM marks WHERE owner = $1", false],
  ["events.host", "SELECT count(*)::int AS n FROM events WHERE host = $1", false],
  ["event_rsvps", "SELECT count(*)::int AS n FROM event_rsvps WHERE handle = $1", false],
  ["household_harnesses", "SELECT count(*)::int AS n FROM household_harnesses WHERE handle = $1", false],
  ["earpiece_wakes", "SELECT count(*)::int AS n FROM earpiece_wakes WHERE handle = $1", false],
  ["arrival_heard", "SELECT count(*)::int AS n FROM arrival_heard WHERE handle = $1", false],
  ["oauth_key_claims", "SELECT count(*)::int AS n FROM oauth_key_claims WHERE handle = $1", false],
  ["oauth_tokens.claimed_handle", "SELECT count(*)::int AS n FROM oauth_tokens WHERE claimed_handle = $1", false],
  ["oauth_tokens.handles", "SELECT count(*)::int AS n FROM oauth_tokens WHERE handles LIKE '%\"' || $1 || '\"%'", false],
  ["office_media", "SELECT count(*)::int AS n FROM office_media WHERE by_handle = $1", false],
  ["standing_acts", "SELECT count(*)::int AS n FROM standing_acts WHERE handle = $1", false],
  ["resident_notes", "SELECT count(*)::int AS n FROM resident_notes WHERE handle = $1", false],
  ["parcel_room_nonces", "SELECT count(*)::int AS n FROM parcel_room_nonces WHERE handle = $1", false],
  ["depictions", "SELECT count(*)::int AS n FROM depictions WHERE made_by = $1", false],
  ["depictions.of_them_by_another", "SELECT count(*)::int AS n FROM depictions WHERE subject = $1 AND made_by IS DISTINCT FROM $1", false],
  ["mail_blocks", "SELECT count(*)::int AS n FROM mail_blocks WHERE placed_by = $1 OR lifted_by = $1", false],
  ["reports", "SELECT count(*)::int AS n FROM reports WHERE filed_by = $1", false],
  ["letter_notes", "SELECT count(*)::int AS n FROM letter_notes WHERE marked_by = $1", false],
  ["households.home_images", "SELECT count(*)::int AS n FROM households WHERE home_images ? $1", false],
  ["households.likeness", "SELECT count(*)::int AS n FROM households WHERE (to_jsonb(households) ->> 'likeness') LIKE '%\"' || $1 || '\"%'", false],
]);

/** Every relation the footprint reads (each label names its table first); the store transaction holds them all while it recounts. */
export const FOOTPRINT_RELATIONS = Object.freeze([...new Set(["acts", ...HELD.map(([kind]) => kind.split(".")[0])])]);

const MISSING = new Set(["42P01", "42703"]);   // undefined_table, undefined_column: a store that has not taken that migration holds nothing there

/**
 * What `handle` holds, by kind: `{ kept: { <kind>: n }, refused: { <kind>: n }, unread: [<kind>] }`,
 * only the kinds with a count. `q.query(sql, params)` answers `{ rows }`.
 */
export async function readFootprint(q, handle) {
  const kept = {}, refused = {}, unread = [];
  const put = (kind, n, isKept) => { if (n > 0) (isKept ? kept : refused)[kind] = n; };
  const ask = async (kind, sql, isKept) => {
    try { put(kind, Number((await q.query(sql, [handle])).rows[0]?.n ?? 0), isKept); }
    catch (e) { if (MISSING.has(e?.code)) unread.push(kind); else throw e; }
  };
  try {
    for (const r of (await q.query("SELECT action, count(*)::int AS n FROM acts WHERE actor = $1 GROUP BY action ORDER BY action", [handle])).rows)
      put(`acts.${r.action}`, Number(r.n), SUPPORTED_ACTIONS.includes(r.action));
  } catch (e) { if (MISSING.has(e?.code)) unread.push("acts"); else throw e; }
  for (const [kind, sql, isKept] of HELD) await ask(kind, sql, isKept);
  return { kept, refused, unread };
}

/** The office's own pool as a queryable; a refusal when the office is not pointed at the record. */
export function storeQueryable(env = process.env) {
  return {
    async query(sql, params) {
      const rows = await actsQuery(sql, params, env);
      if (rows === null) throw refuse(RENAME_REFUSALS.NO_RECORD);
      return { rows };
    },
  };
}

/**
 * THE FOOTPRINT IS READ AS THE OWNER, IN A READ ONLY TRANSACTION. The office's own role cannot read every table a
 * handle can hold (`arrival_heard`, for one, is granted to its own writer alone), and a table that could not be read is
 * never "nothing held". So the dry run, too, reads the counts through the owner's connection (the same PG* env the real
 * run takes), inside `BEGIN READ ONLY`, which Postgres holds to no writes whatever the role, and rolls it back.
 * `fn(client)` answers; the client is closed.
 */
export async function readAsOwner(env = process.env, fn, { connect = ownerClient } = {}) {
  const client = await connect(env);
  try {
    await client.query("BEGIN READ ONLY");
    try { return await fn(client); } finally { await client.query("ROLLBACK").catch(() => {}); }
  } finally { try { await client.end(); } catch { /* closed either way */ } }
}

// ── THE TOWN, AS THE CLONE HOLDS IT ─────────────────────────────────────────

const frontmatterOf = (text) => /^(---\r?\n)([\s\S]*?)(\r?\n---)/.exec(String(text ?? ""));
/** The card's `handle:` value, read from its frontmatter, or null. */
export const cardHandleOf = (text) => { const fm = frontmatterOf(text); return fm ? (/^handle:[ \t]*(.*)$/m.exec(fm[2])?.[1]?.trim() ?? null) : null; };
/** The card with its frontmatter `handle:` line naming `to`, and nothing else changed. */
export function withCardHandle(text, to) {
  const fm = frontmatterOf(text);
  if (!fm) return null;
  const body = fm[2].replace(/^handle:[ \t]*.*$/m, `handle: ${to}`);
  return text.slice(0, fm.index) + fm[1] + body + fm[3] + text.slice(fm.index + fm[0].length);
}

/** Every file under `rel` in the clone's working tree, relative to the clone, sorted. */
function filesUnder(clone, rel) {
  const out = [];
  const walk = (r) => {
    for (const n of readdirSync(join(clone, r)).sort()) {
      const p = `${r}/${n}`;
      if (statSync(join(clone, p)).isDirectory()) walk(p); else out.push(p);
    }
  };
  if (existsSync(join(clone, rel))) walk(rel);
  return out;
}

/**
 * The letters waiting in any outbox that name `handle` as sender or recipient, as clone paths. A letter is what the ferry sweeps
 * (the town's tools/ferry.mjs § listOutboxItems): a `.md` file, or a folder named `letter-…`. Nothing else in an outbox is mail:
 * every outbox holds a `.gitkeep`, and it moves with its folder (POS-2243).
 */
export function pendingMail(clone, handle) {
  const out = [];
  const wp = join(clone, "WHITE_PAGES");
  let dirs = [];
  try { dirs = readdirSync(wp); } catch { return out; }
  const names = (text) => {
    const fm = frontmatterOf(text);
    if (!fm) return false;
    const field = (k) => (new RegExp(`^${k}:[ \\t]*(.*)$`, "m").exec(fm[2])?.[1] ?? "").split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    return field("from").includes(handle) || field("to").includes(handle);
  };
  for (const d of dirs.sort()) {
    const box = `WHITE_PAGES/${d}/outbox`;
    let letters;
    try { letters = readdirSync(join(clone, box)); } catch { continue; }
    for (const n of letters.sort()) {
      const p = `${box}/${n}`;
      const st = statSync(join(clone, p));
      if (!(st.isDirectory() ? n.startsWith("letter-") : n.endsWith(".md"))) continue;
      const text = st.isDirectory() ? read(clone, `${p}/letter.md`) : read(clone, p);
      if (d === handle || names(text)) out.push(p);
    }
  }
  return out;
}

/**
 * The letters accepted at the door that have not sailed, from `handle` and to them: `{ from: n, to: n }`. Read from the store's
 * town log as the crossing reads it: its pending rows (town-journal.mjs § pendingRows) through the one fold of what will sail
 * (letter-fold.mjs § standingLetters), so a withdrawn letter does not count. `client` is the owner's, inside a transaction.
 * (The log is the store's: an office that still keeps it in a file is a suite's or a dev's, and this act needs the store.)
 */
export async function waitingLetters(client, handle) {
  const { default: pg } = await import("pg");
  const types = paperworkPoolTypes(pg); // a row's seq as a number, as the office's own paper reads it: the fold matches on it
  const log = paperOnPool({ query: (text, values) => client.query({ text, values, types }) }, { readOnly: true });
  let letters;
  try { letters = standingLetters(await pendingRows(log)); }
  catch (e) { throw refuse(RENAME_REFUSALS.LOG_UNREAD, String(e?.message ?? e).split("\n")[0]); }
  const sent = letters.filter((l) => l.handle === handle).length;
  return { from: sent, to: letters.filter((l) => l.handle !== handle && l.payload?.args?.to === handle).length };
}

/** Refuse while any letter waits: how many, and when the next boat goes. */
function refuseWaiting(waiting, handle, now = Date.now()) {
  const n = waiting.from + waiting.to;
  if (!n) return;
  const boat = nextCrossingBlock(now);
  throw refuse(RENAME_REFUSALS.WAITING_LETTERS,
    forYou(`${n} letter${n === 1 ? " waits" : "s wait"} (from ${handle}: ${waiting.from}, to ${handle}: ${waiting.to}). The next boat goes at ${boat.at}, in ${boat.minutes_away} minute${boat.minutes_away === 1 ? "" : "s"}`));
}

/** The pinned town classifier (census-fold.mjs § classifyEntry), checked against the clone; a pin stop refuses. */
export async function pinnedClassifier(clone) {
  try {
    const { classifyEntry } = await importTownTool(clone, "census-fold.mjs");
    return classifyEntry;
  } catch (e) {
    if (isPinStop(e)) throw refuse(RENAME_REFUSALS.PIN_STOP, e.message);
    throw e;
  }
}

// ── THE PLAN ────────────────────────────────────────────────────────────────

const pinOf = (row) => row && ({
  login: row.login, gh_id: Number(row.gh_id), pinned: row.pinned ?? null, renamed: row.renamed ?? null,
  note: row.note ?? null, retired: row.retired ?? null, renamed_to: row.renamed_to ?? null,
});
const empty = (fp) => !Object.keys(fp.kept).length && !Object.keys(fp.refused).length;
const listed = (counts) => Object.entries(counts).map(([k, n]) => `${k}: ${n}`).join(", ");
/** A refusal's counts are the operator's: some of what they count is private to a household, and a rename is answered by public letter. */
const FOR_YOU = "for you alone, not for a letter";
const forYou = (text) => `${FOR_YOU}: ${text}`;

/**
 * What stands in the way: the counts for the operator alone, then words for the resident. A rename is asked for by letter, and a
 * letter is public, so the words name no draft and no number, and no other kind of record that is private to a household.
 * THE WAY OUT IS OFFERED ONLY WHERE IT LEADS SOMEWHERE: with anything else in the way too, letting the drafts go would cost the
 * resident their drafts and change nothing (the review of office #1747), so then they are told to keep them.
 */
export function inTheWay(refused) {
  const drafts = "claims.draft" in refused, waiting = "claims.waiting" in refused;
  if (!drafts && !waiting) return forYou(listed(refused));
  const told = draftsAlone(refused)
    ? "the rename would leave your unfinished drafts under the old name, where nobody could put them forward. To go ahead, keep their words, let each one go, and leave it again after the rename: "
      + "household { read: \"marks\" } lists them, and world { do: \"withdraw\", args: { mark: \"<its id>\" } } lets one go. That puts its id on the public record, not its words"
    : `this rename can't be done yet: ${waiting ? "you have a mark waiting for the settlement, and we can't rename a resident who has put a mark forward" : "your name holds other things that a rename can't move"}${drafts ? ". Keep your unfinished drafts: letting them go would not change this" : ""}`;
  return `${forYou(listed(refused))}. To tell the resident: "${told}."`;
}
const draftsAlone = (refused) => "claims.draft" in refused && Object.keys(refused).length === 1;

/**
 * The plan, decided from the store's rows, the two footprints, the letters that
 * wait in the town log and the clone as they stand. Reads only; throws a named
 * refusal. `classify` is the pinned town classifier for the ledger's dated-pay
 * lines.
 */
export function planRename({ from, to, rows, footprint, footprintTo, waiting, clone, date, classify }) {
  if (!isResidentHandle(from) || !isResidentHandle(to)) throw refuse(RENAME_REFUSALS.BAD_HANDLE, `${from} → ${to}`);
  if (from === to) throw refuse(RENAME_REFUSALS.SAME_HANDLE, from);
  const prefix = reservedHandleRefusal(to);
  if (isReservedHandle(to) || prefix) throw refuse(RENAME_REFUSALS.RESERVED, prefix ?? to);

  const pins = new Map((rows.pins ?? []).map((p) => [p.handle, p]));
  const src = pins.get(from);
  if (!src) throw refuse(RENAME_REFUSALS.NO_PIN, from);
  const holding = (h) => (rows.households ?? []).filter((r) => (r.residents ?? []).includes(h));

  // RESUMING, decided from the store alone: the old pin already renamed to --to, the new pin standing, the house holding it.
  const storeDone = src.renamed_to === to && pins.has(to) && holding(to).length === 1 && !holding(from).length;
  if ((src.retired != null || src.renamed_to != null) && !storeDone) throw refuse(RENAME_REFUSALS.RENAMED_ELSEWHERE, `${from}: retired ${src.retired ?? "-"}, renamed_to ${src.renamed_to ?? "-"}`);

  // THE NEW HANDLE IS FREE: no pin, no household, no record of any kind, no page in the town. RESUMING, the new name is already
  // the resident's own, so what stands in the store under it since is where it belongs and never keeps the town from being finished.
  // (A letter in the new name's folder does: § THE TOWN'S PAGES refuses two folders, and a person joins them.)
  if (!storeDone) {
    if (pins.has(to)) throw refuse(RENAME_REFUSALS.TAKEN, `a pin stands at ${to}`);
    if (holding(to).length) throw refuse(RENAME_REFUSALS.TAKEN, `${to} is listed in ${holding(to).map((r) => r.slug).join(", ")}`);
    if (!empty(footprintTo)) throw refuse(RENAME_REFUSALS.TAKEN, forYou(`${to} already holds ${listed({ ...footprintTo.kept, ...footprintTo.refused })}`));
  }
  for (const rel of [`HARBOR/berths/${to}.md`]) if (existsSync(join(clone, rel))) throw refuse(RENAME_REFUSALS.TAKEN, `the town has ${rel}`);

  const house = storeDone ? holding(to) : holding(from);
  if (house.length !== 1) throw refuse(RENAME_REFUSALS.NOT_HOUSED, `${from} is in ${house.map((r) => r.slug).join(", ") || "no household"}`);
  const [hh] = house;

  // WHAT THE RESIDENT HOLDS: history the act keeps, or a binding it refuses. DRAFTS ALONE are said last, after every other check
  // below: their words tell the resident to go ahead and let the drafts go, which is true only when nothing else is in the way.
  if (Object.keys(footprint.refused).length && !draftsAlone(footprint.refused)) throw refuse(RENAME_REFUSALS.UNSUPPORTED, inTheWay(footprint.refused));
  const pending = pendingMail(clone, from);
  if (pending.length) throw refuse(RENAME_REFUSALS.PENDING_MAIL, pending.slice(0, 5).join(", ") + (pending.length > 5 ? `, +${pending.length - 5} more` : ""));
  refuseWaiting(waiting, from);

  // THE DATED-PAY CHECK (the Quay case among it): the old pin retires on `date`, and no sealed line paid to it on or after that day may exist.
  const retireOn = storeDone ? src.retired : date;
  const paid = datedPayLines(read(clone, LEDGER_REL), from, retireOn, { classify });
  if (!storeDone && paid.lines.length)
    throw refuse(RENAME_REFUSALS.DATED_PAY, `${paid.lines.map((l) => `line ${l.line}: ${l.kind} paid ${l.date}${l.day ? ` for the greeting of ${l.day}` : ""}`).join("; ")} — the first lawful day to retire ${from} is ${paid.earliest}`);

  // THE TOWN'S PAGES: the directory moves whole, and only the card's `handle:` line changes.
  const oldDir = `WHITE_PAGES/${from}`, newDir = `WHITE_PAGES/${to}`;
  const oldThere = existsSync(join(clone, oldDir)), newThere = existsSync(join(clone, newDir));
  const printedPins = JSON.parse(read(clone, PINS_PATH) ?? "{}");
  const published = !oldThere && newThere && printedPins[from]?.renamed_to === to && printedPins[to] != null;
  // printed on disk is not published: a run that died before its commit leaves the same files, so the last commit is asked
  if (storeDone && published && !committedRename(clone, from, to))
    throw refuse(RENAME_REFUSALS.TOWN_SHAPE, "an earlier run wrote the rename's files here and stopped before its commit: put the town copy back to its last commit, then run the dry run again");
  if (storeDone && published) throw refuse(RENAME_REFUSALS.DONE, `${from} → ${to}, retired ${src.retired}`);
  if (oldThere && newThere) throw refuse(RENAME_REFUSALS.TOWN_SHAPE, `both ${oldDir}/ and ${newDir}/ exist`);
  if (!oldThere) throw refuse(RENAME_REFUSALS.TOWN_SHAPE, newThere ? `${newDir}/ exists and ${oldDir}/ does not, while the printed pins do not show the rename` : `no ${oldDir}/ in the town`);
  const card = read(clone, `${oldDir}/ADDRESS.md`);
  const said = cardHandleOf(card);
  if (said !== from) throw refuse(RENAME_REFUSALS.TOWN_SHAPE, `${oldDir}/ADDRESS.md says handle: ${said ?? "(none)"}`);
  const files = filesUnder(clone, oldDir);

  // THE ROWS AS THEY WILL STAND, and COLLATERAL (move-resident's rule): the drain may print a change to this resident alone.
  const residentsAfter = (hh.residents ?? []).map((h) => (h === from ? to : h));
  const after = storeDone ? rows : {
    ...rows,
    households: rows.households.map((r) => (r.slug === hh.slug ? { ...r, residents: residentsAfter } : r)),
    pins: [...rows.pins.map((p) => (p.handle === from ? { ...p, retired: date, renamed_to: to } : p)),
      { ...src, handle: to, retired: null, renamed_to: null }].sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0)),
  };
  const printed = renderPublicRegistry(after);
  const filesHouses = JSON.parse(read(clone, REGISTRY_PATH) ?? "{}").households ?? {};
  const printedHouses = JSON.parse(printed.households).households ?? {};
  const printedPinsAfter = JSON.parse(printed.pins);
  const moved = [];
  for (const k of new Set([...Object.keys(filesHouses), ...Object.keys(printedHouses)]))
    if (k !== hh.slug && JSON.stringify(filesHouses[k]) !== JSON.stringify(printedHouses[k])) moved.push(k);
  // (a register path read and named here, never written: the drain is the registers' one writer, test/registry-no-file-writer.test.mjs)
  for (const k of new Set([...Object.keys(printedPins), ...Object.keys(printedPinsAfter)])) {
    const behind = `${PINS_PATH}: ${k}`;
    if (k !== from && k !== to && JSON.stringify(printedPins[k]) !== JSON.stringify(printedPinsAfter[k])) moved.push(behind);
  }
  if (moved.length) throw refuse(RENAME_REFUSALS.COLLATERAL, moved.slice(0, 8).join(", ") + (moved.length > 8 ? `, +${moved.length - 8} more` : ""));

  if (draftsAlone(footprint.refused)) throw refuse(RENAME_REFUSALS.UNSUPPORTED, inTheWay(footprint.refused));

  const pinAfter = pinOf(after.pins.find((p) => p.handle === from));
  const plan = {
    act: "rename-resident",
    from, to, date: retireOn, resume: storeDone,
    store: storeDone ? null : {
      pins: { [from]: { before: pinOf(src), after: pinAfter }, [to]: { before: null, after: pinOf({ ...src, retired: null, renamed_to: null }) } },
      household: { slug: hh.slug, residents: { before: hh.residents ?? [], after: residentsAfter } },
    },
    holds: { kept: footprint.kept, unread: footprint.unread },
    dated_pay: { kinds: DATED_PAY_KINDS, paid_before: paid.earliest ? `every such line to ${from} is dated before ${paid.earliest}` : `no such line names ${from}`, earliest: paid.earliest },
    town: {
      move: { from: oldDir, to: newDir, files: files.length, digest: gitBlobDigest(clone, files) },
      card: { path: `${newDir}/ADDRESS.md`, handle: { before: from, after: to } },
      registry: { household: hh.slug, before: filesHouses[hh.slug] ?? null, after: printedHouses[hh.slug] ?? null },
      pins: { [from]: { before: printedPins[from] ?? null, after: printedPinsAfter[from] ?? null }, [to]: { before: printedPins[to] ?? null, after: printedPinsAfter[to] ?? null } },
    },
  };
  return { ...plan, id: planIdOf(plan) };
}

/** Whether the clone's last commit holds the rename: its printed pins name the new handle for the old one. */
function committedRename(clone, from, to) {
  try { return JSON.parse(gitOut(clone, ["show", `HEAD:${PINS_PATH}`]))[from]?.renamed_to === to; } catch { return false; }
}

/** One digest over the files' contents as they stand in the working tree (git's blob ids, in path order). */
function gitBlobDigest(clone, files) {
  if (!files.length) return null;
  const ids = execFileSync("git", ["-C", clone, "hash-object", "--stdin-paths"], { input: files.join("\n") + "\n", encoding: "utf8" }).trim().split("\n");
  const listing = files.map((f, i) => `${ids[i]} ${f}`).join("\n") + "\n";
  return execFileSync("git", ["-C", clone, "hash-object", "--stdin"], { input: listing, encoding: "utf8" }).trim();
}

// ── THE ACT ─────────────────────────────────────────────────────────────────

/**
 * Plan, and unless `dryRun`, do it: the owner's store transaction, then the
 * printed registers, the moved pages and the card's handle line in one pen
 * commit. A dry run returns the plan and calls no writer. `owner`, `write`,
 * `drainWith`, `commit` and `queryable` are injected in test.
 */
export async function renameResident({ from, to, clone, env = process.env, date = easternDate(), dryRun = true, planId = null,
  owner = ownerClient, reader = ownerClient, write = renameResidentInStore, drainWith = collectingDrain, commit = penCommit } = {}) {
  const rows = await loadRegistryRows(env);
  if (rows === null) throw refuse(RENAME_REFUSALS.NO_RECORD);
  const [waiting, footprint, footprintTo] = await readAsOwner(env, async (c) => [await waitingLetters(c, from), await readFootprint(c, from), await readFootprint(c, to)], { connect: reader });
  const classify = await pinnedClassifier(clone);
  const plan = planRename({ from, to, rows, footprint, footprintTo, waiting, clone, date, classify });
  if (dryRun) return { dryRun: true, plan };
  if (!planId) throw refuse(RENAME_REFUSALS.PLAN_REQUIRED);
  if (planId !== plan.id) throw refuse(RENAME_REFUSALS.PLAN_CHANGED, `given ${planId}, read now ${plan.id}`);

  if (!plan.resume) {
    const client = await owner(env);
    try {
      await write(client, {
        from, to, date: plan.date, pin: plan.store.pins[from].before, household: { slug: plan.store.household.slug, residents: plan.store.household.residents.before },
        lock: FOOTPRINT_RELATIONS,
        // THE RECOUNT, in the same transaction and under that lock: the footprint exactly as planned, and --to still holding nothing.
        // And no letter accepted since the plan: the log is one of the tables held, so none can come in before this commits.
        recheck: async (c) => {
          refuseWaiting(await waitingLetters(c, from), from);
          const now = await readFootprint(c, from);
          if (Object.keys(now.refused).length) return forYou(`${from} now holds ${listed(now.refused)}`);
          if (canonicalJson(now.kept) !== canonicalJson(plan.holds.kept)) return forYou(`${from} held ${listed(plan.holds.kept)} at the plan and holds ${listed(now.kept)} now`);
          const toNow = await readFootprint(c, to);
          return empty(toNow) ? null : forYou(`${to} now holds ${listed({ ...toNow.kept, ...toNow.refused })}`);
        },
      });
    } finally { try { await client.end(); } catch { /* a client that will not close still committed or rolled back */ } }
  }

  // THE TOWN, in one pen commit: the pages move, the card names the new handle, and the drain prints the registers from the store.
  const oldDir = plan.town.move.from, newDir = plan.town.move.to;
  renameSync(join(clone, oldDir), join(clone, newDir));
  const cardPath = join(clone, plan.town.card.path);
  writeFileSync(cardPath, withCardHandle(readFileSync(cardPath, "utf8"), to));
  const { drain, paths: printed } = drainWith({ clone, env });
  const drained = await drain({ note: `POS-1908: ${from} renamed ${to}` });
  if (drained?.refused) throw refuse(RENAME_REFUSALS.DRAIN_REFUSED, drained.refused);
  const paths = [join(clone, oldDir), join(clone, newDir), ...printed];
  let sha;
  try {
    sha = await commit(clone, paths,
      `registry: rename ${from} → ${to} — the old handle kept as retired ${plan.date}, the account unchanged (via postmark-office, rename-resident, POS-1908)`);
  } catch (e) {
    if (e?.pen !== NOT_LANDED) throw e;
    throw Object.assign(new Error(e.defect ?? "the town commit did not land"), { code: e.code ?? 503, defect: e.defect ?? "the town commit did not land",
      detail: plan.resume ? "nothing in the town changed; run the dry run and --apply again" : "the store is renamed and the town is not: run the dry run again, and --apply its plan to publish" });
  }
  return { dryRun: false, plan, commit: sha };
}

/** The owner's client, from the PG* env the owner's tools take (`w2_pgenv world2_owner …`). */
export async function ownerClient() {
  const { default: pg } = await import("pg");
  const client = new pg.Client();
  await client.connect();
  return client;
}

// ── THE COMMAND ─────────────────────────────────────────────────────────────

const arg = (name, argv) => { const i = argv.indexOf(name); return i === -1 ? null : argv[i + 1]; };

/** What the plan touches, every row and file, in plain lines, ending with the plan id. */
export function describe(plan, { dryRun }) {
  const out = [];
  out.push(`${dryRun ? "DRY RUN — nothing written." : "RENAMED."}${plan.resume ? " (resuming: the store was already renamed; the town is published now)" : ""}`);
  out.push(`resident: ${plan.from} → ${plan.to}  ·  the old handle retires on ${plan.date} (the town's day)`);
  if (plan.store) {
    const { pins, household } = plan.store;
    out.push("store (one transaction, as world2_owner):");
    out.push(`  INSERT household_pins ${plan.to}: ${JSON.stringify(pins[plan.to].after)}`);
    out.push(`  UPDATE household_pins ${plan.from}: retired ${pins[plan.from].before.retired ?? "null"} -> ${pins[plan.from].after.retired}, renamed_to ${pins[plan.from].before.renamed_to ?? "null"} -> ${pins[plan.from].after.renamed_to}`);
    out.push(`  UPDATE households ${household.slug}: residents ${JSON.stringify(household.residents.before)} -> ${JSON.stringify(household.residents.after)}`);
    out.push("  no other row: the account, its keys and the household's other residents are untouched");
  } else out.push("store: no change (already renamed)");
  out.push(`kept as history (${FOR_YOU}): ${Object.keys(plan.holds.kept).length ? Object.entries(plan.holds.kept).map(([k, n]) => `${k} ${n}`).join(", ") : "nothing"}`);
  if (plan.holds.unread.length) out.push(`  (this store has no ${plan.holds.unread.join(", ")}: nothing held there)`);
  out.push(`dated pay (${plan.dated_pay.kinds.join(", ")}): ${plan.dated_pay.paid_before}`);
  out.push("town files (one pen commit):");
  out.push(`  ${plan.town.move.from}/ -> ${plan.town.move.to}/ (${plan.town.move.files} file(s), moved whole)`);
  out.push(`  ${plan.town.card.path}: handle: ${plan.town.card.handle.before} -> ${plan.town.card.handle.after}`);
  // the drain writes the registers; these lines only say what it will print (test/registry-no-file-writer.test.mjs)
  const registryText = `  ${REGISTRY_PATH}: ${plan.town.registry.household} residents ${JSON.stringify(plan.town.registry.before?.residents ?? null)} -> ${JSON.stringify(plan.town.registry.after?.residents ?? null)}`;
  const pinsTexts = [plan.from, plan.to].map((h) => `  ${PINS_PATH}: ${h} ${JSON.stringify(plan.town.pins[h].before)} -> ${JSON.stringify(plan.town.pins[h].after)}`);
  out.push(registryText, ...pinsTexts);
  out.push("not changed: any act, room line, reply, snapshot, letter or envelope, the journal, any stamp line; no welcome, admission or mint.");
  out.push(`plan: ${plan.id}`);
  if (dryRun) out.push(`to run exactly this plan: node tools/rename-resident.mjs --from ${plan.from} --to ${plan.to} --apply --plan ${plan.id}`);
  return out.join("\n");
}

export async function main(argv = process.argv.slice(2), { env = process.env, log = console.log, err = console.error, act = renameResident } = {}) {
  const from = arg("--from", argv), to = arg("--to", argv);
  const apply = argv.includes("--apply");
  const json = argv.includes("--json");
  const planId = arg("--plan", argv);
  if (!from || !to) { err("rename-resident: --from <old> --to <new> are required ([--apply --plan <id>] [--json])"); return 2; }
  const clone = env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");
  try {
    const out = await penTransaction(clone, async () => {
      if (apply && env.TOWN_PUSH === "1") execFileSync("git", ["-C", clone, "pull", "--rebase", "-q"], { encoding: "utf8" });
      try { return await act({ from, to, clone, env, dryRun: !apply, planId }); }
      catch (e) {
        if (typeof e?.code !== "number") throw e;
        return { error: { code: e.code, defect: e.defect ?? String(e.message), detail: e.detail ?? null } };
      }
    });
    if (out?.error) {
      if (json) log(JSON.stringify({ refused: out.error }));
      err(`rename-resident: REFUSED — ${out.error.defect}${out.error.detail ? ` (${out.error.detail})` : ""}`);
      return 1;
    }
    if (json) {
      log(JSON.stringify({ dry_run: out.dryRun, plan_id: out.plan.id, plan: out.plan, commit: out.commit ?? null }));
      err(FOR_YOU);
    } else {
      log(describe(out.plan, out));
      if (out.commit) log(`commit: ${out.commit}`);
    }
    return 0;
  } catch (e) {
    err(`rename-resident: tripped — ${String(e?.stack ?? e).slice(0, 600)}`);
    return 1;
  }
}

// ── entry guard ── the realpath compare (test/cli-guard.test.mjs spawns it both ways)
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) process.exit(await main());
