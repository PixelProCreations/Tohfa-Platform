import crypto from 'node:crypto';
import { AppError } from '../../http/problem.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { config } from '../../config.js';
import { writeAuditLog } from '../../audit/auditLog.js';
import { hasRole, type Actor } from '../../auth/requireAuth.js';
import { resolveScope, type ResolvedScope } from '../../rbac/requirePermission.js';
import {
  fromPaise,
  parseMoney,
  toPaise,
  allocate,
  RoleCode,
  ScopeLevel,
  type InvoiceStatus,
  type Money,
} from '@tohfa/shared-types';
import { gstPaise } from '../sales/sales.math.js';
import {
  invoicesRepo,
  type CreateInvoiceInput,
  type CreditableInvoice,
  type InvoiceAdminSource,
  type InvoiceSummaryGroup,
  type InvoicesRepo,
  type InvoiceVisibility,
} from './invoices.repo.js';
import {
  invoiceStatuses,
  invoiceTypes,
  type CreateAdminInvoiceBody,
  type CreditNoteReason,
  type DownloadInvoiceQuery,
  type InvoiceAdminContext,
  type InvoiceDetailResponse,
  type InvoiceListItem,
  type InvoiceDetailView,
  type InvoiceSummary,
  type InvoiceSummaryQuery,
  type ListInvoicesQuery,
} from './invoices.schema.js';
import { renderInvoicePdf } from './pdf/invoice-pdf.js';

export interface IssueInvoiceInput {
  invoiceType: CreateInvoiceInput['invoiceType'];
  customerId?: string | null;
  farmerId?: string | null;
  orderId?: string | null;
  purchaseOrderId?: string | null;
  payoutId?: string | null;
  fiscalYear?: string;
  issueDate?: string;
  totalAmount: Money;
  gstInclusive?: boolean;
  placeOfSupply?: string | null;
  billTo?: string | null;
  idempotencyKey?: string | null;
  issuedBy?: string | null;
  /**
   * GST computed ONCE for the whole invoice by the caller (BR-98: the Direct/Market sale rounds
   * half up on the subtotal, not per line). When set, line totals are taken as taxable values with
   * no per-line tax, this amount is split CGST/SGST (or IGST) and added on top, and the invoice is
   * GST-exclusive. When omitted, the per-line computation below is used unchanged.
   */
  invoiceGst?: Money;
  /** BR-251: the wallet transaction that paid this invoice. */
  paymentWalletTxnId?: string | null;
  lines: Array<{
    lineNo: number;
    description: string;
    /** Omitted: the produce default '0709'. Explicit null: no HSN (a fee line is not produce). */
    hsnCode?: string | null;
    unit?: string | null;
    qty: number;
    unitPrice: Money;
    gstRate: number; // e.g. 5 for 5% GST
    total: Money;
  }>;
}

/** BR-251: the checkout's invoice; everything else is read from the order on the same transaction. */
export interface IssueOnlineOrderInvoiceInput {
  orderId: string;
  /** The rate checkout priced with (system_config.retail_gst_rate_percent, BR-98), in basis points. */
  gstRateBasisPoints: number;
  /** The checkout's ORDER_DEBIT wallet transaction: the invoice's payment reference. */
  paymentWalletTxnId: string | null;
  issuedBy: string;
}

/**
 * BR-252: a credit note against `originalInvoiceId`. Give `amount` (one line "Credit against
 * invoice <number>"), or `lines` (credits named lines of the original, their descriptions copied),
 * or neither: the whole remaining balance (a copy of the original when nothing was credited yet).
 * Amounts are GROSS (GST included); the GST share follows the original's taxable:GST proportion.
 */
export interface IssueCreditNoteInput {
  originalInvoiceId: string;
  amount?: Money;
  lines?: Array<{ originalLineNo: number; qty: number; amount: Money }>;
  reason: CreditNoteReason;
  /** Free text for the audit row ONLY; never stored on the invoice (BR-16: it reaches the customer). */
  note?: string;
  idempotencyKey: string;
  /** The refund's wallet transaction, when the credit returned money to a wallet. */
  paymentWalletTxnId?: string | null;
  actor: { userId: string | null; roleCode?: string; actorType?: 'USER' | 'SYSTEM' | 'JOB' };
}

export interface IssueCreditNoteResult {
  creditNote: InvoiceDetailView;
  /** The original's status after this call: CREDIT_NOTED once its credits reach its total. */
  originalStatus: InvoiceStatus;
  replayed: boolean;
}

/**
 * BR-252 wiring: credit the order's checkout invoice for money a customer got back (a cancellation
 * or a wallet-refunded return). `amount` omitted: everything still creditable (a full credit).
 */
export interface CreditOrderRefundInput {
  orderId: string;
  reason: CreditNoteReason;
  amount?: Money;
  /** Fixed per refund (cancelCreditNoteKey / returnCreditNoteKey), so a replay finds the same note. */
  idempotencyKey: string;
  paymentWalletTxnId: string | null;
  actor: IssueCreditNoteInput['actor'];
  note?: string;
}

