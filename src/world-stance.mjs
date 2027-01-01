// world-stance.mjs — THE CONSENT DOOR. A resident's word on what lands on their ground.
//
// ── WHAT THIS IS ─────────────────────────────────────────────────────────────
//
// POS-5's consent verb, sequenced after the ladder's slice 2 because stance rows
// enter through the single log as its FIRST NEW VERB. `declare-stance-on` has
// been a planted red for twelve days; every design call below is ruled, and this
// module implements them rather than re-deriving them.
//
// ── THE LAW ──────────────────────────────────────────────────────────────────
//
// The class mark `the-town/declare-stance-on` (world record, under
// `postmark-edge`, tier constitution, v5), verbatim:
//
//   "A stance is a revisable word on an edge — welcomed or opposed, latest wins;
//    neutral is never stored, it is absence. The ground's holder speaks."
//
// Its page, `LOGOS/the-response-function.md`, gives the tri-state and the two
// clauses this door leans on hardest:
//
//   "neutral — the resting state: the child stands, uncoupled … Neutral is the
//    default everywhere, and it is what makes gifts, strangers, and latency
//    survivable"
//
//   "opposed — the veto: on sovereign ground it is absolute and
//    INTERSECTION-KEYED (a claim cannot dodge the law by being slightly too big
//    to be a child)"
//
// and the storage rule this module's write path is:
//
//   "The town's responses are never stored — law applied is recomputable, and
//    opinions belong to nobody. Residents' words are edges from actions, in the
//    log, like everything they do."
//
// `the-deferred-gate` (constitution, 2026-08-22): "The door writes every sketch
// wherever it points and judges nothing; placement, stance, and refusal are the
// crossing's work." So THIS DOOR RECORDS AND EXPOSES. It does not enforce. What a
// stance DOES to a fold is settlement work and is not in this lane.
//
// `the-late-welcome` (constitution, same planting): "A stance may arrive after
// the sketch and before the publish; the ledger keeps who was first." That
// sentence is why the candidate inbox can show a sketch that has not published:
// if a stance could only be spoken after canonization there would be nothing for
// the crossing to read, and the deferred gate would have deferred to nobody.
//
// ── WHO MAY SPEAK ────────────────────────────────────────────────────────────
//
// "The ground's holder speaks." A mark with extent IS ground, so the speakers for
// an incoming mark are the holders of every already-standing mark whose extent it
// overlaps — precedent weighs in on the newcomer, never the reverse. Overlap, not
// containment: that is `intersection-keyed`, and the engine's own `overlapArea`
// is what answers it, read at a ref rather than re-implemented here.
//
// ── NEUTRAL HAS NO ARGUMENT, DELIBERATELY ────────────────────────────────────
//
// There are two stances and there is no third. Returning to neutral has no
// grammar today and that is the law's own consequence, not an omission: a row
// meaning "no opinion" would BE a stored neutral, and neutral is absence. A
// resident revises by declaring the other word; latest wins.
//
// ⚑ AMENDED BY RULING (Darko, 2026-10-06, POS-361): ONE TAXONOMY, THREE WORDS.
// A resident may now DECLARE neutral: it clears "awaiting your word" and
// confers nothing. Silence stays the awaiting state. The town speaks the same
// words through this same verb (`as: "town"`, town-stance.mjs), its welcomed
// reserved for adoption. And every word records the version of the mark it was
// spoken on: a word on an older version is absent, so an amendment reopens it.
// The paragraph above is kept as the record of what the law said before.
//
// ── THE CANDIDATE SET IS DERIVED, NEVER STORED ───────────────────────────────
//
// No subscriptions, no inbox table, no fan-out. A candidate is computed at read
// time from geometry plus the store: the marks you hold, the marks that overlap
// them and postdate them, minus the ones you have already spoken about. That is
// O(k·m) over declarations where k is the handful of marks a household holds —
// the read-side cost the ladder's §0 certainty ruling explicitly permits ("the
// engine's `childrenByGeometry` at the read — O(k·m) client-side over
// declarations, no fold"), and emphatically not a fold.
//
// Env: WORLD_SINGLE_LOG=1. A stance door with no journal has no write path at
// all, so the write bounces by name when the flag is off; the reads degrade to
// canon-only rather than failing.

import { singleLogEnabled } from "./dynamic-store.mjs";
import { WORLD_CLONE } from "./world-store.mjs"; // the standing-scoped inbox door defaults to the office's own world checkout
import { worldFreezeBounce } from "./freeze.mjs";
import { ringMovedTo, ringOf } from "./ring-box.mjs";
import { appendActFlipped, appendJournal, laneFlipped } from "./world-journal.mjs";
// `stanceQuery` is the stance read's OWN credential (`stance_reader`), and the
// only place in `src/` that is not `office_api`. It lives beside `actsQuery` so
// the office learns "pool" once per table — see world2-acts.mjs § THE STANCE
// READ'S OWN CREDENTIAL.
import { stanceQuery } from "./world2-acts.mjs";
import { importBlessedWorldTool, mainRef, materializeAtRef, publishedState, resolvedWorldHousehold } from "./world-branches.mjs";
import { isWorldPinStop, worldPinUnavailable } from "./world-tool.mjs"; // POS-1078: consent under the World pins' at rule
import {
  AS_TOWN, RESIDENT_WORDS, TOWN, TOWN_SPEAKER, answeredClaim, awaitingOf, citeLaw, elderByFirstCover, elderByFirstLaid, houseOf, judgeTownHand, judgeTownWord,
  lawMarksAt, lawShaFor, onCurrentVersion, readVersions,
} from "./town-stance.mjs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { bounceExtras, faultLogged, isHttpStatus, plainReason } from "./fault-words.mjs"; // the office's own words for its own fault (POS-578)

// ── THE TEACHING LINE (walk #1 item 4 · walk #2, 2026-09-05/06) ─────────────
//
// WHAT A RESIDENT ASKED, twice, in their own words:
//
//   "The law line says 'A stance is a revisable word on an edge — welcomed or
//    opposed, latest wins; neutral is never stored.' It does NOT say what my
//    'opposed' would DO to a mark the town has already published, nor why I was
//    not asked when it was laid. … 'welcomed or opposed' on a done thing feels
//    like a survey."
//
// The `law:` line below has always been right and has never been enough: it
// says what a stance IS, and the question is what one DOES. So the read now
// carries a second block that answers it out of the record.
//
// READ, NEVER TYPED. `the-town/the-media`'s doctrine, applied here: "Ids only.
// The sentences live in the record and arrive by read" (household-media.mjs
// § the three marks this door stands on). A sentence typed into this file is a
// copy nothing keeps honest — the exact class the 2026-08-31 civic-quarter lane
// found on a page. So the two sentences are SLICED OUT of the world checkout's
// own `LOGOS/the-response-function.md` at read time, by anchors that either
// match or say plainly that they did not.
//
// NO SECOND STAMP. The brief for this lane asked for the sha of the world pin
// beside the quote. It is deliberately absent: the office's world checkout
// already reports which version it read at the world reads (and Lane A is this
// week fixing exactly the case where a fresh stamp sat on a stale answer), and
// a second stamp minted here would be a second answer to "which world is this"
// — one stamp for one answer. The block names the FILE; the checkout names the
// version.
const RESPONSE_FUNCTION_FILE = join("LOGOS", "the-response-function.md");
// The two anchors, and both are load-bearing sentences of the law rather than
// convenient landmarks: the first is what `opposed` DOES, the second is what
// standing under an unanswered word costs you (nothing).
const RESPONSE_ANCHORS = Object.freeze([
  { key: "opposed", from: "opposed — the veto:", to: "\n" },
  { key: "neutral_and_revisable", from: "the default is neutral-and-revisable:", to: "Nothing blocks; nothing is lost." },
  // THE HALF THAT MAKES THE GAP A PAIR RATHER THAN A SILENCE (fresh reviewer,
  // 2026-09-07). The response function does not merely fail to speak about a
  // word declared after publication — it says the resident's word is safe
  // WHENEVER it arrives, which pulls directly against the late welcome's
  // "before the publish". Two sentences that disagree are an UNRULED PAIR, and
  // conflict-matrix.md's last section names exactly that shape.
  { key: "any_latency", from: "this is safe at any latency", to: "Nothing blocks; nothing is lost." },
]);

