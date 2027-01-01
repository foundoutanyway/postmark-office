// world-settlement.mjs — THE WORLD EVERYONE READS: THE NEWEST SETTLEMENT,
// MINUS WHAT HAS BEEN OPPOSED (POS-359; Darko's rulings R1, R2, R3, R5, R9, R10
// and R16, docs/2026-10-04/design-notes/world-reads-the-store-rulings.md, as
// AMENDED 10-04: silence publishes everywhere; governance takes away).
//
// ── WHAT IS SERVED ───────────────────────────────────────────────────────────
//
// A settlement is every cleared mark minus every opposed one (R5). The clearing
// seals the cleared half as a snapshot (054/064, POS-357); the opposed half is
// read NOW, from the stance rows in the store, so an opposition takes effect at
// once (R16) and never waits for the next clearing.
//
//   1. WHICH SETTLEMENT. `S<n>` is a `settlements` row, and the row names its
//      snapshot (065 `snapshot_id`). The default is the newest row that names
//      one. The NUMBER is the settlements side's (054's header: "which snapshot
//      is S<n> is the settlements side's"): today the keeper's tag, read in by
//      the office tick; a row per clearing when POS-362 writes the settlement act.
//
//   2. ITS WORLD. `world_snapshot_folds` caches the snapshot's computed World by
//      the snapshot's digest (R1: "built outside it, by the office on first
//      read"). On a miss the office derives it from the snapshot's SOURCES, the
//      one derivation `--verify` runs (src/world-snapshot.mjs § snapshotFoldArgs,
//      Darko's POS-410 ruling): the world's engine at law_sha, the marks in their
//      filing order, the law and terrain at law_sha, the stakes replayed from
//      the town at the ledger position, the households from the register at the
//      seal through the town's own resolver. Then it keeps the result.
//
//   3. ITS WORDS (POS-362; Darko 2026-10-08, option A). The opposed half is a
//      source of the settlement like its marks: the seal records the newest
//      stance act (069 `stance_through`), and the settlement's World is its
//      sources folded WITH the words standing at the seal (§ wordsAtSeal: the
//      acts up to stance_through, on the versions that stood at the seal's
//      window). That World is what `world_snapshot_folds` keeps under the
//      digest (which covers stance_through), what `--verify` re-derives, and
//      what an asked `?settlement=S<n>` serves: its own seal's words only. A
//      snapshot with no stance_through (sealed before 069, back-filled) folds
//      with none, which is what it published.
//
//   4. MINUS THE OPPOSED SINCE. The newest World (no settlement asked) takes the
//      words standing NOW, at once (R16). The absolute vetoes only: the town's opposed
//      word, and a parcel holder's opposed word on a mark over their own ground,
//      each on the mark's CURRENT version (an amendment reopens every word,
//      R14). They are not subtracted here. The settlement's own arguments are
//      folded AGAIN with today's words beside them, so the world's own return path
//      carries them (R10: "so the existing return path carries it"): the
//      subtree, the escrow guard (an opposed mark with open stakes stands until
//      they unwind) and `returned[]`, every one the engine's. The town's words
//      go in as `townWords` (consent.mjs § THE TOWN'S WORD, world#146); a
//      holder's as their parcel's consent word, the field the parcel veto has
//      always read (consent.mjs § the parcel domain). With the same absolute
//      vetoes standing now as at the seal, the served World IS the kept one,
//      byte for byte.
//
// 5. FROM THE CUTOVER ON (Darko, 2026-10-09 10:25 EDT). Items 3 and 4 apply
//    to a settlement numbered at or after TOWN_STANCE_CUTOVER. One below it,
//    or any while it is unset, is served with no stance at all, as git is
//    written from it (town-stance.mjs § stancesCountAt). DECIDED ONCE, AT THE
//    SEAL (072): the snapshot header records the decision (`stances`), and
//    every reader here reads that record and never recomputes it (§ stancesOf).
//
// Market opposition is not a veto (R16) and is not read here: it is
// density-weighted and the settlement's fold applies it (POS-369). A holder's
// welcomed is not read either: what it confers is the settlement's (POS-362),
// not "opposition at once".

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { firstClaimedBySlug, snapshotFoldArgs, withClaimedAt } from "./world-snapshot.mjs";
import { TOWN_CLONES, leaseEntry, ownedRoot, pruneSoon, touchUsed } from "./cache-lifecycle.mjs"; // POS-989: the town clones prune themselves
import { extendsFromMarks, isSited, markClassOf } from "./world-grants.mjs"; // the kind rung: a mark's class in both forms (LOGOS v2, O1)
import { faultLogged, plainReason } from "./fault-words.mjs"; // the office's own words for its own fault (POS-578)
import { groundWelcomes, consentLines, withWelcomes, welcomeInputsKey } from "./ground-welcome.mjs"; // POS-1316: when a ground welcomes a thing
import { resolveTransfers } from "./transfer-context.mjs"; // POS-1316: a transfer's welcome, proved at its event

const bounce = (code, defect, hint) => { const e = new Error(defect); Object.assign(e, { code, defect, hint }); return e; };

// ── which settlement ────────────────────────────────────────────────────────

/** `S95`, `s95` or `95` → 95; absent or empty → null. Anything else refuses: a settlement is never guessed. */
export function settlementNumberOf(value) {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const m = /^S?(\d+)$/i.exec(raw);
  if (!m) throw bounce(422, `"${raw}" names no settlement`, "pass settlement=S<n> (a settlement's number), or leave it out for the newest");
  return Number(m[1]);
}

// The settlement row beside the snapshot it names. `w.*` brings the header
// whole (054/064/065), so a store at any of them answers with what it has.
export const SETTLEMENT_SQL = `
  SELECT w.*, s.number AS settlement, s.tag_sha, s.published_at, s.blessed_at
    FROM settlements s JOIN world_snapshots w ON w.id = s.snapshot_id
   WHERE ($1::int IS NULL OR s.number = $1)
   ORDER BY s.number DESC
   LIMIT 1`;

/**
 * The settlement to serve: `{ header, newest }`, or null when the store holds
 * no settlement that names a snapshot (or `number` is not one). `newest` is the
 * newest settlement NUMBER the store holds at all, so a settlement that has no
 * snapshot yet is said rather than skipped silently.
 */
export async function settlementHeader(p, { number = null } = {}) {
  const { rows: [header] } = await p.query(SETTLEMENT_SQL, [number]);
  if (!header) return null;
  let newest = Number(header.settlement);
  try {
    const { rows: [n] } = await p.query("SELECT max(number) AS n FROM settlements");
    if (n?.n != null) newest = Number(n.n);
  } catch { /* the header above answered from the same table */ }
  return { header, newest };
}

// ── its World ───────────────────────────────────────────────────────────────

/** The cached World of a snapshot digest, as its text, or null. */
export async function cachedFoldText(p, digest) {
  const { rows: [r] } = await p.query("SELECT state FROM world_snapshot_folds WHERE digest = $1", [digest]);
  return r?.state ?? null;
}

/** Keep a World under its digest. A digest's World never changes, so a second writer's row is the same row. */
export async function keepFold(p, digest, text) {
  await p.query("INSERT INTO world_snapshot_folds (digest, state) VALUES ($1, $2) ON CONFLICT (digest) DO NOTHING", [digest, text]);
}

/** The cache's bytes: the fold as its file is written (marks-fold.mjs writes JSON.stringify(state, null, 2)). */
export const foldText = (state) => JSON.stringify(state, null, 2) + "\n";

// THE TOWN AT THE LEDGER POSITION. The register's households and the replayed
// stakes read the town's own code and files at the snapshot's town_sha
// (world-snapshot.mjs § householdsAt, § stakesAt), so the office needs a
// checkout AT that sha. It is a clone of its own, sparse to the four kinds of
// file those reads open (snapshot-backfill.mjs § TOWN_PATHS, which the S93
// test proved complete), one directory per sha and never moved between shas.
// The clone it is made from is read, never checked out or written.
//
// SMALL, FROM EITHER KIND OF CLONE (POS-1957). The office's own clone is full:
// the copy borrows its objects (`--shared`) and holds nothing. The clearing's
// is SHALLOW (deploy/world2-refresh-clone.sh town, --depth 1), and git shares
// nothing from a shallow clone: it copied the whole town, half a gigabyte a
// settlement, and said nothing. From that one the copy takes the one commit and
// the files it opens (§ oneCommitOf), and borrows nothing, so nothing done to
// the clearing's clone afterwards can reach it. It stays shallow on purpose:
// WHICH TOWN ENGINE RUNS is asked of the copy's history (town-tool.mjs §
// ancestorOfPin), and the clearing's copies have never been able to say.
const TOWN_PATHS = ["/tools/", "/ECONOMY-DIALS.json", "/WHITE_PAGES/stamp-ledger.md", "/WHITE_PAGES/*/ADDRESS.md"];
const TOWN_ROOT = join(tmpdir(), "postmark-settlement-town");
const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "core.autocrlf=false", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const townShaOk = (sha) => {
  if (!/^[0-9a-f]{40}$/.test(String(sha ?? ""))) throw new Error(`the snapshot names no town sha to read the ledger at (${sha ?? "none"})`);
};

const checkOut = (dir, sha) => { git(dir, "sparse-checkout", "set", "--no-cone", ...TOWN_PATHS); git(dir, "checkout", "-q", "--detach", sha); };

/**
 * ONE COMMIT OF A SHALLOW CLONE, and only the files the reads open: the commit and its folders are fetched without any file
 * (`--filter=blob:none`), and the checkout then asks for the ones it writes. The clone need not serve either by its own
 * settings: this copy names the upload-pack that does, so nothing is written in the clone. A commit the clone does not hold is refused.
 *
 * THEN IT IS CUT OFF FROM THE CLONE, before anyone is handed it. Git lets a copy taken this way fetch whatever it lacks, whenever it is asked
 * about it, and the pins' commit is one it lacks (§ ancestorOfPin): if the clone ever stood at that commit, each fetch starts
 * another inside itself without end, and if one of them fails the answer is "reviewed" where it was "can't tell". With no source named, git
 * says at once that it can't tell.
 */
function oneCommitOf(townClone, sha, dir) {
  mkdirSync(dir);
  git(dir, "init", "-q");
  for (const [k, v] of [["core.autocrlf", "false"], ["core.longpaths", "true"], ["gc.auto", "0"], ["maintenance.auto", "false"], ["remote.origin.url", pathToFileURL(resolve(townClone)).href],
    ["remote.origin.uploadpack", "git -c uploadpack.allowFilter=true -c uploadpack.allowAnySHA1InWant=true upload-pack"]]) git(dir, "config", k, v);
  git(dir, "fetch", "-q", "--no-tags", "--depth", "1", "--filter=blob:none", "origin", sha);
  checkOut(dir, sha);
  git(dir, "config", "--remove-section", "remote.origin");
  try { git(dir, "config", "--unset-all", "extensions.partialClone"); } catch (e) { if (e.status !== 5) throw e; }   // 5: this git wrote none
}

