-- =============================================================================
-- 0228_warehouse_staff_photo_and_attachments.sql
-- BR-264 (owner/user request 2026-12-10): a warehouse staff record can carry a photo and up to one
-- uploaded file per document type, chosen when the record is created.
--
--   * warehouse_staff.photo_key: the storage key of a STAFF_PHOTO upload (EXIF/GPS stripped by the
--     API before it is attached). Never returned to a client: the detail read signs a 15-minute URL.
--     Unique, so one uploaded file can never be two people's photo (409 on body.photoUploadId).
--   * warehouse_staff_attachments: one row per (staff member, document type), each pointing at a
--     STAFF_DOCUMENT upload. upload_id is UNIQUE so one file never backs two records (409), as
--     warehouse_documents does for BR-105. mime_type is the type the API SNIFFED from the bytes
--     (an image re-encoded without EXIF/GPS, or a PDF kept as is), never the client's declaration.
--   * The older BR-167 sub-resource warehouse_staff_documents (0096: a typed number plus a client
--     URL) is a different thing and is not touched here.
-- =============================================================================

-- +migrate Up

ALTER TABLE warehouse_staff
    ADD COLUMN photo_key text CONSTRAINT warehouse_staff_photo_key_not_blank_chk CHECK (btrim(photo_key) <> '');

CREATE UNIQUE INDEX uq_warehouse_staff_photo_key ON warehouse_staff (photo_key) WHERE photo_key IS NOT NULL;

COMMENT ON COLUMN warehouse_staff.photo_key IS
    'BR-264: storage key of the staff member''s STAFF_PHOTO upload (EXIF/GPS stripped). Private: answered only as a '
    'short-lived signed URL on the admin detail read; never in a list row, an audit image or a customer response.';

CREATE TABLE warehouse_staff_attachments (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id    uuid        NOT NULL REFERENCES warehouse_staff (id) ON DELETE CASCADE,
    doc_type    text        NOT NULL CHECK (doc_type IN (
                                'ID_PROOF', 'ADDRESS_PROOF', 'BANK_PROOF', 'APPOINTMENT_LETTER',
                                'EMPLOYMENT_AGREEMENT', 'EDUCATION', 'EXPERIENCE', 'OTHER')),
    upload_id   uuid        NOT NULL REFERENCES uploads (id),
    mime_type   text        NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    uploaded_by uuid        NOT NULL REFERENCES users (id),
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_warehouse_staff_attachments_upload UNIQUE (upload_id),
    CONSTRAINT uq_warehouse_staff_attachments_staff_type UNIQUE (staff_id, doc_type)
);

CREATE INDEX idx_warehouse_staff_attachments_uploaded_by ON warehouse_staff_attachments (uploaded_by);

COMMENT ON TABLE warehouse_staff_attachments IS
    'BR-264: files uploaded for a staff record at create (one per document type). Private: each is answered only as a '
    '15-minute signed URL on the admin detail read. Create-only in this version: no replace or delete route yet.';

-- +migrate Down

DROP TABLE IF EXISTS warehouse_staff_attachments;
DROP INDEX IF EXISTS uq_warehouse_staff_photo_key;
ALTER TABLE warehouse_staff
    DROP COLUMN IF EXISTS photo_key;
