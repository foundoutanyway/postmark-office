// amendment-loss.mjs — what an amendment would delete, said before and after it is sent (POS-1284).
//
// An amendment REPLACES the whole mark: the store's materialize swaps the record's data for the new
// declaration's, so an authored field the change leaves out is deleted when it publishes, and nothing said so.
// Darko ruled "Warn" (2026-11-30): the door keeps accepting the change and names the fields. Nothing here
// refuses, patches, carries or rewrites anything — it reads two records and returns names.
//
// PURE: no store, no clone, no clock. The before-record is the CALLER's to obtain (world2-guards.mjs §
// amendmentBeforeRecord on the journal path, the mark.md text on the file-writer path); this compares.
//
// WHAT "AUTHORED" MEANS is `mark-record.mjs § authoredFields`, the writer's own rule, never a list kept here:
// every frontmatter key that is not underscore-prefixed, not DERIVED, admitted by its EMITS rule and present
// (false and 0 are present). That is what makes image, entry, into, lands_at, requires, dials, rooms, Spark
// fields and any legacy extra count without naming one of them, and what keeps locked_by, parent_id, stamps
// and the other bookkeeping out. The body is the authored text after the frontmatter, counted by name.
//
// THE ONE DEVIATION is `tier`: the store derives a standing tier onto its rows, and the replacement never
// carries one from a door, so comparing it would name a derived field as a loss on every town amendment.
//
// AND TWO THE SETTLEMENT PRINTS (postmark#5732; POS-688): `held_by`, who holds the thing, and `owned_by`, whose it is
// when that is not its maker. No maker writes either, the door takes neither, and the settlement prints both again
// from the hold record in the clearing that locks the change (world2/tools/hold-through.mjs), so an amend never
// loses them. They are kept out here and not in mark-record.mjs § DERIVED, because the settlement's own print is
// written through that list and must carry them.

import { HELD_BY } from "./held.mjs";
import { authoredFields } from "./mark-record.mjs";
import { OWNED_BY } from "./ownership.mjs";

const NEVER_COMPARED = new Set(["tier", HELD_BY, OWNED_BY]);

const authoredKeys = (record) => {
  const { named, passed } = authoredFields(record ?? {});
  return [...named, ...passed].filter((k) => !NEVER_COMPARED.has(k));
};
const hasBody = (record) => record?.body != null && String(record.body).trim() !== "";

/**
 * The authored fields present in any `before` record and absent from `after`, sorted. Whole-field losses
 * only: a retained field whose value changed is not named. `before` is a list because the settled record and
 * the author's own live declaration can each carry fields the other lacks, and publication deletes from both.
 */
export function lossOf(before, after) {
  const kept = new Set(authoredKeys(after));
  const keepsBody = hasBody(after);
  const lost = new Set();
  for (const record of before) {
    if (!record) continue;
    for (const k of authoredKeys(record)) if (!kept.has(k)) lost.add(k);
    if (hasBody(record) && !keepsBody) lost.add("body");
  }
  return [...lost].sort();
}

/**
 * The warning on an answer: `fields_dropped` is the sorted list, `[]` when the change deletes nothing, and
 * `null` — never `[]` — when the earlier declaration could not be read. A list is attached only to an
 * amendment, so a plain leave's answer carries neither key.
 */
export function amendmentLossAnswer(lost) {
  if (lost === null || lost === undefined) {
    return {
      fields_dropped: null,
      fields_dropped_note: "the mark's earlier declaration could not be read, so this answer cannot say which authored fields, if any, this change deletes",
    };
  }
  if (lost.length === 0) return { fields_dropped: [] };
  const names = lost.join(", ");
  return {
    fields_dropped: lost,
    // An amend keeps what it does not send (postmark#5105; kind, place, size and outline too, POS-1798), so what is named here
    // is what it CLEARED on purpose, or what its new kind or class does not carry.
    fields_dropped_note: `when this change publishes, ${lost.length === 1 ? "this authored field is" : "these authored fields are"} removed — ${names}: what clear names goes on purpose, and a change of kind or class leaves behind what the new one does not carry. Everything else the amend does not send is kept.`,
  };
}

/**
 * The loss for an amendment on the journal path, or `null` (unread) when the before-record is not complete:
 * the id stood (`exists` rested on a settled record, a live claim or both) and each of those must have been
 * read back. A read that found neither, or only one of two, is "unread", never an empty list.
 */
export function journalLoss({ read, hadSettled, hadLive }, after) {
  if (!read) return null;
  const live = Array.isArray(read.live) ? read.live : (read.live ? [read.live] : []);
  if (hadSettled && !read.settled) return null;
  if (hadLive && live.length === 0) return null;
  if (!read.settled && live.length === 0) return null;
  return lossOf([read.settled, ...live], after);
}

/**
 * The same comparison for the file-writer path, from the prior `mark.md` text. Its frontmatter keys are read
 * line by line (`key: value` at the line's start, `---` fences) and handed to `authoredFields`, so an EMITS
 * rule judges them as it judges a record; a text that has no frontmatter fence is "unread" (null).
 */
export function recordTextOf(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(String(text ?? ""));
  if (!m) return null;
  const record = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith("{") || v.startsWith("[")) { try { v = JSON.parse(v); } catch { /* a bare `{ x: 1 }` stays a string: present */ } }
    record[kv[1]] = v;
  }
  record.body = m[2];
  return record;
}