export type CreditOrderRefundResult =
  | {
      outcome: 'ISSUED' | 'REPLAYED';
      creditNoteId: string;
      creditNoteNumber: string;
      totalAmount: Money;
      originalStatus: InvoiceStatus;
    }
  /**
   * NO_INVOICE: the order has no checkout invoice (placed before BR-251). INVOICE_NOT_ISSUED: the
   * invoice is no longer ISSUED (cancelled or already fully credited), so there is nothing to credit.
   */
  | { outcome: 'SKIPPED'; reason: 'NO_INVOICE' | 'INVOICE_NOT_ISSUED' };

export interface InvoicesService {
  listInvoices(
    actor: Actor,
    query: ListInvoicesQuery,
  ): Promise<{ items: InvoiceListItem[]; page: { nextCursor: string | null; hasMore: boolean } }>;
  getInvoice(actor: Actor, id: string): Promise<InvoiceDetailView>;
  /**
   * GET /invoices/summary (BR-30, BR-36): counts and totals by status and by type over exactly the
   * invoices `listInvoices` would return `actor` for the same filters. Out of scope is all zeros.
   */
  summarizeInvoices(actor: Actor, query: InvoiceSummaryQuery): Promise<InvoiceSummary>;
  /** Folds the repo's (status, type) groups into the response; every status and type is present. */
  toInvoiceSummary(groups: InvoiceSummaryGroup[]): InvoiceSummary;
  /** Bearer-token download: the same visibility as the list and the detail. */
  getPdf(actor: Actor, id: string): Promise<Buffer>;
  /** Signed-link download (no bearer token): the HMAC is the authorization. */
  getSignedPdf(id: string, query: Pick<DownloadInvoiceQuery, 'token' | 'expires'>): Promise<Buffer>;
  /** `redirect=true`: mints a signed link only for an invoice `actor` may see (404 otherwise). */
  signedDownloadUrlFor(actor: Actor, id: string): Promise<{ url: string; expiresAt: number; contentType: string }>;
  generateSignedDownloadUrl(id: string): { url: string; expiresAt: number; contentType: string };
  verifyDownloadSignature(id: string, token: string, expires: number): boolean;
  issue(tx: Executor, input: IssueInvoiceInput): Promise<InvoiceDetailResponse>;
  /**
   * BR-251: the SALE_RETAIL invoice for an ONLINE order, on the checkout's transaction. Idempotent
   * on the order (`order-invoice:<orderId>`): a second call returns the first invoice.
   */
  issueForOnlineOrder(tx: Executor, input: IssueOnlineOrderInvoiceInput): Promise<InvoiceDetailResponse>;
  /** BR-252: see IssueCreditNoteInput. Runs on the caller's transaction; writes its audit row there. */
  issueCreditNote(tx: Executor, input: IssueCreditNoteInput): Promise<IssueCreditNoteResult>;
  /**
   * BR-252: issueCreditNote against the order's checkout (SALE_RETAIL) invoice, on the caller's
   * transaction, so a refused credit note rolls back the refund with it. Skips (and says why)
   * when there is no ISSUED checkout invoice to credit.
   */
  creditOrderRefund(tx: Executor, input: CreditOrderRefundInput): Promise<CreditOrderRefundResult>;
  createAdminInvoice(
    scope: ResolvedScope,
    idempotencyKey: string | undefined,
    body: CreateAdminInvoiceBody,
  ): Promise<{ invoice: InvoiceDetailResponse; replayed: boolean }>;
}

function calculateCurrentFiscalYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1-indexed
  const startYear = month >= 4 ? year : year - 1;
  const endYear = (startYear + 1).toString().slice(-2);
  return `${startYear}-${endYear}`;
}

/**
 * The invoices `actor` may read, from their `invoice.view_own` grant in docs/rbac.json:
 *  - `all` (SUPER_ADMIN, TOHFA_ADMIN, MAIN_WH_ADMIN): every invoice;
 *  - `own`: the owner dimension docs/rbac.json `scopeFilters` gives the role: a farmer's
 *    farmer_id, a customer's customer_id (BR-36), a Sub Warehouse Admin's assigned warehouse(s),
 *    reached through the invoice's order (BR-30); an invoice without an order has no warehouse,
 *    so no Sub admin sees it;
 *  - anything else, or an `own` caller without its profile row / warehouse: nothing.
 * Farmer is checked before customer because that is the order the list has always applied, so an
 * actor holding both roles keeps the list they had. The list, the detail and the download all
 * call this, which is what keeps them returning the same rows.
 */
export function invoiceVisibility(actor: Actor): InvoiceVisibility {
  const scope = resolveScope(actor, 'invoice.view_own');
  if (scope === null) return { kind: 'none' };
  if (scope.level === ScopeLevel.ALL) return { kind: 'all' };
  if (hasRole(actor, RoleCode.FARMER)) {
    return actor.farmerId === null ? { kind: 'none' } : { kind: 'farmer', farmerId: actor.farmerId };
  }
  if (hasRole(actor, RoleCode.CUSTOMER)) {
    return actor.customerId === null ? { kind: 'none' } : { kind: 'customer', customerId: actor.customerId };
  }
  if (hasRole(actor, RoleCode.SUB_WH_ADMIN) && scope.warehouseIds.length > 0) {
    return { kind: 'warehouses', warehouseIds: scope.warehouseIds };
  }
  return { kind: 'none' };
}

