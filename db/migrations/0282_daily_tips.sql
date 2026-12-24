-- =============================================================================
-- 0282_daily_tips.sql
-- BR-355: "Tip of the Day". Short advice cards an admin (SUPER_ADMIN / TOHFA_ADMIN, permission
-- `daily_tips.manage`) writes in the Community section, each with one optional photo, and that
-- farmers read on their dashboard (active tips only).
--
-- daily_tips
--   title / body          English text, the length caps (120 / 600) are also CHECKs so a caller
--                         that is not the HTTP route cannot store a longer card.
--   title_ta / body_ta    Optional Tamil text; null falls back to English on mobile.
--   image_upload_id       The `uploads` row of the photo (purpose DAILY_TIP_IMAGE), referenced the
--                         same way learning_article_images.upload_id references it (BR-269): the
--                         storage key is read through the upload and signed per response, so
--                         neither the key nor a permanent URL is ever stored here. Removing or
--                         replacing the photo does not delete the file (orphan sweep is later).
--   is_active             Only active tips reach a farmer.
--   sort_order            Ascending display order; ties broken by created_at, newest first.
--
-- A tip is hard-deleted by DELETE /admin/daily-tips/{id}: it is editorial content, not a ledger,
-- and the audit_log row written in the same transaction keeps the "before" image.
-- =============================================================================

-- +migrate Up
CREATE TABLE daily_tips (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    title            text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    body             text        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 600),
    title_ta         text        NULL CHECK (title_ta IS NULL OR char_length(title_ta) <= 120),
    body_ta          text        NULL CHECK (body_ta IS NULL OR char_length(body_ta) <= 600),
    image_upload_id  uuid        NULL REFERENCES uploads (id),
    is_active        boolean     NOT NULL DEFAULT true,
    sort_order       int         NOT NULL DEFAULT 0,
    created_by       uuid        NULL REFERENCES users (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);

-- The farmer read: active tips in display order.
CREATE INDEX idx_daily_tips_active_order
    ON daily_tips (sort_order, created_at DESC)
    WHERE is_active;

COMMENT ON TABLE daily_tips IS
    'BR-355: Tip of the Day cards written by admins (daily_tips.manage); farmers read active ones. Photo served only as a signed URL.';
COMMENT ON COLUMN daily_tips.image_upload_id IS
    'BR-355: the DAILY_TIP_IMAGE upload. The storage key is read through it and signed per response; never stored or returned raw.';

SELECT app_attach_updated_at_triggers();

-- +migrate Down
DROP TABLE IF EXISTS daily_tips;
