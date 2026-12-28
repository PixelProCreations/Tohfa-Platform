/**
 * Data source for Inventory → Storage Locations: the real API, as the Super Admin mobile app reads
 * it (see warehouse-storage-data.service.ts for the endpoints and permission codes).
 *
 * Not available from the API, so not drawn: the mock's "section" and the Cold / Dry type (location
 * `locationType` is free text, BR-125). Rack / shelf / bin have no fields either. Creating, editing
 * and deactivating locations (`warehouse.storage_location.manage`) is a separate flow, not on this
 * screen.
 */
import { Injectable, inject } from '@angular/core';
import { forkJoin, map, of, switchMap, type Observable } from 'rxjs';
import { toStorageLocation, type StorageLocation, type StorageWarehouse } from './storage-locations.logic';
import { WarehouseStorageDataService } from './warehouse-storage-data.service';
import { thresholdFromCapacities } from './warehouse-capacity.logic';

export interface StorageLocationsData {
  warehouses: readonly StorageWarehouse[];
  locations: readonly StorageLocation[];
  /** BR-131 near-full threshold; null when no capacity read returned a usable one. */
  thresholdPercent: number | null;
}

@Injectable({ providedIn: 'root' })
export class StorageLocationsService {
  private readonly data = inject(WarehouseStorageDataService);

  /** `GET /warehouses` (or the caller's own warehouse by id), then `/storage-locations` and `/capacity` (threshold) per warehouse. */
  load(): Observable<StorageLocationsData> {
    return this.data.listReadableWarehouses().pipe(
      switchMap((warehouses) =>
        warehouses.length === 0
          ? of<StorageLocationsData>({ warehouses: [], locations: [], thresholdPercent: null })
          : forkJoin(
              warehouses.map((w) => forkJoin({ locs: this.data.listLocations(w.id), cap: this.data.getCapacity(w.id) })),
            ).pipe(
              map(
                (rows): StorageLocationsData => ({
                  warehouses: warehouses.map((w) => ({ id: w.id, name: w.name })),
                  locations: rows.flatMap((r) => r.locs.map(toStorageLocation)),
                  thresholdPercent: thresholdFromCapacities(rows.flatMap((r) => (r.cap === null ? [] : [r.cap]))),
                }),
              ),
            ),
      ),
    );
  }
}
