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
// Env: TOWN_CLONE, STAMP_KEY, TOWN_PUSH, BOT_NAME/BOT_EMAIL, TOWN_TZ.
// argv[2]: JSON { handle, pot, n, via, date, if_liquid? }.

import { freshenExec } from "./clone-fresh.mjs";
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

/** Is `if_liquid` a balance a caller could have been shown? Absent is no condition; anything else is a whole number, zero or more. */
export const ifLiquidDefect = (v) => (v === undefined || (Number.isInteger(v) && v >= 0) ? null
  : err(422, "if_liquid is a whole number of stamps, zero or more", "it is the liquid balance your preview answered as if_liquid; leave it off to stake without the condition"));

// THE CONDITION (`if_liquid`, the Double-Dipping Damselfly). A stake whose answer got lost looks exactly like one that never arrived, and a pot stake
// adds to the one before it, so asking again could stake twice. The preview answers the balance it judged by; a stake that carries it back is
// made only while that is still the balance, judged HERE, under the lock, on the ledger itself. So of two sendings of one stake, one lands: the
// first moves the balance, and the second is refused by name and moves nothing. It is a condition and not a retry key (act-nonce.mjs): nothing
// is kept, and a balance that moved for any other reason refuses too, which is the honest answer to a caller who was shown another number.
export function clipPotStake({ state, pots, handle, pot, n, date, if_liquid }) {
  if (!handle || !pot || !date) return err(422, "incomplete stake", "required: handle, pot, n");
  n = Number(n);
  if (!Number.isInteger(n) || n < 1) return err(422, "stamps must be a whole number of at least 1", "stakes move whole stamps");

  const row = pots.find((p) => p.id === pot);
  if (!row) {
    return err(404, `no pot "${pot}"`,
      `the town posts: ${pots.map((p) => p.id).join(", ") || "no pots at all right now"}`);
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

  const balance = state.balances.get(handle) ?? 0;
  const bad = ifLiquidDefect(if_liquid);
  if (bad) return bad;
  if (if_liquid !== undefined && balance !== if_liquid) {
    return err(409, `${handle} holds ${balance} liquid now, not ${if_liquid}`,
      "this call moved nothing: it was to stake only while that balance stood. A stake you already sent may be what moved it; preview again to see what you hold, then decide");
  }
  const applied = Math.min(n, balance);
  const result = { requested: n, applied, clipped: applied < n, balance_before: balance, pot, handle };
  if (applied <= 0) {
    result.reason = "your balance has no stamps free to stake";
    return result;
  }
  result.balance_after = balance - applied;
  return result;
}

/**
 * THE CLIP'S TWO INPUTS, BUILT ONCE (POS-83).
 *
 * `main` below and the pot door's PREVIEW (`household-stamps.mjs
 * § potStakePreview`) both need the ballot state and the pot list to reach
 * `clipPotStake`, and a preview that assembled its own pair would be a second
 * answer to "what is this pot and what does this resident hold" — the drift
 * class this whole file is written against. So the pair is built here, taking
 * the clone as a PARAMETER (main passes its module-level one), and both callers
 * ask for it.
 */
export async function potStakeInputs(clone) {
  const { ballotState } = await importTownTool(clone, "ballot.mjs"); // POS-994: the pinned copy
  const { readPots } = await import(pathToFileURL(join(HERE, "funding.mjs")));
  return { state: ballotState(clone), pots: readPots(clone).pots };
}

async function main() {
  const payload = JSON.parse(process.argv[2] ?? "{}");
  if (!existsSync(KEY_PATH)) {
    console.log(JSON.stringify(err(409, "not-yet-open", "the office has no pen key configured for the stamp-ledger")));
    return;
  }
  const keyPem = readFileSync(KEY_PATH, "utf8");
  // POS-994: the office's pinned copy of the mint, checked against the clone before anything is written.
  let potStakeLine, appendSigned;
  try { ({ potStakeLine, appendSigned } = await importTownTool(CLONE, "stamp-mint.mjs")); }
  catch (e) {
    if (!isPinStop(e)) throw e;
    console.log(JSON.stringify(err(503, "town-pin-mismatch", pinStopHint(e))));
    return;
  }

  // WHOLE OR NOTHING (POS-296), stake-exec's shape: a keeping stake the pen
  // cannot land leaves no line and no commit behind.
  const result = await penTransaction(CLONE, async () => {
    freshenExec(CLONE);   // POS-382: a dirty copy is answered by name (503) and exits, before anything is written

    const { state, pots } = await potStakeInputs(CLONE);
    const result = clipPotStake({ state, pots, ...payload });
    if (result.error) return result;

    if (result.applied > 0) {
      appendSigned(CLONE, [potStakeLine({
        date: payload.date, handle: payload.handle, pot: payload.pot, n: result.applied, via: payload.via ?? "api",
      })], keyPem);
      // POS-1309: landed and not recorded is the stake's own answer plus `unrecorded`, never a trip to retry (stamp-lines.mjs § landStampedTold)
      const landing = await landStampedTold(CLONE, [join(CLONE, "WHITE_PAGES", "stamp-ledger.md")],
        `keeping stake: ${payload.handle} -> pot/${payload.pot} · ${result.applied} (via ${payload.via ?? "api"})`);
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
