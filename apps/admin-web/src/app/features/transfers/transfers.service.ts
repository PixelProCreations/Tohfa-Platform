/**
 * Inter-warehouse transfers — currently served from MOCK DATA (transfers.mock.ts).
 *
 * The method shapes are those an HTTP client of docs/openapi.yaml would have, so reconnecting is a
 * change to this one file:
 * - `list`     → `GET  /warehouse-transfers`       (listWarehouseTransfers, `transfer.inter_warehouse.view`)
 * - `get`      → `GET  /warehouse-transfers/{id}`  (getWarehouseTransfer, `transfer.inter_warehouse.view`)
 * - `create`   → `POST /warehouse-transfers`       (createWarehouseTransfer, `transfer.inter_warehouse.initiate`,
 *                `Idempotency-Key` required, BR-26 / BR-102)
 * - `cancel`   → `POST /warehouse-transfers/{id}/cancel` (cancelWarehouseTransfer, same permission, reason required)
 * - `warehouses` → `GET /warehouses`; `availableKg` → the BR-100 free shelf of the source batches
 *   (`GET /admin/batches?warehouseId=…&cropId=…`).
 *
 * SPEC GAPS between the designs (22–24) and the API — the mock fills them, the API cannot yet:
 * 1. Status: the designs' CREATED / ARRIVED have no API value (API: PENDING_APPROVAL, IN_TRANSIT,
 *    RECEIVED, CANCELLED). CREATED maps to PENDING_APPROVAL; ARRIVED has no equivalent at all.
 * 2. List filters: the API filters by `status`, `warehouseId` (either side) and `direction`; it has no
 *    free-text search, no created-date range, and no separate from/to warehouse pair.
 * 3. KPI counts: no summary endpoint; a client would need one count query per status.
 * 4. Expected arrival: no such field on `WarehouseTransferSummary`.
 * 5. Create body: the API takes `lines[{ batchId, qtyKg }]` (batches, not a product) and free-text
 *    `notes`; there is no structured transfer reason, so the reason is sent as `notes`.
 * 6. Detail: no dispatch reference, transport mode beyond `vehicleNumber`, "missing" or "excess"
 *    quantities (BR-126 has damaged and spoiled), and no timeline/actor history endpoint.
 * 7. Items / products: list items carry no product names (headers only, no lines).
 */
import { Injectable } from '@angular/core';
import { of, throwError, type Observable } from 'rxjs';
import { paginate, parseKgToGrams } from '../inventory/inventory-dashboard.logic';
import {
  addDays,
  countTransfers,
  filterTransfers,
  istTimestamp,
  nextTransferNumber,
  type TransferCounts,
  type TransferDetail,
  type TransferFilter,
  type TransferRow,
} from './transfers.logic';
import {
  MOCK_DEFAULT_DETAIL,
  MOCK_DEFAULT_RANGE,
  MOCK_PRODUCTS,
  MOCK_STOCK,
  MOCK_TRANSFERS,
  MOCK_TRANSIT_DAYS,
  MOCK_WAREHOUSES,
  mockDetailFromRow,
  type MockExtra,
  type MockProduct,
  type MockWarehouse,
} from './transfers.mock';

export type TransferListQuery = TransferFilter & { page: number; pageSize: number };

/** `WarehouseTransferList`'s shape: one page plus the total. */
export type TransferPage = { items: TransferRow[]; page: number; pageSize: number; total: number };

/** The create form's request. The API's `WarehouseTransferCreate` takes batch lines (spec gap 5). */
export type TransferCreate = {
  fromWarehouseId: string;
  toWarehouseId: string;
  productId: string;
  qtyKg: string;
  /** Sent as the API's free-text `notes`. */
  notes: string;
};

@Injectable({ providedIn: 'root' })
export class TransfersService {
  /** The in-memory store: newest first, so a created transfer survives navigation in this session. */
  private rows: TransferRow[] = [...MOCK_TRANSFERS];
  private readonly extras = new Map<string, MockExtra>();
  /** Idempotency-Key → created transfer, so a replayed create returns the original (BR-102 §1). */
  private readonly replays = new Map<string, TransferRow>();

