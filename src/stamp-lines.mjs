// stamp-lines.mjs — THE STAMP LEDGER'S CHAIN LIVES IN THE STORE (POS-341, Q1).
//
// Ruled by Darko, 2026-10-04: the signed append-only chain that proves the town's
// economy lives in the store (066, stamp_lines), appended by the pen IN THE SAME
// TRANSACTION as the act that writes it, and the town repo's
// WHITE_PAGES/stamp-ledger.md becomes its signed public export. This file is the
// writer, the reader and the verifier.
//
// ── THE PEN'S TRANSACTION ────────────────────────────────────────────────────
//
// Every ledger line is still signed by the town's own engine (appendSigned, the
// CLIs, the mint runner) into the clone's file under the town lock. What changes
// is the commit: `stampedCommit` opens ONE store transaction, records every line
// the file now holds past the store's last row (each one's seal recomputed and
// its signature verified), then runs the pen's git ceremony inside it. Git
// refuses (a push that can't land, a commit that fails), and the transaction
// rolls back with it: the store never holds a line the export lost. The store
// refuses (a forged or unsigned line, a changed past), and the commit never
// runs. The one window left is a git landing whose COMMIT then fails, which
// leaves the store BEHIND its export; the next stamped write or
// `stamp-lines.mjs --sync` records those lines (the store reads git), and the
// verifier says so until it does. It is answered as its own outcome, landed AND
// unrecorded, never a success and never a refusal (§ landedNotRecorded).
//
// ── THE SWITCH ───────────────────────────────────────────────────────────────
//
// `STAMP_LINES=store` turns the store write on. Unset, `stampedCommit` is the
// plain pen commit, exactly as before 066, and the rollback is unsetting it.
// Apply 066 before setting it.
//
// ── ONE ROW VOUCHES FOR THE WHOLE PAST ──────────────────────────────────────
//
// A line's signature is over its seal, and a seal is sha256(previous seal +
// canonical) from the town's genesis. So a file whose line N carries the same
// canonical and signature as the store's row N has the same N lines the store
// has, and only the lines after it are new. The verifier still walks the whole
// chain; the writer needs one row.
//
// ── UAT'S HANDOFF (POS-1214) ─────────────────────────────────────────────────
//
// On UAT only, STAMP_UAT_TRUST names a trust file (src/stamp-trust.mjs): the
// base key signs every line through the trusted seal `afterSeal`, and UAT's own
// public key signs every line after it, never either key on any line. The writer
// and the verifier here hold that one boundary by asking the town's own rule,
// the pinned stamp-verify.mjs § stampKeyPlan (POS-1213), which key verifies
// which line: the office draws no boundary of its own. Unset or empty, as in production,
// nothing is imported and every line verifies under the base key exactly as before.

import { createPublicKey, verify as edVerify } from "node:crypto";
import { PEN_CALLERS } from "./pen-caller-labels.mjs"; // POS-1697: this module's pen borrows say whose they are
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { importTownTool } from "./town-tool.mjs"; // POS-994: the town's modules are the office's pinned copies
import { StampTrustUnusable, uatHandoff, uatTrustRequested } from "./stamp-trust.mjs"; // POS-1214: UAT's trust, one policy for every verifier

import { NOT_LANDED, penCommit } from "./write.mjs";
import { errorSaid } from "./fault-words.mjs";
import { UNCONFIRMED, stampsHint, wentRead } from "./unconfirmed.mjs"; // POS-2046

const LEDGER_REL = join("WHITE_PAGES", "stamp-ledger.md");
const ledgerOf = (clone) => join(clone, LEDGER_REL);
const isLedger = (clone, p) => /(^|[\\/])WHITE_PAGES[\\/]stamp-ledger\.md$/.test(String(p));

/** Is the store write on? Only the exact value `store` turns it on. */
export const stampLinesOn = (env = process.env) => env.STAMP_LINES === "store";

/** The town's engine: the office's pinned copy, checked against the clone (POS-994; the one grammar, the one seal). */
export async function engineOf(clone) {
  return importTownTool(clone, "stamp-mint.mjs");
}

/** The town's public key, from the clone. */
export function pubkeyOf(clone) {
  const p = join(clone, "tools", "stamp-pubkey.pem");
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}

