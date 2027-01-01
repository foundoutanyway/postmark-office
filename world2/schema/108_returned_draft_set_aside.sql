-- 108 — the copy a settlement wrote back is set aside once its mark stands again
--       (POS-1776)
--
-- RULED (Darko, 2026-12-22, POS-1776/a): a stamp that lands just after a
-- settlement has read the ledger counts "at the next settlement"; if it is still
-- behind the mark by then, "the mark goes back where it stood, with nothing more
-- asked". The settlement that took the mark also wrote it back to its household as
-- a private draft (076, WLD-51 G1). When the mark stands again that copy says
-- something untrue, that the mark is waiting to be put forward, and staking it
-- would file a second claim on a standing mark.
--
-- So the clearing that brings the mark back sets that copy aside: the row gets the
-- status `set_aside`, a cause (`refusal_check`) and an instant (`decided_at`), and
-- the drafts reads, which ask for status 'draft', no longer show it. This leaves
-- the old row where it is; removing it is a separate step. Shape: Rivet and Bevel
-- on POS-1776, 2026-12-28. Wright, the same day: "only the untouched copy the
-- settlement wrote itself may go, and a draft its author has edited always stays."
--
-- ── WHAT IT CHANGES ─────────────────────────────────────────────────────────
--
--   · CHECK claims_status_check: one status more, `set_aside`.
--   · POLICIES claims_read, claims_insert, claims_update_office: `set_aside` is
--     named beside `draft`, so the row stays as private as the draft it was. They
--     named one private status, and every other one is public.
--   · POLICY claims_update_clearing: the clearing still can't see or write a draft,
--     but for one shape: a RETURNED draft (`data._returned`) of a house its
--     transaction declared, which it may only leave as `set_aside`.
--   · FUNCTION claims_update_guard() (007's body, kept): for `clearing_job`, a row
--     that is or becomes private may change in one way, below; for the doors, the
--     return marker can't be written, and composing a draft again removes it.
--   · FUNCTION claims_insert_carry_only() (078's three arms verbatim): before them,
--     no pen but the clearing files a claim that carries the return marker, and
--     none files one already set aside.
--
-- NO GRANT. `clearing_job` has held UPDATE on claims since 002, and gets no DELETE.
--
-- ── THE ONE CHANGE THE CLEARING MAY MAKE TO A DRAFT ─────────────────────────
--
-- draft -> set_aside, with a cause and an instant, and no other column changed,
-- only when ALL of these hold:
--
--   · ITS PROVENANCE. `data._returned` names a mark and a window; the row was
--     written in that window; and that window's own receipt, which only the
--     clearing writes, says it took this mark for having no stamps and returned
--     this copy to this house (`settlement.unpublished`, `settlement.drafts.
--     returned`). The marker alone would not prove who wrote the row.
--   · THE MARK STANDS AGAIN, under the same id, slug, owner and house.
--   · IT IS UNTOUCHED: its class, body, geometry, box, data, parent, stake and
--     supersedes are what materialize.mjs § returnToDrafts writes for that mark, by
--     that function's own rules (`RETURN_DROPS`, the slug in the geometry, a box
--     only for a placed mark). One value that differs is an edit, whichever it is.
--
-- Anything else is refused, so an edited or unprovable draft stays as it is.
-- test/late-stamp-restoration.test.mjs holds the two copies of those rules together: a
-- mark carrying every dropped key is returned and set aside.
--
-- ── IDEMPOTENT. APPLY AS `world2_owner`, BEFORE THE OFFICE CODE ─────────────
--
--   sudo -n -u postgres psql -v ON_ERROR_STOP=1 -d "$DB" \
--     -c "SET ROLE world2_owner;" -f world2/schema/108_returned_draft_set_aside.sql
--
-- Code first is safe and incomplete: the clearing still brings the mark back, its
-- draft stays in the household's drafts. Once 108 is on, that copy goes the next time
-- its mark leaves and comes back.
--
-- ROLLING THE CODE BACK after a copy has been set aside takes one statement on the
-- store, before the older code serves (deploy/DEPLOY.md § 108, step 4).
-- It waits at most 5 s for its locks. A later re-run of 007, 024, 076 or 078
-- restores that file's own policy or function; run this file again after it.
--
-- ── HOW TO PROVE IT LANDED ──────────────────────────────────────────────────
--
--   SELECT pg_get_constraintdef(oid) LIKE '%set_aside%' FROM pg_constraint WHERE conname = 'claims_status_check';          -- t
--   SELECT count(*) FROM pg_policies WHERE tablename = 'claims' AND concat(qual, with_check) LIKE '%set_aside%';           -- 4
--   SELECT prosrc LIKE '%set_aside%' FROM pg_proc WHERE proname = 'claims_update_guard';                                 -- t
--   SELECT prosrc LIKE '%set_aside%' AND prosrc LIKE '%_held_through%' FROM pg_proc WHERE proname = 'claims_insert_carry_only';  -- t
--   SELECT has_table_privilege('clearing_job', 'claims', 'DELETE');                                                      -- f
--
-- CONSUMERS: world2/tools/materialize.mjs § restoreLateBacked (the writer);
-- src/world2-claims.mjs § claimRowsForSlug and src/claim-effects.mjs (the two reads
-- that name no status, and leave the row out); migrations-landed.mjs (the probe).

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE claims DROP CONSTRAINT IF EXISTS claims_status_check;
ALTER TABLE claims ADD CONSTRAINT claims_status_check
  CHECK (status IN ('draft','pending','locked','refused','retracted','held_review','set_aside'));

-- ── the row stays private ───────────────────────────────────────────────────
ALTER POLICY claims_read ON claims
  USING (status NOT IN ('draft', 'set_aside')
         OR household = ANY(string_to_array(NULLIF(current_setting('app.household_keys', true), ''), ',')));
ALTER POLICY claims_insert ON claims
  WITH CHECK (status NOT IN ('draft', 'set_aside')
              OR household = ANY(string_to_array(NULLIF(current_setting('app.household_keys', true), ''), ',')));
ALTER POLICY claims_update_office ON claims
  USING       (status NOT IN ('draft', 'set_aside')
               OR household = ANY(string_to_array(NULLIF(current_setting('app.household_keys', true), ''), ',')))
  WITH CHECK  (status NOT IN ('draft', 'set_aside')
               OR household = ANY(string_to_array(NULLIF(current_setting('app.household_keys', true), ''), ',')));

-- ── the clearing: a returned draft in, a set-aside row out ──────────────────
ALTER POLICY claims_update_clearing ON claims
  USING       (status NOT IN ('draft', 'set_aside')
               OR (status = 'draft' AND data ? '_returned'
                   AND household = ANY(string_to_array(NULLIF(current_setting('app.household_keys', true), ''), ','))))
  WITH CHECK  (status NOT IN ('draft', 'set_aside')
               OR (status = 'set_aside' AND data ? '_returned'
                   AND household = ANY(string_to_array(NULLIF(current_setting('app.household_keys', true), ''), ','))));

CREATE OR REPLACE FUNCTION claims_update_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'clearing_job' THEN
    -- 108: a private row changes under this pen in one way: a settlement's own untouched copy, set aside
    IF OLD.status NOT IN ('draft', 'set_aside') AND NEW.status NOT IN ('draft', 'set_aside') THEN RETURN NEW; END IF;
    IF OLD.status = 'draft' AND NEW.status = 'set_aside'
       AND NEW.refusal_check IS NOT NULL AND NEW.decided_at IS NOT NULL
       AND (to_jsonb(NEW) - 'status' - 'refusal_check' - 'decided_at') = (to_jsonb(OLD) - 'status' - 'refusal_check' - 'decided_at')
       AND OLD.data -> '_returned' ->> 'window' = OLD.window_id::text
       AND EXISTS (SELECT 1 FROM windows w
                    WHERE w.id = OLD.window_id
                      AND w.receipts -> 'settlement' -> 'unpublished' ? OLD.slug
                      AND w.receipts -> 'settlement' -> 'drafts' -> 'returned'
                          @> jsonb_build_array(jsonb_build_object('slug', OLD.slug, 'household', OLD.household)))
       AND EXISTS (SELECT 1 FROM marks m
                    WHERE m.id::text = OLD.data -> '_returned' ->> 'mark' AND m.status = 'standing'
                      AND m.slug = OLD.slug AND m.owner = OLD.claimant AND m.household = OLD.household
                      -- the payload returnToDrafts writes for this mark, whole
                      AND m.kind = OLD.class
                      AND m.body IS NOT DISTINCT FROM OLD.body
                      AND m.parent IS NOT DISTINCT FROM OLD.parent
                      AND OLD.stake = 0 AND OLD.supersedes IS NULL
                      AND jsonb_build_object('slug', m.slug) || COALESCE(m.geometry, '{}'::jsonb) = OLD.geometry
                      AND CASE WHEN jsonb_typeof(m.geometry -> 'at') = 'object' AND jsonb_typeof(m.geometry -> 'extent') = 'object'
                               THEN m.bbox::text END IS NOT DISTINCT FROM OLD.bbox::text
                      AND COALESCE(m.data, '{}'::jsonb)
                          - ARRAY['_act_id','_place_from','_journal_seq','_deferred_act','_carried_by','_ingested_from','_fileAt','_origin','_returned']
                          = OLD.data - '_returned') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'claims: clearing_job may change a private row in one way: a draft a settlement returned (data._returned, named on that window''s receipt), exactly as it was written, becomes set_aside with a cause once its mark stands again (POS-1776)';
  END IF;

  -- 108: a set-aside row is finished, and no door writes one
  IF OLD.status = 'set_aside' OR NEW.status = 'set_aside' THEN
    RAISE EXCEPTION 'claims: "%": only the clearing sets a returned draft aside, and nothing changes it after', COALESCE(NEW.slug, NEW.id::text);
  END IF;
  -- 108: the return marker is the clearing's word. Composing the draft again makes it the author's own, so the marker
  -- goes; put forward, it may ride as it was, and never as anything else.
  IF NEW.data ? '_returned' THEN
    IF NEW.status = 'draft' THEN
      NEW.data := NEW.data - '_returned';
    ELSIF NEW.data -> '_returned' IS DISTINCT FROM OLD.data -> '_returned' THEN
      RAISE EXCEPTION 'claims: only the clearing writes data._returned, the marker of a draft a settlement returned (POS-1776)';
    END IF;
  END IF;

  -- THE BOUNDARY CROSSES ONCE. Submit is the private/public boundary (gold
  -- §4 Phase 5.6); nothing comes back over it.
  IF NEW.status = 'draft' AND OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'claims: "%" is already on the public docket and cannot become a draft again — submit is the private/public boundary and it crosses once',
      COALESCE(NEW.slug, NEW.id::text);
  END IF;

  -- COMPOSE: draft -> draft. The author rewrites their own draft freely; that
  -- is what a compose space is. RLS is what makes "their own" true — this
  -- trigger rules on the transition, never on the reader.
  IF OLD.status = 'draft' AND NEW.status = 'draft'
     AND NEW.id = OLD.id AND NEW.claimant = OLD.claimant
     AND NEW.household IS NOT DISTINCT FROM OLD.household THEN
    RETURN NEW;
  END IF;

  -- SUBMIT: draft -> pending. The claim joins the docket HERE, so window_id and
  -- submitted_at move with it: a draft rides no candle, and it takes the one
  -- burning at the moment its author submits, which is what those two columns
  -- have always meant.
  IF OLD.status = 'draft' AND NEW.status = 'pending'
     AND NEW.id = OLD.id AND NEW.claimant = OLD.claimant
     AND NEW.household IS NOT DISTINCT FROM OLD.household THEN
    RETURN NEW;
  END IF;

  -- RETRACT: pending -> retracted, free until close (gold §1). Unchanged.
  IF OLD.status = 'pending' AND NEW.status = 'retracted'
     AND NEW.id = OLD.id AND NEW.window_id = OLD.window_id
     AND NEW.claimant = OLD.claimant AND NEW.body IS NOT DISTINCT FROM OLD.body
     AND NEW.geometry IS NOT DISTINCT FROM OLD.geometry
     AND NEW.stake = OLD.stake THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'claims: % may compose a draft (draft -> draft), submit it (draft -> pending), or retract a pending claim (pending -> retracted, fields untouched) — nothing else, and never back to draft',
    current_user;
END $$;

CREATE OR REPLACE FUNCTION claims_insert_carry_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- 108: a claim is born neither set aside nor, by any pen but the clearing's, as a settlement's return
  IF NEW.status = 'set_aside' THEN
    RAISE EXCEPTION 'claims: a claim is never filed set_aside; the clearing sets a returned draft aside (POS-1776)';
  END IF;
  IF current_user NOT IN ('clearing_job', 'world2_owner') AND NEW.data ? '_returned' THEN
    RAISE EXCEPTION 'claims: only the clearing writes data._returned, the marker of a draft a settlement returned (POS-1776)';
  END IF;
  IF current_user <> 'clearing_job' THEN RETURN NEW; END IF;
  -- 068: a carried mark's claim
  IF NEW.status = 'locked' AND NEW.supersedes IS NOT NULL
     AND NEW.data IS NOT NULL AND NEW.data ? '_carried_by' THEN
    RETURN NEW;
  END IF;
  -- 076: a taken mark, returned to its author's drafts, in its own house, once per take
  IF NEW.status = 'draft' AND NEW.stake = 0 AND NEW.supersedes IS NULL
     AND NEW.data IS NOT NULL AND jsonb_typeof(NEW.data -> '_returned') = 'object'
     AND EXISTS (SELECT 1 FROM marks m
                  WHERE m.id::text = NEW.data -> '_returned' ->> 'mark'
                    AND m.slug = NEW.slug AND m.owner = NEW.claimant
                    AND NEW.household = m.household
                    AND m.status = 'retired' AND m.retired_cause = 'settlement-unpublish'
                    AND m.retired_window = NEW.window_id
                    AND NEW.data -> '_returned' ->> 'window' = m.retired_window::text
                    AND NOT EXISTS (SELECT 1 FROM claims c
                                     WHERE c.data -> '_returned' ->> 'mark' = m.id::text
                                       AND c.data -> '_returned' ->> 'window' = m.retired_window::text)) THEN
    RETURN NEW;
  END IF;
  -- 078: a hold printout, the same standing mark moved into or out of hands, or to a new owner, and nothing else (POS-688)
  IF NEW.status = 'locked' AND NEW.supersedes IS NOT NULL
     AND NEW.data IS NOT NULL AND NEW.data ? '_held_through'
     AND EXISTS (SELECT 1 FROM marks m
                  WHERE m.id = NEW.supersedes AND m.status = 'standing'
                    AND m.slug = NEW.slug AND m.owner = NEW.claimant
                    AND m.kind = NEW.class
                    AND m.body IS NOT DISTINCT FROM NEW.body
                    AND (COALESCE(m.data, '{}'::jsonb) - 'held_by' - 'owned_by' - '_placed' - '_held_through' - '_fileAt' - '_origin')
                      = (NEW.data - 'held_by' - 'owned_by' - '_placed' - '_held_through' - '_fileAt' - '_origin')) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'claims: clearing_job may insert only a carried mark''s claim (status locked, superseding a standing mark, data._carried_by naming the move: POS-441), a taken mark''s return to its author''s drafts, once, in its own house and window (status draft, stake 0, data._returned naming the mark the sweep retired: WLD-51), or a hold printout (status locked, superseding its own standing mark, by its owner, with its kind, body and data but for where it is, whose hands it is in or whose it is, data._held_through naming the cutoff: POS-688)';
END $$;

UPDATE registry SET ruling = ruling || ' + 108: status set_aside, private as a draft: the clearing sets aside the untouched draft a settlement returned once its mark stands again (POS-1776), narrowed by trigger; only the clearing writes data._returned'
  WHERE object = 'claims' AND ruling NOT LIKE '%108:%';

COMMIT;
