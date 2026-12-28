// pot-keep-exec.mjs — the one change a pot stake may take, atomically, under the caller's flock.
//
// THE RULING (POS-1305/the-rest-of-the-shape, Darko 2026-12-17: "Agreed on
// both."): a household may change a stake that chose to STAY so that it comes
// back at the NEXT close, and it still counts in full for that close. And
// (POS-1305/no-take-out-act, the same day): "we can't let the "take my stamps
// out" act exist as it can cause last minute pulls." So this file moves NOTHING.
// It writes the town's arrow-free `pot-keep` row, which only says when a lot
// comes home; the stamps stay in the pot, and size it, until a close returns
// them. There is no reverse change, no part of a lot, and no second change.
//
// pot-stake-exec.mjs's twin: the same subprocess shape, the same flock, the same
// pen, the same one-JSON-line contract, the same landing. Every line it appends
// is built by the TOWN's own builder (potKeepLine) and signed by the TOWN's own
// appendSigned, both the office's pinned copies (POS-994).
//
// WHOSE CHANGE IT IS. The row's `by:` must be the lot's ORIGINAL STAKER, the one
// handle the town's verifier accepts there (tools/stamp-verify.mjs § THE ONE
// CHANGE, at the office's pin: "a household changes only its own"). So the
// handle is RESOLVED from the lot (the town's foldPotLotIndex), required among
// the handles the authenticated key acts for, and passed to potKeepLine exactly;
// another resident of the same household is never substituted for it, and a
// `from` naming anyone but the staker is refused (Rivet on CORE-307, from the
// independent Town review of postmark#5584).
//
// Env: TOWN_CLONE, STAMP_KEY, TOWN_PUSH, BOT_NAME/BOT_EMAIL, TOWN_TZ.
// argv[2]: JSON { from, handles: [...], pot, lot, via, date }.

import { freshenExec } from "./clone-fresh.mjs";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { penTransaction } from "./write.mjs";
import { importTownTool, isPinStop, pinStopHint } from "./town-tool.mjs"; // POS-994: the town's mint is the office's pinned copy
import { landStampedTold } from "./stamp-lines.mjs"; // POS-341: the ledger's lines are recorded in the store in the commit's transaction

const HERE = dirname(fileURLToPath(import.meta.url));
const CLONE = process.env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");
const KEY_PATH = process.env.STAMP_KEY ?? "/srv/postmark-office/stamp-key.pem";

const err = (code, defect, hint) => ({ error: { code, defect, hint } });

const PREDATES = err(503, "town-law-predates-choice",
  "the town code this office runs has no stake choice (POS-1305's grammar is not in it), so there is no staying stake to change; nothing was written");

/**
 * THE CHANGE, JUDGED. Pure: the preview and the act call it with the same
 * inputs and refuse alike. `lots` is the town's foldPotLotIndex over the ledger
 * (every lot ever staked, by `${pot}|${lot}`, closed ones at n 0); `handles` is
 * what the authenticated key acts for. No such lot, already home and already
 * coming back are the town verifier's own refusals, in its order, so nothing this
 * door writes is a row the verifier would then fail. The verifier's fourth (a
 * `by:` that is not the staker) cannot arise, because `by:` is the resolved
 * staker; in its place stand the door's two: the key must act for the staker,
 * and a `from` naming anyone else is refused.
 */
export function judgePotKeep({ lots, pots, pot, lot, from, handles }) {
  if (!pot || !lot) return err(422, "incomplete change", 'required: pot and lot — household { do: "stake", args: { from: "…", pot: "…", lot: "…", keep: "back" } }');
  const row = pots.find((p) => p.id === pot);
  if (!row) {
    return err(404, `no pot "${pot}"`, `the town posts: ${pots.map((p) => p.id).join(", ") || "no pots at all right now"}`);
  }
  // A pot that is not open has no close this office runs (the monthly close skips it; the town's close refuses it). The
  // change ruling adds no status condition, so the one-way change still lands there; what changes is the wording: nothing
  // the door says about such a pot names a close, a count or a retirement outcome (Rivet's ruling on the review of #1535,
  // F1). CORE-307/c (Darko, 18 December 2026): "retire happens at a close", and the town runs that close only while the pot's
  // file says open (CORE-306, tools/epoch-close.mjs --close --retire). A pot already retired needs no word of its own here:
  // its retiring close brought every lot home, and a lot that has come home is refused below by name.
  const open = row.data?.status === "open";
  const l = lots.get(`${pot}|${lot}`);
  if (!l) return err(404, `no stake on pot ${pot} is lot "${lot}"`, "a lot is named on the receipt of the stake that made it (`lot`), and only a stake that chose stay or back has one");
  const staker = l.handle;
  const held = handles instanceof Set ? handles : new Set(handles ?? []);
  if (!held.has(staker)) {
    return err(403, `lot "${lot}" is ${staker}'s stake, and your key does not act for ${staker}`,
      "a household changes only its own stakes, through the key of the resident who staked");
  }
  if (from != null && from !== staker) {
    return err(403, `lot "${lot}" was staked by ${staker}, not ${from}`,
      `the change is made in the staker's own name; name from: "${staker}" (another resident of the household cannot change it for them)`);
  }
  if (!(l.n > 0)) return err(409, `lot "${lot}" has already come home`, "there is nothing left in the pot to change");
  if (l.keep !== "stay") {
    return err(409, open
      ? `lot "${lot}" already comes back at the next close${l.changed ? " (changed once already)" : ""}`
      : `lot "${lot}" is already set to come back${l.changed ? " (changed once already)" : ""}`,
    "the one change is stay → back, once; there is no way back to staying, and nothing comes out in part");
  }
  return { pot, lot, handle: staker, stamps: l.n, keep_was: "stay", keep: "back", open };
}

