// events-store.mjs — THE CALENDAR'S PEN AND ITS READ (POS-207, POS-208).
//
// The rules are src/events.mjs's, pure. This file is where they meet the
// record: the queries, the transaction, the four household acts, the town's
// post / amend / close / advance for class "event" (POS-288), class "quest"
// (POS-294, the town's own posts; its rules are quests.mjs's) and class "bug"
// (Posts phase 2; its rules are bugs.mjs's), and the calendar read.
//
// ── ONE ACT, ONE TRANSACTION (the pen's R1, src/world2-pen.mjs) ─────────────
//
// Every write here is ONE `officeWrite` transaction: the store is read for
// what the act needs to know (the mark, the event), the act is inserted
// through the pen's own `insertAct`, and the row `applyPostAct` derives from
// that act is written to `posts` or `responses` on the same client. An
// announcement (POS-227) is the one act with no projection row: it is read back
// from `acts` itself (§ announcementsOf). A
// refusal thrown inside rolls the whole thing back, so a refused act leaves the
// acts count exactly where it was.
//
// The one thing done OUTSIDE a transaction is the webhook challenge (POS-208):
// a network call of up to ten seconds does not hold a transaction open. The
// event is read first, the challenge runs, and the write re-reads the event
// before it commits, so an event cancelled during the challenge is refused.
//
// ── THE REFUSAL, AND THE OTHER REFUSAL ──────────────────────────────────────
//
// A rule's refusal (`{ code, defect, hint }`, events.mjs § refuse) passes
// through as itself. Anything else that goes wrong reaching or committing the
// record is the pen's ruled sentence — "the office's record cannot be reached
// — nothing was written, and nothing was lost" — as a 503, never a degrade
// (world2-pen.mjs § THE REFUSAL, D2).

import { penFor, insertAct, PenUnreachableError } from "./world2-pen.mjs";
import { PEN_CALLERS } from "./pen-caller-labels.mjs";
const { officeRead, officeWrite } = penFor(PEN_CALLERS.events); // POS-1697: this module's pen borrows say whose they are
import { LANDED_UNRECORDED, unrecordedOf } from "./stamp-lines.mjs"; // POS-1309: a staked event's landing, the one window
import { householdKeyFor } from "./world2-claims.mjs";
import { holdsHand } from "./named-hand.mjs";
import { sessionKeysVia } from "./household-deriver.mjs";
import { currentCrossing } from "./crossings.mjs";
import { rungWords } from "./post-words.mjs";
import { apiUrl } from "./public-base.mjs";
import { wakesNote, earpieceEnabled, PEN_HANDLE } from "./earpiece.mjs";
import { WORLD_ANCHOR } from "./world-journal.mjs";
import {
  QUEST_CLASS, QUEST_AUTHOR, STATE_OPEN, STATE_CLOSED, questPostId, questEntries, judgeQuestEntry, judgeQuestHand,
  QUEST_NO_AMEND, QUEST_NO_ADVANCE,
} from "./quests.mjs";
import {
  BUG_CLASS, BUG_FIELDS, BUG_FINISHED, BUG_LADDER, BUG_STAGES, BUG_HANDS, STATE_REPORTED, stageAmount,
  judgeBugText, judgeBugHand, judgeHandleField, judgeAdvance, judgeReveal, REVEAL_CANDIDATES, BUG_NO_STAKE, BUG_NO_CLOSE,
  RECREDIT_HANDS, FORCE_HANDS, judgeRecreditFields, judgeRecredit, judgeSkip,
} from "./bugs.mjs";
import { githubAuthorOf, judgeEarnedCreditVia, ownWordsReceipt } from "./bug-credit.mjs";
import { stageProofOf } from "./bug-stage-guard.mjs";
import { ideaPostsOn } from "./ideas.mjs";
import { REPORT_CLASS, REPORT_ID_RE, REPORT_NO_AMEND, REPORT_NO_CLOSE } from "./reports.mjs"; // POS-757: a report is amended and closed by no one
import { INVITE_CLASS, INVITE_ID_RE } from "./invite-pay.mjs"; // POS-816: an invitation's payout is held, lifted or cancelled by the hands' advance
import { BALLOT_CLASS, topicOfPost } from "./ballots.mjs"; // POS-983: a ballot is put up and carried by the town's hands (ballot-acts.mjs)
import {
  EVENT_CLASS, ACT_POST, ACT_AMEND_POST, ACT_CLOSE, ACT_COMPLETE, ACT_ADVANCE, ACT_REVEAL, ACT_RECREDIT, ACT_SKIP, ACT_RSVP, ACT_WITHDRAW_RSVP, ACT_ANNOUNCE, ENDED_LIST_DAYS,
  STATE_CANCELLED, RESPONSE_RSVP, RESPONSE_STANDING,
  BUDGET_DEFAULT, BUDGET_MAX, FELL_BACK_NO_ECHO, SECRET_BYTES, SECRET_NOTE, HARNESS_REUSED_NOTE,
  refuse, mintEventId, judgeInterval, judgePlaceShape, refuseBareOrigin, placeFromMarkRow, anchorForPlace,
  judgeText, judgeRsvp, judgeRsvpWithdraw, withdrawReceipt, challengeWebhook, harnessPlan, applyPostAct, responseKey, eventView, calendarFrom, slugFromTitle,
  judgeAnnouncement, announceMax, ANNOUNCE_MAX_ENV, TIME_FIELDS, scheduleNoticeText, rsvpPreferenceCounts, rsvpPreferenceLine,
  cancellationNoticeText,
  KEEP_ALL_SPARKS, judgeKeepAllSparks, keepsAllSparks,
} from "./events.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { eventEvidenceInputs, composeEventEvidence, presentParticipants, eventSparksOf, eventSparkIds, eventGalleryOf, sparkNoteOf, hostingStakeNote, sparkTextRefusal } from "./event-sparks.mjs";
import { speakerBook } from "./speaker-line.mjs"; // POS-1217: a human's public presentation, the book a conversation's lines are said over
import { faultLogged } from "./fault-words.mjs"; // POS-1035: an event's window, room and who came; its stake

/**
 * The settlements this office has published (ms), where a conversation splits — world.mjs's one reader of them, asked lazily so
 * this module never boots the world to read a calendar; a read that cannot get them groups the window as one settlement and says so.
 */
async function publishedSettlements() {
  // POS-1203: the HISTORICAL source, every published settlement (hearing.recorded()), not the ear's newest sixty: an event read is the record's, and an
  // ongoing season older than the ear must not lose its rooms (and so its gallery) while it is still on
  const { settlementsRecorded } = await import("./world.mjs");
  return settlementsRecorded();
}

/** How many ended events one page of the lasting list carries (POS-1035, calls 13 and 25). */
export const PAST_PAGE = 40;

/**
 * THE LASTING EVENT LIST (POS-1035; calls 13, 25): every ended event the record holds, newest end first, paged — past the
 * calendar's seven days, so the site's list of past events can reach them all. The recent calendar is unchanged and stays short.
 * `before` is the `next.before` of the page before (the last event's `ends`); events tied on that instant ride the same page.
 */
async function pastEvents(client, fields, now) {
  const raw = fields?.before;
  const before = raw == null || raw === "" ? now : Date.parse(String(raw));
  if (!Number.isFinite(before)) throw refuse(422, `"${raw}" is not a cursor`, "before: the `next.before` the previous page gave you (an ISO instant)");
  const { rows } = await client.query(
    `SELECT ${POST_COLUMNS} FROM posts WHERE class = $1 AND ends < $2 AND ends <= $3 ORDER BY ends DESC, id LIMIT $4`,
    [EVENT_CLASS, new Date(before).toISOString(), new Date(now).toISOString(), PAST_PAGE + 1]);
  let page = rows.map(rowOf);
  let more = page.length > PAST_PAGE;
  if (more) {
    page = page.slice(0, PAST_PAGE);
    const lastEnds = page.at(-1).ends;
    // keep every event tied on the cut instant, so a cursor never skips one
    const { rows: tied } = await client.query(
      `SELECT ${POST_COLUMNS} FROM posts WHERE class = $1 AND ends = $2 AND NOT (id = ANY($3)) ORDER BY id`,
      [EVENT_CLASS, lastEnds, page.map((r) => r.id)]);
    page = [...page, ...tied.map(rowOf)];
    const { rows: [{ n }] } = await client.query("SELECT count(*)::int AS n FROM posts WHERE class = $1 AND ends < $2", [EVENT_CLASS, new Date(lastEnds).toISOString()]);
    more = n > 0;
  }
  const byEvent = new Map();
  if (page.length) {
    const { rows: rs } = await client.query(
      "SELECT post, handle FROM responses WHERE post = ANY($1) AND kind = $2 AND state = $3 ORDER BY post, handle", [page.map((r) => r.id), RESPONSE_RSVP, RESPONSE_STANDING]);
    for (const r of rs) byEvent.set(r.post, [...(byEvent.get(r.post) ?? []), r.handle]);
  }
  return {
    as_of: new Date(now).toISOString(),
    past: page.map((r) => eventView(r, byEvent.get(r.id) ?? [], now, [])),
    next: more ? { past: true, before: new Date(page.at(-1).ends).toISOString() } : null,
    note: "every ended event, newest end first; open one with { event: \"<host>/<slug>\" } for its window, its room and who came",
  };
}

// THE TABLES ARE `posts` AND `responses` since 028 (POS-288): the calendar's
// tables, generalized in place, with events their first class. The old names
// are read-only views for the readers that have not moved (the earpiece, the
// pinned board); nothing here reads or writes them.
export const POST_COLUMNS = "id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act";
const READ_HINT = (id) => `town { read: "calendar", args: { event: "${id}" } } — or GET ${apiUrl(`/calendar/${id}`)}`;
const POST_READ_HINT = (id) => `town { read: "event", args: { post: "${id}" } } — or GET ${apiUrl(`/calendar/${id}`)}`;

const isRefusal = (e) => e && typeof e.code === "number" && typeof e.defect === "string";

/**
 * Run one transaction; a rule's refusal is itself, anything else is the pen's
 * 503. `household` declares the acting household's spelling set first
 * (`officeWrite` § R1), which is what 026's row policy on `household_harnesses`
 * compares against: without it the resident's own harness row is invisible and
 * unwritable. The 503 is the pen's FIXED sentence, never the driver's message,
 * so no column value (a secret on a failing row) can ride an error out.
 */
async function write(fn, env, household = null) {
  try {
    return await officeWrite(fn, { env, household });
  } catch (e) {
    if (isRefusal(e)) throw e;
    if (e?.name === "LateCrossingError") throw refuse(409, e.message, "the act was stamped for a candle the record will not take; nothing was written");
    const pen = new PenUnreachableError(e);
    throw refuse(503, pen.message,
      "this door's pen is the office's record; when it cannot be reached the door refuses rather than writing anywhere else — the act is safe to try again");
  }
}

const unread = (e) => refuse(503, "the calendar lives in the office's record, and the record cannot be read",
  "nothing is wrong with your call — ask again shortly", { cause: String(e?.message ?? e).slice(0, 160) });

async function read(fn, env) {
  try {
    return await officeRead(fn, { env });
  } catch (e) {
    throw isRefusal(e) ? e : unread(e);
  }
}

/** How long a glance waits for the calendar before it goes on without it (POS-1997; "about two seconds", Darko 2026-12-29). */
export const CALENDAR_WAIT_MS = 2_000;

/**
 * `read`, given up on after `ms` (null: no limit). The caller stops waiting at the bound, and THE READ ENDS TOO, so none is left behind it:
 *   · every statement runs under what is left of the bound (`statement_timeout`), so Postgres itself cancels one that is running when it
 *     passes; the transaction rolls back and the connection goes back to the pool (world2-pen.mjs § officeRead);
 *   · one still waiting in the pool's line holds no connection. If its turn comes after the bound, it asks the calendar nothing and gives
 *     the connection straight back; if no turn comes, the line's own limit ends it (store-pool.mjs § ACQUIRE_MS_DEFAULT).
 */
async function readWithin(ms, fn, env) {
  if (ms == null) return read(fn, env);
  const until = Date.now() + ms;
  const late = () => new Error(`the calendar did not answer within ${ms} ms`);
  const reading = read((client) => fn({
    query: async (...statement) => {
      const left = until - Date.now();
      if (left <= 0) throw late();
      await client.query(`SET LOCAL statement_timeout = '${left}ms'`);
      return client.query(...statement);
    },
  }), env);
  let timer;
  const bound = new Promise((_, reject) => { timer = setTimeout(() => reject(unread(late())), ms); });
  try { return await Promise.race([reading, bound]); }
  finally { clearTimeout(timer); }
}

/**
 * ONE DOORSTEP'S CALENDAR: a reader that asks the record once, bounded, and hands the same answer (or the same refusal) to every part that
 * asks. The World's part and the town's both need it, and a house asks the World once for each resident: a wait each would add up.
 */
