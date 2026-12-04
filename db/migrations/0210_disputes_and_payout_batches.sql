-- =============================================================================
-- 0210_disputes_and_payout_batches.sql
-- Batch B (Farmer Dispute Mediation) and Batch F (Payout Batch Grouping).
-- =============================================================================

-- +migrate Up
CREATE TABLE IF NOT EXISTS disputes (
    id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_number            text NOT NULL UNIQUE,
    farmer_id                 uuid NOT NULL REFERENCES farmers (id) ON DELETE RESTRICT,
    purchase_order_id         uuid REFERENCES purchase_orders (id) ON DELETE SET NULL,
    order_id                  uuid REFERENCES orders (id) ON DELETE SET NULL,
    subject                   text NOT NULL CHECK (btrim(subject) <> ''),
    description               text NOT NULL CHECK (btrim(description) <> ''),
    status                    text NOT NULL DEFAULT 'OPEN'
                                CHECK (status IN ('OPEN', 'UNDER_MEDIATION', 'RESOLVED', 'ESCALATED', 'DISMISSED')),
    claim_amount              numeric(12,2) CHECK (claim_amount IS NULL OR claim_amount >= 0),
    resolution_amount         numeric(12,2) CHECK (resolution_amount IS NULL OR resolution_amount >= 0),
    resolution_summary        text,
    payout_adjustment_txn_id  uuid REFERENCES wallet_transactions (id),
    evidence_urls             jsonb NOT NULL DEFAULT '[]'::jsonb,
    mediated_by               uuid REFERENCES users (id),
    mediated_at               timestamptz,
    mediation_idempotency_key text UNIQUE,
    created_at                timestamptz NOT NULL DEFAULT now(),
    updated_at                timestamptz
);

CREATE INDEX IF NOT EXISTS idx_disputes_farmer_id ON disputes (farmer_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_disputes_status ON disputes (status, created_at DESC);

CREATE TABLE IF NOT EXISTS dispute_notes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id  uuid NOT NULL REFERENCES disputes (id) ON DELETE CASCADE,
    author_id   uuid NOT NULL REFERENCES users (id),
    author_role text NOT NULL,
    is_internal boolean NOT NULL DEFAULT true,
    note        text NOT NULL CHECK (btrim(note) <> ''),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dispute_notes_dispute_id ON dispute_notes (dispute_id, created_at ASC);

CREATE TABLE IF NOT EXISTS payout_batches (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_number    text NOT NULL UNIQUE,
    batch_date      date NOT NULL DEFAULT CURRENT_DATE,
    status          text NOT NULL DEFAULT 'PENDING'
                      CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
    farmer_count    integer NOT NULL DEFAULT 0 CHECK (farmer_count >= 0),
    total_amount    numeric(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    created_by      uuid NOT NULL REFERENCES users (id),
    idempotency_key text UNIQUE,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz
);

CREATE INDEX IF NOT EXISTS idx_payout_batches_status_date
  ON payout_batches (status, batch_date DESC, created_at DESC);

ALTER TABLE payouts
  ADD COLUMN IF NOT EXISTS batch_id uuid REFERENCES payout_batches (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_payouts_batch_id
  ON payouts (batch_id)
  WHERE batch_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_disputes_touch_updated_at ON disputes;
CREATE TRIGGER trg_disputes_touch_updated_at
  BEFORE UPDATE ON disputes
  FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

DROP TRIGGER IF EXISTS trg_payout_batches_touch_updated_at ON payout_batches;
CREATE TRIGGER trg_payout_batches_touch_updated_at
  BEFORE UPDATE ON payout_batches
  FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

-- +migrate Down
DROP INDEX IF EXISTS idx_payouts_batch_id;
ALTER TABLE payouts DROP COLUMN IF EXISTS batch_id;
DROP TABLE IF EXISTS payout_batches;
DROP TABLE IF EXISTS dispute_notes;
DROP TABLE IF EXISTS disputes;
