-- =============================================================================
-- 0224_learning_group_posts_admin_author.sql
-- Allows admin users (in addition to farmers) to post and reply in
-- learning_group_posts and learning_group_post_comments.
-- =============================================================================

-- +migrate Up
ALTER TABLE learning_group_posts
  ALTER COLUMN farmer_id DROP NOT NULL,
  ADD COLUMN author_user_id UUID REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE learning_group_post_comments
  ALTER COLUMN farmer_id DROP NOT NULL,
  ADD COLUMN author_user_id UUID REFERENCES users(id) ON DELETE CASCADE;

-- +migrate Down
ALTER TABLE learning_group_post_comments
  DROP COLUMN IF EXISTS author_user_id;

ALTER TABLE learning_group_posts
  DROP COLUMN IF EXISTS author_user_id;
