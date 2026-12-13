import { Router } from 'express';
import { z } from 'zod';
import { type AuditActorType, changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { requireAuth } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { AppError } from '../../http/problem.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, type ResolvedScope } from '../../rbac/requirePermission.js';
import { warehouseIdParams } from './warehouses.schema.js';
import {
  combineMarketStates,
  istWallClockToUtc,
  marketMessageKey,
  resolveMarketState,
  type EffectiveMarketState,
  type MarketMessageKey,
  type MarketScheduleRule,
} from './market-state.js';

const hhmm = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Time must be HH:MM (24-hour)');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD');

export const scheduleIdParams = z
  .object({
    id: z.string().uuid('warehouse id must be a UUID'),
    scheduleId: z.string().uuid('scheduleId must be a UUID'),
  })
  .strict();

export const updateMarketStatusBody = z
  .object({
    isMarketOpen: z.boolean(),
    marketOpenTime: hhmm.nullable().optional(),
    marketCloseTime: hhmm.nullable().optional(),
    reason: z.string().trim().min(3, 'reason must be at least 3 characters').max(500).optional(),
  })
  .strict()
  .refine((b) => b.isMarketOpen || (b.reason !== undefined && b.reason.trim().length >= 3), {
    message: 'reason is required when closing the warehouse market',
    path: ['reason'],
  });
export type UpdateMarketStatusBody = z.infer<typeof updateMarketStatusBody>;

export const scheduleModes = ['OPEN', 'CLOSE'] as const;
export const repeatRules = ['ONE_TIME', 'DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM'] as const;

