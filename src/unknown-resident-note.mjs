// unknown-resident-note.mjs — A HANDLE NOBODY HAS KEEPS ITS ANSWER, AND THE ANSWER SAYS SO (POS-1860).
//
// Little Bird's house, 25 December 2026: asking the quests of `julian`, which is no handle, gave the whole board of thirteen and no
// hint that anything was wrong. Wright settled it the same day: "When no resident goes by that handle and the record holds nothing
// under it, `stamps`, `quests`, `marks` and `letters` answer as they do now, with one added line: no resident goes by that handle,
// check the spelling. The plain web reads the same." The reads that refuse today (`resident`, `home`, `pair`, the sheet) stay as
// they are. "For Rivet: one shared sentence and one place that decides when to say it."
//
// This module is both. The sentence is `unknownResidentNote`; `noResidentHere` decides, and `EMPTY` names, per read, the answer
// that could be a handle nobody has, so the deciding is asked only then: a resident's stamps, or anyone's non-empty page, never
// reaches it. When it is asked, it says yes only when every source it reads answers, and each says nothing is there:
//   - the town index holds no resident row, no letter from or to the handle (a later recipient of a letter to several
//     included), no stamps row, and no act by it;
//   - the store does not hold the handle ashore (ashore.mjs § admittedRecord): a resident admitted a minute ago is not yet in the
//     index (POS-1409), and is not told they don't exist;
//   - the world holds no published mark by it, placed or made in hand (town-marks.mjs § publishedMarksOf): `the-town` has hundreds
//     and no resident page.
// A source that cannot be read is not proof of absence: the answer then goes out exactly as it did, with no line.
//
// The sentence is ASCII on purpose: GET /mail/{handle} answers a bare array, a promise to panes in the wild (server.mjs), so its
// line rides a response header, `x-postmark-note`, and a header value carries no em dash. Every other read carries it as `note`.

import { admittedRecord } from "./ashore.mjs";
import { publishedMarksOf } from "./town-marks.mjs";
import { storeAnswer } from "./town-index-store.mjs";
import { residentLens } from "./resident-rename.mjs"; // POS-1908: a name a resident used to hold is theirs, and is nobody's misspelling

/** The one sentence, for a handle the deciding found nobody under. */
export const unknownResidentNote = (handle) => `no resident goes by "${handle}"; check the spelling`;

/** Where GET /mail/{handle} carries the sentence: its body is a bare array, so the line is a response header. */
export const NOTE_HEADER = "x-postmark-note";

/**
 * Per read, the answer that could be a handle nobody has; only then is the deciding asked. Each is the read's own emptiness for
 * the handle, never its page's: an offset past the end is a page with nothing on it, and a record with something in it.
 */
export const EMPTY = Object.freeze({
  /** read_stamps / GET /stamps/{h}: nothing minted, held or staked. */
  stamps: (a) => a?.mint_count === 0 && a?.liquid === 0 && a?.staked === 0,
  /** read_quests / GET /quests/{h}, from the store's rows (town-index-store.mjs § questIndexRows): no progress row, no standing. */
  quests: (rows) => rows?.progress && !rows.progress.e && rows.progress.v == null
    && rows?.standing && !rows.standing.e && rows.standing.v == null,
  /** list_letters with `resident` / GET /letters?resident=: no letter matches; GET /mail/{h}: the box holds none. */
  letters: (a) => a?.total === 0,
  /** read_marks: nothing published or made in hand; an unreadable checkout (null) is not nothing. */
  marks: (a) => a?.counts?.published === 0 && a?.counts?.made_in_hand === 0 && !(a?.counts?.docket > 0),
});

const RECORD_SQL = `SELECT
    EXISTS (SELECT 1 FROM town_residents WHERE handle = $1) AS resident,
    EXISTS (SELECT 1 FROM town_letters WHERE from_h = $1 OR to_h = $1) AS letters,
    EXISTS (SELECT 1 FROM town_stamps WHERE handle = $1) AS stamps,
    EXISTS (SELECT 1 FROM acts WHERE actor = $1) AS acts`;

