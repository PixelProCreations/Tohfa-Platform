/**
 * TanStack Query hooks for admin warehouse market open/close control (BR-252).
 *
 * Per-warehouse hooks plus the Super Admin card's GLOBAL hooks: one overview
 * query over every active warehouse, and mutations that fan out to every
 * warehouse (Promise.allSettled via runFanOut). A fan-out resolves with its
 * FanOutSummary even on a partial failure, so the market control module is
 * invalidated and the card shows the real state; it rejects only when no
 * warehouse succeeded. All decisions live in ./marketControlModel.ts.
 */
import {
  createMarketSchedule,
  deleteMarketSchedule,
  getMarketStatus,
  listMarketSchedules,
  setMarketStatus,
  updateMarketSchedule,
  type CreateMarketScheduleBody,
  type MarketScheduleDto,
  type MarketStatusDto,
  type SetMarketStatusBody,
  type UpdateMarketScheduleBody,
} from './marketControl';
import { runFanOut, type FanOutSummary, type ScheduleGroupMember } from './marketControlModel';
import { listAllWarehouses } from './warehouseList';
import { useAdminMutation, useAdminQuery } from './hooks';
import { adminKeys } from './queryKeys';

export const MARKET_CONTROL_MODULE = 'marketControl';

export function useMarketStatus(warehouseId: string | undefined, enabled = true) {
  return useAdminQuery<MarketStatusDto>(
    adminKeys.scoped(MARKET_CONTROL_MODULE, warehouseId, { resource: 'status' }),
    (signal) => getMarketStatus(warehouseId!, signal),
    { enabled: enabled && Boolean(warehouseId) },
  );
}

export function useSetMarketStatus(warehouseId: string) {
  return useAdminMutation<SetMarketStatusBody, MarketStatusDto>({
    mutationFn: (body) => setMarketStatus(warehouseId, body),
    invalidates: [adminKeys.module(MARKET_CONTROL_MODULE)],
  });
}

export function useMarketSchedules(warehouseId: string | undefined, enabled = true) {
  return useAdminQuery<{ items: MarketScheduleDto[] }>(
    adminKeys.scoped(MARKET_CONTROL_MODULE, warehouseId, { resource: 'schedules' }),
    (signal) => listMarketSchedules(warehouseId!, signal),
    { enabled: enabled && Boolean(warehouseId) },
  );
}

export function useCreateMarketSchedule(warehouseId: string) {
  return useAdminMutation<CreateMarketScheduleBody, MarketScheduleDto>({
    mutationFn: (body) => createMarketSchedule(warehouseId, body),
    invalidates: [adminKeys.module(MARKET_CONTROL_MODULE)],
  });
}

export function useUpdateMarketSchedule(warehouseId: string) {
  return useAdminMutation<{ scheduleId: string; body: UpdateMarketScheduleBody }, MarketScheduleDto>({
    mutationFn: ({ scheduleId, body }) => updateMarketSchedule(warehouseId, scheduleId, body),
    invalidates: [adminKeys.module(MARKET_CONTROL_MODULE)],
  });
}

export function useDeleteMarketSchedule(warehouseId: string) {
  return useAdminMutation<string, void>({
    mutationFn: (scheduleId) => deleteMarketSchedule(warehouseId, scheduleId),
    invalidates: [adminKeys.module(MARKET_CONTROL_MODULE)],
  });
}

// ─── Global (all active warehouses) ──────────────────────────────────────────

export interface MarketOverview {
  /** Active warehouse ids, in the server's list order. */
  warehouseIds: string[];
  statuses: MarketStatusDto[];
  /** Every schedule of every active warehouse (inactive and fired included; the model filters). */
  schedules: MarketScheduleDto[];
}

async function fetchMarketOverview(signal: AbortSignal): Promise<MarketOverview> {
  const warehouses = (await listAllWarehouses({ isActive: true }, signal)).filter((w) => w.isActive);
  const warehouseIds = warehouses.map((w) => w.id);
  const perWarehouse = await Promise.all(
    warehouseIds.map(async (id) => {
      const [status, schedules] = await Promise.all([getMarketStatus(id, signal), listMarketSchedules(id, signal)]);
      return { status, schedules: schedules.items };
    }),
  );
  return {
    warehouseIds,
    statuses: perWarehouse.map((p) => p.status),
    schedules: perWarehouse.flatMap((p) => p.schedules),
  };
}

/** Warehouses + each one's effective status + schedules, for the global Market Control card. */
export function useMarketOverview(enabled = true) {
  return useAdminQuery<MarketOverview>(
    adminKeys.scoped(MARKET_CONTROL_MODULE, undefined, { resource: 'overview' }),
    fetchMarketOverview,
    { enabled },
  );
}

/** Rejects with the first error when no warehouse succeeded; otherwise resolves with the summary. */
async function fanOutOrThrow<T>(warehouseIds: readonly string[], fn: (id: string) => Promise<T>): Promise<FanOutSummary> {
  const summary = await runFanOut(warehouseIds, fn);
  if (summary.outcome === 'NONE' && summary.total > 0) throw summary.firstError;
  return summary;
}

export function useSetAllMarketStatus() {
  return useAdminMutation<{ warehouseIds: readonly string[]; body: SetMarketStatusBody }, FanOutSummary>({
    mutationFn: ({ warehouseIds, body }) => fanOutOrThrow(warehouseIds, (id) => setMarketStatus(id, body)),
    invalidates: [adminKeys.module(MARKET_CONTROL_MODULE)],
  });
}

export function useCreateScheduleForAll() {
  return useAdminMutation<{ warehouseIds: readonly string[]; body: CreateMarketScheduleBody }, FanOutSummary>({
    mutationFn: ({ warehouseIds, body }) => fanOutOrThrow(warehouseIds, (id) => createMarketSchedule(id, body)),
    invalidates: [adminKeys.module(MARKET_CONTROL_MODULE)],
  });
}

/** Deletes every warehouse's copy of one grouped schedule row (summary counts schedules, not warehouses). */
export function useDeleteScheduleGroup() {
  return useAdminMutation<readonly ScheduleGroupMember[], FanOutSummary>({
    mutationFn: (members) => {
      // Keyed by schedule id (unique), not warehouse id: a warehouse could hold
      // two identical copies and both must go. Only the counts are reported.
      const warehouseOf = new Map(members.map((m) => [m.scheduleId, m.warehouseId]));
      return fanOutOrThrow([...warehouseOf.keys()], (scheduleId) =>
        deleteMarketSchedule(warehouseOf.get(scheduleId)!, scheduleId),
      );
    },
    invalidates: [adminKeys.module(MARKET_CONTROL_MODULE)],
  });
}