/**
 * The town's handoff rule, `stampKeyPlan(seals, basePem, handoff)` → `{ problems, keyAt(i), anchor }`
 * (POS-1213), from the office's PINNED stamp-verify.mjs, checked against the clone; loaded only when
 * UAT's trust is asked for in `env` (null otherwise: production imports nothing more). `keyPlan`, when
 * a caller already has it, is handed back as it is.
 */
export async function stampKeyPlanFor(clone, env = process.env, keyPlan = null) {
  if (keyPlan || !uatTrustRequested(env)) return keyPlan;
  return (await importTownTool(clone, "stamp-verify.mjs")).stampKeyPlan ?? null;
}

/**
 * UAT: the town's plan for these seals, or a refusal by name. A pinned verifier without the rule (pins
 * older than POS-1213) or a plan with problems never falls back to the base key alone.
 */
function handoffPlan(keyPlan, seals, basePem, handoff) {
  if (typeof keyPlan !== "function")
    throw new StampTrustUnusable(null, "the office's pinned town verifier has no stampKeyPlan (POS-1213's handoff), so the boundary can't be drawn");
  const plan = keyPlan(seals, basePem, handoff);
  if (plan.problems?.length || typeof plan.keyAt !== "function")
    throw new StampTrustUnusable(null, `the town's handoff rule refuses it: ${plan.problems?.length ? plan.problems.join("; ") : "no key plan"}`);
  return plan;
}

const rawOf = (r) => `${r.canonical} · sig: ${r.sig}`;

/** Every row, in ledger order, as parseStampLedger entries: `{ seq, canonical, sig, seal, raw }`. */
export async function stampLinesVia(q) {
  const { rows } = await q.query("SELECT seq, canonical, sig, seal FROM stamp_lines ORDER BY seq");
  return rows.map((r) => ({ ...r, raw: rawOf(r) }));
}

/** The seal a line takes after `prev` (null for the first line), by the town's own construction. */
export function sealAfter(engine, prev, canonical) {
  return prev == null ? engine.sealChain([canonical])[0] : engine.sha256hex(prev + canonical);
}

const sigOk = (key, seal, sig) => {
  try { return edVerify(null, Buffer.from(seal, "utf8"), key, Buffer.from(sig, "base64url")); }
  catch { return false; }
};

/**
 * The canonical text of the store's welcome rows, in ledger order (POS-495): the
 * quest rows date the welcome bundle by them. The LIKE only narrows; the town's
 * `classifyEntry` decides which are welcomes (quest-standing.mjs §
 * welcomeDatesFrom). Null when the store has no stamp_lines table (066 not
 * applied); an empty table is an empty list. SQL only.
 */
export async function welcomeLinesVia(q) {
  const { rows: [t] } = await q.query("SELECT to_regclass('stamp_lines') IS NOT NULL AS ok");
  if (!t?.ok) return null;
  const { rows } = await q.query("SELECT canonical FROM stamp_lines WHERE canonical LIKE '% · for: welcome:%' ORDER BY seq");
  return rows.map((r) => r.canonical);
}

/**
 * The canonical text of every QUEST PAYMENT the store holds (POS-976): the signed
 * `MINT → <handle> · <n> · for: quest:<quest-id>/<household-key> · by: the-town`
 * lines, in chain order. The same reader shape as welcomeLinesVia, for the same
 * reason: the town's classifyEntry reads the grammar, this only hands it the
 * lines. The store records a line only after its seal is recomputed and its
 * signature verified (§ the verifier), so a line here is a signed line. Null when
 * the store has no stamp_lines table (066 not applied); an empty table is an empty
 * list. SQL only.
 */
export async function questPayLinesVia(q) {
  const { rows: [t] } = await q.query("SELECT to_regclass('stamp_lines') IS NOT NULL AS ok");
  if (!t?.ok) return null;
  const { rows } = await q.query("SELECT canonical FROM stamp_lines WHERE canonical LIKE '% · for: quest:%/%' ORDER BY seq");
  return rows.map((r) => r.canonical);
}

/** The store's last row, `{ seq, canonical, sig, seal }` or null: one SQL read. */
export async function stampHeadVia(q) {
  const { rows: [head] } = await q.query("SELECT seq, canonical, sig, seal FROM stamp_lines ORDER BY seq DESC LIMIT 1");
  return head ? { ...head, seq: Number(head.seq) } : null;
}

