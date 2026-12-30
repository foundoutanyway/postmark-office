#!/usr/bin/env node
// stamp-land.mjs — LAND WHAT A TOWN VERB WROTE TO THE STAMP LEDGER, THROUGH THE STORE (POS-1309).
//
//   flock -w 300 /srv/postmark-office/town.lock \
//     node tools/stamp-land.mjs --clone <town clone> --message "<commit message>" [--path <another file the act wrote>]... [--json]
//
// The supported landing for ledger lines no office door or pass lands on its own (src/stamp-landing.mjs § landLedger): an
// operator who ran a town verb by hand (stamp-mint.mjs --gift, --town-issuance, epoch-close.mjs --grant …), a standalone
// bug-stage pass (tools/bug-stage-plan.mjs --land runs the same function). A raw `git commit && git push` of the ledger is not a
// supported landing: with STAMP_LINES=store it leaves the store behind its export until something else catches it up, which is
// the class POS-1309 closes. This one checks the change is an append, runs the town's own verifier with the office's pinned key,
// and lands: with STAMP_LINES=store in ONE store transaction (stamp_lines and the commit land together, or neither does); with
// the switch off, as the plain pen commit (the git route, exactly as before; nothing here turns the switch on).
//
// The push follows the pen's TOWN_PUSH, as every pen commit does (/etc/postmark-office.env sets it on the box).
// Exit 0 landed, or nothing to land; 1 refused or not landed (nothing committed, nothing recorded); 2 usage; 5 LANDED and NOT
// recorded by the store (stamp-lines.mjs § landedNotRecorded): never run it again for the same lines, the next --sync records them.

import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const USAGE = "usage: stamp-land.mjs --clone <town clone> --message <commit message> [--path <file>]... [--json]";

export async function main(argv = process.argv.slice(2), { log = console.log, err = console.error, env = process.env } = {}) {
  const opt = (name) => { const i = argv.indexOf(name); return i === -1 ? null : argv[i + 1] ?? null; };
  const clone = opt("--clone"), message = opt("--message");
  if (!clone || !message) { err(USAGE); return 2; }
  const paths = [];
  argv.forEach((a, i) => { if (a === "--path" && argv[i + 1]) paths.push(resolve(clone, argv[i + 1])); });
  const { landLedger } = await import("../src/stamp-landing.mjs");
  const { UNRECORDED_EXIT } = await import("../src/stamp-lines.mjs");
  const { isUnconfirmed, putBackSaid } = await import("../src/unconfirmed.mjs");
  let out;
  try { out = await landLedger(resolve(clone), { message, paths, env, log: err }); }
  catch (e) { err(`[stamp-land] FATAL: ${String(e?.message ?? e).split("\n")[0]}`); return 1; }
  if (argv.includes("--json")) log(JSON.stringify(out));
  // landed and NOT recorded (stamp-lines.mjs § landedNotRecorded): the act happened, so never land it again; not a complete landing
  if (out.unrecorded) { err(`[stamp-land] LANDED, NOT RECORDED: ${out.unrecorded.defect}. ${out.unrecorded.hint}`); return UNRECORDED_EXIT; }
  if (out.landed) { if (!argv.includes("--json")) log(`[stamp-land] landed ${out.lines} ledger line(s) as ${out.commit ?? "(no new commit)"}, through the ${out.through}`); return 0; }
  if (out.nothing) { if (!argv.includes("--json")) log("[stamp-land] the ledger holds nothing new: nothing to land"); return 0; }
  // POS-2046: a push whose landing is not known is never said as not landed
  if (isUnconfirmed(out.error)) { err(`[stamp-land] NOT CONFIRMED: ${out.error.defect} ${putBackSaid(out.error)}`); return 1; }
  err(`[stamp-land] NOT LANDED: ${out.refused ?? out.error?.defect ?? "the pen's push could not land"}`);
  return 1;
}

// Script only when run as one (the realpath compare: deploy/welcome-pass.mjs § entry guard).
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) process.exitCode = await main();
