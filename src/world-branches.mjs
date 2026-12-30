// world-branches.mjs — ruling 9's branch boundary.
//
// Published canon is refs/heads/main, and every world READ serves it: the same
// world for anonymous, visitor and author alike (world-runtime ladder §1c).
// A resident household's unpublished work lives on refs/heads/draft/<household>
// — kept rebased on main by the Worldkeeper — and reaches its own author as a
// DELTA (`draftDeltaForKey`), which the viewer lays over canon as an overlay.
// The branch is where a draft is written and read from by name; it is never a
// second world the read tier composes.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gitNet } from "./git-net.mjs";

import { NEWEST_SETTLEMENT_FORMAT, newestSettlementFromRefLines } from "./settlements.mjs";
import { answerFrom, askRefresher, refresherBehind, replay } from "./world-refresher.mjs";
import { ENGINE_CHECKOUTS, ownedRoot, pinEntry, pruneSoon, touchUsed } from "./cache-lifecycle.mjs"; // POS-989: the cache prunes itself
import { WorldPinMismatch, gitEnvNoReplace, importWorldTool, importWorldToolAt, importWorldToolAtHead, isWorldPinStop, logWorldPinStop, worldCommitOf, worldToolAtHeadSaid } from "./world-tool.mjs"; // POS-1078: marks-fold and consent under the World pins' at rule

const HOUSEHOLD_RE = /^[a-z0-9][a-z0-9._-]*$/i;
const viewCache = new Map();

// maxBuffer is NOT optional here, and the record proved it (2026-08-22 outage).
// Node's execFileSync defaults to 1 MiB of captured stdout and throws ENOBUFS
// past it. `git show <sha>:WORLD/world-state.json` reads the whole folded world
// through this helper — and world-state.json crossed 1 MiB some time before
// 13:00Z that day at 1,076,408 bytes, 27,832 over the cliff. Every /world/state
// call began failing the same second, deterministically: residents could read
// the town and could not move in it. Nothing else in WORLD is within 900 KB of
// the limit, so this fires exactly once, silently, on a growing record.
//
// The two sibling readers already knew: hydrate.mjs sets 256 MB and
// world-store.mjs 512 MB. This helper was the one that never got it. Matching
// world-store, since this reads the same whole-record artifact it does.
const GIT_MAX_BUFFER = 512 * 1024 * 1024;

// A plain question (no stdio, env or buffer of its own) is first put to the
// world refresher, which answers from memory (world-refresher.mjs, POS-263).
// Inside a write (`writing` > 0) nothing is: a write must see the refs it has
// just moved. Nor is a ref memo's recompute while the refresher is behind
// (`direct` > 0, see § remembered). Without a running refresher, or for
// anything it will not answer, this is the synchronous child it always was.
let writing = 0;
let direct = 0;
function git(repo, args, options = {}) {
  const plain = writing === 0 && direct === 0 && options.stdio == null && options.env == null && options.maxBuffer == null;
  const encoding = options.encoding ?? "utf8";
  const memory = plain ? askRefresher(repo, args, encoding) : null;
  if (memory?.hit) return replay(memory.answer, repo, args);
  try {
    const out = execFileSync("git", ["-C", repo, ...args], {
      encoding,
      stdio: options.stdio ?? ["ignore", "pipe", "pipe"],
      env: options.env ?? process.env,
      maxBuffer: options.maxBuffer ?? GIT_MAX_BUFFER,
    });
    memory?.remember({ ok: true, stdout: out });
    return out;
  } catch (e) {
    memory?.remember(answerFrom(e, e.stdout, e.stderr));
    throw e;
  }
}

// ── REFS FROM GIT'S OWN FILES, CONTENT BY COMMIT (the Snug night, 2026-09-27) ──
// The live profile at 01:26Z: 44% of the office's thread was synchronous git
// spawned per LISTENER of every say (heardBy -> world() -> publishedState ->
// readJsonAtRef, walkLedgerAtMain -> mainRef/refExists/readAtRef). Every one of
// those reads a file AT A REF, and a file at a fixed commit never changes. So a
// named ref is resolved to its sha by reading the ref file git itself writes
// (a loose ref, else packed-refs), and content is cached by (sha, path). When a
// ref moves, git rewrites that file, the sha changes, and the next read is a
// cache miss: never stale, never a second answer. Anything this cannot resolve
// from disk (a worktree's .git file, HEAD, a peeled tag) falls through to git.
const SHA_RE = /^[0-9a-f]{40}$/;
const packedCache = new Map(); // repo -> { stamp, map }
function packedRefs(gitDir) {
  const p = join(gitDir, "packed-refs");
  let st;
  try { st = statSync(p); } catch { return new Map(); }
  const stamp = `${st.mtimeMs}:${st.size}`;
  const hit = packedCache.get(p);
  if (hit && hit.stamp === stamp) return hit.map;
  const map = new Map();
  for (const line of readFileSync(p, "utf8").split("\n")) {
    if (!line || line[0] === "#" || line[0] === "^") continue;
    const [sha, name] = line.trim().split(" ");
    if (SHA_RE.test(sha) && name) map.set(name, sha);
  }
  packedCache.set(p, { stamp, map });
  return map;
}
// The sha a ref points at, read from disk; undefined when the disk cannot say
// (fall through to git), null when the ref certainly does not exist.
export function refShaFromDisk(repo, ref) {
  if (SHA_RE.test(ref)) return ref;
  if (typeof ref !== "string" || !ref.startsWith("refs/") || ref.includes("..") || /[\^~:]/.test(ref)) return undefined;
  const gitDir = join(repo, ".git");
  try { if (!statSync(gitDir).isDirectory()) return undefined; } catch { return undefined; }
  const loose = join(gitDir, ref);
  if (existsSync(loose)) {
    const t = readFileSync(loose, "utf8").trim();
    return SHA_RE.test(t) ? t : undefined; // a symbolic ref: let git answer
  }
  return packedRefs(gitDir).get(ref) ?? null;
}
const CONTENT_CAP = 400;
const contentCache = new Map(); // "repo\0sha\0path\0encoding" -> content, insertion-ordered for eviction

export function resolvedWorldHousehold(key) {
  const household = String(key?.household ?? "").trim();
  if (!household || key?.visitor || !(key?.handles instanceof Set) || key.handles.size === 0)
    return null;
  return HOUSEHOLD_RE.test(household) ? household : null;
}

export function draftBranch(household) {
  if (!HOUSEHOLD_RE.test(String(household ?? "")))
    throw new Error(`unsafe household branch component "${household}"`);
  return `draft/${household}`;
}