/**
 * Every bucket is summed in integer paise (CLAUDE.md §2.2) and converted to Money once at the end.
 * Every status and every type gets a bucket, zero when nothing matched, so the tiles have a stable
 * shape and an empty scope is indistinguishable from an empty warehouse.
 */
function toInvoiceSummary(groups: InvoiceSummaryGroup[]): InvoiceSummary {
  const paise = (text: string): number => {
    const value = Number(text);
    // fromPaise() refuses a non-safe integer too; this names the cause if a sum ever overflows.
    if (!Number.isSafeInteger(value)) throw new Error(`invoice summary paise out of range: ${text}`);
    return value;
  };
  const byStatus = new Map<string, { count: number; paise: number }>(invoiceStatuses.map((s) => [s, { count: 0, paise: 0 }]));
  const byType = new Map<string, { count: number; paise: number }>(invoiceTypes.map((t) => [t, { count: 0, paise: 0 }]));
  let count = 0;
  let totalPaise = 0;
  for (const group of groups) {
    const amount = paise(group.totalPaise);
    count += group.count;
    totalPaise += amount;
    const status = byStatus.get(group.status);
    if (status !== undefined) {
      status.count += group.count;
      status.paise += amount;
    }
    const type = byType.get(group.invoiceType);
    if (type !== undefined) {
      type.count += group.count;
      type.paise += amount;
    }
  }
  return {
    count,
    totalAmount: fromPaise(totalPaise),
    byStatus: invoiceStatuses.map((status) => ({
      status,
      count: byStatus.get(status)!.count,
      totalAmount: fromPaise(byStatus.get(status)!.paise),
    })),
    byType: invoiceTypes.map((type) => ({
      type,
      count: byType.get(type)!.count,
      totalAmount: fromPaise(byType.get(type)!.paise),
    })),
  };
}

/** BR-251: one invoice per online order; the key the checkout invoice is stored under. */
export function onlineOrderInvoiceKey(orderId: string): string {
  return `order-invoice:${orderId}`;
}

/** BR-252: the credit note for a customer cancellation; one per order. */
export function cancelCreditNoteKey(orderId: string): string {
  return `credit-note:cancel:${orderId}`;
}

/** BR-252: the credit note for a wallet-refunded return; one per return. */
export function returnCreditNoteKey(returnRequestId: string): string {
  return `credit-note:return:${returnRequestId}`;
}

/** Fee line descriptions on the checkout invoice (same English wording as the PDF's labels). */
const FEE_LINE = { delivery: 'Delivery fee', handling: 'Handling fee' } as const;

const CREDITABLE_TYPES: ReadonlySet<string> = new Set(['SALE_RETAIL', 'SALE_B2B']);

const EMPTY_SELLER = { legalName: '', gstin: '', address: '', stateCode: '' };

/**
 * BR-251 bill-to: the customer's name and, for a delivery order, their own delivery address, from
 * an allow-list of address fields (never lat/lng, never the free-text landmark). Buyer GSTIN is
 * served live as `buyerGstin` (BR-128), not copied here.
 */
function billToText(
  name: string | null,
  address: { line1: string; line2: string | null; city: string | null; district: string | null; state: string | null; pincode: string | null } | null,
): string | null {
  const parts: string[] = [];
  if (name !== null && name.trim() !== '') parts.push(name.trim());
  if (address !== null) {
    const fields = [address.line1, address.line2, address.city, address.district, address.state]
      .map((f) => (f ?? '').trim())
      .filter((f) => f !== '');
    const pin = (address.pincode ?? '').trim();
    if (pin !== '') {
      if (fields.length > 0) fields[fields.length - 1] = `${fields[fields.length - 1]} ${pin}`;
      else fields.push(pin);
    }
    parts.push(...fields);
  }
  return parts.length === 0 ? null : parts.join(', ');
}

/**
 * Splits a gross credit into taxable value and GST in the original invoice's proportion, exactly
 * in paise (allocate). An original with no GST (the default rate is 0) credits taxable value only.
 */
function splitGross(grossPaise: number, original: CreditableInvoice): { taxable: number; tax: number } {
  const taxablePaise = toPaise(original.taxableAmount);
  const taxPaise = Math.max(0, toPaise(original.totalAmount) - taxablePaise);
  if (taxPaise === 0 || grossPaise === 0) return { taxable: grossPaise, tax: 0 };
  const [taxable, tax] = allocate(fromPaise(grossPaise), [taxablePaise, taxPaise]);
  return { taxable: toPaise(taxable!), tax: toPaise(tax!) };
}

function splitTax(taxPaise: number, original: CreditableInvoice): { cgst: Money; sgst: Money; igst: Money } {
  if (taxPaise === 0) return { cgst: fromPaise(0), sgst: fromPaise(0), igst: fromPaise(0) };
  if (toPaise(original.igst) > 0) return { cgst: fromPaise(0), sgst: fromPaise(0), igst: fromPaise(taxPaise) };
  const [cgst, sgst] = allocate(fromPaise(taxPaise), [1, 1]);
  return { cgst: cgst!, sgst: sgst!, igst: fromPaise(0) };
}

