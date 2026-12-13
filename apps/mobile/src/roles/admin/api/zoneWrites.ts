/**
 * Admin zone write APIs (D10):
 * - POST /v1/admin/zones
 * - PATCH /v1/admin/zones/:id
 * - POST /v1/admin/zones/:id/transfer-farmers
 */
import { adminPatch, adminPost } from './http';
import type { AdminZoneDetailDto } from './zones';

/**
 * docs/openapi.yaml AdminZoneCreateRequest. The server schema is `.strict()`, so
 * a field the spec does not list (district, manager, ...) is a 400, not ignored.
 */
export interface CreateZoneBody {
  code: string;
  name: string;
  warehouseId?: string;
  description?: string;
  taluks?: string[];
  isActive?: boolean;
}

/**
 * docs/openapi.yaml AdminZoneUpdateRequest: every field optional, send only what
 * changed. Also `.strict()` on the server; the zone code and manager are not
 * editable through this route.
 */
export interface UpdateZoneBody {
  name?: string;
  warehouseId?: string | null;
  description?: string | null;
  taluks?: string[];
  isActive?: boolean;
}

export interface TransferZoneFarmersBody {
  targetZoneId: string;
  farmerIds?: string[];
  reason?: string;
}

/** Create (201) and edit (200) both answer with docs/openapi.yaml AdminZoneDetail. */
export type ZoneWriteResponse = AdminZoneDetailDto;

export function createZone(body: CreateZoneBody) {
  return adminPost<ZoneWriteResponse>('/v1/admin/zones', body);
}

export function updateZone(zoneId: string, body: UpdateZoneBody) {
  return adminPatch<ZoneWriteResponse>(`/v1/admin/zones/${zoneId}`, body);
}

export function transferZoneFarmers(zoneId: string, body: TransferZoneFarmersBody) {
  return adminPost<{ transferredCount: number }>(`/v1/admin/zones/${zoneId}/transfer-farmers`, body);
}
