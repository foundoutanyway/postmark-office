// ownership.mjs — MAKER AND OWNER; THE THREE WORDS (POS-688, ruled by Darko
// 2026-10-19 16:39–16:45, and D-O1..D-O6 as recommended at 17:14).
//
// "Maker is fixed forever. Owner (the one with the say) starts as the maker,
// and ownership passes only by the owner's own act: give; putting it in an open
// holder (the candy bowl: whoever takes from it owns it); saying welcomed on
// someone's take ('keep it'), which is final." Borrowing is just taking: a take
// moves the holding, never the ownership.
//
// "The owner's word on their thing, while someone outside the house holds it or
// has set it down, works like a mark stance: silence or neutral = borrowed;
// welcomed = yours, and final; opposed = bring it back." Neutral and opposed are
// revisable forever, the latest wins, and opposed returns it at the next
// settlement (world2/tools/hold-through.mjs § the return).
//
// POS-1316 (Darko, 2026-12-01, WLD-268): "welcoming set-down confers no ownership." The WRITER no longer writes a welcomed that answers
// a set-down (world-stance.mjs § answerWord); this fold still honours the ones already written, so those gifts stay given, and a welcomed
// on a take still gives for good. A transfer that leaves the thing standing where it was set down also leaves a seed (§ THE TRANSFER'S
// WELCOME, below).
//
// ── ONE RULE, FOLDED FROM THE RECORD ────────────────────────────────────────
//
// Nothing new is stored. The owner is a fold over `acts`: the holding acts
// (class holding: take, give, drop) and the owner's words (class stance, with
// `payload.act` naming the take or set-down it answers). This file is that fold,
// PURE, and every reader calls it: the office's kept hold record
// (world-kinds.mjs § holdRecordNow), the stance door for one thing
// (world-stance.mjs § the word arm), and the clearing (hold-through.mjs).
//
// THE GRAIN IS THE HOUSEHOLD, as everywhere in the town: "the owner's own act"
// is any act by the owner's household (one human, their residents), and the
// word is spoken by the owner's house. `houseOf(handle)` is handed in, sync.
//
// AN OUTING is the thing's time outside the owner's house: it opens at the first
// take or set-down by someone outside the house, collects every take and
// set-down while it lasts, and closes when the thing comes back (taken, given or
// returned to the owner's house) or changes owner. A word answers one act of the
// current outing; the latest word across the outing is the owner's word. A word
// from an earlier outing never reaches a later one.

/** The record's field for the owner, when not the maker (world mark-kind.mjs § OWNED_BY: one name). */
export const OWNED_BY = "owned_by";

/** The acts a word answers, as the stance payload names them. */
export const ANSWERS_TAKE = "take";
export const ANSWERS_SET_DOWN = "set-down";

