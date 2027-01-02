// write.mjs — the write spine (gold plan postmark-doors, P2).
//
// One job: turn a validated POST /letters payload into a letter file in the
// sender's outbox, landed as a bot commit on the office's own town clone.
// The ferry delivers on its own cadence — the office accepts mail, it never
// delivers it. Push is env-gated so dev smoke can prove the whole path
// without touching the real town.
//
// Env: TOWN_CLONE (path), TOWN_PUSH=1 to push, BOT_NAME / BOT_EMAIL.

import { freshenClone } from "./clone-fresh.mjs";
import { gitNet } from "./git-net.mjs";
import { fetchMainArgs } from "./clone-line.mjs"; // a World clone may call another branch of GitHub's `main`
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, rmdirSync, realpathSync } from "node:fs";
import { dirname, join, relative, isAbsolute, resolve } from "node:path";

import { createRequire } from "node:module";
import { nextCrossingAt, nextCrossingForReceipt } from "./crossings.mjs";
import { probeOf } from "./index-probe.mjs";
import { pinnedToolsDir, isPinStop, pinStopHint } from "./town-tool.mjs";
import { pokeRefresh } from "./refresh-poke.mjs"; // POS-1522: a landed commit says "survey now" to the site refresh
import { UNCONFIRMED, unconfirmedError } from "./unconfirmed.mjs"; // POS-2046

const slugify = (s) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "letter";

// The bounce vocabulary, one factory for the whole spine: `{ code, defect, hint }`
// on an Error, which is the shape both doors catch and turn into an answer.
const bounce = (code, defect, hint) => { const e = new Error(defect); Object.assign(e, { code, defect, hint }); return e; };

// THE LETTER-FIELD POLICY IS THE TOWN'S, ONE IMPLEMENTATION (POS-1165, POS-1036; Darko 2026-11-14 "Same check at merge"; Wright 2026-11-21: "One
// shared letter-field check, used by both office validateLetter and the trusted town merge path, with each caller keeping its own identity and
// ownership checks"). The thread's grammar, the body-size courtesy, the stake trio and the echo of a refused value (`shown`, POS-923) live in the
// town's tools/letter-fields.mjs, which the town's witness applies to a letter sent as a PR. This door runs the office's PINNED copy of that same
// file (tools/town-pins.mjs, reviewed as office code), never a regex of its own. What stays here is the office's own: required fields and their
// types, key ownership, the held index probe, the unseen-thread note, and the title / slug / date / id of a letter being CREATED.
//
// validateLetter is SYNCHRONOUS and stays so, so the pinned module is read through require(esm) (Node 22.12 and later; the file imports nothing and
// has no top-level await). The pinned copy is reached ONLY through the loader (pinnedToolsDir checks the clone's copy of the file against the pin,
// as it does for every pinned town module: a differing copy, or none, stops by name: 503 town-pin-mismatch), so a clone that does not hold the
// town's file never gets the policy skipped or swapped.
const requireEsm = createRequire(import.meta.url);
function letterFields(clone) {
  try {
    return requireEsm(join(pinnedToolsDir(clone, ["letter-fields.mjs"]), "letter-fields.mjs")); // checked against the clone, as every pinned module is
  } catch (e) {
    if (isPinStop(e)) throw bounce(503, "town-pin-mismatch", pinStopHint(e));
    throw e;
  }
}

// ONE CLOCK (postmark#2922). This used to walk its own `CROSSINGS_UTC = [0, 12]`
// for the next 00:00Z/12:00Z instant while crossings.mjs counted the same
// beats from the ledger's epoch — two files, one clock, and a doorstep that
// could name a different boat than the receipt did. The instant is derived
// there now; the signature and the answer here are unchanged (a strictly
// future 00:00Z or 12:00Z, as test/write.test.mjs pins).
export function nextCrossing(now = new Date()) {
  return nextCrossingAt(now instanceof Date ? now.getTime() : now);
}

const git = (clone, ...args) =>
  execFileSync("git", ["-C", clone, ...args], { encoding: "utf8" }).trim();
// A git call that waits on GitHub (a push or a fetch): bounded, so a hang fails in seconds on the same path (git-net.mjs, POS-1720).
const gitRemote = (clone, ...args) =>
  execFileSync(...gitNet(["-C", clone, ...args], { encoding: "utf8" })).trim();

// ── WHOLE OR NOTHING (POS-296) ───────────────────────────────────────────────
//
// A write that answers "failed" leaves nothing behind in the clone. Before this,
// three shapes of residue were possible, and each one lied to somebody:
//   · an appended or created file with no commit (the exec refused after the
//     write): the next write's `pull --rebase` refused on it, so one refusal
//     became an outage of every pen (the 2026-09-28 dirty clone, 4.5 hours);
//   · a commit that never landed (the push lost its race three times): the
//     resident was told no, and the next write's push carried the row anyway;
//   · an untracked letter file: the resident's re-send bounced 409.
//
// `penTransaction` records HEAD and the dirt already present, runs `fn`, and
// on a throw or an `{ error }` answer puts back every path `fn` changed:
// tracked paths return to HEAD's bytes, created paths are removed. A commit
// that `fn` made and that is not on the remote is unmade first. When the push
// could not land, the clone is then rebased onto the fetched origin/main, so it
// matches the town rather than standing behind it.
//
// Two limits, named. A commit that LANDED is never unmade — it is the town's
// now, and a later failure in the same act cannot take it back. And a process
// killed outright (SIGKILL, OOM, a reboot) runs no JS; the ferry's
// `reset --hard` + `clean` at every crossing stays the backstop for that.

/** The marker on the error a push that cannot land throws. The drain holds
 *  its cursor on it (town-bridge.mjs); a door answers it in these words. */
export const NOT_LANDED = "not-landed";

export const notLandedError = (detail) => Object.assign(
  new Error(`pen push did not land: ${detail}`),
  {
    code: 503,
    pen: NOT_LANDED,
    defect: "the town did not take this write",
    hint: "the office lost its race with other town traffic three times, so nothing was recorded and nothing is left behind — the same request is safe to make again",
  },
);

// A push whose landing could not be learned is its own answer, neither landed
// nor refused (unconfirmed.mjs, POS-2046).
export { UNCONFIRMED, isUnconfirmed, unconfirmedError } from "./unconfirmed.mjs";

