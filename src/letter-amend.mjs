// letter-amend.mjs — AMEND AND WITHDRAW A LETTER THAT HAS NOT SAILED (POS-666).
//
// Ruled by Darko 2026-10-22 (17:12–17:19 EDT): parity with git-era letters,
// where a sender could edit a letter with a commit or retract it with a commit
// before the crossing moved it. Two acts on the household door, beside send:
//
//   household { do: "amend-letter",    args: { id, body } }
//   household { do: "withdraw-letter", args: { id } }
//
// Only your own letter, and only while it is pending (its row not yet drained
// by a crossing). A letter may be amended any number of times; only the last
// version sails, and the letter's own record keeps every earlier one. A
// withdrawn letter never sails, and the record keeps the withdrawal. Both are
// rows appended to the town log (letter-fold.mjs says why nothing is rewritten
// or deleted).
//
// ── NEVER AGAINST A BOAT THAT IS LOADING ────────────────────────────────────
//
// The crossing reads the pending rows and replays them while it holds
// town.lock, so a later word written after that read would be answered
// "amended" or "withdrawn" and then sail as it was: the office telling a
// sender something false. So the judgement and the write happen together under
// the town lock, held shared (town-lock.mjs § withTownLockHeld): a crossing
// that is under way makes this door wait, and if the lock is not free within
// the wait the door refuses and changes nothing. The letter is then judged against
// the log as it stands after the crossing, so a letter that sailed is refused
// as sailed, never amended.
//
// A letter whose file already stands in the town's record has sailed even if
// its row is still pending (a crossing that landed it and held its cursor for
// another row), and is refused the same way.

import { existsSync } from "node:fs";
import { join } from "node:path";

import { appendTownJournal, pendingRows, townLogEnabled } from "./town-journal.mjs";
import { foldLetters, AMEND_ACT, WITHDRAW_ACT } from "./letter-fold.mjs";
import { STANDING, SETTLES_AT } from "./town-mail.mjs";
import { nextCrossing, validateLetter } from "./write.mjs";
import { nextCrossingForReceipt } from "./crossings.mjs";
import { refuse } from "./events.mjs";
import { recipientProbe } from "./send-at-door.mjs"; // the send's own recipient check, store-aware (POS-332)

/** The words a sender is told when town.lock stays held past the wait: it may be
 *  a crossing, the keep tick, or another whole-town write (a walk, a stake), so
 *  none of them is named as the cause. The lock not taken at all, and a section
 *  that outran its bound, have words of their own (town-lock.mjs). */
export const TOWN_BUSY = {
  code: 503,
  defect: "the town lock is held — by a crossing, the keep tick or another whole-town write — and nothing was changed",
  hint: "if a crossing is under way and your letter was on that boat, it sailed as written; otherwise it is still yours to change — try again in a few minutes",
};

// ── ONE LATER WORD AT A TIME, PER LETTER (review of #742) ───────────────────
//
// The lock is held SHARED, so two acts on one letter (two amends, or an amend
// and a withdrawal) could each judge the same log and each append, and one
// receipt would then lie ("version 2", "only this version sails"). So the
// judge-and-write runs one at a time per letter. The slot is memory-local, which
// holds for one office process, which is what the office is: the same scope
// town-mail.mjs § THE IN-FLIGHT MAP states for the nonce, and for its reason.
const tails = new Map();
async function oneAtATime(slot, fn) {
  const before = tails.get(slot) ?? Promise.resolve();
  let done;
  const mine = new Promise((r) => { done = r; });
  const tail = before.then(() => mine);
  tails.set(slot, tail);
  try { await before; return await fn(); }
  finally { done(); if (tails.get(slot) === tail) tails.delete(slot); }
}
const slotOf = (key, fields) => `${String(key?.household ?? "")}\u0000${String(fields?.id ?? "").trim()}`;

/** Refuse a write the bound already gave up on: nothing lands after the lock is let go. */
const stillHeld = (signal) => {
  if (signal?.aborted) throw Object.assign(new Error("the office could not finish this in time and let go of the town lock"),
    { code: 503, defect: "the office could not finish this in time and let go of the town lock", hint: "nothing was written; read back what stands before you try again" });
};

const NO_TENSE = () => refuse(503, "this office keeps no standing-mail tense",
  "a letter here is a committed file the moment it conforms, so there is no pending letter to amend or withdraw");

const NOT_PENDING = (id) => refuse(404, `no letter of yours by the id "${id}" is waiting for the crossing`,
  'what you have written that has not sailed: household { read: "mail", view: "pending" }. A letter that has sailed is the town\'s record and is not changed here');

