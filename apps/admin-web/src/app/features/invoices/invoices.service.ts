/**
 * Invoices & GST Billing — currently served from MOCK DATA (invoices.mock.ts); no HttpClient.
 *
 * The method shapes are those an HTTP client of docs/openapi.yaml would have, so reconnecting is a
 * change to this one file:
 * - `list`     → `GET /invoices`              (listInvoices, `invoice.view_own`)
 * - `summary`  → `GET /invoices/summary`      (summarizeInvoices, `invoice.view_own`)
 * - `get`      → `GET /invoices/{id}`         (getInvoice, `invoice.view_own`, BR-128 buyer + GSTIN)
 * - `download` → `GET /invoices/{id}/download` (downloadInvoice; the API returns a PDF, the mock builds a CSV)
 * - `issue` / `cancel` → no endpoint yet (see spec gap 4).
 *
 * SPEC GAPS between design 33 and the API — the mock fills them, the API cannot yet:
 * 1. Status: the design's Issued / Draft / Cancelled; `InvoiceSummary.byStatus` uses `InvoiceStatus`
 *    and there is no Draft invoice concept in the API (invoices are issued by the sale, BR-87).
 * 2. List filters: the API filters by `type`, `fromDate`, `toDate` only — no free-text search, no
 *    status, no sales channel and no customer type; rows carry no sales-order number, channel or
 *    customer type.
 * 3. "Total Invoice Value": the API's `totalAmount` covers every status, cancelled included; the
 *    design's tile is read here as issued + draft only (a client would sum `byStatus`).
 * 4. Cancel with reason, issue-a-draft and the per-invoice history timeline have no endpoint.
 * 5. GST invoices for B2B / Horeca are out of Track 1 (BR-15), and BR-98's
 *    `retail_gst_rate_percent` defaults to 0 while the design shows 18%; the rate is mock config.
 */
import { Injectable } from '@angular/core';
import { of, throwError, type Observable } from 'rxjs';
import {
  cancelInvoice,
  clampPage,
  filterInvoices,
  invoiceFile,
  invoiceKpis,
  issueInvoice,
  monthOptions,
  nextInvoiceNumber,
  paginate,
  type InvoiceFilter,
  type InvoiceKpis,
  type InvoiceRow,
} from './invoices.logic';
import { MOCK_GST_RATE_PERCENT, MOCK_HOME_STATE_CODE, MOCK_INVOICES, MOCK_INVOICE_YEAR } from './invoices.mock';
import { INVOICES_STRINGS as S } from './invoices.strings';

export type InvoiceListQuery = InvoiceFilter & { page: number; pageSize: number };
export type InvoicePage = { items: InvoiceRow[]; page: number; pageSize: number; total: number };

/** `YYYY-MM-DDTHH:mm` in Asia/Kolkata. */
function istNow(): string {
  const ist = new Date(Date.now() + 330 * 60_000);
  return ist.toISOString().slice(0, 16);
}

@Injectable({ providedIn: 'root' })
export class InvoicesService {
  /** The in-memory store, so an issue/cancel survives navigation within the session. */
  private rows: InvoiceRow[] = [...MOCK_INVOICES];

  /** GST rate (`system_config`) and seller state, which the screen needs for headers and the split. */
  readonly gstRatePercent = MOCK_GST_RATE_PERCENT;
  readonly homeStateCode = MOCK_HOME_STATE_CODE;

  list(query: InvoiceListQuery): Observable<InvoicePage> {
    const matching = filterInvoices(this.rows, query);
    const page = clampPage(matching.length, query.page, query.pageSize);
    return of({ items: paginate(matching, page, query.pageSize), page, pageSize: query.pageSize, total: matching.length });
  }

  summary(): Observable<InvoiceKpis> {
    return of(invoiceKpis(this.rows));
  }

  months(): Observable<string[]> {
    return of(monthOptions(this.rows));
  }

  get(id: string): Observable<InvoiceRow> {
    const found = this.rows.find((r) => r.id === id);
    return found ? of(found) : throwError(() => new Error('NOT_FOUND'));
  }

  /** The file body and name; the component hands it to the browser. */
  download(id: string): Observable<{ fileName: string; body: string }> {
    const found = this.rows.find((r) => r.id === id);
    if (!found) return throwError(() => new Error('NOT_FOUND'));
    return of({
      fileName: S.fileName(found.invoiceNumber ?? `${S.DRAFT_ID}-${found.salesOrder}`),
      body: invoiceFile(found, MOCK_GST_RATE_PERCENT, MOCK_HOME_STATE_CODE, S.SELLER, S.FILE),
    });
  }

  issue(id: string): Observable<InvoiceRow> {
    return this.replace(id, (row) =>
      issueInvoice(row, nextInvoiceNumber(this.rows.map((r) => r.invoiceNumber), MOCK_INVOICE_YEAR), istNow()),
    );
  }

  cancel(id: string, reason: string): Observable<InvoiceRow> {
    return this.replace(id, (row) => cancelInvoice(row, reason, istNow()));
  }

  private replace(id: string, change: (row: InvoiceRow) => InvoiceRow): Observable<InvoiceRow> {
    const found = this.rows.find((r) => r.id === id);
    if (!found) return throwError(() => new Error('NOT_FOUND'));
    let next: InvoiceRow;
    try {
      next = change(found);
    } catch (e) {
      return throwError(() => e);
    }
    this.rows = this.rows.map((r) => (r.id === id ? next : r));
    return of(next);
  }
}