/**
 * The rows the clone's ledger holds past `head` (the store's last row, or
 * null), each `[seq, canonical, sig, seal]`, with every seal recomputed and
 * every signature verified. PURE CPU over the file: no store, so a caller can
 * do it before it opens a transaction (Wright's review of #415: a write
 * transaction never spans non-SQL work). Throws, naming the line, on: a file
 * shorter than the store, a file whose line at the head is not the head (the
 * past moved), an unsigned line, or a signature that does not verify.
 */
export function stampRowsPast(clone, head, { engine, pubkeyPem = null, env = process.env, keyPlan = null }) {
  const pem = pubkeyPem ?? pubkeyOf(clone);
  if (!pem) throw new Error("no tools/stamp-pubkey.pem in the clone: a line's signature cannot be checked, so none is recorded");
  const key = createPublicKey(pem);
  // null in production (no STAMP_UAT_TRUST): every line below verifies under `key`, as before
  const handoff = uatHandoff({ env, clone, base: pem });
  const path = ledgerOf(clone);
  const entries = existsSync(path) ? engine.parseStampLedger(readFileSync(path, "utf8")) : [];
  const held = head ? Number(head.seq) : 0;
  if (entries.length < held)
    throw new Error(`the stamp ledger's export holds ${entries.length} lines and the store ${held}: the export lost lines the store recorded. Nothing was written.`);
  if (head) {
    const at = entries[held - 1];
    if (at.canonical !== head.canonical || at.sig !== head.sig)
      throw new Error(`the stamp ledger's line ${held} is not the line the store holds: its past changed, and it is append-only by town law. Nothing was written.`);
  }
  // UAT: the town's rule, over the whole chain, says which key verifies each new line
  let plan = null;
  if (handoff) {
    const seals = engine.sealChain(entries.map((e) => e.canonical));
    if (head && seals[held - 1] !== head.seal)
      throw new Error(`the stamp ledger's line ${held} does not seal to the store's row ${held}: the export's past is not the store's, so the trusted seal can't be placed. Nothing was written.`);
    plan = handoffPlan(keyPlan, seals, pem, handoff);
  }
  let prev = head?.seal ?? null;
  const fresh = [];
  for (let i = held; i < entries.length; i++) {
    const e = entries[i];
    if (!e.sig) throw new Error(`the stamp ledger's line ${i + 1} is UNSIGNED: the store records only signed lines. Nothing was written.`);
    const seal = sealAfter(engine, prev, e.canonical);
    const uat = plan !== null && i >= plan.anchor;
    if (!sigOk(plan ? plan.keyAt(i) : key, seal, e.sig))
      throw new Error(`the stamp ledger's line ${i + 1}: its signature does not verify over its seal${handoff ? (uat ? " under UAT's key (it is past the trusted seal)" : " under the base key (it is not past the trusted seal)") : ""}. Nothing was written.`);
    fresh.push([i + 1, e.canonical, e.sig, seal]);
    prev = seal;
  }
  return fresh;
}

/** The serialising lock every stamp_lines writer takes first, inside its transaction. */
export const lockStampLinesVia = (client) => client.query("SELECT pg_advisory_xact_lock(hashtext('stamp_lines'))");

/** Insert rows `stampRowsPast` computed: SQL only. */
export async function insertStampRowsVia(client, fresh) {
  for (let i = 0; i < fresh.length; i += 1000) {
    const c = fresh.slice(i, i + 1000);
    await client.query(
      `INSERT INTO stamp_lines (seq, canonical, sig, seal)
       SELECT * FROM unnest($1::int[], $2::text[], $3::text[], $4::text[])`,
      [c.map((r) => r[0]), c.map((r) => r[1]), c.map((r) => r[2]), c.map((r) => r[3])]);
  }
}

/**
 * Record every line the clone's ledger holds past the store's last row, inside
 * the caller's transaction: the lock, the head, `stampRowsPast`, the insert.
 * Refuses, writing nothing, as `stampRowsPast` does. Returns `{ held, inserted }`.
 * The rows are computed INSIDE the transaction here, which is right for the few
 * lines a pen commit carries; a caller with many lines (the mint) computes them
 * first with `stampRowsPast` and only inserts inside.
 */
export async function syncStampLinesVia(client, clone, { engine = null, pubkeyPem = null, env = process.env, keyPlan = null } = {}) {
  const eng = engine ?? await engineOf(clone);
  const plan = await stampKeyPlanFor(clone, env, keyPlan); // null in production
  await lockStampLinesVia(client);
  const head = await stampHeadVia(client);
  const fresh = stampRowsPast(clone, head, { engine: eng, pubkeyPem, env, keyPlan: plan });
  await insertStampRowsVia(client, fresh);
  return { held: head ? head.seq : 0, inserted: fresh.length };
}