/** BR-252: the credit note's lines and totals. Throws VALIDATION_FAILED for an impossible credit. */
function buildCreditNote(
  original: CreditableInvoice,
  input: IssueCreditNoteInput,
  creditedBefore: number,
  remaining: number,
): Pick<CreateInvoiceInput, 'taxableAmount' | 'cgst' | 'sgst' | 'igst' | 'totalAmount' | 'lines'> {
  const refuse = (detail: string): AppError => new AppError('VALIDATION_FAILED', { detail });
  if (input.amount !== undefined && input.lines !== undefined) {
    throw refuse('Give a credit amount or credit lines, not both.');
  }

  // Nothing credited yet and no amount or lines: the full credit is an exact copy of the original.
  if (input.amount === undefined && input.lines === undefined && creditedBefore === 0) {
    return {
      taxableAmount: original.taxableAmount,
      cgst: original.cgst,
      sgst: original.sgst,
      igst: original.igst,
      totalAmount: original.totalAmount,
      lines: original.lines.map((line) => ({
        lineNo: line.lineNo,
        description: line.description,
        hsnCode: line.hsnCode,
        unit: line.unit,
        qty: line.qty,
        unitPrice: line.unitPrice,
        gstRate: line.gstRate,
        taxable: line.taxable,
        tax: line.tax,
        total: line.total,
      })),
    };
  }

  type Gross = { description: string; hsnCode: string | null; unit: string | null; qty: number; unitPrice: Money; gstRate: number; gross: number };
  const grossLines: Gross[] = [];
  if (input.lines !== undefined) {
    if (input.lines.length === 0) throw refuse('At least one credit line is required.');
    // Each original line's share of the invoice total (GST included), exact in paise.
    const weights = original.lines.map((line) => Math.max(0, toPaise(line.total)));
    const shares =
      weights.some((w) => w > 0) ? allocate(original.totalAmount, weights).map(toPaise) : original.lines.map(() => 0);
    const seen = new Set<number>();
    for (const credit of input.lines) {
      const index = original.lines.findIndex((line) => line.lineNo === credit.originalLineNo);
      const line = original.lines[index];
      if (line === undefined) throw refuse(`Invoice ${original.invoiceNumber} has no line ${credit.originalLineNo}.`);
      if (seen.has(credit.originalLineNo)) throw refuse(`Line ${credit.originalLineNo} is credited twice.`);
      seen.add(credit.originalLineNo);
      if (!(credit.qty > 0) || credit.qty > line.qty) {
        throw refuse(`Line ${credit.originalLineNo}: credit quantity must be above 0 and at most ${line.qty}.`);
      }
      const gross = toPaise(credit.amount);
      if (gross <= 0) throw refuse('A credit amount must be above zero.');
      if (gross > shares[index]!) {
        throw refuse(`Line ${credit.originalLineNo}: credit ${credit.amount} is above the line's ${fromPaise(shares[index]!)}.`);
      }
      grossLines.push({
        description: line.description,
        hsnCode: line.hsnCode,
        unit: line.unit,
        qty: credit.qty,
        unitPrice: line.unitPrice,
        gstRate: line.gstRate,
        gross,
      });
    }
  } else {
    const gross = input.amount === undefined ? remaining : toPaise(input.amount);
    if (gross <= 0) throw refuse('A credit amount must be above zero.');
    grossLines.push({
      description: `Credit against invoice ${original.invoiceNumber}`,
      hsnCode: null,
      unit: null,
      qty: 1,
      unitPrice: fromPaise(gross),
      gstRate: 0,
      gross,
    });
  }

  const totalPaise = grossLines.reduce((sum, line) => sum + line.gross, 0);
  if (totalPaise > remaining) {
    throw refuse(
      `Credit ${fromPaise(totalPaise)} is above what invoice ${original.invoiceNumber} has left to credit (${fromPaise(Math.max(0, remaining))}).`,
    );
  }

  let taxableSum = 0;
  let taxSum = 0;
  const lines = grossLines.map((line, i) => {
    const split = splitGross(line.gross, original);
    taxableSum += split.taxable;
    taxSum += split.tax;
    return {
      lineNo: i + 1,
      description: line.description,
      hsnCode: line.hsnCode,
      unit: line.unit,
      qty: line.qty,
      // An amount credit has no per-unit price of its own: its unit price is its taxable value.
      unitPrice: grossLines.length === 1 && input.lines === undefined ? fromPaise(split.taxable) : line.unitPrice,
      gstRate: line.gstRate,
      taxable: fromPaise(split.taxable),
      tax: fromPaise(split.tax),
      total: fromPaise(line.gross),
    };
  });
  return { taxableAmount: fromPaise(taxableSum), ...splitTax(taxSum, original), totalAmount: fromPaise(totalPaise), lines };
}

/**
 * BR-314: the admin reads (`all`, and a Sub admin's `warehouses`) are the ones that get the admin
 * block. Decided from the resolved `invoice.view_own` visibility, never from a role name in the
 * app: a customer or farmer reading their own invoice resolves to `customer` / `farmer`.
 */
function isAdminVisibility(visibility: InvoiceVisibility): boolean {
  return visibility.kind === 'all' || visibility.kind === 'warehouses';
}

