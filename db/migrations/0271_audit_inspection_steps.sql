-- =============================================================================
-- 0271_audit_inspection_steps.sql
--
-- BR-336: the 12-step audit inspection. Steps 1 to 11 are stored here, one row
-- per (audit, step). Step 12 is the existing score sheet
-- (audit_category_scores, 0027) and is deliberately not duplicated.
--
-- `data` is jsonb because each step has its own small set of fields that no
-- query filters on; its shape is enforced by the strict Zod schema of the step
-- (audit-inspection.schema.ts), and ids inside it are checked against the
-- audited farm before they are written.
--
-- Additive only: no existing table or row is touched.
-- =============================================================================

-- +migrate Up

CREATE TABLE audit_inspection_steps (
    audit_id    uuid        NOT NULL REFERENCES audits (id) ON DELETE CASCADE,
    step        smallint    NOT NULL CHECK (step BETWEEN 1 AND 11),
    data        jsonb       NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    version     integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
    saved_by    uuid        NOT NULL REFERENCES users (id),
    saved_at    timestamptz NOT NULL DEFAULT now(),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz,
    PRIMARY KEY (audit_id, step)
);

CREATE INDEX idx_audit_inspection_steps_saved_by ON audit_inspection_steps (saved_by);

COMMENT ON TABLE audit_inspection_steps IS
    'BR-336: what the auditor recorded in inspection steps 1 to 11. A record of the '
    'visit only: it never changes the farmer''s own profile, farm, certificates, soil '
    'tests or documents. Written only while the audit is IN_PROGRESS.';
COMMENT ON COLUMN audit_inspection_steps.version IS
    'BR-336: 1 on the first save, +1 on each later one. A save names the version it '
    'was based on; a mismatch is 409 CONFLICT, never an overwrite.';

-- Only this table's trigger: the generic app_attach_updated_at_triggers() would
-- also bring back the one 0066 dropped on purpose (support_messages, BR-97).
CREATE TRIGGER trg_audit_inspection_steps_touch_updated_at
    BEFORE UPDATE ON audit_inspection_steps
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

-- +migrate Down

DROP TABLE IF EXISTS audit_inspection_steps;
