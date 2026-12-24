/**
 * Zone Management API, wired exactly as the Super Admin mobile module does (origin/Dev:
 * apps/mobile/src/roles/admin/api/zones.ts, zoneWrites.ts, zonesHooks.ts, farmers summary/list and
 * warehouseList.ts). Every path is declared in docs/openapi.yaml:
 *
 *   GET   /admin/zones?status=ALL                         zone.view                 (BR-161a)
 *   GET   /admin/zones/{id}                               zone.view                 (BR-161b, adds the manager)
 *   PATCH /admin/zones/{id}   {name?, description?}       zone.manage               (BR-240, Edit Zone)
 *   POST  /admin/zones/{id}/transfer-farmers               zone.manage               (BR-240, one farmer)
 *         {targetZoneId, farmerIds: [id], reason}
 *   GET   /admin/farmers/summary                          farmer.profile.view_all   (per-zone farmer counts)
 *   GET   /admin/farmers?zoneId=&cursor=&limit=           farmer.profile.view_all   (every page, as mobile)
 *   GET   /warehouses?page=&pageSize=                     warehouse.all.view        (code and type)
 *
 * POST /admin/zones (create) exists in the API but mobile does not wire it (its form collects fields
 * the spec refuses), so it is not called here either. No zone route moves money, so none carries an
 * Idempotency-Key; the screens disable the button while a write is in flight.
 *
 * Auth headers and problem+json -> ApiError come from auth.interceptor.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, expand, type Observable } from 'rxjs';
import { WAREHOUSE_LIST_MAX_PAGE_SIZE, type OffsetPage } from '../approvals/approvals.logic';
import type {
  AdminZoneDetailDto,
  AdminZoneListItemDto,
  FarmerListPage,
  FarmerSummaryDto,
  TransferZoneFarmersBody,
  UpdateZoneBody,
  ZoneWarehouseDto,
} from './zones.logic';

const BASE = '/v1/admin/zones';
/** The largest page GET /admin/farmers accepts. */
const FARMER_PAGE_SIZE = 100;

@Injectable({ providedIn: 'root' })
export class ZonesService {
  private readonly http = inject(HttpClient);

  /** Every zone, active and inactive (mobile useAdminZones). A plain array, not paged. */
  list(): Observable<AdminZoneListItemDto[]> {
    return this.http.get<AdminZoneListItemDto[]>(BASE, { params: new HttpParams().set('status', 'ALL') });
  }

  /** 404 for an unknown or out-of-scope zone. */
  get(id: string): Observable<AdminZoneDetailDto> {
    return this.http.get<AdminZoneDetailDto>(`${BASE}/${encodeURIComponent(id)}`);
  }

  update(id: string, body: UpdateZoneBody): Observable<AdminZoneDetailDto> {
    return this.http.patch<AdminZoneDetailDto>(`${BASE}/${encodeURIComponent(id)}`, body);
  }

  /** `sourceZoneId` is the farmer's current zone. */
  transferFarmers(sourceZoneId: string, body: TransferZoneFarmersBody): Observable<{ transferredCount: number }> {
    return this.http.post<{ transferredCount: number }>(`${BASE}/${encodeURIComponent(sourceZoneId)}/transfer-farmers`, body);
  }

  farmerSummary(): Observable<FarmerSummaryDto> {
    return this.http.get<FarmerSummaryDto>('/v1/admin/farmers/summary');
  }

  /**
   * GET /admin/farmers, following the cursor until the last page; emits each page as it arrives so
   * the screen can show rows while the rest load (mobile useFarmersAllPages).
   */
  farmerPages(zoneId: string | null, startCursor: string | null = null): Observable<FarmerListPage> {
    const fetch = (cursor: string | null): Observable<FarmerListPage> => {
      let params = new HttpParams().set('limit', String(FARMER_PAGE_SIZE));
      if (zoneId !== null) params = params.set('zoneId', zoneId);
      if (cursor !== null) params = params.set('cursor', cursor);
      return this.http.get<FarmerListPage>('/v1/admin/farmers', { params });
    };
    return fetch(startCursor).pipe(expand((page) => (page.page.hasMore && page.page.nextCursor !== null ? fetch(page.page.nextCursor) : EMPTY)));
  }

  /** Every warehouse page (mobile listAllWarehouses({})); one page of 100 is the whole list today. */
  warehousePages(): Observable<OffsetPage<ZoneWarehouseDto>> {
    const fetch = (page: number): Observable<OffsetPage<ZoneWarehouseDto>> =>
      this.http.get<OffsetPage<ZoneWarehouseDto>>('/v1/warehouses', {
        params: new HttpParams().set('page', String(page)).set('pageSize', String(WAREHOUSE_LIST_MAX_PAGE_SIZE)),
      });
    return fetch(1).pipe(
      expand((res) => (res.items.length > 0 && res.page * res.pageSize < res.total ? fetch(res.page + 1) : EMPTY)),
    );
  }
}