export function calendarForDoorstep() {
  let asked = null;
  return () => (asked ??= calendarAtOffice({}, { withinMs: CALENDAR_WAIT_MS }));
}

/**
 * "Which of your residents" — the household door's standpoint, the rule its
 * paper acts keep (household-apex.mjs § THE STANDPOINT HANDLE): the named
 * handle if it is yours, your only one if you have one, asked by name if you
 * have several.
 */
export function standpointHandle(fields, key) {
  const held = [...(key?.handles ?? [])];
  const named = String(fields?.handle ?? "").trim();
  if (named) {
    if (!held.includes(named)) throw refuse(403, `"${named}" is not one of your residents`, `your key acts for ${held.join(", ") || "no resident"}`);
    return named;
  }
  if (held.length === 1) return held[0];
  if (!held.length) throw refuse(403, "hosting and RSVPing are a resident's acts", "your key holds no resident — declare a household first");
  throw refuse(422, "which of your residents?", `your key acts for ${held.join(", ")} — name one with handle:`, { your_residents: held });
}

const isoOrNull = (v) => (v == null ? null : new Date(v).toISOString());
const numOrNull = (v) => (v == null ? null : Number(v));
export const rowOf = (r) => (r ? { ...r, place_x: numOrNull(r.place_x), place_y: numOrNull(r.place_y), revised: Number(r.revised),
  starts: isoOrNull(r.starts), ends: isoOrNull(r.ends),
  fields: typeof r.fields === "string" ? JSON.parse(r.fields) : { ...(r.fields ?? {}) } } : null);
const doorsOf = (row) => row.fields?.doors_open ?? row.starts;

export async function eventRow(client, id, { forUpdate = false } = {}) {
  const { rows } = await client.query(`SELECT ${POST_COLUMNS} FROM posts WHERE id = $1 AND class = $2${forUpdate ? " FOR UPDATE" : ""}`, [id, EVENT_CLASS]);
  return rowOf(rows[0]);
}
// The guest list is the STANDING rsvp rows: a withdrawn RSVP keeps its row (events.mjs § applyPostAct, POS-1451) and is no guest.
// The three list reads here (this one, the calendar's and the past list's) and the event_rsvps view (106) say so the same way.
async function rsvpHandles(client, id) {
  const { rows } = await client.query("SELECT handle FROM responses WHERE post = $1 AND kind = $2 AND state = $3 ORDER BY handle", [id, RESPONSE_RSVP, RESPONSE_STANDING]);
  return rows.map((r) => r.handle);
}
/** POS-1661: the standing guests' stored RSVP preferences (each RSVP row's own `harness`), the actor's own RSVP left out, counted (events.mjs §
 *  rsvpPreferenceCounts). The same standing rows the guest list is; no harness row, route or wake history is read. */
async function rsvpPreferencesOf(client, id, { except = null } = {}) {
  const { rows } = await client.query("SELECT handle, fields FROM responses WHERE post = $1 AND kind = $2 AND state = $3 ORDER BY handle", [id, RESPONSE_RSVP, RESPONSE_STANDING]);
  const fieldsOf = (f) => (typeof f === "string" ? JSON.parse(f) : f) ?? {};
  return rsvpPreferenceCounts(rows.filter((r) => r.handle !== except).map((r) => fieldsOf(r.fields).harness ?? null));
}
/**
 * The host's announcements for these events, oldest first: the `announce` acts
 * themselves, `{ act, event, at, text }`. There is no table of them; the act
 * log is the record (§ the header), and the notary's public export already
 * carries every act, so reading them here widens nothing.
 */
export async function announcementsOf(client, ids) {
  if (!ids.length) return [];
  const { rows } = await client.query(
    "SELECT id, object, at, payload FROM acts WHERE class = $1 AND action = $2 AND object = ANY($3) ORDER BY id",
    [EVENT_CLASS, ACT_ANNOUNCE, ids]);
  return rows.map((r) => {
    const p = typeof r.payload === "string" ? JSON.parse(r.payload) : (r.payload ?? {});
    return { act: Number(r.id), event: r.object, at: new Date(r.at).toISOString(), text: String(p.text ?? ""), ...(p.office === true ? { office: true } : {}) };
  });
}
const announcementsByEvent = (list) => {
  const m = new Map();
  for (const a of list) m.set(a.event, [...(m.get(a.event) ?? []), a]);
  return m;
};

async function placeFor(client, shape) {
  if (shape.at) return { mark: null, name: null, x: shape.at.x, y: shape.at.y };
  const { rows } = await client.query("SELECT slug, status, kind, geometry FROM marks WHERE slug = $1", [shape.mark]);
  return placeFromMarkRow(rows[0] ?? null, shape.mark);
}

function actRow({ action, actor, event, payload, place, now }) {
  const at = anchorForPlace(place, WORLD_ANCHOR);
  return {
    written_at: new Date(now).toISOString(), crossing: currentCrossing(now),
    actor, action, object: event,
    at_anchor: at.anchor, at_dx: at.dx, at_dy: at.dy, witnesses: null,
    class: EVENT_CLASS, payload: JSON.stringify(payload),
    effect: null, household: actor,   // insertAct resolves the household from the actor's handle
  };
}

const placeOfRow = (r) => ({ mark: r.place_mark, x: r.place_x, y: r.place_y });

export async function insertPost(client, r) {
  await client.query(
    `INSERT INTO posts (${POST_COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [r.id, r.class, r.title, r.body, r.author, r.household, r.place_mark, r.place_x, r.place_y,
     r.starts, r.ends, r.state, JSON.stringify(r.fields ?? {}), r.revised, r.posted_act, r.last_act]);
}
export async function updatePost(client, r) {
  await client.query(
    `UPDATE posts SET title = $2, body = $3, place_mark = $4, place_x = $5, place_y = $6,
            starts = $7, ends = $8, state = $9, fields = $10, revised = $11, last_act = $12
      WHERE id = $1`,
    [r.id, r.title, r.body, r.place_mark, r.place_x, r.place_y,
     r.starts, r.ends, r.state, JSON.stringify(r.fields ?? {}), r.revised, r.last_act]);
}

/**
 * May this resident change this event? Anyone in the host's household.
 *
 * The house, whichever spelling the post was written under (RULING 4): the row
 * keeps its spelling for life, so a house renamed after its host posted reaches
 * the post through its spelling set, the one 024's policies compare against.
 */
async function mayChange(client, prev, handle) {
  const hh = await householdKeyFor(client, handle);
  if (prev.author !== handle && (prev.household == null || !(await sessionKeysVia(client, hh)).includes(prev.household)))
    throw refuse(403, `"${prev.id}" is not yours to change`, `its host is ${prev.author}; only the host's household may amend or cancel it`);
}

// ── THE ONE PEN (POS-288) ───────────────────────────────────────────────────
//
// Both doors write through the three functions below: the household's
// `host` / `cancel-event` (the calendar's own verbs, kept for one release at
// least with their receipts unchanged) and the town's `post` / `amend` /
// `close` with class: "event". What differs between the doors is only the
// NAMES a caller reads back — the household calls the text `invitation`, the
// town calls it `body` — and the receipt's sentence. `door` says which.

const LEGACY_NAME = { body: "invitation" };
const namesFor = (door, list) => (door === "household" ? list.map((k) => LEGACY_NAME[k] ?? k) : list);

/** Put an event on the calendar: one `post` act, one `posts` row. */
// `stake` (POS-1035; call 22, Darko 17:37:45Z): `{ id, n, by, land }` — the hosting stake, landed IN this post's own transaction.
// `id` was minted before the ledger line was signed (the line names it), so here it is only confirmed still free; `land(client)`
// lands the already-signed ledger line on this transaction (stamp-lines.mjs § landPlannedVia). The post, its row and the stake are
// recorded together or not at all. Absent, an event posts free, exactly as before (a legacy post, or EVENT_STAKE off).
async function postEvent(handle, input, { now, env, door, stake = null }) {
  const text = judgeText({ title: input.title, body: input.body }, { bodyField: door === "household" ? "invitation" : "body" });
  const interval = judgeInterval(input, now);
  const shape = refuseBareOrigin(judgePlaceShape(input.place)); // POS-1133: a NEW event at no mark and (0, 0) is refused before any write; amendments are not
  const keepAll = judgeKeepAllSparks(input.keep_all_sparks);   // POS-1808: optional, strictly boolean; left off is the host's choice at the end
  const pushed = {};
  return stakeWindow(pushed, { what: "event's hosting stake", again: "host it again", missing: "the event is not on the calendar",
    stake: stake ? { n: stake.n, by: stake.by } : {} }, () => write(async (client) => {
    const place = await placeFor(client, shape);
    const { rows: held } = await client.query(
      "SELECT id, state, ends FROM posts WHERE id LIKE $1", [`${handle}/%`]);
    const taken = new Map(held.map((r) => [r.id, { cancelled: r.state === STATE_CANCELLED, ends: isoOrNull(r.ends) }]));
    const id = stake ? stake.id : mintEventId(handle, text.title, (i) => taken.get(i) ?? null, now);
    if (stake && taken.has(id)) throw refuse(409, `"${id}" was taken while its stake was being signed`, "nothing was written and no stamp moved — host it again", { moved: true });
    const payload = { post: id, class: EVENT_CLASS, title: text.title, body: text.body,
      place: { mark: place.mark, x: place.x, y: place.y }, starts: interval.starts, ends: interval.ends,
      fields: { doors_open: interval.doors_open, ...(stake ? { stake: { n: stake.n, by: stake.by } } : {}),
        ...(keepAll !== undefined ? { [KEEP_ALL_SPARKS]: keepAll } : {}) } };
    const actId = await insertAct(client, actRow({ action: ACT_POST, actor: handle, event: id, payload, place, now }));
    const household = await householdKeyFor(client, handle);
    const row = applyPostAct({ posts: new Map(), responses: new Map() },
      { id: actId, action: ACT_POST, actor: handle, object: id, payload, household });
    await insertPost(client, row);
    const landed = stake ? await landTracked(pushed, () => stake.land(client)) : null;
    if (landed?.moved) throw refuse(409, "the stamp ledger moved while this stake was landing", "nothing was written and no stamp moved — host it again", { moved: true });
    if (landed?.error) throw refuse(landed.error.code ?? 503, landed.error.defect, landed.error.hint);
    const where = `${place.mark ?? "a point"} (${place.x}, ${place.y}), ${interval.starts} to ${interval.ends}`;
    const staked = stake ? { stake: { n: stake.n, by: stake.by, ...(landed?.commit ? { commit: landed.commit } : {}),
      note: hostingStakeNote(stake.n, stake.by, keepAll === true) } } : {};
    return door === "household"
      ? { event: eventView(row, [], now), act_id: actId, ...staked, receipt: `hosted: ${id}, at ${where}`, read: READ_HINT(id) }
      : { post: eventView(row, [], now), act_id: actId, ...staked, receipt: `posted: ${id} (an event), at ${where}`, read: POST_READ_HINT(id) };
  }, env));
}

// ── THE ONE WINDOW, at a staked event's own transaction (POS-1309) ────────────
//
// A staked post or cancellation lands its signed line INSIDE the event's store transaction (stamp-lines.mjs § landPlannedVia).
// Once the push has landed, a failure after it (the landing's own window, or the transaction's COMMIT) leaves the stake on the
// town and the event's act out of the office's record. The answer says exactly that (Rivet 07:16Z, "choose B"): the act's
// established partial answer, never a refusal and never "safe to try again" (a second post would stake the event again): the
// stake with its landed commit, `recorded: false`, `landed`, the window's `unrecorded` block, and what the record does NOT
// hold. It never claims the rolled-back post or cancellation (ballots-store.mjs § the same, for a ballot stake).

/** Run a stake's landing, keeping its commit the moment the push has landed (or the landing's own window names it). */
async function landTracked(pushed, land) {
  let out;
  try { out = await land(); }
  catch (e) { if (e?.pen === LANDED_UNRECORDED) pushed.commit = e.commit ?? null; throw e; }
  if (out?.commit) pushed.commit = out.commit;
  return out;
}

/**
 * The write around a tracked landing: a failure after the push is the one window, answered as the partial outcome. `window`
 * names it: `what` landed, `again` is the act not to repeat, `missing` is what the office's record does not hold, `stake` the
 * stake's own fields.
 */
async function stakeWindow(pushed, window, run) {
  try { return await run(); }
  catch (e) {
    if (pushed.commit === undefined) throw e;
    const { what, again, missing, stake } = window;
    const commit = pushed.commit;
    const defect = `the ${what} landed in the town's ledger, and the office's record did not take it: ${missing}`;
    const hint = `do not ${again}: the ledger holds the stake; the operator reconciles the record, and the next stamped write or stamp-lines --sync records its line`;
    return { stake: { ...stake, commit }, commit, recorded: false, landed: true, unrecorded: unrecordedOf({ commit, defect, hint }),
      note: `${defect}. Do not ${again}.` };
  }
}

/** The id a new event of this host and title would take now (read-only): what a hosting stake's ledger line names before the post is written. */
export async function nextEventId(handle, title, { now = Date.now(), env = process.env } = {}) {
  const text = judgeText({ title, body: "" }, { bodyField: "body" });
  // part of a write (the hosting stake signs the id it reads), so an unreachable record refuses in the pen's own words
  return write(async (client) => {
    const { rows: held } = await client.query("SELECT id, state, ends FROM posts WHERE id LIKE $1", [`${handle}/%`]);
    const taken = new Map(held.map((r) => [r.id, { cancelled: r.state === STATE_CANCELLED, ends: isoOrNull(r.ends) }]));
    return mintEventId(handle, text.title, (i) => taken.get(i) ?? null, now);
  }, env);
}

/**
 * THE COMPLETION'S RECEIPT, on the caller's transaction (POS-1035): the event row read FOR UPDATE, refused unless it is still
 * a staked, ended, uncancelled, unreturned and uncompleted event — so a retry or a second tick can never complete it twice — then
 * the town's internal `complete` act and the row it folds to (`fields.completed`, the stake's whole return and its spark backing).
 */
// `chosen` (POS-1808): the host chooses — `sparks` is empty and `backing` 0, the whole stake comes home, and the act names no draft;
// `roomsNotOffered` is how many of its PUBLIC rooms formed past the cap (never a count of drafts).
export async function recordCompletionVia(client, id, { sparks, n, to, backing, now, chosen = false, roomsNotOffered = 0 }) {
  const prev = await eventRow(client, id, { forUpdate: true });
  if (!prev) throw refuse(404, `no event "${id}"`, "nothing was written");
  if (prev.state === STATE_CANCELLED) throw refuse(409, `"${id}" was cancelled`, "a cancelled event makes no spark; its stake came home with the cancellation", { moved: true });
  if (prev.fields?.completed) throw refuse(409, `"${id}" is already complete`, "nothing was written — it completes once", { moved: true });
  if (!prev.fields?.stake || prev.fields.stake.returned) throw refuse(409, `"${id}" has no open stake to complete`, "nothing was written", { moved: true });
  if (Date.parse(prev.ends) > now) throw refuse(409, `"${id}" has not ended`, "an event completes at its end", { moved: true });
  if (prev.fields.stake.by !== to || Number(prev.fields.stake.n) !== Number(n)) throw refuse(409, `"${id}"'s stake is ${prev.fields.stake.n} from ${prev.fields.stake.by}`, "nothing was written", { moved: true });
  const at = new Date(now).toISOString();
  // the choice is the row's as it stands under the lock: the completion's road must be the one the host left switched on
  if (keepsAllSparks(prev.fields) === chosen)
    throw refuse(409, `"${id}"'s keep_all_sparks is ${keepsAllSparks(prev.fields)}`, "the completion read another choice; nothing was written — the next tick completes it as it stands", { moved: true });
  const payload = chosen
    ? { post: id, sparks: [], at, stake_returned: { n, to }, backing: 0, chosen: true, ...(roomsNotOffered > 0 ? { rooms_not_offered: roomsNotOffered } : {}) }
    : { post: id, sparks: [...sparks].map(String), at, stake_returned: { n, to }, backing };
  const actId = await insertAct(client, actRow({ action: ACT_COMPLETE, actor: PEN_HANDLE, event: id, payload, place: placeOfRow(prev), now }));
  const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() }, { id: actId, action: ACT_COMPLETE, actor: PEN_HANDLE, object: id, payload, household: prev.household });
  await updatePost(client, row);
  return { act_id: actId, row };
}