/**
 * THE VERIFIER: the store's chain on its own (every seal recomputed from the
 * town's genesis, every signature verified), and the export byte for byte (the
 * file's entry lines, each exactly `canonical · sig: sig` of the row at its
 * position, no more and no fewer). `{ ok, problems, held, exported }`.
 */
export async function verifyStampLinesVia(q, clone, { engine = null, pubkeyPem = null, env = process.env, keyPlan = null } = {}) {
  const eng = engine ?? await engineOf(clone);
  const pem = pubkeyPem ?? pubkeyOf(clone);
  const problems = [];
  const rows = await stampLinesVia(q);
  // UAT only: the town's rule over the store's own chain (its seals recomputed from the canonicals).
  // Null in production (no STAMP_UAT_TRUST). Asked for and unusable, or refused by the town's rule:
  // one problem says why, and no signature is checked under the base key alone (that would only
  // call every UAT line forged).
  let plan = null, trustOk = true;
  try {
    const handoff = uatHandoff({ env, clone, base: pem });
    if (handoff) plan = handoffPlan(await stampKeyPlanFor(clone, env, keyPlan), eng.sealChain(rows.map((r) => r.canonical)), pem, handoff);
  } catch (e) { trustOk = false; problems.push(`store: ${e?.message ?? e}`); }
  if (!pem) problems.push("no tools/stamp-pubkey.pem: the store's signatures were not checked");
  const key = pem && trustOk ? createPublicKey(pem) : null;
  let prev = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (Number(r.seq) !== i + 1) { problems.push(`store: row ${i + 1} carries seq ${r.seq}: the chain has a gap`); break; }
    const seal = sealAfter(eng, prev, r.canonical);
    if (seal !== r.seal) { problems.push(`store: line ${r.seq}'s seal is not the chain's`); break; }
    // UAT: the key the town's rule names for this line (the base key through the trusted seal, UAT's after it)
    if (key && !sigOk(plan ? plan.keyAt(i) : key, seal, r.sig)) {
      problems.push(`store: line ${r.seq}'s signature does not verify${plan ? (i >= plan.anchor ? " under UAT's key (it is past the trusted seal)" : " under the base key (it is not past the trusted seal)") : ""}`);
      break;
    }
    prev = seal;
  }
  const path = ledgerOf(clone);
  const exported = existsSync(path) ? eng.parseStampLedger(readFileSync(path, "utf8")) : [];
  const n = Math.min(rows.length, exported.length);
  for (let i = 0; i < n; i++)
    if (exported[i].raw !== rows[i].raw) { problems.push(`export: line ${i + 1} differs from the store's\n  store : ${rows[i].raw}\n  export: ${exported[i].raw}`); break; }
  if (exported.length > rows.length) problems.push(`export: ${exported.length - rows.length} line(s) past the store's ${rows.length} (the store is behind its export: run stamp-lines.mjs --sync)`);
  if (exported.length < rows.length) problems.push(`export: ${rows.length - exported.length} line(s) the store holds are missing from the export`);
  return { ok: problems.length === 0, problems, held: rows.length, exported: exported.length };
}

/**
 * THE PEN'S COMMIT WHEN IT CARRIES LEDGER LINES. With the switch on and the
 * ledger among `addPaths`: one store transaction records the new lines, then
 * the git ceremony runs inside it, and either both land or neither does (see
 * the header). Otherwise it is `penCommit`. Async: callers await it.
 */
export async function stampedCommit(clone, addPaths, message, { env = process.env, engine = null, log = (l) => console.error(l) } = {}) {
  if (!stampLinesOn(env) || !addPaths.some((p) => isLedger(clone, p))) return penCommit(clone, addPaths, message);
  const { officeWrite } = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.stampLines);
  const eng = engine ?? await engineOf(clone);
  const keyPlan = await stampKeyPlanFor(clone, env); // UAT only, loaded before the transaction; null in production
  const landed = { commit: undefined };
  try {
    return await officeWrite(async (client) => {
      await syncStampLinesVia(client, clone, { engine: eng, env, keyPlan });
      const commit = penCommit(clone, addPaths, message);
      landed.commit = commit;
      // A lost race rebases the commit onto the remote: every line it carries is
      // recorded again here (a no-op when the rebase brought none).
      await syncStampLinesVia(client, clone, { engine: eng, env, keyPlan });
      return commit;
    }, { env });
  } catch (e) {
    if (landed.commit === undefined) throw e;
    throw landedNotRecorded(landed.commit, e, log);
  }
}

