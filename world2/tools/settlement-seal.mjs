#!/usr/bin/env node
// settlement-seal.mjs — THE SETTLEMENT CROSSING PAYS EACH SAVED DECISION'S RETURNS, THEN SEALS IT, IN NUMBER ORDER (POS-1025/d).
//
//   node world2/tools/settlement-seal.mjs --through <window> --town-clone <clone> [--town-returns] [--dry-run]
//   env: WORLD2_CLEARING_URL = postgres://clearing_job:… (reads the decisions, writes the seals), the office pen's env for the
//        town's return (STAMP_KEY, TOWN_LOCK, …; src/town-return.mjs § runTownReturn)
//
//   EXIT: 0 sealed (or nothing to seal, or dry) · 1 BLOCKED or refused (by name, nothing sealed past it) · 2 cannot run
//
// ── THE RULINGS ─────────────────────────────────────────────────────────────
//
// Darko 2026-11-21 21:17 EST, POS-1025/d: "Save first, then pay." Wright 02:20Z: "Before any stamps move, the settlement durably
// records what it decided, so a retry repeats the same removals. Each payback carries a town-owned once-only id. Stakers are paid
// at the same moment as today, and POS-1138's rule is unchanged." Wright 03:26Z: "Windows keep closing (the candle stays
// independent), and the office seals the saved decisions in number order, so a blocked return holds the later seals until it
// clears", and "A held seal is a blocked settlement, and it alarms like one."
//
// ── WHAT IT DOES ────────────────────────────────────────────────────────────
//
// The clearing saves each window's decision (095 § 4, settlement_decisions): the header exactly as it will be sealed, the
// removal's day, and the town returns its removal makes. This tool, in the settlement crossing (the office's unit, which holds the
// town pen and the shared clearing pen), takes the saved decisions not sealed yet, lowest number first, up to `--through`:
//
//   1 · PAY. A decision with town returns pays them through POS-1138's writer (src/town-return.mjs § settleTownReturns →
//       runTownReturn → town-return-exec.mjs → the town's worldTownReturnApply), naming the SAVED removal `S<n>` and the SAVED
//       day, never this run's clock. The town's writer is once-only per removal (POS-1175: a repeat writes nothing and names the
//       first), so a retry after a failed seal pays nobody twice. Only with `--town-returns` and SETTLEMENT_DRY absent from the
//       environment (§ townReturnWrite, Wright 2026-11-19: "only on a real, non-dry crossing").
//   2 · THE GATE, unchanged (POS-1138): the live ledger is read after the return, and a mark still carrying stamps, or a ledger
//       that cannot be read with no write of this run reading the marks closed, HOLDS the return. A held return is a BLOCKED
//       settlement (Rivet 2026-11-22 03:47Z: "town-return held/unknown blocks the header; it does NOT become a different sealed
//       held-list removal outcome"): nothing is sealed for it or after it, the answer names its removal, its stakers and the
//       reason, and the next crossing retries the same decision. The decision is never changed and nothing is saved twice.
//   3 · SEAL. The saved header copied into world_snapshots, nothing read live (world-snapshot-seal.mjs § sealDecision), in its own
//       transaction, refused if an earlier decision is still unsealed.
//
// While a decision with town returns waits for its seal, the stake door refuses new stakes on the marks it removes (POS-1177/a,
// Darko 2026-11-21 23:46 EST: "Yes, refuse them"; mark-stake-lock.mjs § pendingRemovalOf), so the one return pays every stake
// there is, and the gate reads them home.
//
// DRY (`--dry-run`, or no `--town-returns`): nothing is paid, so nothing is sealed. The answer names what each decision would pay
// and seal; a decision with returns and no writer is never sealed.

import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { removalOf, settleTownReturns, liveLedgerOpen, townReturnWrite, runTownReturn } from "../../src/town-return.mjs";
import { sealDecision, UNSEALED_DECISIONS_SQL } from "./world-snapshot-seal.mjs";
import { preflightDecision, preflightWords } from "../../src/settlement-preflight.mjs";

export class SealRefusal extends Error {
  constructor(reason, detail, fields = {}) { super(`${reason}: ${detail}`); this.reason = reason; this.detail = detail; Object.assign(this, fields); }
}

const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);

/** Why a held return blocks its seal, in one sentence, from the gate's own answer (and the preflight's, POS-1292). PURE. */
export function blockedReason(settled, pre = null) {
  const err = settled?.receipt?.error;
  if (err?.defect === "funded-wrong-removal" && pre) return preflightWords(pre, { funded: err.funded ?? {} });
  if (err) return `the town's return did not land (${err.code ?? "?"}: ${err.defect ?? "no defect named"}), so its stamps are not home`;
  const marks = (settled?.held ?? []).flatMap((h) => Object.entries(h.open ?? {}).map(([m, n]) => `${m} (${n}✦)`));
  const standing = `stamps still stand on ${marks.join(", ") || "its marks"}, so the mark cannot leave yet (POS-1138)`;
  if (settled?.not_written) return `${settled.not_written}; ${settled.source === "unknown" ? settled.unknown : standing}`;
  if (settled?.source === "unknown") return settled.unknown;
  return `${standing} after the return`;
}