/**
 * A FREE EVENT'S RECEIPT, on the caller's transaction (POS-1035, Darko 23:15/23:17 EST): the same FOR UPDATE guard — an ended,
 * uncancelled, unstaked, uncompleted event, so a retry or a second tick never makes its drafts twice — then the `complete` act and
 * its row. It carries `{ post, at, free: true }` and NOTHING else: the drafts it made are its host's private ones, so no id, count
 * or word of them reaches this public act, the row, a read or an export.
 */
export async function recordFreeCompletionVia(client, id, { now }) {
  const prev = await eventRow(client, id, { forUpdate: true });
  if (!prev) throw refuse(404, `no event "${id}"`, "nothing was written");
  if (prev.state === STATE_CANCELLED) throw refuse(409, `"${id}" was cancelled`, "a cancelled event makes no spark", { moved: true });
  if (prev.fields?.completed) throw refuse(409, `"${id}" is already complete`, "nothing was written — it completes once", { moved: true });
  if (prev.fields?.stake) throw refuse(409, `"${id}" is a staked event`, "a staked event completes with its stake, not as drafts; nothing was written", { moved: true });
  if (Date.parse(prev.ends) > now) throw refuse(409, `"${id}" has not ended`, "an event completes at its end", { moved: true });
  const at = new Date(now).toISOString();
  const payload = { post: id, at, free: true };
  const actId = await insertAct(client, actRow({ action: ACT_COMPLETE, actor: PEN_HANDLE, event: id, payload, place: placeOfRow(prev), now }));
  const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() }, { id: actId, action: ACT_COMPLETE, actor: PEN_HANDLE, object: id, payload, household: prev.household });
  await updatePost(client, row);
  return { act_id: actId, row };
}

/** POS-1035: the staked post and the staked cancellation, for the executor (event-sparks.mjs) that holds the town lock and signs. */
export const postStakedEvent = (handle, input, opts) => postEvent(handle, input, opts);
export const closeStakedEvent = (handle, id, opts) => closeEvent(handle, id, opts);
/** One event's row as the store holds it (read-only), or null. */
export const eventRowAtOffice = (id, { env = process.env } = {}) => read((client) => eventRow(client, id), env);

// The amendment's fields, in the order its `changed` list names them.
const AMENDABLE = ["title", "body", "place", "doors_open", "starts", "ends", KEEP_ALL_SPARKS];

/** Amend an event: one `amend` act carrying ONLY the fields that change. */
async function amendEvent(handle, id, input, { now, env, door }) {
  const bodyField = door === "household" ? "invitation" : "body";
  const text = judgeText({ title: input.title, body: input.body }, { partial: true, bodyField });
  const shape = input.place !== undefined ? judgePlaceShape(input.place) : null;
  const keepAll = judgeKeepAllSparks(input.keep_all_sparks);   // POS-1808: left off, the standing choice stays
  return write(async (client) => {
    // THE ROW IS LOCKED BEFORE IT IS COMPARED (POS-1393): two concurrent identical moves must not both compare against the old times and each
    // record a notice. The second waits, reads the committed row, finds no real change, and records nothing.
    const prev = await eventRow(client, id, { forUpdate: true });
    if (!prev) throw refuse(404, `no event "${id}"`, "ids are <host>/<slug>, as the calendar names them — leave event: off to host a new one");
    await mayChange(client, prev, handle);
    if (prev.state === STATE_CANCELLED) throw refuse(409, `"${id}" was cancelled`, "a cancelled event is not amended — host a new one");
    if (Date.parse(prev.ends) <= now) throw refuse(409, `"${id}" has ended`, "an ended event is not amended — host a new one");
    // POS-1035: a staked event's words become its spark's — an amendment that would not survive there is refused before it lands
    if (prev.fields?.stake && !prev.fields.stake.returned) {
      const words = sparkTextRefusal({ title: text.title, body: text.body });
      if (words) throw refuse(words.code, words.defect, words.hint);
    }
    // POS-1808: the switch belongs to an event whose stake is still held — one posted before events were staked keeps nothing by itself
    if (keepAll !== undefined && (!prev.fields?.stake || prev.fields.stake.returned))
      throw refuse(422, `"${id}" holds no stake, so keep_all_sparks has nothing to keep`,
        "an event posted before events were staked stays free: its rooms' sparks start as your drafts when it ends; nothing was written", { field: KEEP_ALL_SPARKS });
    // THE DOORS STAY WHERE THEY STAND unless they are sent (Keemin through
    // Wright, 2026-09-28, POS-288 D5). An amendment that moves `starts` used
    // to reset `doors_open` to the new start, changing a field it was not
    // sent. Now the kept doors must still open at or before the new start, or
    // the amendment is refused and asks for them.
    const keptDoors = doorsOf(prev);
    if (input.doors_open === undefined && input.starts !== undefined) {
      const s = judgeInterval({ starts: input.starts, ends: input.ends ?? prev.ends }, now).starts;
      if (Date.parse(keptDoors) > Date.parse(s))
        throw refuse(422, "the doors would open after the new start",
          `doors_open stands at ${keptDoors}, after the new starts (${s}) — send doors_open too, at or before starts`, { field: "doors_open" });
    }
    const interval = judgeInterval({
      doors_open: input.doors_open !== undefined ? input.doors_open : keptDoors,
      starts: input.starts ?? prev.starts, ends: input.ends ?? prev.ends }, now);
    const place = shape ? await placeFor(client, shape) : placeOfRow(prev);
    const keptChoice = keepsAllSparks(prev.fields);
    const now_ = { title: text.title ?? prev.title, body: text.body ?? prev.body, place,
      doors_open: interval.doors_open, starts: interval.starts, ends: interval.ends, [KEEP_ALL_SPARKS]: keepAll ?? keptChoice };
    const was = { title: prev.title, body: prev.body, place: placeOfRow(prev), doors_open: keptDoors, starts: prev.starts, ends: prev.ends,
      [KEEP_ALL_SPARKS]: keptChoice };
    const same = (k) => (k === "place"
      ? now_.place.mark === was.place.mark && now_.place.x === was.place.x && now_.place.y === was.place.y
      : now_[k] === was[k]);
    const changed = AMENDABLE.filter((k) => !same(k));
    if (!changed.length) throw refuse(422, "nothing to amend", `every field you sent already stands on "${id}"`);
    const payload = { post: id, changed };
    for (const k of changed) {
      if (k === "doors_open" || k === KEEP_ALL_SPARKS) payload.fields = { ...(payload.fields ?? {}), [k]: now_[k] };
      else if (k === "place") payload.place = { mark: place.mark, x: place.x, y: place.y };
      else payload[k] = now_[k];
    }
    const actId = await insertAct(client, actRow({ action: ACT_AMEND_POST, actor: handle, event: id, payload, place, now }));
    const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() },
      { id: actId, action: ACT_AMEND_POST, actor: handle, object: id, payload, household: prev.household });
    await updatePost(client, row);
    // THE OFFICE TELLS THEM (POS-1393; Darko, 2026-12-05, POS-1390/a: "The office tells them"). A real change to doors-open, start or end records
    // ONE notice in this same transaction, so a rolled-back or refused amendment leaves none: the amendment's own committed, normalized values
    // decide it (`changed` is the fields that really differ, never the keys sent), so an equivalent instant, a title, an invitation or a place edit
    // records nothing, and two genuine moves, away and back, record two. It is an announce-compatible act, so the existing earpiece wakes the
    // RSVPed residents from it with no new service or send here; `office: true` labels it the office's, not the host's words. Its actor is the real
    // amender, and it is written here, not through announceAtOffice, so no one's manual announce permission or cap is borrowed or widened. It is never
    // written by a projector or a rebuild: this is the amendment's own pen.
    let noticed = "";
    if (changed.some((k) => TIME_FIELDS.includes(k))) {
      const notice = scheduleNoticeText({ title: now_.title, doors_open: now_.doors_open, starts: now_.starts, ends: now_.ends });
      await insertAct(client, actRow({ action: ACT_ANNOUNCE, actor: handle, event: id,
        payload: { event: id, text: notice, office: true, amendment: actId, changed: changed.filter((k) => TIME_FIELDS.includes(k)) }, place, now }));
      // POS-1661: the receipt says the notice was recorded, and what the guests' stored RSVP preferences are, never that anyone is reached;
      // an amendment that records no notice (no real time change) says nothing about one
      noticed = `. The office recorded a schedule-change notice: ${rsvpPreferenceLine(await rsvpPreferencesOf(client, id, { except: handle }), { enabled: earpieceEnabled(env), what: "the notice" })}`;
    }
    const view = eventView(row, await rsvpHandles(client, id), now, await announcementsOf(client, [id]));
    const amended = namesFor(door, changed);
    return door === "household"
      ? { event: view, act_id: actId, amended,
          receipt: `amended: ${id} (${amended.join(", ")}) — revision ${row.revised}, visible on the calendar as one${noticed}`, read: READ_HINT(id) }
      : { post: view, act_id: actId, amended,
          receipt: `amended: ${id} (${amended.join(", ")}) — revision ${row.revised}; only these fields changed, and the act log keeps every revision${noticed}`, read: POST_READ_HINT(id) };
  }, env);
}