// THE CACHE PRUNES ITSELF (POS-989). One clone per settlement sha grew by about 0.35 G a settlement and nothing removed one
// (7.3 G by 2026-11-10); a clone is disposable, its name is its key, so a stale unused one is removed whole and rebuilt on the
// next ask (cache-lifecycle.mjs: seven days since last use, never one under a live lease). `townAtSha` is the UNSCOPED form: it
// returns the path and refreshes the clone's use stamp, and a caller that reads across awaits uses `openTownAtSha` /
// `withTownAtSha`, which hold a lease on the clone until the reads are done.
export function townAtSha(townClone, sha, root = TOWN_ROOT, { small = oneCommitOf } = {}) {
  townShaOk(sha);
  // THE PRUNABLE AREA IS A VERSIONED SUBFOLDER OF THE EXISTING ROOT (`<root>/lease-v1/<sha>`, POS-989 lead review of d995401f):
  // an older helper reads `<root>/<sha>` with no lease, so those clones are never read, copied or pruned by this code.
  const owned = ownedRoot(root);
  const dir = join(owned, sha);
  if (existsSync(join(dir, ".git"))) { touchUsed(owned, sha); return dir; }
  mkdirSync(owned, { recursive: true });
  const tmp = `${dir}.tmp-${process.pid}-${Date.now()}`;
  try {
    let made = false;
    if (git(townClone, "rev-parse", "--is-shallow-repository") === "true") {
      try { small(townClone, sha, tmp); made = true; }
      catch (e) {
        console.error(`[world-settlement] the town at ${sha.slice(0, 12)}: ${townClone} is a shallow clone, which git can't share from, and one commit of it could not be taken, so it is copied whole (about the size of the town): ${String(e?.stderr || e?.message || e).trim().slice(0, 300)}`);
        rmSync(tmp, { recursive: true, force: true });
      }
    }
    if (!made) {
      execFileSync("git", ["-c", "core.autocrlf=false", "-c", "core.longpaths=true", "clone", "-q", "--shared", "--no-checkout", townClone, tmp], { stdio: ["ignore", "pipe", "pipe"] });
      checkOut(tmp, sha);
    }
    try { renameSync(tmp, dir); } catch (e) { if (!existsSync(join(dir, ".git"))) throw e; }   // another worker got there first
  } finally {
    if (existsSync(tmp)) rmSync(tmp, { recursive: true, force: true });
  }
  touchUsed(owned, sha);
  void pruneSoon(owned, TOWN_CLONES);   // a new clone is the growth event: prune the stale ones, in the background
  return dir;
}

/** The town at a sha, LEASED: `{ dir, release }`. The lease is taken before the first read and kept until `release()`, so a pruner in any process leaves it. */
export function openTownAtSha(townClone, sha, root = TOWN_ROOT) {
  townShaOk(sha);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const dir = townAtSha(townClone, sha, root);
    const release = leaseEntry(ownedRoot(root), sha, TOWN_CLONES);
    if (release) return { dir, release };   // null: it was removed or claimed between the two steps; ask again, which rebuilds it
  }
  throw new Error(`the town at ${sha} could not be held: it kept being removed while it was asked for`);
}

/** Run `fn(dir)` with the town at `sha` leased for the whole call, awaited reads included. */
export async function withTownAtSha(townClone, sha, fn, root = TOWN_ROOT) {
  const { dir, release } = openTownAtSha(townClone, sha, root);
  try { return await fn(dir); } finally { release(); }
}

/**
 * THE ENGINE AT A LAW, PINNED (POS-1078 /c, Darko 2026-11-30: "Pin it, and the World waits"): `{ engine, consent }`, the
 * World's marks-fold.mjs and consent.mjs at <lawSha>, under the World pins' at rule (src/world-tool.mjs). A law inside the
 * pins' history folds with its own code, held to git's blobs at that sha, exactly as before; a later law folds with the
 * pinned copy when its closure is byte-equal (the same bytes, the same fold); one whose closure differs THROWS
 * WorldPinMismatch, so the fold that needed it stops by name. Never a changed result. `consent` is null for a law with no
 * consent.mjs (folded as before), never for a pin stop. The settlement's fold, the snapshot's verify
 * (world2/tools/world-snapshot.mjs) and the backfill (world2/tools/snapshot-backfill.mjs) all read the engine here.
 */
export async function lawEngineAt(worldRepo, lawSha) {
  const { materializeAtRef } = await import("./world-branches.mjs");
  const { importWorldToolAt, isWorldPinStop } = await import("./world-tool.mjs");
  const tools = materializeAtRef(worldRepo, lawSha, "tools");
  const engine = await importWorldToolAt(tools, lawSha, "marks-fold.mjs", { gitRepo: worldRepo });
  let consent = null;
  try { consent = await importWorldToolAt(tools, lawSha, "consent.mjs", { gitRepo: worldRepo }); }
  catch (e) { if (isWorldPinStop(e)) throw e; consent = null; }
  return { engine, consent };
}

/**
 * Everything a settlement's fold reads, from its sources: the engine at
 * law_sha and `fold`'s arguments. Kept in memory per digest (a few), so a new
 * opposition re-folds without re-reading the sources.
 */
const ARGS = new Map();
export async function settlementFoldInputs(p, header, repos) {
  return ARGS.get(header.digest) ?? makeOnce(`inputs|${header.digest}`, () => readFoldInputs(p, header, repos));
}
async function readFoldInputs(p, header, { worldRepo, townRepo }) {
  if (!header.law_sha) throw new Error(`snapshot ${header.id} names no law sha, so there is no engine to fold it with`);
  const { filingAt } = await import("./world-filing-order.mjs");
  const { engine, consent } = await lawEngineAt(worldRepo, header.law_sha);
  // The town is read where the register needs it: the households at the seal
  // come from the register rows through the town's own resolver at the ledger
  // position, and the stakes are replayed from that same checkout. A snapshot
  // with no register (sealed before 064, or back-filled from a tag whose town had
  // none) folds from the store's escrow at town_sha and the printed roster at
  // law_sha, as `--verify` does without --town-repo. Which one a World came
  // from is read off its header (`register_digest`), never guessed.
  // The clone is LEASED for the reads (they are awaited): a pruner in any process leaves it until they are done (POS-989).
  const foldArgs = (town) => snapshotFoldArgs(p, header, { townRepo: town, filing: filingAt(worldRepo, header.law_sha) });
  const { args, stakesSource, householdsSource } = townRepo && header.register_digest
    ? await withTownAtSha(townRepo, header.town_sha, foldArgs)
    : await foldArgs(null);
  const inputs = {
    fold: engine.fold, args, stakesSource, householdsSource,
    // the things some ground's own consent map welcomes: a spoken neutral can remove only these (or a transfer's welcome), so it is the only
    // neutral a World's cache key must carry (src/ground-welcome.mjs § welcomeInputsKey)
    authoredWelcomed: new Set((args.marks ?? []).flatMap((m) => (m?.consent && typeof m.consent === "object" && !Array.isArray(m.consent)
      ? Object.entries(m.consent).filter(([, w]) => w === "welcomed").map(([thing]) => thing) : []))),
    // world#146: an engine that knows the town's words exports them. An older
    // one folds `townWords` as nothing, and the answer says so.
    townWordsRead: consent ? consent.TOWN_WORDS instanceof Set : false,
    // world#166: an engine that orders parcels by their FIRST claim exports the
    // field it reads. An older one orders by the restamped date, so a limit it
    // finds may be the wrong parcel, and the settlement does not apply it.
    claimOrderRead: typeof engine.CLAIMED_AT_FIELD === "string",
    // Ruling B (Darko, 2026-10-09; world consent.mjs § A STANCE RETURN TAKES THE
    // OPPOSED MARK ALONE): an engine that carries it says so. An older one
    // returns a stance-opposed mark with its whole subtree, and the answer says so.
    returnsAloneRead: consent ? consent.STANCE_RETURNS_ALONE === true : false,
  };
  ARGS.set(header.digest, inputs);
  if (ARGS.size > 3) ARGS.delete(ARGS.keys().next().value);
  return inputs;
}

/** One fold over a fresh copy of the arguments: the engine stamps its working fields onto the records it is handed. */
export const foldOver = (inputs, extra = {}) => inputs.fold({ ...structuredClone(inputs.args), ...extra });

/**
 * THE PLAIN WORLD, KEPT UNTIL THE NEXT SETTLEMENT (POS-2196): the newest settlement folded with nobody's words, which every view of it starts
 * from (§ foldWithWords reads the limits, the parcels and the households off it). No stance moves it, and it was made anew for each one.
 * It is kept under the inputs object it was folded from, never under a name: those inputs are one digest's (ARGS), and the digest covers the
 * marks, the law, the town, the World and the register, so a new settlement or a new law brings other inputs and another plain World. Pins and
 * releases change only with a new process, which starts with nothing. One is held, and it is read, never written.
 */
const PLAIN = { inputs: null, state: null };
function plainWorldOf(inputs) {
  if (PLAIN.inputs !== inputs) Object.assign(PLAIN, { state: foldOver(inputs), inputs });
  return PLAIN.state;
}

/** One making per name at a time: whoever asks for it meanwhile waits for that one (POS-2196). Nothing is kept here, a failure neither. */
const MAKING = new Map();
function makeOnce(name, make) {
  if (!MAKING.has(name)) MAKING.set(name, make().finally(() => MAKING.delete(name)));
  return MAKING.get(name);
}

/** Lets what waits in this thread go on, between two folds that each hold it for seconds (POS-2196). A moment of the clock and not
 *  setImmediate, which comes back before the store's answers that arrived meanwhile are read. */
const breath = () => new Promise((resolve) => setTimeout(resolve, 10));

// ── the opposed, now ────────────────────────────────────────────────────────

/**
 * THE PARCEL HOLDERS' OPPOSED WORDS, AS THEIR PARCELS' CONSENT WORDS. PURE.
 *
 * `opposed` is `[{ by, on }]`: a resident's standing opposed word on a mark's
 * current version. A word belongs to the speaker's HOUSEHOLD (POS-361, Q6: one
 * word per household), so it is written onto every parcel that household holds,
 * as `consent: { <on>: "opposed" }`, the field the engine's parcel veto reads.
 * Which of those parcels the mark actually stands on, and whether the mark is
 * the household's own, are the ENGINE's questions (consent.mjs: "a word with no
 * ground under it", "a household does not consent to itself"); nothing here
 * answers them a second time.
 *
 * `parcels` is the cached fold's `parcels` ({ id, household }); `householdOf`
 * maps a handle to its household key (the fold's own `households` map).
 * Returns the marks, with each changed parcel record copied, never edited.
 */
