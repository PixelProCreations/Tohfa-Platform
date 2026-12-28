-- =============================================================================
-- 0209_invoices_warehouses_additions.sql
-- Batch D & J: add invoice bill_to + idempotency_key and warehouse region /
-- assigned_admin_id columns.
-- =============================================================================

-- +migrate Up
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS bill_to text,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_idempotency_key
  ON invoices (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE warehouses
  ADD COLUMN IF NOT EXISTS region varchar(100),
  ADD COLUMN IF NOT EXISTS assigned_admin_id uuid REFERENCES users (id);

CREATE INDEX IF NOT EXISTS idx_warehouses_assigned_admin_id
  ON warehouses (assigned_admin_id)
  WHERE assigned_admin_id IS NOT NULL;

-- +migrate Down
DROP INDEX IF EXISTS idx_warehouses_assigned_admin_id;
ALTER TABLE warehouses
  DROP COLUMN IF EXISTS assigned_admin_id,
  DROP COLUMN IF EXISTS region;

DROP INDEX IF EXISTS uq_invoices_idempotency_key;
ALTER TABLE invoices
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS bill_to;