// ── UNWRAP BEFORE YOU SEARCH ────────────────────────────────────────────────
//
// `the-response-function.md` is hand-wrapped prose, and both sentences this
// door quotes straddle a line break in the file today. An anchor matched
// against the raw bytes therefore depends on where the author's editor happened
// to break the line — the falsifier's fixture wrapped one of them one word
// earlier than the live file does and the anchor missed, which is the whole
// class in miniature: a quote whose retrieval depends on typography is a quote
// that silently stops being served the next time somebody reflows a paragraph.
//
// So the file is normalized FIRST and the anchors are matched against the
// normalized text: emphasis dropped (a reader hears none), wrapped lines
// rejoined, and a line that begins a new bullet or heading left as its own line
// so the three tri-state bullets stay three sentences and not one.
const unwrap = (text) => text
  .replace(/\*\*/g, "")
  .replace(/\r\n/g, "\n")
  .replace(/([^\n])\n(?![\n\-#*])[ \t]*/g, "$1 ")
  .replace(/^[ \t]*-[ \t]+/gm, "");
// The two marks whose bodies bound the answer. `the-late-welcome` is the one
// that says where the law STOPS, which is the honest half of the teaching.
export const STANCE_LAW_MARK = "the-town/declare-stance-on";
export const LATE_WELCOME_MARK = "the-town/the-late-welcome";

const TEACH_CACHE = new Map();

/** Markdown emphasis stripped, whitespace folded — the sentence as a reader hears it. */
const plain = (s) => s.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

// ── THE QUOTE BOUND (CORE-95; Wright, CORE-88 settlement: "The unbounded quote in responseFunctionSays is upstream of this read") ──
//
// The anchors slice a sentence out of a file a World PR can rewrite, so a quote's length is the file's, not this door's. Each quote
// `responseFunctionSays` returns (opposed, neutral_and_revisable, any_latency; the third is the one `stanceTeach`'s unruled text reuses)
// is therefore bounded HERE, at its producer: JSON-encoded as a value (JSON.stringify of the string, its quotes and escapes counted) it
// is at most RESPONSE_QUOTE_MAX_BYTES of UTF-8, marker included. A quote that fits is returned verbatim. One that does not keeps a
// whole-character prefix and a plain marker, so a cut prefix is never passed off as the full law: it counts the quote's UTF-8 bytes it
// removed and names the file.
//
// THE NUMBER IS SIZED SO THE USUAL TEACHING ANSWER FITS THE CONNECTOR (Wright, CORE-95 fit, 2026-11-14 16:18Z: "size the per-quote
// bound so a teaching answer with its usual number of quotes plus its own fields stays under 10,000"). The answer the consumer sends
// (`household { read: "stances", part: "teach" }`: {read, part, law, teach}, as household-read-page.mjs teachPage builds it and mcp.mjs
// § contentFor serialises it, JSON.stringify(…, null, 1) in UTF-8) carries FOUR copies of a producer quote: `what_opposed_does`,
// `until_you_speak`, `any_latency`, and `any_latency` again inside the unruled text. Everything else in it (the envelope, the law
// line, `from`, `scope`, the late-welcome body twice (`the_law_reaches` and inside `unruled`), the unruled text's own words, the marks
// and the nested-quote escapes) measured 2,649 bytes in a PRINTABLE STRESS CASE: a late-welcome body of 150 four-byte characters, which
// is a stress figure chosen for the measurement, not a limit the record enforces. CAP_BYTES 10,000 - 2,649 = 7,351 over 4 copies =
// 1,837 per quote; the constant is 1,800. 4 x 1,800 + 2,649 = 9,849 is that measured stress-case allocation for the usual teaching
// answer (151 bytes under the cap), NOT an invariant. RE-SIZED 2026-11-30 (POS-1295, Rivet 21:15Z under Wright's CORE-95 method, "a
// size choice inside the ruled shape"): the teaching gained `scope` (WLD-267/a: the quotes and the after-publication advice are a ground
// edge's law; a thing's three words beside them), 426 bytes, which took the overhead from 2,223 to 2,649 and the allocation at 1,900
// to 10,249, over the cap; the cap stays 10,000, and the per-quote size went from 1,900 to 1,800 by the same arithmetic. What this
// does NOT bound: the late-welcome body is a kind property and the mark lint
// exempts it from the 150-character cap, so it is uncapped here; and a JSON control character costs up to 6 bytes, so a body or quote
// of such characters costs more than the printable figure. Growth in that property, a fifth quote copy or a longer field would need
// the number re-derived. A live quote is a sentence or two (about 200 bytes), so normal teaching is far under it and verbatim. It
// bounds each producer quote; test/world-stance.test.mjs asserts the whole answer for the stress case.
export const RESPONSE_QUOTE_MAX_BYTES = 1800;
const jsonBytes = (s) => Buffer.byteLength(JSON.stringify(s), "utf8");
const cutMarker = (removedBytes) => ` [cut: ${removedBytes} bytes of this quote are not shown; the whole text is in ${RESPONSE_FUNCTION_FILE.replace(/\\/g, "/")} in the World checkout]`;

/** `quote` verbatim when it fits RESPONSE_QUOTE_MAX_BYTES as a JSON value; otherwise its longest whole-character prefix plus `cutMarker`, still within it. */
export function boundQuote(quote, max = RESPONSE_QUOTE_MAX_BYTES) {
  if (jsonBytes(quote) <= max) return quote;
  const chars = Array.from(quote);                                   // code points: a cut never lands inside a character (or a surrogate pair)
  const total = Buffer.byteLength(quote, "utf8");
  const fits = (n) => {
    const head = chars.slice(0, n).join("");
    return jsonBytes(head + cutMarker(total - Buffer.byteLength(head, "utf8"))) <= max;
  };
  let lo = 0, hi = chars.length;                                      // the largest n that fits; n = 0 is the marker alone
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fits(mid)) lo = mid; else hi = mid - 1; }
  while (lo > 0 && !fits(lo)) lo -= 1;                                // the marker's digits can shrink as the prefix grows: settle on a size that holds
  const head = chars.slice(0, lo).join("");
  return head + cutMarker(total - Buffer.byteLength(head, "utf8"));
}

/**
 * The response function's own two sentences, sliced out of the file at `repo`.
 *
 * Returns `{ says, and, from }`, or `{ unresolved }` — never a paraphrase. If
 * the file moves, is rewritten, or loses an anchor, this says so and the door
 * teaches one sentence less. That is strictly better than teaching a sentence
 * the record no longer contains.
 *
 * THE BOUND (CORE-95): every quote returned here (`what_opposed_does`,
 * `until_you_speak`, `any_latency`) is at most RESPONSE_QUOTE_MAX_BYTES (1,800,
 * sized so the usual teaching answer stays under 10,000; see the derivation
 * at the constant) UTF-8 bytes
 * JSON-encoded as a value, marker included. A longer one is cut at a
 * whole character and ends in a plain marker saying how many bytes were cut and
 * that the whole text is in LOGOS/the-response-function.md (`boundQuote`).
 */
export function responseFunctionSays(repo = WORLD_CLONE) {
  const path = join(repo, RESPONSE_FUNCTION_FILE);
  let key;
  try { const s = statSync(path); key = `${s.mtimeMs}|${s.size}`; }
  catch { return { unresolved: `the world checkout carries no ${RESPONSE_FUNCTION_FILE.replace(/\\/g, "/")} — the law stands in the record either way` }; }
  const hit = TEACH_CACHE.get(path);
  if (hit && hit.key === key) return hit.out;

  let text;
  try { text = unwrap(readFileSync(path, "utf8")); }
  catch { return { unresolved: `${RESPONSE_FUNCTION_FILE.replace(/\\/g, "/")} could not be read from the world checkout` }; }

  const found = {};
  const missing = [];
  for (const a of RESPONSE_ANCHORS) {
    const start = text.indexOf(a.from);
    if (start < 0) { missing.push(a.key); continue; }
    const end = text.indexOf(a.to, start + a.from.length);
    if (end < 0) { missing.push(a.key); continue; }
    // The line-terminated anchor stops AT the break; the sentence-terminated one
    // keeps the sentence that ends it.
    found[a.key] = boundQuote(plain(text.slice(start, a.to === "\n" ? end : end + a.to.length)));   // CORE-95: bounded here, for all three quotes
  }
  const out = missing.length === RESPONSE_ANCHORS.length
    ? { unresolved: `${RESPONSE_FUNCTION_FILE.replace(/\\/g, "/")} no longer carries the sentences this door quotes (${missing.join(", ")}) — it was rewritten, and this door will not paraphrase what it can no longer read` }
    : {
        ...(found.opposed ? { what_opposed_does: found.opposed } : {}),
        ...(found.neutral_and_revisable ? { until_you_speak: found.neutral_and_revisable } : {}),
        // Not a field of the answer — the unruled-pair sentence quotes it, and
        // it rides here so that block reads it from the same slice rather than
        // opening the file a second time. A key added to RESPONSE_ANCHORS and
        // not to this mapping is silently dropped, which is how the first draft
        // of the pair sentence quoted only one of its two halves.
        ...(found.any_latency ? { any_latency: found.any_latency } : {}),
        from: RESPONSE_FUNCTION_FILE.replace(/\\/g, "/"),
        ...(missing.length ? { unquoted: missing } : {}),
      };
  TEACH_CACHE.set(path, { key, out });
  return out;
}

/**
 * The teaching block the stances read carries.
 *
 * ⚠ AND THE HALF THAT IS AN HONEST GAP. The law's window on a late word ENDS AT
 * THE PUBLISH — `the-town/the-late-welcome`, verbatim from the record: "A stance
 * may arrive after the sketch and before the publish; the ledger keeps who was
 * first." Nothing in `LOGOS/` says what a word declared AFTER a mark is
 * published does to the published mark, and the resident who asked was asking
 * exactly that (a home was laid on their terrace on 09-01, published, and the
 * doorstep asked for their stance on 09-05). The brief for this lane said: if
 * the law does not say, the teach line says THAT. It says that. It is Lane D's
 * to rule, not this door's to invent.
 */
export function stanceTeach(repo = WORLD_CLONE, { lateWelcome = null } = {}) {
  const said = responseFunctionSays(repo);
  return {
    ...said,
    // SCOPED (POS-1295): the response function's quotes and the after-publication advice are a ground edge's law, so their "revisable"
    // is never read onto a thing of yours that is out; there, the three words say what they do to who owns it (the agreed THING_WORDS).
    scope: `these quotes and after_it_is_published are a ground edge's law: on a mark over your ground, a stance is revisable, latest wins. On a thing of yours another household took or set down: ${THING_WORDS}.`,
    after_it_is_published: {
      // The mark's body as the record holds it, handed in from the set
      // `stanceInbox` has already loaded — one `find` over an array in memory,
      // never a second read of the world. NO TYPED FALLBACK: a sentence this
      // door could not read is reported as unread, because a hard-coded twin
      // would be right until the day the record changed and wrong silently
      // after it.
      ...(lateWelcome
        ? { the_law_reaches: lateWelcome }
        : { the_law_reaches: null, unresolved: `${LATE_WELCOME_MARK} could not be read from this world checkout — the law stands in the record either way` }),
      law_mark: LATE_WELCOME_MARK,
      // ⚠ NOT A SILENCE — AN UNRULED PAIR, and the difference is the whole
      // correction (fresh reviewer, 2026-09-07). The record does not fall quiet
      // here; it says two things that pull against each other, and
      // conflict-matrix.md's last section names that shape: "Where two claims
      // collide in a shape no law yet covers, the collision is refused noisily
      // and named — never resolved by silent default. An unruled pair is a
      // finding for the founders' desk." So the door names BOTH sentences,
      // sliced from the files like every other quote in this block, and calls
      // the thing by the law's own word rather than by my summary of it.
      unruled: [
        "these two sentences pull against each other, and the record has not ruled between them.",
        said.any_latency
          ? `The response function says: "${said.any_latency}"`
          : "The response function's latency clause could not be read from this checkout.",
        lateWelcome
          ? `And ${LATE_WELCOME_MARK} says: "${lateWelcome}"`
          : `And ${LATE_WELCOME_MARK} could not be read from this checkout.`,
        "The first says your word is safe whenever it arrives; the second gives it a window that closes at the publish. That is an UNRULED PAIR in the town's own sense — a finding for the founders' desk, never a default this door may pick. So a stance you speak on something already standing is your word on the record, revisable, and this door will not tell you it undoes anything.",
      ].join(" "),
    },
    law_mark: STANCE_LAW_MARK,
  };
}

/** The journal class for a resident's word. The single log's first new verb. */
export const CLASS_STANCE = "stance";
export const ACTION_STANCE = "declare-stance-on";

/** A resident's three words — welcomed, a declared neutral, opposed (Darko, 2026-10-06; see the header). */
export const STANCES = RESIDENT_WORDS;

/** The ambient block's size, per the founder-blessed exposure model: "first ~3 candidates, newest first". */
export const AMBIENT_CAP = 3;
/** The shadow read's page size. A cursor, not a feed. */
export const PAGE_SIZE = 20;
/** A list `on` names at most this many marks per call (Darko, 2026-10-20 12:47, POS-633). */
export const STANCE_LIST_MAX = 100;

const bounce = (code, defect, hint) => { const e = new Error(defect); Object.assign(e, { code, defect, hint }); return e; };

/**
 * Write one stance row to the record, or refuse with 503 when the pen cannot be reached.
 *
 * Both arms of the pen flip refuse alike (G1 / POS-156, RULING 3): the flipped arm is `appendActFlipped`
 * and the other is `appendJournal`, which now awaits the record and throws exactly as the flipped one does.
 * Either way the record is committed and awaited before the door answers, and an unreachable pen means
 * nothing was written. The refusal names no flag: `W2_PEN` decides which function writes, not whether the
 * record is the record. `safeAgain` is the end of the hint, who may speak again ("your stance is safe to
 * speak again").
 */
async function writeStanceAct(entry, safeAgain) {
  try {
    return laneFlipped("stance") ? await appendActFlipped(null, entry) : await appendJournal(null, entry);
  } catch (err) {
    if (err?.name === "PenUnreachableError")
      throw bounce(503, err.message,
        `this door's pen is the office's record; when it cannot be reached the door refuses rather than writing anywhere else — ${safeAgain}`);
    throw err;
  }
}

// ── the engine's geometry, read at a ref ─────────────────────────────────────
//
// `rect` and `overlapArea` are the world's own, and the fold itself decides
// ground contests with `overlapArea(...) > 0` ("intersection-only; densities
// compared region by region"). Re-implementing a rectangle intersection here
// would be a second geometry for one question — the drift this office keeps
// nailing shut. Null when the engine cannot be read, and every caller treats
// null as "cannot answer" rather than "no overlap".
let _geom = null;
export async function stanceGeometry(repo) {
  if (_geom?.repo === repo) return _geom.mod;
  try {
    const dir = materializeAtRef(repo, mainRef(repo), "tools");
    const g = await import(pathToFileURL(join(dir, "tools", "geometry.mjs")));
    if (typeof g.overlapArea !== "function" || typeof g.rect !== "function") return null;
    _geom = { repo, mod: g };
    return g;
  } catch { return null; }
}

/** Drop the cached engine read — for tests that rewrite a clone in place. */
export function resetStanceGeometry() { _geom = null; }

// ── the pure half ────────────────────────────────────────────────────────────

/**
 * PRECEDENCE. "Precedent weighs in on the newcomer, never the reverse."
 *
 * A mark's `date` is what the record carries and what the door stamps, so it is
 * the ordering. The id breaks a tie deterministically rather than letting two
 * marks declared in the same millisecond each claim to be the newcomer — a
 * coin-flip here would make the speaker set depend on read order.
 */
export function standsBefore(ground, incoming) {
  const a = Date.parse(ground?.date ?? "") || 0;
  const b = Date.parse(incoming?.date ?? "") || 0;
  if (a !== b) return a < b;
  return String(ground?.id ?? "") < String(incoming?.id ?? "");
}

/**
 * WHO MAY SPEAK ABOUT THIS MARK — the ground it landed on, and whose it is.
 *
 * Pure: marks in, holders out. `overlaps` is injected (the engine's, above) so
 * the decision can be falsified without a clone.
 *
 * A mark is never its own ground: an author does not consent to their own
 * declaration, and without this a resident could welcome themselves onto
 * anybody's parcel by overlapping their own earlier mark.
 */
export function groundFor(incoming, marks, overlaps) {
  if (!incoming?.at || !incoming?.extent) return [];
  return (marks ?? [])
    .filter((g) => g?.id && g.id !== incoming.id
      && g.by !== incoming.by
      && g.at && g.extent
      && standsBefore(g, incoming)
      && overlaps(g, incoming))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

/**
 * THE CANDIDATE INBOX, folded. Pure.
 *
 * `mine` is the marks this caller holds; `all` is every mark the caller may see
 * (canon plus the sketches touching their own ground — see the header on
 * the-late-welcome); `spoken` is the set of ids this caller has already given a
 * current word to. A candidate is an incoming mark that overlaps ground of mine
 * which stands before it, and which I have not answered.
 *
 * Newest first, because that is what the exposure model asks the ambient block
 * for and there is no reason for the two orders to differ.
 */
//
// ── ONE FUNCTION FOR THE LABEL AND THE INBOX (POS-361, Q6) ──────────────────
//
// A candidate is a mark whose `awaitingOf` (town-stance.mjs) names the caller's
// HOUSEHOLD — the same function the mark's own `awaiting` label reads, so the
// two can never disagree. `mine` is the ground the house holds (its residents'
// marks), `householdOf` groups handles into households (identity when absent,
// which is the old per-handle reading), and `words` are the standing words on
// current versions: any resident's word clears the whole house.
export function candidatesFrom({ mine = [], all = [], spoken = new Set(), overlaps, householdOf = (h) => h, words = [], households = null, isThing = null, elder = undefined, ownerHouse = null }) {
  const mineById = new Map(mine.map((m) => [m.id, m]));
  const myHouses = households ?? new Set(mine.map((m) => houseOf(householdOf, m.by)));
  // THE WORDS, FOUND BY THEIR MARK (POS-1057). `awaitingOf` reads only the words spoken on the mark it is asked about, and it was
  // handed every standing word for every mark. Grouped once here, each mark is handed its own; the answer is the same.
  const wordsOn = new Map();
  for (const w of words) {
    if (w?.on == null) continue;
    if (!wordsOn.has(w.on)) wordsOn.set(w.on, []);
    wordsOn.get(w.on).push(w);
  }
  const out = [];
  for (const incoming of all) {
    if (!incoming?.id || mineById.has(incoming.id)) continue;
    if (spoken.has(incoming.id)) continue;
    const ground = awaitingOf(incoming, { marks: mine, overlaps, words: wordsOn.get(incoming.id) ?? [], householdOf, isThing, elder, ownerHouse })
      .filter((a) => myHouses.has(a.who))
      .flatMap((a) => a.ground)
      .sort()
      .map((id) => mineById.get(id));
    if (!ground.length) continue;
    out.push({
      mark: incoming.id,
      by: incoming.by,
      kind: incoming.kind ?? null,
      at: incoming.at ?? null,
      extent: incoming.extent ?? null,
      date: incoming.date ?? null,
      body: incoming.body ?? "",
      published: incoming.published !== false,
      // WHICH of your marks makes you a speaker. Without it a resident is told
      // to judge something with no way to see why it is theirs to judge.
      on_your_ground: ground.map((g) => g.id),
    });
  }
  out.sort((a, b) => (a.date === b.date
    ? String(a.mark).localeCompare(String(b.mark))
    : String(b.date ?? "").localeCompare(String(a.date ?? ""))));
  return out;
}

/**
 * LATEST WINS, folded from the log. Pure.
 *
 * Rows in seq order, last word per (speaker, object) standing. There is no
 * tombstone to skip because there is no neutral row to write — absence is the
 * third state and it is expressed by never appearing here.
 *
 * ── "LATEST" IS NOW READ, NOT ASSUMED (G1 lane 3b, 2026-09-08) ──────────────
 *
 * This used to fold by overwriting a Map in the caller's order — whatever row
 * came last won — and to sort its answer by `seq` descending. Both were correct
 * exactly while one numbering existed. `stanceRows` now merges the register with
 * the 1.0 halves, and `acts.id` is a different sequence from `journal.seq`
 * (4,000s against 1,000s), so a caller handing rows in any order at all could
 * make a 2026-09-02 declaration outrank a 2026-09-08 one purely on the size of
 * its id.
 *
 * So the fold COMPARES the instant instead of trusting arrival order, and the
 * answer is ordered by instant with seq only as a tiebreak within one instant.
 * A pure function that silently depends on its caller's sort is a contract
 * written nowhere; this one now holds whatever order it is handed.
 */
const laterStance = (a, b) => {
  if (!a) return true;
  const ai = String(a.written_at ?? ""), bi = String(b.written_at ?? "");
  if (ai !== bi) return bi > ai;
  return Number(b.seq ?? 0) >= Number(a.seq ?? 0);
};

//
// ── A WORD ON AN OLDER VERSION IS ABSENT (POS-361, Q5) ──────────────────────
//
// With `versions` (town-stance.mjs § readVersions), a row spoken on a version
// of the mark that is no longer current is dropped BEFORE latest-wins, so an
// amendment reopens every word: the town's, the holder's, everyone's. Without
// `versions` every row stands, as before.
export function standingStances(rows, { by = null, versions = null, detail = false } = {}) {
  const latest = new Map();
  for (const r of rows) {
    if (r.class !== CLASS_STANCE || !r.object) continue;
    if (by && r.actor !== by) continue;
    if (!onCurrentVersion(r, versions)) continue;
    const k = `${r.actor} ${r.object}`;
    if (laterStance(latest.get(k), r)) latest.set(k, r);
  }
  return [...latest.values()]
    .map((r) => ({
      on: r.object,
      stance: r.payload?.stance ?? null,
      by: r.actor,
      at: r.written_at,
      crossing: r.crossing,
      seq: r.seq,
      // The town's word names its seat and the hand that held the pen.
      ...(r.payload?.as ? { as: r.payload.as } : {}),
      ...(r.payload?.hand ? { hand: r.payload.hand } : {}),
      ...(r.payload?.version !== undefined ? { version: r.payload.version } : {}),
      // `detail`: a ground word names the ground it was spoken on, and an owner's answer to a take or set-down names what it answers
      // and is never a ground word (POS-1316: src/ground-welcome.mjs reads both). Asked for by the settlement's readers only, so no
      // read a resident sees grows a key.
      ...(detail && Array.isArray(r.payload?.on_your_ground) ? { ground: r.payload.on_your_ground } : {}),
      ...(detail && r.payload?.answers ? { answers: r.payload.answers } : {}),
    }))
    .sort((a, b) => (String(a.at) === String(b.at) ? b.seq - a.seq : (String(a.at) < String(b.at) ? 1 : -1)));
}

// ── reading the world this door needs ────────────────────────────────────────

// ── THE NARROW READ'S COLUMN LIST (POS-195, 2026-09-22) ─────────────────────
//
// `claims.body` IS DELIBERATELY ABSENT, and its absence is the security
// property this whole lane is built on. `stance_reader` HOLDS `SELECT` on the
// table — 023's policy is `USING (true)`, because "overlaps ground you hold" is
// the world engine's answer and not a predicate this table can state — so the
// narrowing has to live somewhere the store cannot do it, and this is where.
// A draft's text is never fetched, so no downstream caller can re-expose it by
// forgetting a filter, and no future field added to a shared shaper can carry it
// along. Add a column here and you are widening a carve; 023's header says so
// and `falsifier-draft-privacy.mjs § the stance carve` reds if you do.
//
// EVERY FIELD IS `claims`' OWN. There is no join: `at` and `extent` are keys of
// the row's `geometry` jsonb, `kind` and `date` keys of its `data` spill, which
// is why 023 grants SELECT on one table and names no other.
//
// A RETURNED DRAFT IS NOT A CANDIDATE (postmark#4459, POS-1148). The clearing's return path (world2/tools/materialize.mjs) hands a mark back to its
// author as a `draft` whose `data` carries `_returned`: the world door says that mark never was, so no other household is asked for its word on it.
// The predicate is Kogane's cause and foundoutanyway's line; the COALESCE is Noe's: a draft whose `data` is NULL (claims.data has no NOT NULL) makes
// `data ? '_returned'` NULL, and `NOT (true AND NULL)` would drop it from the read. A returned mark put forward again is `pending` and stays. The
// columns are unchanged: the carve is not widened.
//
// `stake` is NOT read. "Weight" in the ruling is the mark's EXTENT — the ground
// it covers, which is what `groundFor` weighs — and no stance arm has ever
// carried a stake. An unread column would be a widening bought for nothing.
const STANCE_CLAIM_SELECT = `
  SELECT slug,
         claimant,
         status,
         geometry -> 'at'      AS at,
         geometry -> 'extent'  AS extent,
         data ->> 'kind'       AS kind,
         data ->> 'date'       AS date,
         data ->> 'by'         AS declared_by
    FROM claims
   WHERE status = ANY($1)
     AND NOT (status = 'draft' AND COALESCE(data ? '_returned', false))
   ORDER BY slug, submitted_at, id`; // oldest first within a mark, as answeredClaim reads them

// The same two statuses `guard-reads.mjs § LIVE_STATUSES` reads, spelled here
// rather than imported: `world2/tools/` is the port's own tree and `src/` does
// not reach into it. `held_review` is excluded for the reason that file records
// under "Unruled, and teed rather than guessed" — it has no 1.0 counterpart and
// there are zero rows of it today.
const LIVE_CLAIM_STATUSES = Object.freeze(["draft", "pending"]);

/**
 * One `claims` row → the candidate record the stance arms read.
 *
 * `published: false` is TOLD, not assumed, exactly as the 1.0 arm told it: a row
 * in `claims` at draft or pending has not been through a settlement, so it is
 * not canon. Canon overwrites these by id in `worldForStances`.
 *
 * `by` is the DECLARED author, falling back to the claimant column and then to
 * the id's own first segment — 1.0's own derivation (`p.by ?? id.split("/")[0]`),
 * kept because `groundFor` refuses a mark as its own ground on this field and a
 * wrong answer there would let a resident welcome themselves onto their own
 * parcel.
 */
function stanceCandidateOf(row) {
  const id = row?.slug;
  if (!id) return null;
  return {
    id,
    by: row.declared_by ?? row.claimant ?? String(id).split("/")[0],
    kind: row.kind ?? null,
    at: row.at ?? null,
    extent: row.extent ?? null,
    date: row.date ?? null,
    // ⚠ NOT `row.body`. There is no `row.body` — see § THE NARROW READ'S COLUMN
    // LIST. The empty string keeps `candidatesFrom`'s shape unchanged for every
    // caller; `ambientLine` omits the key rather than publishing an empty
    // sentence.
    body: "",
    published: false,
  };
}

/**
 * The marks a caller may weigh in about, and the ones they hold.
 *
 * Canon is `publishedState` (one cached JSON read at a ref). The live layer is
 * the store's own live claims across households — and that is the ONE place a
 * sketch becomes visible to somebody who did not write it. It is narrow by
 * construction: `candidatesFrom` only ever surfaces a mark that overlaps ground
 * the caller already holds, so nobody learns about a sketch anywhere else in
 * town. The-late-welcome is what asks for it ("a stance may arrive after the
 * sketch and before the publish"), and without it the crossing would have no
 * stance to read when it judges.
 */
// ── THE NARROW 2.0 READ, BUILT (POS-195 / DEC-14, RULING 2, 2026-09-22) ──────
//
// This arm read the sqlite journal until 2026-09-22. It now reads the store,
// through `stance_reader` — a credential that exists for this one function.
//
// WHAT WAS IN THE WAY, and why the port needed a migration rather than a wire.
// DEC-14 (runbook, ruled 2026-09-03) gave this list "its own narrow 2.0 read
// that may see overlapping drafts across households" and judged it "blocks
// nothing today". G1 removes the journal INSERT that was this arm's source, and
// G1 comes before G2, so that note stopped being true. The 2026-09-22
// measurement then found the road right and the PERMISSION absent: a private
// draft's only row in the store is `claims` at status 'draft', 007's
// `claims_read` binds PUBLIC with no `TO` clause, RLS is ENABLE so only
// `world2_owner` escapes it, 002 bars that role from runtime, and there is no
// `SECURITY DEFINER` and no `BYPASSRLS` anywhere in `world2/`. Not unwired —
// unrepresentable. RULING 2 made the law; `world2/schema/023_stance_reader.sql`
// is it, and that file's header carries the argument.
//
// ── THE BODY IS NOT FETCHED, WHICH IS STRONGER THAN NOT RETURNED ────────────
//
// The ruling: "the derivation's OUTPUT carries what the 1.0 read carries today
// — a candidate's existence, standing and weight — never a draft's body."
//
// ⚠ MEASURED, AND IT IS A BEHAVIOUR CHANGE, NOT A PRESERVATION. The 1.0 read
// DID carry the body: `candidatesFrom` copied `body` onto every candidate, tier
// 2 published a 120-character excerpt as `says`, and tier 3's page carried the
// body WHOLE and untruncated. So a resident could read another household's
// unstaked sketch, in full, at `read: "declare-stance-on"`. The ruling's own
// apposition reads that as already-narrow and it was not. Reported to Wright as
// this lane's STOP; built the way the ruling's operative clause says, because
// "never a draft's body" is the half a falsifier can hold and the half the
// sentinel test asserts.
//
// `stanceQuery`'s column list does not include `claims.body`. The draft's text
// is not filtered out downstream — it is never read out of the store, so there
// is no path by which a future caller re-exposes it by forgetting a filter.
// A CANON mark keeps its body: it is published, every resident may read it, and
// the teaching block (`lateWelcome`) is one of those bodies.
//
// ── ABSENT CREDENTIAL IS `unreachable`, NEVER THE JOURNAL ───────────────────
//
// There is no fallback arm. `WORLD2_STANCE_URL` unset, or a store that will not
// answer, returns `{ unreachable }` and every tier says so — `stanceInbox` turns
// it into its own `unavailable`, which tiers 1, 2 and 3 already render. A read
// that answered `[]` instead would tell a resident nothing awaits their word
// while a sketch sat on their ground, which is the exact failure the-late-welcome
// exists to prevent.
//
// ── THE SLOW HALF IS KEPT UNTIL ITS INPUTS MOVE (POS-1057) ───────────────────
//
// Darko, 2026-11-17 09:44 EST: "instead of cell by cell, could we just sacrifice big O space instead of time by having
// everything precomputed? like each settlement it's very clear which marks are new". Every doorstep read this whole world
// again: canon's marks copied, every locked claim fetched with its geometry (732 KB a read on 2026-11-17), every footprint
// rasterized. A bulk /doorsteps page did it 25 times.
//
// What is kept, per office thread, in memory: canon's mark objects, the first-laid instants and claim chains, and each
// canon mark's footprint record. The marks' rectangles and ages hang off those same objects (`RECTS` below,
// town-stance.mjs § elderByFirstLaid), so keeping the objects keeps those too.
//
// What it is keyed on, so a kept answer is never an old one:
//   - the published state object (one per blessed commit: world-branches.mjs § readJsonAtRef);
//   - the ids of the live claims, which with canon's ids are the slugs the first-laid read names;
//   - LOCKED_PRINT, read from the store on EVERY call: how many locked claims there are, the newest decision, and the sum
//     of their row versions (`xmin`, which Postgres moves on every write to a row). So a claim locked outside a
//     settlement moves it (19 of 183 locks from 11-10 to 11-17 were), and so does a locked row changed in place.
//
// What is never kept: the live claims (the-late-welcome needs each read's own) and the stance words.
//
// A store, or a test's stub, that cannot answer LOCKED_PRINT gets no memo: the read builds everything, as it always did.
const LOCKED_PRINT = `
  SELECT count(*)::int AS n,
         max(decided_at) AS newest,
         sum(xmin::text::bigint)::text AS writes
    FROM claims
   WHERE status = 'locked'`;

async function lockedPrint(env) {
  const r = await stanceQuery(LOCKED_PRINT, [], env);
  const row = r?.rows?.length === 1 ? r.rows[0] : null;
  if (!row || !Number.isInteger(row.n) || (row.n > 0 && (row.writes === null || row.writes === undefined))) return null;
  const newest = row.newest instanceof Date ? row.newest.toISOString() : String(row.newest ?? "");
  return `${row.n}|${newest}|${row.writes ?? ""}`;
}

const KEPT = new Map(); // repo → { built, loading }, each { state, liveKey, print, … }
const RECTS = new WeakMap(); // the engine's geometry module → (a mark object → its rectangle); read in stanceInbox
/** Tests only: forget the kept stance world. */
export function __forgetStanceWorldForTest() { KEPT.clear(); }

/** The slow half, built: canon's marks as every reader sees them (published, and frozen, since reads share them), and the locked claims folded. */
async function buildStanceWorld({ state, liveKey, print, ids, env }) {
  const laid = await stanceQuery(FIRST_LAID_SELECT, [ids], env);
  if (laid.unreachable) return { unreachable: laid.unreachable };
  const { firstClaimInstant } = await import("../world2/tools/mark-render.mjs");
  const firstLaid = new Map(), originOf = new Map(), chainOf = new Map();
  for (const r of laid.rows ?? []) {
    if (!r?.slug) continue;
    const id = String(r.slug);
    if (!chainOf.has(id)) chainOf.set(id, []);
    chainOf.get(id).push({ id: r.id, geometry: r.geometry ?? null, decided_at: r.decided_at ?? null });
    const at = Date.parse(String(firstClaimInstant(r?.laid_date, r?.submitted_at) ?? ""));
    if (!Number.isFinite(at)) continue;
    if (!firstLaid.has(id) || at < firstLaid.get(id)) { firstLaid.set(id, at); originOf.set(id, r.id); }
  }
  const canon = (state?.marks ?? []).filter((m) => m?.id).map((m) => Object.freeze({ ...m, published: true }));
  return { state, liveKey, print, canon, isCanon: new WeakSet(canon), firstLaid, originOf, chainOf,
    wholeMark: elderByFirstLaid(firstLaid), canonRecords: new WeakMap() };
}

/** The slow half for this read: the kept one when its three keys all stand, else a build, shared by the reads that arrive while it runs. */
function stanceWorldFor(repo, want) {
  if (want.print === null) return buildStanceWorld(want);   // nothing says the locked claims stood still, so nothing is kept
  const is = (k) => Boolean(k) && k.state === want.state && k.liveKey === want.liveKey && k.print === want.print;
  const slot = KEPT.get(repo) ?? {};
  if (is(slot.built)) return slot.built;
  if (is(slot.loading)) return slot.loading.promise;
  const loading = { state: want.state, liveKey: want.liveKey, print: want.print, promise: null };
  const settle = (built) => { if (KEPT.get(repo)?.loading === loading) KEPT.set(repo, built && !built.unreachable ? { built } : { built: slot.built }); };
  loading.promise = buildStanceWorld(want).then((built) => { settle(built); return built; }, (e) => { settle(null); throw e; });
  KEPT.set(repo, { built: slot.built, loading });
  return loading.promise;
}

/**
 * consent.mjs § firstCoverOrder from the engine at the newest blessing, under the World pins' at rule (POS-1078 /a /c;
 * world-branches.mjs § importBlessedWorldTool), or null when that engine has none or cannot be read (the whole-mark order, as
 * before). A blessing whose consent or its closure differs from the pin THROWS (WORLD_PIN_MISMATCH): the stance read stops by
 * name, and is never folded in the whole-mark order as though the engine were older.
 */
export async function engineFirstCoverOrder(repo) {
  try { return (await importBlessedWorldTool(repo, "consent.mjs")).firstCoverOrder ?? null; }
  catch (e) { if (isWorldPinStop(e)) throw e; return null; }
}

export async function worldForStances(repo, { dbPath: _dbPath = null, env = process.env } = {}) {
  const state = publishedState(repo).state;
  // The fold's own handle → household map (WORLD/households.json, carried into
  // the state since world#150). Stances group by HOUSEHOLD (POS-361, Q6); a
  // handle the map does not name is its own household.
  const map = state?.households ?? {};
  const householdOf = (h) => map[h] ?? h;
  const answer = await stanceQuery(STANCE_CLAIM_SELECT, [LIVE_CLAIM_STATUSES], env);
  if (answer.unreachable) return { unreachable: answer.unreachable };

  // ONE VERSION OF EACH MARK, picked by rule and never by row order: the one its neighbors answer.
  const versionsOf = new Map();
  for (const r of answer.rows) versionsOf.set(r.slug, [...(versionsOf.get(r.slug) ?? []), r]);
  const live = [...versionsOf.values()].map(answeredClaim)
    .map(stanceCandidateOf)
    .filter((m) => m && m.at && m.extent);

  // THE SLOW HALF (POS-1057, the header above): kept while the published state, the live ids and the locked claims stand.
  // The slugs the first-laid read names are the live claims' and canon's, in the order the marks below take.
  const ids = [...new Set([...live.map((m) => String(m.id)), ...(state?.marks ?? []).filter((m) => m?.id).map((m) => String(m.id))])];
  const print = state && typeof state === "object" ? await lockedPrint(env) : null;
  const kept = await stanceWorldFor(repo, { state, liveKey: live.map((m) => m.id).join("\n"), print, ids, env });
  if (kept.unreachable) return { unreachable: kept.unreachable };

  // Canon wins an id collision: a drained draft is in both, and the published
  // copy is the one everybody else can see.
  const byId = new Map();
  for (const m of live) byId.set(m.id, m);
  for (const m of kept.canon) byId.set(m.id, m);
  const marks = [...byId.values()];

  // SENIORITY IS THE FIRST-LAID DATE (postmark#4450; POS-449, "an amend does not
  // make an elder mark young"). Read here, where the claims are already read,
  // and handed to `awaitingOf` only as a comparison, so no date joins the
  // candidate rows or anything a tier prints. `stance_reader` may read `claims`
  // and nothing else (023; falsifier-draft-privacy § the stance carve), so the
  // join `firstClaimedBySlug` makes to `marks` is not open here. The first-laid
  // instant is the earliest claim on the slug that STOOD (Wright, 2026-11-05 on
  // office#924: "a claim that never stood never laid the mark"), which is a
  // `locked` one: a draft or pending claim has not cleared, a refused one never
  // stood, and a retracted one was withdrawn while pending. Each is dated as
  // `firstClaimedBySlug` dates one (mark-render.mjs § firstClaimInstant): its
  // record date, else its submitted_at. A slug with no locked claim (a draft
  // not yet cleared) keeps its own date, as before.
  // The read and its fold are `buildStanceWorld`'s, above.
  const { firstLaid, originOf, chainOf } = kept;
  const { footprintsThroughShape } = await import("../world2/tools/mark-render.mjs");
  // AND ON THE CELLS TWO MARKS SHARE (POS-571). The fold reads seniority cell by
  // cell wherever a mark's footprints say which of its cells are new (world
  // consent.mjs § seniorAtContact: "an expansion is a newcomer on its new
  // cells"), so the door asks the same blessed engine the same question, of the
  // same claims it already reads: the footprints from the earliest locked claim
  // on, through the canon shape the door is judging (`mark-render.mjs §
  // footprintsThroughShape`), so an amend locked but not yet crossed neither drops
  // the history canon's fold read nor adds what it has not (P3). They and the
  // instants stay in this closure: `elder` hands `awaitingOf` a yes or no, and
  // no date or footprint joins a candidate. An engine that cannot answer per
  // cell (one older than the rule, or one that cannot be read) leaves the
  // whole-mark order, which is what its own fold reads too.
  const firstCoverOrder = await engineFirstCoverOrder(repo);
  const records = new Map();
  const recordOf = (m) => {
    const id = String(m?.id ?? "");
    if (records.has(id)) return records.get(id);
    // a canon mark's record is built once for the kept world; every other mark's (a live claim's) for this read only
    const canonMark = m !== null && typeof m === "object" && kept.isCanon.has(m);
    let rec = canonMark ? kept.canonRecords.get(m) : undefined;
    if (!rec) {
      const at = firstLaid.get(id);
      const since = Number.isFinite(at) ? new Date(at).toISOString() : null;
      const footprints = since ? footprintsThroughShape({ chain: chainOf.get(id) ?? [], originId: originOf.get(id), originSince: since, current: m }) : null;
      rec = { id, kind: m?.kind, at: m?.at, extent: m?.extent, ...(Array.isArray(m?.points) ? { points: m.points } : {}),
        date: m?.date, ...(since ? { claimed_at: since } : {}), ...(footprints ? { footprints } : {}) };
      if (canonMark) kept.canonRecords.set(m, rec);
    }
    records.set(id, rec);
    return rec;
  };
  const elder = elderByFirstCover({ firstCoverOrder, recordOf, wholeMark: kept.wholeMark });

  // A THING IS NOT GROUND (the-town/the-not-ground), read with the office's
  // own test, the same one world.mjs uses for an act's anchor (held.mjs §
  // isThingMark).
  const [{ isThingMark }, { markClassOf }, { classExtendsOf }] = await Promise.all([
    import("./held.mjs"), import("./world-grants.mjs"), import("./world-classes.mjs")]);
  const thingOpts = { classOf: markClassOf, extendsOf: classExtendsOf() };
  const isThing = (m) => isThingMark(m, thingOpts);

  return { marks, householdOf, elder, isThing };
}

// The first-laid read, on the one table `stance_reader` holds. Six columns,
// none of them a body, only claims that stood, and its rows never leave
// `worldForStances`. The id, the geometry and the decision instant are the
// footprints' (POS-571): when each locked version took effect, and where.
const FIRST_LAID_SELECT = `
  SELECT slug,
         id,
         data ->> 'date' AS laid_date,
         submitted_at,
         decided_at,
         geometry
    FROM claims
   WHERE slug = ANY($1) AND status = 'locked'`;

// ── A STANCE OUTLIVES THE WINDOW IT WAS SPOKEN IN (postmark#2454, 2026-09-04) ──
//
// The crossing-save drains the live journal into `STATE/log/<n>.journal.jsonl`
// and truncates it. This read used to fold the live journal ALONE, so every
// stance vanished from `standing` the moment its window closed and the mark
// went back to `stances_awaiting` — lupi's seq 920 (crossing 167) was declared,
// read back, and "gone the next morning" while the act sat safe in the record
// and in the photograph. Absence is the third state; a drain is not absence.
//
// So the rows are the photographs ∪ the live journal, merged by seq — the same
// union the reverse-parity falsifier calls the record. Photographs are read
// from the world checkout the drain writes into (WORLD_CLONE by default; the
// caller's repo in tests) and cached per file by size+mtime, because a window
// once written is only ever rewritten by the drain itself. At cutover this
// read moves to the acts record (G2); until then the mirror + the photographs
// ARE the record on 1.0.
const PHOTO_CACHE = new Map(); // path → { key, rows }
const PHOTO_NAMES = new Map(); // STATE/log's path → { stamp: the directory's mtime, names: its photographs }
const PHOTO_SETTLE_MS = 2000;
function photographStanceRows(worldClone) {
  const dir = join(worldClone, "STATE", "log");
  if (!existsSync(dir)) return [];
  const out = [];
  // THE LISTING IS KEPT WHILE THE DIRECTORY STANDS (POS-1057). Every stance read listed this directory again (thousands of
  // entries on prod; a tenth of a bulk doorstep page's CPU on 2026-11-17). A directory's own mtime moves when an entry is
  // added, removed or renamed, so the names are kept on it; a photograph rewritten in place moves no directory, and is
  // caught as before by its own size and mtime below.
  //
  // A listing taken within PHOTO_SETTLE_MS of the directory's last change is used once and not kept: a file system stamps
  // mtimes on a coarse clock, so a second file written in the same tick as the first would leave the mtime where the
  // listing found it, and a kept listing would never see that file (a drained stance missing from every read, #2454).
  let names;
  try {
    const stamp = statSync(dir).mtimeMs;
    const listed = PHOTO_NAMES.get(dir);
    if (listed && listed.stamp === stamp) names = listed.names;
    else {
      const at = Date.now();
      names = readdirSync(dir).filter((n) => /^\d+\.journal\.jsonl$/.test(n));
      if (at - stamp > PHOTO_SETTLE_MS) PHOTO_NAMES.set(dir, { stamp, names }); else PHOTO_NAMES.delete(dir);
    }
  } catch { return []; }
  for (const name of names) {
    const path = join(dir, name);
    let st; try { st = statSync(path); } catch { continue; }
    const key = `${st.size}:${st.mtimeMs}`;
    const hit = PHOTO_CACHE.get(path);
    if (hit && hit.key === key) { out.push(...hit.rows); continue; }
    const rows = [];
    let text; try { text = readFileSync(path, "utf8"); } catch { continue; }
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line || !line.includes('"class":"stance"')) continue;
      try {
        const l = JSON.parse(line);
        if (l?.class !== CLASS_STANCE || !Number.isFinite(l?.seq)) continue;
        // the photograph keeps the journal's own vocabulary (`type`, `at`);
        // the read speaks hydrateRow's (`action`, `written_at`) — one shape out
        rows.push({
          seq: Number(l.seq), crossing: l.crossing == null ? null : Number(l.crossing),
          actor: l.actor, action: l.type ?? l.action ?? null, object: l.object ?? null,
          class: l.class, payload: l.payload ?? null, household: l.household ?? null,
          written_at: l.at ?? l.written_at ?? null, photograph: name,
        });
      } catch { /* a bent line is not a reason to lose the window */ }
    }
    PHOTO_CACHE.set(path, { key, rows });
    out.push(...rows);
  }
  return out;
}