/** For an exec that answers one JSON line: run the pen, and turn a push that
 *  could not land, or whose landing is not known, into the answer the exec
 *  prints (a bounce is an answer), not a machinery trip. Any other throw is
 *  still the machinery's. */
export function landOrRefuse(land) {
  try { return land(); }
  catch (e) {
    if (e?.pen !== NOT_LANDED && e?.pen !== UNCONFIRMED) throw e;
    return { error: { code: e.code, defect: e.defect, hint: e.hint } };
  }
}

const pushing = () => process.env.TOWN_PUSH === "1";

// Every changed path under the pathspecs, relative to the clone's root, one
// file per entry: tracked (modified, added, deleted) and, unless asked not to,
// untracked. Read-only (`--no-optional-locks`: a plain status rewrites the index).
function changedPaths(clone, pathspecs = [], { untracked = true } = {}) {
  const out = execFileSync("git", ["-C", clone, "--no-optional-locks", "status", "--porcelain=v1", "-z",
    `--untracked-files=${untracked ? "all" : "no"}`, "--no-renames", "--", ...pathspecs], { encoding: "utf8" });
  return out.split("\0").filter(Boolean).map((entry) => entry.slice(3));
}

// A commit is landed when the remote holds it. With no push there is no
// remote to hold it, so every commit this office made is local.
function landed(clone, sha) {
  if (!pushing()) return false;
  try { git(clone, "merge-base", "--is-ancestor", sha, "origin/main"); return true; }
  catch { return false; }
}

// A rebase the push loop started and could not finish is aborted first, or
// every command below would be answering about a half-applied commit.
function abortRebase(clone) {
  const gitDir = resolve(clone, git(clone, "rev-parse", "--git-dir"));
  if (existsSync(join(gitDir, "rebase-merge")) || existsSync(join(gitDir, "rebase-apply")))
    try { git(clone, "rebase", "--abort"); } catch { /* reported by the restore's own reads */ }
}

// Remove a file this act created, and the directories it left empty.
function removeCreated(clone, rel) {
  const root = resolve(clone);
  rmSync(join(root, rel), { force: true });
  for (let dir = dirname(join(root, rel)); dir.startsWith(root) && dir !== root; dir = dirname(dir)) {
    try { if (readdirSync(dir).length) break; rmdirSync(dir); } catch { break; }
  }
}

/**
 * Put the clone back at `recorded` for exactly `paths` (pathspecs: files or
 * directories, relative to the clone), and unmake any commit after `recorded`
 * that the remote does not hold.
 *
 * Pushing, with no tracked dirt anywhere (the pull and the push loop's rebase
 * both refuse to run over any, so this is the ordinary case): `reset --hard`
 * to the recorded HEAD, then rebase onto the fetched origin/main, so the clone
 * matches the town. Otherwise the commit is unmade with `--soft` and only the
 * named paths are put back, so dirt this act did not make is never touched.
 *
 * THE CATCH-UP REBASE IS OF THE CLONE'S OWN PAST, NEVER OF THE UNMADE COMMIT
 * (POS-447, Wright's review of #435). It replays only commits `recorded`
 * already held that origin lacks; the act's own commit is gone by the reset.
 * With none, it is a fast-forward to the remote's tip, which is where a
 * `{ rebase: false }` caller decides again from. With one that appended to a
 * ledger the remote also appended to, it conflicts: the rebase is aborted and
 * the clone stands at `recorded`, clean, so that caller's next try loses again
 * and the mint refuses after its HEAD_TRIES. A refusal, never a rebased line
 * (test/pen-push-receipt.test.mjs, both roads).
 */
function restore(clone, recorded, paths) {
  abortRebase(clone);
  const head = git(clone, "rev-parse", "HEAD");
  if (head !== recorded && !landed(clone, head)) {
    if (pushing() && !changedPaths(clone, [], { untracked: false }).length) {
      git(clone, "reset", "-q", "--hard", recorded);
      try { git(clone, "rebase", "-q", "origin/main"); }
      catch { try { git(clone, "rebase", "--abort"); } catch { /* stands at recorded */ } }
    } else {
      git(clone, "reset", "-q", "--soft", recorded);
    }
  }
  if (!paths.length) return;
  const dirty = changedPaths(clone, paths);
  if (!dirty.length) return;
  const inHead = new Set(execFileSync("git", ["-C", clone, "ls-tree", "-r", "--name-only", "-z", "HEAD", "--", ...dirty],
    { encoding: "utf8" }).split("\0").filter(Boolean));
  const tracked = dirty.filter((p) => inHead.has(p));
  const created = dirty.filter((p) => !inHead.has(p));
  if (tracked.length) git(clone, "checkout", "-q", "HEAD", "--", ...tracked);
  if (created.length) {
    git(clone, "rm", "-q", "--cached", "--ignore-unmatch", "--", ...created);
    for (const rel of created) removeCreated(clone, rel);
  }
}

const relTo = (clone, p) => {
  const r = isAbsolute(p) ? relative(resolve(clone), p) : p;
  return r.replace(/\\/g, "/") || ".";
};

/**
 * Run one write whole or not at all. `fn` may be sync or async; it answers,
 * throws, or answers `{ error }`. On a throw or an error answer every path it
 * changed is put back (see `restore`), then the throw is rethrown or the
 * answer returned unchanged. Dirt present before `fn` ran is left alone.
 */
