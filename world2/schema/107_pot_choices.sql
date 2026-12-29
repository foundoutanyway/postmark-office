-- 107 — each open pot stake's choice: the derived per-lot projection (POS-1305; CORE-307)
--
-- RULED (Darko, 2026-12-17, POS-1305's Rulings): "I think for 4, the better shape is to, at stake, let a household decide
-- whether they want to keep the stamp in that pot month to month versus take it back at the month's close"; "we can't let
-- the "take my stamps out" act exist as it can cause last minute pulls."; "Agreed on both." (a staying stake may be changed
-- to come back at the next close, counting in full for it; no choice means it comes back).
--
-- A stake that chose writes its choice and its own name, a LOT, into the signed stamp ledger (the town's grammar, CORE-306:
-- ` · keep: <stay|back> · lot: <lot>`), and the one change a staying stake may take is the town's arrow-free `pot-keep`
-- row. This table is DERIVED from those signed rows by the one derivation (src/funding.mjs § foldPotLotIndex, the town's
-- lot fold restated and held equal to it), rebuilt whole by the town-index ingest with the rest of the funding fold. It is
-- a projection beside town_pot_stakers' aggregate, never authoritative ownership: the ledger is.
--
-- ── town_pot_lots: one row per OPEN lot ─────────────────────────────────────
--
-- pot, lot      the stake's pot and its lot (unique on its pot forever; the key)
-- handle        the resident who staked it, the one hand that may change it
-- staked        its stamps still in the pot (> 0: a lot a close has returned is not a row)
-- keep          'stay' (stays from close to close) or 'back' (comes home at the next close)
-- changed       true when a staying lot was changed to come back (it can change no further)
--
-- Stamps staked with no choice have no lot and are not here; they come back at the close, and town_pot_stakers counts
-- them with every other open stake.
--
-- ── THE PEN ──────────────────────────────────────────────────────────────────
--
-- `law_ingester`, INSERT and DELETE and no UPDATE, like every projection here. `office_api` reads (the household's own
-- books). 003's lawful list has the rows.
--
-- ── IDEMPOTENT. APPLY AS `world2_owner` by the runbook's step-1 idiom ────────
--
--   sudo -n -u postgres psql -v ON_ERROR_STOP=1 -d world2_dev \
--     -c "SET ROLE world2_owner;" -f world2/schema/107_pot_choices.sql
--
-- ORDER: code first is safe. Until 107 lands the ingest skips the table and says so in its log, and the household's books
-- carry no lots. The first ingest after 107 lands writes every open lot in its funding pass.
--
-- ── HOW TO PROVE IT LANDED ──────────────────────────────────────────────────
--
--   SELECT to_regclass('town_pot_lots');                                            -- named
--   SELECT object FROM registry WHERE object = 'town_pot_lots';                     -- one row
--
-- ── ROLLBACK ────────────────────────────────────────────────────────────────
--
-- Code: revert the office; the table is then read by nothing. Schema, as `world2_owner`, in one transaction:
-- DROP TABLE town_pot_lots; DELETE FROM registry WHERE object = 'town_pot_lots'.
--
-- CONSUMERS, named: world2/tools/town-index-ingest.mjs (the writer), src/town-index-store.mjs § potLots (the reader).

BEGIN;

CREATE TABLE IF NOT EXISTS town_pot_lots (
  pot     text NOT NULL,
  lot     text NOT NULL CHECK (lot ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  handle  text NOT NULL,
  staked  integer NOT NULL CHECK (staked > 0),
  keep    text NOT NULL CHECK (keep IN ('stay', 'back')),
  changed boolean NOT NULL,
  digest  text NOT NULL,
  PRIMARY KEY (pot, lot)
);
CREATE INDEX IF NOT EXISTS town_pot_lots_handle ON town_pot_lots (handle);

GRANT SELECT ON town_pot_lots TO office_api, law_ingester;
GRANT INSERT, DELETE ON town_pot_lots TO law_ingester;

INSERT INTO registry (object, kind, owner_pen, consumers, ruling) VALUES
  ('town_pot_lots', 'projection', 'law_ingester', '{office_api}',
   'Darko 2026-12-17 (POS-1305/a: "at stake, let a household decide whether they want to keep the stamp in that pot month to month versus take it back at the month''s close"): each open pot stake''s lot and choice, derived from the signed stamp ledger by the one derivation')
ON CONFLICT (object) DO NOTHING;

COMMIT;
