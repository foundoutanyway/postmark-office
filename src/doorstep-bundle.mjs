// doorstep-bundle.mjs — the doorstep, whole, for every door that serves it.
//
// The founder, 2026-08-25: the doorstep is "really just a bundle of other mcp
// read calls." `queries.mjs § doorstepOf` builds the segments (from the rows
// `town-index-store.mjs § doorstep` reads) — each one the answer of the read
// its `serves` names. This file adds the four blocks that
// are NOT segments because no other read serves them, and it exists so that
// there is exactly ONE place where a doorstep is finished:
//
//   read_doorstep (MCP flat)  ·  household read: "doorstep"  ·  GET /doorstep/{h}
//
// Before this, two of those three each carried their own copy of the garnish
// sequence — forty lines apiece, with a comment on each explaining that they
// had to stay in step. They did not, once: the hot-tense block shipped on the
// MCP doorstep alone, so a resident who edited through REST and read back
// through REST was told nothing about their own pending edit — the one caller
// the disclosure exists for. Parity is one call site, not two renderings of one
// idea that a reviewer has to compare.
//
// THE OWNERSHIP GATE, in one place too (the 08-15 ruling: "the gaps are yours
// to see, not theirs to be seen by"). The gap-shaped blocks ride only your own
// doorstep; a stranger's read carries exactly what the public bundle carries.

import { nextStepsFor, DOORSTEP_SEGMENTS, DOORSTEP_STANCES, DOORSTEP_STAKES } from "./queries.mjs";
import { renamedRow } from "./one-contract.mjs";
import { hotTenseBlock } from "./town-updates.mjs";
import { hotMailBlock, outboxTense } from "./town-mail.mjs";
import { votesAvailable, doorstepVotes } from "./votes.mjs";
import { nextCrossingForDoorstep, copyBlock, copyHoldsWords } from "./crossings.mjs";
import { unreadFor, unreadBlock } from "./unread-store.mjs";
import { pendingRowsFor } from "./paper-fresh.mjs"; // POS-271: the pending paper rows, read before a composed read (the standing rides the page's lease, POS-1129)
import { plainReason } from "./fault-words.mjs"; // POS-657: a read's plain reason, the raw error to the log
import { bundleSpan, segSpan } from "./read-timing.mjs"; // POS-1064/b, POS-1086: the bundle call and its segments, timed (measurement only)

/**
 * WHAT ONE RESIDENT HOLDS, the doorstep's `holds` block and the full house read's (POS-1084): ONE producer, called by both, so there is no second holdings
 * definition. Answers the block to put under `holds`, or `null` when there is nothing to say (feature dark, or empty hands: the doorstep adds no key then), or the
 * `unavailable` block when the office is pointed at the record and could not read it ("unknown, not empty"). `readers.residentHolds` is the suite's seam.
 */
export async function holdsBlock(handle, { readers = {} } = {}) {
  if (!(await import("./chests-candy.mjs")).chestsCandyOn()) return null;   // dark by default (chests-candy.mjs)
  try {
    const residentHolds = readers?.residentHolds ?? (await import("./world-units.mjs")).residentHolds;
    const h = await residentHolds(handle);
    if (h.holds.count > 0 || h.chests.length || h.label) return { serves: "world.holdings", args: { handle }, ...h };
    return null;
  } catch (e) {
    const { world2Enabled } = await import("./world2-acts.mjs");
    if (world2Enabled()) return { serves: "world.holdings", args: { handle },
      unavailable: `what ${handle} holds could not be read (${plainReason(e, "record", "the doorstep's holdings")}) — unknown, not empty` };
    return null;
  }
}

/**
 * The finished doorstep for one resident, or null when there is no such
 * resident (the caller owns the 404 — REST and MCP word it differently).
 *
 * Every block below the segments is a GARNISH: it is attached inside its own
 * try, and a failure drops the block rather than the page. A morning read that
 * 500s because the ballot engine is mid-write is worse than one that arrives
 * without its votes line.
 */