export function penTransaction(clone, fn) {
  // Inside the drain's batch the act's undo is the batch's (§ THE PEN BATCH):
  // the same promise, kept from snapshots instead of a status per act.
  if (inPenBatch(clone)) return batchTransaction(activeBatch, fn);
  // No clone, or no git in it, is nothing a restore could protect: the write
  // either bounces before the clone is touched (a door's own checks) or fails
  // at the pen the way it always did. Run it as it is.
  let recorded, before;
  try {
    if (!clone || !existsSync(clone)) throw new Error("no clone");
    // …and a directory that is not the top of its OWN repository is not a
    // clone: git would answer for whatever repository encloses it, and a
    // restore would then put back somebody else's files.
    const real = (d) => realpathSync.native(resolve(d)).toLowerCase();
    if (real(git(clone, "rev-parse", "--show-toplevel")) !== real(clone))
      throw new Error("not a clone's top");
    recorded = git(clone, "rev-parse", "HEAD");
    before = new Set(changedPaths(clone));
  } catch { return fn(); }
  const undo = () => {
    abortRebase(clone);
    const head = git(clone, "rev-parse", "HEAD");
    const committed = head !== recorded && !landed(clone, head)
      ? execFileSync("git", ["-C", clone, "diff", "--name-only", "-z", "--no-renames", recorded, head], { encoding: "utf8" }).split("\0").filter(Boolean)
      : [];
    const made = changedPaths(clone).filter((p) => !before.has(p));
    restore(clone, recorded, [...new Set([...committed, ...made])]);
  };
  const settle = (out) => { if (out?.error) undo(); return out; };
  let out;
  try { out = fn(); } catch (e) { undo(); throw e; }
  if (out && typeof out.then === "function")
    return out.then(settle, (e) => { undo(); throw e; });
  return settle(out);
}

// The pen's commit ceremony, shared by every write that lands a file on the
// town clone (letters and body edits alike): stage the paths, commit as the
// office bot (author string stable), return the sha, push when TOWN_PUSH=1.
// One ceremony so the two write spines can never drift in author or push rule.
//
// WHOLE OR NOTHING OVER ITS OWN PATHS (POS-296). Any throw from here — a push
// that cannot land, or git refusing to stage or commit — first puts `addPaths`
// back as they stood at HEAD and unmakes the unlanded commit, so every caller,
// in a transaction or not, is left with nothing when it is told no. A push that
// cannot land throws `notLandedError` (code 503, `pen: NOT_LANDED`); before
// POS-296 the commit stayed local and the next write's push carried it.
//
// `{ rebase: false }` is for a commit whose bytes were DECIDED against the head
// it sits on (the stamp mint, POS-447): a signed ledger line's seal chains to
// the line before it, so a lost push race is never rebased. The commit is
// unmade, the clone is brought up to the remote's tip (`restore`), and
// `lostRaceError` (`pen: LOST_RACE`) tells the caller to decide again from it.
export function penCommit(clone, addPaths, message, { rebase = true } = {}) {
  if (inPenBatch(clone)) return batchRecord(activeBatch, clone, addPaths, message);
  const base = git(clone, "rev-parse", "HEAD");
  try { return commitAndLand(clone, addPaths, message, { rebase }); }
  catch (e) { restore(clone, base, addPaths.map((p) => relTo(clone, p))); throw e; }
}

export const LOST_RACE = "lost-race";

const lostRaceError = (commit) => Object.assign(
  new Error(`pen push lost a race: ${commit} is not on origin/main, and a commit decided against its head is never rebased`),
  { pen: LOST_RACE },
);

function commitAndLand(clone, addPaths, message, { rebase = true } = {}) {
  const name = process.env.BOT_NAME ?? "postmark-office[bot]";
  const email = process.env.BOT_EMAIL ?? "office@postmark.invalid";
  for (const p of addPaths) git(clone, "add", p);
  // a save that changes nothing is a no-op, not a trip: nothing staged means
  // nothing to commit (git would exit 1 and read as an office error)
  if (!git(clone, "status", "--porcelain", "--", ...addPaths)) return null;
  const base = git(clone, "rev-parse", "HEAD");
  git(clone, "-c", `user.name=${name}`, "-c", `user.email=${email}`,
      "commit", "-q", "-m", message, "--author", `${name} <${email}>`);
  // THE COMMIT THIS WRITE NAMES IS THE ONE IT MADE (POS-922). HEAD is not it:
  // a writer outside the town lock can move the clone between this commit and
  // its receipt, by a reset that takes the commit away or by a commit of its
  // own on top. Reading HEAD named the other write's sha (two stakes by one
  // hand, 2026-11-06: one answered with the other's commit while its own line
  // was gone). So the write finds ITS commit, the one on `base` with its
  // message, wherever it now stands, and answers from that:
  //   · landed (on origin/main, whatever is on top of it): its own sha;
  //   · present but not landed: it keeps landing it;
  //   · genuinely absent (reset away before anyone pushed it): it refuses,
  //     and only then says nothing was recorded.
  // A READ THAT FAILS IS NOT AN ABSENCE (POS-922, Wright's review of #955).
  // Every ownership and landing read below answers yes, no, or throws: git's
  // own error, the machinery's path (an exec trip, logged), never the "nothing
  // was recorded, safe to make again" refusal, which only a read that
  // succeeded and found nothing may give.
  const own = findOwnCommit(clone, { base, message });
  if (!own) throw movedCloneError("the town clone was reset under this write between its commit and its receipt, and its commit is in neither the clone nor origin/main");
  return landCommit(clone, { rebase, own: { sha: own, base, msg: message } }); // `msg`: a commit's message, not an error's
}

/** The refusal for a write whose own commit is genuinely gone (POS-922): the pen's not-landed answer, with its true cause. */
const movedCloneError = (detail) => Object.assign(notLandedError(detail), {
  hint: "another writer moved the town clone under this write and took its commit away before it landed, so nothing was recorded and nothing is left behind — the same request is safe to make again",
});

/** git's own cleanup of a `-m` message (its whitespace mode), so the comparison is with what git stored. */
const cleanMessage = (clone, message) =>
  execFileSync("git", ["-C", clone, "stripspace"], { input: String(message), encoding: "utf8" }).trim();
