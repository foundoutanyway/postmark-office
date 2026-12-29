// pot-stake-exec.mjs — one keeping stake, atomically, under the caller's flock.
//
// The sibling of stake-exec.mjs, and deliberately its twin: same subprocess
// shape, same flock, same pen, same one-JSON-line contract. (stake-exec's
// critical section is now `ballots-store.mjs § stakeInStore`, which also reads
// a ballot post and its votes in the store; a pot has no ballot, so this file
// keeps the bare pen transaction.) A keeping stake is
// the ballot stake pointed at a funding pot, and the ledger's grammar has
// anticipated it since the seam landed — `pot/` is "reserved out of the ballot
// topic space like `world-mark/`" (stamp-mint.mjs's own words). What has been
// missing is a door.
//
// ONE PEN, ONE LAW, NEVER A SECOND WRITER. Every line this file appends is
// built by the TOWN's own builder (potStakeLine) and signed by the TOWN's own
// appendSigned, imported live from the checkout — the same discipline
// `ballots-store.mjs § stakeInStore` (stake-exec's critical section) keeps with
// the town's stakeLine and appendSigned. This process computes exactly one thing the
// town has no function for yet: the clip against liquid balance.
//
// WHY THERE IS NO HEADROOM CHECK, unlike a ballot stake: a ballot caps stamps
// per household per candidate, and a pot does not. D5's cap is on DOLLARS at
// intake ("intake refuses dollars past a pot's posted target … except pots
// explicitly marked uncapped") — a limit on the money rail, not the stamp one.
// Inventing a stamp cap here would be this door writing law.
//
// THE STAKE'S CHOICE (POS-1305, Darko 2026-12-17: "at stake, let a household
// decide whether they want to keep the stamp in that pot month to month versus
// take it back at the month's close"). `keep` is "stay", "back", or absent. Absent
// writes the old row, which chose nothing and comes back at the close, as every
// stake always has ("no choice means it comes back", POS-1305/the-rest-of-the-shape).
// A choice writes the town's `keep:` tail with a LOT: this stake's own name on its
// pot, forever, minted HERE once per real apply, inside the pen's transaction,
// and carried unchanged through the landing's retries (which retry the commit,
// never the append). The caller cannot name a lot, and a preview mints none.
// The town's builder writes the row; this file only checks, before anything is
// appended, that the row the pinned builder made really carries the choice (a
// town that predates CORE-306 would drop it silently, and that is refused by
// name, never written).
//
// Env: TOWN_CLONE, STAMP_KEY, TOWN_PUSH, BOT_NAME/BOT_EMAIL, TOWN_TZ.
// argv[2]: JSON { handle, pot, n, via, date, keep?, if_liquid? }.

import { freshenExec } from "./clone-fresh.mjs";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { penTransaction } from "./write.mjs";
import { importTownTool, isPinStop, pinStopHint } from "./town-tool.mjs"; // POS-994: the town's mint is the office's pinned copy
import { landStampedTold } from "./stamp-lines.mjs"; // POS-341: the ledger's lines are recorded in the store in the commit's transaction

const HERE = dirname(fileURLToPath(import.meta.url));
const CLONE = process.env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");
const KEY_PATH = process.env.STAMP_KEY ?? "/srv/postmark-office/stamp-key.pem";

const err = (code, defect, hint) => ({ error: { code, defect, hint } });

/** The two choices a stake may make (the town's STAKE_KEEPS); absent is the third answer, and it comes back. */
export const STAKE_CHOICES = Object.freeze(["stay", "back"]);

/** A fresh lot name: the stake's day and 40 random bits, inside the town's lot grammar ([a-z0-9][a-z0-9-]{0,63}). */
export const newLot = (date) => `${String(date).replaceAll("-", "")}-${randomBytes(5).toString("hex")}`;