// ── THE READ MOVES TO THE REGISTER (G1 lane 3b, 2026-09-08) ─────────────────
//
// The comment above this function used to end "At cutover this read moves to
// the acts record (G2); until then the mirror + the photographs ARE the record
// on 1.0." This is that move, pulled forward, because G1 cannot ship without it.
//
// THE DEFECT IT CLOSES, and it is #2454 wearing a different coat. Both of the
// old union's halves die at the store cutover: the drain stops writing
// `STATE/log/<n>.journal.jsonl` (there is no drain), and the sqlite journal
// stops being the pen. So on the first store crossing this read would answer
// `[]` for a town with live stances, every `standing` stance would go back to
// `stances_awaiting`, and the door would show a world in which the declaration
// never happened — which is the exact sentence #2454 was written to make false.
//
// AND THE MERGE KEY HAD TO CHANGE, WHICH IS NOT A DETAIL. The old union merged
// by `seq`, which was sound while both halves carried the SAME numbering: a
// photograph line and a live journal row for one act share the journal's seq.
// The register does not. `acts.id` is its own sequence (in the 4,000s where the
// journal is in the 1,000s) and `acts.journal_seq` is null for 4,483 of 4,689
// rows, so a seq-keyed union would have carried EVERY act twice — once under
// its journal seq and once under its act id — and `standingStances` would then
// have picked whichever copy happened to be last. The key is the twin key
// `(actor, action, object, written_at)`, which is `falsifier-pen-flip`'s own
// (`twinKey`) and the only thing that names one act across two numberings.
//
// A stance is safe under that key where a MARK would not be: Phase 5.6's
// deferral moves an unstaked declaration's instant, and only marks are deferred
// (`world-journal.mjs § privateDraftAct` is `CLASS_MARK` + leave-mark/amend).
// Measured 2026-09-08: 29 stance lines in the photograph, 28 in the register,
// and the one extra is a genuine duplicate — seq 1084 and 1123 are lupi's same
// declaration at the same instant, written twice. The twin key collapses it,
// which is the register being right.
//
// THE REGISTER IS PREFERRED, NOT EXCLUSIVE. It is the copy that survives the
// cutover, so where both hold an act the register's row is the one kept. But a
// register that cannot be reached must not empty the town: `actsQuery` answers
// `null` for "not asked" and an array for "asked", and only the array is
// allowed to be the whole answer.

