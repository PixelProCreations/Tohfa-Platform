-- =============================================================================
-- 0259_pest_library_retire_and_crop_links.sql
-- BR-308: pest master entries can be edited and retired (never hard-deleted),
-- and the pest-to-crop link becomes a real reference to crop_master.
--
-- pest_library.crops (text[], 0023) is KEPT for compatibility: the farmer app
-- reads it and the /pest-library?crop= filter matches it. The service rewrites
-- it from the linked crop names whenever the links change, so the two never
-- drift. The backfill below links every existing name that matches a crop
-- master name (case-insensitive, trimmed); a name with no match stays in the
-- text[] only.
-- =============================================================================

-- +migrate Up
ALTER TABLE pest_library ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN pest_library.is_active IS
    'BR-308: false = retired. Hidden from the farmer library; kept for history (detections and treatment logs still reference it). No hard delete.';

CREATE TABLE IF NOT EXISTS pest_library_crops (
    pest_library_id uuid NOT NULL REFERENCES pest_library (id) ON DELETE CASCADE,
    crop_id         uuid NOT NULL REFERENCES crop_master (id) ON DELETE CASCADE,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (pest_library_id, crop_id)
);

CREATE INDEX IF NOT EXISTS idx_pest_library_crops_crop ON pest_library_crops (crop_id);

COMMENT ON TABLE pest_library_crops IS
    'BR-308: the crops a pest library entry applies to. The real link; pest_library.crops text[] is a compatibility copy of the linked crop names, rewritten by the service.';

INSERT INTO pest_library_crops (pest_library_id, crop_id)
SELECT DISTINCT pl.id, cm.id
  FROM pest_library pl
 CROSS JOIN LATERAL unnest(coalesce(pl.crops, '{}'::text[])) AS c(name)
  JOIN crop_master cm ON lower(btrim(cm.name)) = lower(btrim(c.name)) AND cm.deleted_at IS NULL
ON CONFLICT DO NOTHING;

-- +migrate Down
DROP TABLE IF EXISTS pest_library_crops;
ALTER TABLE pest_library DROP COLUMN IF EXISTS is_active;
