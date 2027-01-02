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
//   - a mark's identity, its body, its place and size, and a door's protected fields cannot be cleared (its outline
//     can, since POS-1798);
//   - setting and clearing the same field in one change is refused, with a reason;
//   - the kept fields are read from ONE earlier version: the maker's own newest waiting declaration if there is one,
//     otherwise the published record (never a union of them);
//   - if that earlier version cannot be read, the change is refused, never applied as a whole-mark replacement;
//   - the answer lists what was kept, beside `fields_dropped`;
//   - a version check only when the agent sends one: `if_version` (named by the Office's lead on #1354), request
//     metadata and never authored, conditions the amend on the version of the same earlier declaration Carry reads.
//
// KIND, PLACE, SIZE AND OUTLINE TOO (POS-1798; Darko 2026-12-23: "keep all four, and go on asking for the words every
// time"). These four decide what a change is judged as and where it stands, so they are filled in BEFORE the leave door
// judges anything (§ keepLeftOut, called by world.mjs § leaveMarkAct): every ground, overlap, outline and stake check
// reads the whole mark as it will stand, never only the fields sent. By the time Carry below runs, they are sent fields.
//
// This module is pure: the two writers (world.mjs § journalLeaveMark, leave-exec.mjs) read the earlier version and
// hand it here, so the store lane and the git lane cannot carry by two different rules.

import { createHash } from "node:crypto";
import { actIdOf, HELD_BY, heldBy, PLACE_FROM, PLACED, placeActOf, placeOf } from "./held.mjs";
import { ownValue } from "./law-classes.mjs";
import { RECORD_FIELDS, authoredFields } from "./mark-record.mjs";
import { OWNED_BY } from "./ownership.mjs";
import { ringBox, ringMovedTo } from "./ring-box.mjs";
import { PREDICATE_KINDS } from "./world-grants.mjs";

/**
 * WHO HOLDS A THING AND WHOSE IT IS ARE THE SETTLEMENT'S TO PRINT (postmark#5732; POS-688): a maker never writes
 * either, and the settlement prints both from the hold record at every clearing. Carried from an earlier version, an
 * old `held_by` would tell the settlement that the maker's change came before the thing was set down, and a move the
 * maker made afterwards would be printed back to where it was set down (hold-through.mjs § holdPrintout, "the author's
 * word stands"). So neither is carried, and neither can be cleared.
 */
export const SETTLEMENT_PRINTED = Object.freeze([HELD_BY, OWNED_BY]);

/**
 * Keys `carryAmendment` never takes from the earlier version. Identity and the writer's own stamps (kind, by, date,
 * tier) are the door's to set on every leave; the body is required on every leave; kind, place and shape are kept
 * before this, by `keepLeftOut` below, so they arrive here as sent. The transport keys never reach a record
 * (mark-record.mjs § DERIVED).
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

/** Fields `clear` may never name: identity, the body, place and size (Darko's shape, POS-1322). An outline may be (POS-1798). */
export const UNCLEARABLE = Object.freeze(["slug", "kind", "class", "by", "body", "at", "extent", "date", "tier"]);

/**
 * Fields a mark can have whether or not this one does: the record's own, a thing's holding words, and a spark's old `picture`,
 * which the door clears by itself (world.mjs § sparkPictureAsImage). A class's own properties are asked of the law.
 */
const MARK_FIELDS = new Set([...RECORD_FIELDS, "portable", "holder", "capacity", "open", "accepts", "picture"]);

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
      return { refusal: { code: 422, defect: `${name} cannot be cleared`, hint: "a mark's identity, its body, its place and its size stay on every amend: send a new value instead, or withdraw the mark" } };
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
 * THE ONE EARLIER VERSION AN AMEND KEEPS FROM, for the leave door (kind, place, size, outline) and the journal pass
 * (every other field) alike: the authored read first, else, for a published mark the store holds no standing row for,
 * the published fold, which IS the mark as it stands. Null only when nothing could be read.
 */
export function earlierToKeep(read, { priorCanon = null, priorLive = null } = {}) {
  return earlierVersion(read, { hadSettled: Boolean(priorCanon), hadLive: Boolean(priorLive) })
    ?? (read && !priorLive && !read.settled && priorCanon ? foldedRecord(priorCanon) : null);
}

