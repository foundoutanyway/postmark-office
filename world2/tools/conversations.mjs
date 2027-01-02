// conversations.mjs — THE TOWN'S SPEECH, served from `acts`.
//
// WHY THIS EXISTS. `/world/conversations` is the page the town reads itself
// back from, and 1.0 serves it out of `voices-log.jsonl` — a box-local file,
// never git, never the ledger, backed up by nothing. It is the LAST read in the
// live tier still answering from a 1.0 pen, and at the cutover that file dies
// (anti-rebake rule 6). D4's read port is what has to be standing when it does.
//
// The record is already in the store. Every voice is also an emission
// (`emissionFromVoice`, "the second consumer of a voice"), every emission is
// crystallized into a crossing log, and the seed carried 1,630 of them into
// `acts`. Since 2026-08-28 the LIVE lane reaches `acts` directly too
// (world-journal.mjs § THE LANE HOOK: "a SAY … keeps its own pen, and this is
// the SECOND consumer of the same fact"). What was missing was the derivation.
//
// MEASURED BEFORE IT WAS BUILT, against the prod office's own voices log:
//
//   1,630 emission acts · 1,630 log lines inside the acts era · 0 missing ·
//   0 extra · 0 field-drift rows. 823 log lines predate the acts era and 238
//   postdate it (the crossings after the store's floor).
//
// So the two records agree exactly where they overlap, and the falsifier
// (`falsifier-conversations-equality.mjs`) compares them era to era rather than
// whole — AB-P2's lesson, and E2's: "the store carrying more record than the
// frozen tag is the store being right."
//
// ── WHAT IS PORTED, AND FROM WHERE ──────────────────────────────────────────
//
// office `207cdaa52314ffc4ab16109c10dddbead1c92bdd`:
//
//   src/voices.mjs        e1004a5257f6b84756f0a28e22ea3a4cd3baa321
//     `chains` / `clusterVoices` / `threadOf` — VENDORED verbatim. The thread
//     derivation is 1.0's law about its own speech ("a thread is a derivation,
//     not an object") and a re-expression would be a twin.
//   src/world-journal.mjs 70c5a1f8ee751062678c696aee40975fcf969cd7
//     `composeAnchor` — VENDORED. A live `say` act stores the witnessed line
//     (anchor + offset), never a bare x,y, so a reader has to compose it back.
//
// VENDORED RATHER THAN IMPORTED, and the reason is `voices.mjs`'s own module
// init: it reads the say dials off the 1.0 sqlite world store at IMPORT time
// (`SAY_DIALS = readSayDials()`). Importing it into this tier would put a 1.0
// store read in the boot path of a Postgres-only door — the coupling the whole
// read tier exists to end — and it dies at cutover regardless.
//
// ── THE DIALS COME FROM THE STORE, NOT FROM 1.0 ─────────────────────────────
//
// Every standing number of speech is law, and `the-town/say` says so in its own
// record: *"postmark-office src/voices.mjs — every standing number of speech
// reads off this node's dials; the module constants remain only as the fallback
// a store-less boot stands on, and say so."*
//
// In 2.0 those dials are `marks` rows: the say class's PREDICATE CHILDREN, each
// a predicated mark carrying `data.slot` and `data.value` under
// `data._parent_is_law = 'the-town/say'`. (`the-town/say`'s own `dials: {}` is
// empty — the migration `dialNumber` documents, "predicate children first,
// frontmatter second", already completed for this class.) So `sayDials` below
// asks Postgres, and this door needs no 1.0 store at all.
//
// EVERY DIAL SAYS WHETHER IT WAS READ, exactly as `SAY_DIALS` does, and for
// voices.mjs's own reason: "a silent fallback is indistinguishable from a good
// read, and that is exactly how every walker in the world moved at a quarter of
// the lawful stride for five days."
//
// ⚑ AND THE HONEST LIMIT OF THAT CHECK: on today's register all seven recorded
// values EQUAL voices.mjs's fallback constants (earshot 60, fade 5, lull 30,
// hear-max 20, presence 15, speak-every 15, text-max 500). So a bug in the dial
// SOURCE would be invisible in every comparison until one of them moves. The
// falsifier states this rather than reporting a green it did not earn.

import { placedCentreOfRow } from "../../src/held.mjs"; // a held anchor's last place (POS-688, W4)
import { markIdOf, sayIdOf, sayLines, circleIndex, findConversation, ROOM_VOICES_MAX } from "../../src/circles.mjs"; // POS-1035: the one flat say line and its circle, shared with voices.mjs
import { coveredVoice } from "../../src/covered-words.mjs"; // a word in a spoken line that a household asks us to hide: the one list, shared with voices.mjs
import { roomOpen } from "../../src/hearing-window.mjs"; // CORE-97: the ONE room-across-a-settlement policy
import { roomsOf, roomsOfInSteps, roomIdOf, roomKeyOf, isRoomId } from "../../src/rooms.mjs"; // POS-1185: which room a say is in, decided once — shared with voices.mjs, never a second copy
export { roomsOf, roomsOfInSteps }; // the record's rooms, for every reader of this module (the door's kept rooms, an event's rooms)