/** One act, across two numberings. `falsifier-pen-flip.twinKey`'s own key — the only thing that names an act in both the journal's sequence and the register's. */
const stanceTwinKey = (r) =>
  JSON.stringify([String(r.actor), String(r.action), r.object == null ? null : String(r.object), String(r.written_at)]);

/** A register row in `hydrateRow`'s vocabulary, so one shape leaves this function whichever source produced it. */
function stanceRowFromAct(a) {
  return {
    seq: Number(a.id),
    crossing: a.crossing == null ? null : Number(a.crossing),
    actor: a.actor,
    action: a.action,
    object: a.object ?? null,
    at: { anchor: a.at_anchor ?? null, dx: a.at_dx ?? null, dy: a.at_dy ?? null },
    witnesses: a.witnesses ?? null,
    class: a.class,
    payload: a.payload ?? null,
    effect: a.effect ?? null,
    household: a.household ?? null,
    written_at: a.at instanceof Date ? a.at.toISOString() : String(a.at),
    register: true,   // which side answered, so a caller can say so rather than infer it
  };
}

/**
 * Every stance row in the record: the REGISTER, plus the drained photographs
 * beside it, merged by the twin key. Empty (never a throw) when neither can be
 * read.
 *
 * ASYNC because the register is. Every caller awaits it (the stance inbox, the
 * declare doors, the settlement and the town's reads) — a second synchronous
 * copy of this read is how the two would come to disagree about who is standing.
 *
 * ── THE SQLITE ARM IS GONE (G1 / POS-156, 2026-09-22) ──────────────────────
 *
 * This merged THREE sources: the photographs ∪ the live sqlite journal ∪ the
 * register, register last so it wins. The middle one is deleted with the
 * journal INSERT, and deleting it CHANGES NO ANSWER — which is why it is a
 * deletion rather than a port. POS-156's measurement put it plainly: "the
 * register arm holds the same acts and already overwrites the sqlite arm
 * wherever both hold one."
 *
 * The photographs stay, and they are not the same thing. `<n>.journal.jsonl`
 * is the DRAINED history in the world repo, written by the crossing-save, and
 * it is the reason a stance outlives the window it was spoken in (postmark#2454
 * — lupi's seq 920, declared, read back, and "gone the next morning" when this
 * read folded the live journal alone). Absence is the third state; a drain is
 * not absence, and neither is a deletion.
 */
export async function stanceRows({ dbPath = null, worldClone = WORLD_CLONE, acts = null } = {}) {
  const byTwin = new Map();

  // The photographs first, so the register's copy overwrites them where both
  // hold the act. Order is the preference, and it is stated here rather than
  // left to whichever loop happens to run last.
  if (singleLogEnabled()) {
    for (const r of photographStanceRows(worldClone)) byTwin.set(stanceTwinKey(r), r);
  }

  let rows = acts;
  if (rows == null) {
    try {
      const { actsQuery } = await import("./world2-acts.mjs");
      rows = await actsQuery(
        "SELECT id, at, crossing, actor, action, object, at_anchor, at_dx, at_dy,"
        + " witnesses, class, payload, effect, household FROM acts WHERE class = $1 ORDER BY id",
        [CLASS_STANCE]);
    } catch { rows = null; /* the register is unreachable — `null`, not `[]`; see actsQuery */ }
  }
  if (Array.isArray(rows)) for (const a of rows) {
    const r = stanceRowFromAct(a);
    byTwin.set(stanceTwinKey(r), r);
  }

  // SORTED BY THE INSTANT, not by seq. `standingStances` folds "latest wins" out
  // of this order, and seq stopped being comparable the moment two numberings
  // arrived in one list — a 1.0 row at seq 1,340 would have sorted BELOW every
  // register row at id 4,700 and lost every contest regardless of when it was
  // spoken. The instant is the one thing both sides mean the same way.
  return [...byTwin.values()].sort((a, b) => {
    const ai = String(a.written_at), bi = String(b.written_at);
    return ai === bi ? a.seq - b.seq : (ai < bi ? -1 : 1);
  });
}

/** The handles a key acts for — whose marks are "mine". */
const handlesOf = (key) => new Set([...(key?.handles ?? [])]);

/**
 * THE ONE DERIVATION every tier reads from. The integer, the ambient block and
 * the shadow are three renderings of this, never three computations of it.
 *
 * Never throws: a consent read that could take down the bare world read would
 * have bought a courtesy with the door itself. `unavailable` says which.
 */
export async function stanceInbox(repo, key, { dbPath = null, versionDeps = {} } = {}) {
  const mineHandles = handlesOf(key);
  if (!mineHandles.size) return { candidates: [], standing: [], mine: [] };
  const geom = await stanceGeometry(repo);
  if (!geom) return { candidates: [], standing: [], mine: [], unavailable: "the world's own geometry could not be read — overlap is the engine's answer, never this door's" };
  // ONE RECTANGLE PER MARK (POS-1057): the engine's own `rect`, asked once of each mark and kept beside the mark object, where
  // every pair used to ask it again of both sides. Kept per engine module, so canon's marks (the same objects from read to
  // read while `worldForStances` keeps them) are asked once, and a live claim's fresh object is asked once a read.
  let rects = RECTS.get(geom);
  if (!rects) RECTS.set(geom, rects = new WeakMap());
  const rectOf = (m) => {
    if (m === null || typeof m !== "object") return geom.rect(m);
    let r = rects.get(m);
    if (r === undefined) rects.set(m, r = geom.rect(m));
    return r;
  };
  const overlaps = (a, b) => geom.overlapArea(rectOf(a), rectOf(b)) > 0;

  // THE READ MAY BE UNREACHABLE, AND THAT IS SAID RATHER THAN ROUNDED TO ZERO.
  // `worldForStances` has no 1.0 arm to fall back on since POS-195; an office
  // without `WORLD2_STANCE_URL`, or a store that will not answer, hands back
  // `unreachable`. Answering `candidates: []` here would tell a resident nothing
  // awaits their word while a sketch sat on their ground — the-late-welcome's
  // own failure, arriving as a cheerful empty. It becomes this read's
  // `unavailable`, which all three tiers already render.
  const world = await worldForStances(repo, { dbPath });
  if (world.unreachable) return { candidates: [], standing: [], mine: [], unavailable: world.unreachable };
  const all = world.marks;
  // THE HOUSE, NOT THE HANDLE (POS-361, Q6). The ground is every mark the
  // caller's households hold, and any resident's word answers for the house.
  const householdOf = world.householdOf ?? ((h) => h);
  const myHouses = new Set([...mineHandles].map((h) => houseOf(householdOf, h)));
  const mine = all.filter((m) => myHouses.has(houseOf(householdOf, m.by)) && m.at && m.extent);
  const rows = await stanceRows({ dbPath, worldClone: repo });

  // THE VERSIONS, read only for what could await this house (Q5). The ground
  // pass runs once without words to find them, and the versions of those marks
  // decide which words still stand. Unreachable is `unavailable`, never "every
  // word stands": a stale word passed off as current would hide an amendment.
  const { isThing, elder } = world;
  // WHOSE THING EACH MARK IS NOW (POS-1316): the kept hold record's owner, so a household that gave a thing away still awaits as the ground's holder
  const ownerHouse = await ownerHouseLookup(householdOf, versionDeps);
  const open = candidatesFrom({ mine, all, overlaps, householdOf, households: myHouses, isThing, elder, ownerHouse });
  const read = await readVersions(open.map((c) => c.mark), versionDeps);
  if (read.unreachable) return { candidates: [], standing: [], mine: [], unavailable: read.unreachable };
  const words = standingStances(rows, { versions: read.versions });
  const standing = words.filter((s) => mineHandles.has(s.by));

  // WHOSE GROUND THE NUMBER COUNTED, now that it is the house's: a resident's
  // own only while every mark counted is theirs, else the household's.
  const scope = mine.every((m) => mineHandles.has(m.by)) ? stancesGround(mineHandles) : "household";
  // THE SECOND PASS READS ONLY WHAT THE FIRST FOUND (POS-1057). A word can only take a mark off the list or shorten its ground,
  // never add one: the pass above ran with no words, so every candidate with words is among `open`. Weighing the whole world a
  // second time gave the same list at twice the cost.
  const openIds = new Set(open.map((c) => c.mark));
  const stillOpen = all.filter((m) => openIds.has(m?.id));
  // A STANDING TRANSFER IS ITS GROUND HOLDER'S STANDING WELCOME (POS-1316, part B): the household that gave a thing away is not listed as
  // awaiting a word it already has, and is not invited to "clear" it with a neutral that would end the welcome. Carried to the second pass
  // only: `standing` above is the caller's own spoken words, and a transfer is not one of them; the door's eligibility check reads none.
  const seedWords = await liveSeedWords(versionDeps);
  return { candidates: candidatesFrom({ mine, all: stillOpen, overlaps, householdOf, households: myHouses, words: [...words, ...seedWords], isThing, elder, ownerHouse }), standing, mine: mine.map((m) => m.id), scope,
    // Carried for the set-down group (`stanceShadow`'s `setDowns`), which needs
    // the same world and the same stance rows — never a second read of either.
    // Nothing renders these keys; the shadow names every field it answers.
    // `householdOf` and `groundHolders` (the handles that author the ground this
    // read counted) let `stanceCountsForHandles` serve every resident of one house from this one pass.
    marks: all, stanceRows: rows, householdOf, groundHolders: [...new Set(mine.map((m) => m.by))],
    // The teaching block's one mark body, taken off the set this read already
    // holds — never a second read of the world for one sentence.
    lateWelcome: all.find((m) => m.id === LATE_WELCOME_MARK)?.body?.trim() || null };
}

// ── WHOSE GROUND THIS NUMBER COUNTED (walk #1 item 3, 2026-09-05) ───────────
//
// THE COMPLAINT, verbatim: "`household { read: "doorstep" }` says
// `stances_awaiting: 23`; `world { since: … }` for the same handle says
// `stances_awaiting: 45`. The world door is counting my household's ground
// (`on_your_ground: rei/the-lanternseed-gardens`), the household door only mine
// — but both say *stances_awaiting* and neither says whose ground it counted.
// … which number is my job?"
//
// BOTH NUMBERS WERE RIGHT. The bare world read counts `key.handles` — the whole
// house; the doorstep segment names one handle, because that page is about one
// person (doorstep-bundle.mjs § THE SUBJECT NOTE says so, to itself, and never
// to the reader). The defect was one name over two denominators.
//
// So every producer of the integer now says its scope beside it, in one field,
// in the shape the brief asked for: "household" or "resident:<handle>".
//
// ⚠ NOT SPELLED `ground`. `stanceShadow` has answered `ground:` since the door
// opened and it means something else there — the mark IDs your household holds.
// Two meanings under one key at one door is the exact confusion this field
// exists to end, so the name says what it qualifies: the number.
export const stancesGround = (handles) => {
  const held = [...new Set([...(handles ?? [])].filter(Boolean))].sort();
  return held.length === 1 ? `resident:${held[0]}` : "household";
};

// ── tier 1 + 2 · what rides the bare read ────────────────────────────────────

