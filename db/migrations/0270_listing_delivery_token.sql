-- =============================================================================
-- 0270_listing_delivery_token.sql
-- BR-335 (owner decision 2026-12-23): an accepted offer raises no purchase order. The farmer gets a
-- delivery token, brings the goods, and the order is raised after the quality check for the
-- accepted kilograms only.
--
--   1. listing_acceptances: the agreed terms and the token of an accepted listing, one row per
--      listing. The token itself is never stored: only its keyed digest and the counter it is
--      derived from. One open token value per warehouse (partial unique index).
--   2. delivery_token_attempts: wrong tokens per admin, for the lockout (as BR-32).
--   3. goods_receipts.listing_id: the accepted listing a token delivery belongs to (at most one
--      receipt). purchase_order_id becomes nullable; every receipt still has an order or a listing.
--   4. system_config: how long a token lives, when the farmer is reminded, how long a lockout lasts.
--      The number of attempts is the existing otp_max_attempts.
--   5. In-app templates (en, ta). None carries the token or an admin's note.
--
-- No existing row is rewritten: orders raised before this keep their receiving path.
-- Down: SET NOT NULL fails while a receipt without an order exists. That is deliberate, such a
-- receipt cannot be represented by the old schema and must not be dropped silently.
-- =============================================================================

-- +migrate Up

CREATE TABLE listing_acceptances (
    listing_id             uuid          PRIMARY KEY REFERENCES produce_listings (id),
    warehouse_id           uuid          NOT NULL REFERENCES warehouses (id),
    quantity_kg            numeric(12,3) NOT NULL CHECK (quantity_kg > 0),
    price_per_kg           numeric(12,2) NOT NULL CHECK (price_per_kg > 0),
    committed_by           uuid          NOT NULL REFERENCES users (id),
    expected_delivery_date date,
    accepted_at            timestamptz   NOT NULL DEFAULT now(),
    token_nonce            integer       NOT NULL,
    token_digest           text          NOT NULL,
    token_status           text          NOT NULL DEFAULT 'OPEN'
        CONSTRAINT listing_acceptances_token_status_chk CHECK (token_status IN ('OPEN', 'USED', 'EXPIRED')),
    expires_at             timestamptz   NOT NULL,
    used_at                timestamptz,
    used_by                uuid          REFERENCES users (id),
    reminder_sent_at       timestamptz,
    updated_at             timestamptz,
    CONSTRAINT listing_acceptances_used_chk CHECK (
        (token_status = 'USED') = (used_at IS NOT NULL) AND (used_at IS NULL) = (used_by IS NULL)
    )
);

CREATE UNIQUE INDEX uq_listing_acceptances_open_token
    ON listing_acceptances (warehouse_id, token_digest) WHERE token_status = 'OPEN';
CREATE INDEX idx_listing_acceptances_open_expiry
    ON listing_acceptances (expires_at) WHERE token_status = 'OPEN';
CREATE INDEX idx_listing_acceptances_committed_by ON listing_acceptances (committed_by);
CREATE INDEX idx_listing_acceptances_used_by ON listing_acceptances (used_by);

COMMENT ON TABLE listing_acceptances IS
    'BR-335: the agreed terms, destination and delivery token of an accepted listing.';
COMMENT ON COLUMN listing_acceptances.committed_by IS
    'BR-335: the admin who approved, or whose offer the farmer accepted: purchase_orders.issued_by later.';
COMMENT ON COLUMN listing_acceptances.token_digest IS
    'BR-335: keyed digest of the 6-digit token. The token itself is never stored.';

CREATE TABLE delivery_token_attempts (
    user_id        uuid        PRIMARY KEY REFERENCES users (id),
    failed_count   integer     NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
    last_failed_at timestamptz
);
COMMENT ON TABLE delivery_token_attempts IS
    'BR-335: consecutive wrong delivery tokens per admin; reset by a recorded delivery or after the lock window.';

ALTER TABLE goods_receipts
    ADD COLUMN listing_id uuid REFERENCES produce_listings (id),
    ALTER COLUMN purchase_order_id DROP NOT NULL;
ALTER TABLE goods_receipts
    ADD CONSTRAINT goods_receipts_source_chk CHECK (purchase_order_id IS NOT NULL OR listing_id IS NOT NULL);
CREATE UNIQUE INDEX uq_goods_receipts_listing_id ON goods_receipts (listing_id) WHERE listing_id IS NOT NULL;
COMMENT ON COLUMN goods_receipts.listing_id IS
    'BR-335: the accepted listing of a token delivery; NULL when received against an existing purchase order.';
COMMENT ON COLUMN goods_receipts.purchase_order_id IS
    'BR-335: NULL on a token delivery until its quality check (or accepted quality offer) raises the order.';