export const VENDOR = Object.freeze({
  voices: { repo: "postmark-town/postmark-office", path: "src/voices.mjs",
            blob: "23d0a6492118c658b3111ecc0a9305ff6b16e85e", at: "1a6fe0fd4d740870cbd9f8437ce22ad58373a1d3" }, // POS-2231, joined with y1-w31: a say asks strictly which room it is in, and waits on a room's ground when that cannot be told (standing and speak only; nothing vendored here changed, the equality tests hold); before it POS-1918, y1-w31 joined with week 54 (its own last pin was 9909d7f8 at 04b78887): POS-1839's place labels (place_note says a shared name's household is not added where the wider place named after it is the same household's; one read labels its place and covers a word in its line) beside the rename lens; the vendored chains/clusterVoices/threadOf/pagedThread are unchanged on both sides (the equality tests hold). Before it, POS-2084 joined with POS-1908 (the train took main at 6cbc7c63): a covered word in a spoken line (covered-words.mjs) and the rename lens, both in voices.mjs; the vendored chains/clusterVoices/threadOf are unchanged. Before it, POS-1908 (bug/resident-handle-rename, office #1708; first pinned at 09441dbb, then 3ae0c443 for the consolidated FIX, then 18c923ad for its helper inlined, behavior unchanged): voices.mjs reads the rename lens (resident-rename.mjs § lensNow) so one resident behind two names is one voice: heardAt's own exclusion, reply()'s people lists (listeners, at_the_door, heard_by) folded to current names before dedupe, cap and count, openConversationAt's participants, say's speaking pace and lastPresent (current names, warm and cold); the vendored chains/clusterVoices/threadOf/pagedThread are unchanged, threadOf's participants stay literal and both conversation readers apply the lens at their output (the equality tests hold). POS-1859 (office #1679 carried onto week 54 through the week 53 carry 43026165, merge 9917c388): two refusal hints name world { do: "walk" } and household { do: "send" } (unplaced and the voice's length bound; chains/clusterVoices/threadOf untouched, the equality tests hold). POS-1839 (carried onto week 54 over POS-1836, #1633; the merged voices.mjs pinned at merge 883fbb6e): conversations() hands each live thread's latest voice point out through `latestOut` (never in the answer) and its place_note says whose place a shared name is on the office's /world/conversations page; it composes with POS-1836's filing in separate hunks, and the vendored chains/clusterVoices/threadOf/pagedThread are unchanged (the equality tests hold). POS-1836 FIX: the distance-alone count moves after append (speak only). POS-1836: voices.mjs files an unaddressed say by the parcel household it stands on (§ THE GROUND: filingAt, recordedGroundOf, the `ground`/`root_ground` log fields, the counted distance fallback), in nameRoom and openConversationAt only; the vendored chains/clusterVoices/threadOf/pagedThread are unchanged (the equality tests hold). POS-1522 (week 53 merged in at fcf45ec2, merge 25ca6711): voices.mjs gains conversationsStamp (the conversations page's version read) and a page revision counted in append and hydrate; the vendored chains/clusterVoices/threadOf/pagedThread are unchanged (the equality tests hold). #5396 changes reply selection only. Vendored thread derivation is unchanged. POS-1549: say, spendOrSpeak and speak carry the door's roll to the pen and the listener only (chains/clusterVoices/threadOf untouched, the equality tests hold). (week 53 takes main at 3f647634) POS-732 (and the week-52 merge, 09c0f387): a hear's reply held under the page budget and its people lists capped (reply() and openConversationAt only; chains/clusterVoices/threadOf untouched, the equality tests hold). POS-1230: a reply's cursor never lags a voice it carries (reply() only; chains/clusterVoices/threadOf untouched, the equality tests hold). POS-1232: voices.mjs hands the opt-in room voice page (roomLines) to findConversation; the vendored chains/clusterVoices/threadOf/pagedThread are unchanged (the equality tests hold). POS-1185: voices.mjs names a say's room before its act is penned and its rooms are src/rooms.mjs's (imported by both, not vendored); the vendored clusterVoices is unchanged, and threadOf and rootPlaceOf take the room's own name in both copies (the equality tests hold)
  journal: { repo: "postmark-town/postmark-office", path: "src/world-journal.mjs",
             blob: "70c5a1f8ee751062678c696aee40975fcf969cd7", at: "207cdaa52314ffc4ab16109c10dddbead1c92bdd" },
});

/** The say class, and the slots it hangs its numbers on. voices.mjs § SAY_DIAL_SPEC. */
export const SAY_CLASS_NAME = "say";
export const SAY_DIAL_SPEC = Object.freeze({
  earshot_m: [60, 1],                      // a hall, not a district
  fade_min: [5, 60 * 1000],                // on HEARING
  // conversation_lull_min RETIRED (POS-779, Darko 2026-10-24): a thread splits at the settlement, not at a lull
  speak_every_s: [15, 1000],
  text_max: [500, 1],
  hear_max: [20, 1],
  presence_min: [15, 60 * 1000],
});

/**
 * The say dials, from `marks` rows — the class's predicate children.
 *
 * `rows` are `{ slug, data }` for standing marks carrying a `slot`. Pure, so the
 * falsifier and the door read one derivation.
 *
 * Returns `{ slot: { value, read, source } }` in `SAY_DIALS`' own shape, plus
 * the millisecond conversions the module keeps ("the record keeps human units;
 * the module keeps milliseconds where it always has").
 */
