-- =============================================================================
-- 0211_catalog_bank_accounts.sql
-- Batch G (Treatment Guides) & Batch H (Platform Bank Accounts).
-- =============================================================================

-- +migrate Up
CREATE TABLE IF NOT EXISTS treatment_guides (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pest_library_id   uuid REFERENCES pest_library (id) ON DELETE SET NULL,
    crop_id           uuid REFERENCES crop_master (id) ON DELETE SET NULL,
    crop_name         text,
    title             text NOT NULL CHECK (btrim(title) <> ''),
    method            text NOT NULL CHECK (method IN ('organic', 'chemical', 'biological', 'cultural')),
    summary           text NOT NULL CHECK (btrim(summary) <> ''),
    dosage            text,
    application_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
    phi_days          integer CHECK (phi_days IS NULL OR phi_days >= 0),
    safety_notes      text,
    is_active         boolean NOT NULL DEFAULT true,
    created_by        uuid REFERENCES users (id),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz
);

CREATE INDEX IF NOT EXISTS idx_treatment_guides_pest ON treatment_guides (pest_library_id);
CREATE INDEX IF NOT EXISTS idx_treatment_guides_method ON treatment_guides (method) WHERE is_active;

CREATE TABLE IF NOT EXISTS platform_bank_accounts (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_name        text NOT NULL CHECK (btrim(account_name) <> ''),
    bank_name           text NOT NULL CHECK (btrim(bank_name) <> ''),
    account_number_last4 text NOT NULL CHECK (char_length(account_number_last4) = 4),
    account_number_hash text NOT NULL,
    ifsc_code           text NOT NULL CHECK (btrim(ifsc_code) <> ''),
    branch              text,
    account_type        text NOT NULL DEFAULT 'CURRENT'
                          CHECK (account_type IN ('CURRENT', 'ESCROW', 'SAVINGS')),
    purpose             text NOT NULL DEFAULT 'GENERAL'
                          CHECK (purpose IN ('COLLECTIONS', 'PAYOUTS', 'GENERAL')),
    is_primary          boolean NOT NULL DEFAULT false,
    is_active           boolean NOT NULL DEFAULT true,
    created_by          uuid NOT NULL REFERENCES users (id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz
);

CREATE INDEX IF NOT EXISTS idx_platform_bank_accounts_active ON platform_bank_accounts (is_active, created_at DESC);

DROP TRIGGER IF EXISTS trg_treatment_guides_touch_updated_at ON treatment_guides;
CREATE TRIGGER trg_treatment_guides_touch_updated_at
  BEFORE UPDATE ON treatment_guides
  FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

DROP TRIGGER IF EXISTS trg_platform_bank_accounts_touch_updated_at ON platform_bank_accounts;
CREATE TRIGGER trg_platform_bank_accounts_touch_updated_at
  BEFORE UPDATE ON platform_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

-- +migrate Down
DROP TABLE IF EXISTS platform_bank_accounts;
DROP TABLE IF EXISTS treatment_guides;
