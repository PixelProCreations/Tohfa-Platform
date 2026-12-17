/**
 * Invoices as the warehouse admin reads them (docs/openapi.yaml tag
 * "Payouts & Invoices"):
 *   GET /invoices                  invoice.view_own (BR-16, BR-30, BR-36)
 *   GET /invoices/summary          invoice.view_own (BR-30, BR-36)
 *   GET /invoices/{id}             invoice.view_own (BR-16, BR-30, BR-36)
 *   GET /invoices/{id}/download    invoice.view_own (BR-16, BR-30, BR-36)
 *   POST /admin/invoices           invoice.create (Idempotency-Key required, CLAUDE.md 2.4)
 *
 * Scope is the server's: a Sub Warehouse Admin (`own`) sees the invoices of
 * orders placed at its assigned warehouse, the Main Warehouse Admin (`all`)
 * every invoice. The detail and the download answer for exactly the invoices
 * the list returns, and 404 (never 403) for any other id (BR-36). No invoice
 * route takes a warehouseId, so this module never sends one (BR-30).
 *
 * The one write is createInvoice (POST /admin/invoices): from an existing order
 * (`orderId`, the server reads the order's lines) or from explicit lines. A
 * sale or order still issues its own invoice when it completes; this route is
 * for the case where it has none.
 *
 * The download: the PDF route needs the bearer token, and a PDF viewer opened
 * through Linking never sends it. So getInvoiceDownloadUrl asks for
 * `redirect=true` itself, lets fetch follow the 302, and returns the signed
 * URL it landed on (valid 5 minutes, needs no token). The PDF body is dropped
 * unread. Same pattern as the farmer audit report (roles/farmer/api/audits.ts),
 * which the cross-role guard does not let this module import.
 *
 * Money stays as the API's decimal string (`Money`) and a line quantity as the
 * API sends it; the billing mappers turn them into integer paise and grams.
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import type { GenericProblemCode, Money, Problem } from '@tohfa/shared-types';
import { ApiError, NetworkError, getAccessToken, readDocumentContentType, refreshAuthTokens, resolveUrl } from '../../../shell/api/client';
import type { Page } from '../../../shell/api/pagination';
import { ADMIN_REQUEST_TIMEOUT_MS, adminGet, adminPost } from './http';

/** docs/openapi.yaml InvoiceType. */
export type InvoiceType = 'SALE_RETAIL' | 'SALE_B2B' | 'PURCHASE_FARMER' | 'PAYOUT' | 'SUBSCRIPTION';

/** docs/openapi.yaml Invoice.status. */
export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'CANCELLED' | 'CREDIT_NOTED';

/** docs/openapi.yaml Invoice: one row of the list (no customer, farm or warehouse field). */
export interface InvoiceDto {
  id: string;
  invoiceNumber: string;
  invoiceType: InvoiceType;
  orderId?: string | null;
  purchaseOrderId?: string | null;
  /** A calendar date, `YYYY-MM-DD`. */
  issueDate: string;
  taxableAmount?: Money;
  totalAmount: Money;
  /** True only for B2B and Horeca (BR-15). */
  gstApplicable?: boolean;
  status: InvoiceStatus;
  pdfUrl?: string | null;
}

/**
 * docs/openapi.yaml InvoiceListItem: one row of GET /invoices. BR-314: the
 * buyer (the BR-128 rule, a name only, never a mobile) and the number of the
 * order the invoice names, read by the server in the same query; null on a
 * farmer-side invoice. Optional so an older server still parses.
 */
export interface InvoiceListItemDto extends InvoiceDto {
  buyerName?: string | null;
  orderNumber?: string | null;
}

/** docs/openapi.yaml InvoiceAdminContext (BR-314): what an admin reader gets on the detail. */
export interface InvoiceAdminContextDto {
  /** When the invoice was generated (ISO instant). */
  createdAt: string;
  /** SYSTEM (checkout, the buyer's own action, no issuer) or STAFF with the staff name; null when it cannot be told. */
  generatedBy: { source: 'SYSTEM' | 'STAFF'; staffName: string | null } | null;
  /** The invoice customer's code; null for a walk-in or farmer-side invoice. Never a mobile (BR-92). */
  customerCode: string | null;
  /** The order the invoice names; null when it names none. */
  order: {
    orderNumber: string;
    channel: 'ONLINE' | 'MARKET' | 'HORECA' | 'B2B' | 'DIRECT';
    warehouseId: string;
    warehouseName: string;
    paymentStatus: 'PENDING' | 'PAID' | 'PARTIALLY_PAID' | 'REFUNDED' | 'FAILED';
    paymentMethod: 'WALLET' | 'UPI' | 'CARD' | 'NETBANKING' | 'CASH';
    discount: Money;
    /** When the order was placed (ISO instant): the "linked to order" time. */
    placedAt: string;
  } | null;
}

