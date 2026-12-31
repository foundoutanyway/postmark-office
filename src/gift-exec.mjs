// gift-exec.mjs — one founder gift, atomically, under the caller's flock.
//
// Invoked by ops.mjs as a subprocess (on the box: wrapped in `flock -w 30
// town.lock`, the same lock the ferry chain holds — a gift can never race a
// crossing). Does the whole critical section in one process: pull the clone,
// catch the ledger up (--append), mint the gift (--gift) through the town's OWN
// stamp-mint CLI (the single mint law — all its paranoia rides free), commit +
// push the sealed ledger with the pen's ceremony, read back the recipient's new
// balance. Prints exactly one JSON line.
//
// Env: TOWN_CLONE, STAMP_KEY (path to the pen's ed25519 pem), TOWN_PUSH=1,
//      BOT_NAME/BOT_EMAIL (penCommit's), TOWN_TZ.
// argv[2]: JSON { handle, amount, slug, by, date }.
//
// Exit 0 with { line, handle, amount, slug, by, date, balance, commit } or
// { error: { code, defect, hint } } (a bounce is an answer); exit 1 only when
// the machinery itself trips.

import { freshenExec } from "./clone-fresh.mjs";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { penTransaction } from "./write.mjs";
import { importTownTool, isPinStop, pinStopHint, townToolArgv } from "./town-tool.mjs"; // POS-994: the office's pinned copy of the town's mint runs, checked against the clone
import { landStampedTold } from "./stamp-lines.mjs"; // POS-341: the ledger's lines are recorded in the store in the commit's transaction
import { lastLedgerLine } from "./stamp-tail.mjs";
import { heldFor } from "./stamps-preview.mjs";
import { faultLogged } from "./fault-words.mjs"; // the office's own words for its own fault (POS-578)
import { hinted, residentStampsRead, stampsHint } from "./unconfirmed.mjs"; // POS-2046: where a gift shows

const HERE = dirname(fileURLToPath(import.meta.url));
const CLONE = process.env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");
const KEY_PATH = process.env.STAMP_KEY ?? "/srv/postmark-office/stamp-key.pem";

const answer = (obj) => { console.log(JSON.stringify(obj)); process.exit(0); };
const refusal = (code, defect, hint) => ({ error: { code, defect, hint } });
const err = (code, defect, hint) => answer(refusal(code, defect, hint));

// Map a stamp-mint FATAL (stderr) to a bounce code + a clean, warm hint. The CLI
// is the enforcer; this only translates its refusals into the door's vocabulary.
function classifyFatal(stderr) {
  const s = String(stderr);
  if (/no WHITE_PAGES room/.test(s)) return { code: 422, defect: "no such resident", hint: "a gift needs a resident to receive it — pick a handle that has a page in town" };
  if (/is a meep at/.test(s)) return { code: 422, defect: "meeps earn no stamps, and none are given to them", hint: "that handle is a town office / meep — gifts go to residents" };
  if (/--slug must be kebab/.test(s)) return { code: 422, defect: "slug must be kebab-case", hint: "lowercase letters, digits, and single hyphens" };
  if (/--amount must be/.test(s)) return { code: 422, defect: "amount must be a whole number ≥ 1", hint: "" };
  if (/ledger is behind the mail/.test(s)) return { code: 409, defect: "the ledger is catching up", hint: "the town is mid-crossing — try again in a moment" };
  if (/precedes the ledger tail/.test(s)) return { code: 409, defect: "the ledger moved ahead of the clock", hint: "try again in a moment" };
  return { code: 500, defect: "the mint refused", hint: faultLogged("the mint refused", { stderr: s }) }; // to this child's stderr, the office's log (POS-578)
}

async function main() {
  const { handle, amount, slug, by, date } = JSON.parse(process.argv[2] ?? "{}");
  if (!existsSync(KEY_PATH))
    return err(409, "not-yet-open", "the office has no pen key configured for the stamp-ledger");
  if (!existsSync(join(CLONE, "tools", "stamp-mint.mjs")))
    return err(409, "not-yet-open", "the office has no town clone with the mint engine");
  // POS-994: the pinned copy, checked against the clone BEFORE anything is written.
  try { townToolArgv(CLONE, "stamp-mint.mjs"); }
  catch (e) {
    if (isPinStop(e)) return err(503, "town-pin-mismatch", pinStopHint(e));
    throw e;
  }

  // WHOLE OR NOTHING (POS-296): a refused gift leaves no catch-up rows and no
  // gift line behind, and a push that cannot land leaves no commit. A gift
  // carries the giver's request and cannot be re-derived, so a refused one is
  // gone — which is what the giver was told.
  answer(await penTransaction(CLONE, async () => {
    freshenExec(CLONE);   // POS-382: a dirty copy is answered by name (503) and exits, before anything is written

    // Catch the ledger up so the gift lands on a settled tail (idempotent — the
    // ferry --appends each crossing, so between crossings this is a no-op), then
    // mint the gift. Both are the town's own CLI (the office's pinned copy,
    // POS-994); nothing here reimplements minting.
    const run = (args) => execFileSync(process.execPath, townToolArgv(CLONE, "stamp-mint.mjs", [...args, "--key", KEY_PATH, "--repo", CLONE]), { encoding: "utf8" });
    try {
      run(["--append"]);
      run(["--gift", handle, "--amount", String(amount), "--slug", slug, "--by", by, "--date", date]);
    } catch (e) {
      if (isPinStop(e)) return refusal(503, "town-pin-mismatch", pinStopHint(e));
      const { code, defect, hint } = classifyFatal(e.stderr ?? e.message ?? e);
      return refusal(code, defect, hint);
    }

    // Commit + push the sealed ledger (the pen's ceremony — same push path letters
    // and stakes use). The gift line is the tail; any catch-up mints ride along.
    // POS-1309: landed and not recorded by the store is the gift's own answer plus `unrecorded`, never a trip to retry
    // (a retried gift would mint again): stamp-lines.mjs § landStampedTold.
    const landing = await landStampedTold(CLONE, [join(CLONE, "WHITE_PAGES", "stamp-ledger.md")],
      `gift: ${by} → ${handle} · ${amount} · gift:${slug} (via postmark-office ops desk)`);
    if (landing?.error) return { error: hinted(landing.error, stampsHint(residentStampsRead(handle))) };
    const unrecorded = landing?.unrecorded ?? null;
    const commit = unrecorded ? unrecorded.commit : landing;

    // Read back the signed gift line + the recipient's new balance from the town's
    // own fold (one source of truth — never a hand-rolled parse). SNAPSHOT 7
    // (POS-314): the line is the file's last, read from its end, and the balance
    // is heldFor's (town_stamps plus the tail when the index is on the store, the
    // whole fold otherwise).
    const line = lastLedgerLine(join(CLONE, "WHITE_PAGES", "stamp-ledger.md"));
    const held = await heldFor(CLONE, handle);
    // heldFor answers `unread` where its folds can't run; the receipt then reads
    // the balance the way it always did, the town's foldBalances over the file.
    const balance = held.unread ? await (async () => {
      const { parseStampLedger, foldBalances } = await importTownTool(CLONE, "stamp-mint.mjs");
      return foldBalances(parseStampLedger(readFileSync(join(CLONE, "WHITE_PAGES", "stamp-ledger.md"), "utf8"))).get(handle) ?? 0;
    })() : held.liquid;

    return { line, handle, amount, slug, by, date, balance, commit, ...(unrecorded ? { unrecorded } : {}) };
  }));
}

main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
