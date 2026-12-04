/**
 * Data source for Inventory → Warehouse Capacity.
 *
 * CURRENTLY MOCK: every method returns `of(...)` from warehouse-capacity.mock.ts, so the screen
 * matches the approved design. Going live is a change to THIS FILE ONLY — inject HttpClient and
 * replace each `of(...)` with the call named on the method, mapping `Quantity` decimal-kg strings
 * to grams with `parseKgToGrams`.
 *
 * Real endpoints in docs/openapi.yaml (inside the caller's warehouse scope, BR-30 / BR-66):
 * - `GET /warehouses` (`warehouse.all.view`) for the list and `capacityKg`;
 * - `GET /warehouses/{id}/capacity` (`warehouse.own.view`) for used / available / utilization and
 *   the BR-131 `thresholdPercent`;
 * - `GET /warehouses/{id}/storage-locations` (`inventory.batch.view`, BR-125) for used kg per
 *   location.
 *
 * SPEC GAPS the mock papers over (no endpoint returns these today):
 * - A cold / dry split of a warehouse's capacity (storage location `type` is free text, BR-125).
 * - A cross-warehouse "storage area" or "location" capacity roll-up in one call.
 */
import { Injectable } from '@angular/core';
import { of, type Observable } from 'rxjs';
import type { CapacityArea, WarehouseCapacity } from './warehouse-capacity.logic';
import {
  MOCK_CAPACITY_THRESHOLD_PERCENT,
  MOCK_LOCATION_CAPACITY,
  MOCK_STORAGE_AREA_CAPACITY,
  MOCK_WAREHOUSE_CAPACITY,
} from './warehouse-capacity.mock';

@Injectable({ providedIn: 'root' })
export class WarehouseCapacityService {
  /** Real: `GET /warehouses` + `GET /warehouses/{id}/capacity` per warehouse. */
  listWarehouses(): Observable<readonly WarehouseCapacity[]> {
    return of(MOCK_WAREHOUSE_CAPACITY);
  }

  /** Real: `GET /warehouses/{id}/capacity` → `thresholdPercent` (BR-131; null when unusable). */
  getThresholdPercent(): Observable<number | null> {
    return of(MOCK_CAPACITY_THRESHOLD_PERCENT);
  }

  /** Real: none yet (spec gap); would roll up storage locations by type. */
  listStorageAreas(): Observable<readonly CapacityArea[]> {
    return of(MOCK_STORAGE_AREA_CAPACITY);
  }

  /** Real: none yet (spec gap); would roll up storage locations by name. */
  listLocations(): Observable<readonly CapacityArea[]> {
    return of(MOCK_LOCATION_CAPACITY);
  }
}
