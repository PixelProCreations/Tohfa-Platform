import type { Executor } from "../../db/pool.js";
import { parseMoney, toPaise, type InvoiceType, type InvoiceStatus, type Money } from "@tohfa/shared-types";
import type {
  CreditNoteReason,
  InvoiceSeller,
  InvoiceDetailResponse,
  InvoiceDetailView,
  InvoiceLineItem,
  InvoiceListItem,
  InvoiceSummaryQuery,
  ListInvoicesQuery,
} from "./invoices.schema.js";

export interface InvoiceDbRow {
  id: string;
  invoice_number: string;
  invoice_type: InvoiceType;
  customer_id: string | null;
  farmer_id: string | null;
  order_id: string | null;
  purchase_order_id: string | null;
  payout_id: string | null;
  issue_date: string;
  fiscal_year: string;
  taxable_amount: string;
  cgst: string;
  sgst: string;
  igst: string;
  total_amount: string;
  gst_inclusive: boolean;
  place_of_supply: string | null;
  bill_to: string | null;
  idempotency_key: string | null;
  pdf_key: string | null;
  status: InvoiceStatus;
  issued_by: string | null;
  /** 0221 (BR-252 / BR-251). */
  original_invoice_id: string | null;
  credit_reason: CreditNoteReason | null;
  payment_wallet_txn_id: string | null;
  created_at: Date;
  updated_at: Date | null;
}

export interface InvoiceLineDbRow {
  id: string;
  invoice_id: string;
  line_no: number;
  description: string;
  hsn_code: string | null;
  qty: string;
  unit_price: string;
  gst_rate: string;
  taxable: string;
  tax: string;
  total: string;
  /** 0221: unit of qty; null for a fee line. */
  unit: string | null;
  created_at: Date;
  updated_at: Date | null;
}

export interface CreateInvoiceInput {
  invoiceType: InvoiceType;
  customerId?: string | null | undefined;
  farmerId?: string | null | undefined;
  orderId?: string | null | undefined;
  purchaseOrderId?: string | null | undefined;
  payoutId?: string | null | undefined;
  issueDate?: string | undefined;
  fiscalYear: string;
  taxableAmount: Money;
  cgst: Money;
  sgst: Money;
  igst: Money;
  totalAmount: Money;
  gstInclusive: boolean;
  placeOfSupply?: string | null | undefined;
  billTo?: string | null | undefined;
  idempotencyKey?: string | null | undefined;
  status?: InvoiceStatus | undefined;
  issuedBy?: string | null | undefined;
  /** BR-252: set on (and only on) a CREDIT_NOTE; the CHECKs in 0221 enforce the pairing. */
  originalInvoiceId?: string | null | undefined;
  creditReason?: CreditNoteReason | null | undefined;
  /** BR-251: the wallet transaction that paid (or refunded) the invoice. */
  paymentWalletTxnId?: string | null | undefined;
  lines: Array<{
    lineNo: number;
    description: string;
    hsnCode?: string | null;
    /** Unit of qty ('kg'); null/omitted for a fee line. */
    unit?: string | null;
    qty: number;
    unitPrice: Money;
    gstRate: number;
    taxable: Money;
    tax: Money;
    total: Money;
  }>;
}

/**
 * BR-251: what the checkout invoice is built from, read on the checkout's own transaction.
 *
 * ALLOW-LIST, on purpose (BR-16): the line text comes ONLY from crop_master.name and grades.name,
 * and the buyer only from the customer's users.full_name and the address fields named below. No
 * column of batches, allocations, farms or farmers is selected, so nothing farm-side can reach the
 * customer's invoice or PDF even if those tables grow. The address's lat/lng and free-text
 * landmark are deliberately not selected.
 */
export interface OnlineOrderForInvoice {
  id: string;
  channel: string;
  customerId: string | null;
  warehouseId: string;
  subtotal: Money;
  deliveryFee: Money;
  handlingFee: Money;
  discount: Money;
  gstAmount: Money;
  totalAmount: Money;
  buyerName: string | null;
  deliveryAddress: {
    line1: string;
    line2: string | null;
    city: string | null;
    district: string | null;
    state: string | null;
    pincode: string | null;
  } | null;
  items: Array<{
    productName: string;
    gradeName: string;
    hsnCode: string | null;
    unit: string;
    qty: number;
    unitPrice: Money;
    total: Money;
  }>;
}