const messageOf = (clone, sha) => git(clone, "log", "-1", "--format=%B", sha).trim();
/** `merge-base --is-ancestor`: exit 0 is yes, exit 1 without stderr is no; a read error (including old git's exit 1 with stderr) throws. */
const isAncestor = (clone, a, b) => {
  try { git(clone, "merge-base", "--is-ancestor", a, b); return true; }
  catch (e) { if (e?.status === 1 && !String(e.stderr ?? "").trim()) return false; throw e; }
};
/** git's patch id of a commit's change (`diffArgs`: e.g. `-U0`, its lines without their surroundings). */
const patchIdOf = (clone, sha, ...diffArgs) => {
  const diff = execFileSync("git", ["-C", clone, "diff-tree", "-p", ...diffArgs, sha], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return (execFileSync("git", ["-C", clone, "patch-id", "--stable"], { input: diff, encoding: "utf8" }).split(" ")[0] || "").trim();
};

/**
 * This write's own commit, wherever it now stands: in base..HEAD, or, pushing
 * (carried there by another writer's push before the clone moved), in
 * base..origin/main. It is the commit whose one parent is `base` and whose
 * message is this write's. Null only when the reads succeeded and it is in
 * neither; a read that fails throws.
 */
function findOwnCommit(clone, { base, message, refs = pushing() ? ["HEAD", "origin/main"] : ["HEAD"] }) {
  const want = cleanMessage(clone, message);
  for (const ref of refs) {
    for (const line of git(clone, "rev-list", "--parents", `${base}..${ref}`).split("\n").filter(Boolean)) {
      const [sha, ...parents] = line.split(" ");
      if (parents.length === 1 && parents[0] === base && messageOf(clone, sha) === want) return sha;
    }
  }
  return null;
}

/**
 * After a rebase onto `tip`: this write's rebased copy of `sha` in tip..HEAD.
 * Its message is this write's AND it carries the same change (the patch id of
 * the lines it adds and removes, which a rebase moves but does not alter), so
 * another write with the same message is never taken for it. Null only when
 * the reads succeeded and no commit is both; a read that fails throws.
 */
function findRebased(clone, { tip, sha, message }) {
  const want = cleanMessage(clone, message);
  const change = patchIdOf(clone, sha, "-U0");
  return git(clone, "rev-list", `${tip}..HEAD`).split("\n").filter(Boolean)
    .find((s) => messageOf(clone, s) === want && patchIdOf(clone, s, "-U0") === change) ?? null;
}

/** A commit already on origin/main that carries exactly this write's change (a rebase drops ours as a duplicate of it). A read that fails throws. */
function upstreamEquivalent(clone, { sha, base }) {
  const mine = patchIdOf(clone, sha);
  if (!mine) return null;
  return git(clone, "rev-list", `${base}..origin/main`).split("\n").filter(Boolean).find((s) => patchIdOf(clone, s) === mine) ?? null;
}

/**
 * Did the remote itself say no to this push? git prints one `! [rejected]` or `! [remote rejected]` line for a ref it was refused; a
 * remote that will not have the push at all says so before a ref is asked: there is no such repository, or not for this pen (401, 403,
 * 404). Anything else (a timeout, a dropped connection, a server's error) is no answer, and what became of the push is not known.
 */
const refusedByRemote = (e) => /^ ! \[(remote )?rejected\]|does not appear to be a git repository|repository '[^']*' not found|returned error: 40[134]\b/im.test(String(e?.stderr ?? ""));

// The landing half of the ceremony, shared with the batch (§ THE PEN BATCH):
// the commit to land is this write's own (`own.sha`, POS-922), or HEAD for the
// batch's one commit; it returns that commit's sha once origin/main holds it,
// or throws as the comments below say.
function landCommit(clone, { rebase = true, push = ["push", "-q"], own = null } = {}) {
  let commit = own ? own.sha : git(clone, "rev-parse", "HEAD");
  if (process.env.TOWN_PUSH === "1") {
    // THE PUSH IS NOT THE RECEIPT — THE REMOTE TIP IS. On 2026-08-26 a fund
    // receipt's push lost a race with the town's own mail traffic, and this
    // line's bare `push -q` left the signed row LOCAL-ONLY for 100 minutes
    // while the exec had already answered success; every rehydrate tick then
    // failed to fast-forward until a hand rebased it. So: push, FETCH, and
    // require the commit to be an ancestor of origin/main before returning.
    // On a lost race, rebase onto the fresh tip and try again — every pen
    // commit is an append to town files, which is what makes the rebase safe.
    // WHEN THE FETCH FAILS, THE PUSH'S OWN RECEIPT STILL ANSWERS (POS-2046). git
    // moves origin/main itself when the remote reports that it took this ref, and
    // only then: a push refused, taken for another ref, or whose report never
    // came leaves it where it was. This commit was made here a moment ago, so
    // finding it under origin/main means a push of it was confirmed (or a fetch
    // brought it): it is landed. Not finding it is UNCONFIRMED when some push of
    // it ended without the remote's own yes or no, whether this read failed or
    // answered "not there": a slow remote may still be taking that push. Only
    // when the remote refused every one is it known not to have landed.
    // (test/pen-confirmed-push.test.mjs holds each case.)
    let unanswered = false;
    for (let attempt = 1; ; attempt++) {
      try { gitRemote(clone, ...push); } catch (e) { if (!refusedByRemote(e)) unanswered = true; /* verified below, not here */ }
      let unread = null;
      try { gitRemote(clone, ...fetchMainArgs(clone)); } catch (e) { unread = e; }
      // Landed is THIS commit on origin/main, whatever another writer put on
      // top of it (POS-922): its own sha is the answer.
      if (isAncestor(clone, commit, "origin/main")) break; // landed — the only exit that returns
      if (unread) throw unanswered ? unconfirmedError(`the push of ${commit} was not answered, and the fetch after it failed`) : unread;
      if (!rebase) throw lostRaceError(commit);
      if (attempt >= 3 && unanswered) throw unconfirmedError(`a push of ${commit} was not answered, and the town did not hold it when it was last read`);
      if (attempt >= 3) throw notLandedError(`${commit} is not on origin/main after ${attempt} attempts, so the ceremony unmade it rather than call a local-only write success`);
      // Gone from the clone and not on the remote: reset away under this write.
      if (own && !isAncestor(clone, commit, "HEAD")) throw movedCloneError(`this write's commit ${commit.slice(0, 8)} was reset out of the clone before it landed`);
      const tip = git(clone, "rev-parse", "origin/main");
      git(clone, "rebase", "-q", "origin/main");
      if (!own) { commit = git(clone, "rev-parse", "HEAD"); continue; }
      // This write's commit after the rebase: its rebased copy (HEAD may be
      // another writer's commit on top of it), or, if the rebase dropped it as a
      // duplicate, the commit already upstream that carries its change. Never
      // HEAD for its own sake: HEAD at the remote's tip is someone else's write.
      const rebased = findRebased(clone, { tip, sha: commit, message: own.msg });
      if (rebased) { commit = rebased; continue; }
      const upstream = upstreamEquivalent(clone, { sha: commit, base: own.base });
      if (upstream) { commit = upstream; break; }
      throw movedCloneError(`this write's commit is not on the rebased clone and its change is not upstream, so it names no landing`);
    }
    // LANDED, SO THE SITE REFRESH MAY LOOK NOW (POS-1522, slice 1e). origin/main holds the commit, which is where the box's
    // site refresh reads the town from, so a poke left here is never ahead of what its survey will find. Inside the
    // TOWN_PUSH branch on purpose: a commit that stayed in this clone moved nothing the refresh can see. It is made and
    // forgotten (refresh-poke.mjs): no wait, no throw, and off unless SITE_REFRESH_POKE_DIR names a directory.
    pokeRefresh("pen");
  }
  return commit;
}

