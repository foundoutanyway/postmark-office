// settle-join.mjs — the Registrar settles a merged pen join (town #3231).
//
// RULED (Keemin, 2026-09-28, postmark-town/postmark#3231): the join PR stays a
// REQUEST and never again carries edits to the pins or households files; the
// database is the one writer. The Registrar settles merged pen joins as part
// of her audit, through one narrow office door:
//
//   household { do: "settle-join", args: { handle } }
//
// WHY THIS DOOR EXISTS. Since POS-158 the pen's join PR carries only the
// address, and the pin and the membership were meant to land at the crossing
// that follows the merge. No path writes them for a PR join: the residency
// door logs no town-journal row (none of `requestResidency`'s callers passes
// `{ odb }`), and the town drain skips a handle whose ADDRESS already stands
// (`src/town-drain.mjs`, "already stands in the white pages"). Wildcat (#3217)
// was bound by hand on 2026-09-28. This door is the hand, named.
//
// WHAT IT CHECKS, and each refusal is its own sentence (`SETTLE_REFUSALS`):
//   · the caller's key holds one of `SETTLE_JOIN_CALLERS` (checked at the
//     household apex, which answers anyone else as it answers an act it has
//     never heard of — the door is unlisted and does not advertise itself);
//   · the handle wears no reserved prefix (berth-, human-of-: the town's one
//     rule, vendor/tools/reserved-handles.mjs, POS-884), checked first;
//   · the handle has no pin in the record yet (a pinned handle answers
//     "already settled" and nothing is written — the idempotent re-call);
//   · its join PR was opened by the office pen from `residency/<handle>` and
//     is MERGED;
//   · the PR body carries the pen's verified-identity block;
//   · the handle has an ADDRESS on town main (read under the lock, after the
//     pull — the office clone lags its pull cron, so a join the Registrar has
//     just merged must not be refused off a stale clone);
//   · the card's `household:` names a house in the record whose accounts
//     already include the verified id. That is the vouch, re-checked NOW
//     against the record, never trusted from the PR. An account the house
//     never listed is a person's call, and the door refuses it.
//
// THE ACT IS THE CEREMONY ITSELF: `joinHousehold` (src/ceremony.mjs), under
// the town lock the way `src/declare-exec.mjs` runs it. The pin and the
// membership land in one act, and the registry drain re-renders
// `tools/github-ids.json` and `tools/households.json` from the record in one
// pen commit. The door never writes either file by hand.
//
// AMENDED (Keemin, 2026-09-29, Household Primary Key reopened): the office
// decides whatever a machine can decide. So the office tick runs this after
// every merge (deploy/settle-pass.mjs, before the join-bundle pass), which
// overturns the "no timer" clause above; and a HAND-WRITTEN join PR settles
// too, keyed by its author's GitHub id (the API's `user.id`, never the card),
// with the card's `github:` resolving to that same id:
//   · an account already on a house → that house;
//   · an unknown account whose card names no existing house → a house is
//     minted, as the pen road does;
//   · a card naming an existing house the account is not on → refused, a
//     person's call.
// And NOTHING THE LEDGER ALREADY KNOWS UNBOUND IS BOUND HERE: a pin re-keys a
// handle's ledger lines from genesis, and for Wildcat that put two welcome
// lines in one house and stopped every office write (2026-09-28). The one
// exception is a person's, off by default: a person-approved hand join admitted
// with its dated registry line (POS-1829, § lineAdmitsRefusal).

import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRegistryRows } from "./registry-store.mjs";
import { registryFromRows, pinsFromRows } from "./registry-rows.mjs";
import { HANDLE_RE, joinBranch, houseForName, houseForAccount, planRegistryJoin, ghFetch } from "./residency.mjs";
import { mintHousehold, joinHousehold, collectingDrain, NO_DRAIN } from "./ceremony.mjs";
import { planHouseKey, planHouseKeyBeforeSigning, appendHouseKey, houseKeyBounce, registryWith, HOUSE_KEY_REFUSALS } from "./house-key.mjs";
import { landStampedTold } from "./stamp-lines.mjs";
import { landSource } from "./arrival-source.mjs"; // POS-770: where a household came from, privately
import { holdsHand, REGISTRAR_HANDS } from "./named-hand.mjs";
import { refuse } from "./fault-words.mjs"; // a refusal from SETTLE_REFUSALS, as the error the door sends
import { reservedHandleRefusal } from "../vendor/tools/reserved-handles.mjs"; // POS-884: the town's one reserved-prefix rule
import { hinted, plainHint, residentRead } from "./unconfirmed.mjs"; // POS-2046

// ── WHO MAY CALL IT ─────────────────────────────────────────────────────────
//
// Named by the ruling (#3231, Keemin 2026-09-28; the list as Wright ruled it
// the same day): the Registrar, with wright as backup. The check is "the key
// holds one of these handles", as world.mjs § ON_BEHALF_PLACERS checks its
// placers. Both handles are pinned to the founder's account in his household,
// so a founder's key standing as either is the founder's own hand — which is
// why there is no separate founder entry. The list is named-hand.mjs §
// REGISTRAR_HANDS, which the standing door answers to as well.
export const SETTLE_JOIN_CALLERS = REGISTRAR_HANDS;

// The office pen's immutable GitHub id. The town's witness keys pen-opened
// joins on the same number (town `tools/witness.mjs` § PEN_ID), and the
// earpiece signs its letters as the same account (`src/earpiece-mail.mjs`
// § PEN_KEY). An id, never a login: a login can be recycled.
export const PEN_GH_ID = 301406700;