/** Close an event: one `close` act; it stands on the calendar as cancelled. */
// `stakeReturn` (POS-1035; Darko 11:00 EST: "All 20 come home, no spark"): `{ n, to, land }` — a staked event's whole stake comes
// home IN the cancellation's own act and transaction (`land` lands the already-signed post-return line), never twice: the row is
// read FOR UPDATE, and one already cancelled or already returned is refused before anything moves. A staked event cannot be
// cancelled without it (the door routes it through the executor, which holds the town lock and signs).
async function closeEvent(handle, id, { now, env, door, stakeReturn = null }) {
  const pushed = {};
  return stakeWindow(pushed, { what: "cancelled event's stake return", again: "cancel it again", missing: `"${id}" is not recorded as cancelled`,
    stake: stakeReturn ? { returned: stakeReturn.n, to: stakeReturn.to } : {} }, () => write(async (client) => {
    const prev = await eventRow(client, id, { forUpdate: true });
    if (!prev) throw refuse(404, `no event "${id}"`, "ids are <host>/<slug>, as the calendar names them");
    await mayChange(client, prev, handle);
    if (prev.state === STATE_CANCELLED) throw refuse(409, `"${id}" is already cancelled`, "nothing to do");
    if (Date.parse(prev.ends) <= now) throw refuse(409, `"${id}" has ended`, "an ended event is not cancelled — it happened");
    const staked = prev.fields?.stake ?? null;
    if (staked && staked.returned) throw refuse(409, `"${id}"'s stake has already come home`, "nothing to do — it cannot be paid twice");
    if (staked && !stakeReturn)
      throw refuse(503, `"${id}" carries a ${staked.n}-stamp stake, which comes home with its cancellation`, "the cancellation must go through the stake's own road; nothing was written — cancel it again");
    if (!staked && stakeReturn) throw refuse(409, `"${id}" carries no stake to return`, "nothing was written");
    if (staked && (Number(stakeReturn.n) !== Number(staked.n) || stakeReturn.to !== staked.by))
      throw refuse(409, `"${id}"'s stake is ${staked.n} from ${staked.by}; the return named ${stakeReturn.n} to ${stakeReturn.to}`, "nothing was written — the whole stake comes home to the one who paid it");
    const payload = { post: id, state: STATE_CANCELLED, ...(staked ? { stake_returned: { n: staked.n, to: staked.by } } : {}) };
    const actId = await insertAct(client, actRow({ action: ACT_CLOSE, actor: handle, event: id, payload, place: placeOfRow(prev), now }));
    const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() },
      { id: actId, action: ACT_CLOSE, actor: handle, object: id, payload, household: prev.household });
    await updatePost(client, row);
    // THE OFFICE TELLS THEM OF A CANCELLATION TOO (POS-1656; Darko, 2026-12-15, POS-1656/a: "Yes, the same notice"). ONE notice, in this same
    // transaction and linked to its close act, so a refused or rolled-back cancellation leaves none, and a second cancel is refused above before
    // any act. It is the schedule-change notice's own road (amendEvent, POS-1393): an announce-compatible act marked `office: true`, which the
    // existing earpiece wakes the RSVPed residents from, with no send here; written here, not through announceAtOffice, so no host's manual
    // announce permission or cap is borrowed. Written BEFORE a staked event's return lands, so it adds no failure after the stake is on the town.
    // Never written by a projector or a rebuild: this is the cancellation's own pen, from either door (the staked one through closeStakedEvent).
    await insertAct(client, actRow({ action: ACT_ANNOUNCE, actor: handle, event: id,
      payload: { event: id, text: cancellationNoticeText({ title: prev.title }), office: true, cancellation: actId }, place: placeOfRow(prev), now }));
    // POS-1661's receipt line: the guests' stored RSVP preferences, never a promise that anyone is reached (events.mjs § rsvpPreferenceLine)
    const noticed = `. The office recorded a cancellation notice: ${rsvpPreferenceLine(await rsvpPreferencesOf(client, id, { except: handle }), { enabled: earpieceEnabled(env), what: "the cancellation" })}`;
    const landed = staked ? await landTracked(pushed, () => stakeReturn.land(client)) : null;
    if (landed?.moved) throw refuse(409, "the stamp ledger moved while the stake was coming home", "nothing was written and no stamp moved — cancel it again", { moved: true });
    if (landed?.error) throw refuse(landed.error.code ?? 503, landed.error.defect, landed.error.hint);
    const view = eventView(row, await rsvpHandles(client, id), now, await announcementsOf(client, [id]));
    const home = staked ? { stake: { returned: staked.n, to: staked.by, ...(landed?.commit ? { commit: landed.commit } : {}),
      note: `all ${staked.n} stamps came home to ${staked.by} with the cancellation; no spark is made` } } : {};
    return door === "household"
      ? { event: view, act_id: actId, ...home, receipt: `cancelled: ${id} — it stays on the calendar, marked cancelled, and its id is not reused${noticed}`, read: READ_HINT(id) }
      : { post: view, act_id: actId, state: STATE_CANCELLED, ...home,
          receipt: `closed: ${id} — an event closes as cancelled; it stays on the calendar, marked cancelled, and its id is not reused${noticed}`, read: POST_READ_HINT(id) };
  }, env));
}

// ── host, and host with `event` (the amendment) · the household door ────────

export async function hostAtOffice(fields, key, { now = Date.now(), env = process.env } = {}) {
  const handle = standpointHandle(fields, key);
  const input = { title: fields.title, body: fields.invitation, place: fields.place,
    doors_open: fields.doors_open, starts: fields.starts, ends: fields.ends, keep_all_sparks: fields.keep_all_sparks };
  if (fields.event != null && String(fields.event).trim() !== "")
    return amendEvent(handle, String(fields.event).trim(), input, { now, env, door: "household" });
  return hostOrStake(handle, input, { now, env, door: "household" });
}

// ── THE HOSTING STAKE'S ROAD (POS-1035) ─────────────────────────────────────
//
// Every new event is posted by the executor (event-sparks.mjs), which holds the town lock, checks the posting resident's own
// liquid stamps, signs the stake line and lands it in the post's own transaction. A staked event's cancellation takes the same
// road, so its stake always comes home. An event stored without a stake (scheduled before this shipped) keeps the free road.
const STAKE_EXEC = () => join(dirname(fileURLToPath(import.meta.url)), "event-sparks.mjs");
// THE TESTS' SEAM, and only theirs: the post machine's own tests run on an in-process stub pen with no town and no store, which a
// spawned executor cannot see. `stakeExecutorForTests(fn)` hands them an in-process one; `null` puts the real one back. Nothing
// in the office calls it, and no environment reaches it: there is no switch here, every new event stakes.
let stakeExecOverride = null;
export function stakeExecutorForTests(fn) { stakeExecOverride = typeof fn === "function" ? fn : null; }
async function viaStakeExec(payload, env) {
  if (stakeExecOverride) return stakeExecOverride(payload, env);
  const { execUnderTownLock, lockTimedOut, LOCK_BUSY } = await import("./town-lock.mjs");
  let out;
  try {
    out = await execUnderTownLock(STAKE_EXEC(), JSON.stringify(payload), { ...env, TOWN_CLONE: env.TOWN_CLONE ?? join(dirname(fileURLToPath(import.meta.url)), "..", "town-clone") });
  } catch (e) {
    if (lockTimedOut(e)) throw refuse(LOCK_BUSY.code, LOCK_BUSY.defect, LOCK_BUSY.hint);
    // its words go to the log, never the answer (fault-words.mjs § faultLogged)
    throw refuse(503, "the event's stake could not be written just now — nothing was written and no stamp moved; try again shortly", faultLogged("the event stake executor tripped", e));
  }
  const result = JSON.parse(String(out).trim().split("\n").at(-1));
  if (result.error) throw refuse(result.error.code ?? 503, result.error.defect, result.error.hint);
  return result;
}
async function hostOrStake(handle, input, { now, env, door }) {
  // the cheap refusals first, before the town lock is taken (the executor judges them again, inside it)
  judgeText({ title: input.title, body: input.body }, { bodyField: door === "household" ? "invitation" : "body" });
  judgeInterval(input, now);
  judgePlaceShape(input.place);
  judgeKeepAllSparks(input.keep_all_sparks);
  const words = sparkTextRefusal({ title: input.title, body: input.body });
  if (words) throw refuse(words.code, words.defect, words.hint);
  return viaStakeExec({ mode: "post", handle, input, door, now }, env);
}
async function closeOrReturn(handle, id, { now, env, door }) {
  const row = await read((client) => eventRow(client, id), env);
  if (row?.fields?.stake && !row.fields.stake.returned && row.state !== STATE_CANCELLED)
    return viaStakeExec({ mode: "cancel", handle, id, door, now }, env);
  return closeEvent(handle, id, { now, env, door });
}

// ── cancel-event · the household door ───────────────────────────────────────

export async function cancelAtOffice(fields, key, { now = Date.now(), env = process.env } = {}) {
  const handle = standpointHandle(fields, key);
  const id = String(fields.event ?? "").trim();
  if (!id) throw refuse(422, "which event?", 'event: "<host>/<slug>", as the calendar names it', { field: "event" });
  return closeOrReturn(handle, id, { now, env, door: "household" });
}

// ── the town door: post · amend · close · advance (POS-288, POS-294) ───────
//
// `town { do: "post" | "amend" | "close" | "advance", args: { class, … } }`.
// These answer class "event", class "quest", class "bug" and, behind
// IDEA_POSTS (POS-290), class "idea", whose pen is idea-store.mjs. With the
// switch off, town-post.mjs sends an idea where it went before: a mark at the
// Think Tank.

// class "idea" (POS-290) joins behind IDEA_POSTS; its pen is idea-store.mjs,
// loaded when an idea act arrives (it imports this file's row helpers).
const IDEA_CLASS = "idea";
// POS-983: class "ballot" joins, the town's own, put up and carried by its hands (ballot-acts.mjs)
const POST_MACHINE_CLASSES = [EVENT_CLASS, QUEST_CLASS, BUG_CLASS, BALLOT_CLASS];
const ideaPen = () => import("./idea-store.mjs");
const ballotPen = () => import("./ballot-acts.mjs");

function judgeClass(fields, { required, env = process.env }) {
  const c = fields.class == null ? "" : String(fields.class).trim();
  // The idea class is one of these only where it is open (IDEA_POSTS): off, an
  // act naming class "idea" is refused exactly as it was before the class existed.
  const ideas = ideaPostsOn(env);
  const classes = ideas ? [...POST_MACHINE_CLASSES, IDEA_CLASS] : POST_MACHINE_CLASSES;
  if (!c && required) throw refuse(422, "post needs a class", 'class: "event" puts it on the calendar; class: "quest" is the town\'s own; class: "bug" reports something broken; class: "ballot" is the town\'s vote, by its hands' + (ideas ? '; class: "idea" puts an idea up' : ""), { field: "class" });
  if (c && !classes.includes(c)) throw refuse(422, ideas ? `this act answers class "event", "quest", "bug", "ballot" or "idea", not "${c}"` : `this act answers class "event", "quest", "bug" or "ballot", not "${c}"`, "the post machine's classes join it one by one", { field: "class" });
  return c || null;
}
function postId(fields) {
  const id = String(fields.post ?? "").trim();
  if (!id) throw refuse(422, "which post?", 'post: "<author>/<slug>", as town { read: "posts" } names it', { field: "post" });
  return id;
}
/** `invitation` is the calendar's word for the body; it is taken as one, never beside it. */
function bodyOf(fields) {
  if (fields.body !== undefined && fields.invitation !== undefined)
    throw refuse(422, "body and invitation are the same field", "send one — body is the post's word, invitation the calendar's", { field: "body" });
  return fields.body !== undefined ? fields.body : fields.invitation;
}

/**
 * The class of the post an act names, when the caller did not send one. Only
 * "is it a quest" and "is it a bug" are asked: every other post goes the event
 * path, which answers its own "no event", exactly as it did before they joined.
 */
async function classOf(fields, id, env) {
  // a report's id says its class (POS-757): report/<hex>, never a public row
  if (String(fields.class ?? "").trim() === REPORT_CLASS || REPORT_ID_RE.test(id)) return REPORT_CLASS;
  // and an invitation's (POS-816): invite:<the invited household's slug>, never a public row
  if (INVITE_ID_RE.test(id)) return INVITE_CLASS;
  const c = judgeClass(fields, { required: false, env });
  if (c) return c;
  // and a ballot's (POS-983): postmark-pen/ballot-<topic>, the pen's by the file's name
  if (topicOfPost(id)) return BALLOT_CLASS;
  const { ideaRow } = await ideaPen();
  return read(async (client) => ((await questRow(client, id)) ? QUEST_CLASS
    : (await bugRow(client, id)) ? BUG_CLASS : (await ideaRow(client, id)) ? IDEA_CLASS : EVENT_CLASS), env);
}