// ── THE PEN BATCH (POS-723, Darko 2026-10-20 08:58) ──────────────────────────
//
// "The suggestion that you had to batch into a commit is a no-brainer. We
// should 100% do that rather than have individual commits for every piece of
// mail." The ferry's town drain replayed every letter and paper act through
// its door, and every door paid the whole ceremony: a pull, a commit, a push
// and a fetch, about 2 s an act on the box, so 186 acts held town.lock for
// 380 s on 2026-10-20 00:00Z (POS-714 is the save that gave up behind it).
//
// A BATCH IS OPENED ON A PRIVATE WORKTREE, never on the clone the office's
// server writes (town-bridge.mjs § the drain's worktree). The server's paper
// doors commit into TOWN_CLONE in-process, without town.lock, so a batch
// holding its writes there for a whole loop would make each live edit's pull
// refuse, and an edit's undo could take the batch's letters with it (review
// of office#673). In its own worktree nothing else writes, so neither can
// happen.
//
// While a batch is open, the doors still write every byte (the drain writes
// nothing of its own), but the ceremony waits:
//   · `penCommit` records the act's paths and its own message, tagged with
//     the act the caller named (`batch.act`), and answers BATCHED: no git;
//   · the doors' own pulls are skipped (`inPenBatch`): the caller brought the
//     worktree up to the town's tip before it opened the batch;
//   · `penTransaction` keeps its promise (a write that answers "failed"
//     leaves nothing behind) from snapshots: the bytes every path held after
//     the last act that succeeded. Only a failing act pays a git call.
// `landPenBatch` then commits the acts from those snapshots and lands them
// through the same loop as every pen commit (§ landPenBatch).
//
// ONE BATCH AT A TIME, and only the drain opens one: the office's doors run
// in the server, never inside a batch, and answer exactly as before.

/** What `penCommit` answers inside a batch: recorded, not yet a commit. */
export const BATCHED = "batched";

let activeBatch = null;

/** Is a batch open on this clone? The doors skip their own pull when it is. */
export const inPenBatch = (clone) => activeBatch !== null && !!clone && resolve(clone) === activeBatch.clone;

const bytesAt = (clone, rel) => {
  const p = join(clone, rel);
  return existsSync(p) ? readFileSync(p) : null;
};

/**
 * Open a batch on `dir`, a private worktree the caller has already brought to
 * the town's tip: every pen act on it is recorded rather than committed until
 * `landPenBatch`. Set `batch.act` before each act; its records carry it.
 */
export function openPenBatch(dir) {
  if (activeBatch) throw new Error(`a pen batch is already open on ${activeBatch.clone}`);
  activeBatch = {
    clone: resolve(dir),
    // dirt that was here before the batch is not the batch's to put back
    before: new Set(changedPaths(dir)),
    good: new Map(), // path → its bytes after the last act that succeeded (null: absent)
    records: [], // { act, words, paths } per pen write that succeeded (words: its commit message), in order
    open: null, // the records of the act now running, or null between acts
    act: null, // the caller's name for the act now running
  };
  return activeBatch;
}

/** Close a batch without landing it. Safe to call twice. */
export function closePenBatch(batch) {
  if (activeBatch === batch) activeBatch = null;
}

const keepGood = (batch, rels) => { for (const rel of rels) batch.good.set(rel, bytesAt(batch.clone, rel)); };

function batchRecord(batch, clone, addPaths, message) {
  const rec = { act: batch.act, words: message, paths: addPaths.map((p) => relTo(clone, p)) };
  if (batch.open) batch.open.push(rec);
  else { batch.records.push(rec); keepGood(batch, rec.paths); }
  return BATCHED;
}

function batchTransaction(batch, fn) {
  if (batch.open) return fn(); // nested: the outer act owns the undo
  batch.open = [];
  const take = () => { const recs = batch.open; batch.open = null; return recs; };
  const keep = () => { for (const rec of take()) { batch.records.push(rec); keepGood(batch, rec.paths); } };
  const undo = () => { take(); putBackAct(batch); };
  const settle = (out) => { if (out?.error) undo(); else keep(); return out; };
  let out;
  try { out = fn(); } catch (e) { undo(); throw e; }
  if (out && typeof out.then === "function")
    return out.then(settle, (e) => { undo(); throw e; });
  return settle(out);
}

// A failed act's paths go back to where the batch had them: a path an earlier
// act wrote gets that act's bytes back, any other goes back to HEAD (`restore`).
function putBackAct(batch) {
  const { clone } = batch;
  const toHead = [];
  for (const rel of changedPaths(clone)) {
    if (batch.before.has(rel)) continue;
    if (!batch.good.has(rel)) { toHead.push(rel); continue; }
    const want = batch.good.get(rel);
    const now = bytesAt(clone, rel);
    if (want === null) { if (now !== null) removeCreated(clone, rel); }
    else if (now === null || !now.equals(want)) {
      mkdirSync(dirname(join(clone, rel)), { recursive: true });
      writeFileSync(join(clone, rel), want);
    }
  }
  if (toHead.length) restore(clone, git(clone, "rev-parse", "HEAD"), toHead);
}