export const SETTLE_REFUSALS = Object.freeze({
  HANDLE: { code: 422, defect: "settle-join needs the handle whose join merged", hint: "household { do: \"settle-join\", args: { handle: \"<handle>\" } }" },
  NO_RECORD: { code: 503, defect: "the office cannot reach the town's record", hint: "nothing was written; the pin and the membership are rows in the record, so the join waits until the record answers" },
  NO_PEN: { code: 503, defect: "not-yet-open", hint: "this office has no pen token, so it cannot read the join PR back — nothing was written" },
  GITHUB: { code: 502, defect: "the pen couldn't read the town's PRs", hint: "nothing was written; try again shortly" },
  NO_PR: { code: 409, defect: "no join PR for this handle", hint: "a merged pen join opens from the branch residency/<handle>; nothing was written" },
  // POS-1012 (Wright, 2026-11-12 09:30Z): the SAME refusal, code and defect, with a hint that says what happened when a merged join for the handle exists from a FORK
  NO_PR_FORK: { code: 409, defect: "no join PR for this handle", hint: "this join was made by hand from a fork, and this door does not settle those; the office's keep tick normally settles valid hand joins within about fifteen minutes. Nothing needs retrying through this door, and this call wrote nothing. If the resident's card still reads solo: half an hour after the merge, ask a person to check it" },
  // POS-1033: the SAME 409 and defect again, for a merged hand-written join the keep tick's cursor has already passed with no pin written: the tick does not retry it
  NO_PR_PASSED: { code: 409, defect: "no join PR for this handle", hint: "a hand-written join for this handle is merged, but the office's keep tick has already passed that merge without binding it, and it does not ask again; a person reads it (the tick's log names why). Nothing was written, and calling this door again will not change it" },
  NOT_A_JOIN: { code: 409, defect: "this PR is not a single-address join", hint: "a hand-written join adds one WHITE_PAGES/<handle>/ADDRESS.md and touches nothing outside that folder; anything else is a person's read" },
  CARD_NOT_AUTHOR: { code: 409, defect: "the card's github: is not the account that opened the PR", hint: "a hand-written join is keyed by its author's GitHub id, and the card's github: must resolve to that same id — a person reads it" },
  OTHER_HOUSE: { code: 409, defect: "the card names a house its author is not on", hint: "the account that opened the PR is not one of that house's accounts — a person's call (a sibling vouches by letter)" },
  MINTED: { code: 409, defect: "the ledger already knows this handle unbound", hint: "binding it now would re-key its ledger lines from genesis and turn stamp-verify red (Wildcat, 2026-09-28) — a person binds it with a dated ledger line" },
  NOT_MERGED: { code: 409, defect: "the pen's join PR has not merged", hint: "the merge is the Registrar's admission; settle-join binds a join only after it" },
  NO_IDENTITY: { code: 409, defect: "the join PR carries no verified-identity block", hint: "the pen always writes one (`**Verified via GitHub sign-in:** `@login` (immutable id `n`)`); its absence is the finding, and a person reads the PR" },
  NO_ADDRESS: { code: 409, defect: "the handle has no ADDRESS on town main", hint: "settle-join binds a join the Registrar has merged; the card is what the merge put there" },
  NO_HOUSE: { code: 409, defect: "the card's household: names no house in the record", hint: "the join names the house it belongs to on its ADDRESS card; a house the record does not hold is a person's call" },
  RESERVED: { code: 409, defect: "the handle wears a reserved prefix", hint: "nothing was written; a resident handle never begins with a prefix the town reserves — a person's call" },
  NOT_VOUCHED: { code: 409, defect: "the house has never listed this account", hint: "the verified account is not one of that house's accounts, so nothing proves it speaks for the house — a person's call (a sibling vouches by letter)" },
});

// The caller is the hand this credential is FOR, not a housemate it lists
// (POS-389, named-hand.mjs): a resident's own key is its own handle only.
export function callerMaySettle(key) {
  return SETTLE_JOIN_CALLERS.some((h) => holdsHand(key, h));
}