/**
 * BR-314: the admin block, picked field by field from the source (never a spread, so a column the
 * source query grows cannot reach the response). "Generated by":
 *  - SYSTEM when the invoice came from the checkout path, from the buyer's own action (a customer's
 *    cancellation credit note) or names no issuer: a customer's name is never shown as the issuer;
 *  - STAFF, with the issuing user's name, when that user holds a staff role (a counter sale, an
 *    admin-created invoice, a staff-refunded return's credit note);
 *  - null otherwise: it cannot be told reliably, so the app shows the dash.
 */
export function toInvoiceAdminContext(source: InvoiceAdminSource): InvoiceAdminContext {
  let generatedBy: InvoiceAdminContext['generatedBy'];
  if (source.checkoutIssued || source.issuedBy === null || source.issuerIsBuyer) {
    generatedBy = { source: 'SYSTEM', staffName: null };
  } else if (source.issuerIsStaff) {
    const name = source.issuerName?.trim() ?? '';
    generatedBy = { source: 'STAFF', staffName: name === '' ? null : name };
  } else {
    generatedBy = null;
  }
  const order = source.order;
  return {
    createdAt: source.createdAt.toISOString(),
    generatedBy,
    customerCode: source.customerCode,
    order:
      order === null
        ? null
        : {
            orderNumber: order.orderNumber,
            channel: order.channel as NonNullable<InvoiceAdminContext['order']>['channel'],
            warehouseId: order.warehouseId,
            warehouseName: order.warehouseName,
            paymentStatus: order.paymentStatus as NonNullable<InvoiceAdminContext['order']>['paymentStatus'],
            paymentMethod: order.paymentMethod as NonNullable<InvoiceAdminContext['order']>['paymentMethod'],
            discount: order.discount,
            placedAt: order.placedAt.toISOString(),
          },
  };
}

function invoiceNotFound(): AppError {
  // One error for "does not exist" and "not yours": a different answer would confirm the id.
  return new AppError('NOT_FOUND', { detail: 'Invoice not found.' });
}