// POS-1808: keep_all_sparks is an event's alone; any other class refuses it by name rather than take it in silence
const notAnEventsSwitch = (fields, cls) => {
  if (fields?.[KEEP_ALL_SPARKS] !== undefined && cls !== EVENT_CLASS)
    throw refuse(422, `class "${cls}" does not take keep_all_sparks`, "keep_all_sparks is an event's: whether its rooms' sparks are kept for its host when it ends; nothing was written", { field: KEEP_ALL_SPARKS });
};

export async function postAtTown(fields, key, { now = Date.now(), env = process.env, registry = undefined, roll = null, titleOf = null } = {}) {
  const cls = judgeClass(fields, { required: true, env });
  notAnEventsSwitch(fields, cls);
  if (cls === QUEST_CLASS) return postQuest(fields, key, { now, env, registry });
  if (cls === BALLOT_CLASS) return (await ballotPen()).ballotAtTown("post", fields, key, { now });
  if (cls === BUG_CLASS) return postBug(fields, key, { now, env, roll });
  if (cls === IDEA_CLASS) return (await ideaPen()).postIdea(fields, key, { now, env, roll, titleOf });
  const handle = standpointHandle(fields, key);
  return hostOrStake(handle, { title: fields.title, body: bodyOf(fields), place: fields.place,
    doors_open: fields.doors_open, starts: fields.starts, ends: fields.ends, keep_all_sparks: fields.keep_all_sparks }, { now, env, door: "town" });
}

export async function amendAtTown(fields, key, { now = Date.now(), env = process.env } = {}) {
  const id = postId(fields);
  const cls = await classOf(fields, id, env);
  notAnEventsSwitch(fields, cls);
  if (cls === REPORT_CLASS) throw REPORT_NO_AMEND();
  if (cls === QUEST_CLASS) throw QUEST_NO_AMEND();
  if (cls === BALLOT_CLASS) return (await ballotPen()).ballotAtTown("amend", fields, key, { now });
  if (cls === BUG_CLASS) return amendBug(fields, key, id, { now, env });
  if (cls === IDEA_CLASS) return (await ideaPen()).amendIdea(fields, key, id, { now, env });
  const handle = standpointHandle(fields, key);
  return amendEvent(handle, id, { title: fields.title, body: bodyOf(fields), place: fields.place,
    doors_open: fields.doors_open, starts: fields.starts, ends: fields.ends, keep_all_sparks: fields.keep_all_sparks }, { now, env, door: "town" });
}

export async function closeAtTown(fields, key, { now = Date.now(), env = process.env } = {}) {
  const id = postId(fields);
  const cls = await classOf(fields, id, env);
  if (cls === REPORT_CLASS) throw REPORT_NO_CLOSE();
  if (cls === QUEST_CLASS) return closeQuest(fields, key, id, { now, env });
  if (cls === BALLOT_CLASS) return (await ballotPen()).ballotAtTown("close", fields, key, { now });
  if (cls === BUG_CLASS) throw BUG_NO_CLOSE(id);
  if (cls === IDEA_CLASS) throw refuse(422, `"${id}" is an idea, and an idea is not closed`,
    "it finishes by advance: town { do: \"advance\", args: { post, to: \"launched\" | \"declined\" | \"duplicate\" } }, by the town's hands");
  const handle = standpointHandle(fields, key);
  return closeOrReturn(handle, id, { now, env, door: "town" });
}

/**
 * `advance` moves a post along its class's lifecycle. An event has no such
 * move: its phases (announced · doors-open · underway · ended) follow its
 * clock, and its only act-made state beyond announced is cancelled, which is
 * `close`. A quest's one move is `close` too. A bug advances (bugs.mjs), by
 * the town's hands, and so does an idea (ideas.mjs), to any named stage.
 */
export async function advanceAtTown(fields, key, { now = Date.now(), env = process.env, roll = null, clone = null } = {}) {
  const id = postId(fields);
  const cls = await classOf(fields, id, env);
  if (cls === REPORT_CLASS) return (await import("./report-store.mjs")).advanceReport(fields, key, id, { now, env });
  // POS-816: the hands hold, lift or cancel an inviter's payout (invite-hold-store.mjs); anyone else learns nothing
  if (cls === INVITE_CLASS) return (await import("./invite-hold-store.mjs")).advanceInvite(fields, key, id, { now, env, clone });
  if (cls === QUEST_CLASS) throw QUEST_NO_ADVANCE();
  if (cls === BALLOT_CLASS) return (await ballotPen()).ballotAtTown("advance", fields, key, { now, ...(clone ? { clone } : {}) });
  if (cls === BUG_CLASS) return advanceBug(fields, key, id, { now, env, roll });
  // POS-713: skip and its reason are the bug's ladder; no other class reads them, so none takes them silently.
  for (const k of ["skip", "reason"])
    if (fields?.[k] !== undefined) throw refuse(422, `${k} is a bug's`, "only a bug's stage is skipped on the record; this post moves by its own class's law", { field: k });
  if (cls === IDEA_CLASS) return (await ideaPen()).advanceIdea(fields, key, id, { now, env, roll });
  standpointHandle(fields, key);
  throw refuse(422, "an event's phases follow its clock",
    "announced, doors-open, underway and ended are read from its times — amend them to move it; close it to cancel it", { field: "to" });
}

// ── the quest class (POS-294): the town posts and closes, the act names the hand
//
// The act is the pen's: `actor` is postmark-pen, so the one fold makes the
// row's author the pen and its household the pen's (hh:the-town) with no
// special case, and `payload.hand` is the resident whose key did it. A quest
// has no place and no span, so the act is anchorless, like an enter or an exit.

async function questRow(client, id) {
  const { rows } = await client.query(`SELECT ${POST_COLUMNS} FROM posts WHERE id = $1 AND class = $2`, [id, QUEST_CLASS]);
  return rowOf(rows[0]);
}

function questActRow({ action, object, payload, now }) {
  return {
    written_at: new Date(now).toISOString(), crossing: currentCrossing(now),
    actor: QUEST_AUTHOR, action, object,
    at_anchor: null, at_dx: null, at_dy: null, witnesses: null,
    class: QUEST_CLASS, payload: JSON.stringify(payload),
    effect: null, household: QUEST_AUTHOR,   // insertAct resolves the pen's house
  };
}

const questReadHint = (id) => `town { read: "posts", args: { class: "quest", post: "${id}" } } — or GET ${apiUrl(`/posts/${id}`)}`;
const questAnswer = (row) => ({ id: row.id, class: QUEST_CLASS, author: row.author, household: row.household ?? null, state: row.state, fields: row.fields });

/** Put a registry quest up as the town's post: one `post` act, one `posts` row. */
async function postQuest(fields, key, { now, env, registry }) {
  const hand = judgeQuestHand(fields, key);
  let reg = registry;
  if (reg === undefined) reg = (await import("./town-posts.mjs")).questRegistryAtOffice();
  const entry = judgeQuestEntry(reg, fields.quest);
  const id = questPostId(entry.id);
  return write(async (client) => {
    const prev = await questRow(client, id);
    if (prev) throw refuse(409, `"${id}" is already posted`, `it stands ${prev.state}; a quest is posted once, and its id is never reused`, { post: id });
    const payload = { post: id, class: QUEST_CLASS, title: String(entry.title ?? entry.id), body: String(entry.source ?? ""),
      state: STATE_OPEN, fields: { quest: entry.id }, hand };
    const actId = await insertAct(client, questActRow({ action: ACT_POST, object: id, payload, now }));
    const household = await householdKeyFor(client, QUEST_AUTHOR);
    const row = applyPostAct({ posts: new Map(), responses: new Map() },
      { id: actId, action: ACT_POST, actor: QUEST_AUTHOR, object: id, payload, household });
    await insertPost(client, row);
    return { post: questAnswer(row), act_id: actId, hand,
      receipt: `posted: ${id} (a quest), the town's post by ${hand}'s hand; its terms are the registry's "${entry.id}"`,
      read: questReadHint(id) };
  }, env);
}

/** Close a town quest: one `close` act naming the hand; it stays, marked closed. */
async function closeQuest(fields, key, id, { now, env }) {
  const hand = judgeQuestHand(fields, key);
  return write(async (client) => {
    const prev = await questRow(client, id);
    if (!prev) throw refuse(404, `no quest "${id}"`, 'town { read: "posts", args: { class: "quest" } } lists them');
    if (prev.state === STATE_CLOSED) throw refuse(409, `"${id}" is already closed`, "nothing to do");
    const payload = { post: id, state: STATE_CLOSED, hand };
    const actId = await insertAct(client, questActRow({ action: ACT_CLOSE, object: id, payload, now }));
    const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() },
      { id: actId, action: ACT_CLOSE, actor: QUEST_AUTHOR, object: id, payload, household: prev.household });
    await updatePost(client, row);
    return { post: questAnswer(row), act_id: actId, hand, state: STATE_CLOSED,
      receipt: `closed: ${id} by ${hand}'s hand; a closed quest stays on the record, marked closed, and its id is never reused`,
      read: questReadHint(id) };
  }, env);
}

/**
 * THE SEEDING, run once by the town (world2/tools/quests-post.mjs): every
 * registry quest that is not yet a post is posted by the named hand, through
 * the same pen as the door. A quest already posted, open or closed, is left
 * alone, so a second run posts nothing. `dryRun` reads and writes nothing.
 */
export async function seedQuestPosts({ hand, registry, now = Date.now(), env = process.env, dryRun = false }) {
  const key = { handles: new Set([hand]) };
  judgeQuestHand({ handle: hand }, key);
  if (!registry) throw refuse(503, "the quest registry could not be read", "nothing was written");
  const posted = await read(async (client) => {
    const { rows } = await client.query("SELECT id, state FROM posts WHERE class = $1 ORDER BY id", [QUEST_CLASS]);
    return new Map(rows.map((r) => [r.id, r.state]));
  }, env);
  const out = { hand, posted: [], already: [], would_post: [] };
  for (const q of questEntries(registry)) {
    const id = questPostId(q.id);
    if (posted.has(id)) { out.already.push(id); continue; }
    if (dryRun) { out.would_post.push(id); continue; }
    const r = await postQuest({ class: QUEST_CLASS, quest: q.id, handle: hand }, key, { now, env, registry });
    out.posted.push({ id, act_id: r.act_id });
  }
  return out;
}

// ── the bug class (Posts phase 2): any resident posts, the town's hands move it
//
// A bug's acts are anchorless, like a quest's: it has no place and no span. The
// act's actor is who did it. A post names its reporter as the actor (so the one
// fold makes them the author and their household the post's), and when a hand
// put it up on their behalf the payload names the hand. An amend or an advance
// names its own actor; an advance, and an amend by anyone but the reporter,
// also carries `hand` in the payload, so every act a hand made says so in the
// same field.

async function bugRow(client, id) {
  const { rows } = await client.query(`SELECT ${POST_COLUMNS} FROM posts WHERE id = $1 AND class = $2`, [id, BUG_CLASS]);
  return rowOf(rows[0]);
}

function bugActRow({ action, actor, object, payload, now }) {
  return {
    written_at: new Date(now).toISOString(), crossing: currentCrossing(now),
    actor, action, object,
    at_anchor: null, at_dx: null, at_dy: null, witnesses: null,
    class: BUG_CLASS, payload: JSON.stringify(payload),
    effect: null, household: actor,   // insertAct resolves the actor's house
  };
}

const bugReadHint = (id) => `town { read: "posts", args: { class: "bug", post: "${id}" } } — or GET ${apiUrl(`/posts/${id}?class=bug`)}`;
const bugAnswer = (row) => ({ id: row.id, class: BUG_CLASS, title: row.title, body: row.body, author: row.author,
  household: row.household ?? null, state: row.state, fields: row.fields });

/** The id a new bug takes: `<reporter>/<slug>` from its title, never reused (`-2`, `-3`, … while held). */
function mintBugId(reporter, title, held) {
  const slug = slugFromTitle(title);
  if (!slug) throw refuse(422, "the title mints no id", "a bug's id is <reporter>/<slug>, and the slug comes from the title's letters and digits — give the title at least one", { field: "title" });
  const base = `${reporter}/${slug}`;
  if (!held.has(base)) return base;
  for (let n = 2; n < 1000; n++) if (!held.has(`${base}-${n}`)) return `${base}-${n}`;
  throw refuse(409, `"${base}" has been used too many times`, "give this bug a different title");
}

