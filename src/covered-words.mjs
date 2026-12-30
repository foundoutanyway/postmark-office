// covered-words.mjs — a word in a spoken line that a household asks us to hide.
//
// The privacy page says we can hide something from the site and the town's current reads when somebody asks. The record itself is never
// touched: this is the one place that decides what a read SHOWS of a spoken line. A line on the list is shown with that part replaced, and
// beside it stands, in plain words, that part of it is covered. Nothing says why, who asked, or what stood there.
//
// WHERE IT IS ASKED, once on each road a say takes to a reader: world2/tools/conversations.mjs § voiceOf (every say read from the store,
// both eras) and § sayActsAsEmissions (the say read's older rows), src/voices.mjs § hydrate (the office's memory: the conversations page,
// the listen, the stream, the creatures' ears), src/earpiece-store.mjs § tapRows (the letters), and src/creatures.mjs § lineWords (words a
// creature repeated). The World's public log follows the same list, so a line covered before it is saved never reaches it (§ coveredAct):
// src/save-emissions.mjs and tools/crossing-save.mjs, and src/state-log-from-store.mjs § logLineFromAct, which the Worldkeeper's source read
// shares. A new read or file of a say's words asks here.
//
// THE LIST lies only on the server: a JSON file, its path in COVERED_WORDS_FILE, written by tools/cover-word.mjs. An array of
//
//   { act, at, by, start, length, instead, sha256 }
//
//   act             the say's act number
//   at, by          its instant and its speaker, for a line kept without its act number (the memory's oldest lines)
//   start, length   the covered part, counted in CHARACTERS (Unicode code points, as Postgres counts them; never UTF-16 units) of the stored text
//   instead         what stands there, in square brackets (the tool puts them)
//   sha256          of the covered part. If the words at that place don't hash to it, none of the line's words are shown: COVERED_LINE
//
// WHEN THE LIST CANNOT BE READ, NO COVERED WORD SHOWS:
//   no variable, or an empty list []              nothing is covered; every read is as it was without this module
//   the file breaks, or goes, while running       the last good list stands. To clear the list, write [] into it; deleting it is not clearing it
//   it is broken or gone at a start               the copy of the last good list stands (`<file>.last-good`, written at every good read)
//   and there is no copy that can be read         which lines are on it cannot be known, so every spoken line reads COVERED_LINE, and the
//                                                 log says so loudly. The office starts: a town without its spoken words, not no town.
//                                                 A named list that was never written is this too: write [] before it is named
//                                                 A PUBLIC FILE IS WRITTEN ALL THE SAME, every spoken line covered for now, because a crossing
//                                                 or a settlement held up by this one file would cost far more. Its meta says `words_left_out`,
//                                                 a person is rung, and the writer's next run with a list puts the lines in (§ carriesWords)
// The file is looked at again at most once a second, so an entry added or taken out needs no restart.

import { createHash } from "node:crypto";
import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { isMainThread } from "node:worker_threads";

export const COVERED_LINE = "[covered]";
export const PART_NOTE = "part of this line is covered", WHOLE_NOTE = "the words of this line are covered", FOR_NOW_NOTE = "the words of this line are covered for now"; // beside a line's words, as `words_note`
export const COVERED_WORDS_CHECK_MS = 1000, COPY_SAID_MS = 10 * 60_000;
export const lastGoodOf = (file) => `${file}.last-good`;

const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const momentKey = (atMs, by) => `${atMs}\n${by}`;
const isCount = (n, least) => Number.isSafeInteger(n) && n >= least;

/** The list in a file's text, or a throw. One bad entry makes the whole file bad: a guess at the rest could show a word. The error never quotes the file. */
export function parseCoveredWords(text) {
  let list;
  try { list = JSON.parse(text); } catch { throw new Error("it is not JSON"); }
  if (!Array.isArray(list)) throw new Error("it is not a list");
  return list.map((e, i) => {
    const act = String(e?.act ?? ""), atMs = e?.at == null ? null : Date.parse(e.at), by = e?.by ?? null;
    const good = /^[1-9]\d*$/.test(act) && (e.at == null) === (by == null) && (atMs == null || Number.isFinite(atMs)) && (by == null || (typeof by === "string" && by !== ""))
      && isCount(e.start, 0) && isCount(e.length, 1) && typeof e.instead === "string" && e.instead !== "" && /^[0-9a-f]{64}$/.test(e.sha256 ?? "");
    if (!good) throw new Error(`its entry ${i + 1} is not whole`);
    return { act, atMs, by, start: e.start, length: e.length, instead: e.instead, sha256: e.sha256 };
  });
}