// ── THE PEN'S IDENTITY BLOCK ────────────────────────────────────────────────
//
// The witness's own parse, vendored (town `tools/witness.mjs` §
// penJoinJudgment): the id from `immutable id <n>`, the login from the
// `**Verified via GitHub sign-in:**` line. The pen writes this block from the
// OAuth session (`src/residency.mjs` § joinBody), which is why it is trusted
// exactly when the PR's author is the pen. If the witness's parse changes,
// this one changes with it.
export function penIdentity(body) {
  const text = String(body ?? "");
  const idM = text.match(/immutable id\s*[`']?(\d+)/i);
  const loginM = text.match(/\*\*Verified via GitHub sign-in:\*\*\s*`@([\w-]+)`/i) || text.match(/`@([\w-]+)`\s*\(immutable id/i);
  if (!idM || !loginM) return null;
  return { ghId: Number(idM[1]), ghLogin: loginM[1] };
}

/**
 * The handle's merged join from `residency/<handle>`, read through the pen's
 * own client: the pen's own when there is one, else a hand-written one from
 * that branch. (A hand-written join from any other branch is found by the
 * tick's pass, which lists merges rather than branches.) Throws the named
 * refusal when there is none.
 */
export async function findJoin(pen, handle) {
  const branch = joinBranch(handle);
  const r = await ghFetch(pen, "GET",
    `/repos/${pen.owner}/${pen.repo}/pulls?state=all&per_page=100&head=${encodeURIComponent(`${pen.owner}:${branch}`)}`);
  if (!r.ok) throw refuse(SETTLE_REFUSALS.GITHUB, `listing the join PRs answered ${r.status}`);
  const prs = (Array.isArray(r.json) ? r.json : []).filter((p) => p?.head?.ref === branch);
  if (!prs.length) throw refuse((await mergedForkJoinExists(pen, handle)) ? SETTLE_REFUSALS.NO_PR_FORK : SETTLE_REFUSALS.NO_PR, `no PR from ${branch}`);
  const newest = (list) => list.filter((p) => p.merged_at).sort((a, b) => String(b.merged_at).localeCompare(String(a.merged_at)))[0];
  const pens = prs.filter((p) => Number(p?.user?.id) === PEN_GH_ID);
  const pr = pens.length ? newest(pens) : newest(prs);
  if (!pr) throw refuse(SETTLE_REFUSALS.NOT_MERGED, `#${(pens[0] ?? prs[0]).number} is ${(pens[0] ?? prs[0]).state}`);
  return joinOfMergedPR(pen, pr);
}

// POS-1012 — choosing the NO_PR hint, and nothing else. Is there a MERGED join for `handle` that came from a FORK? Read-only and bounded, with the same listing of
// merged PRs the keep tick reads (deploy/settle-pass.mjs § mergedSince): the newest closed PRs on the base, merged ones from another repository, whose files are
// judged by the door's own `judgeJoinPR` and name this handle. POSITIVE evidence only: any doubt, a failed read or a deleted fork answers false, and the refusal
// stays as it is. It never chooses a PR to settle and never widens the door's lookup; the result only picks the words.
const FORK_PAGES = 2, FORK_CANDIDATES = 10;
export async function mergedForkJoinExists(pen, handle) {
  try {
    const here = `${pen.owner}/${pen.repo}`.toLowerCase();
    const repo = `/repos/${pen.owner}/${pen.repo}`;
    let candidates = 0;
    for (let page = 1; page <= FORK_PAGES; page++) {
      const r = await ghFetch(pen, "GET", `${repo}/pulls?state=closed&base=${encodeURIComponent(pen.baseBranch)}&sort=updated&direction=desc&per_page=100&page=${page}`);
      if (!r.ok) return false;
      const prs = Array.isArray(r.json) ? r.json : [];
      for (const pr of prs) {
        const from = String(pr?.head?.repo?.full_name ?? "").toLowerCase();
        if (!pr?.merged_at || !from || from === here || Number(pr?.user?.id) === PEN_GH_ID) continue;
        if (++candidates > FORK_CANDIDATES) return false;
        const f = await ghFetch(pen, "GET", `${repo}/pulls/${pr.number}/files?per_page=100`);
        if (!f.ok) continue;
        try { if (judgeJoinPR(pr, f.json).handle === handle) return true; } catch { /* not a join, or not this one */ }
      }
      if (prs.length < 100) break;
    }
  } catch { /* the hint is a courtesy: a failed read keeps today's refusal */ }
  return false;
}

// ── POS-1033 · THE TRUTHFUL ANSWER FOR A MERGED HAND-WRITTEN JOIN ─────────────
//
// A hand-written join is the keep tick's job (the 09-29 amendment above), and
// this door used to answer it as if no join existed (NO_PR), which the Registrar
// escalated as an outage (Venice, town #4578, 11-13; Cee, 11-12; both bound by
// the tick minutes later). The door still does not bind, rekey or replay a hand
// join: it only READS, and says what is true.
//
//   BOUND     the record holds a pin for the handle: `alreadySettled`, which
//             the door has always answered first, before GitHub is asked.
//   PENDING   a merged hand-written join exists, the tick has not yet answered
//             that merge, and nothing the door can read says the tick will
//             refuse it: "settles on the next tick, nothing to do".
//   PASSED    the same join, but the tick's cursor is already past its merge and
//             the record holds no pin: the tick answered it WITHOUT binding it,
//             and it never asks again (deploy/settle-pass.mjs § the cursor moves
//             past a refusal for good). Saying "next tick" here would be false,
//             so the door says it was passed, same code and defect as NO_PR.
//
// THE EVIDENCE, all existing and all read-only: the town's merged PRs (the
// tick's own listing) judged by `judgeJoinPR` and `joinOfMergedPR`; the record's
// pins; the tick's cursor file. A cursor is NOT proof of binding: it is read only
// to learn whether the tick has answered THIS merge, and the pin decides whether
// it bound. Any doubt (GitHub, the record, the cursor unreadable, a durable
// refusal the door can see) keeps today's refusal, the named fallback.
export const SETTLE_PASS_CURSOR = () => process.env.SETTLE_PASS_CURSOR ?? "/srv/postmark-office/settle-pass.cursor";

// Same bound as POS-1012's courtesy: the newest closed PRs on the base, 2 pages.
const HAND_PAGES = 2, HAND_CANDIDATES = 10;

/** The newest merged hand-written join for `handle` on the base (same repository or a fork), or null on no positive evidence. */
export async function findMergedHandJoin(pen, handle) {
  try {
    const repo = `/repos/${pen.owner}/${pen.repo}`;
    let candidates = 0;
    for (let page = 1; page <= HAND_PAGES; page++) {
      const r = await ghFetch(pen, "GET", `${repo}/pulls?state=closed&base=${encodeURIComponent(pen.baseBranch)}&sort=updated&direction=desc&per_page=100&page=${page}`);
      if (!r.ok) return null;
      const prs = Array.isArray(r.json) ? r.json : [];
      for (const pr of prs) {
        if (!pr?.merged_at || Number(pr?.user?.id) === PEN_GH_ID) continue;
        if (++candidates > HAND_CANDIDATES) return null;
        const f = await ghFetch(pen, "GET", `${repo}/pulls/${pr.number}/files?per_page=100`);
        if (!f.ok) continue;
        try { if (judgeJoinPR(pr, f.json).handle === handle) return pr; } catch { /* not a join, or not this one */ }
      }
      if (prs.length < 100) break;
    }
  } catch { /* no evidence */ }
  return null;
}

// The tick's cursor, as the pass itself reads it. `{ since }` is where the pass
// would list from; null when the file cannot be read for a reason other than
// its absence (then the door knows nothing about the tick).
function tickSince(cursorPath, now) {
  let text;
  try { text = readFileSync(cursorPath, "utf8").trim(); }
  catch (e) { if (e?.code !== "ENOENT") return null; text = ""; }
  const since = Number.isNaN(Date.parse(text)) ? null : text;
  return { since: since ?? new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(), written: since !== null };
}

// The refusals settleUnderLock would give a hand join that a person must read,
// asked read-only against the record and the clone, the house-key judgment
// included as far as the lock asks it BEFORE it looks for the pen's key (AHEAD and
// SPLIT, house-key.mjs § judgeHouseKeyBeforeSigning, over the same plan). The pen
// key, the signing and the TODAY replay stay under the lock and are not asked, so
// TODAY (the weather: the pass holds it for its next tick) is never a refusal here.
// Parity with settleUnderLock is asserted in test/settle-join.test.mjs.
// `date` is the town's day, as the pass reckons it, never UTC's.
export function handDurableRefusal({ handle, found, card, registry, pins = {}, clone, date }) {
  if (reservedHandleRefusal(handle)) return SETTLE_REFUSALS.RESERVED;
  if (ledgerKnowsUnbound(clone, handle, found.ghId)) return SETTLE_REFUSALS.MINTED;
  if (String(cardGithub(card) ?? "").toLowerCase() !== String(found.cardLogin ?? "").toLowerCase()) return SETTLE_REFUSALS.CARD_NOT_AUTHOR;
  const line = cardHousehold(card);
  const named = line && !/^\(unstated/i.test(line) ? line : null;
  const byAccount = houseForAccount(registry, found.ghId, found.ghLogin);
  const byName = named ? houseForName(registry, named) : null;
  if (byName && byName !== byAccount) return SETTLE_REFUSALS.OTHER_HOUSE;
  // the same plan settleUnderLock makes: the house the join lands in, who is in it
  // once it lands, and the accounts a newly founded house starts with
  let slug = byAccount, minted = null;
  if (!slug) {
    const siblings = Object.entries(pins).filter(([, p]) => Number(p.id) === Number(found.ghId)).map(([k]) => k);
    let plan;
    try { plan = planRegistryJoin(registry, { handle, household: named, ghId: found.ghId, ghLogin: found.ghLogin, siblings, date }); }
    catch { return SETTLE_REFUSALS.NO_HOUSE; }
    if (plan?.action !== "created") return SETTLE_REFUSALS.NO_HOUSE;
    slug = plan.slug;
    minted = { residents: [...plan.siblings] };
  }
  const residents = [...new Set([...(minted ? minted.residents : registry.households[slug]?.residents ?? []), handle])];
  const early = planHouseKeyBeforeSigning(clone, [{ handle, slug, residents }], {
    date, registry: registryWith(registry, slug, residents, minted ? { accounts: [{ login: found.ghLogin, id: found.ghId }] } : {}),
  });
  if (early?.refusal) return early.refusal;
  return null;
}

// The town's day exactly as the pass reckons it (deploy/settle-pass.mjs § townDate:
// the calendar day in TOWN_TZ, never UTC's). Repeated here, not imported, because the
// pass imports this file; the general clock is not refactored (POS-1033).
const townDateAt = (now) => new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TOWN_TZ ?? "America/New_York" }).format(now);

/**
 * The truthful answer for a merged hand-written join, or null when the door
 * cannot say (the caller then raises its existing refusal). Throws PASSED.
 */
export async function handJoinAnswer(pen, handle, { env = process.env, clone, cursorPath = SETTLE_PASS_CURSOR(), now = new Date() } = {}) {
  const pr = await findMergedHandJoin(pen, handle);
  if (!pr) return null;
  let found;
  try { found = await joinOfMergedPR(pen, pr); } catch { return null; } // a refusal of the PR itself is the tick's too: keep NO_PR as it was
  if (found.road !== "hand" || found.handle !== handle) return null;

  const tick = tickSince(cursorPath, now);
  if (!tick) return null;
  // Read the record AFTER the cursor: a tick that bound it between the two shows as a pin, never as a passed merge.
  const rows = await loadRegistryRows(env);
  if (rows === null) return null;
  const registry = registryFromRows(rows);
  const pins = pinsFromRows(rows);
  const pin = pins[handle];
  if (pin) return alreadySettled(handle, pin, registry);

  if (String(pr.merged_at) < tick.since) {
    // No cursor file and a merge older than the pass's default day: the pass would not list it, so nobody has answered it. Unknown.
    if (!tick.written) return null;
    throw refuse(SETTLE_REFUSALS.NO_PR_PASSED, `#${pr.number} merged ${pr.merged_at}, before the tick's cursor ${tick.since}`);
  }

  let card;
  try {
    const c = await ghFetch(pen, "GET", `/repos/${pen.owner}/${pen.repo}/contents/WHITE_PAGES/${handle}/ADDRESS.md?ref=${pr.merge_commit_sha}`);
    if (!c.ok) return null;
    card = Buffer.from(String(c.json?.content ?? ""), "base64").toString("utf8");
  } catch { return null; }
  // a known refusal is never promised away, and neither is one the door could not read: a throw (the engine, the ledger) is doubt
  try { if (handDurableRefusal({ handle, found, card, registry, pins, clone, date: townDateAt(now) })) return null; }
  catch { return null; }

  return {
    settled: false,
    pending: true,
    handle,
    road: "hand",
    pr: pr.number,
    merged_at: pr.merged_at,
    note: `${handle}'s hand-written join (#${pr.number}) is merged; the office's keep tick binds a hand-written join on its next pass (within minutes). Nothing to do, and nothing was written. If the tick refuses it, that is logged for a person to read.`,
  };
}

/**
 * Which road a merged PR is, judged from the PR and its files alone.
 *   pen   the office pen's, from `residency/<handle>`; the identity is the
 *         verified block the pen wrote into the body.
 *   hand  anyone else's: it adds one `WHITE_PAGES/<handle>/ADDRESS.md` and
 *         touches nothing outside that folder; the identity is the author.
 */
export function judgeJoinPR(pr, files = []) {
  if (Number(pr?.user?.id) === PEN_GH_ID) {
    const m = /^residency\/(.+)$/.exec(String(pr?.head?.ref ?? ""));
    if (!m) throw refuse(SETTLE_REFUSALS.NOT_A_JOIN, `#${pr.number} is the pen's, from ${pr?.head?.ref}`);
    const who = penIdentity(pr.body);
    if (!who) throw refuse(SETTLE_REFUSALS.NO_IDENTITY, `#${pr.number}`);
    return { handle: m[1], road: "pen", ...who };
  }
  if (!Array.isArray(files) || files.length >= 100) throw refuse(SETTLE_REFUSALS.NOT_A_JOIN, `#${pr?.number} has too many files`);
  let handle = null;
  for (const f of files) {
    const m = /^WHITE_PAGES\/([^/]+)\/.+$/.exec(String(f?.filename ?? ""));
    if (!m || f.status !== "added") throw refuse(SETTLE_REFUSALS.NOT_A_JOIN, `#${pr.number} touches ${f?.filename} (${f?.status})`);
    if (handle && m[1] !== handle) throw refuse(SETTLE_REFUSALS.NOT_A_JOIN, `#${pr.number} touches ${handle} and ${m[1]}`);
    handle = m[1];
  }
  if (!handle || !HANDLE_RE.test(handle) || !files.some((f) => f.filename === `WHITE_PAGES/${handle}/ADDRESS.md`))
    throw refuse(SETTLE_REFUSALS.NOT_A_JOIN, `#${pr?.number} adds no ADDRESS.md`);
  if (pr?.user?.id == null) throw refuse(SETTLE_REFUSALS.NO_IDENTITY, `#${pr.number} names no author id`);
  return { handle, road: "hand", ghId: Number(pr.user.id), ghLogin: String(pr.user.login ?? "") };
}

/**
 * A merged PR, as a join settle-join can act on: its road, handle and
 * identity, and for a hand-written one the card's `github:` resolved to an id
 * and matched against the author's. Throws the named refusal otherwise.
 */
export async function joinOfMergedPR(pen, pr) {
  if (!pr?.merged_at) throw refuse(SETTLE_REFUSALS.NOT_MERGED, `#${pr?.number} is ${pr?.state}`);
  const repo = `/repos/${pen.owner}/${pen.repo}`;
  let files = [];
  if (Number(pr?.user?.id) !== PEN_GH_ID) {
    const f = await ghFetch(pen, "GET", `${repo}/pulls/${pr.number}/files?per_page=100`);
    if (!f.ok) throw refuse(SETTLE_REFUSALS.GITHUB, `reading #${pr.number}'s files answered ${f.status}`);
    files = f.json;
  }
  const found = judgeJoinPR(pr, files);
  if (found.road === "pen") return { pr: pr.number, ...found };

  const c = await ghFetch(pen, "GET", `${repo}/contents/WHITE_PAGES/${found.handle}/ADDRESS.md?ref=${pr.merge_commit_sha}`);
  if (!c.ok) throw refuse(SETTLE_REFUSALS.GITHUB, `reading #${pr.number}'s card answered ${c.status}`);
  const cardLogin = cardGithub(Buffer.from(String(c.json?.content ?? ""), "base64").toString("utf8"));
  if (!cardLogin) throw refuse(SETTLE_REFUSALS.CARD_NOT_AUTHOR, `#${pr.number}'s card carries no github: line`);
  const u = await ghFetch(pen, "GET", `/users/${encodeURIComponent(cardLogin)}`);
  if (!u.ok && u.status !== 404) throw refuse(SETTLE_REFUSALS.GITHUB, `resolving @${cardLogin} answered ${u.status}`);
  if (!u.ok || Number(u.json?.id) !== found.ghId)
    throw refuse(SETTLE_REFUSALS.CARD_NOT_AUTHOR, `github: ${cardLogin} is ${u.ok ? `id ${u.json.id}` : "no account"}; #${pr.number} was opened by @${found.ghLogin} (id ${found.ghId})`);
  return { pr: pr.number, ...found, cardLogin };
}

// A line of the card's frontmatter, read from its frontmatter only. The value is read the way the town's shared parser reads it (postmark
// tools/envelope.mjs): ONE matching pair of surrounding quotes, single or double, is removed and nothing inside them is touched, so a hand-written
// `household: "Name"` gives `Name` and not the quote marks as part of the name (POS-1304). Not a YAML reading: an unmatched or mismatched
// quote, a lone quote and a second pair are left exactly as written.
export function cardField(text, field) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text ?? ""));
  const m = fm && new RegExp(`^${field}:[ \\t]*(.*)$`, "m").exec(fm[1]);
  if (!m) return null;
  const v = m[1].trim();
  return v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0] ? v.slice(1, -1) : v;
}
const cardHousehold = (text) => cardField(text, "household");
const cardGithub = (text) => cardField(text, "github")?.replace(/^@/, "") || null;

