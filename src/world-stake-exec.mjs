// world-stake-exec.mjs — one world-mark stake or unstake, atomically, under the
// caller's flock. The exact shape of stake-exec.mjs (the vote lane), because the
// ceremony is the same one and copying it deliberately is safer than inventing a
// second one: pull the clone, run the TOWN's own engine, commit the sealed ledger
// with the pen's ceremony, print exactly one JSON line.
//
// Env: TOWN_CLONE, STAMP_KEY (path to the pen's ed25519 pem), TOWN_PUSH=1,
//      BOT_NAME/BOT_EMAIL (penCommit's), TOWN_TZ.
// argv[2]: JSON { verb: "stake"|"unstake", handle, mark, n, via?, date }.
//
// Exit 0 with {applied,...} or {error:{code,defect,hint}} (a bounce is an answer);
// exit 1 only when the machinery itself trips.

import { freshenExec } from "./clone-fresh.mjs";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { importTownTool, isPinStop, pinStopHint } from "./town-tool.mjs"; // POS-994: the town's stake engine is the office's pinned copy
import { execFileSync } from "node:child_process";
import { penTransaction } from "./write.mjs";
import { landStampedTold } from "./stamp-lines.mjs"; // POS-341: the ledger's lines are recorded in the store in the commit's transaction
import { withMarkHeld, stakeRefusalUnderLock, keptAlready } from "./mark-stake-lock.mjs"; // WLD-27 A: no stake lands behind a mark that has left, and no change is read half-landed
import { hinted, markStakeRead, takenBackHint } from "./unconfirmed.mjs"; // POS-2046

const HERE = dirname(fileURLToPath(import.meta.url));
const CLONE = process.env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");
const KEY_PATH = process.env.STAMP_KEY ?? "/srv/postmark-office/stamp-key.pem";

async function main() {
  const payload = JSON.parse(process.argv[2] ?? "{}");
  const verb = payload.verb === "unstake" ? "unstake" : "stake";
  if (!existsSync(KEY_PATH)) {
    console.log(JSON.stringify({ error: { code: 409, defect: "not-yet-open", hint: "the office has no pen key configured for the stamp-ledger" } }));
    return;
  }
  if (!existsSync(join(CLONE, "tools", "world-stake.mjs"))) {
    console.log(JSON.stringify({ error: { code: 503, defect: "not-yet-open", hint: "this town clone carries no world-stake engine — the P3 grammar is not merged there yet" } }));
    return;
  }
  const keyPem = readFileSync(KEY_PATH, "utf8");
  // POS-994: the office's pinned copy of the stake engine, checked against the
  // clone before anything is written; a town change the office has not pinned
  // stops the stake by name.
  let worldStakeApply, worldUnstakeApply;
  try { ({ worldStakeApply, worldUnstakeApply } = await importTownTool(CLONE, "world-stake.mjs")); }
  catch (e) {
    if (!isPinStop(e)) throw e;
    console.log(JSON.stringify({ error: { code: 503, defect: "town-pin-mismatch", hint: pinStopHint(e) } }));
    return;
  }

  // THE WHOLE CHANGE UNDER THE MARK'S LOCK (mark-stake-lock.mjs, WLD-27 A and
  // Bevel's first review R1): taken before the append, let go only after the
  // landing or the rollback below is finished, so no reader of this mark's
  // escrow sees a line that may yet un-happen. A stake asks the record first
  // and is refused, with no line written, when the mark has left.
  let result;
  try {
    result = await withMarkHeld(payload.mark, async (client) => {
      if (verb === "stake") {
        const refused = await stakeRefusalUnderLock(client, payload.mark);
        if (refused) return { error: { code: refused.code, defect: refused.defect, hint: refused.hint } };
      }
      // WHOLE OR NOTHING (POS-296), stake-exec's shape: a stake or unstake the pen
      // cannot land leaves no line and no commit behind.
      return penTransaction(CLONE, async () => {
        freshenExec(CLONE);   // POS-382: a dirty copy is answered by name (503) and exits, before anything is written

        // A KEEP LENDS ONCE (POS-1918): an earlier keep whose landing nobody could confirm may stand in the ledger just pulled, so it is
        // asked here and nowhere earlier (world-stake.mjs § A KEEP LENDS ONCE says which stakes carry `once`)
        if (verb === "stake" && payload.once === true) {
          const M = await importTownTool(CLONE, "stamp-mint.mjs");
          const lent = M.foldWorldMarkPositions(M.parseStampLedger(readFileSync(join(CLONE, "WHITE_PAGES", "stamp-ledger.md"), "utf8"))).get(`${payload.mark}|${payload.handle}`) ?? 0;
          if (lent >= 1) return { error: keptAlready(payload.mark, lent) };
        }

        let result;
        try {
          result = verb === "unstake"
            ? worldUnstakeApply(CLONE, { handle: payload.handle, mark: payload.mark, n: payload.n, date: payload.date }, keyPem)
            : worldStakeApply(CLONE, { handle: payload.handle, mark: payload.mark, n: payload.n, via: payload.via ?? "api", date: payload.date }, keyPem);
        } catch (e) {
          if (e.code) return { error: { code: e.code, defect: e.defect, hint: e.hint } };
          throw e;
        }

        if (result.applied > 0) {
          // POS-1309: landed and not recorded is the act's own answer plus `unrecorded`, never a trip to retry (§ landStampedTold)
          const landing = await landStampedTold(CLONE, [join(CLONE, "WHITE_PAGES", "stamp-ledger.md")],
            verb === "unstake"
              ? `unstake: ${payload.handle} <- world-mark/${payload.mark} · ${result.applied}`
              : `stake: ${payload.handle} -> world-mark/${payload.mark} · ${result.applied} (via ${payload.via ?? "api"})`);
          if (landing?.error) return { error: verb === "unstake" ? hinted(landing.error, takenBackHint(markStakeRead(payload.mark))) : landing.error };
          if (landing?.unrecorded) result.unrecorded = landing.unrecorded;
          const commit = landing?.unrecorded ? landing.unrecorded.commit : landing;
          // A stake that moved stamps wrote a line; no commit means the line is
          // not in the clone any more (another writer reset it before the pen
          // staged it). Its answer names its own write or refuses (POS-922).
          if (!commit) return { error: { code: 503, defect: "the stake's line did not reach the ledger", hint: verb === "unstake" ? "nothing was returned and your stake stands — try again" : "nothing was staked and your stamps are untouched — try again" } };
          result.commit = commit;
        }
        result.verb = verb;
        return result;
      });
    }, { refusal: verb === "unstake" ? "nothing was returned and your stake stands" : "nothing was staked and your stamps are untouched" });
  } catch (e) {
    if (!e?.code || !e?.defect) throw e;
    result = { error: { code: e.code, defect: e.defect, hint: e.hint } };
  }
  console.log(JSON.stringify(result));
}

main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