// Acts that share a path land or hold together: a later edit's bytes carry the
// earlier one's, so neither can land alone. A UNIT is one such group.
function unitsOf(batch, acts) {
  const wanted = new Set(acts);
  const pathsOf = new Map(); // act → Set(path)
  for (const rec of batch.records) {
    if (!wanted.has(rec.act)) continue;
    if (!pathsOf.has(rec.act)) pathsOf.set(rec.act, new Set());
    for (const p of rec.paths) pathsOf.get(rec.act).add(p);
  }
  const owner = new Map(); // path → unit
  const units = [];
  for (const act of acts) {
    const paths = pathsOf.get(act);
    if (!paths) continue;
    const joined = [...new Set([...paths].map((p) => owner.get(p)).filter(Boolean))];
    const unit = joined[0] ?? { acts: [], paths: new Set() };
    if (!joined.length) units.push(unit);
    for (const other of joined.slice(1)) {
      unit.acts.push(...other.acts);
      for (const p of other.paths) unit.paths.add(p);
      units.splice(units.indexOf(other), 1);
    }
    unit.acts.push(act);
    for (const p of paths) unit.paths.add(p);
    for (const p of unit.paths) owner.set(p, unit);
  }
  for (const u of units) u.acts.sort((a, b) => acts.indexOf(a) - acts.indexOf(b));
  return units;
}

const ATTEMPT_BUDGET = 64;
const landedOnRemote = (dir, sha) => {
  try { gitRemote(dir, "fetch", "-q", "origin", "main"); } catch { /* the tracking ref the push moved still answers */ }
  try { git(dir, "merge-base", "--is-ancestor", sha, "refs/remotes/origin/main"); return true; } catch { return false; }
};
const remoteTip = (dir) => { try { return git(dir, "rev-parse", "-q", "--verify", "refs/remotes/origin/main"); } catch { return null; } };

/**
 * Land a batch's acts: `acts` names which (by the `batch.act` they ran under),
 * `message(acts)` words a commit for any subset of them.
 *
 * FROM THE SNAPSHOTS, NOT FROM THE DISK. Each attempt resets the worktree to
 * its HEAD and writes the bytes the batch recorded (`good`), so a commit
 * carries exactly what the acts wrote. And it checks first: a path whose
 * bytes on disk are not the batch's own (something changed it after the act
 * that wrote it) HOLDS every act that touched it, rather than committing
 * someone else's bytes or quietly dropping the act's. An act none of whose
 * paths the commit changes is one whose bytes HEAD already held: `null`.
 *
 * ONE BAD ACT DOES NOT HOLD THE REST (review of office#673). One commit for
 * every act is the ordinary road. When it fails for a reason that is not a
 * lost race (the remote answered and did not move: a commit hook, a refused
 * push) the acts are landed again by halves, down to the unit that fails
 * alone, which is held with its reason. A lost race, or a remote that will
 * not answer, holds every act in that attempt: splitting cannot help, and
 * each try would cost the lock more time. A rebase that will not apply is
 * one of those (the remote moved, which is why there was a rebase): the
 * attempt is held whole for one crossing, the safe direction. The attempts
 * are bounded (ATTEMPT_BUDGET); what is left when they run out is held.
 *
 * Answers `{ commits, landed, held }`: the shas that landed in order, a Map of
 * act → sha | null, and a Map of act → { defect, code }. A held act is the
 * caller's to keep pending. Nothing is left on the worktree but its HEAD.
 */
export function landPenBatch(batch, { acts, message }) {
  closePenBatch(batch);
  const { clone: dir } = batch;
  const landed = new Map(), held = new Map(), commits = [];
  const holdAll = (unitActs, defect, code = 503) => { for (const a of unitActs) held.set(a, { defect, code }); };

  // THE BYTE CHECK: the disk against the batch's own bytes, before anything moves
  const units = unitsOf(batch, acts).filter((u) => {
    const moved = [...u.paths].find((p) => { const now = bytesAt(dir, p); const want = batch.good.get(p);
      return want === null ? now !== null : !(now && now.equals(want)); });
    if (!moved) return true;
    holdAll(u.acts, `the batch's copy of ${moved} was changed under it after the act wrote it, so the act is held for the next crossing rather than landed without its bytes`);
    return false;
  });

  const name = process.env.BOT_NAME ?? "postmark-office[bot]";
  const email = process.env.BOT_EMAIL ?? "office@postmark.invalid";
  let budget = ATTEMPT_BUDGET;

  // One attempt: the units' bytes, one commit, landed. Throws, leaving HEAD.
  const attempt = (group) => {
    const base = git(dir, "rev-parse", "HEAD");
    const paths = [...new Set(group.flatMap((u) => [...u.paths]))];
    let changed = null;
    const record = (sha) => {
      commits.push(sha);
      for (const u of group) for (const a of u.acts)
        landed.set(a, [...u.paths].some((p) => changed.has(p)) ? sha : null);
    };
    try {
      git(dir, "reset", "-q", "--hard", base);
      git(dir, "clean", "-fdq");
      for (const p of paths) {
        const want = batch.good.get(p);
        if (want === null) { if (existsSync(join(dir, p))) rmSync(join(dir, p), { force: true }); continue; }
        mkdirSync(dirname(join(dir, p)), { recursive: true });
        writeFileSync(join(dir, p), want);
      }
      // a path an act removed is staged only if HEAD has it to remove
      const gone = paths.filter((p) => batch.good.get(p) === null);
      const inHead = gone.length
        ? new Set(execFileSync("git", ["-C", dir, "ls-tree", "-r", "--name-only", "-z", "HEAD", "--", ...gone], { encoding: "utf8" }).split("\0").filter(Boolean))
        : new Set();
      const stage = paths.filter((p) => batch.good.get(p) !== null || inHead.has(p));
      if (stage.length)
        execFileSync("git", ["-C", dir, "add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"],
          { input: stage.join("\0"), encoding: "utf8" });
      changed = new Set(execFileSync("git", ["-C", dir, "diff", "--cached", "--name-only", "-z", "--no-renames"],
        { encoding: "utf8" }).split("\0").filter(Boolean));
      const groupActs = group.flatMap((u) => u.acts);
      if (!changed.size) { for (const a of groupActs) landed.set(a, null); return; }
      // the message rides stdin: one line per act is longer than a command line may be
      execFileSync("git", ["-C", dir, "-c", `user.name=${name}`, "-c", `user.email=${email}`,
        "commit", "-q", "-F", "-", "--author", `${name} <${email}>`], { input: message(groupActs), encoding: "utf8" });
      record(landCommit(dir, { push: ["push", "-q", "origin", "HEAD:main"] }));
    } catch (e) {
      abortRebase(dir);
      // LANDED, THEN A THROW (review 2 of office#673): a push that took and a
      // fetch that then failed is a commit the town holds. Held, its acts would
      // be delivered by this crossing's ferry and replayed into duplicate-id
      // bounces by the next. The push updates the tracking ref itself, so the
      // question is answerable even when the remote stops answering.
      const tip = (() => { try { return git(dir, "rev-parse", "HEAD"); } catch { return null; } })();
      if (pushing() && changed?.size && tip && tip !== base && landedOnRemote(dir, tip)) return record(tip);
      try { git(dir, "reset", "-q", "--hard", base); git(dir, "clean", "-fdq"); } catch { /* the next crossing resets the worktree */ }
      throw e;
    }
  };

  const land = (group) => {
    if (!group.length) return;
    const groupActs = group.flatMap((u) => u.acts);
    if (budget <= 0) return holdAll(groupActs, "the batch ran out of landing attempts this crossing; held for the next");
    budget -= 1;
    const tip0 = pushing() ? remoteTip(dir) : null;
    try { return attempt(group); }
    catch (e) {
      const defect = e?.defect ?? String(e?.message ?? e).split("\n")[0];
      if (pushing()) {
        // a lost race, or a remote that will not answer: splitting cannot help
        let answered = true;
        try { gitRemote(dir, "fetch", "-q", "origin", "main"); } catch { answered = false; }
        if (!answered || remoteTip(dir) !== tip0) return holdAll(groupActs, defect, e?.code ?? 503);
      }
      if (group.length === 1) return holdAll(groupActs, defect, e?.code ?? 503);
      const half = Math.ceil(group.length / 2);
      land(group.slice(0, half));
      land(group.slice(half));
    }
  };

  land(units);
  return { commits, landed, held };
}