/** One line of docs/openapi.yaml InvoiceDetail.lines. */
export interface InvoiceLineDto {
  description: string;
  hsnCode: string | null;
  /** Unit of `qty` ('kg' for produce); null for a fee line or an invoice issued before it was stored. */
  unit?: string | null;
  /**
   * docs/openapi.yaml types this as `Quantity` (a kg string). The server sends
   * `parseFloat(qty)`, a JSON number, today (spec gap); the mapper reads either
   * through its text.
   */
  qty: string;
  unitPrice: Money;
  gstRate: number;
  taxable: Money;
  tax: Money;
  total: Money;
}

/** docs/openapi.yaml InvoiceDetail. */
export interface InvoiceDetailDto extends InvoiceDto {
  /**
   * BR-128: the invoice's buyer as the server reads it live (the customer's
   * name, else the walk-in name on its order); null on a farmer purchase or
   * payout invoice. A name only, never a mobile (BR-92).
   */
  buyerName?: string | null;
  /** BR-128: the buyer's GSTIN exactly as stored; null when none is, as for a walk-in and a farmer-side invoice. */
  buyerGstin?: string | null;
  placeOfSupply?: string | null;
  cgst?: Money;
  sgst?: Money;
  igst?: Money;
  gstInclusive?: boolean;
  lines: InvoiceLineDto[];
  /**
   * BR-314: the admin block. The SERVER decides who gets it (admin readers
   * only; null for a customer or farmer reading their own invoice).
   */
  adminContext?: InvoiceAdminContextDto | null;
}

export interface ListInvoicesParams {
  cursor?: string | undefined;
  limit?: number | undefined;
  type?: InvoiceType | undefined;
  /** Issue date from, `YYYY-MM-DD`, inclusive. */
  fromDate?: string | undefined;
  /** Issue date to, `YYYY-MM-DD`, inclusive. */
  toDate?: string | undefined;
}

/** One bucket of docs/openapi.yaml InvoiceSummary.byStatus. */
export interface InvoiceStatusBucketDto {
  status: InvoiceStatus;
  count: number;
  totalAmount: Money;
}

/** One bucket of docs/openapi.yaml InvoiceSummary.byType. */
export interface InvoiceTypeBucketDto {
  type: InvoiceType;
  count: number;
  totalAmount: Money;
}

/**
 * docs/openapi.yaml InvoiceSummary: counts and totals over exactly the
 * invoices GET /invoices returns the same caller for the same filters. A
 * scope that reaches no invoice gets every count 0, never a 403 (BR-30,
 * BR-36), so the figure never reveals another warehouse's rows.
 */
export interface InvoiceSummaryDto {
  count: number;
  totalAmount: Money;
  byStatus: InvoiceStatusBucketDto[];
  byType: InvoiceTypeBucketDto[];
}

/** The summary route takes the list's filters, without paging. */
export type InvoiceSummaryParams = Omit<ListInvoicesParams, 'cursor' | 'limit'>;

/**
 * docs/openapi.yaml createAdminInvoice request body. The server rejects an
 * unknown key and requires either `orderId` or at least one line.
 */
export interface CreateInvoiceBody {
  /** Defaults to SALE_RETAIL on the server. */
  invoiceType?: InvoiceType | undefined;
  customerId?: string | undefined;
  farmerId?: string | undefined;
  /** An order uuid; with no `lines`, the invoice is built from the order's own items. */
  orderId?: string | undefined;
  purchaseOrderId?: string | undefined;
  billTo?: string | undefined;
  placeOfSupply?: string | undefined;
  gstInclusive?: boolean | undefined;
  lines?:
    | Array<{
        description: string;
        hsnCode?: string | undefined;
        /** The server's schema is a JSON number here (not the kg string the read side returns). */
        qty: number;
        /** Money: a decimal string with at most two decimals. */
        unitPrice: Money;
        gstRate?: number | undefined;
      }>
    | undefined;
}

/** Every problem code the invoice routes document (401, 403, 404, 422 on a bad query, 500). */
export const ERROR_CODES: readonly GenericProblemCode[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'INTERNAL',
];

function invoicePath(id: string): string {
  return `/invoices/${encodeURIComponent(id)}`;
}

