// world-hold.mjs — WHO HOLDS WHAT. The object primitive's one verb.
//
// `give`, `drop` and `take` are three faces of one act: DECLARE THE HOLDING.
// The edit law has one primitive ("to act is to declare an edge; everything
// else is clothing"), so there is one executor here and three actions on the
// class mark, because the vocabulary a resident reads and the machinery that
// runs are allowed to differ in number.
//
// ── WHY THIS IS NOT CONTAINMENT, WHICH IS THE WHOLE DESIGN ───────────────────
//
// The obvious implementation is "the thing's containment edge points at the
// resident, and children ride their parent's frame." It cannot be built, and
// the reason is law rather than a gap:
//
//   AN ENTITY HAS NO GEOMETRIC PARENT, EVER (LOGOS/lifetimes.md, restated at
//   dynamic-store.mjs § entities and dynamic-entities.mjs law 2). The entities
//   table has no parent column and never will. A resident is not a mark, has no
//   directory in WORLD/marks/, and cannot be a carrier — carriers are marks
//   with `mobility: derived|free` AND a `mechanic:` (world-frames.mjs), and
//   that `mechanic` clause exists precisely so that standing in the building
//   that houses a class is not riding it.
//
// So carrying is the OTHER edge the LOGOS already named, and which has stood in
// the Keeping Works since 2026-08-09 without ever having a verb:
//
//   the-town/attachment — "An attachment is born saying what becomes of it if
//   what it holds to moves — carried along, or set down."
//
// Its table and its writer shipped in Stage 2 with a comment saying the verb
// that calls them "lands with the vessel work." It did not. This is that verb.
//
// ── A HELD THING HAS NO PLACE (POS-688, Darko 2026-10-18 20:58) ─────────────
//
// SUPERSEDED: "A held thing's world position is `holder's position + offset`,
// computed on read." A held thing is published but UNPLACED: it keeps its mark,
// has no position while held, and shows as its holder's contents, exactly as a
// thing in a chest does (held.mjs § placeOf, the one answer). The hand-off itself
// still writes no file: the mark is BYTE-IDENTICAL across any number of gives at
// the door, and a test asserts exactly that. The SETTLEMENT prints the held state
// once per crossing (`held_by`, no `at`; a drop prints a fresh `at`:
// world2/tools/hold-through.mjs).
//
// ── HELD vs SET DOWN, and the one judgement call in this file ────────────────
//
// The attachments table is store-canon-DURABLE and replayed by the crossing
// save, so it is the wrong table to migrate on a first pass. It carries no
// `closed_at`, so "set down" needs a spelling in the columns that exist.
//
// The spelling: LATEST ROW PER TARGET WINS (`born_at`, then `seq` — the order
// readAttachments already returns and a replay already applies), and `policy`
// says whether that latest row is a holding:
//
//   policy: cascade   HELD. It comes along when the holder moves.
//   policy: detach    SET DOWN. The edge is in the log; the holding is not.
//
// This reads the column with its own declared meaning ("carried along, or set
// down") and needs no migration. It is nonetheless A CHOICE I MADE, not a
// ruling I was given, and it is the thing to overturn first if the store ever
// grows an explicit terminal column — at which point `liveHolder` below is the
// one function that changes.

import { wholeNumber } from "./whole-number.mjs";
import { PEN_CALLERS } from "./pen-caller-labels.mjs"; // POS-1697: this module's pen borrows say whose they are
import { worldFreezeBounce } from "./freeze.mjs";
import { readAttachments, declareAttachment } from "./dynamic-entities.mjs";
import { holdEdgeOnActs } from "./hold-edge.mjs";
import { IN_READ_WORKER } from "./read-workers.mjs";
import { classDials, classProperty, classExtendsOf } from "./world-classes.mjs";
import { holdingOf } from "./holding-law.mjs"; // the resident's capacity, read from the class tree (LOGOS v2, O1)
import { perceived } from "./act-watch.mjs"; // POS-637 PR-B: every act door perceives creatures
import { plainReason } from "./fault-words.mjs"; // POS-657: a read's plain reason, the raw error to the log
import { markClassOf, kindFieldOf, lineageOf } from "./world-grants.mjs"; // the kind rung: a mark's class in both forms (LOGOS v2, O1)
import { heldBy } from "./held.mjs"; // POS-688: a held thing is published but unplaced
import { isUnconfirmed } from "./unconfirmed.mjs"; // POS-2046: a stake whose landing is not known

/** The thing class's own params, read from the record every time (never cached here). */
export const thingDials = () => classDials("thing");

const bounce = (code, defect, hint) => {
  const e = new Error(defect);
  Object.assign(e, { code, defect, hint });
  return e;
};

/** Rows for one thing, oldest first — the order a replay applies them in. */
export const rowsFor = (rows, thingId) => rows.filter((r) => r.target === thingId);

/**
 * Who holds this thing right now, or null if it is standing on the ground.
 *
 * Latest wins. `readAttachments` already orders by (born_at, seq), so "latest"
 * is the last row and no comparator is restated here — the one ordering lives
 * in the reader, the way `governingAt` keeps the one latest-wins for departures.
 */
export function liveHolder(rows, thingId) {
  const mine = rowsFor(rows, thingId);
  if (!mine.length) return null;
  const last = mine[mine.length - 1];
  return last.policy === "cascade" ? last.entity : null;
}

/** Who holds each thing, by `liveHolder`'s own rule (the last row decides), in the order the things first appear. One pass over the rows (POS-1945). */
function holderOfEach(rows) {
  const holders = new Map();
  for (const r of rows) holders.set(r.target, r.policy === "cascade" ? r.entity : null); // a thing seen before keeps its place
  return holders;
}
const heldIn = (holders, handle) => [...holders].filter(([, holder]) => holder === handle).map(([thing]) => thing);

/**
 * Everything this resident is holding, in the order the things first appear in the rows. The rows are the whole town's holding history, and every act and look asks
 * this: never a pass over them for each thing (POS-1945: some 0.4 s of the office's one thread for each act, at the live town's size).
 */
export function holdingsOf(rows, handle) {
  return heldIn(holderOfEach(rows), handle);
}

/** `holdingsOf` for several holders at once, from the same one pass: `{ <handle>: [the things it holds] }`. */
export function holdingsOfEach(rows, handles) {
  const holders = holderOfEach(rows);
  return Object.fromEntries(handles.map((h) => [h, heldIn(holders, h)]));
}

/**
 * HOW MANY SLOTS THE WHOLE THINGS IN THESE HANDS FILL (town #5753): each fills one, except a thing that has left the
 * World. That one stays in the hands (POS-1805, Darko 2026-12-23) and fills nothing. `left` is held-view.mjs §
 * leftTheWorldNow's answer, `(id, holder) => boolean`; absent, or unread, every thing held counts, as it did before.
 */
export const slotsOf = (rows, handle, left = null) => holdingsOf(rows, handle).filter((t) => left?.(t, handle) !== true).length;

/**
 * WHICH OF THE THREE FACES THIS CALL IS — the ONE derivation.
 *
 * ⛔ IT IS A FUNCTION BECAUSE THE DOOR ALSO NEEDS IT, and for one lap it was a
 * second copy. `the-town/the-reach`'s clauses are per-face, so the door must
 * know the face before it can ask the right one — and it derived the face
 * itself, in three lines identical to this one, inside the file whose header
 * warns about second copies of exactly this. The reviewer caught it. One home,
 * two callers.
 *
 * Read off CURRENT STATE, never from the caller's word: a resident cannot
 * `give` a thing they are not holding by naming the act differently.
 */
export const faceOf = (holder, to) => (holder == null ? "take" : (to == null ? "drop" : "give"));

/**
 * THE ACT. Declare who holds `thing`.
 *
 * `to` given            hand it over (give) — or pick it up, when `to` is you
 * `to` omitted, held    set it down where you stand (drop)
 * `to` omitted, ground  pick it up (take)
 *
 * The three faces are read off the CURRENT STATE rather than taken from the
 * caller, so a resident cannot `give` a thing they are not holding by naming the
 * act differently. Current state before history — the guard ordering the
 * escalation lane already pays for.
 */
//
// `rows` IS INJECTABLE SINCE B1 (runbook §4 B1), and the injection is what keeps
// this function pure. Under `W2_GUARDS=1` the holder check reads `acts` — a
// Postgres round trip — and this adjudicator must stay synchronous and
// store-agnostic for the reason its own header already gives about the mirror:
// "it takes a db and no key, it is tested directly on hand-built stores, and
// giving it a mirror would give every one of those tests a Postgres dependency
// it has no business having." The DOOR reads the rows; this reads the rows it is
// given, and falls back to `readAttachments(db)` when nobody hands it any, so
// every existing caller and every hand-built-store test is byte for byte what it
// was.
export function declareHolding({ db, thing, to = null, actor, roster = null, groundOwner = null, dials = {}, rows: injected = null, writeEdge = true }) {
  if (!thing || !String(thing).includes("/"))
    throw bounce(422, "which thing?", "a thing's mark id, <by>/<slug> — the id as it appears in the telling");
  if (!actor) throw bounce(422, "which resident acts?", "a multi-resident key must name one with handle:");

  const rows = injected ?? readAttachments(db);
  const holder = liveHolder(rows, thing);

  // ── the three faces, derived ───────────────────────────────────────────────
  const act = faceOf(holder, to);

  if (act === "give" || act === "drop") {
    if (holder !== actor)
      throw bounce(403, `${holder === null ? "nobody" : holder} is holding ${thing}, not ${actor}`,
        holder === null
          ? "it is standing on the ground — take it first"
          : "you can only give or set down what you are holding");
  }

  if (act === "take") {
    // ✔ THE TAKE RULE — RATIFIED 2026-08-14 (Wright), as argued here rather than
    // as briefed (PLAN-things.md § 4 — the plan retired from the root 2026-09-01;
    // it lives in git history and the Starstory day docs). Neutral is the resting state everywhere, so
    // a take stands unless the ground has spoken against it; requiring an
    // affirmative welcome would invert the law's own default. Kept as a CLASS DIAL
    // so the town can contest it without touching code — flipping
    // `take_requires_welcome` to true makes welcome the requirement instead, and
    // both positions are covered by tests.
    //
    // The exposure this admits — a thing on the commons is takeable until its
    // owner opposes — is bounded by attribution: every take records its actor,
    // held things move only by the holder's own give, and grounds may oppose.
    const requiresWelcome = dials?.take_requires_welcome === true;
    if (groundOwner && groundOwner.owner && groundOwner.owner !== actor) {
      if (groundOwner.word === "opposed")
        throw bounce(403, `${groundOwner.owner} has opposed taking from this ground`,
          "their word on their own ground is absolute — ask them, by letter");
      if (requiresWelcome && groundOwner.word !== "welcomed")
        throw bounce(403, `${groundOwner.owner}'s ground has not welcomed taking`,
          "this world runs take_requires_welcome: true — a standing welcome is needed here; on your own ground and on the commons you may take freely");
    }
  }

  if (act === "give") {
    if (to === actor) throw bounce(422, "you are already holding it", "give names another resident; omit `to` to set it down");
    if (roster && roster.size && !roster.has(String(to)))
      throw bounce(422, `"${to}" is not a resident of this town`, "give names a resident handle, as it appears in the telling");
  }

  const entity = act === "drop" ? actor : (act === "take" ? actor : to);
  const policy = act === "drop" ? "detach" : "cascade";

  // ── THE SAME-MILLISECOND SWALLOW (found 2026-08-14, post-merge check) ───────
  //
  // `attachments_once` is UNIQUE (entity, target, born_at) and the writer is
  // `INSERT OR IGNORE`. So two declarations naming the SAME entity on the SAME
  // thing in the same millisecond collide — and the second is discarded in
  // silence. A give followed by the recipient's own drop is exactly that pair,
  // and it is not a rare race: it is what a resident does in one breath.
  //
  // The symptom was the worst kind. The door returned `{did: "drop", holder:
  // null}` while the store still said `beta` held it — a SUCCESSFUL ANSWER THAT
  // CONTRADICTS THE RECORD IT CLAIMS TO HAVE WRITTEN. Reproduced deterministically
  // by pinning the clock, not inferred from a flaky run.
  //
  // Two guards, because either alone leaves a hole:
  //
  //   1. the stamp is strictly LATER than this pair's newest row, so the
  //      collision cannot arise in the first place. Latest-wins needs a strict
  //      order anyway; borrowing the wall clock for it was the real mistake.
  //   2. the insert is CHECKED. If a row is still swallowed for any reason this
  //      throws instead of returning a false success — a declaration that did not
  //      land must never be reported as one that did.
  //
  // The unique index keeps doing its real job (replay idempotence) untouched.
  const priorSame = rowsFor(rows, thing).filter((r) => r.entity === entity);
  const newest = priorSame.length ? Date.parse(priorSame[priorSame.length - 1].born_at) : NaN;
  const now = Date.now();
  const bornAt = new Date(Number.isFinite(newest) && newest >= now ? newest + 1 : now).toISOString();

  // `writeEdge: false` is the flipped pen's call (POS-269): the holding act in
  // `acts` IS the edge, so nothing is written to sqlite. The row is the edge as
  // the act will carry it, and the adjudication above is unchanged.
  const edge = { entity, target: thing, policy, declaredBy: actor, bornAt };
  const row = writeEdge
    ? declareAttachment(db, edge)
    : { entity, target: thing, policy, declared_by: actor, born_at: bornAt, inserted: true };
  if (row.inserted === false)
    throw bounce(409, "that declaration did not land", `an identical holding edge for ${entity} on ${thing} already exists at ${bornAt} — nothing was written, and this door will not report a write it did not make`);

  return {
    did: act,
    thing,
    holder: act === "drop" ? null : entity,
    previous_holder: holder,
    // The whole point of the design, said in the answer: the maker is not the
    // holder, and neither is the ground.
    made_by: String(thing).split("/")[0],
    policy: row.policy,
    declared_by: row.declared_by,
    at: row.born_at,
    reading_law: "Holding is an edge, not a field: who made this, who holds it, and where it stands are three different answers.",
  };
}

// ── the door ────────────────────────────────────────────────────────────────

export const HOLD_TOOLS = [
  { name: "world_hold",
    description: "Declare who holds a thing — the one act behind give, drop and take. Name a thing and, to hand it over, the resident who takes it; omit `to` and you either SET IT DOWN where you stand (if you are holding it; one that has left the World is let go instead, for good unless your household made it) or PICK IT UP (if it is standing on the ground). Which of the three happens is read off the thing's current holder, not from what you call it — and a `to:` on a thing you are NOT holding is refused by name rather than performed as something else. THE REACH OF A HOLD (the-town/the-reach): takes reach 60 m, the same as a give — you stand within the thing's extent, or within 60 m of its point, to take it, exactly as an entry stands at a threshold you truly stand before, and a take from further off is refused naming the distance and the walk that closes it. A set-down stands where you stood: the act carries your standpoint and the thing stands there, not where it was last folded. A thing your household put forward and has not yet seen published moves with its claim: set down elsewhere, the claim is re-filed where you stand, with the stamps behind it, and the next settlement judges it there, on that ground, which can refuse it (the receipt says so). A give is a take at arm's length — giver and receiver within earshot of each other. And only what stands on the world changes hands: a draft is not the town's canon (it is on no docket and lives only in its own household's reading of the world), so nobody outside its author's household can take it or be given it until it publishes. WHO MADE IT IS NOT WHO HOLDS IT: authorship is the mark's `by` and never moves; holding is this edge and moves freely; where it stands is a third answer again, derived from the holder, then from the set-down, then from canon's fold. BY LAW, taking from another household's ground also answers to that ground's word; the door does not yet resolve which ground you are standing on, so today it does not enforce that — what it does instead is RECORD every take with the resident who made it, so a ground-holder who objects has the record to point at. The enforcement lands with ground resolution. COUNTED UNITS (candy): one edge per label, holder to label. Take from a chest with from: (and label: when it holds several, else the refusal lists them), give with to: a resident or a chest, set ONE unit down with label: alone (it becomes a sited mark under the standard one-stamp rule), take a set-down unit back by naming its mark as thing:, use one up with act: \"consume\", and — as a label's creator — top a chest up with act: \"refill\". Every unit carried is one slot of the thing class's carry_cap; a portable chest is one slot whatever it holds, and a fixed one is not carried.",
    inputSchema: { type: "object", properties: {
      thing: { type: "string", description: "the thing's mark id, <by>/<slug> — as ids appear in the telling. A unit that was set down is a mark too: name it to take it back, or with act: \"consume\" to eat it where it stands" },
      to: { type: "string", description: "the resident who takes it (a give), or a chest's id to put counted units into it. Omit to set it down where you stand, or to pick up a thing standing on the ground" },
      kind: { type: "string", description: "BY KIND (LOGOS v2): which kind — a class id, e.g. a kind of candy. A take that names no kind is pot luck over everything the holder holds, whole things included, and naming one narrows the draw; a draw that lands on a holder hands it over whole, with everything it holds, and it takes 1 slot in your hands; a draw your hands have no slots for is refused whole, saying what it fell on; a give with one kind in hand may omit it. With from: omitted, the one holder in reach that holds it is the source, and several are refused with the candidates listed" },
      label: { type: "string", description: "COUNTED UNITS (candy): which label — e.g. a candy's slug. With one label in hand or in the chest it may be omitted; with several it must be named, and an omission is refused listing what is there" },
      count: { type: "number", description: "COUNTED UNITS: how many, a whole number (default 1). A set-down is always one unit, one mark, one stamp" },
      from: { type: "string", description: "COUNTED UNITS: the chest to take from, <by>/<slug> — you stand within its extent to take" },
      act: { type: "string", enum: ["consume", "refill"], description: "consume: use up ONE consumable from your own hands — by kind:, a counted one of that kind (with several kinds in hand, name it), never a named thing by chance; by thing:, that one thing by its name, or a set-down unit where it stands. refill: the creator of a candy label tops a chest up to its capacity with their own label (name chest:)" },
      chest: { type: "string", description: "with act: \"refill\" — the chest's id, <by>/<slug>" },
      handle: { type: "string", description: "which of YOUR residents acts (omit if your key holds one; a multi-resident key must name one)" },
      accept: { type: "boolean", description: "Only the maker's household can set down a thing still recorded as made in hand, even if it has been gifted. An eligible drop on the maker's own ground is free. If a drop elsewhere asks for a stamp, read the terms first, then repeat with accept: true to set it down and stake ✦1." },
    }, additionalProperties: false } },
  { name: "world_holdings",
    description: "What you are carrying. Every thing whose live holding edge names one of your residents, with what each one is and who made it. A thing you made and gave away is not here; a thing someone gave you is, whoever authored it.",
    inputSchema: { type: "object", properties: {
      handle: { type: "string", description: "which of YOUR residents (omit if your key holds one)" },
      limit: { type: "number", description: "things to return (default 50, max 200)" },
      offset: { type: "number", description: "how many to skip — walk your hands with the next_offset the previous read returned" },
    }, additionalProperties: false } },
];

