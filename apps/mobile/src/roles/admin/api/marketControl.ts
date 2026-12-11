/**
 * Admin warehouse market open/close control API (BR-252; docs/openapi.yaml
 * /admin/warehouses/{id}/market-status and /market-schedules, gated by
 * market.schedule.manage — Super Admin and TOHFA Admin only):
 * - GET    /v1/admin/warehouses/:id/market-status
 * - POST   /v1/admin/warehouses/:id/market-status
 * - GET    /v1/admin/warehouses/:id/market-schedules
 * - POST   /v1/admin/warehouses/:id/market-schedules
 * - PATCH  /v1/admin/warehouses/:id/market-schedules/:scheduleId
 * - DELETE /v1/admin/warehouses/:id/market-schedules/:scheduleId
 *
 * `isMarketOpen` on the status is the EFFECTIVE state (manual flag plus any
 * schedule that is due), the same state the customer card and checkout see.
 * Schedule dates/times are IST wall-clock ('YYYY-MM-DD', 'HH:MM' 24h); the
 * server compares them in UTC.
 */
import { adminDelete, adminGet, adminPatch, adminPost } from './http';

export type MarketRepeatRule = 'ONE_TIME' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';
export type MarketMode = 'OPEN' | 'CLOSE';

export interface MarketStatusDto {
  warehouseId: string;
  isMarketOpen: boolean;
  marketOpenTime: string | null;
  marketCloseTime: string | null;
  reason: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  /** UTC ISO instant of the next scheduled change, or null. */
  nextChangeAt: string | null;
  nextChangeAction: MarketMode | null;
}

export interface MarketScheduleDto {
  id: string;
  warehouseId: string;
  mode: MarketMode;
  /** IST calendar date, 'YYYY-MM-DD'. */
  scheduleDate: string;
  /** IST wall-clock time, 'HH:MM' 24h. */
  scheduleTime: string;
  repeatRule: MarketRepeatRule;
  isActive: boolean;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SetMarketStatusBody {
  isMarketOpen: boolean;
  /** Required (trimmed 3..500 chars) when closing; optional when opening. */
  reason?: string;
}

export interface CreateMarketScheduleBody {
  mode: MarketMode;
  scheduleDate: string;
  scheduleTime: string;
  repeatRule?: MarketRepeatRule;
  isActive?: boolean;
  notes?: string;
}

export interface UpdateMarketScheduleBody {
  mode?: MarketMode;
  scheduleDate?: string;
  scheduleTime?: string;
  repeatRule?: MarketRepeatRule;
  isActive?: boolean;
  notes?: string | null;
}

const base = (warehouseId: string) => `/v1/admin/warehouses/${encodeURIComponent(warehouseId)}`;

export function getMarketStatus(warehouseId: string, signal?: AbortSignal) {
  return adminGet<MarketStatusDto>(`${base(warehouseId)}/market-status`, undefined, signal);
}

export function setMarketStatus(warehouseId: string, body: SetMarketStatusBody) {
  return adminPost<MarketStatusDto>(`${base(warehouseId)}/market-status`, body);
}

export function listMarketSchedules(warehouseId: string, signal?: AbortSignal) {
  return adminGet<{ items: MarketScheduleDto[] }>(`${base(warehouseId)}/market-schedules`, undefined, signal);
}

export function createMarketSchedule(warehouseId: string, body: CreateMarketScheduleBody) {
  return adminPost<MarketScheduleDto>(`${base(warehouseId)}/market-schedules`, body);
}

export function updateMarketSchedule(warehouseId: string, scheduleId: string, body: UpdateMarketScheduleBody) {
  return adminPatch<MarketScheduleDto>(
    `${base(warehouseId)}/market-schedules/${encodeURIComponent(scheduleId)}`,
    body,
  );
}

export function deleteMarketSchedule(warehouseId: string, scheduleId: string) {
  return adminDelete(`${base(warehouseId)}/market-schedules/${encodeURIComponent(scheduleId)}`);
}
