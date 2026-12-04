/**
 * Module 11 (Warehouse Finance): all business logic.
 *
 * Takes a `ResolvedScope`, never a `Request`. Throws `AppError` with a domain `ErrorCode`.
 *
 * Warehouse scoping (BR-62, BR-63): reads narrow with `warehouseScopeFilter` inside the repo; a
 * row outside the caller's scope is absent, so a by-id read of it is 404, never 403. As
 * src/rbac/warehouseScope.ts applies it, an `own` grant with no assigned warehouse (a Main
 * Warehouse Admin) means all four warehouses: confirmed by the owner 2026-10-11.
 */
import { fromPaise, parseMoney, toPaise, type Money } from '@tohfa/shared-types';
import { writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { warehouseVisible } from '../../rbac/warehouseScope.js';
import { isCalendarDate } from '../certifications/certifications.schema.js';
import {
  decodeCursorParts,
  encodeCursor,
  failValidation,
  invalidCursor,
  MICRO_TS,
  notFound,
  pageOf,
  targetWarehouse,
  UUID,
} from './finance.shared.js';
import {
  financeRepo,
  type ChannelTotalRecord,
  type DayTotalRecord,
  type ExpenseCursor,
  type ExpenseRecord,
  type FinanceRepo,
  type RevenueCursor,
} from './finance.repo.js';
import type {
  CreateExpenseBody,
  ExpenseReportResponse,
  ExpenseResponse,
  FinanceByWarehouseQuery,
  FinanceByWarehouseResponse,
  FinanceSummaryQuery,
  FinanceSummaryResponse,
  FinanceTimeSeriesQuery,
  FinanceTimeSeriesResponse,
  ListExpenseCategoriesResponse,
  ListExpensesQuery,
  ListExpensesResponse,
  ListRevenueQuery,
  ListRevenueResponse,
  ReportQuery,
  RevenueDetailResponse,
  RevenueReportResponse,
  TotalSummary,
} from './finance.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface FinanceServiceDeps {
  repo: FinanceRepo;
  db: Executor;
  runTx: TransactionRunner;
}