/**
 * THE CHOICE, JUDGED (POS-1305). Pure, so the preview and the act refuse alike.
 * `dial` is the town's keepingDial: a choice is taken only where the town's law
 * names the first close that honours it (law_side.keeping.stake_choices), never
 * on a guess. Returns { keep, choice_from } or the refusal.
 */
export function judgeStakeChoice({ keep, dial }) {
  if (keep === undefined || keep === null) return { keep: null };
  if (!STAKE_CHOICES.includes(keep)) {
    return err(422, `keep must be "stay" or "back", got ${JSON.stringify(keep)}`,
      'keep: "stay" leaves the stamps in the pot month to month; keep: "back" brings them back at the close; leave keep out and they come back at the close');
  }
  if (typeof dial?.choicesFrom !== "string") {
    return err(409, "the town's law names no first close for the stake's choice",
      "ECONOMY-DIALS.json law_side.keeping.stake_choices.from_epoch is not readable in the town this office reads, so a choice could not be honoured; leave keep out and the stake comes back at the close");
  }
  return { keep, choice_from: dial.choicesFrom };
}

/** Is `if_liquid` a balance a caller could have been shown? Absent is no condition; anything else is a whole number, zero or more. */
export const ifLiquidDefect = (v) => (v === undefined || (Number.isInteger(v) && v >= 0) ? null
  : err(422, "if_liquid is a whole number of stamps, zero or more", "it is the liquid balance your preview answered as if_liquid; leave it off to stake without the condition"));

// THE CONDITION (`if_liquid`, the Double-Dipping Damselfly). A stake whose answer got lost looks exactly like one that never arrived, and a pot stake
// adds to the one before it, so asking again could stake twice. The preview answers the balance it judged by; a stake that carries it back is
// made only while that is still the balance, judged HERE, under the lock, on the ledger itself. So of two sendings of one stake, one lands: the
// first moves the balance, and the second is refused by name and moves nothing. It is a condition and not a retry key (act-nonce.mjs): nothing
// is kept, and a balance that moved for any other reason refuses too, which is the honest answer to a caller who was shown another number.
export function clipPotStake({ state, pots, retired = null, handle, pot, n, date, keep, dial, takesOnce = null, if_liquid }) {
  if (!handle || !pot || !date) return err(422, "incomplete stake", "required: handle, pot, n");
  n = Number(n);
  if (!Number.isInteger(n) || n < 1) return err(422, "stamps must be a whole number of at least 1", "stakes move whole stamps");

  const row = pots.find((p) => p.id === pot);
  if (!row) {
    return err(404, `no pot "${pot}"`,
      `the town posts: ${pots.map((p) => p.id).join(", ") || "no pots at all right now"}`);
  }
  // A RETIRED POT TAKES NO NEW STAKE (CORE-307; the town's law, CORE-306: STAMPS.md § Pots). The retirement is a row of the
  // stamp ledger, never the pot file's status, so a pot whose file still says open can be retired. With a choice or
  // without one: the town's verifier refuses either row, and a signed line cannot be taken back.
  const retiredAt = retired?.get(pot) ?? null;
  if (retiredAt) {
    return err(409, `pot "${pot}" was retired at its ${retiredAt} close, so it takes no new stake`,
      "retiring a pot sends every stake in it home; the pots that are open are on household { read: \"fund\" }");
  }
  if (row.data.status !== "open") {
    return err(409, `pot "${pot}" is ${row.data.status}, not open`,
      "opening a pot is the founder's word, never a merge — a pot that is not open takes neither dollars nor stakes");
  }
  // stamps-v2: meeps neither mint nor stake. The same refusal
  // `ballots-store.mjs § stakeInStore` gives, in the same words, because it is
  // the same law.
  if (state.lawAt(date).meeps.has(handle)) {
    return err(403, `meep accounts cannot stake (${handle})`, "stamps-v2 law: meeps neither mint nor stake");
  }
  const choice = judgeStakeChoice({ keep, dial });
  if (choice.error) return choice;

  const balance = state.balances.get(handle) ?? 0;
  const bad = ifLiquidDefect(if_liquid);
  if (bad) return bad;
  if (if_liquid !== undefined && balance !== if_liquid) {
    return err(409, `${handle} holds ${balance} liquid now, not ${if_liquid}`,
      "this call moved nothing: it was to stake only while that balance stood. A stake you already sent may be what moved it; preview again to see what you hold, then decide");
  }
  const applied = Math.min(n, balance);
  // A pot that takes its need once (the town's own potTakesOnce: closes at fill, or cadence once) has no next month, so
  // its one close brings every stake home whatever it chose: said on the answer, so the door never tells a staying stake
  // there that it stays from close to close (the review of #1535 at d7b00b84, F2). The choice is still taken, not refused.
  const once = typeof takesOnce === "function" && takesOnce(row.data) === true;
  const result = { requested: n, applied, clipped: applied < n, balance_before: balance, pot, handle,
    keep: choice.keep, ...(choice.choice_from ? { choice_from: choice.choice_from } : {}), ...(once ? { once: true } : {}) };
  if (applied <= 0) {
    result.reason = "your balance has no stamps free to stake";
    return result;
  }
  result.balance_after = balance - applied;
  return result;
}