  list(query: TransferListQuery): Observable<TransferPage> {
    const matching = filterTransfers(this.rows, query);
    const last = Math.max(1, Math.ceil(matching.length / query.pageSize));
    const page = Math.min(Math.max(1, query.page), last);
    return of({ items: paginate(matching, page, query.pageSize), page, pageSize: query.pageSize, total: matching.length });
  }

  /** The KPI tiles (spec gap 3). */
  summary(): Observable<TransferCounts> {
    return of(countTransfers(this.rows));
  }

  /** A known id returns that transfer; any other id returns design 24's TR-0002. */
  get(id: string): Observable<TransferDetail> {
    const found = this.rows.find((r) => r.id === id);
    return of(found ? mockDetailFromRow(found, this.extras.get(found.id)) : MOCK_DEFAULT_DETAIL);
  }

  create(body: TransferCreate, idempotencyKey: string): Observable<TransferRow> {
    const replay = this.replays.get(idempotencyKey);
    if (replay) return of(replay);
    const product = MOCK_PRODUCTS.find((p) => p.id === body.productId);
    const from = MOCK_WAREHOUSES.find((w) => w.id === body.fromWarehouseId && w.active);
    const to = MOCK_WAREHOUSES.find((w) => w.id === body.toWarehouseId && w.active);
    const grams = parseKgToGrams(body.qtyKg);
    const available = parseKgToGrams(MOCK_STOCK[body.fromWarehouseId]?.[body.productId] ?? '0') ?? 0;
    // The server's checks (BR-102 §1), repeated so the mock refuses what the API would.
    if (!product || !from || !to || from.id === to.id || grams === null || grams <= 0 || grams > available) {
      return throwError(() => new Error('TRANSFER_REJECTED'));
    }
    const createdAt = istTimestamp(new Date());
    const transferNumber = nextTransferNumber(this.rows.map((r) => r.transferNumber));
    const created: TransferRow = {
      id: transferNumber,
      transferNumber,
      fromWarehouseId: from.id,
      fromWarehouseName: from.name,
      toWarehouseId: to.id,
      toWarehouseName: to.name,
      items: product.name,
      qtyKg: body.qtyKg,
      createdAt,
      expectedArrival: addDays(createdAt.slice(0, 10), MOCK_TRANSIT_DAYS),
      status: 'CREATED',
    };
    this.rows = [created, ...this.rows];
    this.extras.set(created.id, { productName: product.name, grade: product.grade, reason: body.notes });
    this.replays.set(idempotencyKey, created);
    return of(created);
  }

  /** Only a transfer that has not moved stock can be cancelled (BR-102 §6). */
  cancel(id: string): Observable<TransferRow> {
    const found = this.rows.find((r) => r.id === id);
    if (!found || found.status !== 'CREATED') return throwError(() => new Error('INVALID_STATE_TRANSITION'));
    const cancelled: TransferRow = { ...found, status: 'CANCELLED' };
    this.rows = this.rows.map((r) => (r.id === id ? cancelled : r));
    return of(cancelled);
  }

  /** The created-date range the list opens on (`YYYY-MM-DD` bounds). */
  defaultRange(): { dateFrom: string; dateTo: string } {
    return { ...MOCK_DEFAULT_RANGE };
  }

  warehouses(): Observable<readonly MockWarehouse[]> {
    return of(MOCK_WAREHOUSES);
  }

  products(): Observable<readonly MockProduct[]> {
    return of(MOCK_PRODUCTS);
  }

  /** Stock of a product free to transfer from a warehouse, a `Quantity` kg string ('0' when none). */
  availableKg(warehouseId: string, productId: string): Observable<string> {
    return of(MOCK_STOCK[warehouseId]?.[productId] ?? '0');
  }
}
