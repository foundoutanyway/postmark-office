// keep-preparation.mjs — what the keeping tick PREPARES off the town lock, and the FENCE it holds that preparation to under the lock
// (POS-1327).
//
// Darko, 2026-12-03: "Week 50 train, Rivet sizes it today". The event-sparks pass read an ended event's whole evidence (its says, the
// presence around its place, the anchors, the durable archive, the World's settlements and its blessed provider) under the town lock,
// on every completion. Now the tick reads it OFF the lock (deploy/event-sparks-pass.mjs --prepare) and, under the lock, uses that
// preparation only while every input it was read from is still what it was. Nothing here decides money, eligibility or a spark: it
// is the record of what was read, and the check that it still stands.
//
// ── WHAT STANDS FOR THE INPUTS (existing producer contracts, no new one) ─────
//
//   · THE STORE'S READS. Every query the preparation sends is logged, and in the same REPEATABLE READ snapshot each is fingerprinted
//     by Postgres itself: SHA-256 over the length-prefixed text of every row it answers, in byte order, and the count (FENCE_SQL;
//     the text formats pinned by FENCE_SETTINGS_SQL). Under the lock the same queries'
//     fingerprints are asked again (FENCE_SQL), the rows hashed where they lie: nothing is shipped, parsed or composed, and no history
//     is grouped again. One row that differs in any column, one row more or less, is a different fingerprint. That is exact for every
//     table the evidence reads: `acts` is append-only for every pen (002_grants.sql § acts_append_only), the durable archive is
//     insert-only (durable-rooms.mjs), and `marks` (the anchors) is compared row for row.
//   · THE WORLD'S. The settlements a completion reads its rooms with (hearing-window.mjs, `git log` of world main) and the blessed
//     provider that places them (world-branches.mjs § blessedRef, through the settlement tags, replacements held off) are both
//     functions of the clone's refs: its mains, its settlement tags and refs/replace. Their names and objects are the WORLD
//     IDENTITY; a git object never changes, so the same refs answer the same edges and the same provider.
//   · THE EVENT'S. Its own row, as the due query reads it (every column, `revised` and `last_act` with them), by digest.
//
// A plan is the tick's own, in its scratch directory: it carries no key and no authority, and is never read from anyone else.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, renameSync, writeFileSync } from "node:fs";

export const PREP_GIT_TIMEOUT_MS = 30_000;
/** Every preparation read, and every fence, carries Postgres's own bound: a read that does not answer is a refusal, never a wait. */
export const PREP_STATEMENT_TIMEOUT_MS = 60_000;

/** JSON with every object's keys in order, after the value's own JSON (a Date is its ISO string): one value, one text. PURE. */
export function canonical(value) {
  const plain = JSON.parse(JSON.stringify(value ?? null));
  const walk = (v) => (Array.isArray(v) ? v.map(walk)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, walk(v[k])])) : v);
  return JSON.stringify(walk(plain));
}
export const digestOf = (value) => `sha256:${createHash("sha256").update(canonical(value)).digest("hex")}`;

/** The world clone's refs that its settlements and blessed provider are read from, by digest (bounded; a failed read throws). */
export function worldIdentity(world, { timeoutMs = PREP_GIT_TIMEOUT_MS } = {}) {
  const out = execFileSync("git", ["-C", world, "for-each-ref", "--format=%(refname) %(objectname)",
    "refs/heads/main", "refs/remotes/origin/main", "refs/tags/settlement/", "refs/replace/"],
  { encoding: "utf8", timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
  return digestOf(out.split("\n").filter(Boolean).sort());
}

/** A query's fingerprint, by Postgres: SHA-256 (collision-resistant: these fence stake signing over resident-written rows, Rivet
 *  16:00Z) of every answered row's text, each prefixed by its own length in bytes (no row's text can pass for two, or two for one),
 *  in byte order (COLLATE "C", no locale), and how many. A row's text is its record output, every column in the query's order. */
export const FENCE_SQL = (sql) => `SELECT encode(sha256(convert_to(coalesce(string_agg(octet_length(q::text)::text || ':' || q::text, ''
  ORDER BY q::text COLLATE "C"), ''), 'UTF8')), 'hex') AS print, count(*)::int AS n FROM (${sql}) AS q`;
/** The text a row's columns print as, pinned for the fingerprints only (this transaction's, SET LOCAL): the preparation's session and the
 *  fence's need not share a time zone or date style for the same rows to print the same. */
export const FENCE_SETTINGS_SQL = "SELECT set_config('TimeZone', 'UTC', true), set_config('DateStyle', 'ISO, YMD', true), "
  + "set_config('IntervalStyle', 'postgres', true), set_config('extra_float_digits', '1', true), set_config('bytea_output', 'hex', true)";

/** A client that logs every query it sends (text and values), for the same reads to be fingerprinted and fenced. */
export function loggingClient(client) {
  const log = [];
  return { log, client: { query: async (sql, params = []) => { const out = await client.query(sql, params); log.push({ sql, params }); return out; } } };
}

/** Each logged read's fingerprint, asked on `client` (the same snapshot the reads were made in). */
export async function printsOf(client, log) {
  await client.query(FENCE_SETTINGS_SQL);
  const prints = [];
  for (const { sql, params } of log) {
    const { rows: [r] } = await client.query(FENCE_SQL(sql), params);
    prints.push({ sql, params, print: r.print, n: r.n });
  }
  return prints;
}

/** The first fenced read that answers differently now, as words (never its rows), or null when every one stands. */
export async function fenceMoved(client, prints) {
  if (!Array.isArray(prints)) return "the preparation carries no fence";
  await client.query(FENCE_SETTINGS_SQL);
  for (const p of prints) {
    if (!/^[0-9a-f]{64}$/.test(String(p?.print)) || !Number.isInteger(p?.n)) return "a read it was prepared from carries no SHA-256 fingerprint";
    const { rows: [r] } = await client.query(FENCE_SQL(p.sql), p.params);
    if (r.print !== p.print || r.n !== p.n)
      return `a read it was prepared from answers differently now (${p.n} row(s) then, ${r.n} now: ${String(p.sql).replace(/\s+/g, " ").trim().slice(0, 72)}…)`;
  }
  return null;
}

/** The REPEATABLE READ the preparation and the fence ask for, as a read transaction's first statement. */
export const SNAPSHOT_SQL = "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ";

/** A plan, written whole: a rename over any earlier one, so a reader never meets half of it. */
export function writePlanFile(file, plan) {
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(plan)}\n`);
  renameSync(tmp, file);
}
/** A plan read back only as the kind its step writes (v 1); anything else throws, and its step applies nothing from it. */
export function readPlanFile(file, kind) {
  const plan = JSON.parse(readFileSync(file, "utf8"));
  if (plan?.kind !== kind || plan?.v !== 1) throw new Error(`${file} is not a ${kind}`);
  return plan;
}
