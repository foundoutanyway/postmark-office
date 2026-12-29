// CARRY: AN AMEND KEEPS WHAT IT DOES NOT SEND (postmark#5105; Darko 2026-12-02, "Carry, on the week 50 train";
// the clear shape, POS-1322: "Rivet's shape, with the version check only when the agent sends one").
//
// Until this module, an author's amend REPLACED the whole mark: an authored field the new declaration left out was
// deleted when it published (POS-1284 named the loss as `fields_dropped`, Darko's "Warn" of 2026-11-30). Umber's
// quern stone lost `portable: false` to a body-only amend and could be taken; Hartfield's kitchen shelf lost
// `capacity`, `holder`, `open` and `portable` to an amend that only added a picture.
//
// The ruled shape, as Wright posted it on postmark#5105 (comment 7364167371) and checked it (7365115646):
//   - leaving a field out keeps it: an author's amend keeps every authored field it does not mention;
//   - clearing is said out loud, by naming the field in `clear: [...]` on the same change;
//   - `false` and `0` are values, not deletions; an empty value or `null` never deletes anything;
//   - properties change one at a time (a class's properties are flat fields of the record, so this is the same rule);
//   - a mark's identity, its body, its place and shape, and a door's protected fields cannot be cleared;
//   - setting and clearing the same field in one change is refused, with a reason;
//   - the kept fields are read from ONE earlier version: the maker's own newest waiting declaration if there is one,
//     otherwise the published record (never a union of them);
//   - if that earlier version cannot be read, the change is refused, never applied as a whole-mark replacement;
//   - the answer lists what was kept, beside `fields_dropped`;
//   - a version check only when the agent sends one: `if_version` (named by the Office's lead on #1354), request
//     metadata and never authored, conditions the amend on the version of the same earlier declaration Carry reads.
//
// This module is pure: the two writers (world.mjs § journalLeaveMark, leave-exec.mjs) read the earlier version and
// hand it here, so the store lane and the git lane cannot carry by two different rules.

import { createHash } from "node:crypto";
import { HELD_BY } from "./held.mjs";
import { authoredFields } from "./mark-record.mjs";
import { OWNED_BY } from "./ownership.mjs";

/**
 * WHO HOLDS A THING AND WHOSE IT IS ARE THE SETTLEMENT'S TO PRINT (postmark#5732; POS-688): a maker never writes
 * either, and the settlement prints both from the hold record at every clearing. Carried from an earlier version, an
 * old `held_by` would tell the settlement that the maker's change came before the thing was set down, and a move the
 * maker made afterwards would be printed back to where it was set down (hold-through.mjs § holdPrintout, "the author's
 * word stands"). So neither is carried, and neither can be cleared.
 */
export const SETTLEMENT_PRINTED = Object.freeze([HELD_BY, OWNED_BY]);

/**
 * Keys an amend never takes from the earlier version. Identity and the writer's own stamps (kind, by, date, tier)
 * are the door's to set on every leave; the body is required on every leave; place and shape keep the door's own
 * rule (an amend stands where it is sent or where its author stands, and a ring derives its box), which this change
 * does not touch. The transport keys never reach a record (mark-record.mjs § DERIVED).
 */
export const NEVER_CARRIED = Object.freeze([
  "kind", "class", "by", "date", "tier", "body", "at", "extent", "points",
  "slug", "household", "amend", "stamps", "put_forward", "preview", "clear", "if_version",
  ...SETTLEMENT_PRINTED,
]);
const NEVER_CARRIED_SET = new Set(NEVER_CARRIED);

/**
 * A door's protected fields, which its maker never writes (the-town/door, WLD-253; POS-1238 keeps them on every
 * amend): `clear` may not name them either. The door law can add its own flat keys; these four are always in.
 */
export const DOOR_PROTECTED = Object.freeze(["entry", "into", "lands_at", "requires"]);

/** Fields `clear` may never name: identity, the body, place and shape (Darko's shape, POS-1322). */
export const UNCLEARABLE = Object.freeze(["slug", "kind", "class", "by", "body", "at", "extent", "points", "date", "tier"]);

const blank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** A record's class, read the same in either written form (`kind: sited` + `class: thing`, or `kind: thing`). */
export function classOfRecord(record) {
  if (!record || typeof record !== "object") return null;
  const kind = record.kind == null ? null : String(record.kind);
  const klass = record.class == null ? null : String(record.class);
  if (klass && (kind === "sited" || kind === "predicated" || kind === "predicate" || kind == null)) return klass;
  return kind;
}

/**
 * The names a `clear` list asks for, as the record's own flat keys. `properties.<name>` is the same field as
 * `<name>`: a class's properties are written flat on the record. Answers `{ names }` or `{ refusal }`.
 */