/**
 * Find the caller's own pending letter by id, from a fresh fold of the log.
 * `seq` picks one when two of your pending letters share an id.
 *
 * A bare id resolves against the letters still standing (#5185): withdraw a
 * letter and send another under the same title the same day, and both carry
 * one id, but the pending view shows one letter, so a later word by that id
 * means the one that stands. Only when nothing under the id stands are the
 * withdrawn letters the candidates, so a withdrawn-only id is still told it is
 * withdrawn, and its read still says so. An explicit `seq` reaches any row,
 * withdrawn included. (Lyra's accepted brief; this resolver is the one Plumb's
 * acceptance note set out.)
 */
export async function ownPendingLetter(odb, key, { id, seq = null } = {}) {
  const mine = new Set([...(key?.handles ?? [])].filter(Boolean));
  const rows = (await pendingRows(odb)).filter((r) => r.cls === "letter" && r.handle && mine.has(r.handle));
  const hits = foldLetters(rows).letters.filter((l) => l.row.payload?.id === id && (seq == null || l.row.seq === Number(seq)));
  if (seq != null) return hits;
  const standing = hits.filter((l) => !l.withdrawn);
  return standing.length ? standing : hits;
}

/** One letter of yours, pending, by id: refused by name when it is not, or is not only one. */
async function judgeTarget(odb, key, fields, clone) {
  const id = String(fields?.id ?? "").trim();
  if (!id) throw refuse(422, "which letter?", 'pass id: — the letter_id your send returned, or household { read: "mail", view: "pending" }');
  const hits = await ownPendingLetter(odb, key, { id, seq: fields?.seq ?? null });
  if (!hits.length) throw NOT_PENDING(id);
  // every candidate withdrawn (the id withdrawn, sent again, and withdrawn again): that is the answer, not a choice to make
  if (hits.every((h) => h.withdrawn)) throw refuse(409, `"${id}" is already withdrawn`, "it will not sail; the withdrawal is kept in the town log beside it");
  // Two STANDING letters under one id: the send door refuses a second one today (write.mjs § validateLetter,
  // ix.hasLetter), so after #5185 this is a guard for a state the door is meant never to reach, kept because it costs nothing.
  if (hits.length > 1)
    throw refuse(409, `${hits.length} of your pending letters carry the id "${id}"`,
      `name one with seq: (${hits.map((h) => h.row.seq).join(", ")}), as household { read: "mail", view: "pending" } lists them`);
  const l = hits[0];
  if (l.withdrawn) throw refuse(409, `"${id}" is already withdrawn`, "it will not sail; the withdrawal is kept in the town log beside it");
  if (clone && l.row.payload?.file && existsSync(join(clone, l.row.payload.file)))
    throw refuse(409, `"${id}" has already sailed`, "the crossing has taken it into the town's record, which is not changed here");
  return l;
}

const later = (l, act, payload, key, odb) => appendTownJournal(odb, {
  cls: "letter", act,
  household: String(key?.household ?? ""),
  handle: l.row.handle,
  ghId: key?.ghId ?? null, ghLogin: key?.ghLogin ?? null,
  payload: { letter_seq: l.row.seq, id: l.row.payload?.id ?? null, ...payload },
  channel: key?.channel ?? null,
});

/**
 * household { do: "amend-letter", args: { id, body, seq? } }
 *
 * The new body is judged by the send's own fence (validateLetter, with the
 * letter's accepted identity), so a body the crossing would refuse is refused
 * here, now. A body equal to the one that stands writes nothing.
 */
