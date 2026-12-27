#!/usr/bin/env node
// stamp-mint-run.mjs — THE MINT DECIDES FROM THE STORE (POS-341, Q4).
//
// Ruled by Darko, 2026-10-04. The crossing's mint pass was `node
// tools/stamp-mint.mjs --append`, run in the town clone. It decided every
// correspondence mint, friendship mint, transfer and void from git files: the
// mail ledger, the pins file, the ADDRESS cards and the stamp ledger itself.
// That is how nine households minted as two (68 extra stamps, 09-14 → 10-03):
// the keys came from files nothing compared. This runner makes the same
// decision from the store:
//
//   the ledger      stamp_lines (066)
//   the key base    household_pins + town_rooms (067), src/mint-inputs.mjs §
//                   keyBaseOf, held to the town's householdKeys by the parity
//                   gate (world2/tools/stamp-mint-parity.mjs)
//   the deliveries  town_mail_lines (067), read by the town's own parseDeliveries
//
// THE LAW STAYS THE TOWN'S. The runner imports the town engine and calls the
// functions --append calls, in --append's order: deriveMints,
// deriveFriendshipMints, combineDerived, walkLedger (a divergent ledger appends
// nothing), deriveTransfers, interleaveByDelivery. Then it signs the owed lines
// onto the export with the engine's own appendSigned, verifies it, and then,
// in one SHORT store transaction (SQL and the push only: § mintFromStore),
// records them in stamp_lines and commits the export (src/stamp-lines.mjs §
// the pen's transaction). Its output is --append's, line for line:
// test/stamp-mint-run.test.mjs holds the two byte-equal on a fixture town.
//
//   node world2/tools/stamp-mint-run.mjs --append --key <ed25519 pem> [--clone <town clone>] [--message <commit message>]
//
// The caller holds the town lock (the ferry's flock, the keep tick's), as for
// --append. The store must hold its inputs: 066 and 067 applied, one town-index
// ingest run and the chain recorded (stamp-lines.mjs --sync). An empty input is
// a refusal by name, never a mint from nothing. Exit 0 appended or up to date,
// 1 refused.