/**
 * POS-812 (RULED, Darko 2026-10-28: "new ground, new edge"). A stance is a word on an edge, the
 * pair of a thing and a ground. A thing on new ground is a new edge: it awaits that ground's
 * holder, and a welcome spoken on the old ground stays with the old ground. Said in plain words
 * on the world door's reads a stance shows in (the bare read's ambient block and the stance
 * shadow); NOT on the shared fold, and NOT on household { read: "stances" }: the doorstep bundle's
 * stances segment IS that read, and its bytes are held still (test/foyer-shrink F7c5,
 * test/doorstep-stances). Putting the words there moves the morning page: Darko's call.
 */
export const EDGE_LAW = "A word stays with the ground it was spoken on. The same thing on new ground is a new edge, and it starts awaiting that ground's holder.";
// the reads that carry it are the ground holder's own, so the word awaited is theirs
export const edgeLine = (c) => { const g = Array.isArray(c?.on_your_ground) ? c.on_your_ground[0] : c?.on_your_ground; return g ? `new ground, new edge: awaiting your word here, on ${g}` : null; };
// `row` (the candidate, or its one-line form) carries the edge line `c` earns, when it earns one.
const withEdge = (c, row = c) => { const edge = edgeLine(c); return edge ? { ...row, edge } : row; };
export function withEdgeWords(answer) {
  if (!answer || answer.unavailable || !Array.isArray(answer.awaiting) || !answer.awaiting.length) return answer;
  return { ...answer, awaiting: answer.awaiting.map((c) => withEdge(c)), edge: EDGE_LAW };
}

/**
 * The world door's shadow of declare-stance-on, as it goes out (POS-732; Rivet told, under Darko's POS-1524/a): the edge words on each
 * candidate, then the household door's own pager for this same derivation (household-read-page.mjs § pageStances, CORE-88), so an
 * answer past the connector's cap comes in pages by size with its cursor and parts, and one that fits comes back untouched.
 */
export async function stanceShadowPage(answer, cursor = null) {
  const { pageStances } = await import("./household-read-page.mjs");
  return pageStances(withEdgeWords(answer), { cursor });
}

/**
 * One candidate, as the ambient block shows it: one line each.
 *
 * ── `says` IS OMITTED WHEN THERE IS NO BODY TO SAY (POS-195, 2026-09-22) ────
 *
 * Since the narrow 2.0 read, an UNPUBLISHED candidate carries no body — the
 * store read never fetches `claims.body` (world2-acts.mjs § stanceQuery's column
 * list), because a draft's text is its author's until submit. A published
 * candidate still carries its own, which every resident may read anyway.
 *
 * So this key is now absent rather than empty. `says: ""` would be a sentence
 * the door invented about a sketch it declined to read, and a resident cannot
 * tell that from a sketch whose author wrote nothing — the same distinction
 * `household-media` holds one door over ("an unread mark must not be given a
 * sentence"). Omit, do not negate: what a reader does not see, they do not have
 * to interpret.
 */
const ambientLine = (c) => ({
  mark: c.mark, by: c.by, at: c.at, date: c.date,
  on_your_ground: c.on_your_ground[0] ?? null,
  ...(c.body ? { says: c.body.length > 120 ? `${c.body.slice(0, 117)}…` : c.body } : {}),
  published: c.published,
});

/**
 * THE BARE READ'S CONSENT BLOCK — the founder-blessed exposure model, tiers 1
 * and 2, verbatim from `dev/door-plan/DESIGN.md § the two additions`:
 *
 *   "the bare read carries ONE INTEGER everywhere: `stances_awaiting: N`;
 *    on your own parcel, it expands to a compact ambient block (first ~3
 *    candidates, newest first)"
 *
 * So the integer is unconditional and the detail is not. The `spine` option is the
 * caller's containment chain, which answers whether they are standing on their own
 * ground — ambient detail belongs where you live, and a market read never grows
 * it however many candidates are waiting.
 *
 * Returns null when the caller holds nothing, so a spread adds no key at all and
 * an anonymous read is byte-identical to what it was.
 */
export async function stancesBlock(repo, key, { spine = [], dbPath = null } = {}) {
  try {
    if (!handlesOf(key).size) return null;
    const inbox = await stanceInbox(repo, key, { dbPath });
    const ground = inbox.scope ?? stancesGround(handlesOf(key));
    if (inbox.unavailable) return { stances_awaiting: 0, unavailable: inbox.unavailable };
    const n = inbox.candidates.length;
    const mine = new Set(inbox.mine);
    // YOUR OWN PARCEL, IN YOUR OWN SPINE. The spine is the containment chain the
    // bare read already computed; a mark of yours in it means you are standing
    // inside your own ground, which is the one place the model expands.
    const onOwnGround = (spine ?? []).some((m) => mine.has(m?.id));
    // ⚠ TIER 1 STAYS ONE INTEGER, and this lane does not get to change that.
    // dev/door-plan/DESIGN.md § the two additions is founder-blessed and
    // verbatim: "the bare read carries ONE INTEGER everywhere:
    // `stances_awaiting: N`". A market read that grew a second key would be
    // this lane overturning a ruling it was not given. The scope rides the two
    // tiers that already carry a block — which is where BOTH numbers the
    // resident compared actually came from (walk #1 item 3: the doorstep's 23
    // is tier 3, the world `since:` read's 45 is tier 2, both below).
    if (!onOwnGround || n === 0) return { stances_awaiting: n };
    return {
      stances_awaiting: n,
      stances_awaiting_ground: ground,
      awaiting: inbox.candidates.slice(0, AMBIENT_CAP).map((c) => withEdge(c, ambientLine(c))),
      edge: EDGE_LAW,
      ...(n > AMBIENT_CAP ? { more: n - AMBIENT_CAP } : {}),
      // ⚑ TRUED 2026-09-02 (#2392). This sentence taught the WORLD door for
      // both halves, and BOTH were dead: the grant hangs on the `household`
      // class node, which nobody is and nothing sites, so neither the read nor
      // the act was ever afforded at a standpoint — a resident who followed
      // this line from their own parcel got a 422 naming coordinates
      // (null, null). What awaits your word is derived from what your house
      // HOLDS, so both halves live at the household door. This block still
      // rides the WORLD's bare read, which is right: the notice belongs where
      // you are standing even though the answering does not.
      how: `household { read: "stances" } for the whole inbox; household { do: "${ACTION_STANCE}", args: { on, stance: "welcomed"|"neutral"|"opposed" } } to speak — a stance is spoken from STANDING, not from a standpoint, so both live at the household door`,
    };
  } catch (e) {
    // The bare read answers without it rather than not at all.
    console.error(`[stance] the consent block tripped (${String(e?.message ?? e).slice(0, 160)}) — the read answers without it`);
    return null;
  }
}

// ── tier 3 · the verb's shadow ───────────────────────────────────────────────

/**
 * One candidate on the shadow's page.
 *
 * ── THIS TIER CARRIED THE BODY WHOLE (POS-195, 2026-09-22) ─────────────────
 *
 * Tier 2 truncated to 120 characters; this one published `body` UNTRUNCATED,
 * because it passed `candidatesFrom`'s records straight through. So the full
 * text of another household's unstaked sketch was readable at
 * `read: "declare-stance-on"` by anyone holding overlapping ground. That was
 * measured on the 1.0 arm and is the finding RULING 2's "never a draft's body"
 * settles.
 *
 * The store read no longer fetches a draft's body at all, so the key is empty
 * for every unpublished candidate and omitting it is the honest rendering — the
 * same reasoning as `ambientLine`, kept as its own function rather than shared,
 * because the two tiers spell the field differently (`says` against `body`) and
 * one shaper pretending otherwise is how a widening reaches two doors at once.
 */
const shadowLine = (c) => {
  if (c.body) return c;
  const { body: _withheld, ...rest } = c;
  return rest;
};

/**
 * THE FULL INBOX, cursor-paginated: "every candidate overlapping any mark you
 * hold (a mark with extent IS ground, so overlapping-precedent-holders are the
 * speakers), plus your standing stances."
 *
 * A cursor, not a feed — the same shape `world_say`'s `latest` and the apex's
 * `since:` already proved. The cursor is an opaque index into the derived,
 * newest-first order; a set that changes between pages simply changes, which is
 * what a derived inbox is.
 */
export async function stanceShadow(repo, key, { cursor = null, limit = PAGE_SIZE, by = null, over = null, dbPath = null, setDowns = false, setDownDeps = {} } = {}) {
  const inbox = await stanceInbox(repo, key, { dbPath });
  if (inbox.unavailable) return { unavailable: inbox.unavailable, stances_awaiting_ground: stancesGround(key?.handles), awaiting: [],
    ...(setDowns ? { set_downs_awaiting: [], set_downs_unavailable: "the world could not be read, so neither group of this read could be — this is not an answer that nothing waits" } : {}),
    standing: [] };

  // ONE WAITING GROUP (POS-633, round 3): `by` and `over` narrow the inbox to
  // the marks one household laid over one ground of yours, keyed exactly as the
  // household glance groups them (household-read-v2.mjs § needGroups: the
  // author, and the FIRST ground the mark lies over), so the read lists the
  // group the glance counted. Its `ids` go straight into a list stance.
  const only = (v) => (v == null || String(v).trim() === "" ? null : String(v).trim());
  const byOnly = only(by), overOnly = only(over), narrowed = byOnly != null || overOnly != null;
  const candidates = narrowed
    ? inbox.candidates.filter((c) => (byOnly == null || c.by === byOnly) && (overOnly == null || (c.on_your_ground ?? [])[0] === overOnly))
    : inbox.candidates;
  const n = Math.max(1, Math.min(Number(limit) || PAGE_SIZE, 100));
  const start = Math.max(0, Number.parseInt(String(cursor ?? "0"), 10) || 0);
  const page = candidates.slice(start, start + n).map(shadowLine);
  const next = start + n < candidates.length ? String(start + n) : null;

  return {
    stances_awaiting: candidates.length,
    ...(narrowed ? { only: { ...(byOnly != null ? { by: byOnly } : {}), ...(overOnly != null ? { over: overOnly } : {}) }, ids: page.map((c) => c.mark) } : {}),
    // WHOSE GROUND THAT NUMBER COUNTED — see § WHOSE GROUND THIS NUMBER COUNTED.
    stances_awaiting_ground: inbox.scope ?? stancesGround(key?.handles),
    awaiting: page,
    cursor: next,
    // Said out loud rather than left to be inferred from a short page — the same
    // courtesy the presence read's `capped` pays.
    complete: next == null,
    // THE SECOND GROUP (POS-138, Keemin 2026-09-24: "yes, in the same stances
    // read"): another household has set down a thing your house made, and it
    // waits on your house's word. Opt-in, so only the reads that promise it
    // (the household's stances read and the doorstep's segment of it) pay its
    // store read; the world door's shadow and the two ground-set builders
    // (`since:`'s claim effects) answer exactly what they did.
    ...(setDowns ? await setDownsGroup(key, inbox, setDownDeps) : {}),
    standing: inbox.standing,
    ground: inbox.mine,
    law: "A stance is a revisable word on an edge — welcomed or opposed, latest wins; neutral is never stored, it is absence. The ground's holder speaks.",
    // WHAT THE LAW LINE SAYS A STANCE IS; WHAT `teach` SAYS IT DOES. Two
    // residents' walks asked the second question and this read only ever
    // answered the first — see § THE TEACHING LINE above.
    teach: stanceTeach(repo ?? WORLD_CLONE, { lateWelcome: inbox.lateWelcome ?? null }),
  };
}

// ── the fourth tier · the inbox WITHOUT a standpoint ─────────────────────────
//
// THE PROBLEM THE FOUNDER NAMED (2026-08-25): the shadow above is pull-only and
// STANDPOINT-DISCOVERED. `declare-stance-on` is granted by the `household`
// class node (WORLD/marks/…/entity/household), so the apex serves its read only
// where that grant is in your spine or reach — and measured against the live
// store, `world { read: "declare-stance-on", handle: "wright" }` bounces 422,
// "not an action anywhere in your view — nothing to read", while
// `stanceInbox` for that same resident holds NINETEEN candidates awaiting their
// word. Nothing tells them. A consent law nobody is told they are party to is
// a law with no door, which is the shape the town has ruled against before.
//
// SO THE INBOX GETS A STANDING-SCOPED DOOR, and this is the round-2 precedent
// applied, not a new idea: mail folded under `household` because a letter needs
// STANDING, never a standpoint. What awaits your word is the same shape — it is
// derived from what you HOLD (`stanceInbox` keys on `key.handles` and nothing
// else), never from where your feet are. The world's read is unchanged and
// stays what it is: what you find when standing on your own ground.
//
// ONE DERIVATION, TWO DOORS. This wraps `stanceShadow` and never re-implements
// it, exactly as the town apex names a flat verb rather than copying it.
//
// AND IT NEVER THROWS. The doorstep is the recommended first read of the day;
// a morning page that 500s because the world engine is mid-write would be a
// courtesy bought with the door itself. The catch lives HERE, in the one
// function both doors call, so the two can never disagree about what a
// degraded world looks like.
export async function stancesForHandles(handles, { cursor = null, limit = PAGE_SIZE, by = null, over = null, repo = null, dbPath = null, setDowns = false, setDownDeps = {} } = {}) {
  const set = new Set([...(handles ?? [])].filter(Boolean));
  try {
    const answer = await stanceShadow(repo ?? WORLD_CLONE, { handles: set }, { cursor, limit, by, over, dbPath, setDowns, setDownDeps });
    // An honest empty, said out loud rather than left as a bare zero — psaFold's
    // manners: "no entry landed inside the window" is a real state and not a
    // failure to read. A resident with nothing awaiting must be able to tell
    // that from a door that did not answer.
    // A waiting take or set-down is a word awaited too, so the note that says
    // nothing awaits is only true when BOTH groups are empty.
    if (!answer.unavailable && !answer.only && (answer.stances_awaiting ?? 0) === 0 && !(answer.set_downs_awaiting?.length) && !(answer.awaiting_your_word?.length))
      return { ...answer, note: "nothing awaits your word — no mark has been laid over ground you hold since you last spoke. This is an ordinary state, not a quiet failure." };
    return answer;
  } catch (e) {
    return {
      // POS-1078: a World pin stop is the office's own words under 503 world-pin-mismatch, never "the record did not answer"
      unavailable: worldPinUnavailable(e) ?? `the consent inbox could not be read (${plainReason(e, "record", "the consent inbox")})`,
      awaiting: [], standing: [],
    };
  }
}

/**
 * EVERY RESIDENT'S OWN WAITING-STANCE COUNT, ONE PASS PER HOUSE (POS-1084).
 *
 * `stanceInbox` weighs the ground of the caller's whole world-household (`myHouses`), so every resident of one
 * world-household gets the same candidate list: their `stances_awaiting` is the same number. Only the ground label
 * differs (`scope`: "resident:<handle>" while every mark the pass counted is theirs, else "household"). So the
 * house is asked once, for its first resident, and each member's count and label are taken from that one pass,
 * the label by the very rule `stanceInbox` applies to a one-handle key. A house of ten costs one pass, not ten.
 *
 * Answers a Map, handle → `{ stances_awaiting, stances_awaiting_ground }`, or `{ unavailable }` and NO count (an
 * unreadable inbox is unknown, never 0), the words `stancesForHandles` uses. A pass that is unavailable leaves
 * each remaining resident to ask for themselves (its cause may be one house's), so a failure costs what it did.
 * Never throws. `inbox` stands in for `stanceInbox` in a falsifier.
 */
export async function stanceCountsForHandles(handles, { repo = null, dbPath = null, inbox: inboxOf = stanceInbox } = {}) {
  const out = new Map();
  const todo = [...new Set([...(handles ?? [])].filter(Boolean))];
  while (todo.length) {
    const first = todo.shift();
    let inbox;
    try {
      inbox = await inboxOf(repo ?? WORLD_CLONE, { handles: new Set([first]) }, { dbPath });
    } catch (e) {
      out.set(first, { unavailable: worldPinUnavailable(e) ?? `the consent inbox could not be read (${plainReason(e, "record", "the consent inbox")})` });
      continue;
    }
    if (inbox.unavailable || !Array.isArray(inbox.candidates)) {
      out.set(first, { unavailable: inbox.unavailable ?? "the consent inbox answered no count for this resident — unknown, not zero" });
      continue;
    }
    const householdOf = inbox.householdOf ?? ((h) => h);
    const house = houseOf(householdOf, first);
    const holders = inbox.groundHolders ?? [];
    const stances_awaiting = inbox.candidates.length;
    // the one-handle key's own rule: the ground is theirs only while every mark counted is theirs (no marks: theirs)
    const scopeOf = (h) => inbox.scope !== undefined && h === first ? inbox.scope : (holders.every((by) => by === h) ? stancesGround([h]) : "household");
    out.set(first, { stances_awaiting, stances_awaiting_ground: scopeOf(first) });
    for (let i = todo.length - 1; i >= 0; i--) {
      if (houseOf(householdOf, todo[i]) !== house) continue;
      const [member] = todo.splice(i, 1);
      out.set(member, { stances_awaiting, stances_awaiting_ground: scopeOf(member) });
    }
  }
  return out;
}