export function refExists(repo, ref) {
  const disk = refShaFromDisk(repo, ref);
  if (disk === null) return false;
  if (disk !== undefined && ref.startsWith("refs/heads/") || disk !== undefined && ref.startsWith("refs/remotes/")) return true;
  try {
    git(repo, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function isAncestor(repo, ancestor, descendant) {
  try {
    git(repo, ["merge-base", "--is-ancestor", ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
}

// A diverged pen branch after a Settlement rewrite holds "pre-rebase ghosts"
// — commits whose carried-forward twins live on origin. While a rewrite
// preserves content, the write-time rebase recognizes each ghost by patch-id
// and drops it silently. But machinery sweeps AMEND twins (tense arithmetic,
// envelope repairs, relocations), and an amended twin no longer matches its
// ghost — the rebase replays the ghost against its own newer twin, conflicts,
// and bounces the resident's write (#1774, 2026-08-15: all 19 pen branches
// diverged this way after the sweeps; vermillion's marker refused twice).
//
// The remote-tracking ref's reflog is the discriminator: it remembers every
// tip this clone has fetched or pushed. A local-only commit reachable from
// any prior tip WAS on origin — the Settlement has already ruled on that
// history (kept it, amended it, moved it, or removed it), and replaying the
// ghost would fight the ruling. Only a commit the reflog cannot vouch for
// keeps the rebase path so the work replays instead of vanishing — which
// covers the genuinely-precious case (crashed between commit and push) and,
// honestly, also the unprovable ones (no reflog, expired entries); the
// bounce message downstream names both readings instead of asserting one.
//
// Returns { ghosts, unvouched, reflogDepth }: `ghosts` = all local-only
// commits, `unvouched` = the subset no prior tip can vouch for (empty =
// surrender to origin is safe). One rev-list answers the whole question —
// `<remote>..HEAD --not <tips...>` — so there is no entry cap: a resident
// away for a month while settlements churn the reflog still gets vouched
// (a capped newest-N scan silently expired after ~2-4 weeks of absence and
// re-minted the #1774 bounce for exactly the sporadic writers this town is
// full of — caught in review, reproduced at 60 settlements).
function reflogVouchesForGhosts(repo, remote) {
  const ghosts = git(repo, ["rev-list", `${remote}..HEAD`]).trim().split(/\s+/).filter(Boolean);
  if (ghosts.length === 0) return { ghosts, unvouched: [], reflogDepth: 0 };
  let tips = [];
  try {
    tips = git(repo, ["rev-list", "-g", remote]).trim().split(/\s+/).filter(Boolean);
  } catch { /* a hard rev-list failure lands here; the empty-tips guard below covers it */ }
  // A ref with no reflog does NOT throw — `rev-list -g` exits 0 with empty
  // output (fresh clone). Empty tips must read "nothing provable", never
  // "nothing precious".
  if (tips.length === 0) return { ghosts, unvouched: ghosts, reflogDepth: 0 };
  // `rev-list -g` filters unreadable entries out of its own output, so a
  // dangling reflog entry cannot reach the --not list (review-verified) —
  // but that safety is a git implementation behaviour, not this code's, so
  // a hard failure here degrades to "nothing provable" rather than throwing
  // out of a write.
  try {
    const unvouched = git(repo, ["rev-list", `${remote}..HEAD`, "--not", ...tips])
      .trim().split(/\s+/).filter(Boolean);
    return { ghosts, unvouched, reflogDepth: tips.length };
  } catch {
    return { ghosts, unvouched: ghosts, reflogDepth: tips.length };
  }
}

export function mainRef(repo) {
  if (refExists(repo, "refs/heads/main")) return "refs/heads/main";
  if (refExists(repo, "refs/remotes/origin/main")) return "refs/remotes/origin/main";
  throw new Error("world clone has no main ref");
}

export function draftRefForHousehold(repo, household) {
  if (!HOUSEHOLD_RE.test(String(household ?? ""))) return null;
  const branch = draftBranch(household);
  const local = `refs/heads/${branch}`;
  const remote = `refs/remotes/origin/${branch}`;
  const haveLocal = refExists(repo, local);
  const haveRemote = refExists(repo, remote);
  if (!haveLocal) return haveRemote ? remote : null;
  if (!haveRemote) return local;
  // The clone plays two roles. Local draft branches are the write pen's
  // checkouts — reseated per-write by ensureDraftCheckout, and legitimately
  // stale between writes (the tick fetches, never pulls). Origin's are the
  // Settlement's — rebased every crossing. Reads serve the pen's branch ONLY
  // while it is ahead (unpushed work in flight); otherwise origin is the
  // household's current truth. Serving a between-writes local as truth is how
  // a stale hash once dressed the convergence up as 171 deletion intents.
  try {
    const ahead = Number(git(repo, ["rev-list", "--count", `${remote}..${local}`]).trim());
    const behind = Number(git(repo, ["rev-list", "--count", `${local}..${remote}`]).trim());
    // Strictly ahead (origin is local's ancestor) = unpushed pen work in
    // flight — the one state where local is the truer ref. DIVERGED (both
    // counts positive) is the after-a-Settlement-rebase state: local's
    // "ahead" commits are pre-rebase ghosts whose rebased twins live on
    // origin, and the pen itself resolves this by rebasing ONTO origin at
    // next write — so reads mirror the pen's policy and serve origin.
    if (ahead > 0 && behind === 0) return local;
    if (behind > 0)
      console.error(`[world] pen branch ${branch} is ${behind} behind origin${ahead > 0 ? ` (diverged, ${ahead} pre-rebase ghost(s))` : ""} — serving origin (normal between writes)`);
    return remote;
  } catch {
    return local;
  }
}

export function draftRefForKey(repo, key) {
  const household = resolvedWorldHousehold(key);
  return household ? draftRefForHousehold(repo, household) : null;
}

export function readAtRef(repo, ref, path, encoding = "utf8") {
  const rel = path.replace(/\\/g, "/");
  const sha = refShaFromDisk(repo, ref);
  if (!sha) return git(repo, ["show", `${ref}:${rel}`], { encoding });
  const key = `${repo}\0${sha}\0${rel}\0${encoding}`;
  if (contentCache.has(key)) return contentCache.get(key);
  const out = git(repo, ["show", `${sha}:${rel}`], { encoding });
  contentCache.set(key, out);
  if (contentCache.size > CONTENT_CAP) contentCache.delete(contentCache.keys().next().value);
  return out;
}

// THE FRESHEST published main. `mainRef` prefers the local branch because that
// is the pen's own checkout; for CODE we want the town's published truth, and on
// a box the local branch lags — the tick FETCHES the world clone and never pulls
// (deliberately: a pull would move the pen's checkout mid-write), so local main
// only advances when some resident's walk happens to pull it. Reading engine
// modules off that is reading whatever the last walker left behind.
// ⚑ THIS FUNCTION IS DELIBERATELY NOT MEMOISED, and the first version of the
// party relief memoised it — which broke `freshestMainRef prefers origin/main
// when the local branch lags`, a test that moves the ref and asks again in the
// same breath. That test is right: this reading is a LAW ("the tick fetches and
// never pulls, so origin is the published truth") and a law that answers from
// five seconds ago is not the law.
//
// It costs up to three git subprocesses, and the relief it was blocking is real
// — but the cost belongs to the CALLER that asks per request, not to the
// reading itself. `worldToolModule` is where the memo went instead: it asks
// this once per window rather than once per read, which removes the same
// subprocess storm without touching what the answer means. Fix the caller's
// cadence, not the answer's truth.
//
// (POS-263: in the office, a running world refresher now answers this
// function's git questions for READS from memory, and a read may see the refs
// as they stood up to one refresh ago. The reasoning and the write exemption
// are in world-refresher.mjs's header. This function still asks the same
// questions in the same order.)
//
// ── IT IS ALSO THE CANON READER (2026-09-07, lane-a) ────────────────────────
//
// The sentence above says "for CODE we want the town's published truth". Every
// word of it is true of the world STATE as well, and `publishedState` below did
// not have it: it read `mainRef`, the pen's local-preferring reader, so on the
// box the focus answered from `refs/heads/main` — a ref only the crossing-save's
// 00:02/12:02Z pull advances — six hours after the settlement published. A mark
// the same clone held at `origin/main` came back as "no mark or terrain feature"
// (postmark-town/postmark#2526; the resident walk of 2026-09-06 05:53 EDT).
//
// So this is the ONE published-main ref for every READ tier. `mainRef` stays
// exactly as it is and stays the WRITE path's: a draft forks from the freshest
// local line mid-settlement, which is the case its local preference exists for.
//
// ── THE DIVERGED ARM, AND WHOSE RULING IT IS ────────────────────────────────
//
// `world-serve.mjs § publishedMainSha` ruled on this on 2026-08-17, for the
// as-of bar, in its own words:
//
//   "mainRef()'s local-preference is right for the WRITE paths (a draft forks
//    from the freshest local line mid-settlement) and was wrong here: on
//    2026-08-17 the as-of bar read the lag backwards and reported the store
//    BEHIND a 'main' that was itself two commits stale. The published sha is
//    the DESCENDANT when the two disagree; a truly diverged pair falls to
//    origin, because published truth is what the world can clone."
//
// ⚑ AND THE FIRST VERSION OF THIS COMMENT CLAIMED A DEFECT THAT DID NOT EXIST
// (withdrawn 2026-09-07, reviewer-caught). It said this function "returned the
// LOCAL branch for a diverged pair". It did not. The arm it replaced was
//
//     const behind = Number(git(repo, ["rev-list", "--count",
//       "refs/heads/main..refs/remotes/origin/main"]).trim());
//     return behind > 0 ? "refs/remotes/origin/main" : "refs/heads/main";
//
// and on a diverged pair `LOCAL..ORIGIN` is non-empty, so `behind > 0`, so it
// ALREADY returned origin. I "proved" otherwise by flipping to a paraphrase —
// a bare `return LOCAL` — rather than to the base text, so the red I recorded
// was my own wrong idea of the base failing, not the base. Restoring the base
// arm verbatim and re-running leaves `BOUND · DIVERGED` GREEN, which is the
// measurement that settles it. Measuring the premise is this lane's whole
// charter and this is where I did not.
//
// THE REWRITE IS KEPT, on its real merits and no others: it is a behavioural
// NO-OP in all four ref states, and it is clearer (three named branches instead
// of one count), and it makes the agreement with `publishedMainSha` legible
// rather than coincidental. `test/published-ref-follows-the-settlement.test.mjs`
// binds the two readers across all four states so they cannot drift apart —
// which is a guard worth having whether or not there was ever a bug.
//
// FOUR CALLERS read this function, and the report's first consumer table named
// none of them. Because the arm is a no-op none of their answers changed and no
// different engine code is materialised — but a shared ref-resolver was
// rewritten and its callers went unlisted, which is this lane's own seam rule 1
// failing on this lane's own change:
//   src/world.mjs:101            engineDir()
//   src/dynamic-entities.mjs:107 worldToolModule()
//   src/world2-serve.mjs:97
//   src/world-happened.mjs:295   latestSettlement()
// ── THE REF MEMO (2026-09-26, the Snug Harbour night) ─────────────────────────
//
// A CPU profile of the live office under the party's load put 54% of the event
// loop inside synchronous `git` calls made by `blessed` and `freshestMainRef`
// on nearly every request — answers that change at most at a crossing. They are
// now remembered per clone and recomputed the moment any ref they read changes:
// the stamp is the mtime of every file a ref update rewrites (packed-refs, the
// two main refs, the settlement tags' directory, HEAD). A few stat calls in
// place of several git processes, and never a stale answer: a fetch, a push, a
// new tag or a settlement's commit each touches one of those files.
//
// A RECOMPUTE ASKS GIT ITSELF WHILE THE REFRESHER IS BEHIND (POS-402, town
// #3445). The memo files its answer under the stamp it read BEFORE computing,
// so the compute must see the refs that stamp describes. Through the refresher
// it may not: after a move, a read is answered from the refs as they stood
// before until the refresher publishes (world-refresher.mjs). That behind
// answer was then kept under the new stamp, and nothing computed it again until
// a ref file moved again. S94 was tagged at 06:36:37Z on main's unchanged sha,
// and the World header named S93 until the office restarted at 12:01Z. It hid
// in a young process, whose refresher had not yet learned these questions and
// sent them to git. So while the refresher is behind, the compute goes to git,
// as a write does; once it has caught up, its answers are the refs' own.
const gitDirOf = new Map();
function refStamp(repo) {
  let dir = gitDirOf.get(repo);
  if (!dir) {
    const out = git(repo, ["rev-parse", "--git-common-dir"]).trim();
    dir = out.startsWith("/") || /^[A-Za-z]:[\\/]/.test(out) ? out : join(repo, out);
    gitDirOf.set(repo, dir);
  }
  return ["packed-refs", "refs/heads/main", "refs/remotes/origin/main", "refs/tags/settlement", "refs/tags", "HEAD"]
    .map((p) => { try { const s = statSync(join(dir, p)); return `${s.mtimeMs}:${s.size}`; } catch { return "-"; } })
    .join("|");
}
const refMemo = new Map();
function remembered(kind, repo, compute) {
  const key = `${kind}\u0000${repo}`;
  const stamp = refStamp(repo);
  const hit = refMemo.get(key);
  if (hit && hit.stamp === stamp) return hit.value;
  let value;
  if (refresherBehind(repo)) {
    direct++;
    try { value = compute(); } finally { direct--; }
  } else {
    value = compute();
  }
  refMemo.set(key, { stamp, value });
  return value;
}

export function freshestMainRef(repo) {
  return remembered("freshest", repo, () => freshestMainRefUncached(repo));
}

function freshestMainRefUncached(repo) {
  const LOCAL = "refs/heads/main", ORIGIN = "refs/remotes/origin/main";
  const local = refExists(repo, LOCAL);
  const remote = refExists(repo, ORIGIN);
  if (local && remote) {
    try {
      const [a, b] = git(repo, ["rev-parse", `${LOCAL}^{commit}`, `${ORIGIN}^{commit}`]).trim().split("\n");
      if (a === b) return LOCAL;                     // one commit, two names
      if (isAncestor(repo, a, b)) return ORIGIN;     // the box lagged; published truth moved ahead
      if (isAncestor(repo, b, a)) return LOCAL;      // a settlement's push is in flight
      return ORIGIN;                                 // diverged: what the world can clone wins
    } catch { return LOCAL; }
  }
  if (local) return LOCAL;
  if (remote) return ORIGIN;
  throw new Error("world clone has no main ref");
}

// ── THE BLESS OVERRIDES THE TICK (Keemin, 2026-09-18; postmark#2934) ─────────
//
// "Shouldn't the bless override the tick?" — yes. The crossing commits its
// candidate to world main and the tick fetches it within fifteen minutes, so
// every read above served a tree the keeper had not yet judged — while the
// viewer, the site, the parcel drain and live claims waited for his tag. Two
// truths; this morning Berthillon's shop at (167, 16) on the doors and
// (221, 95.5) on the map. The model: the candle burns live in the store, the
// clearing at the close LOCKS standing, the sweep materialises the receipt, the
// bless is JUDGMENT on the receipt. The doors' standing follows the last state
// a judgment accepted; the docket is untouched.
//
// So the READ tier's canon ref is no longer main's freshest line but the newest
// `settlement/S<n>` tag, peeled to the commit it blesses. The number counts
// blessings, not beats (`settlements.mjs`): a refused crossing never reaches
// the doors, because nothing is tagged. The pen is untouched — `mainRef()` still
// forks a draft from the freshest local main, because a draft must rebase onto
// what the crossing will actually sweep, not onto what was last blessed.
//
// FALLBACK, said in the answer: a clone with no settlement tag at all (a fresh
// box, a fixture, a shallow clone) serves `freshestMainRef` and reports
// `source: "main"`. Anything else — a tag that will not peel, a `for-each-ref`
// that fails — is the same fallback with the same disclosure, never a throw:
// a read tier that goes dark because a tag is malformed serves nobody.
//
// `candidate_ahead` names main's commit when it is not the blessed one — the
// crossing's candidate the keeper has not (yet) accepted. The header cannot say
// "refused" or "unblessed": a refusal leaves no record the clone can read, and
// "not yet" and "never" look identical from here. It says the sha and lets the
// keeper's tag, or its absence at the next attempt, say which.
//
// NOT MEMOISED, for freshestMainRef's reason above: this is a law, and a law
// that answers from five seconds ago is not the law. One `for-each-ref` spawn
// plus main's resolution; the callers that ask per request already pay
// `publishedState`'s spawns, so the cadence is theirs to fix, not this reading's.
//
// Interim (Wright, #2934): retires with the read flip (POS-104), when standing
// comes from the clearing's lock rather than from a git tag.
export function blessed(repo) {
  // A shallow copy, so no caller can edit the remembered answer.
  return { ...remembered("blessed", repo, () => blessedUncached(repo)) };
}

function blessedUncached(repo) {
  const mainRefName = freshestMainRef(repo);
  const mainSha = git(repo, ["rev-parse", `${mainRefName}^{commit}`]).trim();
  let newest = null;
  try {
    newest = newestSettlementFromRefLines(
      git(repo, ["for-each-ref", `--format=${NEWEST_SETTLEMENT_FORMAT}`, "refs/tags/settlement/"]));
  } catch { newest = null; }
  if (!newest) {
    return {
      ref: mainRefName, sha: mainSha, n: null, tag: null, source: "main",
      main_ref: mainRefName, main_sha: mainSha, candidate_ahead: null,
      disclosed: "no settlement tag in the world clone — the read tier is serving main, not a blessing",
    };
  }
  return {
    ref: `refs/tags/${newest.tag}`, sha: newest.sha, n: newest.n, tag: newest.tag, source: "settlement",
    main_ref: mainRefName, main_sha: mainSha,
    candidate_ahead: mainSha === newest.sha ? null : mainSha,
    disclosed: null,
  };
}

/** The READ tier's ref: the newest blessing, or main when there is none (see `blessed`). */
export function blessedRef(repo) { return blessed(repo).ref; }

// THE BLESSING, HELD TO ITS OWN REF WITH REPLACEMENTS OFF (POS-1078; Truey's R1 on #1281). `blessed()` peels the settlement tag
// through `for-each-ref %(*objectname)`, which reads through refs/replace: a replace ref on the TAG OBJECT would make its sha a
// commit the tag does not name (a pin-equal P standing in for a later, differing X), and the at rule, handed that sha, would hold
// the folder to P's own blobs and run it as the blessing. So every caller that hands the at rule `blessed().sha` asks this first:
// the ref's commit resolved with replacements off must BE that sha, or the step stops by name. A match is kept per (repo, ref,
// sha); a mismatch is asked again every time.
const BLESSING_HELD = new Set();
export function blessedHeld(repo) {
  const b = blessed(repo);
  const key = `${repo}\0${b.ref}\0${b.sha}`;
  if (BLESSING_HELD.has(key)) return b;
  const real = worldCommitOf(repo, b.ref);
  if (real !== b.sha) {
    const e = new WorldPinMismatch({ file: b.ref, world: String(repo),
      reason: `the blessing names ${real ?? "no commit git can read"} with replacements off, and ${b.sha} through refs/replace` });
    logWorldPinStop(e);   // said by name here, whatever the caller does next (a fail-closed gate included)
    throw e;
  }
  if (BLESSING_HELD.size >= 512) BLESSING_HELD.delete(BLESSING_HELD.values().next().value);
  BLESSING_HELD.add(key);
  return b;
}

/** The READ tier's sha — what the store must be hydrated at to be fresh. */
export function blessedSha(repo) { return blessed(repo).sha; }

// Materialise a directory AT A REF into a sha-keyed cache, and hand back a path
// safe to import from.
//
// Why this exists (2026-08-04): the office imported its engine — world-verbs,
// walk.mjs, where-is.mjs — straight out of the world clone's WORKING TREE. That
// tree is fetch-never-pull and is routinely parked on a household's draft branch
// by the write pen; it was on `draft/FluffUPando` the day this was written. So
// engine code reached the running office only when somebody's next write
// happened to rebase onto a newer main. That is weather, not a deploy path, and
// it went unnoticed because nothing had ever depended on a SPECIFIC module being
// present on a specific day.
//
// Reading at a ref makes the checked-out branch irrelevant, which is the same
// move already made for world-state (readAtRef/foldedStateAtRef). Cached by sha:
// the extraction happens once per world revision, not once per request. Relative
// imports inside the modules keep working because the whole subtree is written
// out together — which is why this copies a DIRECTORY rather than one file.
const ENGINE_CACHE = join(tmpdir(), "postmark-engine");
// A FULL SHA PEELS TO THE SAME COMMIT FOREVER (POS-1078, Jetto's review: the at rule's hot reads materialise by sha on every
// call), so its answer is kept per (repository, sha); any other ref moves and is asked every time, and a failure is never kept.
const PEELED = new Map();
function peeledCommit(repo, ref) {
  const key = /^[0-9a-f]{40}$/.test(String(ref)) ? `${repo}\0${ref}` : null;
  if (key && PEELED.has(key)) return PEELED.get(key);
  // WHAT IS AND IS NOT REPLACEMENT-FREE (POS-1078; Rivet's P2a, Truey's R1). This peel is a plain question, read THROUGH
  // refs/replace, so the refresher can answer it from memory (world-refresher.mjs); so is `blessed()`'s for-each-ref peel. Every
  // other read the World pins rest on runs with replacements off: the content reads below (ls-tree, cat-file, show), every git
  // call in world-tool.mjs and tools/world-pins.mjs, and § blessedHeld's ref read. A replace ref read through here is caught
  // downstream: a caller that hands the at rule a REF has it re-resolved with replacements off, and the folder held to that real
  // commit's blobs (world-tool.mjs § worldToolAt); a caller that hands it `blessed().sha` asks § blessedHeld first, which stops
  // when the ref's real commit is not that sha.
  const sha = git(repo, ["rev-parse", `${ref}^{commit}`]).trim();
  if (key) { if (PEELED.size >= 512) PEELED.delete(PEELED.keys().next().value); PEELED.set(key, sha); }
  return sha;
}
export function materializeAtRef(repo, ref, subdir, cacheRoot = ENGINE_CACHE) {
  // ^{commit}: a settlement tag is an ANNOTATED tag object, and a cache keyed on
  // the tag object rather than the commit it blesses would be keyed on a thing
  // no `git log` can find (settlements.mjs:120 learned the same lesson).
  // A branch or remote-tracking ref points at a commit already, so its sha comes
  // from git's own ref file (refShaFromDisk, the w39.14 relief) with no process;
  // a tag still asks git, because a cache key must be the PEELED commit.
  const onDisk = /^refs\/(heads|remotes)\//.test(ref) ? refShaFromDisk(repo, ref) : undefined;
  const sha = onDisk || peeledCommit(repo, ref);
  // THE PRUNABLE AREA IS A VERSIONED SUBFOLDER OF THE EXISTING ROOT (POS-989, lead review of d995401f): same sha/subdir keys, one
  // level down (`<cacheRoot>/lease-v1/<key>`). An older helper (a staged or one-shot process on the same host's tmp) reads
  // `<cacheRoot>/<key>` with no lease, so those paths are never read, copied or pruned here: only entries this code made, and
  // leases, live under `lease-v1`. Callers use the returned path, not a layout.
  const owned = ownedRoot(cacheRoot);
  const dir = join(owned, `${sha}--${subdir.replace(/[^\w.-]/g, "_")}`);
  const stamp = join(dir, ".materialized");
  const name = basename(dir);
  let built = false;
  // The entry is returned only once this process HOLDS it (usedEngine): a pin that fails because the entry was removed or is
  // being claimed means the path is not safe to hand out, so it is rebuilt and asked again, and refused if it keeps failing
  // (engineDirAt's existing fallback then takes its working tree, as for any failed materialisation).
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!existsSync(stamp)) {
      // POS-1078 (Rivet's P2a): a materialised tree is the commit's REAL bytes, never a replace ref's
      const listing = git(repo, ["ls-tree", "-r", "--name-only", "-z", sha, "--", subdir], { env: gitEnvNoReplace() });
      const files = listing.split("\0").filter(Boolean);
      if (!files.length) throw new Error(`no files under ${subdir} at ${ref}`);
      for (const [rel, bytes] of blobsAt(repo, sha, files)) {
        const out = join(dir, rel);
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, bytes);
      }
      writeFileSync(stamp, `${sha}\n${ref}\n`);
      built = true;
    }
    if (usedEngine(owned, name)) {
      if (built) void pruneSoon(owned, ENGINE_CHECKOUTS);   // a new entry is the growth event: prune the stale ones, in the background
      return dir;
    }
  }
  throw new Error(`the engine checkout ${name} could not be held: it kept being removed while it was asked for`);
}

// EVERY FILE OF THE TREE IN ONE GIT PROCESS (POS-1057). A cold extraction (a new blessing, or the first read under a new cache namespace) used to spawn one
// `git show` per file, synchronously: 326 of them for tools/. A spawn forks the CALLING process, and a fork costs in proportion to its address space, so on a
// small heap the extraction took ~1 s and with 2 GB resident it took 13.6 s (measured, test/pos-1057-cold-extraction.test.mjs's note), on the box's 3.4-4.6 GB
// office more than a minute with every read worker doing it at once: the loops of the threads that took the first read after a blessing stood still, and the
// pen connections their transactions held went idle until Postgres ended them. `git cat-file --batch` streams every blob of the list through one child: the
// same bytes, two forks in all (this and the listing). A path git cannot name on one line of that input (a newline in it) takes the per-file route.
function blobsAt(repo, sha, files) {
  if (files.some((rel) => /[\r\n]/.test(rel))) return files.map((rel) => [rel, git(repo, ["show", `${sha}:${rel}`], { encoding: "buffer", env: gitEnvNoReplace() })]);
  const out = execFileSync("git", ["-C", repo, "cat-file", "--batch"], {
    input: files.map((rel) => `${sha}:${rel}`).join("\n") + "\n", stdio: ["pipe", "pipe", "pipe"], maxBuffer: GIT_MAX_BUFFER,
    env: gitEnvNoReplace(),   // POS-1078 (Rivet's P2a): replacements off
  });
  const got = [];
  let pos = 0;
  for (const rel of files) {
    const eol = out.indexOf(10, pos);
    const head = eol < 0 ? [] : out.toString("utf8", pos, eol).split(" ");
    if (head[1] !== "blob" || !Number.isInteger(Number(head[2]))) throw new Error(`git cat-file --batch did not give ${rel} as a blob at ${sha}: ${eol < 0 ? "no answer" : head.join(" ")}`);
    const size = Number(head[2]);
    got.push([rel, Buffer.from(out.subarray(eol + 1, eol + 1 + size))]);
    pos = eol + 1 + size + 1;
  }
  return got;
}

// THE ENGINE CHECKOUT IS IN USE FOR THE LIFE OF THIS PROCESS (POS-989). What a caller gets back is a path it imports from, and an
// imported module can load a sibling file long after the lookup that found it, so the lookup takes a process-lifetime lease (once
// per entry) and refreshes the entry's `.used` stamp (a stat per call). A pruner in ANY process sharing the root then keeps it
// (cache-lifecycle.mjs). `false` when the entry was removed or is being claimed: the caller rebuilds it.
function usedEngine(cacheRoot, name) {
  if (!pinEntry(cacheRoot, name, ENGINE_CHECKOUTS)) return false;
  touchUsed(cacheRoot, name);
  return true;
}

// THE ENGINE THE DOORS RUN, AT THE BLESSING. The walk door, the land pen and
// the enter/exit law imported the world's engine straight out of the clone's
// working tree, which the shared clone's fast-forward keeps at main, not at a
// blessing; and a plain import is cached for the life of the process. So engine
// code merged to main and never blessed went live at the next office restart,
// and a blessing's engine waited for one. This hands back the `tools/` the
// newest blessing carries, materialised by sha, so the door that imports from it
// takes a new blessing on the next call and never runs unblessed code.
// A directory that is not a git repository (a test's stub engine) has no ref to
// read, and is its own engine. A clone whose blessing cannot be materialised
// falls back to its tree, LOUDLY, once per clone, as world.mjs § engineDir does.
const engineFallbackSaid = new Set();
export function engineDirAt(repo) {
  const root = String(repo);
  if (!existsSync(join(root, ".git"))) return root;
  try {
    return materializeAtRef(root, blessedRef(root), "tools");
  } catch (e) {
    if (!engineFallbackSaid.has(root)) {
      engineFallbackSaid.add(root);
      console.error(`[world] engine at the blessing could not be materialised for ${root} (${String(e?.message ?? e).slice(0, 120)}) — falling back to its working tree, which may run unblessed code`);
    }
    return root;
  }
}

/** Import one engine module from the newest blessing (engineDirAt). */
export const importEngineAt = (repo, file) => import(pathToFileURL(join(engineDirAt(repo), "tools", file)).href);

/**
 * marks-fold.mjs or consent.mjs FROM THE NEWEST BLESSING, UNDER THE AT RULE (POS-1078 /a /c; src/world-tool.mjs): the
 * blessing's sha, materialised by that sha (so the folder is that commit), runs its own code inside the pins' history and
 * the pinned copy after it, and a copy that differs stops by name. Where engineDirAt would fall back to the tree (a
 * blessing that cannot be materialised), the tree runs under the rule at its HEAD; a folder that is not a git repository
 * (a test's stub engine) has no commit, and is checked against the pins as a folder.
 */
export async function importBlessedWorldTool(repo, file) {
  const root = String(repo);
  if (!existsSync(join(root, ".git"))) return importWorldTool(root, file);
  let dir, sha;
  try { sha = blessedHeld(root).sha; dir = materializeAtRef(root, sha, "tools"); }
  catch (e) {
    // a blessing that is not its own ref's commit (Truey's R1) stops by name; it never falls back to the tree
    if (isWorldPinStop(e)) { logWorldPinStop(e); throw e; }
    if (!engineFallbackSaid.has(root)) {
      engineFallbackSaid.add(root);
      console.error(`[world] engine at the blessing could not be materialised for ${root} (${String(e?.message ?? e).slice(0, 120)}) — falling back to its working tree, under the World pins' rule at its HEAD`);
    }
    return importWorldToolAtHead(root, file, { materialize: materializeAtRef });   // Truey's F4: HEAD's bytes by sha, not the live tree
  }
  return importWorldToolAt(dir, sha, file, { gitRepo: root });
}

// IS THIS PATH IN THE TREE AT THIS REF? `true` / `false`, or `null` when the
// ref itself cannot be resolved: a question this clone could not ask is not a
// "no" (postmark#3757: the sweep's unpublish rule turns on the answer).
export function pathAtRef(repo, ref, path) {
  let sha;
  try { sha = refShaFromDisk(repo, ref) ?? git(repo, ["rev-parse", "--verify", `${ref}^{commit}`]).trim(); } catch { return null; }
  if (!sha) return null;
  try { git(repo, ["cat-file", "-e", `${sha}:${String(path).replace(/\\/g, "/")}`]); return true; } catch { return false; }
}

// THE PARSE IS KEPT WITH THE CONTENT (POS-1057). A file at a commit never changes, and `readAtRef` already keeps its text by (repo, sha, path); the text
// was then parsed again on EVERY call. `WORLD/world-state.json` is 2.5 MB: about 25 ms of synchronous main-thread time per parse here, and a household's
// glance parsed it once for each of the house's members (published marks) and again for its stances, its drafts and its stakes, a doorstep three times, so a
// nine-member house's agents polling together spent a third of a second of the one thread apiece on a file that had not moved. Kept by the same key, a few
// at a time (a sha's parse is ~20 MB of heap), and only for a ref git's own files resolve to a sha: any other ref is read and parsed as before. THE OBJECT
// IS SHARED, so a caller reads it and never writes to it (every caller of this and of `publishedState().state` filters, maps or copies: audited on POS-1057 by
// running the 229 world, household, doorstep, stake, mark, stance and guard test files with the parse deep-frozen, which threw nowhere).
const PARSED_CAP = 3;
const parsedCache = new Map(); // "repo\0sha\0path" -> parsed JSON, insertion-ordered for eviction
export function readJsonAtRef(repo, ref, path, { afterResolve } = {}) {
  const rel = String(path).replace(/\\/g, "/");
  const sha = refShaFromDisk(repo, ref);
  if (!sha) return JSON.parse(readAtRef(repo, ref, path));
  const key = `${repo}\0${sha}\0${rel}`;
  if (parsedCache.has(key)) return parsedCache.get(key);
  afterResolve?.(sha); // tests only: the moment a concurrent writer could move the ref
  // read the COMMIT we keyed by, never the name again: a ref that moved between the two resolutions would file the new commit's JSON under the old key
  const parsed = JSON.parse(readAtRef(repo, sha, path));
  parsedCache.set(key, parsed);
  if (parsedCache.size > PARSED_CAP) parsedCache.delete(parsedCache.keys().next().value);
  return parsed;
}
/** Tests only: forget the kept parses. */
export const __forgetParsedForTest = () => parsedCache.clear();

// Advance the SHARED clone's main when a pool worktree cannot (see below). The
// shared clone stands on main after world-pool's one-time normalisation, so it
// is the only checkout that may move that branch. Fast-forward only, only when
// actually behind, and silent about anything else: a diverged or dirty shared
// clone is left exactly as found.
let warnedSharedMain = false;
function freshenSharedMain(shared) {
  try {
    if (git(shared, ["branch", "--show-current"]).trim() !== "main") return;
    const local = git(shared, ["rev-parse", "refs/heads/main"]).trim();
    const remote = git(shared, ["rev-parse", "refs/remotes/origin/main^{commit}"]).trim();
    if (local === remote || !isAncestor(shared, local, remote)) return;
    git(shared, ["merge", "--ff-only", "--quiet", "refs/remotes/origin/main"]);
    console.error(`[world] shared clone main ${local.slice(0, 8)} → ${remote.slice(0, 8)} (fast-forward)`);
  } catch (e) {
    if (warnedSharedMain) return;
    warnedSharedMain = true;
    console.error(`[world] local main could not be advanced in the shared clone (${String(e?.message ?? e).slice(0, 120)}) — published-main reads may lag origin until the walk lane pulls`);
  }
}

// Seat a checkout on a household's draft branch. It may switch that checkout
// among draft branches, but never author on main.
//
// The Worldkeeper rewrites every draft branch at each Settlement (rebase onto
// the new main + force-with-lease), so local refs here may point at replaced
// history. Seating the checkout therefore fetches first and reseats the branch
// on origin: fast-forward when merely behind, rebase when local holds unpushed
// commits (they replay onto the rewritten history and the next push is clean).
// A rebase conflict aborts and bounces the write — never guess at a merge
// inside the checkout.
//
// TWO CALLERS, ONE CEREMONY (tier 1, 2026-08-05):
//
//   { pooled: false } — the shared clone's one checkout, serialized under the
//     exclusive town lock. This is the pre-tier-1 pen and the rollback path
//     (WORLD_POOL=0). A dirty tree is a fault here: nothing else touches it.
//
//   { pooled: true, shared } — a leased pool worktree (see world-pool.mjs).
//     Three differences, all following from "the tree is disposable and shared
//     with nobody": dirt is HEALED rather than refused (a crashed write's
//     leftovers, or a tree left stale because another slot moved this branch
//     while this one idled — reset-on-lease is the whole cleanup discipline);
//     the switch tolerates the branch still being parked in another idle slot;
//     and local `main` is advanced through the shared clone, because a worktree
//     may not force a branch that the shared clone has checked out.
export function ensureDraftCheckout(repo, household, options = {}) {
  writing++;
  try { return seatDraftCheckout(repo, household, options); }
  finally { writing--; }
}

function seatDraftCheckout(repo, household, { pooled = false, shared = null } = {}) {
  const branch = draftBranch(household);
  if (pooled) {
    git(repo, ["reset", "--hard", "--quiet", "HEAD"]);
    git(repo, ["clean", "-qfd"]);
  } else {
    const dirt = git(repo, ["status", "--porcelain"]).trim();
    if (dirt) throw new Error(`world clone is not clean before branch selection: ${dirt.split(/\r?\n/)[0]}`);
  }

  // A fetch blip must not block the write: with the reseat below in place a
  // stale write is self-healing (the next successful fetch rebases it out),
  // and the push at the end reports the truth either way. Repos with no
  // origin at all (test fixtures) simply have nothing to reseat against.
  try { execFileSync(...gitNet(["-C", repo, "fetch", "--quiet", "--prune", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })); } catch { /* degrade to local refs (bounded: git-net.mjs, POS-1720) */ }

  const current = git(repo, ["branch", "--show-current"]).trim();
  if (current !== branch) {
    if (refExists(repo, `refs/heads/${branch}`)) {
      // --ignore-other-worktrees: an IDLE pool slot may still be parked on this
      // branch from an earlier lease. Git's guard exists to stop two trees
      // writing one branch; what actually guarantees that here is the lease (one
      // household, one writer at a time), and the idle slot re-syncs at its own
      // next lease. Releasing the branch on the way out instead would be cleanup
      // a crash can skip. The un-pooled path needs the same tolerance for the
      // same reason — WORLD_POOL=0 must still be able to write a branch some
      // idle worktree of a previous run is holding, or the rollback switch
      // bounces every draft write it is supposed to rescue.
      git(repo, ["switch", "--quiet", "--ignore-other-worktrees", branch]);
    } else if (refExists(repo, `refs/remotes/origin/${branch}`)) {
      git(repo, ["switch", "--quiet", "--create", branch, "--track", `origin/${branch}`]);
    } else {
      git(repo, ["switch", "--quiet", "--create", branch, mainRef(repo)]);
    }
  }

  const remote = `refs/remotes/origin/${branch}`;
  if (refExists(repo, remote)) {
    const localSha = git(repo, ["rev-parse", "HEAD"]).trim();
    const remoteSha = git(repo, ["rev-parse", `${remote}^{commit}`]).trim();
    if (localSha !== remoteSha) {
      if (isAncestor(repo, localSha, remoteSha)) {
        git(repo, ["reset", "--hard", "--quiet", remote]);
      } else if (!isAncestor(repo, remoteSha, localSha)) {
        const { ghosts, unvouched, reflogDepth } = reflogVouchesForGhosts(repo, remote);
        if (unvouched.length === 0) {
          // Every local-only commit was on origin before the rewrite, so
          // origin's version of that history is the Settlement's ruling —
          // land exactly on it rather than replaying ghosts against it. A
          // rewrite that DROPPED a pushed mark is surrendered here too, by
          // the same principle (origin is canon) — so the log names every
          // surrendered sha and what actually VANISHES (files present here,
          // absent at origin tip — a two-ref diff, deliberately: it needs no
          // merge base, so a re-rooted origin can't turn this log line into
          // an uncaught fatal that blocks the repair, and --diff-filter=A
          // keeps carried-forward-amended marks off the "lost" list). The
          // pre-reset tip is printed as a SHA, not a relative ref — @{1}
          // decays the moment the write's own commit moves the branch.
          // Recovery window ~30 days (unreachable after reset, gc's clock).
          let vanishing = "(diff unavailable)";
          try {
            vanishing = git(repo, ["diff", "--name-only", "--diff-filter=A", remote, "HEAD"]).trim().split(/\r?\n/).filter(Boolean).join(" ") || "(none — every ghost's content survives on origin in some form)";
          } catch { /* a log line must never block a repair */ }
          console.error(
            `[world] pen branch ${branch} diverged after a Settlement rewrite — all ${ghosts.length} ghost(s) previously on origin; reset to origin (#1774). ` +
            `surrendered: ${ghosts.map((s) => s.slice(0, 10)).join(" ")} · vanishing: ${vanishing} · recovery sha: ${localSha}`,
          );
          git(repo, ["reset", "--hard", "--quiet", remote]);
        } else {
          // Replaying commits mints new committer idents; the clone deliberately
          // carries no user.* config (penCommit passes -c per call), so the
          // rebase must too or it dies on empty ident the first time a replay
          // is actually needed.
          const name = process.env.BOT_NAME ?? "postmark-office[bot]";
          const email = process.env.BOT_EMAIL ?? "office@postmark.invalid";
          try {
            git(repo, ["-c", `user.name=${name}`, "-c", `user.email=${email}`, "rebase", "--quiet", remote]);
          } catch (e) {
            try { git(repo, ["rebase", "--abort"]); } catch { /* nothing in progress */ }
            // State facts, not a diagnosis: an unvouched commit is EITHER
            // never-pushed work (crashed mid-write; replay it by hand) OR
            // pushed work the reflog cannot vouch for (fresh clone, expired
            // entries) — in the second case the remedy is exactly the reset
            // this path declined. The operator decides; the message must
            // not pick a side the code did not establish.
            throw new Error(
              `draft branch ${branch} could not be reseated on origin (#1774): ${String(e.stderr ?? e.message ?? e).slice(0, 200)} · ` +
              `unvouched local commit(s): ${unvouched.map((s) => s.slice(0, 10)).join(", ")} (reflog depth ${reflogDepth}) — ` +
              `either never-pushed work (replay by hand) or the reflog could not vouch (if origin is canonical, reset to origin)`,
            );
          }
        }
      }
      // remote strictly behind local = unpushed commits only; the push fast-forwards.
    }
  }

  // Keep the local main ref honest too — draft deltas and new-branch bases
  // measure against it (mainRef prefers refs/heads/main), and before tier 1
  // nothing else ever advanced it. A pool worktree cannot: the shared clone has
  // main checked out, and git rightly refuses to force a branch out from under a
  // working tree. So the pooled path fast-forwards the shared clone itself —
  // the same `--ff-only` move the walk lane already makes on that clone, run
  // only when origin has actually moved (a Settlement), and never fatal: a
  // stale local main degrades reads, it does not corrupt them.
  if (refExists(repo, "refs/remotes/origin/main") && git(repo, ["branch", "--show-current"]).trim() !== "main") {
    try {
      git(repo, ["branch", "--quiet", "-f", "main", "refs/remotes/origin/main"]);
    } catch (e) {
      if (!pooled) throw e;
      if (shared) freshenSharedMain(shared);
    }
  }

  const selected = git(repo, ["branch", "--show-current"]).trim();
  if (selected !== branch) throw new Error(`world pen selected "${selected}", expected "${branch}"`);
  return branch;
}

function archiveRef(repo, ref) {
  const dir = mkdtempSync(join(tmpdir(), "postmark-world-view-"));
  const archive = join(dir, "world.tar");
  git(repo, [
    "archive",
    "--format=tar",
    `--output=${archive}`,
    ref,
    "--",
    // whole-dir pathspec: a named file absent from an older ref (a sketchbook
    // not yet rebased over WORLD/households.json) would fail the archive; the
    // read path must never trip on a branch's age.
    "WORLD",
  ]);
  // A drive-qualified archive path is parsed by Windows tar as host:path.
  // Extract from the temp directory with relative paths so the same helper is
  // portable across the office box and local Windows worktrees.
  execFileSync("tar", ["-xf", "world.tar", "-C", "."], {
    cwd: dir,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return dir;
}

function settledStakes(state) {
  return (state?.marks ?? [])
    .filter((mark) => Number(mark.stamps ?? 0) !== 0 || Number(mark.weight ?? 0) !== 0)
    .map((mark) => ({
      holder: "__settled__",
      mark: mark.id,
      n: Number(mark.stamps ?? 0),
      weight: Number(mark.weight ?? mark.stamps ?? 0),
      tick: 0,
    }));
}

// Fold the tree at a ref, rather than trusting that ref's derived file.
// Public mark weights are carried from the settled main-derived state as input;
// newly drafted marks enter with zero backing until a Settlement publishes them.
//
// WHO CALLS THIS, and who must not: the FORECAST (world-forecast.mjs) folds MAIN
// against a pending stake book — one deliberate derivation an operator asks for.
// No request-path read may reach it, and none does: the world read serves canon
// off `publishedState` and never folds (§1c). A fold is ~6s of judgment on the
// live world; the one that ran per signed-in read is what took the town down on
// 2026-08-22.
//
// `stakes` — the FORECAST seam (the-town/the-forecast). Pass the pending book and
// this folds the same tree through the same judgment against a later ledger, which
// is precisely what the next crossing will do. Pass nothing and the behaviour is
// what it always was, byte for byte: the settled stakes carried off `prev`.
//
// The memo is content-addressed on the stakes as well as the sha, so a forecast
// can never answer for a book that has moved on. Nothing lands on disk (the-town/
// the-forecast: never stored) — the archive directory is removed in `finally`. It
// is a memo rather than a per-request derivation because the real fold costs ~6s
// of judgment on the live world, and the operator asking for a forecast accepts
// exactly this trade.
//
// KEPT A FEW AT A TIME (POS-1712). Every new stake moves the book and every commit
// moves main, so each is a new key, and each value is a whole folded world (~2.8
// MB of heap on the 18 December world) — kept for the process's life, on each
// thread that answered a forecast, it grew without bound. Only the newest
// FOLD_CAP stay (insertion order, as contentCache); an older book re-folds when
// asked, to the same answer.
const FOLD_CAP = 2;
//
// The fold prints the whole folded world on stdout, so it needs the buffer the
// git helper above has (POS-710): at Node's 1 MiB default every forecast failed
// ENOBUFS once world-state.json passed it (1.46 MB at S119, 2026-10-19).
const FOLD_MAX_BUFFER = 64 * 1024 * 1024;
export function foldedStateAtRef(repo, ref, { stakes = null } = {}) {
  const sha = git(repo, ["rev-parse", `${ref}^{commit}`]).trim();
  const key = `${repo}\0${ref}\0${sha}\0${stakes ? createHash("sha1").update(JSON.stringify(stakes)).digest("hex") : ""}`;
  if (viewCache.has(key)) return viewCache.get(key);

  const dir = archiveRef(repo, ref);
  try {
    const prevPath = join(dir, "WORLD", "world-state.json");
    const prev = existsSync(prevPath) ? JSON.parse(readFileSync(prevPath, "utf8")) : null;
    const stakesPath = join(dir, "settled-stakes.json");
    writeFileSync(stakesPath, JSON.stringify(stakes ?? settledStakes(prev)));
    // POS-1078 /a: the clone's working marks-fold (the code this forecast ran before) under the at rule at the clone's
    // HEAD (src/world-tool.mjs): inside the pins' history, the clone's own; after it, the pinned copy, or a stop by name.
    // The pinned copy is safe as a child because every path is named below and --no-write is passed: its own folder (its
    // ROOT) is never read or written.
    // Truey's F4: inside the pins' history the child runs HEAD's marks-fold materialised by sha, the bytes the check held,
    // never the live tree a draft checkout can change before the child starts (the forecast takes no lock)
    const fold = worldToolAtHeadSaid(repo, "marks-fold.mjs", { materialize: materializeAtRef });
    const args = [
      fold,
      "--marks-dir", join(dir, "WORLD", "marks"),
      "--terrain", join(dir, "WORLD", "skeleton.json"),
      "--stakes", stakesPath,
      "--no-write",
      "--json",
    ];
    if (prev) args.push("--prev", prevPath, "--tick", String(prev.tick ?? 0));
    // THE COPY NAMES WHERE IT CAME FROM (POS-2039). A World that carries WORLD/ground-welcomes.json is folded at its printed frame:
    // the latest printout reachable in history (World tools/ground-welcomes.mjs § printoutFrameAt). This archive has no history of its
    // own, so read by default the fold refused it ("HEAD is not a commit in /tmp/postmark-world-view-…") and every forecast on main
    // failed from week 53. The fold's own road for a scratch copy is to name its repository and commit, and that is all this does:
    // the same frame, found in the clone this archive was cut from, at the sha it was cut at. Its refusals all stand.
    if (existsSync(join(dir, "WORLD", "ground-welcomes.json"))) args.push("--welcomes-repo", repo, "--welcomes-at", sha);
    const state = JSON.parse(execFileSync(process.execPath, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: FOLD_MAX_BUFFER,
    }));
    if (state.errors?.length)
      throw new Error(`fold at ${ref} has ${state.errors.length} error(s): ${JSON.stringify(state.errors[0])}`);
    viewCache.set(key, state);
    if (viewCache.size > FOLD_CAP) viewCache.delete(viewCache.keys().next().value);
    return state;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// THE READ IS CANON, FOR EVERYONE (world-runtime ladder §1c, 2026-08-22).
//
// One world-state per settlement, identical for anonymous, visitor and author
// alike. These functions take a repo and nothing else: there is no key to pass,
// so no identity can select a different world at the read, and the whole class
// of per-household fold-on-read is closed rather than switched off.
//
// A draft is a DECLARATION, and it reaches its author through the delta
// endpoints (`draftDeltaForKey` below — a git diff and a few file reads, O(k))
// and the viewer's own overlay, never by re-folding the world. The gold plan's
// certainty ruling is the law here: "Demanding derived properties for a live
// draft is whole-world computation re-entering through the display." Derived
// properties — containment, standing, contests — are minted at the save.
//
// What the deleted arm cost, since the record should keep it: a drafting
// resident's view re-folded the whole world at their branch on the miss path.
// ~34 SECONDS on the live world, under execFileSync — synchronous — freezing
// the event loop for every other resident. The memo hid it while warm; a
// restart went cold on all 27 branches at once, each read spawning its own 34s
// block, and the accept queue climbed past 200 (the 2026-08-22 outage). The
// tourniquet WORLD_DRAFT_FOLD=0 stopped the bleeding that day; the overlay made
// it the architecture, and the switch is gone with the arm it guarded.
// ⚑ THE REF IS `freshestMainRef`, NOT `mainRef` (2026-09-07, lane-a). These two
// functions ARE the canon a read serves, so they take the READ tier's ref — see
// § freshestMainRef "IT IS ALSO THE CANON READER" for the ruling and the walk
// that found it. Reading `mainRef` here made the focus answer from a branch the
// tick never advances, so a mark published at 05:45Z was "no mark" until the
// crossing-save pulled at 12:02Z, while the same answer's `law.as_of_world` —
// off `world.db`, hydrated from `origin/main` — already named the newer world.
//
// `state` is read when it is first asked for, not before (POS-263). The world
// door's `world()` (world.mjs) asks for the ref and sha, finds its assembled
// world already cached at that sha, and never touches `state` — but it used to
// be read and parsed anyway: 1 MB of world-state.json through `git show` and
// `JSON.parse`, 44 times in one GET /world/present, every one thrown away.
// Read once per answer and kept on it, so a caller that reads it twice parses
// it once, as before.
export function publishedState(repo) {
  // The READ tier's ref is the newest blessing (see `blessed`); the record it
  // returns rides along so the answer can say WHICH settlement it served and
  // whether main holds a candidate ahead of it.
  const canon = blessed(repo);
  let state;
  let read = false;
  return {
    ref: canon.ref,
    sha: canon.sha,
    get state() {
      if (!read) { state = readJsonAtRef(repo, canon.ref, "WORLD/world-state.json"); read = true; }
      return state;
    },
    blessed: canon,
  };
}

// Terrain is the town's, never a household's: the skeleton is authored by the
// world's own record, and a sketchbook holds marks. It followed the draft ref
// only because the read tier once did.
export function publishedSkeleton(repo) {
  const ref = blessedRef(repo);
  return { ref, skeleton: readJsonAtRef(repo, ref, "WORLD/skeleton.json") };
}

function parseDeltaRecord(text, path) {
  const match = String(text ?? "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const fm = match?.[1] ?? "";
  const field = (name) => fm.match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1]?.trim() ?? null;
  const by = field("by");
  const slug = basename(dirname(path));
  // Geometry, best-effort off the door's own serialization (leave-exec fmtVal):
  // `at: { x: N, y: N }`, `extent: { w: N, h: N }`, `points: [[x,y],...]` (JSON).
  // A record this cannot read simply carries no geometry — the delta stays an
  // honest list either way; only the overlay loses that one badge.
  const pair = (raw, a, b) => {
    const m = String(raw ?? "").match(new RegExp(`\\{\\s*${a}:\\s*(-?[\\d.]+)\\s*,\\s*${b}:\\s*(-?[\\d.]+)\\s*\\}`));
    return m ? { [a]: Number(m[1]), [b]: Number(m[2]) } : null;
  };
  let points = null;
  try { const p = JSON.parse(field("points") ?? "null"); if (Array.isArray(p) && p.length) points = p; } catch { /* no ring */ }
  return {
    id: by ? `${by}/${slug}` : null,
    by,
    kind: field("kind"),
    tier: field("tier") ?? "market",
    body: (match?.[2] ?? "").trim(),
    date: field("date"),
    at: pair(field("at"), "x", "y"),
    extent: pair(field("extent"), "w", "h"),
    ...(points ? { points } : {}),
  };
}

export function draftDeltaForKey(repo, key) {
  const household = resolvedWorldHousehold(key);
  if (!household) return {
    error: "bounce",
    defect: "no resident household at this door",
    hint: "sign in as a resident household to read your drafts",
  };

  // The READ tier's ref, for the same reason `publishedState` takes it: this
  // delta says which of a household's declarations canon does NOT hold, and it
  // must ask that of the same canon the focus answers from. Against a stale
  // `mainRef` a mark the settlement published six hours ago is still "added",
  // so the drafts list and the focus disagreed about the same mark — the shape
  // walk #2 read as "the focus says no mark, the shadow says draft".
  const base = blessedRef(repo);
  const ref = draftRefForHousehold(repo, household);
  const mainSha = git(repo, ["rev-parse", `${base}^{commit}`]).trim();
  if (!ref) return {
    household,
    branch: draftBranch(household),
    exists: false,
    main: mainSha,
    draft: null,
    marks: [],
    counts: { added: 0, modified: 0, deleted: 0 },
  };

  // Three-dot: diff from the MERGE-BASE, never tip-to-tip. A two-dot diff
  // reports everything main gained since divergence as deletions the household
  // is "proposing" — the convergence's 172 published marks once rendered as
  // 171 phantom deletion intents this way. The question this function answers
  // is "what has this household changed since it diverged," and that question
  // starts at the merge-base by definition.
  const mergeBase = git(repo, ["merge-base", base, ref]).trim();
  const raw = git(repo, [
    "diff", "--name-status", "--no-renames", "-z", mergeBase, ref, "--", "WORLD/marks",
  ]);
  const parts = raw.split("\0").filter(Boolean);
  const marks = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const status = parts[i];
    const path = parts[i + 1].replace(/\\/g, "/");
    if (!path.endsWith("/mark.md")) continue;
    // A deleted mark's content lives at the merge-base — main's tip may have
    // since changed or deleted the same file for its own reasons.
    const source = status === "D" ? mergeBase : ref;
    const record = parseDeltaRecord(readAtRef(repo, source, path), path);
    marks.push({
      status: status === "A" ? "added" : status === "D" ? "deleted" : "modified",
      path,
      ...record,
    });
  }
  marks.sort((a, b) => a.path.localeCompare(b.path));

  // ── WORLD-FRAME the geometry (the draft overlay, Keemin-ruled 2026-08-22:
  // interiors showing draft marks is a crucial feature) ──────────────────────
  //
  // The FILE speaks the tree's frame: a root-level record's numbers are world
  // numbers; a NESTED record's at/points are offsets from its parent's centre
  // (SCHEMA v3). The overlay needs world numbers, and this door must not fold —
  // so nested records borrow their parent's COMPOSED world centre from
  // published main's own world-state (one cached JSON read), and a record whose
  // frame cannot be resolved that cheaply ships without `at` rather than with a
  // wrong one. Post-2026-08-22 drafts all land at the root (draft-costs-nothing),
  // so the nested arm serves pre-ship drafts only, and shrinks to nothing.
  const ROOT_PREFIX = "WORLD/marks/let-there-be-light/";
  const nested = marks.filter((m) => m.at && m.path.startsWith(ROOT_PREFIX)
    && m.path.slice(ROOT_PREFIX.length).split("/").length > 2);
  if (nested.length) {
    let worldAt = null;
    try {
      const ws = readJsonAtRef(repo, base, "WORLD/world-state.json");
      worldAt = new Map((ws?.marks ?? []).filter((m) => m?.id && m.at).map((m) => [m.id, m.at]));
    } catch { /* no state on main → leave nested records unframed */ }
    for (const m of nested) {
      let framed = null;
      try {
        const parentDirPath = dirname(dirname(m.path)).replace(/\\/g, "/");
        const parentRecord = parseDeltaRecord(readAtRef(repo, m.status === "deleted" ? mergeBase : ref, `${parentDirPath}/mark.md`), `${parentDirPath}/mark.md`);
        const origin = parentRecord?.id ? worldAt?.get(parentRecord.id) : null;
        if (origin) framed = {
          at: { x: m.at.x + origin.x, y: m.at.y + origin.y },
          ...(m.points ? { points: m.points.map((p) => Array.isArray(p)
            ? [Number(p[0]) + origin.x, Number(p[1]) + origin.y]
            : { ...p, x: Number(p.x) + origin.x, y: Number(p.y) + origin.y }) } : {}),
        };
      } catch { /* parent unreadable → unframed */ }
      if (framed) Object.assign(m, framed);
      else { delete m.at; delete m.points; }
    }
  }
  return {
    household,
    branch: draftBranch(household),
    exists: true,
    main: mainSha,
    draft: git(repo, ["rev-parse", `${ref}^{commit}`]).trim(),
    marks,
    counts: {
      added: marks.filter((mark) => mark.status === "added").length,
      modified: marks.filter((mark) => mark.status === "modified").length,
      deleted: marks.filter((mark) => mark.status === "deleted").length,
    },
  };
}
