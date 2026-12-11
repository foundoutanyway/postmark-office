// unchanged-seal.mjs — the receipt that lets a pen leave an unchanged store alone.
//
// THE COMPLAINT THIS ANSWERS (the Clocks campaign, POS-1522). Two jobs on the box
// redid all their work every fifteen minutes for an input that moves twice a day:
// the law pen (world2/tools/law-ingest.mjs) deleted and re-inserted every
// law_projection row of the newest settlement's law, and the keeping tick's
// world hydration (src/world-hydrate.mjs --to-store) re-derived the whole world
// graph and replaced its snapshot. About 94 of each job's 96 daily runs rewrote
// the rows the run before had written.
//
// WHAT A SEAL IS. When a pen has written, it asks the STORE for a count and a
// digest of the rows it just wrote, inside the transaction that wrote them, and
// leaves the answer in one small JSON file beside its other state, with the key
// the rows were derived for: the world sha, and the office sha whose code derived
// them. The next run asks the store the same question about the rows that are
// there NOW, and leaves them alone only when every answer is the seal's.
//
// WHY THAT IS EXACT, and "the head names this sha" is not. A head says which sha
// was ingested; it says nothing about the rows. The digest is over every row's
// content, in a fixed order, computed by the store both times, so:
//   · a row deleted, added or changed since the seal moves the count or the digest;
//   · a seal for another world sha, or left by another office release (whose
//     deriver may read the same law differently), is not this run's seal;
//   · a seal that is missing, unreadable or edited fails the comparison.
// Each of these ends the same way: the full rewrite the pen has always done, which
// leaves a fresh seal. The only thing a seal can do is permit a pen to write nothing.
//
// WHAT IT MUST NEVER DO.
//   · Never be the reason a pen does not write. A check that cannot be made (no
//     file, no office sha, a store that will not answer the question) is "not
//     held", and the pen writes as it did before there were seals.
//   · Never be read as the store. It is not law and not a projection: delete it at
//     any moment and the cost is one full rewrite.
//   · Never let a held store go a day unwritten. A pen rewrites in full once its
//     last full write is FULL_RUN_HOURS old, whatever the seal says, because a
//     rewrite is also how a projection heals from a fault no digest can see (a
//     deriver that changed without its office sha changing, a machine that did).
//   · Never have two writers (one file, one writer): each seal file is written by
//     its own pen and by nothing else.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** A held store is still rewritten in full once its last full write is this old. */
export const FULL_RUN_HOURS = 24;

/** The seal at `path`, or null: no file, or one that does not parse, is no seal. */
export function readSeal(path) {
  try {
    const seal = JSON.parse(readFileSync(path, "utf8"));
    return seal && typeof seal === "object" ? seal : null;
  } catch { return null; }
}

/** Leave `seal` at `path`, whole or not at all (a temp file, renamed over it). */
export function writeSeal(path, seal) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(seal)}\n`);
  renameSync(tmp, path);
}