/**
 * THE CLIP'S INPUTS, BUILT ONCE (POS-83).
 *
 * `main` below and the pot door's PREVIEW (`household-stamps.mjs
 * § potStakePreview`) both need the ballot state and the pot list to reach
 * `clipPotStake`, and a preview that assembled its own pair would be a second
 * answer to "what is this pot and what does this resident hold" — the drift
 * class this whole file is written against. So the pair is built here, taking
 * the clone as a PARAMETER (main passes its module-level one), and both callers
 * ask for it, and hand the whole of it to the clip, so an input added here
 * reaches both. `retired` is the town's own foldRetiredPots over the ledger,
 * read here for every stake: a stake with no choice needs it too.
 */
export async function potStakeInputs(clone) {
  const { ballotState } = await importTownTool(clone, "ballot.mjs"); // POS-994: the pinned copy
  const { keepingDial, potTakesOnce, parseStampLedger, foldRetiredPots } = await importTownTool(clone, "stamp-mint.mjs"); // POS-1305: the first close that honours a choice, which pots take their need once, and which have retired
  const { readPots } = await import(pathToFileURL(join(HERE, "funding.mjs")));
  const ledger = join(clone, "WHITE_PAGES", "stamp-ledger.md");
  // a town whose law has no retirement has retired nothing; a ledger that cannot be read throws, and nothing is staked on a guess
  const retired = typeof foldRetiredPots === "function" && existsSync(ledger) ? foldRetiredPots(parseStampLedger(readFileSync(ledger, "utf8"))) : new Map();
  return { state: ballotState(clone), pots: readPots(clone).pots, retired, dial: typeof keepingDial === "function" ? keepingDial(clone) : null,
    takesOnce: typeof potTakesOnce === "function" ? potTakesOnce : null };
}

/**
 * THE LOT AND ITS ROW (POS-1305), inside the pen. A lot unused on this pot (the
 * town's foldPotLotIndex over the ledger the append lands on), then the town's own
 * row, then the check that the row says what was chosen. Returns { line, lot } or
 * the refusal. Exported so the guard is driven by a test, not read.
 */