/** The caller's invoices, newest first. Only the spec's filters are sent (never a warehouse). */
export function listInvoices(params: ListInvoicesParams = {}, signal?: AbortSignal): Promise<Page<InvoiceListItemDto>> {
  return adminGet<Page<InvoiceListItemDto>>(
    '/invoices',
    {
      cursor: params.cursor,
      limit: params.limit,
      type: params.type,
      fromDate: params.fromDate,
      toDate: params.toDate,
    },
    signal,
  );
}

/** The KPI figures over the caller's visible invoices (docs/openapi.yaml summarizeInvoices). */
export function getInvoiceSummary(params: InvoiceSummaryParams = {}, signal?: AbortSignal): Promise<InvoiceSummaryDto> {
  return adminGet<InvoiceSummaryDto>(
    '/invoices/summary',
    { type: params.type, fromDate: params.fromDate, toDate: params.toDate },
    signal,
  );
}

/** One invoice with its lines; 404 outside the caller's scope (BR-36). */
export function getInvoice(id: string, signal?: AbortSignal): Promise<InvoiceDetailDto> {
  return adminGet<InvoiceDetailDto>(invoicePath(id), undefined, signal);
}

/**
 * Creates an invoice. `idempotencyKey` is required: replaying the same key
 * returns the invoice the first call made (200 instead of 201) and creates no
 * second one, so a retry after a dropped response is safe. Use one key per
 * logical invoice (useIdempotencyKey in api/hooks.ts), not one per tap.
 */
export function createInvoice(body: CreateInvoiceBody, idempotencyKey: string, signal?: AbortSignal): Promise<InvoiceDetailDto> {
  return adminPost<InvoiceDetailDto>('/admin/invoices', body, { idempotencyKey, signal });
}

export interface ResolvedInvoiceDocument {
  url: string;
  contentType: string;
}

/**
 * The invoice PDF as a short-lived signed URL plus its MIME content type (for
 * extensionless API links). Errors follow the shared client: problem+json ->
 * ApiError (404 outside scope, BR-36), transport/timeout -> NetworkError.
 */
export async function getInvoiceDownloadDocument(id: string): Promise<ResolvedInvoiceDocument> {
  const requestUrl = resolveUrl(`${invoicePath(id)}/download?redirect=true`);

  const attempt = async (): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/pdf, application/problem+json' };
    const token = getAccessToken();
    if (token !== null) headers['Authorization'] = `Bearer ${token}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ADMIN_REQUEST_TIMEOUT_MS);
    try {
      return await fetch(requestUrl, { method: 'GET', headers, signal: controller.signal });
    } catch (error) {
      throw new NetworkError(error);
    } finally {
      clearTimeout(timer);
    }
  };

  let response = await attempt();
  if (response.status === 401) {
    const refreshed = await refreshAuthTokens();
    if (refreshed !== null) response = await attempt();
  }

  if (!response.ok) throw new ApiError(await readProblem(response));

  const finalUrl = response.url;
  const contentType = readDocumentContentType(response.headers) ?? 'application/pdf';
  // Only where the redirect landed matters; the PDF bytes are not read.
  void response.body?.cancel().catch(() => undefined);

  if (!finalUrl || finalUrl === requestUrl) {
    // The server answered with the PDF itself instead of a redirect. The app
    // has no viewer for raw bytes, so this is a failure the screen shows,
    // never a link that would open without the token.
    throw new ApiError({ type: 'about:blank', title: 'Invoice link unavailable', status: response.status, code: 'INTERNAL' });
  }
  return { url: finalUrl, contentType };
}

/**
 * The invoice PDF as a short-lived signed URL the OS can open (see the module
 * docblock). Errors follow the shared client: problem+json -> ApiError (404
 * for an invoice outside the scope, BR-36), transport failure or timeout ->
 * NetworkError. A 401 gets one silent refresh and retry, as request() does.
 */
export async function getInvoiceDownloadUrl(id: string): Promise<string> {
  return (await getInvoiceDownloadDocument(id)).url;
}

async function readProblem(response: Response): Promise<Problem> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload === 'object' && payload !== null && 'code' in payload && 'status' in payload && 'title' in payload) {
      return payload as Problem;
    }
  } catch {
    // Not problem+json: fall through to a generic problem for the status.
  }
  return {
    type: 'about:blank',
    title: 'Request failed',
    status: response.status,
    code: response.status === 404 ? 'NOT_FOUND' : 'INTERNAL',
  };
}
