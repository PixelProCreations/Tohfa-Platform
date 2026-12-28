/**
 * Data source for Inventory → Warehouse Capacity: the real API, as the Super Admin mobile app reads
 * it (see warehouse-storage-data.service.ts for the endpoints and permission codes).
 *
 * Not available from the API, so not drawn: a cold / dry split of a warehouse (storage location
 * `locationType` is free text, BR-125), and a Maintenance operating state (a warehouse is active or
 * not). Storage-area and location cards are rolled up from the storage locations read.
 */
import { Injectable, inject } from '@angular/core';
import { forkJoin, map, switchMap, type Observable, of } from 'rxjs';
import { toLocationFigure, toStorageLocation } from './storage-locations.logic';
import { WarehouseStorageDataService } from './warehouse-storage-data.service';
import {
  capacityAreasByLocation,
  capacityAreasByType,
  LOCATION_CARD_LINES,
  thresholdFromCapacities,
  toWarehouseCapacity,
  type CapacityArea,
  type WarehouseCapacity,
} from './warehouse-capacity.logic';

export interface CapacityData {
  warehouses: readonly WarehouseCapacity[];
  /** BR-131 near-full threshold; null when no capacity read returned a usable one. */
  thresholdPercent: number | null;
  areas: readonly CapacityArea[];
  locations: readonly CapacityArea[];
}

@Injectable({ providedIn: 'root' })
export class WarehouseCapacityService {
  private readonly data = inject(WarehouseStorageDataService);

  /** `GET /warehouses` (or the caller's own warehouse by id), then `/capacity` and `/storage-locations` per warehouse. */
  load(): Observable<CapacityData> {
    return this.data.listReadableWarehouses().pipe(
      switchMap((warehouses) =>
        warehouses.length === 0
          ? of<CapacityData>({ warehouses: [], thresholdPercent: null, areas: [], locations: [] })
          : forkJoin(
              warehouses.map((w) =>
                forkJoin({ cap: this.data.getCapacity(w.id), locs: this.data.listLocations(w.id) }).pipe(
                  map(({ cap, locs }) => ({ w, cap, locs: locs.map(toStorageLocation) })),
                ),
              ),
            ).pipe(
              map((rows): CapacityData => {
                const figures = rows.flatMap((r) => r.locs.map(toLocationFigure));
                return {
                  warehouses: rows.map((r) => toWarehouseCapacity(r.w, r.cap, r.locs.length)),
                  thresholdPercent: thresholdFromCapacities(rows.flatMap((r) => (r.cap === null ? [] : [r.cap]))),
                  areas: capacityAreasByType(figures),
                  locations: capacityAreasByLocation(figures, LOCATION_CARD_LINES),
                };
              }),
            ),
      ),
    );
  }
}