/** A line's words with `entries` covered. PURE. Any entry that doesn't fit the words there covers the whole line (`fits: false`). */
export function coverText(text, entries) {
  const chars = Array.from(String(text));
  let shown = "", from = 0;
  for (const e of [...entries].sort((a, b) => a.start - b.start)) {
    const part = chars.slice(e.start, e.start + e.length);
    if (e.start < from || part.length !== e.length || sha(part.join("")) !== e.sha256) return { text: COVERED_LINE, fits: false };
    shown += chars.slice(from, e.start).join("") + e.instead;
    from = e.start + e.length;
  }
  return { text: shown + chars.slice(from).join(""), fits: true };
}

function heldOf(list) {
  const byAct = new Map(), byMoment = new Map(), put = (m, k, e) => (m.get(k) ?? m.set(k, []).get(k)).push(e);
  for (const e of list) { put(byAct, e.act, e); if (e.atMs != null) put(byMoment, momentKey(e.atMs, e.by), e); }
  return { all: false, empty: !list.length, byAct, byMoment, print: sha(JSON.stringify(list)) };
}
const NOTHING = heldOf([]);
const EVERY_LINE = { all: true, empty: false, print: "every line" };

let file = null, held = NOTHING, everRead = false, seen = null, checkedAt = -Infinity, rev = 0, trouble = null;
let copyOwed = false, copySaidAt = -Infinity; // the last good list could not be copied yet: tried at every look, said every COPY_SAID_MS
const misfits = new Set(); // acts already said in the log under this list

const log = (words) => console.error(`[covered-words] ${words}`);
const readList = (path) => heldOf(parseCoveredWords(readFileSync(path, "utf8")));
const missing = (e) => e?.code === "ENOENT";

function hold(next) {
  if (next.print === held.print) return;
  held = next; rev += 1; misfits.clear();
}

function keepCopy(path) {
  if (!isMainThread) return; // the read workers hold the same list; one thread writes the copy
  const copy = lastGoodOf(path), text = readFileSync(path, "utf8");
  parseCoveredWords(text); // the bytes about to be kept, not the ones read a moment ago
  try { if (readFileSync(copy, "utf8") === text) return; } catch { /* none yet, or unreadable: written anew */ }
  writeFileSync(`${copy}.tmp`, text, { mode: 0o600 });
  renameSync(`${copy}.tmp`, copy);
}

/** An older copy could bring an older list back at a start, so a copy that will not be written is tried again until it is. */
function tryCopy(path) {
  try { keepCopy(path); if (copyOwed) log("the copy of the last good list is written again"); copyOwed = false; copySaidAt = -Infinity; }
  catch {
    copyOwed = true;
    if (performance.now() - copySaidAt < COPY_SAID_MS) return;
    copySaidAt = performance.now();
    log("the copy of the last good list could not be written, and is tried again: until it is, a list lost or broken at a start gives way to an older one, or covers every spoken line");
  }
}

function troubled(why, stands) {
  const words = `the list could not be used (${why}); ${stands}`;
  if (words !== trouble) log(words);
  trouble = words;
}

function look() {
  const path = process.env.COVERED_WORDS_FILE || null;
  if (path !== file) { file = path; seen = null; everRead = false; trouble = null; checkedAt = -Infinity; if (!path) hold(NOTHING); }
  if (!path) return;
  const now = performance.now();
  if (now - checkedAt < COVERED_WORDS_CHECK_MS) return;
  checkedAt = now;
  try {
    const s = statSync(path), stamp = `${s.mtimeMs}:${s.ctimeMs}:${s.size}:${s.ino}`;
    if (stamp === seen) { if (copyOwed) tryCopy(path); return; }
    hold(readList(path));
    everRead = true;
    seen = stamp;
    if (trouble) { trouble = null; log("the list reads again"); }
    tryCopy(path);
  } catch (e) {
    seen = null;
    const why = missing(e) ? "it is not there" : e?.code ? "it cannot be read" : "it is broken"; // never the error's own text: that can quote what it was reading
    if (everRead) { if (!(missing(e) && held.empty)) troubled(why, "the last good list stands"); return; }
    try { hold(readList(lastGoodOf(path))); everRead = true; if (!(missing(e) && held.empty)) troubled(why, "the copy of the last good list stands"); }
    catch {
      hold(EVERY_LINE);
      troubled(why, "and no copy of it can be read, so EVERY spoken line is shown covered until the list reads");
    }
  }
}