export function withHolderWords(marks, opposed, { parcels = [], householdOf = (h) => h } = {}) {
  if (!opposed?.length) return marks;
  const words = new Map();        // parcel id -> { target: "opposed" }
  for (const { by, on } of opposed) {
    const hh = householdOf(by);
    for (const p of parcels) {
      if (!p?.id || householdOf(p.household) !== hh) continue;
      if (!words.has(p.id)) words.set(p.id, {});
      words.get(p.id)[on] = "opposed";
    }
  }
  if (!words.size) return marks;
  return marks.map((m) => {
    const w = words.get(m?.id);
    if (!w) return m;
    const prior = m.consent && typeof m.consent === "object" && !Array.isArray(m.consent) ? m.consent : {};
    return { ...m, consent: { ...prior, ...w } };
  });
}

/**
 * The words standing NOW that take a mark down at once: `{ townWords, holderOpposed }`,
 * or `{ unread }` when the record or the versions could not be read. PURE over
 * its inputs: `rows` are the stance rows (world-stance.mjs § stanceRows),
 * `versions` the marks' versions (town-stance.mjs § readVersions).
 */
export async function vetoesFrom(rows, versions, { transfers = null } = {}) {
  const { townWordsOf, TOWN_SPEAKER, AS_TOWN } = await import("./town-stance.mjs");
  const { standingStances } = await import("./world-stance.mjs");
  const townWords = townWordsOf(rows, { versions });
  const words = standingStances(rows, { versions, detail: true });
  const holderOpposed = words
    .filter((w) => w.stance === "opposed" && !(w.by === TOWN_SPEAKER && w.as === AS_TOWN))
    .map((w) => ({ by: w.by, on: w.on }))
    .sort((a, b) => (a.on === b.on ? (a.by < b.by ? -1 : 1) : a.on < b.on ? -1 : 1));
  // the ground's welcome reads the same words and the transfers the record proves (src/ground-welcome.mjs, src/transfer-context.mjs). The
  // transfers are resolved ONCE, by the loader, and carried: no reader folds the hold record a second time to learn them.
  return { townWords, holderOpposed, words, transfers, versions, welcomesApply: true };
}

/**
 * THE RECORD'S HOLD ACTS AND OWNER WORDS as the ownership fold's events, up to `through` (an act id) when given: what a welcome by transfer
 * is derived from (POS-1316). `acts` are the stance acts already read. A store that cannot answer throws, and the caller says so: a
 * settlement is never built from a hold record it could not read.
 */
export async function ownerEventsOf(p, acts, { through = null } = {}) {
  const upTo = (r) => through == null || Number(r.seq ?? r.id) <= Number(through);
  // A TRANSFER NEEDS AN OWNER'S WELCOMED answering a take or set-down: with none among these acts there is no transfer to find, and the
  // whole hold record is not read for it (POS-1316 F: keep the read honest)
  if (!acts.filter(upTo).some((a) => a?.payload?.stance === "welcomed" && a?.payload?.answers)) return [];
  const { pgHoldingRows } = await import("../world2/tools/guard-reads.mjs");
  const { ownershipEvents } = await import("./ownership.mjs");
  const holding = await pgHoldingRows(p, {});
  return ownershipEvents(holding.filter(upTo), acts.filter(upTo));
}

// ── the settlement's own words: those standing at its seal (POS-362) ────────

/** The stance acts up to a seal's `stance_through`, in the shape `STANCE_ACTS_SQL` reads. */
export const STANCE_ACTS_THROUGH_SQL =
  "SELECT id, at, crossing, actor, action, object, at_anchor, at_dx, at_dy, witnesses, class, payload, effect, household"
  + " FROM acts WHERE class = 'stance' AND id <= $1 ORDER BY id";

const atMs = (t) => (t instanceof Date ? t.getTime() : Date.parse(String(t ?? "")));

/**
 * THE WORDS A SETTLEMENT WAS SEALED WITH: `{ townWords, holderOpposed, words,
 * through, versions }`, the shape `vetoesFrom` gives for the words standing now,
 * so the one fold (§ foldWithWords) takes either. The acts are the store's
 * stance acts up to the header's `stance_through` (and the drained 1.0
 * photographs written by the seal's instant); each word counts only on the
 * version that stood at the seal's instant (town-stance.mjs §
 * readVersionsAtSeal), so an amendment cleared after the seal cannot reach back
 * into it. No stance_through: no word was read at this seal, and the settlement
 * has none. Throws when the record cannot be read: a settlement is never built
 * without its words.
 */
export async function wordsAtSeal(p, header, { worldRepo } = {}) {
  if (header?.stance_through == null) return { townWords: new Map(), holderOpposed: [], words: [], transfers: null, welcomesApply: false, through: null, versions: null };
  const { stanceRows } = await import("./world-stance.mjs");
  const { readVersionsAtSeal } = await import("./town-stance.mjs");
  const { rows: acts } = await p.query(STANCE_ACTS_THROUGH_SQL, [header.stance_through]);
  const sealedAt = atMs(header.taken_at);
  const rows = (await stanceRows({ acts, worldClone: worldRepo }))
    .filter((r) => r.register || !(atMs(r.written_at) > sealedAt));
  // A SEAL'S WELCOMES ARE ITS RECORDED FOLD SEMANTICS (POS-1316; Wright's settlement, part C). The seal's own stance decision says whether
  // the World it published was folded with ground welcomes (`welcomes: true`, part of the digest). A seal sealed before that recorded
  // none, so its World is what it published: no spoken welcome and no transfer reaches it, and it re-derives to the same bytes. The live
  // read is not a seal and carries no such cutoff (§ vetoesNow).
  const welcomesApply = stancesOf(header).welcomes === true;
  // a transfer's welcome is derived from the hold acts and owner words up to the seal, resolved against the World in force at each word
  const transfers = welcomesApply ? await resolveTransfers(p, await ownerEventsOf(p, acts, { through: header.stance_through })) : null;
  const read = await readVersionsAtSeal([...rows.map((r) => r.object), ...(transfers ? [...transfers.proved.keys()] : [])], {
    query: async (sql, args) => ({ rows: (await p.query(sql, args)).rows }), at: header.taken_at,
  });
  if (read.unreachable) throw new Error(`the versions at snapshot ${header.id}'s seal could not be read: ${read.unreachable}`);
  return { ...(await vetoesFrom(rows, read.versions, { transfers })), welcomesApply, through: String(header.stance_through), versions: read.versions };
}

const opposedTownOf = (words) => [...(words?.townWords ?? new Map())].filter(([, w]) => w === "opposed").map(([id]) => id);

/** The sentence for a World whose engine predates ruling B (§ stanceReturnsWhole). */
export const wholeSentence = (header, marks) =>
  `the engine at law ${String(header.law_sha).slice(0, 12)} predates ruling B (a stance return takes the opposed mark alone), so ${marks.join(", ")} left with the marks standing in them`;

/** The absolute vetoes among a set of words, as `meta.opposed` names them; null when there are none. */
export function vetoesOf(words) {
  const town = opposedTownOf(words);
  const holders = words?.holderOpposed ?? [];
  return town.length || holders.length ? { town, holders } : null;
}

// ── the limits, applied by the settlement (POS-364; R11 as amended 10-04) ────
//
// "The office accepts every physically legal act. It does not refuse on
// governance grounds (limits, caps, 'you already have one'). The settlement
// applies limits in chronological order of the acts. The first N welcomed
// stand; the rest are opposed, citing the limit." The doors and the clearing no
// longer refuse a parcel over a limit (AUDIT G1–G5); the world's fold already
// decides who is over one, in claim order (marks-fold § admissibility,
// `parcelsInClaimOrder`), and says so in `errors`. Each such error becomes the
// town's opposition on that mark, citing the law mark the fold's own sentence
// names, so the mark leaves through the engine's return path with its subtree,
// and a staked one stands until its stakes unwind (R10), exactly as any
// opposition does. It is a tested rule in R12's sense: the fold is the test.

/** The limits the settlement applies, each by the law mark it cites and the fold's sentence for it. */
export const LIMITS = Object.freeze([
  Object.freeze({ law: "the-town/one-per-resident", sentence: (e) => e.includes("the-town/one-per-resident") }),
  Object.freeze({ law: "the-town/claim-cap", sentence: (e) => e.startsWith("parcel claim capped") }),
]);

/**
 * The marks a fold finds over a limit: `[{ mark, law, error }]`, in the fold's
 * own order (claim order), from its `errors`. PURE. Any other error is not a
 * limit and is not read here.
 */
export function limitOppositions(state) {
  const out = [];
  for (const e of state?.errors ?? []) {
    const text = String(e?.error ?? "");
    const limit = LIMITS.find((l) => l.sentence(text));
    if (limit && e?.mark) out.push({ mark: String(e.mark), law: limit.law, error: text });
  }
  return out;
}

/**
 * A settlement's sources folded WITH a set of words and the limits:
 * `{ state, vetoes }`, the one fold both the seal's words and today's go
 * through. With no absolute veto among the words and nothing over a limit it is
 * the cleared fold itself. Otherwise the arguments are folded again with the
 * town's words (and each limit, as the town's opposition citing its law) as
 * `townWords` (world#146), and each holder's opposed word on their parcels'
 * `consent:` maps, so the subtree, the escrow guard and `returned[]` are the
 * engine's (R10). Who is over a limit, and the parcels and households a
 * holder's word is written through, are read from the CLEARED fold, never from
 * a fold some other word already took a parcel out of. `cleared` is that fold
 * when the caller already holds it. `vetoes.town_unread` names the town's
 * opposed marks (limits included) an engine older than world#146 could not carry.
 *
 * A STANCE RETURN TAKES THE OPPOSED MARK ALONE; A LAW RETURN TAKES ITS SUBTREE
 * (Darko's ruling B, 2026-10-09). The two are told apart for the engine: each
 * limit goes in as the town's word AND in `townLaws` (mark → the law it cites),
 * and an engine with ruling B returns those with their subtree, as before, and
 * every other opposition alone, its positioned children reparented. An engine
 * older than ruling B ignores `townLaws` and returns every opposition with its
 * subtree; `vetoes.stance_returns_whole` names the stance returns it did that to.
 */