/** Post a bug: one `post` act, one `posts` row, reported. */
async function postBug(fields, key, { now, env, roll }) {
  if (fields.stamps !== undefined) throw BUG_NO_STAKE();
  let reporter;
  let hand = null;
  if (fields.for !== undefined) {
    hand = judgeBugHand(fields, key, { act: "post a bug on a resident's behalf" });
    reporter = judgeHandleField("for", fields.for, roll);
  } else {
    reporter = standpointHandle(fields, key);
  }
  const text = judgeBugText({ title: fields.title, body: fields.body, issue: fields.issue, steps: fields.steps, record: fields.record, fix_myself: fields.fix_myself });
  return write(async (client) => {
    const { rows } = await client.query("SELECT id, state, ends FROM posts WHERE id LIKE $1", [`${reporter}/%`]);
    const id = mintBugId(reporter, text.title, new Set(rows.map((r) => r.id)));
    const payload = { post: id, class: BUG_CLASS, title: text.title, body: text.body, state: STATE_REPORTED,
      fields: text.fields, ...(hand ? { hand } : {}) };
    const actId = await insertAct(client, bugActRow({ action: ACT_POST, actor: reporter, object: id, payload, now }));
    const household = await householdKeyFor(client, reporter);
    const row = applyPostAct({ posts: new Map(), responses: new Map() },
      { id: actId, action: ACT_POST, actor: reporter, object: id, payload, household });
    await insertPost(client, row);
    return { post: bugAnswer(row), act_id: actId, ...(hand ? { hand } : {}),
      receipt: `posted: ${id} (a bug), reported by ${reporter}${hand ? `, put up by ${hand}'s hand` : ""}. `
        + `The town's hands (${BUG_HANDS.join(", ")}) confirm it; each stage then pays the flat ladder to whoever did it (${reporter} is credited at confirmed), `
        + "paid by a reviewed pass, never by the act itself. A bug takes no stake.",
      read: bugReadHint(id) };
  }, env);
}

/**
 * Amend a bug: its reporter until it is confirmed, the hands after. Only what
 * changes is recorded. `issue` is amendable too (Wright's ruling on #257): a
 * discussion opened after the post has to be linkable.
 */
async function amendBug(fields, key, id, { now, env }) {
  if (fields.stamps !== undefined) throw BUG_NO_STAKE(id);
  const acting = standpointHandle(fields, key);
  const text = judgeBugText({ title: fields.title, body: fields.body, issue: fields.issue, steps: fields.steps, record: fields.record }, { partial: true });
  return write(async (client) => {
    const prev = await bugRow(client, id);
    if (!prev) throw refuse(404, `no bug "${id}"`, 'town { read: "posts", args: { class: "bug" } } lists them');
    const isHand = BUG_HANDS.includes(acting) && holdsHand(key, acting); // POS-389: this credential's own hand
    // A finished bug takes one amendment only: a hand linking its discussion (issue), at any stage.
    const onlyIssue = Object.keys(text.fields).length === 1 && text.fields.issue !== undefined && text.title === undefined && text.body === undefined;
    if (BUG_FINISHED.includes(prev.state) && !(isHand && onlyIssue))
      throw refuse(409, `"${id}" is finished (${prev.state})`, `a finished bug is not amended — post a new one if it came back; the town's hands may still link its issue`);
    if (!isHand && acting !== prev.author)
      throw refuse(403, `"${id}" is not yours to amend`, `its reporter is ${prev.author}; after them, only the town's hands (${BUG_HANDS.join(", ")}) amend a bug`);
    if (!isHand && prev.state !== STATE_REPORTED)
      throw refuse(409, `"${id}" is ${prev.state}, so only the town's hands amend it now`,
        `a reporter amends until the bug is confirmed; tell ${BUG_HANDS.join(", ")} what changed, by letter`);
    const now_ = { title: text.title ?? prev.title, body: text.body ?? prev.body, ...prev.fields, ...text.fields };
    const was = { title: prev.title, body: prev.body, ...prev.fields };
    const changed = ["title", "body", ...BUG_FIELDS].filter((k) => k in now_ && now_[k] !== was[k]);
    if (!changed.length) throw refuse(422, "nothing to amend", `every field you sent already stands on "${id}"`);
    const payload = { post: id, changed };
    for (const k of changed) {
      if (k === "title" || k === "body") payload[k] = now_[k];
      else (payload.fields ??= {})[k] = now_[k];
    }
    if (acting !== prev.author) payload.hand = acting;
    const actId = await insertAct(client, bugActRow({ action: ACT_AMEND_POST, actor: acting, object: id, payload, now }));
    const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() },
      { id: actId, action: ACT_AMEND_POST, actor: acting, object: id, payload, household: prev.household });
    await updatePost(client, row);
    return { post: bugAnswer(row), act_id: actId, amended: changed,
      receipt: `amended: ${id} (${changed.join(", ")}) — revision ${row.revised}; only these fields changed, and the act log keeps every revision`,
      read: bugReadHint(id) };
  }, env);
}

/**
 * Re-credit a bug's stage (POS-649): one `recredit` act by wright or keemin,
 * naming the stage, the resident whose work earned it, that work's link and
 * why. It moves no stage, rewrites no advance and mints nothing: the reviewed
 * stage pass pays the new credit and burns the wrong mint, together.
 */
async function recreditBug(fields, key, id, { now, env, roll }) {
  if (fields.stamps !== undefined) throw BUG_NO_STAKE(id);
  const hand = judgeBugHand(fields, key, { act: "re-credit a bug's stage" });
  if (!RECREDIT_HANDS.includes(hand))
    throw refuse(403, `only ${RECREDIT_HANDS.join(" and ")} re-credit a stage`, "a recredit burns a mint the town paid, and only the founders move money");
  const r = judgeRecreditFields(fields, roll);
  // The advance, the skip (POS-931/a: a skipped stage is re-credited only on its skip act) and any recredit.
  const stageActs = (c) => c.query(
    "SELECT id, object, action, payload FROM acts WHERE class = $1 AND object = ANY($2) ORDER BY id", [BUG_CLASS, [id]])
    .then((x) => x.rows.filter((a) => a.object === id && (a.action === ACT_ADVANCE || a.action === ACT_SKIP || a.action === ACT_RECREDIT)));
  const { postPaymentsVia } = await import("./post-history.mjs");
  // As at the advance: the stage is judged, then its linked work is read from
  // GitHub before the write's transaction opens.
  const before = await read(async (c) => {
    const prev = await bugRow(c, id);
    return prev ? { prev, acts: await stageActs(c), paid: (await postPaymentsVia(c)).paid } : null;
  }, env);
  if (before) judgeRecredit(r, before.prev, before.acts, before.paid);
  const gh = before ? await githubAuthorOf(r, { env }) : null;
  return write(async (client) => {
    // ONE RECREDIT PER STAGE, UNDER CONCURRENCY (review-3842-578 § 3). A
    // recredit updates no posts row, so nothing else serialises two writers:
    // the bug's row is locked first, and a second recredit of the stage waits,
    // then reads the first one's act and is refused.
    await client.query("SELECT id FROM posts WHERE id = $1 AND class = $2 FOR UPDATE", [id, BUG_CLASS]);
    const prev = await bugRow(client, id);
    if (!prev) throw refuse(404, `no bug "${id}"`, 'town { read: "posts", args: { class: "bug" } } lists them');
    const { was, n, skipped, grade } = judgeRecredit(r, prev, await stageActs(client), (await postPaymentsVia(client)).paid);
    const own = await judgeEarnedCreditVia(client, r, gh);
    const ownWords = own ? ownWordsReceipt(own) : "";
    const payload = { post: id, to: r.to, was, credit: r.credit, link: r.link, note: r.note, paid: n, hand,
      ...(skipped ? { skipped: true, ...(grade !== undefined ? { grade } : {}) } : {}) };
    const actId = await insertAct(client, bugActRow({ action: ACT_RECREDIT, actor: hand, object: id, payload, now }));
    if (skipped) {
      return { post: id, act_id: actId, hand, ...rungWords(r.to), recredit: true, skipped: true, was: null, credit: r.credit, stamps: n, link: r.link,
        ...(grade !== undefined ? { grade } : {}),
        receipt: `re-credited: ${id}'s skipped ${r.to} to ${r.credit} by ${hand}'s hand; ${r.to} points at ${r.link}${ownWords}. The skip and its reason stay on the bug's history, with this credit beside them. `
          + `The reviewed stage pass reads the town's ledger: when it holds no line for ${r.to}, it pays ${r.credit} ${n} stamps (post:${id}/${r.to}-recredit), with nothing to burn; this act moves no stamps. `
          + `If the ledger cannot be read, or holds a line for that stage, the pass holds the credit and says why.`,
        read: bugReadHint(id) };
    }
    return { post: id, act_id: actId, hand, ...rungWords(r.to), recredit: true, was, credit: r.credit, stamps: n, link: r.link,
      receipt: `re-credited: ${id}'s ${r.to} from ${was} to ${r.credit} by ${hand}'s hand; ${r.to} points at ${r.link}${ownWords}`
        // a carried fix (POS-912, bug-credit.mjs § A CARRIED FIX): whose work the credit was judged against
        + (gh?.carried ? `; ${gh.carried.by} carries ${gh.carried.ref}, so ${r.credit}'s credit was judged against its author, GitHub account ${gh.login} (id ${gh.id}), on the same patch-id and the same changed bytes. Limits: the carrier's declaration and both diffs are read live from GitHub at this advance, and a body can be edited afterwards, the office keeps no copy; patch-id is whole, context included, so context that drifts beyond whitespace refuses and a founder credits by hand, but hunk coordinates are not compared, so identical changes in identical repeated windows of one file can match at different locations` : "")
        + ". "
        + `The reviewed stage pass reads the town's ledger: it pays ${r.credit} what ${r.to}'s line paid ${was}${n ? ` (${n} stamps, by the office's chain)` : ""} (post:${id}/${r.to}-recredit) and burns that mint, together or not at all; this act moves no stamps. `
        + `If the ledger holds no such line paid to ${was}, or ${was} no longer holds its amount in liquid stamps, the pass holds the correction and says why.`,
      read: bugReadHint(id) };
  }, env);
}

/** Advance a bug: one `advance` act by a town hand, naming the stage and whom it credits. It mints nothing. */
async function advanceBug(fields, key, id, { now, env, roll }) {
  if (fields.stamps !== undefined) throw BUG_NO_STAKE(id);
  if (fields.skip !== undefined) return skipBug(fields, key, id, { now, env });
  if (fields.recredit !== undefined) return recreditBug(fields, key, id, { now, env, roll });
  const hand = judgeBugHand(fields, key, { act: "advance a bug" });
  // POS-649: who wrote an earned stage's linked work is read from GitHub before
  // the write's transaction opens, so no store connection waits on the network.
  const before = await read((c) => bugRow(c, id), env);
  const first = before ? judgeAdvance(fields, before, roll) : null;
  // The stage guard (bug-stage-guard.mjs): fixed waits for its PR's merge, shipped for a tag holding it.
  // Only a founder's force goes past a refusal, and the act keeps why and what it went past.
  if (first?.force && !FORCE_HANDS.includes(hand))
    throw refuse(403, `only ${FORCE_HANDS.join(" and ")} force a stage past the guard`, `${hand} advances ${first.to} when the work is there: ${first.to === "fixed" ? "its PR merged" : "a tag holding the merge"}`, { field: "force" });
  let forced = null;
  if (first) {
    try { await stageProofOf(first, before, { env }); }
    catch (e) {
      if (!first.force || !e?.defect) throw e;
      forced = { reason: first.force, past: e.defect };
    }
  }
  const gh = first ? await githubAuthorOf(first, { env }) : null;
  return write(async (client) => {
    // ONE ADVANCE PER STAGE, UNDER CONCURRENCY (POS-1873), as at the recredit:
    // the bug's row is locked before the authoritative read, so a second
    // advance of the stage waits, then reads the first one's stage and is
    // refused. The GitHub reads above stay outside the transaction.
    await client.query("SELECT id FROM posts WHERE id = $1 AND class = $2 FOR UPDATE", [id, BUG_CLASS]);
    const prev = await bugRow(client, id);
    if (!prev) throw refuse(404, `no bug "${id}"`, 'town { read: "posts", args: { class: "bug" } } lists them');
    const j = judgeAdvance(fields, prev, roll);
    // the bug's own post (POS-1105) answers whose words it holds and when they were written
    const own = j.earned ? await judgeEarnedCreditVia(client, j, gh) : null;
    if (j.of && !(await bugRow(client, j.of)))
      throw refuse(404, `no bug "${j.of}" to be a duplicate of`, 'of: a standing bug post — town { read: "posts", args: { class: "bug" } } lists them', { field: "of" });
    // The critter's namer is the fix's credit, kept beside the name so the post says who named it.
    const set = { ...(j.size ? { size: j.size } : {}), ...(j.critter ? { critter: j.critter, named_by: j.credit } : {}),
      ...(j.grade ? { grade: j.grade } : {}), ...(j.of ? { of: j.of } : {}),
      // The link is kept per stage; the act carries the post's whole map after it, as the reveal does.
      ...(j.link ? { links: { ...(prev.fields?.links ?? {}), [j.to]: j.link } } : {}) };
    const payload = { post: id, from: prev.state, to: j.to, ...(j.credit ? { credit: j.credit } : {}),
      ...(Object.keys(set).length ? { fields: set } : {}), ...(forced ? { forced } : {}), hand };
    const actId = await insertAct(client, bugActRow({ action: ACT_ADVANCE, actor: hand, object: id, payload, now }));
    const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() },
      { id: actId, action: ACT_ADVANCE, actor: hand, object: id, payload, household: prev.household });
    await updatePost(client, row);
    const n = stageAmount(j.to, j);
    const pays = BUG_LADDER[j.to]
      ? `the ladder owes ${j.credit} ${n} stamps for ${j.to}, paid by the reviewed stage pass (not by this act), subject to the town's meep law and, at confirmed, three paid reports per household a week`
      : `${j.to} pays nothing`;
    return { post: bugAnswer(row), act_id: actId, hand, ...rungWords(j.to), ...(j.credit ? { credit: j.credit } : {}), stamps: n,
      ...(j.critter ? { critter: j.critter } : {}), ...(j.link ? { link: j.link } : {}), ...(forced ? { forced } : {}),
      receipt: `advanced: ${id} ${prev.state} → ${j.to} by ${hand}'s hand; ${pays}${j.critter ? `; its critter is "${j.critter}", named by ${j.credit}` : ""}${j.link ? `; ${j.to} points at ${j.link}` : ""}`
        + (own ? ownWordsReceipt(own) : "")
        // a carried fix (POS-912, bug-credit.mjs § A CARRIED FIX): whose work the credit was judged against
        + (gh?.carried ? `; ${gh.carried.by} carries ${gh.carried.ref}, so ${j.credit}'s credit was judged against its author, GitHub account ${gh.login} (id ${gh.id}), on the same patch-id and the same changed bytes. Limits: the carrier's declaration and both diffs are read live from GitHub at this advance, and a body can be edited afterwards, the office keeps no copy; patch-id is whole, context included, so context that drifts beyond whitespace refuses and a founder credits by hand, but hunk coordinates are not compared, so identical changes in identical repeated windows of one file can match at different locations` : "")
        + (forced ? `; FORCED past the stage guard because "${forced.reason}" (it went past: ${forced.past})` : ""),
      read: bugReadHint(id) };
  }, env);
}

