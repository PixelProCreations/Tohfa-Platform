/**
 * Returns, RMA & Refunds — currently served from MOCK DATA (returns.mock.ts); no HttpClient.
 *
 * The method shapes are those an HTTP client of docs/openapi.yaml would have, so reconnecting is a
 * change to this one file:
 * - `list`    → `GET  /admin/returns`              (listReturnRequests, `rma.request.process`, BR-154)
 * - `summary` → `GET  /admin/returns/summary`      (getReturnsSummary, `rma.request.process`)
 * - `get`     → `GET  /admin/returns/{id}`         (getReturnRequest, `rma.request.process`, BR-155)
 * - `decide`  → `POST /admin/returns/{id}/approve` | `/reject` (`rma.refund.approve`, BR-61;
 *               reject needs a `reason`, which design 34 does not collect — spec gap 3)
 *
 * SPEC GAPS between designs 34/35 and the API — the mock fills them, the API cannot yet:
 * 1. Status: the design's Pending Review / Approved · Refunded / Processing have no API value
 *    (API: PENDING, INSPECTED, APPROVED, REJECTED, REFUND_PENDING_BANK, REFUNDED).
 * 2. BR-61 allows approve only from INSPECTED; design 34 approves straight from "Under Review"
 *    (whose own timeline still says "Inspection Pending"). The mock follows the design.
 * 3. The reject endpoint requires a reason; design 34 has none, so the mock sends none.
 * 4. List filters: the API takes `q`, `status`, `warehouseId` (BR-154); there is no sales-channel
 *    filter, and the date range is only on the summary. Rows carry no channel, product or qty.
 * 5. The summary's buckets (pending, underReview, approved, refundPending) do not include the
 *    design's "Refunded ₹" amount or a rejected count.
 */
import { Injectable } from '@angular/core';
import { of, throwError, type Observable } from 'rxjs';
import { clampPage, paginate } from '../invoices/invoices.logic';
import {
  decideDetail,
  decideReturn,
  detailFromRow,
  filterReturns,
  returnKpis,
  returnMonths,
  type ReturnDecision,
  type ReturnDetail,
  type ReturnFilter,
  type ReturnKpis,
  type ReturnRow,
} from './returns.logic';
import { MOCK_DEFAULT_RETURN_DETAIL, MOCK_RETURNS, MOCK_RETURN_WAREHOUSES, mockExtras, type MockWarehouse } from './returns.mock';

export type ReturnListQuery = ReturnFilter & { page: number; pageSize: number };
export type ReturnPage = { items: ReturnRow[]; page: number; pageSize: number; total: number };

/** `YYYY-MM-DDTHH:mm` in Asia/Kolkata. */
function istNow(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16);
}

@Injectable({ providedIn: 'root' })
export class ReturnsService {
  /** The in-memory store, so a decision survives navigation within the session. */
  private rows: ReturnRow[] = [...MOCK_RETURNS];
  /** Details that have been decided (their timeline carries the decision time). */
  private readonly decided = new Map<string, ReturnDetail>();

  list(query: ReturnListQuery): Observable<ReturnPage> {
    const matching = filterReturns(this.rows, query);
    const page = clampPage(matching.length, query.page, query.pageSize);
    return of({ items: paginate(matching, page, query.pageSize), page, pageSize: query.pageSize, total: matching.length });
  }

  summary(): Observable<ReturnKpis> {
    return of(returnKpis(this.rows));
  }

  months(): Observable<string[]> {
    return of(returnMonths(this.rows));
  }

  warehouses(): Observable<readonly MockWarehouse[]> {
    return of(MOCK_RETURN_WAREHOUSES);
  }

  /** A list id shows that return; any other id shows design 34's RMA-2026-00125. */
  get(id: string): Observable<ReturnDetail> {
    return of(this.detail(id));
  }

  decide(id: string, decision: ReturnDecision): Observable<ReturnDetail> {
    const current = this.detail(id);
    let next: ReturnDetail;
    try {
      next = decideDetail(current, decision, istNow());
    } catch (e) {
      return throwError(() => e);
    }
    this.decided.set(next.rmaId, next);
    this.rows = this.rows.map((r) => (r.id === next.rmaId ? { ...r, status: decideReturn(r.status, decision) } : r));
    return of(next);
  }

  private detail(id: string): ReturnDetail {
    const row = this.rows.find((r) => r.id === id);
    const key = row ? row.id : MOCK_DEFAULT_RETURN_DETAIL.rmaId;
    return this.decided.get(key) ?? (row ? detailFromRow(row, mockExtras(row)) : MOCK_DEFAULT_RETURN_DETAIL);
  }
}
