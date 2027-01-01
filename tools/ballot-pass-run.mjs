#!/usr/bin/env node
// ballot-pass-run.mjs — the crossing's ballot sweep, judged from the office's
// record (POS-349). It replaces the town's tools/ballot-pass.mjs in the ferry
// unit (deploy/postmark-ferry.service); the town's pass stays in its repo,
// unused, until a town lane retires it.
//
//   node tools/ballot-pass-run.mjs --key FILE [--town PATH] [--date YYYY-MM-DD]
//
//   --town defaults to the working directory (the ferry runs it from inside
//   the town clone). env: the office's store (WORLD2_PG / WORLD2_PG_URL, the
//   pen's own), TOWN_PUSH=1 and BOT_NAME/BOT_EMAIL for the pen, TOWN_TZ.
//
// ── WHAT IT KEEPS FROM THE TOWN'S PASS, BYTE FOR BYTE ───────────────────────
//
// It reads the same letters (WHITE_PAGES/postmaster/inbox/, strict
// frontmatter: stake_topic / stake_candidate / stake_stamps), writes the same
// stake and first-stake mint lines (the town's own builders, through
// src/ballots-store.mjs § stakeInStore) and the same receipt letters (the
// town's words and file names, below), and never processes a letter twice.
//
// ── WHAT CHANGED ────────────────────────────────────────────────────────────
//
//   · The clip is judged from the store: the ballot post and its votes (the
//     town engine's law, the ledger as its input). Each landed stake is a
//     vote act and the resident's response, written in the same transaction.
//   · Each ballot is landed by the pen on its own, ledger line and receipt in
//     one commit, after the town's own verifier passes it, and the store
//     commits after the push (Wright's S2). The ferry's commit step after this
//     pass then finds nothing of the pass's left to commit.
//   · A letter is also skipped when the store holds a vote carrying its
//     `mail:<letter-id>`.
//   · A stake the store cannot judge right now (the record unreachable, the
//     file and the post disagreeing, the votes and the ledger disagreeing) is
//     HELD: no receipt, nothing written, and the next crossing reads it again.
//     A held letter is printed by name; the exit stays 0, as the town's pass
//     kept it for a malformed ballot, so mail and the mint are never held
//     hostage by one ballot.
//
// Exit 0 unless the machinery itself trips.

import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, realpathSync, rmSync, copyFileSync, lstatSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { importTownTool, isPinStop, townToolArgv } from "../src/town-tool.mjs"; // POS-994: the town's mint and verifier are the office's pinned copies

import { penTransaction } from "../src/write.mjs";
import { landStamped } from "../src/stamp-lines.mjs";
import { stakeInStore, landPlannedStake, ballotsWithVotes } from "../src/ballots-store.mjs";
import { stakesOf } from "../src/ballots.mjs";
import { isUnconfirmed } from "../src/unconfirmed.mjs"; // POS-2046
import { runTool } from "./town-tool-sandbox.mjs"; // POS-1320: the plan's per-stake verify, in the snapshot profile

const OFFICE = "postmaster";

// ── the town's own parsing and receipts (tools/ballot-pass.mjs), unchanged ───

export function parseFrontmatter(text) {
  const t = text.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  if (!t.startsWith("---\n")) return null;
  const end = t.indexOf("\n---", 4);
  if (end === -1) return null;
  const fields = {};
  for (const line of t.slice(4, end).split("\n")) {
    // The lookahead keeps the value from starting on a space `\s*` could have taken (POS-877); the
    // old `\s*(.*)$` was quadratic on a line `.` can't finish. Trimmed below.
    const m = /^([A-Za-z_][A-Za-z0-9_-]*):\s*(?!\s)(.*)$/.exec(line);
    if (m) fields[m[1]] = m[2].trim();
  }
  return fields;
}

