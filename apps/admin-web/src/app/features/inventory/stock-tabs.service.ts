/**
 * Reads behind the inventory shell's Stock and Ledger tabs, wired as the Super Admin mobile module
 * does (Dev: apps/mobile/src/roles/admin/api/{inventory,alerts}.ts and useInventoryData.ts):
 *
 *   GET /admin/batches             cursor, limit, warehouseId, cropId, grade, status      inventory.batch.view
 *   GET /admin/allocations         cursor, limit                                          allocation.dashboard.view
 *   GET /admin/alerts              type=LOW_STOCK, cursor, limit                          alert.own.view
 *   GET /admin/stock-ledger        cursor, limit, batchId, warehouseId, txnType, from, to inventory.stock_ledger.view_own
 *   GET /admin/inventory/overview  thresholds, warehouse names                            inventory.batch.view
 *   GET /warehouses                                                                       warehouse.all.view
 *   GET /warehouses/{id}           a Sub Warehouse Admin's own warehouse                  warehouse.own.view
 *
 * Auth headers and problem+json -> ApiError come from auth.interceptor.
 * Mapping lives in stock-tabs.logic.ts so it is unit-tested without Angular.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, map, of, type Observable } from 'rxjs';
import type { CursorPage } from '../approvals/approvals.logic';
import { parseCursorPage } from '../purchase-sales/purchase-sales.logic';
import { AdminInventoryService } from './inventory.service';
import {
  WALK_PAGE_LIMIT,
  collectPages,
  ledgerQueryParams,
  type AlertDto,
  type AllocationDto,
  type BatchDto,
  type LedgerEntryDto,
  type LedgerFilter,
  type LedgerRequest,
  type StockWarehouse,
  type Walked,
} from './stock-tabs.logic';

export interface BatchQuery {
  warehouseId?: string | undefined;
  cropId?: string | undefined;
  grade?: string | undefined;
  status?: string | undefined;
}

export function toHttpParams(record: Readonly<Record<string, string | undefined>>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(record)) if (v) p = p.set(k, v);
  return p;
}

@Injectable({ providedIn: 'root' })
export class StockTabsService {
  private readonly http = inject(HttpClient);
  private readonly inventory = inject(AdminInventoryService);

  private page<T>(url: string, params: Readonly<Record<string, string | undefined>>): Observable<CursorPage<T>> {
    return this.http.get<unknown>(url, { params: toHttpParams(params) }).pipe(
      map((body) => {
        const page = parseCursorPage<T>(body);
        if (page === undefined) throw new Error(`Malformed response from ${url}`);
        return page;
      }),
    );
  }

  /**
   * Names for the warehouse pickers and columns: every warehouse, or a Sub Warehouse Admin's own
   * (AdminInventoryService.listWarehouses). A failure only costs the names.
   */
  listWarehouses(): Observable<StockWarehouse[]> {
    return this.inventory.listWarehouses().pipe(
      map((res) => res.items.map((w) => ({ id: w.id, name: w.name, isMain: (w as { type?: unknown }).type === 'MAIN' }))),
      catchError(() => of<StockWarehouse[]>([])),
    );
  }

  /** BR-165: null when the threshold is not configured or could not be read; there is no stand-in. */
  getLowStockThresholdKg(): Observable<string | null> {
    return this.inventory.getOverview().pipe(
      map((o) => o.thresholds.lowStockThresholdKg),
      catchError(() => of(null)),
    );
  }

  listBatches(q: BatchQuery, cursor?: string, limit = WALK_PAGE_LIMIT): Observable<CursorPage<BatchDto>> {
    return this.page<BatchDto>('/v1/admin/batches', { ...q, cursor, limit: String(limit) });
  }

  /** Every batch in the caller's scope: totals need them all, not one page. */
  walkBatches(q: BatchQuery = {}): Observable<Walked<BatchDto>> {
    return collectPages((cursor) => this.listBatches(q, cursor));
  }

  walkAllocations(): Observable<Walked<AllocationDto>> {
    return collectPages((cursor) => this.page<AllocationDto>('/v1/admin/allocations', { cursor, limit: String(WALK_PAGE_LIMIT) }));
  }

  walkLowStockAlerts(): Observable<Walked<AlertDto>> {
    return collectPages((cursor) =>
      this.page<AlertDto>('/v1/admin/alerts', { type: 'LOW_STOCK', cursor, limit: String(WALK_PAGE_LIMIT) }),
    );
  }

  /** Newest first (BR-37). */
  listLedger(filter: LedgerFilter, request: LedgerRequest): Observable<CursorPage<LedgerEntryDto>> {
    return this.page<LedgerEntryDto>('/v1/admin/stock-ledger', ledgerQueryParams(filter, request));
  }
}
