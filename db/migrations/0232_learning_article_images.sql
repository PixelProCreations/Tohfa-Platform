-- =============================================================================
-- 0232_learning_article_images.sql
-- BR-269: a learning article carries photos -- ONE optional cover plus up to six more, uploaded
-- by an admin (upload purpose ARTICLE_IMAGE) and served to admins and farmers as short-lived
-- signed URLs.
--
-- learning_article_images  One row per photo of an article.
--   upload_id   The `uploads` row of the photo. Only the upload is referenced: the storage key is
--               read through it and signed per response, so neither the key nor a permanent URL
--               is ever stored here or returned.
--   is_cover    true for the cover (at most one per article: partial unique index below).
--   sort_order  0-based position in the article's photo list: the cover is stored at 0, the
--               extra photos at 1..n in the order the admin sent them (an article without a
--               cover still numbers its extras from 1, so adding a cover later never renumbers
--               them). The API returns the extras' order 0-based among the extras.
--
-- The "at most 6 extras" cap is enforced by the API (request validation), not here: it is a
-- request-size guard of the same kind as the other learning-hub limits.
--
-- The rows are REPLACED as a set on every write that mentions the photos (delete + insert in
-- the article's transaction), the same contract as learning_article_crops (BR-59r); there is
-- nothing to UPDATE in place. Deleting an article cascades its photo rows away. The uploaded
-- files themselves are NOT deleted here: like a replaced crop image (BR-263), they are left to
-- the upload cleanup (an orphan sweep is a later job), so a rollback never loses a file.
--
-- Number 0232: 0231 is reserved for another team's migration.
-- =============================================================================

-- +migrate Up
CREATE TABLE learning_article_images (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    article_id  uuid        NOT NULL REFERENCES learning_articles (id) ON DELETE CASCADE,
    upload_id   uuid        NOT NULL REFERENCES uploads (id),
    sort_order  int         NOT NULL CHECK (sort_order >= 0),
    is_cover    boolean     NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT learning_article_images_article_sort_key   UNIQUE (article_id, sort_order),
    CONSTRAINT learning_article_images_article_upload_key UNIQUE (article_id, upload_id)
);

-- An article has at most one cover.
CREATE UNIQUE INDEX learning_article_images_one_cover
    ON learning_article_images (article_id)
    WHERE is_cover;

CREATE INDEX idx_learning_article_images_article
    ON learning_article_images (article_id);

COMMENT ON TABLE learning_article_images IS
    'BR-269: photos of a learning article (one optional cover + up to 6 extras, ARTICLE_IMAGE uploads). Replaced as a set by the API; served only as signed URLs.';
COMMENT ON COLUMN learning_article_images.upload_id IS
    'BR-269: the ARTICLE_IMAGE upload. The storage key is read through it and signed per response; never stored or returned raw.';
COMMENT ON COLUMN learning_article_images.sort_order IS
    'BR-269: 0-based position in the article''s photo list; the cover is 0, extras 1..n in the order sent.';
COMMENT ON COLUMN learning_article_images.is_cover IS
    'BR-269: true for the article''s cover photo (at most one per article, learning_article_images_one_cover).';

-- +migrate Down
DROP TABLE IF EXISTS learning_article_images;