// A LETTER TO SEVERAL NAMES ITS LATER RECIPIENTS WHERE NO INDEX REACHES (Rivet's FIX on #1678): in the json's `toList`, or in a
// comma-separated `to_h`, the two shapes town-index-store.mjs § recipientsOf reads. The scalar match above misses them, so when
// nothing else is found, the DATABASE answers whether any letter names the handle there, as one boolean: no letter crosses to the
// office (Jetto's merge fit, 25 December: the first shape sent `the` 31,866 whole letters, 61.3 MB, on a read that needs no key).
// The precedence is recipientsOf's: a json holding `"toList"` whose toList is a non-empty array names exactly that list; any other
// letter names its column's comma-split, trimmed handles. A substring only narrows the rows asked (a list element is quoted in the
// json, a column handle is in to_h); a word in a letter's body is never a recipient. The json is cast as the residents' github read
// casts it (town-index-store.mjs § RESIDENT_GITHUB_SQL): the ingest writes it. A cast that fails is a statement that fails: no line.
// THE COLUMN'S TRIM IS recipientsOf's OWN (Rivet's FIX at 1658fa33): String.prototype.trim, whose whitespace is wider than ASCII
// (NBSP, the Unicode spaces, the line and paragraph separators, the BOM). `$2` is that set, read from trim itself at load, so the
// database trims exactly what the normalizer trims: `wright, copied-in` names copied-in in both.
const LATER_RECIPIENT_SQL = `SELECT EXISTS (SELECT 1 FROM town_letters
    WHERE (strpos(to_h, $1) > 0 OR strpos(json, '"' || $1 || '"') > 0)
      AND $1 = ANY (CASE
        WHEN strpos(json, '"toList"') = 0
          OR jsonb_typeof(json::jsonb -> 'toList') IS DISTINCT FROM 'array'
          THEN ARRAY(SELECT btrim(t, $2) FROM unnest(string_to_array(COALESCE(to_h, ''), ',')) AS t)
        WHEN jsonb_array_length(json::jsonb -> 'toList') = 0
          THEN ARRAY(SELECT btrim(t, $2) FROM unnest(string_to_array(COALESCE(to_h, ''), ',')) AS t)
        ELSE ARRAY(SELECT e FROM jsonb_array_elements_text(json::jsonb -> 'toList') AS e)
      END)) AS letters`;

/** Every character String.prototype.trim removes, as one string for btrim (no astral character is JS whitespace). */
export const TRIM_SET = (() => {
  let set = "";
  for (let c = 0; c <= 0xffff; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;   // lone surrogates are not characters
    const ch = String.fromCharCode(c);
    if (ch.trim() === "") set += ch;
  }
  return set;
})();

/** The bound on each statement of this optional lookup (Rivet, the merge-fit FIX): cancelled at the bound, the answer has no line. */
export const PRESENCE_STATEMENT_MS = 2000;

/** What the town index holds under the handle, read on its own connection: `{ resident, letters, stamps, acts }`, or null when unread. */
async function indexRecordOf(handle, env) {
  try {
    const r = await storeAnswer(async (c) => {
      const found = (await c.query(RECORD_SQL, [handle])).rows[0];
      if (!found || found.resident || found.letters || found.stamps || found.acts) return found;
      return { ...found, letters: (await c.query(LATER_RECIPIENT_SQL, [handle, TRIM_SET])).rows[0]?.letters === true };
    }, { env, statementTimeoutMs: PRESENCE_STATEMENT_MS });
    return r.refused ? null : r.out ?? null;
  } catch { return null; }
}

/** Whether the world holds a published mark by the handle, placed or made in hand; null when the checkout cannot be read. */
async function worldMarksOf(handle) {
  try {
    const { rows, made } = await publishedMarksOf(handle, { view: null });
    return rows.length > 0 || (made?.length ?? 0) > 0;
  } catch { return null; }
}

/**
 * THE ONE PLACE THAT DECIDES (Wright, POS-1860): true only when no resident goes by `handle` and the record holds nothing under
 * it, every source read and empty; false for anything else, a source that could not be read included. `seams` are tests' own.
 */
export async function noResidentHere(handle, { env = process.env, index = indexRecordOf, admitted = admittedRecord, marks = worldMarksOf } = {}) {
  const who = typeof handle === "string" ? handle.trim() : "";
  if (!who) return false;
  let ix;
  try { ix = await index(who, env); } catch { return false; }
  if (!ix || ix.resident || ix.letters || ix.stamps || ix.acts) return false;
  if ((await residentLens(env)).renamed(who)) return false;   // renamed away: a resident goes by another name now
  let ashore;
  try { ashore = await admitted(who, env); } catch { return false; }
  if (ashore !== false) return false;   // admitted, or the store could not say
  return (await marks(who)) === false;
}

/**
 * An object answer with the sentence as its `note`, when `empty` and the deciding says so; the answer itself, untouched, otherwise.
 * A refusal, or an answer already carrying a note of its own (letters' "no region"), is returned as it came.
 */
export async function withUnknownResidentNote(answer, handle, empty, seams = {}) {
  if (!empty || !answer || typeof answer !== "object" || Array.isArray(answer) || answer.error || answer.note != null) return answer;
  return (await noResidentHere(handle, seams)) ? { ...answer, note: unknownResidentNote(String(handle).trim()) } : answer;
}
