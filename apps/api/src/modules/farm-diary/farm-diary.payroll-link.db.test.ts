/**
 * BR-273 against PostgreSQL: a diary worker row may link a registered workforce worker
 * (migration 0236_diary_worker_link.sql), and that linked labour reaches Workforce payroll
 * through the one shared pay function (workforce.service.ts#computeWorkerPay).
 *
 * Every test runs inside one transaction that is ROLLED BACK, so no fixture survives; the
 * services run on that transaction (their own transactions nest as savepoints). The migration
 * test runs the migration's own SQL (read from the file, not copied) the same way.
 * Needs a migrated + seeded `*_test` database.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { splitSections } from '../../db/migrationFiles.js';
import { pool } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { MIGRATIONS_DIR } from '../../paths.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import {
  ensureStandardUsers,
  insertFarmerWithPlot,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { createWorkforceService } from '../workforce/workforce.service.js';
import type { CreateDiaryEntryBody, DiaryWorkerInput } from './farm-diary.schema.js';
import { createAdminFarmerDiaryService, createFarmDiaryService, type TransactionRunner } from './farm-diary.service.js';

const MIGRATION_FILE = '0236_diary_worker_link.sql';
const TABLES = ['diary_entries', 'diary_entry_workers', 'workers', 'worker_attendance', 'worker_payouts'];

/** A FARM category (BR-271): no plot or crop needed, so the fixture stays small. */
const FARM_CATEGORY = 'farm_maintenance';
const FARM_SUB = 'farm_maintenance.fencing_boundary_work';

/** The owner's example week, September 2026 (all past dates, BR-268). */
const WEDNESDAY = '2026-09-09';
const THURSDAY = '2026-09-10';
const FRIDAY = '2026-09-11';
const SATURDAY = '2026-09-12';
const TODAY = '2026-09-15';

let ready = false;