/**
 * Pay and seal the saved decisions through window `through`, in number order. `client` is the clearing pen's connection
 * (`query`); each seal is its own transaction. `write` is the town's writer (null: this run pays nothing); `read` the gate's
 * ledger read. → `{ status: "sealed"|"nothing-to-seal"|"dry"|"blocked", sealed: [...], blocked?, waiting? }`.
 */
export async function sealSaved(client, { through, townClone = null, write = null, why = null, read = liveLedgerOpen, dryRun = false, preflight = null } = {}) {
  const q = (t, a) => client.query(t, a);
  const { rows } = await q(UNSEALED_DECISIONS_SQL);
  const due = rows.filter((d) => through == null || Number(d.window_id) <= Number(through));
  // THE PREFLIGHT (POS-1292): each decision with town returns, against the World's own verdict rebuilt from its frozen header,
  // before any stamps go back. `preflight(q, d)` (settlement-preflight.mjs § preflightDecision, bound to the World repository by
  // the CLI); null asks nothing, as before. Its warnings ride the answer (`preflight`) for the crossing to escalate.
  const warnings = [];
  const ask = async (d) => (preflight && (parse(d.town_returns) ?? []).length ? preflight(q, d) : null);
  const warn = (pre, extra = {}) => {
    const words = pre ? preflightWords(pre, extra) : null;
    if (words) warnings.push({ settlement: pre.settlement, window: pre.window, status: pre.status, ...(pre.keeps?.length ? { keeps: pre.keeps } : {}),
      ...(pre.missing?.length ? { missing: pre.missing } : {}), ...(pre.why ? { why: pre.why } : {}), words });
  };
  const withWarnings = (out) => (warnings.length ? { ...out, preflight: warnings } : out);
  if (dryRun) {
    // a dry preflight reads and decides nothing: it names what each decision would be checked against, and pays and seals nothing
    const would = [];
    for (const d of due) {
      const returns = parse(d.town_returns) ?? [];
      warn(await ask(d), { dry: true });
      would.push({ window: Number(d.window_id), settlement: Number(d.settlement), day: d.day, digest: parse(d.header).digest,
        ...(returns.length ? { would_pay: { removal: removalOf(d.settlement), date: d.day, marks: [...new Set(returns.flatMap((r) => r.leaving))].sort() } } : {}) });
    }
    return withWarnings({ status: "dry", sealed: [], would });
  }
  const sealed = [];
  // A LATER REFUSAL KEEPS THE EARLIER WARNINGS (POS-1292 review): a decision that warned has paid and sealed, so no later crossing asks
  // it again; a seal refused after it carries its warnings on the error, for the refused answer (§ refusedAnswer) and the receipt
  try {
    for (const d of due) {
      const returns = parse(d.town_returns) ?? [];
      let paid = null;
      if (returns.length) {
        const pre = await ask(d);
        const keep = pre?.status === "disagrees" ? pre.keeps : [];
        // Without a writer (SETTLEMENT_DRY set to anything, or no --town-returns) nothing is paid and the gate alone decides, as on
        // w48: a mark with stamps still on it holds the return, and its seal waits. Refund before removal (POS-1138).
        const settled = await settleTownReturns({ targets: returns, removal: removalOf(d.settlement), date: d.day, townClone, write, read, keep });
        if (settled.held.length) {
          return withWarnings({ status: "blocked", sealed, blocked: blockedOf(d, { ...settled, ...(write ? {} : { not_written: why ?? "this run writes no town return" }) }, pre),
            waiting: due.filter((x) => Number(x.settlement) > Number(d.settlement)).map((x) => ({ window: Number(x.window_id), settlement: Number(x.settlement) })) });
        }
        // past the gate: a disagreement here paid nothing back on the marks the World keeps (none carried stamps), so it warns
        warn(pre);
        paid = paidOf(settled);
      }
      sealed.push({ ...(await sealOne(q, d)), ...(paid ? { town_return: paid } : {}) });
    }
  } catch (e) {
    if (warnings.length && e && typeof e === "object") e.preflight = warnings;
    throw e;
  }
  return withWarnings({ status: sealed.length ? "sealed" : "nothing-to-seal", sealed });
}

/** The CLI's refused answer for an error `sealSaved` threw: still a refusal, with the warnings it had already given (POS-1292). PURE. */
export function refusedAnswer(e) {
  const out = e instanceof SealRefusal
    ? { status: "refused", refused: e.reason, detail: e.detail }
    : { status: "refused", refused: "seal-tripped", detail: String(e?.message ?? e).slice(0, 600) };
  return Array.isArray(e?.preflight) && e.preflight.length ? { ...out, preflight: e.preflight } : out;
}