export const createMarketScheduleBody = z
  .object({
    mode: z.enum(scheduleModes),
    scheduleDate: isoDate,
    scheduleTime: hhmm,
    repeatRule: z.enum(repeatRules).default('ONE_TIME'),
    isActive: z.boolean().default(true),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();
export type CreateMarketScheduleBody = z.infer<typeof createMarketScheduleBody>;

export const updateMarketScheduleBody = z
  .object({
    mode: z.enum(scheduleModes).optional(),
    scheduleDate: isoDate.optional(),
    scheduleTime: hhmm.optional(),
    repeatRule: z.enum(repeatRules).optional(),
    isActive: z.boolean().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'At least one field must be supplied' });
export type UpdateMarketScheduleBody = z.infer<typeof updateMarketScheduleBody>;

export interface MarketStatusView {
  warehouseId: string;
  /** BR-296: the EFFECTIVE state (manual flag + due schedules), not the raw flag. */
  isMarketOpen: boolean;
  marketOpenTime: string | null;
  marketCloseTime: string | null;
  reason: string | null;
  updatedAt: string | null;
  /** BR-296: when `isMarketOpen` next flips per the active schedules (UTC ISO), or null. */
  nextChangeAt: string | null;
  nextChangeAction: 'OPEN' | 'CLOSE' | null;
}

/**
 * BR-296: what a customer is told about the market. Allow-list, not a trimmed
 * admin view: no warehouse id, no reason text, no actor — adding a field to the
 * admin view cannot leak it here (BR-16 style).
 */
export interface CustomerMarketStatusView {
  isOpen: boolean;
  nextChangeAt: string | null;
  nextChangeAction: 'OPEN' | 'CLOSE' | null;
  messageKey: MarketMessageKey;
}

export const customerMarketStatusQuery = z
  .object({ warehouseId: z.string().uuid('warehouseId must be a UUID').optional() })
  .strict();

export interface AdminMarketStatusView extends MarketStatusView {
  updatedBy: string | null;
}

export interface MarketScheduleView {
  id: string;
  warehouseId: string;
  mode: 'OPEN' | 'CLOSE';
  scheduleDate: string;
  scheduleTime: string;
  repeatRule: 'ONE_TIME' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';
  isActive: boolean;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export function marketClosedError(warehouseId: string): AppError {
  return new AppError('CONFLICT', {
    status: 409,
    detail: 'Retail market is currently closed for this warehouse.',
    meta: { reason: 'MARKET_CLOSED', warehouseId },
  });
}

/**
 * BR-296: the cart/checkout gate. Uses the same `resolveMarketState` as the
 * customer card and the admin read, so a due schedule closes checkout at the
 * scheduled instant even if the schedule job has not run yet. An unknown or
 * deleted warehouse is closed.
 */
export async function isWarehouseMarketOpen(db: Executor, warehouseId: string, now: Date = new Date()): Promise<boolean> {
  return (await loadEffectiveMarketState(db, warehouseId, now))?.isOpen ?? false;
}

/** Active schedules of the given warehouses, as `resolveMarketState` input. */
async function loadActiveScheduleRules(db: Executor, warehouseIds: readonly string[]): Promise<Map<string, MarketScheduleRule[]>> {
  const out = new Map<string, MarketScheduleRule[]>();
  if (warehouseIds.length === 0) return out;
  const res = await db.query<{
    warehouse_id: string;
    mode: 'OPEN' | 'CLOSE';
    schedule_date: string;
    schedule_time: string;
    repeat_rule: MarketScheduleRule['repeatRule'];
    updated_at: Date;
  }>(
    // schedule_date is a `date`: read it as text so node-postgres does not turn
    // it into a local-midnight Date (the server's TZ must not shift IST days).
    `SELECT warehouse_id, mode, schedule_date::text AS schedule_date, schedule_time, repeat_rule, updated_at
       FROM market_open_close_schedules
      WHERE warehouse_id = ANY($1::uuid[]) AND is_active = true AND deleted_at IS NULL`,
    [warehouseIds],
  );
  for (const r of res.rows) {
    const list = out.get(r.warehouse_id) ?? [];
    list.push({
      mode: r.mode,
      scheduleDate: r.schedule_date,
      scheduleTime: r.schedule_time,
      repeatRule: r.repeat_rule,
      isActive: true,
      savedAt: r.updated_at,
    });
    out.set(r.warehouse_id, list);
  }
  return out;
}

/** BR-296: effective state of every given (live) warehouse; missing ids are absent from the map. */
async function loadEffectiveMarketStates(
  db: Executor,
  warehouseIds: readonly string[],
  now: Date,
): Promise<Map<string, EffectiveMarketState>> {
  const out = new Map<string, EffectiveMarketState>();
  if (warehouseIds.length === 0) return out;
  const flags = await db.query<{ id: string; is_market_open: boolean; market_status_updated_at: Date | null }>(
    `SELECT id, is_market_open, market_status_updated_at
       FROM warehouses
      WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [warehouseIds],
  );
  const rules = await loadActiveScheduleRules(db, warehouseIds);
  for (const f of flags.rows) {
    out.set(
      f.id,
      resolveMarketState(
        { isMarketOpen: f.is_market_open, statusUpdatedAt: f.market_status_updated_at },
        rules.get(f.id) ?? [],
        now,
      ),
    );
  }
  return out;
}

export async function loadEffectiveMarketState(
  db: Executor,
  warehouseId: string,
  now: Date = new Date(),
): Promise<EffectiveMarketState | null> {
  return (await loadEffectiveMarketStates(db, [warehouseId], now)).get(warehouseId) ?? null;
}

function toCustomerView(state: EffectiveMarketState): CustomerMarketStatusView {
  return {
    isOpen: state.isOpen,
    nextChangeAt: state.nextChangeAt === null ? null : state.nextChangeAt.toISOString(),
    nextChangeAction: state.nextChangeAction,
    messageKey: marketMessageKey(state),
  };
}

/**
 * BR-296: the allow-listed view for one warehouse (404 if it is unknown or
 * deleted), or, with no warehouse, for all active warehouses combined.
 */
async function marketStatusViewFor(warehouseId: string | null, now: Date): Promise<CustomerMarketStatusView> {
  if (warehouseId !== null) {
    const state = await loadEffectiveMarketState(pool, warehouseId, now);
    if (state === null) throw new AppError('NOT_FOUND', { detail: `Warehouse ${warehouseId} not found.` });
    return toCustomerView(state);
  }
  const all = await pool.query<{ id: string }>(`SELECT id FROM warehouses WHERE deleted_at IS NULL AND is_active = true`);
  const states = await loadEffectiveMarketStates(
    pool,
    all.rows.map((r) => r.id),
    now,
  );
  return toCustomerView(combineMarketStates([...states.values()]));
}

/** BR-296: a ONE_TIME (or CUSTOM, which fires once) schedule must be in the future. */
function assertScheduleNotPast(
  s: { repeatRule: string; scheduleDate: string; scheduleTime: string; isActive: boolean },
  now: Date,
): void {
  if (!s.isActive || (s.repeatRule !== 'ONE_TIME' && s.repeatRule !== 'CUSTOM')) return;
  if (istWallClockToUtc(s.scheduleDate, s.scheduleTime).getTime() <= now.getTime()) {
    throw new AppError('VALIDATION_FAILED', {
      detail: 'A one-time market schedule must be in the future (IST).',
      errors: { scheduleDate: ['Schedule date and time are in the past.'] },
    });
  }
}

interface ScheduleRow {
  id: string;
  warehouse_id: string;
  mode: 'OPEN' | 'CLOSE';
  schedule_date: string;
  schedule_time: string;
  repeat_rule: 'ONE_TIME' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';
  is_active: boolean;
  notes: string | null;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

function toScheduleView(r: ScheduleRow): MarketScheduleView {
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    mode: r.mode,
    scheduleDate: r.schedule_date,
    scheduleTime: r.schedule_time,
    repeatRule: r.repeat_rule,
    isActive: r.is_active,
    notes: r.notes,
    createdBy: r.created_by,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

async function loadMarketStatus(db: Executor, warehouseId: string): Promise<AdminMarketStatusView | null> {
  const res = await db.query<{
    id: string;
    is_market_open: boolean;
    market_open_time: string | null;
    market_close_time: string | null;
    market_status_reason: string | null;
    market_status_updated_by: string | null;
    market_status_updated_at: Date | null;
  }>(
    `SELECT id, is_market_open, market_open_time, market_close_time,
            market_status_reason, market_status_updated_by, market_status_updated_at
       FROM warehouses
      WHERE id = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [warehouseId],
  );
  const r = res.rows[0];
  if (!r) return null;
  const effective = await loadEffectiveMarketState(db, warehouseId);
  return {
    warehouseId: r.id,
    isMarketOpen: effective?.isOpen ?? r.is_market_open,
    marketOpenTime: r.market_open_time,
    marketCloseTime: r.market_close_time,
    reason: r.market_status_reason,
    updatedBy: r.market_status_updated_by,
    updatedAt: r.market_status_updated_at === null ? null : r.market_status_updated_at.toISOString(),
    nextChangeAt: effective?.nextChangeAt?.toISOString() ?? null,
    nextChangeAction: effective?.nextChangeAction ?? null,
  };
}

export interface MarketActor {
  userId: string | null;
  roleCode?: string | undefined;
  /** Audit actor kind; omitted means USER. The schedule job passes 'JOB' (auditLog.ts). */
  actorType?: AuditActorType | undefined;
}

const SCHEDULE_COLUMNS = `id, warehouse_id, mode, schedule_date::text AS schedule_date, schedule_time, repeat_rule, is_active, notes, created_by, created_at, updated_at`;

export const warehouseMarketService = {
  async getPublicStatus(warehouseId: string): Promise<MarketStatusView> {
    const status = await loadMarketStatus(pool, warehouseId);
    if (!status) throw new AppError('NOT_FOUND', { detail: `Warehouse ${warehouseId} not found.` });
    const { updatedBy: _omit, ...pub } = status;
    return pub;
  },

  /**
   * BR-296: the customer home card. Which warehouse: an explicit `warehouseId`
   * (the app's chosen market), else the warehouse of the customer's active cart
   * (what `POST /cart/items` and checkout gate on), else the customer's
   * preferred warehouse; with none of these the market is reported closed only
   * if every active warehouse is closed (`combineMarketStates`).
   */
  async getCustomerStatus(
    scope: ResolvedScope,
    query: { warehouseId?: string | undefined },
    now: Date = new Date(),
  ): Promise<CustomerMarketStatusView> {
    let warehouseId = query.warehouseId ?? null;
    if (warehouseId === null && scope.customerId !== undefined) {
      const res = await pool.query<{ warehouse_id: string | null }>(
        `SELECT COALESCE(
                  (SELECT ca.warehouse_id FROM carts ca
                     JOIN warehouses w ON w.id = ca.warehouse_id AND w.deleted_at IS NULL AND w.is_active
                    WHERE ca.customer_id = $1 AND ca.status IN ('ACTIVE', 'LOCKED') AND ca.warehouse_id IS NOT NULL
                    ORDER BY ca.created_at DESC LIMIT 1),
                  (SELECT c.preferred_warehouse_id FROM customers c
                     JOIN warehouses w ON w.id = c.preferred_warehouse_id AND w.deleted_at IS NULL AND w.is_active
                    WHERE c.id = $1)
                ) AS warehouse_id`,
        [scope.customerId],
      );
      warehouseId = res.rows[0]?.warehouse_id ?? null;
    }
    return marketStatusViewFor(warehouseId, now);
  },

  /**
   * BR-296 (amended 2026-12-08): the farmer dashboard card. Same allow-listed
   * view as the customer read. Which warehouse: an explicit `warehouseId`, else
   * the warehouse of the farmer's zone (`farmers.zone_id -> zones.warehouse_id`,
   * the linkage the FARMER_ADMIN zone scope and audits already use), else all
   * active warehouses, closed only if every one is closed. A scope without a
   * farmer id (the grant widened without this service changing) gets the
   * all-warehouses answer: it carries no farm or warehouse data, so failing
   * "open to everything" leaks nothing.
   */
  async getFarmerStatus(
    scope: ResolvedScope,
    query: { warehouseId?: string | undefined },
    now: Date = new Date(),
  ): Promise<CustomerMarketStatusView> {
    let warehouseId = query.warehouseId ?? null;
    if (warehouseId === null && scope.farmerId !== undefined) {
      const res = await pool.query<{ warehouse_id: string }>(
        `SELECT w.id AS warehouse_id
           FROM farmers f
           JOIN zones z ON z.id = f.zone_id AND z.deleted_at IS NULL
           JOIN warehouses w ON w.id = z.warehouse_id AND w.deleted_at IS NULL AND w.is_active
          WHERE f.id = $1`,
        [scope.farmerId],
      );
      warehouseId = res.rows[0]?.warehouse_id ?? null;
    }
    return marketStatusViewFor(warehouseId, now);
  },

  async getAdminStatus(warehouseId: string): Promise<AdminMarketStatusView> {
    const status = await loadMarketStatus(pool, warehouseId);
    if (!status) throw new AppError('NOT_FOUND', { detail: `Warehouse ${warehouseId} not found.` });
    return status;
  },

  /**
   * `scope` is an admin's resolved scope, or the schedule job's system actor
   * (`userId: null`, `actorType: 'JOB'`: there is no system row in `users`, and both
   * `market_status_updated_by` and `audit_log.actor_id` reference it).
   */
  async setStatus(scope: MarketActor, warehouseId: string, body: UpdateMarketStatusBody): Promise<AdminMarketStatusView> {
    return withTransaction(async (tx) => {
      const before = await loadMarketStatus(tx, warehouseId);
      if (!before) throw new AppError('NOT_FOUND', { detail: `Warehouse ${warehouseId} not found.` });

      await tx.query(
        `UPDATE warehouses
            SET is_market_open = $2,
                market_open_time = COALESCE($3, market_open_time),
                market_close_time = COALESCE($4, market_close_time),
                market_status_reason = $5,
                market_status_updated_by = $6,
                market_status_updated_at = now(),
                updated_at = now()
          WHERE id = $1`,
        [
          warehouseId,
          body.isMarketOpen,
          body.marketOpenTime === undefined ? null : body.marketOpenTime,
          body.marketCloseTime === undefined ? null : body.marketCloseTime,
          body.reason ?? null,
          scope.userId,
        ],
      );

      if (body.marketOpenTime === null || body.marketCloseTime === null) {
        await tx.query(
          `UPDATE warehouses
              SET market_open_time = CASE WHEN $2 THEN NULL ELSE market_open_time END,
                  market_close_time = CASE WHEN $3 THEN NULL ELSE market_close_time END
            WHERE id = $1`,
          [warehouseId, body.marketOpenTime === null, body.marketCloseTime === null],
        );
      }

      const after = await loadMarketStatus(tx, warehouseId);
      if (!after) throw new AppError('NOT_FOUND', { detail: `Warehouse ${warehouseId} not found.` });

      await writeAuditLog(tx, {
        actorId: scope.userId,
        ...(scope.actorType === undefined ? {} : { actorType: scope.actorType }),
        ...(scope.roleCode === undefined ? {} : { actorRole: scope.roleCode }),
        actionCode: 'warehouse.market_status.update',
        entityType: 'warehouse',
        entityId: warehouseId,
        before,
        after,
        changedFields: changedFields({ ...before }, { ...after }),
      });
      return after;
    });
  },

  async listSchedules(warehouseId: string): Promise<{ items: MarketScheduleView[] }> {
    const status = await loadMarketStatus(pool, warehouseId);
    if (!status) throw new AppError('NOT_FOUND', { detail: `Warehouse ${warehouseId} not found.` });
    const res = await pool.query<ScheduleRow>(
      `SELECT ${SCHEDULE_COLUMNS}
         FROM market_open_close_schedules
        WHERE warehouse_id = $1 AND deleted_at IS NULL
        ORDER BY schedule_date ASC, schedule_time ASC`,
      [warehouseId],
    );
    return { items: res.rows.map(toScheduleView) };
  },

  async createSchedule(scope: ResolvedScope, warehouseId: string, body: CreateMarketScheduleBody): Promise<MarketScheduleView> {
    return withTransaction(async (tx) => {
      const status = await loadMarketStatus(tx, warehouseId);
      if (!status) throw new AppError('NOT_FOUND', { detail: `Warehouse ${warehouseId} not found.` });
      assertScheduleNotPast(body, new Date());

      const res = await tx.query<ScheduleRow>(
        `INSERT INTO market_open_close_schedules (warehouse_id, mode, schedule_date, schedule_time, repeat_rule, is_active, notes, created_by)
         VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)
         RETURNING ${SCHEDULE_COLUMNS}`,
        [
          warehouseId,
          body.mode,
          body.scheduleDate,
          body.scheduleTime,
          body.repeatRule,
          body.isActive,
          body.notes ?? null,
          scope.userId,
        ],
      );
      const created = toScheduleView(res.rows[0]!);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'warehouse.market_schedule.create',
        entityType: 'market_open_close_schedule',
        entityId: created.id,
        after: created,
      });
      return created;
    });
  },

  async updateSchedule(
    scope: ResolvedScope,
    warehouseId: string,
    scheduleId: string,
    body: UpdateMarketScheduleBody,
  ): Promise<MarketScheduleView> {
    return withTransaction(async (tx) => {
      const beforeRes = await tx.query<ScheduleRow>(
        `SELECT ${SCHEDULE_COLUMNS} FROM market_open_close_schedules WHERE id = $1 AND warehouse_id = $2 AND deleted_at IS NULL LIMIT 1`,
        [scheduleId, warehouseId],
      );
      const beforeRow = beforeRes.rows[0];
      if (!beforeRow) throw new AppError('NOT_FOUND', { detail: `Schedule ${scheduleId} not found.` });
      const before = toScheduleView(beforeRow);
      if (body.scheduleDate !== undefined || body.scheduleTime !== undefined || body.repeatRule !== undefined || body.isActive === true) {
        assertScheduleNotPast(
          {
            repeatRule: body.repeatRule ?? before.repeatRule,
            scheduleDate: body.scheduleDate ?? before.scheduleDate,
            scheduleTime: body.scheduleTime ?? before.scheduleTime,
            isActive: body.isActive ?? before.isActive,
          },
          new Date(),
        );
      }

      const sets: string[] = [];
      const params: unknown[] = [scheduleId, warehouseId];
      if (body.mode !== undefined) {
        params.push(body.mode);
        sets.push(`mode = $${params.length}`);
      }
      if (body.scheduleDate !== undefined) {
        params.push(body.scheduleDate);
        sets.push(`schedule_date = $${params.length}::date`);
      }
      if (body.scheduleTime !== undefined) {
        params.push(body.scheduleTime);
        sets.push(`schedule_time = $${params.length}`);
      }
      if (body.repeatRule !== undefined) {
        params.push(body.repeatRule);
        sets.push(`repeat_rule = $${params.length}`);
      }
      if (body.isActive !== undefined) {
        params.push(body.isActive);
        sets.push(`is_active = $${params.length}`);
      }
      if ('notes' in body && body.notes !== undefined) {
        params.push(body.notes);
        sets.push(`notes = $${params.length}`);
      }
      sets.push('updated_at = now()');

      const afterRes = await tx.query<ScheduleRow>(
        `UPDATE market_open_close_schedules SET ${sets.join(', ')}
          WHERE id = $1 AND warehouse_id = $2 AND deleted_at IS NULL
          RETURNING ${SCHEDULE_COLUMNS}`,
        params,
      );
      const after = toScheduleView(afterRes.rows[0]!);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'warehouse.market_schedule.update',
        entityType: 'market_open_close_schedule',
        entityId: scheduleId,
        before,
        after,
        changedFields: changedFields({ ...before }, { ...after }),
      });
      return after;
    });
  },

  async deleteSchedule(scope: ResolvedScope, warehouseId: string, scheduleId: string): Promise<void> {
    await withTransaction(async (tx) => {
      const beforeRes = await tx.query<ScheduleRow>(
        `SELECT ${SCHEDULE_COLUMNS} FROM market_open_close_schedules WHERE id = $1 AND warehouse_id = $2 AND deleted_at IS NULL LIMIT 1`,
        [scheduleId, warehouseId],
      );
      const beforeRow = beforeRes.rows[0];
      if (!beforeRow) throw new AppError('NOT_FOUND', { detail: `Schedule ${scheduleId} not found.` });

      await tx.query(
        `UPDATE market_open_close_schedules SET deleted_at = now(), updated_at = now() WHERE id = $1`,
        [scheduleId],
      );
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'warehouse.market_schedule.delete',
        entityType: 'market_open_close_schedule',
        entityId: scheduleId,
        before: toScheduleView(beforeRow),
      });
    });
  },
};