/** What an amend answers when what it kept is no longer what the mark has: a 409, and nothing written. `stale` is for the office's own retry. */
export const MOVED_ON = Object.freeze({ code: 409, stale: true, defect: "this mark changed while your change was being judged",
  hint: "Nothing was changed. Something about this mark that you did not send was changed at the same moment. You can send your change again, and it keeps what the mark has now." });

/** What an amend answers when the mark could not be read as it stands: a 503, and nothing written. */
export const UNREAD_EARLIER = Object.freeze({ code: 503, defect: "the office could not read this mark as it stands, so it cannot keep what this amend does not send",
  hint: "nothing was written. An amend keeps every field it does not send, and the earlier version is where they are read from: try again shortly" });

const leftOut = (v) => v === undefined || v === null;
/** The mark a description hangs on: the door's `parent_id`, or `parent` as the published fold spells it. */
const hungOn = (record) => record?.parent_id ?? record?.parent ?? null;
const finite = (o, a, b) => o != null && Number.isFinite(Number(o[a])) && Number.isFinite(Number(o[b]));
export const samePoint = (a, b) => finite(a, "x", "y") && finite(b, "x", "y") && Number(a.x) === Number(b.x) && Number(a.y) === Number(b.y);
// a size read back may be rounded to a tenth of a metre: that is the size the mark has, not a new one. On a small mark a tenth is a
// real change, so never more than a twentieth of the side it has
const sameSide = (sent, has) => Math.abs(Number(sent) - Number(has)) <= Math.min(0.1, Number(has) / 20) + 1e-9;
const sameSize = (sent, has) => finite(sent, "w", "h") && finite(has, "w", "h") && sameSide(sent.w, has.w) && sameSide(sent.h, has.h);

/**
 * WHERE A MARK STANDS, FOR ITS MAKER'S AMEND THAT KEEPS ITS PLACE (POS-1798): `{ at, extent, points?, held? }`, off the one earlier version
 * every other field is kept from (POS-1322), or the place the settlement noted when it was taken (held.mjs § PLACED).
 *
 * IT IS A COPY, AND SAYS SO. A thing changes hands without its maker, so somebody may have set it down since, or be about to. The change
 * does not look for that and does not need to: it is filed with which act gave the place it copies (§ placeFromOf), and the settlement
 * prints a set-down made after THAT act, whenever the words came (hold-through.mjs). `held`: in somebody's hands, so it stands nowhere and
 * the answer never calls its place kept. PURE.
 */
export function standsForAmend(id, view, earlier) {
  const own = finite(earlier?.at, "x", "y") ? earlier : earlier?.[PLACED] ?? earlier;
  return (view ? placeOf(id, view, earlier)?.[HELD_BY] : heldBy(earlier)) != null ? { ...own, held: true } : own;
}

/**
 * WHICH ACT GAVE THE PLACE a change copies (held.mjs § PLACE_FROM): the one the version it keeps from already names, else that version's own
 * act. A private draft that gave its own place has no act until it is put forward, so its date is kept too: a stake long after says nothing
 * about when the maker chose the place. `waiting` says the version is a waiting one, never published. PURE.
 */
export function placeFromOf(version, { waiting = false } = {}) {
  const from = version?.[PLACE_FROM], act = placeActOf(version), said = act == null && waiting && !(from && "act" in from);
  const draft = from?.draft ?? (said ? version?.date ?? null : undefined);
  return { ...(said ? {} : { act: act == null ? null : String(act) }), ...(draft === undefined ? {} : { draft }) };
}

/**
 * Where a mark is for anyone looking now, when somebody has set it down after the act that gave the place a change copies: the answer says
 * that, never the copy. Null when nobody has, when it cannot be told, and for a private draft, whose place is its maker's. PURE.
 */
export function setDownSince(id, view, stands, from) {
  if (!view || !from || !("act" in from)) return null;
  const now = placeOf(id, view, stands);
  if (now?.at == null || now.before_printout || actIdOf(view.last.get(String(id))) <= Number(from?.act ?? 0)) return null;
  return { at: now.at, ...(ringBox(stands?.points) ? { points: ringMovedTo(stands.points, now.at) } : {}) };
}

