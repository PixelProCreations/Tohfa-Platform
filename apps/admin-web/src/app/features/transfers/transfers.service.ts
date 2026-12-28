/**
 * Inter-warehouse transfers, wired to the real API as the Super Admin mobile module does (Dev:
 * apps/mobile/src/roles/admin/api/transfers.ts). Contract: docs/openapi.yaml /warehouse-transfers
 * (BR-102, BR-126) on this branch.
 *
 *   GET  /warehouse-transfers               transfer.inter_warehouse.view      page, pageSize, status, warehouseId, direction
 *   GET  /warehouse-transfers/{id}          transfer.inter_warehouse.view      (404 outside scope, never 403)
 *   POST /warehouse-transfers               transfer.inter_warehouse.initiate  Idempotency-Key (BR-26)
 *   POST /warehouse-transfers/{id}/approve  transfer.high_value.approve        Idempotency-Key, no body
 *   POST /warehouse-transfers/{id}/receive  transfer.inter_warehouse.receive   Idempotency-Key
 *   POST /warehouse-transfers/{id}/cancel   transfer.inter_warehouse.initiate  {reason}; the spec asks no key
 *
 * There is no dispatch endpoint: create dispatches below the high-value threshold, approve above it.
 * Warehouses and source batches come from AdminInventoryService (GET /warehouses, GET /admin/batches).
 *
 * Auth headers and problem+json -> ApiError come from auth.interceptor.
 */
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { AdminInventoryService } from '../inventory/inventory.service';
import {
  type BatchOption,
  type CreateBody,
  type ReceiveBody,
  type TransferDto,
  type TransferFilter,
  type TransferPageDto,
  type TransferStatus,
  listQueryParams,
  toBatchOptions,
} from './transfers.logic';

const BASE = '/v1/warehouse-transfers';

/** A warehouse as the pickers need it (`isActive` per the Warehouse schema; absent means usable). */
export type WarehouseOption = { id: string; name: string; active: boolean };

@Injectable({ providedIn: 'root' })
export class TransfersService {
  private readonly http = inject(HttpClient);
  private readonly inventory = inject(AdminInventoryService);

  list(filter: TransferFilter, page: number, pageSize: number): Observable<TransferPageDto> {
    const params = new HttpParams({ fromObject: listQueryParams(filter, page, pageSize) });
    return this.http.get<TransferPageDto>(BASE, { params });
  }

  /** The KPI tiles: no summary endpoint, so one 1-row read per status gives the offset `total`. */
  countByStatus(status: TransferStatus | ''): Observable<number> {
    let params = new HttpParams().set('pageSize', '1');
    if (status !== '') params = params.set('status', status);
    return this.http.get<{ total: number }>(BASE, { params }).pipe(map((r) => r.total));
  }

  get(id: string): Observable<TransferDto> {
    return this.http.get<TransferDto>(`${BASE}/${encodeURIComponent(id)}`);
  }

  create(body: CreateBody, idempotencyKey: string): Observable<TransferDto> {
    return this.http.post<TransferDto>(BASE, body, { headers: key(idempotencyKey) });
  }

  approve(id: string, idempotencyKey: string): Observable<TransferDto> {
    return this.http.post<TransferDto>(`${BASE}/${encodeURIComponent(id)}/approve`, null, { headers: key(idempotencyKey) });
  }

  receive(id: string, body: ReceiveBody, idempotencyKey: string): Observable<TransferDto> {
    return this.http.post<TransferDto>(`${BASE}/${encodeURIComponent(id)}/receive`, body, { headers: key(idempotencyKey) });
  }

  cancel(id: string, reason: string): Observable<TransferDto> {
    return this.http.post<TransferDto>(`${BASE}/${encodeURIComponent(id)}/cancel`, { reason });
  }

  /** Every warehouse, or only a Sub Warehouse Admin's own; callers use a generic name for the others. */
  warehouses(): Observable<readonly WarehouseOption[]> {
    return this.inventory.listWarehouses().pipe(
      map((r) =>
        r.items.map((w) => ({ id: w.id, name: w.name, active: (w as { isActive?: boolean }).isActive !== false })),
      ),
    );
  }

  /** `inventory.batch.view`: the ACTIVE batches of a warehouse with stock on the shelf (first 100). */
  sourceBatches(warehouseId: string): Observable<BatchOption[]> {
    return this.inventory
      .listBatches({ warehouseId, status: 'ACTIVE', limit: 100 })
      .pipe(map((r) => toBatchOptions(r.items)));
  }
}

function key(idempotencyKey: string): HttpHeaders {
  return new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
}