export interface CreateExpenseResult {
  expense: ExpenseResponse;
  /** True when the Idempotency-Key had already recorded this exact request. */
  replayed: boolean;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function decodeExpenseCursor(raw: string): ExpenseCursor {
  const [expenseDate, createdAt, id] = decodeCursorParts(raw, 3);
  // Validated so a forged cursor is a 422 here, not a failed ::date / ::timestamptz cast (500) in SQL.
  if (!isCalendarDate(expenseDate ?? '') || !MICRO_TS.test(createdAt ?? '') || !UUID.test(id ?? '')) {
    return invalidCursor();
  }
  return { expenseDate: expenseDate as string, createdAt: createdAt as string, id: id as string };
}

function decodeRevenueCursor(raw: string): RevenueCursor {
  const [completedAt, id] = decodeCursorParts(raw, 2);
  if (!MICRO_TS.test(completedAt ?? '') || !UUID.test(id ?? '')) return invalidCursor();
  return { completedAt: completedAt as string, id: id as string };
}

/** Exact integer-paise sum of 2dp Money strings. */
function sumTotals(rows: ReadonlyArray<{ count: number; total: Money }>): TotalSummary {
  return {
    count: rows.reduce((sum, row) => sum + row.count, 0),
    total: fromPaise(rows.reduce((sum, row) => sum + toPaise(row.total), 0)),
  };
}

/** True when `a` and `b` are the same request, as far as an idempotent replay cares. */
function sameRequest(existing: ExpenseRecord, wanted: Omit<ExpenseRecord, 'id' | 'category' | 'status' | 'createdAt'>): boolean {
  return (
    existing.warehouseId === wanted.warehouseId &&
    existing.categoryId === wanted.categoryId &&
    existing.amount === wanted.amount &&
    existing.expenseDate === wanted.expenseDate &&
    existing.paymentMethod === wanted.paymentMethod &&
    existing.vendor === wanted.vendor &&
    existing.description === wanted.description &&
    existing.recordedBy === wanted.recordedBy
  );
}

export interface FinanceService {
  listExpenseCategories(): Promise<ListExpenseCategoriesResponse>;
  createExpense(
    scope: ResolvedScope,
    idempotencyKey: string | undefined,
    body: CreateExpenseBody,
  ): Promise<CreateExpenseResult>;
  listExpenses(scope: ResolvedScope, query: ListExpensesQuery): Promise<ListExpensesResponse>;
  getExpense(scope: ResolvedScope, id: string): Promise<ExpenseResponse>;
  listRevenue(scope: ResolvedScope, query: ListRevenueQuery): Promise<ListRevenueResponse>;
  getRevenue(scope: ResolvedScope, id: string): Promise<RevenueDetailResponse>;
  revenueReport(scope: ResolvedScope, query: ReportQuery): Promise<RevenueReportResponse>;
  expenseReport(scope: ResolvedScope, query: ReportQuery): Promise<ExpenseReportResponse>;
  summary(scope: ResolvedScope, query: FinanceSummaryQuery): Promise<FinanceSummaryResponse>;
  byWarehouse(scope: ResolvedScope, query: FinanceByWarehouseQuery): Promise<FinanceByWarehouseResponse>;
  timeSeries(scope: ResolvedScope, query: FinanceTimeSeriesQuery): Promise<FinanceTimeSeriesResponse>;
}

export function createFinanceService(
  deps: FinanceServiceDeps = { repo: financeRepo, db: pool, runTx: withTransaction },
): FinanceService {
  const { repo, db, runTx } = deps;

  /** The `finance_report_max_range_days` cap; `from`/`to` are real dates (schema), so the subtraction is exact. */
  async function assertRangeWithinCap(query: { from?: string | undefined; to?: string | undefined }): Promise<void> {
    if (query.from === undefined || query.to === undefined) return;
    const maxDays = await repo.getReportMaxRangeDays(db);
    const spanDays = (Date.parse(`${query.to}T00:00:00Z`) - Date.parse(`${query.from}T00:00:00Z`)) / MS_PER_DAY;
    if (spanDays > maxDays) {
      failValidation({ 'query.to': [`Date range cannot exceed ${maxDays} days.`] });
    }
  }

  async function assertWarehouseAccessible(scope: ResolvedScope, warehouseId: string | undefined): Promise<void> {
    if (
      warehouseId !== undefined &&
      (!warehouseVisible(scope, warehouseId) || !(await repo.activeWarehouseExists(db, warehouseId)))
    ) {
      throw notFound('Warehouse', warehouseId);
    }
  }

  return {
    async listExpenseCategories() {
      const categories = await repo.listActiveCategories(db);
      return { items: categories.map((c) => ({ id: c.id, name: c.name })) };
    },

    async createExpense(scope, idempotencyKey, body) {
      const key = idempotencyKey?.trim();
      if (key === undefined || key.length === 0) {
        return failValidation({ 'header.Idempotency-Key': ['The Idempotency-Key header is required.'] });
      }
      const warehouseId = targetWarehouse(scope, body.warehouseId);
      const wanted = {
        warehouseId,
        categoryId: body.categoryId,
        amount: parseMoney(body.amount),
        expenseDate: body.expenseDate,
        paymentMethod: body.paymentMethod,
        vendor: body.vendor ?? null,
        description: body.description ?? null,
        recordedBy: scope.userId,
      };

      function replay(existing: ExpenseRecord): CreateExpenseResult {
        // Same key, different request (or a different actor): never hand back a row the caller did not write.
        if (!sameRequest(existing, wanted)) {
          throw new AppError('IDEMPOTENCY_KEY_REUSED', {
            detail: 'This Idempotency-Key was already used for a different request.',
          });
        }
        return { expense: existing, replayed: true };
      }

      return runTx(async (tx) => {
        // Before any validation, so a replay still answers after its category was retired.
        const existing = await repo.findExpenseByIdempotencyKey(tx, key);
        if (existing !== null) return replay(existing);

        const category = await repo.findCategoryById(tx, body.categoryId);
        if (category === null || !category.isActive) {
          failValidation({ 'body.categoryId': ['categoryId is not an active expense category.'] });
        }
        if (!(await repo.activeWarehouseExists(tx, warehouseId))) {
          failValidation({ 'body.warehouseId': ['warehouseId is not an existing active warehouse.'] });
        }

        const inserted = await repo.insertExpense(tx, {
          warehouseId,
          categoryId: body.categoryId,
          category: category.name,
          amount: wanted.amount,
          expenseDate: body.expenseDate,
          paymentMethod: body.paymentMethod,
          vendor: wanted.vendor,
          description: wanted.description,
          recordedBy: scope.userId,
          idempotencyKey: key,
        });
        if (inserted === null) {
          // A concurrent request with the same key committed between the lookup and the insert.
          const winner = await repo.findExpenseByIdempotencyKey(tx, key);
          if (winner === null) throw new Error('expense insert reported a key conflict but no row holds the key');
          return replay(winner);
        }

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'finance.expense.log',
          entityType: 'expense',
          entityId: inserted.id,
          warehouseId,
          // Masked image: no vendor or description free text, which can carry names or phone numbers.
          after: {
            id: inserted.id,
            category: inserted.category,
            amount: inserted.amount,
            paymentMethod: inserted.paymentMethod,
            expenseDate: inserted.expenseDate,
            warehouseId: inserted.warehouseId,
            status: inserted.status,
          },
        });

        return { expense: inserted, replayed: false };
      });
    },