/**
 * THE KIND, PLACE, SIZE AND OUTLINE AN AMEND LEAVES OUT (POS-1798; Darko 2026-12-23). `sent` is the call as it came,
 * `earlier` the one earlier version (null: only a place is known), and `stands` where the mark stands now
 * (`{ at, extent, points, held }`, § standsForAmend). Left out means unsent or null. Answers
 * `{ fill, kept, moved, movedWords, cleared }`, where `fill` is what the door judges as if it had been sent, or `{ refusal }`:
 *   - a new place with no outline sent moves the outline, its box centre onto the place, as a set-down does (POS-322);
 *   - a new size with no outline sent, on a mark that has one, is refused: the two disagree, and only the maker knows
 *     which is meant. A size that is the one the mark already has is not a new size;
 *   - `clear: ["points"]` takes the outline off, and the box stays;
 *   - an outline that is sent says the place and size of a sited mark by itself, so neither is filled in beside it;
 *   - a parcel's size is the town's dial, never kept;
 *   - a naming or predicated mark has no place of its own: the mark it hangs on is its place, so `parent_id` is kept, and its
 *     `slot` and `value` like any written field (POS-1322: "a change to a mark keeps everything it does not mention"). They are
 *     filled in here because the door asks for all three before the carry runs. One that `clear` names is left to that ask.
 * A held thing's last place is filled in and never named as kept: it stands nowhere (postmark#5732). PURE.
 */
export function keepLeftOut({ sent, earlier, stands = null }) {
  const fill = {}, kept = [], moved = [], cleared = [];
  if (leftOut(sent.kind) && earlier && !leftOut(earlier.kind)) {
    fill.kind = earlier.kind;
    if (leftOut(sent.class) && !leftOut(earlier.class)) fill.class = earlier.class; // the old spelling: kind sited, class its class
    kept.push("kind");
  }
  const kind = fill.kind ?? sent.kind;
  if (PREDICATE_KINDS.has(kind) && PREDICATE_KINDS.has(earlier?.kind)) {
    const gone = clearNames(sent.clear).names ?? [];
    const has = { parent_id: hungOn(earlier), value: earlier.value, ...(kind === "naming" ? {} : { slot: earlier.slot }) }; // a naming mark's slot is implicit
    for (const [k, v] of Object.entries(has)) if (leftOut(sent[k]) && !leftOut(v) && !gone.includes(k)) { fill[k] = v; kept.push(k); }
  }
  if (leftOut(kind) || PREDICATE_KINDS.has(kind)) return { fill, kept, moved, movedWords: null, cleared };

  const parcel = kind === "parcel";
  const ringSent = !leftOut(sent.points), placeSent = !leftOut(sent.at), sizeSent = !leftOut(sent.extent);
  const own = ringBox(stands?.points);
  const clearing = own != null && (clearNames(sent.clear).names ?? []).includes("points");
  if (clearing) cleared.push("points");

  const said = stands?.held ? [] : kept;
  if (!placeSent && (parcel || !ringSent) && finite(stands?.at, "x", "y")) { fill.at = stands.at; said.push("at"); }
  if (!sizeSent && !parcel && !ringSent && finite(stands?.extent, "w", "h")) { fill.extent = stands.extent; said.push("extent"); }

  let movedWords = null;
  // a malformed place or size is left for the door's own refusal, never judged against the outline
  if (own && !ringSent && !clearing && (!placeSent || finite(sent.at, "x", "y")) && (!sizeSent || parcel || finite(sent.extent, "w", "h"))) {
    if (sizeSent && !parcel && !sameSize(sent.extent, own.extent) && !sameSize(sent.extent, stands.extent))
      return { refusal: { code: 422,
        defect: `the size you sent (${sent.extent.w}×${sent.extent.h}) and the outline this mark has (${own.extent.w}×${own.extent.h}) disagree`,
        hint: 'a mark\'s size is its outline\'s, so send points with the outline at its new size (the town derives at and extent from it), or leave extent off to keep the outline as it is, or send clear: ["points"] with the extent to make it a plain box. Nothing was written.' } };
    const to = placeSent && !samePoint(sent.at, stands.at ?? own.at) ? sent.at : null;
    fill.points = to ? ringMovedTo(stands.points, to) : stands.points;
    (to ? moved : kept).push("points");
    if (to) movedWords = outlineMovedWords(own.at, to);
  }
  return { fill, kept, moved, movedWords, cleared };
}