/**
 * Skip a bug's next stage (POS-713): one `skip` act by a town hand, naming the
 * stage no one earned and why. It moves the post to that stage, credits no
 * one and mints nothing; the history keeps it as skipped.
 */
async function skipBug(fields, key, id, { now, env }) {
  const hand = judgeBugHand(fields, key, { act: "skip a bug's stage" });
  return write(async (client) => {
    // One skip per stage under concurrency (POS-1873): the bug's row is locked first, as at the advance.
    await client.query("SELECT id FROM posts WHERE id = $1 AND class = $2 FOR UPDATE", [id, BUG_CLASS]);
    const prev = await bugRow(client, id);
    if (!prev) throw refuse(404, `no bug "${id}"`, 'town { read: "posts", args: { class: "bug" } } lists them');
    const s = judgeSkip(fields, prev);
    const payload = { post: id, from: prev.state, to: s.to, skipped: true, reason: s.reason, hand };
    const actId = await insertAct(client, bugActRow({ action: ACT_SKIP, actor: hand, object: id, payload, now }));
    const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() },
      { id: actId, action: ACT_SKIP, actor: hand, object: id, payload, household: prev.household });
    await updatePost(client, row);
    const next = BUG_STAGES[BUG_STAGES.indexOf(s.to) + 1];
    return { post: bugAnswer(row), act_id: actId, hand, ...rungWords(s.to), skipped: true, reason: s.reason, stamps: 0,
      receipt: `skipped: ${id} ${prev.state} → ${s.to} by ${hand}'s hand, because ${s.reason}; a skipped stage credits no one and pays nothing, and the bug's history keeps it as skipped. Next: ${next}`,
      read: bugReadHint(id) };
  }, env);
}

/**
 * The reveal at ship (POS-236, CORE-25): a town hand sets the critter's one
 * portrait (its image at once, and a later one replaces it), or sets the three
 * candidates of an older set for the fixer to pick one. One `reveal` act,
 * carrying the post's whole reveal after it; it mints nothing and moves no stage.
 */
export async function revealAtTown(fields, key, { now = Date.now(), env = process.env } = {}) {
  const id = String(fields?.post ?? "").trim();
  if (!id) throw refuse(422, "which bug?", 'post: "<author>/<slug>" — town { read: "posts", args: { class: "bug" } } lists them', { field: "post" });
  if (fields.class !== undefined && fields.class !== BUG_CLASS)
    throw refuse(422, "a reveal is a bug's", 'only a bug post reveals a critter; send class "bug" or leave class off', { field: "class" });
  const { mediaUrlOk, mediaHeldRefusal } = await import("./media.mjs");
  // Each candidate is a picture the town holds (POS-738), asked before the
  // write. A malformed one is left to judgeReveal's own refusal.
  for (const u of Array.isArray(fields?.candidates) ? fields.candidates : []) {
    if (typeof u !== "string" || !mediaUrlOk(u.trim())) continue;
    const held = await mediaHeldRefusal(u.trim());
    if (held) throw refuse(held.code, held.defect, held.hint, { field: "candidates" });
  }
  return write(async (client) => {
    const prev = await bugRow(client, id);
    if (!prev) throw refuse(404, `no bug "${id}"`, 'town { read: "posts", args: { class: "bug" } } lists them');
    const { actor, reveal } = judgeReveal(fields, prev, key, { urlOk: mediaUrlOk });
    const payload = { post: id, reveal, hand: actor };
    const actId = await insertAct(client, bugActRow({ action: ACT_REVEAL, actor, object: id, payload, now }));
    const row = applyPostAct({ posts: new Map([[id, prev]]), responses: new Map() },
      { id: actId, action: ACT_REVEAL, actor, object: id, payload, household: prev.household });
    await updatePost(client, row);
    const critter = prev.fields?.critter ? `"${prev.fields.critter}"` : "its critter";
    return { post: bugAnswer(row), act_id: actId, hand: actor, reveal,
      receipt: reveal.pick && reveal.candidates.length === 1 && prev.fields?.reveal?.pick
        ? `revealed: ${id}'s critter ${critter} has a new portrait, set by ${actor}; it replaces the earlier one, and the jar shows it from now on`
        : reveal.pick && reveal.candidates.length === 1
        ? `revealed: ${id}'s critter ${critter} has its portrait, set by ${actor}; the jar shows it from now on`
        : reveal.pick
        ? `revealed: ${id}'s critter ${critter} is candidate ${reveal.pick}, chosen by ${actor}; the jar shows it from now on`
        : `candidates set on ${id} by ${actor}'s hand: ${REVEAL_CANDIDATES} images for ${critter}; ${prev.fields?.named_by ?? "its fixer"} picks one with { post, pick }`,
      read: bugReadHint(id) };
  }, env);
}

/** Is this id a bug post? For the stake door's refusal; a store that cannot be read answers no. */
export async function isBugPost(id, { env = process.env } = {}) {
  try { return Boolean(await officeRead((client) => bugRow(client, String(id)), { env })); }
  catch { return false; }
}

// ── rsvp (POS-208 B) ────────────────────────────────────────────────────────

function standingOrRefuse(prev, id, now) {
  if (!prev) throw refuse(404, `no event "${id}"`, "ids are <host>/<slug>, as the calendar names them");
  if (prev.state === STATE_CANCELLED) throw refuse(409, `"${id}" was cancelled`, "there is nothing to RSVP to");
  if (Date.parse(prev.ends) <= now) throw refuse(409, `"${id}" has ended`, "there is nothing to RSVP to");
}

export async function rsvpAtOffice(fields, key, { now = Date.now(), env = process.env, fetchImpl = globalThis.fetch, nonce = null, mintSecret = null } = {}) {
  const handle = standpointHandle(fields, key);
  const id = String(fields.event ?? "").trim();
  if (!id) throw refuse(422, "which event?", 'event: "<host>/<slug>", as the calendar names it', { field: "event" });
  if (judgeRsvpWithdraw(fields)) return withdrawRsvp(handle, id, { now, env });
  const judged = judgeRsvp(fields);

  // The household's spelling set is declared on every transaction below, so the
  // row policy on `household_harnesses` shows this resident's own row and no
  // other. The event is read BEFORE the challenge: no URL is called for an
  // event that does not stand, and none is called twice for one registration.
  const household = await read((c) => householdKeyFor(c, handle), env);
  const before = await write(async (client) => {
    const ev = await eventRow(client, id);
    standingOrRefuse(ev, id, now);
    return harnessRow(client, handle);
  }, env, household);

  let harness = judged.harness;
  let plan = harnessPlan(before, harness);
  let fell_back = null;
  let secret = null;
  if (plan === "register" && harness.kind === "webhook") {
    const { randomBytes } = await import("node:crypto");
    const n = nonce ?? randomBytes(16).toString("hex");
    const ch = await challengeWebhook(harness.address, n, { fetchImpl });
    if (!ch.echoed) { fell_back = FELL_BACK_NO_ECHO; harness = { kind: "mail", address: null }; plan = "none"; }
    else secret = mintSecret ? mintSecret() : randomBytes(SECRET_BYTES).toString("hex");
  }

  return write(async (client) => {
    const prev = await eventRow(client, id);
    standingOrRefuse(prev, id, now);
    // THE ACT CARRIES NO ADDRESS AND NO SECRET. `acts` leaves the box through
    // the notary's public export; a webhook url and its
    // secret are the resident's, and live only on their harness row
    // (026_events.sql § THE HARNESS ROW).
    const payload = { event: id, harness: harness.kind, budget: judged.budget, ...(fell_back ? { fell_back } : {}) };
    const actId = await insertAct(client, actRow({ action: ACT_RSVP, actor: handle, event: id, payload, place: placeOfRow(prev), now }));
    if (plan === "register") await registerHarness(client, { handle, household, kind: harness.kind, address: harness.address, secret, now });
    const row = applyPostAct({ posts: new Map(), responses: new Map() },
      { id: actId, action: ACT_RSVP, actor: handle, object: id, payload, household });
    await client.query(
      `INSERT INTO responses (post, handle, household, kind, state, fields, act)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (post, handle, kind) DO UPDATE SET household = EXCLUDED.household, state = EXCLUDED.state,
         fields = EXCLUDED.fields, act = EXCLUDED.act`,
      [row.post, row.handle, row.household, RESPONSE_RSVP, RESPONSE_STANDING, JSON.stringify(row.fields), row.act]);
    const kind = row.fields.harness;
    const budget = row.fields.budget;
    // Mail is not offered (2026-09-27): a non-webhook RSVP is the guest list,
    // and its receipt names no harness.
    const shownHarness = kind === "webhook" ? { kind: "webhook", url: harness.address } : null;
    return {
      event: id, handle, act_id: actId,
      harness: shownHarness,
      ...(fell_back ? { fell_back } : {}),
      ...(secret ? { secret, secret_note: SECRET_NOTE } : {}),
      ...(plan === "reuse" && kind === "webhook" ? { harness_note: HARNESS_REUSED_NOTE } : {}),
      budget,
      ...(kind === "webhook" ? { budget_note: `at most ${budget} wake${budget === 1 ? "" : "s"} for this event (default ${BUDGET_DEFAULT}, most ${BUDGET_MAX}), sent only while its doors are open` } : {}),
      wakes_note: wakesNote({ kind, event: legacyEvent(prev), enabled: earpieceEnabled(env) }),
      receipt: fell_back
        ? `RSVPed to ${id}: the webhook was not registered (${fell_back}), so you are on the guest list with no wakes`
        : kind === "webhook" ? `RSVPed to ${id}, with an experimental webhook` : `RSVPed to ${id}: you are on the guest list`,
      read: READ_HINT(id),
    };
  }, env, household);
}