/** BR-252: the invoice a credit note is issued against, row-locked (FOR UPDATE) by the read. */
export interface CreditableInvoice {
  id: string;
  invoiceNumber: string;
  invoiceType: InvoiceType;
  status: InvoiceStatus;
  customerId: string | null;
  farmerId: string | null;
  orderId: string | null;
  /** The order's warehouse, for the audit row's warehouse_id; null without an order. */
  warehouseId: string | null;
  placeOfSupply: string | null;
  billTo: string | null;
  gstInclusive: boolean;
  taxableAmount: Money;
  cgst: Money;
  sgst: Money;
  igst: Money;
  totalAmount: Money;
  lines: InvoiceLineItem[];
}

/**
 * Which invoices a caller may read (built by `invoiceVisibility` in the service).
 *
 * ONE value feeds the list, the detail and the PDF download, and both queries below turn it into
 * SQL through the same `visibilitySql`, so the three can never disagree. They did: until
 * 2026-10-11 the list was scoped while the detail and the PDF returned any invoice to any
 * logged-in user (BR-36). An invisible invoice is simply not found, never 403, so its existence
 * is not disclosed (BR-30, BR-36).
 */
export type InvoiceVisibility =
  | { kind: 'all' }
  | { kind: 'customer'; customerId: string }
  | { kind: 'farmer'; farmerId: string }
  /** Invoices of orders placed at one of these warehouses (Sub Warehouse Admin, BR-30). */
  | { kind: 'warehouses'; warehouseIds: string[] }
  | { kind: 'none' };

/** Appends its parameter (if any) to `values` and returns a boolean SQL expression on `invoices`. */
function visibilitySql(visibility: InvoiceVisibility, values: unknown[]): string {
  switch (visibility.kind) {
    case 'all':
      return 'TRUE';
    case 'customer':
      values.push(visibility.customerId);
      return 'invoices.customer_id = $' + values.length;
    case 'farmer':
      values.push(visibility.farmerId);
      return 'invoices.farmer_id = $' + values.length;
    case 'warehouses':
      values.push(visibility.warehouseIds);
      return (
        'EXISTS (SELECT 1 FROM orders o WHERE o.id = invoices.order_id AND o.warehouse_id = ANY($' +
        values.length +
        '::uuid[]))'
      );
    case 'none':
      return 'FALSE';
  }
}

/**
 * BR-314: the raw facts the ADMIN invoice detail block is built from (the service's
 * `toInvoiceAdminContext` picks from this by name). Read by invoice id only: the caller has already
 * proved the invoice visible through `findById`. Selected column by column (an allow-list): nothing
 * of batches, allocations, farms or farmers, no mobile, no address and no OTP is read.
 */
export interface InvoiceAdminSource {
  /** `invoices.created_at`. */
  createdAt: Date;
  /** The invoice was issued on the checkout path (its idempotency key is `order-invoice:<orderId>`, BR-251). */
  checkoutIssued: boolean;
  issuedBy: string | null;
  /** The issuing user is the invoice's own customer (their checkout or cancellation). */
  issuerIsBuyer: boolean;
  /** The issuing user holds a staff (non-CUSTOMER, non-FARMER) role assignment. */
  issuerIsStaff: boolean;
  /** `users.full_name` of the issuing user. */
  issuerName: string | null;
  /** `customers.customer_code` of the invoice's customer. */
  customerCode: string | null;
  order: {
    orderNumber: string;
    channel: string;
    warehouseId: string;
    warehouseName: string;
    paymentStatus: string;
    paymentMethod: string;
    discount: Money;
    placedAt: Date;
  } | null;
}

export interface OrderForInvoiceRow {
  id: string;
  warehouseId: string;
  customerId: string | null;
  billTo: string | null;
  placeOfSupply: string | null;
  items: Array<{
    description: string;
    qty: number;
    unitPrice: Money;
    total: Money;
  }>;
}