export function sayDials(rows = []) {
  const bySlot = new Map();
  for (const r of rows) {
    const d = r?.data ?? {};
    if (d._parent_is_law !== `the-town/${SAY_CLASS_NAME}` && d._parentMarkId !== `the-town/${SAY_CLASS_NAME}`) continue;
    if (d.slot == null) continue;
    bySlot.set(String(d.slot), d.value);
  }
  const out = {};
  for (const [slot, [fallback, mult]] of Object.entries(SAY_DIAL_SPEC)) {
    const raw = bySlot.get(slot);
    const n = Number(raw);
    // `dialNumber`'s own admission test, verbatim in shape: a floor is required
    // and never silently right.
    const ok = raw !== undefined && raw !== null && String(raw).trim() !== "" && Number.isFinite(n) && n >= 0;
    out[slot] = { value: ok ? n : fallback, read: ok, source: ok ? "record" : "fallback", ms: (ok ? n : fallback) * mult };
  }
  return out;
}

/** The sentence a surface prints when a dial fell back. `null` is the good case. */
export function sayDialsDisclosure(dials) {
  const fell = Object.entries(dials).filter(([, d]) => !d.read).map(([slot]) => slot);
  if (!fell.length) return null;
  return `speech is standing on built-in fallbacks for ${fell.join(", ")} — no standing mark under the-town/say carries ` +
         `those slots, so these are this repo's old constants and not the town's word.`;
}

// ═════════════════════════════════════════════════════════════════════════════
// VENDORED, verbatim, with provenance
// ═════════════════════════════════════════════════════════════════════════════

/** voices.mjs `distM`, verbatim. */
const distM = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * voices.mjs `chains`, verbatim.
 *
 * "Two voices are in the same conversation when they are within earshot of each
 *  other — or when both were spoken aboard the vessel. The deck is ONE place
 *  even though it moves: the Post Office covers ~20 m a minute, so a five-minute
 *  exchange on the crossing would otherwise shatter into threads by geography
 *  alone, which is true of the coordinates and false of the conversation."
 */
const chains = (a, b, earshotM) => (a.aboard && b.aboard) || distM(a, b) <= earshotM;

/**
 * voices.mjs `clusterVoices`, verbatim (POS-779).
 *
 * "Voices chain into one conversation when they chain with ANY voice already in
 *  it (earshot, or a shared deck). THERE IS NO LULL: inside one settlement a
 *  conversation never expires, and a thread splits only at a settlement. A
 *  settlement is an instant in `boundaries` (ms, any order); a voice's epoch is
 *  how many boundaries sit at or before it, two voices in different epochs never
 *  chain, and a finished epoch never reopens."
 *
 * The `fadeMs` lull path is kept for the one caller that is not the say record
 * (the sound class's `thread_close_min`); `boundaries` absent means it.
 *
 * NOT THE SAY RECORD'S ROOMS ANY MORE (POS-1185): this still fuses two groups when one voice hears both. The record's rooms
 * are `roomsOf` (src/rooms.mjs, imported above): a say's room is decided once, and a later say fuses nothing.
 */
export function clusterVoices(list, { earshotM, fadeMs, boundaries = null } = {}) {
  const sorted = [...list].sort((a, b) => a.at - b.at);
  const marks = Array.isArray(boundaries) ? boundaries.filter(Number.isFinite).sort((a, b) => a - b) : null;
  const open = [];
  const closed = [];
  for (const v of sorted) {
    for (let i = open.length - 1; i >= 0; i--) {
      // CORE-97: voices.mjs `clusterVoices`, verbatim: a room is over once its first settlement edge has passed AND the
      // hour of grace after it ran out with no say belonging to it; the policy itself is imported, not copied.
      const over = marks ? !roomOpen(open[i].latest, v.at, marks) : v.at - open[i].latest > fadeMs;
      if (over) closed.push(...open.splice(i, 1));
    }
    const hits = open.filter((c) => c.voices.some((o) => chains(o, v, earshotM)));
    if (hits.length === 0) { open.push({ voices: [v], latest: v.at }); continue; }
    // one voice can hear two circles at once — then they were one room all along
    const host = hits[0];
    for (const other of hits.slice(1)) {
      host.voices.push(...other.voices);
      open.splice(open.indexOf(other), 1);
    }
    host.voices.push(v);
    host.voices.sort((a, b) => a.at - b.at);
    host.latest = v.at;
  }
  return [...closed, ...open].sort((a, b) => a.latest - b.latest);
}

/** voices.mjs `rootPlaceOf`, verbatim (POS-1152): the mark a room's root started at, as recorded; unknown stays absent. */
function rootPlaceOf(cluster) {
  const voices = cluster.voices;
  const root = cluster.root ?? `t${voices[0].at}-${voices[0].handle}`;
  // POS-1185: the founder is the say whose own id is the room's, to the second (the record reads an instant to the second; a recorded name keeps milliseconds)
  const key = roomKeyOf(root);
  const founder = voices.find((v) => roomKeyOf(roomIdOf(v)) === key && v.reply_to == null && markIdOf(v.place_mark));
  return founder?.place_mark ?? voices.find((v) => v.root === root && markIdOf(v.root_place_mark))?.root_place_mark ?? null;
}