export function createInvoicesService(repo: InvoicesRepo = invoicesRepo): InvoicesService {
  const service: InvoicesService = {
    async listInvoices(actor, query) {
      return repo.listInvoices(pool, invoiceVisibility(actor), query);
    },

    async summarizeInvoices(actor, query) {
      return toInvoiceSummary(await repo.summarizeInvoices(pool, invoiceVisibility(actor), query));
    },

    toInvoiceSummary,

    async getInvoice(actor, id) {
      const visibility = invoiceVisibility(actor);
      const invoice = await repo.findById(pool, id, visibility);
      if (!invoice) throw invoiceNotFound();
      // BR-314: read only after findById proved the invoice visible, and only for an admin reader.
      if (!isAdminVisibility(visibility)) return { ...invoice, adminContext: null };
      const source = await repo.findAdminContext(pool, id);
      return { ...invoice, adminContext: source === null ? null : toInvoiceAdminContext(source) };
    },

    async signedDownloadUrlFor(actor, id) {
      await service.getInvoice(actor, id);
      return service.generateSignedDownloadUrl(id);
    },

    generateSignedDownloadUrl(id: string) {
      const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes
      const payload = `${id}:${expiresAt}`;
      const token = crypto
        .createHmac('sha256', config.JWT_SECRET)
        .update(payload)
        .digest('hex');

      return {
        url: `/v1/invoices/${id}/download?token=${token}&expires=${expiresAt}`,
        expiresAt,
        contentType: 'application/pdf',
      };
    },

    verifyDownloadSignature(id: string, token: string, expires: number): boolean {
      if (Date.now() > expires) {
        return false;
      }
      const payload = `${id}:${expires}`;
      const expectedToken = crypto
        .createHmac('sha256', config.JWT_SECRET)
        .update(payload)
        .digest('hex');

      if (typeof token !== 'string' || token.length !== expectedToken.length) {
        return false;
      }

      try {
        const bufA = Buffer.from(token, 'utf8');
        const bufB = Buffer.from(expectedToken, 'utf8');
        if (bufA.length !== bufB.length) {
          return false;
        }
        return crypto.timingSafeEqual(bufA, bufB);
      } catch {
        return false;
      }
    },

    async getPdf(actor, id) {
      return renderInvoicePdf({ invoice: await service.getInvoice(actor, id) });
    },

    async getSignedPdf(id, query) {
      if (
        query.token === undefined ||
        query.expires === undefined ||
        !service.verifyDownloadSignature(id, query.token, query.expires)
      ) {
        throw new AppError('FORBIDDEN', { detail: 'Download signature is invalid or expired.' });
      }
      // Unscoped on purpose: the HMAC binds this id and is minted only by signedDownloadUrlFor,
      // after the caller's own visibility check, and it expires in 5 minutes.
      const invoice = await repo.findById(pool, id, { kind: 'all' });
      if (!invoice) throw invoiceNotFound();
      return renderInvoicePdf({ invoice });
    },

    async issue(tx, input) {
      const fiscalYear = input.fiscalYear ?? calculateCurrentFiscalYear();
      const invoiceGst = input.invoiceGst;
      const gstInclusive = invoiceGst !== undefined ? false : (input.gstInclusive ?? (input.invoiceType === 'SALE_RETAIL'));
      const placeOfSupply = input.placeOfSupply ?? '33-Tamil Nadu';
      const isInterState = placeOfSupply !== '33-Tamil Nadu' && !placeOfSupply.startsWith('33');

      // Compute exact paisa splits with allocate()
      let totalTaxablePaise = 0;
      let totalTaxPaise = 0;
      let totalPaisaSum = 0;

      const processedLines: CreateInvoiceInput['lines'] = [];

      for (const line of input.lines) {
        const lineTotalPaise = toPaise(line.total);
        totalPaisaSum += lineTotalPaise;

        let lineTaxablePaise = lineTotalPaise;
        let lineTaxPaise = 0;

        if (invoiceGst !== undefined) {
          // Per-invoice GST: the line is taxable value only; the tax is added once below.
        } else if (line.gstRate > 0) {
          if (gstInclusive) {
            // Split line total into taxable base and tax proportion using allocate
            // base = total / (1 + rate/100)
            const rateBp = Math.round(Number(line.gstRate) * 100); // 5% -> 500 bp
            const split = allocate(line.total, [10000, rateBp]);
            lineTaxablePaise = toPaise(split[0]!);
            lineTaxPaise = toPaise(split[1]!);
          } else {
            const rateBp = Math.round(Number(line.gstRate) * 100);
            const taxPaise = gstPaise(lineTotalPaise, rateBp);
            lineTaxablePaise = lineTotalPaise;
            lineTaxPaise = taxPaise;
          }
        }

        totalTaxablePaise += lineTaxablePaise;
        totalTaxPaise += lineTaxPaise;

        processedLines.push({
          lineNo: line.lineNo,
          description: line.description,
          hsnCode: line.hsnCode === undefined ? '0709' : line.hsnCode,
          unit: line.unit ?? null,
          qty: line.qty,
          unitPrice: line.unitPrice,
          gstRate: line.gstRate,
          taxable: fromPaise(lineTaxablePaise),
          tax: fromPaise(lineTaxPaise),
          total: line.total,
        });
      }

      if (invoiceGst !== undefined) {
        totalTaxPaise = toPaise(invoiceGst);
        totalPaisaSum += totalTaxPaise;
      }

      // Intra-state vs Inter-state GST splitting
      let cgst = fromPaise(0);
      let sgst = fromPaise(0);
      let igst = fromPaise(0);

      if (totalTaxPaise > 0) {
        if (isInterState) {
          igst = fromPaise(totalTaxPaise);
        } else {
          // Split tax equally between CGST and SGST using allocate
          const split = allocate(fromPaise(totalTaxPaise), [1, 1]);
          cgst = split[0]!;
          sgst = split[1]!;
        }
      }

      const totalAmount = fromPaise(totalPaisaSum);
      const taxableAmount = fromPaise(totalTaxablePaise);

      return repo.createInvoice(tx, {
        invoiceType: input.invoiceType,
        customerId: input.customerId,
        farmerId: input.farmerId,
        orderId: input.orderId,
        purchaseOrderId: input.purchaseOrderId,
        payoutId: input.payoutId,
        issueDate: input.issueDate,
        fiscalYear,
        taxableAmount,
        cgst,
        sgst,
        igst,
        totalAmount,
        gstInclusive,
        placeOfSupply,
        billTo: input.billTo,
        idempotencyKey: input.idempotencyKey,
        issuedBy: input.issuedBy,
        paymentWalletTxnId: input.paymentWalletTxnId ?? null,
        lines: processedLines,
      });
    },

    async issueForOnlineOrder(tx, input) {
      const key = onlineOrderInvoiceKey(input.orderId);
      // A replayed checkout never reaches here (it returns the stored order first), but a second
      // call for the same order must still not issue a second invoice.
      const existing = await repo.findByIdempotencyKey(tx, key);
      if (existing) return existing;

      const order = await repo.findOnlineOrderForInvoice(tx, input.orderId);
      if (!order) throw new AppError('NOT_FOUND', { detail: 'Order not found.' });
      if (order.channel !== 'ONLINE') {
        throw new AppError('VALIDATION_FAILED', { detail: 'Only an online order is invoiced at checkout (BR-251).' });
      }

      const rate = input.gstRateBasisPoints / 100;
      const lines: IssueInvoiceInput['lines'] = order.items.map((item, i) => ({
        lineNo: i + 1,
        // BR-16b: product and grade only. Both come from reference tables (crop_master, grades).
        description: `${item.productName} - ${item.gradeName}`,
        ...(item.hsnCode !== null ? { hsnCode: item.hsnCode } : {}),
        unit: item.unit,
        qty: item.qty,
        unitPrice: item.unitPrice,
        gstRate: rate,
        total: item.total,
      }));
      // Fees are not subject to GST (orders.pricing): rate 0, no HSN, one line each when charged.
      for (const [description, fee] of [
        [FEE_LINE.delivery, order.deliveryFee],
        [FEE_LINE.handling, order.handlingFee],
      ] as const) {
        if (toPaise(fee) > 0) {
          lines.push({ lineNo: lines.length + 1, description, hsnCode: null, unit: null, qty: 1, unitPrice: fee, gstRate: 0, total: fee });
        }
      }

      // The invoice must say exactly what the wallet was charged. invoice_lines cannot carry a
      // negative (discount) line, so a total that the lines + GST do not reproduce is refused and
      // the checkout rolls back, rather than an invoice that disagrees with the debit.
      const linesPaise = lines.reduce((sum, line) => sum + toPaise(line.total), 0);
      if (linesPaise + toPaise(order.gstAmount) !== toPaise(order.totalAmount)) {
        throw new AppError('INTERNAL', {
          detail:
            `Invoice for order ${order.id}: lines ${fromPaise(linesPaise)} + GST ${order.gstAmount} ` +
            `does not equal the order total ${order.totalAmount}.`,
        });
      }

      return service.issue(tx, {
        invoiceType: 'SALE_RETAIL',
        customerId: order.customerId,
        orderId: order.id,
        totalAmount: order.totalAmount,
        // BR-98: GST once per order on the goods subtotal, exactly the amount checkout charged.
        invoiceGst: order.gstAmount,
        billTo: billToText(order.buyerName, order.deliveryAddress),
        idempotencyKey: key,
        issuedBy: input.issuedBy,
        paymentWalletTxnId: input.paymentWalletTxnId,
        lines,
      });
    },

    async issueCreditNote(tx, input) {
      const key = input.idempotencyKey.trim();
      if (key.length === 0) {
        throw new AppError('VALIDATION_FAILED', { detail: 'A credit note needs an idempotency key.' });
      }
      // Lock first: a concurrent credit against the same invoice waits here, then sees this one.
      const original = await repo.lockInvoiceForCredit(tx, input.originalInvoiceId);
      if (!original) throw invoiceNotFound();

      const existing = await repo.findByIdempotencyKey(tx, key);
      if (existing) {
        if (existing.invoiceType !== 'CREDIT_NOTE' || existing.originalInvoiceId !== original.id) {
          throw new AppError('IDEMPOTENCY_KEY_REUSED', {
            detail: 'This idempotency key was already used for a different invoice.',
          });
        }
        return { creditNote: existing, originalStatus: original.status, replayed: true };
      }

      if (!CREDITABLE_TYPES.has(original.invoiceType)) {
        throw new AppError('VALIDATION_FAILED', {
          detail: `A ${original.invoiceType} invoice cannot be credited; only a sale invoice can (BR-252).`,
        });
      }
      if (original.status !== 'ISSUED') {
        throw new AppError('INVALID_STATE_TRANSITION', {
          detail: `Invoice ${original.invoiceNumber} is ${original.status}; only an ISSUED invoice can be credited.`,
        });
      }

      const creditedBefore = await repo.creditedPaise(tx, original.id);
      const totalPaise = toPaise(original.totalAmount);
      const remaining = totalPaise - creditedBefore;
      const built = buildCreditNote(original, input, creditedBefore, remaining);
      const creditedAfter = creditedBefore + toPaise(built.totalAmount);

      const creditNote = await repo.createInvoice(tx, {
        invoiceType: 'CREDIT_NOTE',
        customerId: original.customerId,
        farmerId: original.farmerId,
        orderId: original.orderId,
        fiscalYear: calculateCurrentFiscalYear(),
        taxableAmount: built.taxableAmount,
        cgst: built.cgst,
        sgst: built.sgst,
        igst: built.igst,
        totalAmount: built.totalAmount,
        gstInclusive: original.gstInclusive,
        placeOfSupply: original.placeOfSupply,
        billTo: original.billTo,
        idempotencyKey: key,
        issuedBy: input.actor.userId,
        originalInvoiceId: original.id,
        creditReason: input.reason,
        paymentWalletTxnId: input.paymentWalletTxnId ?? null,
        lines: built.lines,
      });

      // Full credit flips the original; a partial one leaves it ISSUED, and what is still
      // creditable is its total minus the sum of its credit notes (repo.creditedPaise).
      let originalStatus: InvoiceStatus = original.status;
      if (creditedAfter === totalPaise) {
        await repo.markCreditNoted(tx, original.id);
        originalStatus = 'CREDIT_NOTED';
      }

      await writeAuditLog(tx, {
        actorId: input.actor.userId,
        ...(input.actor.actorType !== undefined ? { actorType: input.actor.actorType } : {}),
        ...(input.actor.roleCode !== undefined ? { actorRole: input.actor.roleCode } : {}),
        actionCode: 'invoice.credit_note.issue',
        entityType: 'invoice',
        entityId: creditNote.id,
        ...(original.warehouseId !== null ? { warehouseId: original.warehouseId } : {}),
        before: {
          originalInvoiceId: original.id,
          originalInvoiceNumber: original.invoiceNumber,
          originalStatus: original.status,
          creditedBefore: fromPaise(creditedBefore),
        },
        after: {
          creditNoteId: creditNote.id,
          creditNoteNumber: creditNote.invoiceNumber,
          totalAmount: creditNote.totalAmount,
          reason: input.reason,
          note: input.note ?? null,
          originalStatus,
          creditedAfter: fromPaise(creditedAfter),
        },
      });

      const view = await repo.findById(tx, creditNote.id, { kind: 'all' });
      return {
        creditNote: view ?? { ...creditNote, buyerName: null, buyerGstin: null, seller: EMPTY_SELLER, adminContext: null },
        originalStatus,
        replayed: false,
      };
    },

    async creditOrderRefund(tx, input) {
      // The checkout invoice is found by the key checkout stored it under (BR-251), not "any sale
      // invoice of the order": an admin-made invoice for the same order is not what the wallet paid.
      const invoice = await repo.findByIdempotencyKey(tx, onlineOrderInvoiceKey(input.orderId));
      if (invoice === null || invoice.invoiceType !== 'SALE_RETAIL') return { outcome: 'SKIPPED', reason: 'NO_INVOICE' };

      // A replay must return the note it already issued, even though that note may have flipped the
      // original to CREDIT_NOTED; only a first call is gated on the original still being ISSUED.
      const already = await repo.findByIdempotencyKey(tx, input.idempotencyKey);
      if (already === null && invoice.status !== 'ISSUED') return { outcome: 'SKIPPED', reason: 'INVOICE_NOT_ISSUED' };

      const result = await service.issueCreditNote(tx, {
        originalInvoiceId: invoice.id,
        ...(input.amount !== undefined ? { amount: input.amount } : {}),
        reason: input.reason,
        ...(input.note !== undefined ? { note: input.note } : {}),
        idempotencyKey: input.idempotencyKey,
        paymentWalletTxnId: input.paymentWalletTxnId,
        actor: input.actor,
      });
      return {
        outcome: result.replayed ? 'REPLAYED' : 'ISSUED',
        creditNoteId: result.creditNote.id,
        creditNoteNumber: result.creditNote.invoiceNumber,
        totalAmount: result.creditNote.totalAmount,
        originalStatus: result.originalStatus,
      };
    },

    async createAdminInvoice(scope, idempotencyKey, body) {
      const key = idempotencyKey?.trim();
      if (!key) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'Idempotency-Key header is required.',
        });
      }

      return withTransaction(async (tx) => {
        const existing = await repo.findByIdempotencyKey(tx, key);
        if (existing) {
          return { invoice: existing, replayed: true };
        }

        let resolvedCustomerId: string | null = body.customerId ?? null;
        let resolvedBillTo: string | null = body.billTo ?? null;
        let resolvedPlaceOfSupply: string | null = body.placeOfSupply ?? '33-Tamil Nadu';
        let warehouseId: string | undefined;

        let lineInputs: IssueInvoiceInput['lines'] = [];

        if (body.orderId !== undefined && (!body.lines || body.lines.length === 0)) {
          const scopeWh =
            scope.roleCode === RoleCode.SUB_WH_ADMIN && scope.level !== ScopeLevel.ALL
              ? scope.warehouseIds
              : null;
          const ord = await repo.findOrderForInvoice(tx, body.orderId, scopeWh);
          if (!ord) {
            throw new AppError('NOT_FOUND', { detail: 'Order not found.' });
          }
          warehouseId = ord.warehouseId;
          resolvedCustomerId = resolvedCustomerId ?? ord.customerId;
          resolvedBillTo = resolvedBillTo ?? ord.billTo;
          resolvedPlaceOfSupply = body.placeOfSupply ?? ord.placeOfSupply ?? '33-Tamil Nadu';
          if (ord.items.length === 0) {
            throw new AppError('VALIDATION_FAILED', { detail: 'Order has no line items to invoice.' });
          }
          lineInputs = ord.items.map((item, idx) => ({
            lineNo: idx + 1,
            description: item.description,
            hsnCode: '0709',
            qty: item.qty,
            unitPrice: item.unitPrice,
            gstRate: 0,
            total: item.total,
          }));
        } else {
          if (!body.lines || body.lines.length === 0) {
            throw new AppError('VALIDATION_FAILED', { detail: 'At least one line item is required.' });
          }
          lineInputs = body.lines.map((line, idx) => {
            const unitPaise = toPaise(parseMoney(line.unitPrice));
            const lineTotal = fromPaise(Math.round(unitPaise * line.qty));
            return {
              lineNo: idx + 1,
              description: line.description,
              hsnCode: line.hsnCode ?? '0709',
              qty: line.qty,
              unitPrice: parseMoney(line.unitPrice),
              gstRate: line.gstRate ?? 0,
              total: lineTotal,
            };
          });
        }

        const totalPaise = lineInputs.reduce((sum, line) => sum + toPaise(line.total), 0);
        const created = await service.issue(tx, {
          invoiceType: body.invoiceType,
          customerId: resolvedCustomerId,
          farmerId: body.farmerId ?? null,
          orderId: body.orderId ?? null,
          purchaseOrderId: body.purchaseOrderId ?? null,
          totalAmount: fromPaise(totalPaise),
          ...(body.gstInclusive !== undefined ? { gstInclusive: body.gstInclusive } : {}),
          placeOfSupply: resolvedPlaceOfSupply,
          billTo: resolvedBillTo,
          idempotencyKey: key,
          issuedBy: scope.userId,
          lines: lineInputs,
        });

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'invoice.create',
          entityType: 'invoice',
          entityId: created.id,
          ...(warehouseId !== undefined ? { warehouseId } : {}),
          after: {
            id: created.id,
            invoiceNumber: created.invoiceNumber,
            invoiceType: created.invoiceType,
            orderId: created.orderId,
            totalAmount: created.totalAmount,
            status: created.status,
          },
        });

        return { invoice: created, replayed: false };
      });
    },
  };

  return service;
}

export const invoicesService = createInvoicesService();