/** The one sentence for an outline that moved with its mark, a set-down's and an amend's alike. */
export const outlineMovedWords = (from, to) => `your outline moved with it: its centre from {${from.x},${from.y}} to {${to.x},${to.y}}`;

/**
 * Whether two answers of `keepLeftOut` keep the same thing: the one the door judged, and the one the write works out again under its lock.
 * By value, since one may come from the store and the other from the published fold.
 */
export const sameKept = (a, b) => {
  const read = ({ fill: f, from }) => JSON.stringify([from ?? null, f.kind ?? null, f.class ?? null, f.at ? [Number(f.at.x), Number(f.at.y)] : null, f.extent ? [Number(f.extent.w), Number(f.extent.h)] : null,
    f.points ? f.points.map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y])) : null, f.parent_id ?? null, f.slot ?? null, f.value ?? null]);
  return read(a) === read(b);
};

/** Whether two reads of a mark are one version whole: its words and fields (§ versionOf), what it is, where it stands and which act put it there. */
export const sameVersion = (a, b) => versionOf(a) === versionOf(b)
  && sameKept(...[a, b].map((v) => ({ fill: v, from: placeFromOf(v, { waiting: true }) })));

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
  const both = asked.names.filter((k) => !blank(ownValue(declaration, k)));
  if (both.length)
    return { refusal: { code: 422, defect: `${both.join(", ")} ${both.length === 1 ? "is" : "are"} both sent and cleared`, hint: "a change either sets a field or clears it: send the new value, or name it in clear, not both" } };

  if (earlier == null) return { refusal: UNREAD_EARLIER };

  // THE VERSION CHECK, only when the agent asks for it (POS-1322; `if_version`, #1354): the change is refused if the
  // earlier version Carry would read is no longer the one the agent read. Checked before anything is composed, so a
  // stale change writes nothing. A change that names no version is applied to what is current.
  if (wanted !== undefined) {
    const now = versionOf(earlier);
    if (wanted.trim() !== now)
      return { refusal: { code: 409, defect: "this mark has changed since the version you read", current_version: now,
        hint: `nothing was written. The mark now stands at version ${now}: read it again and send that as if_version, or leave if_version off to apply your change to what is current` } };
  }

  // A NAME THAT IS NO FIELD is refused, so a slip ("imagee") is never read as done. A real field this mark doesn't have now is
  // accepted and changes nothing, so a change sent twice, or a clear sent to be sure, still lands. Asked only where the class law
  // is at hand (`declaredBy`): without it a class's own property would be called no field (leave-exec.mjs hands none).
  const { named, passed } = authoredFields(earlier);
  const has = [...named, ...passed];
  const fieldOf = (k) => MARK_FIELDS.has(k) || [earlier, sent].some((r) => !!declaredBy(classOfRecord(r), k));
  const unknown = typeof declaredBy === "function" ? asked.names.filter((k) => !has.includes(k) && !fieldOf(k)) : [];
  if (unknown.length) {
    const can = has.filter((k) => !k.startsWith("_") && !clearNames([k], { protectedKeys }).refusal).sort();
    return { refusal: { code: 422, defect: `${unknown.map((k) => `"${k}"`).join(", ")} ${unknown.length === 1 ? "is not a field" : "are not fields"} of this mark`,
      hint: `nothing was written. ${can.length ? `What clear can name on this mark: ${can.join(", ")}` : "This mark has nothing clear can take off"}` } };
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
  const kept = [];
  const cleared = [];
  for (const k of has) {
    if (asked.names.includes(k)) { cleared.push(k); continue; } // an outline too, which is never carried here (POS-1798)
    if (NEVER_CARRIED_SET.has(k) || k.startsWith("_")) continue;
    if (ownValue(declaration, k) !== undefined) continue;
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
 * The answer's words for an outline that moved with its mark, in the same form: a list and one sentence. Absent when
 * nothing moved.
 */
export const movedAnswer = ({ moved = [], movedWords = null } = {}) => (moved.length ? { fields_moved: moved, fields_moved_note: `${movedWords}.` } : {});

/**
 * THE VERSION OF A DECLARATION, as `if_version` names it: a short digest of the body and every field `carryAmendment`
 * would keep from it. Identity, the writer's stamps, place and shape are not in it: the town moves a mark too (somebody
 * picks a thing up, a household's ground carries it), and that is no change of its maker's words (postmark#5732). Values are read as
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