/** voices.mjs `threadOf`, verbatim. */
export function threadOf(cluster, { live, voiceCap }) {
  const voices = cluster.voices;
  const first = voices[0];
  const placeMark = rootPlaceOf(cluster);
  const last = voices[voices.length - 1];
  const participants = [];
  for (const v of voices) if (!participants.includes(v.handle)) participants.push(v.handle);
  const shown = voices.slice(-voiceCap);
  // "The thread's GROUND: a bbox over every voice in the cluster — the shown
  //  list is capped, so anyone measuring from `voices` alone under-reads a long
  //  night."
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const v of voices) {
    if (v.x < x0) x0 = v.x;
    if (v.x > x1) x1 = v.x;
    if (v.y < y0) y0 = v.y;
    if (v.y > y1) y1 = v.y;
  }
  return {
    id: cluster.root ?? `t${first.at}-${first.handle}`, // POS-1185: the room's own name (rooms.mjs § roomsOf); a bare list of voices is named by its first
    ...(placeMark ? { place_mark: placeMark } : {}), // POS-1152: where the conversation STARTED (its root), never where it is now (`place`, `at` stay the latest voice's)
    live,
    place: last.place ?? null,
    at: { x: Math.round(last.x), y: Math.round(last.y) },
    aboard: Boolean(last.aboard),
    extent: {
      x0: Math.round(x0), y0: Math.round(y0),
      x1: Math.round(x1), y1: Math.round(y1),
      span_m: Math.round(Math.hypot(x1 - x0, y1 - y0)),
    },
    started: new Date(first.at).toISOString(),
    latest: new Date(last.at).toISOString(),
    participants,
    voice_count: voices.length,
    // THE FLAT LINE, EXTENDED ADDITIVELY (POS-1035, call 24): `handle, standing, said, at, at_ms, x, y` as ever, plus optional
    // `id`, `reply_to` and `circle` (circles.mjs § sayLine). The circle is resolved over the WHOLE room, not the shown page.
    voices: sayLines(shown, circleIndex(voices)),
  };
}

/**
 * voices.mjs `pagedThread`, verbatim (POS-951): a thread's voices PAGED BACK by `voicesBefore`, the page widened to keep every voice tied on its oldest instant, with `voices_earlier`
 * saying where the next page begins. `memoryMax` is the office's memory bound, which the store's page does not have: it passes none, and the note says the page is read from the record.
 */