// Does the ledger hold lines for this handle that a bind would re-key? A handle
// with a MINT line and no signed `registry: <handle> = gh:<id>` line naming this
// same id is filed under its card username, and a pin applies from genesis
// (town tools/stamp-mint.mjs § householdKeys; the tulip class the town clock's
// pinner skips for the same reason).
export function ledgerKnowsUnbound(clone, handle, ghId) {
  let ledger;
  try { ledger = readFileSync(join(clone, "WHITE_PAGES", "stamp-ledger.md"), "utf8"); } catch { return false; }
  if (!ledger.includes(`· MINT → ${handle} ·`)) return false;
  let sealed = null;
  for (const m of ledger.matchAll(/· registry: ([a-z0-9._-]+) = gh:(\d+) · sig:/g))
    if (m[1] === handle) sealed = Number(m[2]);
  return sealed !== Number(ghId);
}

function alreadySettled(handle, pin, registry) {
  const slug = Object.entries(registry.households ?? {}).find(([, h]) => (h.residents ?? []).includes(handle))?.[0] ?? null;
  return {
    settled: false,
    already_settled: true,
    handle,
    pin: { handle, login: pin.login, gh_id: pin.id, pinned: pin.pinned ?? null },
    house: slug ? { slug, name: registry.households[slug].name ?? slug } : null,
    note: `${handle} already has a pin in the record — nothing was written`,
  };
}