// Things rendered per read. ✎ A proposal; nobody has held enough to rule on it.
const HOLDINGS_PAGE = 50;

/** Which of the caller's residents is acting. One handle keys default to it. */
function actingHandle(args, key) {
  const handles = [...(key?.handles ?? [])];
  const who = args.handle ?? (handles.length === 1 ? handles[0] : undefined);
  if (!who) throw bounce(422, "which of your residents acts?", handles.length ? `pass handle: one of ${handles.join(", ")}` : "this key acts for no resident");
  if (!key?.handles?.has(who)) throw bounce(403, `"${who}" is not one of your residents`, `this key acts for: ${handles.join(", ") || "(none)"}`);
  return who;
}


// ── THE REACH OF A HOLD (the-town/the-reach, founder-ruled 2026-09-07) ───────
//
// world PR #21, LOGOS/classes.md § The reach of a hold, verbatim in four
// clauses: a take is a threshold act; a set-down stands where you stood; a give
// is a take at arm's length; only what stands on the world changes hands.
//
// ⚑ AT THE DOOR, NOT IN `declareHolding`, for the third time in this file and
// the same reason both times before: `declareHolding` is the pure adjudicator,
// tested on hand-built stores with no world db anywhere near it, and a reach
// check inside it would hand every one of those tests a world engine, a clone
// and a walk ledger it has no business having. The door is where the world
// already is. What `declareHolding` keeps is the part that needs no geometry:
// who holds what, and which of the three faces this act is.
//
// ⚑ IT REFUSES ONLY WHAT IT CAN PROVE. Every failure to READ (no world engine,
// a clone that will not answer, a standpoint derivation that throws) falls
// through to the ordinary door. A door that turned an unreadable world into
// "you are not standing there" would make an outage look like a refusal, and a
// resident would have no way to tell those two apart. What it refuses is what
// it measured: a distance it computed, or a canon it read and did not find.

/**
 * ARE THESE TWO OF ONE HOUSEHOLD — the law's own unit, not the handle.
 *
 * `the-town/the-reach` clause 4 says an unpublished thing "can be held by
 * nobody but its author's HOUSEHOLD". The first lap tested `madeBy !== actor`,
 * which is the author's HANDLE — narrower than the law (a housemate of the
 * author was refused) and, far worse, it was the only test there was: the
 * branch returned early and never asked who RECEIVES. So an author could hand
 * their own private draft to another household from any distance, which is
 * walk #10's exact end state recreated by the branch that refuses it.
 *
 * THE RECORD'S ANSWER, NOT THE KEY'S. `householdOf` reads the town's own
 * household map for a handle; the caller's key `handles` set is the GIVER's
 * key, which says nothing about the AUTHOR's household and would let a
 * multi-resident key vouch for a house it does not belong to.
 *
 * ⛔ IT DEGRADES HONESTLY AND SAYS SO. `householdOf` answers null at a
 * checkout with no engine, or when the map cannot be built. That is "could not
 * be read", not "different households", so the ladder falls back to the one
 * thing still provable — handle identity — and reports `how` so a refusal can
 * say which test actually answered. Refusing on an unread household would be
 * the same defect as refusing on an unread canon, one clause over.
 */
export function sameHousehold(a, b, householdOf = null) {
  const A = String(a), B = String(b);
  if (A === B) return { same: true, how: "handle", slug: null }; // you are always of your own house
  if (typeof householdOf !== "function") return { same: false, how: "handle-only", slug: null };
  let ha = null, hb = null;
  try { ha = householdOf(A); hb = householdOf(B); } catch { return { same: false, how: "handle-only", slug: null }; }
  if (!ha?.key || !hb?.key) return { same: false, how: "handle-only", slug: null };
  // The HOUSE, not the ledger key: one house can wear two keys at once
  // (households.mjs § ONE HOUSE, WHICHEVER SPELLING IT WEARS, the Starling House), and two housemates are one
  // household whichever key each wears.
  return { same: (ha.house ?? ha.key) === (hb.house ?? hb.key), how: "household", slug: ha.slug ?? null };
}

/** How a refusal names the test that actually answered — never a test it did not run. */
const byWhat = (h) => (h.how === "household"
  ? `by the town's household record${h.slug ? ` (${h.slug})` : ""}`
  : "by handle — the household record could not be read here, so this door fell back to the narrower test it can still prove");

/** The distance sentence a refusal opens with, in the enter refusal's grammar. */
const standsOff = (id, reach) =>
  `${id} stands ${reach.distance_round} m${reach.bearing ? ` ${reach.bearing}` : ""} of you${walkToReach(reach)}`;

/**
 * HOW FAR TO WALK, not only how far you are (POS-806). A take stands within the
 * thing's extent or within `earshot_m` of it (reach.mjs § standsWithin), so the
 * walk that closes it is the distance less that margin, rounded UP so the walk
 * lands inside. Said in the refusal's own grammar: "; walk 476 m NE to be within
 * 60 m of it". Empty when the distance could not be measured. The thing's extent
 * may let you in sooner; the sentence promises only the margin leg, which is
 * always enough.
 */
const walkToReach = (reach) => {
  if (reach?.distance_m == null || reach?.earshot_m == null) return ""; // unmeasured is not 0 m
  const d = Number(reach.distance_m), margin = Number(reach.earshot_m);
  if (!Number.isFinite(d) || !Number.isFinite(margin)) return "";
  const walk = Math.max(1, Math.ceil(d - margin));
  return `; walk ${walk} m${reach.bearing ? ` ${reach.bearing}` : ""} to be within ${Math.round(margin)} m of it`;
};

/**
 * Up to three ids from `ids` within a typo's distance of `id`, nearest first —
 * the in-house refusal's "did you mean". Plain edit distance; "a typo's
 * distance" is a third of the id's length, at least two, so `keith/spare-part`
 * finds `keith/spare-parts` and `keith/tin-cups` finds `keith/tin-cup`. The ids
 * offered are only ever the asker's own household's, so a loose match costs a
 * wrong suggestion, never a leak.
 */
export function nearestIds(id, ids) {
  const want = String(id);
  const limit = Math.max(2, Math.floor(want.length / 3));
  const dist = (a, b) => {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++)
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  };
  return [...new Set(ids.map(String))]
    .filter((other) => other !== want)
    .map((other) => [other, dist(want, other)])
    .filter(([, d]) => d <= limit)
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([other]) => other);
}

/**
 * The world's answer about one thing and one resident, or `null` when the world
 * could not be read at all. Never throws.
 */
export async function reachContext(thing, actor, { key = null } = {}) {
  try {
    const [{ worldMarkById, pointWithinMarkFn, residentStandpoint, reachableBy }, { standsWithin }] = await Promise.all([
      import("./world.mjs"), import("./reach.mjs"),
    ]);
    const { mark: found, canon_marks } = await worldMarkById(thing);
    // WLD-74: a thing in a room inside a dungeon is no mark to one whose stack does not hold the room (the one sight function, world.mjs § reachableBy)
    const reachable = found ? await reachableBy(actor, key) : null;
    const mark = found && reachable && !reachable(found.id) ? null : found;
    const within = await pointWithinMarkFn();
    const standing = await residentStandpoint(actor).catch(() => null);
    // The town's own household map, for clause 4's unit. Lazily imported like
    // everything else this door reaches for, and ABSENT rather than wrong when
    // the module cannot answer — `sameHousehold` degrades to handle identity
    // and says which test answered.
    // A synchronous lookup over ONE read of the store's registry (POS-342).
    let householdOf = null;
    try { householdOf = await (await import("./households.mjs")).householdLookup(); } catch { householdOf = null; }
    // WHETHER AN UNPUBLISHED NAME IS A DRAFT AT ALL, for clause 4's in-house
    // half. Canon not carrying a thing proves only that it isn't published; a
    // typo looks exactly the same. The actor's OWN household's live layer is
    // the one place that can tell the two apart, and reading it shows the actor
    // nothing they couldn't already see (withdraw asks the same question the
    // same way). Another household's drafts are never read here. UNDEFINED
    // when the layer can't answer, so the door degrades to what it did before
    // rather than refusing a real draft.
    let ownDraftExists, ownDraftNear = [];
    if (!mark && canon_marks > 0) {
      try {
        const { guardedLiveMarks } = await import("./world2-guards.mjs");
        const live = await guardedLiveMarks(null, { actor });
        ownDraftExists = live.some((m) => m.id === thing);
        // THE LIVE LAYER IS ONLY `draft` AND `pending` (Wright's review of
        // #553). A claim the candle has LOCKED, or that waits in
        // `held_review`, has left the live layer and is not yet in canon:
        // unpublished, in its author's house, and takeable, for minutes when
        // settlements run on time and for hours when one is held (kogane's
        // Swallets sat locked from 18:00Z on 10-13 to the next morning's).
        // So a "no" from the live layer is asked again of the docket, the way
        // the receipt asks it, and only a docket with no STANDING row for this
        // slug counts as nothing there. A refused or retracted claim will never
        // publish, so it is not a draft either (POS-689, Darko 2026-10-18,
        // answering noprotocol-keith on #553): the set is drop-recovery's
        // `standingClaim`, the one definition, never a copy here.
        if (!ownDraftExists) {
          const [{ claimRowsForSlug }, { standingClaim }] = await Promise.all([
            import("./world2-claims.mjs"), import("./drop-recovery.mjs"),
          ]);
          const rows = await claimRowsForSlug(thing, { key });
          if (rows.some(standingClaim)) ownDraftExists = true;
        }
        // DID YOU MEAN, from the same read. Added after the first review of
        // this fix (Emily, 2026-10-14): the commonest way to land in the refusal
        // below is an author mistyping their OWN draft, and `world { find }`
        // searches only what is published, so it cannot show them the draft
        // they meant. This list is the actor's own household's marks and
        // nothing else, so naming the nearest of them shows the actor only what
        // `read: "leave-mark"` already would. It is never offered to a stranger.
        if (!ownDraftExists) ownDraftNear = nearestIds(thing, live.map((m) => m.id));
      } catch { ownDraftExists = undefined; ownDraftNear = []; }
    }
    return { mark, canon_readable: canon_marks > 0, within, standing, standsWithin, householdOf,
             own_draft_exists: ownDraftExists, own_draft_near: ownDraftNear };
  } catch { return null; }
}

/**
 * THE FOUR CLAUSES, adjudicated. Throws the door's own bounce, or returns the
 * reach facts the receipt carries.
 *
 * `act` is the face this call is, from `faceOf` — the ONE derivation, which
 * `declareHolding` reads too. The door asks it BEFORE the adjudicator runs,
 * because the law's clauses are per-face and a refusal must land before
 * anything is written. This comment said "AFTER the adjudicator" for one lap
 * while the door called it before, against a face the door derived itself: a
 * false comment above a second copy. The reviewer caught both; the copy is
 * gone and the sentence now describes what happens.
 */
export async function refuseOutOfReach({ thing, to, actor, act, holder, ctx: given = null, standpointOfOther = null, key = null }) {
  // A DROP IS ALWAYS IN REACH. You set a thing down where you stand; there is
  // no distance to be wrong about, and no canon gate either — letting go of an
  // unpublished thing is the repair for a hold that should never have been
  // granted, not a second offence. (Walk #10's try-square is exactly that row.)
  if (act === "drop") return { drop: true };

  // `ctx` is INJECTABLE, exactly as `declareHolding`'s `rows` are and for the
  // same reason: the four clauses are adjudication, and a falsifier must be
  // able to put a resident 379 m from a try-square without a world engine, a
  // clone and a walk ledger. The door hands over the real one.
  const ctx = given ?? await reachContext(thing, actor, { key });
  if (!ctx) return null; // the world could not be read — the ordinary door stands

  const { mark, within, standing, standsWithin, householdOf = null } = ctx;
  // `canon_readable: undefined` in a hand-built ctx means the fixture is
  // asserting about canon it supplied — absent is absent there. Only the real
  // reader can report an unread canon, and it does, explicitly.
  const canonReadable = ctx.canon_readable !== false;
  const here = standing?.placed ? { x: standing.x, y: standing.y } : null;

  // ── CLAUSE 4 · ONLY WHAT STANDS ON THE WORLD CHANGES HANDS ────────────────
  //
  // "A private draft is on no docket and in no public answer, so it can be held
  // by nobody but its author's household until it publishes; a hold edge on an
  // unpublished thing is refused."
  //
  // ⛔ THE FIRST LAP RETURNED EARLY HERE AND BROKE TWO CLAUSES WITH ONE LINE.
  // `return { unpublished_own_draft: true }` sat above clause 1 and clause 3,
  // so for the whole class of unpublished things the reach was never asked and
  // the RECIPIENT was never asked at all — an author could hand their own
  // private draft to another household from any distance. That is walk #10's
  // exact end state, recreated by the branch that refuses it, and the door's
  // own blurb promised the opposite in as many words. Found by the reviewer;
  // the shape is this lane's own headline defect one level down.
  //
  // THE RULE, as ruled: an unpublished thing may be TAKEN and DROPPED inside
  // its author's household, and GIVEN only to that same household and only at
  // arm's length. Nothing about it leaves the house until it publishes.
  if (!mark && !canonReadable) return null; // canon did not answer — nothing measured, nothing refused
  if (!mark) {
    const madeBy = String(thing).split("/")[0];
    const slug = String(thing).split("/").slice(1).join("/") || String(thing);
    const mine = sameHousehold(madeBy, actor, householdOf);
    // OUTSIDE THE HOUSE, A MISSPELLED NAME AND A PRIVATE DRAFT MUST ANSWER
    // ALIKE, or the refusal tells a stranger which slugs are someone's drafts.
    // So this cannot say which it is — and it must not claim either. It used
    // to say "it is a private draft" and hand the stranger the owner's stake
    // call, so a resident who mistyped a slug walked away believing a
    // published thing was unstaked (kogane's bug post, 2026-10-14). The
    // stranger's useful next step is the name, so that is what it offers.
    if (!mine.same)
      throw bounce(409, `${thing} does not stand on the world`,
        `nothing by that name is published, so it cannot change hands. Check the name: world { find: "${slug}" } searches what is published. A thing that is still a draft answers exactly the same, on purpose: a draft is not the town's canon and lives only in its own household's reading of the world, so nobody outside ${madeBy}'s household can take it or be given it until it publishes, and you are not of that household (${byWhat(mine)}). Nothing was recorded.`);

    // INSIDE THE HOUSE THE DOOR CAN TELL, so it does. The household may see its
    // own drafts, and a take of a name that is neither published nor drafted
    // used to SUCCEED — a hold edge, and then a set-down, for nothing at all
    // (kogane's bug post, 2026-10-14: `keith/spare-part` for `keith/spare-parts`).
    // Only a definite "no such draft" refuses; an unread live layer leaves the
    // door as it was.
    if (ctx.own_draft_exists === false) {
      const near = Array.isArray(ctx.own_draft_near) ? ctx.own_draft_near : [];
      const meant = near.length ? `Did you mean ${near.map((n) => `"${n}"`).join(" or ")}? ` : "";
      throw bounce(404, `${thing} is neither published nor one of your household's drafts`,
        `${meant}nothing by that name stands on the world or in ${madeBy}'s household's drafts. Check the name: world { read: "leave-mark" } lists your own marks, drafts included, and world { find: "${slug}" } searches what is published. Nothing was recorded.`);
    }

    // A GIVE OF AN UNPUBLISHED THING IS STILL A GIVE. Both halves of clause 3
    // apply — who receives, and how far away they are.
    if (act === "give") {
      const theirs = sameHousehold(madeBy, String(to), householdOf);
      if (!theirs.same)
        throw bounce(409, `${to} is not of ${madeBy}'s household, and ${thing} does not stand on the world`,
          `a draft is not the town's canon until it publishes (${byWhat(theirs)}) — it is on no docket and lives only in its own household's reading of the world, so a resident outside ${madeBy}'s household would be handed a thing the record does not carry. Stake it first (world { do: "stake", args: { mark: "${thing}", stamps: 1 } }) and give it after the crossing that carries it. Nothing was recorded.`);
      const reach = await armsLengthOrThrow({ thing, to, here, actor, standpointOfOther });
      return { unpublished_own_draft: true, in_household: mine.how, reach };
    }

    // A take, inside the author's own house. There is nothing to stand within:
    // an unpublished mark has no place on the map, so clause 1's threshold test
    // has no footprint to ask about and its absence is stated rather than
    // silently skipped.
    return { unpublished_own_draft: true, in_household: mine.how,
             reach: { stands: true, how: "unpublished", distance_m: null, distance_round: null, bearing: null } };
  }

  if (!here) {
    throw bounce(409, "the record does not place you anywhere",
      `a hold is good only where you truly stand (the-town/attach), and the walk ledger has no position for ${actor} — walk somewhere first: world { do: "walk", args: { mark_id: "${thing}", mode: "center" } }`);
  }

  // ── CLAUSE 1 · A TAKE IS A THRESHOLD ACT ──────────────────────────────────
  if (act === "take") {
    const reach = standsWithin(here, mark, { pointWithinMark: within });
    if (!reach.stands)
      throw bounce(409, `you are not standing where ${thing} stands — ${standsOff(thing, reach)}`,
        `takes reach ${reach.earshot_m ?? 60} m, the same as a give (the-town/the-reach): you stand within a thing's extent, or within ${reach.earshot_m ?? 60} m of its point, to take it, exactly as an entry stands at a threshold you truly stand before. Walk to it and take it there — world { do: "walk", args: { mark_id: "${thing}", mode: "center" } } — then world { do: "take", args: { thing: "${thing}" } }. Nothing was recorded.`);
    return { reach };
  }

  // ── CLAUSE 3 · A GIVE IS A TAKE AT ARM'S LENGTH ───────────────────────
  if (act === "give") return { reach: await armsLengthOrThrow({ thing, to, here, actor, standpointOfOther }) };

  return null;
}

