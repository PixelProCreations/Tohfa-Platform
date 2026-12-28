import type { Executor } from "../../db/pool.js";
import { parseMoney, toPaise, type InvoiceType, type InvoiceStatus, type Money } from "@tohfa/shared-types";
import type { InvoiceSeller, InvoiceDetailResponse, InvoiceDetailView, InvoiceListItem, InvoiceSummaryQuery, ListInvoicesQuery } from "./invoices.schema.js";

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
  pdf_key: string | null;
  status: InvoiceStatus;
  issued_by: string | null;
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
  status?: InvoiceStatus | undefined;
  issuedBy?: string | null | undefined;
  lines: Array<{
    lineNo: number;
    description: string;
    hsnCode?: string | null;
    qty: number;
    unitPrice: Money;
    gstRate: number;
    taxable: Money;
    tax: Money;
    total: Money;
  }>;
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

export interface InvoicesRepo {
  generateInvoiceNumber(db: Executor, fiscalYear: string, type: InvoiceType): Promise<string>;
  createInvoice(db: Executor, input: CreateInvoiceInput): Promise<InvoiceDetailResponse>;
  /** The invoice when it exists AND `visibility` covers it; otherwise null (one answer for both). */
  findById(db: Executor, id: string, visibility: InvoiceVisibility): Promise<InvoiceDetailView | null>;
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
  // Qualified: the list joins orders / customers / users (BR-325).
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
        "status, issued_by" +
      ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING *",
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
        status,
        input.issuedBy ?? null,
      ],
    );

    const invoice = invRes.rows[0]!;

    const insertedLines: InvoiceDetailResponse["lines"] = [];
    for (const line of input.lines) {
      const lineRes = await db.query<InvoiceLineDbRow>(
        "INSERT INTO invoice_lines (" +
          "invoice_id, line_no, description, hsn_code, qty, unit_price, " +
          "gst_rate, taxable, tax, total" +
        ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *",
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
        ],
      );
      const row = lineRes.rows[0]!;
      insertedLines.push({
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
      });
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
      cgst: invoice.cgst as Money,
      sgst: invoice.sgst as Money,
      igst: invoice.igst as Money,
      gstInclusive: invoice.gst_inclusive,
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
    const invRes = await db.query<InvoiceDbRow & { buyer_name: string | null; buyer_gstin: string | null }>(
      "SELECT invoices.*, " +
        "CASE WHEN invoices.customer_id IS NOT NULL THEN bu.full_name " +
        "WHEN invoices.farmer_id IS NULL THEN bo.walk_in_name END AS buyer_name, " +
        "CASE WHEN invoices.customer_id IS NOT NULL THEN bc.gstin END AS buyer_gstin " +
        "FROM invoices " +
        "LEFT JOIN customers bc ON bc.id = invoices.customer_id " +
        "LEFT JOIN users bu ON bu.id = bc.user_id " +
        "LEFT JOIN orders bo ON bo.id = invoices.order_id " +
        "WHERE invoices.id = $1 AND " + visible,
      values,
    );
    const invoice = invRes.rows[0];
    if (!invoice) return null;

    const linesRes = await db.query<InvoiceLineDbRow>(
      "SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no ASC",
      [id],
    );

    const lines: InvoiceDetailResponse["lines"] = linesRes.rows.map((row) => ({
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
    }));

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
      cgst: invoice.cgst as Money,
      sgst: invoice.sgst as Money,
      igst: invoice.igst as Money,
      gstInclusive: invoice.gst_inclusive,
      lines,
      buyerName: invoice.buyer_name,
      buyerGstin: invoice.buyer_gstin,
      seller: await readSeller(db),
    };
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

    // BR-325: the row's buyer (the BR-128 rule, as findById) and its order's number, joined in this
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