export function foldWithWords(inputs, words, cleared = null) {
  const base = cleared ?? foldOver(inputs);
  // THE LIMITS NEED BOTH: the town's word to carry them (world#146) and the
  // first-claim order to find the right parcel (world#166). Without the second,
  // an amended parcel sorts last and the limit would oppose it in place of the
  // one claimed after it (Wright's review of #441), so nothing is applied, and
  // the answer names what was found and not applied.
  const found = limitOppositions(base);
  const limitsApply = !!(inputs.townWordsRead && inputs.claimOrderRead);
  const rules = limitsApply ? found : [];
  const v = vetoesOf(words);
  const notApplied = !limitsApply && found.length
    ? { limits_unread: found.map(({ mark, law }) => ({ mark, law })) } : {};
  const hh = base.households ?? {};
  // A GROUND'S WELCOME (POS-1316): the spoken words and the transfers' seeds, read against the ground the cleared fold stands each
  // thing on, written onto that ground's consent map (src/ground-welcome.mjs). Opposition above is the other half of the same wire.
  // A seal sealed before it recorded welcomes folds without any (`welcomesApply: false`, § wordsAtSeal): what it published, byte for byte.
  const welcomeLines = words?.welcomesApply === false ? new Map()
    : consentLines(groundWelcomes({ words: words?.words ?? [], transfers: words?.transfers?.proved ?? null, houseOf: (h) => hh[h] ?? h, versions: words?.versions ?? null }), base);
  if (!v && !rules.length && !welcomeLines.size) return { state: base, vetoes: found.length && !limitsApply ? { town: [], holders: [], ...notApplied } : null };
  const holders = v?.holders ?? [];
  const townWords = new Map(words?.townWords ?? []);
  for (const r of rules) townWords.set(r.mark, "opposed");
  const state = foldOver(inputs, {
    marks: withWelcomes(withHolderWords(structuredClone(inputs.args.marks), holders, { parcels: base.parcels ?? [], householdOf: (h) => hh[h] ?? h }), welcomeLines),
    ...(inputs.townWordsRead ? { townWords } : {}),
    ...(inputs.townWordsRead && rules.length ? { townLaws: new Map(rules.map((r) => [r.mark, r.law])) } : {}),
  });
  if (rules.length && inputs.townWordsRead) {
    // The limit is the answer for these marks now: each return cites its law,
    // and the fold's admissibility error for it is answered by that return.
    const byMark = new Map(rules.map((r) => [r.mark, r]));
    state.returned = (state.returned ?? []).map((x) => (byMark.has(x.mark) ? { ...x, law: byMark.get(x.mark).law, limit: byMark.get(x.mark).error } : x));
    state.errors = (state.errors ?? []).filter((e) => !byMark.has(String(e?.mark)));
  }
  const town = v?.town ?? [];
  const carriedNot = [...town, ...rules.map((r) => r.mark)];
  // a World folded with welcomes alone has no veto: its `vetoes` stays what it was, and the welcomes are said beside it
  const welcomed = [...welcomeLines].flatMap(([ground, lines]) => Object.keys(lines).filter((thing) => lines[thing] === "welcomed").map((thing) => ({ ground, thing }))).sort((a, b) => (a.thing < b.thing ? -1 : 1));
  if (!v && !rules.length) return { state, vetoes: found.length && !limitsApply ? { town: [], holders: [], ...notApplied } : null, welcomed };
  return {
    ...(welcomed.length ? { welcomed } : {}),
    state,
    vetoes: {
      town, holders,
      ...(rules.length ? { limits: rules.map(({ mark, law }) => ({ mark, law })) } : {}),
      ...(inputs.townWordsRead || !carriedNot.length ? {} : { town_unread: carriedNot }),
      ...stanceReturnsWhole(inputs, state),
      ...notApplied,
    },
  };
}

/**
 * `{ stance_returns_whole: [mark] }` when the engine predates ruling B and
 * returned a stance-opposed mark (not a limit's, which cites `law`) with a
 * positioned mark under it, which ruling B would have left standing; `{}`
 * otherwise. PURE over the fold's arguments and its World.
 */
export function stanceReturnsWhole(inputs, state) {
  if (inputs?.returnsAloneRead) return {};
  const marks = inputs?.args?.marks ?? [];
  const lineage = extendsFromMarks(marks); // sited in either form (LOGOS v2, O1), by the fold's own class nodes
  const positioned = new Set(marks.filter((m) => isSited(m, lineage) && m.at).map((m) => String(m.id)));
  const whole = (state?.returned ?? [])
    .filter((r) => r?.state === "returned" && !r.law && (r.subtree ?? []).some((s) => positioned.has(String(s))))
    .map((r) => r.mark);
  return whole.length ? { stance_returns_whole: whole } : {};
}

/**
 * WHAT A SETTLEMENT TAKES AWAY, as the git write-down needs it (POS-364): the
 * marks its World returns (`state: "returned"`, each with the subtree the engine
 * named), folded from the snapshot's sources with the words standing at its seal
 * and the limits. A word's return whose stakes have not unwound
 * (`pending-escrow`) still stands, so it is not taken away here.
 *
 * A PARCEL OVER A LIMIT IS ALWAYS TAKEN AWAY FROM GIT, staked or not, applied or
 * not (Wright's review of #441). The world's sweep folds the tree with the same
 * admissibility, and a parcel it finds over a limit quarantines its household's
 * whole sketchbook: one refusal holding every mark of that household. So a
 * limit's return (it cites `law`) leaves with its subtree whatever its escrow
 * state, and a limit the engine found and could not apply (an engine older than
 * the first-claim order) leaves too. `{ slugs, vetoes }`. Throws when the
 * settlement cannot be folded; the caller withholds the clearing's forecast instead.
 *
 * A TOWN RETURN LEAVES GIT ONLY WITH ITS STAMPS HOME (POS-1138; Darko
 * 2026-11-18: "Back to each staker", "Town-authored return"). A town stance
 * return takes its mark and subtree away only when the live ledger holds no
 * open stamps on any of them (src/town-return.mjs § the gate). With
 * `townReturns.write` (the crossing that removes them) the town's return is
 * written first, under this settlement's `S<n>`, then the ledger is read; a
 * return that did not land leaves the mark standing for the next settlement.
 * Without it nothing is written and the gate alone decides. `town_returns`
 * says what was returned, what waits and why.
 */
export async function settlementTakesAway(p, header, { worldRepo, townRepo = null, townReturns = null, decide = false }) {
  const inputs = await settlementFoldInputs(p, header, { worldRepo, townRepo });
  // R14: BEFORE THE CUTOVER, EVERYTHING COUNTS AS RATIFIED, AND THE CUTOVER IS
  // A SETTLEMENT NUMBER (Darko, 2026-10-09 10:25 EDT, the conservative
  // cutover). A settlement numbered below TOWN_STANCE_CUTOVER takes no mark out
  // of git for a stance; from it on, every opposition standing at its seal
  // counts. The seal decided which, and the header records it (072, § stancesOf):
  // this reads the record, so re-running a sealed settlement's write-down gives
  // the same git forever, whatever the variable or the settlements table says
  // now. With no stance counted, the words are not read at all: the fold is the
  // cleared one plus the LIMITS, which are the clearing's and the settlement's
  // whatever the cutover (R11).
  const gate = stancesOf(header);
  const stancesCount = gate.counts;
  const words = stancesCount ? await wordsAtSeal(p, header, { worldRepo }) : NO_WORDS;
  const cleared = foldOver(inputs);
  const { state, vetoes } = foldWithWords(inputs, words, cleared);
  // `decide` (POS-1025/d, "Save first, then pay"): the clearing asks BEFORE its seal, and saves the answer. Every town return the
  // engine names is then part of the decided removal, with its targets handed back for the settlement crossing to pay; nothing is
  // written or read of the ledger here. The gate is asked after the payment, and a return it holds blocks the seal (Wright
  // 2026-11-22 03:26Z), never changes this removal.
  const town = decide ? null : await townReturnsAt(header, gate, state, { townRepo, townReturns });
  const waiting = new Set((town?.held ?? []).map((h) => h.mark));
  const slugs = new Set();
  const limitParcels = [];
  // WHAT LEAVES WITH A RETURN IS THE ENGINE'S `subtree` (Darko's ruling B,
  // 2026-10-09). A stance return takes the opposed mark alone: its `subtree` is
  // only the mark continued (its names and predicates, which have no place of
  // their own, and in git without it would name a parent that is not there),
  // and every positioned child stays in git where it stands, named in `stays`.
  // A law return takes its subtree as before. An engine older than ruling B
  // names every child in `subtree`; git then agrees with the World it served
  // (`stance_returns_whole` says so), never with a fold this office did not run.
  for (const r of state.returned ?? []) {
    if (r?.state !== "returned" && !r?.law) continue;
    if (waiting.has(String(r.mark))) continue;          // its stamps are not home yet: it stands (POS-1138)
    slugs.add(String(r.mark));
    for (const s of r.subtree ?? []) slugs.add(String(s));
    if (r.law) limitParcels.push(String(r.mark));
  }
  for (const l of vetoes?.limits_unread ?? []) { slugs.add(String(l.mark)); limitParcels.push(String(l.mark)); }
  // A limit parcel's OWN household's marks on its ground go with it. The engine
  // never admitted the plot as ground, so they are not its subtree there, and in
  // git without their parcel the sweep's admitDelta would quarantine the house.
  // Another household's marks on it are Darko's open question (B), left alone.
  const hh = cleared.households ?? {};
  const rows = (cleared.marks ?? []).map((m) => ({ slug: m.id, household: hh[m.by] ?? m.by, at: m.at, extent: m.extent, parent: m.parent ?? null }));
  for (const sl of ownGroundOf(limitParcels, rows)) slugs.add(sl);
  return {
    slugs, vetoes,
    stances: gate.recorded,
    ...(stancesCount ? {} : { stances_not_counted: `${gate.why}, so no stance takes one out of git` }),
    ...(vetoes?.stance_returns_whole ? { stance_returns_whole: wholeSentence(header, vetoes.stance_returns_whole) } : {}),
    ...(town ? { town_returns: town } : {}),
    ...(decide ? { town_targets: (await import("./town-return.mjs")).townReturnTargets(state), limit_parcels: [...new Set(limitParcels)].sort() } : {}),
  };
}

/**
 * THE TOWN'S RETURNS AT A SETTLEMENT (POS-1138): null when there is nothing to
 * return and nothing to write; otherwise src/town-return.mjs § settleTownReturns
 * over this World's town returns.
 *
 * THE REMOVAL AND ITS DATE ARE THE SEAL'S, never a receipt's (review of Town
 * #4796, B2/B3): `S<n>` is the number this snapshot was sealed as (its
 * settlements row, else the seal's recorded reading of itself), and the line's
 * date is the seal's day in town time. A snapshot that names neither writes
 * nothing (`unnamed` says so); the gate still reads.
 */