import { existsSync, realpathSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { importTownTool, pinnedToolsDir } from "../../src/town-tool.mjs"; // POS-994: the town modules are the office pinned copies, checked against the clone

import { mintInputsVia, keyBaseOf, sealedDatesOf, deliveriesOf } from "../../src/mint-inputs.mjs";
import { engineOf, stampLinesVia, syncStampLinesVia, stampRowsPast, stampHeadVia, lockStampLinesVia, insertStampRowsVia, landedNotRecorded, UNRECORDED_EXIT, stampKeyPlanFor } from "../../src/stamp-lines.mjs";
import { LOST_RACE, penCommit } from "../../src/write.mjs";
import { uatHandoff, withHandoff } from "../../src/stamp-trust.mjs"; // POS-1214: UAT's trust, one policy for every verifier
import { PEN_CALLERS } from "../../src/pen-caller-labels.mjs"; // this tool's fixed pen caller name (POS-1697)

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * What --append would append, decided from the store's inputs: `{ problems,
 * lines, mints, moved, voided, recorded }`. `lines` are canonicals, unsigned.
 * Pure over its arguments, so a test can hold it to the town CLI.
 */
export function owedFromStore(engine, { entries, mailLines, pins, rooms }) {
  const deliveries = deliveriesOf(engine, mailLines);
  const households = keyBaseOf({ pins, rooms, sealed: sealedDatesOf(engine, entries) });
  const { laws, revisions } = engine.parseLaws(entries);
  const corr = engine.deriveMints(deliveries, households, { laws, revisions });
  const friend = engine.deriveFriendshipMints(deliveries, households, { laws, revisions });
  const mints = engine.combineDerived(deliveries, corr, friend);
  const transfers = engine.deriveTransfers(deliveries, households, { laws, revisions }, entries);
  const genesisDate = deliveries[0]?.date ?? "2026-06-12";
  const recorded = entries.map((e) => e.canonical);
  if (entries.length > 0 && recorded[0] !== engine.rulesLine(genesisDate))
    return { problems: ["the ledger does not open with the v1 rules marker"], lines: [] };
  const body = entries.length === 0 ? [] : recorded.slice(1);
  const { problems, owed } = engine.walkLedger(body, mints);
  if (problems.length) return { problems, lines: [] };
  const settled = new Set();
  for (const e of entries) { const c = engine.classifyEntry(e.canonical); if (c.kind === "transfer" || c.kind === "void") settled.add(c.id); }
  const owedTransfers = transfers.filter((t) => !settled.has(t.id));
  const owedLines = engine.interleaveByDelivery(deliveries, owed, owedTransfers);
  return {
    problems: [],
    lines: entries.length === 0 ? [engine.rulesLine(genesisDate), ...owedLines] : owedLines,
    mints: owed.length,
    moved: owedTransfers.filter((t) => t.kind === "transfer").length,
    voided: owedTransfers.filter((t) => t.kind === "void").length,
    recorded: entries.length,
  };
}

/**
 * The town's verifier as the mint pass runs it (POS-994): the PINNED copy,
 * answering to the PINNED public key (the trust root). On UAT only, with
 * STAMP_UAT_TRUST in `env`, it is also handed UAT's handoff from the office's
 * one trust policy (src/stamp-trust.mjs, POS-1214), loaded here, before any
 * line is signed: a trust that can't be used throws, and the pass mints nothing.
 * Without it, the call is exactly what it was. Extracted so the mapping can be
 * tested at the office's own boundary.
 */
export async function pinnedVerifier(clone, { env = process.env } = {}) {
  const { verifyStampLedger } = await importTownTool(clone, "stamp-verify.mjs");
  const pubkeyPem = readFileSync(join(pinnedToolsDir(clone, ["stamp-verify.mjs"]), "stamp-pubkey.pem"), "utf8");
  const handoff = uatHandoff({ env, clone, base: pubkeyPem });
  return (repo, opts = {}) => verifyStampLedger(repo, withHandoff({ ...opts, pubkeyPem }, handoff));
}

/** How many times the pass decides again when the chain's head moved under it, before it refuses. */
export const HEAD_TRIES = 3;

// The push is the one non-SQL step left inside the landing transaction, and it
// cannot move out: the store commits only after git lands, so a push that
// cannot land rolls the store back (src/stamp-lines.mjs § the pen's
// transaction). A push can take longer than the store's idle budget on a slow
// network, so that one transaction names its own (WORLD2_PG_LAND_TX_MS).
export const LAND_TX_MS_DEFAULT = 120_000;
const landTxMs = (env) => { const n = Number(env.WORLD2_PG_LAND_TX_MS); return Number.isFinite(n) && n > 0 ? n : LAND_TX_MS_DEFAULT; };

const MOVED = Symbol("the chain's head moved");
const racedNote = (n) => n ? ` (decided again after ${n} lost push race${n === 1 ? "" : "s"})` : "";

/**
 * The pass. A WRITE TRANSACTION NEVER SPANS NON-SQL WORK (Wright's review of
 * #415, 2026-10-07: the 30 s idle-transaction budget killed a pass that held
 * one open across the derivation and the town's full verify, and a raised
 * budget would only have held every other stamp writer that long):
 *
 *   1. the store reads git: whatever the export holds past the store is
 *      recorded, in its own short transaction (a few lines, or none);
 *   2. one READ ONLY transaction reads the chain and the inputs, SQL only;
 *   3. with NO transaction open: decide (the town's own derivation), sign the
 *      owed lines onto the export, run the town's full verifier over it, and
 *      compute the rows the store will hold (every seal and signature);
 *   4. one short write transaction: re-read the chain's head, and if it is not
 *      the head step 3 decided against, put the export back and decide again
 *      (HEAD_TRIES times, then refuse by name); else insert the rows and land
 *      the commit, the store committing last.
 *
 * A LOST PUSH RACE RE-DECIDES, NEVER REBASES (POS-447; Darko, 2026-10-08: "a
 * lost race is a transaction retry that re-decides"). Each signed line's seal
 * chains to the line before it, so lines decided against one head are wrong on
 * any other. When the push finds the remote moved, the commit is unmade, the
 * store rolls back, the clone comes up to the remote's tip (the pen's
 * `{ rebase: false }`), and the pass starts again at step 1: the store reads
 * what the remote brought, and the decision is made from the new head. A
 * rebase never landed a ledger commit anyway: two appends to the file's end
 * conflict in git, and the throw that followed left the arrival bytes written
 * over the remote's lines (measured 10-08, test/stamp-mint-run.test.mjs).
 *
 * A refusal anywhere leaves the export as it arrived and the store as it was,
 * or, after a lost race, the export as the remote holds it. Returns the
 * summary, or throws. `verify` is the town's verifyStampLedger by default (a
 * test seam: it is the step that takes seconds).
 */
export async function mintFromStore(clone, { keyPem, message = "mint: crossing pass", env = process.env, engine = null, verify = null } = {}) {
  const eng = engine ?? await engineOf(clone);
  const { officeRead, officeWrite } = (await import("../../src/world2-pen.mjs")).penFor(PEN_CALLERS.stampMintRun);
  const ledger = join(clone, "WHITE_PAGES", "stamp-ledger.md");
  let arrived, arrivedAt;
  const arrive = () => {
    arrived = existsSync(ledger) ? readFileSync(ledger, "utf8") : null;
    arrivedAt = git(clone, "rev-parse", "HEAD");
  };
  // The arrival bytes go back only over the head they arrived on: a clone the
  // pen moved to the remote's tip holds the remote's lines, never older ones.
  const putBack = () => {
    if (arrived != null && existsSync(ledger) && readFileSync(ledger, "utf8") !== arrived && git(clone, "rev-parse", "HEAD") === arrivedAt) writeFileSync(ledger, arrived);
  };
  // POS-994: the pinned verifier, answering to the PINNED public key (the trust root)
  const verifyLedger = verify ?? await pinnedVerifier(clone, { env });
  // POS-1214: the town's handoff rule for the store's own signature checks, UAT only (null in production)
  const keyPlan = await stampKeyPlanFor(clone, env);
  arrive();
  let raced = 0;
  try {
    for (let attempt = 1; attempt <= HEAD_TRIES; attempt++) {
      await officeWrite((client) => syncStampLinesVia(client, clone, { engine: eng, env, keyPlan }), { env });
      const { inputs, entries } = await officeRead(async (client) =>
        ({ inputs: await mintInputsVia(client), entries: await stampLinesVia(client) }), { env });
      if (!inputs.rooms.size) throw new Error("town_rooms is empty: the store has no key base yet (apply 067 and run the town-index ingest)");
      if (!inputs.mailLines.length) throw new Error("town_mail_lines is empty: the store has no deliveries yet (apply 067 and run the town-index ingest)");
      if (!entries.length) throw new Error("stamp_lines is empty: record the chain first (stamp-lines.mjs --sync)");
      const d = owedFromStore(eng, { entries, ...inputs });
      if (d.problems.length) throw new Error(`the recorded ledger diverges from the derivation; nothing appended\n${d.problems[0]}`);
      if (!d.lines.length) return { appended: 0, raced, summary: `stamp-ledger: up to date — nothing to mint${racedNote(raced)}` };
      eng.appendSigned(clone, d.lines, keyPem);
      // ONLY A GREEN VERIFY COMMITS (the ferry's POS-295 rule): the town's
      // verifier over the export, every check it makes, before the commit.
      const v = await verifyLedger(clone);
      if (!v.ok) throw new Error(`stamp-verify is red over the appended ledger; nothing committed\n${v.problems[0]}`);
      const head = entries.at(-1);
      const fresh = stampRowsPast(clone, { ...head, seq: entries.length }, { engine: eng, env, keyPlan });
      if (fresh.length !== d.lines.length) throw new Error(`signed ${d.lines.length} line(s) and the export holds ${fresh.length} past the store; nothing committed`);
      let out;
      const landed = { commit: undefined };
      const summary = `stamp-ledger: appended ${d.lines.length} line(s) — ${d.mints} mint(s), ${d.moved} transfer(s), ${d.voided} void(s) (${d.recorded} already recorded), decided from the store${racedNote(raced)}`;
      try {
        out = await officeWrite(async (client) => {
          await lockStampLinesVia(client);
          const now = await stampHeadVia(client);
          if (!now || now.seq !== entries.length || now.sig !== head.sig) return MOVED;
          await insertStampRowsVia(client, fresh);
          await client.query("SELECT set_config('idle_in_transaction_session_timeout', $1, true)", [String(landTxMs(env))]);
          // A lost push race throws LOST_RACE out of the transaction: the rows
          // roll back with the unmade commit, and the pass decides again.
          const commit = penCommit(clone, [ledger], message, { rebase: false });
          landed.commit = commit;
          return { appended: d.lines.length, commit, raced, summary };
        }, { env });
      } catch (e) {
        if (e?.pen === LOST_RACE) { raced++; arrive(); continue; }
        if (landed.commit === undefined) throw e;
        // POS-1309: git landed and the store's COMMIT failed: the mints are the town's, the store is behind its export until the
        // next stamped write or --sync records them, and nothing is minted again. Answered as landed, never as a failed mint.
        landedNotRecorded(landed.commit, e);
        return { appended: d.lines.length, commit: landed.commit, raced, unrecorded: true, summary: `${summary}; the store did NOT record them (the next stamped write or --sync does)` };
      }
      if (out !== MOVED) return out;
      putBack();
    }
    throw new Error(`the stamp chain's head moved under the mint ${HEAD_TRIES} times running (another writer is appending${raced ? `; ${raced} of them a lost push race` : ""}); nothing appended — the next pass decides again`);
  } catch (e) {
    // The export goes back to its arrival bytes: a pass that did not land leaves
    // nothing behind (penCommit has already unmade an unlanded commit).
    putBack();
    throw e;
  }
}