    async listExpenses(scope, query) {
      const cursor = query.cursor === undefined ? undefined : decodeExpenseCursor(query.cursor);
      const filters = {
        categoryId: query.categoryId,
        paymentMethod: query.paymentMethod,
        status: query.status,
        from: query.from,
        to: query.to,
        warehouseId: query.warehouseId,
      };
      const { items, next } = await repo.listExpenses(db, scope, filters, query.limit, cursor);
      const summary = await repo.summarizeExpenses(db, scope, filters);
      return { items, summary, page: pageOf(next, (c) => encodeCursor([c.expenseDate, c.createdAt, c.id])) };
    },

    async getExpense(scope, id) {
      const expense = await repo.findExpenseById(db, scope, id);
      if (expense === null) throw notFound('Expense', id);
      return expense;
    },

    async listRevenue(scope, query) {
      const cursor = query.cursor === undefined ? undefined : decodeRevenueCursor(query.cursor);
      const filters = { from: query.from, to: query.to, channel: query.channel, paymentMethod: query.paymentMethod };
      const { items, next } = await repo.listRevenue(db, scope, filters, query.limit, cursor);
      const byChannel: ChannelTotalRecord[] = await repo.revenueByChannel(db, scope, filters);
      return {
        items,
        summary: { ...sumTotals(byChannel), byChannel },
        page: pageOf(next, (c) => encodeCursor([c.completedAt, c.id])),
      };
    },

    async getRevenue(scope, id) {
      const order = await repo.findRevenueById(db, scope, id);
      if (order === null) throw notFound('Revenue order', id);
      return order;
    },

    async revenueReport(scope, query) {
      await assertRangeWithinCap(query);
      await assertWarehouseAccessible(scope, query.warehouseId);
      const byChannel = await repo.revenueByChannel(db, scope, {
        from: query.from,
        to: query.to,
        warehouseId: query.warehouseId,
      });
      const byDay: DayTotalRecord[] = await repo.revenueReportByDay(db, scope, query.from, query.to, query.warehouseId);
      const byPaymentMethod = await repo.revenueReportByPaymentMethod(
        db,
        scope,
        query.from,
        query.to,
        query.warehouseId,
      );
      return { from: query.from, to: query.to, summary: sumTotals(byChannel), byDay, byChannel, byPaymentMethod };
    },

    async expenseReport(scope, query) {
      await assertRangeWithinCap(query);
      await assertWarehouseAccessible(scope, query.warehouseId);
      const byDay = await repo.expenseReportByDay(db, scope, query.from, query.to, query.warehouseId);
      const byCategory = await repo.expenseReportByCategory(db, scope, query.from, query.to, query.warehouseId);
      const byPaymentMethod = await repo.expenseReportByPaymentMethod(
        db,
        scope,
        query.from,
        query.to,
        query.warehouseId,
      );
      return { from: query.from, to: query.to, summary: sumTotals(byDay), byDay, byCategory, byPaymentMethod };
    },

    async summary(scope, query) {
      await assertRangeWithinCap(query);
      await assertWarehouseAccessible(scope, query.warehouseId);
      const agg = await repo.getSummaryAggregates(db, scope, {
        from: query.from,
        to: query.to,
        warehouseId: query.warehouseId,
      });
      return {
        from: query.from ?? null,
        to: query.to ?? null,
        ...agg,
        netSummary: fromPaise(toPaise(agg.salesRevenue) - toPaise(agg.expenses)),
      };
    },

    async byWarehouse(scope, query) {
      await assertRangeWithinCap(query);
      const items = await repo.getFinanceByWarehouse(db, scope, { from: query.from, to: query.to });
      return { from: query.from ?? null, to: query.to ?? null, items };
    },

    async timeSeries(scope, query) {
      await assertRangeWithinCap(query);
      await assertWarehouseAccessible(scope, query.warehouseId);
      const buckets = await repo.getTimeSeries(db, scope, {
        metric: query.metric,
        period: query.period,
        from: query.from,
        to: query.to,
        warehouseId: query.warehouseId,
      });
      return { metric: query.metric, period: query.period, buckets };
    },
  };
}

export const financeService: FinanceService = createFinanceService();
