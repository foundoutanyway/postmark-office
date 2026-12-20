// stamp-landing.mjs — THE ONE SUPPORTED LANDING FOR LEDGER LINES A TOWN VERB WROTE (POS-1309).
//
// Darko, 2026-12-08 (POS-1309/b): "finish the store path". Every writer of stamp lines lands through the store, so a successful
// landing leaves the store's chain and its signed export at the same verified head. The town's verbs (tools/stamp-mint.mjs
// --gift, --stage-mint, --town-issuance …, tools/epoch-close.mjs, tools/world-stake.mjs …) WRITE the ledger file
// (appendSigned, stamp-mint.mjs, is a writeFileSync), and at town e3e7019a none of them pushes it. ONE CAN COMMIT IT LOCALLY:
// tools/founding-act.mjs --execute --commit makes a local commit of the ledger (its line 247; never pushed, its line 248). That
// commit is not a supported landing: this landing compares the disk with HEAD, so after it there is "nothing to land", and the
// act's lines would reach the store only when a later writer's sync catches them up. THE SUPPORTED RECIPE is the act WITHOUT
// --commit (its default leaves the lines in the working tree), then tools/stamp-land.mjs (deploy/STAMP-STORE-CUTOVER.md).
// The landing is always the office's, and this is it, for every caller that has lines on disk and no landing of its own: an
// operator after a hand-run town verb (tools/stamp-land.mjs), a standalone bug-stage pass (tools/bug-stage-plan.mjs --land).
// The crossing never runs it: its whole-ledger verify belongs off the town lock, so the crossing lands through its own planned
// landings and REFUSES a ledger line none of them carried (deploy/ferry-crossing.sh § ledger_landed; Rivet on POS-1309, 2026-12-10).
//
//   1. THE CHANGE IS AN APPEND. The ledger's committed bytes (HEAD) are a prefix of what is on disk, and nothing past them is
//      blank: a ledger whose past moved is refused before anything else is asked (town law: append-only).
//   2. THE TOWN'S OWN VERIFIER IS GREEN over the clone, with the office's PINNED public key (POS-994: the pinned copy is the
//      trust root), as the keep tick's strict verify is: a line it would refuse never lands.
//   3. THE LANDING IS stamp-lines.mjs § landStamped: with STAMP_LINES=store, one store transaction records every line past the
//      store's head (each seal recomputed, each signature verified) and lands the commit inside it, so both land or neither
//      does; with the switch off it is the plain pen commit, exactly as before (the switch is never turned on here). A push that
//      cannot land is answered `{ error }` with nothing recorded. Git landed and the store's COMMIT failed is answered as its own
//      outcome, landed AND `unrecorded` (§ landedNotRecorded): never a refusal a caller would retry, never a complete success.
//
// The caller holds the town lock (flock on town.lock), as for every pen commit.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { importTownTool, pinnedToolsDir } from "./town-tool.mjs";
import { landStampedTold, stampLinesOn } from "./stamp-lines.mjs";

export const LEDGER_REL = join("WHITE_PAGES", "stamp-ledger.md");

const git = (clone, ...args) => execFileSync("git", ["-C", clone, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

/** The town's verifier with the office's pinned key: `(clone) => { ok, problems }`. */
export async function pinnedVerifier(clone) {
  const { verifyStampLedger } = await importTownTool(clone, "stamp-verify.mjs");
  const pubkeyPem = readFileSync(join(pinnedToolsDir(clone, ["stamp-verify.mjs"]), "stamp-pubkey.pem"), "utf8");
  return (repo) => verifyStampLedger(repo, { pubkeyPem });
}

/**
 * What the clone's ledger holds past its committed bytes: `{ changed: false }`, or `{ changed: true, appended: <lines> }`, or
 * `{ refused }` when the past moved (the committed bytes are not a prefix of the disk's).
 */
export function ledgerAppendOf(clone) {
  const path = join(clone, LEDGER_REL);
  const now = existsSync(path) ? readFileSync(path, "utf8") : "";
  let committed = "";
  try { committed = git(clone, "show", `HEAD:${LEDGER_REL.split("\\").join("/")}`); } catch { committed = ""; }
  if (now === committed) return { changed: false };
  if (!now.startsWith(committed)) return { refused: "the stamp ledger on disk is not its committed bytes plus new lines: its past moved, and it is append-only by town law. Nothing was landed." };
  const appended = now.slice(committed.length).split("\n").filter((l) => l.trim() !== "");
  return { changed: true, appended };
}

/**
 * LAND THE LEDGER'S NEW LINES (and `paths`, any other files the same act wrote) as one commit. Answers one of:
 *   `{ landed: false, nothing: true }`         the ledger holds nothing new (and `paths` nothing either)
 *   `{ landed: false, refused }`               not an append, or the verifier is red: nothing was committed or recorded
 *   `{ landed: false, error }`                 the pen's push could not land (the pen's own not-landed answer)
 *   `{ landed: true, commit, lines, through }` `through` is "store" (recorded in stamp_lines with the commit) or "git" (switch off)
 *   `{ landed: true, commit, lines, through: "git", unrecorded }`  Git landed and the store did NOT record (stamp-lines.mjs §
 *                                              landedNotRecorded): the act happened, never to be landed again, and it is not a
 *                                              complete store landing; the next stamped write or --sync records the lines
 */
export async function landLedger(clone, { message, paths = [], env = process.env, verify = null, engine = null, log = (l) => console.error(l) } = {}) {
  if (!message) throw new Error("landLedger needs the commit's message");
  const change = ledgerAppendOf(clone);
  if (change.refused) return { landed: false, refused: change.refused };
  const others = paths.filter((p) => git(clone, "status", "--porcelain", "--", p).trim() !== "");
  if (!change.changed && !others.length) return { landed: false, nothing: true };
  if (change.changed) {
    const verifier = verify ?? await pinnedVerifier(clone);
    const v = await verifier(clone);
    if (!v.ok) return { landed: false, refused: `the town's stamp-verify is red over the ledger as it stands, so nothing lands: ${String(v.problems?.[0] ?? "no reason given").split("\n")[0]}` };
  }
  const ledger = join(clone, LEDGER_REL);
  const out = await landStampedTold(clone, [...(change.changed ? [ledger] : []), ...others], message, { env, log, ...(engine ? { engine } : {}) });
  if (out?.error) return { landed: false, error: out.error };
  const lines = change.changed ? change.appended.length : 0;
  if (out?.unrecorded) return { landed: true, commit: out.unrecorded.commit, lines, through: "git", unrecorded: out.unrecorded };
  return { landed: true, commit: out ?? null, lines, through: stampLinesOn(env) && change.changed ? "store" : "git" };
}
