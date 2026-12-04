/**
 * Data source for Inventory → Storage Locations.
 *
 * CURRENTLY MOCK: every method returns `of(...)` from storage-locations.mock.ts, so the screen
 * matches the approved design. Going live is a change to THIS FILE ONLY — inject HttpClient and
 * replace each `of(...)` with the call named on the method, mapping `Quantity` decimal-kg strings
 * to grams with `parseKgToGrams`.
 *
 * Real endpoints in docs/openapi.yaml (inside the caller's warehouse scope, BR-30):
 * - `GET /warehouses` (`warehouse.all.view`) for the warehouse groups;
 * - `GET /warehouses/{id}/storage-locations` (`inventory.batch.view`, BR-125) per warehouse:
 *   code, name, type, capacity, used kg and batch count;
 * - `GET /warehouses/{id}/capacity` → `thresholdPercent` (BR-131) for the near-full highlight.
 *
 * SPEC GAPS the mock papers over: storage location `type` is free text (BR-125), so the Cold / Dry
 * split is assumed; there is no "section" field (the mock carries it); rack / shelf / bin in the
 * search placeholder have no fields to match yet.
 */
import { Injectable } from '@angular/core';
import { of, type Observable } from 'rxjs';
import type { StorageLocation, StorageWarehouse } from './storage-locations.logic';
import {
  MOCK_LOCATION_THRESHOLD_PERCENT,
  MOCK_STORAGE_LOCATIONS,
  MOCK_STORAGE_WAREHOUSES,
} from './storage-locations.mock';

@Injectable({ providedIn: 'root' })
export class StorageLocationsService {
  /** Real: `GET /warehouses`. */
  listWarehouses(): Observable<readonly StorageWarehouse[]> {
    return of(MOCK_STORAGE_WAREHOUSES);
  }

  /** Real: `GET /warehouses/{id}/storage-locations` for each warehouse, concatenated. */
  listLocations(): Observable<readonly StorageLocation[]> {
    return of(MOCK_STORAGE_LOCATIONS);
  }

  /** Real: `GET /warehouses/{id}/capacity` → `thresholdPercent` (BR-131; null when unusable). */
  getThresholdPercent(): Observable<number | null> {
    return of(MOCK_LOCATION_THRESHOLD_PERCENT);
  }
}
