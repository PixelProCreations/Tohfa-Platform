/**
 * Purchase & Sales Orders API, wired as the Super Admin mobile module does (Dev:
 * apps/mobile/src/roles/admin/api/{purchaseOrders,orders,invoices,payouts}.ts). Every path is in
 * docs/openapi.yaml:
 *
 *   GET  /admin/purchase-orders        cursor, limit, status, warehouseId, q, from, to   purchase.order.view
 *   GET  /admin/purchase-orders/{id}                                                     purchase.order.view
 *   GET  /admin/orders                 cursor, limit, status, warehouseId, channel, deliveryDate, q   order.list.view_all
 *   GET  /admin/orders/summary   total, byStatus (BR-163)                                order.list.view_all
 *   GET  /admin/orders/{id}                                                              order.list.view_all
 *   GET  /admin/orders/{id}/stock-check                                                  order.list.view_all
 *   POST /admin/orders/{id}/pack | dispatch | verify-otp | cancel | issues | assign-warehouse   one
 *        code each (purchase-sales-actions.logic.ts); Idempotency-Key on every one (BR-118)
 *   GET  /invoices/{id}/download?redirect=true   signed PDF link (NOT under /admin)      invoice.view_own
 *   POST /admin/payouts/{id}/reject    {reason}  Idempotency-Key                         payout.reject (BR-228)
 *   POST /admin/payouts/{id}/intimate  {note?}   no key (mobile sends none)              payout.farmer.initiate (BR-229)
 *
 * The payout writes exist for completeness: mobile keeps them disabled because the purchase-order
 * detail carries no payout id. Do not wire a button until the API supplies one.
 *
 * Auth headers and problem+json -> ApiError come from auth.interceptor. Mapping lives in
 * purchase-sales.logic.ts so it is unit-tested without Angular.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import type { CursorPage } from '../approvals/approvals.logic';
import {
  parseCursorPage,
  purchaseOrderQueryParams,
  rejectPayoutBody,
  intimatePayoutBody,
  salesOrderQueryParams,
  toPurchaseOrderDetail,
  toPurchaseOrderRow,
  toSalesOrderDetail,
  toSalesOrderRow,
  type AdminOrderDetailDto,
  type OrderSummaryDto,
  type PageRequest,
  type PurchaseOrderDetail,
  type PurchaseOrderDetailDto,
  type PurchaseOrderFilters,
  type PurchaseOrderListItemDto,
  type PurchaseOrderRow,
  type SalesOrderDetail,
  type SalesOrderFilters,
  type SalesOrderRow,
} from './purchase-sales.logic';
import {
  parseStockCheck,
  type AssignWarehouseBody,
  type CancelOrderBody,
  type OrderIssueBody,
  type OrderIssueResponse,
  type PackOrderBody,
  type StockCheckView,
  type VerifyOtpBody,
} from './purchase-sales-actions.logic';
import { parseOrderSummary, type OrderSummaryCounts } from './purchase-sales-view.logic';

const PO_BASE = '/v1/admin/purchase-orders';
const ORDER_BASE = '/v1/admin/orders';
const INVOICE_BASE = '/v1/invoices';
const PAYOUT_BASE = '/v1/admin/payouts';

function toParams(record: Record<string, string>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(record)) p = p.set(k, v);
  return p;
}

function mapPage<D, V>(body: unknown, mapper: (dto: D) => V, what: string): CursorPage<V> {
  const page = parseCursorPage<D>(body);
  if (page === undefined) throw new Error(`Malformed ${what} response`);
  return { items: page.items.map(mapper), page: page.page };
}

@Injectable({ providedIn: 'root' })
export class PurchaseSalesService {
  private readonly http = inject(HttpClient);

  listPurchaseOrders(filters: PurchaseOrderFilters = {}, page: PageRequest = {}): Observable<CursorPage<PurchaseOrderRow>> {
    return this.http
      .get<unknown>(PO_BASE, { params: toParams(purchaseOrderQueryParams(filters, page)) })
      .pipe(map((body) => mapPage<PurchaseOrderListItemDto, PurchaseOrderRow>(body, toPurchaseOrderRow, 'purchase order list')));
  }

  getPurchaseOrder(id: string): Observable<PurchaseOrderDetail> {
    return this.http.get<PurchaseOrderDetailDto>(`${PO_BASE}/${encodeURIComponent(id)}`).pipe(map(toPurchaseOrderDetail));
  }

  listSalesOrders(filters: SalesOrderFilters = {}, page: PageRequest = {}): Observable<CursorPage<SalesOrderRow>> {
    return this.http
      .get<unknown>(ORDER_BASE, { params: toParams(salesOrderQueryParams(filters, page)) })
      .pipe(map((body) => mapPage<OrderSummaryDto, SalesOrderRow>(body, toSalesOrderRow, 'sales order list')));
  }

  /** Real counts for the Sales figures; the cursor lists carry no total. */
  salesOrderSummary(): Observable<OrderSummaryCounts> {
    return this.http.get<unknown>(`${ORDER_BASE}/summary`).pipe(
      map((body) => {
        const counts = parseOrderSummary(body);
        if (counts === undefined) throw new Error('Malformed sales order summary response');
        return counts;
      }),
    );
  }

  getSalesOrder(id: string): Observable<SalesOrderDetail> {
    return this.http.get<AdminOrderDetailDto>(`${ORDER_BASE}/${encodeURIComponent(id)}`).pipe(map(toSalesOrderDetail));
  }

  getStockCheck(orderId: string): Observable<StockCheckView> {
    return this.http.get<unknown>(`${ORDER_BASE}/${encodeURIComponent(orderId)}/stock-check`).pipe(
      map((body) => {
        const view = parseStockCheck(body);
        if (view === undefined) throw new Error('Malformed stock check response');
        return view;
      }),
    );
  }

  /**
   * One pipeline write. The caller makes the key once per attempt and reuses it on a retry: the
   * server refuses a missing key (422) and one reused with another body (409). The order-shaped
   * answers are not mapped, since the caller re-reads the order.
   */
  private orderWrite<T>(orderId: string, action: string, body: unknown, idempotencyKey: string): Observable<T> {
    if (idempotencyKey.trim() === '') throw new Error('An order write must carry an Idempotency-Key');
    return this.http.post<T>(`${ORDER_BASE}/${encodeURIComponent(orderId)}/${action}`, body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  packOrder(orderId: string, body: PackOrderBody, idempotencyKey: string): Observable<unknown> {
    return this.orderWrite(orderId, 'pack', body, idempotencyKey);
  }

  /** PACKED -> READY_FOR_PICKUP for a pickup order. Delivery dispatch is not offered (BR-21). */
  markReadyForPickup(orderId: string, idempotencyKey: string): Observable<unknown> {
    return this.orderWrite(orderId, 'dispatch', {}, idempotencyKey);
  }

  verifyPickupOtp(orderId: string, body: VerifyOtpBody, idempotencyKey: string): Observable<unknown> {
    return this.orderWrite(orderId, 'verify-otp', body, idempotencyKey);
  }

  cancelOrder(orderId: string, body: CancelOrderBody, idempotencyKey: string): Observable<unknown> {
    return this.orderWrite(orderId, 'cancel', body, idempotencyKey);
  }

  createIssue(orderId: string, body: OrderIssueBody, idempotencyKey: string): Observable<OrderIssueResponse> {
    return this.orderWrite(orderId, 'issues', body, idempotencyKey);
  }

  assignWarehouse(orderId: string, body: AssignWarehouseBody, idempotencyKey: string): Observable<unknown> {
    return this.orderWrite(orderId, 'assign-warehouse', body, idempotencyKey);
  }

  /**
   * The short-lived signed PDF URL (mobile getInvoiceDownloadUrl). The API answers 302 to the
   * signed link; the browser follows it and `response.url` is the final address. The PDF body is
   * fetched as a blob and discarded, so prefer opening the returned URL in a new tab.
   */
  invoiceDownloadUrl(invoiceId: string): Observable<string> {
    const url = `${INVOICE_BASE}/${encodeURIComponent(invoiceId)}/download`;
    return this.http
      .get(url, { params: { redirect: 'true' }, observe: 'response', responseType: 'blob' })
      .pipe(
        map((res) => {
          const finalUrl = res.url;
          if (finalUrl === null || finalUrl === '' || finalUrl.includes(`${url}?redirect=true`)) {
            throw new Error('Invoice link unavailable');
          }
          return finalUrl;
        }),
      );
  }

  /** Money-moving (BR-228): one Idempotency-Key per attempt, reused on retry of the same body. */
  rejectPayout(payoutId: string, reason: string, idempotencyKey: string): Observable<unknown> {
    if (idempotencyKey.trim() === '') throw new Error('A payout rejection must carry an Idempotency-Key');
    return this.http.post<unknown>(`${PAYOUT_BASE}/${encodeURIComponent(payoutId)}/reject`, rejectPayoutBody(reason), {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  intimatePayout(payoutId: string, note?: string): Observable<unknown> {
    return this.http.post<unknown>(`${PAYOUT_BASE}/${encodeURIComponent(payoutId)}/intimate`, intimatePayoutBody(note));
  }
}