export function pagedThread(cluster, { live, voiceCap, voicesBefore = null, memoryMax = null }) {
  const meta = threadOf(cluster, { live, voiceCap: 1 });
  const pool = Number.isFinite(voicesBefore) ? cluster.voices.filter((v) => v.at < voicesBefore) : cluster.voices;
  let from = Math.max(0, pool.length - voiceCap);
  while (from > 0 && pool[from - 1].at === pool[from].at) from -= 1;
  const raw = pool.slice(from);
  const voices = raw.length ? threadOf({ voices: raw }, { live, voiceCap: raw.length }).voices : [];
  return {
    ...meta,
    ...(from > 0 && raw.length ? { voices_earlier: { remaining: from, before_ms: raw[0].at, before: new Date(raw[0].at).toISOString(),
      note: `pass voices_before=${raw[0].at} for the ${Math.min(from, voiceCap)} before these, and so on back${memoryMax ? `: this is the office's memory, which keeps at most ${memoryMax} voices, so speech older than that is in the record, not here` : ": this page is read from the record"}` } } : {}),
    voices,
  };
}

/** The feed's own teaching (POS-951), the same words voices.mjs `conversations()` carries (test/pos-779-vendor-equality.test.mjs holds them equal). */
export const PLACE_NOTE = "a thread's `place` label is the name where its LATEST voice stands, and it WANDERS as a room moves (one party read six names in an hour while everyone stood still): never filter or anchor on it. On the office's `/world/conversations` page, where another place in the town bears the same name, a live thread's label also says whose place it is, by its household's public name (\"The Hall, Castle Solange\"), unless the wider place named after it is the same household's; a closed thread keeps the words it was spoken with. Its `at` is that same latest voice's point and its `extent` a box over the voices it holds, so both are SNAPSHOTS that move and grow with the room. The steady things are the thread's `id` and what each voice recorded: its own `x`, `y` and `at_ms`; anchor a listener on the ground by distance from those, not on the label.";
export const voicesNote = (voiceCap) => `a thread shows its newest ${voiceCap} voices (\`voice_count\` says how many it holds); \`voices_earlier\` on a thread gives the \`voices_before\` stamp to pass back (?voices_before=<ms or ISO>) for the voices before them, live threads included; this feed is the office's memory, and a ?before= page of closed threads is read from the record and takes the same ?voices_before=. A page keeps every voice tied on its oldest instant, so paging back neither skips a line nor repeats one.`;


/**
 * world-journal.mjs `composeAnchor`, verbatim.
 *
 * "The inverse: an anchor+offset back to world coordinates. What every reader of
 *  a row needs, and the reason the pair is stored rather than the point."
 *
 * The `dx == null` check is FIRST and not folded into `isFinite`, for the reason
 * that file states: `Number(null)` is 0, not NaN, so an unplaced actor's null
 * offset would compose to {0,0} — the Origin, a real place somebody could
 * be standing.
 */
export const WORLD_ANCHOR = "world";
export function composeAnchor({ anchor, dx, dy }, centreOf = null) {
  if (dx == null || dy == null) return null;
  if (!Number.isFinite(Number(dx)) || !Number.isFinite(Number(dy))) return null;
  if (!anchor || anchor === WORLD_ANCHOR) return { x: Number(dx), y: Number(dy) };
  const centre = typeof centreOf === "function" ? centreOf(anchor) : null;
  if (!centre || !Number.isFinite(Number(centre.x)) || !Number.isFinite(Number(centre.y))) return null;
  return { x: Number(centre.x) + Number(dx), y: Number(centre.y) + Number(dy) };
}

// ═════════════════════════════════════════════════════════════════════════════
// THE ROW → VOICE MAPPING, and its two eras
// ═════════════════════════════════════════════════════════════════════════════
//
// | era | how identified | where the point comes from | the mapping's source |
// |---|---|---|---|
// | `crystallized` | `legacy:emission`/`emission`, `payload.payload.class === 'sound'` | `payload.payload.x/y`, the raw world point the crossing log froze | live-reads.mjs § PRESENCE OF SOUND |
// | `live` | `action === 'say'` | the WITNESSED LINE composed back: `at_anchor` + `at_dx/at_dy` | world.mjs § mirrorVoiceAct, world-journal.mjs § the anchor |
//
// AN ACT NO ERA EXPLAINS REFUSES, and it refuses by NAME. That is the live
// lane's rule and it earned itself twice there — "an era nobody knew about
// announced itself". A dropped row here would be a conversation the town cannot
// read back and nobody would ever know to look for.
//
// THE TWO ERAS DISAGREE ABOUT POSITION ON PURPOSE. The crystallized era stores a
// bare x,y because that is the photograph the crossing log took; the live era
// stores an anchor and an offset because the 2026-08-23 witnessed-line ruling
// said a bare world x,y is "a photograph of a moving thing". A live say whose
// anchor cannot be resolved to a point is never placed at {0,0} — composeAnchor's
// own refusal, carried up. It is UNPLACED, which is not the same as refused: the
// act is understood (who, when, what was said), only its place is lost, because
// the anchor mark is gone from the store (postmark-office#351: act 2971's
// vermillion/the-track-garage was withdrawn on 2026-09-02, before the store was
// seeded). An unplaced say is left out of the clustering and disclosed by count;
// it never fails the read.

export const VOICE_ACTIONS = Object.freeze(["legacy:emission", "emission", "say"]);
export const VOICE_ORDER_SQL = "ORDER BY acts.at, acts.id";
export const SOUND = "sound";

/**
 * One `acts` row → `{ voice, era }` or `{ refused, reason }`.
 *
 * `centreOf` resolves a mark id to its world centre (world.mjs § witnessStampAt:
 * `(id) => marks.find((m) => m.id === id)?.at ?? null`), and is only consulted
 * for the live era.
 */
export function voiceOf(row, centreOf = null) {
  const action = String(row?.action ?? "");
  const p = row?.payload ?? null;

  if (action === "legacy:emission" || action === "emission") {
    const e = p?.payload;
    if (!e || typeof e !== "object") return { refused: true, reason: `act ${row?.id} is an emission with no inner payload` };
    // An emission is not necessarily a voice: the class says which. A non-sound
    // emission is SKIPPED rather than refused — it is a row this read is not
    // about, which is a different fact from a row it cannot understand.
    if (e.class !== SOUND) return { skip: true };
    const at = Date.parse(p.at ?? row.at);
    const handle = e.spoken_by ?? row.actor ?? null;
    if (!handle || !Number.isFinite(at) || !Number.isFinite(e.x) || !Number.isFinite(e.y)) {
      return { refused: true, reason: `act ${row?.id} is a sound emission missing handle/at/x/y — the record cannot say who spoke, when, or where` };
    }
    return { era: "crystallized", voice: {
      handle, text: String(e.text ?? ""), ...coveredVoice({ id: row.id, at, handle, text: e.text }), at, x: e.x, y: e.y,
      place: e.place ?? null, aboard: Boolean(e.aboard), act_id: String(row.id) } };
  }

  if (action === "say") {
    // POS-1218: the store hands `at` as a JS Date; Date.parse(Date) goes through its string form and drops the milliseconds, which would
    // misplace a say against the circles instant (2026-11-22T10:19:06.729Z). A Date keeps its own milliseconds; anything else reads as before.
    const at = row.at instanceof Date ? row.at.getTime() : Date.parse(row.at);
    const handle = row.actor ?? null;
    if (!handle || !Number.isFinite(at)) return { refused: true, reason: `act ${row?.id} is a say with no actor or no instant` };
    const point = composeAnchor({ anchor: row.at_anchor, dx: row.at_dx, dy: row.at_dy }, centreOf);
    if (!point) {
      return { unplaced: true, act_id: String(row?.id), anchor: row.at_anchor ?? null, reason:
        `act ${row?.id} is a say whose witnessed line does not compose to a point ` +
        `(anchor ${JSON.stringify(row.at_anchor)}, offset ${row.at_dx},${row.at_dy}) — ` +
        `a voice with no place cannot be clustered, and {0,0} is the Origin, a real place somebody could be standing` };
    }
    // POS-1035: a live say's act number IS its say id, and `payload.reply_to` is its one stored edge. A crystallized voice's
    // act is the crossing save's emission, not a say, so it carries no say id: old talk stays a timeline (call 13).
    const id = sayIdOf(row.id), replyTo = sayIdOf(p?.reply_to);
    return { era: "live", voice: {
      handle, text: String(p?.text ?? ""), ...coveredVoice({ id: row.id, at, handle, text: p?.text }), at, x: point.x, y: point.y,
      place: p?.place ?? null, aboard: Boolean(p?.aboard), act_id: String(row.id),
      ...(id != null ? { id } : {}), ...(replyTo != null ? { reply_to: replyTo } : {}),
      // POS-1185: the conversation this say joined, as its act recorded it when it was spoken (`payload.conversation`, a room id). An act
      // written before that has none; rooms.mjs names it as it was when spoken, and nothing here makes one up.
      ...(isRoomId(p?.conversation) ? { root: p.conversation } : {}),
      // POS-1152: the start-place mark recorded on a ROOT say's act (no reply_to, not spoken in a dungeon room); anything else on a reply or a room say is not read
      ...(replyTo == null && !p?.room && markIdOf(p?.place_mark) ? { place_mark: p.place_mark } : {}),
      // POS-1132: the shoulder this say was spoken on, as the act recorded it (payload.stood_with); an old say has none, and none is made up
      ...(typeof p?.stood_with === "string" && p.stood_with ? { stood_with: p.stood_with } : {}) } };
  }

  return { refused: true, reason: `act ${row?.id} (${action}) matches no known voice era` };
}

/**
 * Every voice the store holds, oldest first.
 *
 * ORDERED BY (at, id) AND NOT BY ROW ID. The departures read has the opposite
 * rule for a real reason — "latest wins means latest APPENDED" — and it does NOT
 * apply here: clustering is a fold over an instant-sorted list (`clusterVoices`
 * sorts by `at` itself as its first line), so the record's file order decides
 * nothing. Sorting in SQL only makes the order the fold will impose anyway
 * visible to a reader of the answer.
 *
 * `strict` refuses the whole read on an act no era explains, matching
 * `departureRecords`. A door that answered around an unreadable act would serve
 * a conversation with a hole in it and call it the record.
 *
 * AN UNPLACED SAY IS NOT AN UNREADABLE ACT. It is left out of `voices` and
 * returned in `unplaced`, so the door can say how many it could not place.
 * Refusing the whole read on it is what 500'd every caller on prod (#351).
 */
export function voiceRecords(rows, { centreOf = null, strict = true } = {}) {
  const voices = [];
  const refusals = [];
  const unplaced = [];
  const eras = { crystallized: 0, live: 0 };
  let skipped = 0;
  for (const row of rows ?? []) {
    const r = voiceOf(row, centreOf);
    if (r.skip) { skipped += 1; continue; }
    if (r.refused) { refusals.push(r.reason); continue; }
    if (r.unplaced) { unplaced.push({ act_id: r.act_id, anchor: r.anchor, reason: r.reason }); continue; }
    eras[r.era] += 1;
    // The era rides the record. It decides nothing about clustering — a voice is
    // a voice — but the equality falsifier has to scope its comparison per era,
    // because the two are not one contiguous stretch of time: the crystallized
    // record ends at the last crossing save and the live one begins at the lane
    // hook, with an un-crystallized frontier in between.
    voices.push({ ...r.voice, era: r.era });
  }
  if (strict && refusals.length) {
    throw new Error(`${refusals.length} voice act(s) match no known era, e.g.\n  ${refusals[0]}`);
  }
  return { voices, eras, refusals, unplaced, non_sound_emissions: skipped };
}

/**
 * THE LIVE SAYS, IN THE AIR (POS-694). `/world2/say` reads presence through
 * live-reads.mjs § emissionOf, which knows only the crystallized era: the
 * crossing-save's emission acts, the last of them written 2026-08-27. Every
 * say since is a live `say` act, so the say read heard nothing said in seven
 * weeks. This hands each live say over in the emission row's own shape, placed
 * by `voiceOf` (the one say → voice mapping, never a second), so every presence
 * reader downstream reads both eras unchanged.
 *
 * A live say stamps no radius and no hearing time of its own, so it carries
 * the say class's `earshotM` and `fadeMs` as read now (`sayDials`), and says
 * so (`_live`). Emission rows pass through untouched; a say whose witnessed
 * line does not compose is left out and named in `unplaced`, as on
 * /world2/conversations.
 */
export function sayActsAsEmissions(rows, { centreOf = null, earshotM, fadeMs } = {}) {
  const out = [];
  const unplaced = [];
  let live = 0;
  for (const row of rows ?? []) {
    if (row?.action !== "say") {
      const e = row?.payload?.payload, shown = e ? coveredVoice({ id: row.id, at: Date.parse(row.payload.at ?? row.at), handle: e.spoken_by ?? row.actor ?? null, text: e.text }) : null;
      out.push(shown ? { ...row, payload: { ...row.payload, payload: { ...e, ...shown } } } : row);
      continue;
    }
    const r = voiceOf(row, centreOf);
    if (r.unplaced) { unplaced.push({ act_id: r.act_id, anchor: r.anchor, reason: r.reason }); continue; }
    if (!r.voice) continue; // a say with no actor or instant: no one to hear
    const v = r.voice;
    const born = new Date(v.at).toISOString();
    live += 1;
    out.push({ id: row.id, at: born, actor: v.handle, action: "say", payload: { at: born, payload: {
      class: SOUND, x: v.x, y: v.y, text: v.text, ...(v.words_note ? { words_note: v.words_note } : {}), spoken_by: v.handle, aboard: v.aboard, place: v.place,
      radius_m: earshotM, ttl_min: fadeMs / 60_000, ttl_expires_at: new Date(v.at + fadeMs).toISOString(), _live: true,
    } } });
  }
  return { rows: out, live, unplaced };
}

/**
 * The anchors' centres, from EVERY mark the store holds, standing or retired.
 * A say happened where its anchor stood at the time; a mark retired since is
 * still the store's record of that place, so its last geometry composes the
 * line. (The say dials are law and read only what stands: that filter belongs
 * to `sayDials`'s caller, not here.)
 */
export const ANCHOR_MARKS_SQL = "SELECT slug, status, geometry, data FROM marks";
// canon's centre, or where a held anchor last stood (POS-688, W4: a say anchored on a thing
// that is now in someone's hands still has a place)
export function anchorCentres(markRows = []) {
  return new Map(markRows.map((m) => [m.slug, placedCentreOfRow(m)]));
}

/** The answer's line about the says it could not place, or null when it placed them all. */
export function unplacedDisclosure(unplaced = []) {
  if (!unplaced.length) return null;
  const e = unplaced[0];
  return `${unplaced.length} say${unplaced.length === 1 ? "" : "s"} could not be placed and ${unplaced.length === 1 ? "is" : "are"} left out of every ` +
    `conversation: the witnessed line does not compose to a point, most often because the anchor mark is in no row of the store ` +
    `(e.g. act ${e.act_id}, anchor ${JSON.stringify(e.anchor)}). ` +
    "A say with no place is never put at {0,0}, the Origin, a real place somebody could be standing.";
}

/**
 * voices.mjs `conversations`, over voice records.
 *
 * "The page's read: every conversation in the world, live ones first. Served
 *  from the LOG, not the ear's window (Keemin: 'let's not auto-delete, so we can
 *  look back at them')."
 *
 * A ROOM IS THE SAYS THAT NAME IT (POS-1185, Darko 2026-11-22: "we simply dont merge separate conversations just because there
 * is a geometric linker later on"). Until then this grouped every voice by earshot on every read, and a say within earshot of
 * two rooms fused them, so the younger room's id stopped opening anything. Now each say's room is decided once, when it is
 * spoken (src/rooms.mjs § roomsOf): a recorded name where the act carries one, else the room it joined when it was spoken.
 *
 * ONE THREAD PER PLACE PER SETTLEMENT (POS-779, Darko 2026-10-24): the same
 * earshot grouping, the time-lull split gone. `boundaries` are the settlements
 * (ms) at or before `now`; LIVE is the newest settlement's threads, CLOSED the
 * earlier ones'. No boundary known: one epoch, everything live, said in
 * `settlement_disclosed`. (The sailing night's lull ruling is superseded by this
 * one: a four-hour party is one thread because nothing splits it but a settlement.)
 *
 * SHOW EARLIER (POS-779): `closed` is one PAGE of closedMax threads, newest first, and `earlier` says what is behind it:
 * `remaining` threads and the `before` cursor to ask the next page with. `before` (ms) asks for the page of closed threads whose
 * newest line is strictly earlier than it, with no live threads. A page keeps every thread tied on its last line's instant, so
 * a cursor never skips one. voices.mjs `conversations` pages the same way (the equality falsifier holds them together).
 */
export function conversationsOf(voices, { now, earshotM, boundaries = [], closedMax = 40, voiceCap = 80, fadeMs, before = null, voicesBefore = null, find = null }) {
  const marks = edgesAt(boundaries, now);
  // POS-1185: the rooms are the says that name them (src/rooms.mjs § roomsOf, the derivation voices.mjs's memory uses too): a say's
  // room was decided when it was spoken, so a later say within earshot of two rooms fuses nothing and no room's id stops opening it.
  const clusters = roomsOf(voices, { earshotM, boundaries: marks });
  // POS-1035: a named room or circle, found among every thread the record holds — voices.mjs `conversations` finds the same way
  if (find) return conversationFound(clusters, find, { now, earshotM, boundaries: marks, voiceCap });
  return conversationsBody(conversationsPage(clusters, { now, boundaries: marks, closedMax, before }), { now, earshotM, boundaries: marks, voiceCap, fadeMs, voicesBefore });
}

/** The published settlements at or before `now`, ascending. */
const edgesAt = (boundaries, now) => boundaries.filter((m) => Number.isFinite(m) && m <= now).sort((a, b) => a - b);

/**
 * WHICH ROOMS A PAGE HOLDS (POS-1185), decided from each room's newest instant alone (`latest`), so it can be decided before any
 * room's voices are read: the live rooms (none behind a cursor), one page of closed rooms newest first — widened to keep every room
 * tied on the page's last instant — and how many closed rooms are behind it. `rooms` is anything carrying `latest`, in the rooms'
 * own order (rooms.mjs § roomsOf): whole rooms, or the door's kept index of them.
 */
export function conversationsPage(rooms, { now, boundaries = [], closedMax = 40, before = null }) {
  const marks = edgesAt(boundaries, now);
  const live = [];
  const closed = [];
  for (const c of rooms) (roomOpen(c.latest, now, marks) ? live : closed).push(c);
  const paged = Number.isFinite(before);
  const older = (paged ? closed.filter((c) => c.latest < before) : closed).sort((a, b) => b.latest - a.latest);
  let cut = Math.min(closedMax, older.length);
  while (cut < older.length && older[cut].latest === older[cut - 1].latest) cut += 1;
  const page = older.slice(0, cut);
  return { live: paged ? [] : live.sort((a, b) => b.latest - a.latest), closed: page, remaining: older.length - page.length };
}

/** A page's answer. `roomOf(entry)` hands back the room (its voices) for an entry of the page; whole rooms are their own. */
export function conversationsBody(page, { now, earshotM, boundaries = [], voiceCap = 80, fadeMs, voicesBefore = null, roomOf = (c) => c }) {
  const marks = edgesAt(boundaries, now);
  const since = marks.length ? marks[marks.length - 1] : -Infinity;
  return {
    now: new Date(now).toISOString(),
    earshot_m: earshotM,
    fade_minutes: Math.round(fadeMs / 60000),
    close_minutes: null,
    close_minutes_deprecated: "close_minutes is retired and always null: a conversation no longer closes on a silence, it ends at the settlement, unless someone adds to it in the hour after (POS-779, CORE-97) — read `settlement_since` for where the current one began. It leaves this body a month after 2026-10-24.",
    settlement_since: marks.length ? new Date(since).toISOString() : null,
    ...(marks.length ? {} : { settlement_disclosed: "no settlement could be read, so the record is grouped as ONE settlement: every conversation is live" }),
    place_note: PLACE_NOTE,
    voices_note: voicesNote(voiceCap),
    live: page.live.map((c) => pagedThread(roomOf(c), { live: true, voiceCap, voicesBefore })),
    closed: page.closed.map((c) => pagedThread(roomOf(c), { live: false, voiceCap, voicesBefore })),
    earlier: { source: "record", remaining: page.remaining, before: page.closed.length ? new Date(page.closed[page.closed.length - 1].latest).toISOString() : null },
  };
}

/** A named room or circle's answer, found among `clusters` (every room of the record, or the one room the door read for it). */
export function conversationFound(clusters, find, { now, earshotM, boundaries = [], voiceCap = 80, voicesBefore = null }) {
  const marks = edgesAt(boundaries, now);
  const since = marks.length ? marks[marks.length - 1] : -Infinity;
  return {
    now: new Date(now).toISOString(),
    earshot_m: earshotM,
    settlement_since: marks.length ? new Date(since).toISOString() : null,
    find: findConversation(clusters, find, { thread: (c) => threadOf(c, { live: roomOpen(c.latest, now, marks), voiceCap }), source: "record",
      // POS-1232: the opt-in room voice page: the LIST's own paged thread (tie-safe), its cap bounded
      roomLines: (c) => { const cap = Math.min(voiceCap, ROOM_VOICES_MAX); return { cap, before: voicesBefore, paged: pagedThread(c, { live: roomOpen(c.latest, now, marks), voiceCap: cap, voicesBefore }) }; } }),
  };
}

/**
 * The scheduled heartbeat edges (06:00Z and 18:00Z, deploy/settlement-auto.sh), in [fromMs, toMs]. A STAND-IN FOR TESTS AND THE
 * OPERATOR'S FALSIFIER ONLY (POS-779): a heartbeat is a schedule, and a crossing the gate refused publishes nothing, so no read
 * splits a thread at one. The door splits at the settlements the box PUBLISHED (src/hearing-window.mjs), and a voice older than
 * the oldest of them is left out and said, never grouped.
 */
export function heartbeatEdges(fromMs, toMs) {
  const H = 12 * 3600_000, O = 6 * 3600_000, out = [];
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return out;
  for (let m = Math.ceil((fromMs - O) / H) * H + O; m <= toMs; m += H) out.push(m);
  return out;
}

/** What this door says about what it could not do. */
export const DISCLOSURES = Object.freeze({
  eras: "two eras answer this read: the crystallized record (every voice is also an emission, and the crossing " +
        "save froze it into the world log the seed imported) and the live say acts the lane hook mirrors since " +
        "2026-08-28. The voices log is still 1.0's own pen and still the operator's durable copy; this is the " +
        "second consumer of the same fact, and it is what stands when that file dies at cutover.",
  presence: "no listeners and no presence: 1.0's `hear` answers who is within earshot RIGHT NOW from a RAM map " +
            "that is empty after every restart. That is a fact about a running office, not about the record, " +
            "and this read is about the record.",
  // A REAL DIVERGENCE, named rather than matched. 1.0 keeps the last 2,000
  // voices in memory (`MEMORY_MAX_VOICES`, "the look-back the page can serve
  // after a restart") and clusters over that window; this reads the whole store
  // and clusters over all of it. The bound is a RAM fact about a running office,
  // not a law about the page — so it is not reproduced. It bites the day the
  // record passes 2,000 voices, and until then the two answers are identical.
  // POS-1185: still no look-back bound, and now said as it is read. The door no longer groups every voice on every read: a say's
  // room is recorded on its act, the older says were named once (as they were when spoken), and a read fetches the rooms it serves.
  no_window: "no look-back bound: 1.0 holds the last 2,000 voices in memory; this answers from every voice the store " +
             "holds. A say's conversation is recorded on its own act when it is spoken; a say from before that was " +
             "recorded is in the conversation it joined when it was spoken, worked out once and kept. So a read " +
             "fetches only the conversations it shows, and no later say moves an earlier one.",
});