function receiptedIds(repo) {
  const ids = new Set();
  const scan = (dir) => {
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".md")) continue;
      const fm = parseFrontmatter(readFileSync(join(dir, f), "utf8"));
      if (fm?.receipt_for) ids.add(fm.receipt_for);
    }
  };
  scan(join(repo, "WHITE_PAGES", OFFICE, "outbox"));
  return { ids, hasDelivered: (voter, letterId) => {
    const dir = join(repo, "WHITE_PAGES", voter, "inbox");
    if (!existsSync(dir)) return false;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".md") || !f.includes("receipt")) continue;
      const fm = parseFrontmatter(readFileSync(join(dir, f), "utf8"));
      if (fm?.receipt_for === letterId) return true;
    }
    return false;
  } };
}

function writeReceipt(repo, { voter, ballotId, date, lines }) {
  const outbox = join(repo, "WHITE_PAGES", OFFICE, "outbox");
  if (!existsSync(outbox)) mkdirSync(outbox, { recursive: true });
  const slug = `ballot-receipt-${ballotId.slice(0, 48).replace(/[^a-z0-9-]/g, "")}`;
  const file = join(outbox, `letter-${date}-to-${voter}-${slug}.md`);
  if (existsSync(file)) return null; // already receipted this crossing
  const id = `${OFFICE}-${date}-to-${voter}-${slug}`;
  const fm = `---\nid: ${id}\nfrom: ${OFFICE}\nto: ${voter}\ndate: ${date}\nthread: ${ballotId}\nreceipt_for: ${ballotId}\n---\n\n`;
  writeFileSync(file, fm + lines.join("\n") + "\n");
  return file;
}

const landedLines = (fm, r) => [
  `Your ballot landed. **${r.applied} of ${r.requested}** stamp(s) staked on **${fm.stake_candidate}** (${fm.stake_topic}).`,
  r.clipped ? `The rest were clipped — your household's headroom on this candidate was ${r.household_headroom_before}; the unapplied stamps never left your balance.` : "Nothing was clipped.",
  r.vote_minted ? "Casting your first stake on this topic minted you +1 stamp (rule 4)." : "",
  `Household headroom left on this candidate: ${r.household_headroom_after}. Your balance: ${r.balance_after}.`,
  choiceLine(r.choice),
].filter(Boolean);
// POS-983 (point 6): the choice in its own words (credit, note, link, when its ballot gives any) and
// how many households back it now, from the stake's own answer (ballots.mjs § choiceStanding): one
// line, on a landed receipt and a zero one alike. A bare-name ballot's line is its count alone.
function choiceLine(c) {
  if (!c) return "";
  const n = Number(c.backing_households) || 0;
  const words = [c.credit ? `by ${c.credit}` : "", c.note ?? "", c.link ?? "",
    `${n} household${n === 1 ? "" : "s"} backing it, ${Number(c.staked) || 0} stamp(s) staked`].filter(Boolean);
  return `**${c.candidate}**: ${words.join(" · ")}`;
}
const zeroLines = (r) => [
  `Your ballot was read but **no stamps could apply**: ${r.reason}.`,
  "Nothing left your balance. You can stake a different candidate, or rest easy — a read ballot is a counted voice even at zero.",
  choiceLine(r.choice),
].filter(Boolean);
const refusedLines = (e) => [
  `Your ballot could not be applied: **${e.defect ?? e.message}**.`,
  e.hint ? `Hint: ${e.hint}.` : "",
  "Fix and send again — the ferry carries corrections at every crossing (sender-fixes-own, standing policy).",
].filter(Boolean);

// ── the pass ────────────────────────────────────────────────────────────────

/**
 * The town's verifier over the working tree, as the ferry runs it: the office's
 * pinned copy (POS-994), checked against the clone and handed the clone by name.
 * A pin stop is a failed verification, saying why.
 */
function townVerifies(repo) {
  let argv;
  try { argv = townToolArgv(repo, "stamp-verify.mjs"); }
  catch (e) { if (isPinStop(e)) return { ok: false, out: e.message }; throw e; }
  const r = spawnSync(process.execPath, argv, { cwd: repo, encoding: "utf8" });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(-3).join(" | ") };
}

