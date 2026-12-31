// clearing-job.mjs — THE CANDLE'S CLOSE. One transaction per window.
//
// LAW (gold §1, verbatim): "The clearing's transitions are the sweep's existing
// outcomes, renamed: published → locked (materialized) · unpublished/quarantined
// → refused with the failing check named (attributable by construction; the
// isolation pass dies) · dropped/the-already-standing → refused-duplicate ·
// withdrawn → retracted · left_drafted → stays pending · rebased → ceases to
// exist (git mechanics, not a decision)."
//
// LAW (census.md Decision 2, verbatim): "Competing claims on the same ground in
// one window: neither locks; both held for REVIEW (a mind rules). Stake-weight
// is advisory context, never an auto-win."
//
// LAW (census.md seams amendment): stamp ingest runs "again as clearing_job's
// first step" at window close, then the window pins law_sha + town_sha —
// outcomes reproducible from (claims, law_sha, town_sha).
//
// LAW (Wright's ruling on the replay gate's finding 4, 2026-08-28 eve, verbatim):
// "tier is recomputed for ALL standing marks inside the clearing transaction,
// which is settlement-equivalent staleness, zero new class" — the cadence being
// 1.0's own, "derived weight moves at the next Settlement" (ECONOMY-DIALS
// read_side). That is step 7, the window's last act; the walk lives in
// standing.mjs and `falsifier-standing-equality.mjs` holds it to 1.0's fold.
//
// PEN: connects as clearing_job — the ONLY role transitioning claims,
// writing windows, and materializing marks (gold §3 rule 2). The stamp ingest
// first-step runs as law_ingester (its own pen) BEFORE this transaction; this
// tool shells to stamp-ingest.mjs for it rather than borrowing its grants.
//
// LAW (Keemin, postmark#2594, ruled 2026-09-08 and RE-RULED the same evening on
// the reviewer's measurement): the canon-absent check is NOT at this lock step.
// The crossing's own settlement pushes its mark files to origin three to four
// minutes AFTER this job clears the window — seven consecutive crossings
// measured, never once before — so a canon check here refuses the marks its own
// crossing just locked. It lives on the nightly read instead
// (`falsifier-canon-locks.mjs`, the notary rail) and becomes structurally
// impossible at the G1 swap. What DOES belong here is step 5.5: the escrow
// PRESENCE rule, which reads the town and races nothing.
//
// Usage (box):
//   node world2/tools/clearing-job.mjs --window <N> \
//     [--town-repo <checkout>]        # when given: stamp-ingest first (the census first-step)
//     [--dry-run]                     # compute + print transitions, commit nothing
//   env: WORLD2_CLEARING_URL = postgres://clearing_job:...@localhost/world2_dev
//        WORLD2_INGEST_URL   = postgres://law_ingester:... (only with --town-repo)
//
// The next window opens in the same transaction (id N+1, 12h span) — the candle
// never leaves the town without an open window.

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
// Steps 6 and 7's law, extracted the day the REVIEW lane became a second tool
// holding the same `clearing_job` pen (`review-rule.mjs`). One definition, two
// callers — see materialize.mjs's header for why it is not a copy.
import { materializeClaims, restoreLateBacked, recomputeStanding, slugOf, ownerHouseholdFor, liveHouseOfVia, houseOrRefusal, unfileableCheckOf } from "./materialize.mjs";
// The escrow PRESENCE gate — the sweep's own rule, ported to the candle before
// G1 deletes the path it lives on. See step 5.5. Step 3's sufficiency rule
// lives there too (POS-411), reading the same escrow.
import { escrowAbsentAmong, escrowPresenceAt, escrowLines, unbackedStakesAmong, carriedPastTheClose } from "./escrow-presence.mjs";
// THE PARCEL CAP — the sweep's own gate, ported to the candle before the sweep
// has to be the one to say no. The law itself is the WORLD's and is imported
// from a checkout, never copied. See step 5.6.
import { limitsAtClearing } from "./parcel-cap.mjs";
import { classLayerVia, isGround } from "./standing.mjs";
import { candidateRowOf, prospectiveTiers } from "./prospective-standing.mjs"; // 5.5's walk input, shared with the stake door (POS-674/701)
// THE SEAL (POS-357, R1): a pure SQL copy of the World this window leaves, in
// this transaction. The module imports nothing; see its header and step 8.
// Since POS-1025/d the clearing SAVES the header it decided (095 § 4) and the settlement crossing seals it; see step 8.
import { sealPrepare, provisionalHeader, saveDecision, NEXT_SETTLEMENT_SQL } from "./world-snapshot-seal.mjs";
// THE SETTLEMENT'S LAST DECISIONS (POS-1025): the withdrawal, the commons unpublish, and what its words and limits take away,
// before the seal. See step 7.5.
import { settlementDecides, takeawaysBeforeSeal, sealedFilingHeld, filingHeldWords, WITHDRAW_CAUSE, UNPUBLISH_CAUSE } from "./settlement-decides.mjs";
// WHETHER STANCES COUNT AT THE SETTLEMENT THIS CROSSING MAKES (POS-364, 072): decided here, recorded by the seal. See step 8.
import { stancesAtSeal, lawCarriesRulingB, settlementTakesAway } from "../../src/world-settlement.mjs";
// Where a mark a late stamp brings back was last saved (POS-1776), in the World's own history. See step 6.15.
import { savedPlacesOf } from "./settlement-printout.mjs";
import { townDate } from "../../src/town-return.mjs";
// THE CANDLE'S LOCK (POS-404): the clearing and the claim door take turns. Taken right after BEGIN.
import { CLEARING_TAKES_THE_CANDLE } from "./candle-lock.mjs";
// THE CARRY (POS-441): a move carries the mover's household's marks inside it,
// written here as claims of their own. See step 5.7 and step 6.
import { carryPlan, carrySentence } from "./carry.mjs";
import { boxOf } from "./seed-import.mjs";
import { checkDroppedUnits } from "./drop-provenance.mjs";
// THE HOLD WRITE-THROUGH (POS-688): a held thing is printed unplaced, a drop at a fresh at. See step 6.2.
import { writeHoldThrough, setDownsWaiting } from "./hold-through.mjs";
// WHICH ACT GAVE A MARK ITS PLACE (POS-1798): a carry gives its riders theirs, the mover's act. See step 6.1.
import { PLACE_FROM, placeActOf } from "../../src/held.mjs";
import { OVERLAP } from "./overlap.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// WHAT A SETTLEMENT COULD NOT CHECK (POS-2061), its one account from the four law checks' own results: the commons rule's
// unchecked marks (each with its why), the parcel claims that locked unjudged, the fold that fell back to the forecasts,
// and ruling B unread. null when every check read and judged. `marks` is the count a reader can alarm on; `why` groups it.
// `complete` is false when a check that counts no mark of its own (the fold before the seal, ruling B) went unread: then `marks`
// is what was counted, never "nothing else was missed", and the line says so (Rivet's lead finding on #1786: a false zero).
function notCheckedOf({ lawSha, commons, takeaway, parcelCap, rulingB }) {
  const why = {};
  for (const u of commons ?? []) why[u.why] = (why[u.why] ?? 0) + 1;
  const capClaims = parcelCap && parcelCap.checked === false ? (parcelCap.claims ?? []).length : 0;
  if (capClaims) why[`parcel limits: ${parcelCap.reason}`] = capClaims;
  const marks = (commons ?? []).length + capClaims;
  const fold = takeaway?.unread ?? null;
  if (!marks && !fold && rulingB !== null) return null;
  return {
    law_sha: lawSha ?? null, marks, why, complete: !fold && rulingB !== null,
    commons: (commons ?? []).length, parcel_claims: capClaims,
    ...(fold ? { fold: { unread: fold, held_by_forecast: (takeaway.withheld_by_forecast ?? []).length } } : {}),
    ...(rulingB === null ? { ruling_b: "unread" } : {}),
  };
}
// ONE PHYSICAL LINE, its reasons' own newlines (a failed git command's stderr) folded to spaces, so the wrapper that reads it
// line by line (world2-lib.sh § w2_not_checked_field) sees the count and the NOT KNOWN COMPLETE mark on the same line.
const flat = (s) => String(s).replace(/\s+/g, " ").trim();
const notCheckedLine = (n) => `  ⚑ not checked: ${n.marks} mark(s) against the law at ${String(n.law_sha ?? "-").slice(0, 12)}`
  + `${Object.keys(n.why).length ? ` — ${Object.entries(n.why).map(([w, k]) => `${k}: ${flat(w)}`).join("; ")}` : ""}`
  + `${n.fold ? `; the fold before the seal: ${flat(n.fold.unread)}` : ""}${n.ruling_b ? "; ruling B unread" : ""}`
  + `${n.complete ? "" : " — NOT KNOWN COMPLETE"}`;

const arg = (n) => { const i = process.argv.indexOf(n); return i === -1 ? null : process.argv[i + 1]; };
const has = (n) => process.argv.includes(n);