async function townReturnsAt(header, gate, state, { townRepo, townReturns }) {
  const { townReturnTargets, settleTownReturns, removalOf, townDate } = await import("./town-return.mjs");
  const targets = townReturnTargets(state);
  if (!targets.length) return null;
  const write = townReturns?.write ?? null;
  const number = header?.settlement ?? gate.recorded?.settlement_inferred ?? null;
  const removal = number == null ? null : removalOf(number);
  const date = header?.taken_at ? townDate(new Date(header.taken_at)) : null;
  const named = removal && date;
  // The snapshot's stakes never decide what leaves (reviews of #1143, F1/F2):
  // the live ledger, or this run's own successful write, or nothing leaves.
  const settled = await settleTownReturns({
    targets, removal, date, townClone: townRepo, write: named ? write : null,
  });
  return {
    ...settled,
    ...(townReturns?.why ? { not_written: townReturns.why } : {}),
    ...(write && !named ? { unnamed: `snapshot ${header?.id ?? "?"} names no settlement number or seal time, so no return could name its removal and nothing was written` } : {}),
  };
}

/**
 * THE SEAL'S DECISION (072; Wright, 2026-10-09: decide once, at the seal). The
 * clearing job asks this just before it seals and hands the answer to the seal,
 * which records it on the header: `{ counted, cutover, settlement_inferred, how }`.
 * Since 095 the seal allocates its own number (world-snapshot-seal.mjs §
 * NEXT_SETTLEMENT_SQL) and hands it in as `number`: the decision is made at
 * that number, `how: "sealed"`. Without one (a store before 095), the snapshot
 * being sealed has no settlements row yet, so its number is the settlement this
 * crossing makes (§ settlementNumberAt: the store's newest plus one, `how:
 * "inferred"`). The only caller is the seal; every reader reads the record (§
 * stancesOf). A malformed cutover throws: the seal never guesses it.
 */
export async function stancesAtSeal(p, { env = process.env, header = { id: null }, number = null } = {}) {
  const { stancesCountAt } = await import("./town-stance.mjs");
  const at = number != null ? { number: Number(number), sealed: true } : await settlementNumberAt(p, header);
  const gate = stancesCountAt(at.number, env);
  // `welcomes: true` is the seal recording what this code folds with: a ground's welcome, spoken or by a proved transfer (POS-1316). It is
  // part of the digest (world-snapshot.mjs § stancesPart), so a seal sealed without it keeps the identity, and the World, it had.
  return { counted: gate.counts, cutover: gate.cutover == null ? null : `S${gate.cutover}`, settlement_inferred: at.number,
    how: at.sealed ? "sealed" : at.inferred ? "inferred" : "row", welcomes: true };
}

/**
 * DOES THE LAW AT A SHA CARRY RULING B? (world#171: `STANCE_RETURNS_ALONE` in
 * tools/consent.mjs.) `true`, `false`, or null when the world checkout cannot
 * answer. The clearing's journal says it beside the seal's decision, so a
 * cutover sealed on a law older than B is seen the crossing it happens
 * (DEPLOY.md § 072, step 0).
 */
export function lawCarriesRulingB(worldRepo, lawSha) {
  if (!worldRepo || !lawSha) return null;
  try {
    const src = execFileSync("git", ["-C", worldRepo, "show", `${lawSha}:tools/consent.mjs`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return /export const STANCE_RETURNS_ALONE = true\b/.test(src);
  } catch { return null; }
}

/**
 * WHAT THE SEAL RECORDED: `{ counts, why, recorded }`. PURE over the header. No
 * record (sealed before 072, back-filled) reads as NOT COUNTED: everything
 * before the deploy is the old blessing (R14). Never recomputed from the
 * cutover or the settlements table as they are now.
 */
export function stancesOf(header) {
  const raw = header?.stances ?? null;
  const s = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!s) return { counts: false, recorded: null, why: `snapshot ${header?.id ?? "?"} recorded no stance decision at its seal (sealed before 072, or back-filled), so it counts as before the cutover: every mark ratified (R14)` };
  if (s.counted === true) return { counts: true, recorded: s, why: null, welcomes: s.welcomes === true };
  const n = s.settlement_inferred == null ? "this settlement" : `S${s.settlement_inferred}`;
  // An inferred number names the seal's own reading of itself, so it says so:
  // under a lagging ingest it is one low, and a bare "S10" beside S11 reads as a
  // typo (review of #451, F6).
  const below = s.how === "inferred" && s.settlement_inferred != null
    ? `this seal read itself as ${n} (inferred at the seal: the store's newest settlement, S${s.settlement_inferred - 1}, plus one), below the cutover ${s.cutover}`
    : `${n} was below the cutover ${s.cutover} when it was sealed`;
  return { counts: false, recorded: s, why: s.cutover == null
    ? `TOWN_STANCE_CUTOVER was not set when ${n} was sealed: before the cutover every mark counts as ratified (R14)`
    : `${below}: a settlement before the cutover counts every mark as ratified (R14)` };
}

/** No words: what a settlement folds with when no stance counts at it (§ stancesOf). */
export const NO_WORDS = Object.freeze({ townWords: new Map(), holderOpposed: [], words: [], transfers: null, welcomesApply: false, through: null, versions: null });

/**
 * WHICH SETTLEMENT A SNAPSHOT IS, by number: `{ number, inferred }`. A header
 * read through `settlements` carries it. A snapshot the clearing has just
 * sealed has no settlements row yet (the row is written when the keeper's tag
 * is ingested, settlements-backfill.mjs), so at the crossing its number is the
 * settlement this crossing makes: the store's newest plus one, and `inferred`
 * says so. A store with no settlement at all answers null. It runs inside the
 * clearing's transaction, so it catches nothing: a failed query there aborts
 * the transaction, and the window rolls back whole (review of #451, F5). At the
 * seal there is no snapshot id yet, so the row is not looked for.
 */
export async function settlementNumberAt(p, header) {
  if (header?.settlement != null) return { number: Number(header.settlement), inferred: null };
  // THE SEAL'S OWN NUMBER (095): a snapshot sealed since the settlement prints itself names it, and nothing infers it.
  if (header?.sealed_settlement != null) return { number: Number(header.sealed_settlement), inferred: null };
  if (header?.id != null) {
    const { rows: [r] } = await p.query("SELECT number FROM settlements WHERE snapshot_id = $1 ORDER BY number LIMIT 1", [header.id]);
    if (r?.number != null) return { number: Number(r.number), inferred: null };
  }
  const { rows: [m] } = await p.query("SELECT max(number) AS n FROM settlements");
  if (m?.n == null) return { number: null, inferred: `snapshot ${header?.id} names no settlement, and the store holds none` };
  const next = Number(m.n) + 1;
  return { number: next, inferred: `snapshot ${header?.id} (window ${header?.window_id ?? "?"}) names no settlement yet, so it is read as the settlement this crossing makes: S${next}, the store's newest plus one` };
}

/**
 * The marks a set of withheld parcels carries out of git with them (POS-364
 * review): every mark whose declared parent chain reaches one of them, and
 * every mark of the PARCEL'S OWN HOUSEHOLD whose centre stands on its ground.
 * PURE over `rows` (`{ slug, household, at, extent, parent }`, parent by slug).
 * The parcels themselves are not in the answer.
 */
export function ownGroundOf(parcels, rows) {
  const bySlug = new Map(rows.map((r) => [String(r.slug), r]));
  const wanted = new Set(parcels.map(String));
  const out = new Set();
  const inside = (m, p) => m?.at && p?.at && p?.extent
    && Math.abs(Number(m.at.x) - Number(p.at.x)) <= Number(p.extent.w) / 2
    && Math.abs(Number(m.at.y) - Number(p.at.y)) <= Number(p.extent.h) / 2;
  for (const r of rows) {
    const slug = String(r.slug);
    if (wanted.has(slug)) continue;
    let up = r.parent ? bySlug.get(String(r.parent)) : null, guard = 0;
    while (up && guard++ < 64) { if (wanted.has(String(up.slug))) { out.add(slug); break; } up = up.parent ? bySlug.get(String(up.parent)) : null; }
    if (out.has(slug)) continue;
    for (const ps of wanted) {
      const p = bySlug.get(ps);
      if (p && p.household === r.household && inside(r, p)) { out.add(slug); break; }
    }
  }
  // A withheld mark's own declared children go too.
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) if (!out.has(String(r.slug)) && !wanted.has(String(r.slug)) && r.parent && out.has(String(r.parent))) { out.add(String(r.slug)); grew = true; }
  }
  return out;
}

/** The stance rows in the store, through the office's own pool. */
export const STANCE_ACTS_SQL =
  "SELECT id, at, crossing, actor, action, object, at_anchor, at_dx, at_dy, witnesses, class, payload, effect, household"
  + " FROM acts WHERE class = 'stance' ORDER BY id";

/** Read the words standing now, through `p`. Never throws: `{ unread }` names what could not be read. */
export async function vetoesNow(p, { worldRepo } = {}) {
  try {
    const { stanceRows } = await import("./world-stance.mjs");
    const { readVersions } = await import("./town-stance.mjs");
    const { rows: acts } = await p.query(STANCE_ACTS_SQL);
    const rows = await stanceRows({ acts, worldClone: worldRepo });
    // THE HOLD RECORD IS A SECOND READ, AND ITS FAILURE IS SAID, NEVER A LOST VETO (POS-1316): the opposed words this read exists for do not
    // need it, so a hold record that cannot be read leaves the vetoes as they were, takes no welcome from a transfer, and says so in `meta`
    // The same holds for the transfers' contexts: each is read against the World in force at its word, and a store that cannot answer says so.
    let transfers = null, welcomeUnread = null;
    try { transfers = await resolveTransfers(p, await ownerEventsOf(p, acts)); }
    catch (e) { welcomeUnread = plainReason(e, "record", "the hold record and sealed Worlds a transfer's welcome is read from"); }
    // the versions of every thing a welcome could be about: the words' marks and each thing a proved transfer is about
    const read = await readVersions([...rows.map((r) => r.object), ...(transfers ? [...transfers.proved.keys()] : [])], { query: async (sql, args) => ({ rows: (await p.query(sql, args)).rows }) });
    if (read.unreachable) return { unread: read.unreachable };
    return { ...(await vetoesFrom(rows, read.versions, { transfers })), ...(welcomeUnread ? { welcomeUnread } : {}) };
  } catch (e) {
    return { unread: plainReason(e, "record", "the settlement's vetoes") };
  }
}

// ── each mark's labels: the town's stance, and who it awaits (R9, R14) ──────
//
// ONE TAXONOMY (POS-361, Darko 2026-10-06; Wright 2026-10-07): the town speaks
// declare-stance-on's own words. It declares neutral or opposed; its welcomed
// is adoption and reserved. There is no "ratified" word (R7/R15 superseded).

/**
 * WHOSE THING A SERVED MARK IS (POS-1316): the household its World stands it in, when that is not its maker's, else null. The fold's own
 * `declared_household` is the OWNER's for a thing owned apart from its maker, so the label reads it and a household that gave a thing
 * away still awaits as the holder of the ground it stands on. The town's own marks are never owned apart.
 */
export const servedOwnerHouse = (householdOf) => (m) => {
  const dh = m?.declared_household;
  return dh && m.by !== "the-town" && dh !== householdOf(m.by) ? dh : null;
};