/**
 * THE PLAN'S PER-STAKE VERIFY, IN THE KEYLESS SANDBOX (POS-1320, #1363): the same strict whole-ledger check as townVerifies, but
 * run by the snapshot profile (tools/town-tool-sandbox.mjs verify-snapshot, deploy/postmark-town-verify-snapshot@.service), never
 * in this process's environment. The plan's ledger after this stake is laid over the crossing's read-only snapshot `tree` (the
 * one verify input a stake changes; its receipt is mail, which the verifier does not read), never through a link, and the pinned
 * verifier runs there. Strict: no owed tolerance. A pin stop, or a sandbox that does not answer, is a failed verification, saying
 * why, as townVerifies says a pin stop.
 */
export function snapshotVerifies(tree, { socketPath } = {}) {
  const ledger = (dir) => join(dir, "WHITE_PAGES", "stamp-ledger.md");
  return async (repo) => {
    for (const p of [ledger(repo), ledger(tree)])
      if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) return { ok: false, out: `${p} is a symlink: nothing is laid over the snapshot` };
    copyFileSync(ledger(repo), ledger(tree));
    const r = await runTool("verify-snapshot", tree, { echo: false, ...(socketPath ? { socketPath } : {}) });
    const said = String(r.said ?? "").trim().split("\n").slice(-3).join(" | ");
    return { ok: r.code === 0, out: r.code === 0 ? said : (r.why ?? (said || `verify-snapshot exited ${r.code}`)) };
  };
}

/** The letters the store already holds a vote for, by `mail:<id>`. */
async function storeMailIds(env) {
  const ids = new Set();
  for (const { votes } of await ballotsWithVotes({ env }))
    for (const s of stakesOf(votes)) if (String(s.via ?? "").startsWith("mail:")) ids.add(s.via.slice(5));
  return ids;
}

/**
 * The ballot letters this pass has not yet answered, in the inbox's order: `[{ fm, ballotId, voter }]`. A letter is answered when
 * the ledger holds its stake, the store a vote carrying its `mail:<id>`, or the office's outbox or the voter's inbox its receipt.
 */
async function pendingBallots(repo, env) {
  const inbox = join(repo, "WHITE_PAGES", OFFICE, "inbox");
  if (!existsSync(inbox)) return [];
  const { parseStampLedger, classifyEntry } = await importTownTool(repo, "stamp-mint.mjs"); // POS-994: the pinned copy
  const ledgerPath = join(repo, "WHITE_PAGES", "stamp-ledger.md");
  const staked = new Set();
  if (existsSync(ledgerPath)) {
    for (const e of parseStampLedger(readFileSync(ledgerPath, "utf8"))) {
      const c = classifyEntry(e.canonical);
      if (c.kind === "stake" && c.via.startsWith("mail:")) staked.add(c.via.slice(5));
    }
  }
  const inStore = await storeMailIds(env);
  const receipts = receiptedIds(repo);
  const pending = [];
  for (const f of readdirSync(inbox).sort()) {
    if (!f.endsWith(".md")) continue;
    const fm = parseFrontmatter(readFileSync(join(inbox, f), "utf8"));
    if (!fm || !fm.stake_topic) continue; // not a ballot letter
    const ballotId = fm.id ?? f.replace(/\.md$/, "");
    const voter = fm.from;
    if (!voter) continue;
    if (staked.has(ballotId) || inStore.has(ballotId) || receipts.ids.has(ballotId) || receipts.hasDelivered(voter, ballotId)) continue;
    pending.push({ fm, ballotId, voter });
  }
  return pending;
}

