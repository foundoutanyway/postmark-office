// unchanged-seal.mjs — the receipt that lets a pen leave an unchanged store alone.
//
// THE COMPLAINT THIS ANSWERS (the Clocks campaign, POS-1522). Two jobs on the box
// redid all their work every fifteen minutes for an input that moves twice a day:
// the law pen (world2/tools/law-ingest.mjs) deleted and re-inserted every
// law_projection row of the newest settlement's law, and the keeping tick's
// world hydration (src/world-hydrate.mjs --to-store) re-derived the whole world
// graph and replaced its snapshot. About 94 of the law pen's 96 daily runs, and
// 87 to 89 of the hydration's (its snapshot also records where world main stands,
// and main moves six or seven quarter-hours a day), rewrote the rows the run
// before had written.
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
// THE DEPLOY WINDOW, AND WHY A SEAL NEAR ONE IS NOT TRUSTED. "This office commit"
// is read from the office's own receipt: `release.json` where the release train
// placed the tree, git's HEAD in a checkout. The train copies the receipt FIRST
// (.github/workflows/release-train.yml § Copy the release onto the box: the root
// files in one rsync, then each directory in its own) and pauses no timer, so for
// the length of that copy the box holds the new receipt over the old code. A pen
// that fired then would derive with the OLD code and seal the rows under the NEW
// commit, and every later run would find that seal in order: the old release's
// reading of the law, standing as unchanged until the next settlement. So a seal
// also says when its run STARTED (before it loaded a line of the deriver), and it
// is believed only if that was at least DEPLOY_GRACE_MINUTES after the receipt
// last landed on this disk (§ officeNow). After every deploy both pens therefore
// write in full for that long, then once more, then rest: three runs each.
//   · Thirty minutes, because the copy is about a dozen rsyncs of changed files
//     over one connection (seconds, a few minutes at the outside) and an `npm ci`
//     only when the lockfile moved; thirty is two fires of either timer and
//     several times the copy. A copy that ran longer than the grace would reopen
//     the window. The train sending the receipt last, or the deploy removing both
//     seals once the code is whole, would close it whatever the copy takes;
//     those are the release machinery's to change, not this file's.
//   · The start of the run, not the time of the seal: the code a run derives with
//     is the code on disk when it started, however long the derive then took.
//   · An office that cannot say when its receipt landed is never held.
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

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { readReleaseStamp, RELEASE_STAMP_FILE } from "../../src/release.mjs";

/** A held store is still rewritten in full once its last full write is this old. */
export const FULL_RUN_HOURS = 24;

/** A seal is believed only if its run started this long after the office's receipt last landed on disk. */
export const DEPLOY_GRACE_MINUTES = 30;

// When a file last changed ON THIS DISK. The later of its change time and its
// modified time: `rsync -a` carries the builder's mtime onto the box, so for a
// receipt the release train placed it is the change time (ctime) that says when
// it landed here, and for a file git wrote in place the two agree.
const landedMs = (path) => { const s = statSync(path); return Math.max(s.ctimeMs, s.mtimeMs); };

/**
 * The office this process is running from, read ONCE, before anything is
 * derived: `{ sha, landedMs }`. `sha` is the commit whose code this is: a
 * checkout's HEAD, else the release train's receipt (as world-hydrate.mjs resolves
 * `as_of_office`). `landedMs` is when that receipt last moved on this disk: for a
 * checkout, when HEAD last moved (git's own HEAD file and its reflog); for a
 * placed tree, when release.json landed. Either is null when the office cannot
 * say, and then nothing is ever held.
 */
export function officeNow(root) {
  try {
    const [top, head, headFile, headLog] = execFileSync("git",
      ["-C", root, "rev-parse", "--show-toplevel", "HEAD", "--git-path", "HEAD", "--git-path", "logs/HEAD"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n");
    if (resolve(top).toLowerCase() === resolve(root).toLowerCase()) {
      let at = null;
      try { at = Math.max(...[headFile, headLog].map((f) => resolve(root, f)).filter((f) => existsSync(f)).map(landedMs)); } catch { at = null; }
      return { sha: head, landedMs: Number.isFinite(at) ? at : null };
    }
  } catch { /* not a checkout of its own: the receipt is asked next */ }
  const stamp = readReleaseStamp(root);
  if (!stamp.deployed) return { sha: null, landedMs: null };
  let at = null;
  try { at = landedMs(resolve(root, RELEASE_STAMP_FILE)); } catch { at = null; }
  return { sha: stamp.sha, landedMs: at };
}

/**
 * When this run started: the process's own start, before it loaded a line of the
 * deriver. A test may name another instant (UNCHANGED_SEAL_STARTED_AT), and only
 * under node --test, the publish seam's one rule: a seal must not be datable by
 * an environment variable on the box.
 */
export function runStartedAt() {
  const named = process.env.NODE_TEST_CONTEXT ? Date.parse(process.env.UNCHANGED_SEAL_STARTED_AT ?? "") : NaN;
  return new Date(Number.isFinite(named) ? named : performance.timeOrigin).toISOString();
}

/**
 * Why `seal` is not to be believed across a deploy, or null when it is (§ THE
 * DEPLOY WINDOW). PURE: `landed` is `officeNow().landedMs`.
 */
export function sealTooNearADeploy(seal, landed, graceMinutes = DEPLOY_GRACE_MINUTES) {
  if (!Number.isFinite(landed)) return "this office cannot say when its release last landed on disk, so it cannot say the seal's run started clear of a deploy";
  const started = Date.parse(seal?.started_at ?? "");
  if (!Number.isFinite(started)) return "the seal does not say when its run started";
  if (started < landed + graceMinutes * 60_000) {
    return `the seal's run started ${new Date(started).toISOString()}, less than ${graceMinutes} minutes after this office's release landed on disk (${new Date(landed).toISOString()}): a deploy may still have been copying code under it`;
  }
  return null;
}

/** The seal at `path`, or null: no file, or one that does not parse, is no seal. */
export function readSeal(path) {
  try {
    const seal = JSON.parse(readFileSync(path, "utf8"));
    return seal && typeof seal === "object" ? seal : null;
  } catch { return null; }
}

/** Leave `seal` at `path`, whole or not at all (a temp file, renamed over it; a rename that fails takes its temp file with it). */
export function writeSeal(path, seal) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(seal)}\n`);
  try { renameSync(tmp, path); }
  catch (e) {
    try { unlinkSync(tmp); } catch { /* it is named in the error below either way */ }
    throw e;
  }
}