const windowId = Number(arg("--window"));
if (!Number.isInteger(windowId)) { console.error("usage: clearing-job.mjs --window <N> [--town-repo <checkout>] [--world-repo <checkout>] [--world-history <checkout>] [--dry-run]"); process.exit(2); }
// THE WORLD CHECKOUT THE PARCEL CAP IS READ FROM, by argument and not by env.
//
// `WORLD_CLONE` lives in /etc/postmark-office.env and this unit does not read
// that file — measured on the box: postmark-world2-clearing.service carries
// EnvironmentFile=/etc/postmark-world2-dev.env and -/etc/postmark-world2-clearing.env
// and one Environment= line (WORLD2_OFFICE). So an env key would have been
// silently absent, and a cap gate that silently does not run is worse than no
// cap gate at all. The runner passes the lab's own ingest clone, exactly as it
// already passes --town-repo, and exactly as the notary already hands
// falsifier-canon-locks.mjs a --world-repo.
const worldRepo = arg("--world-repo");
// The World's whole history (optional): where a mark a late stamp brings back was last saved (POS-1776; settlement-decides.mjs § filingHoldsBeforeSeal).
const worldHistory = arg("--world-history");
if (!process.env.WORLD2_CLEARING_URL) { console.error("WORLD2_CLEARING_URL missing (role clearing_job)"); process.exit(2); }