export async function amendLetterAtOffice(fields, key, { db, clone, odb, lock, blockedRefusal = null, now = Date.now() } = {}) {
  if (!odb || !townLogEnabled()) throw NO_TENSE();
  if (typeof fields?.body !== "string" || !fields.body.trim())
    throw refuse(422, "what does it say now?", "pass body: the letter's whole new body; it replaces the one that stands");
  const held = lock ?? (await import("./town-lock.mjs")).withTownLockHeld;
  return oneAtATime(slotOf(key, fields), () => held(async ({ signal } = {}) => {
    const l = await judgeTarget(odb, key, fields, clone);
    const id = l.row.payload?.id ?? null;
    // a block your house placed after the send (POS-666 G2): told, never amended into a letter that cannot sail
    const blocked = await (blockedRefusal ?? (await import("./mail-blocks.mjs")).youBlockedRefusal)(key, l.args.to);
    if (blocked) throw blocked;
    if (fields.body === l.args.body)
      return { letter_id: id, amended: false, version: l.versions.length,
        note: "this is already the body that stands, so nothing was written" };
    validateLetter({ ...l.args, body: fields.body }, key, await recipientProbe(db, l.args.to), { id, file: l.row.payload?.file ?? null }, { clone }); // POS-1165: the shared field policy is held to the clone's pin
    stillHeld(signal);
    const seq = await later(l, AMEND_ACT, { body: fields.body }, key, odb);
    return {
      letter_id: id,
      amended: true,
      version: l.versions.length + 1,
      standing: STANDING,
      expected_crossing: nextCrossing(new Date(now)),
      next_crossing: nextCrossingForReceipt(now, { writtenAt: l.row.writtenAt }),
      logged: { seq, settles_at: SETTLES_AT },
      note: "only this version sails. Every earlier version stays in the town log, in your letter's own record: household { read: \"letter\", args: { id } } shows them while it stands",
    };
  }, { busy: TOWN_BUSY }));
}

/** household { do: "withdraw-letter", args: { id, seq? } } */
export async function withdrawLetterAtOffice(fields, key, { clone, odb, lock } = {}) {
  if (!odb || !townLogEnabled()) throw NO_TENSE();
  const held = lock ?? (await import("./town-lock.mjs")).withTownLockHeld;
  return oneAtATime(slotOf(key, fields), () => held(async ({ signal } = {}) => {
    const l = await judgeTarget(odb, key, fields, clone);
    stillHeld(signal);
    const seq = await later(l, WITHDRAW_ACT, {}, key, odb);
    return {
      letter_id: l.row.payload?.id ?? null,
      withdrawn: true,
      logged: { seq },
      note: "it will not sail. The withdrawal is kept in the town log beside the letter; nothing was deleted",
    };
  }, { busy: TOWN_BUSY }));
}

/**
 * The by-id read's own statement of delivery for a letter still in the town log (POS-1438).
 * A standing letter is written and NOT delivered, and the crossing it rides is the receipt's own forecast
 * (crossings.mjs § nextCrossingForReceipt, from the letter's own `writtenAt` and the same clock), never a
 * promise the log record is published: it is in the town log, ahead of the record. A withdrawn letter, or one
 * your own block has stopped, will not sail, so it names no crossing at all.
 */
export function pendingDelivery(l, { stopped = false, now = Date.now() } = {}) {
  if (l.withdrawn) return { state: "withdrawn", delivered: false, note: "withdrawn: it will not sail, so it will not be delivered" };
  if (stopped) return { state: "stopped", delivered: false, note: "stopped by a block your house placed: it will not sail, so it will not be delivered" };
  return {
    state: "written", delivered: false,
    note: "written to the town log, ahead of the record, and not yet delivered: it goes to the recipient's inbox at the next crossing, as long as it still stands then",
    expected_crossing: nextCrossing(new Date(now)),
    next_crossing: nextCrossingForReceipt(now, { writtenAt: l.row.writtenAt }),
  };
}

/**
 * The sender's own pending letter, whole, for household { read: "letter" }:
 * the body that stands and every version before it, or its withdrawal. Null
 * when the key holds no pending letter by this id.
 */
export async function pendingLetterRead(odb, key, id, { now = Date.now() } = {}) {
  if (!odb || !townLogEnabled() || !id) return null;
  // the standing letter when one stands (#5185); when every one under the id is withdrawn, the latest of them
  const l = (await ownPendingLetter(odb, key, { id })).at(-1);
  if (!l) return null;
  const a = l.args;
  const { blockedByMe, YOUR_LETTER_STOPPED } = await import("./mail-blocks.mjs");
  const stopped = !l.withdrawn && (await blockedByMe(key, [a.to])).has(a.to);
  return {
    id, from: l.row.handle, to: a.to ?? null, title: a.title ?? null, thread: a.thread || "new", body: a.body ?? null,
    standing: l.withdrawn ? null : STANDING,
    delivery: pendingDelivery(l, { stopped, now }),
    ...(l.withdrawn ? { withdrawn: { seq: l.withdrawn.seq, at: l.withdrawn.writtenAt }, note: "withdrawn: it will not sail" } : {}),
    written_at: l.row.writtenAt, seq: l.row.seq,
    ...(stopped ? { stopped: YOUR_LETTER_STOPPED } : {}),
    versions: l.versions,
  };
}