export interface InvoicesRepo {
  generateInvoiceNumber(db: Executor, fiscalYear: string, type: InvoiceType): Promise<string>;
  createInvoice(db: Executor, input: CreateInvoiceInput): Promise<InvoiceDetailResponse>;
  /** The invoice when it exists AND `visibility` covers it; otherwise null (one answer for both). */
  findById(db: Executor, id: string, visibility: InvoiceVisibility): Promise<InvoiceDetailView | null>;
  /** BR-314: the admin block's source for an invoice the caller can already see; null if it does not exist. */
  findAdminContext(db: Executor, id: string): Promise<InvoiceAdminSource | null>;
  findByIdempotencyKey(db: Executor, key: string): Promise<InvoiceDetailView | null>;
  findOrderForInvoice(db: Executor, orderId: string, scopeWarehouseIds: string[] | null): Promise<OrderForInvoiceRow | null>;
  /** BR-251: the order, its lines and its buyer for the checkout invoice (allow-listed columns only). */
  findOnlineOrderForInvoice(db: Executor, orderId: string): Promise<OnlineOrderForInvoice | null>;
  /** BR-252: the invoice with its lines, row-locked FOR UPDATE until `db`'s transaction ends. */
  lockInvoiceForCredit(db: Executor, invoiceId: string): Promise<CreditableInvoice | null>;
  /** BR-252: the sum of the credit notes already issued against `invoiceId`, in integer paise. */
  creditedPaise(db: Executor, invoiceId: string): Promise<number>;
  /** BR-252: ISSUED -> CREDIT_NOTED once the credits reach the total. */
  markCreditNoted(db: Executor, invoiceId: string): Promise<void>;
  listInvoices(
    db: Executor,
    visibility: InvoiceVisibility,
    query: ListInvoicesQuery,
  ): Promise<{ items: InvoiceListItem[]; page: { nextCursor: string | null; hasMore: boolean } }>;
  /**
   * One row per (status, type) present among the invoices `visibility` covers, after the list's
   * filters. Same predicate as `listInvoices` (`visibilitySql` + `listFilterSql`), so the summary
   * counts exactly the rows the list pages through. `totalPaise` is integer paise as text.
   */
  summarizeInvoices(db: Executor, visibility: InvoiceVisibility, query: InvoiceSummaryQuery): Promise<InvoiceSummaryGroup[]>;
}

export interface InvoiceSummaryGroup {
  status: string;
  invoiceType: string;
  count: number;
  /** SUM(total_amount) in integer paise, as text (bigint never passes through a float). */
  totalPaise: string;
}

/** The list's filters (type, issue-date window) as SQL on `invoices`; appends to `values`. */
function listFilterSql(query: InvoiceSummaryQuery, values: unknown[]): string[] {
  const conditions: string[] = [];
  if (query.type) {
    values.push(query.type);
    conditions.push("invoices.invoice_type = $" + values.length);
  }
  // Qualified: the list joins orders / customers / users (BR-314).
  if (query.fromDate) {
    values.push(query.fromDate);
    conditions.push("invoices.issue_date >= $" + values.length);
  }
  if (query.toDate) {
    values.push(query.toDate);
    conditions.push("invoices.issue_date <= $" + values.length);
  }
  return conditions;
}

async function readSeller(db: Executor): Promise<InvoiceSeller> {
  const res = await db.query<{ key: string; value: unknown }>(
    "SELECT key, value FROM system_config WHERE key LIKE 'invoice_seller_%'",
  );
  const get = (k: string): string => {
    const v = res.rows.find((r) => r.key === k)?.value;
    return typeof v === "string" ? v : "";
  };
  return {
    legalName: get("invoice_seller_legal_name"),
    gstin: get("invoice_seller_gstin"),
    address: get("invoice_seller_address"),
    stateCode: get("invoice_seller_state_code"),
  };
}

/**
 * The number series of each invoice type (migration 0062, CN added by 0221). A Record, so a new
 * InvoiceType that has no series is a compile error instead of silently numbering as "SUB".
 */
const INVOICE_SERIES: Record<InvoiceType, string> = {
  SALE_RETAIL: "R",
  SALE_B2B: "B",
  PURCHASE_FARMER: "PF",
  PAYOUT: "PO",
  SUBSCRIPTION: "SUB",
  CREDIT_NOTE: "CN",
};

function toLine(row: InvoiceLineDbRow): InvoiceLineItem {
  return {
    id: row.id,
    lineNo: row.line_no,
    description: row.description,
    hsnCode: row.hsn_code,
    qty: Number(row.qty),
    unitPrice: row.unit_price as Money,
    gstRate: Number(row.gst_rate),
    taxable: row.taxable as Money,
    tax: row.tax as Money,
    total: row.total as Money,
    unit: row.unit ?? null,
  };
}

const money = (value: string | number | null | undefined): Money => parseMoney(String(value ?? "0"));

