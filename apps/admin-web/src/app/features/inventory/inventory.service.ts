import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, type Observable } from 'rxjs';
import type { AllocationConfigLike, AllocationConfigUpdateBody } from './allocation-split.logic';
import { ReadableWarehousesService } from './readable-warehouses.service';

export type StockMovementType =
  | 'RECEIPT'
  | 'DISPATCH'
  | 'ALLOCATION_ONLINE'
  | 'ALLOCATION_LIVE_MARKET'
  | 'ALLOCATION_RESERVE'
  | 'ALLOCATION_BUFFER'
  | 'RESERVATION_HOLD'
  | 'RESERVATION_RELEASE'
  | 'CONSUMPTION'
  | 'WRITE_OFF'
  | 'ADJUSTMENT_UP'
  | 'ADJUSTMENT_DOWN';

export interface StockLedgerEntry {
  id: string;
  batchId: string;
  batchCode?: string;
  warehouseId: string;
  warehouseName?: string;
  movementType: StockMovementType;
  qtyDelta: string;
  balanceAfter: string;
  refType?: string | null;
  refId?: string | null;
  remarks?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

/** `GET /admin/stock-ledger` (docs/openapi.yaml): rows use the spec's field names, see `LedgerRow`. */
export interface ListStockLedgerResponse {
  items: LedgerRow[];
  page: {
    nextCursor: string | null;
    hasMore: boolean;
  };
}

export interface BatchSummary {
  id: string;
  batchCode: string;
  warehouseId: string;
  warehouseName?: string;
  cropId: string;
  cropName?: string;
  grade: 'GRADE_1' | 'GRADE_2' | 'GRADE_3' | 'REJECT';
  sourceFarmerId?: string;
  farmerName?: string;
  qtyReceived?: string;
  qtyAvailable?: string;
  qtyReceivedKg?: string;
  qtyAvailableKg?: string;
  status: 'ACTIVE' | 'DEPLETED' | 'EXPIRED' | 'WRITTEN_OFF';
  receivedOn: string;
  expiryOn?: string | null;
  storageLocation?: string | null;
  createdAt?: string;
  movements?: StockLedgerEntry[];
}

export interface ListBatchesResponse {
  items: BatchSummary[];
  page: {
    nextCursor: string | null;
    hasMore: boolean;
  };
}

export type AllocationChannel = 'ONLINE' | 'LIVE_MARKET' | 'RESERVE' | 'BUFFER';

export interface AllocationItem {
  id: string;
  batchId: string;
  batchCode?: string;
  cropId?: string;
  cropName?: string;
  grade?: string;
  warehouseId: string;
  warehouseName?: string;
  channel: AllocationChannel;
  allocatedQty?: string;
  consumedQty?: string;
  reservedQty?: string;
  availableQty?: string;
  allocatedQtyKg?: string;
  consumedQtyKg?: string;
  reservedQtyKg?: string;
  availableQtyKg?: string;
  allocationDate?: string;
  computedBy: string;
  createdAt?: string;
}

export interface ListAllocationsResponse {
  items: AllocationItem[];
  page: {
    nextCursor: string | null;
    hasMore: boolean;
  };
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  city?: string;
  isMarketDayVenue?: boolean;
}

/** `InventoryOverview` (GET /admin/inventory/overview, BR-116 / BR-165). Quantities are kg strings. */
export interface InventoryOverview {
  warehouses: { warehouseId: string; name: string; availableQtyKg: string }[];
  nearExpiryBatchCount: number | null;
  /** Null when `system_config.low_stock_threshold_kg` is missing or unusable. */
  lowStockCount: number | null;
  criticalStockCount: number | null;
  pendingAdjustmentCount: number;
  unreconciledVerificationCount: number;
  varianceUnreconciledVerificationCount: number;
  thresholds: {
    nearExpiryDays: number | null;
    lowStockThresholdKg: string | null;
    criticalStockThresholdKg: string | null;
  };
}

/** `WarehouseCapacity` (GET /warehouses/{id}/capacity, BR-66 / BR-131). */
export interface WarehouseCapacity {
  warehouseId: string;
  capacityKg: string | null;
  usedKg: string;
  availableKg: string | null;
  utilizationPercent: number | null;
  thresholdPercent: number | null;
}

export type TransferStatus = 'PENDING_APPROVAL' | 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED';

/**
 * `StockLedgerEntry` exactly as docs/openapi.yaml names it (`txnType`, `qtyDeltaKg`, `performedAt`,
 * `createdByName`). The older `StockLedgerEntry` interface above keeps legacy names (BatchSummary.movements only).
 */
export interface LedgerRow {
  id: string;
  batchId: string;
  warehouseId: string;
  txnType: string;
  qtyDeltaKg: string;
  balanceAfterKg: string;
  refType?: string | null;
  refId?: string | null;
  performedBy?: string | null;
  performedAt: string;
  remarks?: string | null;
  createdByName?: string | null;
  approvedByName?: string | null;
}

/** The `CropMaster` fields the crop screens read (GET /admin/crop-master, `admin.crop_taxonomy.manage`). */
export interface CropMasterRow {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  defaultUnit: string;
  description: string | null;
  isActive: boolean;
  createdByName?: string | null;
  updatedAt: string;
}

/** `Category` (GET /catalog/categories, public). `crop_master.category_id` references the same table. */
export interface CatalogCategory {
  id: string;
  name: string;
  slug: string;
}

/** `StockVerification` (docs/openapi.yaml, BR-107): the fields the Verify tab reads. */
export interface StockVerification {
  id: string;
  warehouseId: string;
  batchId: string;
  batchCode: string;
  cropId: string;
  grade: string;
  systemQtyKg: string;
  countedQtyKg: string;
  varianceKg: string;
  status: string;
  verifiedAt: string;
  adjustmentStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
}

export interface StockVerificationList {
  items: StockVerification[];
  page: number;
  pageSize: number;
  total: number;
}

export interface StockLedgerFilters {
  warehouseId?: string | undefined;
  batchId?: string | undefined;
  /** `txnType` in the spec. */
  txnType?: string | undefined;
  /** UTC (`Z`) instant: the API's strict query refuses anything else. */
  from?: string | undefined;
  /** UTC (`Z`) instant. */
  to?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export interface BatchFilters {
  warehouseId?: string | undefined;
  cropId?: string | undefined;
  grade?: string | undefined;
  status?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export interface AllocationFilters {
  warehouseId?: string | undefined;
  batchId?: string | undefined;
  channel?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

@Injectable({
  providedIn: 'root',
})
export class AdminInventoryService {
  private readonly http = inject(HttpClient);
  private readonly readable = inject(ReadableWarehousesService);

  listStockLedger(filters: StockLedgerFilters = {}): Observable<ListStockLedgerResponse> {
    let params = new HttpParams();
    if (filters.warehouseId) params = params.set('warehouseId', filters.warehouseId);
    if (filters.batchId) params = params.set('batchId', filters.batchId);
    if (filters.txnType) params = params.set('txnType', filters.txnType);
    if (filters.from) params = params.set('from', filters.from);
    if (filters.to) params = params.set('to', filters.to);
    if (filters.cursor) params = params.set('cursor', filters.cursor);
    if (filters.limit) params = params.set('limit', String(filters.limit));

    return this.http.get<ListStockLedgerResponse>('/v1/admin/stock-ledger', { params });
  }

  listBatches(filters: BatchFilters = {}): Observable<ListBatchesResponse> {
    let params = new HttpParams();
    if (filters.warehouseId) params = params.set('warehouseId', filters.warehouseId);
    if (filters.cropId) params = params.set('cropId', filters.cropId);
    if (filters.grade) params = params.set('grade', filters.grade);
    if (filters.status) params = params.set('status', filters.status);
    if (filters.cursor) params = params.set('cursor', filters.cursor);
    if (filters.limit) params = params.set('limit', String(filters.limit));

    return this.http.get<ListBatchesResponse>('/v1/admin/batches', { params });
  }

  getBatch(id: string): Observable<BatchSummary> {
    return this.http.get<BatchSummary>(`/v1/admin/batches/${id}`);
  }

  listAllocations(filters: AllocationFilters = {}): Observable<ListAllocationsResponse> {
    let params = new HttpParams();
    if (filters.warehouseId) params = params.set('warehouseId', filters.warehouseId);
    if (filters.batchId) params = params.set('batchId', filters.batchId);
    if (filters.channel) params = params.set('channel', filters.channel);
    if (filters.cursor) params = params.set('cursor', filters.cursor);
    if (filters.limit) params = params.set('limit', String(filters.limit));

    return this.http.get<ListAllocationsResponse>('/v1/admin/allocations', { params });
  }

  /** `GET /warehouses`, or a Sub Warehouse Admin's own warehouse by id (readable-warehouses.logic.ts). */
  listWarehouses(): Observable<{ items: Warehouse[] }> {
    return this.readable
      .read(() => this.http.get<{ items: Warehouse[] }>('/v1/warehouses').pipe(map((r) => r.items)))
      .pipe(map((items) => ({ items })));
  }

  /** `inventory.batch.view`; figures are confined to the caller's warehouse scope server-side. */
  getOverview(): Observable<InventoryOverview> {
    return this.http.get<InventoryOverview>('/v1/admin/inventory/overview');
  }

  /** `warehouse.own.view`; a Sub Warehouse Admin gets 404 for any warehouse but its own. */
  getWarehouseCapacity(warehouseId: string): Observable<WarehouseCapacity> {
    return this.http.get<WarehouseCapacity>(`/v1/warehouses/${warehouseId}/capacity`);
  }

  /** `transfer.inter_warehouse.view`; reads one row only, for the offset-paged `total`. */
  countTransfers(status: TransferStatus): Observable<{ total: number }> {
    const params = new HttpParams().set('status', status).set('pageSize', '1');
    return this.http.get<{ total: number }>('/v1/warehouse-transfers', { params });
  }

  /**
   * `inventory.stock_ledger.view_own`, spec parameter names (`batchId`, `from`). The ledger has no
   * `cropId` filter, so a crop's history is read one batch at a time (spec gap, see crop-detail).
   */
  listBatchLedger(batchId: string, opts: { from?: string | null; limit?: number } = {}): Observable<{ items: LedgerRow[] }> {
    let params = new HttpParams().set('batchId', batchId);
    if (opts.from) params = params.set('from', opts.from);
    if (opts.limit) params = params.set('limit', String(opts.limit));
    return this.http.get<{ items: LedgerRow[] }>('/v1/admin/stock-ledger', { params });
  }

  /** `admin.crop_taxonomy.manage` only; callers check `can()` first. */
  listCropMaster(): Observable<{ items: CropMasterRow[] }> {
    return this.http.get<{ items: CropMasterRow[] }>('/v1/admin/crop-master');
  }

  /** Public category tree; names the `categoryId` of a crop-master row. */
  listCategories(): Observable<{ items: CatalogCategory[] }> {
    return this.http.get<{ items: CatalogCategory[] }>('/v1/catalog/categories');
  }

  /**
   * `GET /admin/allocation-config` (`allocation.channel_percentage.set`, Super Admin only; BR-148,
   * BR-166). Resolves the most specific of warehouse + crop + grade, falling back to the default.
   */
  getAllocationConfig(dims: { warehouseId?: string | null; cropId?: string | null; grade?: string | null } = {}): Observable<AllocationConfigLike> {
    let params = new HttpParams();
    if (dims.warehouseId) params = params.set('warehouseId', dims.warehouseId);
    if (dims.cropId) params = params.set('cropId', dims.cropId);
    if (dims.grade) params = params.set('grade', dims.grade);
    return this.http.get<AllocationConfigLike>('/v1/admin/allocation-config', { params });
  }

  /**
   * `PATCH /admin/allocation-config` (`allocation.channel_percentage.set`; BR-12, BR-166). The
   * Idempotency-Key is per call: a retried click is a new intent, a replayed request is not.
   */
  updateAllocationConfig(body: AllocationConfigUpdateBody): Observable<AllocationConfigLike> {
    return this.http.patch<AllocationConfigLike>('/v1/admin/allocation-config', body, {
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
  }

  /** `GET /admin/stock-verifications` (`inventory.stock_verification.perform`; BR-107). */
  listStockVerifications(opts: { page?: number; pageSize?: number } = {}): Observable<StockVerificationList> {
    let params = new HttpParams();
    if (opts.page) params = params.set('page', String(opts.page));
    if (opts.pageSize) params = params.set('pageSize', String(opts.pageSize));
    return this.http.get<StockVerificationList>('/v1/admin/stock-verifications', { params });
  }

  getSystemConfig(key: string): Observable<{ key: string; value: number | string | boolean | null }> {
    return this.http.get<{ key: string; value: number | string | boolean | null }>(
      `/v1/admin/config/${key}`,
    );
  }

  exportStockLedgerCsv(items: StockLedgerEntry[]): void {
    const headers = ['ID', 'Batch ID', 'Warehouse ID', 'Movement Type', 'Quantity (kg)', 'Balance After (kg)', 'Remarks', 'Date'];
    const rows = items.map((e) => [
      e.id,
      e.batchId,
      e.warehouseId,
      e.movementType,
      e.qtyDelta,
      e.balanceAfter,
      e.remarks ? `"${e.remarks.replace(/"/g, '""')}"` : '',
      e.createdAt,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stock-ledger-export-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