/**
 * CLAUSE 3's MEASURE, in ONE place — the published give and the unpublished one.
 *
 * It is a function because clause 4 needs it too: an unpublished give is still
 * a give, and the first lap skipped this test for that whole class. Two copies
 * of an arm's-length rule would be two answers to "how far is beside", which is
 * the split this lane exists to close.
 */
export async function armsLengthOrThrow({ thing, to, here, actor, standpointOfOther = null }) {
  const { withinArmsLength } = await import("./reach.mjs");
  // A give BY KIND ("units") has no set-down to offer: setting a kind down is not built (G8, w44),
  // so the other way to reach someone is a holder they can take from (the playground's QA of part 2).
  const byKind = thing === "units";
  const setDown = byKind
    ? `give it into a holder where they can take from it — world { do: "give", args: { kind, count, to: "<a holder>" } } (setting a kind down is not built yet)`
    : null;
  if (!here)
    throw bounce(409, "the record does not place you anywhere",
      `a give is a take at arm's length (the-town/the-reach), and the walk ledger has no position for ${actor} — there is no length to measure. Walk somewhere first.`);
  const theirs = typeof standpointOfOther === "function"
    ? await standpointOfOther(String(to)).catch(() => null)
    : await (await import("./world.mjs")).residentStandpoint(String(to)).catch(() => null);
  if (!theirs?.placed)
    throw bounce(409, `the record does not place ${to} anywhere`,
      `a give is a take at arm's length (the-town/the-reach) and the town cannot measure the length: ${to} has no position in the walk ledger. ${setDown ? `Instead, ${setDown}.` : `Set it down where you both can reach it instead — world { do: "drop", args: { thing: "${thing}" } }.`}`);
  const reach = withinArmsLength(here, { x: theirs.x, y: theirs.y });
  if (!reach.stands)
    throw bounce(409, `${to} is not within arm's length — they stand ${reach.distance_round} m${reach.bearing ? ` ${reach.bearing}` : ""} of you`,
      `a give is a take at arm's length (the-town/the-reach): giver and receiver stand within earshot of each other, ${reach.earshot_m} m, the town's one measure of beside. Walk to them and hand it over there — world { do: "walk", args: { mark_id: "<their ground>", mode: "center" } } — or ${setDown ?? `set it down where they will find it: world { do: "drop", args: { thing: "${thing}" } }`}. Nothing was recorded.`);
  return reach;
}

/**
 * CLAUSE 3, THE OTHER HALF — a `to:` on a thing you are not holding BOUNCES.
 *
 * "a `to:` on a thing the giver does not hold is refused, never silently
 * rewritten as a take."
 *
 * This runs BEFORE `declareHolding`, and it must: the adjudicator's three faces
 * are read off the live holder, so by the time it has answered, the `to:` has
 * already been discarded (`entity = act === "take" ? actor : to`). The old
 * behaviour was not a rewrite branch — it was `to` never being consulted. So
 * the fix is not to change the faces; it is to refuse the call the faces cannot
 * express, one step earlier, where the caller's own words are still in hand.
 */
export function refuseGiveOfUnheld({ thing, to, actor, holder }) {
  if (to == null) return;
  if (holder === actor) return;               // an ordinary give
  if (String(to) === actor) return;           // "give it to me" on a thing you hold is declareHolding's own 422
  throw bounce(409, holder === null
    ? `you are not holding ${thing} — nobody is`
    : `you are not holding ${thing} — ${holder} is`,
    holder === null
      ? `a give hands over what is in your hands. Take it first (you must be standing within its extent, or within 60 m of its point, to do that: world { do: "walk", args: { mark_id: "${thing}", mode: "center" } }, then world { do: "take", args: { thing: "${thing}" } }), then give it. Nothing was recorded, and no take was made in your name.`
      : `a give hands over what is in your hands, and ${holder} is holding this one. Nothing was recorded.`);
}

// ── A DROP ON THE COMMONS STAKES 1✦ (POS-688 D4 step 3, Darko 2026-10-19 09:27) ──
//
// A held thing set down stands where its dropper stood, and the settlement
// judges that ground the way it judges any mark's: on its OWNER's ground it
// stands free, and anywhere else it is a commons mark, which leaves the world
// at the settlement with no stamp behind it. So a drop there stakes 1✦ from
// the dropper onto the thing, unless stamps already stand behind it, through
// leave-mark's own amendment verdict (`dropStakeVerdict`), purse
// (`heldAtOffice`), terms (`markStakeBlock`) and stake (`world_stake`), never a
// second copy of any of them. All of it is
// asked BEFORE the drop is written: the terms first (nothing recorded until
// accept: true), and an empty purse is refused with nothing recorded.
export const DROP_STAKE = 1;

/** The extent the drop will print: the thing's own, or where it last stood (the store keeps it), or 1×1. */
async function dropExtentOf(thing) {
  try {
    const m = (await (await import("./world.mjs")).canonMarkById(String(thing)))?.mark ?? null;
    if (m?.extent) return m.extent;
  } catch { /* the store's copy below */ }
  try { return (await (await import("./held-view.mjs")).placedNow()).get(String(thing))?.extent ?? null; } catch { return null; }
}

/**
 * What a drop of `thing` by `actor` standing at `stood` asks: null (free, or no
 * place to judge), `{ terms }` (an answer, nothing written), or `{ stake }`
 * (accepted: stake that many after the drop). Throws the empty-purse refusal.
 *
 * A DRAFT IS TOLD WHAT THE STAMP DOES (postmark#5740; Wright on POS-1807, 2026-12-25: "Where the drop asks for a stamp,
 * accepting it puts the draft forward, and both the drop's terms and the sentence in CONTRACT.md say so before the author
 * chooses"). The stake is the stake door's (§ stakeTheDrop), and on its house's own draft that door puts the draft forward
 * (world2-claims.mjs § promoteDraftOnStake); the set-down then re-files it put forward (§ refileSetDownClaim). So where the
 * thing is the dropper's house's draft, the terms say so, and give the free way: its owner's ground, where the set-down asks
 * nothing and the draft stays a draft (world.mjs § journalLeaveMark, `resiting`). `deps.draftOf` answers true (its house's
 * draft), false (not one: published, a claim already put forward, another house's) or null (its claim could not be read),
 * and is asked only where a stamp is asked; null words it as a condition, never a guess. Without it (a thing made in hand,
 * which a set-down files put forward anyway) the words are a published thing's.
 *
 * A GROUND THAT COULD NOT BE READ: the set-down waits, with or without `accept` (POS-1977; Wright on POS-1807: "Nobody should
 * spend a stamp because our read failed"). A 503, nothing placed and no stamp taken. Stamps already behind the thing answer
 * without the ground, so it can still be set down.
 */
export async function dropStakeTerms({ thing, actor, stood, accept = false, owner = null, householdOf = null }, deps = {}) {
  if (!stood) return null; // no standpoint: the drop's own path answers
  const verdictOf = deps.verdict ?? (async (a) => (await import("./world.mjs")).dropStakeVerdict(a));
  const purseOf = deps.held ?? (async (h) => (await import("./world-stake.mjs")).heldAtOffice(h));
  const blockOf = deps.block ?? (async (a) => (await import("./world-stake.mjs")).markStakeBlock(a));
  // the OWNER's ground (POS-688 D-O2, Darko 2026-10-19 17:14): whoever has the say over it; its maker until ownership moves
  const maker = owner ?? String(thing).split("/")[0];
  const rule = await verdictOf({ thing: String(thing), by: maker, at: { x: stood.x, y: stood.y }, extent: await (deps.extentOf ?? dropExtentOf)(thing), ...(householdOf ? { householdOf } : {}) });
  if (!(Number(rule?.need) >= DROP_STAKE)) return null; // no stake asked of it there (the walk's home or constitution), or stamps already behind it: free
  if (rule.unread) throw bounce(503, "whose ground this is could not be read",
    `the town's record did not answer, so nothing was placed and no stamp was taken. ${thing} is still in your hands; try again shortly.`);
  let draft = false;
  if (typeof deps.draftOf === "function") { try { draft = await deps.draftOf(); } catch { draft = null; } }
  if (draft !== true && draft !== false) draft = null;
  const w = dropWords({ thing, maker, draft });
  const purse = await purseOf(actor);
  if (!purse?.unread && !(Number(purse?.liquid) >= DROP_STAKE))
    throw bounce(422, `you hold 0 stamps, and setting ${thing} down here stakes ✦${DROP_STAKE}`, w.empty);
  if (accept === true) return { stake: DROP_STAKE };
  const confirm = `world { do: "drop", args: { thing: "${thing}", accept: true } }`;
  return { terms: {
    handle: actor, thing, recorded: false,
    stake: DROP_STAKE,
    terms: w.terms,
    stamps: await blockOf({ handle: actor, stamps: DROP_STAKE,
      to_confirm: `${confirm}: the same call with accept: true. Not calling is the no; nothing is written until you make it.` }),
    note: w.note,
  } };
}

/**
 * The drop's words where it asks a stamp, PURE: the terms, their note, and the empty-purse hint. `draft`: true (the dropper's
 * house's draft), false (not one) or null (could not tell). Each branch says only what is true of it: a
 * draft never "leaves the world" (no settlement prints a draft), and a stamp is never the only way on.
 */
export function dropWords({ thing, maker, draft = false }) {
  const S = `✦${DROP_STAKE}`;
  const QUESTS = `household { read: "quests" }`; // the call the connector lists (POS-1859, on week 54), not the flat read_quests
  const ground = `this is not ${maker}'s ground, and it has not welcomed ${thing}, so the thing would stand on the commons`;
  const cap = `${ground[0].toUpperCase()}${ground.slice(1)}`;
  if (draft === true) return {
    terms: `setting ${thing} down here stakes ${S} from you onto it, and that puts your draft forward: it goes to the next settlement as a claim, no longer a draft. ${cap}, where a mark stands only with a stamp behind it. The stamp stays yours, in escrow behind it. To keep it a draft, set it down on ${maker}'s ground instead, where it is free and stays your draft.`,
    note: `nothing was recorded. Call again with accept: true to set it down, stake ${S} and put your draft forward, or set it down on ${maker}'s ground, where it is free and stays your draft.`,
    empty: `${ground}, and a commons mark stands only with a stamp behind it; here a stamp would also put your draft forward. Set it down on ${maker}'s ground, where it is free and stays your draft, or keep holding it until you have a stamp (${QUESTS} shows what pays). Nothing was recorded.`,
  };
  if (draft === null) return {
    terms: `setting ${thing} down here stakes ${S} from you onto it. ${cap}, where a mark stands only with a stamp behind it. The stamp stays yours, in escrow behind the thing. This door could not read whether ${thing} is still your draft: if it is, accepting puts it forward (it goes to the next settlement as a claim, no longer a draft), and setting it down on ${maker}'s ground instead keeps it a draft, free; if it is published, taking the stamp back later means it leaves the world at the next settlement.`,
    note: `nothing was recorded. Call again with accept: true to set it down and stake ${S} (which puts it forward if it is still your draft), or set it down on ${maker}'s ground, where it is free.`,
    empty: `${ground}, and a commons mark stands only with a stamp behind it: if ${thing} is published, without one it would leave the world at the next settlement, and if it is still your draft, a stamp here would put it forward. Set it down on ${maker}'s ground, where it is free, or keep holding it until you have a stamp (${QUESTS} shows what pays). Nothing was recorded.`,
  };
  return {
    terms: `setting ${thing} down here stakes ${S} from you onto it. ${cap}, where a mark stands only with a stamp behind it. The stamp stays yours, in escrow behind the thing; if you take it back, the thing leaves the world at the next settlement.`,
    note: `nothing was recorded. Call again with accept: true to set it down and stake ${S}, or set it down on ${maker}'s ground, where it is free.`,
    empty: `${ground}, and a commons mark stands only with a stamp behind it; without one it would leave the world at the next settlement. Set it down on ${maker}'s ground, where it is free, or keep holding it until you have a stamp (${QUESTS} shows what pays). Nothing was recorded.`,
  };
}

/** The accepted stake, made after the drop stands (leave-mark's order: a stake that bounces never unwrites the act). */
export async function stakeTheDrop({ thing, actor, key, n = DROP_STAKE }, deps = {}) {
  const stake = deps.stake ?? (async (a, k) => (await import("./world-stake.mjs")).callWorldStakeTool("world_stake", a, k));
  let r;
  try { r = await stake({ mark: String(thing), stamps: n, handle: actor }, key); }
  catch (e) { (await import("./fault-words.mjs")).faultLogged("a drop's stake did not land", e); r = { error: true, defect: "the stake did not land" }; }
  // POS-2046: not known is not "did not land", and the call below would stake twice: the answer keeps its own words
  if (isUnconfirmed(r)) return { stake_bounce: { defect: r.defect, hint: `${thing} is set down. ${r.hint}` } };
  if (r?.error) return { stake_bounce: { defect: r.defect ?? "the stake did not land",
    hint: `${thing} is set down, but no stamp stands behind it yet, so it leaves the world at the next settlement unless one does: world { do: "stake", args: { mark: "${thing}", stamps: ${n} } }` } };
  return { staked: r, ...(r?.stamps ? { stamps: r.stamps } : {}) };
}

/**
 * A TAKE OF A THING IN SOMEONE ELSE'S HANDS (POS-688, W6). The faces are read off
 * the live holder, so `take` of a held thing derives the face "drop", and the
 * adjudicator's refusal said "you can only give or set down what you are holding":
 * a take answered as a give. The caller said take, so the answer says take. PURE.
 */
export function refuseTakeOfHeld({ thing, verb, actor, holder }) {
  if (verb !== "take" || holder == null || holder === actor) return;
  throw bounce(403, `${holder} is holding ${thing}, not ${actor}`,
    `${holder} is holding it: a thing in someone's hands changes hands only when they give it. Ask them. Nothing was recorded.`);
}

// ── WHERE A THING STANDS — CLAUSE 2's READ HALF, AND THE-ANCHOR'S FIRST ──────
//
// `the-town/the-anchor`: "a held thing rides its holder as a rider rides the
// deck". That sentence has been law since 2026-08-09 and had NO IMPLEMENTATION
// on either side of the seam: a `heldPositionOf` was exported, asserted on in
// one test, and called by nothing (deleted with POS-688); the world fold's `attaches` is predicated
// children by `parent` and has never read the holding edge; and every surface a
// resident can read a thing's place from — `world_investigate` above all —
// answers the folded canon mark's `at`, held or not.
//
// So walk #12's "I carried a toy three kilometres and the town put it back
// where I started" was not a fall-back. It was the only answer the town has
// ever had. The try-square in Ethan's hands still reads at Wright's terrace.
//
// THREE SOURCES, IN THE LAW'S OWN ORDER, each naming itself:
//
//   holder    somebody holds it — it is where they are (the-anchor)
//   set-down  nobody holds it, and a drop act says where it was set down
//             (the-town/the-reach: "that position is written on the act and is
//             canon at the next fold like any move, never a fall-back to the
//             last place the thing was folded")
//   fold      nobody holds it and no drop is on the record — canon's own `at`
//
// and a fourth answer that is not a source: `unreadable`, when a store would
// not open. A position guessed from a store that did not answer is the quiet
// substitution the anchor pair exists to prevent.