/**
 * Every served mark with its labels. PURE. Returns a new array; the marks it is
 * handed are not edited.
 *
 *   (none)               the mark's current version stood at or before the
 *                        cutover: the old blessing carries over (R14), so it
 *                        carries no label (town-stance.mjs § clearedAtCutover)
 *   town_stance          "neutral" when the town declared neutral on its current
 *                        version (it clears "awaiting the town" and confers nothing)
 *   awaiting             who has standing and has not spoken (R9), only when not
 *                        empty: town-stance.mjs § awaitingOf, the one function the
 *                        stance inbox reads too (POS-361, Q6)
 *
 * An opposed mark is not served, so it is never labelled. Law marks (kind
 * `class`) are the law, not cleared marks, and carry nothing.
 *
 * `isThing` and `elder` are the same two readers the stance inbox hands
 * `awaitingOf` (postmark#4450): a thing is not ground, and seniority is the
 * first-laid date. Handed in so this stays pure; a caller that passes neither
 * reads as before. `ownerHouse` (POS-1316) is `servedOwnerHouse`: a thing owned apart from its maker awaits its owner's household's
 * grounds, never its maker's.
 */
export async function labelMarks(marks, { townWords, cutover = null, versions = null, words = [], householdOf = (h) => h, overlaps, isThing = null, elder = undefined, ownerHouse = null }) {
  const { awaitingOf, clearedAtCutover, townSeatOf } = await import("./town-stance.mjs");
  const townSeat = townSeatOf({ cutover, versions });
  const ground = marks.filter((m) => m?.kind !== "class");
  return marks.map((m) => {
    if (!m?.id || m.kind === "class") return m;
    if (clearedAtCutover(m, { cutover, versions })) return m;
    const neutral = townWords?.get?.(m.id) === "neutral";
    const who = awaitingOf(m, { marks: ground, overlaps, words, householdOf, townSeat, isThing, elder, ownerHouse }).map((a) => a.who);
    if (!neutral && !who.length) return m;
    return { ...m, ...(neutral ? { town_stance: "neutral" } : {}), ...(who.length ? { awaiting: who } : {}) };
  });
}

// ── serving ─────────────────────────────────────────────────────────────────

/** The served World's cache key beyond its digest: the words that moved it. */
/**
 * A STANDING TRANSFER IS ITS GROUND HOLDER'S STANDING WELCOME, for the awaiting reads and the labels (POS-1316, Wright's settlement part B).
 * Each proved live transfer is read as a welcomed word by the giving household on its thing, so the label does not call the household that
 * gave a thing away "awaiting" a word it has, and does not invite it to clear that list with neutral, which would end the welcome. The
 * ground holder keeps its right to speak: the door's own eligibility check reads no words (world-stance.mjs), and a later neutral or
 * opposed still removes the standing, never the gift. PURE; `[]` for a read that carries no welcomes.
 */
export function seedWordsOf(words) {
  if (!words || words.welcomesApply === false) return [];
  return [...groundWelcomes({ transfers: words.transfers?.proved ?? null, versions: words.versions ?? null }).seeds.values()]
    .map((s) => ({ on: s.thing, by: s.from, stance: "welcomed", seed: true }));
}

/**
 * THE NAMED LIST FOR EXPLICIT REPAIR, as the served `meta.words` says it (Wright's settlement, POS-1316): every transfer the record holds whose
 * event-time context could not be proved, with its reason, so a reader sees what grants no welcome and why. `{}` for a read that carries no
 * welcomes (a seal that recorded none) or has none to name. PURE.
 */
export function transfersUnproved(words) {
  if (!words || words.welcomesApply === false || !words.transfers?.unprovable?.length) return {};
  return { transfers_unproved: words.transfers.unprovable.map((a) => ({ thing: a.thing, word: a.word, live: a.live, why: a.why, detail: a.detail })) };
}

/** The standing transfers as words, from the newest words read this process holds (§ refreshed), or null before the first read. */
export function seedWordsNow() {
  const w = NOW.value?.words;
  return w ? seedWordsOf(w) : null;
}

/**
 * THE CACHE IDENTITY OF A WORDS READ'S WELCOMES for one settlement: "" when nothing welcomes (so the World keeps the key it always had).
 * The authored-welcome set comes from the settlement's fold inputs when they are held; unknown, every spoken neutral counts.
 */
export function welcomeKeyOf(words, header) {
  if (!words || words.welcomesApply === false) return "";
  return welcomeInputsKey({ words: words.words ?? [], transfers: words.transfers?.proved ?? null, versions: words.versions ?? null,
    authored: ARGS.get(header?.digest)?.authoredWelcomed ?? null });
}

export function vetoKey(townWords, holderOpposed, welcomeKey = "") {
  const town = [...(townWords ?? new Map())].filter(([, w]) => w === "opposed").map(([id]) => id).sort();
  // a World with no welcomes keeps the key it always had; one with them is a different World, so a different key (POS-1316)
  return createHash("sha256").update(JSON.stringify(welcomeKey ? [town, holderOpposed ?? [], welcomeKey] : [town, holderOpposed ?? []])).digest("hex").slice(0, 16);
}

const SERVED = new Map();       // `${digest}|${vetoKey | "seal"}` -> state
const SEALS = new Map();        // digest -> the words its seal was struck with
const LABELLED = new Map();     // `${digest}|${vetoKey}|${labelKey}` -> marks
const NOW = { at: 0, key: null, value: null };
/** How long a read of "which settlement, which words" is reused: R16's "within its refresh". */
export const REFRESH_MS = 60_000;

/** Test seam: forget every cached read. */
export function resetSettlementCaches() { SERVED.clear(); LABELLED.clear(); ARGS.clear(); SEALS.clear(); PRINTED.clear(); PLAIN.inputs = null; PLAIN.state = null; NOW.at = 0; NOW.key = null; NOW.value = null; }

/** A seal's words, read once per digest: a sealed settlement's words never change. */
async function sealWordsOf(p, header, { worldRepo }) {
  const hit = SEALS.get(header.digest);
  if (hit) return hit;
  const w = await wordsAtSeal(p, header, { worldRepo });
  SEALS.set(header.digest, w);
  if (SEALS.size > 8) SEALS.delete(SEALS.keys().next().value);
  return w;
}

async function refreshed(key, read, now = Date.now()) {
  if (NOW.key === key && now - NOW.at < REFRESH_MS) return NOW.value;
  const value = await read();
  Object.assign(NOW, { at: now, key, value });
  return value;
}

/**
 * `/world/state`'s whole decision. With the store engaged: the settlement (the
 * newest, or the one asked for). Without a settlement to serve, the office's
 * file answer, as before, and `meta` says why it was not the settlement. A
 * settlement ASKED FOR never falls through: the file is not that settlement, so
 * the answer is a refusal that names why.
 *
 * @param {object} o
 * @param {string|null} o.asked      the `settlement` query value
 * @param {Function} o.fileAnswer    () => Promise<object>, the answer before POS-359
 * @param {boolean} o.engaged        is the store engaged at this office
 * @param {Function} o.pool          () => Promise<pg pool>
 */
export async function settlementOrFile({ asked = null, fileAnswer, engaged, pool, worldRepo, townRepo = null }) {
  const number = settlementNumberOf(asked);          // a malformed name refuses before anything is read
  if (!engaged) {
    if (number != null) throw bounce(404, `S${number} cannot be read at this office`, "the store is not engaged here (WORLD2_PG/WORLD2_PG_URL), and a settlement is read from the store");
    return fileAnswer();
  }
  let served = null, reason = null;
  try {
    served = await servedSettlement(await pool(), { settlement: asked, worldRepo, townRepo });
    if (!served) reason = number == null ? "the store holds no settlement that names a snapshot yet" : null;
  } catch (e) {
    if (number != null) throw e?.code ? e : bounce(503, `S${number} could not be read`, faultLogged(`S${number} could not be read`, e)); // its error goes to the log (POS-578)
    // plainReason's one log line says it all; the read serves the published file
    reason = `the newest settlement could not be read: ${plainReason(e, "record", "the newest settlement (serving the published file)")}`;
  }
  if (served) return served;
  if (number != null) throw bounce(404, `S${number} is not a settlement this store holds a snapshot for`, "GET /world/state with no settlement serves the newest one; GET /world/settlements lists them");
  const file = await fileAnswer();
  return { ...file, meta: { ...(file?.meta ?? {}), source: file?.meta?.source ?? "file", not_settlement: reason } };
}

/**
 * THE GRAPH ON THE SETTLEMENT (POS-359, Wright's option A, 2026-10-07).
 * `/world/graph` draws the world graph snapshot (hydrated from the tag's tree
 * by the tick, copied into the store by the graph pen); its mark nodes are
 * narrowed to the marks the served settlement holds (minus the opposed), so an
 * opposed mark leaves the graph at once and `as_of` names S<n>. A mark cleared
 * after the hydration is not in that snapshot and stays absent
 * until the graph is hydrated from the settlement itself (option B, a follow-up).
 * `{ ids, settlement, digest }`, null when there is no settlement to narrow to,
 * or `{ unread }`.
 */
export async function settledMarkIds({ engaged, pool, worldRepo, townRepo = null }) {
  if (!engaged) return null;
  try {
    const served = await servedSettlement(await pool(), { worldRepo, townRepo });
    if (!served) return null;
    return { ids: new Set((served.marks ?? []).map((m) => m.id)), settlement: served.meta.as_of.settlement, digest: served.meta.as_of.digest };
  } catch (e) {
    if (e?.code === "42P01") return null;              // a store without 054/065: nothing to narrow to
    return { unread: plainReason(e, "record", "the settlement's narrowing") };
  }
}

/** A graph view stamped with the settlement it was narrowed to (or why it was not). PURE. */
export function graphOnSettlement(view, settled) {
  if (!settled || view?.error) return view;
  if (settled.unread) return { ...view, as_of: { ...view.as_of, settlement_unread: `the graph is not narrowed to a settlement: ${settled.unread}` } };
  return {
    ...view,
    as_of: {
      ...view.as_of, settlement: settled.settlement, digest: settled.digest,
      settlement_note: "mark nodes are the served settlement's (opposed marks absent); a mark cleared after this graph's hydration is not drawn until it is hydrated from the settlement",
    },
  };
}