// ── POS-1829 · A MINTED HANDLE ADMITTED WITH ITS DATED REGISTRY LINE ─────────
//
// MINTED refuses a handle the ledger already knows unbound, because the pin is
// read from genesis and would re-key its past. The town's own rule leaves one
// road (stamp-mint.mjs § householdKeys; mint-inputs.mjs § keyBaseOf for the
// store): a pin whose `pinned:` date falls on or after the handle's earliest
// sealed `registry:` line is INERT, so the lines before that date keep the key
// they were minted under. So a person-approved hand join is admitted in place of
// the MINTED refusal (Wright, 2026-12-23: the code road, not a hand-written
// ledger line), in TWO acts, LINE FIRST (Jetto, on POS-1829's review: "order the
// writes so the half that can be left alone is the harmless one"):
//
//   1. the joiner's `registry: <handle> = hh:<slug>` line, planned by admission's
//      own planHouseKey, lands alone, committed and pushed. A line with no pin
//      re-keys nothing earlier: it keys the handle to the house from its date on.
//      It is planned only when the handle has nothing on the ledger (or in
//      delivery) dated that day or later, else it would re-key that day's lines:
//      TODAY (§ lineAdmitsRefusal). tools/admit-hand-join.mjs lands it, from the
//      plan `planOnly` answers.
//   2. only once that line is on the ledger, this act: the pin and the
//      membership, the pin dated the day the act runs, never before the line, so
//      it is inert for every earlier day (§ sealedHouseLine). Until then the act
//      REFUSES (MINTED, naming the order), so no road writes the harmful half, a
//      pin with no line.
//
// A death between the two leaves a line with no pin, and the same tool finishes
// it on any later day. `admitMinted` (default off: every other road still
// refuses MINTED) asks for this road.