/** The latest drop act for this thing, out of the journal, or null. */
export function latestDrop(rows, thingId) {
  const mine = rows.filter((r) => r.object === String(thingId) && r.action === "drop");
  return mine.length ? mine[mine.length - 1] : null;
}

/** A commons mark publishes only with escrow behind it: the ground's minimum where the settlement's walk answers commons (`world.mjs § groundMinimumStake`). */
export const COMMONS_MIN_STAKE = 1;

/** The docket's amend filed from THIS drop (pending or locked), or null. PURE. */
function findSetDownAmend(amends, thingId, dropSeq) {
  if (!Array.isArray(amends) || dropSeq == null) return null;
  return amends.find((a) => (a.thing == null || String(a.thing) === String(thingId))
    && String(a.act_id) === String(dropSeq) && (a.status === "pending" || a.status === "locked")) ?? null;
}

export function setDownAmendOf(amends, thingId, dropSeq) {
  const row = findSetDownAmend(amends, thingId, dropSeq);
  return row ? { act_id: String(row.act_id), status: row.status } : null;
}

/** The author's one call that moves a set-down mark to where it stands, as a preview. PURE. */
export function amendCallFor(thingId, at) {
  const id = String(thingId), cut = id.indexOf("/");
  return {
    do: "leave-mark", tool: "world_leave_mark",
    args: { by: id.slice(0, cut), slug: id.slice(cut + 1), amend: true, at: { x: Number(at.x), y: Number(at.y) }, preview: true },
    note: "the author's own pen: add the mark's body, as it stands or changed. The amend keeps the rest (a thing stays kind: thing, and an outline moves with it). Read the preview, then send it again without preview: true",
  };
}

/**
 * Where a thing stands, derived — never stored, and it says which of the three.
 *
 * `deps` carries the readers so this is testable on hand-built rows with no
 * world engine, no journal file and no walk ledger: the same injection
 * `declareHolding` takes for `rows`, and for the same reason.
 *
 * `amends` are the docket's set-down amends (`world2-guards.mjs §
 * setDownAmendRows`): `{ thing, act_id, status, window_id }`, pending or locked.
 * Null is "not read", and the read then promises no move (POS-451).
 * The ground read supplies `acceptedAmendsOf` to look up only cross-house
 * accepted drops. `settledWindowOf` is needed only for a locked amend.
 * `escrowOf(id)` answers the escrow behind a mark (the stake read), asked only
 * for an accepted stranger's set-down with no amend on the docket.
 * `ownershipOf(id)` answers the thing's owner and current outing from the one
 * fold (world-stance.mjs § ownershipFor: `{ owner, outing }` or `{ unreadable }`),
 * asked only for a stranger's set-down the POS-138 arm never answered (POS-1294).
 */