/**
 * BR-244 / BR-296: persists what `resolveMarketState` already says. For every
 * warehouse with an active schedule, if the effective state (flag + due
 * schedules, the same function the cart gate and the customer card use)
 * differs from the stored `is_market_open`, it is written through
 * `warehouseMarketService.setStatus()` (one `audit_log` row per change, as the
 * system actor). ONE_TIME / CUSTOM schedules whose instant has passed are then
 * deactivated — whether they fired or were superseded by a later manual change.
 *
 * The job is a bookkeeping step, not the source of truth: if it is late or not
 * running, customers and checkout still see the scheduled state on time.
 * Idempotent: a second run finds nothing to change.
 */
export async function executeDueMarketSchedules(
  asOf: Date = new Date(),
): Promise<{ scanned: number; executed: number }> {
  const ids = await pool.query<{ warehouse_id: string }>(
    `SELECT DISTINCT warehouse_id
       FROM market_open_close_schedules
      WHERE is_active = true AND deleted_at IS NULL`,
  );
  const warehouseIds = ids.rows.map((r) => r.warehouse_id);
  const states = await loadEffectiveMarketStates(pool, warehouseIds, asOf);
  const flags = await pool.query<{ id: string; is_market_open: boolean }>(
    `SELECT id, is_market_open FROM warehouses WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [warehouseIds],
  );

  let executed = 0;
  for (const f of flags.rows) {
    const state = states.get(f.id);
    if (state === undefined || state.source !== 'SCHEDULE' || state.isOpen === f.is_market_open) continue;
    const mode = state.isOpen ? 'OPEN' : 'CLOSE';
    await warehouseMarketService.setStatus({ userId: null, actorType: 'JOB' }, f.id, {
      isMarketOpen: state.isOpen,
      reason: `Scheduled ${mode}`,
    });
    executed += 1;
  }

  // A one-off whose instant has passed has done its work (or was overridden).
  await pool.query(
    `UPDATE market_open_close_schedules
        SET is_active = false, updated_at = now()
      WHERE is_active = true AND deleted_at IS NULL
        AND repeat_rule IN ('ONE_TIME', 'CUSTOM')
        AND (schedule_date::text || ' ' || schedule_time)::timestamp AT TIME ZONE 'Asia/Kolkata' <= $1`,
    [asOf],
  );

  return { scanned: warehouseIds.length, executed };
}

export const warehouseMarketPublicRouter: Router = Router();
warehouseMarketPublicRouter.get(
  '/:id/market-status',
  validate({ params: warehouseIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', warehouseIdParams);
    res.json(await warehouseMarketService.getPublicStatus(id));
  }),
);

/**
 * BR-296: GET /v1/market/status. Authenticated so the customer's cart /
 * preferred warehouse can be resolved; `catalog.browse` because the card is
 * part of browsing the shop (CUSTOMER all, staff view, FARMER none -> 403).
 */
export const customerMarketRouter: Router = Router();
customerMarketRouter.get(
  '/status',
  requireAuth,
  requirePermission('catalog.browse'),
  validate({ query: customerMarketStatusQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', customerMarketStatusQuery);
    res.json(await warehouseMarketService.getCustomerStatus(scope, query));
  }),
);

/**
 * BR-296 (amended 2026-12-08): GET /v1/farmers/me/market-status, the farmer
 * dashboard card. A separate farmer-scoped route + code rather than widening
 * `catalog.browse` (which would also let a farmer browse the customer catalog)
 * or branching on role inside `GET /market/status`: an account holding both
 * FARMER and CUSTOMER would otherwise get whichever role ranks higher.
 */
export const farmerMarketRouter: Router = Router();
farmerMarketRouter.get(
  '/',
  requireAuth,
  requirePermission('farmer.market_status.view_own'),
  validate({ query: customerMarketStatusQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', customerMarketStatusQuery);
    res.json(await warehouseMarketService.getFarmerStatus(scope, query));
  }),
);

export const adminWarehouseMarketRouter: Router = Router();
adminWarehouseMarketRouter.use(requireAuth, requirePermission('market.schedule.manage'));

adminWarehouseMarketRouter.get(
  '/:id/market-status',
  validate({ params: warehouseIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', warehouseIdParams);
    res.json(await warehouseMarketService.getAdminStatus(id));
  }),
);

adminWarehouseMarketRouter.post(
  '/:id/market-status',
  validate({ params: warehouseIdParams, body: updateMarketStatusBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', warehouseIdParams);
    const body = getValidated(req, 'body', updateMarketStatusBody);
    res.json(await warehouseMarketService.setStatus(scope, id, body));
  }),
);

adminWarehouseMarketRouter.get(
  '/:id/market-schedules',
  validate({ params: warehouseIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', warehouseIdParams);
    res.json(await warehouseMarketService.listSchedules(id));
  }),
);

adminWarehouseMarketRouter.post(
  '/:id/market-schedules',
  validate({ params: warehouseIdParams, body: createMarketScheduleBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', warehouseIdParams);
    const body = getValidated(req, 'body', createMarketScheduleBody);
    res.status(201).json(await warehouseMarketService.createSchedule(scope, id, body));
  }),
);

adminWarehouseMarketRouter.patch(
  '/:id/market-schedules/:scheduleId',
  validate({ params: scheduleIdParams, body: updateMarketScheduleBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id, scheduleId } = getValidated(req, 'params', scheduleIdParams);
    const body = getValidated(req, 'body', updateMarketScheduleBody);
    res.json(await warehouseMarketService.updateSchedule(scope, id, scheduleId, body));
  }),
);

adminWarehouseMarketRouter.delete(
  '/:id/market-schedules/:scheduleId',
  validate({ params: scheduleIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id, scheduleId } = getValidated(req, 'params', scheduleIdParams);
    await warehouseMarketService.deleteSchedule(scope, id, scheduleId);
    res.status(204).end();
  }),
);