export function choiceRow({ mint, entries, payload, applied, lotOf = newLot }) {
  const { potStakeLine, foldPotLotIndex, classifyEntry } = mint;
  const via = payload.via ?? "api";
  const keep = payload.keep ?? null;
  if (keep === null) return { line: potStakeLine({ date: payload.date, handle: payload.handle, pot: payload.pot, n: applied, via }), lot: null };
  const predates = err(503, "town-law-predates-choice",
    "the town code this office runs cannot write a stake's choice (POS-1305's grammar is not in it), so nothing was written; leave keep out and the stake comes back at the close");
  if (typeof foldPotLotIndex !== "function" || typeof classifyEntry !== "function") return predates;
  const taken = foldPotLotIndex(entries);
  let lot = null;
  for (let i = 0; i < 8 && lot === null; i++) { const c = lotOf(payload.date); if (!taken.has(`${payload.pot}|${c}`)) lot = c; }
  if (lot === null) return err(503, "no-free-lot", "eight fresh lot names were all already stakes on this pot; nothing was written, try again");
  let line;
  try { line = potStakeLine({ date: payload.date, handle: payload.handle, pot: payload.pot, n: applied, via, keep, lot }); }
  catch { return predates; }
  const c = classifyEntry(line);
  if (c?.kind !== "pot-stake" || c.keep !== keep || c.lot !== lot || c.handle !== payload.handle || c.n !== applied) return predates;
  return { line, lot };
}

async function main() {
  const payload = JSON.parse(process.argv[2] ?? "{}");
  if (!existsSync(KEY_PATH)) {
    console.log(JSON.stringify(err(409, "not-yet-open", "the office has no pen key configured for the stamp-ledger")));
    return;
  }
  const keyPem = readFileSync(KEY_PATH, "utf8");
  // POS-994: the office's pinned copy of the mint, checked against the clone before anything is written.
  let mint;
  try { mint = await importTownTool(CLONE, "stamp-mint.mjs"); }
  catch (e) {
    if (!isPinStop(e)) throw e;
    console.log(JSON.stringify(err(503, "town-pin-mismatch", pinStopHint(e))));
    return;
  }
  const { appendSigned, parseStampLedger } = mint;

  // WHOLE OR NOTHING (POS-296), stake-exec's shape: a keeping stake the pen
  // cannot land leaves no line and no commit behind.
  const result = await penTransaction(CLONE, async () => {
    freshenExec(CLONE);   // POS-382: a dirty copy is answered by name (503) and exits, before anything is written

    const result = clipPotStake({ ...payload, ...(await potStakeInputs(CLONE)) });
    if (result.error) return result;

    if (result.applied > 0) {
      // POS-1305: the lot is minted HERE, once, against the ledger this append lands on
      const ledger = join(CLONE, "WHITE_PAGES", "stamp-ledger.md");
      const entries = result.keep && existsSync(ledger) ? parseStampLedger(readFileSync(ledger, "utf8")) : [];
      const row = choiceRow({ mint, entries, payload, applied: result.applied });
      if (row.error) return row;
      appendSigned(CLONE, [row.line], keyPem);
      if (row.lot) result.lot = row.lot;
      // POS-1309: landed and not recorded is the stake's own answer plus `unrecorded`, never a trip to retry (stamp-lines.mjs § landStampedTold)
      const landing = await landStampedTold(CLONE, [ledger],
        `keeping stake: ${payload.handle} -> pot/${payload.pot} · ${result.applied} (via ${payload.via ?? "api"})${row.lot ? ` · keep ${result.keep} · lot ${row.lot}` : ""}`);
      if (landing?.error) return landing;
      if (landing?.unrecorded) { result.commit = landing.unrecorded.commit; result.unrecorded = landing.unrecorded; }
      else result.commit = landing;
    }
    return result;
  });
  console.log(JSON.stringify(result));
}

// ── entry guard ──────────────────────────────────────────────────────────────
// The junction lesson (2026-09-05, HQ memory `junctions-defeat-main-guards`):
// `pathToFileURL(process.argv[1]).href === import.meta.url` is FALSE when the
// entry path reaches this file through a Windows junction — the ESM loader
// realpaths the entry, argv[1] is not — so the tool exits 0 having done nothing.
// Compare real paths (world2/tools/await-clearing.mjs's idiom); the URL compare is
// only the fallback for an argv[1] that cannot be realpath'd. The office's
// test/cli-guard.test.mjs imports this file and spawns it through a junction.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) {
  main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
}
