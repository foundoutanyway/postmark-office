// fund-exec.mjs — one witnessed pot receipt, atomically, under the caller's flock.
//
// The gift-exec precedent, verb for verb: pull the clone, catch the ledger up
// (--append), record the receipt through the TOWN's OWN epoch-close CLI (the
// single seam law — its receipt-ref uniqueness and its D5 intake gate ride free,
// and they are the enforcers this door's pre-checks only paraphrase), commit +
// push with the pen's ceremony, read back the sealed line. One JSON line out.
//
// Env: TOWN_CLONE, STAMP_KEY (path to the pen's ed25519 pem), TOWN_PUSH=1,
//      BOT_NAME/BOT_EMAIL (penCommit's), TOWN_TZ.
// argv[2]: JSON { pot, usd, from, ref, date, rail?, via? }.
//
// THE RAIL IS A PARAMETER, and it defaults to `usdc` (2026-08-25). It was
// hardcoded while this exec had exactly one caller — the /fund door, which is
// the USDC rail's second step and nothing else's. tools/stripe-watch.mjs is the
// second caller: same ledger row, same town CLI, same flock, a different rail
// word. The alternative was a second exec that also shells epoch-close --receipt,
// which is a second ledger writer, which is the thing the seam's own note calls
// "the one that drifts is the one nobody rereads". `via` is the phrase the
// commit message names the door by, for the same reason.
//
// The rail set is the TOWN's (`stripe|usdc|paypal|grant`, KEEPING_RAILS in
// stamp-mint.mjs, which the pot-receipt grammar reads its rails from).
// Checked here only so a bad rail is a bounce with a sentence instead of a
// subprocess FATAL — the CLI refuses it regardless, and that is the enforcer.
//
// Exit 0 with { line, pot, usd, from, ref, date, commit } or
// { error: { code, defect, hint } } (a bounce is an answer); exit 1 only when
// the machinery itself trips.

import { freshenExec } from "./clone-fresh.mjs";
import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { penTransaction } from "./write.mjs";
import { isPinStop, pinStopHint, townToolArgv } from "./town-tool.mjs"; // POS-994: the office's pinned copy of the town's mint runs, checked against the clone
import { landStampedTold } from "./stamp-lines.mjs"; // POS-341: the ledger's lines are recorded in the store in the commit's transaction
import { lastLedgerLine } from "./stamp-tail.mjs";
import { faultLogged } from "./fault-words.mjs"; // the office's own words for its own fault (POS-578)
import { PAYMENT_DEFECT, PAYMENT_HINT, isUnconfirmed } from "./unconfirmed.mjs"; // POS-2046

const HERE = dirname(fileURLToPath(import.meta.url));
const CLONE = process.env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");
const KEY_PATH = process.env.STAMP_KEY ?? "/srv/postmark-office/stamp-key.pem";

const answer = (obj) => { console.log(JSON.stringify(obj)); process.exit(0); };
const refusal = (code, defect, hint) => ({ error: { code, defect, hint } });
const err = (code, defect, hint) => answer(refusal(code, defect, hint));

// Translate the town CLI's FATALs into the door's vocabulary. The CLI is the
// enforcer; this only gives the patron a sentence instead of a stack.
function classifyFatal(stderr) {
  const s = String(stderr);
  if (/already recorded/.test(s))
    return { code: 409, defect: "this transaction is already recorded", hint: "one dollar, one mint chance — a payment is witnessed exactly once, when it crosses the seam" };
  if (/past pot .* posted target|fully funded for this epoch/.test(s))
    return { code: 409, defect: "that would take the pot past its posted need", hint: (s.split("\n").find((l) => /FATAL/.test(l)) ?? s).replace(/^FATAL:\s*/, "").slice(0, 240) };
  if (/no pot file/.test(s))
    return { code: 404, defect: "no such pot", hint: "the town posts its needs on the board" };
  // POS-653: the pot is not open (the founder closed it, or has not opened it,
  // between the door's own gate and this receipt: the same-minute race of two
  // rails). The words are neutral, because a draft has not asked for anything
  // yet (review-3896). A once pot that already closed has what it asked for.
  // The payer is owed the plain answer, never the CLI's sentence.
  if (/is (closed|draft), not open/.test(s))
    return { code: 409, defect: "this pot is not taking dollars", hint: "nothing was recorded; your payment is untouched" };
  if (/has already closed/.test(s))
    return { code: 409, defect: "this pot has what it asked for", hint: "nothing was recorded; your payment is untouched" };
  // POS-653: the receipt filled the pot and its file could not be closed. The
  // label is anchored on the CLI's own "took pot … to its need", so another
  // "could not be read" never wears it. The pen's transaction keeps nothing,
  // and the CLI's words (a path, and "appended locally") go to the log, never
  // to the payer.
  if (/took pot .* to its need/.test(s) && /could not be (read|closed)/.test(s)) {
    faultLogged("the receipt filled its pot and the pot could not be closed", { stderr: s });
    return { code: 500, defect: "the receipt refused", hint: "nothing was recorded; your payment is untouched" };
  }
  if (/ledger is behind the mail/.test(s))
    return { code: 409, defect: "the ledger is catching up", hint: "the town is mid-crossing — try again in a moment" };
  if (/precedes the ledger tail/.test(s))
    return { code: 409, defect: "the ledger moved ahead of the clock", hint: "try again in a moment" };
  return { code: 500, defect: "the receipt refused", hint: faultLogged("the receipt refused", { stderr: s }) }; // to this child's stderr, the office's log (POS-578)
}

