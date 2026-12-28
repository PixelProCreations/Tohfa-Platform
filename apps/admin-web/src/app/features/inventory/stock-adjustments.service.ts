/**
 * Manual stock adjustments (BR-37), wired to the real API as the Super Admin mobile module does (Dev:
 * apps/mobile/src/roles/admin/api/stockAdjustments.ts). Contract: docs/openapi.yaml on this branch.
 *
 *   GET  /admin/stock-adjustments               inventory.stock_adjustment.create   page, pageSize, status, warehouseId
 *   GET  /admin/stock-adjustments/{id}          inventory.stock_adjustment.create   (404 outside scope, never 403)
 *   POST /admin/stock-adjustments               inventory.stock_adjustment.create   Idempotency-Key
 *   POST /admin/stock-adjustments/{id}/approve  inventory.stock_adjustment.approve  Idempotency-Key, no body
 *   POST /admin/stock-adjustments/{id}/reject   inventory.stock_adjustment.approve  {reason}; the spec asks no key
 *
 * Warehouses and batches come from AdminInventoryService (GET /warehouses or
 * /warehouses/{id}, GET /admin/batches).
 *
 * Auth headers and problem+json -> ApiError come from auth.interceptor.
 */
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, expand, map, reduce, take, type Observable } from 'rxjs';
import { AdminInventoryService } from './inventory.service';
import {
  adjustmentListParams,
  cropNamesOf,
  toAdjustmentBatchOption,
  type AdjustmentBatchOption,
  type AdjustmentFilter,
  type StockAdjustmentCreateBody,
  type StockAdjustmentDto,
  type StockAdjustmentPageDto,
} from './stock-adjustments.logic';

const BASE = '/v1/admin/stock-adjustments';
/** Batches per page (the spec's LimitParam maximum). */
const BATCH_PAGE_LIMIT = 100;
/** Stops a very long walk for crop names; crops past it show their grade only. */
const BATCH_WALK_MAX_PAGES = 20;

export type AdjustmentBatchPage = { items: AdjustmentBatchOption[]; nextCursor: string | null };

@Injectable({ providedIn: 'root' })
export class StockAdjustmentsService {
  private readonly http = inject(HttpClient);
  private readonly inventory = inject(AdminInventoryService);

  list(filter: AdjustmentFilter, page: number, pageSize: number): Observable<StockAdjustmentPageDto> {
    const params = new HttpParams({ fromObject: adjustmentListParams(filter, page, pageSize) });
    return this.http.get<StockAdjustmentPageDto>(BASE, { params });
  }

  get(id: string): Observable<StockAdjustmentDto> {
    return this.http.get<StockAdjustmentDto>(`${BASE}/${encodeURIComponent(id)}`);
  }

  create(body: StockAdjustmentCreateBody, idempotencyKey: string): Observable<StockAdjustmentDto> {
    return this.http.post<StockAdjustmentDto>(BASE, body, { headers: key(idempotencyKey) });
  }

  approve(id: string, idempotencyKey: string): Observable<StockAdjustmentDto> {
    return this.http.post<StockAdjustmentDto>(`${BASE}/${encodeURIComponent(id)}/approve`, null, { headers: key(idempotencyKey) });
  }

  reject(id: string, reason: string): Observable<StockAdjustmentDto> {
    return this.http.post<StockAdjustmentDto>(`${BASE}/${encodeURIComponent(id)}/reject`, { reason });
  }

  /** Every warehouse, or a Sub Warehouse Admin's own (`warehouse.all.view` / `warehouse.own.view`). */
  warehouses(): Observable<readonly { id: string; name: string }[]> {
    return this.inventory.listWarehouses().pipe(map((r) => r.items.map((w) => ({ id: w.id, name: w.name }))));
  }

  /** `inventory.batch.view`: one page of ACTIVE batches, for the request form. '' is the whole scope. */
  activeBatches(warehouseId: string, cursor: string | null): Observable<AdjustmentBatchPage> {
    return this.inventory
      .listBatches({ warehouseId, status: 'ACTIVE', limit: BATCH_PAGE_LIMIT, cursor: cursor ?? undefined })
      .pipe(map((r) => ({ items: r.items.map(toAdjustmentBatchOption), nextCursor: r.page.hasMore ? r.page.nextCursor : null })));
  }

  /** `inventory.batch.view`: one batch by id, whatever its status (404 outside scope). */
  batchOption(id: string): Observable<AdjustmentBatchOption> {
    return this.inventory.getBatch(id).pipe(map(toAdjustmentBatchOption));
  }

  /** `inventory.batch.view`: cropId -> name over every batch in scope (any status, as an adjusted batch may be depleted). */
  cropNames(): Observable<ReadonlyMap<string, string>> {
    const page = (cursor?: string) => this.inventory.listBatches({ limit: BATCH_PAGE_LIMIT, cursor });
    return page().pipe(
      expand((r) => (r.page.hasMore && r.page.nextCursor !== null ? page(r.page.nextCursor) : EMPTY)),
      take(BATCH_WALK_MAX_PAGES),
      reduce((names, r) => new Map([...names, ...cropNamesOf(r.items)]), new Map<string, string>()),
    );
  }

  /** `inventory.batch.view`: the crop name of one batch, for the detail page. */
  cropNamesOfBatch(batchId: string): Observable<ReadonlyMap<string, string>> {
    return this.inventory.getBatch(batchId).pipe(map((b) => cropNamesOf([b])));
  }
}

function key(idempotencyKey: string): HttpHeaders {
  return new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
}