export async function ballotPassRun(repo, keyPem, date, { env = process.env, verify = townVerifies } = {}) {
  // `unrecorded` (POS-1309's B): a stake that LANDED and that the store did not record, said by name, never held or retried
  const out = { processed: 0, receipts: 0, held: [], unrecorded: [] };
  for (const { fm, ballotId, voter } of await pendingBallots(repo, env)) {
    out.processed++;
    let receiptFile = null;
    const message = `ballot: crossing pass (${ballotId})`;
    // A landed stake: its receipt is written and the town's verifier run with
    // NO store transaction open (the verify takes seconds); the stake's short
    // transaction then lands ledger and receipt in one commit with the vote and
    // its stamp_lines rows (src/ballots-store.mjs § stakeInStore).
    const prepare = async (res) => {
      receiptFile = writeReceipt(repo, { voter, ballotId, date, lines: landedLines(fm, res) });
      const v = await verify(repo);
      if (!v.ok) return { error: { code: 409, defect: "the town's verifier refused this ballot's line", hint: v.out, held: true } };
      const made = receiptFile;
      return { paths: made ? [made] : [], undo: () => { if (made && existsSync(made)) rmSync(made); receiptFile = null; } };
    };
    // A receipt alone (a zero fill, a refusal) carries no ledger line: the pen's
    // plain commit, no store transaction.
    const land = async (lines) => {
      receiptFile = writeReceipt(repo, { voter, ballotId, date, lines });
      if (!receiptFile) return { commit: null };
      const commit = await landStamped(repo, [receiptFile], message, { env });
      return commit?.error ? commit : { commit };
    };
    const r = await penTransaction(repo, async () => {
      try {
        const res = await stakeInStore({ clone: repo, keyPem, env, prepare, commit: { message: () => message },
          payload: { handle: voter, topic: fm.stake_topic, candidate: fm.stake_candidate, n: fm.stake_stamps, via: `mail:${ballotId}`, date } });
        // POS-1309: the stake LANDED and the store did not record it (ballots-store.mjs § the one window). Never "held,
        // nothing written": the ledger holds it, so the next crossing skips this letter, and the pass says what happened
        if (res.unrecorded) return { unrecorded: { ...res.unrecorded } };
        if (res.applied > 0) return { landed: res };
        const done = await land(zeroLines(res));
        return done?.error ? { error: done.error } : { landed: res };
      } catch (e) {
        if (!e?.code) throw e;
        if (e.held || e.code >= 500) return { error: { code: e.code, defect: e.defect, hint: e.hint, held: true } };
        const done = await land(refusedLines(e));
        return done?.error ? { error: done.error } : { refused: e.defect };
      }
    });
    if (r.unrecorded) { out.unrecorded.push({ letter: ballotId, ...r.unrecorded }); continue; }
    if (r.error) { out.held.push({ letter: ballotId, defect: r.error.defect, hint: r.error.hint }); continue; }
    if (receiptFile) out.receipts++;
  }
  return out;
}

// ── THE CROSSING'S TWO HALVES: PLAN OFF THE TOWN LOCK, LAND UNDER IT (POS-1320) ──
//
// Wright, on Darko's word of 2026-12-07: "at the two daily crossings the ferry checks the whole stamp record on a snapshot with the
// town's lock released, and lands only on a record that has not moved, the shape POS-1166 used for the keeping tick." The pass
// above verifies every applied stake with the town's whole-ledger verify, so in the ferry it ran under the lock once per ballot.
//
// PLAN (--plan, on the crossing's snapshot clone, no lock): each ballot is judged and signed, its receipt written and the town's
// verify run, all on the snapshot, exactly as ballotPassRun does, but no store transaction is opened (stakeInStore's planOnly): the
// plan records the vote it would cast, the post and votes it judged against, the snapshot's ledger after its lines and its
// receipt. Nothing reaches the store or the shared clone. A ballot is planned against the votes the store holds, so a SECOND
// ballot on a topic already planned in this round is deferred: it is judged in the next round, after the first has landed
// (the shell plans again from the new head), never against a vote that is not yet the record's.
//
// LAND (--land, in the SHARED clone, under the lock, after the shell has checked that the clone still stands on the snapshot's
// commit and landed the mint): each item in order, one pen transaction each. A stake puts the plan's exact verified ledger bytes
// in place (only over a ledger they extend) and its receipt, then lands behind two fences: the post and its votes must be what the
// plan judged, and the stamp chain's head what the store held (src/ballots-store.mjs § landPlannedStake); a receipt alone (a zero
// fill, a refusal) is the pen's plain commit, as before. The first item another writer overtook stops the landing: it and every
// item after it land nothing, are put back, and are read again at the next crossing, as a HELD ballot always was.