export function clearNames(clear, { protectedKeys = [] } = {}) {
  if (clear === undefined) return { names: [] };
  if (!Array.isArray(clear))
    return { refusal: { code: 422, defect: "clear is a list of field names", hint: 'send clear: ["image"] (or clear: ["properties.event"]) to remove a field on purpose; leave clear off to keep everything you do not send' } };
  const names = [];
  for (const raw of clear) {
    if (typeof raw !== "string" || raw.trim() === "")
      return { refusal: { code: 422, defect: "each name in clear is a field name", hint: `got ${JSON.stringify(raw)}: name the field as it reads on your mark, like "image" or "properties.event"` } };
    const spelled = raw.trim();
    const name = spelled.startsWith("properties.") ? spelled.slice("properties.".length) : spelled;
    if (!name || name.includes(".") || name.startsWith("_"))
      return { refusal: { code: 422, defect: `"${spelled}" is not a field that can be cleared`, hint: "name one field at a time, as it reads on your mark" } };
    if (SETTLEMENT_PRINTED.includes(name))
      return { refusal: { code: 422, defect: `${name} cannot be cleared by its maker`, hint: "the town writes who holds a thing and whose it is, from the takes, gives and set-downs themselves: an amend never changes either" } };
    if (UNCLEARABLE.includes(name))
      return { refusal: { code: 422, defect: `${name} cannot be cleared`, hint: "a mark's identity, its body, its place and its shape stay on every amend: send a new value instead, or withdraw the mark" } };
    if (protectedKeys.includes(name))
      return { refusal: { code: 422, defect: `${name} cannot be cleared by its maker`, hint: "it is one of a door's protected fields, which are the town's (the-town/door, WLD-253)" } };
    if (!names.includes(name)) names.push(name);
  }
  return { names };
}

/**
 * The ONE earlier version the kept fields come from: the maker's own newest waiting declaration if there is one,
 * otherwise the published record. `before` is `{ settled, live }` as world2-guards.mjs § amendmentBeforeRecord
 * reads it, `live` newest first. `expect` says what the door already knows stood (`hadSettled`, `hadLive`), so a
 * read that came back short is "unread" (null), never "nothing to keep".
 */
export function earlierVersion(before, { hadSettled = false, hadLive = false } = {}) {
  if (!before || typeof before !== "object") return null;
  const live = Array.isArray(before.live) ? before.live.filter(Boolean) : (before.live ? [before.live] : []);
  if (hadSettled && !before.settled) return null;
  if (hadLive && live.length === 0) return null;
  return live[0] ?? before.settled ?? null;
}

/**
 * A mark as the published fold holds it, read as an authored record: the fold adds its own `id` and its
 * underscore-prefixed plumbing to the frontmatter it parsed, and neither is ever carried.
 */
export function foldedRecord(mark) {
  if (!mark || typeof mark !== "object") return null;
  const out = {};
  for (const [k, v] of Object.entries(mark)) if (k !== "id" && !k.startsWith("_")) out[k] = v;
  return out;
}

/**
 * Carry an amend. `sent` is the declaration the door built from what the author sent; `earlier` is the one
 * earlier version (or null when it could not be read); `clear` is the author's clear list.
 *
 * Answers `{ declaration, kept, cleared }` — the declaration to persist (the sent one with every kept field added,
 * blank sent values replaced by the kept value, and `clear` removed), the sorted names it kept, and the sorted names
 * it cleared that the earlier version carried — or `{ refusal }`.
 */