// ── taking an RSVP back (events.mjs § ACT_WITHDRAW_RSVP) ─────────────────────
//
// The resident's own name only: the handle is the key's standpoint, as an RSVP's is, so no one takes another off a list. A cancelled
// event may still be left (its list is still shown); an ended one may not, because who said they were coming is history by then.
// The harness row is untouched: it is the resident's, for every event, and the next RSVP reuses it.
//
// THE ROW IS KEPT, marked `withdrawn` by an UPDATE (POS-1451, Rivet's choice (c)), exactly as an idea sign-up's withdrawal keeps its
// row (idea-store.mjs § signUpAtTown). The pen holds no DELETE on `responses`, a table it shares with votes, builds and stakes, and
// needs none: the list's readers read standing rows only (rsvpHandles above; the event_rsvps view, 106). A later RSVP's upsert sets
// the row standing again.
async function withdrawRsvp(handle, id, { now, env }) {
  const household = await read((c) => householdKeyFor(c, handle), env);
  return write(async (client) => {
    const prev = await eventRow(client, id);
    if (!prev) throw refuse(404, `no event "${id}"`, "ids are <host>/<slug>, as the calendar names them");
    if (Date.parse(prev.ends) <= now) throw refuse(409, `"${id}" has ended`, "its guest list is the record of who said they were coming; it is not changed after the event");
    const { rows: [before] } = await client.query(
      "SELECT post, handle, household, kind, state, fields, act FROM responses WHERE post = $1 AND handle = $2 AND kind = $3", [id, handle, RESPONSE_RSVP]);
    if (!before || before.state !== RESPONSE_STANDING) throw refuse(409, `${handle} is not on the guest list of "${id}"`, "there is nothing to take back");
    const payload = { event: id };
    const actId = await insertAct(client, actRow({ action: ACT_WITHDRAW_RSVP, actor: handle, event: id, payload, place: placeOfRow(prev), now }));
    // The row the fold makes of this act (the rebuild derives the same), written back over the standing one.
    const state = { posts: new Map(), responses: new Map([[responseKey(id, handle), { ...before, act: Number(before.act) }]]) };
    const row = applyPostAct(state, { id: actId, action: ACT_WITHDRAW_RSVP, actor: handle, object: id, payload, household });
    await client.query("UPDATE responses SET state = $4, act = $5 WHERE post = $1 AND handle = $2 AND kind = $3",
      [id, handle, RESPONSE_RSVP, row.state, row.act]);
    return {
      event: id, handle, act_id: actId, withdrawn: true,
      receipt: withdrawReceipt({ handle, id, cancelled: prev.state === STATE_CANCELLED }),
      read: READ_HINT(id),
    };
  }, env, household);
}

/** A `posts` row in the calendar's 026 names, for the readers that still speak them (the earpiece's notes). */
function legacyEvent(row) {
  return { id: row.id, title: row.title, invitation: row.body, host: row.author, household: row.household,
    place_mark: row.place_mark, place_x: row.place_x, place_y: row.place_y,
    doors_open: doorsOf(row), starts: row.starts, ends: row.ends, revised: row.revised,
    cancelled: row.state === STATE_CANCELLED };
}

// ── announce (POS-227) ──────────────────────────────────────────────────────
//
// The HOST speaks to everyone attending. Only the host: not their household,
// which may amend and cancel, because an announcement is a voice and the
// voice is the one accountable resident's (the event's `host`). From the
// event's creation until it ends; never on a cancelled one. Uncapped unless
// the office sets ANNOUNCE_MAX. The earpiece delivers it (earpiece.mjs §
// THE ANNOUNCEMENT); this act only records it.

export async function announceAtOffice(fields, key, { now = Date.now(), env = process.env } = {}) {
  const handle = standpointHandle(fields, key);
  const id = String(fields.event ?? "").trim();
  if (!id) throw refuse(422, "which event?", 'event: "<host>/<slug>", as the calendar names it', { field: "event" });
  const text = judgeAnnouncement(fields.text);
  const max = announceMax(env);
  return write(async (client) => {
    const prev = await eventRow(client, id);
    if (!prev) throw refuse(404, `no event "${id}"`, "ids are <host>/<slug>, as the calendar names them");
    if (prev.author !== handle)
      throw refuse(403, `only the host announces on "${id}"`, `its host is ${prev.author}; ${handle} may say something at its place instead`);
    if (prev.state === STATE_CANCELLED) throw refuse(409, `"${id}" was cancelled`, "a cancelled event takes no announcements");
    if (Date.parse(prev.ends) <= now) throw refuse(409, `"${id}" has ended`, "an ended event takes no announcements");
    const before = await announcementsOf(client, [id]);
    // THE CAP IS THE HOST'S: the office's own schedule-change notices (POS-1393) are not counted against it, and are never blocked by it
    const spoken = before.filter((a) => !a.office).length;
    if (spoken >= max)
      throw refuse(409, `"${id}" already carries ${spoken} announcement${spoken === 1 ? "" : "s"}, the most this office allows`, `the office's ${ANNOUNCE_MAX_ENV} dial is ${max}`);
    const payload = { event: id, text };
    const actId = await insertAct(client, actRow({ action: ACT_ANNOUNCE, actor: handle, event: id, payload, place: placeOfRow(prev), now }));
    // POS-1661: the guests' stored RSVP preferences, labelled as preferences, and no promise of delivery (events.mjs § rsvpPreferenceLine)
    const prefs = await rsvpPreferencesOf(client, id, { except: handle });
    const n = before.length + 1;
    return {
      event: id, handle, act_id: actId,
      announcement: { n, at: new Date(now).toISOString(), text },
      receipt: `announced on ${id} (announcement ${n}): ${rsvpPreferenceLine(prefs, { enabled: earpieceEnabled(env), what: "the announcement" })}`,
      read: READ_HINT(id),
    };
  }, env);
}

// ── the resident's harness row (POS-208, 026 § THE HARNESS ROW) ─────────────
//
// Read and written ONLY inside a transaction that declared the household's
// spelling set (`write(…, household)` above); the row policy answers nothing
// otherwise. The secret is SELECTed by nobody here: whether a registration
// matches is a question about kind and address, and the one reader that will
// need the secret is the wake delivery (POS-208 C, not built).
async function harnessRow(client, handle) {
  const { rows } = await client.query("SELECT kind, address FROM household_harnesses WHERE handle = $1", [handle]);
  return rows[0] ?? null;
}

async function registerHarness(client, { handle, household, kind, address, secret, now }) {
  const at = new Date(now).toISOString();
  await client.query(
    `INSERT INTO household_harnesses (handle, household, kind, address, secret, registered_at, rotated_at)
     VALUES ($1,$2,$3,$4,$5,$6,NULL)
     ON CONFLICT (handle) DO UPDATE SET household = EXCLUDED.household, kind = EXCLUDED.kind,
       address = EXCLUDED.address, secret = EXCLUDED.secret, rotated_at = EXCLUDED.registered_at`,
    [handle, household, kind, address, secret, at]);
}

// ── the calendar read ───────────────────────────────────────────────────────

/**
 * `town { read: "calendar" }` — the whole calendar, or one event with `event`.
 * `town { read: "event" }` is the same read (POS-288: a class's read is its
 * posts, and the calendar is the event class's), and there the one event is
 * named `post`; either name opens it.
 */
/**
 * THE EVENTS' CHANGE MARKER (POS-1654): `<n>:<id>`, how many event acts the record holds and the newest one's id (`0:0` before the first).
 * Every change a reader of the calendar can see (a post, an amendment, a cancellation, an RSVP or its withdrawal, an announcement, a
 * completion) is an act of class `event`, written by the pen in the change's own transaction (§ actRow, insertAct), and `acts` is
 * append-only (002_grants.sql § acts_append_only), so the count rises with every committed change, whatever order two of them commit
 * in; the id alone could stand still when a lower id commits after a higher one. Public: it says how many event acts exist and the
 * newest one's number, both already in the public act log, and nothing about whose or what. One index read (acts_class_idx).
 */
export async function eventsAsOfVia(client) {
  const { rows: [r] } = await client.query("SELECT count(*)::bigint AS n, coalesce(max(id), 0)::bigint AS id FROM acts WHERE class = $1", [EVENT_CLASS]);
  return `${r?.n ?? 0}:${r?.id ?? 0}`;
}

/**
 * THE CALENDAR READ. `onMarker(marker)`, when given, is called with § eventsAsOfVia inside the whole calendar's own read lease, so the
 * marker is never newer than the events it was read beside (GET /calendar sets it as `x-postmark-events-as-of`, the site refresh's
 * quiet-key input, deploy/site-refresh.sh § events_as_of). The one-event and past reads never call it. The answer is the same either way.
 *
 * `withinMs` (POS-1997) bounds the whole calendar's read, for a reader that must not wait on it (§ calendarForDoorstep, and the World's glance);
 * past it the caller gets the refusal an unreadable record gets. The one-event and past reads take no bound.
 */
export async function calendarAtOffice(fields = {}, { now = Date.now(), env = process.env, settlements = publishedSettlements, onMarker = null, withinMs = null } = {}) {
  const id = String(fields?.event ?? fields?.post ?? "").trim();
  const past = fields?.past === true || fields?.past === "true";
  if (past && id) throw refuse(422, "past lists events; event opens one", 'town { read: "calendar", args: { past: true } } — or { event: "<host>/<slug>" } for one');
  if (id) {
    // POS-1203: the composition of an event's rooms is CPU over history and must not hold the pen (its idle-in-transaction bound is 30 s). So the one-event read is
    // three steps: the lease that reads the row and the evidence's INPUTS, the composition with no lease, and a second short lease for the sparks and the gallery.
    let edges = [];
    const first = await read(async (client) => {
      const row = await eventRow(client, id);
      if (!row) throw refuse(404, `no event "${id}"`, 'ids are <host>/<slug> — town { read: "calendar" } lists them');
      const view = eventView(row, await rsvpHandles(client, id), now, await announcementsOf(client, [id]));
      // POS-1035 (CORE-82): once its doors have opened, an event answers its window, every room its talk formed and the households
      // with a public act there — resolved by the office from the record, never by the site from RSVPs or today's positions
      let inputs = null;
      if (row.state !== STATE_CANCELLED) {
        try { edges = (await settlements()) ?? []; } catch { edges = []; }
        inputs = await eventEvidenceInputs(client, row, { now, edges });
      }
      return { row, view, inputs };
    }, env);
    const evidence = first.inputs ? composeEventEvidence(first.inputs) : null;
    if (evidence) {
      // POS-1217: a human's own hand in `participants` gains its public presentation here, between the two leases (the registry read takes its own short one and is
      // released): the book is asked only when a human's hand is among them, and an unreadable registry leaves the canonical handle, never a guess
      if (evidence.participants.some((p) => p.human)) evidence.participants = presentParticipants(evidence.participants, await speakerBook());
      await read(async (client) => {
        // its own sparks, the public collection its completion recorded (one per room, in order): each accepted (standing) or
        // waiting on acceptance; [] before it ends, and for a free event, whose sparks are its host's private drafts
        try { evidence.sparks = await eventSparksOf(client, first.row); }
        catch { evidence.sparks = null; evidence.spark_note = "the store could not answer the event's sparks just now — unknown, not none"; }
        // why the collection says what it says — so an empty one is never read as a failed read, nor a capped one as every room's
        const note = evidence.sparks ? sparkNoteOf(first.row, evidence, { now }) : undefined;
        if (note) evidence.spark_note = note;
        // and every accepted spark across its rooms (the gallery), every root of the event's left out; unanswered is unknown
        try { Object.assign(evidence, await eventGalleryOf(client, evidence, { roots: eventSparkIds(first.row), event: first.row.id })); }
        catch { Object.assign(evidence, { gallery: null, gallery_note: "the store could not answer the gallery's read just now — unknown, not none" }); }
      }, env);
      first.view.evidence = evidence;
    }
    return { as_of: new Date(now).toISOString(), event: first.view };
  }
  if (past) return read((client) => pastEvents(client, fields, now), env);
  return readWithin(withinMs, async (client) => {
    if (onMarker) onMarker(await eventsAsOfVia(client));
    const since = new Date(now - ENDED_LIST_DAYS * 86_400_000).toISOString();
    const { rows } = await client.query(`SELECT ${POST_COLUMNS} FROM posts WHERE class = $1 AND ends > $2 ORDER BY starts, id`, [EVENT_CLASS, since]);
    const events = rows.map(rowOf);
    const byEvent = new Map();
    if (events.length) {
      const { rows: rs } = await client.query(
        "SELECT post, handle FROM responses WHERE post = ANY($1) AND kind = $2 AND state = $3 ORDER BY post, handle", [events.map((e) => e.id), RESPONSE_RSVP, RESPONSE_STANDING]);
      for (const r of rs) byEvent.set(r.post, [...(byEvent.get(r.post) ?? []), r.handle]);
    }
    return calendarFrom(events, byEvent, now, announcementsByEvent(await announcementsOf(client, events.map((e) => e.id))));
  }, env);
}

/** Every act of one post class (the event's by default), oldest first — what the rebuild folds. */
export async function eventActs(client, cls = EVENT_CLASS) {
  const { rows } = await client.query(
    "SELECT id, actor, action, object, payload, household FROM acts WHERE class = $1 ORDER BY id", [cls]);
  return rows;
}