const ledgerOf = (repo) => join(repo, "WHITE_PAGES", "stamp-ledger.md");
const receiptOf = (repo, file) => (file ? { rel: relative(repo, file).replace(/\\/g, "/"), content: readFileSync(file, "utf8") } : null);

/**
 * Plan this round's ballots on `snapshot`; the ledger after each planned stake is kept in `planDir`. Writes nothing else. `verify`
 * has no default (#1363): the crossing's is snapshotVerifies, the sandbox's snapshot profile, and the plan has no direct route.
 */
export async function planBallotPass(snapshot, keyPem, date, { env = process.env, verify, planDir } = {}) {
  if (typeof verify !== "function") throw new Error("planBallotPass needs its verify (the crossing's: snapshotVerifies); it has no direct one");
  const out = { items: [], held: [], deferred: [] };
  const topics = new Set();
  for (const { fm, ballotId, voter } of await pendingBallots(snapshot, env)) {
    if (topics.has(fm.stake_topic)) { out.deferred.push(ballotId); continue; }
    const message = `ballot: crossing pass (${ballotId})`;
    let receiptFile = null;
    // No pen transaction on the snapshot to take a held stake back, so the item takes back its own (#1363 F2): its receipt, and the
    // ledger as the item found it, whatever ended it before it was planned, a refusal or a THROW (the receipt, the verify).
    const arrived = existsSync(ledgerOf(snapshot)) ? readFileSync(ledgerOf(snapshot), "utf8") : null;
    const takeBack = () => {
      if (receiptFile && existsSync(receiptFile)) rmSync(receiptFile);
      receiptFile = null;
      if (arrived != null && readFileSync(ledgerOf(snapshot), "utf8") !== arrived) writeFileSync(ledgerOf(snapshot), arrived);
    };
    const prepare = async (res) => {
      try {
        receiptFile = writeReceipt(snapshot, { voter, ballotId, date, lines: landedLines(fm, res) });
        const v = await verify(snapshot);
        if (!v.ok) {
          takeBack();
          return { error: { code: 409, defect: "the town's verifier refused this ballot's line", hint: v.out, held: true } };
        }
      } catch (e) { takeBack(); throw e; }
      const made = receiptFile;
      return { paths: made ? [made] : [], undo: () => { if (made && existsSync(made)) rmSync(made); receiptFile = null; } };
    };
    const receiptOnly = (lines) => {
      const f = writeReceipt(snapshot, { voter, ballotId, date, lines });
      if (f) out.items.push({ kind: "receipt", letter: ballotId, message, receipt: receiptOf(snapshot, f) });
    };
    try {
      const res = await stakeInStore({ clone: snapshot, keyPem, env, prepare, planOnly: true,
        payload: { handle: voter, topic: fm.stake_topic, candidate: fm.stake_candidate, n: fm.stake_stamps, via: `mail:${ballotId}`, date } });
      if (res.applied > 0) {
        const ledger = `ledger.${out.items.length}`;
        copyFileSync(ledgerOf(snapshot), join(planDir, ledger));
        const { paths, ...stake } = res.plan;
        out.items.push({ kind: "stake", letter: ballotId, message, ledger, receipt: receiptOf(snapshot, paths[0] ?? null), stake });
        topics.add(fm.stake_topic);
      } else receiptOnly(zeroLines(res));
    } catch (e) {
      takeBack();
      if (!e?.code) throw e;
      if (e.held || e.code >= 500) { out.held.push({ letter: ballotId, defect: e.defect, hint: e.hint }); continue; }
      receiptOnly(refusedLines(e));
    }
  }
  return out;
}