/** A number that moves whenever the list in force does: a memory that covered its lines under another one covers them again. */
export function coveredWordsRev() { look(); return rev; }

/**
 * What a read shows of one spoken line: `{ text, words_note }`, or null where the line is shown as it is. `id` is the say's act number
 * (null for a line kept without one), `at` its instant in ms, `handle` its speaker, `text` the STORED words, null where a read took none.
 */
export function coveredVoice({ id = null, at = null, handle = null, text = null }) {
  look();
  if (held.empty || text == null || text === "") return null;
  if (held.all) return { text: COVERED_LINE, words_note: FOR_NOW_NOTE };
  const entries = (id != null ? held.byAct.get(String(id)) : null) ?? held.byMoment.get(momentKey(at, handle));
  if (!entries) return null;
  const shown = coverText(text, entries), act = entries[0].act;
  if (!shown.fits && !misfits.has(act)) { misfits.add(act); log(`act ${act}: the list does not fit the words there, so none of the line's words are shown`); }
  return { text: shown.text, words_note: shown.fits ? PART_NOTE : WHOLE_NOTE };
}

/**
 * Words repeated out of somebody's line, whose act nobody kept (a creature says again the last few it heard, creatures.mjs § D5): any stretch
 * of them that is a covered part of ANY line on the list shows as COVERED_LINE. A part cut in two by the repeating can't be known.
 */
export function coveredEcho(words) {
  look();
  if (held.empty || typeof words !== "string" || !words) return words;
  if (held.all) return COVERED_LINE;
  let chars = Array.from(words);
  for (const e of [...held.byAct.values()].flat())
    for (let i = 0; i + e.length <= chars.length; i++)
      if (sha(chars.slice(i, i + e.length).join("")) === e.sha256) { const put = Array.from(e.instead); chars = [...chars.slice(0, i), ...put, ...chars.slice(i + e.length)]; i += put.length - 1; }
  return chars.join("");
}

/** Is there no list to go by, so that every spoken line is covered for now? */
export function coveredListUnknown() { look(); return held.all; }

/** Does a public log line carry somebody's words: a say of either era, or words a creature repeated? */
export const carriesWords = (l) => l?.type === "say" || l?.type === "emission" || l?.type === "legacy:emission" || typeof l?.payload?.heard === "string";

/**
 * One stored act's payload as a public file may carry it: a say's words, an older era's emission's words and the words a creature repeated,
 * covered as readers see them. The very payload where nothing is covered, so a file without covered lines keeps every byte.
 */
export function coveredAct(act) {
  const p = act?.payload;
  if (!p || typeof p !== "object") return p;
  const e = act.action === "say" ? p : p.payload?.class === "sound" ? p.payload : null;
  if (e) {
    const shown = coveredVoice({ id: act.id, at: new Date((e === p ? null : p.at) ?? act.at).getTime(), handle: (e === p ? null : e.spoken_by) ?? act.actor, text: e.text });
    if (shown) return e === p ? { ...p, ...shown } : { ...p, payload: { ...e, ...shown } };
  }
  const heard = typeof p.heard === "string" ? coveredEcho(p.heard) : p.heard;
  return heard === p.heard ? p : { ...p, heard };
}

/** Tests only: forget everything read, as a new process has. */
export function __forgetCoveredWords() { file = null; held = NOTHING; everRead = false; seen = null; checkedAt = -Infinity; trouble = null; copyOwed = false; copySaidAt = -Infinity; misfits.clear(); rev += 1; }
/** Tests only: look at the file at the next ask, without waiting out the second. */
export function __lookAgain() { checkedAt = -Infinity; }
