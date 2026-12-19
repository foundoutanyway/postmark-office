-- 104 — uat_live_attachments: UAT'S LIVE-ATTACHMENT OVERLAY (POS-1330)
--
-- WHY (CORE-210/a, Darko 2026-12-03, in the picker): "Un-join testers the present way and accept the red record on the
-- test site this week". The option he chose ends: "Rivet builds a detach the check does not trip, on the week 50 train."
--
-- The present way un-joins a tester on UAT by taking their GitHub account out of `households.accounts` and setting every
-- pin on that account to the negative of its id. Sign-in (src/oauth.mjs § householdFor) then reaches none of the old
-- residents, but the pins are also the stamp ledger's identity: the town's verifier keys a handle's household by its pin
-- (`gh:<id>`, stamp-mint.mjs § householdKeys, through the printed tools/github-ids.json), so an old welcome line that
-- named `gh:<id>` now reads as a stranger's, LAWFUL fails, and UAT's tick mints nothing (CORE-210, Jetto 2026-12-03).
--
-- THIS TABLE IS THE OTHER HALF OF A CLEAN UN-JOIN. The pins keep their ids, dates and retirement, the households keep
-- their residents, and the printed registry never mentions it. One row says: on UAT, this account no longer signs in as
-- these residents of this house. Sign-in reads it on UAT only (src/uat-live-attachments.mjs), keeps every pinned handle
-- in its exclusion set exactly as before, and drops only the named (account, handle) attachments, so a NEW pin the same
-- account takes when it joins again is reachable at once. The one writer is tools/uat-detach-household.mjs, run on the
-- UAT box through deploy/uat/detach-household.sh, in the same transaction that takes the account out of the house's
-- `accounts` and retires the old keys.
--
-- ── THE SHAPE ────────────────────────────────────────────────────────────────
--
--   household    the house's slug at the detach. Not a foreign key: a household row is never deleted (019), and the
--                overlay must outlive any later re-key of the row it names.
--   gh_id        the account, positive: the overlay is how a detach avoids touching the id.
--   gh_login     the account's login at the detach, so an unpinned resident whose ADDRESS `github:` line names it is
--                dropped from sign-in's login fallback too (oauth.mjs § loginIndex covers only unpinned handles).
--   handles      the residents of that house whose live attachment to this account ends. Fixed at the detach, read
--                from the house's own `residents` under its row lock, so a handle the account pins LATER (a new join)
--                is never in it.
--   detached_at  when; `detached_by` the operator's words (who ran it, under which issue).
--   retired      what the same transaction retired, as COUNTS only (tokens by kind, claims, berths, static keys).
--                Never a key, a hash or a bearer.
--
-- ONE ROW PER (household, account), INSERT ONLY. A second detach of the same pair is the tool's "already detached",
-- never a second row. Nothing here is UPDATEd or DELETEd by a runtime pen: undoing a detach is Jetto's trusted
-- restoration on UAT (deploy/uat/README.md § Detaching one household), the owner's hand, never the tool's.
--
-- ── WHO MAY WRITE IT: NOBODY ON PROD'S STORE ────────────────────────────────
--
-- The table is created on every store, so the schema is one shape everywhere and the probe below is one question. The
-- grant is not. `world2_dev` is prod's store by name: the UAT kit already refuses any box holding a database of that
-- name (deploy/uat/lib.sh § uat_refuse_prod), and on it `office_api` gets NOTHING on this table, not even SELECT. Prod's
-- sign-in never asks for the overlay (no UAT marker on prod's box: src/uat-live-attachments.mjs § overlayAsked), and if
-- it ever did, an unreadable overlay is a 503, not a quiet fall back. Everywhere else (`world2_uat`, the CI floors, the
-- suite's stores) `office_api` may SELECT and INSERT, and nothing more: the office's own role is the one the running UAT
-- sign-in already reads with, and the detach writes as that same role, so the tool holds no grant the UAT office does
-- not. 003_falsifier_roles.sql carries the INSERT in this same commit.
--
-- ── IDEMPOTENT. APPLY AS `world2_owner` ──────────────────────────────────────
--
-- On UAT, deploy/uat/store-restore-scrub.sh applies it (migrate-plan.mjs reads the probe below) to each fresh copy.
-- Anywhere by hand:
--
--   sudo -n -u postgres psql -v ON_ERROR_STOP=1 -d <store> -c "SET ROLE world2_owner;" -f world2/schema/104_uat_live_attachments.sql
--
-- ── HOW TO PROVE IT LANDED ───────────────────────────────────────────────────
--
--   SELECT tableowner FROM pg_tables WHERE tablename = 'uat_live_attachments';                        -- world2_owner
--   SELECT has_table_privilege('office_api', 'uat_live_attachments', 'INSERT');                       -- f on world2_dev, t elsewhere
--   (world2/tools/migrations-landed.mjs holds the same question.)
--
-- CONSUMERS, named: src/uat-live-attachments.mjs (sign-in's read, UAT only); tools/uat-detach-household.mjs (the one
-- writer). Not the registry drain, the public registry, the snapshot, the notary or any town tool.

BEGIN;

CREATE TABLE IF NOT EXISTS uat_live_attachments (
  household   text        NOT NULL,
  gh_id       bigint      NOT NULL,
  gh_login    text        NOT NULL,
  handles     text[]      NOT NULL DEFAULT '{}',
  detached_at timestamptz NOT NULL DEFAULT now(),
  detached_by text        NOT NULL,
  retired     jsonb       NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (household, gh_id),
  CONSTRAINT uat_live_attachments_positive_id CHECK (gh_id > 0),
  CONSTRAINT uat_live_attachments_retired_counts CHECK (jsonb_typeof(retired) = 'object')
);

DO $grant$
BEGIN
  IF current_database() = 'world2_dev' THEN
    REVOKE ALL ON uat_live_attachments FROM office_api;
  ELSE
    GRANT SELECT, INSERT ON uat_live_attachments TO office_api;
  END IF;
END
$grant$;

INSERT INTO registry (object, kind, owner_pen, consumers, ruling) VALUES
  ('uat_live_attachments', 'source', 'office_api', '{}',
   'Darko 2026-12-03 (CORE-210/a, POS-1330: "Rivet builds a detach the check does not trip, on the week 50 train"): UAT only; an (account, residents) attachment sign-in no longer resolves, leaving pins, households and the ledger''s identity untouched; insert only, and no grant on prod''s store')
ON CONFLICT (object) DO NOTHING;

COMMIT;