/**
 * A READ NEVER PERFORMS.
 *
 * `read:` is `do:`'s sibling, not a second way to act — so an envelope carrying
 * the act's own field is refused BY NAME rather than quietly ignored. Ignoring
 * it is worse than bouncing: a resident who typed a stance into a read and got a
 * cheerful listing back has been told their word was recorded when it was not.
 *
 * It lives here rather than inline in the apex because the wording is this
 * verb's, and because a decision inside a switch arm is a decision no falsifier
 * can reach without building the whole door around it.
 */
export function readNeverPerforms(fields) {
  if (!fields?.stance) return null;
  return {
    error: "bounce", code: 422, defect: "a read never performs",
    // The door named here is the household's, for the same reason the ambient
    // block's `how` was trued (#2392): the world apex affords this act at no
    // standpoint, so telling a caller to re-send it there would be sending
    // them from one refusal to another.
    hint: `to speak, use do: — household { do: "${ACTION_STANCE}", args: { on: …, stance: "welcomed"|"neutral"|"opposed" } }, which is the door a stance is spoken from. read: only ever shows you what is waiting; household { read: "stances" } is the whole inbox.`,
  };
}

// ── the write ────────────────────────────────────────────────────────────────

// ── THE OWNER'S WORD (POS-688; Darko 2026-10-19 16:39–16:45, D-O1..D-O6 at 17:14) ──
//
// "The owner's word on their thing, while someone outside the house holds it or
// has set it down, works like a mark stance: silence or neutral = borrowed;
// welcomed = yours, and final; opposed = bring it back. Neutral and opposed are
// revisable forever. A take or set-down shows in the owner's 'awaiting your
// word' list." This replaces the POS-138 set-down arm (welcomed re-sited it in
// the author's name, opposed kept canon: retired, POS-706 closes into this) and
// the first D3 (a take opposable only until the settlement printed it).
//
// ONE ANSWER, FOLDED: who owns a thing, and whether it is out of the owner's
// house, is the ownership fold's (ownership.mjs), read from the kept hold record.
// The word names the act it answers (`act: { act_id, by }`, the latest take or
// set-down of the thing's current outing), and the fold, the awaiting list and
// the clearing all read it the same way.

/**
 * A thing's owner and its current outing, from the one fold: `{ owner, outing }`,
 * or `{ unreadable }`. Never throws. `deps.ownership(thing)` stands in for the
 * kept record in a falsifier; `deps.decides` is the word door's, which acts on the answer, and has the household map the owner was folded by beside it.
 */
export async function ownershipFor(thing, deps = {}) {
  try {
    if (deps.ownership) return await deps.ownership(String(thing));
    const [{ holdRecordNow }, { ownershipOf }] = await Promise.all([import("./world-kinds.mjs"), import("./ownership.mjs")]);
    const rec = await holdRecordNow({ owners: true, decides: deps.decides === true });
    if (!rec) return { unreadable: "the holding record is not kept by this office" };
    if (!rec.owners) return { unreadable: "the record did not answer" };
    const own = ownershipOf(rec.owners, thing);
    return deps.decides ? { ...own, householdOf: rec.houses.look } : own;
  } catch (e) {
    return { unreadable: plainReason(e, "record", "a thing's owner") };
  }
}

/** The household map the word is judged by: the store's registry (POS-342), or null when it cannot be read. */
async function householdsForWords(deps = {}) {
  if (deps.householdOf !== undefined) return deps.householdOf;
  return await (await import("./world-kinds.mjs")).housesNow().catch(() => null);
}

/**
 * WHOSE THING EACH MARK IS NOW, as a household (POS-1316): `(mark) => household key | null`, from the kept hold record's owners, null for
 * a mark its maker still owns, and null when no record is kept or it could not be read (then the maker is the owner, as it always was).
 * `deps.record()` stands in for the kept record in a falsifier.
 */
export async function ownerHouseLookup(householdOf, deps = {}) {
  try {
    if (!deps.record && !(await import("./world2-acts.mjs")).world2Enabled()) return null;
    const rec = deps.record ? await deps.record() : await (await import("./world-kinds.mjs")).holdRecordNow();
    const owners = rec?.owners;
    if (!owners?.size) return null;
    return (m) => {
      const owner = owners.get(m?.id)?.owner;
      return owner == null || owner === m?.by ? null : houseOf(householdOf, String(owner));
    };
  } catch { return null; }
}

/**
 * THE STANDING TRANSFERS AS WORDS, for the awaiting list (POS-1316 B): `[{ on, by, stance: "welcomed", seed: true }]`, one per transfer
 * that stands. The settlement's own read has already proved each against the World in force at its word, so this reads THAT (the served
 * words, `seedWordsNow`) and proves nothing a second time. Before the first settlement read there is no proof to read, and the kept hold
 * record's live seeds stand in unproved (counting a thing as welcomed that is later found unprovable costs one missed invitation; counting it
 * awaiting would invite the giver to end a welcome that stands). `deps.seedWords()` stands in for both in a falsifier. Never throws: `[]`.
 */
async function liveSeedWords(deps = {}) {
  try {
    if (deps.seedWords) return await deps.seedWords();
    const now = (await import("./world-settlement.mjs")).seedWordsNow();
    if (now) return now;
    if (!deps.record && !(await import("./world2-acts.mjs")).world2Enabled()) return [];
    const rec = deps.record ? await deps.record() : await (await import("./world-kinds.mjs")).holdRecordNow();
    return [...(rec?.owners ?? [])].filter(([, st]) => st?.seed?.from != null).map(([thing, st]) => ({ on: thing, by: st.seed.from, stance: "welcomed", seed: true }));
  } catch { return []; }
}

// ── THE COMMON WORDS (POS-1295; WLD-267/a, Darko 2026-11-30: "Say it at the door, and confirm"; POS-1316, WLD-268, 2026-12-01) ──
//
// A resident read welcomed on their own lent bottle the way it reads on a mark over their ground, a revisable welcome, when on a
// thing of theirs it gave the thing away for good. So every place a resident chooses a word on a taken or set-down thing says what
// the word does to who owns it: on a ground edge a stance is revisable, latest wins; on a thing of yours another household TOOK,
// neutral lends it (still yours), welcomed gives it to them for good (cannot be undone), opposed asks for it back (returns at the next
// settlement); on a thing another household SET DOWN, neutral lends it and opposed asks for it back, and welcomed is not a word there
// (Darko, 2026-12-01: "welcoming set-down confers no ownership"): a set-down is never a gift, and a thing that passes while it stands
// where it was set down is welcomed by the giving household's ground (src/ground-welcome.mjs).
export const THING_WORDS = "on a take, neutral lends it (still yours), welcomed gives it to them for good (cannot be undone), and opposed asks for it back (returns at the next settlement); on a set-down, neutral lends it and opposed asks for it back, and welcomed is not a word there. Neutral and opposed can be changed while the thing is out; welcomed on a take is final";

/** The exact call that answers one waiting take or set-down (`kind`: the act it answers; a set-down offers no welcomed). */
export const wordCall = (thing, by, kind = "take") => kind === "set-down"
  ? `household { do: "${ACTION_STANCE}", args: { on: "${thing}", stance: "neutral" | "opposed" } } — neutral lends it to ${by} (still yours; clears this), opposed asks for it back (returns at the next settlement). welcomed is not a word for it, and either word can change while it is out. This set-down word does not record a gift. To record one, its owner's household must hold it and use give.`
  : `household { do: "${ACTION_STANCE}", args: { on: "${thing}", stance: "neutral" | "welcomed" | "opposed" } } — neutral lends it to ${by} (still yours; clears this), welcomed gives it to ${by} for good (cannot be undone: the door shows the terms and gives nothing until you confirm), opposed asks for it back (returns at the next settlement). Neutral and opposed can change while it is out; welcomed is final`;

// ── GIVING CONFIRMS ONCE (POS-1295; Wright: "welcomed on a take or set-down shows its terms and answerWord records it only when the
// resident confirms, the way a drop on the commons shows its terms first") ──
//
// A gift cannot be undone, so the owner's welcomed first answers its terms and writes nothing (world-hold.mjs § dropStakeTerms is the
// style: the terms, `to_confirm`, "Not calling is the no"). The confirmation is `accept: { to, act }`: the household it gives to and
// the take or set-down it answers, which the terms hand back verbatim. It is checked against the thing's outing at the call, so a
// confirmation of one outing never gives the thing in another: a new take or set-down, or another taker, is new terms, nothing written.

/** `args.accept`, judged before anything is read: undefined, or `{ to, act }` as strings. Anything else refuses, nothing written. */
function judgeAccept(accept) {
  if (accept === undefined) return undefined;
  const ok = accept && typeof accept === "object" && !Array.isArray(accept)
    && typeof accept.to === "string" && accept.to.trim() && ["string", "number"].includes(typeof accept.act) && String(accept.act).trim()
    && Object.keys(accept).every((k) => k === "to" || k === "act");
  if (!ok) throw bounce(422, "accept names the gift you confirm",
    `got ${JSON.stringify(accept)} — accept is { to: "<who it is given to>", act: "<the take or set-down it answers>" }, exactly as a gift's terms hand it back in to_confirm. Nothing was written.`);
  return { to: accept.to.trim(), act: String(accept.act).trim() };
}

/** Refused, nothing written: an accept on a call that gives nothing (`why` says which). */
const refuseAccept = (why) => bounce(422, "accept confirms a gift, and this call gives nothing",
  `${why}. accept confirms one gift: welcomed on a thing of your house's that another household took, naming that take. Speak again without accept; nothing was written.`);

/** The call that confirms one gift: the same call, with accept. */
const giftCall = (on, gift, handle) =>
  `household { do: "${ACTION_STANCE}", args: { on: "${on}", stance: "welcomed", accept: { to: "${gift.to}", act: "${gift.act}" }${handle ? `, handle: "${handle}"` : ""} } }`;

/** The terms of a gift not yet confirmed: what it does, and the call that confirms it. Nothing is written. */
function giftTerms({ on, by, act, what, accept, handle }) {
  const gift = { to: act.by, act: String(act.act_id) };
  return {
    on, stance: "welcomed", by, answers: act.kind, act: { act_id: act.act_id, by: act.by }, recorded: false,
    gift,
    terms: `welcomed gives ${on} to ${gift.to} for good, answering ${what}: it becomes ${gift.to}'s, theirs to keep, lend or give, and it cannot be undone (no later word of your house's brings it back). To lend it instead, say neutral: it stays yours. To have it back, say opposed: it returns at the next settlement.`,
    to_confirm: `${giftCall(on, gift, handle)}: the same call with accept. Not calling is the no; nothing is given until you make it.`,
    ...(accept ? { not_confirmed: `your accept named ${accept.to} and act ${accept.act}; what is out now is ${what} (act ${gift.act}), so nothing was given. Confirm this one, or say neutral or opposed.` } : {}),
    note: `nothing was recorded: ${on} is still yours. On a thing of yours another household took or set down: ${THING_WORDS}.`,
  };
}

/** The owner's house answers the latest take or set-down of its thing's outing: one stance row, read at every settlement. */
async function answerWord({ on, stance, by, key, own, dbPath, witnessStamp, crossing, accept, handle = null }) {
  const { latestOutingAct } = await import("./ownership.mjs");
  const act = latestOutingAct(own);
  const answered = { act_id: act.act_id, by: act.by };
  const what = act.kind === "take" ? `${act.by}'s take` : `${act.by}'s set-down`;
  // A SET-DOWN IS NEVER A GIFT (POS-1316; WLD-268, Darko 2026-12-01: "welcoming set-down confers no ownership"). The owner answers a
  // set-down with neutral (it is lent) or opposed (bring it back), and welcomed is refused before anything is read or written. The
  // reader still honours the welcomed rows already written (ownership.mjs): those gifts stand.
  if (stance === "welcomed" && act.kind === "set-down")
    throw bounce(422, "welcomed is not a word for a set-down",
      `${on} was set down by ${act.by}. This set-down word does not record a gift. To record one, its owner's household must hold it and use give. Say neutral to lend it (still yours) or opposed to ask for it back (returns at the next settlement). Nothing was written.`);
  // A GIFT IS CONFIRMED BEFORE IT IS WRITTEN (POS-1295): its terms first, and only the accept that names this outing's act and its
  // taker gives it. Neutral and opposed lend and ask back, and are written as they always were.
  if (stance === "welcomed" && !(accept && accept.to === String(act.by) && accept.act === String(act.act_id)))
    return giftTerms({ on, by, act, what, accept, handle });
  if (stance !== "welcomed" && accept) throw refuseAccept(`${stance} ${stance === "neutral" ? "lends" : "asks back"} ${on}, which gives nothing`);
  const prior = own.outing?.word ?? null;
  const stamp = witnessStamp ? await witnessStamp(by) : { at: { anchor: null, dx: null, dy: null }, witnesses: { source: "unread", reason: "no witness reader supplied", list: [] } };
  let row;
  {
    const entry = {
      crossing, actor: by, household: resolvedWorldHousehold(key) ?? null,
      action: ACTION_STANCE, object: on, cls: CLASS_STANCE,
      at: stamp.at, witnesses: stamp.witnesses,
      payload: { on, stance, by, answers: act.kind, act: answered },
      effect: stance === "opposed" ? `the owner's house asks for ${on} back from ${what}: it comes back at the next settlement`
        : stance === "welcomed" ? `the owner's house gives ${on} to ${act.by} to keep`
        : `the owner's house lends ${on} to ${act.by}`,
    };
    row = await writeStanceAct(entry, "your stance is safe to speak again");
  }
  return {
    on, stance, by, answers: act.kind, act: answered,
    seq: row.actId, crossing: row.crossing, log: row.record ?? "acts",
    witnesses: row.witnesses ? JSON.parse(row.witnesses) : null,
    ...(prior ? { superseded: { stance: prior.stance, seq: prior.stance_act } } : {}),
    effect: stance === "opposed"
      ? `you asked for ${on} back: at the next settlement it comes back to your hands, or onto your parcel if your hands are full. Until then your word can still change.`
      : stance === "welcomed"
        ? `${on} is ${act.by}'s now, to keep. That is final: it is theirs to lend or give from here.`
        : `${on} is lent to ${act.by}. It stays yours, and you can still ask for it back with opposed.`,
    note: `a thing of your house's that another household took or set down is yours to answer: ${THING_WORDS}. Silence is lending too, and leaves it awaiting your word`,
  };
}

// ── WHAT WAITS ON YOUR HOUSE'S WORD: TAKES AND SET-DOWNS (POS-688) ──────────
//
// Every thing your house owns that someone outside it has taken or set down,
// and your house has not answered: the latest take or set-down of its outing.
// A declared neutral or opposed answers it (it leaves this list, and reads in
// `standing` like every stance your house has spoken); welcomed gives it away.
// Read from the kept hold record, so no store read beyond what the hold doors
// already keep. `set_downs_awaiting`, the POS-138 spelling, stays: it is the
// set-down rows of this list, in their old shape (an agent-facing name keeps
// working, the ruling of 2026-10-18).

/**
 * The waiting rows for `handles`, newest first. Never throws: an unreadable
 * record is `unavailable`, said out loud, never an empty list. `deps.record()`
 * stands in for the kept record, `deps.householdOf` for the town's household map.
 */
export async function wordsAwaiting(handles, { marks = null, deps = {} } = {}) {
  const mine = [...new Set([...(handles ?? [])].filter(Boolean).map(String))].sort();
  if (!mine.length) return { rows: [] };
  // an office that keeps no hold record says so in the words it always has (POS-138's read, the same line)
  if (!deps.record && !(await import("./world2-acts.mjs")).world2Enabled())
    return { rows: [], unavailable: "this office cannot read the holding record — not an answer that nothing waits" };
  let rec;
  try { rec = deps.record ? await deps.record() : await (await import("./world-kinds.mjs")).holdRecordNow({ owners: true }); }
  catch (e) { return { rows: [], unavailable: `the holding record could not be read (${plainReason(e, "record", "your house's things")}) — this is not an answer that nothing waits` }; }
  if (!rec?.owners) return { rows: [], unavailable: "this office cannot read the holding record — not an answer that nothing waits" };
  const [hold, { awaitsWord, latestOutingAct, makerOf }] = await Promise.all([import("./world-hold.mjs"), import("./ownership.mjs")]);
  const householdOf = await householdsForWords(deps);
  const ours = (h) => mine.some((m) => hold.sameHousehold(m, String(h), householdOf).same);
  const standing = Array.isArray(marks) ? new Set(marks.map((m) => m?.id)) : null;
  const rows = [];
  for (const [thing, st] of rec.owners) {
    if (!awaitsWord(st) || !ours(st.owner)) continue;
    // a thing that no longer stands cannot be answered (the door looks `on` up in the same list)
    if (standing && !standing.has(thing)) continue;
    const act = latestOutingAct(st);
    rows.push({
      thing, made_by: makerOf(thing), owner: st.owner, act: act.kind, by: act.by, act_id: act.act_id,
      ...(act.kind === "set-down" ? { at: rec.places?.get(thing) ?? null } : {}),
      answer: wordCall(thing, act.by, act.kind),
    });
  }
  rows.sort((a, b) => Number(b.act_id) - Number(a.act_id));
  return { rows };
}

