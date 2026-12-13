-- =============================================================================
-- 0254_farmer_verified_email.sql
-- BR-302 (owner request 2026-12-14): a farmer's "email verified" mark is tied to the ADDRESS that
-- was verified, not to a timestamp alone.
--
--   * farmers.verified_email: the address (lower-cased) the farmer proved with a code through
--     POST /farmers/me/email/verify. `emailVerified` on FarmerProfile is computed as
--     lower(users.email) = farmers.verified_email, so any path that changes users.email (the admin
--     PATCH /admin/farmers/{id}, a script, a future endpoint) makes the mark false on its own,
--     without having to remember to clear it. farmers.email_verified_at (0253) stays as the
--     "when" of that proof.
--   * Backfill: a farmer already stamped by 0253 gets the address they hold now. 0253 only ever
--     stamped together with writing users.email, so that is the address that was verified.
--
-- Idempotent (IF NOT EXISTS, backfill only fills NULLs) so a re-run is a no-op.
-- =============================================================================

-- +migrate Up

ALTER TABLE farmers
    ADD COLUMN IF NOT EXISTS verified_email text;

UPDATE farmers f
   SET verified_email = lower(u.email)
  FROM users u
 WHERE u.id = f.user_id
   AND f.email_verified_at IS NOT NULL
   AND u.email IS NOT NULL
   AND f.verified_email IS NULL;

COMMENT ON COLUMN farmers.verified_email IS
    'BR-302: the lower-cased address the farmer proved with an email code. emailVerified = (lower(users.email) = verified_email); any change to users.email makes it false.';

-- +migrate Down
ALTER TABLE farmers DROP COLUMN IF EXISTS verified_email;