/** The pen code of the one window's answer (§ landedNotRecorded): Git landed, the store did not record. */
export const LANDED_UNRECORDED = "landed-unrecorded";

/**
 * GIT LANDED, THE STORE DID NOT (POS-1309; § the header's one window). The pen's commit is on the town (or, with the push off,
 * in the clone), and the store's transaction then failed: its COMMIT, or a read after the push. The act HAPPENED: its lines are
 * in the signed export and the store is behind it. That is TWO truths, and the answer keeps both (Rivet, 2026-12-09 04:10Z):
 *   · the economic act landed, so nothing invites a replay: a retry would append the act again and pay twice;
 *   · the recording FAILED, so it is never a complete, successful store-mode landing: the store and its export disagree until
 *     the next stamped write, mint or `stamp-lines.mjs --sync` records the EXISTING signed suffix from git (never re-appended,
 *     never paid again).
 * So the window is its own outcome, neither a success nor a refusal. It logs the one line the operator reads in the journal
 * and answers an Error carrying `pen: LANDED_UNRECORDED` and the landed `commit`, which `stampedCommit` THROWS: a caller that
 * does not name the window keeps the answer it gave before POS-1309 (a trip, never a success), and a caller that names it
 * (`landStampedTold`, the mint runner, the keep tick) reports the landed act and the unrecorded store, explicitly.
 */
export function landedNotRecorded(commit, cause, log = (l) => console.error(l)) {
  // the store's own error is the journal's (fault-words.mjs § errorSaid), never the answer's: a door shows `defect` and `hint`
  log(`[stamp-lines] LANDED, NOT RECORDED: commit ${commit ?? "(nothing to commit)"} is the act's, and the store's transaction failed after it (${errorSaid(cause).split("\n")[0]}). The store is behind its export until the next stamped write or stamp-lines.mjs --sync records it; nothing is appended or paid again.`);
  return Object.assign(new Error(`landed, not recorded: commit ${commit} is the act's; the store's transaction failed after it`), {
    pen: LANDED_UNRECORDED, commit,
    defect: `the act landed as ${commit ?? "(no commit)"}, and the store did not record its lines: the store is behind its export`,
    hint: "do NOT retry the act: it happened, and a retry would pay twice. The next stamped write, mint or world2/tools/stamp-lines.mjs --sync records the existing lines from git.",
  });
}

/**
 * The exit of an operator command whose act LANDED and was NOT recorded: not 0 (not a complete store-mode landing), not 1 or 4
 * (nothing is to be decided or paid again). The mint runner, the keep tick, stamp-land, re-key and move-resident share it.
 */
export const UNRECORDED_EXIT = 5;

/** The window's answer as a caller reports it: `{ code, commit, defect, hint }`. */
export const unrecordedOf = (e) => ({ code: LANDED_UNRECORDED, commit: e.commit ?? null, defect: e.defect, hint: e.hint });

/** An unconfirmed landing (unconfirmed.mjs) that carries ledger lines says so in the words for stamps, and looks in "went" unless its exec knows better. */
const inStampWords = (e) => (e?.pen === UNCONFIRMED ? Object.assign(e, { hint: stampsHint(wentRead()) }) : e);

/** landOrRefuse for a stamped commit: a push that cannot land, or whose landing is not known (POS-2046), is the exec's answer, not a trip. */
export async function landStamped(clone, addPaths, message, opts = {}) {
  try { return await stampedCommit(clone, addPaths, message, opts); }
  catch (e) {
    // `movesStamps: false`: the ledger's line is a house's key, not stamps (a declaration, a join), so the pen's plain words stand
    if (opts.movesStamps !== false && addPaths.some((p) => isLedger(clone, p))) inStampWords(e);
    if (e?.pen !== NOT_LANDED && e?.pen !== UNCONFIRMED) throw e;
    return { error: { code: e.code, defect: e.defect, hint: e.hint } };
  }
}