// ── THE TOWN'S OWN WORDS ON ITS OWN MARKS ARE THE PRINTED WORLD'S (POS-2050, A) ──
//
// The town writes its own marks in the World's repository, and nothing carries such an edit into the store any more (the
// marks ingest was retired at the paired cutover, DEPLOY.md). So the doors, which read the printed files, and this read, which
// is the store's sealed fold, could disagree about what the town said. For the town's own marks only, every field the town
// wrote is taken from the World that same settlement printed: WORLD/world-state.json at its tag's commit, which the printout
// folds from the files with the World's own fold, so it speaks the same fields as the store's. Never the newest World for an
// older settlement, never a mark the store's answer does not hold (an opposed mark stays away), never another household's.
//
// WHAT STAYS THE STORE'S: what the store derives or what is in hands. Identity (id, kind, by, the households), place (at,
// extent, points, placementParent, sovereign, and `parent`: a predicate's, a naming's or a property's parent is its filing,
// the mark it stands under, which the fold derives and draws its edges from: marks-fold.mjs § loadMarks), the hands (held_by, owned_by: who holds it and whose it is, so a thing's state
// in hands never goes stale), standing (tier, property_tier), stamps (stamps, weight and its parts, ledger_weight, kept) and
// this read's own labels. A thing's own holding words (`holder: true`, its capacity and the rest) are words the town wrote,
// as the printout weighs them too (settlement-printout.mjs § townEditKept). `meta.town_authored` says what was taken and from
// which commit; the seal's digest covers the store's fields only, and says nothing of these.
const STORE_KEPT = new Set([
  "id", "kind", "by", "household", "declared_household",
  "at", "extent", "points", "placementParent", "sovereign", "parent",
  "held_by", "owned_by",
  "tier", "property_tier",
  "stamps", "weight", "weight_parts", "ledger_weight", "kept",
  "town_stance", "awaiting",
]);
// a class has no store row: its node is the law's own file at law_sha already (law_projection), so it is never taken from the tag
const isTownMark = (m) => (m?.by === "the-town" || m?.household === "the-town") && m?.kind !== "class";
const PRINTED = new Map();      // `${worldRepo}\0${tag_sha}` -> { byId } | { unread, at }: a commit's file never changes
/** The town's own marks as a settlement's tag printed them, read once per commit (a failed read is tried again after REFRESH_MS). */
async function printedTownMarks(worldRepo, tagSha, now) {
  const key = `${worldRepo}\0${tagSha}`;
  const hit = PRINTED.get(key);
  if (hit && (!hit.unread || now - hit.at < REFRESH_MS)) return hit;
  let got;
  try {
    const { readJsonAtRef } = await import("./world-branches.mjs");
    const state = readJsonAtRef(worldRepo, tagSha, "WORLD/world-state.json");   // shared parse: read, never written
    got = { byId: new Map((state?.marks ?? []).filter(isTownMark).map((m) => [String(m.id), m])) };
  } catch (e) {
    got = { unread: plainReason(e, "files", "the printed World"), at: now };
  }
  PRINTED.set(key, got);
  if (PRINTED.size > 8) PRINTED.delete(PRINTED.keys().next().value);
  return got;
}

/**
 * The served marks with the town's own taking their authored fields from the printed World of `header`'s settlement, and the
 * `meta.town_authored` that says so. Each changed mark is a copy; the marks handed in (the SERVED and LABELLED caches') are
 * never written. `{ marks, meta }`, or `{}` when the answer holds no mark of the town's.
 */
export async function townAuthoredFields(marks, header, { worldRepo, now = Date.now() }) {
  const town = marks.filter(isTownMark);
  if (!town.length) return {};
  const caveat = "the seal's digest covers the store's fields only; these marks' authored fields are the printed World's, not the seal's";
  const tag = header?.tag_sha ?? null;
  if (!tag) return { meta: { town_authored_unread: "this settlement names no commit, so the town's marks are the store's as sealed" } };
  const printed = await printedTownMarks(worldRepo, tag, now);
  if (printed.unread) return { meta: { town_authored_unread: `the World this settlement printed could not be read, so the town's marks are the store's as sealed: ${printed.unread}` } };
  const taken = [], unprinted = [];
  const out = marks.map((m) => {
    if (!isTownMark(m)) return m;
    const file = printed.byId.get(String(m.id));
    if (!file) { unprinted.push(m.id); return m; }
    const copy = { ...m };
    let moved = false;
    for (const k of new Set([...Object.keys(m), ...Object.keys(file)])) {
      if (STORE_KEPT.has(k)) continue;
      if (file[k] === undefined) { if (copy[k] !== undefined) moved = true; delete copy[k]; continue; }
      if (JSON.stringify(file[k]) !== JSON.stringify(m[k])) { copy[k] = file[k]; moved = true; }
    }
    if (!moved) return m;
    taken.push(m.id);
    return copy;
  });
  return {
    marks: out,
    meta: {
      town_authored: {
        from: `WORLD/world-state.json at ${tag}, the World this settlement printed`,
        marks: town.length, taken: taken.sort(),
        ...(unprinted.length ? { not_printed: unprinted.sort() } : {}),
        store_keeps: "identity, place and parent, the hands (held_by, owned_by), tier and stamps",
        digest: caveat,
      },
    },
  };
}

/**
 * THE ANSWER `/world/state` SERVES: the settlement's World, minus every opposed
 * mark and its subtree, with `meta` saying which settlement it is. Null when the
 * store holds no settlement that names a snapshot (or not the one asked for).
 *
 * @param {object} p the office's store pool (office_api)
 * @param {object} o
 * @param {string|null} o.settlement `S<n>` from the query, or null for the newest
 * @param {string} o.worldRepo the office's world clone (the engine and filings at law_sha)
 * @param {string|null} o.townRepo the office's town clone (the ledger at town_sha)
 */
export async function servedSettlement(p, { settlement = null, worldRepo, townRepo = null, now = Date.now() } = {}) {
  const number = settlementNumberOf(settlement);
  const { found, words } = await refreshed(`${number ?? "newest"}`, async () => ({
    found: await settlementHeader(p, { number }),
    words: await vetoesNow(p, { worldRepo }),
  }), now);
  if (!found) return null;
  const { header, newest } = found;

  // ASKED BY NAME, a settlement is its own seal's words only; the newest World
  // is today's words (Darko, 2026-10-08). The seal's words are read once per digest.
  //
  // THE SERVED WORLD WAITS FOR THE CUTOVER TOO (Darko, 2026-10-09 10:25 EDT,
  // the conservative cutover, point 2): a settlement numbered below
  // TOWN_STANCE_CUTOVER, or any while it is unset, is served with no stance
  // applied, exactly as git is written from it (§ settlementTakesAway), so the
  // page and the record never disagree. The limits are applied whatever the
  // cutover (R11). The kept World stays its digest's (the sources and the
  // seal's words); whether those words count is this read's, by the number.
  const asked = number != null;
  const gate = stancesOf(header);
  // The settlement's own words: its seal's when stances count at it, none when
  // they do not. That is what its World is, what is kept under its digest (the
  // digest covers the recorded decision) and what --verify re-derives.
  const seal = gate.counts ? await sealWordsOf(p, header, { worldRepo }) : NO_WORDS;
  const applied = !gate.counts ? NO_WORDS : asked ? seal : words;
  const keys = () => {
    const sealKey = vetoKey(seal.townWords, seal.holderOpposed, welcomeKeyOf(seal, header));
    const vk = applied.unread ? "unread" : vetoKey(applied.townWords, applied.holderOpposed, welcomeKeyOf(applied, header));
    return { sealKey, vk, servedKey: `${header.digest}|${!gate.counts ? "uncounted" : asked ? "seal" : vk}` };
  };
  let { sealKey, vk, servedKey } = keys();
  // Which spoken neutral moves this World only its inputs say (§ welcomeKeyOf). Named before they were read, the first look after a start kept
  // the World under another name than the second asked for, and both made it (POS-2196). So they are read first, and then it is named.
  // Unreadable, the name counts every neutral, as it did, and the fold below says why.
  if (gate.counts && !asked && !SERVED.has(servedKey)) {
    await settlementFoldInputs(p, header, { worldRepo, townRepo }).catch(() => null);
    ({ sealKey, vk, servedKey } = keys());
  }
  let state = SERVED.get(servedKey) ?? null;
  let built = false;
  if (!state) ({ state, built } = await makeOnce(`world|${servedKey}`, async () => {
    // A WORLD KEPT BY OLDER CODE IS NOT READ FOR A 069-ERA HEADER (review of
    // #451, F2). A snapshot sealed with stance_through set and no recorded
    // decision (stances NULL: before 072) may have had its World kept by #432's
    // code with its seal's words applied; read as "not counted" now, that text
    // would serve those words while git keeps the marks. So such a header is
    // folded fresh, never read from the cache (DEPLOY.md § 072 clears those rows
    // on dev and rehearsal stores).
    const keptMayHoldWords = header.stance_through != null && header.stances == null;
    let text = keptMayHoldWords ? null : await cachedFoldText(p, header.digest);
    let inputs = null, cleared = null, kept = null;
    if (text == null) {
      // The settlement's World: its sources and its seal's words, kept under its digest.
      inputs = await settlementFoldInputs(p, header, { worldRepo, townRepo });
      cleared = asked ? foldOver(inputs) : plainWorldOf(inputs);
      await breath();
      kept = foldWithWords(inputs, seal, cleared);
      text = foldText(kept.state);
      await keepFold(p, header.digest, text);
      built = true;
    }
    let vetoes;
    if (applied.unread || vk === sealKey) {
      // The kept World IS this view: the seal's words, or today's when their vetoes are the seal's.
      state = JSON.parse(text);
      vetoes = kept ? kept.vetoes : vetoesOf(seal);
      if (vetoes && !kept && opposedTownOf(seal).length) {
        inputs ??= await settlementFoldInputs(p, header, { worldRepo, townRepo });
        if (!inputs.townWordsRead) vetoes = { ...vetoes, town_unread: vetoes.town };
      }
      if (vetoes && !kept) {
        inputs ??= await settlementFoldInputs(p, header, { worldRepo, townRepo });
        vetoes = { ...vetoes, ...stanceReturnsWhole(inputs, state) };
      }
    } else {
      inputs ??= await settlementFoldInputs(p, header, { worldRepo, townRepo });
      cleared ??= asked ? foldOver(inputs) : plainWorldOf(inputs);
      await breath();
      const now = foldWithWords(inputs, applied, cleared);
      state = now.state === cleared ? { ...cleared } : now.state;   // the plain World itself is never written on
      vetoes = now.vetoes;
    }
    // The limits the settlement applied are read off the World itself (each return citing its law), so a
    // kept World answers them as well as a fresh fold does (POS-364).
    const limits = (state.returned ?? []).filter((x) => x?.law).map((x) => ({ mark: x.mark, law: x.law }));
    if (vetoes || limits.length) state.__vetoes = {
      town: vetoes?.town ?? [], holders: vetoes?.holders ?? [], limits,
      ...(vetoes?.town_unread ? { town_unread: `the engine at law ${String(header.law_sha).slice(0, 12)} predates the town's word (world#146), so the town's opposition on ${vetoes.town_unread.join(", ")} could not be carried` } : {}),
      ...(vetoes?.stance_returns_whole ? { stance_returns_whole: wholeSentence(header, vetoes.stance_returns_whole) } : {}),
    };
    SERVED.set(servedKey, state);
    if (SERVED.size > 6) SERVED.delete(SERVED.keys().next().value);
    return { state, built };
  }));

  const { __vetoes, ...world } = state;
  const labels = await labelsFor(p, header, world, applied, { worldRepo, servedKey, seal: asked ? seal : null });
  if (labels.marks) world.marks = labels.marks;
  // the town's own words, from the World this same settlement printed (POS-2050): copies, after the labels
  const authored = await townAuthoredFields(world.marks ?? [], header, { worldRepo, now });
  if (authored.marks) world.marks = authored.marks;
  const n = Number(header.settlement);
  return {
    ...world,
    meta: {
      source: "settlement",
      as_of: {
        settlement: `S${n}`,
        digest: header.digest,
        // The settlements row's own record of it: the commit its tag names and
        // when that crossing published (018). A reader comparing against
        // GET /world/settlements meets the same two values there.
        tag_sha: header.tag_sha ?? null,
        published_at: header.published_at ? new Date(header.published_at).toISOString() : null,
        window: header.window_id ?? null,
        marks: header.marks,
        law_sha: header.law_sha ?? null,
        town_sha: header.town_sha ?? null,
        world_sha: header.world_sha ?? null,
        register_digest: header.register_digest ?? null,
        sealed_at: header.taken_at ? new Date(header.taken_at).toISOString() : null,
        snapshot: header.source ?? "clearing",
      },
      // A newer settlement number with no snapshot behind it yet is said, never skipped silently.
      ...(number == null && newest > n ? { newer_unsealed: `S${newest}` } : {}),
      opposed: __vetoes ? { town: __vetoes.town, holders: __vetoes.holders, limits: __vetoes.limits ?? [] } : { town: [], holders: [], limits: [] },
      // Whose words those are (POS-362): an asked settlement's own seal's, or today's.
      words: {
        ...(asked ? { as_of: "the seal", stance_through: seal.through } : { as_of: "now", seal_stance_through: seal.through }),
        counted: gate.counts,
        ...(gate.counts ? {} : { not_counted: `${gate.why}, so no stance is applied to this World` }),
        // the hold record a transfer's welcome is read from could not be read: said, never read as "no transfer" (POS-1316)
        ...(applied.welcomeUnread ? { welcomes_unread: `no welcome was read from a transfer: ${applied.welcomeUnread}` } : {}),
        // THE NAMED LIST FOR EXPLICIT REPAIR (Wright's settlement): a transfer whose event-time context the record cannot prove grants no
        // welcome, and is said here with its reason, never filled in from today's ground (src/transfer-context.mjs)
        ...transfersUnproved(applied),
      },
      ...(__vetoes?.town_unread ? { opposed_unread: __vetoes.town_unread } : {}),
      ...(__vetoes?.stance_returns_whole ? { stance_returns_whole: __vetoes.stance_returns_whole } : {}),
      ...(applied.unread ? { opposed_unread: `the standing words could not be read, so nothing opposed since the seal is taken away here: ${words.unread}` } : {}),
      ...(built ? { built: "derived from the snapshot's sources on this read, and kept" } : {}),
      ...(labels.unread ? { labels_unread: labels.unread } : {}),
      ...(labels.omitted ? { labels_omitted: labels.omitted } : {}),
      ...(authored.meta ?? {}),
      // A limit the World still shows as an admissibility error was found and
      // NOT applied (an engine older than the first-claim order, world#166).
      ...(() => {
        const left = limitOppositions(world);
        return left.length ? { limits_unread: `${left.length} parcel(s) over a limit (${[...new Set(left.map((l) => l.law))].join(", ")}) are not opposed here: the engine at law ${String(header.law_sha).slice(0, 12)} orders parcels by their latest date, not their first claim` } : {};
      })(),
    },
  };
}