/** One seal, in its own transaction. */
async function sealOne(q, d) {
  await q("BEGIN");
  try {
    const h = await sealDecision(q, { windowId: Number(d.window_id) });
    await q("COMMIT");
    return { window: Number(d.window_id), settlement: Number(h.sealed_settlement), digest: h.digest, snapshot: Number(h.id), sealed_now: h.sealed_now };
  } catch (e) {
    await q("ROLLBACK").catch(() => {});
    throw new SealRefusal(e.reason ?? "seal-failed", `S${d.settlement} (window ${d.window_id}) could not be sealed: ${String(e?.message ?? e).slice(0, 400)}`);
  }
}

/**
 * What the town's return paid, from its own receipt: the once-only id, and the first return when this was a repeat. POS-1543
 * (item 3): a return whose commit LANDED and whose store save then failed carries the exec's safe `unrecorded` block
 * (town-return-exec.mjs, stamp-lines.mjs § unrecordedOf: `{ code, commit, defect, hint }`), and the settlement's receipt says it
 * (deploy/STAMP-STORE-CUTOVER.md: "the town's return (the settlement's receipt)"): the stamps are home, the store is behind, and
 * the hint says not to retry. Only those four fields; a receipt without it reads exactly as before.
 */
function paidOf(settled) {
  const r = settled.receipt ?? null;
  const u = r?.unrecorded ?? null;
  return {
    removal: settled.removal, date: settled.date, source: settled.source,
    ...(r?.id ? { id: r.id } : {}),
    ...(r && "already_returned" in r ? { already_returned: r.already_returned === true } : {}),
    ...(r?.first ? { first: r.first } : {}),
    returned: r?.returned ?? [], total: r?.total ?? 0,
    ...(r?.commit ? { commit: r.commit } : {}),
    ...(u ? { unrecorded: { code: u.code, commit: u.commit ?? null, defect: u.defect, hint: u.hint } } : {}),
  };
}

/** The blocked settlement, as the receipt and the alarm name it: its removal, each held mark with its stakers, and the reason. */
function blockedOf(d, settled, pre = null) {
  const funded = settled?.receipt?.error?.defect === "funded-wrong-removal";
  return {
    settlement: Number(d.settlement), window: Number(d.window_id), removal: removalOf(d.settlement), day: d.day,
    held: (settled.held ?? []).map((h) => ({ mark: h.mark, leaving: h.leaving, open: h.open ?? null, ...(h.stakers ? { stakers: h.stakers } : {}) })),
    reason: blockedReason(settled, pre),
    // POS-1292: the block is the preflight's, the marks the World keeps that carry stamps, and how many
    ...(funded ? { funded_wrong_removal: { keeps: pre?.keeps ?? [], funded: settled.receipt.error.funded ?? {} } } : {}),
    source: settled.source ?? null,
    ...(settled.unread ? { unread: settled.unread } : {}),
    ...(settled.receipt ? { receipt: settled.receipt } : {}),
  };
}

// ── the CLI ─────────────────────────────────────────────────────────────────

const argOf = (n) => { const i = process.argv.indexOf(n); return i === -1 ? null : process.argv[i + 1]; };

async function main() {
  const throughArg = argOf("--through");
  const through = throughArg == null ? null : Number(throughArg);
  const townClone = argOf("--town-clone");
  const worldRepo = argOf("--world-repo");
  const dryRun = process.argv.includes("--dry-run");
  if (throughArg == null || !Number.isInteger(through)) {
    console.error("usage: settlement-seal.mjs --through <window> --town-clone <clone> --world-repo <world clone> [--town-returns] [--dry-run]"); process.exit(2);
  }
  // THE PREFLIGHT, ALWAYS ASKED (POS-1292): with no --world-repo it answers "could not measure", a warning, never silence
  const preflight = (q, d) => preflightDecision(q, d, { worldRepo, townRepo: townClone });
  if (!process.env.WORLD2_CLEARING_URL) { console.error("WORLD2_CLEARING_URL missing (role clearing_job)"); process.exit(2); }
  // THE WRITER, ONLY ON A REAL CROSSING (POS-1138; Wright 2026-11-19 00:35Z, A): the flag, and no SETTLEMENT_DRY at all.
  const asked = townReturnWrite({ flag: process.argv.includes("--town-returns"), env: process.env });
  const write = asked.write && !dryRun ? (a) => runTownReturn(a, { townClone, env: process.env }) : null;
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: process.env.WORLD2_CLEARING_URL });
  await client.connect();
  let out;
  try {
    out = await sealSaved(client, { through, townClone, write, why: asked.why, dryRun, preflight });
  } catch (e) {
    out = refusedAnswer(e);
  } finally {
    await client.end().catch(() => {});
  }
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.status === "refused" || out.status === "blocked" ? 1 : 0);
}

const invokedDirectly = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (invokedDirectly) await main();