/**
 * landStamped for a caller that reports the window itself (POS-1309): the commit's sha; `{ error }`, nothing landed; or
 * `{ unrecorded: { code, commit, defect, hint } }`, the act LANDED as `commit` and the store did not record it.
 */
export async function landStampedTold(clone, addPaths, message, opts = {}) {
  try { return await landStamped(clone, addPaths, message, opts); }
  catch (e) {
    if (e?.pen !== LANDED_UNRECORDED) throw e;
    return { unrecorded: unrecordedOf(e) };
  }
}

// ── A STAMPED COMMIT PLANNED OUTSIDE THE TRANSACTION (POS-349) ──────────────
//
// A ballot stake writes its vote and records its ledger lines in ONE store
// transaction, and a write transaction never spans non-SQL work (Wright's
// review of #415, after the 30 s idle budget killed the mint pass that held
// one across its verify). So the rows are computed first, with no transaction
// open (`planStampedCommit`: the store's head, one read, then every seal and
// signature over the export past it), and the caller's transaction only
// re-reads the head, inserts and lands (`landPlannedVia`). A head that moved
// in between answers `{ moved: true }` and the caller decides again.

/** The plan, or null with the switch off: `{ head, rows }`. Reads the store once; computes outside any transaction. */
export async function planStampedCommit(clone, { env = process.env, engine = null } = {}) {
  if (!stampLinesOn(env)) return null;
  const { officeRead } = (await import("./world2-pen.mjs")).penFor(PEN_CALLERS.stampLines);
  const eng = engine ?? await engineOf(clone);
  const head = await officeRead((q) => stampHeadVia(q), { env });
  const keyPlan = await stampKeyPlanFor(clone, env); // UAT only; null in production, and the plan carries nothing more
  return { head, rows: stampRowsPast(clone, head, { engine: eng, env, keyPlan }), engine: eng, ...(keyPlan ? { keyPlan } : {}) };
}

// The push is the one non-SQL step inside: the store commits only after git
// lands, so a push that cannot land rolls the store back (§ the header). A
// slow network can outlast the store's idle budget, so the landing
// transaction names its own (WORLD2_PG_LAND_TX_MS, as the mint runner does).
const LAND_TX_MS_DEFAULT = 120_000;
const landTxMs = (env) => { const n = Number(env.WORLD2_PG_LAND_TX_MS); return Number.isFinite(n) && n > 0 ? n : LAND_TX_MS_DEFAULT; };

/**
 * Land a planned commit on the CALLER's transaction: the lock, the head
 * re-read (moved: `{ moved: true }`, nothing done), the rows, the push.
 * `{ commit }`, or `{ error }` for a push that cannot land (the caller rolls
 * back). With no plan (the switch off) it is the plain pen commit.
 */
export async function landPlannedVia(client, clone, plan, addPaths, message, { env = process.env } = {}) {
  if (plan) {
    await lockStampLinesVia(client);
    const now = await stampHeadVia(client);
    if ((now?.seq ?? 0) !== (plan.head?.seq ?? 0) || (now?.sig ?? null) !== (plan.head?.sig ?? null)) return { moved: true };
    await insertStampRowsVia(client, plan.rows);
  }
  await client.query("SELECT set_config('idle_in_transaction_session_timeout', $1, true)", [String(landTxMs(env))]);
  const base = gitIn(clone, "rev-parse", "HEAD");
  let commit;
  try { commit = penCommit(clone, addPaths, message); } catch (e) { return notLanded(e); }
  // A lost push race rebases the commit onto the remote's: the lines it brought
  // in are recorded too (none, in the town lock's ordinary case). POS-1309: the
  // commit is on the town now, so a failure here is the one window, said with the
  // landed commit (§ landedNotRecorded), never a refusal a caller would retry.
  try {
    if (plan && commit && gitIn(clone, "rev-parse", `${commit}^`) !== base) await syncStampLinesVia(client, clone, { engine: plan.engine, env, keyPlan: plan.keyPlan ?? null });
  } catch (e) { throw landedNotRecorded(commit, e); }
  return { commit };
}

const gitIn = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
// An unconfirmed push is THROWN, never answered here (POS-2046): a caller that reads `{ error }` says nothing was recorded, and this
// one may have been. It carries its own code, defect and hint, which the vote's exec and the event's relay as their answer.
const notLanded = (e) => {
  if (e?.pen !== NOT_LANDED) throw inStampWords(e);
  return { error: { code: e.code, defect: e.defect, hint: e.hint } };
};