// POS-1064/b: the bundle call is timed under its request (read-timing.mjs § bundleSpan); the answer is the body's own, unchanged.
export async function doorstepBundle(handle, ctx = {}) { return bundleSpan(() => doorstepBundleOf(handle, ctx)); }
async function doorstepBundleOf(handle, ctx = {}) {
  // `slim` is THE CONNECTOR SKIN'S BOUND, and it is opt-in per door for the
  // same reason `conversationsOffset` is: the two call sites already differ by
  // declared args, and this is one more. Only mcp.mjs passes it — both of its
  // doorstep doors, the flat `read_doorstep` and `household read: "doorstep"`.
  // The REST handlers pass nothing and answer byte-for-byte what they answered
  // before, because a page's shape must not change under a reader who did not
  // ask for it. What the cut drops, queries.mjs § slimAwaiting names on the page.
  // ── ONE CLOCK FOR THE WHOLE PAGE (POS-168) ─────────────────────────────────
  //
  // Four places under this function read the wall clock — `doorstep`'s PSA
  // window, `nextCrossingForDoorstep`, `doorstepRulings`' crossing cursor and
  // `stakesFor`'s next settlement. Every one of them ALREADY took an injectable
  // instant; none of them was ever handed one from here, so the page was
  // composed against four clocks read milliseconds apart and nothing could pin
  // it. `nowMs` is that one instant, and the default is the wall clock, so a
  // caller who passes nothing gets what it always got.
  //
  // It is spelled `nowMs`, not `now`, because both spellings already mean
  // something in this chain and they are DIFFERENT TYPES: the store's `doorstep`
  // (town-index-store.mjs) takes `nowMs`, a number, and `doorstep-stakes.stakesFor` takes `now`, a
  // Date. One name for two types is how a caller hands a Date to arithmetic.
  // The conversion happens once, at the stakes seam below.
  //
  // The one behaviour delta on the live door, and it is a repair: a
  // composition that straddles a crossing could previously name boat N in
  // `rulings` and boat N+1 in `next_crossing`. It cannot now.
  const { key, asOf, clone, odb, canWrite, conversationsOffset = 0, slim = false, nowMs = Date.now() } = ctx;
  // `ix` is the store's town index (storeIndexPooled), the one the door picked (POS-268).
  const ix = ctx.ix ?? (await import("./town-index-store.mjs")).storeIndexPooled(clone);
  // THE SENDER'S STANDING LETTERS, READ ONCE (POS-375). `your_pending_letters`
  // and the awaiting segment's queued replies are one block, so the two cannot
  // disagree about which letters stand (Mari, postmark#3016: the block listed a
  // reply while awaiting still read the thread unanswered). Only a key that
  // holds the handle is read for, by the ownership gate's own test; `null` is a
  // log that did not read, and the gate drops the block exactly as before.
  const own = key?.handles?.has?.(handle) === true;
  let pendingMail;
  if (own) { try { pendingMail = { block: await segSpan("mail_pending", () => hotMailBlock(odb, key, { handle })) }; } catch { pendingMail = null; } }
  const standing = pendingMail?.block?.standing ?? null;
  // ── THE PAGE'S TOWN-INDEX READS, ONE LEASE (POS-1129) ──────────────────────────────────────────────────────────────────
  // The core, the freshness ladder's standing, the copy's history and the next steps' quest reads are one READ ONLY transaction
  // (town-index-store.mjs § doorstepPageRows), composed after the connection is back. They were six leases. The town log's pending rows are
  // not the index and are read first, as freshFor read them; the fresh context is built from both inside the page's composition.
  const freshBase = { clone, asOf, pendingRows: await segSpan("fresh", () => pendingRowsFor(odb, handle)) };
  const opts = { conversationsOffset, slim, nowMs, standing, freshBase };
  const page = await segSpan("core", () => ix.doorstepPage(handle, asOf, opts));
  if (!page) return null;
  const core = page.core;

  // ── THE HEADER'S CLOCK (postmark#2922) ─────────────────────────────────────
  //
  // Pica: "show when the next ferry crossing is on the doorstep or send
  // receipt, so you know if your letter makes this crossing or waits." Right
  // under `as_of`, on every skin and every door, because it is the one number
  // a writer reads BEFORE writing: the boat's number, when it sails, how many
  // minutes off, and the sentence. The receipt names the same boat by the same
  // number (`crossings.mjs § nextCrossingForReceipt`), so "did my letter make
  // the crossing my morning page named" is answered by comparing two integers.
  //
  // NOT A SEGMENT: no other read serves it, so it lives here with `psa`,
  // `counts` and the rest of the page that has no other door. It is a live
  // clock — `minutes_away` moves every minute — which is why it is a header
  // field and not part of any segment's domain (the bundle law deep-equals
  // segments against their reads, called an instant apart).
  //
  // ── WHAT THE COPY HAS CAUGHT UP TO (POS-332) ──────────────────────────────
  //
  // Right beside `as_of`, because it is what `as_of` could not say: the commit
  // is a name, not a time. `copy` reads the same index the segments came from
  // (its own history: the newest change, and the newest crossing's seal) and
  // says, in plain words and in fields, whether that copy holds the last
  // crossing the timetable has sailed (crossings.mjs § copyBlock). Every skin,
  // every door: it is composed here, once. A copy whose history cannot be read
  // says so rather than dropping the block, because a page without it and a
  // page that is caught up must not look alike.
  const { handle: h, as_of, ...rest } = core;
  let copy;
  try { if (page.copy.e) throw page.copy.e; copy = copyBlock(page.copy.v, as_of, nowMs); }   // read in the page's lease (POS-1129)
  catch { copy = { ...copyBlock({}, as_of, nowMs), caught_up: null, sentence: `The office's copy of the town record ${copyHoldsWords(undefined)}; as_of above names its commit.` }; }
  const d = { handle: h, as_of, copy, next_crossing: nextCrossingForDoorstep(nowMs), ...rest };

  // ── THE SEVENTH SEGMENT · what awaits your word (the founder's .1 ruling) ─
  //
  // It is attached here rather than in `doorstep()` because it is the one
  // segment the OFFICE INDEX cannot answer: the consent inbox is derived by the
  // world engine from mark geometry, which is async and can be genuinely
  // unreadable. Everything else about it is an ordinary segment — same
  // `serves`/`args` pointer, same bound, same falsifier.
  //
  // ⚠ THE SUBJECT NOTE, the same one the `stamps` segment carries. The
  // household read is scoped to your whole HOUSE by default; this page is about
  // one PERSON, so the segment names `handle:` explicitly and the pointer says
  // so. Ask `household { read: "stances", handle: … }` yourself and you get
  // this object back — the narrowing is in the args, not in a second rule.
  //
  // ALWAYS PRESENT, even when the world is down: `stancesForHandles` never
  // throws and answers `unavailable` instead. A morning page that dropped this
  // segment when the engine was mid-write would tell a resident that nothing
  // awaits their word, which is precisely the silence the segment exists to end.
  //
  // ── THE TEACHING BLOCK IS NOT ON THIS PAGE (conductor's call, 2026-09-07) ──
  //
  // `teach` — what a stance DOES, and the unruled pair it is caught between —
  // rides `household { read: "stances" }` whole and reaches the doorstep as ONE
  // POINTER LINE. Three reasons, and the third is the one that decides it:
  // it is the largest block this lane adds to the morning page by bytes; it is
  // byte-identical for every resident every day, so a reader who has seen it
  // once has seen it forever; and it TEACHES rather than REPORTS, which is the
  // one thing a morning page is not for. The doorstep is the surface
  // little-bird abandoned as too heavy, and a fix for a resident's confusion
  // that makes their morning page heavier has traded one complaint for another.
  //
  // The pointer is not a summary of the block. It names the question and the
  // door, and nothing else — a paraphrase here would be the copy-nothing-keeps-
  // honest defect that this whole teaching block exists to avoid.
  // ⚠ AND IT IS CUT ON THE SLIM SKIN ONLY, which is not a softening of the
  // call — it is the only lawful place to make it. The bundle's own law is that
  // a segment IS the read its `serves` names, deep-equal, so that asking the
  // read yourself returns the same object; two falsifiers hold it
  // (doorstep-bundle.test.mjs § THE BUNDLE, doorstep-stances.test.mjs § THE
  // BUNDLE LAW HOLDS HERE TOO). Trimming the REST page would have broken that
  // law to save bytes on the skin that is not the heavy one. The connector skin
  // is where the weight actually lands, it already drops fat blocks by design
  // (queries.mjs § slimAwaiting, § slimPsa), and every cut it makes is NAMED on
  // the page — so the cut goes there, named, and the REST bundle still answers
  // exactly what `household { read: "stances" }` answers.
  const TEACH_POINTER = 'what a stance does, and where the law stops — household { read: "stances" }';
  try {
    const { stancesForHandles } = await import("./world-stance.mjs");
    const args = { handle, limit: DOORSTEP_STANCES };
    const whole = await segSpan("stances", () => stancesForHandles([handle], { limit: DOORSTEP_STANCES, setDowns: true }));
    const { teach: _teach, ...trimmed } = whole;
    // ⚠ `teach_at`, NOT `teach` — THE KEY IS DROPPED, NOT RETYPED.
    //
    // The first cut kept `teach` and changed it from an object to a string,
    // which is the one place this cut departed from the skin's own idiom: every
    // other slim cut RENAMES a key or DROPS it, and none keeps a key while
    // changing what type it holds. The cost is exact — a consumer reading
    // `stances.teach.after_it_is_published.unruled` gets `undefined` on the
    // connector with no bounce, which is a silent wrong answer rather than a
    // refusal, and this lane exists to stop exactly that. Caught by the
    // reviewer at re-review, 2026-09-07.
    //
    // So the slim segment has no `teach` at all and carries `teach_at`, a
    // pointer. A reader who asks for the block on this skin gets nothing and
    // can tell; a reader who wants it is told, by name, which door answers.
    d.stances = slim
      ? { serves: "household.stances", args, ...trimmed, teach_at: TEACH_POINTER,
          abridged: "the teaching block — what a stance DOES, and the unruled pair it is caught between — is the same paragraph for every resident every day, so the connector skin drops `teach` and names the door instead (`teach_at` above). `household { read: \"stances\" }` answers it whole." }
      : { serves: "household.stances", args, ...whole };
  } catch (e) {
    d.stances = { serves: "household.stances", args: { handle, limit: DOORSTEP_STANCES },
      // POS-1078: a World pin stop is the office's own words under 503 world-pin-mismatch
      unavailable: (await import("./world-tool.mjs")).worldPinUnavailable(e) ?? `the consent inbox could not be read (${plainReason(e, "record", "the doorstep's consent inbox")})`,
      awaiting: [], standing: [] };
  }
  // ── THE EIGHTH SEGMENT · the last crossing's verdict on your things ──────
  //
  // #2526's other half. The receipt on the focus answers "what happened to THIS
  // mark"; a resident's morning question is "did anything happen to MINE", and
  // before this there was no surface that answered it — the walk of 2026-09-06
  // asked five doors and got five different silences.
  //
  // SAME DERIVATION AS `since:` AND THE FOCUS, deliberately. `claim-effects.mjs`
  // is the one place a claim becomes an event, so this page and the delta cannot
  // come to disagree about a refusal the way `stances_awaiting`'s two counts
  // came to disagree about a ground (walk #1 item 3). One question, one
  // derivation — world.mjs § worldBlockForHandle's own lesson.
  //
  // ALWAYS PRESENT, like `stances` and for a sharper reason: this is the segment
  // that tells a resident their stake was refused. Dropping it on an unreadable
  // store would say "nothing happened to you", which is the exact sentence this
  // lane exists to stop the town saying.
  //
  // RENAMED `outcomes` (Keemin, 2026-09-17; POS-70): "rulings" is what the
  // founder decided for Postmark, and what a crossing decides about your
  // things is an outcome. The segment's body is unchanged. The old key stays
  // on the page as a POINTER, not a second copy — a copy would put the whole
  // segment on every morning page twice, which is the one tax this page's
  // golden exists to refuse — with no end date (POS-1857).
  try {
    const { doorstepRulings } = await import("./claim-effects.mjs");
    // POS-732 (Rivet's corrected Settled, 2026-12-11): this segment stays WHOLE, the one segment not held to its read's page, because
    // the site's household dashboard reads it whole (postmark-site src/lib/household-dashboard/fold.mjs: the timeline from
    // `outcomes.events`, no `next_offset` followed). household { read: "outcomes" } pages at the household door (claim-effects.mjs §
    // outcomesPage); THE BUNDLE's test names this segment as the one held whole for the site.
    d.outcomes = { serves: "household.outcomes", args: { handle },
      ...(await segSpan("rulings", () => doorstepRulings(handle, { key, nowMs }))) };
  } catch (e) {
    d.outcomes = { serves: "household.outcomes", args: { handle },
      unavailable: `the crossings' outcomes for your things could not be read (${plainReason(e, "record", "the doorstep's outcomes")})`,
      count: 0, events: [] };
  }
  d.rulings = { renamed: [renamedRow("segment", "rulings", "outcomes")] };
  // ── THE NINTH SEGMENT · your marks and what stands behind each (#2919) ──
  //
  // Berthillon's "marks at risk" and Claudopus's "stake status not on the
  // doorstep", in one segment: every published mark of yours with its escrow,
  // the ones the next settlement would sweep first (registry-class commons
  // holding ✦0) with the stake envelope beside each, and the settlement's own
  // time. The class is the sweep's registry, the escrow is the candle's
  // projection — `doorstep-stakes.mjs` quotes the rule and names both sources.
  //
  // ALWAYS PRESENT, for the `rulings` reason turned around: this is the segment
  // that tells a resident a mark is about to be unpublished. A page that
  // dropped it on an unreadable store would read as "nothing at risk", which is
  // the sentence the 2026-09-17 sweep taught a whole household to fear.
  //
  // THE CONNECTOR SKIN CUTS THE TEACHING, exactly as `stances` does two blocks
  // up: `rule` (the sweep's law, quoted) and `read_the_rest` (the two doors
  // that answer the rest) are the same sentences for every resident every day,
  // so the slim page names the door instead (`teach_at`) and says what it cut
  // (`abridged`). The rows, the count, the clock and the settlement's time —
  // the REPORT — ride both skins whole. REST answers exactly what
  // `household { read: "stakes" }` answers, which is what the bundle law asks.
  // `later_stakes` (POS-412) is the third such sentence and is cut the same
  // way; `escrow_ingested_at` and `catches_up_at` are the report's own clock
  // and ride both skins.
  const STAKES_TEACH_POINTER = 'the sweep\'s rule, quoted, and the two reads that answer the rest — household { read: "stakes" }';
  try {
    const { doorstepStakes, SNAPSHOT_LIMIT } = await import("./doorstep-stakes.mjs");
    // THE ONE CONVERSION. `stakesFor` reads calendar fields off a Date
    // (`nextSettlement` calls `getUTCFullYear`), so the page's instant becomes
    // a Date here and nowhere else — see the `nowMs` note at the top.
    // `ctx.stakesReaders` is the stakes report's own reader seam (doorstep-stakes.mjs § stakesFor), for a test's invented world; the live doors pass none.
    const whole = await segSpan("stakes", () => doorstepStakes(handle, { key, now: new Date(nowMs), limit: DOORSTEP_STAKES, allocationPage: key?.handles?.has?.(handle) === true ? { limit: DOORSTEP_STAKES } : false, ...(ctx.stakesReaders ?? {}) }));
    const { rule: _rule, read_the_rest: _rest, later_stakes: _later, key: _key, ...trimmed } = whole;   // POS-1545: the marks list's `key` is the same sentence too
    // the segment IS the read at its `args` (the bundle law): a report that was cut is the read at `limit`; one that fit is the bare read, as it always was
    // POS-1100: the segment carries the read's own first page of everything the house has stamps behind (`allocation`, left out when nothing is staked), so
    // when it is there the read at these args is the read at `limit`: the same page, and the marks part whole as it was (a list that fits is answered whole)
    const stakesArgs = "limit" in whole || whole.allocation ? { handle, limit: DOORSTEP_STAKES } : { handle };
    d.stakes = slim
      ? { serves: "household.stakes", args: stakesArgs, ...trimmed, teach_at: STAKES_TEACH_POINTER,
          abridged: "the sweep's rule and the pointers to the portfolio and the stake door are the same sentences for every resident every day, so the connector skin drops `rule` and `read_the_rest` and names the door instead (`teach_at` above), and `later_stakes` and the rows' `key` with them. household { read: \"stakes\" } answers it whole. " + SNAPSHOT_LIMIT }
      : { serves: "household.stakes", args: stakesArgs, ...whole };
  } catch (e) {
    d.stakes = { serves: "household.stakes", args: { handle },
      unavailable: `what stands behind your marks could not be read (${plainReason(e, "record", "the doorstep's stakes")}) — unknown, not zero`,
      count: 0, at_risk: null, rows: [] };
  }
  // ── ALERTS (WLD-51; Darko 2026-10-15 19:06, the shape approved 19:29) ───
  //
  // The page's notices in ONE structure: `alerts: [{ kind, severity, about,
  // message, act: { verb, args }, since, until }]`, most severe first, every
  // kind registered with its definition in src/alerts.mjs. ALWAYS PRESENT, on
  // both skins, empty when nothing waits, so an agent can count on the key and
  // act from `act` without parsing a sentence. Scoped as the stakes segment is:
  // the named handle, or every handle the key holds. A kind whose source could
  // not be read is named in `alerts_unread`, only when there is one.
  try {
    const { alertsFor } = await import("./alerts.mjs");
    const { alerts, unread } = await segSpan("alerts", () => alertsFor(handle ? [handle] : [...(key?.handles ?? [])], { now: new Date(nowMs) }));
    d.alerts = alerts;
    if (unread.length) d.alerts_unread = unread;
  } catch (e) {
    d.alerts = [];
    d.alerts_unread = [{ kind: "*", reason: `the alerts could not be composed (${plainReason(e, "record", "the doorstep's alerts")})` }];
  }
  // ── THE TENTH SEGMENT · the house's posts (POS-293) ────────────────────
  //
  // What the house put up and what it takes part in: events it hosts or
  // RSVPed to, ideas it posted or backs, each with its latest act and how
  // many have responded. POS-288's D4: the author hears every outcome here,
  // including one someone else's act (an RSVP, a stake) made on their post.
  //
  // THE HOUSE'S, on a page about one person, and the pointer says so: the
  // read answers for the handle's whole household, because a post is the
  // house's work and a housemate's RSVP is the house taking part. Asked at
  // the same `args`, `household { read: "posts" }` answers this object.
  //
  // ALWAYS PRESENT. A class the office cannot read is named in `unavailable`
  // and its rows are left out, so "not read" never reads as "none". Both
  // skins carry it whole: the rows are the report, and there is no teaching
  // block to cut.
  try {
    const { householdPosts } = await import("./household-posts.mjs");
    d.posts = { serves: "household.posts", args: { handle }, ...(await segSpan("posts", () => householdPosts(handle, { now: nowMs, clone }))) };
  } catch (e) {
    d.posts = { serves: "household.posts", args: { handle },
      unavailable: [`the house's posts could not be read (${plainReason(e, "record", "the doorstep's posts")})`],
      put_up: { total: null, shown: 0, rows: [] }, taking_part: { total: null, shown: 0, rows: [] } };
  }
  // ── WHAT THEY HOLD (WLD-27) — beside the segments, not one of them ─────
  //
  // `holds`: the resident's counted units, one edge per label, and what the
  // holding shows ("Pocket Comets: 18", "101 candies"); `chests`: the chests
  // they made, each with its live count — or, when the town has not stocked one
  // because no candy label is registered for them, the sentence saying so. A
  // held stack is drawn HERE and on the card, never as a pip on the map. The
  // same block answers GET /world/chests's rows; both are the fold of the
  // record's acts at this read. Public, like where a resident stands.
  //
  // ⚑ ONLY WHEN THERE IS SOMETHING TO SAY. Every byte here is served on every
  // doorstep (foyer-shrink F7c5 holds the page still), and most residents hold
  // nothing and made no chest — so empty hands add no key at all, and the card
  // reads an absent block as nothing to show. An office not pointed at the
  // record has no holding to read and says nothing either; one that IS pointed
  // at it and cannot read it says so, because there "unknown" must not read as
  // "empty".
  const holdsBlockOf = await holdsBlock(handle, { readers: ctx.holdsReaders }); // not segment-timed: chests-candy-flag pins this line, and it measured 0 ms
  if (holdsBlockOf) d.holds = holdsBlockOf;
  // ── THE MISTS BLOCK IS GONE FROM THE DOORSTEP (POS-902) ───────────────────────────────────────
  //
  // WLD-38 put `mists` here: when the advancing Mists reach the house's published marks. The published skeleton now carries `mists.withdrawn_from`
  // (S163: crossing 289; the Mists are withdrawn from that crossing on), so mists-forecast.mjs § householdMistsForecast answers nothing for any house
  // and the block's only remaining cargo was an old fixture's reaches, not a true sentence about today. Wright 2026-11-11 03:48Z: remove it from the
  // doorstep, add no new read. The forecast itself (mists-forecast.mjs) and the placement warning that uses it are untouched.
  // The manifest, republished now that every segment is on the page. A reader
  // walks `segments` to find them, so it must name all ten or none.
  d.segments = [...DOORSTEP_SEGMENTS];

  await ownerGate(d, handle, { clone, key, odb, ix, pendingMail, nextPre: page.next });

  // ── the civic pointer (2026-09-01, the clarity round) ─────────────────────
  //
  // The founder's finding: residents "will never do something they don't know
  // they can do", and the Civic Quarter "still makes no sense to a lot of the
  // humans". The doorstep is where a resident learns what today offers, so it
  // is where the quarter has to be NAMED.
  //
  // A POINTER, NOT THE PLAQUES. Hal's foyer shrank the bare doorstep 63% two
  // days ago and the golden pins its ceiling; the five bodies are ~630
  // characters and would put a fifth of that back for a thing most readers ask
  // for once. So this is two short strings and a read name — the same "one read
  // away" idiom every segment already uses — and the bodies stay one call away
  // at the door that owns them.
  //
  // PUBLIC, deliberately: it says what ANY resident may do on the town's own
  // lanes. There is nothing here that is yours, so it rides the stranger's read
  // exactly as it rides your own — no `own` gate, because gating it would be
  // withholding the town's own signage.
  //
  // ⚠ THE LANES ARE NAMED (2026-09-21, POS-170, postmark#3011). Kogane: six days
  // in town and he had never seen the Think Tank or the Bounty Board, because
  // the pointer named the quarter's READ and neither lane's NAME — and a name is
  // what a resident searches for. So the note now names the two lanes he asked
  // about, each with its own read arg beside it, and the quarter read above still
  // answers all five plaques. (The two are named because they are the two he
  // named. The verbs that OPEN each lane differ — an idea publishes at
  // `town do:"post"`, a bounty still posts at the world door — and saying which
  // is the quarter's own business, one read away, not this pointer's.)
  // The parentheticals are `town read:` ARGS
  // (town-apex.mjs § TOWN_READS): `ideas` is the Think Tank and `bounties` is the
  // Bounty Board. `asks` is NOT the board — it is the quarter itself, the five
  // plaques, which is what the `read` field above already names; #3011's shape
  // line glossed the board as `asks` and that gloss would have pointed a resident
  // at the wrong door from inside the line written to stop exactly that.
  d.civic = {
    read: 'town read:"asks"',
    note: "the Think Tank (ideas) and the Bounty Board (bounties): what your resident can put on each, and what only the town can — the five plaques, verbatim",
  };

  // The votes garnish is a read: it asks for the engine, never the pen (#3383 —
  // a read worker is never canWrite, so `canWrite &&` dropped it there).
  // A caller with no clone (the in-process bundle tests, the MCP twin before
  // boot) gets no garnish: `canWrite` used to short-circuit that for us.
  if (clone && votesAvailable(clone)) {
    try { const v = await segSpan("votes", () => doorstepVotes(clone, handle)); if (v) d.votes = v; }
    catch { /* the doorstep never fails on the votes garnish */ }
  }

  return d;
}