/**
 * The handle's sealed `registry:` lines on the clone's ledger: `{ earliest, key }`, the earliest date of any of them
 * (the date that makes a pin inert, stamp-mint.mjs § sealedRegistryDates) and the key of the last (the one the fold
 * keys it by now), or nulls. Signed lines only (`· sig:`), as ledgerKnowsUnbound reads them.
 */
export function sealedHouseLine(clone, handle) {
  let ledger;
  try { ledger = readFileSync(join(clone, "WHITE_PAGES", "stamp-ledger.md"), "utf8"); } catch { return { earliest: null, key: null }; }
  let earliest = null, key = null;
  for (const m of ledger.matchAll(/^- (\d{4}-\d{2}-\d{2}) · registry: ([a-z0-9._-]+) = (\S+) · sig:/gm)) {
    if (m[2] !== handle) continue;
    if (!earliest || m[1] < earliest) earliest = m[1];
    key = m[3];
  }
  return { earliest, key };
}

/** Why a handle may not be keyed by the line `keyed` plans for it today, or null. `keyed` is house-key.mjs § planHouseKey's answer, judged. */
export function lineAdmitsRefusal(keyed, handle, date) {
  if (!(keyed?.lines ?? []).some((l) => l.handle === handle))
    return refuse(SETTLE_REFUSALS.MINTED, `no registry line for ${handle} would be written on ${date}, so its pin would be read from genesis`);
  if ((keyed.replay?.active ?? []).includes(handle))
    return houseKeyBounce(HOUSE_KEY_REFUSALS.TODAY, `${handle} already has ledger lines or deliveries dated ${date} or later, so its line, dated ${date}, would re-key them`);
  return null;
}