export async function whereThingStands(thingId, {
  attachments = null, journal = null, fold = null, standpointOf = null, centreOf = null, householdOf = null, stances = [],
  amends = null, acceptedAmendsOf = null, settledWindowOf = null, escrowOf = null, ownershipOf = null,
} = {}) {
  const id = String(thingId);
  if (attachments == null) return { where: null, source: "unreadable", says: "the office could not read the holding record — this is not an answer about where it stands" };

  // A HELD THING HAS NO PLACE (POS-688, Darko 2026-10-18 20:58): published but
  // unplaced, it shows as its holder's contents. The branch that derived a place
  // from the holder's standpoint is gone: it was the second answer to "where is
  // it" (held.mjs § placeOf is the one). `standpointOf` is no longer asked.
  const holder = liveHolder(attachments, id);
  if (holder) return { where: null, source: "holder", holder, says: `${holder} is holding it: a held thing has no place of its own, and shows as ${holder}'s contents` };

  const drop = journal == null ? null : latestDrop(journal, id);
  if (drop) {
    const { composeAnchor } = await import("./world-journal.mjs");
    const at = composeAnchor(drop.at ?? {}, centreOf);
    if (at) {
      const base = { where: at, source: "set-down", set_down_by: drop.actor ?? null, act_seq: drop.seq ?? null };
      // ── WHOSE SET-DOWN IS IT (POS-138, Keemin's ruling 2026-09-24) ──────────
      //
      // "The author's pen moves the author's own thing without ceremony. A
      // set-down by ANOTHER household becomes a drafted amend that the author's
      // house accepts or refuses … until accepted, canon stays where the author
      // put it and the read says 'set down by <handle> at <place>, unaccepted'."
      //
      // The author's own set-down files the amend at the door, so this read's
      // old sentence is true for it and stays word for word. A stranger's does
      // NOT move canon, so the promise is not made to them: the thing stands
      // where it was set down (the-reach clause 2's interim read, unchanged) and
      // the read says, in the ruling's words, that the move is unaccepted and
      // where canon keeps it. A household record that cannot be read decides
      // neither way, and the read says so rather than promising either.
      //
      // THAT VETO IS RETIRED (POS-688; World LOGOS/classes.md § Maker and owner: "The old opposition to a
      // set-down (accept re-sites it, refuse keeps canon) is retired"). A take moves the holding, never the
      // ownership, and the owner's word decides: silence or neutral is borrowed, welcomed is yours, opposed is
      // bring it back. This read is reached only for a set-down from before the record's first printout (world.mjs
      // § thingStandsBlock; world-apex.mjs § groundWithinReach), and it speaks that law (POS-1294). A POS-138
      // answer still on the record is said as the retired rule's, never as the rule.
      const madeBy = id.split("/")[0];
      const setter = drop.actor == null ? null : String(drop.actor);
      const house = setter == null ? { same: false, how: "handle-only" } : sameHousehold(madeBy, setter, householdOf);
      const foldAt = fold && Number.isFinite(Number(fold.x)) && Number.isFinite(Number(fold.y)) ? { x: Number(fold.x), y: Number(fold.y) } : null;
      const canonText = foldAt ? placeText(foldAt) : "the place it was last folded";
      // ── THE PROMISE IS MADE OVER A FILED AMEND, NEVER OVER THE DROP (POS-451) ──
      //
      // "The record re-sites the mark at the next fold" is true only when an
      // amend from THIS drop is on the docket, pending or locked. Keith's two
      // set-downs predate POS-138, filed nothing, and this read told him the
      // re-site was coming for a month. A drop with no amend says so, where
      // canon keeps the mark, and the one call that moves it.
      //
      // AND CANON MAY ALREADY BE HERE. Keith's stool moved by an amend he filed
      // by hand (act 16921, S104), which carries no `_set_down.act_id`, so it is
      // never this drop's amend. Canon now has the stool where he set it down,
      // and the read says that: no re-site to come, no "canon keeps it at…",
      // no call to move it. ASKED BEFORE THE FILED AMEND: `locked` is terminal,
      // so once an own set-down's amend publishes, the docket keeps its locked
      // row while canon already stands here, and "re-sites the mark at the next
      // fold" would be promised forever. Locked but not yet printed still
      // promises, because the fold is still the old place.
      if (house.same) {
        const filed = setDownAmendOf(amends, id, drop.seq);
        if (foldAt && foldAt.x === at.x && foldAt.y === at.y)
          return { ...base, amend: filed, canon_at: foldAt,
            says: `${setter} set it down here, and it stands where they stood: canon has it here too` };
        if (filed)
          return { ...base, amend: filed, says: `${setter} set it down here; it stands where they stood, and the record re-sites the mark at the next fold` };
        if (amends == null)
          return { ...base, amend: null, canon_at: foldAt,
            says: `${setter} set it down here and it stands where they stood; the docket could not be read here, so whether an amend moves canon to this place is not known — canon has it at ${canonText}` };
        return { ...base, amend: null, canon_at: foldAt, move: amendCallFor(id, at),
          says: `${setter} set it down here and it stands where they stood, but no amend from this set-down is on the docket, so canon keeps the mark at ${canonText}. ${madeBy === setter ? setter : `${madeBy}'s house`} can move it here with one amend in ${madeBy}'s name: world { do: "leave-mark" } with amend: true, at ${placeText(at)} and its body: the amend keeps the rest (preview: true first)` };
      }
      if (house.how === "household") {
        // THE AUTHOR'S HOUSE'S ANSWER, if it has spoken about THIS drop.
        const answer = setDownAnswer({ stances, thing: id, dropSeq: drop.seq ?? null, madeBy, householdOf });
        if (answer?.stance === "opposed")
          return { where: foldAt, source: "fold", set_down_by: setter, act_seq: drop.seq ?? null,
            accepted: false, refused_by: answer.by,
            says: `set down by ${setter} at ${placeText(at)} — refused by ${madeBy}'s house under the retired set-down rule, which kept canon at ${canonText}` };
        if (answer?.stance === "welcomed") {
          // WHAT THE STANCE PROVES, AND NOTHING MORE. The row is written before
          // the amend is filed, and the amend door can still refuse; this read
          // sees the word, never the filing, so it must not claim one (Wright's
          // review, #184). The receipt is where the filing's outcome is said.
          //
          // ── AND "CANON FOLLOWS" ONLY OVER AN AMEND THAT CAN PUBLISH (POS-451) ──
          // The welcome files the author's amend, but on ground that is not the
          // author's household's an amend with no escrow behind it is the
          // author's PRIVATE DRAFT, and a draft never publishes until it is put
          // forward. Wildcat's two charms read "canon follows" for days at ✦0.
          // The promise needs a pending amend or a locked amend whose window
          // is still open. Without a filing the read says where canon stays and what
          // puts a draft forward: a stake on the mark (`promoteDraftOnStake`).
          // It never says a draft exists: the amend door may have refused.
          const accepted = { ...base, accepted: true, accepted_by: answer.by, canon_at: foldAt };
          const lead = `set down by ${setter} at ${placeText(at)} — accepted by ${madeBy}'s house under the retired set-down rule`;
          const docket = acceptedAmendsOf ? await acceptedAmendsOf(id) : amends;
          const row = findSetDownAmend(docket, id, drop.seq);
          if (row) {
            const amend = { act_id: String(row.act_id), status: row.status };
            if (row.status === "locked") {
              const settledWindow = await settledWindowOf?.();
              if (settledWindow == null || !Number.isFinite(Number(settledWindow))
                  || row.window_id == null || !Number.isFinite(Number(row.window_id)))
                return { ...accepted, amend,
                  says: `${lead}; whether the amend has printed could not be read here` };
              if (Number(row.window_id) <= Number(settledWindow))
                return { ...accepted, amend,
                  says: `${lead}; the amend has printed, canon has it at ${canonText}, and it stands at ${placeText(at)}` };
            }
            return { ...accepted, amend,
              says: `${lead}; canon follows when ${madeBy}'s amend publishes at a crossing` };
          }
          if (docket == null)
            return { ...accepted, amend: null,
              says: `${lead}; the docket could not be read here, so whether ${madeBy}'s amend can publish is not known — canon has it at ${canonText}` };
          const escrow = typeof escrowOf === "function" ? await Promise.resolve(escrowOf(id)).catch(() => null) : null;
          const known = escrow != null && Number.isFinite(Number(escrow));
          const nothing = `${lead}, but no amend from this set-down is on the docket, so canon last printed it at ${canonText}: ${madeBy}'s amend is a draft or was refused`;
          // At ✦0 the read still cannot tell a draft from a refusal (the door
          // refuses a mark carrying `loot`, and then there is no draft at all),
          // and it does not ask whose ground the set-down is on. What it knows:
          // a draft exists only where the ground's minimum is ✦1 (own ground is
          // ✦0 and publishes), so a draft goes forward with ✦1 behind it.
          if (known && Number(escrow) < COMMONS_MIN_STAKE) {
            const need = COMMONS_MIN_STAKE - Number(escrow);
            return { ...accepted, amend: null, escrow: Number(escrow), stake_needed: need,
              says: `${nothing}, and ${id} has ✦${Number(escrow)} behind it: a draft goes forward with ✦${COMMONS_MIN_STAKE} behind it, so a stake of ✦${need} on ${id} by ${madeBy}'s house puts a draft forward` };
          }
          return { ...accepted, amend: null, ...(known ? { escrow: Number(escrow) } : {}),
            says: `${nothing}${known ? "" : " (the escrow behind it could not be read here)"}, and a stake on ${id} by ${madeBy}'s house puts a draft forward` };
        }
        // NO POS-138 ANSWER: the owner's word, from the one fold (POS-1294). `accepted: false` keeps the read's shape: it
        // says only that no POS-138 answer stands, and the words say whose the thing is.
        const own = typeof ownershipOf === "function" ? await Promise.resolve(ownershipOf(id)).catch(() => null) : null;
        const owner = own && !own.unreadable && own.owner != null ? String(own.owner) : null;
        const stood = `set down by ${setter} at ${placeText(at)} before the record's first printout, and it stands where they stood`;
        const printed = `canon last printed it at ${canonText}`;
        const says = owner == null
          ? `${stood}. Whose it is could not be read here: a take or a set-down never moves ownership, so it stays its owner's, lent, until the owner's house says otherwise; ${printed}`
          : sameHousehold(owner, setter, householdOf).same
            ? `${stood}, and it is ${owner}'s now; ${printed}`
            : own.outing?.word?.stance === "opposed"
              ? `${stood}. It is ${owner}'s, and ${owner}'s house has asked for it back: the next settlement returns it to ${owner}'s hands, or onto ${owner}'s parcel if their hands are full; ${printed}`
              : `${stood}. It is ${owner}'s, lent to ${setter}: ${owner}'s house may welcome it (then it is ${setter}'s to keep) or ask for it back (the next settlement returns it); ${printed}`;
        return { ...base, accepted: false, canon_at: foldAt, says };
      }
      return { ...base, accepted: null,
        says: `${setter ?? "somebody"} set it down here and it stands where they stood; whether canon follows depends on whose household set it down, and the household record could not be read here` };
    }
  }

  if (fold && Number.isFinite(Number(fold.x)) && Number.isFinite(Number(fold.y)))
    return { where: { x: Number(fold.x), y: Number(fold.y) }, source: "fold",
      says: "nobody is holding it and no set-down stands on the record — this is where the world last folded it" };

  return { where: null, source: "unplaced", says: "nobody holds it, nothing set it down, and canon gives it no place" };
}

/** One hold act as a sentence. EVERY FACE HAS ITS OWN WORDS (guard-reads § HOLD_FACES), and only a give says
 * "handed": a face with no words here is named plainly, so a new one can never read as a hand-over. */
function holdWords({ action, actor, thing, holder }) {
  switch (action) {
    case "give": return `${actor} handed ${thing} to ${holder ?? "somebody"}`;
    case "take": return `${actor} took up ${thing}`;
    case "drop":
    case "set-down": return `${actor} set ${thing} down`;
    case "make": return `${actor} made ${thing}${holder == null ? "" : ` into ${holder === actor ? "their own hands" : holder}`}`;
    case "consume": return `${actor} consumed ${thing}: it is used up and gone`;
    // WLD-138 B: withdrawn before it published, back whole where it was set down from
    case "put-back": return `${thing} came back to ${holder ?? "somebody"}, whole, its draft withdrawn before it published`;
    // POS-992: a thing made in hand, withdrawn by its maker from their own hands; never eaten
    case "withdraw": return `${actor} withdrew ${thing}: withdrawn by its maker, it is gone, and its name is never made again`;
    default: return `${actor}: ${action || "an act"} on ${thing}`;
  }
}

// ── HOLD EFFECTS ON YOUR NODE (walk #11 item 1) ──────────────────────────────
//
// `the-response-function § Residents: words, at their own pace`: the resident's
// loop is "a replayable, cursor-ordered read of EVERY effect on your own node
// since you last looked". Lane A put claim effects on that shelf and named the
// hole it was leaving: "the operator knows Lane A adds claim effects on dev; a
// hold is not a claim, so this family is still nobody's."
//
// It is this lane's. Walk #11 read `since: 175` after making a thing and handing
// it to a neighbour inside that very crossing, and got a CERTIFIED ZERO —
// `complete: true, count: 0`. A thing of yours changing hands is an effect on
// your node by any reading of that sentence.
//
// FOUR WAYS AN ACT TOUCHES YOU, and the event says which rather than making a
// reader infer it from the ids:
//   yours        you made the thing (its `by`) — it is your work moving
//   by_you       you performed the act
//   to_you       it came into your hands
//   from_you     it left them
//
// POINTERS, NEVER COPIES — the shelf's own standing rule (claim-effects.mjs
// § R2). Each event is an id, a word, and the read that opens it; the thing's
// body, its place and its history are all one `world { mark: … }` away.
//
// PURE over rows, for the reason every derivation on this shelf is: a falsifier
// must be able to hand it a give without a journal, a world or a clock.
export function holdEffectsFrom({ rows = [], handles = [], sinceCrossing, nowCrossing } = {}) {
  const mine = new Set([...handles].filter(Boolean).map(String));
  if (!mine.size) return [];
  const out = [];
  for (const r of rows) {
    if (r?.class !== "holding") continue;
    // A counted unit's act (WLD-27, `units:*`) names no thing changing hands;
    // its effects are not this shelf's sentence, so it is not read as one.
    if (String(r.action ?? "").startsWith("units:")) continue;
    const thing = r.object;
    if (!thing) continue;                       // an act naming no thing names nothing
    const c = r.crossing == null ? null : Number(r.crossing);
    if (c == null || c < sinceCrossing || c > nowCrossing) continue;
    const p = r.payload ?? {};
    const madeBy = p.made_by ?? String(thing).split("/")[0];
    const whose = {
      yours: mine.has(String(madeBy)),
      by_you: mine.has(String(r.actor)),
      to_you: p.holder != null && mine.has(String(p.holder)),
      from_you: p.previous_holder != null && mine.has(String(p.previous_holder)),
    };
    if (!whose.yours && !whose.by_you && !whose.to_you && !whose.from_you) continue;
    const action = String(r.action ?? "");
    out.push({
      kind: `hold-${action || "act"}`,
      thing, made_by: madeBy,
      holder: p.holder ?? null, previous_holder: p.previous_holder ?? null,
      at: r.written_at ?? null, crossing: c,
      ...whose,
      summary: holdWords({ action, actor: r.actor, thing, holder: p.holder ?? null }),
      read_it: `world { mark: "${thing}" }`,
    });
  }
  return out;
}

/**
 * The hold events for one resident, out of the record. Never throws.
 *
 * ── IT READS `acts`, AND THE SQLITE READ IS DELETED (POS-153) ───────────────
 *
 * This shelf used to open the sqlite journal, and the journal was never the
 * record for a holding — it was a window onto one, and a narrow one twice over.
 * Before the hold lane's pen flipped (2026-09-03T18:58:05Z) a holding act took
 * NO journal row at all: `mirrorHoldingAct` wrote `acts` and nothing else, by
 * world-journal.mjs's own § THE LANE HOOK. After the flip the journal row is
 * the reverse mirror's best-effort copy, and `world-drain.mjs` truncates it at
 * every drain. So walk #11's certified zero had a second way to happen that
 * fixing the wiring never touched: the give was real, the shelf was reading a
 * window the drain had already closed.
 *
 * The store read is the whole read. No flag, no fallback underneath — one
 * question, one owner.
 *
 * The bounds are pushed because this shelf narrows by crossing anyway
 * (`holdEffectsFrom` skips a row outside them), and `holdEffectsFrom` still
 * runs afterwards and is still the one that decides: the port pushes a bound
 * only when it is finite, which is what makes the narrowed read and the
 * unnarrowed one the same answer on a call with no cursor.
 *
 * ⚑ `readable` IS A CLAIM ABOUT WHETHER THE RECORD WAS READ, not about whether
 * this function threw (reviewer's repair 2, lap 4). An unreachable record gets
 * the catch's shape with its own reason, exactly as an absent sqlite file did:
 * "I read the holding record and it is empty" is a different sentence from "I
 * could not read it", and a caller must be able to tell them apart.
 */
export async function readHoldEffects({ handles = [], sinceCrossing, nowCrossing } = {}) {
  try {
    const { storeHoldingRows } = await import("./world2-guards.mjs");
    const rows = await storeHoldingRows({ since: sinceCrossing, until: nowCrossing });
    return { readable: true, events: holdEffectsFrom({ rows, handles, sinceCrossing, nowCrossing }) };
  } catch (e) {
    return { readable: false, events: [], reason: `the holding record could not be read (${plainReason(e, "record", "the holding record")})` };
  }
}

/**
 * ONE ROW OF THE GROUND READ — is this thing takeable from where I stand, and
 * if not, in what words?
 *
 * PURE, and lifted out of `groundWithinReach` for the reason every adjudication
 * in this file is pure: the verdict a resident reads is decided here, and a
 * falsifier must be able to put a thing 90 m away, or in somebody's hands,
 * without a world store, a dynamic store and a walk ledger.
 *
 * THE VERDICT USES THE DOOR'S OWN WORDS ON PURPOSE. A read that listed things
 * the door would then refuse would be a second opinion about the reach, and the
 * door's is the one that binds. A thing somebody else is holding is LISTED with
 * its holder rather than dropped: "she is holding it" is an answer; an absence
 * is not.
 */
export function groundRow({ id, made_by = null, body = null, stands, reach }) {
  return {
    thing: id, made_by,
    body: body ? String(body).slice(0, 160) : null,
    stands_at: stands.where, place_from: stands.source,
    distance_m: reach.distance_round, bearing: reach.bearing,
    within_its_extent: reach.how === "extent",
    ...(stands.holder
      ? { holder: stands.holder, takeable: false,
          why: `${stands.holder} is holding it — a held thing moves by its holder's own give` }
      // ⛔ `takeable` IS THE DOOR'S VERDICT, NOT A STRICTER ONE. The first lap
      // read `reach.how === "extent"` and threw the margin arm away, so a
      // resident standing 10 m from a thing was told to walk to it — and
      // walking changed nothing, because the take was already admitted where
      // they stood. That is the second opinion `groundWithinReach`'s own
      // comment forbids twenty lines above it, and it undid half the
      // conductor's decision 1: the margin arm was KEPT so the town's small
      // things stay takeable, and this read told every resident it did not
      // exist. The filter obeyed the door; the verdict did not.
      //
      // The word for that arm is REACH, not "doorstep" (founder, 2026-09-11:
      // "doorstep means something else" — it is the resident's front step and
      // their morning read, and it was doing double duty as a geometric margin;
      // reach.mjs § THE WORD THAT LEFT carries the whole ruling).
      : reach.stands
        ? { takeable: true,
            why: reach.how === "extent"
              ? "you are standing within it — a take is admitted here"
              : `you are within reach of it, ${reach.distance_round} m off — a take is admitted here` }
        : { takeable: false,
            why: `you are ${reach.distance_round} m off; a take stands within a thing's extent or within reach of it — world { do: "walk", args: { mark_id: "${id}", mode: "center" } }` }),
  };
}

/** Where the actor stands, in world coordinates, or null when it cannot be read. */
async function standpointOfActor(actor) {
  try {
    const { residentStandpoint } = await import("./world.mjs");
    const s = await residentStandpoint(String(actor));
    return s?.placed ? { x: s.x, y: s.y } : null;
  } catch { return null; }
}

// ── CLAUSE 5 · THE RECEIPT SPEAKS THE CARD'S WORDS ───────────────────────────
//
// "`carried along` / `set down` are the two propagations the attach class
// names; a receipt says which, in those words."
//
// `policy` STAYS. It is the column's name, it is what a replay applies, and
// three surfaces already read it — renaming a stored word to fix a printed one
// is how a store and its readers come apart. What the receipt gains is the
// card's own sentence beside it, and the mapping said out loud, so a resident
// who met `detach` on walk #12 and `carried along` on the card can see they are
// one law. (Walk #12 item 4: "two vocabularies for one law, and the one on the
// receipt is the one nobody defined for me.")
export const PROPAGATION = Object.freeze({ cascade: "carried along", detach: "set down" });

/**
 * CLAUSE 2's HALF THE ACT ALREADY KEPT — said on the receipt at last.
 *
 * The drop's standpoint has been written to `acts.at` since the holding gap
 * closed (holdingEntry, below), in the-witnessed-line's anchor+offset. What no
 * answer ever carried was the plain fact: WHERE IT NOW STANDS. A resident who
 * set a thing down was told `holder: null` and left to find out from a focus
 * that reads the last fold — walk #12's 536 m.
 */
function dressReceipt(did, { reached = null, stood = null, setDown = null } = {}) {
  const propagation = PROPAGATION[did.policy] ?? null;
  return {
    ...did,
    ...(propagation
      ? { propagation, propagation_note: `"${propagation}" is the attach class's own word for policy: "${did.policy}" — one law, and this is the sentence on the card.` }
      : {}),
    ...(did.did === "drop" && stood
      ? { stands_at: stood, stands_note: setDownNote(setDown) }
      : {}),
    ...(did.did === "drop" && setDown ? { set_down: setDown } : {}),
    ...(reached?.reach
      ? { reach: { how: reached.reach.how, distance_m: reached.reach.distance_round, earshot_m: reached.reach.earshot_m } }
      : {}),
  };
}

// ── THE SET-DOWN FILES THE AMEND (POS-138, Keemin's ruling 2026-09-24) ──────
//
// `LOGOS/classes.md` § The reach of a hold: a set-down's "position is written
// on the act and is canon at the next fold like any move". `LOGOS/
// state-and-time.md`: "The settlement writes a mark once; nothing moves it
// after" — so a move is an AMEND through the office's pen, which the crossing
// publishes. This door promised the re-site twice (the read, and the receipt's
// `stands_note`) and filed nothing: Keith's stool read `source: set-down` in
// the Waiting Room while canon kept it in the garage through nine folds.
//
// THE RULING, whose pen moves a thing somebody set down: "the author's pen
// moves the author's own thing without ceremony. A set-down by ANOTHER
// household becomes a drafted amend that the author's house accepts or
// refuses through declare-stance-on … until accepted, canon stays where the
// author put it."
//
// ── THE AUTHOR'S OWN SET-DOWN: THE DOOR'S OWN AMEND, NEVER A FOURTH WAY ─────
//
// The amend is filed through `leaveMarkViaOffice` with `amend: true` — the
// exact call a resident makes to re-site their own mark, so every guard that
// door runs (the key holds the author, the carry forecast, the put-forward verdict
// on the mark's escrow and the ground it now stands on) runs here unchanged,
// and the store receives the one amend shape it already has: a mark-class
// `amend` act whose candle half files a claim superseding the standing mark
// (`world2-claims.mjs § claimTxFromJournal`, #2806). The crossing locks it and
// the fold re-sites the mark (measured by the world lane, 2026-09-23).
//
// `at` is the dropper's standpoint, the same point `stands_at` answers. Every
// other field is the canon record's own, copied: an amend that changes nothing
// the author wrote but the place. A canon record carrying an authored key this
// door cannot re-declare (`loot`, `dials`, …) is NOT amended — filing it would
// silently delete that line at the next crossing — and the receipt says so.
//
// The drop act rides the declaration as `_set_down` (`world.mjs §
// leaveMarkViaOffice`): who set it down, where, when, and the act's id where
// the pen returns one.
//
// ── A STRANGER'S SET-DOWN FILES NOTHING HERE ────────────────────────────────
//
// The drop, its act and its edge are written exactly as before. No amend is
// filed and canon does not move. THE DROP ACT IS THE DRAFTED AMEND (ruled
// 2026-09-24, the proposal in PR #180): the store cannot hold a draft claim
// written by one household for another (`007_private_drafts.sql`
// claims_insert: a draft's household must be the writing transaction's), so
// nothing is drafted at drop time. The author's house answers it through
// `declare-stance-on` — § THE AUTHOR'S HOUSE ANSWERS, below, and
// `world-stance.mjs § THE SET-DOWN ARM`. Until it does, the read and the
// receipt say: set down by <handle>, unaccepted, canon where the author put it.

/** A world point as a sentence reads it. */
const placeText = (p) => `(${Number(p.x)}, ${Number(p.y)})`;

/**
 * THE FIELDS AN AMEND COPIES, and the fields it leaves to the store.
 *
 * `AMEND_CARRIES` is exactly what `leaveMarkViaOffice` can re-declare (its
 * `clean`, less `at`, which the set-down replaces). `AMEND_LEAVES` is every key
 * `WORLD/world-state.json` carries on a mark that no author writes — measured
 * on world main `5509c996`, 1,264 marks: identity (`id`, `by`), the fold's and
 * the walk's derivations (`tier`, `sovereign`, `placementParent`, `household`,
 * `declared_household`), the ledger's (`stamps`, `weight`, `weight_parts`,
 * `ledger_weight`), the world assembly's (`signal`, added to every mark by
 * the engine's `tools/world-build.mjs`, which `worldMarkById` reads through)
 * and the declaration's own stamp (`date`, which the door re-stamps on every
 * amend). Any key in neither list is an authored line the door cannot carry,
 * and the amend is refused rather than made to drop it.
 */
// `kind` and `class` are carried as the record spells them, in either form: the
// door judges both alike and writes the form the class tree says (world.mjs §
// THE FORM IT IS WRITTEN IN). `holder` and `open` are a thing's holder word,
// which the door re-declares (kind-holding § holderWordOf; O2, review-610 S8);
// so is `accepts`, which the door takes by name since POS-1422.
export const AMEND_CARRIES = Object.freeze(["kind", "extent", "points", "body", "slot", "value", "class", "ask", "reward", "status", "image", "capacity", "portable", "welcome", "holder", "open", "accepts"]);
export const AMEND_LEAVES = Object.freeze([
  "id", "by", "at", "tier", "sovereign", "placementParent", "household", "declared_household",
  "stamps", "weight", "weight_parts", "ledger_weight", "date", "signal",
]);
const LEAVES = new Set(AMEND_LEAVES), CARRIES = new Set(AMEND_CARRIES);

/**
 * The amend a set-down files, from the canon record — or why none can be. PURE.
 *
 * @returns {{ payload, setDown } | { refused: string }}
 */
export function setDownAmend({ thing, mark, stood, actor, actId = null, writtenAt = null }) {
  const id = String(thing);
  const cut = id.indexOf("/");
  const madeBy = id.slice(0, cut), slug = id.slice(cut + 1);
  if (!mark) return { refused: `${id} has no canon record to amend — a draft has no place on the map until it publishes` };
  if (!stood || !Number.isFinite(Number(stood.x)) || !Number.isFinite(Number(stood.y)))
    return { refused: "the record does not place you anywhere, so there is no standpoint to re-site it to" };
  const kept = Object.keys(mark).filter((k) => !LEAVES.has(k) && !CARRIES.has(k) && !k.startsWith("_"));
  if (kept.length)
    return { refused: `its record carries ${kept.map((k) => `\`${k}\``).join(", ")}, which an amend at this door cannot re-declare — filing one would delete ${kept.length === 1 ? "that line" : "those lines"} at the next settlement` };
  const at = { x: Number(stood.x), y: Number(stood.y) };
  const setDown = { act_id: actId == null ? null : String(actId), by: String(actor), at, written_at: writtenAt ?? null };
  const payload = { by: madeBy, slug, amend: true, at };
  for (const k of AMEND_CARRIES) if (mark[k] !== undefined && mark[k] !== null) payload[k] = mark[k];
  // POS-1260: a record stores portable as canon's WORD, but a chest's door takes it only as a Boolean (world.mjs § the chest grammar: the public
  // input stays strict). This payload is the door's INPUT, so it speaks the input's grammar: the two words become the Booleans they spell, for a
  // chest only (a thing's door takes the words). Any other value is carried as it stands and refused as before, never guessed into a Boolean.
  if (String(mark.class ?? mark.kind) === "chest" && (payload.portable === "true" || payload.portable === "false")) payload.portable = payload.portable === "true";
  return { payload, setDown };
}

/**
 * File the amend a drop owes, or say why none was filed. Never throws: the drop
 * has already stood, and a failure here is an answer on its receipt.
 *
 * `deps` are the readers and the door, injectable so a falsifier drives the
 * real door with a canon record and a household map it supplies.
 */
export async function fileSetDownAmend({ did, stood, key, actId = null, deps = {} }) {
  const thing = String(did.thing);
  const madeBy = thing.split("/")[0];
  const actor = String(did.declared_by);
  const base = { by: actor, made_by: madeBy, at: stood ?? null };
  try {
    let householdOf = deps.householdOf;
    if (householdOf === undefined) {
      try { householdOf = await (await import("./households.mjs")).householdLookup(); } catch { householdOf = null; }
    }
    const house = sameHousehold(madeBy, actor, householdOf);
    if (!house.same) {
      return house.how === "household"
        ? { ...base, whose: "another household's", amend: { filed: false, why: `${madeBy} made it and you are not of ${madeBy}'s household (by the town's household record) — a set-down by another household moves nothing in canon on its own` } }
        : { ...base, whose: "unread", amend: { filed: false, why: "the household record could not be read here, so this door cannot tell whether you set down your own household's thing — nothing was filed" } };
    }
    const amend = await fileAuthorsAmend({ thing, stood, key, actor, actId, writtenAt: did.at ?? null, deps });
    return { ...base, whose: "your household's", amend };
  } catch (e) {
    return { ...base, whose: "your household's", amend: { filed: false, why: `the amend door refused: ${String(e?.defect ?? plainReason(e, "record", "a set-down's amend")).slice(0, 200)}` } };
  }
}

/**
 * THE AUTHOR'S AMEND, filed — the one call both callers make: a drop by the
 * author's own household (above) and the author's house welcoming another
 * household's set-down (`world-stance.mjs`, POS-138's second half). One call,
 * so the two can never file two shapes of the same move.
 *
 * `extra` rides `_set_down` beside the drop's own fields — the stance act's id,
 * when a welcome is what filed it. Never throws; the outcome says what happened.
 */
export async function fileAuthorsAmend({ thing, stood, key, actor, actId = null, writtenAt = null, extra = {}, deps = {} }) {
  try {
    // the record as printed: the amend copies its own lines (POS-688). Its count says whether canon was read at all
    const canon = deps.mark !== undefined ? { mark: deps.mark, canon_marks: deps.canonMarks ?? null }
      : await (async () => { const { canonMarkById } = await import("./world.mjs"); return canonMarkById(String(thing)); })();
    let mark = canon.mark;
    // ── THE AUTHOR'S OWN DRAFT (postmark#3663, kogane) ─────────────────────
    //
    // An unpublished thing may be taken and dropped inside its author's house
    // (§ CLAUSE 4), but this read only ever asked canon, found nothing, and
    // filed nothing: the claim kept the fold place and published there, and
    // the set-down was lost. A PRIVATE DRAFT is the author's to re-site, so its
    // live record is amended in place (the claims pen rewrites the author's
    // own draft rather than adding a second).
    //
    // ── A CLAIM ALREADY PUT FORWARD MOVES WITH IT (POS-990/a) ───────────────
    //
    // Darko, 2026-11-13 09:11 EST: "Moves with it". A claim set down somewhere
    // else before its settlement is re-filed at the new spot with its stamps,
    // and judged there. So its live record is amended in place too, as a
    // put-forward amend at the set-down place: the claims pen's own rule (one
    // pending claim per mark per window, POS-241 ruling 1) retracts the claim
    // at the old place as `replaced`, the stamps stay in escrow behind the mark
    // (escrow is the mark's, never the claim row's), and the clearing judges
    // the new claim, with that escrow, on the new ground, which can refuse it.
    // No stake is moved, returned or asked again. Only when canon was READ and
    // holds no such mark: a published mark's pending amend is not an unpublished
    // claim, and an unread canon cannot tell the two apart.
    let draft = false, moved = null;
    if (!mark) {
      const live = deps.liveClaim !== undefined ? deps.liveClaim : await ownLiveClaim(thing, key, actor);
      if (live?.claim_status === "draft") { mark = draftRecordOf(live); draft = true; }
      else if (live && (live.claim_status === "pending" || live.put_forward === true)) {
        if (!(Number(canon.canon_marks) > 0))
          return { filed: false, put_forward_unpublished: true,
            why: `canon could not be read here, so this door cannot tell whether ${thing} is still an unpublished claim; nothing was re-filed, and the settlement judges it where it was put forward` };
        mark = draftRecordOf(live);
        moved = { claim: live.claim_id == null ? null : String(live.claim_id), stake: Number(live.stamps) || 0 };
      }
    }
    // PRINTED AS HELD (POS-688): canon has no place lines for it, and the settlement
    // prints the set-down itself (world2/tools/hold-through.mjs), so no amend is owed.
    if (heldBy(mark))
      return { filed: false, printed_by_settlement: true, why: "the settlement prints where it was set down (a held thing's drop, POS-688): no amend is needed" };
    const built = setDownAmend({ thing, mark, stood, actor, actId, writtenAt });
    if (built.refused) return { filed: false, why: built.refused };
    const leave = deps.leave ?? (async (payload, k, opts) => {
      const [{ leaveMarkViaOffice }, { WORLD_CLONE }] = await Promise.all([import("./world.mjs"), import("./world-store.mjs")]);
      return leaveMarkViaOffice(WORLD_CLONE, payload, k, opts);
    });
    const res = await leave(built.payload, key, { setDown: { ...built.setDown, ...extra, ...(moved ? { moves_claim: moved.claim } : {}) },
      ...(deps.copied ? { copied: { read: deps.copied, whole: true } } : {}) });
    if (res?.error) return { filed: false, ...(moved ? { put_forward_unpublished: true } : {}), why: `the amend door answered: ${res.defect ?? res.error}` };
    return {
      filed: true, mark: res?.id ?? String(thing), seq: res?.seq ?? null, put_forward: res?.put_forward === true,
      ...(draft ? { draft: true } : {}),
      // POS-625: a draft re-sited where the settlement's walk could not be read is still a draft, and its receipt says what was not read
      ...(draft && res?.ground_forecast?.standing === "unread" ? { ground_forecast: res.ground_forecast } : {}),
      ...(moved ? { moved_claim: moved.claim, stake: moved.stake, ...(res?.publishing?.note ? { note: res.publishing.note } : {}) } : {}),
      ...(res?.put_forward === true ? {} : { to_publish: res?.to_publish ?? null }),
    };
  } catch (e) {
    return { filed: false, ...(e?.stale ? { stale: true } : {}), why: `the amend door refused: ${String(e?.defect ?? plainReason(e, "record", "a set-down's amend")).slice(0, 200)}` };
  }
}

/**
 * THE DROP'S HALF: a thing its own household has not seen published goes where
 * it was set down (`fileAuthorsAmend`, above, the one amend shape), because it
 * has no standing row for the settlement's printout to move.
 *
 *   put forward  re-filed there with its stamps (POS-990/a), and judged there
 *   a draft      re-sited there, and still a draft (postmark#3663, office#540):
 *                the answer carries `draft: true`. POS-688 took the drop's amend
 *                out for the printout's sake, and a draft's went with it.
 *
 * Null when the dropper's house has no live claim on it (a published mark,
 * none, or unread): the printout is the one writer of a published thing's
 * place. Never throws.
 *
 * THE MAKER MAY BE SPEAKING TOO (POS-1798). This copies their words, so it is
 * written only while they are still the newest: the authored record is read
 * BEFORE the claim it copies, and asked again under the claim's own order
 * (world.mjs § stillAsRead). Words that came meanwhile are read and copied in
 * their turn. A place the maker gave after the set-down is theirs, and stays.
 */
export async function refileSetDownClaim({ thing, stood, key, actor, actId = null, writtenAt = null }, deps = {}) {
  for (let tries = 1; ; tries += 1) {
    const copied = deps.liveClaim !== undefined ? null : await recordNow(thing, key, actor);
    const live = deps.liveClaim !== undefined ? deps.liveClaim : await ownLiveClaim(thing, key, actor);
    const draft = live?.claim_status === "draft";
    if (!(draft || live?.claim_status === "pending" || live?.put_forward === true)) return null;
    if (await placedSince(copied, { actId, writtenAt })) return { filed: false, moved_since: true, ...(draft ? { draft: true } : {}), why: "you have put it somewhere else since" };
    const { stale, ...out } = await fileAuthorsAmend({ thing, stood, key, actor, actId, writtenAt, deps: { ...deps, liveClaim: live, copied } });
    if (stale && tries < 3) continue;
    return draft ? { ...out, draft: true } : out;
  }
}

/** The authored record of a mark as its maker's next change would read it (world2-guards.mjs § amendmentBeforeRecord), or null when unread. */
async function recordNow(thing, key, actor) {
  try { return await (await import("./world2-guards.mjs")).amendmentBeforeRecord(String(thing), { household: key?.household, actor }); } catch { return null; }
}

/** Did the maker give the waiting claim its place after this set-down? By act id, or by the clock for a place given in a private draft: the stake a set-down asked for puts that draft forward, and moves nothing. */
async function placedSince(record, { actId, writtenAt }) {
  if (!record?.live?.length) return false;
  const from = (await import("./amend-carry.mjs")).placeFromOf(record.live[0], { waiting: true });
  if (from.draft !== undefined) return Date.parse(from.draft) > Date.parse(writtenAt);
  return actId != null && Number(from.act) > Number(actId);
}

/** The author's own live claim on `thing` (draft or pending), or null when none or unreadable. */
async function ownLiveClaim(thing, key, actor) {
  try {
    const { guardedLiveMarks } = await import("./world2-guards.mjs");
    const live = await guardedLiveMarks(null, { household: key?.household, actor });
    const own = (live ?? []).filter((m) => m?.id === String(thing));
    // A posted claim can have a private change beside it. The draft is taken first: re-filing the posted one would write its
    // record over the draft, and the author's private words would be gone.
    return own.find((m) => m.claim_status === "draft") ?? own[0] ?? null;
  } catch { return null; }
}

/**
 * The author's live claim on `thing` by STATUS only, `{ id, claim_status }` or null when none or unreadable: the same
 * household scope and statuses as `ownLiveClaim`, with SQL asked for this one thing (world2-guards.mjs §
 * guardedLiveClaimStatuses), so the drop's terms load none of the house's other claims (review of office #1601). Where a
 * draft and a pending claim are both live for it, the draft is the first row, by the read's own order (guard-reads.mjs §
 * pgLiveClaimStatuses), which `ownLiveClaim`'s first row does not promise.
 */
async function ownLiveClaimStatus(thing, key, actor) {
  try {
    const { guardedLiveClaimStatuses } = await import("./world2-guards.mjs");
    return (await guardedLiveClaimStatuses(String(thing), { household: key?.household, actor }))?.[0] ?? null;
  } catch { return null; }
}

/**
 * A live claim's record as `setDownAmend` reads a canon one: the fields the
 * live read adds about the CLAIM (its row, its status, its slug and sequence,
 * whether it is put forward) are not lines the author wrote, so they are not
 * carried into the amend.
 */
const LIVE_ONLY = Object.freeze(["slug", "seq", "put_forward", "claim_id", "claim_status", "amend"]);
export function draftRecordOf(live) {
  return Object.fromEntries(Object.entries(live ?? {}).filter(([k]) => !LIVE_ONLY.includes(k)));
}

// ── THE AUTHOR'S HOUSE ANSWERS A STRANGER'S SET-DOWN (POS-138, ruled 10:1x) ──
//
// Keemin, 2026-09-24, on the proposal in PR #180: "I agree with you here." The
// drop act IS the drafted amend; the author's house answers it through
// `declare-stance-on` (`world-stance.mjs § THE SET-DOWN ARM`): welcomed files
// the author's amend (`fileAuthorsAmend`), opposed makes this read answer canon
// with nothing written, and silence leaves it unaccepted.
//
// A stance answers ONE set-down, named by the drop act's id on its payload
// (`set_down.act_id`), so a word spoken about Ana's drop never answers a later
// drop by somebody else. Only a speaker of the author's household counts: the
// door refuses anybody else, and this read ignores anybody else too — a read is
// not allowed to trust that the door was the only writer.

/** The stance payload's own word for which question it answers. */
export const ANSWERS_SET_DOWN = "set-down";
/**
 * The author's house's latest answer to one set-down, or null (silence). PURE.
 *
 * `stances` are stance rows as `world-stance.mjs § stanceRows` returns them
 * (`class`, `actor`, `object`, `payload`, `written_at`, `seq`).
 */
export function setDownAnswer({ stances = [], thing, dropSeq, madeBy, householdOf = null }) {
  if (dropSeq == null) return null;
  let latest = null;
  for (const r of stances ?? []) {
    if (r?.class !== "stance" || String(r.object) !== String(thing)) continue;
    const p = r.payload ?? {};
    if (p.answers !== ANSWERS_SET_DOWN || String(p.set_down?.act_id) !== String(dropSeq)) continue;
    if (p.stance !== "welcomed" && p.stance !== "opposed") continue;
    if (!sameHousehold(madeBy, String(r.actor), householdOf).same) continue;
    const later = !latest || String(r.written_at) > String(latest.written_at)
      || (String(r.written_at) === String(latest.written_at) && Number(r.seq) > Number(latest.seq));
    if (later) latest = r;
  }
  return latest ? { stance: latest.payload.stance, by: String(latest.actor), at: latest.written_at ?? null, seq: latest.seq ?? null } : null;
}

/**
 * THE RECEIPT'S SENTENCE (POS-688). A set-down prints where it was set down at the
 * next settlement (D2), whoever set it down, so the POS-138 amend and its
 * outcomes (filed, draft, unaccepted) are gone from the receipt with the amend.
 * What it says now is whose the thing is: set down by someone outside its
 * owner's house, it is lent, and the owner's house may still ask for it back.
 * `setDown` is `{ by, owner, whose }`; null says the first clause alone.
 */
export function setDownNote(setDown) {
  const lead = "it stands where you stood when you set it down, and the act carries that place";
  if (!setDown) return `${lead}.`;
  // A CLAIM PUT FORWARD AND NOT YET PUBLISHED (POS-990/a): what happened to the claim is the receipt's sentence
  const claim = setDown.claim;
  if (claim?.moved_since) return `${lead}. You have put it somewhere else since, so your ${claim.draft ? "draft" : "claim"} stays where you put it.`;
  // STILL A DRAFT (postmark#3663): no settlement prints it until it is put forward, so the sentence promises none
  if (claim?.draft === true && claim.put_forward !== true)
    return claim.filed === true
      ? `${lead}. It is still your draft, and the draft moved here with it: this is where it publishes once you put it forward.${unreadGround(claim)}`
      : `${lead}. It is still your draft, and the draft could not be moved here (${claim.why}), so it would publish where you left it. To move it yourself, leave it again with amend: true and this place as its at.`;
  if (claim?.filed === true && claim.moved_claim !== undefined)
    return `${lead}. Your claim on it moves with it: ${claim.note ?? "it is re-filed here, in place of the one put forward where it stood, and the next settlement judges it on this ground, which can refuse it."}`;
  if (claim && claim.filed !== true)
    return `${lead}. Your claim on it was put forward where it stood before and could not be re-filed here (${claim.why}), so the next settlement judges it there.`;
  if (setDown.whose === "another household's")
    return `${lead}. It is ${setDown.owner}'s, lent to you: the next settlement prints it here, and ${setDown.owner}'s house may still ask for it back.`;
  return `${lead}; the next settlement prints it here.`;
}

/**
 * POS-625: the walk could not be read where a draft was re-sited, said as that and never as anyone's ground; "" when it was
 * read. One plain sentence: the walk's own reason rides the answer's `ground_forecast.why`, not the sentence.
 */
function unreadGround(claim) {
  return claim?.ground_forecast?.standing === "unread"
    ? " The ground here could not be read just now, so this door cannot yet say whether putting it forward here asks a stake: ask again shortly."
    : "";
}

/** Who owns a thing now (POS-688), and the household map that was judged by, for the set-down that is judged on the owner's ground and the holder that is shut: the record's fold, its maker when it holds nothing on it. Unread, the act waits (POS-1977). */
export async function ownerAndHouses(thing) {
  const [{ holdRecordNow, ownerUnread }, { ownershipOf }] = await Promise.all([import("./world-kinds.mjs"), import("./ownership.mjs")]);
  const rec = await holdRecordNow({ decides: true }).catch(() => null);
  if (!rec?.owners) throw ownerUnread(thing);
  return { owner: ownershipOf(rec.owners, thing).owner, householdOf: rec.houses.look };
}

// POS-637 PR-B: the act, perceived by any creature whose ring holds it (act-watch.mjs § perceived).
/** The mark a thing made in hand was made as (POS-766), or null: not one, or the hold record could not be read. */
async function madeThing(id) {
  try { return (await (await import("./world-kinds.mjs")).holdRecordNow())?.made?.get(String(id)) ?? null; } catch { return null; }
}

/**
 * SETTING DOWN A THING MADE IN HAND (POS-766/e; P2-a..e, the lead's word 2026-10-23).
 * It becomes a sited draft keeping its maker's id, where the dropper stands, and
 * the hold face `set-down` ends the holding. In order, each refusal writing nothing:
 *   · the maker's house only (P2-a): the key must act for its maker;
 *   · a candy is never set down (POS-692). A holder may be set down full (WLD-138; Darko
 *     2026-11-03 "Yes, at settlement", replacing P2-d): what it holds stays held by its id,
 *     and holder and contents appear together at the next settlement;
 *   · the stake, exactly as a published thing's set-down asks it (P2-b,
 *     dropStakeTerms): free on the maker's own ground, else ✦1 from the dropper,
 *     terms first and accept: true;
 *   · the draft, judged and filed by leave-mark itself (P2-c), sited at the
 *     dropper's standpoint with the thing default extent;
 *   · then the set-down act. If that act cannot be written, the draft is
 *     withdrawn again, so the thing is never both in hand and on the ground.
 * After it the made record lets it go (named-making § foldMade): it is a draft
 * like any other, and the draft rules apply (P2-e).
 */
async function setDownMade({ made, args, key, actor }) {
  const nm = await import("./named-making.mjs");
  const id = String(made.id), maker = String(made.by);
  const refuse = (r) => bounce(r.code, r.defect, r.hint);
  if (!key?.handles?.has(maker)) throw refuse(nm.setDownNotByMaker(id, maker));
  const { liveUnitDeps, thingHoldingEntry } = await import("./world-units.mjs");
  const deps = await liveUnitDeps();
  const { lineageOf } = await import("./world-grants.mjs");
  const { classExtendsOf } = await import("./world-classes.mjs");
  if (lineageOf(String(made.kind), classExtendsOf()).includes("candy")) throw refuse(nm.setDownCandy(id, made.kind));
  const stood = await standpointOfActor(actor);
  if (!stood) throw bounce(409, "the record does not place you anywhere",
    `a thing is set down where you stand, and the walk ledger has no position for ${actor}: walk somewhere first. Nothing was changed.`);
  const dropStake = await dropStakeTerms({ thing: id, actor, stood, accept: args.accept === true, owner: maker }, { extentOf: async () => nm.setDownExtentOf(made) });
  if (dropStake?.terms) return dropStake.terms;
  const { leaveMarkViaOffice } = await import("./world.mjs");
  const { WORLD_CLONE } = await import("./world-store.mjs");
  const draft = await leaveMarkViaOffice(WORLD_CLONE, nm.setDownDraftOf(made, { at: stood, free: !dropStake?.stake }), key, { fromHand: true });
  if (draft?.error) return draft;
  let holds = null;
  try {
    await holdTurn(async () => {
      const { units, attachments } = await deps.readRows();
      if (liveHolder(attachments, id) !== String(actor)) throw bounce(409, `you are not holding ${id} any more`, "Nothing was changed.");
      // what it holds, for the words (WLD-138 F3): whole things by their hold rows, counted units by the holder
      const { foldUnits, totalOf } = await import("./world-stacks.mjs");
      holds = nm.holdsWords({ things: holdingsOf(attachments, id).length, units: totalOf(foldUnits(units), id) });
      const { entry } = await thingHoldingEntry(deps, key, actor, attachments, { did: nm.SET_DOWN_FACE, thing: id, holder: null, previous: String(actor), madeBy: maker });
      entry.payload.policy = "detach"; // its place is its draft's: no hold row carries one
      entry.payload.set_down = { at: stood, draft: id };
      entry.effect = `${actor} set ${id} down where they stood, as ${maker}'s draft`;
      await deps.append(entry, {});
    });
  } catch (e) {
    // NEVER IN HAND AND ON THE GROUND AT ONCE: the draft goes back out through the withdraw door
    // (its own pen, whichever files drafts here), and the refusal is the answer
    let undone = null;
    try {
      const w = await (await import("./world.mjs")).withdrawMarkViaOffice(WORLD_CLONE, { mark: id }, key, { undoSetDown: true });
      if (w?.error) undone = w;
    } catch (w) { undone = w; }
    if (undone) {
      // BOTH FAILED: stranded in hand and on the ground. Said loudly, where an operator looks (set-down-strands.mjs)
      const { plainReason } = await import("./fault-words.mjs");
      const { recordStrand } = await import("./set-down-strands.mjs");
      recordStrand({ thing: id, maker, actor, why: plainReason(e, "record", `the set-down act for ${id}`),
        undo: undone instanceof Error ? plainReason(undone, "record", `the withdrawal of ${id}'s draft`) : String(undone.defect ?? "the withdraw door refused") });
    }
    throw e;
  }
  const staked = dropStake?.stake ? await stakeTheDrop({ thing: id, actor, key, n: dropStake.stake }) : null;
  return { did: "set-down", thing: id, at: stood, draft: id, ...(staked ?? {}),
    stands_note: nm.setDownWords({ id, maker, stake: !dropStake?.stake ? "free" : isUnconfirmed(staked?.stake_bounce) ? "unconfirmed" : staked?.stake_bounce ? "bounced" : "staked", holds }),
    leave: draft };
}