INSERT INTO system_config (key, value, data_type, description) VALUES
    ('delivery_token_ttl_hours', '48'::jsonb, 'number',
     'BR-335: hours a farmer has to bring accepted produce, from acceptance or from the start of the listing''s available_from day (Asia/Kolkata) when later. Owner decision 2026-12-23: two days.'),
    ('delivery_token_reminder_hours', '24'::jsonb, 'number',
     'BR-335: hours before a delivery token expires at which the farmer is reminded once.'),
    ('delivery_token_lock_minutes', '15'::jsonb, 'number',
     'BR-335: minutes an admin is locked after otp_max_attempts wrong delivery tokens. UNCONFIRMED default.')
ON CONFLICT (key) DO NOTHING;

INSERT INTO notification_templates (code, channel, locale, subject, body_template, is_active) VALUES
    ('LISTING_OFFER_ACCEPTED', 'IN_APP', 'en', 'Offer accepted',
     'Your {{produceName}} offer is accepted. Open the listing to see your delivery token and where to bring the produce.', true),
    ('LISTING_OFFER_ACCEPTED', 'IN_APP', 'ta', 'சலுகை ஏற்கப்பட்டது',
     'உங்கள் {{produceName}} சலுகை ஏற்கப்பட்டது. விநியோக டோக்கனையும் விளைபொருளைக் கொண்டு வர வேண்டிய இடத்தையும் காண பட்டியலைத் திறக்கவும்.', true),
    ('LISTING_TOKEN_EXPIRING', 'IN_APP', 'en', 'Bring your produce soon',
     'Your delivery token for {{produceName}} expires soon. Open the listing to see the last date and time.', true),
    ('LISTING_TOKEN_EXPIRING', 'IN_APP', 'ta', 'விளைபொருளை விரைவில் கொண்டு வாருங்கள்',
     '{{produceName}} க்கான உங்கள் விநியோக டோக்கன் விரைவில் காலாவதியாகிறது. கடைசி தேதியையும் நேரத்தையும் காண பட்டியலைத் திறக்கவும்.', true),
    ('LISTING_TOKEN_EXPIRED', 'IN_APP', 'en', 'Delivery token expired',
     'Your {{produceName}} was not delivered in time, so the listing is closed. You can create a new listing.', true),
    ('LISTING_TOKEN_EXPIRED', 'IN_APP', 'ta', 'விநியோக டோக்கன் காலாவதியானது',
     'உங்கள் {{produceName}} உரிய நேரத்தில் கொண்டு வரப்படாததால் பட்டியல் மூடப்பட்டது. நீங்கள் புதிய பட்டியலை உருவாக்கலாம்.', true),
    ('LISTING_QUALITY_PASSED', 'IN_APP', 'en', 'Quality check passed',
     'Your {{produceName}} delivery is checked: {{passedKg}} kg passed.', true),
    ('LISTING_QUALITY_PASSED', 'IN_APP', 'ta', 'தரச் சோதனையில் தேர்ச்சி',
     'உங்கள் {{produceName}} விநியோகம் சோதிக்கப்பட்டது: {{passedKg}} கிலோ தேர்ச்சி பெற்றது.', true),
    ('LISTING_QUALITY_REJECTED', 'IN_APP', 'en', 'Quality check result',
     'Your {{produceName}} delivery is checked: {{passedKg}} kg passed, {{rejectedKg}} kg rejected (reason: {{reasonCode}}).', true),
    ('LISTING_QUALITY_REJECTED', 'IN_APP', 'ta', 'தரச் சோதனை முடிவு',
     'உங்கள் {{produceName}} விநியோகம் சோதிக்கப்பட்டது: {{passedKg}} கிலோ தேர்ச்சி, {{rejectedKg}} கிலோ நிராகரிப்பு (காரணம்: {{reasonCode}}).', true)
ON CONFLICT (code, channel, locale) DO NOTHING;

-- +migrate Down

-- Templates already referenced by a sent notification are kept (FK); only unused ones go.
DELETE FROM notification_templates t
 WHERE t.code IN ('LISTING_OFFER_ACCEPTED', 'LISTING_TOKEN_EXPIRING', 'LISTING_TOKEN_EXPIRED',
                  'LISTING_QUALITY_PASSED', 'LISTING_QUALITY_REJECTED')
   AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.template_id = t.id);

DELETE FROM system_config
 WHERE key IN ('delivery_token_ttl_hours', 'delivery_token_reminder_hours', 'delivery_token_lock_minutes');

ALTER TABLE goods_receipts ALTER COLUMN purchase_order_id SET NOT NULL;
DROP INDEX IF EXISTS uq_goods_receipts_listing_id;
ALTER TABLE goods_receipts
    DROP CONSTRAINT IF EXISTS goods_receipts_source_chk,
    DROP COLUMN IF EXISTS listing_id;

DROP TABLE IF EXISTS delivery_token_attempts;
DROP TABLE IF EXISTS listing_acceptances;