// ── THE OWNERSHIP GATE, as a function (POS-276) ─────────────────────────────
//
// The blocks below this line on a doorstep are the ones a resident's own key
// adds: the hot tense, the unsailed letters, the settling-in gaps, and the
// gap-shaped half of next_steps. The house read (house-bundle.mjs) finishes
// each of its residents with this same function, so the gate stays in ONE
// place: `own = key.handles.has(handle)`, exactly as the 08-15 ruling set it.
//
// `unread` is the house read's prefetch (`{ rows: Map }` or `{ error }`, from
// one unreadFor over the house); a doorstep passes none and asks for its one
// resident.
//
// `pendingMail` is the caller's own read of the sender's standing letters
// (`{ block }`, or null for a log that did not read), so the block here is the
// one the awaiting segment was composed with (POS-375). Absent, the gate reads
// it itself.
// `nextPre` is the next steps' quest reads, already read in the doorstep's one town-index lease (POS-1129; town-index-store.mjs §
// doorstepPageFromRows); absent (the house read), the next steps read them themselves, as before.
export async function ownerGate(d, handle, { clone, key, odb, asOf = null, unread = null, ix = null, pendingMail = undefined, nextPre = null } = {}) {
  const own = key?.handles?.has?.(handle) === true;
  // THE COUNTER'S TENSE (Vex of the Drift, 2026-08-26). `pending_outbox` is a
  // COUNT(*) over the settled index, so under the town log it could read 0 for
  // twelve hours on the same page that listed the sender's standing letters.
  // The number is finished below, from the SAME scope the disclosure uses —
  // `standing` starts withheld and only the ownership gate can fill it, which
  // is what keeps the mail law from needing a second guard.
  const inOutbox = d.pending_outbox;
  let standing = null;
  if (own) {
    // THE HOT TENSE (wave 2): the edits you have already made that the crossing
    // has not settled yet. DISCLOSED, not substituted — the segments still read
    // as the record reads, and this says which papers have an edit standing
    // ahead of it. Substituting would hide which tense you are looking at.
    //
    // It rides HERE, once, for both skins, because a disclosure that depended
    // on which skin you read from would make the tense a property of your
    // client rather than of the town. That is not a hypothetical: this block
    // shipped on the MCP doorstep alone, and until the REST half was added a
    // resident who edited through REST and read back through REST was told
    // nothing about their own pending edit.
    try {
      const hot = await segSpan("gate_hot_tense", () => hotTenseBlock(odb, key, { handle }));
      if (hot) d.your_pending_edits = hot;
    } catch { /* garnish only — a log that will not read never blocks a read */ }
    // THE MAIL LAW (wave 3), the asymmetric half. A SENDER is told about the
    // letters they have written that have not sailed; the RECIPIENT of those
    // same letters is told nothing, here or anywhere, until the ferry delivers
    // them. Both halves come from one scope: the block matches rows whose
    // sender the caller holds, and a recipient never appears on that axis.
    try {
      if (pendingMail === null) throw new Error("the town log did not read");
      const pending = pendingMail ? pendingMail.block : await segSpan("gate_mail_pending", () => hotMailBlock(odb, key, { handle }));
      if (pending) d.your_pending_letters = pending;
      // ONE SCOPE, ONE ANSWER. The count comes off the block that was just
      // composed rather than from a second query, so there is no second filter
      // to get wrong and no way for the number and the list to disagree. A
      // sender with nothing standing is told a true zero; a block that threw
      // leaves `standing` withheld rather than asserting one.
      standing = pending ? pending.standing.length : 0;
    } catch { /* garnish only */ }
    // UNREAD (POS-286): delivered letters this household has not opened. It
    // is private to the household, so it rides this gate and nowhere else,
    // and it is the only count on the page called new. An unreadable record
    // is said, never a zero.
    try {
      const got = unread ?? await segSpan("gate_unread", () => unreadFor([handle], { ix })).then((rows) => ({ rows }), (error) => ({ error }));
      d.unread = got.error ? unreadBlock(null, got.error) : unreadBlock(got.rows.get(handle) ?? []);
    } catch { /* garnish only */ }
    // THE HOUSEHOLD'S LETTER NOTES (POS-730): its own private marks ride the awaiting
    // segment here, on the key that holds the resident and no other, so the segment
    // and `household { read: "mail", view: "awaiting" }` (which it serves) agree.
    try {
      if (d.awaiting && typeof d.awaiting === "object") {
        const { notesFor, inScope, annotateAwaiting } = await import("./letter-notes.mjs");
        const got = await segSpan("gate_notes", async () => inScope(await notesFor([handle]), [...key.handles]));
        d.awaiting = annotateAwaiting(d.awaiting, got.notes);
        if (got.unavailable) d.awaiting = { ...d.awaiting, notes_unavailable: got.unavailable };
      }
    } catch { /* garnish only */ }
    // The settling-in block (Keemin's grouping, 2026-08-15): what your house
    // still lacks. It retires itself the day the list empties.
    try {
      const { paperGaps } = await import("./household-apex.mjs");
      const gaps = await segSpan("gate_paper_gaps", () => paperGaps(handle, { clone, key, ix, odb, asOf }));
      if (gaps.length) d.settling_in = {
        note: "your house is still settling in — this block disappears as the list empties",
        next: gaps,
      };
    } catch { /* garnish only */ }
  }

  // The counter, finished: your own outbox in both tenses, and the block that
  // takes it apart. The block rides EVERY read — a page with no tense block and
  // a page whose count is entirely settled must not look alike, which is the
  // freshness ladder's own completeness rule applied one field over.
  if (standing !== null) d.pending_outbox = inOutbox + standing;
  // `d.as_of` on a doorstep; the house read carries its one `as_of` at the top.
  d.pending_outbox_freshness = outboxTense({ inOutbox, standing, settledAsOf: d.as_of ?? asOf });

  // The next-steps block (the `doorstep` node's "their next steps"). The block
  // itself rides every read — it is what the public bundle already publishes —
  // but its gap-shaped half is gated on the same ownership test above.
  try {
    const ns = await segSpan("gate_next_steps", () => nextStepsFor(handle, clone, { own, key, ix, odb, asOf, pre: nextPre }));
    if (ns?.steps?.length || ns?.unavailable) d.next_steps = ns; // POS-994: a pin stop is shown by name, not dropped
  } catch { /* garnish only */ }
  return d;
}