export async function callHoldTool(name, args = {}, key = null, { verb = null } = {}) { return perceived(() => holdAct(name, args, key, verb)); }
async function holdAct(name, args = {}, key = null, verb = null) {
  if (name === "world_hold") { const fz = worldFreezeBounce(); if (fz) return fz; }
  const actor = actingHandle(args, key);
  // IT TAKES NOTHING (a creature that tempts; encounter-verbs.mjs § givenToATempter): a give to the one
  // who speaks for it, from inside its ring while it is out, is answered and counted, and nothing moves
  if (name === "world_hold" && args.to && verb !== "drop" && verb !== "take") {
    const taken = await (await import("./encounter-verbs.mjs")).givenToATempter(args, key, actor).catch(() => null);
    if (taken) return taken;
  }
  // ⚑ THE READ ASKS FOR A READ HANDLE, AND ONLY THE WRITE ASKS FOR A WRITE ONE
  // (#2599, carried in the same commit that woke `GET /world/holdings`).
  //
  // This function opened the dynamic store in WRITE mode before it branched, so
  // `world_holdings` — a pure read, and the shadow of the other three verbs —
  // held a write-mode handle for the whole call. DEC-4 forbids a read worker to
  // hold one, and the only reason nobody had met the contradiction is that the
  // REST route into here was dead: waking it would have made this the sixth
  // write-mode reader. So the mode follows the verb.
  //
  // ⚑ NULL IS THE ANSWER, NOT A FAULT. `openDynamicReadOnly` answers null on an
  // absent store, and its own docblock rules what that means: "an absent journal
  // means NOTHING HAS BEEN JOURNALLED, which is a fact a reader can state …
  // every caller treats null as EMPTY — which is byte-for-byte the answer the
  // write-mode default produced, minus the write." So the read's ANSWER is
  // unchanged on every store, present or absent; what changed is that it no
  // longer creates one to find out.
  // THE HOLDING EDGE IS THE HOLD ACTS, OR THERE IS NONE (POS-269). Where the
  // hold lane is flipped under the guards this door opens no sqlite handle at
  // all: the holder check and the holdings read come from the record. Anywhere
  // else there used to be dynamic.db's attachments table, and it is retired, so
  // the door refuses by name rather than holding things nowhere. THROWN, as
  // every other refusal here is: a returned one reached REST as a 200.
  if (!holdEdgeOnActs())
    throw bounce(503, "holding things needs the hold lane's record, and this office does not keep it",
      "the hold lane's pen must be flipped (W2_PEN has hold) with the guards on (W2_GUARDS=1); dynamic.db, which used to hold the edge, is retired (POS-269)");
  try {
    if (name === "world_holdings") {
      // B1: give/drop/take's own holder fold, read from `acts` under W2_GUARDS=1.
      // This read is the SHADOW of those three verbs — one answer, one source.
      const { guardedAttachments } = await import("./world2-guards.mjs");
      const rows = await guardedAttachments();
      const held = holdingsOf(rows, actor);
      // ── THE HOLDINGS BOUND (2026-08-25) ─────────────────────────────
      //
      // Small today — wright holds nothing, and the whole answer is 52 bytes —
      // and this read is the shadow of give/drop/take, so it rides three of the
      // world's actions. Things are the newest thing in the world and nothing
      // caps how many one resident can pick up, so the shape lands before it is
      // needed rather than after.
      //
      // `count` was already here and already the true number; what it lacked
      // was a bound to be a count AGAINST. Count first, slice after.
      const n = Math.min(Math.max(wholeNumber(args.limit) || HOLDINGS_PAGE, 1), 200);
      const start = Math.max(wholeNumber(args.offset) || 0, 0);
      const page = held.slice(start, start + n);
      const next = start + page.length;
      // A THING THAT HAS LEFT THE WORLD, KEPT (POS-1805): its name and last words, and the mark that says it's gone
      const gone = await (await import("./held-view.mjs")).goneInHands(page, actor, key);
      return {
        handle: actor,
        count: held.length,
        shown: page.length,
        limit: n, offset: start,
        complete: next >= held.length,
        ...(next < held.length
          ? { next_offset: next,
              more_note: `${held.length - next} more thing${held.length - next === 1 ? "" : "s"} in your hands — call again with offset: ${next}` }
          : {}),
        holding: page.map((id) => ({ thing: id, made_by: id.split("/")[0], ...(gone.get(id) ?? {}) })),
        ...(gone.size ? { left_the_world_note: (await import("./left-the-world.mjs")).goneNote([...gone].map(([id, r]) => ({ id, ...r }))) } : {}),
        // THE COUNTED HOLDING (WLD-27): one edge per label, and what it shows.
        ...((await import("./chests-candy.mjs")).chestsCandyOn() ? { units: await unitsHeldBy(actor) } : {}),
        // BY KIND (LOGOS v2, O2; review-610 S1): live whatever WORLD_CHESTS_CANDY says — the kind doors are not #499's
        ...(await (async () => {
          const kinds = await (await import("./world-kinds.mjs")).kindsHeldBy(actor);
          // BOTH NUMBERS (POS-679 D): the slots used of 24, and the things in all, holders' contents counted
          return { kinds, ...(kinds?.hands ? { hands: kinds.hands } : {}) };
        })()),
      };
    }
    // ── TWO INPUTS THIS DOOR DOES NOT YET COMPUTE ──────────────────────────
    //
    // Both are `null` on purpose, and both are named in PLAN-things.md §8 (retired
    // from the root 2026-09-01; git history + Starstory day docs) rather than
    // left to be discovered by whoever next reads `declareHolding`'s signature
    // and assumes the door fills it.
    //
    // `roster` — the RESIDENT roster (who may receive a give). Unchecked here, so
    // a give to a handle that is not a resident is currently recorded. It cannot
    // forge anything: `declared_by` is the actor, and the thing does not move
    // twice.
    //
    // `groundOwner` — WHOSE GROUND THE THING IS STANDING ON, which is what the
    // take rule answers to. `declareHolding` implements and tests that rule in
    // full; this door cannot supply its input yet, because resolving it means
    // taking the thing's position and walking `placementParent` to the owning
    // mark and its `consent:` word — and `placementParent` is the expensive call
    // the spatial-index work exists to fix (C4-coupled). That coupling is WHY
    // this defers rather than being a thing anyone forgot.
    //
    // ⚠ THE HONEST CONSEQUENCE, said here as well as at the door: with this null,
    // NO take is checked against any ground's word at runtime. Ratified law is
    // implemented and unreachable. The tool description says so in as many words
    // — a door that promised enforcement it does not perform would be the exact
    // schema-vs-runtime defect this branch flagged on `leave_mark`'s `tier:`, and
    // it is not better for being mine.
    // ── A THING THAT HAS LEFT THE WORLD, IN YOUR HANDS (POS-1805) ────────────
    // Kept, or let go (below), and nothing else. Asked before every route, so no door answers for it in its own words. A
    // `take` of one is refused by name: read as the faces read it, a take of what you hold is a drop, and this drop is for good.
    const gone = args.thing != null ? await (await import("./held-view.mjs")).goneThing(args.thing, key) : null;
    const goneMine = gone?.holder === String(actor);
    if (goneMine) {
      const asked = String(args.act ?? "") === "consume" ? "eat" : args.to != null ? "give" : verb === "take" ? "take" : null;
      if (asked) {
        const r = (await import("./left-the-world.mjs")).goneRefusal(asked, args.thing, gone);
        throw bounce(r.code, r.defect, r.hint);
      }
    }
    // ── BY KIND (LOGOS v2, lane O2) — the kind door, the same lane and queue ──
    // Every count that names no `label:` is a kind's: take, give and refill by
    // kind (world-kinds.mjs). A `label:` is #499's door, below.
    {
      const { kindRouteOf, callKinds } = await import("./world-kinds.mjs");
      // A THING MADE IN HAND (POS-766): eating it is the kind door's consume { thing }, and
      // setting it down is part 2 of its change (POS-766/e), refused by name until it lands
      const made = args.thing != null ? await madeThing(String(args.thing)) : null;
      if (made && String(args.act ?? "") === "consume")
        return await callKinds("consume", args, key, actor, await (await import("./world-units.mjs")).liveUnitDeps());
      if (made && args.act == null && args.to == null && args.from == null && verb !== "take") {
        const { guardedAttachments: rowsNow } = await import("./world2-guards.mjs");
        if (liveHolder(await rowsNow(), String(args.thing)) === String(actor)) return await setDownMade({ made, args, key, actor });
      }
      const route = kindRouteOf(args, verb);
      if (route) return await callKinds(route, args, key, actor, await (await import("./world-units.mjs")).liveUnitDeps());
    }
    // ── COUNTED UNITS (WLD-27) — their own door, the same lane and queue ─────
    if (args.thing == null && args.to == null && args.from == null && args.label == null && args.count == null && args.act == null)
      throw bounce(422, "which thing?", "a thing's mark id, <by>/<slug> — or label:/count:/from: for counted units");
    {
      const { unitRouteOf, callUnits, liveUnitDeps } = await import("./world-units.mjs");
      let thingMark = null;
      if (args.thing != null && args.to == null && args.act == null) {
        try { thingMark = (await (await import("./world.mjs")).worldMarkById(String(args.thing))).mark; } catch { thingMark = null; }
      }
      const route = unitRouteOf(args, { thingMark });
      if (route) return await callUnits(route, args, key, actor, await liveUnitDeps());
    }
    const dials = thingDials();
    // ── LANE TWO OF THE PEN FLIP (W2_PEN=hold; runbook C2, 2026-09-03) ────────
    // The record is Postgres `acts`, committed and awaited. Unreachable
    // Postgres = the ruled refusal, and nothing was written — the thing is
    // exactly where it was.
    // ── THE REACH, AT THE DOOR, FOR BOTH PENS ─────────────────────────
    //
    // ⛔ IT WAS INSIDE `declareHoldingFlipped` FOR ONE COMMIT, and the suite
    // caught it: that function is documented as provable "on a hand-built store
    // with no world db and no Postgres", its whole `deps` parameter exists for
    // that, and a reach check inside it handed all three pen-ordering tests a
    // world engine, a clone and a walk ledger they have no business having.
    // Exactly the mistake this file's header warns about twice, made a third
    // time by me. The law belongs at the door, where the world already is.
    //
    // ON THE ORDERING, and why hoisting it above the flip branch is safe. B1
    // requires the HOLDER check to sit inside the write transaction, and it
    // still does — `declareHoldingFlipped` re-reads the rows after
    // `BEGIN IMMEDIATE` and `declareHolding` adjudicates ownership there. What
    // is read here is GEOMETRY, and the only thing a stale face can do is send
    // the wrong clause to a call the transaction then refuses on ownership
    // anyway. The one crossing case — a `drop` at check time that is a `take`
    // by commit time — means the actor dropped it in between, so they are
    // standing exactly where it now lies, and the reach it skipped would have
    // passed.
    const { guardedAttachments: guardRows } = await import("./world2-guards.mjs");
    const preRows = await guardRows();
    const preHolder = liveHolder(preRows, String(args.thing));
    // A THING A HOLDER HOLDS (WLD-27; LOGOS v2, O2): naming it takes that mark out
    // of its holder — the kind door's, whose holder is any thing with holder: true.
    if (preHolder != null && String(preHolder).includes("/") && args.to == null) {
      const { callKinds } = await import("./world-kinds.mjs");
      const { liveUnitDeps } = await import("./world-units.mjs");
      return await callKinds("thing-from-holder", { ...args, from: String(preHolder) }, key, actor, await liveUnitDeps());
    }
    refuseGiveOfUnheld({ thing: args.thing, to: args.to ?? null, actor, holder: preHolder });
    refuseTakeOfHeld({ thing: args.thing, verb, actor, holder: preHolder });
    const face = faceOf(preHolder, args.to ?? null);
    const reached = await refuseOutOfReach({ thing: args.thing, to: args.to ?? null, actor, act: face, holder: preHolder, key });
    // The thing's own mark, read once; null when canon does not hold it or could not be read.
    let m = null;
    try { m = (await (await import("./world.mjs")).worldMarkById(String(args.thing))).mark ?? null; } catch { m = null; }
    // A FIXED CHEST IS NOT CARRIED (WLD-27): a bowl stands where it was set.
    if (face === "take") {
      // A CLASSLESS SITED PIECE IS A FIXED BUILD, NOT A THING (POS-1143; Darko, picker POS-1143/a: "No, fixed stays fixed"; Wright: "the smallest change:
      // the take executor refuses a classless `sited` mark"). The reads already leave it out: usable-verbs.mjs offers take only on a mark whose class
      // lineage holds `thing`, and a classless one names no class (world-grants § markClassOf: null for a plain sited mark). The executor had no such
      // kind veto, so an explicit take of another household's fixed build went through. The same resolver, so the two cannot mean different things by
      // "classless"; only the sited kind, only the take, before any holding act is written. Classed things (portable or not) and other kinds are untouched.
      if (m && kindFieldOf(m) === "sited" && markClassOf(m) == null)
        throw bounce(409, `${args.thing} is a fixed piece, not a thing`, "a sited mark with no class is part of what its maker built, so it stays where it stands and stays theirs: it is not taken. Nothing was recorded.");
      // A DOOR IS NOT PICKED UP (POS-1364; Darko, POS-1364/b: "Yes, the Office refusal"; Wright: "the Office's pick-up act refuses to take a door
      // whole, whatever its record says, read by declared class (a door subclass included) and naming no id"). LOGOS gives carrying to a thing
      // (`portable` is thing's sovereign property, default true) and declares none on door, a sibling of thing under sited; the World's own
      // lint holds only a thing (mark-lint § carriable). This executor read a door's absent `portable` as the thing default and took it whole. The veto
      // is by the declared class's lineage, before the `portable` read, so no record can say otherwise; it takes no holder's contents (that is the
      // `from:` route, untouched) and a classless or classed non-door mark is as it was.
      if (m && markClassOf(m) != null && lineageOf(markClassOf(m), classExtendsOf()).includes("door"))
        throw bounce(409, `${args.thing} is a door, not a thing`, "a door is part of what its maker built, so it stays where it stands: it is not picked up or carried; if it holds things, take from it instead: world { do: \"take\", args: { from: \"" + args.thing + "\" } }. Nothing was recorded.");
      // FROM THE thing/portable PROPERTY (sovereign, default true), for any thing (LOGOS v2, O2; review-610 B2)
      if (m && !(await import("./kind-holding.mjs")).portableMark(m, classProperty))
        throw bounce(409, `${args.thing} is fixed where it stands`, "its maker made it portable: false, so it is not carried; if it holds things, take from it instead: world { do: \"take\", args: { from: \"" + args.thing + "\" } }. Nothing was recorded.");
    }

    // The hold lane is flipped here — the door refused above if it was not —
    // so there is one pen: the holding act, awaited. (The unflipped pen, which
    // wrote dynamic.db's edge and mirrored the act fire-and-forget, went with
    // dynamic.db, POS-269.)
    // A CLASS TAKEN BY THE TOWN'S OWN ACT (WLD-7): a thing of it, or carrying anything
    // of it, is not given, taken or set down until it is returned. What it is and what
    // it carries are read here; whether that class is taken is asked inside the hold
    // turn, of the law published at that moment (declareHoldingFlipped § classGuard).
    // What it carries is read only while some class is taken: on every other day it
    // costs nothing.
    const units = await import("./world-units.mjs");
    const { lawSnapshot } = await import("./law-snapshot.mjs");
    let carried = () => [units.markClassFor(m)];
    if (units.classViewOf(lawSnapshot()).stolenAny()) {
      const deps = await units.liveUnitDeps();
      const { units: unitRows, attachments } = await deps.readRows();
      const { foldUnits } = await import("./world-stacks.mjs");
      carried = await units.carriedClasses({ thing: String(args.thing), mark: m, fold: foldUnits(unitRows), attachments, markById: deps.markById });
    }
    const classGuard = () => {
      const now = units.classViewOf(lawSnapshot());
      for (const k of carried(now)) { const refused = (units.stolenQuestion)(k, now); if (refused) return refused; }
      return null;
    };
    {
      const stood = await standpointOfActor(actor);
      // A THING THAT HAS LEFT THE WORLD IS LET GO, NEVER SET DOWN (town #5753): no settlement prints a mark that is not
      // there, so there is no ground to judge and nothing for a stamp to stand behind. The holding ends, free.
      if (face === "drop" && goneMine)
        return await declareHoldingFlipped({ db: null, thing: args.thing, actor, dials, key, classGuard, gone });
      // a set-down off the OWNER's ground stakes 1✦: its terms, or its refusal, before anything is written (D4 step 3; D-O2)
      const { owner, householdOf } = face === "drop" ? await ownerAndHouses(args.thing) : { owner: null, householdOf: null };
      const madeBy = String(args.thing).split("/")[0];
      // postmark#5740: is it the dropper's house's own draft? Asked by the terms only where a stamp is asked, since accepting it
      // puts a draft forward. Canon's record first (a published thing is no draft), then the claim's status, read for this
      // one thing (the refile's scope, without loading the house's other claims; a live draft read first, ahead of a pending claim).
      const draftOf = async () => {
        if (m) return false;
        const live = await ownLiveClaimStatus(args.thing, key, actor);
        if (live) return live.claim_status === "draft";
        const house = sameHousehold(madeBy, String(actor), householdOf);
        return house.how === "household" && !house.same ? false : null; // another house's: never this house's draft; else unread
      };
      const dropStake = face === "drop" ? await dropStakeTerms({ thing: args.thing, actor, stood, accept: args.accept === true, owner, householdOf }, { draftOf }) : null;
      if (dropStake?.terms) return dropStake.terms;
      const out = await declareHoldingFlipped({ db: null, thing: args.thing, to: args.to ?? null, actor, dials, key, reached, stood, carry: carryForThings, classGuard });
      if (out?.did !== "drop") return out;
      const staked = dropStake?.stake ? await stakeTheDrop({ thing: args.thing, actor, key, n: dropStake.stake }) : null;
      // NO AMEND (POS-688, E8): the settlement prints a set-down where it was made (D2),
      // so the printout is the one writer of a held thing's place. The POS-138 amend
      // at the door (`fileSetDownAmend`) was a second writer of the same place.
      const house = sameHousehold(String(owner), String(actor), householdOf);
      // THE PENDING CLAIM MOVES WITH IT (POS-990/a, Darko 2026-11-13: "Moves with it"). A thing its own household put
      // forward and has not seen published has no standing row for the printout to move, so the printout would leave
      // the claim to be judged, and locked, where it was put forward. The claim itself is re-filed here instead, with
      // the stamps behind it, and the next settlement judges it on this ground. Canon's own record first: a published
      // thing is the printout's, as above.
      const claim = !m && sameHousehold(madeBy, String(actor), householdOf).same
        ? await refileSetDownClaim({ thing: String(args.thing), stood, key, actor: String(actor), actId: out.seq ?? null, writtenAt: out.at ?? null })
        : null;
      const setDown = { by: String(actor), made_by: madeBy, owner: String(owner),
        at: stood ?? null, whose: house.same ? "your house's" : "another household's", ...(claim ? { claim } : {}) };
      return { ...out, ...(staked ?? {}), stands_note: setDownNote(setDown), set_down: setDown };
    }
  } finally { /* no handle is opened: the record is read through the guards */ }
}

