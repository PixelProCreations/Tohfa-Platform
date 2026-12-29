-- =============================================================================
-- 0272_worker_advances_idempotency_key.sql
--
-- BR-41f: a retried "log advance" request must not record the salary advance
-- twice. The key is kept next to the row it created, the mechanism 0026 gave
-- worker_payouts.
--
-- Nullable: rows from before this column have none, and the header is optional
-- on this endpoint (clients that send no key keep working). UNIQUE allows any
-- number of NULLs.
-- =============================================================================

-- +migrate Up

ALTER TABLE worker_advances ADD COLUMN idempotency_key text;

ALTER TABLE worker_advances
    ADD CONSTRAINT uq_worker_advances_idempotency_key UNIQUE (idempotency_key);

COMMENT ON COLUMN worker_advances.idempotency_key IS
    'The Idempotency-Key header of the request that created this advance, or '
    'NULL when none was sent. A replay with the same key and identical request '
    'returns this row; a different request is 409 IDEMPOTENCY_KEY_REUSED (BR-41f).';

-- +migrate Down

ALTER TABLE worker_advances DROP CONSTRAINT IF EXISTS uq_worker_advances_idempotency_key;
ALTER TABLE worker_advances DROP COLUMN IF EXISTS idempotency_key;