async function inRolledBackTx(fn: (tx: pg.PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await requireTestDatabaseName(client);
    await client.query('BEGIN');
    await fn(client);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

/** A transaction runner that nests a service's transaction as a savepoint of ours. */
function savepointRunner(tx: pg.PoolClient): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `br273_${depth++}`;
    await tx.query(`SAVEPOINT ${name}`);
    try {
      const result = await fn(tx);
      await tx.query(`RELEASE SAVEPOINT ${name}`);
      return result;
    } catch (error) {
      await tx.query(`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => {
      throw new Error('expected the call to reject');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

const diaryScope = (farmerId: string, userId: string, permission = 'farmer.diary.create_own'): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission, farmerId, userId });

const workforceScope = (farmerId: string, userId: string): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.workforce.manage_own', farmerId, userId });

const adminScope = (): ResolvedScope =>
  aScope({
    level: ScopeLevel.ALL,
    roleCode: RoleCode.SUPER_ADMIN,
    permission: 'farmer.farm_records.manage',
    userId: IDS.userSuperAdmin,
  });

function entryBody(activityOn: string, workers: DiaryWorkerInput[]): CreateDiaryEntryBody {
  return {
    categoryKey: FARM_CATEGORY,
    subActivityKey: FARM_SUB,
    minutes: 120,
    activityFields: {},
    workers,
    activityOn,
  } as CreateDiaryEntryBody;
}

/** A diary worker row worth `hours x wage` paise, optionally linked to a registered worker. */
function row(hoursWorked: number, wageRatePaise: number, workerId?: string): DiaryWorkerInput {
  return {
    name: 'Diary worker',
    hoursWorked,
    wageRatePaise,
    paymentStatus: 'PENDING',
    ...(workerId === undefined ? {} : { workerId }),
  };
}

async function buildWorld(tx: pg.PoolClient) {
  await ensureStandardUsers(tx, 'userSuperAdmin');
  const a = await insertFarmerWithPlot(tx);
  const b = await insertFarmerWithPlot(tx);
  const runTx = savepointRunner(tx);
  const workforce = createWorkforceService({ db: tx, runTx, today: () => TODAY });
  const wfA = workforceScope(a.farmerId, a.userId);
  const wfB = workforceScope(b.farmerId, b.userId);

  const daily = await workforce.createWorker(wfA, a.farmId, { name: 'Daily', payType: 'daily', payRatePaise: 80_000 });
  const rounding = await workforce.createWorker(wfA, a.farmId, { name: 'Rounding', payType: 'daily', payRatePaise: 50_000 });
  const monthly = await workforce.createWorker(wfA, a.farmId, { name: 'Monthly', payType: 'monthly', payRatePaise: 1_500_000 });
  const removed = await workforce.createWorker(wfA, a.farmId, { name: 'Removed', payType: 'daily', payRatePaise: 40_000 });
  await workforce.deleteWorker(wfA, a.farmId, removed.id);
  const foreign = await workforce.createWorker(wfB, b.farmId, { name: 'Farmer B worker', payType: 'daily', payRatePaise: 80_000 });

  return {
    a,
    b,
    workforce,
    wfA,
    workers: { daily, rounding, monthly, removed, foreign },
    farmer: createFarmDiaryService({ db: tx, runTx }),
    onBehalf: createAdminFarmerDiaryService({ db: tx, runTx }),
  };
}

function migrationSections(): { up: string; down: string } {
  const { up, down } = splitSections(readFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), 'utf8'));
  if (down === null) throw new Error(`${MIGRATION_FILE} has no -- +migrate Down section`);
  return { up, down };
}

describeIfDatabase('BR-273: diary labour linked to Workforce payroll (PostgreSQL, rolled back)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables(...TABLES);
  });

  it('BR-273: migration 0236 adds a nullable worker_id (FK ON DELETE SET NULL, indexed), keeps every existing row unlinked, and Down/Up round-trips', async (ctx) => {
    if (!ready) ctx.skip();
    const { up, down } = migrationSections();
    await inRolledBackTx(async (tx) => {
      const before = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM diary_entry_workers');
      await tx.query(down);
      const gone = await tx.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'diary_entry_workers' AND column_name = 'worker_id'`,
      );
      expect(gone.rowCount).toBe(0);
      await tx.query(up);

      const column = await tx.query<{ data_type: string; is_nullable: string }>(
        `SELECT data_type, is_nullable FROM information_schema.columns
          WHERE table_name = 'diary_entry_workers' AND column_name = 'worker_id'`,
      );
      expect(column.rows[0]).toEqual({ data_type: 'uuid', is_nullable: 'YES' });

      const fk = await tx.query<{ confdeltype: string; target: string }>(
        `SELECT c.confdeltype, c.confrelid::regclass::text AS target
           FROM pg_constraint c
          WHERE c.conrelid = 'diary_entry_workers'::regclass AND c.contype = 'f'
            AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute
                                   WHERE attrelid = 'diary_entry_workers'::regclass AND attname = 'worker_id')]::smallint[]`,
      );
      expect(fk.rows).toEqual([{ confdeltype: 'n', target: 'workers' }]); // n = ON DELETE SET NULL

      const indexes = await tx.query<{ indexname: string; indexdef: string }>(
        `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'diary_entry_workers' AND indexdef LIKE '%worker_id%'`,
      );
      expect(indexes.rows.some((i) => i.indexdef.includes('WHERE (worker_id IS NOT NULL)'))).toBe(true);

      const after = await tx.query<{ n: number; linked: number }>(
        'SELECT count(*)::int AS n, count(worker_id)::int AS linked FROM diary_entry_workers',
      );
      expect(after.rows[0]).toEqual({ n: before.rows[0]!.n, linked: 0 });
    });
  });

  it('BR-273: link validation — own registered worker ok; another farmer\'s, unknown or removed worker is the same 422; typed rows stay unlinked', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const scope = diaryScope(w.a.farmerId, w.a.userId);

      const ok = await w.farmer.createEntry(
        scope,
        entryBody(WEDNESDAY, [{ ...row(5, 8_900, w.workers.daily.id), name: 'Linked' }, { ...row(2, 1_000), name: 'Typed' }]),
      );
      // Rows inserted in one transaction share created_at, so the response order is by row id:
      // compare by name, not position.
      expect(Object.fromEntries(ok.workers.map((x) => [x.name, x.workerId]))).toEqual({ Linked: w.workers.daily.id, Typed: null });
      const stored = await tx.query<{ worker_id: string | null }>(
        'SELECT worker_id FROM diary_entry_workers WHERE diary_entry_id = $1 ORDER BY created_at, id',
        [ok.id],
      );
      expect(stored.rows.map((r) => r.worker_id).filter((id) => id !== null)).toEqual([w.workers.daily.id]);
      expect(stored.rowCount).toBe(2);

      const messages: string[][] = [];
      for (const workerId of [w.workers.foreign.id, newId(), w.workers.removed.id]) {
        const error = await rejection(w.farmer.createEntry(scope, entryBody(WEDNESDAY, [row(1, 100), row(1, 100, workerId)])));
        expect(error.code).toBe('VALIDATION_FAILED');
        expect(error.status).toBe(422);
        expect(Object.keys(error.errors ?? {})).toEqual(['body.workers.1.workerId']);
        messages.push(error.errors!['body.workers.1.workerId']!);
      }
      // Same message whether the id is another farmer's, missing or removed: existence is not revealed.
      expect(new Set(messages.map((m) => JSON.stringify(m))).size).toBe(1);

      // PATCH replaces the set and is checked the same way.
      const editScope = diaryScope(w.a.farmerId, w.a.userId, 'farmer.diary.edit_own');
      const patchError = await rejection(w.farmer.updateEntry(editScope, ok.id, { workers: [row(5, 8_900, w.workers.foreign.id)] }));
      expect(Object.keys(patchError.errors ?? {})).toEqual(['body.workers.0.workerId']);
      const relinked = await w.farmer.updateEntry(editScope, ok.id, { workers: [row(5, 8_900, w.workers.rounding.id)] });
      expect(relinked.workers.map((x) => x.workerId)).toEqual([w.workers.rounding.id]);

      // Admin on the farmer's behalf: checked against THAT farmer's workers; the audit row carries workerId.
      const adminRefused = await rejection(
        w.onBehalf.createEntry(adminScope(), w.a.farmerId, entryBody(WEDNESDAY, [row(1, 100, w.workers.foreign.id)])),
      );
      expect(Object.keys(adminRefused.errors ?? {})).toEqual(['body.workers.0.workerId']);
      const adminOk = await w.onBehalf.createEntry(adminScope(), w.a.farmerId, entryBody(WEDNESDAY, [row(1, 100, w.workers.daily.id)]));
      expect(adminOk.workers.map((x) => x.workerId)).toEqual([w.workers.daily.id]);
      const audit = await tx.query<{ after: { workers: Array<{ workerId: string | null }> } }>(
        `SELECT after FROM audit_log WHERE action_code = 'farmer.diary.admin_create' AND entity_id = $1`,
        [adminOk.id],
      );
      expect(audit.rows[0]?.after.workers.map((x) => x.workerId)).toEqual([w.workers.daily.id]);
    });
  });

  it('BR-273: the owner example — Wednesday present + diary Rs 445 pays Rs 800 only; Thursday diary Rs 445 with no attendance pays Rs 445; payroll summary, workforce summary and payout guard agree', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const scope = diaryScope(w.a.farmerId, w.a.userId);
      const { daily, rounding, monthly } = w.workers;

      // Wednesday: marked present in attendance AND on a diary entry (5 h x Rs 89 = Rs 445).
      await w.workforce.upsertAttendance(w.wfA, w.a.farmId, { date: WEDNESDAY, items: [{ workerId: daily.id, present: true }] });
      await w.farmer.createEntry(scope, entryBody(WEDNESDAY, [row(5, 8_900, daily.id)]));
      // Thursday: diary only (Rs 445). The monthly worker is linked too, which must not change their pay.
      await w.farmer.createEntry(scope, entryBody(THURSDAY, [row(5, 8_900, daily.id), row(5, 8_900, monthly.id)]));
      // Friday: an entry that is then soft-deleted does not count.
      const deleted = await w.farmer.createEntry(scope, entryBody(FRIDAY, [row(5, 8_900, daily.id)]));
      await w.farmer.deleteEntry(diaryScope(w.a.farmerId, w.a.userId, 'farmer.diary.delete_own'), deleted.id);
      // Out of the September period: does not count.
      await w.farmer.createEntry(scope, entryBody('2026-08-31', [row(5, 8_900, daily.id)]));
      // Rounding + two entries the same day: 5.5 h x 8901 = 48955.5 -> 48956, plus 1 h x 100 = 100.
      await w.farmer.createEntry(scope, entryBody(SATURDAY, [row(5.5, 8_901, rounding.id)]));
      await w.farmer.createEntry(scope, entryBody(SATURDAY, [row(1, 100, rounding.id)]));
      // A typed (unlinked) row never reaches payroll.
      await w.farmer.createEntry(scope, entryBody(SATURDAY, [row(8, 10_000)]));
      await w.workforce.createAdvance(w.wfA, w.a.farmId, daily.id, { amountPaise: 20_000, givenOn: SATURDAY });

      const items = await w.workforce.getPayrollSummary(w.wfA, w.a.farmId, '2026-09');
      const byId = new Map(items.map((i) => [i.workerId, i]));
      expect(byId.get(daily.id)).toEqual({
        workerId: daily.id,
        workerName: 'Daily',
        grossPaise: 80_000 + 44_500,
        diaryLabourPaise: 44_500,
        advancesPaise: 20_000,
        netPayablePaise: 104_500,
        paidStatus: 'pending',
      });
      expect(byId.get(rounding.id)).toMatchObject({ grossPaise: 49_056, diaryLabourPaise: 49_056, netPayablePaise: 49_056 });
      expect(byId.get(monthly.id)).toMatchObject({ grossPaise: 1_500_000, diaryLabourPaise: 0 });

      const summary = await w.workforce.getSummary(w.wfA, w.a.farmId);
      expect(summary.payrollDueThisMonthPaise).toBe(104_500 + 49_056 + 1_500_000);

      const period = { periodStart: '2026-09-01', periodEnd: '2026-09-30', paymentMethod: 'cash' as const };
      const tooMuch = await rejection(w.workforce.createPayout(w.wfA, w.a.farmId, daily.id, { ...period, amountPaise: 104_501 }, newId()));
      expect(tooMuch.status).toBe(422);
      expect(tooMuch.meta).toEqual({ netPayablePaise: 104_500 });
      const payout = await w.workforce.createPayout(w.wfA, w.a.farmId, daily.id, { ...period, amountPaise: 104_500 }, newId());
      expect(payout.amountPaise).toBe(104_500);
      const audit = await tx.query<{ after: { grossPaise: number } }>(
        `SELECT after FROM audit_log WHERE action_code = 'farmer.workforce.payout.create' AND entity_id = $1`,
        [payout.id],
      );
      expect(audit.rows[0]?.after.grossPaise).toBe(124_500);
      expect((await w.workforce.getSummary(w.wfA, w.a.farmId)).payrollDueThisMonthPaise).toBe(49_056 + 1_500_000);
    });
  });
});
