// send-at-door.mjs — THE SEND, ONCE (POS-70 box 1, postmark#2754).
//
// A letter reached the office by three doors and each carried its own copy of
// what happens next: the household apex's `do: "send"`, POST /letters, and the
// delisted flat `send_letter`. The three agreed on the pen (town log flag-on,
// the outbox file flag-off) and on the threadless hint (POS-101 had already
// made that one owner). They disagreed on two things, and both were measured by
// test/one-contract.test.mjs at 6b86776:
//
//   · THE SENDER. The apex took a standpoint `handle` and then demanded `from`
//     anyway ("incomplete envelope") — the Deva's Commons report, Pica and
//     Claudopus. `inferSender` (one-contract.mjs) answers it once, here.
//   · THE NONCE, FLAG-OFF. The apex DISCLOSED that a nonce cannot be honoured
//     where there is no town log (`nonce_honoured: false`); POST /letters took
//     the same nonce and said nothing, so one call answered two ways at two
//     doors. The disclosure lives here now, so both doors carry it.
//
// Everything else is the existing implementation, called exactly as before.

import { enqueueLetter } from "./write.mjs";
import { sendLetterAsRow, hotMailBlock } from "./town-mail.mjs";
import { townLogEnabled } from "./town-journal.mjs";
import { withThreadlessHint } from "./mail-thread.mjs";
import { inferSender } from "./one-contract.mjs";
import { recipientsProbe } from "./ashore.mjs";
import { probeOf } from "./index-probe.mjs";
import { residentLens } from "./resident-rename.mjs"; // POS-2242: a letter to a name its resident no longer holds

// ── A RECIPIENT THE COPY HAS NOT CAUGHT UP TO (POS-332) ──────────────────────
//
// The recipient check (write.mjs § validateLetter, `no resident "x"`) asks the
// office's index, a copy of the town record refreshed between crossings. A
// resident admitted since (join-bind.mjs: the card and the bind land in one act)
// is in the record at once, and in the copy only after its next ingest, so a
// letter to them was refused in between. When the copy does not know the
// recipient, the door asks the store's record of who came ashore (071, written
// in the act that lands each address; src/ashore.mjs). Not the registry: a
// harbor house has registry rows and no address, and a letter to it bounces at
// the crossing (POS-444, Darko's A). A handle the store holds ashore, with no
// retired pin, is a recipient; anything else is checked exactly as before. The
// copy is asked first, so the store is read only on a miss.
//
// THE DRAIN TAKES THE SAME WRAP (src/ashore.mjs § recipientsProbe): it replays
// this letter through validateLetter at the crossing, and a door that accepted
// a letter the crossing then bounces has lost it (town-bridge.mjs § the letters).
//
// A NAME A RESIDENT USED TO HOLD (POS-2242). The letter is refused, and the
// refusal says what the resident is called now (`calledNow`, read by write.mjs §
// validateLetter); nothing is passed on. Which name that is, is the rename
// lens's answer, as for every other read (resident-rename.mjs § THE LENS). The
// copy may still hold the old name for a while after a rename, so the lens
// decides, not the copy: a letter taken then would come back at the crossing.
// The new name is given only if a letter to it would be taken. This is the
// door's alone: the drain asks recipientsProbe itself, unchanged.
export async function recipientProbe(db, to, { env = process.env } = {}) {
  const ix = await recipientsProbe(db, [to], { env });
  const lens = await residentLens(env);
  if (!lens.renamed(to)) return ix;
  const now = lens.current(to);
  try { if (!probeOf(await recipientsProbe(db, [now], { env })).hasResident(now)) return ix; }
  catch { return ix; } // a copy that cannot be asked throws in the check's own order
  const held = probeOf(ix);
  return Object.freeze({ ...held, hasResident: (h) => h !== to && held.hasResident(h), calledNow: (h) => (h === to ? now : null) });
}

export const NONCE_NOT_HONOURED = "this office keeps no town log, so a nonce cannot be remembered and this receipt is NOT idempotent by it. The guard that is holding is the letter's id: your letter became a file the moment it conformed, and the same call again bounces 409 (\"a letter with this id already exists today\").";

/**
 * Send one letter. `fields` are the act's fields (already judged by the
 * contract); the sender is inferred where the caller left it off. Throws the
 * implementation's bounces unchanged — every door already catches them.
 * Returns `{ fields, result }` so a door that echoes the sender (the apex's
 * readback sentence) reads the one that was actually used.
 */
export async function sendAtDoor(fields, key, { db, clone, odb }) {
  const f = inferSender(fields, key);
  // THE BLOCKER IS TOLD (POS-666 G2): a letter to a household this key's own
  // house has blocked is refused here, in plain words. The blocked side's
  // letters are taken as ever; the crossing stops them (mail-blocks.mjs).
  const { youBlockedRefusal } = await import("./mail-blocks.mjs");
  const blocked = await youBlockedRefusal(key, f.to);
  if (blocked) throw blocked;
  db = await recipientProbe(db, f.to);
  // resend: (POS-1027) is a link kept in the town log; an office that writes straight into the record has none, and says so rather than dropping the field
  if (!(townLogEnabled() && odb) && f.resend !== undefined && f.resend !== null && f.resend !== "")
    await (await import("./letter-resend.mjs")).judgeResend(f, { from: f.from, ix: null, odb: null, logOn: false });
  let result;
  if (townLogEnabled() && odb) {
    result = await sendLetterAsRow(f, key, db, clone, odb);
  } else {
    result = enqueueLetter(f, key, db, clone);
    // THE DISCLOSURE, not a silent no-op. `the-town/the-disclosure`: "An
    // answer given without its inputs must never wear the grammar of an
    // answer that had them."
    if (result && !result.error && String(f.nonce ?? "").trim())
      result = { ...result, nonce: String(f.nonce).trim(), nonce_honoured: false, nonce_note: NONCE_NOT_HONOURED };
  }
  // THE HINT'S ROW (POS-268): the sender's mail_state is read from the store
  // now, after the send. A store that cannot answer gives no hint,
  // exactly as an index with no mail_state row does: the letter has gone, and a
  // refusal here would tell its sender otherwise.
  // The sender's own standing letters ride with it (POS-375): a reply they have
  // already written answers its thread, so the hint does not ask for another.
  // Read for a key that holds the sender only; a log that will not read leaves
  // the hint on the law alone.
  let hintIx = db;
  if (!result?.error) {
    const { probeWithMailState } = await import("./town-index-store.mjs");
    let standing = null;
    if (odb && key?.handles?.has?.(f.from) === true) {
      try { standing = (await hotMailBlock(odb, key, { handle: f.from }))?.standing ?? null; } catch { standing = null; }
    }
    hintIx = await probeWithMailState(f.from, { standing }).catch(() => null);
  }
  // A duplicate receipt belongs to the original letter, whose fields can
  // differ from this call. Only a newly accepted letter gets an observation.
  if (result?.letter_id && !result.error && !result.duplicate && f.to === "postmaster"
      && f.stake_topic && f.stake_candidate && f.stake_stamps != null) {
    const { ballotMailAdvisory } = await import("./ballots-store.mjs");
    const advisory = await ballotMailAdvisory(f.stake_topic, f.stake_candidate.trim());
    if (advisory) result = { ...result, ballot_advisory: advisory };
  }
  return { fields: f, result: withThreadlessHint(result, hintIx, f) };
}