/** The shadow's rendering: the new list, and the set-down rows under their old name. */
async function setDownsGroup(key, inbox, deps = {}) {
  const g = await wordsAwaiting(handlesOf(key), { marks: inbox.marks ?? null, deps });
  const setDowns = g.rows.filter((r) => r.act === "set-down")
    .map((r) => ({ thing: r.thing, made_by: r.made_by, ...(r.owner !== r.made_by ? { owner: r.owner } : {}), set_down_by: r.by, at: r.at ?? null, act_id: r.act_id, answer: r.answer }));
  return {
    // said only when something waits: the morning page does not grow a key for nothing (the doorstep's byte budget)
    ...(g.rows.length ? { awaiting_your_word: g.rows } : {}),
    set_downs_awaiting: setDowns,
    // one line for both lists, under the name it has always had: they are read from one record
    ...(g.unavailable ? { set_downs_unavailable: g.unavailable } : {}),
  };
}

// ── the version a word is spoken on, and the town's word ────────────────────

/**
 * The version `on` stands at now, and the versions map the superseded read
 * folds with. Unreadable refuses: a word recorded with no version could never
 * be reopened by an amendment, which is the ruling's whole point (Q5).
 */
async function versionToRecord(on, deps = {}, readAlready = null) {
  const read = readAlready ?? await readVersions([on], { query: deps.versionsQuery });
  if (read.unreachable) throw bounce(503, "the mark's version could not be read",
    `${read.unreachable} — every word is recorded with the version of the mark it was spoken on, so the door refuses rather than record one it cannot name; nothing was written`);
  return { version: read.versions.get(on)?.current?.id ?? null, versions: read.versions };
}

const storeQuery = async (text, params) => (await import("./world2-acts.mjs")).actsQuery(text, params);

/**
 * THE TOWN'S WORD (POS-361; Darko, 2026-10-06). One row in the same log, by the
 * same verb, written by the town's own pen: the actor is postmark-pen, its
 * household the-town (the pen's own, resolved by the record exactly as for a
 * quest post), and the payload names the hand that held it.
 *
 * Everything that can refuse refuses BEFORE the row is written: the hand, the
 * word (welcomed is adoption, reserved), the mark (published only: the town's
 * seat opens when a mark publishes, and a draft is its author's), the law
 * (an opposition cites law marks that stand at the law sha, recorded with
 * their words verbatim), and the version.
 *
 * `townDeps` stands in for the store reads in a falsifier: `versionsQuery`,
 * `lawQuery`, `lawSha`, `lawMarks`, `hands`.
 */
/**
 * WHAT THE TOWN'S OPPOSED MEANS (POS-1136; Darko, 2026-11-18 14:53 EST: "the town declaring opposed to something should remove it,
 * even parcels"; Wright 20:38Z: "stamps staked on a town-opposed mark go back to each staker when it leaves, the owner included.
 * Nobody loses stamps because the town removed a mark."). The sentence the act answers, the preview answers and the row records.
 * It SAYS the ruled outcome; the fold that does it, and the return of the stamps, are the World's (WLD-201), and this door computes,
 * moves and refunds nothing. It replaces the old "an opposed mark with open stakes stands until they unwind" (POS-361's exception).
 */
export const townOpposedEffect = (cites) =>
  `the town opposes it, citing ${cites} — the mark leaves at the next settlement, a parcel included, and any stamps staked on it go back to each staker, the owner included`;

/**
 * THE PREVIEW FLAG (POS-1136). `preview` is true, false or absent; anything else, null included, is refused. It is the TOWN'S word only (`as: "town"`, one mark): a resident's
 * stance and a list of marks refuse it by name and write nothing, so no flag is ever accepted and dropped. Anything else is refused too.
 */
function judgePreview(args) {
  const p = args.preview;
  if (p === undefined || p === false) return false; // absent or false: an ordinary write. null is NOT absent: it refuses below (the household door checks field names, not types)
  if (p !== true) throw bounce(422, "preview is true or false", `got ${JSON.stringify(p)} — nothing was written`);
  return true;
}
const refusePreview = (why) => bounce(422, "a preview is the town's word on one mark",
  `${why} — pass as: "town" with one mark in on to preview it (a town hand only); a resident's stance and a list are not previewed, so nothing was written and nothing is said by a preview there`);

async function declareTownStance(repo, args, key, { dbPath = null, crossing = null, townDeps = {}, preview = false } = {}) {
  const hand = judgeTownHand(args, key, townDeps.hands);
  const on = String(args.on ?? "").trim();
  if (!on || !on.includes("/")) throw bounce(422, "which mark?",
    `pass on: "<by>/<slug>" — the mark the town is speaking about, as the telling shows its id`);
  const stance = judgeTownWord(args.stance);

  const world = await worldForStances(repo, { dbPath });
  if (world.unreachable) throw bounce(503, "the stance candidate list could not be read", world.unreachable);
  const target = world.marks.find((m) => m.id === on && m.published !== false);
  // ONE ANSWER FOR "NO SUCH MARK" AND "NOT PUBLISHED" (Wright, 2026-10-06, (c)):
  // a draft is its household's own, and a town that read drafts through the
  // stance carve would breach that, so this refusal never says which it was.
  if (!target) throw bounce(404, `no published mark "${on}"`,
    "the town speaks only on published marks: a draft is its household's own until it publishes, and the town does not read drafts. Silence publishes; an opposition to something not yet published waits for the publish and then returns it through the return path. Nothing was written.");

  const lawSha = townDeps.lawSha ?? await lawShaFor(repo, { query: townDeps.lawQuery ?? storeQuery });
  let lawMarks = townDeps.lawMarks;
  if (!lawMarks) {
    try { lawMarks = lawMarksAt(repo, lawSha.sha); }
    catch (e) {
      throw bounce(503, "the law could not be read at the law sha",
        `the town's word cites law at ${String(lawSha.sha).slice(0, 12)} (${lawSha.from}), and this office's world clone could not read it — nothing was written; ${faultLogged("the law could not be read at the law sha", e)}`);
    }
  }
  const law = citeLaw(args.law, { word: stance, lawMarks, sha: lawSha.sha });
  const { version, versions } = await versionToRecord(on, townDeps);

  const prior = standingStances(await stanceRows({ dbPath, worldClone: repo }), { by: TOWN_SPEAKER, versions })
    .find((s) => s.on === on && s.as === AS_TOWN) ?? null;
  const cites = law.map((l) => l.law).join(", ");
  const entry = {
    crossing, actor: TOWN_SPEAKER, household: TOWN_SPEAKER,
    action: ACTION_STANCE, object: on, cls: CLASS_STANCE,
    // The town's word is spoken from no place: its ground is the whole world.
    at: { anchor: null, dx: null, dy: null },
    witnesses: { source: "unread", reason: "the town's word is spoken from no place — its ground is the whole world", list: [] },
    payload: { on, stance, by: TOWN_SPEAKER, as: AS_TOWN, hand, version, law, law_sha: lawSha.sha, law_sha_from: lawSha.from },
    effect: stance === "opposed"
      ? townOpposedEffect(cites)
      : `the town has looked and says neutral — it clears "awaiting the town" and confers nothing${cites ? ` (citing ${cites})` : ""}`,
  };
  // A PREVIEW STOPS HERE: every judgment above has run (the hand, the word, the published mark, the law, the version) and the
  // effect is the one the real act records; nothing below does, so no act is appended and no pen is reached.
  if (preview) {
    return {
      preview: true, would: "declare", on, stance, as: AS_TOWN, by: TOWN_SPEAKER, household: TOWN, hand,
      version, law, law_sha: lawSha.sha, law_sha_from: lawSha.from,
      ...(prior ? { would_supersede: { stance: prior.stance, at: prior.at, seq: prior.seq, hand: prior.hand ?? null } } : {}),
      effect: entry.effect,
      nothing_written: "a preview: no act appended — speak again without preview: true to write the town's word",
    };
  }
  const row = await writeStanceAct(entry, "the town's word is safe to speak again");
  return {
    on, stance, as: AS_TOWN, by: TOWN_SPEAKER, household: TOWN, hand,
    version, law, law_sha: lawSha.sha, law_sha_from: lawSha.from,
    seq: row.actId, crossing: row.crossing, log: row.record ?? "acts",
    ...(prior ? { superseded: { stance: prior.stance, at: prior.at, seq: prior.seq, hand: prior.hand ?? null } } : {}),
    effect: row.effect,
    note: `the town's word, written by ${TOWN_SPEAKER} in ${hand}'s hand — the door writes; the crossing judges, and an amendment of the mark reopens it`,
  };
}

/**
 * declare-stance-on — one row in the single log.
 *
 * The door RECORDS AND EXPOSES; it does not enforce. Per the-deferred-gate,
 * "placement, stance, and refusal are the crossing's work" — so nothing here
 * consults a fold, blocks a mark, or changes what anybody's world looks like.
 * It writes the word down with its witnesses and gets out of the way.
 */
export async function declareStanceViaOffice(repo, args = {}, key = null, { dbPath = null, witnessStamp = null, crossing = null, setDownDeps = {}, townDeps = {}, shared = null } = {}) {
  // THE WORLD-FREEZE GATE (the engine cutover, 2026-08-24). A stance is a
  // ground act — the freeze's own bounce names it in the list — so this door
  // pauses with the other ten while the town changes engines. It is FIRST,
  // ahead of the log check below, because a frozen world's answer must not
  // depend on which office you asked: a box running without WORLD_SINGLE_LOG
  // would otherwise answer 501 "no pen here" to a question the freeze has
  // already settled with a 503.
  //
  // RETURNED, NOT THROWN, against this module's own throw-a-bounce grammar —
  // freeze.mjs § the returned shape: "every write entry this gates propagates a
  // returned { error: "bounce" } shape through both skins, while throw
  // conventions vary by module". The apex hands a run()'s return value straight
  // back, so a returned bounce reaches the caller unaltered; matching the gate's
  // one shape across all eleven doors is worth the local inconsistency.
  { const fz = worldFreezeBounce(); if (fz) return fz; }
  if (!singleLogEnabled())
    throw bounce(501, "the consent door has no pen at this office",
      "a stance is a row in the single log, and the log is switched off here — the operator runs it behind WORLD_SINGLE_LOG=1");

  // A LIST OF MARKS is this same door once per mark (below). The two gates
  // above answer the whole call once; everything after them is per mark.
  // THE PREVIEW FLAG IS JUDGED ONCE, BEFORE ANYTHING IS READ OR WRITTEN (POS-1136): true is the town's word on one mark and nothing else.
  const preview = judgePreview(args);
  // A GIFT'S CONFIRMATION IS JUDGED HERE TOO (POS-1295), its shape before anything is read: one gift, on one thing, by a resident
  const accept = judgeAccept(args.accept);
  if (Array.isArray(args.on)) {
    if (preview) throw refusePreview("a list of marks");
    if (accept) throw refuseAccept("a gift is confirmed one thing at a time, and this call names a list");
    return await declareStanceList(repo, args, key, { dbPath, witnessStamp, crossing, setDownDeps, townDeps });
  }

  // THE TOWN SPEAKS THROUGH THIS SAME VERB (POS-361), and only when the act
  // says so in its one explicit field. A town hand speaking without `as` is a
  // resident speaking for their own ground, exactly as before.
  if (args.as != null && args.as !== "") {
    if (args.as !== AS_TOWN) throw bounce(422, `as must be "${AS_TOWN}"`,
      `got ${JSON.stringify(args.as)} — as: "${AS_TOWN}" speaks the town's word through its own pen; omit it to speak as your resident`);
    if (accept) throw refuseAccept("the town's word gives nothing away");
    return await declareTownStance(repo, args, key, { dbPath, crossing, townDeps, preview });
  }
  if (preview) throw refusePreview("your own stance");

  const handles = [...(key?.handles ?? [])];
  const by = args.by ?? args.handle ?? (handles.length === 1 ? handles[0] : undefined);
  if (!by) throw bounce(422, "which resident is speaking?",
    handles.length ? `pass handle: one of ${handles.join(", ")}` : "this key acts for no resident");
  if (!key?.handles?.has(by)) throw bounce(403, `"${by}" is not one of your residents`,
    `this key acts for: ${handles.join(", ") || "(none)"}`);

  const on = String(args.on ?? "").trim();
  if (!on || !on.includes("/")) throw bounce(422, "which mark?",
    `pass on: "<by>/<slug>" — the mark you are speaking about, as the telling shows its id`);

  const stance = String(args.stance ?? "").trim();
  if (!STANCES.includes(stance))
    throw bounce(422, `stance must be ${STANCES.join(", ").replace(/, (?=[^,]*$)/, " or ")}`,
      `got ${JSON.stringify(args.stance ?? null)} — on a mark over your ground: welcomed confers your ground's standing on it, opposed is your veto, and a declared neutral clears "awaiting your word" without welcoming; all three are revisable, latest wins, and silence leaves the mark awaiting. On a thing of yours another household took or set down: ${THING_WORDS}.`);

  // ── THE GROUND'S HOLDER SPEAKS ───────────────────────────────────────────
  // `shared` is the list's reads, taken once for every id (§ declareStanceList); a single call reads its own
  const geom = shared ? shared.geom : await stanceGeometry(repo);
  if (!geom) throw bounce(503, "the world's own geometry could not be read",
    "overlap is the engine's answer and this door will not substitute its own — try again once the world store is readable");
  const overlaps = (a, b) => geom.overlapArea(geom.rect(a), geom.rect(b)) > 0;

  // A 503 rather than a 404, and the distinction is the act's whole safety: an
  // unreachable candidate read cannot tell "no such mark" from "I could not
  // look", and answering `no mark "<on>"` to the second would teach a resident
  // their neighbour's sketch does not exist. The world-geometry refusal three
  // lines up is the same shape and the same wording.
  const world = shared ? shared.world : await worldForStances(repo, { dbPath });
  if (world.unreachable) throw bounce(503, "the stance candidate list could not be read", world.unreachable);
  const all = world.marks;
  const target = all.find((m) => m.id === on);
  // The inbox is a household read: a stance is spoken from standing, and
  // `world { read: "declare-stance-on" }` bounces 422 for that reason (world-apex
  // § STANDING_SCOPED_DOORS). The hint names the read that answers.
  if (!target) throw bounce(404, `no mark "${on}"`, "ids are <by>/<slug>: see the telling, or your own inbox, household { read: \"stances\" }");

  // ── THE OWNER'S WORD (POS-688): on a thing of your house's that someone outside it holds or set down ─
  //
  // Asked BEFORE the ground's-holder arm, because it is the one case where a
  // house speaks about its own thing, which the ground arm refuses by name. Which
  // arm a word belongs to rests on whose the thing is: when that can't be read,
  // the word waits like every other act that rests on it, and nothing is written
  // (POS-1977).
  const own = await ownershipFor(on, { ...setDownDeps, decides: true });
  const { ownerUnread } = await import("./world-kinds.mjs");
  if (own?.unreadable) throw ownerUnread(on);
  if (own?.outing) {
    const householdOf = setDownDeps.householdOf ?? own.householdOf; // the one reading the owner rests on, never a second
    const hold = await import("./world-hold.mjs");
    if (hold.sameHousehold(own.owner, String(by), householdOf).same)
      return await answerWord({ on, stance, by, key, own, dbPath, witnessStamp, crossing, accept, handle: handles.length > 1 ? by : null });
  }
  // past the owner's arm nothing is given: a word on ground, or a refusal below (POS-1295)
  if (accept) throw refuseAccept(own?.outing
    ? `${on} is out of ${own.owner}'s house, and only ${own.owner}'s house gives it`
    : `${on} is not a thing of your house's that another household took`);

  // WHOSE THING IT IS NOW, NOT WHO MADE IT (POS-1316; WLD-268 read, Bevel 2026-12-01: "the ground arm uses the effective owner household
  // for the self-house exclusion, not the maker"). A house never speaks as the ground of its own thing, and its own thing is the one it
  // OWNS. So a maker who gave a thing away is just another household to it: it may speak as the holder of the ground the thing stands
  // on, and the owner's answer (the arm above) stays the owner's house alone. Authorship (the maker's amend and withdraw) is not read
  // here and is untouched.
  const ownerNow = own?.owner ?? target.by;
  const gaveAway = ownerNow !== target.by;
  const householdOf = world.householdOf ?? ((h) => h);
  const myHouses = new Set([...key.handles].map((h) => houseOf(householdOf, h)));
  if (myHouses.has(houseOf(householdOf, ownerNow))) {
    if (ownerNow === by) throw bounce(422, "a mark is never its own ground",
      "you do not consent to your own declaration — a stance is the word of the ground it landed on");
    throw bounce(422, "a mark is never its own household's ground",
      `${ownerNow} is of your own household, and a house does not consent to its own declaration — a stance is the word of the ground it landed on`);
  }
  // THE HOUSE'S GROUND, READ BY THE ONE FUNCTION (POS-361, Q6): `awaitingOf` with the house's own marks, grouped by household, with
  // seniority. A housemate's mark is the house's own and never its ground.
  const mine = all.filter((m) => myHouses.has(houseOf(householdOf, m.by)) && m.at && m.extent);
  const mineById = new Map(mine.map((m) => [m.id, m]));
  const ownerHouse = gaveAway ? (m) => (m?.id === target.id ? houseOf(householdOf, ownerNow) : null) : null;
  const ground = awaitingOf(target, { marks: mine, overlaps, householdOf, isThing: world.isThing, elder: world.elder, ownerHouse })
    .filter((a) => myHouses.has(a.who)).flatMap((a) => a.ground).sort().map((id) => mineById.get(id));
  if (!ground.length)
    throw bounce(403, `"${on}" does not stand on your ground`,
      "the ground's holder speaks: a mark with extent IS ground, so you may answer only what overlaps a mark of yours that stood there first — precedent weighs in on the newcomer, never the reverse"
      + (own?.outing ? ` — and while it is out of ${own.owner}'s house it is ${own.owner}'s to answer, by ${own.owner}'s house alone` : "")
      + (gaveAway && target.by === by ? ` — you made it and ${ownerNow}'s house owns it: you speak on it only as the holder of the ground it stands on` : ""));

  // THE VERSION IT IS SPOKEN ON (POS-361, Q5), asked before anything is
  // written, so an unreadable version refuses with nothing behind it.
  const { version, versions } = await versionToRecord(on, townDeps, shared?.versions ?? null);

  // A RETRIED LIST IS SAFE (review of #678, item 2): in a list, a mark whose standing word from this speaker is
  // already this word on this version is answered "already declared" and never written again. The single door
  // keeps its own behaviour (a repeat is a new row that supersedes the last).
  if (shared) {
    const standing = standingStances(shared.rows, { by, versions }).find((s) => s.on === on) ?? null;
    if (standing && standing.stance === stance)
      return { on, stance, by, already_declared: { at: standing.at, seq: standing.seq }, on_your_ground: ground.map((g) => g.id), version };
  }

  const stamp = shared?.stamp ?? (witnessStamp ? await witnessStamp(by) : { at: { anchor: null, dx: null, dy: null }, witnesses: { source: "unread", reason: "no witness reader supplied", list: [] } });

  {
    // THE SUPERSEDED COURTESY READS THE WHOLE RECORD, NOT ONE STORE.
    //
    // This once computed `prior` from `readJournal(db)` alone — the live sqlite
    // journal — while the read side had already moved to photographs ∪ journal
    // (#2454). So a resident re-declaring a stance whose first word had been
    // drained got a receipt saying nothing was superseded, which is the #2454
    // sentence in the smallest possible type: the town knew, and the door told
    // them it did not. (The sqlite stance row is gone with the journal INSERT,
    // G1 / POS-156, and so is the reaper that took those rows once their twin
    // was confirmed in `acts`.)
    //
    // `stanceRows` is the one derivation every tier reads from — the drained
    // photographs and the register; this shares it rather than keeping a
    // fourth opinion about what has been said.
    const prior = standingStances(shared ? shared.rows : await stanceRows({ dbPath, worldClone: repo }), { by, versions }).find((s) => s.on === on) ?? null;
    const entry = {
      crossing, actor: by, household: resolvedWorldHousehold(key) ?? null,
      action: ACTION_STANCE, object: on, cls: CLASS_STANCE,
      at: stamp.at, witnesses: stamp.witnesses,
      payload: { on, stance, by, on_your_ground: ground.map((g) => g.id), version },
      effect: stance === "welcomed"
        ? "your ground welcomes it — the crossing confers your standing on it when it judges"
        : stance === "neutral"
          ? "your ground has looked and says neutral — it clears \"awaiting your word\" and confers nothing"
          : "your ground opposes it — the crossing reads your veto when it judges",
    };
    // ── LANE ONE OF THE PEN FLIP (W2_PEN=stance; Keemin ruled the shape
    // 2026-08-29 — D1 per lane, D2 refuse, D3 reverse mirror (D3 went with
    // G1 / POS-156)). The design's
    // own pick for first: "the one door that has never had a second pen to
    // disagree with." The record is Postgres `acts`, committed and awaited
    // BEFORE anything else, and unreachable Postgres is the ruled refusal with
    // nothing written. Both arms of the flip refuse alike now (G1 / POS-156,
    // RULING 3): `writeStanceAct` is that one write and that one refusal.
    const row = await writeStanceAct(entry, "your stance is safe to speak again");
    return {
      on, stance, by,
      on_your_ground: ground.map((g) => g.id),
      // The version it was spoken on: an amendment of the mark reopens it.
      version,
      // `seq` IS THE ACT'S ID NOW (G1): there is no sqlite rowid to answer
      // with, and the record's own sequence is the one sequence left.
      seq: row.actId, crossing: row.crossing,
      // Which store is the RECORD for this act. One answer since G1, because
      // there is one record — the reverse-mirror copy this used to distinguish
      // no longer exists.
      log: row.record ?? "acts",
      witnesses: row.witnesses ? JSON.parse(row.witnesses) : null,
      ...(prior ? { superseded: { stance: prior.stance, at: prior.at, seq: prior.seq } } : {}),
      // The door does not enforce, and says so where the resident is standing
      // rather than only in a doc: the-deferred-gate, in its own words.
      effect: row.effect,
      note: "the door writes; the crossing judges — your word is recorded now and read at the next settlement",
    };
  }
}

