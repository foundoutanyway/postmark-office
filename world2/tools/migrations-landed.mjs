// migrations-landed.mjs — WHICH MIGRATIONS A STORE HAS, READ FROM THE SCHEMA.
//
// There is no migrations table in this store (world2/tools/README.md § Applying
// a migration to a live store): every `world2/schema/*.sql` past the floor is
// hand-applied, and each file's own header says how to prove it landed. This is
// those proofs, one boolean query per file, so a tool can ask a store "which of
// these have you got" without anyone having written the answer down.
//
// Measured 2026-09-26 on prod (`world2_dev`), read-only: 001-018 true, 019-026
// false — the w40 train's migrations are the ones prod lacks.
//
// EVERY FILE HAS AN ENTRY, and `test/world2-rehearsal-guards.test.mjs` holds
// that: a new migration without a probe fails the suite, because a runner that
// cannot tell whether a migration landed would either re-apply it (014 is not
// idempotent) or skip it silently.
//
// An entry is one of:
//   { probe: "<SELECT returning one boolean>" }  — true = landed
//   { skip: "<why this file is not applied>" }    — 003 (a falsifier query, not a
//                                                   migration — the CI floor skips it
//                                                   for the same reason) and 022
//                                                   (the file does nothing)
//
// A probe asks for the LAST thing its file does where that is cheap, so a
// migration that half-landed outside its own transaction reads as not landed.
// 017 is a DATA migration and its probe is a data question: a row written with
// an object-shaped `source` after 017 ran would read as "017 missing" and the
// runner would re-apply it — which is safe, because 017's own statements are
// guarded UPDATEs (017's header), and is also the correct repair.

const col = (table, column) =>
  `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${table}' AND column_name = '${column}')`;
const rel = (name) => `to_regclass('public.${name}') IS NOT NULL`;
const trig = (name, extra = "") => `EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = '${name}'${extra})`;
const policy = (name, extra = "") =>
  `EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'claims' AND policyname = '${name}'${extra})`;