// THE HOLDING GAP, CLOSED (2026-08-28) and then gone: `mirrorHoldingAct`
// copied an unflipped hold into `acts` fire-and-forget beside dynamic.db's
// edge. With the edge retired (POS-269) there is only the flipped pen, which
// writes the act and awaits it.

/** ONE ROW SHAPE for a holding act, whichever pen records it — the mirror
 * (unflipped) and the flipped pen must describe the same act the same way, or
 * the two eras of `acts` disagree about what a give looks like. */
export function holdingEntry(did, { crossing, at, witnesses, cls, household }) {
  return {
    crossing,
    actor: did.declared_by,
    action: did.did,                 // give | drop | take — the face, as the resident named it
    object: did.thing,
    at, witnesses, cls,
    household,
    payload: {
      thing: did.thing,
      holder: did.holder ?? null,
      previous_holder: did.previous_holder ?? null,
      made_by: did.made_by,
      policy: did.policy,
      // a take out of an open holder its owner put it in: the taker owns it (POS-688; ownership.mjs § takeOwns)
      ...(did.owns === true ? { owns: true } : {}),
    },
    effect: did.did === "drop"
      ? "it stands on the ground where the holder set it down; the edge they authored is nullified"
      : `${did.holder} holds it now — authorship did not move, and where it stands is derived from whoever is holding it`,
    writtenAt: did.at,               // the declaration's own stamp, strictly ordered by the door
  };
}