export const invoicesRepo: InvoicesRepo = {
  async generateInvoiceNumber(db: Executor, fiscalYear: string, type: InvoiceType): Promise<string> {
    const typePrefix = INVOICE_SERIES[type];

    // Gap-free, collision-free counter (migration 0062, BR-87h, BR-98g). next_invoice_number()
    // row-locks (fiscal_year, series) until THIS transaction ends, so `db` must be the client that
    // also inserts the invoice: a concurrent issue waits instead of reading the same count, and a
    // rollback returns the number. The old count(*) + 1 collided under concurrency. Format is
    // unchanged: TOH/<fiscal_year>/<series>/<seq padded to >= 6 digits>.
    const result = await db.query<{ invoice_number: string }>(
      "SELECT next_invoice_number($1, $2) AS invoice_number",
      [typePrefix, fiscalYear],
    );
    const invoiceNumber = result.rows[0]?.invoice_number;
    if (invoiceNumber === undefined) throw new Error("next_invoice_number returned no row");
    return invoiceNumber;
  },

  async createInvoice(db: Executor, input: CreateInvoiceInput): Promise<InvoiceDetailResponse> {
    const invoiceNumber = await invoicesRepo.generateInvoiceNumber(db, input.fiscalYear, input.invoiceType);
    const issueDate = input.issueDate ?? new Date().toISOString().slice(0, 10);
    const status = input.status ?? "ISSUED";

    const invRes = await db.query<InvoiceDbRow>(
      "INSERT INTO invoices (" +
        "invoice_number, invoice_type, customer_id, farmer_id, order_id, " +
        "purchase_order_id, payout_id, issue_date, fiscal_year, taxable_amount, " +
        "cgst, sgst, igst, total_amount, gst_inclusive, place_of_supply, " +
        "bill_to, idempotency_key, status, issued_by, original_invoice_id, credit_reason, payment_wallet_txn_id" +
      ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23) RETURNING *",
      [
        invoiceNumber,
        input.invoiceType,
        input.customerId ?? null,
        input.farmerId ?? null,
        input.orderId ?? null,
        input.purchaseOrderId ?? null,
        input.payoutId ?? null,
        issueDate,
        input.fiscalYear,
        input.taxableAmount,
        input.cgst,
        input.sgst,
        input.igst,
        input.totalAmount,
        input.gstInclusive,
        input.placeOfSupply ?? null,
        input.billTo ?? null,
        input.idempotencyKey ?? null,
        status,
        input.issuedBy ?? null,
        input.originalInvoiceId ?? null,
        input.creditReason ?? null,
        input.paymentWalletTxnId ?? null,
      ],
    );

    const invoice = invRes.rows[0]!;
    const originalInvoiceNumber =
      invoice.original_invoice_id === null
        ? null
        : ((
            await db.query<{ invoice_number: string }>("SELECT invoice_number FROM invoices WHERE id = $1", [
              invoice.original_invoice_id,
            ])
          ).rows[0]?.invoice_number ?? null);

    const insertedLines: InvoiceDetailResponse["lines"] = [];
    for (const line of input.lines) {
      const lineRes = await db.query<InvoiceLineDbRow>(
        "INSERT INTO invoice_lines (" +
          "invoice_id, line_no, description, hsn_code, qty, unit_price, " +
          "gst_rate, taxable, tax, total, unit" +
        ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *",
        [
          invoice.id,
          line.lineNo,
          line.description,
          line.hsnCode ?? null,
          line.qty,
          line.unitPrice,
          line.gstRate,
          line.taxable,
          line.tax,
          line.total,
          line.unit ?? null,
        ],
      );
      insertedLines.push(toLine(lineRes.rows[0]!));
    }

    const isGstApplicable = input.invoiceType === "SALE_B2B" || toPaise(parseMoney(invoice.taxable_amount)) > 0;

    return {
      id: invoice.id,
      invoiceNumber: invoice.invoice_number,
      invoiceType: invoice.invoice_type,
      orderId: invoice.order_id,
      purchaseOrderId: invoice.purchase_order_id,
      payoutId: invoice.payout_id,
      issueDate: invoice.issue_date,
      taxableAmount: invoice.taxable_amount as Money,
      totalAmount: invoice.total_amount as Money,
      gstApplicable: isGstApplicable,
      status: invoice.status,
      pdfUrl: "/v1/invoices/" + invoice.id + "/download",
      placeOfSupply: invoice.place_of_supply,
      billTo: invoice.bill_to ?? null,
      cgst: invoice.cgst as Money,
      sgst: invoice.sgst as Money,
      igst: invoice.igst as Money,
      gstInclusive: invoice.gst_inclusive,
      originalInvoiceId: invoice.original_invoice_id,
      originalInvoiceNumber,
      creditReason: invoice.credit_reason,
      paymentReference: invoice.payment_wallet_txn_id,
      lines: insertedLines,
    };
  },

  async findById(db: Executor, id: string, visibility: InvoiceVisibility): Promise<InvoiceDetailView | null> {
    const values: unknown[] = [id];
    const visible = visibilitySql(visibility, values);
    // BR-128: the buyer, read live (no snapshot column exists on invoices). The invoice's customer
    // (name and GSTIN as stored), else the walk-in name on its order; a farmer-side invoice (or one
    // with no buyer recorded) has none. The visibility predicate is unchanged, so a customer only
    // ever reaches their own name and GSTIN, and every other id is still the same null (404).
    const invRes = await db.query<
      InvoiceDbRow & { buyer_name: string | null; buyer_gstin: string | null; original_invoice_number: string | null }
    >(
      "SELECT invoices.*, orig.invoice_number AS original_invoice_number, " +
        "CASE WHEN invoices.customer_id IS NOT NULL THEN bu.full_name " +
        "WHEN invoices.farmer_id IS NULL THEN bo.walk_in_name END AS buyer_name, " +
        "CASE WHEN invoices.customer_id IS NOT NULL THEN bc.gstin END AS buyer_gstin " +
        "FROM invoices " +
        "LEFT JOIN customers bc ON bc.id = invoices.customer_id " +
        "LEFT JOIN users bu ON bu.id = bc.user_id " +
        "LEFT JOIN orders bo ON bo.id = invoices.order_id " +
        // BR-252: the credited invoice's number only; its visibility is the credit note's own.
        "LEFT JOIN invoices orig ON orig.id = invoices.original_invoice_id " +
        "WHERE invoices.id = $1 AND " + visible,
      values,
    );
    const invoice = invRes.rows[0];
    if (!invoice) return null;

    const linesRes = await db.query<InvoiceLineDbRow>(
      "SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no ASC",
      [id],
    );

    const lines: InvoiceDetailResponse["lines"] = linesRes.rows.map(toLine);

    const isGstApplicable = invoice.invoice_type === "SALE_B2B" || toPaise(parseMoney(invoice.taxable_amount)) > 0;

    return {
      id: invoice.id,
      invoiceNumber: invoice.invoice_number,
      invoiceType: invoice.invoice_type,
      orderId: invoice.order_id,
      purchaseOrderId: invoice.purchase_order_id,
      payoutId: invoice.payout_id,
      issueDate: invoice.issue_date,
      taxableAmount: invoice.taxable_amount as Money,
      totalAmount: invoice.total_amount as Money,
      gstApplicable: isGstApplicable,
      status: invoice.status,
      pdfUrl: "/v1/invoices/" + invoice.id + "/download",
      placeOfSupply: invoice.place_of_supply,
      billTo: invoice.bill_to ?? null,
      cgst: invoice.cgst as Money,
      sgst: invoice.sgst as Money,
      igst: invoice.igst as Money,
      gstInclusive: invoice.gst_inclusive,
      originalInvoiceId: invoice.original_invoice_id,
      originalInvoiceNumber: invoice.original_invoice_number,
      creditReason: invoice.credit_reason,
      paymentReference: invoice.payment_wallet_txn_id,
      lines,
      buyerName: invoice.buyer_name,
      buyerGstin: invoice.buyer_gstin,
      seller: await readSeller(db),
      // BR-314: never built here. Only the service adds it, and only for an admin reader, so no
      // internal read (checkout, credit note, replay, signed PDF) can carry it to a customer.
      adminContext: null,
    };
  },

  async findAdminContext(db: Executor, id: string): Promise<InvoiceAdminSource | null> {
    // Allow-list (BR-16, BR-92): every column is named. The issuer is classified, never returned
    // as an id, and the only name read is the issuer's own `full_name` (used for staff only).
    const res = await db.query<{
      created_at: Date;
      checkout_issued: boolean;
      issued_by: string | null;
      issuer_is_buyer: boolean;
      issuer_is_staff: boolean;
      issuer_name: string | null;
      customer_code: string | null;
      order_number: string | null;
      channel: string | null;
      warehouse_id: string | null;
      warehouse_name: string | null;
      payment_status: string | null;
      payment_method: string | null;
      discount: string | null;
      placed_at: Date | null;
    }>(
      `SELECT i.created_at,
              COALESCE(i.idempotency_key LIKE 'order-invoice:%', false) AS checkout_issued,
              i.issued_by,
              (i.issued_by IS NOT NULL AND i.issued_by = bc.user_id) AS issuer_is_buyer,
              EXISTS (SELECT 1 FROM user_roles ur
                       WHERE ur.user_id = i.issued_by
                         AND ur.role_code NOT IN ('CUSTOMER', 'FARMER')) AS issuer_is_staff,
              iu.full_name AS issuer_name,
              bc.customer_code,
              o.order_number, o.channel::text AS channel, o.warehouse_id, w.name AS warehouse_name,
              o.payment_status::text AS payment_status, o.payment_method::text AS payment_method,
              o.discount::text AS discount, o.placed_at
         FROM invoices i
    LEFT JOIN customers bc ON bc.id = i.customer_id
    LEFT JOIN users iu ON iu.id = i.issued_by
    LEFT JOIN orders o ON o.id = i.order_id
    LEFT JOIN warehouses w ON w.id = o.warehouse_id
        WHERE i.id = $1`,
      [id],
    );
    const r = res.rows[0];
    if (r === undefined) return null;
    return {
      createdAt: r.created_at,
      checkoutIssued: r.checkout_issued,
      issuedBy: r.issued_by,
      issuerIsBuyer: r.issuer_is_buyer,
      issuerIsStaff: r.issuer_is_staff,
      issuerName: r.issuer_name,
      customerCode: r.customer_code,
      order:
        r.order_number === null || r.warehouse_id === null || r.placed_at === null
          ? null
          : {
              orderNumber: r.order_number,
              channel: r.channel ?? '',
              warehouseId: r.warehouse_id,
              warehouseName: r.warehouse_name ?? '',
              paymentStatus: r.payment_status ?? '',
              paymentMethod: r.payment_method ?? '',
              discount: money(r.discount),
              placedAt: r.placed_at,
            },
    };
  },

  async findByIdempotencyKey(db: Executor, key: string): Promise<InvoiceDetailView | null> {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM invoices WHERE idempotency_key = $1 LIMIT 1`,
      [key],
    );
    const id = res.rows[0]?.id;
    if (!id) return null;
    return invoicesRepo.findById(db, id, { kind: 'all' });
  },

  async findOrderForInvoice(
    db: Executor,
    orderId: string,
    scopeWarehouseIds: string[] | null,
  ): Promise<OrderForInvoiceRow | null> {
    const params: unknown[] = [orderId];
    let whClause = '';
    if (scopeWarehouseIds !== null) {
      params.push(scopeWarehouseIds);
      whClause = `AND o.warehouse_id = ANY($${params.length}::uuid[])`;
    }
    const orderRes = await db.query<{
      id: string;
      warehouse_id: string;
      customer_id: string | null;
      bill_to: string | null;
    }>(
      `SELECT o.id,
              o.warehouse_id,
              o.customer_id,
              COALESCE(u.full_name, o.walk_in_name) AS bill_to
         FROM orders o
    LEFT JOIN customers c ON c.id = o.customer_id
    LEFT JOIN users u ON u.id = c.user_id
        WHERE o.id = $1 ${whClause}
        LIMIT 1`,
      params,
    );
    const ord = orderRes.rows[0];
    if (!ord) return null;

    const itemRes = await db.query<{
      description: string;
      qty_kg: string;
      unit_price: string;
      line_total: string;
    }>(
      `SELECT cm.name || ' (' || oi.grade::text || ')' AS description,
              oi.qty_kg::text AS qty_kg,
              oi.unit_price::text AS unit_price,
              oi.line_total::text AS line_total
         FROM order_items oi
         JOIN crop_master cm ON cm.id = oi.crop_id
        WHERE oi.order_id = $1
     ORDER BY oi.created_at ASC, oi.id ASC`,
      [orderId],
    );

    return {
      id: ord.id,
      warehouseId: ord.warehouse_id,
      customerId: ord.customer_id,
      billTo: ord.bill_to,
      placeOfSupply: '33-Tamil Nadu',
      items: itemRes.rows.map((r) => ({
        description: r.description,
        qty: Number(r.qty_kg),
        unitPrice: parseMoney(r.unit_price),
        total: parseMoney(r.line_total),
      })),
    };
  },

  async findOnlineOrderForInvoice(db: Executor, orderId: string): Promise<OnlineOrderForInvoice | null> {
    // Allow-list (BR-16): see OnlineOrderForInvoice. Only the order's own address is joined, and
    // only when it belongs to the order's customer.
    const orderRes = await db.query<{
      id: string;
      channel: string;
      customer_id: string | null;
      warehouse_id: string;
      subtotal: string;
      delivery_fee: string;
      handling_fee: string;
      discount: string;
      gst_amount: string;
      total_amount: string;
      buyer_name: string | null;
      line1: string | null;
      line2: string | null;
      city: string | null;
      district: string | null;
      state: string | null;
      pincode: string | null;
    }>(
      `SELECT o.id, o.channel::text AS channel, o.customer_id, o.warehouse_id,
              o.subtotal::text AS subtotal, o.delivery_fee::text AS delivery_fee,
              o.handling_fee::text AS handling_fee, o.discount::text AS discount,
              o.gst_amount::text AS gst_amount, o.total_amount::text AS total_amount,
              u.full_name AS buyer_name,
              ca.line1, ca.line2, ca.city, ca.district, ca.state, ca.pincode
         FROM orders o
    LEFT JOIN customers c ON c.id = o.customer_id
    LEFT JOIN users u ON u.id = c.user_id
    LEFT JOIN customer_addresses ca ON ca.id = o.delivery_address_id AND ca.customer_id = o.customer_id
        WHERE o.id = $1`,
      [orderId],
    );
    const o = orderRes.rows[0];
    if (o === undefined) return null;
    const items = await db.query<{
      product_name: string;
      grade_name: string;
      hsn_code: string | null;
      unit: string;
      qty_kg: string;
      unit_price: string;
      line_total: string;
    }>(
      `SELECT cm.name AS product_name, COALESCE(g.name, oi.grade::text) AS grade_name, cm.hsn_code,
              cm.default_unit AS unit, oi.qty_kg::text AS qty_kg, oi.unit_price::text AS unit_price,
              oi.line_total::text AS line_total
         FROM order_items oi
         JOIN crop_master cm ON cm.id = oi.crop_id
    LEFT JOIN grades g ON g.code = oi.grade
        WHERE oi.order_id = $1
     ORDER BY oi.created_at ASC, oi.id ASC`,
      [orderId],
    );
    return {
      id: o.id,
      channel: o.channel,
      customerId: o.customer_id,
      warehouseId: o.warehouse_id,
      subtotal: money(o.subtotal),
      deliveryFee: money(o.delivery_fee),
      handlingFee: money(o.handling_fee),
      discount: money(o.discount),
      gstAmount: money(o.gst_amount),
      totalAmount: money(o.total_amount),
      buyerName: o.buyer_name,
      deliveryAddress:
        o.line1 === null
          ? null
          : { line1: o.line1, line2: o.line2, city: o.city, district: o.district, state: o.state, pincode: o.pincode },
      items: items.rows.map((r) => ({
        productName: r.product_name,
        gradeName: r.grade_name,
        hsnCode: r.hsn_code,
        unit: r.unit,
        qty: Number(r.qty_kg),
        unitPrice: money(r.unit_price),
        total: money(r.line_total),
      })),
    };
  },

  async lockInvoiceForCredit(db: Executor, invoiceId: string): Promise<CreditableInvoice | null> {
    // FOR UPDATE OF invoices: two credit notes against one invoice serialize here, so the second
    // sees the first's total when it sums the credits (BR-252: never over-credit).
    const res = await db.query<InvoiceDbRow & { warehouse_id: string | null }>(
      `SELECT invoices.*, o.warehouse_id
         FROM invoices
    LEFT JOIN orders o ON o.id = invoices.order_id
        WHERE invoices.id = $1
          FOR UPDATE OF invoices`,
      [invoiceId],
    );
    const inv = res.rows[0];
    if (inv === undefined) return null;
    const lines = await db.query<InvoiceLineDbRow>("SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no ASC", [
      invoiceId,
    ]);
    return {
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      invoiceType: inv.invoice_type,
      status: inv.status,
      customerId: inv.customer_id,
      farmerId: inv.farmer_id,
      orderId: inv.order_id,
      warehouseId: inv.warehouse_id,
      placeOfSupply: inv.place_of_supply,
      billTo: inv.bill_to,
      gstInclusive: inv.gst_inclusive,
      taxableAmount: money(inv.taxable_amount),
      cgst: money(inv.cgst),
      sgst: money(inv.sgst),
      igst: money(inv.igst),
      totalAmount: money(inv.total_amount),
      lines: lines.rows.map(toLine),
    };
  },

  async creditedPaise(db: Executor, invoiceId: string): Promise<number> {
    // numeric(12,2) * 100 is an exact integer; bigint text never passes through a float.
    const res = await db.query<{ paise: string }>(
      `SELECT COALESCE(sum(total_amount * 100), 0)::bigint::text AS paise
         FROM invoices WHERE original_invoice_id = $1 AND invoice_type = 'CREDIT_NOTE'`,
      [invoiceId],
    );
    const paise = Number(res.rows[0]?.paise ?? "0");
    if (!Number.isSafeInteger(paise)) throw new Error(`credited paise out of range: ${res.rows[0]?.paise}`);
    return paise;
  },

  async markCreditNoted(db: Executor, invoiceId: string): Promise<void> {
    await db.query(`UPDATE invoices SET status = 'CREDIT_NOTED' WHERE id = $1 AND status = 'ISSUED'`, [invoiceId]);
  },

  async listInvoices(
    db: Executor,
    visibility: InvoiceVisibility,
    query: ListInvoicesQuery,
  ): Promise<{ items: InvoiceListItem[]; page: { nextCursor: string | null; hasMore: boolean } }> {
    const values: unknown[] = [];
    const conditions: string[] = [visibilitySql(visibility, values), ...listFilterSql(query, values)];

    if (query.cursor) {
      values.push(query.cursor);
      conditions.push("invoices.created_at < $" + values.length);
    }

    const whereClause = "WHERE " + conditions.join(" AND ");
    const limitPlusOne = query.limit + 1;
    values.push(limitPlusOne);

    // BR-314: the row's buyer (the BR-128 rule, as findById) and its order's number, joined in this
    // one query so a page is one statement. A farmer-side invoice gets neither. The visibility
    // predicate is unchanged, so a row is still only ever one the caller may see.
    const result = await db.query<InvoiceDbRow & { buyer_name: string | null; order_number: string | null }>(
      "SELECT invoices.*, " +
        "CASE WHEN invoices.customer_id IS NOT NULL THEN lu.full_name " +
        "WHEN invoices.farmer_id IS NULL THEN lo.walk_in_name END AS buyer_name, " +
        "CASE WHEN invoices.farmer_id IS NULL THEN lo.order_number END AS order_number " +
        "FROM invoices " +
        "LEFT JOIN customers lc ON lc.id = invoices.customer_id " +
        "LEFT JOIN users lu ON lu.id = lc.user_id " +
        "LEFT JOIN orders lo ON lo.id = invoices.order_id " +
        whereClause +
        " ORDER BY invoices.created_at DESC LIMIT $" + values.length,
      values,
    );

    const hasMore = result.rows.length > query.limit;
    const rows = hasMore ? result.rows.slice(0, query.limit) : result.rows;
    const nextCursor = hasMore && rows.length > 0 ? rows[rows.length - 1]!.created_at.toISOString() : null;

    const items: InvoiceListItem[] = rows.map((r) => ({
      id: r.id,
      invoiceNumber: r.invoice_number,
      invoiceType: r.invoice_type,
      orderId: r.order_id,
      purchaseOrderId: r.purchase_order_id,
      payoutId: r.payout_id,
      issueDate: r.issue_date,
      taxableAmount: r.taxable_amount as Money,
      totalAmount: r.total_amount as Money,
      gstApplicable: r.invoice_type === "SALE_B2B" || toPaise(parseMoney(r.taxable_amount)) > 0,
      status: r.status,
      pdfUrl: "/v1/invoices/" + r.id + "/download",
      buyerName: r.buyer_name ?? null,
      orderNumber: r.order_number ?? null,
    }));

    return {
      items,
      page: {
        nextCursor,
        hasMore,
      },
    };
  },

  async summarizeInvoices(db: Executor, visibility: InvoiceVisibility, query: InvoiceSummaryQuery): Promise<InvoiceSummaryGroup[]> {
    const values: unknown[] = [];
    const conditions: string[] = [visibilitySql(visibility, values), ...listFilterSql(query, values)];
    // total_amount is numeric(14,2), so `* 100` is an exact integer: the sum is paise, cast to
    // bigint text so it never passes through a float on its way to fromPaise().
    const result = await db.query<{ status: string; invoice_type: string; count: number; total_paise: string }>(
      "SELECT status::text AS status, invoice_type::text AS invoice_type, count(*)::int AS count, " +
        "COALESCE(sum(total_amount * 100), 0)::bigint::text AS total_paise " +
        "FROM invoices WHERE " +
        conditions.join(" AND ") +
        " GROUP BY status, invoice_type",
      values,
    );
    return result.rows.map((r) => ({ status: r.status, invoiceType: r.invoice_type, count: r.count, totalPaise: r.total_paise }));
  },
};
