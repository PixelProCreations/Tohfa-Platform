-- =============================================================================
-- 0229_crop_supported_grades.sql
-- BR-265: a crop type declares the SELLABLE produce grades it supports as real enum values.
--
-- crop_master.supported_grades  produce_grade[] NOT NULL DEFAULT '{}'. The same enum every other
--                               grade column uses (inventory_batches, order_items, retail_prices
--                               ...), so a crop's grades can later be joined against stock and
--                               prices without parsing text. Only GRADE_1, GRADE_2 and GRADE_3 may
--                               be declared: REJECT is the rejection bucket of goods receipt, not a
--                               grade anyone sells, so the CHECK below refuses it even for a write
--                               that bypasses the API. De-duplication and the canonical order
--                               (GRADE_1, GRADE_2, GRADE_3) are applied by the API on every write
--                               and read; the backfill below writes them canonically too.
--
-- STORAGE ONLY. Nothing (listings, pricing, goods receipt) is checked against this column yet:
-- the owner has not decided that enforcement, so it is a deliberate follow-up (BR-265 item 5).
--
-- crop_master.grade_system (free text, migration 0090) is KEPT and still read/written by the API
-- as the deprecated `gradeSystem` field, for backward compatibility.
--
-- Backfill: grade_system was free text (the mobile form wrote e.g. "Grade (G1), Grade (G2)").
-- A row whose text mentions G1 / G2 / G3 (also "Grade 1", "GRADE_2"; a standalone 1-3, so "G12"
-- is not G1) gets the matching enum values; every other row keeps the default '{}'. Only rows
-- with such a mention are updated (their updated_at is stamped by the generic touch trigger).
-- =============================================================================

-- +migrate Up
ALTER TABLE crop_master
    ADD COLUMN supported_grades produce_grade[] NOT NULL DEFAULT '{}';

ALTER TABLE crop_master
    ADD CONSTRAINT crop_master_supported_grades_sellable
    CHECK (supported_grades <@ ARRAY['GRADE_1', 'GRADE_2', 'GRADE_3']::produce_grade[]);

COMMENT ON COLUMN crop_master.supported_grades IS
    'BR-265: sellable grades (GRADE_1..GRADE_3, never REJECT) this crop type supports. Storage only; not enforced on listings/pricing/receipts yet.';
COMMENT ON COLUMN crop_master.grade_system IS
    'DEPRECATED by BR-265 (use supported_grades). Free-text preset label kept for backward compatibility.';

UPDATE crop_master cm
   SET supported_grades = ARRAY(
         SELECT g.grade
           FROM unnest(ARRAY['GRADE_1', 'GRADE_2', 'GRADE_3']::produce_grade[]) WITH ORDINALITY AS g(grade, ord)
          WHERE cm.grade_system ~* ('(^|[^a-z0-9])(g|grade)[ _-]?' || g.ord || '([^0-9]|$)')
          ORDER BY g.ord
       )
 WHERE cm.grade_system ~* '(^|[^a-z0-9])(g|grade)[ _-]?[123]([^0-9]|$)';

-- +migrate Down
ALTER TABLE crop_master
    DROP CONSTRAINT IF EXISTS crop_master_supported_grades_sellable;
ALTER TABLE crop_master
    DROP COLUMN IF EXISTS supported_grades;
COMMENT ON COLUMN crop_master.grade_system IS NULL;