/** The judgment's inputs, built once for the preview and the act: the pinned engine, the ledger's lots, the pots. */
export async function potKeepInputs(clone) {
  const mint = await importTownTool(clone, "stamp-mint.mjs"); // POS-994: the pinned copy
  const { readPots } = await import(pathToFileURL(join(HERE, "funding.mjs")));
  if (typeof mint.foldPotLotIndex !== "function" || typeof mint.potKeepLine !== "function") return { mint, predates: true };
  const ledger = join(clone, "WHITE_PAGES", "stamp-ledger.md");
  const entries = existsSync(ledger) ? mint.parseStampLedger(readFileSync(ledger, "utf8")) : [];
  return { mint, lots: mint.foldPotLotIndex(entries), pots: readPots(clone).pots };
}

/** The town's row for a judged change, checked to say exactly that before anything is appended. */
export function keepRow({ mint, judged, date, via }) {
  const line = mint.potKeepLine({ date, pot: judged.pot, lot: judged.lot, handle: judged.handle, via });
  const c = mint.classifyEntry(line);
  if (c?.kind !== "pot-keep" || c.pot !== judged.pot || c.lot !== judged.lot || c.handle !== judged.handle) return PREDATES;
  return { line };
}

async function main() {
  const payload = JSON.parse(process.argv[2] ?? "{}");
  if (!existsSync(KEY_PATH)) {
    console.log(JSON.stringify(err(409, "not-yet-open", "the office has no pen key configured for the stamp-ledger")));
    return;
  }
  const keyPem = readFileSync(KEY_PATH, "utf8");
  try { await importTownTool(CLONE, "stamp-mint.mjs"); }
  catch (e) {
    if (!isPinStop(e)) throw e;
    console.log(JSON.stringify(err(503, "town-pin-mismatch", pinStopHint(e))));
    return;
  }

  // WHOLE OR NOTHING (POS-296): a change the pen cannot land leaves no line and no commit behind.
  const result = await penTransaction(CLONE, async () => {
    freshenExec(CLONE);   // POS-382: a dirty copy is answered by name (503) and exits, before anything is written

    const inputs = await potKeepInputs(CLONE);
    if (inputs.predates) return PREDATES;
    const judged = judgePotKeep({ lots: inputs.lots, pots: inputs.pots, pot: payload.pot, lot: payload.lot, from: payload.from, handles: payload.handles });
    if (judged.error) return judged;
    const via = payload.via ?? "api";
    const row = keepRow({ mint: inputs.mint, judged, date: payload.date, via });
    if (row.error) return row;
    inputs.mint.appendSigned(CLONE, [row.line], keyPem);
    const result = { ...judged, moved: 0 };
    // POS-1309: landed and not recorded is the change's own answer plus `unrecorded`, never a trip to retry
    // On a pot that is not open the commit names no close either, as the answer does (CHANGE_NOT_OPEN_SAYS; Rivet's read of
    // #1535 at 627c0667); on an open pot it reads as before.
    const landing = await landStampedTold(CLONE, [join(CLONE, "WHITE_PAGES", "stamp-ledger.md")], judged.open === false
      ? `pot-keep: ${judged.handle}'s lot ${judged.lot} on pot/${judged.pot} set to come back; the pot is not open, so no close is named (via ${via})`
      : `pot-keep: ${judged.handle}'s lot ${judged.lot} on pot/${judged.pot} comes back at the next close (via ${via})`);
    if (landing?.error) return landing;
    if (landing?.unrecorded) { result.commit = landing.unrecorded.commit; result.unrecorded = landing.unrecorded; }
    else result.commit = landing;
    return result;
  });
  console.log(JSON.stringify(result));
}

// ── entry guard (pot-stake-exec.mjs § the junction lesson) ───────────────────
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) {
  main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
}
