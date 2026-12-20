// policy.mjs — WHAT THE SHADOW'S COPY OF PROD KEEPS, AND WHAT IT LOSES BEFORE ANYTHING RUNS ON IT (POS-1462).
//
// Wright's fit on POS-1446, condition 3: "The copy's data policy is named in the box packet, against CORE-165's own
// scrub. It keeps every fold input and nothing that can sign in." Rivet's plan, § 2: "A reviewed shadow data/role policy
// must exclude authentication capabilities while retaining every fold input. Do not blindly reuse a tester scrub that
// removes them."
//
// SO EACH OF CORE-165'S STATEMENTS IS DECIDED HERE BY NAME (deploy/uat/scrub.sql at train/2026-w50, last changed in
// e7dc1338; Darko's "yes to all", 2026-11-27, and "okay go on all" / "empty both is fine yeah", 2026-11-23), and a
// statement the shadow does not apply says which fold input it would remove and where the chain reads it:
//
//   · APPLY  — the shadow's chain (the clearing, the stamp ingest, the docket, the fold input, the write-down, the sweep,
//              the harm gate, the World suite) never reads the rows or columns the statement removes, so the copy loses
//              them exactly as UAT's does.
//   · RETAIN — the chain reads them, so removing them would rehearse a different crossing. Two, each with its reader:
//              the DRAFT claims (the clearing's materialize step asks whether a household already holds a draft of a
//              mark it retires: world2/tools/materialize.mjs, "SELECT 1 FROM claims WHERE status = 'draft'"), and the
//              households' `human` and `likeness_state` (the seal hashes every households column into the register
//              digest the snapshot carries: world2/tools/world-snapshot-seal.mjs, "to_jsonb(h)").
//
// AND WHAT NO COPY OF THE SHADOW KEEPS, whatever CORE-165 says: every sign-in and signing capability. The OAuth tokens,
// codes, pending rows and key claims are deleted; a berth's token hash and a harness's secret and address are replaced
// with values that cannot work or route. These are in CORE-165 too (its items 1–3), applied here by the same statements.
//
// The copy is read only by the shadow's own unit user, over a socket in a 0700 directory, and is dropped after every run
// (src/settlement-shadow/cluster.mjs; the box packet, § 2). This policy is what it holds while it lives.

import { createHash } from "node:crypto";

export const POLICY_VERSION = 1;

/**
 * CORE-165'S SCRUB, STATEMENT BY STATEMENT, verbatim from deploy/uat/scrub.sql (train/2026-w50), each with the shadow's
 * decision. `label` names the statement in the readback; `ruled` is where Darko's word on it is.
 */