// ── THE FLIPPED HOLD (W2_PEN=hold) ───────────────────────────────────────────
//
// R2's ordering. Where the holder check reads `acts` too (W2_GUARDS=1, prod),
// the holding act IS the edge (POS-269): the door writes nothing to dynamic.db,
// and `declareHolding` is called with `writeEdge: false`, so it only
// adjudicates. Where the guards still read sqlite, the edge is still written
// there, inside a `BEGIN IMMEDIATE` that commits only after the pen has, as
// before. The three outcomes, each with one truth:
//
//   the door refuses (403/409/422)  → nothing written
//   the pen is unreachable          → 503, the ruled sentence, nothing written
//   the pen commits                 → acts holds the record
//
// WHAT SERIALIZES IT. This used to be a sqlite `BEGIN IMMEDIATE` held across
// the pen's round trip: the file's write lock was the thing that kept a second
// hold from reading the holder between this one's check and its commit, and it
// was also a "database is locked" waiting to happen on every give/drop/take.
// Only this process's main thread writes holding acts (a read worker refuses
// every unsafe door), so an in-process queue gives the same guarantee with no
// file under it: `holdingQueue` runs one flipped hold at a time, the check read
// inside it. There is no sqlite arm (POS-269): the hold acts are the edge, and
// off the hold lane this refuses as the door does. `deps` exist so the
// ordering can be proven with no world db and no Postgres; the door injects the
// real ones.
export async function declareHoldingFlipped({ db, thing, to = null, actor, dials = {}, key = null, deps = {}, reached = null, stood = null, carry = null, classGuard = null, gone = null }) {
  // THE QUEUE IS ONE THREAD'S. `holdingQueue` serializes the holder check
  // against the commit only among the holds THIS thread runs; a hold written
  // from a read worker would run beside the main thread's with no lock between
  // them. The router never hands a POST to a worker (read-workers.mjs §
  // workerTakes / mcpWorkerTakes), and this refusal is the second wall, so a
  // future routing change fails loudly here rather than racing quietly.
  if (IN_READ_WORKER) throw new Error("a hold is written on the main thread only — the holding queue serializes one thread, and this is a read worker");
  const journal = await import("./world-journal.mjs");
  const appendActFlipped = deps.appendActFlipped ?? journal.appendActFlipped;
  const CLASS_HOLDING = journal.CLASS_HOLDING;
  const witnessStamp = deps.witnessStamp ?? (await import("./world.mjs")).witnessStamp;
  const resolvedWorldHousehold = deps.resolvedWorldHousehold ?? (await import("./world-branches.mjs")).resolvedWorldHousehold;
  const currentCrossing = deps.currentCrossing ?? (await import("./crossings.mjs")).currentCrossing;

  const { guardedAttachments } = await import("./world2-guards.mjs");
  const onActs = deps.onActs ?? holdEdgeOnActs();

  if (!onActs)
    throw bounce(503, "holding things needs the hold lane's record, and this office does not keep it",
      "the hold lane's pen must be flipped (W2_PEN has hold) with the guards on (W2_GUARDS=1); dynamic.db, which used to hold the edge, is retired (POS-269)");

  const turn = holdingQueue.then(() => holdOnce());
  holdingQueue = turn.catch(() => {});
  return turn;

  async function holdOnce() {
  try {
    // ── B1: THE HOLDER CHECK, INSIDE THE TRANSACTION SHAPE ─────────────────
    // Read INSIDE the queue's turn, never before it. No other flipped hold runs
    // until this one has committed or refused, so the state this guard
    // adjudicates against is the state the act commits against; a read taken
    // before the turn would open exactly the window where another hand passes
    // the thing on between the check and the write, and "current state before
    // history" (the three faces above) would be answering about a past. The
    // rows come from `acts`, both eras, latest-wins.
    const rows = await guardedAttachments();
    // The reach was already asked at the door, above the flip branch, and its
    // answer rides in as `reached`. It is NOT re-asked here: this function's
    // contract is that it can be driven on a hand-built store with no world db
    // and no Postgres, and a world read inside the transaction would take that
    // away from the three tests that exist to prove the pen's ordering.
    const did = declareHolding({ db, thing, to, actor, roster: null, groundOwner: null, dials, rows, writeEdge: false }); // throws the door's own bounce on refusal
    // THE CARRY CAP (WLD-27), asked of whoever ends up holding it, inside the
    // turn so two holds cannot both pass a cap only one of them fits. Absent
    // (`carry: null`) for a caller that measures no load.
    if (carry && (did.did === "take" || did.did === "give")) await carry({ who: did.holder, attachments: rows, thing: String(thing), actor });
    const { at, witnesses } = await witnessStamp(did.declared_by);
    // LET GO, NOT SET DOWN (town #5753, POS-1805; `gone` is held-view.mjs § goneThing's answer): the act names no place. With one,
    // a thing its maker later brings back would be printed where this holder stood (hold-through.mjs § holdPrintout), not where its maker puts it.
    const words = gone && did.did === "drop" ? await import("./left-the-world.mjs") : null;
    // A CLASS TAKEN BY THE TOWN'S OWN ACT (WLD-7): the door's own question, handed in so
    // this function still runs on a hand-built store. Asked after every refusal above and
    // with no await between it and the append: this read is the linearisation point.
    const refused = classGuard ? classGuard(did) : null;
    if (refused) throw refused;
    const entry = holdingEntry(did, { crossing: currentCrossing(), at: words ? null : at, witnesses, cls: CLASS_HOLDING, household: resolvedWorldHousehold(key) });
    if (words) entry.effect = words.letGoWords(did.declared_by, did.thing, gone);
    const row = await appendActFlipped(db, entry);
    // Which store is the RECORD for this act — said in the answer, as the stance
    // door says it (the journal row behind it is the reverse-mirror copy).
    // `seq` IS THE ACT'S ID (G1): `appendActFlipped` answers `seq: null` and
    // `actId`, and every other flipped door answers with the id. This one read
    // `row.seq` and so answered null on every act since G1 — found by POS-138,
    // which needs the drop act's id to attribute the amend to.
    // it was let go and stands nowhere, so the receipt says that in place of the propagation's "set down"
    if (words) return { ...did, [gone.left_the_world ? "left_the_world" : "not_in_the_world"]: true, note: words.letGoNote(entry.effect, did.thing, gone), log: "acts", seq: row.actId ?? row.seq ?? null };
    return { ...dressReceipt(did, { reached, stood }), log: "acts", seq: row.actId ?? row.seq ?? null };
  } catch (err) {
    if (err?.name === "PenUnreachableError")
      throw bounce(503, err.message,
        "this lane's pen is the office's record (W2_PEN=hold); when it cannot be reached the door refuses rather than writing anywhere else — the thing is exactly where it was, and your act is safe to make again");
    throw err;
  }
  }
}

// One flipped hold at a time, in this process (see THE FLIPPED HOLD above).
// A turn that refuses or throws still hands the queue on.
let holdingQueue = Promise.resolve();

/**
 * ONE TURN OF THE HOLDING QUEUE, for a door that is not `declareHoldingFlipped`
 * (WLD-27's counted units, world-units.mjs). Units and things are one hold
 * lane, so they serialize on one queue: a give of a thing and a take of units
 * that both read the carrier's load cannot both pass a cap only one of them fits.
 */
export function holdTurn(fn) {
  if (IN_READ_WORKER) throw new Error("a hold is written on the main thread only — the holding queue serializes one thread, and this is a read worker");
  const turn = holdingQueue.then(() => fn());
  holdingQueue = turn.catch(() => {});
  return turn;
}

/**
 * THE CARRY CAP FOR A THING TAKEN OR GIVEN (WLD-27): every thing held whole is
 * one slot — a portable chest included, whatever it holds — and every counted
 * unit is one. The cap is the thing class's declared `carry_cap`, read here.
 */
async function carryForThings({ who, attachments, thing = null, actor = null }) {
  // ONE HOLDER IN A RESIDENT'S HANDS (Darko, 2026-10-17 23:29): a holder taken or given to a resident who carries one is refused
  if (thing != null) {
    const [{ refuseSecondHolder }, { classViewOf }, { lawSnapshot }, world] = await Promise.all([
      import("./kind-holding.mjs"), import("./world-units.mjs"), import("./law-snapshot.mjs"), import("./world.mjs")]);
    await refuseSecondHolder({ who, actor: actor ?? who, adding: [thing], held: holdingsOf(attachments, who), view: classViewOf(lawSnapshot()),
      markById: async (id) => (await world.worldMarkById(String(id))).mark, nothing: "Nothing was recorded." });
  }
  // the resident's own capacity (constitution, 24), property first; the thing class's older carry_cap second (G4)
  const cap = holdingOf({ className: "resident", classProperty, legacy: { capacity: thingDials()?.carry_cap } }).capacity;
  if (!Number.isInteger(cap)) return;
  const [{ storeHoldingRows }, { foldUnits, totalOf, isUnitRow, refuseOverCarry }] = await Promise.all([import("./world2-guards.mjs"), import("./world-stacks.mjs")]);
  const { inFlightFor } = await import("./world-units.mjs");
  const { officeRead } = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.worldHold);
  const dropsOut = async (h) => officeRead(async (c) => (await import("./drop-recovery.mjs")).dropsStillOut(c, h), { by: "dropsOut" });
  const inFlight = await inFlightFor(who, { dropsOut });   // BEFORE the held rows (world-units.mjs § inFlightFor)
  const units = totalOf(foldUnits((await storeHoldingRows()).filter(isUnitRow)), who) + inFlight;
  const left = await (await import("./held-view.mjs")).leftTheWorldNow();
  refuseOverCarry({ who, units, things: slotsOf(attachments, who, left), adding: 1, cap });
}

/** The counted holding, for the holdings read: one edge per label and what it shows. */
async function unitsHeldBy(handle) {
  try {
    const [{ storeHoldingRows }, { foldUnits, isUnitRow }, { classViewOf, holdsBlock }, { lawSnapshot }] = await Promise.all([
      import("./world2-guards.mjs"), import("./world-stacks.mjs"), import("./world-units.mjs"), import("./law-snapshot.mjs")]);
    return holdsBlock(foldUnits((await storeHoldingRows()).filter(isUnitRow)), handle, classViewOf(lawSnapshot()));
  } catch (e) {
    return { unreadable: `the counted holding could not be read (${plainReason(e, "record", "the counted holding")})` };
  }
}