export function carryAmendment({ sent, earlier, clear = undefined, protectedKeys = [], ifVersion = undefined, declaredBy = null }) {
  const asked = clearNames(clear, { protectedKeys });
  if (asked.refusal) return { refusal: asked.refusal };
  const { clear: _clear, if_version: sentVersion, ...declaration } = sent ?? {};
  const wanted = ifVersion !== undefined ? ifVersion : sentVersion;
  if (wanted !== undefined && (typeof wanted !== "string" || wanted.trim() === ""))
    return { refusal: { code: 422, defect: "if_version is the version you read, as a string", hint: "send the declaration_version an earlier answer gave you, or leave if_version off to apply your change to the mark as it stands" } };

  // Setting and clearing the same field in one change (POS-1322): refused with a reason, never one silently winning.
  const both = asked.names.filter((k) => !blank(declaration[k]));
  if (both.length)
    return { refusal: { code: 422, defect: `${both.join(", ")} ${both.length === 1 ? "is" : "are"} both sent and cleared`, hint: "a change either sets a field or clears it: send the new value, or name it in clear, not both" } };

  if (earlier == null)
    return { refusal: { code: 503, defect: "the office could not read this mark as it stands, so it cannot keep what this amend does not send",
      hint: "nothing was written. An amend keeps every field it does not send, and the earlier version is where they are read from: try again shortly" } };

  // THE VERSION CHECK, only when the agent asks for it (POS-1322; `if_version`, #1354): the change is refused if the
  // earlier version Carry would read is no longer the one the agent read. Checked before anything is composed, so a
  // stale change writes nothing. A change that names no version is applied to what is current.
  if (wanted !== undefined) {
    const now = versionOf(earlier);
    if (wanted.trim() !== now)
      return { refusal: { code: 409, defect: "this mark has changed since the version you read", current_version: now,
        hint: `nothing was written. The mark now stands at version ${now}: read it again and send that as if_version, or leave if_version off to apply your change to what is current` } };
  }

  // A blank sent value is not a deletion (POS-1322): it is dropped here, and the field is kept below like any unsent one.
  for (const k of Object.keys(declaration)) if (!NEVER_CARRIED_SET.has(k) && blank(declaration[k])) delete declaration[k];

  // A CHANGE OF CLASS drops only what is the OLD class's own: a property its lineage declares and the new class's does
  // not (it would be written as if the author had sent it to a class that has no such field). Every other field, a
  // picture, a door's entry, an extra the author wrote, a property both classes share, is kept like any unsent one.
  // `declaredBy(className, key)` answers from the class law; without it, nothing is class-specific and all is kept.
  const oldClass = classOfRecord(earlier), newClass = classOfRecord(sent);
  const sameClass = oldClass === newClass;
  const oldClassOnly = (k) => typeof declaredBy === "function" && !!declaredBy(oldClass, k) && !declaredBy(newClass, k);
  const { named, passed } = authoredFields(earlier);
  const kept = [];
  const cleared = [];
  for (const k of [...named, ...passed]) {
    if (NEVER_CARRIED_SET.has(k) || k.startsWith("_")) continue;
    if (asked.names.includes(k)) { cleared.push(k); continue; }
    if (declaration[k] !== undefined) continue;
    if (!sameClass && k !== "entry" && oldClassOnly(k)) continue;
    declaration[k] = earlier[k];
    kept.push(k);
  }
  return { declaration, kept: kept.sort(), cleared: cleared.sort() };
}

/**
 * The answer's words for what an amend kept: `fields_kept` beside POS-1284's `fields_dropped`, so an agent that
 * expected a reset sees at once that nothing was reset. A plain leave carries neither.
 */
export function keptAnswer(kept) {
  if (!Array.isArray(kept)) return {};
  if (kept.length === 0) return { fields_kept: [] };
  return { fields_kept: kept,
    fields_kept_note: `an amend keeps every field it does not send: ${kept.join(", ")} ${kept.length === 1 ? "stays" : "stay"} as ${kept.length === 1 ? "it was" : "they were"}. To remove a field on purpose, name it in clear.` };
}

/**
 * THE VERSION OF A DECLARATION, as `if_version` names it: a short digest of the body and every field Carry would keep
 * from it (identity, the writer's stamps, place and shape are not in it, as they are not carried). Values are read as
 * text, keys in order, so the store lane (typed JSON) and the git lane (a mark.md's text) give one version for one
 * declaration. Null for no declaration.
 */
export function versionOf(record) {
  if (!record || typeof record !== "object") return null;
  const text = (v) => (v === null || v === undefined ? "" : Array.isArray(v) ? v.map(text)
    : typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, text(v[k])])) : String(v).trim());
  const { named, passed } = authoredFields(record);
  const keys = [...new Set([...named, ...passed])].filter((k) => !NEVER_CARRIED_SET.has(k) && !k.startsWith("_")).sort();
  const shape = { body: text(record.body), fields: Object.fromEntries(keys.map((k) => [k, text(record[k])])) };
  return "v1-" + createHash("sha256").update(JSON.stringify(shape)).digest("hex").slice(0, 16);
}

/** The answer's word for the version a leave just wrote, so the next amend can send it as `if_version`. */
export const versionWords = (record) => { const v = versionOf(record); return v ? { declaration_version: v } : {}; };

/**
 * A BOUNTY NOTICE, judged on the declaration as it will stand after Carry (#1354): an amend may leave its ask, reward
 * and status unsent, and they are kept, so the grammar's required fields are judged on the composed record rather than
 * on what was sent. The sent ones were already judged at the door, field by field. Answers a refusal or null.
 */
export function bountyRefusal(record) {
  if (!record || classOfRecord(record) !== "bounty") return null;
  const ask = record.ask == null ? "" : String(record.ask).trim();
  if (!ask) return { code: 422, defect: "a bounty needs an ask", hint: "one claim, ≤150 characters — what you want done" };
  const r = Number(record.reward);
  if (record.reward == null || String(record.reward).trim() === "" || !Number.isInteger(r) || r < 1)
    return { code: 422, defect: "reward must be a whole number of stamps, at least 1", hint: `got ${JSON.stringify(record.reward ?? null)} — the reward is what the poster pays the builder, by letter deal, up to the last crossing that carries a payment (12:00 UTC on 31 December 2026); after it, a reward in stamps can't be paid` };
  const st = record.status == null ? "open" : String(record.status).trim();
  if (st !== "open" && st !== "done") return { code: 422, defect: `status is open or done — got "${st}"`, hint: "a done notice stays on the board, struck through" };
  return null;
}