// ── first step: the stamp ingest (census amendment), its own pen ─────────────
const townRepo = arg("--town-repo");
if (townRepo && !has("--dry-run")) {
  const sha = execFileSync("git", ["-C", townRepo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  execFileSync(process.execPath, [join(HERE, "stamp-ingest.mjs"), "--town-repo", townRepo, "--sha", sha],
    { stdio: "inherit", env: { ...process.env, WORLD2_PG_URL: process.env.WORLD2_INGEST_URL } });
}

const { default: pg } = await import("pg");
const client = new pg.Client({ connectionString: process.env.WORLD2_CLEARING_URL });
await client.connect();

const q = (text, args = []) => client.query(text, args);

// bbox overlap in SQL (OVERLAP, overlap.mjs): the same operator the marks
// exclusion constraint uses, so the clearing and the constraint can never
// disagree about "overlaps". It lives in its own file so the dev rehearsal's
// free-ground search asks the same question (POS-595).

try {
  await q("BEGIN");

  // THE CANDLE'S LOCK, before anything else (POS-404, candle-lock.mjs): a claim
  // door mid-filing finishes first and its claim is in the pending read below;
  // a door that arrives now waits, then files into the window this one opens.
  await q(CLEARING_TAKES_THE_CANDLE);

  // The window, locked against a concurrent close (one clearing at a time).
  const { rows: [win] } = await q(
    "SELECT * FROM windows WHERE id = $1 AND status = 'open' FOR UPDATE", [windowId]);
  if (!win) throw new Error(`window ${windowId} is not open (already cleared, or never opened)`);

  await q("UPDATE windows SET status = 'clearing' WHERE id = $1", [windowId]);

  // Pin the shas the outcome is computed against (determinism, gold §3 rule 2).
  const { rows: heads } = await q("SELECT repo, sha FROM projection_heads");
  const lawSha = heads.find((h) => h.repo === "world-law")?.sha ?? null;
  const townSha = heads.find((h) => h.repo === "town")?.sha ?? null;

  const { rows: pending } = await q(
    "SELECT * FROM claims WHERE window_id = $1 AND status = 'pending' ORDER BY submitted_at, id", [windowId]);

  // A clearing that cannot say what it computed against must not compute
  // (states-with-no-receipt): staked claims need a town pin, and every claim
  // needs law. Found live 2026-08-28 — an empty projection priced a real
  // resident's stamps at zero instead of refusing to run.
  if (pending.some((c) => (c.stake ?? 0) > 0) && !townSha)
    throw new Error("no town projection head — staked claims cannot be judged without a pinned stamp read; run stamp-ingest first (the census first-step)");
  if (pending.length && !lawSha)
    throw new Error("no world-law projection head — a clearing computes against law-as-of a sha; run law-ingest first");
  // THE CLASS LAYER THE ROWS WERE WRITTEN UNDER: how a row or a claim of a
  // class kind stands (`kind: thing` and W2's other re-kinded marks are ground
  // by their chain), for every walk and every ground test below. It is read
  // only when the marks head, the law pin and the doors' class pin are one
  // commit; in a skew it is null and the place answers (standing.mjs §
  // classLayerVia).
  const classes = await classLayerVia(q);
  const outcomes = new Map(); // id -> { status, refusal_check }
  const decide = (id, status, check = null) => outcomes.set(id, { status, refusal_check: check });

  // 1 · refused-duplicate: "dropped/the-already-standing → refused-duplicate".
  //     A claim whose slug already stands (same slug in marks, standing).
  //
  //     AN AMEND IS NOT A DUPLICATE, and the distinction is the whole of finding 2.
  //     Found live 2026-08-28 by the replay gate: settlement/S49 published 14
  //     claims, four of them amendments of standing marks (vellix/casa-nera,
  //     vermillion's three space-program marks), and every one was refused here as
  //     `duplicate: a standing mark already carries this slug`. 1.0 publishes
  //     amendments — the sweep restamps `date` and rewrites the record — so a 2.0
  //     that refuses them cannot reach 1.0's state and the cutover cannot pass.
  //
  //     `supersedes` is already the column for it (001: "amend-chain resolution,
  //     #1697/#1862 class"); what was missing is that step 2 below only ever read
  //     it WITHIN the window. A claim that supersedes a claim from an EARLIER
  //     window is an amendment of what that claim locked, and it is exactly the
  //     one case where a slug that already stands is not a collision.
  //
  //     A RETIRED ROW NEVER HOLDS A NAME (POS-241 phase 1, ruled 2026-09-26). A mark
  //     keeps one id for life, so a claim on a slug whose row is RETIRED is not a
  //     new mark: it is the author leaving their own mark again, and step 6
  //     REVIVES that row — the same id, standing again — rather than INSERTing a
  //     second row under a unique slug. That INSERT is what rolled window 212 back
  //     whole on 09-26 (`marks_slug_key`). A retired row of ANOTHER resident is
  //     refused here by name: one claim never takes a whole window down with it.
  const amends = new Map();   // claim id -> the standing mark it continues
  const revives = new Map();  // claim id -> the author's own retired mark it revives
  for (const c of pending) {
    const slug = slugOf(c);
    if (!slug) continue;
    const { rows } = await q(
      "SELECT id::text, locked_window FROM marks WHERE slug = $1 AND status = 'standing' AND id <> $2",
      [slug, c.id]);
    if (!rows.length) {
      const { rows: [gone] } = await q(
        "SELECT id::text, owner, locked_window, retired_window FROM marks WHERE slug = $1 AND status = 'retired'",
        [slug]);
      if (!gone) continue;
      if (gone.owner === c.claimant) revives.set(String(c.id), gone);
      else decide(c.id, "refused", `duplicate: a retired mark of ${gone.owner} carries this slug — only its author may leave it again`);
      continue;
    }
    if (c.supersedes && String(c.supersedes) === rows[0].id) { amends.set(String(c.id), rows[0]); continue; }
    decide(c.id, "refused",
      c.supersedes
        ? `duplicate: a standing mark carries this slug, and this claim supersedes ${String(c.supersedes).slice(0, 8)}, which is not it`
        : "duplicate: a standing mark already carries this slug");
  }

  // 2 · supersession: a claim superseded by a later claim in the SAME window
  //     ceases to compete — the chain's head is what clears ("rebased → ceases
  //     to exist" is git-era; the amend-chain is its 2.0 face, P-004).
  const superseded = new Set(pending.filter((c) => c.supersedes).map((c) => String(c.supersedes)));
  for (const c of pending) {
    if (superseded.has(String(c.id)) && !outcomes.has(c.id))
      decide(c.id, "refused", "superseded: a later claim in this candle amends this one");
  }
  // The other half of the amend chain — a claim superseding a mark that locked in
  // an EARLIER window — is resolved above, in step 1, where the collision it looks
  // like is decided. Both halves read the same column; only the scope differs.

  // 2.5 · THE PARCEL LIMITS, DECIDED AT THE CLEARING (POS-364; Darko RULED A,
  //     2026-10-08: "agree that over limit parcel gets detected asap"). A parcel
  //     claim over its household's cap (the-town/claim-cap) or a resident's
  //     second parcel (the-town/one-per-resident), judged in the order the
  //     settlement judges it (first claim: marks-fold § claimInstant, world#166),
  //     is decided here as OPPOSED, citing its law, and never materializes. So
  //     it holds no ground: step 4's overlap, the 016 exclusion constraint and
  //     step 5.7's carry never see it, and another household's parcel on the
  //     same ground locks in the same window. The door still accepts every act
  //     (R11); the settlement's limit pass stays the backstop for anything this
  //     step could not judge (no world checkout, an unreadable law).
  //
  //     AHEAD OF THE GEOMETRY, which is the point of the ruling, and AFTER
  //     steps 1-2 (a duplicate or a superseded claim is not a claim on ground).
  //     The cost, named: a sibling claim refused LATER (step 3's escrow, step
  //     4's overlap, step 5's counterclaim, step 5.4's house, step 5.5's commons
  //     stake, step 6's unfileable) has already counted against its household's
  //     headroom, so a claim judged after it can be opposed that would have fit.
  //     A refused claim can be filed again; ground held by an over-limit parcel
  //     could not. ACCEPTED BY RULING: Darko, on POS-364 (2026-10-08), keeps the
  //     limits counted ahead of the ground checks with this cost named.
  //
  //     ONE RULE, NOT TWO (Wright's review of the A build). The clearing does not
  //     count: it asks the world's own fold (`parcel-cap.mjs § limitsAtClearing`)
  //     on the inputs the settlement will fold, read by the same helpers. The
  //     law at the store's pinned `projection_heads['world-law']` (the seal's
  //     law_sha, never the checkout's HEAD), each parcel dated by its first claim
  //     (`world-snapshot.mjs § firstClaimedBySlug`, a revive included, a claim
  //     with no date by its submitted_at), and the households grouped as the
  //     settlement groups them (`§ foldHouseholds`).
  //
  //     The history below is why the count is asked at the candle at all.
  //
  //     THE INSTANCE: window 191 cleared and LOCKED `mari/marigold-house-parcel`
  //     at 2026-09-15T17:45:46Z. The sweep, three minutes later, refused it —
  //     the cap counts per credential household, hers resolves to the founder's,
  //     and that one held five. The store stood the parcel while canon lacked
  //     it, and every crossing since has carried it forward as canon-absent
  //     ("CARRIED 1 canon-absent mark(s) from earlier window(s):
  //     mari/marigold-house-parcel", windows 192, 193, 194 on the box).
  //
  //     Two gates, two answers. The candle admitted what the sweep would refuse
  //     because the other steps (1-5.5) ask about slugs, supersession, escrow and
  //     geometry, and none of them counts a household's parcels.
  //
  //     THE SWEEP'S OWN CHECK IS UNTOUCHED. It stays as the gate of last resort:
  //     this side reads the store and the sweep reads the tree, and the day they
  //     disagree the conservative one is the one that should win.
  //
  //     AND IT DEGRADES LOUDLY RATHER THAN EITHER WAY SILENTLY — the same shape
  //     step 5.5 below already argues for itself. Without `--world-repo` (or with
  //     a checkout that cannot answer) the cap is reported UNCHECKED and parcel
  //     claims lock as they did before this step existed. It is not read as "the
  //     cap is 0", which would refuse every parcel in the town on a missing
  //     argument, and it is not silent: the crossing prints it and the window's
  //     receipt carries it. (If the conductor would rather the crossing REFUSE
  //     while it cannot check, that is this block's `unchecked` arm and one throw.)
  let capSeen = null;
  {
    const parcels = pending.filter((c) => !outcomes.has(c.id) && c.class === "parcel" && slugOf(c));
    if (parcels.length) {
      const verdict = await limitsAtClearing({ query: q }, {
        worldRepo, townRepo,
        candidates: parcels.map((c) => ({ id: c.id, slug: slugOf(c), kind: c.class, owner: c.claimant, body: c.body, geometry: c.geometry, data: c.data, submitted_at: c.submitted_at })),
      });
      if (!verdict.checked) {
        capSeen = { checked: false, reason: verdict.reason, ...(verdict.limitsUnread ? { limits_unread: verdict.reason } : {}), claims: parcels.map((c) => slugOf(c)) };
        if (verdict.limitsUnread) console.error(`  ⚠ LIMITS UNREAD: ${parcels.length} parcel claim(s) NOT JUDGED — ${verdict.reason}`);
        else console.log(`  ⚑ parcel limits: ${parcels.length} parcel claim(s) NOT JUDGED here — ${verdict.reason} (the settlement's limit pass is the backstop)`);
      } else {
        // OPPOSED, CITING THE LAW. The claim's `refusal_check` is the outcome a
        // resident reads ("refused at candle N: opposed: the-town/claim-cap: …"),
        // so it names the limit and the law mark that holds it.
        capSeen = {
          checked: true, cap: verdict.cap, law_date: verdict.lawDate, world_sha: verdict.lawSha, households: verdict.householdsSource,
          ...(verdict.householdsFallback ? { households_fallback: verdict.householdsFallback } : {}),
          over_limit: verdict.opposed.map((r) => ({ slug: r.slug, law: r.law })),
          applied_by: "this clearing: opposed, never materialized (Darko, 2026-10-08)",
          judged: verdict.judged,
        };
        for (const r of verdict.opposed) decide(r.id, "refused", r.check);
        if (verdict.householdsFallback) console.error(`  ⚠ parcel limits: the household cap was judged on a fallback — ${verdict.householdsFallback}`);
        if (verdict.opposed.length)
          console.log(`  ⚑ parcel limits: opposed ${verdict.opposed.length} claim(s) at this clearing (law ${String(verdict.lawSha).slice(0, 8)}): ${verdict.opposed.map((r) => `${r.slug} (${r.law})`).join(", ")}`);
      }
    }
  }

  // 3 · escrow sufficiency at town_sha (the pinned candle read).
  //     A STAKE IS JUDGED FROM ITS OWN RECORD (POS-411): the stamps open in
  //     escrow on a claim's own mark back it, whoever staked them, and only the
  //     part of the ask with no escrow behind it is judged against the
  //     claimant's LIQUID balance (merge ruling 2 in world2/tools/README.md).
  //     Window 231 refused a housemate-backed mark and two of lu-yu's stakes by
  //     asking the author's liquid for stamps already in escrow. The rule and
  //     its reasons are `escrow-presence.mjs § unbackedStakesAmong`.
  {
    const staked = pending.filter((c) => !outcomes.has(c.id) && (c.stake ?? 0) > 0);
    if (staked.length) {
      const escrowByMark = await escrowPresenceAt(q, { townSha });
      const { rows: bals } = await q(
        "SELECT handle, balance FROM stamp_projection WHERE town_sha = $1 AND handle = ANY($2)",
        [townSha, [...new Set(staked.map((c) => c.claimant))]]);
      const verdict = unbackedStakesAmong(
        staked.map((c) => ({ id: c.id, slug: slugOf(c), claimant: c.claimant, stake: c.stake })),
        { escrowByMark, liquidOf: new Map(bals.map((b) => [b.handle, Number(b.balance)])), townSha });
      for (const r of verdict.refused) decide(r.id, "refused", r.check);
      if (verdict.escrowUnread)
        console.log(`  ⚑ stakes: escrow_projection cannot answer at town ${townSha.slice(0, 8)}, so every stake was judged against its claimant's liquid`);
    }
  }

  // 4 · geometry vs STANDING marks: a parcel claim overlapping standing parcel
  //     ground is refused with the check named — the standing mark wins;
  //     contesting a standing mark is REVIEW's lane, not the candle's.
  for (const c of pending) {
    if (outcomes.has(c.id) || c.class !== "parcel" || !c.bbox) continue;
    // A parcel amending ITSELF overlaps its own standing ground by definition, and
    // that is not a collision with anyone — the mark it is superseding is the one
    // it replaces. Excluding it is the same exception step 1 makes, asked of the
    // geometry instead of the slug.
    const self = amends.get(String(c.id))?.id ?? null;
    const { rows } = await q(
      `SELECT b.slug FROM marks b, (SELECT bbox FROM claims WHERE id = $1) a
       WHERE b.kind = 'parcel' AND b.status = 'standing' AND ${OVERLAP}
         AND ($2::uuid IS NULL OR b.id <> $2::uuid) LIMIT 1`, [c.id, self]);
    if (rows.length) decide(c.id, "refused", `parcel-overlap: standing parcel "${rows[0].slug}"`);
  }

  // 5 · geometry vs THE WINDOW'S OTHER CLAIMS: the counterclaim rule (D2).
  //     "neither locks; both held for REVIEW".
  const survivors = pending.filter((c) => !outcomes.has(c.id));
  for (let i = 0; i < survivors.length; i++) {
    for (let j = i + 1; j < survivors.length; j++) {
      const a = survivors[i], b = survivors[j];
      if (a.class !== "parcel" || b.class !== "parcel" || !a.bbox || !b.bbox) continue;
      const { rows } = await q(
        `SELECT 1 FROM (SELECT bbox FROM claims WHERE id = $1) a,
                      (SELECT bbox FROM claims WHERE id = $2) b WHERE ${OVERLAP}`, [a.id, b.id]);
      if (rows.length) {
        decide(a.id, "held_review", `counterclaim: collides with ${b.id} — a mind rules (census D2)`);
        decide(b.id, "held_review", `counterclaim: collides with ${a.id} — a mind rules (census D2)`);
      }
    }
  }

  // 5.4 · THE CLAIMANT'S HOUSE, asked once per claim, before anything asks it
  //     for a verdict (POS-356, ruling R5: "a refusal cannot hold anyone's
  //     marks"). On 2026-10-04 gabo was not on the store's roll, the first
  //     `ownerHouseholdFor` (step 5.5's, below) threw NO_SUCH_HOUSE, and window
  //     228 rolled back with ten lawful claims in it. A claimant the roll does not
  //     name refuses that claim, in the join door's words; a roll that cannot be
  //     read at all (NO_RECORD, or a failed read) still throws and refuses the
  //     window, because then nobody's claim can be judged.
  //
  //     AFTER STEP 5, deliberately: a claim already refused or held is not asked,
  //     so this changes no outcome the gates above already decided.
  //
  //     A claim refused here is refused ALONE, so it goes on the window
  //     receipt's `unfileable` list and the console line, like step 6's (the
  //     10-04 case is the one that list exists for).
  const unfiled = [];
  const refuseAlone = (c, check) => { decide(c.id, "refused", check); unfiled.push({ slug: slugOf(c), check }); };
  for (const c of pending) {
    if (outcomes.has(c.id) || !slugOf(c)) continue;
    const { check } = await houseOrRefusal(q, c.claimant);
    if (check) refuseAlone(c, check);
  }

  // 5.45 · A DROPPED UNIT'S MARK IS PROVED AGAINST ITS ACT (WLD-27; Wright,
  //     2026-10-13T01:19Z). A resident's candy claim names the units:drop act
  //     that set it down; that act must exist and match the claimant and the
  //     label, or THIS claim alone is refused `dropped-unit-unproven: act <N>`
  //     (drop-provenance.mjs). Never the window: refused alone, like 5.4.
  await checkDroppedUnits(q, pending, { decided: (c) => outcomes.has(c.id), refuse: refuseAlone, classes });

  // 5.5 · A COMMONS MARK NEEDS SOMEBODY'S STAMPS BEHIND IT (postmark#2594's
  //     second half; ruled a G1 blocker 2026-09-08 after lane 2's reviewer found
  //     it by receipt).
  //
  //     Step 3 above is an AFFORDABILITY test and says so — `if (total === 0)
  //     continue`. A claim staking zero has never been looked at. The 1.0 sweep
  //     is where the PRESENCE rule lives (`settlement-sweep.mjs:1146-1152`,
  //     "commons needs escrow > 0"), and G1 deletes the sketchbook path that
  //     carries it, so after the cutover the rule stops being enforced anywhere
  //     unless it is here.
  //
  //     THE CLASS IS COMPUTED, NOT READ. `marks.data.tier` is written by
  //     `recomputeStanding` at step 7, AFTER materialization — at this point the
  //     mark does not exist and the column is null, so a gate reading it would
  //     judge every claim as classless and refuse nothing, forever. The port's
  //     own walk answers prospectively over the standing rows PLUS the candidate
  //     rows, in the shape `materializeClaims` is about to insert. One definition
  //     of standing, used twice.
  //
  //     OWN GROUND IS EXEMPT WITHOUT A CLAUSE: the class rule answers `home` for
  //     a mark on its own household's ground (`mark-standing.mjs § groundVerdict`,
  //     ported in `standing.mjs`), and only `commons` needs escrow. Writing an
  //     own-ground exception here would be a second copy of a law, and copies
  //     drift.
  //
  //     AND IT DEGRADES LOUDLY RATHER THAN EITHER WAY SILENTLY. `escrow_projection`
  //     is migration 014, which arrives with lane 2 (`jetto/g1-render-stakes`);
  //     until it lands, `escrowPresenceAt` answers null and every commons claim
  //     is reported UNCHECKED and locks. It is not read as "nobody staked" —
  //     that would refuse the whole town on a missing migration — and it is not
  //     silent: the crossing prints it and the nightly read carries the class.
  //     (If the conductor would rather the crossing REFUSE while it cannot check,
  //     that is this block's `if (escrow.unchecked.length)` arm and one throw.)
  //
  //     IT JUDGES AGAINST THE WINDOW'S RESULT (WLD-51; Darko, 2026-10-14: "the
  //     settlement's order is always town, then sovereign (parcels), then
  //     market"). The walk used to be handed the standing rows AND every claim,
  //     so a claim that MOVES a standing mark stood in it twice, at its old
  //     place and its new one, and a ✦0 commons claim passed as `home` on
  //     either: inside a parcel's old rect though the parcel was leaving, or
  //     inside its new rect though step 5.7 then refused the move. The store
  //     locked a ✦0 commons mark the world's sweep never publishes (WLD-51's gap
  //     read, R4). So a claim REPLACES the standing row it continues, and the
  //     gate runs in two passes around the carry:
  //
  //       5.5a · the MOVERS only, before 5.7, because a mover this gate refuses
  //              carries nothing (5.7's own rule). They are judged against every
  //              undecided claim laid on the world.
  //       5.5b · EVERY claim still undecided, movers included, after 5.7,
  //              against the window as it will lock: the moves 5.7 refused are
  //              not laid, the ones it kept are, and their riders stand where the
  //              carry puts them. A mover 5.5a passed on ground a refused move
  //              never brought (review-550, R3: the lamp moved into a parcel's
  //              new place while the parcel's move bounced) is judged again here.
  //
  //     THE NAMED RESIDUAL (review-550's addendum, (b); pinned by the test R5 in
  //     test/clearing-escrow-order.test.mjs). A mover 5.5a REFUSES on ground
  //     that 5.7 then keeps standing (the lamp moved into a parcel's OLD place
  //     while the parcel's move bounced) is decided at 5.5a and is not asked
  //     again. It fails safe: nothing is taken, the mark stays standing where
  //     it was, the office and the world agree, and filing the move again next
  //     window locks it. Closing it would make the gate and the carry depend on
  //     each other (a fixed point) for a bounce in a rare double move.
  //
  //     A STAKE STILL LANDING IS CARRIED, NOT REFUSED (postmark#5406). The pin
  //     above is taken in this job's first step, before the candle's lock, and a
  //     claim's stake reaches the town's ledger seconds after the claim does. A
  //     staked claim filed after the window's close can therefore find its own
  //     stake missing from the pinned sha. It stays pending and moves to the
  //     window this clearing opens, judged there at a later pin
  //     (`escrow-presence.mjs § carriedPastTheClose` carries the rule).
  let escrowSeen = null;
  const commonsSeen = new Set(), uncheckedSeen = new Set();
  const claimById = new Map(pending.map((c) => [String(c.id), c]));
  const carriedOver = [];   // claims this gate carries, pending, into window N+1
  async function escrowGate(judge, { carried = new Map() } = {}) {
    const laid = pending.filter((c) => !outcomes.has(c.id) && slugOf(c));
    const toJudge = laid.filter(judge);
    if (!toJudge.length) return;
    // THE WALK INPUT IS prospective-standing.mjs's (POS-701), the one the stake
    // door asks too (POS-674), so the door and this gate read one walk. A claim
    // continues the standing row of its slug: the row leaves the walk and the
    // claim stands in its place, under the row's uuid when it amends it, so a
    // predicate whose `parent` edge names that row still resolves to its slug
    // (standing.mjs § the continuation edge; review-550, finding 4). A rider the
    // carry moves stands where the carry puts it (carry.mjs § carryPlan's
    // `geometry`), and a standing row whose GROUND this window moves leaves the
    // GiST's answer and is walked the long way.
    //
    //   ONE FULL WALK PER CROSSING, and this is not it. The whole world is
    //   still resolved — a candidate's standing depends on ground it does not
    //   own — but the ANSWERS this gate needs are the candidates' and nothing
    //   else: `escrowAbsentAmong` reads `tiers.get(c.slug)` for exactly the
    //   claims handed to it below. Naming that set turns the walk from a pass
    //   over the register into a climb up the candidates' own ancestry, and
    //   leaves `recomputeStanding` at step 7 as the crossing's single all-marks
    //   walk (standing.mjs § `only`; the export's default answer set).
    const candidates = [];
    for (const c of laid) candidates.push(await candidateRowOf(q, c, { continues: amends.get(String(c.id)) ?? null }));
    const tiers = await prospectiveTiers(q, { candidates, carried, classes });
    const escrowByMark = await escrowPresenceAt(q, { townSha });
    const verdict = escrowAbsentAmong(
      toJudge.map((c) => ({ id: c.id, slug: slugOf(c) })),
      { tiers, escrowByMark, townSha });
    const late = carriedPastTheClose(verdict.refused, { claimOf: (id) => claimById.get(String(id)), closesAt: win.closes_at });
    // A mover is judged in both passes; the receipt counts each claim once.
    for (const c of verdict.commons) commonsSeen.add(c.slug);
    for (const c of verdict.unchecked) uncheckedSeen.add(c.slug);
    const carriedSlugs = [...(escrowSeen?.carried ?? []), ...late.carried.map((r) => r.slug)];
    escrowSeen = {
      commons: commonsSeen.size,
      refused: [...(escrowSeen?.refused ?? []), ...late.refused.map((r) => r.slug)],
      unchecked: [...uncheckedSeen],
      ...(carriedSlugs.length ? { carried: carriedSlugs } : {}),
      town_sha: townSha,
    };
    for (const r of late.refused) decide(r.id, "refused", r.check);
    for (const r of late.carried) { decide(r.id, "carried"); carriedOver.push(r); }
    // The strings are composed by `escrowLines`, not here, because this file is
    // a script and a line composed here is watched by nothing — which is how
    // the first cut of the UNCHECKED line came to print `[object Object]` over
    // an array of candidate objects while its sibling and the receipt both
    // mapped to `.slug` correctly.
    for (const line of escrowLines({ ...verdict, refused: late.refused, carried: late.carried }, townSha)) console.log(`  ⚑ ${line}`);
  }
  // The claims 5.7 reads as movers, by the same test it reads them with.
  // Positioned ground by the class chain: a moved `kind: thing` is a mover exactly as a moved `kind: sited` is.
  const isMover = (c) => amends.has(String(c.id)) && isGround({ kind: c.class, at: c.geometry?.at }, classes);
  await escrowGate(isMover);   // 5.5a

  // 5.7 · THE CARRY (POS-441, ruled by Darko 2026-10-07: "That should just always
  //     be the default rule"). An amend that MOVES a standing mark carries the
  //     marks inside it that belong to the same household — they keep their place
  //     relative to it — and another household's marks never move. Decided here,
  //     against the store's pre-state, because the store composes no frames: a
  //     rider moves only if this transaction writes it (carry.mjs § why the
  //     store has to write it). It replaces the move guard, which refused every
  //     such move outright.
  //
  //     LAST OF THE GATES, deliberately, for 5.6's reason: a mover refused above
  //     carries nothing, and its riders must not be judged on its behalf.
  //
  //     ONE ACT, ALL OR NOTHING. A rider that cannot move refuses the whole move,
  //     named (Q4): one with its own claim waiting in this window, one with no
  //     position, one whose owner the roll does not name (materialize would throw
  //     and take the window down), and a carried parcel that would land on another
  //     standing parcel or a parcel claim locking now (the exclusion constraint
  //     would do the same).
  const carries = new Map();   // mover claim id -> its plan (carry.mjs § carryPlan)
  {
    const movers = pending
      .filter((c) => !outcomes.has(c.id) && isMover(c))
      .map((c) => ({ claimId: String(c.id), slug: slugOf(c), next: c.geometry }));
    if (movers.length) {
      const { rows: standingRows } = await q(
        `SELECT id::text, slug, kind, owner, household, geometry, parent::text, data, body
           FROM marks WHERE status = 'standing'`);
      const waiting = new Set(pending.filter((c) => !c.data?._adopted).map((c) => slugOf(c)).filter(Boolean)); // an adoption moves nothing, so it never pins a rider (POS-1941)
      const plans = carryPlan({ rows: standingRows, movers, waiting, houseOf: await liveHouseOfVia(q), classes });
      const moving = new Set([...plans.values()].flatMap((p) => [p.slug, ...p.riders.map((r) => r.slug)]));
      const notLocking = [...outcomes.keys()].map(String);
      for (const [claimId, plan] of plans) {
        const stuck = [...plan.stuck];
        for (const r of plan.riders) {
          try { await ownerHouseholdFor(q, r.owner); }
          catch { stuck.push({ slug: r.slug, why: `its owner ${r.owner} is not on the town's roll` }); }
          if (r.row.kind !== "parcel" || !r.geometry.extent) continue;
          const box = boxOf(r.geometry.at, r.geometry.extent);
          const { rows: onStanding } = await q(
            `SELECT slug FROM marks WHERE kind = 'parcel' AND status = 'standing' AND bbox && $1::box AND NOT (slug = ANY($2)) LIMIT 1`,
            [box, [...moving]]);
          const { rows: onClaim } = await q(
            `SELECT slug FROM claims WHERE window_id = $1 AND status = 'pending' AND class = 'parcel' AND bbox && $2::box
               AND id::text <> $3 AND NOT (id::text = ANY($4)) LIMIT 1`,
            [windowId, box, claimId, notLocking]);
          const hit = onStanding[0]?.slug ?? onClaim[0]?.slug;
          if (hit) stuck.push({ slug: r.slug, why: `carried, it would overlap the parcel "${hit}"` });
        }
        if (stuck.length) {
          decide(claimId, "refused", `carry: a move carries all of its household's marks inside it or none, and ${stuck.map((s) => `${s.slug} cannot move (${s.why})`).join("; ")}`);
          continue;
        }
        carries.set(claimId, plan);
      }
    }
  }

  // 5.5b · THE ESCROW GATE FOR EVERY CLAIM STILL UNDECIDED, movers included, now
  //     that the window's moves are known (see 5.5): a move 5.7 refused lends no
  //     ground, and a rider stands where its carry puts it. A mover refused here
  //     carries nothing: its plan leaves with it, and only the moves that will
  //     happen are named on the crossing's log.
  {
    const carried = new Map();
    for (const plan of carries.values()) for (const r of plan.riders) carried.set(r.slug, r.geometry);
    await escrowGate(() => true, { carried });
    for (const claimId of [...carries.keys()]) if (["refused", "carried"].includes(outcomes.get(claimId)?.status)) carries.delete(claimId);
    for (const plan of carries.values()) console.log(`  ⚑ carry: ${carrySentence(plan)}`);
  }

  // 6 · everything still undecided LOCKS and materializes. The materialization
  //     itself is `materialize.mjs`'s — the same code the REVIEW lane's ruling
  //     runs, so a mark that arrives by a mind's ruling and one that arrives by
  //     the candle are the same row shape by construction.
  //
  //     ONE CLAIM THAT CANNOT BE FILED REFUSES ITSELF (POS-356, R5). Each claim is
  //     filed under its own savepoint (materialize.mjs § ONE BAD CLAIM), and one
  //     the store says no to is decided `refused` with its `unfileable` sentence
  //     while the rest lock. So the docket's statuses are written AFTER the
  //     filing, never before it: a claim written `locked` with no mark is the
  //     state fold-delta's docket would carry as a lock that never landed.
  //
  //     A MOVER WITH A CARRY PLAN IS NOT FILED HERE: it is filed at 6.1 with its
  //     riders, as one unit (Darko, 2026-10-08).
  const materialize = pending.filter((c) => (outcomes.get(c.id)?.status ?? "locked") === "locked");
  await materializeClaims(q, {
    claims: materialize.filter((c) => !carries.has(String(c.id))), amends, revives, windowId, label: `window ${windowId}`,
    refuseEach: refuseAlone,
  });

  // 6.1 · THE RIDERS, in the same transaction as their mover (POS-441). Each is
  //     its own locked claim superseding its standing mark — the store's amend
  //     law, "every version stays in the log: each is its own claim row" — so
  //     materialize writes it the one lawful way. The claim keeps the rider's own
  //     owner and HOUSE (a carry moves a mark; it never changes whose it is),
  //     spelled as every new row is since the law date: the deriver's
  //     `hh:<slug>` for that owner, never the standing row's old `gh:`/`solo:`
  //     copied forward (POS-457),
  //     and names the act that carried it in `data._carried_by`: the mover's
  //     claim id. The file bookkeeping a seeded row carries (`_fileAt`,
  //     `_origin`) is dropped, as any claim-made row's is: the numbers are world
  //     numbers now, and the write-down frames them (store-writedown.mjs).
  //
  //     THE CARRY GIVES THE RIDER ITS PLACE, so the claim names the mover's act
  //     as the act that gave it (`_place_from`, held.mjs § placeActOf; POS-1929).
  //     Step 6.2 prints a set-down only when its act is later than that one
  //     (hold-through.mjs), so a thing set down and printed before the move stays
  //     where the move carried it, at this settlement and every one after, and a
  //     set-down made after the move still prints. Without it the rider kept the
  //     act of its last version, older than its set-down, and 6.2 printed the old
  //     set-down over the carry. A mover with no act on record names none, and the
  //     rider keeps what it had.
  //
  //     ONLY WHERE IT RODE. The riders are chosen from the rows as they stand, and a
  //     row's place can be older than a set-down that is waiting to be printed: the
  //     thing was set down elsewhere before the crate laid around its old place
  //     moved, so the crate never held it. Such a rider (hold-through.mjs §
  //     setDownsWaiting, the same reading 6.2 makes) is filed as before, naming no
  //     act, and 6.2 prints its set-down.
  //
  //     ONE MOVE, ONE UNIT (POS-356, ruled by Darko 2026-10-08). The mover's
  //     filing, its riders' claim rows and their filing share one savepoint. If
  //     any of it is refused (a constraint, a cycle, a revive no longer retired),
  //     the savepoint is rolled back: no rider claim row survives, every rider
  //     stays where it stands, and the mover alone is refused `unfileable`,
  //     naming the rider and the constraint. Any other error refuses the window.
  //     The savepoint's name is its own, because the per-claim one nests inside.
  const carriedMoves = [];
  // asked only when some move carries something: a move with no riders has nobody to ask about
  const leftBefore = [...carries.values()].some((p) => p.riders.length) ? await setDownsWaiting(q, { windowId }) : new Set();
  for (const c of materialize) {
    const plan = carries.get(String(c.id));
    if (!plan) continue;
    let failed = null;
    const fail = (x, check) => { failed ??= { x, check }; };
    await q("SAVEPOINT file_one_move");
    await materializeClaims(q, { claims: [c], amends, revives, windowId, label: `window ${windowId}`, refuseEach: fail });
    const riderClaims = [], riderAmends = new Map();
    const carryAct = placeActOf(c.data);
    for (const r of failed ? [] : plan.riders) {
      const { _fileAt, _origin, ...data } = r.row.data ?? {};
      // The rider's house, resolved BEFORE the insert's try: a NO_SUCH_HOUSE
      // carries no SQLSTATE, so inside the try it would rethrow and refuse the
      // whole window. A rider the roll does not name refuses its move, alone
      // (Darko, 2026-10-08: a mover and its riders are one unit). 5.7 checks this
      // first today; the ruling holds here too, whatever runs before it.
      const house = await houseOrRefusal(q, r.row.owner);
      if (house.check) { fail({ slug: r.slug }, house.check); break; }
      try {
        const { rows: [rc] } = await q(
          `INSERT INTO claims (window_id, slug, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, parent, supersedes)
           VALUES ($1, $2, $3, $4, $5, 'locked', now(), $6, $7, $8, 0, $9, $10, $11)
           RETURNING *`,
          [windowId, r.slug, r.row.kind, r.row.owner, house.household, r.row.body ?? null, JSON.stringify(r.geometry),
            r.geometry.extent ? boxOf(r.geometry.at, r.geometry.extent) : null,
            JSON.stringify({ ...data, _carried_by: String(c.id), ...(carryAct == null || leftBefore.has(r.slug) ? {} : { [PLACE_FROM]: { act: String(carryAct) } }) }), r.row.parent ?? null, r.row.id]);
        riderClaims.push(rc);
        riderAmends.set(String(rc.id), { id: r.row.id });
      } catch (err) {
        const check = unfileableCheckOf(err, { slug: r.slug });
        if (!check) throw err;
        fail({ slug: r.slug }, check);
        break;
      }
    }
    if (!failed && riderClaims.length)
      await materializeClaims(q, { claims: riderClaims, amends: riderAmends, windowId, label: `window ${windowId} carry of ${plan.slug}`, refuseEach: fail });
    if (failed) {
      await q("ROLLBACK TO SAVEPOINT file_one_move");
      await q("RELEASE SAVEPOINT file_one_move");
      const who = slugOf(failed.x);
      const why = failed.check.replace(/^unfileable: /, "").replace(" Nothing else waited on it.", "");
      refuseAlone(c, who === plan.slug ? failed.check : `unfileable: the move of ${plan.slug} couldn't carry ${who}: ${why}`);
      continue;
    }
    await q("RELEASE SAVEPOINT file_one_move");
    carriedMoves.push({
      claim: String(c.id), slug: plan.slug, dx: plan.dx, dy: plan.dy,
      carried: plan.riders.map((r) => ({ slug: r.slug, from: r.from, to: r.to })),
      stayed: plan.stayed,
      sentence: carrySentence(plan),
    });
  }
  for (const u of unfiled) console.log(`  ⚑ refused alone: ${u.slug} — ${u.check}`);

  // 6.15 · THE LATE STAMP (POS-1776; Darko, 2026-12-22: "yes, at the next settlement"). A mark the last window took for having
  //     no stamps, with stamps behind it at THIS window's pin, goes back where it stood: they landed after that window had read
  //     the ledger. So does one whose hearing no window since could give, for want of the ledger. materialize.mjs § restoreLateBacked carries the rule and what it never undoes.
  //
  //     AFTER THE CLAIMS, because the docket decides its own marks first. BEFORE THE HOLD, THE STANDING AND STEP 7.5, so a mark
  //     that is back is judged by all of them as one that stands: a take made in the gap is printed, a withdrawal takes it, the
  //     limits count it, and the seal holds it.
  //
  //     WHERE ITS FILE GOES is asked first, of the World's history. That checkout is another job's (the law pen's), so it may be missing,
  //     behind or in use: then the mark waits, by name, and nothing else in the window does.
  let places = new Map();
  const placesOf = async (marks) => (places = await savedPlacesOf(q, { window: windowId, slugs: marks.map((m) => m.slug), restored: marks, repos: [worldHistory, worldRepo] }));
  const { late, drafts: lateDrafts } = await restoreLateBacked(q, { windowId, townSha, placesOf });
  for (const r of late.restored) console.log(`  ⚑ late stamp: ${r.slug} — back where it stood: ${r.stamps}✦ behind it at town ${String(townSha).slice(0, 8)}, landed after window ${r.left_window} read the ledger at ${String(r.left_town_sha ?? "?").slice(0, 8)}${lateDrafts.get(r.slug) === "set_aside" ? "; its returned draft set aside" : lateDrafts.get(r.slug) === "kept" ? "; its household still holds a draft of it, left as it is" : ""}${places.get(r.slug)?.path ? `; its old place is ${places.get(r.slug).path}` : ""}`);
  for (const r of late.not_restored) console.log(`  ⚑ late stamp: ${r.slug} NOT restored (${r.stamps}✦ behind it) — ${r.why}`);
  for (const r of late.unchecked) console.log(`  ⚑ late stamp: ${r.slug} UNCHECKED, still out, and asked again at the next settlement — ${r.why}${places.get(r.slug)?.detail ? ` (${places.get(r.slug).detail})` : ""}`);

  // 6.2 · THE HOLD WRITE-THROUGH (POS-688, Darko 2026-10-18 20:58; W1 a). A held
  //     thing is published but unplaced: printed with `held_by` and no at/extent,
  //     and a drop prints a fresh at where the dropper stood. The hold record is
  //     written through as claims of its own, after every claim and move above has
  //     filed (so it is compared with the rows as this window leaves them), each
  //     under its own savepoint: one the store refuses is a note, never the window.
  //     hold-through.mjs carries the law and the cases it never prints.
  const held = await writeHoldThrough(q, {
    windowId, houseOrRefusal, boxOf: (g) => boxOf(g.at, g.extent), liveHouseOf: () => liveHouseOfVia(q),
    materialize: ({ claims, amends, refuseEach }) => materializeClaims(q, { claims, amends, windowId, label: `window ${windowId} hold write-through`, refuseEach }),
  });
  for (const h of held.printed) console.log(`  ⚑ hold: ${h.slug} — ${h.why}`);
  for (const h of held.returned ?? []) console.log(`  ⚑ hold: ${h.slug} — returned to its owner ${h.owner} (${h.to.parcel ? `onto ${h.to.parcel}` : "into their hands"}): they asked for it back (act ${h.act})`);
  for (const n of held.notes) console.log(`  ⚑ hold, not printed: ${n}`);

  // The docket's statuses, written once every claim and every move has settled.
  const sixCount = { locked: 0, refused: 0, held_review: 0, retracted_before_close: 0, pending_carried: 0 };
  for (const c of pending) {
    const o = outcomes.get(c.id) ?? { status: "locked", refusal_check: null };
    // A carried claim is not decided here: it stays pending and moves to the
    // next window once that window exists (below, after it is opened).
    if (o.status === "carried") { sixCount.pending_carried += 1; continue; }
    await q("UPDATE claims SET status = $2, refusal_check = $3, decided_at = now() WHERE id = $1",
      [c.id, o.status, o.refusal_check]);
    sixCount[o.status === "locked" ? "locked" : o.status === "held_review" ? "held_review" : "refused"] += 1;
  }

  // What each revive overwrote, on the window's own record: the row now says what
  // is true today, and this is where its retirement stays readable.
  const revived = materialize.filter((c) => revives.has(String(c.id)) && outcomes.get(c.id)?.status !== "refused").map((c) => {
    const was = revives.get(String(c.id));
    return { slug: slugOf(c), id: was.id, retired_window: was.retired_window, locked_window_before: was.locked_window };
  });

  const { rows: [{ count: retracted }] } = await q(
    "SELECT COUNT(*)::int AS count FROM claims WHERE window_id = $1 AND status = 'retracted'", [windowId]);
  sixCount.retracted_before_close = retracted;

  // 7 · THE STANDING RECOMPUTE — the window's last act, after everything this
  //     window materialized is in the register.
  //
  //     RULING (Wright, 2026-08-28 eve, on the replay gate's finding 4):
  //     "tier = recompute-at-close, per the dials' own cadence ('derived weight
  //      moves at the next Settlement'); the standing walk ports as a spatial
  //      query; the replay gate is the judge."
  //
  //     The finding it closes: "`data.tier` is not a field of the record — it is
  //     what the fold says after resolving the whole world, and 1.0 recomputes it
  //     for all 960 records at every settlement. 2.0 writes it once, at
  //     materialization, and never revisits it."
  //
  //     ALL STANDING MARKS, not this window's. That is the whole point: standing
  //     is a fact about the ground a mark stands on, so a NEIGHBOUR's parcel
  //     landing in this window moves marks nobody claimed —
  //     `berthillon/le-petit-berthillon` went `market → home` with every authored
  //     byte identical, because `berthillon/chez-antoine` gave the walk sovereign
  //     ground to stop at.
  //
  //     INSIDE THIS TRANSACTION, because a recompute that could land after the
  //     window closed would be a second pen writing the register, and the
  //     determinism property ("every window's outcome is reproducible from
  //     (claims, law_sha, town_sha)") would stop being true of `marks`.
  //
  //     ONLY THE ROWS THAT MOVED are written, and the count is a receipt: a
  //     recompute that touched every row every window would tell a reader nothing
  //     about whether the world moved.
  //
  //     The walk itself is `materialize.mjs`'s, shared with the REVIEW lane for
  //     the same reason step 6 is: a ruling that grants ground has to move the
  //     neighbours' standing exactly as a clearing does.
  const { standing, moved, notes, containment: containmentSeen } = await recomputeStanding(q);
  for (const n of notes) console.log(`  ⚑ standing: ${n}`);

  // 7.5 · THE SETTLEMENT'S LAST TWO DECISIONS, BEFORE ITS SEAL (POS-1025; Darko
  //     2026-11-13, POS-1025/c: "What publishes is decided inside the settlement
  //     and stays fixed"). The withdrawal its owner asked for, and the commons
  //     mark with no stamps behind it, both used to leave canon AFTER the seal (the
  //     sweep, then retire-unpublished feeding the store back). They leave here,
  //     with the same causes and the same return to drafts, the registry kept as
  //     the sweep kept its file, and the standing walked again when ground left.
  //     The world's unpublish rule is read at the pinned law, never copied; an
  //     input the store cannot answer keeps the mark and is named on the receipt.
  //     settlement-decides.mjs is the step.
  //
  //     AND WHAT ITS WORDS AND LIMITS TAKE AWAY (port 5; Rivet 2026-11-22 01:11Z: "carry existing town/R11 removal
  //     outcomes before seal; no new eligibility"). The settlement's own fold (world-settlement.mjs §
  //     settlementTakesAway), asked over the World about to be saved, at the number this decision takes: each mark it
  //     takes away is held by the seal (never printed, never registered, its store row kept, as w48 withheld it), and
  //     its town returns are saved with the decision for the settlement crossing to pay (POS-1025/d, "Save first,
  //     then pay"). A fold that cannot run here holds w48's fallback, the over-limit forecasts, and says so.
  let prepared = null, settlementNumber = null, stances = null;
  const takeAway = async () => {
    prepared = await sealPrepare(q);
    const provisional = await provisionalHeader(q);
    ({ rows: [{ next: settlementNumber }] } = await q(NEXT_SETTLEMENT_SQL));
    stances = await stancesAtSeal({ query: q }, { env: process.env, number: Number(settlementNumber) });
    const header = { ...provisional, id: null, settlement: Number(settlementNumber), stances,
      digest: `decision:${windowId}:${provisional.marks_digest}:${provisional.register_digest}:${provisional.stance_through ?? "-"}` };
    try {
      if (!worldRepo) throw new Error("no --world-repo: the settlement's fold has no engine here");
      return await takeawaysBeforeSeal(q, await settlementTakesAway({ query: q }, header, { worldRepo, townRepo, decide: true }));
    } catch (e) {
      return takeawaysBeforeSeal(q, null, { unread: `the settlement could not be folded before its seal: ${String(e?.message ?? e).slice(0, 240)}` });
    }
  };
  const { log: filed, ...decided } = await settlementDecides(q, { windowId, townSha, lawSha, worldRepo, worldHistory, takeAway, restored: late.restored });
  for (const s of decided.withdrawn) console.log(`  ⚑ settlement: ${s} withdrawn by its owner — retired (${WITHDRAW_CAUSE})${(decided.over_hold_printout ?? []).includes(s) ? ", over this window's hold printout (WLD-179: withdrawal wins)" : ""}`);
  for (const s of decided.unpublished) console.log(`  ⚑ settlement: ${s} a commons mark with no stamps behind it — retired (${UNPUBLISH_CAUSE}), back to its household's drafts`);
  for (const u of decided.unchecked ?? []) console.log(`  ⚑ settlement: ${u.slug} UNCHECKED for the commons rule (kept) — ${u.why}`);
  // POS-2003: what a settlement printed while it couldn't read the World's rules, registered at this one
  for (const c of decided.registry?.caught_up ?? []) console.log(`  ⚑ settlement: ${c.slug} printed at window ${c.locked_window} while the World's rules couldn't be read — registered now (${c.class})`);
  if (decided.registry?.caught_up_unchecked) console.log(`  ⚑ settlement: ${decided.registry.caught_up_unchecked}`);
  if (decided.restanding) console.log(`  ⚑ settlement: the standing walked again after ${decided.withdrawn.length + decided.unpublished.length} retirement(s): ${decided.restanding.moved} moved`);

  // 8 · THE SEAL — the World this window leaves, copied into the store's
  //     snapshot tables in THIS transaction (054_world_snapshots.sql).
  //
  //     RULED (Darko, 2026-10-04, POS-337 R1): "Each 12-hour clearing writes a
  //     content-addressed snapshot of every standing mark in the same transaction
  //     that writes the marks, so the two can never disagree." And ("Agreed on
  //     2"): the step is a PURE SQL COPY of the rows the clearing just wrote. No
  //     engine, no fold, no files; the computed World is built outside, later.
  //
  //     AFTER STEP 7, because step 7 is the window's last write to `marks` (it
  //     moves `data.tier`, which the fold reads), so the copy is of the register
  //     as the window leaves it. A failed seal throws like any other step and the
  //     window rolls back whole: a clearing without its snapshot does not happen.
  //
  //     AND THE HOUSEHOLD REGISTER BESIDE IT (POS-410, 064; Darko 2026-10-05:
  //     the snapshot keeps the atomic upstream sources). The register rows as
  //     they stand at the seal, so a past World folds with the past's houses.
  //
  //     AND WHETHER STANCES COUNT AT IT (POS-364, 072; Darko 2026-10-09, the
  //     conservative cutover; Wright: decide once, at the seal). The cutover
  //     this job holds (TOWN_STANCE_CUTOVER, from its own unit's env) against
  //     the settlement this crossing makes, recorded on the header and covered
  //     by its digest. Every reader reads the record; nothing recomputes it.
  //
  //     AND ITS NUMBER (095, POS-1025; Darko 2026-11-13, "Every settlement"): the
  //     seal allocates the settlement this window IS, quiet or not, under the
  //     candle lock this transaction already holds, and the decision above is made
  //     at that number. A rolled-back window takes none; the settlement unit prints
  //     and tags exactly this number, and a retry of its printout reuses it.
  //
  //     SAVED, NOT SEALED (POS-1025/d; Darko 2026-11-21, "Save first, then pay"; Wright 2026-11-22 03:26Z: "the
  //     office seals the saved decisions in number order"). This transaction writes the header it decided, whole and
  //     with its digest, into settlement_decisions (095 § 4), beside the removal's day and its town returns, and
  //     commits it with the window's close. The settlement crossing pays the returns and then seals exactly this
  //     header (world2/tools/settlement-seal.mjs): before any stamp moves the decision stands, and a retry repeats it.
  //     The candle never waits for that seal.
  //
  //     THE SEAL'S HELD LIST (095 `held`; POS-1025, Wright 2026-11-22 00:13Z): what this settlement decided not to
  //     publish, covered by its digest: what its words and limits take away (port 5), then WLD-230's filing holds.
  //     The printout writes none of it.
  const takenHeld = decided.taken_away ?? [];
  const takenSlugs = new Set(takenHeld.map((h) => h.slug));
  const filingHeld = sealedFilingHeld(decided.filing_held, takenSlugs);
  const sealHeld = [...takenHeld, ...filingHeld];
  const decidedAt = new Date();
  const sealed = await saveDecision(q, { windowId, stances, settlement: Number(settlementNumber), held: sealHeld,
    day: townDate(decidedAt), townReturns: decided.town_returns ?? null, at: decidedAt, prepared });
  const header = sealed.header;
  for (const h of takenHeld) console.log(`  ⚑ held: ${h.slug} — taken away by the settlement (${h.held}${h.mark && h.mark !== h.slug ? `, with ${h.mark}` : ""}); not published, its store row kept`);
  for (const h of filingHeld) console.log(filingHeldWords(h, filed.returning, filed.parentDirs.get(h.slug), filed.sameBatch.has(h.slug)));
  for (const r of decided.town_returns ?? []) console.log(`  ⚑ town return: ${r.mark} (${r.leaving.length} mark(s)) is S${sealed.settlement}'s removal, saved for the settlement crossing to pay on ${sealed.day}`);
  if (decided.takeaway?.unread) console.log(`  ⚑ takeaway: ${decided.takeaway.unread}; held the clearings' over-limit forecasts instead (${(decided.takeaway.withheld_by_forecast ?? []).length})`);
  console.log(`  ⚑ decision: ${header.marks} standing mark(s), ${sealed.new_versions} new version(s), register ${sealed.register_rows} row(s) (${sealed.new_register_versions} new), digest ${String(header.digest).slice(0, 12)}; settlement S${sealed.settlement}, saved for the settlement crossing to seal`);
  // And whether the law it was sealed on carries ruling B (world#171): a cutover
  // sealed on an older law returns every stance-opposed mark with its children,
  // for good (DEPLOY.md § 072, step 0).
  const b = lawCarriesRulingB(worldRepo, header.law_sha);
  console.log(`  ⚑ stances: ${stances.counted ? "COUNTED" : "not counted"} at S${stances.settlement_inferred ?? "?"} (${stances.how}), cutover ${stances.cutover ?? "unset"}; law ${String(header.law_sha ?? "-").slice(0, 12)} ${b === true ? "carries ruling B" : b === false ? "does NOT carry ruling B (world#171)" : "unread for ruling B (no --world-repo, or the sha is not in it)"}`);

  // WHAT THIS SETTLEMENT COULD NOT CHECK AGAINST ITS LAW (POS-2061; Wright, 2026-12-30: "A settlement that couldn't
  // check 1,224 marks shouldn't read as clean"). The four law checks each keep their own safe fallback when the law
  // cannot be read (the commons rule keeps a mark, the fold holds the forecasts, a parcel claim locks unjudged, ruling B
  // reads unread), and each already names it in its own block above. This is their one account, on the result itself:
  // how many marks went unchecked, and why. Nothing here changes what any check decided.
  const notChecked = notCheckedOf({ lawSha, commons: decided.unchecked, takeaway: decided.takeaway, parcelCap: capSeen, rulingB: b });
  console.log(notChecked ? notCheckedLine(notChecked) : `  ⚑ not checked: 0 mark(s) against the law at ${String(lawSha ?? "-").slice(0, 12)}; every check read it`);

  // Close, pin, open the successor.
  //
  // `receipts` is REPLACED, so anything already written there has to be carried
  // forward by name. Today that is `review_rulings` — a mind's ruling on a
  // `held_review` contest lands on the OPEN window's receipts as it happens
  // (`review-rule.mjs`), and this UPDATE would otherwise erase the record of a
  // decision the town made inside this window. A receipt a later write silently
  // drops is worse than one nobody wrote.
  const carried = Array.isArray(win.receipts?.review_rulings) ? win.receipts.review_rulings : null;
  await q(
    `UPDATE windows SET status = 'closed', cleared_at = now(), law_sha = $2, town_sha = $3, receipts = $4
     WHERE id = $1`,
    [windowId, lawSha, townSha, JSON.stringify({
      six_count: sixCount,
      ...(carried ? { review_rulings: carried } : {}),
      computed_against: { law_sha: lawSha, town_sha: townSha },
      // The escrow gate's own account, including what it could NOT check — a
      // crossing that locked commons claims unchecked must say so on the record
      // and not only on a console nobody kept.
      ...(escrowSeen ? { escrow_presence: escrowSeen } : {}),
      // THE PARCEL CAP's own account, including the crossing that could not ask
      // it. Same rule as the escrow gate one line up: a window that locked parcel
      // claims unchecked must say so on the record and not only on a console
      // nobody kept. `world_sha` is here because a gate that refuses a resident's
      // ground has to name the law-as-of it refused against.
      ...(capSeen ? { parcel_cap: capSeen } : {}),
      // WHAT IT COULD NOT CHECK (POS-2061): the four law checks' one account, present only when one of them did not read or judge.
      ...(notChecked ? { not_checked: notChecked } : {}),
      ...(revived.length ? { revived } : {}),
      // THE LATE STAMP's own account (POS-1776, step 6.15): each mark brought back, the window that took it, the ledger commit each
      // window read and the stamps counted at this one; and each it did not bring back, with why.
      ...(late.restored.length || late.not_restored.length || late.unchecked.length ? { late_stamp: late } : {}),
      // The claims the store would not file, each refused alone (POS-356).
      ...(unfiled.length ? { unfileable: unfiled } : {}),
      // THE CARRY's own account (POS-441): each move, what it carried and what of
      // other households' stayed — the one act, its riders named on the record.
      ...(carriedMoves.length ? { carried: carriedMoves } : {}),
      // THE HOLD WRITE-THROUGH's own account (POS-688): the cutoff the reads place
      // things by (held.mjs § placeOf), what this window printed, and what it would not.
      ...(held.hold_through != null ? { hold_through: held.hold_through } : {}),
      ...(held.printed.length ? { hold_printed: held.printed } : {}),
      ...(held.returned?.length ? { hold_returned: held.returned } : {}),
      ...(held.notes.length ? { hold_not_printed: held.notes } : {}),
      // THE SETTLEMENT'S OWN ACCOUNT (POS-1025, step 7.5): what left canon by which door, what went back to
      // drafts, what the commons rule could not check, and the registry it kept.
      settlement: decided,
      // The decision this window saved (095 § 4), which the settlement crossing seals in number order.
      decision: { settlement: sealed.settlement, day: sealed.day, digest: header.digest, marks_digest: header.marks_digest, marks: header.marks,
        new_versions: sealed.new_versions, register_digest: header.register_digest, register_rows: sealed.register_rows,
        held: (header.held ?? []).length, town_returns: (sealed.town_returns ?? []).length, sealed_by: "the settlement crossing (settlement-seal.mjs)" },
      standing: {
        recomputed: standing.length, moved: moved.length,
        // Capped, because the receipt is evidence and not an export: the first
        // recompute over a freshly floored store can move hundreds of rows, and a
        // window row is not where that list belongs. The count is exact.
        moves: moved.slice(0, 25),
        // What the containment index could speak for (016_marks_bbox_gist.sql).
        // `indexed: false` is a crossing that paid the old price for the walk
        // because the migration is not applied — the one state that otherwise
        // shows up nowhere but the clock.
        containment: containmentSeen,
        ...(notes.length ? { notes } : {}),
      },
    })]);
  await q(
    `INSERT INTO windows (id, opens_at, closes_at, status)
     VALUES ($1, $2, $2::timestamptz + interval '12 hours', 'open')
     ON CONFLICT (id) DO NOTHING`,
    [windowId + 1, win.closes_at]);
  // THE CARRIED CLAIMS JOIN THE WINDOW JUST OPENED (postmark#5406), still
  // pending, so the docket shows them and the next clearing judges them.
  if (carriedOver.length) {
    await q("UPDATE claims SET window_id = $2 WHERE id::text = ANY($1) AND status = 'pending'",
      [carriedOver.map((r) => String(r.id)), windowId + 1]);
    for (const r of carriedOver) console.log(`  ⚑ carried: ${r.slug} (filed ${r.submitted_at}) pending into window ${windowId + 1}`);
  }

  if (has("--dry-run")) {
    await q("ROLLBACK");
    console.log(`DRY RUN window ${windowId}: ${JSON.stringify(sixCount)}; standing recomputed over ${standing.length}, ${moved.length} moved (rolled back)`);
  } else {
    await q("COMMIT");
    console.log(`CLEARED window ${windowId} @ law ${lawSha?.slice(0, 8) ?? "∅"} town ${townSha?.slice(0, 8) ?? "∅"}: ${JSON.stringify(sixCount)}; standing recomputed over ${standing.length} mark(s), ${moved.length} moved${moved.length ? ` (${moved.slice(0, 3).map((m) => `${m.slug} ${m.from}→${m.to}`).join(", ")}${moved.length > 3 ? ", …" : ""})` : ""}; window ${windowId + 1} open`);
  }
} catch (err) {
  await q("ROLLBACK").catch(() => {});
  console.error(`CLEARING FAILED window ${windowId}: ${err.message} — nothing moved (one transaction, gold §1: "a transaction instead of a rebase pipeline that wedges when a process dies")`);
  process.exit(1);
} finally {
  await client.end();
}