// THE VALIDATION HALF, split out for a second caller (wave 3, POS-44).
//
// Flag-on, send_letter writes a town-log row instead of a file, and the row
// must still be judged at the door — a malformed letter that bounces twelve
// hours later at the crossing is the exact failure the whole slow-mail lane is
// supposed to cost nobody. So the checks below became a function the DOOR can
// run without writing anything, and enqueueLetter became its first caller
// rather than its owner.
//
// Nothing about the order or the bounces changed in the split, and that is
// load-bearing: flag-off, enqueueLetter runs these checks in this sequence and
// throws these codes, exactly as it did when they were inline.
//
// Returns the letter's computed identity — the fields the write half needs and
// the row needs alike, so neither recomputes a slug the other invented. Pure
// data: the plan travels to the town log and into the envelope pre-flight, and
// a callable riding inside it would be a thing those callers could mistake for
// part of the letter.
export function validateLetter({ from, to, title, thread, body, stake_topic, stake_candidate, stake_stamps }, key, db, acceptedIdentity = null, { clone = null } = {}) {
  const lf = letterFields(clone);
  const { shown } = lf; // the shared refusal-echo rule (never the value whole)
  // envelope checks — the ferry's rules, applied at the door
  if (!from || !to || !title || !body)
    throw bounce(422, "incomplete envelope", "required: from, to, title, body");
  // `thread:` is optional and defaults to `new`, exactly as the crossing does
  // (tools/envelope.mjs, 2026-07-27). Both doors default rather than infer, and
  // they default the SAME way: the whole point of the change is that the office
  // never rejects a letter the ferry would have accepted.
  thread ||= "new";
  // the four fields THIS WRITER reads as text are text (POS-923): anything else is named by its type here, never coerced (a null-prototype object or a throwing toString was a 500 at this
  // writer). Doors that read `from` before they reach it (send-at-door.mjs § inferSender) are not changed by this.
  for (const [name, v] of [["from", from], ["to", to], ["title", title], ["body", body]])
    if (typeof v !== "string") throw bounce(422, `${name} must be text, not ${shown(v)}`, "household { do: \"send\" } takes from, to, title and body as plain text");
  if (!key.handles.has(from))
    throw bounce(403, `${shown(from)} is not one of your residents`, `this key acts for: ${[...key.handles].join(", ")}`);
  // the index's answers through its probe: the store's held snapshot (POS-268; office.db's went with it, POS-656)
  const ix = probeOf(db);
  if (!ix.hasResident(to)) {
    // a name its resident no longer holds (POS-2242; send-at-door.mjs § recipientProbe): refused, and told the name they hold now
    const now = ix.calledNow?.(to);
    if (now) throw bounce(422, `${to} is called ${now} now. Did you mean ${now}? Then send it to that name.`, acceptedIdentity
      ? "nothing was changed: the letter still waits under the old name, and won't be delivered there. Withdraw it, and send it to the new name" // new words for a waiting letter (letter-amend.mjs)
      : "nothing was sent: a letter to an old name is not passed on");
    throw bounce(422, `no resident ${shown(to)}`, "handles are lowercase-hyphenated, as in WHITE_PAGES/");
  }
  // THE FIELD POLICY, THE TOWN'S ONE (POS-921 thread grammar, the body-size courtesy, POS-923 / vote-by-mail's stake trio): judged by the shared check
  // in the office's own order (thread, then size, then the stake trio) and refused through the door's bounce with its own code, defect and hint.
  const fieldDefect = lf.checkLetterFields({ thread, body, stake_topic, stake_candidate, stake_stamps });
  if (fieldDefect) throw bounce(fieldDefect.code, fieldDefect.defect, fieldDefect.hint);
  // A COPY THAT HAS NOT CAUGHT UP NEVER REFUSES A REAL REPLY (POS-332). The
  // index is a copy of the town record, refreshed between crossings, so a
  // letter that sailed after it is a real id it does not hold yet: Nyx's three
  // 422s on one reply's thread (2026-09-29), each of which sailed untouched once
  // the copy caught up. The door cannot tell that letter from a mistyped id, and
  // the ferry takes any `thread:` as written (the town's envelope.mjs defaults
  // it and looks nothing up), so the letter is accepted and the receipt says so.
  const threadUnseen = thread !== "new" && !ix.hasLetter(thread);
  // the stake trio's frontmatter block, formatted by the same shared module (none given: "", the letter is byte-for-byte unchanged)
  const stakeFm = lf.stakeFrontmatter({ stake_topic, stake_candidate, stake_stamps }).fm;

  const slug = slugify(title);
  const derivedDate = letterDate();
  let date = derivedDate;
  let id = `${from}-${date}-to-${to}-${slug}`;

  // A drain replay is not a new send. The town-log row already carries the
  // identity the send door accepted, and wall time may have crossed the
  // town's midnight before the ferry materialises it (#2678). Preserve that
  // accepted identity, but validate it against the envelope before using it
  // as a path so a journal row can never smuggle an arbitrary filename in.
  if (acceptedIdentity?.id || acceptedIdentity?.file) {
    const storedId = String(acceptedIdentity?.id ?? "");
    const storedFile = String(acceptedIdentity?.file ?? "");
    const prefix = `WHITE_PAGES/${from}/outbox/letter-`;
    const suffix = `-to-${to}-${slug}.md`;
    const candidateDate = storedFile.startsWith(prefix) && storedFile.endsWith(suffix)
      ? storedFile.slice(prefix.length, storedFile.length - suffix.length)
      : "";
    const expectedId = `${from}-${candidateDate}-to-${to}-${slug}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(candidateDate)
        || storedId !== expectedId
        || storedFile !== outboxRelPath(from, candidateDate, to, slug)) {
      throw bounce(500, "stored letter identity is inconsistent with its accepted envelope",
        "the town-log row's id and file must name the same sender, date, recipient, and title slug; do not re-derive or guess a replacement identity");
    }
    date = candidateDate;
    id = storedId;
  }

  if (ix.hasLetter(id))
    throw bounce(409, "a letter with this id already exists today", "change the title, or write tomorrow — one slug per correspondent per day");

  return { id, from, to, date, thread, slug, stakeFm, body, ...(threadUnseen ? { threadUnseen: true } : {}) };
}

/**
 * The receipt's line for a `thread:` the office's copy does not hold (POS-332):
 * the letter went, with the thread as written. One sentence for both pens.
 */
export const threadNoteFor = (thread) =>
  `thread "${thread}" names no letter in the office's copy of the town record yet. Your letter is accepted with that thread as you wrote it: the copy can trail a crossing (your doorstep's \`copy\` says which crossing it holds), and the ferry carries the thread as written. If the id was mistyped, the letter still sails and its thread names no letter.`;

// The relative path a letter lands at in the sender's outbox. Exported because
// the town log's row discloses where the letter WILL stand, and a second
// spelling of this path is a second thing that can drift from the pen's.
export const outboxRelPath = (from, date, to, slug) =>
  `WHITE_PAGES/${from}/outbox/letter-${date}-to-${to}-${slug}.md`;

/**
 * THE DAY A LETTER IS DATED — the one derivation, so a caller can ask for it.
 *
 * Letters are human-day surfaces: dated in the town's local day, not UTC (the
 * env-clock-ahead class — an evening letter must not carry tomorrow's date).
 *
 * Extracted 2026-09-05 because it was computed inline in `validateLetter` and
 * nothing else could ask what it would answer. That is not a tidiness point: a
 * letter's date is in its id AND in `outboxRelPath`, so anything that needs to
 * predict where a letter will land had to re-spell this expression, and
 * `town-bridge.test.mjs § seedLetter` did the next worst thing — it pinned a
 * literal, `2026-08-24`. The row it seeded therefore disclosed an AUGUST path
 * while the door wrote today's file, the drain's resume check looked for the
 * August one and missed, and the letter was replayed into a 409 instead of
 * being recognised as `already`. Green on the day it was written, red every day
 * after. The S58 class, one file over.
 *
 * `enqueueLetter`'s own comment names the rule this restores: the file is
 * written "at the path outboxRelPath spells, because the row the door writes
 * discloses that same path to the sender, and two spellings of it would be two
 * things that can drift." A pinned date in a fixture is a third spelling.
 */
export const letterDate = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TOWN_TZ ?? "America/New_York" }).format(new Date());

