/**
 * The admin agricultural zones (docs/openapi.yaml tag Platform, BR-161, BR-240, BR-313):
 *
 *   GET /admin/zones        zone.view
 *   GET /admin/zones/{id}   zone.view
 *
 * This file is the two READS. The write side of the spec has create, edit,
 * deactivate and transfer endpoints, and they live in ./zoneWrites.ts: of
 * those the app wires ONLY Edit Zone (name and description, PATCH
 * /admin/zones/{id}) and the single-farmer transfer. Add Zone, deactivate /
 * reactivate / archive, bulk assignment, export, locations (no location
 * resource) and the zone polygon (no boundary route for this screen) are not
 * wired: the screen's controls for them stay drawn and report "not available"
 * (see screens/zones/zonesLogic.ts).
 *
 * Per-zone farmer counts are NOT here: they come from GET /admin/farmers/summary
 * (api/farmers.ts getFarmerSummary). Since BR-313 that list holds EVERY
 * in-scope zone, active or not, with its verified / pending counts and farming
 * types, plus `unassignedFarmers`.
 *
 * `GET /zones` (public, minimal) is deliberately not used: admin screens use
 * the admin endpoints.
 *
 * No UI imports, so any admin area can reuse it.
 */
import type { GenericProblemCode } from '@tohfa/shared-types';
import { adminGet } from './http';

export { ZONES_MODULE, zoneKeys } from './queryKeys';

/** docs/openapi.yaml listAdminZones `status`; the server default is ACTIVE. */
export type AdminZoneStatusFilter = 'ACTIVE' | 'INACTIVE' | 'ALL';

/** docs/openapi.yaml `AdminZoneListItem`. */
export interface AdminZoneListItemDto {
  id: string;
  /** e.g. ZONE-OOTY. */
  code: string;
  /** e.g. OOT. */
  shortCode: string;
  name: string;
  warehouseId: string | null;
  warehouseName: string | null;
  description: string | null;
  taluks: string[];
  isActive: boolean;
  createdAt: string;
  /**
   * BR-313: the three fields below are additive. They are optional here so an API without BR-313 still maps, and
   * a missing one is the dash on screen, never a guess.
   *
   * `zone_taluks.district` of the zone's taluks; null when the zone has no taluk.
   */
  district?: string | null;
  /** `zones.updated_at`, or `createdAt` when the zone was never edited (ISO). */
  updatedAt?: string;
  /** SUM of the live farms' `area_acres` of the zone's live farmers: a 2-decimal STRING ("3.75"), null when none records an area. */
  farmAreaAcres?: string | null;
}

/** docs/openapi.yaml `ZoneManager`. `mobile` is masked (BR-92). */
export interface ZoneManagerDto {
  userId: string;
  fullName: string;
  mobile: string;
}

/** docs/openapi.yaml `AdminZoneDetail`: the list item plus the active manager. */
export interface AdminZoneDetailDto extends AdminZoneListItemDto {
  manager: ZoneManagerDto | null;
}

export interface ListAdminZonesParams {
  status?: AdminZoneStatusFilter | undefined;
  warehouseId?: string | undefined;
}

/** 401, 403 (no zone.view), 404 (detail: unknown or out-of-scope zone), 500. */
export const ERROR_CODES: readonly GenericProblemCode[] = ['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'INTERNAL'];

const BASE = '/admin/zones';

/** A plain array, not paged. */
export function listAdminZones(params: ListAdminZonesParams = {}, signal?: AbortSignal): Promise<AdminZoneListItemDto[]> {
  return adminGet<AdminZoneListItemDto[]>(BASE, { status: params.status, warehouseId: params.warehouseId }, signal);
}

export function getAdminZone(id: string, signal?: AbortSignal): Promise<AdminZoneDetailDto> {
  return adminGet<AdminZoneDetailDto>(`${BASE}/${encodeURIComponent(id)}`, undefined, signal);
}