/**
 * Land `plan` in the shared clone `repo`, item by item, under the caller's lock. Answers `{ landed, receipts, overtaken, held,
 * unrecorded }`. `unrecorded` (#1363 M1; POS-1309's B): a stake whose push landed and whose store transaction then failed,
 * landPlannedStake's `{ recorded: false, landed: true, commit, unrecorded }`. Its commit is KEPT (it is the town's ledger now, so
 * it is not an error the pen's undo would take back), it is said as stakeInStore says it (do not stake it again; ballots-backfill
 * --check names it), it is never landed again, and the items after it land nothing this crossing and are read again.
 */
export async function landBallotPlan(repo, plan, planDir, { env = process.env } = {}) {
  const out = { landed: 0, receipts: 0, overtaken: [], held: [], unrecorded: [] };
  for (let i = 0; i < plan.items.length; i++) {
    const item = plan.items[i];
    const r = await penTransaction(repo, async () => {
      const receipt = item.receipt ? join(repo, item.receipt.rel) : null;
      if (receipt) {
        // a receipt already standing means another pass answered this letter since the plan: overtaken
        if (existsSync(receipt)) return { error: { overtaken: true, defect: "its receipt already stands in the town clone" } };
        mkdirSync(dirname(receipt), { recursive: true });
        writeFileSync(receipt, item.receipt.content);
      }
      if (item.kind === "stake") {
        const planned = readFileSync(join(planDir, item.ledger), "utf8");
        const now = existsSync(ledgerOf(repo)) ? readFileSync(ledgerOf(repo), "utf8") : "";
        if (!planned.startsWith(now)) return { error: { overtaken: true, defect: "the town clone's ledger is not the one this ballot was planned on" } };
        writeFileSync(ledgerOf(repo), planned);
        const done = await landPlannedStake({ clone: repo, plan: { ...item.stake, paths: receipt ? [receipt] : [] }, message: item.message, env });
        // B FIRST (POS-1309/c; Rivet on POS-1309, 2026-12-10): LANDED and not recorded is landPlannedStake's partial answer, not an
        // error, so the pen's undo leaves the landed commit where it is, and it is never taken for an ordinary success either
        if (done.recorded === false && done.landed === true) return { unrecorded: { ...done.unrecorded, commit: done.commit ?? done.unrecorded?.commit ?? null } };
        if (done.moved) return { error: { overtaken: true, defect: "the ballot or the stamp chain moved since the plan (another writer landed first)" } };
        return done.error ? { error: done.error } : { landed: true };
      }
      const commit = receipt ? await landStamped(repo, [receipt], item.message, { env }) : null;
      return commit?.error ? commit : { receipt: true };
    });
    if (r.error) {
      const rest = plan.items.slice(i).map((x) => x.letter);
      if (r.error.overtaken) out.overtaken.push(...rest.map((letter) => ({ letter, defect: r.error.defect })));
      else out.held.push(...rest.map((letter) => ({ letter, defect: r.error.defect, hint: r.error.hint })));
      break;
    }
    if (r.unrecorded) {
      const { defect, hint, commit } = r.unrecorded;
      out.unrecorded.push({ letter: item.letter, commit, defect, hint });
      if (item.receipt) out.receipts++;
      out.held.push(...plan.items.slice(i + 1).map((x) => ({ letter: x.letter, defect: "not landed after a stake the office's record did not take", hint: "read again at the next crossing" })));
      break;
    }
    if (r.landed) out.landed++;
    if (item.receipt) out.receipts++;
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (name) => { const i = argv.indexOf(name); return i !== -1 ? argv[i + 1] : null; };
  const repo = resolve(arg("--town") ?? process.cwd());
  // POS-2046: "nothing written" is not known of an unconfirmed landing; the next crossing reads the letter against the ledger either way
  const written = (h) => (isUnconfirmed(h) ? "it may be written" : "nothing written");
  const heldLine = (h, what) => console.error(`[ballot-pass] ${what} ${h.letter}: ${h.defect}${h.hint ? ` (${h.hint})` : ""} — ${written(h)}; the next crossing reads it again`);
  // POS-1320, the crossing's two halves. --land <plan>: the shared clone, under the lock; exit 0 whatever it held back (a held
  // ballot never holds the crossing), 1 if the machinery tripped.
  const landPlan = arg("--land");
  if (landPlan) {
    try {
      const r = await landBallotPlan(repo, JSON.parse(readFileSync(landPlan, "utf8")), dirname(resolve(landPlan)));
      console.log(`ballot-pass: ${r.landed} planned stake(s) landed, ${r.receipts} receipt(s) written`);
      // #1363 M1: landed in the town's ledger, not in the office's record: said by name, as the door's stake says it, never a trip
      for (const u of r.unrecorded) console.error(`[ballot-pass] LANDED, NOT RECORDED ${u.letter} (commit ${u.commit ?? "?"}): ${u.defect} — ${u.hint}`);
      for (const h of r.overtaken) heldLine(h, "OVERTAKEN");
      for (const h of r.held) heldLine(h, "HELD");
    } catch (e) { console.error(`ballot-pass tripped: ${e.message}`); process.exit(1); }
    process.exit(0);
  }
  const keyPath = arg("--key");
  if (!keyPath || !existsSync(keyPath)) { console.error("usage: ballot-pass-run.mjs --key FILE [--town PATH] [--date YYYY-MM-DD] [--plan FILE --snapshot TREE] | --land FILE [--town PATH]"); process.exit(1); }
  const date = arg("--date") ?? new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TOWN_TZ ?? "America/New_York" }).format(new Date());
  // --plan <file> --snapshot <tree>: the working clone, no lock. Writes the plan (and the ledger after each planned stake beside
  // it), and <file>.more when a ballot was deferred to the next round. Each stake's verify runs in the sandbox's snapshot profile
  // over <tree> (the crossing's snapshot), so --snapshot is required: there is no direct verify here. Exit 0 planned, 1 tripped.
  const planFile = arg("--plan");
  if (planFile) {
    const tree = arg("--snapshot");
    if (!tree) { console.error("ballot-pass-run --plan needs --snapshot <the crossing's snapshot tree>: its verifies run in the sandbox, never here"); process.exit(1); }
    try {
      const planDir = dirname(resolve(planFile));
      const r = await planBallotPass(repo, readFileSync(keyPath, "utf8"), date, { planDir, verify: snapshotVerifies(resolve(tree)) });
      writeFileSync(planFile, `${JSON.stringify(r)}\n`);
      if (r.deferred.length) writeFileSync(`${planFile}.more`, `${r.deferred.join("\n")}\n`);
      console.log(`ballot-pass: ${r.items.length} ballot(s) planned, ${r.deferred.length} deferred to the next round`);
      for (const h of r.held) heldLine(h, "HELD");
    } catch (e) { console.error(`ballot-pass tripped: ${e.message}`); process.exit(1); }
    process.exit(0);
  }
  try {
    const r = await ballotPassRun(repo, readFileSync(keyPath, "utf8"), date);
    console.log(`ballot-pass: ${r.processed} ballot(s) processed, ${r.receipts} receipt(s) written`);
    for (const h of r.held) heldLine(h, "HELD");
    for (const u of r.unrecorded) console.error(`[ballot-pass] LANDED, NOT RECORDED ${u.letter}: commit ${u.commit ?? "(unknown)"} — ${u.defect}; ${u.hint}`);
  } catch (e) { console.error(`ballot-pass tripped: ${e.message}`); process.exit(1); }
  process.exit(0);
}

// Script only when run as one (the realpath compare: deploy/welcome-pass.mjs § entry guard).
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) main();