// ── THE KEEP TICK'S TWO HALVES: PREPARE OFF THE TOWN LOCK, LAND UNDER IT (POS-1166) ──
//
// Darko, 2026-12-02: "queue pos 1166 to rivet, hotfix"; Wright: "a resident's write never waits on a whole-ledger verify"; Rivet,
// sketch (a): full verification on a frozen snapshot outside town.lock, the lock retaken only to land against the same arrival
// head. The keep tick (deploy/office-keep.sh § the mint plan) runs mintFromStore's first three steps here, on ITS OWN snapshot
// clone at the arrival head, with no lock: decide from the store, sign onto the snapshot's export, run the town's full verifier
// over it. It writes the plan (the store head it decided against and the signatures of the lines it signed) and leaves the signed
// bytes in the snapshot. The shared clone is never written here, so nothing in-progress is ever live.
//
// Under the lock, the keep puts the snapshot's exact verified bytes into the shared clone only when that clone still stands on the
// same clean arrival head, and `landPlannedMint` does step 4: inside one short write transaction it re-reads the chain's head, and if
// it is not the head the plan decided against nothing lands (MOVED); else it inserts the rows and lands the commit, the store
// committing last, exactly as mintFromStore does. A lost push race unmakes the commit (penCommit) and nothing is decided again in
// this tick: a plan is never re-signed onto another tail, and the next tick decides from the new head.