// The town's own rail set (stamp-mint.mjs KEEPING_RAILS, which the pot-receipt
// grammar reads its rails from). One word per rail; paypal is the fourth
// (POS-183 part 2, 2026-09-29), and there is no fifth.
const RAILS = ["stripe", "usdc", "paypal", "grant"];

async function main() {
  const { pot, usd, from, ref, date, rail = "usdc", via = "the /fund door" } = JSON.parse(process.argv[2] ?? "{}");
  if (!RAILS.includes(rail))
    return err(422, `"${rail}" is not a rail`, `a pot receipt rides one of ${RAILS.join(", ")} — the town's own grammar has no other`);
  if (!existsSync(KEY_PATH))
    return err(409, "not-yet-open", "the office has no pen key configured for the stamp-ledger");
  if (!existsSync(join(CLONE, "tools", "stamp-mint.mjs")) || !existsSync(join(CLONE, "tools", "epoch-close.mjs")))
    return err(409, "not-yet-open", "the office has no town clone with the funding seam");
  // POS-994: the pinned copies, checked against the clone BEFORE anything is
  // written; a town change the office has not pinned stops the receipt by name.
  let mintArgv, closeArgv;
  try {
    mintArgv = townToolArgv(CLONE, "stamp-mint.mjs", ["--append", "--key", KEY_PATH, "--repo", CLONE]);
    closeArgv = townToolArgv(CLONE, "epoch-close.mjs", [
      "--receipt",
      "--pot", String(pot), "--rail", String(rail), "--usd", String(usd),
      "--from", String(from), "--ref", String(ref), "--date", String(date),
      "--key", KEY_PATH, "--repo", CLONE,
    ]);
  } catch (e) {
    if (isPinStop(e)) return err(503, "town-pin-mismatch", pinStopHint(e));
    throw e;
  }

  // WHOLE OR NOTHING (POS-296): a refused receipt leaves no catch-up rows and
  // no receipt line behind, and a push that cannot land leaves no commit. A
  // receipt carries the payer's request data and cannot be re-derived, so a
  // refused one is gone — which is what the payer was told.
  answer(await penTransaction(CLONE, async () => {
    freshenExec(CLONE);   // POS-382: a dirty copy is answered by name (503) and exits, before anything is written

    try {
      // catch the ledger up so the receipt lands on a settled tail, then witness
      execFileSync(process.execPath, mintArgv, { encoding: "utf8" });
      execFileSync(process.execPath, closeArgv, { encoding: "utf8" });
    } catch (e) {
      const { code, defect, hint } = classifyFatal(e.stderr ?? e.message ?? e);
      return refusal(code, defect, hint);
    }

    // POS-1309: landed and not recorded is the receipt's own answer plus `unrecorded`; the ledger's ref uniqueness still
    // refuses a second recording of the same transaction (409 "already recorded"), and the answer never asks for one
    const landing = await landStampedTold(CLONE, [
      join(CLONE, "WHITE_PAGES", "stamp-ledger.md"),
      join(CLONE, "WHITE_PAGES", `pot-${pot}.json`),
    ], `fund: $${usd} witnessed for ${from} → pot ${pot} (${rail} rail, via ${via})`);
    // A payer reads this, so it says what happened to the MONEY: nothing. The
    // receipt was not kept, and the same transaction verifies once when retried.
    // POS-2046: not known is not "nothing was recorded"; the ledger takes one line for a transaction, so asking again is safe
    if (isUnconfirmed(landing?.error)) return refusal(landing.error.code, PAYMENT_DEFECT, PAYMENT_HINT);
    if (landing?.error) return refusal(landing.error.code, landing.error.defect,
      "the office lost its race with other town traffic, so this payment is not witnessed yet and nothing was recorded — your payment itself is untouched; verify the same transaction again and it is recorded once");
    const unrecorded = landing?.unrecorded ?? null;
    const commit = unrecorded ? unrecorded.commit : landing;

    // SNAPSHOT 7 (POS-314): the receipt line is the file's last, read from its end.
    const line = lastLedgerLine(join(CLONE, "WHITE_PAGES", "stamp-ledger.md"));

    return { line, pot, usd, from, ref, date, rail, commit, ...(unrecorded ? { unrecorded } : {}) };
  }));
}

main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
