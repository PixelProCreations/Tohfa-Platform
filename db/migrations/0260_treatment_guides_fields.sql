-- =============================================================================
-- 0260_treatment_guides_fields.sql
-- BR-309: the admin Add Guide form has four fields the server did not store
-- (linked input, growing stage, frequency, restrictions). Owner rule: never
-- remove a field, so all four are stored. All optional; static admin text
-- (BR-38): nothing schedules or suggests from them.
-- =============================================================================

-- +migrate Up
ALTER TABLE treatment_guides
    ADD COLUMN IF NOT EXISTS input_id      uuid REFERENCES approved_inputs (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS growing_stage text,
    ADD COLUMN IF NOT EXISTS frequency     text,
    ADD COLUMN IF NOT EXISTS restrictions  text,
    ADD COLUMN IF NOT EXISTS updated_by    uuid REFERENCES users (id) ON DELETE SET NULL;

ALTER TABLE treatment_guides DROP CONSTRAINT IF EXISTS treatment_guides_text_fields_chk;
ALTER TABLE treatment_guides ADD CONSTRAINT treatment_guides_text_fields_chk CHECK (
    (growing_stage IS NULL OR char_length(growing_stage) BETWEEN 1 AND 120) AND
    (frequency     IS NULL OR char_length(frequency)     BETWEEN 1 AND 200) AND
    (restrictions  IS NULL OR char_length(restrictions)  BETWEEN 1 AND 1000)
);

CREATE INDEX IF NOT EXISTS idx_treatment_guides_input ON treatment_guides (input_id) WHERE input_id IS NOT NULL;

-- No trigger call here: treatment_guides already has its own touch trigger (0211), and the global
-- app_attach_updated_at_triggers() would re-attach one to append-only support_messages.

-- +migrate Down
ALTER TABLE treatment_guides
    DROP CONSTRAINT IF EXISTS treatment_guides_text_fields_chk,
    DROP COLUMN IF EXISTS updated_by,
    DROP COLUMN IF EXISTS restrictions,
    DROP COLUMN IF EXISTS frequency,
    DROP COLUMN IF EXISTS growing_stage,
    DROP COLUMN IF EXISTS input_id;