/** A plan, or a snapshot (POS-1912), another writer overtook: nothing landed, and it is the caller's to decide again (the CLI's exit 4). */
const stale = (message) => Object.assign(new Error(message), { stale: true });

/**
 * THE STORE IS AHEAD OF THE SNAPSHOT: DID THE RECORD MOVE, OR DID THE EXPORT LOSE LINES? (POS-1912)
 *
 * The plan is made off the town lock, so another writer (a stake, a gift) may land after the snapshot was cut: its line is in the
 * store and in the town, and not in the snapshot. That is ordinary. A line the store holds and the town does not is a lost line,
 * and stays a refusal. `rows` are the store's lines, read BEFORE this looks at the town (a stamped write commits git before the
 * store, § the pen's transaction, so a line the store shows is already in the shared clone's commit). True only when ALL hold:
 *   · the store holds more lines than the snapshot's ledger;
 *   · the ledger COMMITTED in the shared clone (never its working tree, which a writer may be halfway through) begins with the
 *     snapshot's exact bytes: nothing was changed or taken away, only added to;
 *   · that committed ledger carries every line the store holds, each one byte for byte at its own place.
 * Anything else, a read that fails included, is false, and the caller refuses as it always did. True lets nothing be minted: it
 * only says that a new snapshot is worth planning from, and that plan meets every one of the same checks.
 */