/** Who owns this record, as printed, or null when its maker does. */
export const ownedBy = (m) => {
  const v = m?.[OWNED_BY];
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

const isMarkId = (v) => typeof v === "string" && v.includes("/");
const numOf = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
/** A thing's maker: the record's `by`, which is the id's first segment. */
export const makerOf = (thing) => String(thing).split("/")[0];

/** The act a word answers: `payload.act` (`{ act_id, by }`), or null for any other stance. */
export function answeredAct(payload) {
  const p = payload ?? {};
  if (p.answers !== ANSWERS_TAKE && p.answers !== ANSWERS_SET_DOWN) return null;
  const id = p.act?.act_id;
  return id == null ? null : { act_id: String(id), by: p.act?.by ?? null, kind: p.answers };
}

/**
 * The events the fold reads, in the record's order (act id). `holding` are hold
 * rows as guard-reads § holdingRowOf gives them (`seq`, `actor`, `action`,
 * `object`, `payload`); `stances` are stance acts (`seq` or `id`, `actor`,
 * `object`, `payload`). Counted units (`units:*`) and frozen-era rows are not a
 * thing's ownership and are left out.
 */
export function ownershipEvents(holding = [], stances = []) {
  const out = [];
  for (const r of holding) {
    // a MAKE (POS-766) is its maker's give from nowhere: into a holder, the put-in is the maker's own
    if (!["take", "give", "drop", "make"].includes(r?.action)) continue;
    const thing = r.object ?? r.payload?.thing;
    const seq = numOf(r.seq ?? r.id);
    if (!isMarkId(thing) || seq == null) continue;
    // `household` and `at` are what the act's own row recorded when it was written (guard-reads § holdingRowOf): the household the actor
    // stood in THEN, and the instant. A transfer's context is read from these and never from today's registry (§ THE TRANSFER'S WELCOME).
    out.push({ seq, kind: "hold", thing: String(thing), actor: r.actor == null ? null : String(r.actor), action: r.action, payload: r.payload ?? {},
      household: r.household ?? null, at: r.written_at ?? null });
  }
  for (const s of stances) {
    const act = answeredAct(s?.payload);
    const seq = numOf(s?.seq ?? s?.id);
    if (!act || seq == null || !isMarkId(s.object)) continue;
    // `at` is the word's own instant (the acts row's `at`, or a reader's `written_at`): the version a transfer's welcome was given on is
    // the one that stood then (§ THE TRANSFER'S WELCOME). `household` is the one the word was spoken from, as the row recorded it.
    out.push({ seq, kind: "word", thing: String(s.object), actor: String(s.actor), stance: s.payload.stance, act, at: s.at ?? s.written_at ?? null,
      household: s.household ?? null });
  }
  return out.sort((a, b) => a.seq - b.seq);
}

const fresh = (thing) => ({ owner: makerOf(thing), outing: null, putIn: null, seed: null });
const copyOf = (st) => ({ owner: st.owner, putIn: st.putIn, seed: st.seed ?? null, outing: st.outing ? { acts: [...st.outing.acts], word: st.outing.word } : null });

// ── THE TRANSFER'S WELCOME (POS-1316; WLD-268 rule 3, Darko 2026-12-01) ─────
//
// "Whenever a thing's ownership passes to another household while it stands on the giving household's ground, it is taken as
// welcomed on that ground, with no second word." The fold names the transfer and nothing more: a SEED, `{ from, to, word, act, drop,
// at }`: the giving owner's handle, the household it passed to, the word's own seq and instant (the version that stood then), and the
// set-down it left the thing standing on. The fold has no geometry, so which ground that is, and whether it is the giving household's,
// is the reader's (src/ground-welcome.mjs), asked of the world it reads.
//
// WHICH HOUSEHOLD GAVE IS THE RECORD'S, never today's registry (Wright's settlement, 2026-12-02: "a transfer whose event-time context
// cannot be proved ... is never filled in from today's parent chain, and it grants no welcome until repaired"). The seed carries the
// giving and the receiving household as the word's and the answered act's own rows recorded them; the fold's `houseOf` still decides who
// OWNS a thing (old ownership is unchanged), and nothing else.
//
// WHICH TRANSFERS STAND ON GROUND. An owner's give needs the thing in hand (world-hold.mjs § refuseGiveOfUnheld), a take out of an open
// holder puts it into the taker's hands, and a welcomed on a take answers a thing that is in hand: none of those leaves a thing placed.
// What does is an owner's welcomed answering a thing whose latest outing act is a SET-DOWN: the old set-down gift, and a welcomed on an
// earlier take after a later drop. The writer no longer writes the first (world-stance.mjs § answerWord), and the reader keeps honouring
// the rows already written, so the seed is derived for them too: no cutoff, no rewrite of the record.
//
// THE SEED LASTS UNTIL THE THING MOVES. Any later hold act on the thing (a take, a set-down, a give, a make, the town's return) ends it:
// the thing is somewhere else, or in someone's hands, and a later set-down is an ordinary drop with its own terms.

/**
 * THE FOLD. `events` from `ownershipEvents`, applied in order on top of `state`
 * (a `Map(thing → { owner, outing, putIn })`, copied, never mutated), so a kept
 * base and a window fold the same way a whole read does. PURE.
 *
 * `houseOf(handle)` → the handle's household key (sync; default: the handle
 * itself). A holder id is told from a resident's handle by the module's own
 * `isMarkId` (a string with a `/`) — not a parameter.
 */
export function foldOwners(events = [], { houseOf = (h) => h, state = null, onTransfer = null } = {}) {
  const out = new Map(state ?? []);
  const same = (a, b) => a != null && b != null && houseOf(String(a)) === houseOf(String(b));
  const get = (thing) => {
    const st = out.get(thing);
    const next = st ? copyOf(st) : fresh(thing);
    out.set(thing, next);
    return next;
  };
  for (const e of events) {
    const st = get(e.thing);
    if (e.kind === "word") {
      // only the owner's house speaks, and only on an act of the thing's current outing
      if (!st.outing || !same(e.actor, st.owner)) continue;
      const act = st.outing.acts.find((a) => a.act_id === e.act.act_id);
      if (!act) continue;
      if (e.stance === "welcomed") {
        // "keep it": final. When the thing is PLACED (its outing's latest act is a set-down, so it stands where it was set down),
        // the transfer leaves its seed for the ground's reader; a thing in the taker's hands stands on no ground
        const last = st.outing.acts[st.outing.acts.length - 1];
        const giver = st.owner;
        // WHICH HOUSEHOLDS, AS THE RECORD HAD THEM (POS-1316, Wright's settlement): the giving household is the one the word's own row
        // recorded, the receiving one the one the answered act's row recorded. Two recorded households that are the same are no transfer.
        // A household the row did not record is not looked up in today's registry: the transfer is still named (its owner still passes,
        // as before), with the household left null, and src/transfer-context.mjs lists it as unprovable.
        const giverHouse = e.household ?? null, takerHouse = act.household ?? null;
        const sameRecorded = giverHouse != null && takerHouse != null && giverHouse === takerHouse;
        const placed = last?.kind === ANSWERS_SET_DOWN && !sameRecorded;
        st.seed = placed
          ? { from: giver, to: act.by, word: String(e.seq), act: act.act_id, drop: last.act_id, dropAt: last.at ?? null, at: e.at ?? null, giverHouse, takerHouse }
          : null;
        if (placed) onTransfer?.({ thing: e.thing, ...st.seed });
        st.owner = act.by; st.outing = null;
        continue;
      }
      if (e.stance === "opposed" || e.stance === "neutral")
        st.outing.word = { stance: e.stance, stance_act: String(e.seq), act_id: act.act_id };
      continue;
    }
    const p = e.payload ?? {};
    st.seed = null; // any hold act on the thing ends a transfer's welcome (§ THE TRANSFER'S WELCOME)
    // THE TOWN'S RETURN closes the outing: the thing is back in the owner's hands or on their ground
    if (p.returned) { st.outing = null; st.putIn = null; continue; }
    const into = p.holder == null ? null : String(p.holder);
    if (e.action === "give" || e.action === "make") {
      if (isMarkId(into)) { st.putIn = { holder: into, by: e.actor }; continue; } // into a holder: who put it there
      st.putIn = null;
      if (same(e.actor, st.owner) && into != null && !same(into, st.owner)) { st.owner = into; st.outing = null; continue; } // the owner's give
      if (into != null && same(into, st.owner)) st.outing = null; // given back home
      continue;
    }
    if (e.action === "take") {
      const from = p.previous_holder == null ? null : String(p.previous_holder);
      // OUT OF AN OPEN HOLDER THE OWNER PUT IT IN: the taker owns it. The door that wrote the take
      // decided it (`payload.owns`, world-kinds.mjs § thingFromHolder: the holder open, the put-in the owner's)
      if (p.owns === true && isMarkId(from) && !same(e.actor, st.owner)) { st.owner = e.actor; st.outing = null; st.putIn = null; continue; }
      st.putIn = null;
      if (same(e.actor, st.owner)) { st.outing = null; continue; } // back in the house
      st.outing ??= { acts: [], word: null };
      st.outing.acts.push({ act_id: String(e.seq), by: e.actor, kind: ANSWERS_TAKE, household: e.household ?? null });
      continue;
    }
    if (e.action === "drop") {
      st.putIn = null;
      if (same(e.actor, st.owner)) { st.outing = null; continue; } // the owner's house set it down
      st.outing ??= { acts: [], word: null };
      st.outing.acts.push({ act_id: String(e.seq), by: e.actor, kind: ANSWERS_SET_DOWN, household: e.household ?? null, at: e.at ?? null });
    }
  }
  return out;
}

/**
 * OUT OF AN OPEN HOLDER THE OWNER PUT IT IN, the taker owns it ("the candy bowl:
 * whoever takes from it owns it"). True only when the holder is open, the thing
 * went into THIS holder by the owner's house's own act, and the taker is outside
 * that house. A thing a borrower put in a bowl is still lent. PURE: the take door
 * asks it and writes the answer on the act (`payload.owns`), so every fold reads
 * the door's decision and never needs the holder's law.
 */
export function takeOwns(st, { from, actor, open = true, houseOf = (h) => h } = {}) {
  if (open === false || !st?.putIn || st.putIn.holder !== String(from)) return false;
  const same = (a, b) => a != null && b != null && houseOf(String(a)) === houseOf(String(b));
  return same(st.putIn.by, st.owner) && !same(actor, st.owner);
}

/** One thing's answer from a fold: `{ owner, outing }`, the maker and no outing when the record says nothing. */
export const ownershipOf = (owners, thing) => {
  const st = owners?.get?.(String(thing));
  return st ? { owner: st.owner, outing: st.outing } : { owner: makerOf(thing), outing: null };
};

/** The transfers that left a welcome behind (§ THE TRANSFER'S WELCOME): `Map(thing → { from, to, word, act, drop, at, giverHouse, takerHouse })`. */
export function transferSeeds(owners) {
  const out = new Map();
  for (const [thing, st] of owners ?? []) if (st?.seed) out.set(thing, st.seed);
  return out;
}

/**
 * EVERY TRANSFER THAT PASSED WHILE THE THING STOOD PLACED, live or not (POS-1316): `[{ thing, from, to, word, act, drop, at,
 * giverHouse, takerHouse, live }]` in the record's order. The seed above is the LIVE one (the thing has not moved since); this is the
 * whole list, because what a repair needs is every transfer whose context cannot be proved, including one whose thing has since
 * moved or been taken away (src/transfer-context.mjs). `live` says whether the transfer's seed still stands. The owner it names is the
 * fold's own, so nothing here changes who owns anything. PURE; `events` are the WHOLE record (a kept base has no history to list).
 */
export function placedTransfers(events = [], { houseOf = (h) => h } = {}) {
  const out = [];
  const owners = foldOwners(events, { houseOf, onTransfer: (t) => out.push(t) });
  const live = transferSeeds(owners);
  return out.map((t) => ({ ...t, live: live.get(t.thing)?.word === t.word }));
}

/** The act a word would answer now: the latest take or set-down of the current outing, or null. */
export const latestOutingAct = (st) => (st?.outing?.acts?.length ? st.outing.acts[st.outing.acts.length - 1] : null);

/** Does this outing wait on the owner's word? Silence waits; a declared neutral or opposed does not. */
export const awaitsWord = (st) => !!st?.outing && st.outing.word == null;

/** Is the owner's latest word "bring it back"? */
export const opposedNow = (st) => st?.outing?.word?.stance === "opposed";