// ── A LIST OF MARKS (Darko, 2026-10-20 12:47, POS-633) ────────────────────────
//
// `on` may be a list of explicit ids, at most STANCE_LIST_MAX. Each id is this
// door's single call, unchanged: the same provenance, the same outcome path and
// the same refusals, so a list writes exactly the acts the calls one by one
// would. Nothing is judged for the list as a whole beyond its shape. A refusal
// answers its own id and the next id is still spoken, because a mark not
// waiting on this house is no reason to leave the rest of the group silent.
//
// One fault STOPS the list: an error that is not a refusal (its code not a
// status) is the office failing, not the mark, so the ids after it are named
// as not tried rather than spoken into a failing office. Every id before it
// stands, and the answer says which. The record of who owns a mark not
// answering stops it the same way (POS-1977): it is one record for every id.
//
// The answer lifts what every landed answer shares (the speaker, the word, the
// record, the crossing, the door's note) to the top once, so a hundred ids do
// not repeat it a hundred times.
const LIST_SHARED = ["by", "stance", "log", "crossing", "note"];

/**
 * The reads a list shares, taken once. A read that fails is left to each id's call to read and refuse on its own,
 * exactly as a single call would, so nothing here decides anything.
 */
async function listReads(repo, args, key, ids, { dbPath = null, witnessStamp = null, townDeps = {} } = {}) {
  try {
    const handles = [...(key?.handles ?? [])];
    const by = args.by ?? args.handle ?? (handles.length === 1 ? handles[0] : undefined);
    const [geom, world, rows, versions] = await Promise.all([
      stanceGeometry(repo),
      worldForStances(repo, { dbPath }),
      stanceRows({ dbPath, worldClone: repo }),
      readVersions(ids, { query: townDeps.versionsQuery }),
    ]);
    const stamp = witnessStamp && by && key?.handles?.has(by) ? await witnessStamp(by) : undefined;
    return { geom, world, rows, versions, ...(stamp ? { stamp } : {}) };
  } catch {
    return null;
  }
}

async function declareStanceList(repo, args, key, opts) {
  const ids = args.on;
  if (ids.length === 0) throw bounce(422, "which marks?",
    `pass on: "<by>/<slug>" for one mark, or a list of ids for several (at most ${STANCE_LIST_MAX})`);
  if (ids.length > STANCE_LIST_MAX) throw bounce(422, `on lists ${ids.length} marks; a call speaks on at most ${STANCE_LIST_MAX}`,
    `split the list: the first ${STANCE_LIST_MAX} in this call, the rest in the next — nothing was written`);
  const bad = ids.findIndex((id) => typeof id !== "string" || !id.trim());
  if (bad >= 0) throw bounce(422, `on[${bad}] is not a mark id`,
    `every entry is "<by>/<slug>", as the telling and household { read: "stances" } show ids — nothing was written`);
  const seen = new Set();
  for (const id of ids) {
    const k = id.trim();
    if (seen.has(k)) throw bounce(422, `on lists "${k}" twice`, "name each mark once: a second word on the same mark in one call would only replace the first — nothing was written");
    seen.add(k);
  }

  // THE LIST'S READS, ONCE (review of #678, item 2): the world, its geometry, the stance record, every id's
  // version and the speaker's witness stamp, read before the first id and handed to each id's call. Each id is still
  // judged by the single door on its own, whose the thing is included (POS-1977); only the reading is shared. The town's word (as: "town") reads its own, as it always has.
  const shared = args.as ? null : await listReads(repo, args, key, ids.map((id) => id.trim()), opts);
  const each = shared ? { ...opts, shared } : opts;

  const { ownerUnread } = await import("./world-kinds.mjs");
  const results = [];
  let fault = null;
  for (const raw of ids) {
    const on = raw.trim();
    if (fault) { results.push({ on, not_tried: true }); continue; }
    try {
      const r = await declareStanceViaOffice(repo, { ...args, on }, key, each);
      if (r?.error) results.push({ on, refused: { code: r.code, defect: r.defect, hint: r.hint } });
      else if (r?.already_declared) results.push({ on, already_declared: r.already_declared });
      // a gift in a list is its terms, never landed: it is confirmed one thing at a time (POS-1295)
      else if (r?.recorded === false) results.push({ on, recorded: false, gift: r.gift, terms: r.terms, to_confirm: r.to_confirm });
      else results.push({ on, landed: true, ...r, on });
    } catch (e) {
      if (isHttpStatus(e?.code)) {
        results.push({ on, refused: { code: e.code, defect: e.defect, ...(e.hint ? { hint: e.hint } : {}), ...bounceExtras(e) } });
        if (e.defect === ownerUnread(on).defect) fault = e.defect;
      } else {
        fault = faultLogged(`a listed stance on ${on} failed`, e);
        results.push({ on, refused: { code: 500, defect: "the office failed on this mark", hint: fault } });
      }
    }
  }

  const landed = results.filter((r) => r.landed);
  const common = {};
  for (const k of LIST_SHARED) {
    if (landed.length && landed.every((r) => k in r && JSON.stringify(r[k]) === JSON.stringify(landed[0][k]))) {
      common[k] = landed[0][k];
      for (const r of landed) delete r[k];
    }
  }
  const refused = results.filter((r) => r.refused).length;
  const notTried = results.filter((r) => r.not_tried).length;
  const already = results.filter((r) => r.already_declared).length;
  const unconfirmed = results.filter((r) => r.recorded === false).length;
  return {
    marks: ids.length, landed: landed.length, refused,
    ...(already ? { already_declared: already, already_note: "already your standing word on this version of the mark: nothing was written again (a retried list is safe)" } : {}),
    ...(unconfirmed ? { gifts_unconfirmed: unconfirmed, gifts_note: "welcomed on a thing of yours another household took gives it for good: each is its terms, nothing was given, and each is confirmed on its own with its to_confirm call" } : {}),
    ...(notTried ? { not_tried: notTried } : {}),
    ...common,
    results,
  };
}

// ── the door's schema ────────────────────────────────────────────────────────
//
// STANCE_TOOLS ride the apex's SCHEMA lookup without joining the flat door's
// tool list — the CROSSING_TOOLS precedent, for the same reason and with the
// same consequence: seam 4 says the fields an act takes come from the act's own
// schema, so inventing a second grammar beside the apex row would be exactly the
// drift that seam exists to close. The flat `tools/list` count is unchanged.
export const STANCE_TOOLS = [
  { name: "world_declare_stance",
    description: "Speak your word on something standing on your ground — welcomed, neutral or opposed. A stance is a revisable word on an edge: latest wins; a declared neutral clears \"awaiting your word\" without welcoming, and silence leaves the mark awaiting. Every word is spoken on one version of the mark, and an amendment reopens it. THE TOWN'S WORD: a town hand passes as: \"town\" to speak for the town (neutral or opposed, an opposition citing law marks by id). A TOWN OPPOSED REMOVES THE MARK, A PARCEL INCLUDED: it leaves at the next settlement, and any stamps staked on it go back to each staker, the owner included. preview: true (the town's word on one mark only) runs every check and says that, and writes nothing. WHO MAY SPEAK: the ground's holder. A mark with extent IS ground, so you may answer any mark that overlaps a mark of yours which stood there first — precedent weighs in on the newcomer, never the reverse. AND ONE MORE CASE: on a thing of your house's that another household took or set down, your house answers here, on the thing itself, and the words do something else. On a TAKE: neutral lends it (still yours), welcomed gives it to them for good (cannot be undone), and opposed asks for it back (returns at the next settlement); so welcomed there first answers the gift's terms and writes nothing, and the same call with the accept those terms name gives it. On a SET-DOWN: neutral lends it and opposed asks for it back; welcomed is not a word there. This set-down word does not record a gift. To record one, its owner's household must hold it and use give. Neutral and opposed can be changed while it is out; welcomed on a take is final. A transfer the office proves on your ground at the word stays welcomed there at zero stamps and does not await another word. An unproved transfer is listed for repair and may still await your word. A later neutral or opposed ends that standing welcome (the thing then needs stamps to stay), never the gift. THIS DOOR RECORDS; IT DOES NOT ENFORCE: the door writes and the crossing judges, so your word is read at the next settlement rather than blocking anything now. ONE WORD ON MANY MARKS: on: takes a list of up to 100 ids, each its own act, and the answer gives each id's result; household { read: \"stances\", args: { by, over } } lists one waiting group's ids. To see what is waiting for you, read this same action.",
    inputSchema: { type: "object", properties: {
      on: { type: ["string", "array"], items: { type: "string" }, description: "the mark you are speaking about — <by>/<slug>, as ids appear in the telling and in your own inbox; or a list of up to 100 ids, each its own act" },
      stance: { type: "string", enum: ["welcomed", "neutral", "opposed"], description: "ON A MARK OVER YOUR GROUND: welcomed confers your ground's standing on it; opposed is your veto; a declared neutral clears \"awaiting your word\" and confers nothing. Silence leaves the mark awaiting. Latest wins, and an amendment of the mark reopens every word. ON A THING OF YOURS ANOTHER HOUSEHOLD TOOK: neutral lends it (still yours); welcomed gives it to them for good (cannot be undone: it answers the terms first, and gives only with accept); opposed asks for it back (returns at the next settlement). ON ONE THEY SET DOWN: neutral lends it and opposed asks for it back; welcomed is not a word there. This set-down word does not record a gift. To record one, its owner's household must hold it and use give. With as: \"town\" the words are neutral or opposed — the town's welcomed is adoption, reserved. The town's opposed removes the mark at the next settlement, a parcel included, and returns the stamps staked on it to each staker, the owner included." },
      preview: { type: "boolean", description: "the town's word on one mark only (as: \"town\"): true = say what it would do, writing nothing" },
      accept: { type: "object", properties: { to: { type: "string" }, act: { type: ["string", "number"] } }, description: "CONFIRMS A GIFT, and nothing else: welcomed on a thing of yours another household took gives it to them for good, so it first answers its terms and writes nothing. accept is { to, act } exactly as those terms' to_confirm names it: who it is given to and the take it answers. One that names another taker or an older outing gives nothing and answers the terms again." },
      as: { type: "string", enum: ["town"], description: "speak the TOWN's word instead of your resident's: written by the town's pen (postmark-pen, household the-town) in your hand, for the town's hands only (darko, wright, worldkeeper). The town speaks on any published mark — its ground is the whole world." },
      law: { type: "array", items: { type: "string" }, description: "with as: \"town\": the law the word applies — one or more law-mark ids (<by>/<slug>, tier constitution) that stand at the law sha; the office records each mark's words verbatim beside its id. Required for opposed; neutral may cite." },
      cursor: { type: "string", description: "READ ONLY — the page to continue from, as the previous read's `cursor` returned it" },
      limit: { type: "number", description: "READ ONLY — how many candidates per page (default 20, cap 100)" },
      handle: { type: "string", description: "which of YOUR residents is speaking (omit if your key holds one; a multi-resident key must name one)" },
    }, additionalProperties: false } },
];
