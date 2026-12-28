/**
 * Real reads shared by Inventory → Warehouse Capacity and Storage Locations, exactly the calls the
 * Super Admin mobile app makes (api/warehouses.ts):
 * - `GET /v1/warehouses`                       `warehouse.all.view` (without it: own warehouses by id)
 * - `GET /v1/warehouses/{id}/capacity`         `warehouse.own.view` (BR-66, BR-131 threshold)
 * - `GET /v1/warehouses/{id}/storage-locations` `inventory.batch.view` (BR-125)
 * The API decides what the caller may see (BR-30); nothing here filters by role.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, forkJoin, map, of, switchMap, type Observable } from 'rxjs';
import { ReadableWarehousesService } from './readable-warehouses.service';
import type { StorageLocationDto } from './storage-locations.logic';
import type { CapacityRead, WarehouseHead } from './warehouse-capacity.logic';

/** Server maximum page size (openapi `pageSize` 1..100). */
export const MAX_PAGE_SIZE = 100;

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CapacityDto extends CapacityRead {
  warehouseId: string;
  thresholdPercent?: number | null;
}

@Injectable({ providedIn: 'root' })
export class WarehouseStorageDataService {
  private readonly http = inject(HttpClient);
  private readonly readable = inject(ReadableWarehousesService);

  /** Every page of a paged GET, concatenated. */
  private all<T>(url: string, extra: Record<string, string> = {}): Observable<T[]> {
    const get = (page: number): Observable<Page<T>> =>
      this.http.get<Page<T>>(url, { params: new HttpParams({ fromObject: { ...extra, page, pageSize: MAX_PAGE_SIZE } }) });
    return get(1).pipe(
      switchMap((first) => {
        const pages = Math.ceil(first.total / MAX_PAGE_SIZE);
        if (pages <= 1) return of(first.items);
        const rest = Array.from({ length: pages - 1 }, (_, i) => get(i + 2).pipe(map((p) => p.items)));
        return forkJoin(rest).pipe(map((chunks) => first.items.concat(...chunks)));
      }),
    );
  }

  /** Every warehouse the caller may read (readable-warehouses.logic.ts). */
  listReadableWarehouses(): Observable<WarehouseHead[]> {
    return this.readable.read(() => this.all<WarehouseHead>('/v1/warehouses'));
  }

  /** `GET /warehouses/{id}/capacity`; null when this one read fails so the rest still draw. */
  getCapacity(warehouseId: string): Observable<CapacityDto | null> {
    return this.http.get<CapacityDto>(`/v1/warehouses/${encodeURIComponent(warehouseId)}/capacity`).pipe(catchError(() => of(null)));
  }

  /** `GET /warehouses/{id}/storage-locations` (all pages). */
  listLocations(warehouseId: string): Observable<StorageLocationDto[]> {
    return this.all<StorageLocationDto>(`/v1/warehouses/${encodeURIComponent(warehouseId)}/storage-locations`);
  }
}
