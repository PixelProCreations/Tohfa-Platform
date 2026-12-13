-- =============================================================================
-- 0236_diary_worker_link.sql
-- BR-273: a diary worker row (diary_entry_workers, 0022) may point at a REGISTERED workforce
-- worker (workers, 0025). Owner decision 2026-12-09 ("option 2"): the labour a farmer logs in
-- the diary for a registered worker reaches that worker's Workforce payroll.
--
-- worker_id is NULL for a typed (free-text) worker, which is every row that exists before this
-- migration: nothing is backfilled or guessed from the free-text name. Only a linked row can
-- reach payroll, and only through workforce.service.ts#computeWorkerPay (BR-41c / BR-273).
--
-- ON DELETE SET NULL: workers are soft-deleted (0025), so a hard delete only happens when the
-- whole farm is removed (workers.farm_id ON DELETE CASCADE). The diary row is the farmer's own
-- record of work done and must survive that; it simply becomes a typed row again.
--
-- The service checks that a linked worker is a live worker on one of the entry's farmer's farms
-- (BR-273); there is no cross-table CHECK here because a CHECK cannot read another table.
--
-- Indexes: the plain index serves the FK (ON DELETE SET NULL scans by worker_id); the partial
-- one serves the payroll read (linked rows of a set of workers), which never wants the unlinked
-- majority.
-- =============================================================================

-- +migrate Up
ALTER TABLE diary_entry_workers
    ADD COLUMN IF NOT EXISTS worker_id uuid NULL REFERENCES workers (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_diary_entry_workers_worker_id
    ON diary_entry_workers (worker_id);

CREATE INDEX IF NOT EXISTS idx_diary_entry_workers_linked_worker
    ON diary_entry_workers (worker_id, diary_entry_id)
    WHERE worker_id IS NOT NULL;

COMMENT ON COLUMN diary_entry_workers.worker_id IS
    'BR-273: the registered workforce worker this diary row is for, or NULL for a typed '
    '(free-text) worker. A linked row of a DAILY-pay worker adds round(hours_worked * '
    'wage_rate_paise) to that worker''s payroll gross for the entry''s activity_on date, unless '
    'the worker is marked present in worker_attendance that day. Computed at read time only.';

-- +migrate Down
DROP INDEX IF EXISTS idx_diary_entry_workers_linked_worker;
DROP INDEX IF EXISTS idx_diary_entry_workers_worker_id;
ALTER TABLE diary_entry_workers DROP COLUMN IF EXISTS worker_id;
