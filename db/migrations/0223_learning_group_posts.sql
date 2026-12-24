-- =============================================================================
-- 0223_learning_group_posts.sql
-- Learning Groups feed: farmer posts with optional uploaded media + comments.
--
-- Keeps communities admin-only; this gives each learning group a real
-- server-backed feed (`learning_group_posts`) and comment thread
-- (`learning_group_post_comments`), with uploaded photos/PDFs referenced via
-- `media_upload_id` -> `uploads(id)`.
-- =============================================================================

-- +migrate Up
CREATE TABLE learning_group_posts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id        UUID NOT NULL REFERENCES learning_groups(id) ON DELETE CASCADE,
  farmer_id       UUID NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  body            TEXT NOT NULL DEFAULT '',
  media_upload_id UUID REFERENCES uploads(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ,
  CONSTRAINT chk_learning_group_post_content
    CHECK (char_length(btrim(body)) > 0 OR media_upload_id IS NOT NULL)
);

CREATE INDEX idx_learning_group_posts_group
  ON learning_group_posts (group_id, created_at DESC, id ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX idx_learning_group_posts_farmer
  ON learning_group_posts (farmer_id)
  WHERE deleted_at IS NULL;

CREATE TABLE learning_group_post_comments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id     UUID NOT NULL REFERENCES learning_group_posts(id) ON DELETE CASCADE,
  farmer_id   UUID NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  body        TEXT NOT NULL CHECK (char_length(btrim(body)) > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);

CREATE INDEX idx_learning_group_post_comments_post
  ON learning_group_post_comments (post_id, created_at ASC, id ASC)
  WHERE deleted_at IS NULL;

-- +migrate Down
DROP TABLE IF EXISTS learning_group_post_comments;
DROP TABLE IF EXISTS learning_group_posts;