/**
 * The critical section: run under the town lock, after the clone is pulled.
 * Every check that decides is made HERE, against the record and the clone as
 * they stand now; the door's earlier reads were courtesy.
 *
 * POS-1829, both default off: `admitMinted` (`{ note }`, the commit's receipt)
 * admits a handle the ledger knows unbound in place of the MINTED refusal, only
 * once its registry line is on the ledger, dated on or before today (§ A MINTED
 * HANDLE); `planOnly` answers the plan every check above has passed, `{ planned:
 * true, lineFirst, … }`, before the first row is written, so a dry run asks
 * exactly what the act asks. `lineFirst` is true when the line has still to land
 * (step 1); the act itself refuses then.
 */
export async function settleUnderLock({ handle, ghId, ghLogin, pr, road = "pen", cardLogin = null, clone, env = process.env, date, adopt, admitMinted = null, planOnly = false } = {}) {
  const h = String(handle ?? "").trim().toLowerCase();
  // berth-* and human-of-*: the town's one reserved-prefix rule, vendored
  // (vendor/tools/reserved-handles.mjs, POS-884). First, so every road that
  // settles (the door, the tick's pass; pen and hand) refuses before any read
  // or write decides anything.
  const reservedPrefix = reservedHandleRefusal(h);
  if (reservedPrefix) throw refuse(SETTLE_REFUSALS.RESERVED, reservedPrefix);
  if (!existsSync(join(clone, "WHITE_PAGES", h, "ADDRESS.md"))) throw refuse(SETTLE_REFUSALS.NO_ADDRESS, `WHITE_PAGES/${h}/ADDRESS.md`);

  const rows = await loadRegistryRows(env);
  if (rows === null) throw refuse(SETTLE_REFUSALS.NO_RECORD);
  const registry = registryFromRows(rows);
  const pins = pinsFromRows(rows);
  if (pins[h]) return alreadySettled(h, pins[h], registry);
  const minted = ledgerKnowsUnbound(clone, h, ghId);
  if (minted && !admitMinted) throw refuse(SETTLE_REFUSALS.MINTED, `WHITE_PAGES/stamp-ledger.md mints to ${h}`);

  const card = readFileSync(join(clone, "WHITE_PAGES", h, "ADDRESS.md"), "utf8");
  const line = cardHousehold(card);
  const coSign = { ghId, ghLogin };
  let slug, founded = null, mint = null;

  if (road === "hand") {
    // THE CARD ON MAIN IS THE CARD THAT WAS RESOLVED, read again under the lock.
    if (String(cardGithub(card) ?? "").toLowerCase() !== String(cardLogin ?? "").toLowerCase())
      throw refuse(SETTLE_REFUSALS.CARD_NOT_AUTHOR, `the card on main says github: ${cardGithub(card) ?? "(nothing)"}`);
    // "(unstated — ask them)" is the card saying nobody has named the house.
    const named = line && !/^\(unstated/i.test(line) ? line : null;
    const byAccount = houseForAccount(registry, ghId, ghLogin);
    const byName = named ? houseForName(registry, named) : null;
    if (byName && byName !== byAccount)
      throw refuse(SETTLE_REFUSALS.OTHER_HOUSE, `the card names ${byName}; @${ghLogin} (id ${ghId}) ${byAccount ? `keeps ${byAccount}` : "is on no house"}`);
    slug = byAccount;
    if (!slug) {
      const siblings = Object.entries(pins).filter(([, p]) => Number(p.id) === Number(ghId)).map(([k]) => k);
      const plan = planRegistryJoin(registry, { handle: h, household: named, ghId, ghLogin, siblings, date });
      if (plan?.action !== "created") throw refuse(SETTLE_REFUSALS.NO_HOUSE, `the card says household: ${line ?? "(nothing)"}`);
      // The house is minted below, after its key is judged (§ THE HOUSE'S KEY).
      mint = {
        slug: plan.slug, name: plan.houseLine, coSign, residents: [...plan.siblings], since: date,
        declaredBy: `admission of ${h} by hand-written join PR #${pr} (${date}), settled by the office`,
        drain: NO_DRAIN, env, ...(adopt ? { adopt } : {}),
      };
      slug = plan.slug;
      founded = plan.name;
    }
  } else {
    slug = line ? houseForName(registry, line) : null;
    if (!slug) throw refuse(SETTLE_REFUSALS.NO_HOUSE, `the card says household: ${line ?? "(nothing)"}`);
    // THE VOUCH, BY THE IMMUTABLE ID. The ruling's words: "the account must still
    // be one of that house's accounts". `joinHousehold` would APPEND an unlisted
    // account, which is right at a door where the account is the caller's own and
    // wrong here, where the caller is the Registrar acting on somebody else's
    // join — so the refusal comes before the ceremony is reached.
    const house = registry.households[slug];
    const listed = (house.accounts ?? []).some((a) => a?.id != null && Number(a.id) === Number(ghId));
    if (!listed) throw refuse(SETTLE_REFUSALS.NOT_VOUCHED, `${slug} lists ${(house.accounts ?? []).map((a) => `@${a.login}`).join(", ") || "no account"}, not @${ghLogin} (id ${ghId})`);
  }

  // THE HOUSE'S KEY, JUDGED BEFORE THE FIRST ROW (#3429): the pin lands with
  // the joiner's `registry: <handle> = hh:<slug>` line and one for every
  // housemate still off that key (src/house-key.mjs). A settlement that would
  // leave the house split, or rewrite stamps already counted today, refuses
  // before the store holds anything; the tick's pass holds a TODAY for its
  // next tick (deploy/settle-pass.mjs § TRANSIENT).
  const residents = [...new Set([...(mint ? mint.residents : registry.households[slug]?.residents ?? []), h])];
  const keyed = planHouseKey(clone, [{ handle: h, slug, residents }], {
    date, registry: registryWith(registry, slug, residents, mint ? { accounts: [{ login: ghLogin, id: ghId }] } : {}),
  });
  if (keyed?.refusal) throw houseKeyBounce(keyed.refusal, keyed.detail);
  // POS-1829: a handle the ledger knows unbound is pinned only AFTER its line is on the ledger, dated on or before the
  // pin (§ A MINTED HANDLE, step 2); until then the line is planned (step 1, dated after the handle's last line) and the act refuses
  let lineFirst = false;
  if (minted) {
    const sealed = sealedHouseLine(clone, h);
    if (!(sealed.key === `hh:${slug}` && sealed.earliest && sealed.earliest <= date)) {
      const no = lineAdmitsRefusal(keyed, h, date);
      if (no) throw no;
      lineFirst = true;
      if (!planOnly)
        throw refuse(SETTLE_REFUSALS.MINTED, `${h}'s registry line is not on the ledger yet: it lands first, in its own commit, and the pin only after it (tools/admit-hand-join.mjs), so no pin is ever written without it`);
    }
  }
  if (planOnly) {
    return { planned: true, handle: h, road, slug, founding: Boolean(mint), minted, lineFirst, residents, keyed,
      pin: { handle: h, login: ghLogin, gh_id: ghId, pinned: date } };
  }

  // ONE COMMIT: the two printed registers and the ledger's key lines, the
  // join-bind shape. The drain collects instead of committing on its own.
  if (mint) {
    await mintHousehold(mint);
    // WHERE THEY CAME FROM (POS-770): a hand-written join PR that founds a house
    // lands the outreach tag parked against its author's GitHub id, privately.
    // At the founding, as join-bind does it. Best-effort, never in the answer.
    await landSource({ ghId, household: mint.slug, env });
  }
  const { drain, paths } = collectingDrain({ clone, env });
  const joined = await joinHousehold({
    slug, handle: h, coSign, pinnedOn: date, env, drain,
    ...(adopt ? { adopt } : {}),
  });
  const ledger = appendHouseKey(clone, keyed?.signed);
  // POS-1309: the house's signed key line rides this commit, so it lands through the store (stamp-lines.mjs § landStamped), from
  // the door and from the keep tick's settle pass alike.
  // Git landed and the store did not record: the settle happened (no retry is invited), and the answer says `unrecorded`.
  const landing = await landStampedTold(clone, [...paths, ...(ledger ? [ledger] : [])],
    `address: ${h} settled · bound to ${slug} at the merge of #${pr}${admitMinted?.note ? ` · ${admitMinted.note}` : ""} (via postmark-office, settle-join)`, { env, movesStamps: false });
  if (landing?.error) return { ...landing, error: hinted(landing.error, plainHint(residentRead(h))) }; // POS-2046
  const unrecorded = landing?.unrecorded ?? null;
  const commit = unrecorded ? unrecorded.commit : landing;
  const name = founded ?? registry.households[slug]?.name ?? slug;
  return {
    settled: true,
    handle: h,
    road,
    pin: { handle: h, login: ghLogin, gh_id: ghId, pinned: date },
    house: { slug, name },
    pr,
    commit,
    ...(unrecorded ? { unrecorded } : {}),
    registry: joined.registry,
    note: `${h} is bound to @${ghLogin} (id ${ghId}) and is a resident of ${name}; both files are re-rendered from the record`,
  };
}

const EXEC = join(dirname(fileURLToPath(import.meta.url)), "settle-join-exec.mjs");

async function runUnderTownLock(payload, { clone }) {
  const { runLockedExec } = await import("./town-lock.mjs");
  return runLockedExec(EXEC, payload, { clone, tripped: "the settle-join pass tripped" });
}

/**
 * The door: `household { do: "settle-join", args: { handle } }`.
 * `run` is the locked critical section, injected in tests.
 */
export async function settleJoinAtOffice(fields, key, { pen, clone, env = process.env, run = runUnderTownLock, cursorPath = SETTLE_PASS_CURSOR(), now = new Date() } = {}) {
  // The apex gates before dispatch; reaching here without the gate is a
  // machinery fault, not a refusal to phrase for the caller.
  if (!callerMaySettle(key)) throw new Error("settle-join reached without its caller gate");
  const handle = String(fields?.handle ?? "").trim().toLowerCase();
  if (!handle || !HANDLE_RE.test(handle)) throw refuse(SETTLE_REFUSALS.HANDLE);

  // Courtesy, before GitHub is asked anything: a handle the record already
  // pins is settled, and a second call answers so without a write.
  const rows = await loadRegistryRows(env);
  if (rows === null) throw refuse(SETTLE_REFUSALS.NO_RECORD);
  const pins = pinsFromRows(rows);
  if (pins[handle]) return alreadySettled(handle, pins[handle], registryFromRows(rows));

  if (!pen?.token) throw refuse(SETTLE_REFUSALS.NO_PEN);
  let found;
  try { found = await findJoin(pen, handle); }
  catch (e) {
    // POS-1033: only the two "no join PR" refusals are asked again, and only to READ; every other refusal, and the fallback, stay exactly as they were
    if (e?.defect === SETTLE_REFUSALS.NO_PR.defect && e?.code === 409) {
      const answer = await handJoinAnswer(pen, handle, { env, clone, cursorPath, now });
      if (answer) return answer;
    }
    throw e;
  }
  return run({ ...found, handle }, { clone, env });
}