export const CORE165 = Object.freeze([
  { label: "oauth_tokens", sql: "DELETE FROM oauth_tokens;", ruled: "2026-11-23 'okay go on all' (item 1)", shadow: "apply", capability: true },
  { label: "oauth_codes", sql: "DELETE FROM oauth_codes;", ruled: "2026-11-23 (item 1)", shadow: "apply", capability: true },
  { label: "oauth_pending", sql: "DELETE FROM oauth_pending;", ruled: "2026-11-23 (item 1)", shadow: "apply", capability: true },
  { label: "oauth_key_claims", sql: "DELETE FROM oauth_key_claims;", ruled: "2026-11-23 (item 1)", shadow: "apply", capability: true },
  { label: "berths_token_hash", sql: "UPDATE oauth_berths SET token_hash = 'uat-scrubbed:' || slug;", ruled: "2026-11-23 (item 2)", shadow: "apply", capability: true },
  { label: "harness_secret_address", sql: "UPDATE household_harnesses SET secret = CASE WHEN kind = 'webhook' THEN 'uat-scrubbed' END, address = 'https://harness.invalid/uat-scrubbed/' || md5(address);", ruled: "2026-11-23 (item 3)", shadow: "apply", capability: true },
  { label: "pot_payers", sql: "UPDATE town_pot_receipts SET payer = 'uat-scrubbed';", ruled: "2026-11-23 (item 4)", shadow: "apply" },
  { label: "resident_notes", sql: "DELETE FROM resident_notes;", ruled: "2026-11-23 'empty both is fine yeah'", shadow: "apply" },
  { label: "letter_notes", sql: "DELETE FROM letter_notes;", ruled: "2026-11-23 'empty both is fine yeah'", shadow: "apply" },
  { label: "arrival_source_pending", sql: "DELETE FROM arrival_source_pending;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "arrival_sources", sql: "DELETE FROM arrival_sources;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "arrival_heard", sql: "DELETE FROM arrival_heard;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "berth_heard", sql: "DELETE FROM berth_heard;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  {
    label: "claims_drafts", sql: "DELETE FROM claims WHERE status = 'draft';", ruled: "2026-11-27 'yes to all'", shadow: "retain",
    reader: { file: "world2/tools/materialize.mjs", reads: "SELECT 1 FROM claims WHERE status = 'draft'" },
    why: "the clearing's materialize step reads a household's drafts when it retires a mark (it reports a draft already held as `kept` and writes no second); without them the scratch clearing would write drafts prod's would not",
  },
  { label: "reports", sql: "DELETE FROM reports;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "mail_blocks", sql: "DELETE FROM mail_blocks;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "invite_holds", sql: "DELETE FROM invite_holds;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "letter_opens", sql: "DELETE FROM letter_opens;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "earpiece_wakes", sql: "DELETE FROM earpiece_wakes;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "refused_acts", sql: "DELETE FROM refused_acts;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "parcel_room_nonces", sql: "DELETE FROM parcel_room_nonces;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "office_town_journal", sql: "DELETE FROM office_town_journal;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "office_roles_note", sql: "UPDATE office_roles SET note = NULL WHERE note IS NOT NULL;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "office_role_audit_note", sql: "UPDATE office_role_audit SET note = NULL WHERE note IS NOT NULL;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  { label: "berths_card", sql: "UPDATE oauth_berths SET card = NULL WHERE card IS NOT NULL;", ruled: "2026-11-27 'yes to all'", shadow: "apply" },
  {
    label: "households_human_likeness", sql: "UPDATE households SET human = NULL, likeness_state = NULLIF(likeness_state - 'request', '{}'::jsonb) WHERE human IS NOT NULL OR likeness_state ? 'request';", ruled: "2026-11-27 'yes to all'", shadow: "retain",
    reader: { file: "world2/tools/world-snapshot-seal.mjs", reads: "(to_jsonb(h) || jsonb_build_object('table', 'households'))::text AS row" },
    why: "the seal hashes every households column into the register digest of the sealed snapshot the fold reads; blanking two columns would seal a register prod's clearing never seals",
  },
]);

/**
 * THE TABLES WHOSE ROWS NEVER LEAVE PROD: the table of every statement the shadow APPLIES, whether CORE-165 empties it
 * whole (the four OAuth capabilities; notes, opens, arrivals, reports, blocks, the town journal …) or rewrites columns
 * of it (household_harnesses' webhook secret and address, oauth_berths' token hash and card, town_pot_receipts' payer,
 * office_roles' and office_role_audit's notes). No stage of the chain reads any of them, no foreign key points at any
 * of them, and the copy-side policy would leave nothing of their private values anyway, so the capture leaves their
 * data out of the dump (pg_dump --exclude-table-data, capture.mjs) and none of it travels (Rivet's lead review M1 of
 * 25b74738: "nothing that can sign in" is a source boundary, not a caveat). Their definitions travel, so the copy's
 * schema is prod's. The policy still runs every statement on the copy and the readback still counts, so a dump taken
 * without the exclusion is made safe on the Beelink, never trusted. The only tables a CORE-165 statement touches whose
 * rows DO travel are the two the shadow retains, because the chain reads them: claims (the drafts) and households.
 */
export const SOURCE_EXCLUDED_TABLES = Object.freeze([...new Set(CORE165
  .filter((s) => s.shadow === "apply")
  .map((s) => s.sql.match(/^(?:DELETE FROM|UPDATE) ([a-z_]+)\b/)?.[1])
  .filter(Boolean))]);
/** The tables a retained statement names: their rows travel, because the chain reads them. */
export const RETAINED_TABLES = Object.freeze([...new Set(CORE165
  .filter((s) => s.shadow === "retain")
  .map((s) => s.sql.match(/^(?:DELETE FROM|UPDATE) ([a-z_]+)\b/)?.[1]))]);

/** The statements the shadow applies, in CORE-165's order, in one transaction. */
export function policySql() {
  const applied = CORE165.filter((s) => s.shadow === "apply");
  return ["BEGIN;", ...applied.map((s) => s.sql), "COMMIT;"].join("\n");
}

/**
 * THE READBACK, after the policy: every capability is gone (each `zero_` count must be 0) and the record the fold reads
 * is there (each `present_` count above 0: a readback of zeros proves nothing if the copy was empty). One row per label.
 */
export const READBACK_SQL = `
SELECT 'zero_oauth_tokens' AS label, count(*)::int AS n FROM oauth_tokens
UNION ALL SELECT 'zero_oauth_codes', count(*)::int FROM oauth_codes
UNION ALL SELECT 'zero_oauth_pending', count(*)::int FROM oauth_pending
UNION ALL SELECT 'zero_oauth_key_claims', count(*)::int FROM oauth_key_claims
UNION ALL SELECT 'zero_berths_with_a_real_hash', count(*)::int FROM oauth_berths WHERE token_hash NOT LIKE 'uat-scrubbed:%'
UNION ALL SELECT 'zero_harness_secrets_or_live_addresses', count(*)::int FROM household_harnesses WHERE secret IS DISTINCT FROM (CASE WHEN kind = 'webhook' THEN 'uat-scrubbed' END) OR address NOT LIKE 'https://harness.invalid/uat-scrubbed/%'
UNION ALL SELECT 'zero_resident_notes', count(*)::int FROM resident_notes
UNION ALL SELECT 'zero_letter_notes', count(*)::int FROM letter_notes
UNION ALL SELECT 'zero_letter_opens', count(*)::int FROM letter_opens
UNION ALL SELECT 'zero_refused_acts', count(*)::int FROM refused_acts
UNION ALL SELECT 'present_windows_open', count(*)::int FROM windows WHERE status = 'open'
UNION ALL SELECT 'present_households', count(*)::int FROM households`;

/** The readback's verdict: [] when it holds, else the labels that do not. */
export function readbackProblems(rows) {
  const seen = new Map();
  for (const r of rows ?? []) {
    if (seen.has(r.label)) return [`${r.label} counted twice`];
    seen.set(r.label, Number(r.n));
  }
  const labels = [...READBACK_SQL.matchAll(/'((?:zero|present)_[a-z_]+)'/g)].map((m) => m[1]);
  const p = [];
  for (const l of labels) {
    if (!seen.has(l)) p.push(`${l} missing`);
    else if (l.startsWith("zero_") && seen.get(l) !== 0) p.push(`${l} is ${seen.get(l)}`);
    else if (l.startsWith("present_") && !(seen.get(l) > 0)) p.push(`${l} is ${seen.get(l)}`);
  }
  return p;
}

/** The policy's pin, as the verdict names it: `shadow-policy/<version>@<sha256 of what it applies and retains>`. */
export function policyPin() {
  const body = JSON.stringify({ version: POLICY_VERSION, decisions: CORE165.map(({ label, sql, shadow }) => ({ label, sql, shadow })), readback: READBACK_SQL });
  return `shadow-policy/${POLICY_VERSION}@${createHash("sha256").update(body).digest("hex")}`;
}