// Validate + write + commit. Returns { letter_id, commit, expected_crossing }
// or throws { code, defect, hint } in the bounce vocabulary.
export function enqueueLetter(args, key, db, clone, acceptedIdentity = null) {
  const { id, from, to, date, thread, slug, stakeFm, body, threadUnseen } = validateLetter(args, key, db, acceptedIdentity, { clone });
  const relFile = acceptedIdentity?.file ?? outboxRelPath(from, date, to, slug);

  // freshen the clone, then write the letter file — at the path outboxRelPath
  // spells, because the row the door writes discloses that same path to the
  // sender, and two spellings of it would be two things that can drift. Whole
  // or nothing (POS-296): a letter that is refused leaves no file behind, so a
  // re-send is not bounced 409 by the corpse of the first try.
  const commit = penTransaction(clone, () => {
    if (process.env.TOWN_PUSH === "1" && !inPenBatch(clone)) freshenClone(clone, { waitMs: 0 });   // POS-382: a dirty copy refuses by name (503) at once, before the letter file is written: no wait here, this runs on the office's own thread (the execs, separate processes, keep the bounded wait)
    const file = join(clone, relFile);
    const outbox = dirname(file);
    if (existsSync(file)) throw bounce(409, "that letter file already exists", "change the title");
    if (!existsSync(outbox)) mkdirSync(outbox, { recursive: true });

    const fm = `---\nid: ${id}\nfrom: ${from}\nto: ${to}\ndate: ${date}\nthread: ${thread}\n${stakeFm}---\n\n`;
    writeFileSync(file, fm + body.trim() + "\n");

    return penCommit(clone, [file],
      `${from} -> ${to}: ${slug} (via postmark-office, key household ${key.household})`);
  });

  // `expected_crossing` stays — frozen consumers read it (thread-is-the-letter-id
  // pins the key) — and `next_crossing` rides beside it with the number, the
  // minutes and the sentence a writer asked for (#2922). The two name one boat.
  return { letter_id: id, commit, expected_crossing: nextCrossing(), next_crossing: nextCrossingForReceipt(), pushed: process.env.TOWN_PUSH === "1",
    ...(threadUnseen ? { thread_note: threadNoteFor(thread) } : {}) };
}
