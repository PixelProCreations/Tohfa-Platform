-- =============================================================================
-- 0251_role_permission_overrides.sql
-- BR-300 (owner decision 2026-12-10): role grants become editable from the Super Admin
-- "Assign access" screen. The DATABASE OVERRIDES THE FILE: docs/rbac.json stays the default and the
-- spec of what ships; a grant a Super Admin changes in-app is stored here, marked as an override,
-- and enforced at runtime on top of rbac.json.
--
--   * role_permissions.is_override: true when the row's scope is a deliberate in-app change. The
--     seed (db/seed/002_permissions.js) never overwrites such a row, and `pnpm rbac:check` reports
--     it as intended instead of failing. An UNMARKED row that disagrees with rbac.json is still
--     drift and still fails both checks.
--   * override_by / override_at: who made the override and when (the audit_log row has the full
--     before/after; these are for the "Assign access" screen).
--   * rbac_override_version: a single-row counter bumped in the SAME transaction as every override
--     change. Every API instance compares it with the version it last loaded (at most every
--     RBAC_OVERRIDE_TTL_MS) and reloads the overrides when it moved. A sequence is NOT used on
--     purpose: nextval() is visible before the transaction commits, so another instance could
--     cache the new version number together with the old rows and never reload.
-- =============================================================================

-- +migrate Up

-- Re-runnable on purpose: this file was renumbered (it was 0229_role_permission_overrides). A database that applied the old
-- name records a different schema_migrations key and runs this file again, so every statement
-- here is a no-op when its object already exists.

ALTER TABLE role_permissions
    ADD COLUMN IF NOT EXISTS is_override boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS override_by uuid REFERENCES users (id),
    ADD COLUMN IF NOT EXISTS override_at timestamptz;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = 'role_permissions_override_stamp_chk' AND conrelid = 'role_permissions'::regclass) THEN
        ALTER TABLE role_permissions ADD CONSTRAINT role_permissions_override_stamp_chk
            CHECK ((is_override AND override_at IS NOT NULL)
            OR (NOT is_override AND override_by IS NULL AND override_at IS NULL));
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_role_permissions_override ON role_permissions (role_id) WHERE is_override;
CREATE INDEX IF NOT EXISTS idx_role_permissions_override_by ON role_permissions (override_by) WHERE override_by IS NOT NULL;

COMMENT ON COLUMN role_permissions.is_override IS
    'BR-300: true when scope was set in-app by a Super Admin and differs from docs/rbac.json. Enforced at '
    'runtime over the file default; never overwritten by db/seed/002_permissions.js; reported, not failed, '
    'by pnpm rbac:check (unless the override breaks the BR-300 policy).';
COMMENT ON COLUMN role_permissions.override_by IS 'BR-300: the Super Admin who set the override.';
COMMENT ON COLUMN role_permissions.override_at IS 'BR-300: when the override was set.';

CREATE TABLE IF NOT EXISTS rbac_override_version (
    singleton   boolean     PRIMARY KEY DEFAULT true CHECK (singleton),
    version     bigint      NOT NULL DEFAULT 0 CHECK (version >= 0),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO rbac_override_version (singleton, version) VALUES (true, 0)
ON CONFLICT (singleton) DO NOTHING;

COMMENT ON TABLE rbac_override_version IS
    'BR-300: one row. Bumped in the same transaction as every role_permissions override change, so every '
    'API instance can tell (by comparing versions) that it must reload its in-process override cache.';

-- +migrate Down

DROP TABLE IF EXISTS rbac_override_version;
DROP INDEX IF EXISTS idx_role_permissions_override_by;
DROP INDEX IF EXISTS idx_role_permissions_override;
-- Rolling back discards every in-app override. Re-project rbac.json afterwards
-- (node db/seed/002_permissions.js) so overridden rows return to the file defaults.
ALTER TABLE role_permissions
    DROP CONSTRAINT IF EXISTS role_permissions_override_stamp_chk,
    DROP COLUMN IF EXISTS override_at,
    DROP COLUMN IF EXISTS override_by,
    DROP COLUMN IF EXISTS is_override;
