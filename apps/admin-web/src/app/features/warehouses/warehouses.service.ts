import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { forkJoin, map, type Observable } from 'rxjs';
import { batchFigures, pageCount, type BatchFigures, type OverviewLike, type PageCount } from './warehouse-overview.logic';

/** Maximum `limit` of the cursor-paged lists (openapi LimitParam). */
const CURSOR_PAGE_MAX = 100;

/** A cursor page: it carries `hasMore` but no total. */
interface CursorPage<T> {
  items: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

/** `Warehouse` as docs/openapi.yaml defines it (the fields the admin screens read). */
export interface WarehouseItem {
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB';
  city: string | null;
  /** Decimal kg string with 3 decimals (BR-66), not a number. */
  capacityKg: string | null;
  isActive: boolean;
  createdAt: string;
  /** Live admin users bound to the warehouse (BR-132). */
  staffCount: number;
}

export interface ListWarehousesResponse {
  items: WarehouseItem[];
  page: number;
  pageSize: number;
  total: number;
}

/** `WarehouseCapacity` (GET /warehouses/{id}/capacity, BR-66 / BR-131). */
export interface WarehouseCapacityItem {
  warehouseId: string;
  capacityKg: string | null;
  usedKg: string;
  availableKg: string | null;
  utilizationPercent: number | null;
  thresholdPercent: number | null;
}

export interface ListWarehousesFilters {
  q?: string;
  type?: 'MAIN' | 'SUB';
  isActive?: 'true' | 'false';
  page?: number;
  /** 1..100 (openapi `pageSize`). */
  pageSize?: number;
}

@Injectable({ providedIn: 'root' })
export class WarehousesService {
  private readonly http = inject(HttpClient);

  /** GET /warehouses — `warehouse.all.view`. */
  list(filters: ListWarehousesFilters = {}): Observable<ListWarehousesResponse> {
    let params = new HttpParams();
    if (filters.q) params = params.set('q', filters.q);
    if (filters.type) params = params.set('type', filters.type);
    if (filters.isActive) params = params.set('isActive', filters.isActive);
    if (filters.page) params = params.set('page', filters.page);
    if (filters.pageSize) params = params.set('pageSize', filters.pageSize);
    return this.http.get<ListWarehousesResponse>('/v1/warehouses', { params });
  }

  /** GET /warehouses/{id} — `warehouse.own.view`. */
  getById(id: string): Observable<WarehouseItem> {
    return this.http.get<WarehouseItem>(`/v1/warehouses/${id}`);
  }

  /** GET /warehouses/{id}/capacity — `warehouse.own.view`. */
  capacity(id: string): Observable<WarehouseCapacityItem> {
    return this.http.get<WarehouseCapacityItem>(`/v1/warehouses/${id}/capacity`);
  }

  /** GET /admin/inventory/overview — `inventory.batch.view` (BR-116). */
  overview(): Observable<OverviewLike> {
    return this.http.get<OverviewLike>('/v1/admin/inventory/overview');
  }

  /** ACTIVE batches of one warehouse — `inventory.batch.view`. One page, so a full page is a lower bound. */
  batchFigures(warehouseId: string): Observable<BatchFigures> {
    const params = new HttpParams({ fromObject: { warehouseId, status: 'ACTIVE', limit: CURSOR_PAGE_MAX } });
    return this.http
      .get<CursorPage<{ cropId: string }>>('/v1/admin/batches', { params })
      .pipe(map((r) => batchFigures(r.items, r.page.hasMore)));
  }

  /** Goods receipts awaiting quality check — `inventory.goods_receipt.record`. One page, as above. */
  pendingReceipts(warehouseId: string): Observable<PageCount> {
    const params = new HttpParams({ fromObject: { warehouseId, status: 'AWAITING_QC', limit: CURSOR_PAGE_MAX } });
    return this.http
      .get<CursorPage<unknown>>('/v1/admin/goods-receipts', { params })
      .pipe(map((r) => pageCount(r.items.length, r.page.hasMore)));
  }

  /** Transfers dispatched and not yet received, network-wide — `transfer.inter_warehouse.view` (BR-102). */
  inTransitTotal(): Observable<number> {
    return this.total('/v1/warehouse-transfers', { status: 'IN_TRANSIT' });
  }

  /** Open transfers (pending approval + in transit) on either side of a warehouse — `transfer.inter_warehouse.view`. */
  openTransfers(warehouseId: string): Observable<number> {
    return forkJoin([
      this.total('/v1/warehouse-transfers', { status: 'PENDING_APPROVAL', warehouseId }),
      this.total('/v1/warehouse-transfers', { status: 'IN_TRANSIT', warehouseId }),
    ]).pipe(map(([pending, inTransit]) => pending + inTransit));
  }

  /**
   * Unreconciled counts with a variance — `inventory.stock_verification.perform` (BR-107): the same
   * definition as the overview's `varianceUnreconciledVerificationCount`, for one warehouse.
   */
  openDiscrepancies(warehouseId: string): Observable<number> {
    return this.total('/v1/admin/stock-verifications', { status: 'RECORDED', hasVariance: 'true', warehouseId });
  }

  /** The exact `total` of an offset-paged list, read from a one-row page. */
  private total(url: string, filters: Record<string, string>): Observable<number> {
    const params = new HttpParams({ fromObject: { ...filters, page: 1, pageSize: 1 } });
    return this.http.get<{ total: number }>(url, { params }).pipe(map((r) => r.total));
  }
}
