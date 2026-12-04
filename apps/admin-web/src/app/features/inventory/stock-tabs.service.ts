/**
 * Data source for the inventory shell's Stock, Ledger and Verify tabs and the Stock Physical Count
 * & Adjustment screen.
 *
 * CURRENTLY MOCK: every method returns `of(...)` from stock-tabs.mock.ts, at the user's request,
 * so the screens match the approved designs 25-28. Going live is a change to THIS FILE ONLY —
 * inject HttpClient and replace each `of(...)` with the call named on the method. The components
 * and stock-tabs.logic.ts already consume decimal-kg `Quantity` strings.
 *
 * SPEC GAPS the mock papers over:
 * - Reserved / allocated kg per crop + grade + warehouse in one list (Stock tab).
 * - DISPATCH / ALLOCATION_ONLINE / RESERVATION_HOLD movement types and a per-crop running balance
 *   in the ledger list (`stock_movement_type` has neither; see stock-tabs.logic.ts).
 * - A storage location on the verified batch and the adjustment timeline (Physical Count).
 */
import { Injectable } from '@angular/core';
import { of, type Observable } from 'rxjs';
import type { LedgerMovement, StockItem, StockWarehouse, VerificationRecord, VerifyProduct } from './stock-tabs.logic';
import {
  MOCK_COUNT_SESSION,
  MOCK_DEFAULT_WAREHOUSE_ID,
  MOCK_EARLIER_MOVEMENTS,
  MOCK_GRADES,
  MOCK_LEDGER_DEFAULT_RANGE,
  MOCK_LEDGER_MOVEMENTS,
  MOCK_STOCK_ITEMS,
  MOCK_STOCK_THRESHOLDS,
  MOCK_STOCK_WAREHOUSES,
  MOCK_VERIFICATIONS,
  MOCK_VERIFY_PRODUCTS,
  type CountSession,
} from './stock-tabs.mock';

@Injectable({ providedIn: 'root' })
export class StockTabsService {
  /** Real: `GET /admin/warehouses`. */
  listWarehouses(): Observable<readonly StockWarehouse[]> {
    return of(MOCK_STOCK_WAREHOUSES);
  }

  /** The warehouse the Ledger and Verify tabs open on. Real: the caller's own warehouse, else the first. */
  getDefaultWarehouseId(): Observable<string> {
    return of(MOCK_DEFAULT_WAREHOUSE_ID);
  }

  /** The ledger's opening date range (inclusive `YYYY-MM-DD`). Real: the current month. */
  getLedgerDefaultRange(): Observable<{ from: string; to: string }> {
    return of({ ...MOCK_LEDGER_DEFAULT_RANGE });
  }

  /** Real: the `grade` enum in docs/openapi.yaml. */
  listGrades(): Observable<readonly string[]> {
    return of(MOCK_GRADES);
  }

  /** Real: `GET /admin/inventory/overview` → `thresholds.lowStockThresholdKg` (BR-165). */
  getLowStockThresholdKg(): Observable<string | null> {
    return of(MOCK_STOCK_THRESHOLDS.lowStockThresholdKg);
  }

  /** Real: `GET /admin/batches?status=ACTIVE`, grouped by crop, grade and warehouse. */
  listStock(): Observable<readonly StockItem[]> {
    return of(MOCK_STOCK_ITEMS);
  }

  /** Real: `GET /admin/stock-ledger?warehouseId=` (newest page). */
  listLedger(): Observable<readonly LedgerMovement[]> {
    return of(MOCK_LEDGER_MOVEMENTS);
  }

  /** Real: `GET /admin/stock-ledger?warehouseId=&cursor=` (the page before the oldest loaded). */
  listEarlierLedger(): Observable<readonly LedgerMovement[]> {
    return of(MOCK_EARLIER_MOVEMENTS);
  }

  /** Real: `GET /admin/batches?warehouseId=&status=ACTIVE`. */
  listVerifyProducts(): Observable<readonly VerifyProduct[]> {
    return of(MOCK_VERIFY_PRODUCTS);
  }

  /** Real: `GET /admin/stock-verifications?warehouseId=` (BR-107). */
  listVerifications(): Observable<readonly VerificationRecord[]> {
    return of(MOCK_VERIFICATIONS);
  }

  /**
   * Real: `GET /admin/stock-verifications/{id}` + `GET /admin/stock-adjustments/{adjustmentId}`
   * (BR-107, BR-164). Recording (`POST /admin/stock-verifications`) is not wired: no API calls.
   */
  getCountSession(): Observable<CountSession> {
    return of(MOCK_COUNT_SESSION);
  }
}
