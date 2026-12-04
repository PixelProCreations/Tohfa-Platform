/**
 * Data source for Inventory → Stock Overview.
 *
 * CURRENTLY MOCK: every method returns `of(...)` from stock-overview.mock.ts, at the user's request,
 * so the screen matches the approved design. Going live is a change to THIS FILE ONLY — inject
 * HttpClient and replace each `of(...)` with the call named on the method. The component and the
 * logic already consume the API's shapes (decimal-kg `Quantity` strings).
 *
 * Real endpoints in docs/openapi.yaml (all inside the caller's warehouse scope, BR-30):
 * - `GET /admin/inventory/overview` (`inventory.batch.view`, BR-116 / BR-165): warehouses with
 *   `availableQtyKg`, `lowStockCount`, and the configured stock thresholds.
 * - `GET /admin/batches?status=ACTIVE` (`inventory.batch.view`): per-warehouse stock per crop.
 * - `GET /admin/crop-master` (`admin.crop_taxonomy.manage`) + `GET /catalog/categories`: categories.
 *
 * SPEC GAPS the mock papers over (no endpoint returns these today):
 * - A product × warehouse matrix in one call (it must be aggregated from batches client-side).
 * - A per-product, per-warehouse reorder level (only global `low_stock_threshold_kg` /
 *   `critical_stock_threshold_kg` exist in `system_config`).
 * - A "total products" count across the catalogue.
 */
import { Injectable } from '@angular/core';
import { of, type Observable } from 'rxjs';
import type { OverviewProduct, OverviewWarehouse } from './stock-overview.logic';
import {
  MOCK_STOCK_CATEGORIES,
  MOCK_STOCK_PRODUCTS,
  MOCK_STOCK_SUMMARY,
  MOCK_STOCK_WAREHOUSES,
} from './stock-overview.mock';

export interface StockOverviewSummary {
  totalProducts: number;
  warehouseCount: number;
  /** `Quantity` decimal-kg string. */
  totalStockKg: string;
  lowStockItems: number;
}

export interface StockOverviewCategory {
  id: string;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class StockOverviewService {
  /** Real: derived from `GET /admin/inventory/overview`. */
  getSummary(): Observable<StockOverviewSummary> {
    return of(MOCK_STOCK_SUMMARY);
  }

  /** Real: `GET /admin/inventory/overview` → `warehouses`. */
  listWarehouses(): Observable<readonly OverviewWarehouse[]> {
    return of(MOCK_STOCK_WAREHOUSES);
  }

  /** Real: `GET /catalog/categories`. */
  listCategories(): Observable<readonly StockOverviewCategory[]> {
    return of(MOCK_STOCK_CATEGORIES);
  }

  /** Real: `GET /admin/batches?status=ACTIVE`, grouped by crop and warehouse. */
  listProducts(): Observable<readonly OverviewProduct[]> {
    return of(MOCK_STOCK_PRODUCTS);
  }
}