export const LANDED = {
  "001_tables.sql":                { probe: rel("acts") },
  "002_grants.sql":                { probe: trig("acts_append_only") },
  "003_falsifier_roles.sql":       { skip: "not a migration — the three-pens falsifier query (the CI floor skips it too)" },
  "004_marks_data.sql":            { probe: col("claims", "parent") },
  "005_candle_tiling.sql":         { probe: "EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'windows_tile')" },
  "006_claim_identity.sql":        { probe: "to_regclass('public.claims_slug_idx') IS NOT NULL" },
  "007_private_drafts.sql":        { probe: policy("claims_delete_own_draft") },
  "009_review_ruling.sql":         { probe: col("claims", "ruling") },
  "010_town_roll.sql":             { probe: rel("town_roll") },
  // 011 re-creates the trigger to fire on UPDATE as well (tgtype bit 16).
  "011_candle_tiling_update.sql":  { probe: trig("windows_tile", " AND (tgtype & 16) <> 0") },
  "012_reidentification.sql":      { probe: "EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marks_formerly_is_a_list' AND convalidated)" },
  "014_escrow_projection.sql":     { probe: rel("escrow_projection") },
  "015_marks_locked_window.sql":   { probe: "to_regclass('public.marks_locked_window_idx') IS NOT NULL" },
  "016_marks_bbox_gist.sql":       { probe: "to_regclass('public.marks_bbox_gist') IS NOT NULL" },
  "017_source_underscore.sql":     { probe: "NOT EXISTS (SELECT 1 FROM marks WHERE jsonb_typeof(data -> 'source') = 'object')" },
  "018_settlements.sql":           { probe: rel("settlements") },
  "019_households.sql":            { probe: `${rel("households")} AND ${rel("household_pins")} AND ${rel("registry_meta")}` },
  "020_households_formerly.sql":   { probe: col("households", "formerly") },
  "021_households_provisional.sql": { probe: col("households", "provisional") },
  "022_household_respell.sql":     { skip: "the file does nothing (its own first line) — kept for its number" },
  "023_stance_reader.sql":         { probe: policy("claims_read_stance") },
  "024_household_spellings.sql":   { probe: policy("claims_delete_own_draft", " AND qual LIKE '%app.household_keys%'") },
  "025_drop_journal_seq.sql":      { probe: `NOT ${col("acts", "journal_seq")}` },
  "026_events.sql":                { probe: `${rel("events")} AND ${rel("event_rsvps")} AND ${rel("household_harnesses")} AND ${rel("earpiece_wakes")}` },
  "027_act_nonce.sql":             { probe: `${col("acts", "nonce")} AND ${rel("acts_actor_nonce_idx")}` },
  "028_posts.sql":                 { probe: `${rel("posts")} AND ${rel("responses")} AND ${col("posts", "class")} AND ${col("responses", "kind")}` },
  "029_letter_opens.sql":          { probe: `${rel("letter_opens")} AND ${col("letter_opens", "how")}` },
  // 030 (POS-292): the table, and the counting function WITH its fold of small cells.
  "030_arrival_heard.sql":         { probe: `${rel("arrival_heard")} AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'arrival_heard_weekly' AND prosrc LIKE '%fewer-than-3%')` },
  // 031 and 032 (POS-271): oauth.db and roles.db, whole.
  "031_office_paperwork.sql":      { probe: ["oauth_clients", "oauth_pending", "oauth_codes", "oauth_tokens", "oauth_berths", "oauth_key_claims", "office_roles", "office_role_audit"].map(rel).join(" AND ") },
  "032_office_ledgers.sql":        { probe: ["office_media", "office_town_journal", "office_meta"].map(rel).join(" AND ") },
  // 033 (POS-268): the first and last of office.db's twins, and the snapshot ledger.
  "033_town_index.sql":            { probe: `${rel("town_meta")} AND ${rel("town_funding_invalid")} AND ${col("town_index_snapshots", "digests")}` },
  // 037/038 (POS-270): the world graph's snapshot per settlement, and its walk ledger.
  "037_world_graph.sql":           { probe: `${rel("world_graphs")} AND ${rel("world_graph_nodes")} AND ${rel("world_graph_edges")} AND ${rel("world_graph_geometry")} AND ${rel("world_graph_lints")} AND ${col("world_graph_nodes", "ord")}` },
  "038_world_graph_events.sql":    { probe: rel("world_graph_events") },
  // 049 (POS-142 Proposal B): which settlement first carried each mark.
  "049_mark_carried.sql":          { probe: rel("mark_carried") },
  // 050 (POS-219): each resident's house picture, kept on the household's row.
  "050_household_home_images.sql": { probe: `${col("households", "home_images")} AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'households_home_images_is_object')` },
  // 051 (POS-300): when a berth acknowledged the town's rules for visitors.
  "051_berth_rules_read.sql":      { probe: col("oauth_berths", "rules_read_at") },
  // 052 (POS-246): a world act's retry key is spent once.
  "052_world_act_nonce.sql":       { probe: rel("acts_world_nonce_once") },
  // 053 (POS-302): each resident's governing departure, kept once per clearing.
  "053_position_snapshots.sql":    { probe: `${rel("position_snapshots")} AND ${rel("position_snapshot_rows")} AND ${col("position_snapshot_rows", "first_ordinal")}` },
  // 054 (POS-357): the clearing seals the World it leaves, in its own transaction.
  "054_world_snapshots.sql":       { probe: `${rel("mark_versions")} AND ${rel("world_snapshot_marks")} AND ${rel("world_snapshots")} AND ${rel("world_snapshot_folds")} AND EXISTS (SELECT 1 FROM registry WHERE object = 'world_snapshot_folds')` },
  // 055 (POS-350): identities is a VIEW over the registry, not the law pen's table.
  "055_identities_from_the_registry.sql": { probe: "EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'identities' AND c.relkind = 'v')" },
  // 060 (POS-347): the Registrar's standing ledger, append-only.
  "060_standing_acts.sql":         { probe: `${rel("standing_acts")} AND ${trig("standing_acts_append_only")}` },
  // 061 (POS-352): each decided crossing's receipt, append-only.
  "061_crossing_receipts.sql":     { probe: `${rel("crossing_receipts")} AND ${trig("crossing_receipts_append_only")}` },
  // 062 (POS-353): the arrivals breaker, append-only.
  "062_gangway_acts.sql":          { probe: `${rel("gangway_acts")} AND ${trig("gangway_acts_append_only")}` },
  // 063 (POS-392): each resident's note to their returning self, in the office's record.
  "063_resident_notes.sql":        { probe: `${rel("resident_notes")} AND ${col("resident_notes", "written_at")}` },
  // 064 (POS-410): the snapshot keeps the household register it was sealed against.
  "064_snapshot_register.sql":     { probe: `${rel("register_versions")} AND ${rel("world_snapshot_register")} AND ${col("world_snapshots", "register_digest")} AND EXISTS (SELECT 1 FROM registry WHERE object = 'world_snapshot_register')` },
  // 065 (POS-358): settlements point at their snapshot; a back-filled snapshot says where its sources came from.
  "065_snapshot_backfill.sql":     { probe: `${col("world_snapshots", "source")} AND ${col("world_snapshots", "town_sha_from")} AND ${col("settlements", "snapshot_id")}` },
  // 066 (POS-341 Q1): the stamp ledger's signed chain, one row per line.
  "066_stamp_lines.sql":           { probe: `${rel("stamp_lines")} AND ${col("stamp_lines", "seal")}` },
  // 067 (POS-341): the mint's rooms and raw mail lines, read from git.
  "067_town_mint_inputs.sql":      { probe: `${rel("town_rooms")} AND ${rel("town_mail_lines")}` },
  // 068 (POS-441): the clearing writes a carried mark's claim — its insert policy, then its trigger.
  "068_clearing_carries.sql":      { probe: `${policy("claims_insert_clearing")} AND ${trig("claims_insert_carry_only")}` },
  // 069 (POS-362): the seal keeps how far the town's words had reached.
  "069_snapshot_stance_through.sql": { probe: `${col("world_snapshots", "stance_through")}` },
  // 070 (POS-352): a static key's own household and handles, on its oauth_tokens row.
  "070_static_office_keys.sql":    { probe: `${col("oauth_tokens", "household")} AND ${col("oauth_tokens", "handles")}` },
  // 071 (POS-444): the store's record that a handle came ashore, append-only.
  "071_ashore.sql":                { probe: `${rel("ashore")} AND ${trig("ashore_append_only")}` },
  // 072 (POS-364): the seal records whether stances count at the settlement.
  "072_snapshot_stances.sql":      { probe: `${col("world_snapshots", "stances")}` },
  // 073 (POS-570): a berth's parked answer, and the definer function that lands it in arrival_heard.
  "073_berth_heard.sql":           { probe: `${rel("berth_heard")} AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'berth_heard_land' AND prosecdef)` },
  // 074 (WLD-5, POS-618): a walk's enter-on-arrival, queued until the walker arrives and settled once by the tick.
  "074_arrival_entries.sql":       { probe: `${rel("arrival_entries")} AND ${trig("arrival_entries_settle_once")}` },
  // 075 (POS-612): which settlement carried each door amend; the receipt's `last_amended`.
  "075_amend_carried.sql":         { probe: rel("amend_carried") },
  // 076 (WLD-51): why a mark left (the note), and the clearing's insert policy admitting a returned draft.
  "076_taken_to_drafts.sql":       { probe: `${col("marks", "retired_cause")} AND ${policy("claims_insert_clearing", " AND with_check LIKE '%draft%'")}` },
  // 077 (POS-579): arrival_heard_weekly searches the caller's pg_temp last.
  "077_definer_pg_temp_last.sql":  { probe: "EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'arrival_heard_weekly' AND prosecdef AND proconfig @> ARRAY['search_path=public, pg_temp'])" },
  // 078 (POS-688): the clearing's insert trigger admits a hold printout (data._held_through, owned_by too), a held sited row may be placeless, and the owner's asked-back return (take or set-down) is the clearing's one act.
  "078_hold_printouts.sql":        { probe: "EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'claims_insert_carry_only' AND prosrc LIKE '%_held_through%' AND prosrc LIKE '%owned_by%') AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sited_marks_have_a_where' AND pg_get_constraintdef(oid) LIKE '%held_by%') AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'acts_insert_return_only') AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'acts_insert_return_only' AND prosrc LIKE '%set-down%')" },
  // 079 (POS-633 H4): whose hand, for whom and by which route, on every act from the build forward.
  "079_act_provenance.sql":        { probe: `${col("acts", "hand")} AND ${col("acts", "for_handle")} AND ${col("acts", "route")} AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acts_route_known')` },
  // 080 (POS-737): a media file can be freed; office_api may UPDATE the ledger's states.
  "080_media_freed.sql":           { probe: `${col("office_media", "unreferenced_since")} AND ${col("office_media", "purged_at")} AND has_table_privilege('office_api', 'office_media', 'UPDATE')` },
  // 081 (WLD-83): the household's human's answer to the likeness question.
  "081_household_likeness.sql":    { probe: `${col("households", "likeness")} AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'households_likeness_answered')` },
  // 082 (WLD-83): every picture made of a resident, one row each, append-only.
  "082_depictions.sql":            { probe: `${rel("depictions")} AND ${trig("depictions_append_only")}` },
  // 083 (POS-666): a household's block on another household's mail, and the crossing's one question.
  "083_mail_blocks.sql":           { probe: `${rel("mail_blocks")} AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'mail_block_stands' AND prosecdef)` },
  // 084 (POS-757): the private report post, its row policies, and office_api its only reader.
  "084_reports.sql":               { probe: `${rel("reports")} AND EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'reports' AND policyname = 'reports_move') AND NOT has_table_privilege('snapshot_reader', 'reports', 'SELECT')` },
  // 086 (POS-770): where a household came from, privately: two tables and their three definer functions.
  "086_arrival_sources.sql":       { probe: `${rel("arrival_sources")} AND ${rel("arrival_source_pending")} AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'arrival_source_land' AND prosecdef)` },
  // 085 (POS-576): who invited a household, a public credit on its row.
  "085_household_invited_by.sql":  { probe: `${col("households", "invited_by")} AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'households_invited_by_shape')` },
  // 087 (POS-816): the hands' hold on an inviter's payout, private, office_api its only reader.
  "087_invite_holds.sql":       { probe: `${rel("invite_holds")} AND has_table_privilege('office_api', 'invite_holds', 'UPDATE') AND NOT has_table_privilege('snapshot_reader', 'invite_holds', 'SELECT')` },
  "088_letter_notes.sql":        { probe: rel("letter_notes") },
  "092_household_likeness_state.sql": { probe: col("households", "likeness_state") },
  // 093 (POS-962): the Hearth a household chose, on its row.
  "093_household_hearth.sql": { probe: `${col("households", "hearth")} AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'households_hearth_id')` },
  // 094 (POS-485): the sign-in a token pair came from, and its index (the file's last statement).
  "094_oauth_signin_family.sql": { probe: `${col("oauth_tokens", "family")} AND ${rel("oauth_tokens_family")}` },
  // 095 (POS-1025): the seal's number, the publications registry, and the printout's record (the file's last object).
  "095_settlement_printout.sql": { probe: `${col("world_snapshots", "sealed_settlement")} AND ${col("world_snapshots", "held")} AND ${rel("settlement_publications")} AND ${rel("settlement_decisions")} AND to_regprocedure('public.record_printout(integer, text)') IS NOT NULL` },
  // 096 (POS-939): a room purchase's retry key, private, office_api's only.
  "096_parcel_room_nonces.sql": { probe: `${rel("parcel_room_nonces")} AND has_table_privilege('office_api', 'parcel_room_nonces', 'INSERT') AND NOT has_table_privilege('snapshot_reader', 'parcel_room_nonces', 'SELECT')` },
  // 098 (POS-1003): the private record of a refused act, office_api's only (no UPDATE or DELETE), and its expiry function.
  "098_refused_acts.sql": { probe: `${rel("refused_acts")} AND ${col("refused_acts", "held")} AND has_table_privilege('office_api', 'refused_acts', 'INSERT') AND NOT has_table_privilege('office_api', 'refused_acts', 'UPDATE') AND NOT has_table_privilege('snapshot_reader', 'refused_acts', 'SELECT') AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'refused_acts_prune' AND prosecdef)` },
  // 099 (POS-1095 b): the partial index the enter/exit count reads (the file's only statement).
  "099_acts_passage_idx.sql": { probe: rel("acts_passage_idx") },
  // 100 (POS-1095 b): the residents' two GitHub fields, stored (generated, jsonb), read through resident_json_doc (a NUL in an inbox does not fail the write).
  "100_town_residents_github.sql": { probe: `${col("town_residents", "github_top")} AND ${col("town_residents", "github_address")} AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'resident_json_doc' AND provolatile = 'i')` },
  // 097 (POS-497; was 088 until the train took it for letter_notes): discovery's two derived tables, their walk indexes, and the registry rows written last.
  "097_town_discovery.sql":        { probe: `${rel("town_discovery_chunks")} AND ${rel("town_letter_edges")} AND ${rel("town_letter_edges_walk")} AND EXISTS (SELECT 1 FROM registry WHERE object = 'town_letter_edges')` },
  // 101 (POS-721, small; carried by POS-1131; was 091, then 098, until 098–100 landed first): the household's human's town name, short line and pronouns, on its row.
  "101_household_human_profile.sql": { probe: `${col("households", "human_profile")} AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'households_human_profile_shape')` },
  // 103 (POS-1203, CORE-170): the fixed record of a closed room, its says, an ended event's window membership; office_api's INSERT only, no UPDATE or DELETE.
  "103_durable_rooms.sql": { probe: `${rel("durable_rooms")} AND ${rel("durable_room_says")} AND ${rel("durable_event_memberships")} AND ${rel("durable_event_rooms")} AND ${rel("durable_event_room_says")} AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'durable_event_rooms' AND column_name = 'frame_flag') AND has_table_privilege('office_api', 'durable_rooms', 'INSERT') AND NOT has_table_privilege('office_api', 'durable_rooms', 'UPDATE') AND NOT has_table_privilege('office_api', 'durable_rooms', 'DELETE')` },
  // 104 (POS-1330): UAT's live-attachment overlay. The grant is the file's last act and depends on the store: none on prod's
  // world2_dev, SELECT and INSERT (never UPDATE or DELETE) elsewhere. CASE, so the privilege is never asked of a missing table.
  "104_uat_live_attachments.sql": { probe: `CASE WHEN ${rel("uat_live_attachments")} THEN (CASE WHEN current_database() = 'world2_dev'
    THEN NOT has_table_privilege('office_api', 'uat_live_attachments', 'SELECT') AND NOT has_table_privilege('office_api', 'uat_live_attachments', 'INSERT')
    ELSE has_table_privilege('office_api', 'uat_live_attachments', 'SELECT') AND has_table_privilege('office_api', 'uat_live_attachments', 'INSERT')
      AND NOT has_table_privilege('office_api', 'uat_live_attachments', 'UPDATE') AND NOT has_table_privilege('office_api', 'uat_live_attachments', 'DELETE') END)
    ELSE false END` },
  // 105 (POS-1433): the Office's own sentence about a joiner's inviter, kept on the berth row at the co-sign and returned on /me.
  "105_berth_invite_receipt.sql": { probe: col("oauth_berths", "invite_receipt") },
  // 106 (POS-1451, carrying #1311): the event_rsvps view answers standing RSVPs only, so a withdrawn one is no guest to the earpiece (the file's only statement).
  "106_event_rsvps_standing.sql": { probe: `${rel("event_rsvps")} AND pg_get_viewdef(to_regclass('public.event_rsvps')) LIKE '%state = ''standing''%'` },
  // 107 (POS-1305, CORE-307): each open pot stake's lot and choice, the derived per-lot projection; law_ingester's INSERT and DELETE only, the registry row written last.
  "107_pot_choices.sql": { probe: `${rel("town_pot_lots")} AND ${rel("town_pot_lots_handle")} AND has_table_privilege('law_ingester', 'town_pot_lots', 'INSERT') AND NOT has_table_privilege('law_ingester', 'town_pot_lots', 'UPDATE') AND EXISTS (SELECT 1 FROM registry WHERE object = 'town_pot_lots')` },
  // 108 (POS-1776): the clearing sets aside the untouched draft a settlement returned; the row stays private, and only the clearing writes the return marker.
  "108_returned_draft_set_aside.sql": { probe: `EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claims_status_check' AND pg_get_constraintdef(oid) LIKE '%set_aside%') AND ${policy("claims_read", " AND qual LIKE '%set_aside%'")} AND ${policy("claims_insert", " AND with_check LIKE '%set_aside%'")} AND ${policy("claims_update_office", " AND qual LIKE '%set_aside%' AND with_check LIKE '%set_aside%'")} AND ${policy("claims_update_clearing", " AND qual LIKE '%_returned%' AND with_check LIKE '%set_aside%'")} AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'claims_update_guard' AND prosrc LIKE '%set_aside%') AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'claims_insert_carry_only' AND prosrc LIKE '%set_aside%' AND prosrc LIKE '%_held_through%' AND prosrc LIKE '%_carried_by%')` },
};

/** The schema files in the order a store takes them — name order, as the CI floor applies them. */
export function schemaOrder(names) {
  return names.filter((n) => /^\d{3}_.+\.sql$/.test(n)).sort();
}

/** Ask a store which migrations it has. `query` is (text) => Promise<{rows}>. */
export async function landedIn(query, names) {
  const out = [];
  for (const file of schemaOrder(names)) {
    const entry = LANDED[file];
    if (!entry) { out.push({ file, state: "unknown", detail: "no probe in migrations-landed.mjs — refusing to guess" }); continue; }
    if (entry.skip) { out.push({ file, state: "skip", detail: entry.skip }); continue; }
    const { rows: [r] } = await query(`SELECT (${entry.probe}) AS landed`);
    out.push({ file, state: r.landed ? "landed" : "missing" });
  }
  return out;
}