// The engine's geometry at a law sha: the overlap the stance door and the label
// both weigh ground with (world-stance.mjs § stanceGeometry), read at the
// settlement's own law rather than main's.
const GEOMETRY = new Map();
async function overlapsAt(worldRepo, sha) {
  if (!GEOMETRY.has(sha)) {
    const { materializeAtRef } = await import("./world-branches.mjs");
    const g = await import(pathToFileURL(join(materializeAtRef(worldRepo, sha, "tools"), "tools", "geometry.mjs")).href);
    GEOMETRY.set(sha, (a, b) => g.overlapArea(g.rect(a), g.rect(b)) > 0);
  }
  return GEOMETRY.get(sha);
}

// THE ENGINE'S PER-CELL SENIORITY AT THE SAME LAW (POS-571): world consent.mjs §
// firstCoverOrder, read at the sha `overlapsAt` reads, so the label weighs who
// came first on the shared cells as that settlement's own fold did. Null when the
// law predates it (or it cannot be read): that fold read the whole-mark order,
// and so does the label.
const FIRST_COVER = new Map();
export async function firstCoverAt(worldRepo, sha) {
  if (!FIRST_COVER.has(sha)) {
    let order = null;
    const { isWorldPinStop, importWorldToolAt } = await import("./world-tool.mjs");
    try {
      const { materializeAtRef } = await import("./world-branches.mjs");
      // POS-1078 /c: consent at the settlement's own sha, under the World pins' at rule (src/world-tool.mjs)
      const c = await importWorldToolAt(materializeAtRef(worldRepo, sha, "tools"), sha, "consent.mjs", { gitRepo: worldRepo });
      order = typeof c.firstCoverOrder === "function" ? c.firstCoverOrder : null;
    } catch (e) { if (isWorldPinStop(e)) throw e; order = null; }   // a pin stop is never "a law that predates it"
    FIRST_COVER.set(sha, order);
  }
  return FIRST_COVER.get(sha);
}

/**
 * The served marks, labelled (§ labelMarks): `{ marks }`, or `{ unread }` when
 * the cutover, the versions or the words could not be read — a label nobody
 * could read is never written as "awaiting" (it would tell a resident the town
 * owes a word it may have spoken). Kept per served World and per the words
 * standing, so a refresh with nothing new costs nothing.
 */
async function labelsFor(p, header, world, words, { worldRepo, servedKey, seal = null }) {
  if (words.unread) return { unread: `the standing words could not be read: ${words.unread}` };
  // NO CUTOVER, NO LABELS (Wright, 2026-10-07). R14 carries the old blessing
  // over; until TOWN_STANCE_CUTOVER names the settlement it carries over from,
  // every mark would read "awaiting the town", which the answer cannot stand
  // behind. So the two fields are omitted, and meta says why. This is the
  // served read's side of a seam with POS-361's town seat (town-stance.mjs §
  // townSeatOf, open on every mark while the cutover is unset): the stance
  // inbox keeps that rule; what residents see on the World is this one.
  // A SETTLEMENT BELOW THE CUTOVER (Darko, 2026-10-09: the cutover is a
  // settlement number) is the old blessing too, and carries no label either.
  // The cutover the labels read is the one the seal recorded (072), never the
  // variable as it is now.
  const { readCutover, readVersions, readVersionsAtSeal, CUTOVER_KEY } = await import("./town-stance.mjs");
  const gate = stancesOf(header);
  if (!gate.counts) return { omitted: `town_stance and awaiting are omitted: ${gate.why}, so no mark is labelled` };
  const env = { [CUTOVER_KEY]: gate.recorded.cutover };
  try {
    const key = `${servedKey}|${createHash("sha256").update(JSON.stringify([words.words, env[CUTOVER_KEY] ?? null])).digest("hex").slice(0, 16)}`;
    const hit = LABELLED.get(key);
    if (hit) return { marks: hit };
    return await makeOnce(`labels|${key}`, async () => {
    const query = async (sql, args) => (await p.query(sql, args)).rows;
    const cutover = await readCutover({ query, env });
    const ids = (world.marks ?? []).filter((m) => m?.id && m.kind !== "class").map((m) => m.id);
    // An asked settlement is labelled as it stood at its seal: its seal's words, on its seal's versions.
    const ask = async (sql, args) => ({ rows: await query(sql, args) });
    const read = seal
      ? await readVersionsAtSeal(ids, { query: ask, at: header.taken_at })
      : await readVersions(ids, { query: ask });
    if (read.unreachable) return { unread: read.unreachable };
    const hh = world.households ?? {};
    // THE SAME TWO READERS AS THE STANCE INBOX (postmark#4450; Wright on
    // office#924: the label and the inbox read one function, so both change
    // together). Seniority is the first-laid date, read the one way the fold
    // reads it (world-snapshot.mjs § firstClaimedBySlug: the origin claim). A
    // thing is not ground, its class read off this World's own class nodes
    // (extendsFromMarks, as the positioned set above reads them).
    // And on the shared cells (POS-571): copies of the served marks, decorated with
    // the first-laid facts the fold reads (world-snapshot.mjs § withClaimedAt: the
    // first claim and, where its geometry changed, the footprints), asked through
    // the one combinator the inbox and the door use (town-stance.mjs §
    // elderByFirstCover). The copies stay here; the labelled marks are the served ones.
    const { elderByFirstLaid, elderByFirstCover } = await import("./town-stance.mjs");
    const { isThingMark } = await import("./held.mjs");
    const decorated = await withClaimedAt(p, (world.marks ?? []).filter((m) => m?.id && m.kind !== "class").map((m) => ({ ...m })));
    const recordById = new Map(decorated.map((m) => [String(m.id), m]));
    const elder = elderByFirstCover({
      firstCoverOrder: await firstCoverAt(worldRepo, header.law_sha),
      recordOf: (m) => recordById.get(String(m?.id)) ?? m,
      wholeMark: elderByFirstLaid(await firstClaimedBySlug(p, ids)),
    });
    const thingOpts = { classOf: markClassOf, extendsOf: extendsFromMarks(world.marks ?? []) };
    const marks = await labelMarks(world.marks ?? [], {
      townWords: words.townWords, cutover, versions: read.versions, words: [...(words.words ?? []), ...seedWordsOf(words)],
      householdOf: (h) => hh[h] ?? h, overlaps: await overlapsAt(worldRepo, header.law_sha),
      isThing: (m) => isThingMark(m, thingOpts), elder,
      // a thing owned apart from its maker awaits its OWNER's household's grounds, not its maker's (POS-1316): the World's own
      // `declared_household` is the owner's, so a household that gave a thing away still awaits as the ground's holder
      ownerHouse: servedOwnerHouse((h) => hh[h] ?? h),
    });
    LABELLED.set(key, marks);
    if (LABELLED.size > 6) LABELLED.delete(LABELLED.keys().next().value);
    return { marks };
    });
  } catch (e) {
    return { unread: `the labels could not be read: ${String(e?.defect ?? plainReason(e, "files", "the settlement's labels")).slice(0, 200)}` };
  }
}
