-- =============================================================================
-- 0260_farmer_support_enhancements.sql
-- Farmer Help & Support (BR-60 updates):
--   1. Align support_ticket_categories with the 6 farmer categories + sort order.
--   2. Add support_ticket_attachments for multi-file (up to 5 files, 10 MiB max)
--      JPG/PNG/WebP/PDF attachments on farmer tickets and replies.
-- =============================================================================

-- +migrate Up

ALTER TABLE support_ticket_categories
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 99;

INSERT INTO support_ticket_categories (code, name, description, is_active, sort_order) VALUES
  ('LISTINGS', 'Product Listing & Orders', 'Crop listings, pricing, orders, and counter-offers', true, 1),
  ('PAYMENTS', 'Wallet & Payments', 'Payout dues, bank accounts, and wallet transactions', true, 2),
  ('CROPS_HARVESTING', 'Crop & Harvesting', 'Crop planning, diary logs, and harvest schedules', true, 3),
  ('INVENTORY_STOCK', 'Inventory & Stock', 'Inputs, stock counts, and equipment records', true, 4),
  ('ACCOUNT', 'Profile & KYC', 'Profile details, Aadhaar KYC, and farm verification', true, 5),
  ('OTHER', 'Other / General', 'General questions, app feedback, and other topics', true, 6)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order;

-- Deactivate the old APP_PROBLEM category so new tickets use the 6 current categories
-- while keeping existing rows intact for historical ticket foreign keys.
UPDATE support_ticket_categories
   SET is_active = false,
       sort_order = 99
 WHERE code = 'APP_PROBLEM';

CREATE TABLE IF NOT EXISTS support_ticket_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES farmer_support_tickets(id) ON DELETE CASCADE,
  message_id UUID REFERENCES support_ticket_messages(id) ON DELETE CASCADE,
  upload_id UUID NOT NULL REFERENCES uploads(id),
  storage_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_support_ticket_attachments_upload UNIQUE (upload_id)
);

CREATE INDEX IF NOT EXISTS idx_support_ticket_attachments_ticket
  ON support_ticket_attachments (ticket_id, message_id, created_at ASC);

-- +migrate Down

DROP INDEX IF EXISTS idx_support_ticket_attachments_ticket;
DROP TABLE IF EXISTS support_ticket_attachments;

UPDATE support_ticket_categories
   SET is_active = true
 WHERE code = 'APP_PROBLEM';

DELETE FROM support_ticket_categories
 WHERE code IN ('CROPS_HARVESTING', 'INVENTORY_STOCK')
   AND NOT EXISTS (SELECT 1 FROM farmer_support_tickets t WHERE t.category_code = support_ticket_categories.code)
   AND NOT EXISTS (SELECT 1 FROM support_tickets st WHERE st.category = support_ticket_categories.code);

UPDATE support_ticket_categories SET name = 'Account' WHERE code = 'ACCOUNT';
UPDATE support_ticket_categories SET name = 'Payments' WHERE code = 'PAYMENTS';
UPDATE support_ticket_categories SET name = 'Listings' WHERE code = 'LISTINGS';
UPDATE support_ticket_categories SET name = 'Other' WHERE code = 'OTHER';

ALTER TABLE support_ticket_categories
  DROP COLUMN IF EXISTS sort_order;