export function recordMovedPast(snapshot, shared, rows, engine) {
  try {
    const held = readFileSync(join(snapshot, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
    if (rows.length <= engine.parseStampLedger(held).length) return false;
    // the ledger is over 10 MB: Node's 1 MB default would fail this read, and every moved record would read as a lost line
    const now = execFileSync("git", ["-C", shared, "cat-file", "blob", "HEAD:WHITE_PAGES/stamp-ledger.md"], { encoding: "utf8", maxBuffer: 1 << 29 });
    if (!now.startsWith(held)) return false;
    const town = engine.parseStampLedger(now);
    return rows.every((r, i) => town[i]?.raw === r.raw);
  } catch { return false; }
}

const movedPast = () => stale("the town's record moved after this snapshot was taken (another writer's lines are in the store and in the town's committed ledger, and not in the snapshot); nothing was signed or written: plan again from a new snapshot");

/**
 * Steps 1–3 of mintFromStore on a snapshot clone, no lock and no write transaction: `{ appended: 0, summary }` or a plan. With
 * `shared` (the crossing names the shared town clone; the keep tick does not), a store that is ahead of the snapshot because the
 * record moved (§ recordMovedPast) is thrown as stale, the caller's to plan again; without it, and for a line truly lost, the
 * refusal is stampRowsPast's own.
 */
export async function prepareMint(clone, { keyPem, env = process.env, engine = null, verify = null, shared = null } = {}) {
  const eng = engine ?? await engineOf(clone);
  const { officeRead, officeWrite } = (await import("../../src/world2-pen.mjs")).penFor(PEN_CALLERS.stampMintRun);
  // POS-1546: the same verifier and key plan mintFromStore uses, from the caller's env (UAT's handoff; null in production)
  const verifyLedger = verify ?? await pinnedVerifier(clone, { env });
  const keyPlan = await stampKeyPlanFor(clone, env);
  try {
    await officeWrite((client) => syncStampLinesVia(client, clone, { engine: eng, env, keyPlan }), { env });
  } catch (e) {
    if (shared) {
      const rows = await officeRead((client) => stampLinesVia(client), { env }).catch(() => null);
      if (rows && recordMovedPast(clone, shared, rows, eng)) throw movedPast();
    }
    throw e;
  }
  const { inputs, entries } = await officeRead(async (client) =>
    ({ inputs: await mintInputsVia(client), entries: await stampLinesVia(client) }), { env });
  // POS-1912: a line that landed between the store's sync above and this read, the same race a moment later
  if (shared && recordMovedPast(clone, shared, entries, eng)) throw movedPast();
  if (!inputs.rooms.size) throw new Error("town_rooms is empty: the store has no key base yet (apply 067 and run the town-index ingest)");
  if (!inputs.mailLines.length) throw new Error("town_mail_lines is empty: the store has no deliveries yet (apply 067 and run the town-index ingest)");
  if (!entries.length) throw new Error("stamp_lines is empty: record the chain first (stamp-lines.mjs --sync)");
  const d = owedFromStore(eng, { entries, ...inputs });
  if (d.problems.length) throw new Error(`the recorded ledger diverges from the derivation; nothing appended\n${d.problems[0]}`);
  const last = entries.at(-1);
  const head = { seq: entries.length, canonical: last.canonical, sig: last.sig, seal: last.seal };
  // POS-1309: a plan that owes no mint still names the head it decided against, so the keep tick lands the tick's OWN lines (the
  // welcome, invite and bug-stage passes') through the store too (landPlannedMint with no signatures of its own), never by a raw
  // commit and a --sync after the push.
  if (!d.lines.length) return { appended: 0, head, sigs: [], summary: "stamp-ledger: up to date — nothing to mint" };
  eng.appendSigned(clone, d.lines, keyPem);
  // ONLY A GREEN VERIFY COMMITS (the ferry's POS-295 rule): the town's verifier over the snapshot's export, before anything lands
  const v = await verifyLedger(clone);
  if (!v.ok) throw new Error(`stamp-verify is red over the appended ledger; nothing committed\n${v.problems[0]}`);
  const fresh = stampRowsPast(clone, head, { engine: eng, env, keyPlan });
  if (fresh.length !== d.lines.length) throw new Error(`signed ${d.lines.length} line(s) and the export holds ${fresh.length} past the store; nothing committed`);
  return {
    appended: d.lines.length, head, sigs: fresh.map((r) => r[2]),
    summary: `stamp-ledger: appended ${d.lines.length} line(s) — ${d.mints} mint(s), ${d.moved} transfer(s), ${d.voided} void(s) (${d.recorded} already recorded), decided from the store`,
  };
}

/**
 * Step 4, under the caller's town lock, in the SHARED clone holding the plan's verified bytes: the store's head must still be the
 * plan's and the export's first rows past it must be exactly the lines the plan signed (the tick's own later lines, the welcome and
 * stage passes', may follow them and are recorded with them). Returns the landed summary, or throws with nothing landed.
 */
export async function landPlannedMint(clone, plan, { message = "mint: tick catch-up pass", env = process.env, engine = null } = {}) {
  const eng = engine ?? await engineOf(clone);
  const { officeWrite } = (await import("../../src/world2-pen.mjs")).penFor(PEN_CALLERS.stampMintRun);
  const ledger = join(clone, "WHITE_PAGES", "stamp-ledger.md");
  if (!plan?.head || !Array.isArray(plan.sigs))
    throw new Error("the plan names no store head (a plan written before POS-1309): nothing landed; the next tick plans again");
  // POS-1546: UAT's key plan from the caller's env, as mintFromStore and prepareMint load it (null in production)
  const keyPlan = await stampKeyPlanFor(clone, env);
  const fresh = stampRowsPast(clone, plan.head, { engine: eng, env, keyPlan });
  if (fresh.length < plan.sigs.length || plan.sigs.some((sig, i) => fresh[i][2] !== sig))
    throw new Error("the shared clone's export does not hold the lines the plan signed, past the plan's head; nothing landed");
  if (!fresh.length) return { appended: 0, recorded: 0, commit: null, summary: "stamp-ledger: nothing past the plan's head to land" };
  let out;
  const landed = { commit: undefined };
  try {
    out = await officeWrite(async (client) => {
      await lockStampLinesVia(client);
      const now = await stampHeadVia(client);
      if (!now || now.seq !== plan.head.seq || now.sig !== plan.head.sig) return MOVED;
      await insertStampRowsVia(client, fresh);
      await client.query("SELECT set_config('idle_in_transaction_session_timeout', $1, true)", [String(landTxMs(env))]);
      landed.commit = penCommit(clone, [ledger], message, { rebase: false });
      return { commit: landed.commit };
    }, { env });
  } catch (e) {
    if (e?.pen === LOST_RACE) throw stale("the plan's push lost a race (another writer landed on the town's main first); its commit is unmade and nothing is decided again in this tick: the next tick decides from the new head");
    if (landed.commit === undefined) throw e;
    // POS-1309: git landed and the store's COMMIT failed. The lines are the town's now; the next tick's prepare records them
    // (syncStampLinesVia, first), and nothing is minted twice. Said as LANDED, never as a failed mint.
    landedNotRecorded(landed.commit, e);
    return { appended: plan.sigs.length, recorded: 0, commit: landed.commit, unrecorded: true,
      summary: `stamp-ledger: landed ${plan.sigs.length} planned line(s) and ${fresh.length - plan.sigs.length} of the tick's own; the store did NOT record them (the next tick's prepare does)` };
  }
  if (out === MOVED) throw stale("the stamp chain's head moved since the plan was decided (another writer appended); nothing landed: the next tick decides from the new head");
  return { appended: plan.sigs.length, recorded: fresh.length, commit: out.commit, summary: `stamp-ledger: landed ${plan.sigs.length} planned line(s) (${fresh.length} recorded with the tick's own), decided from the store` };
}

const git = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();

// POS-1309: UNRECORDED_EXIT (5, stamp-lines.mjs) is a pass that LANDED and that the store did NOT record (§ landedNotRecorded):
// the keep tick reads it as landed-unrecorded and runs the recovery sync; the ferry's chain stops at its mint stage, as it did
// on this window before.

function arg(name, fallback = null) { const i = process.argv.indexOf(`--${name}`); return i === -1 ? fallback : process.argv[i + 1]; }

async function main() {
  const clone = resolve(arg("clone", process.env.TOWN_CLONE ?? process.cwd()));
  // POS-1166: the keep tick's two halves, and the crossing's (POS-1320). --prepare <plan> on a snapshot (no lock): exit 0 with the
  // plan written (or nothing owed), 1 refused; with --shared <the shared town clone> (the crossing, POS-1912), 4 when the record
  // moved after the snapshot was taken, nothing signed or written (§ recordMovedPast). --land <plan> in the shared clone, under the lock: exit 0 landed; 4 overtaken (the chain's head moved, or the push
  // lost its race), nothing landed; 1 refused, nothing landed; 5 LANDED and NOT recorded by the store (UNRECORDED_EXIT, POS-1309).
  // --append (the ferry): 0 landed, 1 refused, 5 landed and not recorded.
  const prepare = arg("prepare"), land = arg("land");
  if (prepare || land) {
    if (!existsSync(join(clone, "tools", "stamp-mint.mjs"))) { console.error(`no town clone with tools/stamp-mint.mjs at ${clone}`); return 1; }
    try {
      if (prepare) {
        const keyPath = arg("key");
        if (!keyPath || !existsSync(keyPath)) { console.error("--prepare needs --key <ed25519-private-pem>"); return 1; }
        const plan = await prepareMint(clone, { keyPem: readFileSync(keyPath, "utf8"), shared: arg("shared") });
        writeFileSync(prepare, `${JSON.stringify(plan)}\n`);
        console.log(plan.summary);
      } else {
        const out = await landPlannedMint(clone, JSON.parse(readFileSync(land, "utf8")), { message: arg("message", "mint: tick catch-up pass") });
        console.log(out.summary);
        if (out.unrecorded) return UNRECORDED_EXIT;
      }
      return 0;
    } catch (e) { console.error(`FATAL: ${e.message}`); return e?.stale ? 4 : 1; }
  }
  if (!process.argv.includes("--append")) { console.error("say --append, or --prepare <plan> / --land <plan> (the keep tick)"); return 1; }
  const keyPath = arg("key");
  if (!keyPath || !existsSync(keyPath)) { console.error("--append needs --key <ed25519-private-pem>"); return 1; }
  if (!existsSync(join(clone, "tools", "stamp-mint.mjs"))) { console.error(`no town clone with tools/stamp-mint.mjs at ${clone}`); return 1; }
  try {
    const out = await mintFromStore(clone, { keyPem: readFileSync(keyPath, "utf8"), message: arg("message", "mint: crossing pass") });
    console.log(out.summary);
    return out.unrecorded ? UNRECORDED_EXIT : 0;
  } catch (e) { console.error(`FATAL: ${e.message}`); return 1; }
}

// Entry guard: real paths, the junction lesson (town-index-ingest.mjs § entry guard).
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
// POS-1784: run as a command, the pen's pool is ended once main has answered, so the process exits on its own when its work is done
// instead of waiting out pg's idle timeout. The exit code is main's, whatever the ending does; imported, nothing here runs.
if (isMain) {
  process.exitCode = await main();
  try { await (await import("../../src/world2-pen.mjs")).endPen(); }
  catch (e) { console.error(`[stamp-mint-run] the pen's pool did not end cleanly: ${e?.message ?? e}`); }
}
